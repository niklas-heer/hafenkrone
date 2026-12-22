//! Resize, texture/wear uploads, world and instanced geometry streaming, and culling controls.
use super::*;

impl Viewer {
    // One write per stream. Buildings can keep their last pose while walkers move.
    pub(super) fn upload_poses(
        &mut self,
        stream: PoseStream,
        ranges: &[u32],
        poses: &[f32],
    ) -> Result<(), JsValue> {
        stream.validate_ranges(ranges, poses.len() / INSTANCE_FLOATS)?;
        if ranges
            .chunks_exact(2)
            .any(|p| !self.instanced_chunks.contains_key(&p[0]))
        {
            return Err("unknown pose mesh".into());
        }

        let mut start = 0;
        for pair in ranges.chunks_exact(2) {
            let count = pair[1] as usize;
            let chunk = self.instanced_chunks.get_mut(&pair[0]).unwrap();
            chunk.pose = Some((stream, start as u32));
            chunk.instance_count = pair[1];
            chunk.world_bounds = culling::instanced_chunk_bounds(
                chunk.local_bounds,
                &poses[start * INSTANCE_FLOATS..(start + count) * INSTANCE_FLOATS],
                INSTANCE_FLOATS,
            );
            start += count;
        }
        let bytes = bytemuck::cast_slice(poses);
        if !bytes.is_empty() {
            let explicit_destroy = self.is_webgpu();
            let (buffer, label) = match stream {
                PoseStream::Buildings => (&mut self.building_poses, "building poses"),
                PoseStream::Characters => (&mut self.character_poses, "character poses"),
            };
            if buffer
                .as_ref()
                .is_none_or(|b| b.size() < bytes.len() as u64)
            {
                *buffer = Some(Owned::new(
                    self.device.create_buffer(&BufferDescriptor {
                        label: Some(label),
                        size: bytes.len().next_power_of_two() as u64,
                        usage: BufferUsages::VERTEX | BufferUsages::COPY_DST,
                        mapped_at_creation: false,
                    }),
                    explicit_destroy,
                ));
            }
            self.queue
                .write_buffer(buffer.as_deref().unwrap(), 0, bytes);
        }
        Ok(())
    }
}

#[wasm_bindgen]
impl Viewer {
    /// The canvas gets `width` by `height` pixels. The scene may be drawn smaller
    /// and enlarged by the last pass, if this backend has one (see `enlarges`).
    pub fn resize(&mut self, width: u32, height: u32, scene_width: u32, scene_height: u32) {
        let limit = self.max_texture_dim;
        let canvas = (width.clamp(1, limit), height.clamp(1, limit));
        let (width, height) = if self.enlarges() {
            (scene_width.clamp(1, canvas.0), scene_height.clamp(1, canvas.1))
        } else {
            canvas
        };
        if (self.config.width, self.config.height) != canvas {
            (self.config.width, self.config.height) = canvas;
            self.surface.configure(&self.device, &self.config);
        }
        let explicit_destroy = self.is_webgpu();
        self.msaa_color = None;
        self.msaa_color = (self.sample_count > 1).then(|| {
            Owned::new(
                make_msaa_color(
                    &self.device,
                    width,
                    height,
                    self.scene_format,
                    self.sample_count,
                ),
                explicit_destroy,
            )
        });
        self.msaa_depth = Owned::new(
            make_depth(&self.device, width, height, self.sample_count, self.backend_name != "webgl"),
            explicit_destroy,
        );
        self.post = None;
        self.post = self.post_pipes.as_ref().map(|pipes| {
            post::Post::new(
                &self.device,
                pipes,
                self.config.format,
                width,
                height,
                (width, height) != canvas,
                self.sample_count,
                &self.msaa_depth,
                explicit_destroy,
            )
        });
    }

    /// Whether the scene can be smaller than the canvas.
    pub fn enlarges(&self) -> bool {
        self.post_pipes.is_some()
    }

    /// Meadow tint and frost for the current day of the year.
    pub fn set_season(&mut self, red: f32, green: f32, blue: f32, frost: f32) {
        self.queue.write_buffer(
            &self.live_frame,
            ((LIVE_FRAME_FLOATS + 4) * 4) as u64,
            bytemuck::cast_slice(&[red, green, blue, frost]),
        );
    }

    pub fn texture_size(&self) -> u32 {
        self.tex_size
    }

    pub fn upload_texture(&mut self, layer: u32, rgba: &[u8]) -> Result<(), JsValue> {
        let expected = (self.tex_size * self.tex_size * 4) as usize;
        if layer >= TEX_LAYERS || rgba.len() != expected {
            return Err("invalid texture upload".into());
        }
        upload_texture_mips(
            &self.queue,
            &self.tex_array,
            layer,
            self.tex_size,
            self.tex_mips,
            rgba,
        );
        Ok(())
    }

    pub fn upload_ground_wear(
        &mut self,
        width: u32,
        height: u32,
        data: &[u8],
    ) -> Result<(), JsValue> {
        if width == 0 || height == 0 || data.len() != (width * height) as usize {
            return Err("invalid ground wear".into());
        }
        if self.wear_size != (width, height) {
            let (tex, view) = make_wear_texture(&self.device, width, height);
            let next_wear = self.own(tex);
            let old_texture = std::mem::replace(&mut self.wear_texture, next_wear);
            self.wear_view = view;
            self.wear_size = (width, height);
            self.lamps_dirty = true;
            self.bind_live_maps();
            drop(old_texture);
        }
        self.queue.write_texture(
            TexelCopyTextureInfo {
                texture: &self.wear_texture,
                mip_level: 0,
                origin: Origin3d::ZERO,
                aspect: TextureAspect::All,
            },
            data,
            TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(width),
                rows_per_image: Some(height),
            },
            Extent3d {
                width,
                height,
                depth_or_array_layers: 1,
            },
        );
        Ok(())
    }

    pub fn upload_world(
        &mut self,
        key: u32,
        data: &[f32],
        indices: &[u32],
        role: u32,
    ) -> Result<(), JsValue> {
        if !data.len().is_multiple_of(WORLD_VERTEX_FLOATS) {
            return Err("invalid world vertices".into());
        }
        if indices.is_empty() || data.is_empty() {
            if self
                .world_chunks
                .remove(&key)
                .is_some_and(|old| old.role == ROLE_OPAQUE)
            {
                self.lamps_dirty = true;
                self.static_shadow_dirty = true;
            }
            return Ok(());
        }
        let vertices = self.share(self.device.create_buffer_init(&util::BufferInitDescriptor {
            label: Some("world_vb"),
            contents: bytemuck::cast_slice(data),
            usage: BufferUsages::VERTEX,
        }));
        let index_buf = self.share(self.device.create_buffer_init(&util::BufferInitDescriptor {
            label: Some("world_ib"),
            contents: bytemuck::cast_slice(indices),
            usage: BufferUsages::INDEX,
        }));
        let bounds = culling::world_chunk_bounds(data, WORLD_VERTEX_FLOATS, role);
        let prev = self.world_chunks.insert(
            key,
            WorldChunk {
                first: 0,
                vertices,
                indices: index_buf,
                count: indices.len() as u32,
                overview_count: indices.len() as u32,
                role,
                rich: needs_rich_shader(data),
                bounds,
                lamps: if role == ROLE_OPAQUE {
                    lamps::lamps_in(data, indices)
                } else {
                    Vec::new()
                },
            },
        );
        if role == ROLE_OPAQUE || prev.is_some_and(|c| c.role == ROLE_OPAQUE) {
            self.lamps_dirty = true;
            self.static_shadow_dirty = true;
        }
        Ok(())
    }

    /// Marks the leading `overview_count` indices of a world chunk as its primary
    /// silhouette geometry. Distant blocks, shadows and reflections skip trailing fine trim.
    pub fn set_world_overview(&mut self, key: u32, overview_count: u32) {
        if let Some(chunk) = self.world_chunks.get_mut(&key) {
            let clamped = (overview_count.min(chunk.count) / 3) * 3;
            if chunk.overview_count != clamped {
                chunk.overview_count = clamped;
                if chunk.role == ROLE_OPAQUE {
                    self.static_shadow_dirty = true;
                }
            }
        }
    }

    pub fn remove_world(&mut self, key: u32) {
        if self
            .world_chunks
            .remove(&key)
            .is_some_and(|old| old.role == ROLE_OPAQUE)
        {
            self.lamps_dirty = true;
            self.static_shadow_dirty = true;
        }
    }

    pub fn upload_instanced(
        &mut self,
        key: u32,
        data: &[f32],
        indices: &[u32],
        instances: &[f32],
    ) -> Result<(), JsValue> {
        if !data.len().is_multiple_of(WORLD_VERTEX_FLOATS)
            || !instances.len().is_multiple_of(INSTANCE_FLOATS)
        {
            return Err("invalid instanced mesh".into());
        }
        let instance_count = (instances.len() / INSTANCE_FLOATS) as u32;
        if indices.is_empty() || data.is_empty() || instance_count == 0 {
            if self.instanced_chunks.remove(&key).is_some() && is_static_shadow_instanced(key) {
                self.static_shadow_dirty = true;
            }
            return Ok(());
        }
        let vertices = self.share(self.device.create_buffer_init(&util::BufferInitDescriptor {
            label: Some("inst_vb"),
            contents: bytemuck::cast_slice(data),
            usage: BufferUsages::VERTEX,
        }));
        let index_buf = self.share(self.device.create_buffer_init(&util::BufferInitDescriptor {
            label: Some("inst_ib"),
            contents: bytemuck::cast_slice(indices),
            usage: BufferUsages::INDEX,
        }));
        let instance_buf =
            self.share(self.device.create_buffer_init(&util::BufferInitDescriptor {
                label: Some("inst_mat"),
                contents: bytemuck::cast_slice(instances),
                usage: BufferUsages::VERTEX | BufferUsages::COPY_DST,
            }));
        let local_bounds = culling::local_mesh_bounds(data, WORLD_VERTEX_FLOATS);
        let world_bounds =
            culling::instanced_chunk_bounds(local_bounds, instances, INSTANCE_FLOATS);
        self.instanced_chunks.insert(
            key,
            InstancedChunk {
                vertices,
                indices: index_buf,
                index_count: indices.len() as u32,
                rich: needs_rich_shader(data),
                instances: instance_buf,
                instance_count,
                pose: None,
                static_start: None,
                local_bounds,
                world_bounds,
            },
        );
        if is_static_shadow_instanced(key) {
            self.static_shadow_dirty = true;
        }
        Ok(())
    }

    pub fn update_instances(&mut self, key: u32, instances: &[f32]) -> Result<(), JsValue> {
        if !instances.len().is_multiple_of(INSTANCE_FLOATS) {
            return Err("invalid instance update".into());
        }
        let explicit_destroy = self.is_webgpu();
        let Some(chunk) = self.instanced_chunks.get_mut(&key) else {
            return Ok(());
        };
        let count = (instances.len() / INSTANCE_FLOATS) as u32;
        let bytes = bytemuck::cast_slice(instances);
        if chunk.static_start.is_some() {
            return Err("replace static cells as a group".into());
        }
        if bytes.len() as u64 > chunk.instances.size() {
            chunk.instances = Shared::new(
                self.device.create_buffer_init(&util::BufferInitDescriptor {
                    label: Some("inst_mat"),
                    contents: bytes,
                    usage: BufferUsages::VERTEX | BufferUsages::COPY_DST,
                }),
                explicit_destroy,
            );
        } else if !bytes.is_empty() {
            self.queue.write_buffer(&chunk.instances, 0, bytes);
        }
        chunk.pose = None;
        chunk.instance_count = count;
        chunk.world_bounds = if count == 0 {
            None
        } else {
            culling::instanced_chunk_bounds(chunk.local_bounds, instances, INSTANCE_FLOATS)
        };
        if is_static_shadow_instanced(key) {
            self.static_shadow_dirty = true;
        }
        Ok(())
    }

    /// One packed transform stream for every moving building part. Each range
    /// starts on an 80-byte instance boundary. A zero count hides a retired pose.
    pub fn update_motion(&mut self, ranges: &[u32], poses: &[f32]) -> Result<(), JsValue> {
        if !ranges.len().is_multiple_of(2) || !poses.len().is_multiple_of(INSTANCE_FLOATS) {
            return Err("invalid motion data".into());
        }
        self.upload_poses(PoseStream::Buildings, ranges, poses)
    }

    pub fn remove_instanced(&mut self, key: u32) {
        if self.instanced_chunks.remove(&key).is_some() && is_static_shadow_instanced(key) {
            self.static_shadow_dirty = true;
        }
    }

    pub fn set_culling(&mut self, enabled: bool) {
        if self.culling_enabled != enabled {
            self.culling_enabled = enabled;
            self.static_shadow_dirty = true;
        }
    }

    pub fn cull_stats(&self) -> Vec<u32> {
        self.cull_stats.to_vec()
    }
}

//! Per-frame live rendering: shadow map, coastal reflection mirror, world, crowd, and effects.
use super::*;

#[wasm_bindgen]
impl Viewer {
    pub fn draw_live(&mut self, frame: &[f32], agents: &[f32]) -> Result<(), JsValue> {
        self.draw_live_crowd(frame, agents, &[], &[]).map(|_| ())
    }

    /// Full live rendering pass: directional shadow map, 4x MSAA textured world,
    /// painterly terrain, instanced woodland/nature, articulated walkers & handcarts
    /// with matching shadows, animated ocean & coastal foam, sky dome, and legacy actors.
    pub fn draw_live_crowd(
        &mut self,
        frame: &[f32],
        agents: &[f32],
        walkers: &[f32],
        carts: &[f32],
    ) -> Result<bool, JsValue> {
        if frame.len() != LIVE_FRAME_FLOATS
            || !agents.len().is_multiple_of(4)
            || !walkers.len().is_multiple_of(FIGURE_INSTANCE_FLOATS)
            || !carts.len().is_multiple_of(FIGURE_INSTANCE_FLOATS)
        {
            return Err("invalid live frame".into());
        }
        self.refresh_lamps();
        let explicit_destroy = self.is_webgpu();
        let upload_dynamic =
            |device: &Device, queue: &Queue, buf: &mut Owned<Buffer>, label: &str, data: &[f32]| {
                let bytes = bytemuck::cast_slice(data);
                if bytes.len() as u64 > buf.size() {
                    *buf = Owned::new(
                        device.create_buffer(&BufferDescriptor {
                            label: Some(label),
                            size: bytes.len().next_power_of_two() as u64,
                            usage: BufferUsages::VERTEX | BufferUsages::COPY_DST,
                            mapped_at_creation: false,
                        }),
                        explicit_destroy,
                    );
                }
                if !bytes.is_empty() {
                    queue.write_buffer(buf, 0, bytes);
                }
            };
        upload_dynamic(
            &self.device,
            &self.queue,
            &mut self.instances,
            "actor_instances",
            agents,
        );
        upload_dynamic(
            &self.device,
            &self.queue,
            &mut self.walker_instances,
            "walker_instances",
            walkers,
        );
        upload_dynamic(
            &self.device,
            &self.queue,
            &mut self.cart_instances,
            "cart_instances",
            carts,
        );
        let mut frame_buf = [0.0f32; LIVE_FRAME_FLOATS];
        frame_buf.copy_from_slice(frame);
        let seconds = frame[51];
        let rebuild_static = !self.culling_enabled
            || self.static_shadow_dirty
            || self
                .cached_shadow_vp
                .is_none_or(|vp| !shadow_vp_reusable(&vp, &frame[32..48]));
        let effective_light_vp: [f32; 16] = if rebuild_static {
            frame[32..48].try_into().unwrap()
        } else {
            self.cached_shadow_vp.unwrap()
        };
        frame_buf[32..48].copy_from_slice(&effective_light_vp);
        self.queue
            .write_buffer(&self.live_frame, 0, bytemuck::cast_slice(&frame_buf));

        let Some(target) = surface::acquire(
            || self.surface.get_current_texture(),
            || self.surface.configure(&self.device, &self.config),
        )?
        else {
            // Flush pending writes even when the window stays occluded.
            self.queue.submit([]);
            return Ok(false);
        };
        let swapchain_view = target.texture.create_view(&Default::default());
        let mut cmd = self.device.create_command_encoder(&Default::default());
        let actor_count = (agents.len() / 4) as u32;
        let walker_count = (walkers.len() / FIGURE_INSTANCE_FLOATS) as u32;
        let cart_count = (carts.len() / FIGURE_INSTANCE_FLOATS) as u32;
        let main_frustum = if self.culling_enabled {
            culling::Frustum::from_vp(&frame[0..16])
        } else {
            culling::Frustum::unbounded()
        };
        let shadow_frustum = if self.culling_enabled {
            culling::Frustum::from_vp(&effective_light_vp)
        } else {
            culling::Frustum::unbounded()
        };
        let sun = [frame[52], frame[53], frame[54]];
        let cam_pos = [frame[48], frame[49], frame[50]];
        let casts_into_view = |bounds| {
            shadow_frustum.intersects_aabb(bounds) && main_frustum.receives_shadow(bounds, sun)
        };
        let mut cull_stats = culling::CullStats::default();
        let seconds_changed = (seconds - self.last_shadow_seconds).abs() > 1e-4;

        // 1. Directional Shadow Map Pass (2048x2048 Depth32Float)
        // On WebGPU, cache static buildings/trees in `static_shadow_tex` so orbiting and
        // steady frames copy the cached depth map and only rasterize dynamic casters.
        if let (true, Some(static_tex), Some(static_view)) = (
            self.culling_enabled,
            &self.static_shadow_tex,
            &self.static_shadow_view,
        ) {
            if rebuild_static {
                let mut sp = cmd.begin_render_pass(&RenderPassDescriptor {
                    label: Some("static_shadow_pass"),
                    color_attachments: &[],
                    depth_stencil_attachment: Some(RenderPassDepthStencilAttachment {
                        view: static_view,
                        depth_ops: Some(Operations {
                            load: LoadOp::Clear(1.0),
                            store: StoreOp::Store,
                        }),
                        stencil_ops: None,
                    }),
                    ..Default::default()
                });
                sp.set_bind_group(0, &self.shadow_group, &[]);
                sp.set_pipeline(&self.shadow_world_pipeline);
                let mut last_vb0 = 0usize;
                let mut last_vb1 = 0usize;
                let mut last_ib = 0usize;
                for chunk in self.world_chunks.values() {
                    if chunk.role != ROLE_OPAQUE || chunk.overview_count == 0 {
                        continue;
                    }
                    let visible = shadow_frustum.intersects_aabb(chunk.bounds);
                    let draw_count = chunk.overview_count;
                    cull_stats.record_shadow_world(visible, draw_count / 3);
                    if !visible {
                        continue;
                    }
                    let vb0 = (&*chunk.vertices as *const Buffer) as usize;
                    let ib = (&*chunk.indices as *const Buffer) as usize;
                    if vb0 != last_vb0 {
                        sp.set_vertex_buffer(0, chunk.vertices.slice(..));
                        last_vb0 = vb0;
                    }
                    if ib != last_ib {
                        sp.set_index_buffer(chunk.indices.slice(..), IndexFormat::Uint32);
                        last_ib = ib;
                    }
                    sp.draw_indexed(chunk.first..chunk.first + draw_count, 0, 0..1);
                }
                if !self.instanced_chunks.is_empty() {
                    sp.set_pipeline(&self.shadow_instanced_pipeline);
                    for (&key, chunk) in &self.instanced_chunks {
                        if chunk.instance_count == 0 || !is_static_shadow_instanced(key) {
                            continue;
                        }
                        let visible = shadow_frustum.intersects_aabb(chunk.world_bounds);
                        cull_stats.record_shadow_instanced(
                            visible,
                            chunk.index_count / 3,
                            chunk.instance_count,
                        );
                        if !visible {
                            continue;
                        }
                        let (buffer, start) = self.instances(chunk);
                        let vb0 = (&*chunk.vertices as *const Buffer) as usize;
                        let vb1 = (buffer as *const Buffer) as usize;
                        let ib = (&*chunk.indices as *const Buffer) as usize;
                        if vb0 != last_vb0 {
                            sp.set_vertex_buffer(0, chunk.vertices.slice(..));
                            last_vb0 = vb0;
                        }
                        if vb1 != last_vb1 {
                            sp.set_vertex_buffer(1, buffer.slice(..));
                            last_vb1 = vb1;
                        }
                        if ib != last_ib {
                            sp.set_index_buffer(chunk.indices.slice(..), IndexFormat::Uint32);
                            last_ib = ib;
                        }
                        sp.draw_indexed(
                            0..chunk.index_count,
                            0,
                            start..start + chunk.instance_count,
                        );
                    }
                }
                self.static_shadow_dirty = false;
                self.cached_shadow_vp = Some(effective_light_vp);
            }

            // Refresh dynamic shadows at 30 Hz when zoomed in tightly so walking shadows stay locked to boots.
            let shadow_cadence: u32 = if frame[79] < 0.018 { 1 } else { 3 };
            let draw_dynamic_shadow =
                rebuild_static || (seconds_changed && self.shadow_frame_counter >= shadow_cadence);
            if draw_dynamic_shadow {
                cmd.copy_texture_to_texture(
                    TexelCopyTextureInfo {
                        texture: static_tex,
                        mip_level: 0,
                        origin: Origin3d::ZERO,
                        aspect: TextureAspect::All,
                    },
                    TexelCopyTextureInfo {
                        texture: &self.shadow_tex,
                        mip_level: 0,
                        origin: Origin3d::ZERO,
                        aspect: TextureAspect::All,
                    },
                    self.shadow_tex.size(),
                );
                let mut sp = cmd.begin_render_pass(&RenderPassDescriptor {
                    label: Some("shadow_pass"),
                    color_attachments: &[],
                    depth_stencil_attachment: Some(RenderPassDepthStencilAttachment {
                        view: &self.shadow_view,
                        depth_ops: Some(Operations {
                            load: LoadOp::Load,
                            store: StoreOp::Store,
                        }),
                        stencil_ops: None,
                    }),
                    ..Default::default()
                });
                sp.set_bind_group(0, &self.shadow_group, &[]);
                let mut last_vb0 = 0usize;
                let mut last_vb1 = 0usize;
                let mut last_ib = 0usize;
                if !self.instanced_chunks.is_empty() {
                    sp.set_pipeline(&self.shadow_instanced_pipeline);
                    for (&key, chunk) in &self.instanced_chunks {
                        if chunk.instance_count == 0
                            || is_static_shadow_instanced(key)
                            || !casts_shadow_instanced(key)
                        {
                            continue;
                        }
                        let visible = casts_into_view(chunk.world_bounds);
                        cull_stats.record_shadow_instanced(
                            visible,
                            chunk.index_count / 3,
                            chunk.instance_count,
                        );
                        if !visible {
                            continue;
                        }
                        let (buffer, start) = self.instances(chunk);
                        let vb0 = (&*chunk.vertices as *const Buffer) as usize;
                        let vb1 = (buffer as *const Buffer) as usize;
                        let ib = (&*chunk.indices as *const Buffer) as usize;
                        if vb0 != last_vb0 {
                            sp.set_vertex_buffer(0, chunk.vertices.slice(..));
                            last_vb0 = vb0;
                        }
                        if vb1 != last_vb1 {
                            sp.set_vertex_buffer(1, buffer.slice(..));
                            last_vb1 = vb1;
                        }
                        if ib != last_ib {
                            sp.set_index_buffer(chunk.indices.slice(..), IndexFormat::Uint32);
                            last_ib = ib;
                        }
                        sp.draw_indexed(
                            0..chunk.index_count,
                            0,
                            start..start + chunk.instance_count,
                        );
                    }
                }
                if actor_count > 0 {
                    sp.set_pipeline(&self.shadow_actor_pipeline);
                    sp.set_vertex_buffer(0, self.instances.slice(..));
                    sp.draw(0..72, 0..actor_count);
                }
                if walker_count > 0 {
                    sp.set_pipeline(&self.shadow_walker_pipeline);
                    sp.set_vertex_buffer(0, self.walker_vertices.slice(..));
                    sp.set_vertex_buffer(1, self.walker_instances.slice(..));
                    sp.set_index_buffer(self.walker_indices.slice(..), IndexFormat::Uint32);
                    sp.draw_indexed(0..self.walker_index_count, 0, 0..walker_count);
                }
                if cart_count > 0 {
                    sp.set_pipeline(&self.shadow_cart_pipeline);
                    sp.set_vertex_buffer(0, self.cart_vertices.slice(..));
                    sp.set_vertex_buffer(1, self.cart_instances.slice(..));
                    sp.set_index_buffer(self.cart_indices.slice(..), IndexFormat::Uint32);
                    sp.draw_indexed(0..self.cart_index_count, 0, 0..cart_count);
                }
                if let Some(fx) = &self.effects {
                    fx.draw_shadows(&mut sp);
                }
                self.shadow_frame_counter = 0;
                self.last_shadow_seconds = seconds;
            } else {
                self.shadow_frame_counter = self.shadow_frame_counter.saturating_add(1);
            }
        } else {
            let shadow_cadence: u32 = if frame[79] < 0.018 { 1 } else { 3 };
            let run_shadow = !self.culling_enabled
                || rebuild_static
                || (seconds_changed && self.shadow_frame_counter >= shadow_cadence);
            if run_shadow {
                let mut sp = cmd.begin_render_pass(&RenderPassDescriptor {
                    label: Some("shadow_pass"),
                    color_attachments: &[],
                    depth_stencil_attachment: Some(RenderPassDepthStencilAttachment {
                        view: &self.shadow_view,
                        depth_ops: Some(Operations {
                            load: LoadOp::Clear(1.0),
                            store: StoreOp::Store,
                        }),
                        stencil_ops: None,
                    }),
                    ..Default::default()
                });
                sp.set_bind_group(0, &self.shadow_group, &[]);

                sp.set_pipeline(&self.shadow_world_pipeline);
                let mut last_vb0 = 0usize;
                let mut last_vb1 = 0usize;
                let mut last_ib = 0usize;
                for chunk in self.world_chunks.values() {
                    if chunk.role != ROLE_OPAQUE || chunk.overview_count == 0 {
                        continue;
                    }
                    let visible = casts_into_view(chunk.bounds);
                    let draw_count = chunk.overview_count;
                    cull_stats.record_shadow_world(visible, draw_count / 3);
                    if !visible {
                        continue;
                    }
                    let vb0 = (&*chunk.vertices as *const Buffer) as usize;
                    let ib = (&*chunk.indices as *const Buffer) as usize;
                    if vb0 != last_vb0 {
                        sp.set_vertex_buffer(0, chunk.vertices.slice(..));
                        last_vb0 = vb0;
                    }
                    if ib != last_ib {
                        sp.set_index_buffer(chunk.indices.slice(..), IndexFormat::Uint32);
                        last_ib = ib;
                    }
                    sp.draw_indexed(chunk.first..chunk.first + draw_count, 0, 0..1);
                }

                if !self.instanced_chunks.is_empty() {
                    sp.set_pipeline(&self.shadow_instanced_pipeline);
                    for (&key, chunk) in &self.instanced_chunks {
                        if chunk.instance_count == 0 || !casts_shadow_instanced(key) {
                            continue;
                        }
                        let visible = casts_into_view(chunk.world_bounds);
                        cull_stats.record_shadow_instanced(
                            visible,
                            chunk.index_count / 3,
                            chunk.instance_count,
                        );
                        if !visible {
                            continue;
                        }
                        let (buffer, start) = self.instances(chunk);
                        let vb0 = (&*chunk.vertices as *const Buffer) as usize;
                        let vb1 = (buffer as *const Buffer) as usize;
                        let ib = (&*chunk.indices as *const Buffer) as usize;
                        if vb0 != last_vb0 {
                            sp.set_vertex_buffer(0, chunk.vertices.slice(..));
                            last_vb0 = vb0;
                        }
                        if vb1 != last_vb1 {
                            sp.set_vertex_buffer(1, buffer.slice(..));
                            last_vb1 = vb1;
                        }
                        if ib != last_ib {
                            sp.set_index_buffer(chunk.indices.slice(..), IndexFormat::Uint32);
                            last_ib = ib;
                        }
                        sp.draw_indexed(
                            0..chunk.index_count,
                            0,
                            start..start + chunk.instance_count,
                        );
                    }
                }

                if actor_count > 0 {
                    sp.set_pipeline(&self.shadow_actor_pipeline);
                    sp.set_vertex_buffer(0, self.instances.slice(..));
                    sp.draw(0..72, 0..actor_count);
                }

                if walker_count > 0 {
                    sp.set_pipeline(&self.shadow_walker_pipeline);
                    sp.set_vertex_buffer(0, self.walker_vertices.slice(..));
                    sp.set_vertex_buffer(1, self.walker_instances.slice(..));
                    sp.set_index_buffer(self.walker_indices.slice(..), IndexFormat::Uint32);
                    sp.draw_indexed(0..self.walker_index_count, 0, 0..walker_count);
                }

                if cart_count > 0 {
                    sp.set_pipeline(&self.shadow_cart_pipeline);
                    sp.set_vertex_buffer(0, self.cart_vertices.slice(..));
                    sp.set_vertex_buffer(1, self.cart_instances.slice(..));
                    sp.set_index_buffer(self.cart_indices.slice(..), IndexFormat::Uint32);
                    sp.draw_indexed(0..self.cart_index_count, 0, 0..cart_count);
                }

                if let Some(fx) = &self.effects {
                    fx.draw_shadows(&mut sp);
                }
                self.static_shadow_dirty = false;
                self.cached_shadow_vp = Some(effective_light_vp);
                self.shadow_frame_counter = 0;
                self.last_shadow_seconds = seconds;
            } else {
                self.shadow_frame_counter = self.shadow_frame_counter.saturating_add(1);
            }
        }

        self.waves.draw(&self.queue, &mut cmd, seconds);
        if let Some(sea) = &self.ocean {
            sea.reflect(self, &mut cmd, walker_count, cart_count, cam_pos);
        }

        // 2. Main Color Pass (4x MSAA when supported, 1x fallback otherwise)
        {
            let target = self.post.as_ref().map_or(&swapchain_view, |post| &post.scene);
            let (color_view, resolve_target, color_store) = match &self.msaa_color {
                Some(msaa) => (&**msaa, Some(target), StoreOp::Discard),
                None => (target, None, StoreOp::Store),
            };
            let mut pass = cmd.begin_render_pass(&RenderPassDescriptor {
                label: Some("main_pass"),
                color_attachments: &[Some(RenderPassColorAttachment {
                    view: color_view,
                    depth_slice: None,
                    resolve_target,
                    ops: Operations {
                        load: LoadOp::Clear(Color {
                            r: f64::from(frame[76]),
                            g: f64::from(frame[77]),
                            b: f64::from(frame[78]),
                            a: 1.0,
                        }),
                        store: color_store,
                    },
                })],
                depth_stencil_attachment: Some(RenderPassDepthStencilAttachment {
                    view: &self.msaa_depth,
                    depth_ops: Some(Operations {
                        load: LoadOp::Clear(1.0),
                        // Ambient occlusion reads the depth afterwards.
                        store: if self.post.is_some() && self.is_webgpu() {
                            StoreOp::Store
                        } else {
                            StoreOp::Discard
                        },
                    }),
                    stencil_ops: None,
                }),
                ..Default::default()
            });
            pass.set_bind_group(0, &self.live_group, &[]);
            let mut last_vb0 = 0usize;
            let mut last_vb1 = 0usize;
            let mut last_ib = 0usize;

            // Opaque buildings, roads, piers, sites
            let street_tour = frame[119] > 0.0;
            let mut last_rich = None;
            for chunk in self.world_chunks.values() {
                if chunk.role != ROLE_OPAQUE && chunk.role != ROLE_ROAD {
                    continue;
                }
                let visible = main_frustum.intersects_aabb(chunk.bounds);
                let draw_count = if visible { chunk.lod_count(cam_pos) } else { 0 };
                cull_stats.record_main_world(
                    visible,
                    if visible {
                        draw_count / 3
                    } else {
                        chunk.count / 3
                    },
                );
                if !visible || draw_count == 0 {
                    continue;
                }
                if last_rich != Some(chunk.rich) {
                    pass.set_pipeline(match (street_tour, chunk.rich) {
                        (true, _) => &self.street_world_pipeline,
                        (_, true) => &self.world_pipeline,
                        (_, false) => &self.house_pipeline,
                    });
                    last_rich = Some(chunk.rich);
                }
                let vb0 = (&*chunk.vertices as *const Buffer) as usize;
                let ib = (&*chunk.indices as *const Buffer) as usize;
                if vb0 != last_vb0 {
                    pass.set_vertex_buffer(0, chunk.vertices.slice(..));
                    last_vb0 = vb0;
                }
                if ib != last_ib {
                    pass.set_index_buffer(chunk.indices.slice(..), IndexFormat::Uint32);
                    last_ib = ib;
                }
                pass.draw_indexed(chunk.first..chunk.first + draw_count, 0, 0..1);
            }

            // Instanced forest trees, nature details, trader ship
            if !self.instanced_chunks.is_empty() {
                last_rich = None;
                for (&key, chunk) in &self.instanced_chunks {
                    if chunk.instance_count == 0 || is_leaves(key) {
                        continue;
                    }
                    let visible = main_frustum.intersects_aabb(chunk.world_bounds);
                    cull_stats.record_main_instanced(
                        visible,
                        chunk.index_count / 3,
                        chunk.instance_count,
                    );
                    if !visible {
                        continue;
                    }
                    if last_rich != Some(chunk.rich) {
                        pass.set_pipeline(match (street_tour, chunk.rich) {
                            (true, _) => &self.street_instanced_pipeline,
                            (_, true) => &self.instanced_pipeline,
                            (_, false) => &self.prop_pipeline,
                        });
                        last_rich = Some(chunk.rich);
                    }
                    let (buffer, start) = self.instances(chunk);
                    let vb0 = (&*chunk.vertices as *const Buffer) as usize;
                    let vb1 = (buffer as *const Buffer) as usize;
                    let ib = (&*chunk.indices as *const Buffer) as usize;
                    if vb0 != last_vb0 {
                        pass.set_vertex_buffer(0, chunk.vertices.slice(..));
                        last_vb0 = vb0;
                    }
                    if vb1 != last_vb1 {
                        pass.set_vertex_buffer(1, buffer.slice(..));
                        last_vb1 = vb1;
                    }
                    if ib != last_ib {
                        pass.set_index_buffer(chunk.indices.slice(..), IndexFormat::Uint32);
                        last_ib = ib;
                    }
                    pass.draw_indexed(0..chunk.index_count, 0, start..start + chunk.instance_count);
                }
            }

            self.grass.draw(&mut pass, &main_frustum, cam_pos);

            // Leaves on every crown, after the solid scene has filled the depth buffer
            pass.set_pipeline(&self.leaves_pipeline);
            for chunk in self.world_chunks.values() {
                if chunk.role != ROLE_LEAVES {
                    continue;
                }
                let visible = main_frustum.intersects_aabb(chunk.bounds);
                cull_stats.record_main_world(visible, chunk.count / 3);
                if !visible {
                    continue;
                }
                pass.set_vertex_buffer(0, chunk.vertices.slice(..));
                pass.set_index_buffer(chunk.indices.slice(..), IndexFormat::Uint32);
                pass.draw_indexed(chunk.first..chunk.first + chunk.count, 0, 0..1);
            }
            (last_vb0, last_ib) = (0, 0);
            if !self.instanced_chunks.is_empty() {
                pass.set_pipeline(&self.leaves_instanced_pipeline);
                let still = self.instanced_chunks.range(LEAF_START..NATURE_NO_SHADOW_END);
                let moving = self.instanced_chunks.range(MOVING_LEAF_START..MOVING_LEAF_END);
                for (_, chunk) in still.chain(moving) {
                    if chunk.instance_count == 0 {
                        continue;
                    }
                    let visible = main_frustum.intersects_aabb(chunk.world_bounds);
                    cull_stats.record_main_instanced(
                        visible,
                        chunk.index_count / 3,
                        chunk.instance_count,
                    );
                    if !visible {
                        continue;
                    }
                    let (buffer, start) = self.instances(chunk);
                    let vb0 = (&*chunk.vertices as *const Buffer) as usize;
                    let vb1 = (buffer as *const Buffer) as usize;
                    let ib = (&*chunk.indices as *const Buffer) as usize;
                    if vb0 != last_vb0 {
                        pass.set_vertex_buffer(0, chunk.vertices.slice(..));
                        last_vb0 = vb0;
                    }
                    if vb1 != last_vb1 {
                        pass.set_vertex_buffer(1, buffer.slice(..));
                        last_vb1 = vb1;
                    }
                    if ib != last_ib {
                        pass.set_index_buffer(chunk.indices.slice(..), IndexFormat::Uint32);
                        last_ib = ib;
                    }
                    pass.draw_indexed(0..chunk.index_count, 0, start..start + chunk.instance_count);
                }
            }

            // The ground is the dearest surface. Drawn after everything that stands on
            // it, it only shades the pixels that stay in sight.
            pass.set_pipeline(&self.terrain_pipeline);
            for chunk in self.world_chunks.values() {
                if chunk.role != ROLE_TERRAIN {
                    continue;
                }
                let visible = main_frustum.intersects_aabb(chunk.bounds);
                cull_stats.record_main_world(visible, chunk.count / 3);
                if !visible {
                    continue;
                }
                let vb0 = (&*chunk.vertices as *const Buffer) as usize;
                let ib = (&*chunk.indices as *const Buffer) as usize;
                if vb0 != last_vb0 {
                    pass.set_vertex_buffer(0, chunk.vertices.slice(..));
                    last_vb0 = vb0;
                }
                if ib != last_ib {
                    pass.set_index_buffer(chunk.indices.slice(..), IndexFormat::Uint32);
                    last_ib = ib;
                }
                pass.draw_indexed(chunk.first..chunk.first + chunk.count, 0, 0..1);
            }

            // Articulated walkers (per-frame poses, wardrobe, carried props & shadows)
            if walker_count > 0 {
                pass.set_pipeline(&self.walker_pipeline);
                pass.set_vertex_buffer(0, self.walker_vertices.slice(..));
                pass.set_vertex_buffer(1, self.walker_instances.slice(..));
                pass.set_index_buffer(self.walker_indices.slice(..), IndexFormat::Uint32);
                pass.draw_indexed(0..self.walker_index_count, 0, 0..walker_count);
            }

            // Articulated freight handcarts & pushers (rolling wheels, cargo & shadows)
            if cart_count > 0 {
                pass.set_pipeline(&self.cart_pipeline);
                pass.set_vertex_buffer(0, self.cart_vertices.slice(..));
                pass.set_vertex_buffer(1, self.cart_instances.slice(..));
                pass.set_index_buffer(self.cart_indices.slice(..), IndexFormat::Uint32);
                pass.draw_indexed(0..self.cart_index_count, 0, 0..cart_count);
            }

            // Dynamic actors (windmill sails, placement pads, fallback conifers)
            if actor_count > 0 {
                pass.set_pipeline(&self.live_actor_pipeline);
                pass.set_vertex_buffer(0, self.instances.slice(..));
                pass.draw(0..72, 0..actor_count);
            }

            if let Some(fx) = &self.effects {
                fx.draw(&mut pass, true);
            }

            // Sky dome (fills only uncovered background pixels at depth == 1.0)
            pass.set_pipeline(&self.sky_pipeline);
            pass.draw(0..3, 0..1);

            // Animated coastal ocean (alpha-blended, depth-tested against terrain)
            if let Some(sea) = &self.ocean {
                pass.set_bind_group(1, &sea.group, &[]);
            }
            pass.set_pipeline(
                self.ocean
                    .as_ref()
                    .map_or(&self.water_pipeline, |sea| &sea.water),
            );
            for chunk in self.world_chunks.values() {
                if chunk.role != ROLE_WATER {
                    continue;
                }
                let visible = main_frustum.intersects_aabb(chunk.bounds);
                cull_stats.record_main_world(visible, chunk.count / 3);
                if !visible {
                    continue;
                }
                pass.set_vertex_buffer(0, chunk.vertices.slice(..));
                pass.set_index_buffer(chunk.indices.slice(..), IndexFormat::Uint32);
                pass.draw_indexed(chunk.first..chunk.first + chunk.count, 0, 0..1);
            }

            // Coastal surf foam & ripple ribbons (alpha-blended, depth write off)
            if self.ocean.is_none() {
                pass.set_pipeline(&self.foam_pipeline);
                for chunk in self.world_chunks.values() {
                    if chunk.role != ROLE_FOAM {
                        continue;
                    }
                    let visible = main_frustum.intersects_aabb(chunk.bounds);
                    cull_stats.record_main_world(visible, chunk.count / 3);
                    if !visible {
                        continue;
                    }
                    pass.set_vertex_buffer(0, chunk.vertices.slice(..));
                    pass.set_index_buffer(chunk.indices.slice(..), IndexFormat::Uint32);
                    pass.draw_indexed(chunk.first..chunk.first + chunk.count, 0, 0..1);
                }
            }
            if let Some(fx) = &self.effects {
                fx.draw(&mut pass, false);
            }
        }

        if let Some(post) = &self.post {
            post.draw(&self.queue, &mut cmd, &frame_buf, &swapchain_view);
        }
        self.cull_stats = cull_stats;
        self.queue.submit([cmd.finish()]);
        self.queue.present(target);
        Ok(true)
    }

}

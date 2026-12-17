//! Short-lived scene effects. The host submits one packed instance buffer and
//! ordered draw list per frame. A moving mesh reuses its vertex/index buffers.
use super::*;

const VERTEX: usize = 12;
const INSTANCE: usize = 24;
const DRAW: usize = 6;

// The low two bits select a pipeline. Only triangle meshes may cast shadows.
const PIPELINE: u32 = 3;
const CASTS: u32 = 4;
const OFFSCREEN: u32 = 8;

struct Mesh {
    vertices: Owned<Buffer>,
    indices: Owned<Buffer>,
    count: u32,
}

pub(super) struct Effects {
    meshes: BTreeMap<u32, Mesh>,
    poses: Owned<Buffer>,
    draws: Vec<u32>,
    pipelines: [RenderPipeline; 4],
    shadow: RenderPipeline,
    mirror: RenderPipeline,
}

fn stream_buffer(device: &Device, size: u64) -> Buffer {
    device.create_buffer(&BufferDescriptor {
        label: Some("effect stream"),
        size: size.max(16).next_power_of_two(),
        usage: BufferUsages::VERTEX | BufferUsages::COPY_DST,
        mapped_at_creation: false,
    })
}

#[wasm_bindgen]
impl Viewer {
    pub fn init_effects(&mut self) {
        let device = &self.device;
        let module = device.create_shader_module(ShaderModuleDescriptor {
            label: Some("island effects"),
            source: ShaderSource::Wgsl(
                concat!(
                    include_str!("shaders/common.wgsl"),
                    "\n",
                    include_str!("shaders/effects.wgsl")
                )
                .into(),
            ),
        });
        let layout = device.create_pipeline_layout(&PipelineLayoutDescriptor {
            label: Some("effect layout"),
            bind_group_layouts: &[Some(&self.live_layout)],
            immediate_size: 0,
        });
        let mesh = vertex_attr_array![0=>Float32x3,1=>Float32x3,2=>Float32x2,3=>Float32x4];
        let pose = vertex_attr_array![4=>Float32x4,5=>Float32x4,6=>Float32x4,7=>Float32x4,8=>Float32x4,9=>Float32x4];
        let buffers = [
            Some(VertexBufferLayout {
                array_stride: VERTEX as u64 * 4,
                step_mode: VertexStepMode::Vertex,
                attributes: &mesh,
            }),
            Some(VertexBufferLayout {
                array_stride: INSTANCE as u64 * 4,
                step_mode: VertexStepMode::Instance,
                attributes: &pose,
            }),
        ];
        let pipeline = |vs, fs, topology, opaque, samples| {
            device.create_render_pipeline(&RenderPipelineDescriptor {
                label: Some(fs),
                layout: Some(&layout),
                vertex: VertexState {
                    module: &module,
                    entry_point: Some(vs),
                    compilation_options: Default::default(),
                    buffers: &buffers,
                },
                fragment: Some(FragmentState {
                    module: &module,
                    entry_point: Some(fs),
                    compilation_options: Default::default(),
                    targets: &[Some(ColorTargetState {
                        format: self.config.format,
                        blend: if opaque {
                            None
                        } else {
                            Some(BlendState::PREMULTIPLIED_ALPHA_BLENDING)
                        },
                        write_mask: ColorWrites::ALL,
                    })],
                }),
                depth_stencil: Some(DepthStencilState {
                    format: TextureFormat::Depth24Plus,
                    depth_write_enabled: Some(opaque),
                    depth_compare: Some(CompareFunction::LessEqual),
                    stencil: Default::default(),
                    bias: Default::default(),
                }),
                primitive: PrimitiveState {
                    topology,
                    cull_mode: None,
                    ..Default::default()
                },
                multisample: MultisampleState {
                    count: samples,
                    ..Default::default()
                },
                multiview_mask: None,
                cache: None,
            })
        };
        let sample_count = self.sample_count;
        let surface =
            |topology, opaque| pipeline("vs_effect", "fs_effect", topology, opaque, sample_count);
        // Match the other casters, including their bind group and depth bias.
        let shadow_layout = device.create_pipeline_layout(&PipelineLayoutDescriptor {
            label: Some("effect shadow layout"),
            bind_group_layouts: &[Some(&self.shadow_world_pipeline.get_bind_group_layout(0))],
            immediate_size: 0,
        });
        let shadow = device.create_render_pipeline(&RenderPipelineDescriptor {
            label: Some("effect shadows"),
            layout: Some(&shadow_layout),
            vertex: VertexState {
                module: &module,
                entry_point: Some("vs_shadow_effect"),
                compilation_options: Default::default(),
                buffers: &buffers,
            },
            fragment: None,
            depth_stencil: Some(DepthStencilState {
                format: TextureFormat::Depth32Float,
                depth_write_enabled: Some(true),
                depth_compare: Some(CompareFunction::LessEqual),
                stencil: Default::default(),
                bias: DepthBiasState {
                    constant: 1,
                    slope_scale: 1.25,
                    clamp: 0.0,
                },
            }),
            primitive: Default::default(),
            multisample: Default::default(),
            multiview_mask: None,
            cache: None,
        });
        let explicit_destroy = self.is_webgpu();
        self.effects = Some(Effects {
            meshes: BTreeMap::new(),
            poses: Owned::new(stream_buffer(device, 4096), explicit_destroy),
            draws: Vec::new(),
            pipelines: [
                surface(PrimitiveTopology::TriangleList, true),
                surface(PrimitiveTopology::TriangleList, false),
                surface(PrimitiveTopology::LineList, false),
                pipeline(
                    "vs_point",
                    "fs_point",
                    PrimitiveTopology::TriangleList,
                    false,
                    sample_count,
                ),
            ],
            shadow,
            mirror: pipeline(
                "vs_effect_mirror",
                "fs_effect_mirror",
                PrimitiveTopology::TriangleList,
                true,
                1,
            ),
        });
    }

    pub fn effect_mesh(
        &mut self,
        id: u32,
        vertices: &[f32],
        indices: &[u32],
    ) -> Result<(), JsValue> {
        let explicit_destroy = self.is_webgpu();
        let fx = self.effects.as_mut().ok_or("effects not initialized")?;
        if vertices.is_empty() {
            fx.meshes.remove(&id);
            return Ok(());
        }
        if !vertices.len().is_multiple_of(VERTEX) {
            return Err("invalid effect vertices".into());
        }
        let data: &[u8] = bytemuck::cast_slice(vertices);
        if !indices.is_empty() {
            if indices
                .iter()
                .any(|&v| v as usize >= vertices.len() / VERTEX)
            {
                return Err("invalid effect index".into());
            }
            fx.meshes.insert(
                id,
                Mesh {
                    vertices: Owned::new(
                        stream_buffer(&self.device, data.len() as u64),
                        explicit_destroy,
                    ),
                    indices: Owned::new(
                        self.device.create_buffer_init(&util::BufferInitDescriptor {
                            label: Some("effect triangles"),
                            contents: bytemuck::cast_slice(indices),
                            usage: BufferUsages::INDEX,
                        }),
                        explicit_destroy,
                    ),
                    count: indices.len() as u32,
                },
            );
        }
        let mesh = fx.meshes.get(&id).ok_or("unknown effect geometry")?;
        if data.len() as u64 > mesh.vertices.size() {
            return Err("effect mesh grew without indices".into());
        }
        self.queue.write_buffer(&mesh.vertices, 0, data);
        Ok(())
    }

    pub fn effect_frame(
        &mut self,
        instances: &[f32],
        draws: &[u32],
        lamp: &[f32],
    ) -> Result<(), JsValue> {
        let explicit_destroy = self.is_webgpu();
        let fx = self.effects.as_mut().ok_or("effects not initialized")?;
        if lamp.len() != 4
            || !instances.len().is_multiple_of(INSTANCE)
            || !draws.len().is_multiple_of(DRAW)
        {
            return Err("invalid effect frame".into());
        }
        self.queue.write_buffer(
            &self.live_frame,
            (LIVE_FRAME_FLOATS * 4) as u64,
            bytemuck::cast_slice(lamp),
        );
        fx.draws.clear();
        for draw in draws.chunks_exact(DRAW) {
            let [id, kind, base, count, start, len] = draw.try_into().unwrap();
            let mesh = fx.meshes.get(&id).ok_or("unknown effect mesh")?;
            if !valid_draw(
                kind,
                base,
                count,
                start,
                len,
                instances.len() / INSTANCE,
                mesh.count,
            ) {
                return Err("effect draw out of bounds".into());
            }
        }
        fx.draws.extend_from_slice(draws);
        let data: &[u8] = bytemuck::cast_slice(instances);
        if data.len() as u64 > fx.poses.size() {
            fx.poses = Owned::new(
                stream_buffer(&self.device, data.len() as u64),
                explicit_destroy,
            );
        }
        if !data.is_empty() {
            self.queue.write_buffer(&fx.poses, 0, data);
        }
        Ok(())
    }
}

fn valid_draw(
    kind: u32,
    base: u32,
    count: u32,
    start: u32,
    len: u32,
    poses: usize,
    indices: u32,
) -> bool {
    (kind < CASTS
        || kind <= (PIPELINE | CASTS | OFFSCREEN) && kind & CASTS != 0 && kind & PIPELINE < 2)
        && base
            .checked_add(count)
            .is_some_and(|end| end as usize <= poses)
        && start.checked_add(len).is_some_and(|end| end <= indices)
}

impl Effects {
    pub(super) fn draw(&self, pass: &mut RenderPass<'_>, opaque: bool) {
        self.submit(pass, |kind| {
            let pipeline = kind & PIPELINE;
            (kind & OFFSCREEN == 0 && opaque == (pipeline == 0))
                .then(|| &self.pipelines[pipeline as usize])
        });
    }

    /// Like Three.js, a translucent mesh with castShadow throws a solid shadow.
    pub(super) fn draw_shadows(&self, pass: &mut RenderPass<'_>) {
        self.submit(pass, |kind| (kind & CASTS != 0).then_some(&self.shadow));
    }

    /// Draw opaque effects into a single-sampled mirror with a Depth24Plus buffer.
    /// The caller binds `live_group` at group zero. Offscreen shadow casters are
    /// included because their reflections may be visible.
    pub(super) fn draw_mirror(&self, pass: &mut RenderPass<'_>) {
        self.submit(pass, |kind| (kind & PIPELINE == 0).then_some(&self.mirror));
    }

    fn submit<'a>(
        &'a self,
        pass: &mut RenderPass<'_>,
        choose: impl Fn(u32) -> Option<&'a RenderPipeline>,
    ) {
        let mut last = None;
        for draw in self.draws.chunks_exact(DRAW) {
            let [id, kind, base, count, start, len]: [u32; DRAW] = draw.try_into().unwrap();
            let Some(pipeline) = choose(kind) else {
                continue;
            };
            if last != Some(pipeline) {
                pass.set_pipeline(pipeline);
                pass.set_vertex_buffer(1, self.poses.slice(..));
                last = Some(pipeline);
            }
            let mesh = &self.meshes[&id];
            pass.set_vertex_buffer(0, mesh.vertices.slice(..));
            pass.set_index_buffer(mesh.indices.slice(..), IndexFormat::Uint32);
            pass.draw_indexed(start..start + len, 0, base..base + count);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_stale_effect_ranges_and_overflows() {
        assert!(valid_draw(2, 1, 3, 10, 4, 4, 14));
        assert!(valid_draw(CASTS, 0, 1, 0, 3, 1, 3));
        assert!(valid_draw(1 | CASTS | OFFSCREEN, 0, 1, 0, 3, 1, 3));
        assert!(!valid_draw(OFFSCREEN, 0, 1, 0, 3, 1, 3));
        assert!(!valid_draw(3 | CASTS, 0, 1, 0, 3, 1, 3));
        assert!(!valid_draw(16 | CASTS, 0, 1, 0, 3, 1, 3));
        assert!(!valid_draw(0, 1, 2, 0, 3, 2, 3));
        assert!(!valid_draw(1, 0, 1, u32::MAX, 2, 1, 6));
    }
}

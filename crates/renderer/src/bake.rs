//! Paints tileable ground, foliage, foam and cloud textures on the GPU at startup.
use super::*;

/// The painter of each layer. Both meadows share one.
const PAINTERS: [&str; 9] = [
    "fs_noise", "fs_foam", "fs_grass", "fs_grass", "fs_litter", "fs_sand", "fs_rock", "fs_leaves", "fs_needles",
];

const SHRINK: &str = "
@group(0) @binding(0) var larger: texture_2d<f32>;
@group(0) @binding(1) var smooth_sampler: sampler;
struct Screen { @builtin(position) at: vec4f, @location(0) uv: vec2f };
@vertex fn vs_shrink(@builtin(vertex_index) i: u32) -> Screen {
    let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
    return Screen(vec4f(p * 2. - 1., 0., 1.), vec2f(p.x, 1. - p.y));
}
@fragment fn fs_shrink(i: Screen) -> @location(0) vec4f {
    return textureSampleLevel(larger, smooth_sampler, i.uv, 0.);
}
";

/// Halves a texture into its next mip. The wave simulation uses it every frame.
pub(super) struct Shrink {
    pipeline: RenderPipeline,
    layout: BindGroupLayout,
    sampler: Sampler,
}

impl Shrink {
    pub fn new(device: &Device, format: TextureFormat) -> Self {
        let module = device.create_shader_module(ShaderModuleDescriptor {
            label: Some("shrink"),
            source: ShaderSource::Wgsl(SHRINK.into()),
        });
        let pipeline = screen_pipeline(device, &module, "vs_shrink", "fs_shrink", format);
        Self {
            layout: pipeline.get_bind_group_layout(0),
            pipeline,
            sampler: device.create_sampler(&SamplerDescriptor {
                mag_filter: FilterMode::Linear,
                min_filter: FilterMode::Linear,
                ..Default::default()
            }),
        }
    }

    /// Bind groups for filling every level of a chain from the one before it.
    pub fn chain(&self, device: &Device, levels: &[TextureView]) -> Vec<BindGroup> {
        let above = &levels[..levels.len() - 1];
        above.iter().map(|level| self.group(device, level)).collect()
    }

    pub fn fill(&self, cmd: &mut CommandEncoder, chain: &[BindGroup], levels: &[TextureView]) {
        for (group, to) in chain.iter().zip(&levels[1..]) {
            screen_pass(cmd, &self.pipeline, group, to);
        }
    }

    fn group(&self, device: &Device, from: &TextureView) -> BindGroup {
        device.create_bind_group(&BindGroupDescriptor {
            label: Some("shrink"),
            layout: &self.layout,
            entries: &[
                BindGroupEntry {
                    binding: 0,
                    resource: BindingResource::TextureView(from),
                },
                BindGroupEntry {
                    binding: 1,
                    resource: BindingResource::Sampler(&self.sampler),
                },
            ],
        })
    }
}

/// One view per mip level, for rendering into them in turn.
pub(super) fn mip_views(texture: &Texture) -> Vec<TextureView> {
    (0..texture.mip_level_count())
        .map(|mip| {
            texture.create_view(&TextureViewDescriptor {
                base_mip_level: mip,
                mip_level_count: Some(1),
                ..Default::default()
            })
        })
        .collect()
}

pub(super) fn screen_pipeline(
    device: &Device,
    module: &ShaderModule,
    vs: &str,
    fs: &str,
    format: TextureFormat,
) -> RenderPipeline {
    device.create_render_pipeline(&RenderPipelineDescriptor {
        label: Some(fs),
        layout: None,
        vertex: VertexState {
            module,
            entry_point: Some(vs),
            buffers: &[],
            compilation_options: Default::default(),
        },
        fragment: Some(FragmentState {
            module,
            entry_point: Some(fs),
            compilation_options: Default::default(),
            targets: &[Some(format.into())],
        }),
        primitive: Default::default(),
        depth_stencil: None,
        multisample: Default::default(),
        multiview_mask: None,
        cache: None,
    })
}

pub(super) fn screen_pass(
    cmd: &mut CommandEncoder,
    pipeline: &RenderPipeline,
    group: &BindGroup,
    to: &TextureView,
) {
    let mut pass = cmd.begin_render_pass(&RenderPassDescriptor {
        label: Some("screen"),
        color_attachments: &[Some(RenderPassColorAttachment {
            view: to,
            depth_slice: None,
            resolve_target: None,
            ops: Operations {
                load: LoadOp::Clear(Color::TRANSPARENT),
                store: StoreOp::Store,
            },
        })],
        ..Default::default()
    });
    pass.set_pipeline(pipeline);
    pass.set_bind_group(0, group, &[]);
    pass.draw(0..3, 0..1);
}

/// Returns the finished texture array with full mip chains.
pub(super) fn materials(device: &Device, queue: &Queue, size: u32) -> Texture {
    let mips = size.ilog2() + 1;
    let format = TextureFormat::Rgba8Unorm;
    let make = |label, layers, usage| {
        device.create_texture(&TextureDescriptor {
            label: Some(label),
            size: Extent3d {
                width: size,
                height: size,
                depth_or_array_layers: layers,
            },
            mip_level_count: mips,
            sample_count: 1,
            dimension: TextureDimension::D2,
            format,
            usage: usage | TextureUsages::TEXTURE_BINDING,
            view_formats: &[],
        })
    };
    let texture = make("materials", PAINTERS.len() as u32, TextureUsages::COPY_DST);
    // WebGL cannot read a single layer of an array, so each one is painted on
    // a flat easel and copied over with its smaller versions.
    let easel = make(
        "easel",
        1,
        TextureUsages::RENDER_ATTACHMENT | TextureUsages::COPY_SRC,
    );
    let levels = mip_views(&easel);
    let module = device.create_shader_module(ShaderModuleDescriptor {
        label: Some("material painter"),
        source: ShaderSource::Wgsl(include_str!("shaders/bake.wgsl").into()),
    });
    let shrink = Shrink::new(device, format);
    let chain = shrink.chain(device, &levels);
    let mut painter: Option<(&str, RenderPipeline)> = None;
    for (layer, name) in (0u32..).zip(PAINTERS) {
        if painter.as_ref().is_none_or(|(last, _)| *last != name) {
            painter = Some((name, screen_pipeline(device, &module, "vs_bake", name, format)));
        }
        let (_, painter) = painter.as_ref().unwrap();
        let mut cmd = device.create_command_encoder(&Default::default());
        let mut job = [0u32; 4];
        job[0] = layer;
        job[1] = (size as f32).to_bits();
        let uniform = device.create_buffer_init(&util::BufferInitDescriptor {
            label: Some("paint job"),
            contents: bytemuck::cast_slice(&job),
            usage: BufferUsages::UNIFORM,
        });
        let group = device.create_bind_group(&BindGroupDescriptor {
            label: Some("paint job"),
            layout: &painter.get_bind_group_layout(0),
            entries: &[BindGroupEntry {
                binding: 0,
                resource: uniform.as_entire_binding(),
            }],
        });
        screen_pass(&mut cmd, painter, &group, &levels[0]);
        shrink.fill(&mut cmd, &chain, &levels);
        for mip in 0..mips {
            let side = size >> mip;
            let mut to = texture.as_image_copy();
            to.mip_level = mip;
            to.origin.z = layer;
            cmd.copy_texture_to_texture(
                TexelCopyTextureInfo {
                    mip_level: mip,
                    ..easel.as_image_copy()
                },
                to,
                Extent3d {
                    width: side,
                    height: side,
                    depth_or_array_layers: 1,
                },
            );
        }
        // One submission per layer keeps any single GPU job short.
        queue.submit([cmd.finish()]);
    }
    texture
}

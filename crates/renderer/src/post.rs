//! The passes between the HDR scene and the canvas.
//!
//! The island renders into a half-float target. WebGPU then derives ambient
//! occlusion from the scene depth. Both backends add bloom, tone map and grade.
//! Displays without multisampling get one more pass that smooths edges. A scene
//! smaller than the canvas is enlarged along its edges at the very end.
use super::*;

pub(super) const SCENE_FORMAT: TextureFormat = TextureFormat::Rgba16Float;
const BLOOM_LEVELS: u32 = 5;
const LENS_FLOATS: usize = 28;

struct Step {
    pipeline: RenderPipeline,
    group: BindGroup,
    target: TextureView,
}

pub(super) struct Post {
    pub scene: TextureView,
    lens: Owned<Buffer>,
    occlusion: Vec<Step>,
    bloom: Vec<Step>,
    grade: (RenderPipeline, BindGroup),
    grade_plain: (RenderPipeline, BindGroup),
    // Optional passes after the grade: smooth the edges, then bring the picture to
    // canvas size. Each reads the view beside it.
    edges: Option<(TextureView, RenderPipeline, BindGroup)>,
    enlarge: Option<(TextureView, RenderPipeline, BindGroup)>,
    _textures: Vec<Owned<Texture>>,
    half: f32,
    size: (u32, u32),
}

/// Pipelines depend on formats only, so a resize keeps them.
#[derive(Clone)]
pub(super) struct PostPipelines {
    layout: BindGroupLayout,
    depth_layout: BindGroupLayout,
    grade_layout: BindGroupLayout,
    depth: Option<RenderPipeline>,
    occlusion: RenderPipeline,
    blur_x: RenderPipeline,
    blur_y: RenderPipeline,
    bright: RenderPipeline,
    down: RenderPipeline,
    up: RenderPipeline,
    grade: RenderPipeline,
    grade_plain: RenderPipeline,
    edges: RenderPipeline,
    enlarge: RenderPipeline,
    sampler: Sampler,
}

impl PostPipelines {
    pub fn new(device: &Device, canvas: TextureFormat, samples: u32, webgl: bool) -> Self {
        let uniform = |binding| BindGroupLayoutEntry {
            binding,
            visibility: ShaderStages::FRAGMENT,
            ty: BindingType::Buffer {
                ty: BufferBindingType::Uniform,
                has_dynamic_offset: false,
                min_binding_size: None,
            },
            count: None,
        };
        let texture = |binding, sample_type, multisampled| BindGroupLayoutEntry {
            binding,
            visibility: ShaderStages::FRAGMENT,
            ty: BindingType::Texture {
                sample_type,
                view_dimension: TextureViewDimension::D2,
                multisampled,
            },
            count: None,
        };
        let smooth = TextureSampleType::Float { filterable: true };
        let exact = TextureSampleType::Float { filterable: false };
        let scene_depth = texture(6, TextureSampleType::Depth, samples > 1);
        let maps = [
            uniform(0),
            BindGroupLayoutEntry {
                binding: 1,
                visibility: ShaderStages::FRAGMENT,
                ty: BindingType::Sampler(SamplerBindingType::Filtering),
                count: None,
            },
            texture(2, smooth, false),
            texture(3, exact, false),
            texture(4, smooth, false),
            texture(5, smooth, false),
            scene_depth,
        ];
        let layout = device.create_bind_group_layout(&BindGroupLayoutDescriptor {
            label: Some("post layout"),
            entries: &maps[..6],
        });
        // The grade also reads the scene depth. WebGL has none to offer.
        let grade_layout = device.create_bind_group_layout(&BindGroupLayoutDescriptor {
            label: Some("grade layout"),
            entries: if webgl { &maps[..6] } else { &maps },
        });
        let depth_layout = device.create_bind_group_layout(&BindGroupLayoutDescriptor {
            label: Some("post depth layout"),
            entries: &[uniform(0), scene_depth],
        });
        let module = device.create_shader_module(ShaderModuleDescriptor {
            label: Some("post"),
            source: ShaderSource::Wgsl(include_str!("shaders/post.wgsl").into()),
        });
        let pipe = |module: &ShaderModule,
                    layout: &BindGroupLayout,
                    fs: &str,
                    format: TextureFormat,
                    blend: Option<BlendState>| {
            let pl = device.create_pipeline_layout(&PipelineLayoutDescriptor {
                label: Some(fs),
                bind_group_layouts: &[Some(layout)],
                immediate_size: 0,
            });
            device.create_render_pipeline(&RenderPipelineDescriptor {
                label: Some(fs),
                layout: Some(&pl),
                vertex: VertexState {
                    module,
                    entry_point: Some("vs_screen"),
                    buffers: &[],
                    compilation_options: Default::default(),
                },
                fragment: Some(FragmentState {
                    module,
                    entry_point: Some(fs),
                    compilation_options: Default::default(),
                    targets: &[Some(ColorTargetState {
                        format,
                        blend,
                        write_mask: ColorWrites::ALL,
                    })],
                }),
                primitive: Default::default(),
                depth_stencil: None,
                multisample: Default::default(),
                multiview_mask: None,
                cache: None,
            })
        };
        let deep = (!webgl).then(|| {
            let kind = if samples > 1 {
                "texture_depth_multisampled_2d"
            } else {
                "texture_depth_2d"
            };
            let source = format!(
                "{}\n@group(0) @binding(6) var scene_depth: {kind};\n{}",
                include_str!("shaders/post.wgsl"),
                include_str!("shaders/post_depth.wgsl")
            );
            device.create_shader_module(ShaderModuleDescriptor {
                label: Some("post depth"),
                source: ShaderSource::Wgsl(source.into()),
            })
        });
        let add = BlendState {
            color: BlendComponent {
                src_factor: BlendFactor::One,
                dst_factor: BlendFactor::One,
                operation: BlendOperation::Add,
            },
            alpha: BlendComponent::REPLACE,
        };
        let r8 = TextureFormat::R8Unorm;
        Self {
            depth: deep
                .as_ref()
                .map(|m| pipe(m, &depth_layout, "fs_depth", TextureFormat::R32Float, None)),
            occlusion: pipe(&module, &layout, "fs_occlusion", r8, None),
            blur_x: pipe(&module, &layout, "fs_blur_x", r8, None),
            blur_y: pipe(&module, &layout, "fs_blur_y", r8, None),
            bright: pipe(&module, &layout, "fs_bright", SCENE_FORMAT, None),
            down: pipe(&module, &layout, "fs_down", SCENE_FORMAT, None),
            up: pipe(&module, &layout, "fs_up", SCENE_FORMAT, Some(add)),
            grade: match &deep {
                Some(m) => pipe(m, &grade_layout, "fs_grade_deep", canvas, None),
                None => pipe(&module, &grade_layout, "fs_grade", canvas, None),
            },
            grade_plain: pipe(&module, &layout, "fs_grade", canvas, None),
            edges: pipe(&module, &layout, "fs_edges", canvas, None),
            enlarge: pipe(
                &module,
                &layout,
                if webgl { "fs_enlarge_plain" } else { "fs_enlarge" },
                canvas,
                None,
            ),
            sampler: device.create_sampler(&SamplerDescriptor {
                label: Some("post sampler"),
                mag_filter: FilterMode::Linear,
                min_filter: FilterMode::Linear,
                ..Default::default()
            }),
            layout,
            depth_layout,
            grade_layout,
        }
    }
}

impl Post {
    pub fn new(
        device: &Device,
        pipes: &PostPipelines,
        canvas: TextureFormat,
        width: u32,
        height: u32,
        enlarge: bool,
        samples: u32,
        depth: &TextureView,
        explicit_destroy: bool,
    ) -> Self {
        let mut textures = Vec::new();
        let mut make = |label: &str, w: u32, h: u32, format: TextureFormat| {
            let t = device.create_texture(&TextureDescriptor {
                label: Some(label),
                size: Extent3d {
                    width: w.max(1),
                    height: h.max(1),
                    depth_or_array_layers: 1,
                },
                mip_level_count: 1,
                sample_count: 1,
                dimension: TextureDimension::D2,
                format,
                usage: TextureUsages::RENDER_ATTACHMENT | TextureUsages::TEXTURE_BINDING,
                view_formats: &[],
            });
            let view = t.create_view(&Default::default());
            textures.push(Owned::new(t, explicit_destroy));
            view
        };
        let scene = make("scene", width, height, SCENE_FORMAT);
        let (hw, hh) = (width.div_ceil(2), height.div_ceil(2));
        let with_ao = pipes.depth.is_some();
        // WebGL binds one-pixel stand-ins and leaves occlusion off.
        let (aw, ah) = if with_ao { (hw, hh) } else { (1, 1) };
        let flat = make("flat depth", aw, ah, TextureFormat::R32Float);
        let shade_a = make("occlusion", aw, ah, TextureFormat::R8Unorm);
        let shade_b = make("occlusion blur", aw, ah, TextureFormat::R8Unorm);
        // Glow starts at a quarter of the size. Four soft taps still see every pixel.
        let (gw, gh) = (width.div_ceil(4), height.div_ceil(4));
        let levels = BLOOM_LEVELS.min(gw.min(gh).max(1).ilog2().max(1));
        // One texture per level. WebGL dislikes sampling one mip while writing another.
        let bloom_views: Vec<TextureView> = (0..levels)
            .map(|m| make("bloom", gw >> m, gh >> m, SCENE_FORMAT))
            .collect();
        let edges_view = (samples == 1).then(|| make("picture", width, height, canvas));
        let enlarge_view = enlarge.then(|| make("small picture", width, height, canvas));

        let lens = Owned::new(
            device.create_buffer(&BufferDescriptor {
                label: Some("lens"),
                size: (LENS_FLOATS * 4) as u64,
                usage: BufferUsages::UNIFORM | BufferUsages::COPY_DST,
                mapped_at_creation: false,
            }),
            explicit_destroy,
        );
        let maps = |layout: &BindGroupLayout, views: &[&TextureView]| {
            let view = |binding, v| BindGroupEntry {
                binding,
                resource: BindingResource::TextureView(v),
            };
            let mut entries = vec![
                BindGroupEntry {
                    binding: 0,
                    resource: lens.as_entire_binding(),
                },
                BindGroupEntry {
                    binding: 1,
                    resource: BindingResource::Sampler(&pipes.sampler),
                },
            ];
            entries.extend((2..).zip(views).map(|(binding, v)| view(binding, *v)));
            device.create_bind_group(&BindGroupDescriptor {
                label: Some("post maps"),
                layout,
                entries: &entries,
            })
        };
        let bind = |source: &TextureView, shade: &TextureView, glow: &TextureView, z: &TextureView| {
            maps(&pipes.layout, &[source, z, shade, glow])
        };
        // Any texture a pass doesn't read still needs a view that isn't its target.
        let spare = make("spare", 1, 1, SCENE_FORMAT);
        let spare_z = make("spare depth", 1, 1, TextureFormat::R32Float);
        let step = |pipeline: &RenderPipeline, group: BindGroup, target: &TextureView| Step {
            pipeline: pipeline.clone(),
            group,
            target: target.clone(),
        };
        let mut occlusion = Vec::new();
        if let Some(pipeline) = &pipes.depth {
            let group = device.create_bind_group(&BindGroupDescriptor {
                label: Some("post depth"),
                layout: &pipes.depth_layout,
                entries: &[
                    BindGroupEntry {
                        binding: 0,
                        resource: lens.as_entire_binding(),
                    },
                    BindGroupEntry {
                        binding: 6,
                        resource: BindingResource::TextureView(depth),
                    },
                ],
            });
            occlusion.push(step(pipeline, group, &flat));
            occlusion.push(step(
                &pipes.occlusion,
                bind(&spare, &spare, &spare, &flat),
                &shade_a,
            ));
            occlusion.push(step(
                &pipes.blur_x,
                bind(&spare, &shade_a, &spare, &flat),
                &shade_b,
            ));
            occlusion.push(step(
                &pipes.blur_y,
                bind(&spare, &shade_b, &spare, &flat),
                &shade_a,
            ));
        }
        let mut bloom = vec![step(
            &pipes.bright,
            bind(&scene, &spare, &spare, &spare_z),
            &bloom_views[0],
        )];
        for m in 1..levels as usize {
            bloom.push(step(
                &pipes.down,
                bind(&bloom_views[m - 1], &spare, &spare, &spare_z),
                &bloom_views[m],
            ));
        }
        for m in (0..levels as usize - 1).rev() {
            bloom.push(step(
                &pipes.up,
                bind(&bloom_views[m + 1], &spare, &spare, &spare_z),
                &bloom_views[m],
            ));
        }
        let mut picture = vec![&scene, &flat, &shade_a, &bloom_views[0]];
        if with_ao {
            picture.push(depth);
        }
        let grade = (pipes.grade.clone(), maps(&pipes.grade_layout, &picture));
        let grade_plain = (
            pipes.grade_plain.clone(),
            bind(&scene, &shade_a, &bloom_views[0], &flat),
        );
        let edges = edges_view.map(|view| {
            let group = bind(&view, &spare, &spare, &spare_z);
            (view, pipes.edges.clone(), group)
        });
        let enlarge = enlarge_view.map(|view| {
            let group = bind(&view, &spare, &spare, &spare_z);
            (view, pipes.enlarge.clone(), group)
        });
        Self {
            scene,
            lens,
            occlusion,
            bloom,
            grade,
            grade_plain,
            edges,
            enlarge,
            _textures: textures,
            half: hh as f32,
            size: (width, height),
        }
    }

    /// `frame` is the live uniform block the scene was drawn with.
    pub fn draw(
        &self,
        queue: &Queue,
        cmd: &mut CommandEncoder,
        frame: &[f32],
        canvas: &TextureView,
        settings: QualitySettings,
    ) {
        let inv = &frame[16..32];
        let unproject = |x: f32, y: f32, z: f32| {
            let p = |k: usize| inv[k] * x + inv[k + 4] * y + inv[k + 8] * z + inv[k + 12];
            let w = p(3);
            [p(0) / w, p(1) / w, p(2) / w]
        };
        let eye = [frame[48], frame[49], frame[50]];
        let sub = |a: [f32; 3], b: [f32; 3]| [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
        let dot = |a: [f32; 3], b: [f32; 3]| a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
        let axis = sub(unproject(0., 0., 0.5), eye);
        let len = dot(axis, axis).sqrt().max(1e-6);
        let forward = [axis[0] / len, axis[1] / len, axis[2] / len];
        // Half the picture height covers this many units at depth one.
        let top = sub(unproject(0., 1., 0.5), eye);
        let depth = dot(top, forward).max(1e-6);
        let side = [
            top[0] - forward[0] * depth,
            top[1] - forward[1] * depth,
            top[2] - forward[2] * depth,
        ];
        let slope = (dot(side, side).sqrt() / depth).max(1e-4);
        let night = frame[59];
        // Low sun is redder than noon. Use its colour to steer the grade.
        let golden = ((frame[56] - frame[58]) / frame[56].max(1e-3)).clamp(0., 1.) * (1. - night);
        // A point one unit deep lies on the ray through it, so rays add up like colours.
        let ray = |x: f32, y: f32| {
            let d = sub(unproject(x, y, 0.5), eye);
            d.map(|v| v / dot(d, forward))
        };
        let corner = ray(-1., 1.);
        let (across, down) = (sub(ray(1., 1.), corner), sub(ray(-1., -1.), corner));
        let nearness = |z: f32| 1. / dot(sub(unproject(0., 0., z), eye), forward);
        let (near, far) = (nearness(-1.), nearness(1.));
        let use_ao = settings.ao && !self.occlusion.is_empty();
        let use_bloom = settings.bloom;
        let use_edges = settings.edges && self.edges.is_some();
        let has_enlarge = self.enlarge.is_some();
        let last = if has_enlarge {
            0.
        } else if use_edges {
            2.
        } else {
            1.
        };
        let bloom_strength = if use_bloom { 0.17 + 0.13 * night } else { 0. };
        let (w, h) = (self.size.0 as f32, self.size.1 as f32);
        let mut lens = [0f32; LENS_FLOATS];
        for (row, v) in lens.chunks_exact_mut(4).zip([
            [corner[0], corner[1], corner[2], last],
            [across[0], across[1], across[2], self.half * 0.5 / slope],
            [down[0], down[1], down[2], 0.],
            [near, far - near, 0., 0.],
            [w, h, 1. / w, 1. / h],
            [frame[67], night, 0., bloom_strength],
            [frame[56], frame[57], frame[58], golden],
        ]) {
            row.copy_from_slice(&v);
        }
        queue.write_buffer(&self.lens, 0, bytemuck::cast_slice(&lens));

        let mut run = |pipeline: &RenderPipeline, group: &BindGroup, target: &TextureView, load| {
            let mut pass = cmd.begin_render_pass(&RenderPassDescriptor {
                label: Some("post"),
                color_attachments: &[Some(RenderPassColorAttachment {
                    view: target,
                    depth_slice: None,
                    resolve_target: None,
                    ops: Operations {
                        load,
                        store: StoreOp::Store,
                    },
                })],
                ..Default::default()
            });
            pass.set_pipeline(pipeline);
            pass.set_bind_group(0, group, &[]);
            pass.draw(0..3, 0..1);
        };
        let clear = LoadOp::Clear(Color::BLACK);
        if use_ao {
            for s in &self.occlusion {
                run(&s.pipeline, &s.group, &s.target, clear);
            }
        }
        if use_bloom {
            let levels = self.bloom.len().div_ceil(2);
            for (i, s) in self.bloom.iter().enumerate() {
                let load = if i < levels { clear } else { LoadOp::Load };
                run(&s.pipeline, &s.group, &s.target, load);
            }
        }
        let (grade_pipe, grade_group) = if use_ao {
            &self.grade
        } else {
            &self.grade_plain
        };
        let grade_target = if use_edges {
            &self.edges.as_ref().unwrap().0
        } else if has_enlarge {
            &self.enlarge.as_ref().unwrap().0
        } else {
            canvas
        };
        run(grade_pipe, grade_group, grade_target, clear);
        if use_edges {
            let (_, pipeline, group) = self.edges.as_ref().unwrap();
            let target = self.enlarge.as_ref().map_or(canvas, |e| &e.0);
            run(pipeline, group, target, clear);
        }
        if let Some((_, pipeline, group)) = &self.enlarge {
            run(pipeline, group, canvas, clear);
        }
    }
}

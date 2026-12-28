//! WebGPU and WebGL 2 viewer initialization and pipeline construction.
use super::*;

pub(super) fn world_vertex_layout() -> VertexBufferLayout<'static> {
    VertexBufferLayout {
        array_stride: (WORLD_VERTEX_FLOATS * 4) as u64,
        step_mode: VertexStepMode::Vertex,
        attributes: const {
            &vertex_attr_array![
                0 => Float32x3,
                1 => Float32x3,
                2 => Float32x2,
                3 => Float32x3,
                4 => Uint32
            ]
        },
    }
}

pub(super) fn instance_vertex_layout() -> VertexBufferLayout<'static> {
    VertexBufferLayout {
        array_stride: (INSTANCE_FLOATS * 4) as u64,
        step_mode: VertexStepMode::Instance,
        attributes: const {
            &vertex_attr_array![
                5 => Float32x4,
                6 => Float32x4,
                7 => Float32x4,
                8 => Float32x4,
                9 => Float32x4
            ]
        },
    }
}

#[cfg(target_arch = "wasm32")]
fn actor_instance_layout() -> VertexBufferLayout<'static> {
    VertexBufferLayout {
        array_stride: 16,
        step_mode: VertexStepMode::Instance,
        attributes: const { &vertex_attr_array![0 => Float32x4] },
    }
}

pub(super) fn figure_vertex_layout() -> VertexBufferLayout<'static> {
    VertexBufferLayout {
        array_stride: std::mem::size_of::<figures::FigureVertex>() as u64,
        step_mode: VertexStepMode::Vertex,
        attributes: const {
            &vertex_attr_array![
                0 => Float32x3,
                1 => Float32x3,
                2 => Float32x4
            ]
        },
    }
}

pub(super) fn figure_instance_layout() -> VertexBufferLayout<'static> {
    VertexBufferLayout {
        array_stride: (FIGURE_INSTANCE_FLOATS * 4) as u64,
        step_mode: VertexStepMode::Instance,
        attributes: const {
            &vertex_attr_array![
                3 => Float32x4,
                4 => Float32x4,
                5 => Uint32x4
            ]
        },
    }
}

#[cfg(target_arch = "wasm32")]
#[wasm_bindgen]
pub async fn init_view(canvas: web_sys::HtmlCanvasElement) -> Result<Viewer, JsValue> {
    init_viewer(canvas, false).await
}

#[cfg(target_arch = "wasm32")]
#[wasm_bindgen]
pub async fn init_view_webgl(canvas: web_sys::HtmlCanvasElement) -> Result<Viewer, JsValue> {
    init_viewer(canvas, true).await
}

#[cfg(target_arch = "wasm32")]
fn live_map_entry(binding: u32) -> BindGroupLayoutEntry {
    BindGroupLayoutEntry {
        binding,
        visibility: ShaderStages::VERTEX_FRAGMENT,
        ty: BindingType::Texture {
            sample_type: TextureSampleType::Float { filterable: true },
            view_dimension: TextureViewDimension::D2,
            multisampled: false,
        },
        count: None,
    }
}

#[cfg(target_arch = "wasm32")]
async fn init_viewer(canvas: web_sys::HtmlCanvasElement, webgl: bool) -> Result<Viewer, JsValue> {
    let raw_width = canvas.width().max(1);
    let raw_height = canvas.height().max(1);
    let backends = if webgl {
        Backends::GL
    } else {
        Backends::BROWSER_WEBGPU
    };
    if !Instance::enabled_backend_features().contains(backends) {
        return Err(if webgl {
            "webgl backend not enabled in this build"
        } else {
            "webgpu backend not enabled in this build"
        }
        .into());
    }
    let instance = Instance::new(InstanceDescriptor {
        backends,
        ..InstanceDescriptor::new_without_display_handle()
    });
    let surface = instance
        .create_surface(SurfaceTarget::Canvas(canvas))
        .map_err(|e| e.to_string())?;
    let adapter = instance
        .request_adapter(&RequestAdapterOptions {
            compatible_surface: Some(&surface),
            ..Default::default()
        })
        .await
        .map_err(|e| e.to_string())?;
    let adapter_limits = adapter.limits();
    let required_limits = if webgl {
        Limits::downlevel_webgl2_defaults()
            .using_resolution(adapter_limits.clone())
            .using_alignment(adapter_limits)
    } else {
        Limits::default()
    };
    let (device, queue) = adapter
        .request_device(&DeviceDescriptor {
            required_limits,
            ..Default::default()
        })
        .await
        .map_err(|e| e.to_string())?;
    let explicit_destroy = !webgl;
    let teardown = explicit_destroy.then(|| Owned::new(device.clone(), true));
    let failed = Arc::new(AtomicBool::new(false));
    let lost = failed.clone();
    device.set_device_lost_callback(move |_, _| lost.store(true, Ordering::Relaxed));
    let invalid = failed.clone();
    device.on_uncaptured_error(Arc::new(move |error: wgpu::Error| {
        web_sys::console::error_1(&error.to_string().into());
        invalid.store(true, Ordering::Relaxed);
    }));
    let max_texture_dim = device.limits().max_texture_dimension_2d.max(1);
    let width = raw_width.clamp(1, max_texture_dim);
    let height = raw_height.clamp(1, max_texture_dim);
    let mut config = surface
        .get_default_config(&adapter, width, height)
        .ok_or("no config")?;
    config.format = config.format.remove_srgb_suffix();
    surface.configure(&device, &config);
    // Paint into half floats and tone map at the end. A device that can't blend
    // them draws straight to the canvas with the same shaders.
    let float = adapter.get_texture_format_features(post::SCENE_FORMAT);
    let hdr = float
        .allowed_usages
        .contains(TextureUsages::RENDER_ATTACHMENT | TextureUsages::TEXTURE_BINDING)
        && float
            .flags
            .contains(TextureFormatFeatureFlags::BLENDABLE | TextureFormatFeatureFlags::FILTERABLE);
    let scene_format = if hdr { post::SCENE_FORMAT } else { config.format };
    let msaa_supported = adapter
        .get_texture_format_features(scene_format)
        .flags
        .contains(
            TextureFormatFeatureFlags::MULTISAMPLE_X4
                | TextureFormatFeatureFlags::MULTISAMPLE_RESOLVE,
        )
        && adapter
            .get_texture_format_features(TextureFormat::Depth24Plus)
            .flags
            .contains(TextureFormatFeatureFlags::MULTISAMPLE_X4);
    let hidpi = web_sys::window().is_some_and(|w| w.device_pixel_ratio() >= 1.5);
    // Four samples of a big window cost more than an integrated GPU has. There
    // the edge filter of the final pass smooths the steps instead. The canvas
    // has no size yet, so ask the window.
    let side = |v: Result<wasm_bindgen::JsValue, _>| v.ok().and_then(|v| v.as_f64()).unwrap_or(0.);
    let big = web_sys::window()
        .is_some_and(|w| side(w.inner_width()) * side(w.inner_height()) > 2_400_000.);
    let sample_count = if msaa_supported && !hidpi && !big {
        LIVE_MSAA
    } else {
        1
    };
    let backend_name = if webgl { "webgl" } else { "webgpu" };

    let make_buf = |contents: &[u8], usage| {
        Owned::new(
            device.create_buffer_init(&util::BufferInitDescriptor {
                label: None,
                contents,
                usage,
            }),
            explicit_destroy,
        )
    };
    let instances = make_buf(&[0; 16], BufferUsages::VERTEX | BufferUsages::COPY_DST);

    // ------------------------------------------------------------------------
    // Live textured, shadowed, animated-water renderer resources & pipelines
    // ------------------------------------------------------------------------
    let live_shader = device.create_shader_module(ShaderModuleDescriptor {
        label: Some("live_shader"),
        source: shader_source(hdr, &[LIVE_WGSL]),
    });
    let live_frame = make_buf(
        // The host writes the frame. The effects stream writes the vec4 after it
        // and the calendar the last one, which starts as a neutral summer.
        bytemuck::cast_slice(&{
            let mut frame = [0f32; LIVE_FRAME_FLOATS + 8];
            frame[LIVE_FRAME_FLOATS + 4..LIVE_FRAME_FLOATS + 7].fill(1.);
            frame
        }),
        BufferUsages::UNIFORM | BufferUsages::COPY_DST,
    );

    let tex_size = if webgl {
        TEX_SIZE_WEBGL
    } else {
        TEX_SIZE_WEBGPU
    };
    let tex_mips = tex_size.ilog2() + 1;
    let tex_array = Owned::new(
        device.create_texture(&TextureDescriptor {
            label: Some("artwork_atlas"),
            size: Extent3d {
                width: tex_size,
                height: tex_size,
                depth_or_array_layers: TEX_LAYERS,
            },
            mip_level_count: tex_mips,
            sample_count: 1,
            dimension: TextureDimension::D2,
            format: TextureFormat::Rgba8UnormSrgb,
            usage: TextureUsages::TEXTURE_BINDING | TextureUsages::COPY_DST,
            view_formats: &[],
        }),
        explicit_destroy,
    );
    // Layer 0 is solid opaque white for untextured / vertex-colored materials.
    let white = vec![255u8; (tex_size * tex_size * 4) as usize];
    upload_texture_mips(&queue, &tex_array, 0, tex_size, tex_mips, &white);

    let tex_view = tex_array.create_view(&TextureViewDescriptor {
        dimension: Some(TextureViewDimension::D2Array),
        ..Default::default()
    });
    let tex_sampler = device.create_sampler(&SamplerDescriptor {
        label: Some("artwork_sampler"),
        address_mode_u: AddressMode::Repeat,
        address_mode_v: AddressMode::Repeat,
        address_mode_w: AddressMode::ClampToEdge,
        mag_filter: FilterMode::Linear,
        min_filter: FilterMode::Linear,
        mipmap_filter: MipmapFilterMode::Linear,
        anisotropy_clamp: 4,
        ..Default::default()
    });

    let shadow_tex = device.create_texture(&TextureDescriptor {
        label: Some("shadow_map"),
        size: Extent3d {
            width: SHADOW_SIZE,
            height: SHADOW_SIZE,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: TextureDimension::D2,
        format: TextureFormat::Depth32Float,
        usage: TextureUsages::RENDER_ATTACHMENT
            | TextureUsages::TEXTURE_BINDING
            | if !webgl {
                TextureUsages::COPY_DST
            } else {
                TextureUsages::empty()
            },
        view_formats: &[],
    });
    let shadow_view = Owned::new(
        shadow_tex.create_view(&Default::default()),
        explicit_destroy,
    );
    let shadow_tex = Owned::new(shadow_tex, explicit_destroy);
    let (static_shadow_tex, static_shadow_view) = if !webgl {
        let tex = device.create_texture(&TextureDescriptor {
            label: Some("static_shadow_map"),
            size: Extent3d {
                width: SHADOW_SIZE,
                height: SHADOW_SIZE,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: TextureDimension::D2,
            format: TextureFormat::Depth32Float,
            usage: TextureUsages::RENDER_ATTACHMENT | TextureUsages::COPY_SRC,
            view_formats: &[],
        });
        let view = tex.create_view(&Default::default());
        (
            Some(Owned::new(tex, explicit_destroy)),
            Some(Owned::new(view, explicit_destroy)),
        )
    } else {
        (None, None)
    };
    let shadow_sampler = device.create_sampler(&SamplerDescriptor {
        label: Some("shadow_sampler"),
        address_mode_u: AddressMode::ClampToEdge,
        address_mode_v: AddressMode::ClampToEdge,
        mag_filter: FilterMode::Linear,
        min_filter: FilterMode::Linear,
        compare: Some(CompareFunction::LessEqual),
        ..Default::default()
    });

    let (wear_texture, wear_view) = make_wear_texture(&device, 1, 1);
    let wear_texture = Owned::new(wear_texture, explicit_destroy);
    queue.write_texture(
        TexelCopyTextureInfo {
            texture: &wear_texture,
            mip_level: 0,
            origin: Origin3d::ZERO,
            aspect: TextureAspect::All,
        },
        &[0u8],
        TexelCopyBufferLayout {
            offset: 0,
            bytes_per_row: Some(1),
            rows_per_image: Some(1),
        },
        Extent3d {
            width: 1,
            height: 1,
            depth_or_array_layers: 1,
        },
    );
    let wear_sampler = device.create_sampler(&SamplerDescriptor {
        label: Some("wear_sampler"),
        address_mode_u: AddressMode::ClampToEdge,
        address_mode_v: AddressMode::ClampToEdge,
        mag_filter: FilterMode::Linear,
        min_filter: FilterMode::Linear,
        mipmap_filter: MipmapFilterMode::Linear,
        ..Default::default()
    });

    let shadow_bgl = device.create_bind_group_layout(&BindGroupLayoutDescriptor {
        label: Some("shadow_bgl"),
        entries: &[BindGroupLayoutEntry {
            binding: 0,
            visibility: ShaderStages::VERTEX,
            ty: BindingType::Buffer {
                ty: BufferBindingType::Uniform,
                has_dynamic_offset: false,
                min_binding_size: None,
            },
            count: None,
        }],
    });
    let shadow_group = device.create_bind_group(&BindGroupDescriptor {
        label: Some("shadow_bg"),
        layout: &shadow_bgl,
        entries: &[BindGroupEntry {
            binding: 0,
            resource: live_frame.as_entire_binding(),
        }],
    });
    let shadow_pl = device.create_pipeline_layout(&PipelineLayoutDescriptor {
        label: Some("shadow_pl"),
        bind_group_layouts: &[Some(&shadow_bgl)],
        immediate_size: 0,
    });

    let live_layout = device.create_bind_group_layout(&BindGroupLayoutDescriptor {
        label: Some("live_bgl"),
        entries: &[
            BindGroupLayoutEntry {
                binding: 0,
                visibility: ShaderStages::VERTEX_FRAGMENT,
                ty: BindingType::Buffer {
                    ty: BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: None,
                },
                count: None,
            },
            BindGroupLayoutEntry {
                binding: 1,
                visibility: ShaderStages::FRAGMENT,
                ty: BindingType::Texture {
                    sample_type: TextureSampleType::Float { filterable: true },
                    view_dimension: TextureViewDimension::D2Array,
                    multisampled: false,
                },
                count: None,
            },
            BindGroupLayoutEntry {
                binding: 2,
                visibility: ShaderStages::FRAGMENT,
                ty: BindingType::Sampler(SamplerBindingType::Filtering),
                count: None,
            },
            BindGroupLayoutEntry {
                binding: 3,
                visibility: ShaderStages::FRAGMENT,
                ty: BindingType::Texture {
                    sample_type: TextureSampleType::Depth,
                    view_dimension: TextureViewDimension::D2,
                    multisampled: false,
                },
                count: None,
            },
            BindGroupLayoutEntry {
                binding: 4,
                visibility: ShaderStages::FRAGMENT,
                ty: BindingType::Sampler(SamplerBindingType::Comparison),
                count: None,
            },
            BindGroupLayoutEntry {
                binding: 5,
                visibility: ShaderStages::VERTEX_FRAGMENT,
                ty: BindingType::Texture {
                    sample_type: TextureSampleType::Float { filterable: true },
                    view_dimension: TextureViewDimension::D2,
                    multisampled: false,
                },
                count: None,
            },
            BindGroupLayoutEntry {
                binding: 6,
                visibility: ShaderStages::VERTEX_FRAGMENT,
                ty: BindingType::Sampler(SamplerBindingType::Filtering),
                count: None,
            },
            BindGroupLayoutEntry {
                binding: 7,
                visibility: ShaderStages::FRAGMENT,
                ty: BindingType::Texture {
                    sample_type: TextureSampleType::Float { filterable: true },
                    view_dimension: TextureViewDimension::D2Array,
                    multisampled: false,
                },
                count: None,
            },
            live_map_entry(8),
            live_map_entry(9),
            live_map_entry(10),
        ],
    });
    let maps = LiveMaps {
        materials: bake::materials(&device, &queue, if webgl { 512 } else { 1024 }).create_view(
            &TextureViewDescriptor {
                dimension: Some(TextureViewDimension::D2Array),
                ..Default::default()
            },
        ),
        coast: blank_map(&device, TextureFormat::Rg16Float),
        lamps: blank_map(&device, TextureFormat::R8Unorm),
    };
    let waves = waves::Waves::new(&device, hdr, if webgl { 128 } else { 256 }, explicit_destroy);
    let live_group = make_live_bind_group(
        &device,
        &live_layout,
        &live_frame,
        &tex_view,
        &tex_sampler,
        &shadow_view,
        &shadow_sampler,
        &wear_view,
        &wear_sampler,
        &maps,
        &waves.view,
    );
    let live_pl = device.create_pipeline_layout(&PipelineLayoutDescriptor {
        label: Some("live_pl"),
        bind_group_layouts: &[Some(&live_layout)],
        immediate_size: 0,
    });

    let msaa = MultisampleState {
        count: sample_count,
        mask: !0,
        alpha_to_coverage_enabled: false,
    };

    let make_live_pipeline = |label: &str,
                              vs: &str,
                              fs: &str,
                              buffers: &[Option<VertexBufferLayout<'_>>],
                              cull_mode: Option<Face>,
                              depth_write: bool,
                              blend: Option<BlendState>| {
        device.create_render_pipeline(&RenderPipelineDescriptor {
            label: Some(label),
            layout: Some(&live_pl),
            vertex: VertexState {
                module: &live_shader,
                entry_point: Some(vs),
                compilation_options: Default::default(),
                buffers,
            },
            fragment: Some(FragmentState {
                module: &live_shader,
                entry_point: Some(fs),
                compilation_options: Default::default(),
                targets: &[Some(ColorTargetState {
                    format: scene_format,
                    blend,
                    write_mask: ColorWrites::ALL,
                })],
            }),
            depth_stencil: Some(DepthStencilState {
                format: TextureFormat::Depth24Plus,
                depth_write_enabled: Some(depth_write),
                depth_compare: Some(CompareFunction::LessEqual),
                stencil: Default::default(),
                bias: Default::default(),
            }),
            primitive: PrimitiveState {
                cull_mode,
                ..Default::default()
            },
            multisample: msaa,
            multiview_mask: None,
            cache: None,
        })
    };

    let make_shadow_pipeline =
        |label: &str, vs: &str, buffers: &[Option<VertexBufferLayout<'_>>]| {
            device.create_render_pipeline(&RenderPipelineDescriptor {
                label: Some(label),
                layout: Some(&shadow_pl),
                vertex: VertexState {
                    module: &live_shader,
                    entry_point: Some(vs),
                    compilation_options: Default::default(),
                    buffers,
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
                primitive: PrimitiveState {
                    cull_mode: None,
                    ..Default::default()
                },
                multisample: Default::default(),
                multiview_mask: None,
                cache: None,
            })
        };

    let sky_pipeline = make_live_pipeline("sky", "vs_sky", "fs_sky", &[], None, false, None);
    let terrain_pipeline = make_live_pipeline(
        "terrain",
        "vs_terrain",
        "fs_terrain",
        &[Some(world_vertex_layout())],
        Some(Face::Back),
        true,
        None,
    );
    let world_pipeline = make_live_pipeline(
        "world",
        "vs_world",
        "fs_world",
        &[Some(world_vertex_layout())],
        None,
        true,
        None,
    );
    let instanced_pipeline = make_live_pipeline(
        "instanced",
        "vs_instanced",
        "fs_world",
        &[Some(world_vertex_layout()), Some(instance_vertex_layout())],
        None,
        true,
        None,
    );
    let house_pipeline = make_live_pipeline(
        "house",
        "vs_world",
        "fs_house",
        &[Some(world_vertex_layout())],
        None,
        true,
        None,
    );
    let prop_pipeline = make_live_pipeline(
        "prop",
        "vs_instanced",
        "fs_house",
        &[Some(world_vertex_layout()), Some(instance_vertex_layout())],
        None,
        true,
        None,
    );
    let leaf_shader = if sample_count > 1 && !webgl {
        "fs_leaves_soft"
    } else {
        "fs_leaves"
    };
    let leaves_pipeline = make_live_pipeline(
        "leaves",
        "vs_leaves",
        leaf_shader,
        &[Some(world_vertex_layout())],
        None,
        true,
        None,
    );
    let leaves_instanced_pipeline = make_live_pipeline(
        "instanced leaves",
        "vs_leaves_instanced",
        leaf_shader,
        &[Some(world_vertex_layout()), Some(instance_vertex_layout())],
        None,
        true,
        None,
    );
    let grass = grass::Grass::new(
        make_buf(&grass::Grass::index_data(), BufferUsages::INDEX),
        if webgl { 0.4 } else { 1. },
        |label, vs, fs, buffers| make_live_pipeline(label, vs, fs, buffers, None, true, None),
        sample_count > 1 && !webgl,
    );
    let street_world_pipeline = make_live_pipeline(
        "street world",
        "vs_world",
        "fs_street",
        &[Some(world_vertex_layout())],
        None,
        true,
        None,
    );
    let street_instanced_pipeline = make_live_pipeline(
        "street instanced",
        "vs_instanced",
        "fs_street",
        &[Some(world_vertex_layout()), Some(instance_vertex_layout())],
        None,
        true,
        None,
    );
    let water_pipeline = make_live_pipeline(
        "water",
        "vs_water",
        "fs_water",
        &[Some(world_vertex_layout())],
        Some(Face::Back),
        true,
        Some(OVER),
    );
    let foam_pipeline = make_live_pipeline(
        "foam",
        "vs_foam",
        "fs_foam",
        &[Some(world_vertex_layout())],
        None,
        false,
        Some(OVER),
    );
    let live_actor_pipeline = make_live_pipeline(
        "live_actor",
        "vs_actor",
        "fs_actor",
        &[Some(actor_instance_layout())],
        Some(Face::Back),
        true,
        None,
    );
    let walker_pipeline = make_live_pipeline(
        "walker",
        "vs_walker",
        "fs_figure",
        &[Some(figure_vertex_layout()), Some(figure_instance_layout())],
        Some(Face::Back),
        true,
        None,
    );
    let cart_pipeline = make_live_pipeline(
        "cart",
        "vs_cart",
        "fs_figure",
        &[Some(figure_vertex_layout()), Some(figure_instance_layout())],
        Some(Face::Back),
        true,
        None,
    );

    let shadow_world_pipeline = make_shadow_pipeline(
        "shadow_world",
        "vs_shadow_world",
        &[Some(world_vertex_layout())],
    );
    let shadow_instanced_pipeline = make_shadow_pipeline(
        "shadow_instanced",
        "vs_shadow_instanced",
        &[Some(world_vertex_layout()), Some(instance_vertex_layout())],
    );
    let shadow_actor_pipeline = make_shadow_pipeline(
        "shadow_actor",
        "vs_shadow_actor",
        &[Some(actor_instance_layout())],
    );
    let shadow_walker_pipeline = make_shadow_pipeline(
        "shadow_walker",
        "vs_shadow_walker",
        &[Some(figure_vertex_layout()), Some(figure_instance_layout())],
    );
    let shadow_cart_pipeline = make_shadow_pipeline(
        "shadow_cart",
        "vs_shadow_cart",
        &[Some(figure_vertex_layout()), Some(figure_instance_layout())],
    );

    let walker_mesh = figures::build_walker_mesh();
    let walker_vertices = make_buf(
        bytemuck::cast_slice(&walker_mesh.vertices),
        BufferUsages::VERTEX,
    );
    let walker_indices = make_buf(
        bytemuck::cast_slice(&walker_mesh.indices),
        BufferUsages::INDEX,
    );
    let walker_index_count = walker_mesh.indices.len() as u32;
    let walker_instances = make_buf(
        &[0u8; FIGURE_INSTANCE_FLOATS * 4],
        BufferUsages::VERTEX | BufferUsages::COPY_DST,
    );

    let cart_mesh = figures::build_cart_mesh();
    let cart_vertices = make_buf(
        bytemuck::cast_slice(&cart_mesh.vertices),
        BufferUsages::VERTEX,
    );
    let cart_indices = make_buf(
        bytemuck::cast_slice(&cart_mesh.indices),
        BufferUsages::INDEX,
    );
    let cart_index_count = cart_mesh.indices.len() as u32;
    let cart_instances = make_buf(
        &[0u8; FIGURE_INSTANCE_FLOATS * 4],
        BufferUsages::VERTEX | BufferUsages::COPY_DST,
    );

    let msaa_color = (sample_count > 1).then(|| {
        Owned::new(
            make_msaa_color(&device, width, height, scene_format, sample_count),
            explicit_destroy,
        )
    });
    let msaa_depth = Owned::new(
        make_depth(&device, width, height, sample_count, !webgl),
        explicit_destroy,
    );

    let post_pipes =
        hdr.then(|| post::PostPipelines::new(&device, config.format, sample_count, webgl));
    let post = post_pipes.as_ref().map(|pipes| {
        post::Post::new(
            &device,
            pipes,
            config.format,
            width,
            height,
            false,
            sample_count,
            &msaa_depth,
            explicit_destroy,
        )
    });

    Ok(Viewer {
        scene_format,
        post_pipes,
        post,
        failed,
        surface,
        device,
        queue,
        config,
        instances,
        ocean: None,
        effects: None,
        building_poses: None,
        character_poses: None,
        maps,
        lamp_map: None,
        lamps_dirty: false,
        harbor_lamps: Default::default(),
        waves,
        live_layout,
        live_group,
        shadow_group,
        live_frame,
        tex_array,
        tex_view,
        tex_sampler,
        tex_size,
        tex_mips,
        shadow_tex,
        shadow_view,
        static_shadow_tex,
        static_shadow_view,
        static_shadow_dirty: true,
        cached_shadow_vp: None,
        shadow_frame_counter: 0,
        last_shadow_seconds: f32::NAN,
        last_shadow_ms: f64::NAN,
        display_ms: 0.0,
        paused: false,
        shadow_sampler,
        wear_texture,
        wear_view,
        wear_sampler,
        wear_size: (1, 1),
        sample_count,
        max_texture_dim,
        backend_name,
        msaa_color,
        msaa_depth,
        sky_pipeline,
        terrain_pipeline,
        world_pipeline,
        house_pipeline,
        prop_pipeline,
        instanced_pipeline,
        grass,
        leaves_pipeline,
        leaves_instanced_pipeline,
        street_world_pipeline,
        street_instanced_pipeline,
        water_pipeline,
        foam_pipeline,
        live_actor_pipeline,
        walker_pipeline,
        cart_pipeline,
        shadow_world_pipeline,
        shadow_layout: shadow_bgl,
        shadow_instanced_pipeline,
        shadow_actor_pipeline,
        shadow_walker_pipeline,
        shadow_cart_pipeline,
        walker_vertices,
        walker_indices,
        walker_index_count,
        walker_instances,
        cart_vertices,
        cart_indices,
        cart_index_count,
        cart_instances,
        world_chunks: BTreeMap::new(),
        instanced_chunks: BTreeMap::new(),
        culling_enabled: true,
        quality: 0,
        cull_stats: culling::CullStats::default(),
        tapes: tape::Tapes::default(),
        picking: picking::BuildingPicker::default(),
        _teardown: teardown,
    })
}


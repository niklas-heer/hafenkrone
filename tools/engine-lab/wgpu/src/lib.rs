mod characters;
mod coast;
mod culling;
mod effects;
#[cfg_attr(not(any(target_arch = "wasm32", test)), allow(dead_code))]
mod figures;
mod ocean;
mod picking;
mod poses;
mod resources;
mod spatial;
mod surface;

use characters::PoseStream;
use resources::{GpuResource, Owned, Shared};
use std::collections::BTreeMap;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc,
};
use wasm_bindgen::prelude::*;
use wgpu::{util::DeviceExt, *};

#[cfg(target_arch = "wasm32")]
const TEX_SIZE_WEBGPU: u32 = 512;
#[cfg(target_arch = "wasm32")]
const TEX_SIZE_WEBGL: u32 = 256;
const TEX_LAYERS: u32 = 64;
#[cfg(target_arch = "wasm32")]
const SHADOW_SIZE: u32 = 2048;
#[cfg(target_arch = "wasm32")]
const LIVE_MSAA: u32 = 4;
const LIVE_FRAME_FLOATS: usize = 120;
const WORLD_VERTEX_FLOATS: usize = 12;
const INSTANCE_FLOATS: usize = 20;
const FIGURE_INSTANCE_FLOATS: usize = 12;

const ROLE_OPAQUE: u32 = 0;
const ROLE_TERRAIN: u32 = 1;
const ROLE_WATER: u32 = 2;
const ROLE_FOAM: u32 = 3;
const ROLE_ROAD: u32 = 4;

const NATURE_NO_SHADOW_START: u32 = 0x2800_0000;
const NATURE_NO_SHADOW_END: u32 = 0x3000_0000;

fn casts_shadow_instanced(key: u32) -> bool {
    !(NATURE_NO_SHADOW_START..NATURE_NO_SHADOW_END).contains(&key)
}

pub(crate) fn is_static_shadow_instanced(key: u32) -> bool {
    casts_shadow_instanced(key) && key != 900 && key < 0x4000_0000
}

fn shadow_vp_reusable(cached: &[f32; 16], next: &[f32]) -> bool {
    if next.len() < 16 {
        return false;
    }
    for i in 0..12 {
        if (cached[i] - next[i]).abs() > 1e-4 {
            return false;
        }
    }
    (cached[12] - next[12]).abs() <= 0.08
        && (cached[13] - next[13]).abs() <= 0.08
        && (cached[14] - next[14]).abs() <= 0.08
        && (cached[15] - next[15]).abs() <= 1e-4
}

const WORLD_LOD_DIST_SQ: f32 = 34.0 * 34.0;

struct WorldChunk {
    first: u32,
    vertices: Shared<Buffer>,
    indices: Shared<Buffer>,
    count: u32,
    overview_count: u32,
    role: u32,
    bounds: Option<culling::Aabb>,
}

impl WorldChunk {
    fn lod_count(&self, cam: [f32; 3]) -> u32 {
        if self.overview_count >= self.count {
            return self.count;
        }
        match self.bounds {
            Some(bounds) if bounds.dist_sq_to_point(cam) > WORLD_LOD_DIST_SQ => self.overview_count,
            _ => self.count,
        }
    }
}

struct InstancedChunk {
    vertices: Shared<Buffer>,
    indices: Shared<Buffer>,
    index_count: u32,
    instances: Shared<Buffer>,
    instance_count: u32,
    pose: Option<(PoseStream, u32)>,
    static_start: Option<u32>,
    local_bounds: Option<culling::Aabb>,
    world_bounds: Option<culling::Aabb>,
}

#[wasm_bindgen]
pub struct Viewer {
    surface: Surface<'static>,
    failed: Arc<AtomicBool>,
    device: Device,
    queue: Queue,
    config: SurfaceConfiguration,

    // Legacy replay path (6-float verts, 20-float frame)
    pipeline: RenderPipeline,
    actors: RenderPipeline,
    instances: Owned<Buffer>,
    replay_depth: Option<Owned<TextureView>>,
    group: BindGroup,
    camera: Owned<Buffer>,
    chunks: BTreeMap<u32, (Owned<Buffer>, Owned<Buffer>, u32)>,

    // Live textured + shadowed + animated-water path
    ocean: Option<ocean::Ocean>,
    effects: Option<effects::Effects>,
    building_poses: Option<Owned<Buffer>>,
    character_poses: Option<Owned<Buffer>>,
    live_layout: BindGroupLayout,
    live_group: BindGroup,
    shadow_group: BindGroup,
    live_frame: Owned<Buffer>,
    tex_array: Owned<Texture>,
    tex_view: TextureView,
    tex_sampler: Sampler,
    tex_size: u32,
    tex_mips: u32,
    shadow_tex: Owned<Texture>,
    shadow_view: Owned<TextureView>,
    static_shadow_tex: Option<Owned<Texture>>,
    static_shadow_view: Option<Owned<TextureView>>,
    static_shadow_dirty: bool,
    cached_shadow_vp: Option<[f32; 16]>,
    shadow_frame_counter: u32,
    last_shadow_seconds: f32,
    shadow_sampler: Sampler,
    wear_texture: Owned<Texture>,
    wear_view: TextureView,
    wear_sampler: Sampler,
    wear_size: (u32, u32),
    sample_count: u32,
    max_texture_dim: u32,
    backend_name: &'static str,
    msaa_color: Option<Owned<TextureView>>,
    msaa_depth: Owned<TextureView>,

    sky_pipeline: RenderPipeline,
    terrain_pipeline: RenderPipeline,
    world_pipeline: RenderPipeline,
    street_world_pipeline: RenderPipeline,
    street_instanced_pipeline: RenderPipeline,
    instanced_pipeline: RenderPipeline,
    water_pipeline: RenderPipeline,
    foam_pipeline: RenderPipeline,
    live_actor_pipeline: RenderPipeline,
    walker_pipeline: RenderPipeline,
    cart_pipeline: RenderPipeline,
    shadow_world_pipeline: RenderPipeline,
    shadow_instanced_pipeline: RenderPipeline,
    shadow_actor_pipeline: RenderPipeline,
    shadow_walker_pipeline: RenderPipeline,
    shadow_cart_pipeline: RenderPipeline,

    walker_vertices: Owned<Buffer>,
    walker_indices: Owned<Buffer>,
    walker_index_count: u32,
    walker_instances: Owned<Buffer>,
    cart_vertices: Owned<Buffer>,
    cart_indices: Owned<Buffer>,
    cart_index_count: u32,
    cart_instances: Owned<Buffer>,

    world_chunks: BTreeMap<u32, WorldChunk>,
    instanced_chunks: BTreeMap<u32, InstancedChunk>,
    culling_enabled: bool,
    cull_stats: culling::CullStats,
    picking: picking::BuildingPicker,
    // Last field: destroys the WebGPU device after all owned/shared resources drop.
    _teardown: Option<Owned<Device>>,
}

fn srgb_to_linear_u8(v: u8) -> f32 {
    let s = f32::from(v) / 255.0;
    if s <= 0.04045 {
        s / 12.92
    } else {
        ((s + 0.055) / 1.055).powf(2.4)
    }
}

fn linear_to_srgb_u8(l: f32) -> u8 {
    let c = l.clamp(0.0, 1.0);
    let s = if c <= 0.0031308 {
        12.92 * c
    } else {
        1.055 * c.powf(1.0 / 2.4) - 0.055
    };
    (s * 255.0 + 0.5).clamp(0.0, 255.0) as u8
}

struct SrgbLuts {
    to_linear: [f32; 256],
    to_srgb: [u8; 4096],
}

impl SrgbLuts {
    fn new() -> Self {
        let mut to_linear = [0.0f32; 256];
        for (i, slot) in to_linear.iter_mut().enumerate() {
            *slot = srgb_to_linear_u8(i as u8);
        }
        let mut to_srgb = [0u8; 4096];
        for (i, slot) in to_srgb.iter_mut().enumerate() {
            *slot = linear_to_srgb_u8(i as f32 / 4095.0);
        }
        Self { to_linear, to_srgb }
    }
}

/// 2x2 sRGB-aware mip downsample for RGBA8 sRGB textures (preserves brightness & alpha).
fn downsample_mip_srgb(src: &[u8], src_size: u32, luts: &SrgbLuts) -> Vec<u8> {
    let dst_size = (src_size / 2).max(1);
    let mut dst = vec![0u8; (dst_size * dst_size * 4) as usize];
    let stride = (src_size * 4) as usize;
    for y in 0..dst_size {
        let sy = (y * 2) as usize;
        for x in 0..dst_size {
            let sx = (x * 2) as usize;
            let o00 = sy * stride + sx * 4;
            let o10 = o00 + 4;
            let o01 = (sy + 1) * stride + sx * 4;
            let o11 = o01 + 4;
            let out = ((y * dst_size + x) * 4) as usize;
            for ch in 0..3 {
                let lin = 0.25
                    * (luts.to_linear[src[o00 + ch] as usize]
                        + luts.to_linear[src[o10 + ch] as usize]
                        + luts.to_linear[src[o01 + ch] as usize]
                        + luts.to_linear[src[o11 + ch] as usize]);
                let idx = ((lin * 4095.0 + 0.5) as usize).min(4095);
                dst[out + ch] = luts.to_srgb[idx];
            }
            let a = (u16::from(src[o00 + 3])
                + u16::from(src[o10 + 3])
                + u16::from(src[o01 + 3])
                + u16::from(src[o11 + 3])
                + 2)
                / 4;
            dst[out + 3] = a as u8;
        }
    }
    dst
}

fn upload_texture_mips(
    queue: &Queue,
    texture: &Texture,
    layer: u32,
    tex_size: u32,
    tex_mips: u32,
    rgba: &[u8],
) {
    let luts = SrgbLuts::new();
    let mut level_data = rgba.to_vec();
    let mut size = tex_size;
    for mip in 0..tex_mips {
        queue.write_texture(
            TexelCopyTextureInfo {
                texture,
                mip_level: mip,
                origin: Origin3d {
                    x: 0,
                    y: 0,
                    z: layer,
                },
                aspect: TextureAspect::All,
            },
            &level_data,
            TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(size * 4),
                rows_per_image: Some(size),
            },
            Extent3d {
                width: size,
                height: size,
                depth_or_array_layers: 1,
            },
        );
        if size > 1 {
            level_data = downsample_mip_srgb(&level_data, size, &luts);
            size /= 2;
        }
    }
}

fn make_depth(device: &Device, width: u32, height: u32, sample_count: u32) -> TextureView {
    device
        .create_texture(&TextureDescriptor {
            label: Some("depth"),
            size: Extent3d {
                width: width.max(1),
                height: height.max(1),
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count,
            dimension: TextureDimension::D2,
            format: TextureFormat::Depth24Plus,
            usage: TextureUsages::RENDER_ATTACHMENT,
            view_formats: &[],
        })
        .create_view(&Default::default())
}

fn make_msaa_color(
    device: &Device,
    width: u32,
    height: u32,
    format: TextureFormat,
    sample_count: u32,
) -> TextureView {
    device
        .create_texture(&TextureDescriptor {
            label: Some("msaa_color"),
            size: Extent3d {
                width: width.max(1),
                height: height.max(1),
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count,
            dimension: TextureDimension::D2,
            format,
            usage: TextureUsages::RENDER_ATTACHMENT,
            view_formats: &[],
        })
        .create_view(&Default::default())
}

fn make_wear_texture(device: &Device, width: u32, height: u32) -> (Texture, TextureView) {
    let tex = device.create_texture(&TextureDescriptor {
        label: Some("ground_wear"),
        size: Extent3d {
            width: width.max(1),
            height: height.max(1),
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: TextureDimension::D2,
        format: TextureFormat::R8Unorm,
        usage: TextureUsages::TEXTURE_BINDING | TextureUsages::COPY_DST,
        view_formats: &[],
    });
    let view = tex.create_view(&Default::default());
    (tex, view)
}

#[allow(clippy::too_many_arguments)]
fn make_live_bind_group(
    device: &Device,
    layout: &BindGroupLayout,
    live_frame: &Buffer,
    tex_view: &TextureView,
    tex_sampler: &Sampler,
    shadow_view: &TextureView,
    shadow_sampler: &Sampler,
    wear_view: &TextureView,
    wear_sampler: &Sampler,
) -> BindGroup {
    device.create_bind_group(&BindGroupDescriptor {
        label: Some("live_bind_group"),
        layout,
        entries: &[
            BindGroupEntry {
                binding: 0,
                resource: live_frame.as_entire_binding(),
            },
            BindGroupEntry {
                binding: 1,
                resource: BindingResource::TextureView(tex_view),
            },
            BindGroupEntry {
                binding: 2,
                resource: BindingResource::Sampler(tex_sampler),
            },
            BindGroupEntry {
                binding: 3,
                resource: BindingResource::TextureView(shadow_view),
            },
            BindGroupEntry {
                binding: 4,
                resource: BindingResource::Sampler(shadow_sampler),
            },
            BindGroupEntry {
                binding: 5,
                resource: BindingResource::TextureView(wear_view),
            },
            BindGroupEntry {
                binding: 6,
                resource: BindingResource::Sampler(wear_sampler),
            },
        ],
    })
}

fn world_vertex_layout() -> VertexBufferLayout<'static> {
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

fn instance_vertex_layout() -> VertexBufferLayout<'static> {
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

fn figure_vertex_layout() -> VertexBufferLayout<'static> {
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

fn figure_instance_layout() -> VertexBufferLayout<'static> {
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
    let msaa_supported = adapter
        .get_texture_format_features(config.format)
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
    let sample_count = if msaa_supported && !hidpi {
        LIVE_MSAA
    } else {
        1
    };
    let backend_name = if webgl { "webgl" } else { "webgpu" };

    // ------------------------------------------------------------------------
    // Legacy replay pipelines (unchanged contract for replay.mjs)
    // ------------------------------------------------------------------------
    let legacy_shader = device.create_shader_module(include_wgsl!("color.wgsl"));
    let legacy_layout = device.create_bind_group_layout(&BindGroupLayoutDescriptor {
        label: Some("legacy_bgl"),
        entries: &[BindGroupLayoutEntry {
            binding: 0,
            visibility: ShaderStages::VERTEX_FRAGMENT,
            ty: BindingType::Buffer {
                ty: BufferBindingType::Uniform,
                has_dynamic_offset: false,
                min_binding_size: None,
            },
            count: None,
        }],
    });
    let legacy_pl = device.create_pipeline_layout(&PipelineLayoutDescriptor {
        label: Some("legacy_pl"),
        bind_group_layouts: &[Some(&legacy_layout)],
        immediate_size: 0,
    });
    let make_legacy_pipeline = |entry: &str, buffer| {
        device.create_render_pipeline(&RenderPipelineDescriptor {
            label: Some(entry),
            layout: Some(&legacy_pl),
            vertex: VertexState {
                module: &legacy_shader,
                entry_point: Some(entry),
                compilation_options: Default::default(),
                buffers: &[Some(buffer)],
            },
            fragment: Some(FragmentState {
                module: &legacy_shader,
                entry_point: Some("fs"),
                compilation_options: Default::default(),
                targets: &[Some(config.format.into())],
            }),
            depth_stencil: Some(DepthStencilState {
                format: TextureFormat::Depth24Plus,
                depth_write_enabled: Some(true),
                depth_compare: Some(CompareFunction::LessEqual),
                stencil: Default::default(),
                bias: Default::default(),
            }),
            primitive: PrimitiveState {
                cull_mode: Some(Face::Back),
                ..Default::default()
            },
            multisample: Default::default(),
            multiview_mask: None,
            cache: None,
        })
    };
    let pipeline = make_legacy_pipeline(
        "vs",
        VertexBufferLayout {
            array_stride: 24,
            step_mode: VertexStepMode::Vertex,
            attributes: const { &vertex_attr_array![0 => Float32x3, 1 => Float32x3] },
        },
    );
    let actors = make_legacy_pipeline("actor", actor_instance_layout());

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
    let camera = make_buf(&[0; 80], BufferUsages::UNIFORM | BufferUsages::COPY_DST);
    let group = device.create_bind_group(&BindGroupDescriptor {
        label: Some("legacy_bg"),
        layout: &legacy_layout,
        entries: &[BindGroupEntry {
            binding: 0,
            resource: camera.as_entire_binding(),
        }],
    });

    // ------------------------------------------------------------------------
    // Live textured, shadowed, animated-water renderer resources & pipelines
    // ------------------------------------------------------------------------
    let live_shader = device.create_shader_module(include_wgsl!("live.wgsl"));
    let live_frame = make_buf(
        // The host writes the frame. The optional effects stream writes the last vec4.
        &vec![0u8; (LIVE_FRAME_FLOATS + 4) * 4],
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
        anisotropy_clamp: 2,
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
                visibility: ShaderStages::FRAGMENT,
                ty: BindingType::Texture {
                    sample_type: TextureSampleType::Float { filterable: true },
                    view_dimension: TextureViewDimension::D2,
                    multisampled: false,
                },
                count: None,
            },
            BindGroupLayoutEntry {
                binding: 6,
                visibility: ShaderStages::FRAGMENT,
                ty: BindingType::Sampler(SamplerBindingType::Filtering),
                count: None,
            },
        ],
    });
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
                    format: config.format,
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
        Some(BlendState::ALPHA_BLENDING),
    );
    let foam_pipeline = make_live_pipeline(
        "foam",
        "vs_foam",
        "fs_foam",
        &[Some(world_vertex_layout())],
        None,
        false,
        Some(BlendState::ALPHA_BLENDING),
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
            make_msaa_color(&device, width, height, config.format, sample_count),
            explicit_destroy,
        )
    });
    let msaa_depth = Owned::new(
        make_depth(&device, width, height, sample_count),
        explicit_destroy,
    );

    Ok(Viewer {
        failed,
        surface,
        device,
        queue,
        config,
        pipeline,
        actors,
        instances,
        replay_depth: None,
        group,
        camera,
        chunks: BTreeMap::new(),
        ocean: None,
        effects: None,
        building_poses: None,
        character_poses: None,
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
        instanced_pipeline,
        street_world_pipeline,
        street_instanced_pipeline,
        water_pipeline,
        foam_pipeline,
        live_actor_pipeline,
        walker_pipeline,
        cart_pipeline,
        shadow_world_pipeline,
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
        cull_stats: culling::CullStats::default(),
        picking: picking::BuildingPicker::default(),
        _teardown: teardown,
    })
}

impl Viewer {
    fn is_webgpu(&self) -> bool {
        self.backend_name == "webgpu"
    }

    fn own<T: GpuResource>(&self, resource: T) -> Owned<T> {
        Owned::new(resource, self.is_webgpu())
    }

    fn share<T: GpuResource>(&self, resource: T) -> Shared<T> {
        Shared::new(resource, self.is_webgpu())
    }

    // The camera, reflection and shadow passes must use the same pose offsets.
    fn instances<'a>(&'a self, chunk: &'a InstancedChunk) -> (&'a Buffer, u32) {
        match chunk.pose {
            None => (&chunk.instances, chunk.static_start.unwrap_or(0)),
            Some((PoseStream::Buildings, start)) => {
                (self.building_poses.as_deref().unwrap(), start)
            }
            Some((PoseStream::Characters, start)) => {
                (self.character_poses.as_deref().unwrap(), start)
            }
        }
    }

    // One write per stream. Buildings can keep their last pose while walkers move.
    fn upload_poses(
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
    pub fn backend(&self) -> String {
        self.backend_name.to_string()
    }

    pub fn gpu_failed(&self) -> bool {
        self.failed.load(Ordering::Relaxed)
    }

    pub fn resize(&mut self, width: u32, height: u32) {
        let width = width.clamp(1, self.max_texture_dim);
        let height = height.clamp(1, self.max_texture_dim);
        self.config.width = width;
        self.config.height = height;
        self.surface.configure(&self.device, &self.config);
        let explicit_destroy = self.is_webgpu();
        self.replay_depth = None;
        self.msaa_color = None;
        self.msaa_color = (self.sample_count > 1).then(|| {
            Owned::new(
                make_msaa_color(
                    &self.device,
                    width,
                    height,
                    self.config.format,
                    self.sample_count,
                ),
                explicit_destroy,
            )
        });
        self.msaa_depth = Owned::new(
            make_depth(&self.device, width, height, self.sample_count),
            explicit_destroy,
        );
    }

    pub fn remove(&mut self, key: u32) {
        self.chunks.remove(&key);
    }

    pub fn upload(&mut self, key: u32, data: &[f32], triangles: &[u32]) {
        let make = |contents: &[u8], usage| {
            self.own(self.device.create_buffer_init(&util::BufferInitDescriptor {
                label: None,
                contents,
                usage,
            }))
        };
        let vertices = make(bytemuck::cast_slice(data), BufferUsages::VERTEX);
        let indices = make(bytemuck::cast_slice(triangles), BufferUsages::INDEX);
        self.chunks
            .insert(key, (vertices, indices, triangles.len() as u32));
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
            self.live_group = make_live_bind_group(
                &self.device,
                &self.live_layout,
                &self.live_frame,
                &self.tex_view,
                &self.tex_sampler,
                &self.shadow_view,
                &self.shadow_sampler,
                &self.wear_view,
                &self.wear_sampler,
            );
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
                bounds,
            },
        );
        if role == ROLE_OPAQUE || prev.is_some_and(|c| c.role == ROLE_OPAQUE) {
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

    /// Full live rendering pass with legacy 4-float actor array only.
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

        if let Some(sea) = &self.ocean {
            sea.reflect(self, &mut cmd, walker_count, cart_count, cam_pos);
        }

        // 2. Main Color Pass (4x MSAA when supported, 1x fallback otherwise)
        {
            let (color_view, resolve_target, color_store) = match &self.msaa_color {
                Some(msaa) => (&**msaa, Some(&swapchain_view), StoreOp::Discard),
                None => (&swapchain_view, None, StoreOp::Store),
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
                        store: StoreOp::Discard,
                    }),
                    stencil_ops: None,
                }),
                ..Default::default()
            });
            pass.set_bind_group(0, &self.live_group, &[]);
            let mut last_vb0 = 0usize;
            let mut last_vb1 = 0usize;
            let mut last_ib = 0usize;

            // Terrain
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

            // Opaque buildings, roads, piers, sites
            let street_tour = frame[119] > 0.0;
            pass.set_pipeline(if street_tour {
                &self.street_world_pipeline
            } else {
                &self.world_pipeline
            });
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
                pass.set_pipeline(if street_tour {
                    &self.street_instanced_pipeline
                } else {
                    &self.instanced_pipeline
                });
                for chunk in self.instanced_chunks.values() {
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
            if let Some(sea) = &self.ocean {
                pass.set_pipeline(&sea.sky);
                pass.set_bind_group(1, &sea.group, &[]);
            } else {
                pass.set_pipeline(&self.sky_pipeline);
            }
            pass.draw(0..3, 0..1);

            // Animated coastal ocean (alpha-blended, depth-tested against terrain)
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

        self.cull_stats = cull_stats;
        self.queue.submit([cmd.finish()]);
        self.queue.present(target);
        Ok(true)
    }

    /// Legacy replay path preserved intact for tools/engine-lab/replay.mjs.
    pub fn draw(&mut self, view: &[f32], agents: &[f32]) -> Result<(), JsValue> {
        if view.len() != 20 || !agents.len().is_multiple_of(4) {
            return Err("invalid frame".into());
        }
        let bytes = bytemuck::cast_slice(agents);
        if bytes.len() as u64 > self.instances.size() {
            self.instances = self.own(self.device.create_buffer(&BufferDescriptor {
                label: None,
                size: bytes.len().next_power_of_two() as u64,
                usage: BufferUsages::VERTEX | BufferUsages::COPY_DST,
                mapped_at_creation: false,
            }));
        }
        if !bytes.is_empty() {
            self.queue.write_buffer(&self.instances, 0, bytes);
        }
        let target = match self.surface.get_current_texture() {
            CurrentSurfaceTexture::Success(t) | CurrentSurfaceTexture::Suboptimal(t) => t,
            _ => return Err("surface unavailable".into()),
        };
        self.queue
            .write_buffer(&self.camera, 0, bytemuck::cast_slice(view));
        let color = target.texture.create_view(&Default::default());
        // Live play only needs the MSAA depth attachment.
        let explicit_destroy = self.is_webgpu();
        let depth = self.replay_depth.get_or_insert_with(|| {
            Owned::new(
                make_depth(&self.device, self.config.width, self.config.height, 1),
                explicit_destroy,
            )
        });
        let mut cmd = self.device.create_command_encoder(&Default::default());
        {
            let mut pass = cmd.begin_render_pass(&RenderPassDescriptor {
                color_attachments: &[Some(RenderPassColorAttachment {
                    view: &color,
                    depth_slice: None,
                    resolve_target: None,
                    ops: Operations {
                        load: LoadOp::Clear(Color::BLACK),
                        store: StoreOp::Store,
                    },
                })],
                depth_stencil_attachment: Some(RenderPassDepthStencilAttachment {
                    view: depth,
                    depth_ops: Some(Operations {
                        load: LoadOp::Clear(1.),
                        store: StoreOp::Discard,
                    }),
                    stencil_ops: None,
                }),
                ..Default::default()
            });
            pass.set_pipeline(&self.pipeline);
            pass.set_bind_group(0, &self.group, &[]);
            for (&key, (vertices, indices, count)) in &self.chunks {
                pass.set_vertex_buffer(0, vertices.slice(..));
                pass.set_index_buffer(indices.slice(..), IndexFormat::Uint32);
                // Only chunk zero contains water.
                let instance = u32::from(key != 0);
                pass.draw_indexed(0..*count, 0, instance..instance + 1);
            }
            pass.set_pipeline(&self.actors);
            pass.set_vertex_buffer(0, self.instances.slice(..));
            pass.draw(0..72, 0..(agents.len() / 4) as u32);
        }
        self.queue.submit([cmd.finish()]);
        self.queue.present(target);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn srgb_roundtrip_is_exact() {
        for v in 0u8..=255 {
            let lin = srgb_to_linear_u8(v);
            assert_eq!(linear_to_srgb_u8(lin), v);
        }
    }

    #[test]
    fn mip_downsample_preserves_solid_color_and_energy() {
        // 4x4 checkerboard of black (0) and white (255): linear average is 0.5 -> sRGB ~188
        let mut src = vec![0u8; 4 * 4 * 4];
        for y in 0..4 {
            for x in 0..4 {
                let o = (y * 4 + x) * 4;
                let v = if (x + y) % 2 == 0 { 255 } else { 0 };
                src[o] = v;
                src[o + 1] = v;
                src[o + 2] = v;
                src[o + 3] = 200;
            }
        }
        let luts = SrgbLuts::new();
        let dst = downsample_mip_srgb(&src, 4, &luts);
        assert_eq!(dst.len(), 2 * 2 * 4);
        // Linear 0.5 encodes to ~188 in sRGB (not naive 128).
        assert!((186..=190).contains(&dst[0]), "got {}", dst[0]);
        assert_eq!(dst[3], 200);
    }

    #[test]
    fn shadow_cache_key_classification_and_reuse_thresholds() {
        assert!(is_static_shadow_instanced(0x1000_0000));
        assert!(is_static_shadow_instanced(0x2000_0000));
        assert!(!casts_shadow_instanced(NATURE_NO_SHADOW_START));
        assert!(!is_static_shadow_instanced(NATURE_NO_SHADOW_START));
        assert!(casts_shadow_instanced(900));
        assert!(!is_static_shadow_instanced(900));
        assert!(casts_shadow_instanced(0x4000_0000));
        assert!(!is_static_shadow_instanced(0x4000_0000));

        let mut base = [0.0f32; 16];
        base[0] = 0.02;
        base[5] = 0.02;
        base[10] = -0.01;
        base[15] = 1.0;
        let mut shifted = base;
        shifted[12] += 0.05;
        shifted[13] -= 0.05;
        assert!(shadow_vp_reusable(&base, &shifted));
        shifted[12] += 0.05;
        assert!(!shadow_vp_reusable(&base, &shifted));
        let mut rotated = base;
        rotated[0] += 0.001;
        assert!(!shadow_vp_reusable(&base, &rotated));
    }
}

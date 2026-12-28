mod bake;
mod characters;
mod coast;
mod culling;
mod effects;
#[cfg_attr(not(any(target_arch = "wasm32", test)), allow(dead_code))]
mod figures;
mod grass;
mod ocean;
mod picking;
mod poses;
mod post;
mod resources;
mod spatial;
mod draw;
mod init;
mod lamps;
mod surface;
mod tape;
mod textures;
mod upload;
mod waves;

use init::{
    figure_instance_layout, figure_vertex_layout, instance_vertex_layout, world_vertex_layout,
};
use textures::*;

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

const LIVE_WGSL: &str = concat!(
    include_str!("shaders/common.wgsl"),
    "\n",
    include_str!("shaders/world.wgsl"),
    "\n",
    include_str!("shaders/leaves.wgsl"),
    "\n",
    include_str!("shaders/grass.wgsl"),
    "\n",
    include_str!("shaders/crowd.wgsl"),
);
/// Both targets share one set of shaders. The constant selects linear output for
/// the HDR scene or tone mapped output for a canvas without a post pass.
fn shader_source(hdr: bool, parts: &[&str]) -> ShaderSource<'static> {
    ShaderSource::Wgsl(format!("const HDR_OUT: bool = {hdr};\n{}", parts.join("\n")).into())
}

// Destination alpha carries the share of skylight for ambient occlusion, so
// anything translucent fades it out along with the surface behind.
const FADE_SKYLIGHT: BlendComponent = BlendComponent {
    src_factor: BlendFactor::Zero,
    dst_factor: BlendFactor::OneMinusSrcAlpha,
    operation: BlendOperation::Add,
};
const OVER: BlendState = BlendState {
    color: BlendState::ALPHA_BLENDING.color,
    alpha: FADE_SKYLIGHT,
};
const OVER_PREMULTIPLIED: BlendState = BlendState {
    color: BlendState::PREMULTIPLIED_ALPHA_BLENDING.color,
    alpha: FADE_SKYLIGHT,
};

const WORLD_VERTEX_FLOATS: usize = 12;
const INSTANCE_FLOATS: usize = 20;
const FIGURE_INSTANCE_FLOATS: usize = 12;

const ROLE_OPAQUE: u32 = 0;
const ROLE_TERRAIN: u32 = 1;
const ROLE_WATER: u32 = 2;
const ROLE_FOAM: u32 = 3;
const ROLE_ROAD: u32 = 4;
const ROLE_LEAVES: u32 = 5;

const NATURE_INST_START: u32 = 0x2000_0000;
const NATURE_NO_SHADOW_START: u32 = 0x2800_0000;
const NATURE_NO_SHADOW_END: u32 = 0x3000_0000;
/// Leaf cards of instanced trees. The sculpted crown below them casts the shadow.
const LEAF_START: u32 = 0x2c00_0000;

/// Leaf cards of moving crowns, such as a swaying orchard.
const MOVING_LEAF_START: u32 = 0x4800_0000;
const MOVING_LEAF_END: u32 = 0x5000_0000;

fn is_leaves(key: u32) -> bool {
    (LEAF_START..NATURE_NO_SHADOW_END).contains(&key)
        || (MOVING_LEAF_START..MOVING_LEAF_END).contains(&key)
}

fn casts_shadow_instanced(key: u32) -> bool {
    !(NATURE_NO_SHADOW_START..NATURE_NO_SHADOW_END).contains(&key) && !is_leaves(key)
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

/// Whether any vertex is rock (mark 200 and up), a person (230 and up) or the
/// core of a crown (kind 6). See `fs_house` in world.wgsl.
fn needs_rich_shader(data: &[f32]) -> bool {
    data.chunks_exact(WORLD_VERTEX_FLOATS).any(|v| {
        let packed = v[11].to_bits();
        (packed >> 16) & 0xff >= 200 || (packed >> 24) & 7 == 6
    })
}

const WORLD_LOD_DIST_SQ: f32 = 34.0 * 34.0;
const WORLD_LOD_TIGHT_DIST_SQ: f32 = 20.0 * 20.0;
const MAX_QUALITY_LEVEL: u32 = 5;

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct QualitySettings {
    pub ao: bool,
    pub bloom: bool,
    pub edges: bool,
    pub grass_scale: f32,
    pub wave_interval: f32,
    /// Display time the shadows may lag behind, 0 for the default frame pace.
    pub shadow_interval_ms: f64,
    pub lod_dist_sq: f32,
}

pub(crate) fn quality_settings(level: u32) -> QualitySettings {
    match level.min(MAX_QUALITY_LEVEL) {
        0 => QualitySettings {
            ao: true,
            bloom: true,
            edges: true,
            grass_scale: 1.0,
            wave_interval: 1.0 / 70.0,
            shadow_interval_ms: 0.0,
            lod_dist_sq: WORLD_LOD_DIST_SQ,
        },
        1 => QualitySettings {
            ao: false,
            bloom: false,
            edges: true,
            grass_scale: 0.45,
            wave_interval: 1.0 / 20.0,
            shadow_interval_ms: 0.0,
            lod_dist_sq: WORLD_LOD_DIST_SQ,
        },
        2 | 3 => QualitySettings {
            ao: false,
            bloom: false,
            edges: false,
            grass_scale: 0.0,
            wave_interval: 1.0 / 12.0,
            shadow_interval_ms: 130.0,
            lod_dist_sq: WORLD_LOD_DIST_SQ,
        },
        4 => QualitySettings {
            ao: false,
            bloom: false,
            edges: false,
            grass_scale: 0.0,
            wave_interval: 1.0 / 10.0,
            shadow_interval_ms: 200.0,
            lod_dist_sq: WORLD_LOD_TIGHT_DIST_SQ,
        },
        _ => QualitySettings {
            ao: false,
            bloom: false,
            edges: false,
            grass_scale: 0.0,
            wave_interval: 1.0 / 6.0,
            shadow_interval_ms: 400.0,
            lod_dist_sq: WORLD_LOD_TIGHT_DIST_SQ,
        },
    }
}

/// Whether moving shadows need a fresh map. Reduced levels wait in display time,
/// so a slow device never waits longer. A pause catches up to the last pose once.
pub(crate) fn shadow_due(
    moved: bool,
    paused: bool,
    interval_ms: f64,
    elapsed_ms: f64,
    frames: u32,
    cadence: u32,
) -> bool {
    moved
        && (paused
            || if interval_ms > 0.0 {
                !(0.0..interval_ms).contains(&elapsed_ms)
            } else {
                frames >= cadence
            })
}

struct WorldChunk {
    first: u32,
    vertices: Shared<Buffer>,
    indices: Shared<Buffer>,
    count: u32,
    overview_count: u32,
    role: u32,
    /// Holds rock, people or crowns, which need the full world shader.
    rich: bool,
    bounds: Option<culling::Aabb>,
    lamps: Vec<lamps::Lamp>,
}

impl WorldChunk {
    fn lod_count(&self, cam: [f32; 3], lod_dist_sq: f32) -> u32 {
        if self.overview_count >= self.count {
            return self.count;
        }
        match self.bounds {
            Some(bounds) if bounds.dist_sq_to_point(cam) > lod_dist_sq => self.overview_count,
            _ => self.count,
        }
    }
}

struct InstancedChunk {
    vertices: Shared<Buffer>,
    indices: Shared<Buffer>,
    index_count: u32,
    rich: bool,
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
    scene_format: TextureFormat,
    post_pipes: Option<post::PostPipelines>,
    post: Option<post::Post>,

    instances: Owned<Buffer>,

    // Live textured + shadowed + animated-water path
    ocean: Option<ocean::Ocean>,
    effects: Option<effects::Effects>,
    building_poses: Option<Owned<Buffer>>,
    character_poses: Option<Owned<Buffer>>,
    maps: LiveMaps,
    lamp_map: Option<Owned<Texture>>,
    lamps_dirty: bool,
    /// Lights of the buildings at the harbour, by the key of their chunk.
    harbor_lamps: std::collections::HashMap<u32, Vec<lamps::Lamp>>,
    waves: waves::Waves,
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
    last_shadow_ms: f64,
    display_ms: f64,
    paused: bool,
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
    house_pipeline: RenderPipeline,
    prop_pipeline: RenderPipeline,
    street_world_pipeline: RenderPipeline,
    street_instanced_pipeline: RenderPipeline,
    instanced_pipeline: RenderPipeline,
    grass: grass::Grass,
    leaves_pipeline: RenderPipeline,
    leaves_instanced_pipeline: RenderPipeline,
    water_pipeline: RenderPipeline,
    foam_pipeline: RenderPipeline,
    live_actor_pipeline: RenderPipeline,
    walker_pipeline: RenderPipeline,
    cart_pipeline: RenderPipeline,
    shadow_world_pipeline: RenderPipeline,
    shadow_layout: BindGroupLayout,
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
    quality: u32,
    cull_stats: culling::CullStats,
    tapes: tape::Tapes,
    picking: picking::BuildingPicker,
    // Last field: destroys the WebGPU device after all owned/shared resources drop.
    _teardown: Option<Owned<Device>>,
}

impl Viewer {
    /// Call after replacing any texture that the scene shaders read.
    fn bind_live_maps(&mut self) {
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
            &self.maps,
            &self.waves.view,
        );
    }

    fn is_hdr(&self) -> bool {
        self.post_pipes.is_some()
    }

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

}

#[wasm_bindgen]
impl Viewer {
    pub fn backend(&self) -> String {
        self.backend_name.to_string()
    }

    pub fn gpu_failed(&self) -> bool {
        self.failed.load(Ordering::Relaxed)
    }

    pub fn set_quality(&mut self, level: u32) {
        self.quality = level.min(MAX_QUALITY_LEVEL);
    }

    /// Display time and pause state of the next frame. Shadows are paced by it.
    pub fn set_pace(&mut self, display_ms: f64, paused: bool) {
        self.display_ms = display_ms;
        self.paused = paused;
    }

    pub fn quality(&self) -> u32 {
        self.quality
    }

}

#[cfg(test)]
mod tests {
    use super::*;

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

    #[test]
    fn shadows_follow_display_time_and_catch_up_on_pause() {
        // Three frames at 6 fps are enough at the lowest level, not twenty-four.
        assert!(!shadow_due(true, false, 400.0, 332.0, 2, 3));
        assert!(shadow_due(true, false, 400.0, 498.0, 3, 3));
        // Frames alone do not matter once an interval is set.
        assert!(!shadow_due(true, false, 400.0, 100.0, 24, 3));
        assert!(shadow_due(true, true, 400.0, 10.0, 0, 3));
        assert!(!shadow_due(false, true, 400.0, 9_000.0, 99, 3));
        // The first map and a clock that ran backwards are always due.
        assert!(shadow_due(true, false, 400.0, f64::NAN, 0, 3));
        assert!(shadow_due(true, false, 400.0, -5.0, 0, 3));
        // Full detail keeps its frame pace.
        assert!(!shadow_due(true, false, 0.0, 9_000.0, 2, 3));
        assert!(shadow_due(true, false, 0.0, 0.0, 3, 3));
    }

    #[test]
    fn quality_ladder_trims_effects_progressively_and_clamps() {
        let full = quality_settings(0);
        assert!(full.ao && full.bloom && full.edges);
        assert_eq!(full.grass_scale, 1.0);
        assert_eq!(full.shadow_interval_ms, 0.0);

        let trim1 = quality_settings(1);
        assert!(!trim1.ao && !trim1.bloom && trim1.edges);
        assert!(trim1.grass_scale > 0.0 && trim1.grass_scale < 1.0);

        let trim2 = quality_settings(2);
        assert!(!trim2.ao && !trim2.bloom && !trim2.edges);
        assert_eq!(trim2.grass_scale, 0.0);
        assert!(trim2.shadow_interval_ms > 100.0);

        let ultra = quality_settings(99);
        assert_eq!(ultra, quality_settings(MAX_QUALITY_LEVEL));
        assert!(ultra.shadow_interval_ms > trim2.shadow_interval_ms);
        assert!(ultra.lod_dist_sq < full.lod_dist_sq);
    }
}

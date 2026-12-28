//! The moving sea surface: a small tile of wave slopes, drawn fresh each frame.
use super::*;
use std::f32::consts::TAU;

const WAVES: usize = 32;
/// Gravity in tiles per second squared. One tile is about four metres.
const GRAVITY: f32 = 2.45;

struct Wave {
    cycles: [f32; 2],
    phase: f32,
    speed: f32,
    slope: f32,
}

pub(super) struct Waves {
    pub view: TextureView,
    _texture: Owned<Texture>,
    pipeline: RenderPipeline,
    group: BindGroup,
    uniform: Owned<Buffer>,
    levels: Vec<TextureView>,
    shrink: bake::Shrink,
    shrinks: Vec<BindGroup>,
    spectrum: Vec<Wave>,
    /// Time of the waves now in the texture.
    drawn: f32,
}

fn random(seed: &mut u32) -> f32 {
    *seed = seed.wrapping_add(0x9e37_79b9);
    let mut n = *seed;
    n = (n ^ (n >> 16)).wrapping_mul(0x21f0_aaad);
    n = (n ^ (n >> 15)).wrapping_mul(0x735a_2d97);
    (n ^ (n >> 15)) as f32 / u32::MAX as f32
}

/// Picks waves for one tile. The slopes add up to a root mean square of one.
fn cascade(tile: f32, longest: f32, shortest: f32, spread: f32, seed: &mut u32) -> Vec<Wave> {
    const WIND: f32 = 0.62;
    let mut waves: Vec<Wave> = Vec::with_capacity(WAVES);
    while waves.len() < WAVES {
        // Spread the lengths evenly by ratio, so no single one dominates.
        let step = (waves.len() as f32 + random(seed)) / WAVES as f32;
        let cycles = longest * (shortest / longest).powf(step);
        let bell = random(seed) + random(seed) + random(seed) - 1.5;
        let angle = WIND + bell * spread * (0.7 + 0.6 * step);
        let fit = [(angle.cos() * cycles).round(), (angle.sin() * cycles).round()];
        let length = fit[0].hypot(fit[1]);
        if length < 1. || waves.iter().any(|w| w.cycles == fit) {
            if random(seed) < 0.9 {
                continue;
            }
            // Dense low numbers run out of distinct waves. Accept a neighbour.
        }
        if length < 1. {
            continue;
        }
        let k = TAU * length / tile;
        waves.push(Wave {
            cycles: fit,
            phase: random(seed) * TAU,
            speed: (GRAVITY * k).sqrt(),
            slope: 0.6 + 0.8 * random(seed),
        });
    }
    let energy: f32 = waves.iter().map(|w| w.slope * w.slope * 0.5).sum();
    for wave in &mut waves {
        wave.slope /= energy.sqrt();
    }
    waves
}

impl Waves {
    pub fn new(device: &Device, hdr: bool, size: u32, explicit_destroy: bool) -> Self {
        let format = if hdr {
            TextureFormat::Rgba16Float
        } else {
            TextureFormat::Rgba8Unorm
        };
        let mips = size.ilog2() + 1;
        let texture = device.create_texture(&TextureDescriptor {
            label: Some("sea waves"),
            size: Extent3d {
                width: size,
                height: size,
                depth_or_array_layers: 1,
            },
            mip_level_count: mips,
            sample_count: 1,
            dimension: TextureDimension::D2,
            format,
            usage: TextureUsages::RENDER_ATTACHMENT | TextureUsages::TEXTURE_BINDING,
            view_formats: &[],
        });
        let levels = bake::mip_views(&texture);
        let module = device.create_shader_module(ShaderModuleDescriptor {
            label: Some("sea waves"),
            source: shader_source(hdr, &[include_str!("shaders/waves.wgsl")]),
        });
        let pipeline = bake::screen_pipeline(device, &module, "vs_waves", "fs_waves", format);
        let uniform = device.create_buffer(&BufferDescriptor {
            label: Some("wave spectrum"),
            size: (WAVES * 2 * 16) as u64,
            usage: BufferUsages::UNIFORM | BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let group = device.create_bind_group(&BindGroupDescriptor {
            label: Some("wave spectrum"),
            layout: &pipeline.get_bind_group_layout(0),
            entries: &[BindGroupEntry {
                binding: 0,
                resource: uniform.as_entire_binding(),
            }],
        });
        let shrink = bake::Shrink::new(device, format);
        let shrinks = shrink.chain(device, &levels);
        let mut seed = 20_817;
        let mut spectrum = cascade(24., 2.2, 15., 1.5, &mut seed);
        spectrum.extend(cascade(5.6, 2.6, 22., 1.7, &mut seed));
        Self {
            view: texture.create_view(&Default::default()),
            _texture: Owned::new(texture, explicit_destroy),
            pipeline,
            group,
            uniform: Owned::new(uniform, explicit_destroy),
            levels,
            shrink,
            shrinks,
            spectrum,
            drawn: f32::NAN,
        }
    }

    pub fn initialized(&self) -> bool {
        !self.drawn.is_nan()
    }

    pub fn draw(&mut self, queue: &Queue, cmd: &mut CommandEncoder, seconds: f32, min_interval: f32) {
        // Above sixty pictures a second (or at lowered quality), skip redundant wave bakes.
        if (seconds - self.drawn).abs() < min_interval {
            return;
        }
        self.drawn = seconds;
        let mut data = [[0f32; 4]; WAVES * 2];
        for (slot, w) in data.iter_mut().zip(&self.spectrum) {
            // Subtracting the motion sends each wave downwind.
            let phase = w.phase as f64 - w.speed as f64 * seconds as f64;
            *slot = [
                w.cycles[0],
                w.cycles[1],
                phase.rem_euclid(TAU as f64) as f32,
                w.slope,
            ];
        }
        queue.write_buffer(&self.uniform, 0, bytemuck::cast_slice(&data));
        bake::screen_pass(cmd, &self.pipeline, &self.group, &self.levels[0]);
        self.shrink.fill(cmd, &self.shrinks, &self.levels);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cascades_tile_seamlessly_and_share_one_scale() {
        let mut seed = 20_817;
        for waves in [
            cascade(24., 2.2, 15., 1.5, &mut seed),
            cascade(5.6, 2.6, 22., 1.7, &mut seed),
        ] {
            assert_eq!(waves.len(), WAVES);
            assert!(waves.iter().all(|w| w.cycles.iter().all(|c| c.fract() == 0.)));
            let energy: f32 = waves.iter().map(|w| w.slope * w.slope * 0.5).sum();
            assert!((energy - 1.).abs() < 1e-3);
            // The wind carries most waves the same way.
            let downwind = waves.iter().filter(|w| w.cycles[0] + w.cycles[1] > 0.).count();
            assert!(downwind > WAVES * 3 / 4, "{downwind}");
        }
    }
}

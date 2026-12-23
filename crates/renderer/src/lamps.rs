//! Warm light that windows and lamps cast on the streets after dark.
//!
//! Every glowing pane in an uploaded mesh becomes a small light. Together they
//! paint one top-down map of the town, which costs a single texture tap to read.
use super::*;
use std::collections::HashMap;

/// Map texels per tile.
const DETAIL: u32 = 4;
/// Tiles of open sea around the map. The exhibition is moored out there.
/// `lamp_light` in common.wgsl uses the same number.
const SEA: u32 = 18;
/// Brightness stored as full white.
const PEAK: f32 = 2.5;

#[derive(Clone, Copy, Debug, Default)]
pub(super) struct Lamp {
    at: [f32; 3],
    facing: [f32; 2],
    power: f32,
}

/// Collects the glowing triangles of a mesh, merging the panes of one window.
pub(super) fn lamps_in(data: &[f32], indices: &[u32]) -> Vec<Lamp> {
    let glow = |v: usize| (data[v * WORLD_VERTEX_FLOATS + 11].to_bits() >> 16) & 255;
    let mut merged: HashMap<[i32; 5], Lamp> = HashMap::new();
    for tri in indices.chunks_exact(3) {
        let v = [tri[0] as usize, tri[1] as usize, tri[2] as usize];
        let emissive = glow(v[0]);
        if emissive < 8 {
            continue;
        }
        let p = v.map(|v| {
            let o = v * WORLD_VERTEX_FLOATS;
            [data[o], data[o + 1], data[o + 2]]
        });
        let side = |a: [f32; 3], b: [f32; 3]| [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
        let (a, b) = (side(p[0], p[1]), side(p[0], p[2]));
        let cross = [
            a[1] * b[2] - a[2] * b[1],
            a[2] * b[0] - a[0] * b[2],
            a[0] * b[1] - a[1] * b[0],
        ];
        let twice = (cross[0] * cross[0] + cross[1] * cross[1] + cross[2] * cross[2]).sqrt();
        if !twice.is_finite() || twice < 1e-7 {
            continue;
        }
        let o = v[0] * WORLD_VERTEX_FLOATS;
        let normal = [data[o + 3], data[o + 5]];
        let power = 0.5 * twice * (emissive as f32 / 100.).min(1.5);
        let centre = [0, 1, 2].map(|k| (p[0][k] + p[1][k] + p[2][k]) / 3.);
        let key = [
            (centre[0] * 2.5).floor() as i32,
            (centre[1] * 2.) as i32,
            (centre[2] * 2.5).floor() as i32,
            (normal[0] * 1.4).round() as i32,
            (normal[1] * 1.4).round() as i32,
        ];
        let lamp = merged.entry(key).or_default();
        for k in 0..3 {
            lamp.at[k] += centre[k] * power;
        }
        lamp.facing[0] += normal[0] * power;
        lamp.facing[1] += normal[1] * power;
        lamp.power += power;
    }
    let mut lamps: Vec<_> = merged
        .into_values()
        .map(|mut lamp| {
            lamp.at = lamp.at.map(|v| v / lamp.power);
            lamp.facing = lamp.facing.map(|v| v / lamp.power);
            lamp
        })
        .collect();
    // Keep the painted map independent of the hash order.
    lamps.sort_by(|a, b| a.at.partial_cmp(&b.at).unwrap_or(std::cmp::Ordering::Equal));
    lamps
}

/// The white halls at the harbour have windows all around, and their light adds
/// up. It levels off, so that the walls stay darker than the panes.
fn soften(v: f32) -> f32 {
    const KNEE: f32 = 0.45;
    if v < KNEE {
        v
    } else {
        KNEE + 0.4 * (1. - (-(v - KNEE) / 0.4).exp())
    }
}

/// Paints the lamps into a map of `width` by `height` tiles and the sea around it.
fn paint<'a>(width: u32, height: u32, lamps: impl Iterator<Item = &'a Lamp>) -> Vec<f32> {
    let (w, h) = (
        ((width + 2 * SEA) * DETAIL) as i32,
        ((height + 2 * SEA) * DETAIL) as i32,
    );
    let mut light = vec![0f32; (w * h) as usize];
    let scale = DETAIL as f32;
    for lamp in lamps {
        // Upper floors light the street less. Panes facing up are lantern tops.
        let drop = (lamp.at[1] - 1.).max(0.);
        let strength = (lamp.power * 15.).min(1.) / (1. + drop * drop * 1.1);
        if strength < 0.02 {
            continue;
        }
        let wall = lamp.facing[0].hypot(lamp.facing[1]);
        let reach = 1.05 + drop * 0.45;
        // The pool lies in front of the pane.
        let cx = lamp.at[0] + lamp.facing[0] * 0.30 + 0.5 + SEA as f32;
        let cz = lamp.at[2] + lamp.facing[1] * 0.30 + 0.5 + SEA as f32;
        let r = (reach * 2.4 * scale).ceil() as i32;
        let (px, pz) = ((cx * scale) as i32, (cz * scale) as i32);
        for y in (pz - r).max(0)..=(pz + r).min(h - 1) {
            for x in (px - r).max(0)..=(px + r).min(w - 1) {
                let dx = (x as f32 + 0.5) / scale - cx;
                let dz = (y as f32 + 0.5) / scale - cz;
                let d2 = (dx * dx + dz * dz) / (reach * reach);
                if d2 > 5.5 {
                    continue;
                }
                let front = if wall > 0.4 {
                    // Nothing shines backwards through the wall.
                    let along = (dx * lamp.facing[0] + dz * lamp.facing[1]) / wall + 0.30;
                    (along / 0.35).clamp(0., 1.)
                } else {
                    1.
                };
                let taper = 1. - d2 / 5.5;
                light[(y * w + x) as usize] += strength * front * taper * taper / (1. + 2.2 * d2);
            }
        }
    }
    light
}

fn store(light: &[f32]) -> Vec<u8> {
    let byte = |&v: &f32| ((v / PEAK).min(1.).sqrt() * 255. + 0.5) as u8;
    light.iter().map(byte).collect()
}

impl Viewer {
    /// Repaints the map after an edit. Quiet frames skip it.
    pub(super) fn refresh_lamps(&mut self) {
        let (width, height) = self.wear_size;
        if !self.lamps_dirty || width <= 1 || height <= 1 {
            return;
        }
        self.lamps_dirty = false;
        let town = (self.world_chunks.iter())
            .filter(|(key, _)| !self.harbor_lamps.contains_key(key))
            .flat_map(|(_, chunk)| &chunk.lamps);
        let mut light = paint(width, height, town);
        let harbor = paint(width, height, self.harbor_lamps.values().flatten());
        light.iter_mut().zip(harbor).for_each(|(v, h)| *v += soften(h));
        let pixels = store(&light);
        let size = Extent3d {
            width: (width + 2 * SEA) * DETAIL,
            height: (height + 2 * SEA) * DETAIL,
            depth_or_array_layers: 1,
        };
        if self.lamp_map.as_ref().is_none_or(|map| map.size() != size) {
            let (texture, view) = make_wear_texture(&self.device, size.width, size.height);
            let old = self.lamp_map.replace(self.own(texture));
            self.maps.lamps = view;
            self.bind_live_maps();
            drop(old);
        }
        self.queue.write_texture(
            TexelCopyTextureInfo {
                texture: self.lamp_map.as_deref().unwrap(),
                mip_level: 0,
                origin: Origin3d::ZERO,
                aspect: TextureAspect::All,
            },
            &pixels,
            TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(size.width),
                rows_per_image: Some(size.height),
            },
            size,
        );
    }
}

#[wasm_bindgen]
impl Viewer {
    /// Hands in all glowing panes of a building at the harbour. They replace the
    /// lamps of the chunk `key`, because parts that move with the waves are not
    /// in it. An empty mesh takes the lights away.
    pub fn set_lamps(&mut self, key: u32, data: &[f32], indices: &[u32]) {
        self.lamps_dirty |= if indices.is_empty() {
            self.harbor_lamps.remove(&key).is_some()
        } else {
            self.harbor_lamps.insert(key, lamps_in(data, indices));
            true
        };
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pane(emissive: u32) -> (Vec<f32>, Vec<u32>) {
        let mut data = Vec::new();
        for (x, y) in [(5., 0.4), (5.4, 0.4), (5.4, 0.9), (5., 0.9)] {
            data.extend([x, y, 5., 0., 0., 1., 0., 0., 1., 1., 1.]);
            data.push(f32::from_bits(emissive << 16));
        }
        (data, vec![0, 1, 2, 0, 2, 3])
    }

    #[test]
    fn a_window_lights_the_ground_in_front_of_its_wall() {
        let (data, indices) = pane(100);
        let lamps = lamps_in(&data, &indices);
        assert!(!lamps.is_empty() && lamps.len() <= 2, "{lamps:?}");
        let map = store(&paint(10, 10, lamps.iter()));
        let at = |x: f32, z: f32| {
            let texel = |v: f32| ((v + 0.5 + SEA as f32) * DETAIL as f32) as usize;
            map[texel(z) * ((10 + 2 * SEA) * DETAIL) as usize + texel(x)]
        };
        assert!(at(5.2, 5.5) > 60, "{}", at(5.2, 5.5));
        assert_eq!(at(5.2, 4.5), 0);
        assert_eq!(at(0., 0.), 0);
    }

    #[test]
    fn a_window_beyond_the_shore_still_casts_light() {
        let (mut data, indices) = pane(100);
        for z in data.iter_mut().skip(2).step_by(WORLD_VERTEX_FLOATS) {
            *z = 21.;
        }
        let map = store(&paint(10, 10, lamps_in(&data, &indices).iter()));
        assert!(map.iter().any(|&v| v > 60));
    }

    #[test]
    fn many_windows_level_off() {
        assert_eq!(soften(0.3), 0.3);
        assert!(soften(0.9) > soften(0.6));
        assert!(soften(50.) < 0.9);
    }

    #[test]
    fn plain_walls_cast_no_light() {
        let (data, indices) = pane(0);
        assert!(lamps_in(&data, &indices).is_empty());
    }
}

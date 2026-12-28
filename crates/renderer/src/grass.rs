//! Meadow grass, dune grass and wild flowers. Tufts are scattered once over the
//! terrain mesh. Each cell keeps them in random order, so drawing only the
//! first part of a cell thins it evenly with distance.
use super::*;
use culling::Aabb;

const CELL: f32 = 8.;
/// Tufts per tile at arm's length.
const DENSITY: f32 = 84.;
/// Full density up to this distance. Beyond it falls with the square.
const NEAR: f32 = 11.;
const FAR: f32 = 58.;
const FLOWERS_FAR: f32 = 96.;
/// Five blades of five corners, three triangles each.
const TUFT_INDICES: u32 = 45;
/// Three stems of three corners, each with a blossom of four.
const FLOWER_INDICES: u32 = 27;

/// Blades share their corners, so a GPU places five instead of nine.
fn blade_indices() -> Vec<u16> {
    let tufts = (0..5).flat_map(|k| [0, 1, 2, 2, 1, 3, 2, 3, 4].map(|v| k * 5 + v));
    let flowers = (0..3).flat_map(|k| [0, 1, 2, 3, 4, 5, 5, 4, 6].map(|v| k * 7 + v));
    tufts.chain(flowers).collect()
}

const MEADOW: u32 = 0;
const DUNE: u32 = 1;
const WOOD: u32 = 2;

#[repr(C)]
#[derive(Clone, Copy, Debug, bytemuck::Pod, bytemuck::Zeroable)]
struct Tuft {
    x: f32,
    z: f32,
    /// Ground height / 2 as unorm16, then the position in its cell as unorm16.
    height_rank: u32,
    /// Angle, size, tone and kind, one byte each.
    look: u32,
}

#[derive(Default)]
struct Bed {
    tufts: Vec<Tuft>,
    flowers: Vec<Tuft>,
}

struct Cell {
    bounds: Aabb,
    tufts: std::ops::Range<u32>,
    flowers: std::ops::Range<u32>,
}

pub(super) struct Grass {
    tufts: RenderPipeline,
    flowers: RenderPipeline,
    share: f32,
    cells: Vec<Cell>,
    buffer: Option<Owned<Buffer>>,
    indices: Owned<Buffer>,
}

struct Dice(u32);
impl Dice {
    fn roll(&mut self) -> f32 {
        self.0 = self.0.wrapping_add(0x9e37_79b9);
        let mut n = self.0;
        n = (n ^ (n >> 16)).wrapping_mul(0x21f0_aaad);
        n = (n ^ (n >> 15)).wrapping_mul(0x735a_2d97);
        ((n ^ (n >> 15)) >> 8) as f32 / 16_777_216.
    }
}

fn lattice(x: i32, z: i32, seed: u32) -> f32 {
    Dice((x as u32).wrapping_mul(0x8da6_b343) ^ (z as u32).wrapping_mul(0xd816_3841) ^ seed).roll()
}

fn drift(x: f32, z: f32, seed: u32) -> f32 {
    let (ix, iz) = (x.floor(), z.floor());
    let ease = |t: f32| t * t * (3. - 2. * t);
    let (u, v) = (ease(x - ix), ease(z - iz));
    let at = |dx, dz| lattice(ix as i32 + dx, iz as i32 + dz, seed);
    let near = at(0, 0) + (at(1, 0) - at(0, 0)) * u;
    let far = at(0, 1) + (at(1, 1) - at(0, 1)) * u;
    near + (far - near) * v
}

fn step(lo: f32, hi: f32, v: f32) -> f32 {
    let t = ((v - lo) / (hi - lo)).clamp(0., 1.);
    t * t * (3. - 2. * t)
}

fn byte(v: f32) -> u32 {
    (v.clamp(0., 1.) * 255. + 0.5) as u32
}

/// Scatters tufts over a packed terrain mesh, grouped by cell.
fn sow(data: &[f32], indices: &[u32], share: f32) -> BTreeMap<(i32, i32), Bed> {
    let mut beds: BTreeMap<(i32, i32), Bed> = BTreeMap::new();
    let mut dice = Dice(0x4d2);
    let mut owed = 0.5;
    let vertex = |i: u32| {
        let o = i as usize * WORLD_VERTEX_FLOATS;
        let mask = data[o + 6]
            .to_bits()
            .to_le_bytes()
            .map(|b| f32::from(b) / 255.);
        ([data[o], data[o + 1], data[o + 2]], data[o + 4], mask)
    };
    for tri in indices.chunks_exact(3) {
        let [(a, na, ma), (b, nb, mb), (c, nc, mc)] =
            [vertex(tri[0]), vertex(tri[1]), vertex(tri[2])];
        // Cliffs, wet sand and the seabed stay bare.
        if a[1].max(b[1]).max(c[1]) < 0.16 || (na + nb + nc) / 3. < 0.72 {
            continue;
        }
        let area = ((b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2])).abs() / 2.;
        owed += area * DENSITY * share;
        while owed >= 1. {
            owed -= 1.;
            let (mut r, mut s) = (dice.roll(), dice.roll());
            if r + s > 1. {
                (r, s) = (1. - r, 1. - s);
            }
            let t = 1. - r - s;
            let mixed = |k: usize| a[k] * t + b[k] * r + c[k] * s;
            let mask = |k: usize| ma[k] * t + mb[k] * r + mc[k] * s;
            let (x, y, z) = (mixed(0), mixed(1), mixed(2));
            let (wet, sand, rock, wood) = (mask(0), mask(1), mask(2), mask(3));
            if y < 0.16 || wet > 0.35 || rock > 0.45 {
                continue;
            }
            let bed = beds
                .entry(((x / CELL).floor() as i32, (z / CELL).floor() as i32))
                .or_default();
            let clump = drift(x * 1.7, z * 1.7, 11) * 0.6 + drift(x * 0.45, z * 0.45, 12) * 0.4;
            let chance = dice.roll();
            // Sand between rocks is still no meadow.
            let (kind, size) = if sand + rock > 0.5 {
                if chance > step(0.60, 0.74, clump) * 0.30 {
                    continue;
                }
                (DUNE, 0.62 + 0.38 * dice.roll())
            } else if wood > 0.45 {
                if chance > 0.08 + step(0.5, 0.75, clump) * 0.35 {
                    continue;
                }
                (WOOD, 0.45 + 0.5 * dice.roll())
            } else {
                (MEADOW, (0.32 + 0.62 * clump) * (0.75 + 0.5 * dice.roll()))
            };
            let tuft = |look: [f32; 3], kind: u32| Tuft {
                x,
                z,
                height_rank: ((y / 2.).clamp(0., 1.) * 65535.) as u32,
                look: byte(look[0]) | byte(look[1]) << 8 | byte(look[2]) << 16 | kind << 24,
            };
            // Flowers keep company. A few loose drifts share the meadow, each of one
            // kind that thins out towards its rim. Daisies stray everywhere else.
            if kind == MEADOW && sand < 0.25 {
                let ragged = (drift(x * 0.95, z * 0.95, 22) - 0.5) * 0.55
                    + (drift(x * 2.3, z * 2.3, 24) - 0.5) * 0.35;
                let field = drift(x * 0.16, z * 0.16, 21) + ragged;
                let thick = step(0.60, 1.05, field);
                let own = dice.roll() < thick * thick * 0.42 / share.max(0.5);
                if own || dice.roll() < 0.0012 / share.max(0.5) {
                    // White and yellow are common. Poppies, cornflowers and mallows are a find.
                    let pick = drift(x * 0.055 + 9., z * 0.055, 23);
                    let species = match (own, pick) {
                        (true, p) if p > 0.68 => 2,
                        (true, p) if p > 0.52 => 1,
                        (true, p) if p < 0.26 => 3,
                        (true, p) if p < 0.33 => 4,
                        _ => 0,
                    };
                    let look = [dice.roll(), 0.4 + 0.6 * dice.roll(), dice.roll()];
                    // Poppies stand further apart.
                    if species != 2 || dice.roll() < 0.5 {
                        bed.flowers.push(tuft(look, species));
                    }
                }
            }
            let look = [dice.roll(), size, dice.roll()];
            bed.tufts.push(tuft(look, kind));
        }
    }
    for bed in beds.values_mut() {
        for list in [&mut bed.tufts, &mut bed.flowers] {
            for i in (1..list.len()).rev() {
                list.swap(i, (dice.roll() * (i + 1) as f32) as usize);
            }
            let last = list.len().max(1) as f32;
            for (i, tuft) in list.iter_mut().enumerate() {
                tuft.height_rank |= ((i as f32 / last * 65535.) as u32) << 16;
            }
        }
    }
    beds
}

/// Share of the tufts that still stand at a distance. The shader uses the same
/// curve and shrinks the last ones, so nothing pops.
fn standing(distance: f32) -> f32 {
    if distance > FAR {
        return 0.;
    }
    (NEAR / distance.max(NEAR)).powi(2)
}

impl Grass {
    pub fn index_data() -> Vec<u8> {
        // Buffer sizes are multiples of four bytes: 72 indices of two.
        bytemuck::cast_slice(&blade_indices()).to_vec()
    }

    pub fn new(
        indices: Owned<Buffer>,
        share: f32,
        pipeline: impl Fn(&str, &str, &str, &[Option<VertexBufferLayout<'_>>]) -> RenderPipeline,
        soft: bool,
    ) -> Self {
        let layout = VertexBufferLayout {
            array_stride: std::mem::size_of::<Tuft>() as u64,
            step_mode: VertexStepMode::Instance,
            attributes: &vertex_attr_array![0 => Float32x2, 1 => Unorm16x2, 2 => Uint32],
        };
        let petals = if soft { "fs_flower_soft" } else { "fs_flower" };
        Self {
            tufts: pipeline("grass", "vs_grass", "fs_grass", &[Some(layout.clone())]),
            flowers: pipeline("flowers", "vs_flower", petals, &[Some(layout)]),
            share,
            cells: Vec::new(),
            buffer: None,
            indices,
        }
    }

    pub fn grow(&mut self, device: &Device, data: &[f32], indices: &[u32], explicit_destroy: bool) {
        let mut all: Vec<Tuft> = Vec::new();
        self.cells.clear();
        for ((cx, cz), bed) in sow(data, indices, self.share) {
            let (mut low, mut high) = (f32::MAX, f32::MIN);
            for tuft in &bed.tufts {
                let y = (tuft.height_rank & 0xffff) as f32 / 65535. * 2.;
                (low, high) = (low.min(y), high.max(y));
            }
            let start = all.len() as u32;
            all.extend(&bed.tufts);
            let mid = all.len() as u32;
            all.extend(&bed.flowers);
            if mid > start {
                self.cells.push(Cell {
                    bounds: Aabb {
                        min: [cx as f32 * CELL - 0.3, low, cz as f32 * CELL - 0.3],
                        max: [
                            (cx + 1) as f32 * CELL + 0.3,
                            high + 0.4,
                            (cz + 1) as f32 * CELL + 0.3,
                        ],
                    },
                    tufts: start..mid,
                    flowers: mid..all.len() as u32,
                });
            }
        }
        self.buffer = (!all.is_empty()).then(|| {
            Owned::new(
                device.create_buffer_init(&util::BufferInitDescriptor {
                    label: Some("meadow"),
                    contents: bytemuck::cast_slice(&all),
                    usage: BufferUsages::VERTEX,
                }),
                explicit_destroy,
            )
        });
    }

    pub fn draw<'a>(
        &'a self,
        list: &mut Vec<tape::Draw<'a>>,
        frustum: &culling::Frustum,
        eye: [f32; 3],
        density_scale: f32,
    ) {
        if density_scale <= 0.0 {
            return;
        }
        let Some(buffer) = &self.buffer else { return };
        let stride = std::mem::size_of::<Tuft>() as u64;
        let mut seen: Vec<_> = self
            .cells
            .iter()
            .map(|cell| (cell, cell.bounds.dist_sq_to_point(eye).sqrt()))
            .filter(|(cell, near)| {
                *near < FLOWERS_FAR && frustum.intersects_aabb(Some(cell.bounds))
            })
            .collect();
        seen.sort_by(|a, b| a.1.total_cmp(&b.1));
        // Offsets go into the buffer binding. WebGL has no first instance.
        let bed = |pipeline, start: u32, range, count| tape::Draw {
            pipeline,
            vertices: (&**buffer, u64::from(start) * stride),
            instances: None,
            indices: (&*self.indices, IndexFormat::Uint16),
            range,
            copies: 0..count,
        };
        for (cell, near) in &seen {
            let count = (cell.tufts.len() as f32 * standing(*near) * density_scale).ceil() as u32;
            if count > 0 {
                list.push(bed(&self.tufts, cell.tufts.start, 0..TUFT_INDICES, count));
            }
        }
        for (cell, _) in &seen {
            let count = (cell.flowers.len() as f32 * density_scale).ceil() as u32;
            if count > 0 {
                let petals = TUFT_INDICES..TUFT_INDICES + FLOWER_INDICES;
                list.push(bed(&self.flowers, cell.flowers.start, petals, count));
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn field(height: f32, mask: [u8; 4]) -> (Vec<f32>, Vec<u32>) {
        let mut data = Vec::new();
        for (x, z) in [(0., 0.), (20., 0.), (20., 20.), (0., 20.)] {
            data.extend([
                x,
                height,
                z,
                0.,
                1.,
                0.,
                f32::from_bits(u32::from_le_bytes(mask)),
            ]);
            data.extend([height, 1., 1., 1., 0.]);
        }
        (data, vec![0, 2, 1, 0, 3, 2])
    }

    #[test]
    fn grass_covers_meadows_but_not_water_or_rock() {
        let count = |height, mask| {
            let (data, indices) = field(height, mask);
            sow(&data, &indices, 1.)
                .values()
                .map(|bed| bed.tufts.len())
                .sum::<usize>()
        };
        let meadow = count(0.52, [0; 4]);
        assert!((meadow as f32 - 400. * DENSITY).abs() < 2.);
        assert!(count(0.24, [0, 255, 0, 0]) < meadow / 8);
        assert_eq!(count(0.52, [0, 0, 255, 0]), 0);
        assert_eq!(count(-0.2, [0; 4]), 0);
    }

    #[test]
    fn cells_hold_their_tufts_in_rising_random_order() {
        let (data, indices) = field(0.52, [0; 4]);
        let beds = sow(&data, &indices, 0.5);
        assert_eq!(beds.len(), 9);
        for ((cx, cz), bed) in &beds {
            assert!(bed
                .tufts
                .windows(2)
                .all(|t| t[0].height_rank >> 16 <= t[1].height_rank >> 16));
            assert!(bed
                .tufts
                .iter()
                .all(|t| (t.x / CELL).floor() as i32 == *cx && (t.z / CELL).floor() as i32 == *cz));
        }
        // Even the first tenth reaches into all four quarters of a cell.
        let bed = &beds[&(0, 0)].tufts;
        let mut quarters = [0; 4];
        for t in &bed[..bed.len() / 10] {
            quarters[usize::from(t.x > 4.) * 2 + usize::from(t.z > 4.)] += 1;
        }
        assert!(quarters.iter().all(|&n| n > 20), "{quarters:?}");
    }
}

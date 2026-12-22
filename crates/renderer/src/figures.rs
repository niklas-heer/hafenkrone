//! Procedural articulated low-poly meshes for Hanseatic residents and freight handcarts.
//!
//! Each vertex carries a joint tag `(pivot_y, swing_dir, part_id, swatch_id)` so the
//! WGSL vertex shader animates stride, arm counter-swing, head glance, rolling wheels,
//! and carried props identically in both the main pass and directional shadow pass.

use bytemuck::{Pod, Zeroable};

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct FigureVertex {
    pub pos: [f32; 3],
    pub normal: [f32; 3],
    /// x = local pivot Y (or wheel hub Y), y = swing direction / wheel flag,
    /// z = part_id, w = swatch_id
    pub joint: [f32; 4],
}

pub struct FigureMesh {
    pub vertices: Vec<FigureVertex>,
    pub indices: Vec<u32>,
}

// Walker part IDs (matched in live.wgsl)
pub const WALKER_PART_LEG: f32 = 0.0;
pub const WALKER_PART_TORSO: f32 = 1.0;
pub const WALKER_PART_ARM: f32 = 2.0;
pub const WALKER_PART_HEAD: f32 = 3.0;
pub const WALKER_PART_HAT_CROWN: f32 = 4.0;
pub const WALKER_PART_HAT_BRIM: f32 = 5.0;
pub const WALKER_PART_PROP_HAND: f32 = 6.0; // basket, satchel, lantern
pub const WALKER_PART_PROP_SACK: f32 = 7.0; // shoulder sack

// Walker swatch IDs (matched in live.wgsl)
pub const WALKER_SWATCH_GARMENT: f32 = 0.0;
pub const WALKER_SWATCH_SKIN: f32 = 1.0;
pub const WALKER_SWATCH_HAT: f32 = 2.0;
pub const WALKER_SWATCH_LEG: f32 = 3.0;
pub const WALKER_SWATCH_COLLAR: f32 = 4.0;
pub const WALKER_SWATCH_PROP: f32 = 5.0;
pub const WALKER_SWATCH_BOOT: f32 = 6.0;
pub const WALKER_SWATCH_BELT: f32 = 7.0;

// Cart part IDs (matched in live.wgsl)
pub const CART_PART_CHASSIS: f32 = 0.0;
pub const CART_PART_WHEEL: f32 = 1.0;
pub const CART_PART_CARGO: f32 = 2.0;
pub const CART_PART_PUSHER_LEG: f32 = 3.0;
pub const CART_PART_PUSHER_BODY: f32 = 4.0;

// Cart swatch IDs (matched in live.wgsl)
pub const CART_SWATCH_WOOD_LIGHT: f32 = 0.0;
pub const CART_SWATCH_WOOD_DARK: f32 = 1.0;
pub const CART_SWATCH_WHEEL: f32 = 2.0;
pub const CART_SWATCH_CARGO: f32 = 3.0;
pub const CART_SWATCH_CARGO_ACCENT: f32 = 4.0;
pub const CART_SWATCH_COAT: f32 = 5.0;
pub const CART_SWATCH_SKIN: f32 = 6.0;
pub const CART_SWATCH_TROUSERS: f32 = 7.0;
pub const CART_SWATCH_APRON: f32 = 8.0;

/// Cart wheel axle center in local cart space (matches `buildCarrier3D` in threeModels.ts).
pub const CART_WHEEL_Y: f32 = 0.15;
pub const CART_WHEEL_Z: f32 = 0.14;

struct MeshBuilder {
    vertices: Vec<FigureVertex>,
    indices: Vec<u32>,
}

impl MeshBuilder {
    fn new() -> Self {
        Self {
            vertices: Vec::new(),
            indices: Vec::new(),
        }
    }

    fn push_tri(&mut self, a: [f32; 3], b: [f32; 3], c: [f32; 3], joint: [f32; 4]) {
        let ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
        let ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        let nx = ab[1] * ac[2] - ab[2] * ac[1];
        let ny = ab[2] * ac[0] - ab[0] * ac[2];
        let nz = ab[0] * ac[1] - ab[1] * ac[0];
        let len = (nx * nx + ny * ny + nz * nz).sqrt().max(1e-6);
        let normal = [nx / len, ny / len, nz / len];
        let base = self.vertices.len() as u32;
        self.vertices.push(FigureVertex {
            pos: a,
            normal,
            joint,
        });
        self.vertices.push(FigureVertex {
            pos: b,
            normal,
            joint,
        });
        self.vertices.push(FigureVertex {
            pos: c,
            normal,
            joint,
        });
        self.indices.extend_from_slice(&[base, base + 1, base + 2]);
    }

    fn push_quad(&mut self, a: [f32; 3], b: [f32; 3], c: [f32; 3], d: [f32; 3], joint: [f32; 4]) {
        self.push_tri(a, b, c, joint);
        self.push_tri(a, c, d, joint);
    }

    /// Smooth-shaded multi-ring lathe along +Y with analytic outward normals.
    /// Each ring is `(y, rx, rz)` ordered from bottom to top.
    fn add_lathe_smooth(
        &mut self,
        cx: f32,
        cz: f32,
        rings: &[(f32, f32, f32)],
        sides: usize,
        joint: [f32; 4],
    ) {
        if rings.len() < 2 || sides < 3 {
            return;
        }
        let base = self.vertices.len() as u32;
        let nr = rings.len();
        for (ri, &(y, rx, rz)) in rings.iter().enumerate() {
            let (dy, dr) = if ri == 0 {
                (rings[1].0 - y, (rings[1].1 + rings[1].2 - rx - rz) * 0.5)
            } else if ri + 1 == nr {
                (
                    y - rings[ri - 1].0,
                    (rx + rz - rings[ri - 1].1 - rings[ri - 1].2) * 0.5,
                )
            } else {
                (
                    rings[ri + 1].0 - rings[ri - 1].0,
                    (rings[ri + 1].1 + rings[ri + 1].2 - rings[ri - 1].1 - rings[ri - 1].2) * 0.5,
                )
            };
            let ny_raw = -dr;
            let nr_raw = dy.max(1e-4);
            for i in 0..sides {
                let theta = (i as f32 + 0.5) * std::f32::consts::TAU / sides as f32;
                let ct = theta.cos();
                let st = theta.sin();
                let nx = ct * nr_raw;
                let nz = st * nr_raw;
                let nlen = (nx * nx + ny_raw * ny_raw + nz * nz).sqrt().max(1e-6);
                self.vertices.push(FigureVertex {
                    pos: [cx + ct * rx, y, cz + st * rz],
                    normal: [nx / nlen, ny_raw / nlen, nz / nlen],
                    joint,
                });
            }
        }
        let s = sides as u32;
        for ri in 0..(nr - 1) {
            let r0 = base + (ri as u32) * s;
            let r1 = r0 + s;
            for i in 0..s {
                let next = (i + 1) % s;
                self.indices.extend_from_slice(&[
                    r0 + i,
                    r1 + i,
                    r1 + next,
                    r0 + i,
                    r1 + next,
                    r0 + next,
                ]);
            }
        }
        // Bottom cap (-Y) and top cap (+Y) when ends are open (rx > 0.004)
        let (y_bot, rx_bot, rz_bot) = rings[0];
        if rx_bot > 0.004 || rz_bot > 0.004 {
            let center = self.vertices.len() as u32;
            self.vertices.push(FigureVertex {
                pos: [cx, y_bot, cz],
                normal: [0.0, -1.0, 0.0],
                joint,
            });
            for i in 0..s {
                let next = (i + 1) % s;
                self.indices
                    .extend_from_slice(&[center, base + i, base + next]);
            }
        }
        let (y_top, rx_top, rz_top) = rings[nr - 1];
        if rx_top > 0.004 || rz_top > 0.004 {
            let center = self.vertices.len() as u32;
            self.vertices.push(FigureVertex {
                pos: [cx, y_top, cz],
                normal: [0.0, 1.0, 0.0],
                joint,
            });
            let top_ring = base + ((nr - 1) as u32) * s;
            for i in 0..s {
                let next = (i + 1) % s;
                self.indices
                    .extend_from_slice(&[center, top_ring + next, top_ring + i]);
            }
        }
    }

    /// Smooth-shaded sculpted ellipsoid centered at `(cx, cy, cz)` with radii `(rx, ry, rz)`.
    #[allow(clippy::too_many_arguments)]
    fn add_ellipsoid_smooth(
        &mut self,
        cx: f32,
        cy: f32,
        cz: f32,
        rx: f32,
        ry: f32,
        rz: f32,
        sides: usize,
        lat_rings: usize,
        joint: [f32; 4],
    ) {
        let bot = self.vertices.len() as u32;
        self.vertices.push(FigureVertex {
            pos: [cx, cy - ry, cz],
            normal: [0.0, -1.0, 0.0],
            joint,
        });
        let ring_base = self.vertices.len() as u32;
        for ri in 1..=lat_rings {
            let phi = -std::f32::consts::FRAC_PI_2
                + (ri as f32 / (lat_rings + 1) as f32) * std::f32::consts::PI;
            let cp = phi.cos();
            let sp = phi.sin();
            for i in 0..sides {
                let theta = (i as f32 + 0.5) * std::f32::consts::TAU / sides as f32;
                let ct = theta.cos();
                let st = theta.sin();
                let dx = ct * cp;
                let dy = sp;
                let dz = st * cp;
                let nx = dx / rx.max(1e-4);
                let ny = dy / ry.max(1e-4);
                let nz = dz / rz.max(1e-4);
                let nlen = (nx * nx + ny * ny + nz * nz).sqrt().max(1e-6);
                self.vertices.push(FigureVertex {
                    pos: [cx + dx * rx, cy + dy * ry, cz + dz * rz],
                    normal: [nx / nlen, ny / nlen, nz / nlen],
                    joint,
                });
            }
        }
        let top = self.vertices.len() as u32;
        self.vertices.push(FigureVertex {
            pos: [cx, cy + ry, cz],
            normal: [0.0, 1.0, 0.0],
            joint,
        });
        let s = sides as u32;
        for i in 0..s {
            let next = (i + 1) % s;
            self.indices
                .extend_from_slice(&[bot, ring_base + i, ring_base + next]);
        }
        for ri in 0..(lat_rings - 1) {
            let r0 = ring_base + (ri as u32) * s;
            let r1 = r0 + s;
            for i in 0..s {
                let next = (i + 1) % s;
                self.indices.extend_from_slice(&[
                    r0 + i,
                    r1 + i,
                    r1 + next,
                    r0 + i,
                    r1 + next,
                    r0 + next,
                ]);
            }
        }
        let last_ring = ring_base + ((lat_rings - 1) as u32) * s;
        for i in 0..s {
            let next = (i + 1) % s;
            self.indices
                .extend_from_slice(&[top, last_ring + next, last_ring + i]);
        }
    }

    /// Flat-shaded axis-aligned box centered at `(cx, cy, cz)` with optional pitch around X.
    #[allow(clippy::too_many_arguments)]
    fn add_box_pitched(
        &mut self,
        cx: f32,
        cy: f32,
        cz: f32,
        sx: f32,
        sy: f32,
        sz: f32,
        pitch_x: f32,
        joint: [f32; 4],
    ) {
        let hx = sx * 0.5;
        let hy = sy * 0.5;
        let hz = sz * 0.5;
        let cp = pitch_x.cos();
        let sp = pitch_x.sin();
        let xform = |lx: f32, ly: f32, lz: f32| -> [f32; 3] {
            let ry = ly * cp - lz * sp;
            let rz = ly * sp + lz * cp;
            [cx + lx, cy + ry, cz + rz]
        };
        let p = [
            xform(-hx, -hy, -hz), // 0
            xform(hx, -hy, -hz),  // 1
            xform(hx, hy, -hz),   // 2
            xform(-hx, hy, -hz),  // 3
            xform(-hx, -hy, hz),  // 4
            xform(hx, -hy, hz),   // 5
            xform(hx, hy, hz),    // 6
            xform(-hx, hy, hz),   // 7
        ];
        // All 6 faces wound CCW when viewed from outside
        self.push_quad(p[0], p[3], p[2], p[1], joint); // -Z
        self.push_quad(p[4], p[5], p[6], p[7], joint); // +Z
        self.push_quad(p[0], p[4], p[7], p[3], joint); // -X
        self.push_quad(p[1], p[2], p[6], p[5], joint); // +X
        self.push_quad(p[3], p[7], p[6], p[2], joint); // +Y
        self.push_quad(p[0], p[1], p[5], p[4], joint); // -Y
    }

    /// Flat-shaded open spoked wheel along the X axis (hub at `(cx, cy, cz)`, outer radius `r`,
    /// rim radial thickness `rim_t`, axial width `width`) matching `createSpokedWheel`.
    #[allow(clippy::too_many_arguments)]
    fn add_spoked_wheel_x(
        &mut self,
        cx: f32,
        cy: f32,
        cz: f32,
        outer_r: f32,
        rim_t: f32,
        width: f32,
        sides: usize,
        rim_joint: [f32; 4],
        spoke_joint: [f32; 4],
    ) {
        let hw = width * 0.5;
        let inner_r = (outer_r - rim_t).max(0.02);
        let mut out_l = Vec::with_capacity(sides);
        let mut out_r = Vec::with_capacity(sides);
        let mut in_l = Vec::with_capacity(sides);
        let mut in_r = Vec::with_capacity(sides);
        for i in 0..sides {
            let theta = i as f32 * std::f32::consts::TAU / sides as f32;
            let ct = theta.cos();
            let st = theta.sin();
            out_l.push([cx - hw, cy + ct * outer_r, cz + st * outer_r]);
            out_r.push([cx + hw, cy + ct * outer_r, cz + st * outer_r]);
            in_l.push([cx - hw, cy + ct * inner_r, cz + st * inner_r]);
            in_r.push([cx + hw, cy + ct * inner_r, cz + st * inner_r]);
        }
        for i in 0..sides {
            let next = (i + 1) % sides;
            // Outer tread
            self.push_quad(out_l[i], out_l[next], out_r[next], out_r[i], rim_joint);
            // Inner rim face (faces toward hub)
            self.push_quad(in_r[i], in_r[next], in_l[next], in_l[i], rim_joint);
            // Left (-X) ring face
            self.push_quad(out_l[i], in_l[i], in_l[next], out_l[next], rim_joint);
            // Right (+X) ring face
            self.push_quad(out_r[i], out_r[next], in_r[next], in_r[i], rim_joint);
        }
        // Central hub cylinder
        let hub_r = 0.032;
        let hub_hw = width * 0.65;
        let hub_sides = 6;
        let mut hl = Vec::with_capacity(hub_sides);
        let mut hr = Vec::with_capacity(hub_sides);
        for i in 0..hub_sides {
            let theta = i as f32 * std::f32::consts::TAU / hub_sides as f32;
            let y = cy + theta.cos() * hub_r;
            let z = cz + theta.sin() * hub_r;
            hl.push([cx - hub_hw, y, z]);
            hr.push([cx + hub_hw, y, z]);
        }
        for i in 0..hub_sides {
            let next = (i + 1) % hub_sides;
            self.push_quad(hl[i], hl[next], hr[next], hr[i], spoke_joint);
        }
        for i in 1..(hub_sides - 1) {
            self.push_tri(hl[0], hl[i + 1], hl[i], spoke_joint);
            self.push_tri(hr[0], hr[i], hr[i + 1], spoke_joint);
        }
        // Four slender crossing wooden spokes (0, 45, 90, 135 deg)
        let spoke_len = inner_r * 2.0 + 0.01;
        for i in 0..4 {
            let pitch = i as f32 * std::f32::consts::FRAC_PI_4;
            self.add_box_pitched(
                cx,
                cy,
                cz,
                width * 0.55,
                spoke_len,
                0.018,
                pitch,
                spoke_joint,
            );
        }
    }

    fn build(self) -> FigureMesh {
        FigureMesh {
            vertices: self.vertices,
            indices: self.indices,
        }
    }
}

/// Builds a smooth-shaded sculpted Hanseatic townsperson matching `RESIDENT_RIG` proportions
/// (feet at y = 0, facing +Z, total height ~0.66 in canonical resident units).
pub fn build_walker_mesh() -> FigureMesh {
    let mut b = MeshBuilder::new();
    let hip_y = 0.265;
    let shoulder_y = 0.459;

    // Sculpted legs, cuffed leather boots, and forward-pointing shoes (swing around hip_y)
    for side in [-1.0_f32, 1.0] {
        let leg_x = 0.041 * side;
        let boot_j = [hip_y, side, WALKER_PART_LEG, WALKER_SWATCH_BOOT];
        let leg_j = [hip_y, side, WALKER_PART_LEG, WALKER_SWATCH_LEG];
        // Forward-pointing leather boot foot resting strictly at y = 0.0
        b.add_box_pitched(leg_x, 0.016, 0.016, 0.048, 0.032, 0.088, 0.0, boot_j);
        // Sculpted calf boot shaft with rolled leather cuff
        b.add_lathe_smooth(
            leg_x,
            0.002,
            &[
                (0.022, 0.024, 0.026),
                (0.080, 0.028, 0.030),
                (0.110, 0.036, 0.039),
                (0.130, 0.036, 0.039),
            ],
            8,
            boot_j,
        );
        // Tapered trouser thigh up to hip
        b.add_lathe_smooth(
            leg_x,
            0.0,
            &[
                (0.120, 0.031, 0.033),
                (0.200, 0.034, 0.036),
                (0.273, 0.029, 0.031),
            ],
            8,
            leg_j,
        );
    }

    // Tailored Hanseatic coat/tunic torso: flared hem -> cinched waist -> broad chest -> shoulders
    b.add_lathe_smooth(
        0.0,
        0.0,
        &[
            (0.171, 0.111, 0.100),
            (0.265, 0.087, 0.070),
            (0.306, 0.078, 0.060),
            (0.395, 0.094, 0.067),
            (0.433, 0.099, 0.066),
            (0.457, 0.091, 0.059),
            (0.478, 0.060, 0.046),
        ],
        10,
        [hip_y, 0.0, WALKER_PART_TORSO, WALKER_SWATCH_GARMENT],
    );
    // Cinched leather waist belt + brass buckle front accent
    b.add_lathe_smooth(
        0.0,
        0.0,
        &[
            (0.291, 0.084, 0.065),
            (0.306, 0.086, 0.067),
            (0.321, 0.084, 0.065),
        ],
        10,
        [hip_y, 0.0, WALKER_PART_TORSO, WALKER_SWATCH_BELT],
    );
    b.add_box_pitched(
        0.0,
        0.306,
        0.065,
        0.028,
        0.026,
        0.014,
        0.0,
        [hip_y, 0.0, WALKER_PART_TORSO, WALKER_SWATCH_COLLAR],
    );
    // Draped cream linen shoulder collar / kerchief & slender neck
    b.add_lathe_smooth(
        0.0,
        0.002,
        &[
            (0.450, 0.094, 0.074),
            (0.470, 0.077, 0.063),
            (0.488, 0.046, 0.043),
        ],
        10,
        [hip_y, 0.0, WALKER_PART_TORSO, WALKER_SWATCH_COLLAR],
    );
    b.add_lathe_smooth(
        0.0,
        0.002,
        &[(0.478, 0.031, 0.030), (0.522, 0.028, 0.028)],
        8,
        [hip_y, 0.0, WALKER_PART_TORSO, WALKER_SWATCH_SKIN],
    );

    // Sculpted arms with rounded shoulder cap, tapered sleeves, cuff & rounded hands
    for side in [-1.0_f32, 1.0] {
        let arm_x = 0.098 * side;
        let arm_garment = [shoulder_y, -side, WALKER_PART_ARM, WALKER_SWATCH_GARMENT];
        let arm_cuff = [shoulder_y, -side, WALKER_PART_ARM, WALKER_SWATCH_COLLAR];
        let arm_skin = [shoulder_y, -side, WALKER_PART_ARM, WALKER_SWATCH_SKIN];
        b.add_lathe_smooth(
            arm_x,
            0.005,
            &[
                (0.285, 0.0265, 0.028),
                (0.360, 0.031, 0.031),
                (0.428, 0.0355, 0.0355),
                (0.450, 0.026, 0.026),
                (0.458, 0.012, 0.012),
            ],
            8,
            arm_garment,
        );
        // Crisp sleeve cuff
        b.add_lathe_smooth(
            arm_x,
            0.012,
            &[(0.270, 0.031, 0.031), (0.294, 0.032, 0.032)],
            8,
            arm_cuff,
        );
        // Smooth rounded hand
        b.add_ellipsoid_smooth(arm_x, 0.256, 0.022, 0.014, 0.027, 0.020, 8, 3, arm_skin);
    }

    // Smooth sculpted oval head + subtle nose bridge (glances cleanly via head_yaw)
    b.add_ellipsoid_smooth(
        0.0,
        0.580,
        0.002,
        0.0655,
        0.075,
        0.069,
        10,
        4,
        [0.503, 0.0, WALKER_PART_HEAD, WALKER_SWATCH_SKIN],
    );
    b.add_ellipsoid_smooth(
        0.0,
        0.569,
        0.072,
        0.010,
        0.013,
        0.014,
        6,
        2,
        [0.503, 0.0, WALKER_PART_HEAD, WALKER_SWATCH_SKIN],
    );

    // Sculpted domed hair / hat crown
    b.add_lathe_smooth(
        0.0,
        -0.002,
        &[
            (0.603, 0.073, 0.076),
            (0.632, 0.071, 0.074),
            (0.662, 0.054, 0.057),
            (0.676, 0.022, 0.024),
        ],
        10,
        [0.503, 0.0, WALKER_PART_HAT_CROWN, WALKER_SWATCH_HAT],
    );

    // Sculpted curved hat brim (collapsed in WGSL when bareheaded)
    b.add_lathe_smooth(
        0.0,
        0.002,
        &[
            (0.618, 0.116, 0.116),
            (0.628, 0.112, 0.112),
            (0.634, 0.070, 0.072),
        ],
        10,
        [0.503, 0.0, WALKER_PART_HAT_BRIM, WALKER_SWATCH_HAT],
    );

    // Sculpted carried hand prop (woven market basket / leather satchel / evening lantern).
    // Collapsed to zero in WGSL when prop_kind == 0 or == 2 (sack).
    b.add_lathe_smooth(
        0.130,
        0.030,
        &[
            (0.159, 0.050, 0.046),
            (0.200, 0.063, 0.056),
            (0.243, 0.070, 0.062),
            (0.252, 0.055, 0.050),
        ],
        8,
        [shoulder_y, -1.0, WALKER_PART_PROP_HAND, WALKER_SWATCH_PROP],
    );

    // Sculpted pinched-neck shoulder grain sack (collapsed in WGSL unless prop_kind == 2).
    b.add_lathe_smooth(
        0.112,
        0.036,
        &[
            (0.396, 0.048, 0.052),
            (0.442, 0.070, 0.074),
            (0.499, 0.058, 0.062),
            (0.522, 0.028, 0.030),
        ],
        8,
        [hip_y, 0.0, WALKER_PART_PROP_SACK, WALKER_SWATCH_PROP],
    );

    b.build()
}

/// Builds a smooth sculpted two-wheeled medieval handcart with banded cargo
/// and a detailed pushing carrier villager behind the handles, matching `buildCarrier3D`.
pub fn build_cart_mesh() -> FigureMesh {
    let mut b = MeshBuilder::new();
    let chassis_light = [0.0, 0.0, CART_PART_CHASSIS, CART_SWATCH_WOOD_LIGHT];
    let chassis_dark = [0.0, 0.0, CART_PART_CHASSIS, CART_SWATCH_WOOD_DARK];

    // Wooden plank cart bed with framed corner posts & slatted side rails
    b.add_box_pitched(0.0, 0.19, 0.14, 0.36, 0.052, 0.48, 0.0, chassis_light);
    for side in [-1.0_f32, 1.0] {
        b.add_box_pitched(
            0.18 * side,
            0.245,
            0.14,
            0.032,
            0.046,
            0.50,
            0.0,
            chassis_dark,
        );
        b.add_box_pitched(
            0.18 * side,
            0.305,
            0.14,
            0.034,
            0.036,
            0.50,
            0.0,
            chassis_dark,
        );
        for &rz in &[-0.08, 0.14, 0.36] {
            b.add_box_pitched(
                0.18 * side,
                0.255,
                rz,
                0.040,
                0.13,
                0.036,
                0.0,
                chassis_dark,
            );
        }
        // Twin push-handles rising back to the carrier's hands
        b.add_box_pitched(
            0.14 * side,
            0.255,
            -0.18,
            0.032,
            0.034,
            0.36,
            0.22,
            chassis_light,
        );
    }
    b.add_box_pitched(0.0, 0.265, 0.38, 0.38, 0.12, 0.04, 0.0, chassis_dark);
    // Transverse wooden axle
    b.add_box_pitched(
        0.0,
        CART_WHEEL_Y,
        CART_WHEEL_Z,
        0.48,
        0.036,
        0.036,
        0.0,
        chassis_dark,
    );

    // Smooth 12-sided spoked medieval wooden wheels matching `createSpokedWheel`
    let wheel_joint = [
        CART_WHEEL_Y,
        CART_WHEEL_Z,
        CART_PART_WHEEL,
        CART_SWATCH_WHEEL,
    ];
    let spoke_joint = [
        CART_WHEEL_Y,
        CART_WHEEL_Z,
        CART_PART_WHEEL,
        CART_SWATCH_WOOD_LIGHT,
    ];
    for side in [-1.0_f32, 1.0] {
        let wx = 0.225 * side;
        b.add_spoked_wheel_x(
            wx,
            CART_WHEEL_Y,
            CART_WHEEL_Z,
            0.15,
            0.032,
            0.038,
            12,
            wheel_joint,
            spoke_joint,
        );
    }

    // Sculpted cargo pile in the cart bed (collapsed in WGSL when empty, scaled by cargo_height)
    let cargo_main = [0.22, 0.0, CART_PART_CARGO, CART_SWATCH_CARGO];
    let cargo_accent = [0.22, 0.0, CART_PART_CARGO, CART_SWATCH_CARGO_ACCENT];
    b.add_box_pitched(0.0, 0.285, 0.14, 0.29, 0.135, 0.38, 0.0, cargo_main);
    b.add_ellipsoid_smooth(-0.04, 0.39, 0.08, 0.11, 0.075, 0.13, 8, 3, cargo_accent);
    b.add_ellipsoid_smooth(0.05, 0.38, 0.21, 0.095, 0.068, 0.11, 8, 3, cargo_accent);

    // Smooth sculpted pushing carrier standing at z = -0.44 behind the handles
    let pz = -0.44;
    let pusher_hip_y = 0.265;
    for side in [-1.0_f32, 1.0] {
        let boot_j = [pusher_hip_y, side, CART_PART_PUSHER_LEG, CART_SWATCH_WHEEL];
        let leg_j = [
            pusher_hip_y,
            side,
            CART_PART_PUSHER_LEG,
            CART_SWATCH_TROUSERS,
        ];
        // Forward leather boot resting at y = 0.0
        b.add_box_pitched(
            0.041 * side,
            0.015,
            pz + 0.016,
            0.044,
            0.030,
            0.082,
            0.0,
            boot_j,
        );
        b.add_lathe_smooth(
            0.041 * side,
            pz + 0.002,
            &[(0.022, 0.024, 0.026), (0.130, 0.036, 0.039)],
            8,
            boot_j,
        );
        b.add_lathe_smooth(
            0.041 * side,
            pz,
            &[(0.120, 0.031, 0.033), (0.273, 0.031, 0.033)],
            8,
            leg_j,
        );
    }
    // Forward-leaning sculpted carrier torso + crisp linen apron
    b.add_lathe_smooth(
        0.0,
        pz + 0.035,
        &[
            (0.185, 0.106, 0.092),
            (0.306, 0.080, 0.062),
            (0.430, 0.099, 0.068),
            (0.457, 0.091, 0.059),
            (0.478, 0.056, 0.046),
        ],
        10,
        [pusher_hip_y, 0.0, CART_PART_PUSHER_BODY, CART_SWATCH_COAT],
    );
    b.add_box_pitched(
        0.0,
        0.305,
        pz + 0.098,
        0.120,
        0.225,
        0.032,
        0.14,
        [pusher_hip_y, 0.0, CART_PART_PUSHER_BODY, CART_SWATCH_APRON],
    );
    // Reaching sculpted arms & rounded hands gripping the twin push handles
    for side in [-1.0_f32, 1.0] {
        b.add_box_pitched(
            0.110 * side,
            0.378,
            pz + 0.140,
            0.046,
            0.046,
            0.250,
            0.58,
            [pusher_hip_y, 0.0, CART_PART_PUSHER_BODY, CART_SWATCH_COAT],
        );
        b.add_ellipsoid_smooth(
            0.125 * side,
            0.312,
            pz + 0.245,
            0.024,
            0.024,
            0.026,
            8,
            3,
            [pusher_hip_y, 0.0, CART_PART_PUSHER_BODY, CART_SWATCH_SKIN],
        );
    }
    // Smooth oval carrier head & Hanseatic flat cap
    b.add_ellipsoid_smooth(
        0.0,
        0.575,
        pz + 0.062,
        0.0655,
        0.075,
        0.069,
        10,
        4,
        [pusher_hip_y, 0.0, CART_PART_PUSHER_BODY, CART_SWATCH_SKIN],
    );
    b.add_lathe_smooth(
        0.0,
        pz + 0.062,
        &[
            (0.606, 0.078, 0.082),
            (0.632, 0.076, 0.080),
            (0.656, 0.042, 0.044),
        ],
        10,
        [
            pusher_hip_y,
            0.0,
            CART_PART_PUSHER_BODY,
            CART_SWATCH_WOOD_DARK,
        ],
    );

    b.build()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn assert_valid_mesh(mesh: &FigureMesh, expected_min_tris: usize) {
        assert!(!mesh.vertices.is_empty());
        assert_eq!(mesh.indices.len() % 3, 0);
        assert!(mesh.indices.len() / 3 >= expected_min_tris);
        for &idx in &mesh.indices {
            assert!((idx as usize) < mesh.vertices.len(), "index out of range");
        }
        for v in &mesh.vertices {
            assert!(v.pos.iter().all(|c| c.is_finite()));
            assert!(v.normal.iter().all(|c| c.is_finite()));
            assert!(v.joint.iter().all(|c| c.is_finite()));
            let nlen = (v.normal[0].powi(2) + v.normal[1].powi(2) + v.normal[2].powi(2)).sqrt();
            assert!((nlen - 1.0).abs() < 1e-3, "non-unit normal: {nlen}");
        }
    }

    #[test]
    fn walker_mesh_is_articulated_and_grounded() {
        let mesh = build_walker_mesh();
        assert_valid_mesh(&mesh, 100);
        let min_y = mesh
            .vertices
            .iter()
            .map(|v| v.pos[1])
            .fold(f32::INFINITY, f32::min);
        let max_y = mesh
            .vertices
            .iter()
            .map(|v| v.pos[1])
            .fold(f32::NEG_INFINITY, f32::max);
        assert!(
            min_y.abs() < 1e-4,
            "walker feet should rest at y=0, got {min_y}"
        );
        assert!(
            (0.62..=0.72).contains(&max_y),
            "canonical walker height should match resident rig, got {max_y}"
        );
        // Verify legs, torso, arms, head, hat, and carried props are all present
        for part in [
            WALKER_PART_LEG,
            WALKER_PART_TORSO,
            WALKER_PART_ARM,
            WALKER_PART_HEAD,
            WALKER_PART_HAT_CROWN,
            WALKER_PART_HAT_BRIM,
            WALKER_PART_PROP_HAND,
            WALKER_PART_PROP_SACK,
        ] {
            assert!(
                mesh.vertices
                    .iter()
                    .any(|v| (v.joint[2] - part).abs() < 1e-3),
                "missing walker part {part}"
            );
        }
    }

    #[test]
    fn cart_mesh_has_wheels_cargo_and_pusher() {
        let mesh = build_cart_mesh();
        assert_valid_mesh(&mesh, 100);
        let min_y = mesh
            .vertices
            .iter()
            .map(|v| v.pos[1])
            .fold(f32::INFINITY, f32::min);
        let max_y = mesh
            .vertices
            .iter()
            .map(|v| v.pos[1])
            .fold(f32::NEG_INFINITY, f32::max);
        assert!(
            (-0.01..=0.01).contains(&min_y),
            "cart/pusher feet should ground at y=0, got {min_y}"
        );
        assert!(
            (0.60..=0.70).contains(&max_y),
            "cart+pusher height should match Carrier3D, got {max_y}"
        );
        for part in [
            CART_PART_CHASSIS,
            CART_PART_WHEEL,
            CART_PART_CARGO,
            CART_PART_PUSHER_LEG,
            CART_PART_PUSHER_BODY,
        ] {
            assert!(
                mesh.vertices
                    .iter()
                    .any(|v| (v.joint[2] - part).abs() < 1e-3),
                "missing cart part {part}"
            );
        }
    }
}

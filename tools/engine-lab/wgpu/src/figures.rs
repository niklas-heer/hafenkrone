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

    /// Flat-shaded tapered prism along +Y with outward-pointing normals.
    #[allow(clippy::too_many_arguments)]
    fn add_prism(
        &mut self,
        cx: f32,
        y0: f32,
        cz: f32,
        height: f32,
        rx_bot: f32,
        rz_bot: f32,
        rx_top: f32,
        rz_top: f32,
        sides: usize,
        joint: [f32; 4],
    ) {
        let mut bot = Vec::with_capacity(sides);
        let mut top = Vec::with_capacity(sides);
        let scale = 1.0 / (std::f32::consts::PI / sides as f32).cos();
        for i in 0..sides {
            // Clockwise around +Y when viewed from above so side quads wind outward (CCW)
            let theta = (i as f32 + 0.5) * std::f32::consts::TAU / sides as f32;
            let ct = theta.cos() * scale;
            let st = theta.sin() * scale;
            bot.push([cx + ct * rx_bot, y0, cz + st * rz_bot]);
            top.push([cx + ct * rx_top, y0 + height, cz + st * rz_top]);
        }
        for i in 0..sides {
            let next = (i + 1) % sides;
            // Outward winding: (bot[i], top[i], top[next], bot[next]) -> check cross product
            // With theta increasing from +X toward +Z: bot[next]-bot[i] is (-sin, 0, cos),
            // top[i]-bot[i] is (0, +h, 0). (top[i]-bot[i]) x (bot[next]-bot[i]) = (h*cos, 0, h*sin) = outward!
            self.push_quad(bot[i], top[i], top[next], bot[next], joint);
        }
        // Bottom cap (-Y) and top cap (+Y)
        for i in 1..(sides - 1) {
            self.push_tri(bot[0], bot[i], bot[i + 1], joint);
            self.push_tri(top[0], top[i + 1], top[i], joint);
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

/// Builds an articulated low-poly Hanseatic townsperson matching `RESIDENT_RIG` proportions
/// (feet at y = 0, facing +Z, total height ~0.61 in canonical resident units).
pub fn build_walker_mesh() -> FigureMesh {
    let mut b = MeshBuilder::new();
    let hip_y = 0.195;
    let shoulder_y = 0.405;

    // Legs & boots (swing around hip_y in opposite directions)
    for side in [-1.0_f32, 1.0] {
        let leg_x = 0.052 * side;
        // Boot lower segment
        b.add_prism(
            leg_x,
            0.0,
            0.006,
            0.068,
            0.032,
            0.044,
            0.029,
            0.036,
            4,
            [hip_y, side, WALKER_PART_LEG, WALKER_SWATCH_BOOT],
        );
        // Trouser upper leg
        b.add_prism(
            leg_x,
            0.064,
            0.0,
            0.136,
            0.032,
            0.038,
            0.038,
            0.044,
            4,
            [hip_y, side, WALKER_PART_LEG, WALKER_SWATCH_LEG],
        );
    }

    // Tapered tunic / coat torso (slight stride bob and subtle sway in WGSL)
    b.add_prism(
        0.0,
        0.155,
        0.0,
        0.262,
        0.105,
        0.082,
        0.092,
        0.072,
        6,
        [hip_y, 0.0, WALKER_PART_TORSO, WALKER_SWATCH_GARMENT],
    );
    // Leather waist belt band matching resident silhouettes
    b.add_prism(
        0.0,
        0.238,
        0.0,
        0.028,
        0.106,
        0.084,
        0.105,
        0.083,
        6,
        [hip_y, 0.0, WALKER_PART_TORSO, WALKER_SWATCH_BELT],
    );
    // Crisp linen collar / kerchief accent at the neckline
    b.add_prism(
        0.0,
        0.412,
        0.004,
        0.034,
        0.076,
        0.064,
        0.052,
        0.048,
        6,
        [hip_y, 0.0, WALKER_PART_TORSO, WALKER_SWATCH_COLLAR],
    );

    // Arms & hands (swing counter to legs around shoulder_y)
    for side in [-1.0_f32, 1.0] {
        let arm_x = 0.118 * side;
        // Sleeve
        b.add_prism(
            arm_x,
            0.232,
            0.004,
            0.175,
            0.026,
            0.028,
            0.034,
            0.035,
            4,
            [shoulder_y, -side, WALKER_PART_ARM, WALKER_SWATCH_GARMENT],
        );
        // Hand at bottom of sleeve
        b.add_prism(
            arm_x,
            0.194,
            0.014,
            0.042,
            0.022,
            0.024,
            0.024,
            0.026,
            4,
            [shoulder_y, -side, WALKER_PART_ARM, WALKER_SWATCH_SKIN],
        );
    }

    // Faceted head (glances smoothly left/right via head_yaw)
    b.add_prism(
        0.0,
        0.442,
        0.004,
        0.108,
        0.064,
        0.066,
        0.068,
        0.068,
        6,
        [0.442, 0.0, WALKER_PART_HEAD, WALKER_SWATCH_SKIN],
    );

    // Hair / hat crown
    b.add_prism(
        0.0,
        0.532,
        0.0,
        0.074,
        0.074,
        0.076,
        0.052,
        0.054,
        6,
        [0.442, 0.0, WALKER_PART_HAT_CROWN, WALKER_SWATCH_HAT],
    );

    // Optional wider hat brim (collapsed in WGSL when bareheaded)
    b.add_prism(
        0.0,
        0.528,
        0.002,
        0.018,
        0.114,
        0.114,
        0.104,
        0.104,
        6,
        [0.442, 0.0, WALKER_PART_HAT_BRIM, WALKER_SWATCH_HAT],
    );

    // Carried hand prop (market basket / satchel / evening lantern) suspended from right hand.
    // Collapsed to zero in WGSL when prop_kind == 0 or == 2 (sack).
    b.add_prism(
        0.145,
        0.108,
        0.048,
        0.098,
        0.056,
        0.064,
        0.068,
        0.076,
        6,
        [shoulder_y, -1.0, WALKER_PART_PROP_HAND, WALKER_SWATCH_PROP],
    );

    // Carried shoulder sack (collapsed in WGSL unless prop_kind == 2).
    b.add_prism(
        0.112,
        0.345,
        0.036,
        0.125,
        0.064,
        0.068,
        0.046,
        0.050,
        6,
        [hip_y, 0.0, WALKER_PART_PROP_SACK, WALKER_SWATCH_PROP],
    );

    b.build()
}

/// Builds an articulated low-poly two-wheeled medieval handcart with sculpted cargo pile
/// and a pushing carrier villager behind the handles, matching `buildCarrier3D` proportions.
pub fn build_cart_mesh() -> FigureMesh {
    let mut b = MeshBuilder::new();
    let chassis_light = [0.0, 0.0, CART_PART_CHASSIS, CART_SWATCH_WOOD_LIGHT];
    let chassis_dark = [0.0, 0.0, CART_PART_CHASSIS, CART_SWATCH_WOOD_DARK];

    // Wooden cart bed
    b.add_box_pitched(0.0, 0.19, 0.14, 0.36, 0.05, 0.48, 0.0, chassis_light);
    // Side rails and front headboard
    b.add_box_pitched(-0.18, 0.26, 0.14, 0.035, 0.11, 0.50, 0.0, chassis_dark);
    b.add_box_pitched(0.18, 0.26, 0.14, 0.035, 0.11, 0.50, 0.0, chassis_dark);
    b.add_box_pitched(0.0, 0.265, 0.38, 0.38, 0.12, 0.04, 0.0, chassis_dark);
    // Twin push-handles rising back to the carrier's hands
    b.add_box_pitched(-0.14, 0.255, -0.18, 0.032, 0.034, 0.36, 0.22, chassis_light);
    b.add_box_pitched(0.14, 0.255, -0.18, 0.032, 0.034, 0.36, 0.22, chassis_light);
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

    // Hollow spoked medieval wooden wheels matching `createSpokedWheel`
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
            8,
            wheel_joint,
            spoke_joint,
        );
    }

    // Sculpted cargo mound in the cart bed (collapsed in WGSL when empty, scaled by cargo_height)
    let cargo_main = [0.22, 0.0, CART_PART_CARGO, CART_SWATCH_CARGO];
    let cargo_accent = [0.22, 0.0, CART_PART_CARGO, CART_SWATCH_CARGO_ACCENT];
    // Lower crate / stacked timber base
    b.add_box_pitched(0.0, 0.29, 0.14, 0.29, 0.14, 0.38, 0.0, cargo_main);
    // Upper rounded bale / loaf / bundle crown
    b.add_prism(
        0.0,
        0.34,
        0.14,
        0.12,
        0.125,
        0.155,
        0.085,
        0.105,
        6,
        cargo_accent,
    );

    // Articulated pushing carrier villager standing at z = -0.44 behind the handles
    let pz = -0.44;
    let pusher_hip_y = 0.19;
    for side in [-1.0_f32, 1.0] {
        // Dark leather boot
        b.add_prism(
            0.050 * side,
            0.0,
            pz + 0.006,
            0.068,
            0.030,
            0.042,
            0.028,
            0.035,
            4,
            [pusher_hip_y, side, CART_PART_PUSHER_LEG, CART_SWATCH_WHEEL],
        );
        // Trouser leg
        b.add_prism(
            0.050 * side,
            0.064,
            pz,
            0.132,
            0.030,
            0.036,
            0.036,
            0.042,
            4,
            [
                pusher_hip_y,
                side,
                CART_PART_PUSHER_LEG,
                CART_SWATCH_TROUSERS,
            ],
        );
    }
    // Forward-leaning carrier tunic torso + crisp linen shirt/apron front matching createVillager3D
    b.add_box_pitched(
        0.0,
        0.31,
        pz + 0.035,
        0.185,
        0.235,
        0.135,
        0.18,
        [pusher_hip_y, 0.0, CART_PART_PUSHER_BODY, CART_SWATCH_COAT],
    );
    b.add_box_pitched(
        0.0,
        0.30,
        pz + 0.095,
        0.132,
        0.215,
        0.036,
        0.18,
        [pusher_hip_y, 0.0, CART_PART_PUSHER_BODY, CART_SWATCH_APRON],
    );
    // Reaching arms & hands gripping the twin push handles
    for side in [-1.0_f32, 1.0] {
        b.add_box_pitched(
            0.118 * side,
            0.34,
            pz + 0.135,
            0.048,
            0.048,
            0.205,
            0.25,
            [pusher_hip_y, 0.0, CART_PART_PUSHER_BODY, CART_SWATCH_COAT],
        );
        b.add_box_pitched(
            0.125 * side,
            0.312,
            pz + 0.245,
            0.040,
            0.040,
            0.042,
            0.25,
            [pusher_hip_y, 0.0, CART_PART_PUSHER_BODY, CART_SWATCH_SKIN],
        );
    }
    // Carrier head & cap
    b.add_prism(
        0.0,
        0.43,
        pz + 0.065,
        0.102,
        0.060,
        0.062,
        0.064,
        0.064,
        6,
        [pusher_hip_y, 0.0, CART_PART_PUSHER_BODY, CART_SWATCH_SKIN],
    );
    b.add_prism(
        0.0,
        0.522,
        pz + 0.062,
        0.056,
        0.072,
        0.074,
        0.050,
        0.052,
        6,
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
            (0.55..=0.68).contains(&max_y),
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
            (0.52..=0.65).contains(&max_y),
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

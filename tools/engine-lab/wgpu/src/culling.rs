//! Conservative view-frustum and directional-shadow-frustum culling for static
//! world chunks and GPU-instanced chunks.
//!
//! Matrices passed in `LiveFrame` follow Three.js column-major OpenGL clip-space
//! conventions (`x, y, z in [-w, w]`), which `live.wgsl::to_clip` remaps to
//! WebGPU depth `z' = 0.5 * (z + w) in [0, w]`. Gribb-Hartmann plane extraction
//! on `r3 +/- r0`, `r3 +/- r1`, `r3 +/- r2` matches the exact hardware clip
//! volume for both perspective (`vp`) and orthographic (`light_vp`) passes.

use super::{ROLE_FOAM, ROLE_OPAQUE, ROLE_ROAD, ROLE_TERRAIN, ROLE_WATER};

const STATIC_EPSILON: f32 = 0.02;
const WATER_WAVE_PAD: f32 = 2.0;
const FOAM_WAVE_PAD: f32 = 0.5;
const UNKNOWN_ROLE_PAD: f32 = 1.0;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Aabb {
    pub min: [f32; 3],
    pub max: [f32; 3],
}

impl Aabb {
    pub fn is_finite(&self) -> bool {
        self.min.iter().all(|v| v.is_finite())
            && self.max.iter().all(|v| v.is_finite())
            && self.min[0] <= self.max[0]
            && self.min[1] <= self.max[1]
            && self.min[2] <= self.max[2]
    }

    pub fn expand_by(self, pad: [f32; 3]) -> Self {
        let px = pad[0].max(0.0);
        let py = pad[1].max(0.0);
        let pz = pad[2].max(0.0);
        Self {
            min: [self.min[0] - px, self.min[1] - py, self.min[2] - pz],
            max: [self.max[0] + px, self.max[1] + py, self.max[2] + pz],
        }
    }

    pub fn expand_uniform(self, margin: f32) -> Self {
        self.expand_by([margin, margin, margin])
    }

    pub fn union(self, other: Self) -> Self {
        Self {
            min: [
                self.min[0].min(other.min[0]),
                self.min[1].min(other.min[1]),
                self.min[2].min(other.min[2]),
            ],
            max: [
                self.max[0].max(other.max[0]),
                self.max[1].max(other.max[1]),
                self.max[2].max(other.max[2]),
            ],
        }
    }

    /// Squared distance from point `p` to the closest point in this AABB (0 if inside).
    pub fn dist_sq_to_point(self, p: [f32; 3]) -> f32 {
        let dx = if p[0] < self.min[0] {
            self.min[0] - p[0]
        } else if p[0] > self.max[0] {
            p[0] - self.max[0]
        } else {
            0.0
        };
        let dy = if p[1] < self.min[1] {
            self.min[1] - p[1]
        } else if p[1] > self.max[1] {
            p[1] - self.max[1]
        } else {
            0.0
        };
        let dz = if p[2] < self.min[2] {
            self.min[2] - p[2]
        } else if p[2] > self.max[2] {
            p[2] - self.max[2]
        } else {
            0.0
        };
        dx * dx + dy * dy + dz * dz
    }

    /// Exact AABB of the 8 corners of `self` transformed by the affine top-3x4
    /// portion of column-major matrix `m` (matches `(model * vec4(pos, 1.0)).xyz`
    /// in `vs_instanced` and `vs_shadow_instanced`).
    pub fn transform_affine(self, m: &[f32; 16]) -> Option<Self> {
        for c in 0..4 {
            for r in 0..3 {
                if !m[c * 4 + r].is_finite() {
                    return None;
                }
            }
        }
        let mut min = [0.0f32; 3];
        let mut max = [0.0f32; 3];
        for r in 0..3 {
            let mut lo = m[12 + r];
            let mut hi = m[12 + r];
            for c in 0..3 {
                let factor = m[c * 4 + r];
                let a = factor * self.min[c];
                let b = factor * self.max[c];
                lo += a.min(b);
                hi += a.max(b);
            }
            min[r] = lo;
            max[r] = hi;
        }
        let out = Self { min, max };
        out.is_finite().then_some(out)
    }
}

pub fn world_role_padding(role: u32) -> [f32; 3] {
    match role {
        ROLE_OPAQUE | ROLE_ROAD | ROLE_TERRAIN => [STATIC_EPSILON; 3],
        ROLE_WATER => [WATER_WAVE_PAD; 3],
        ROLE_FOAM => [FOAM_WAVE_PAD; 3],
        _ => [UNKNOWN_ROLE_PAD; 3],
    }
}

/// Computes the tight local/world AABB from interleaved vertex data where each
/// vertex begins with `(x, y, z)` at offsets `0..3`. Non-position attributes
/// (including bitcast `u32` packed masks) are never interpreted as floats.
/// Returns `None` (conservatively treated as unbounded/visible) if empty or if
/// any position coordinate is non-finite.
pub fn local_mesh_bounds(data: &[f32], stride: usize) -> Option<Aabb> {
    if stride < 3 || data.is_empty() || !data.len().is_multiple_of(stride) {
        return None;
    }
    let mut min = [f32::INFINITY; 3];
    let mut max = [f32::NEG_INFINITY; 3];
    for v in data.chunks_exact(stride) {
        let (x, y, z) = (v[0], v[1], v[2]);
        if !x.is_finite() || !y.is_finite() || !z.is_finite() {
            return None;
        }
        min[0] = min[0].min(x);
        min[1] = min[1].min(y);
        min[2] = min[2].min(z);
        max[0] = max[0].max(x);
        max[1] = max[1].max(y);
        max[2] = max[2].max(z);
    }
    let aabb = Aabb { min, max };
    aabb.is_finite().then_some(aabb)
}

pub fn world_chunk_bounds(data: &[f32], stride: usize, role: u32) -> Option<Aabb> {
    let base = local_mesh_bounds(data, stride)?;
    let padded = base.expand_by(world_role_padding(role));
    padded.is_finite().then_some(padded)
}

/// Computes the conservative world-space AABB enclosing every instance of a
/// mesh with `local` bounds, including wind sway displacement (`inst[19]`).
/// Matches `vs_instanced` and `vs_shadow_instanced` in `live.wgsl`:
/// `|dx| <= sway * max(local_y, 0.0)`, `|dz| <= sway * 0.65 * max(local_y, 0.0)`.
pub fn instanced_chunk_bounds(
    local: Option<Aabb>,
    instances: &[f32],
    stride: usize,
) -> Option<Aabb> {
    let local = local?;
    if !local.is_finite()
        || stride < 20
        || instances.is_empty()
        || !instances.len().is_multiple_of(stride)
    {
        return None;
    }
    let lift = local.max[1].max(0.0);
    let mut combined: Option<Aabb> = None;
    for inst in instances.chunks_exact(stride) {
        let mat: &[f32; 16] = inst[..16].try_into().ok()?;
        let mut world = local.transform_affine(mat)?;
        let sway = inst[19];
        if !sway.is_finite() {
            return None;
        }
        if sway > 0.0 && lift > 0.0 {
            world = world.expand_by([sway * lift, 0.0, sway * 0.65 * lift]);
        }
        combined = Some(match combined {
            Some(acc) => acc.union(world),
            None => world,
        });
    }
    let out = combined?.expand_uniform(STATIC_EPSILON);
    out.is_finite().then_some(out)
}

#[derive(Clone, Copy, Debug, PartialEq)]
struct Plane {
    normal: [f32; 3],
    d: f32,
    valid: bool,
}

impl Plane {
    const INVALID: Self = Self {
        normal: [0.0; 3],
        d: 0.0,
        valid: false,
    };

    fn from_raw(a: f32, b: f32, c: f32, d: f32) -> Self {
        let len_sq = a * a + b * b + c * c;
        if !len_sq.is_finite() || !d.is_finite() || len_sq <= 1e-12 {
            return Self::INVALID;
        }
        let inv = len_sq.sqrt().recip();
        Self {
            normal: [a * inv, b * inv, c * inv],
            d: d * inv,
            valid: true,
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub struct Frustum {
    planes: [Plane; 6],
    valid: bool,
}

impl Frustum {
    pub const fn unbounded() -> Self {
        Self {
            planes: [Plane::INVALID; 6],
            valid: false,
        }
    }

    /// Extracts 6 normalized inward-facing clip planes from a column-major
    /// OpenGL-style view-projection matrix (`x, y, z in [-w, w]`).
    /// Falls back to `Frustum::unbounded()` if the matrix is malformed or has
    /// non-finite entries so culling never hides geometry on invalid inputs.
    pub fn from_vp(vp: &[f32]) -> Self {
        if vp.len() < 16 || !vp[..16].iter().all(|v| v.is_finite()) {
            return Self::unbounded();
        }
        let r0 = [vp[0], vp[4], vp[8], vp[12]];
        let r1 = [vp[1], vp[5], vp[9], vp[13]];
        let r2 = [vp[2], vp[6], vp[10], vp[14]];
        let r3 = [vp[3], vp[7], vp[11], vp[15]];

        let planes = [
            // Left:   w + x >= 0
            Plane::from_raw(r3[0] + r0[0], r3[1] + r0[1], r3[2] + r0[2], r3[3] + r0[3]),
            // Right:  w - x >= 0
            Plane::from_raw(r3[0] - r0[0], r3[1] - r0[1], r3[2] - r0[2], r3[3] - r0[3]),
            // Bottom: w + y >= 0
            Plane::from_raw(r3[0] + r1[0], r3[1] + r1[1], r3[2] + r1[2], r3[3] + r1[3]),
            // Top:    w - y >= 0
            Plane::from_raw(r3[0] - r1[0], r3[1] - r1[1], r3[2] - r1[2], r3[3] - r1[3]),
            // Near:   w + z >= 0
            Plane::from_raw(r3[0] + r2[0], r3[1] + r2[1], r3[2] + r2[2], r3[3] + r2[3]),
            // Far:    w - z >= 0
            Plane::from_raw(r3[0] - r2[0], r3[1] - r2[1], r3[2] - r2[2], r3[3] - r2[3]),
        ];

        let valid = planes.iter().any(|p| p.valid);
        Self { planes, valid }
    }

    /// Test the region a caster can shadow, including receivers below sea
    /// level and a margin for the filter footprint and normal bias. At grazing
    /// angles keep the full light frustum rather than risking a clipped shadow.
    pub fn receives_shadow(&self, caster: Option<Aabb>, sun: [f32; 3]) -> bool {
        let Some(mut region) = caster else {
            return true;
        };
        if !self.valid || !region.is_finite() || !sun.iter().all(|v| v.is_finite()) || sun[1] < 0.1
        {
            return true;
        }
        let length = ((region.max[1] + 6.) / sun[1]).max(0.);
        for (axis, component) in sun.iter().enumerate() {
            let travel = -component * length;
            region.min[axis] += travel.min(0.);
            region.max[axis] += travel.max(0.);
        }
        self.intersects_aabb(Some(region.expand_uniform(1.)))
    }

    /// Conservative AABB-vs-frustum intersection using each plane's p-vertex.
    /// Returns `true` whenever `bounds` is `None`, non-finite, or not strictly
    /// outside at least one valid frustum plane.
    pub fn intersects_aabb(&self, bounds: Option<Aabb>) -> bool {
        if !self.valid {
            return true;
        }
        let Some(aabb) = bounds else {
            return true;
        };
        if !aabb.is_finite() {
            return true;
        }
        for plane in self.planes {
            if !plane.valid {
                continue;
            }
            let px = if plane.normal[0] >= 0.0 {
                aabb.max[0]
            } else {
                aabb.min[0]
            };
            let py = if plane.normal[1] >= 0.0 {
                aabb.max[1]
            } else {
                aabb.min[1]
            };
            let pz = if plane.normal[2] >= 0.0 {
                aabb.max[2]
            } else {
                aabb.min[2]
            };
            if plane.normal[0] * px + plane.normal[1] * py + plane.normal[2] * pz + plane.d < 0.0 {
                return false;
            }
        }
        true
    }
}

/// Per-frame visibility and triangle workload counters exposed by
/// `Viewer::cull_stats() -> Vec<u32>`.
///
/// Counter order (length 12):
/// - `[0]`  `main_world_visible`
/// - `[1]`  `main_world_culled`
/// - `[2]`  `main_instanced_visible`
/// - `[3]`  `main_instanced_culled`
/// - `[4]`  `shadow_world_visible`
/// - `[5]`  `shadow_world_culled`
/// - `[6]`  `shadow_instanced_visible`
/// - `[7]`  `shadow_instanced_culled`
/// - `[8]`  `main_triangles_visible`
/// - `[9]`  `main_triangles_culled`
/// - `[10]` `shadow_triangles_visible`
/// - `[11]` `shadow_triangles_culled`
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct CullStats {
    pub main_world_visible: u32,
    pub main_world_culled: u32,
    pub main_instanced_visible: u32,
    pub main_instanced_culled: u32,
    pub shadow_world_visible: u32,
    pub shadow_world_culled: u32,
    pub shadow_instanced_visible: u32,
    pub shadow_instanced_culled: u32,
    pub main_triangles_visible: u32,
    pub main_triangles_culled: u32,
    pub shadow_triangles_visible: u32,
    pub shadow_triangles_culled: u32,
}

fn sat_add_u64(dst: &mut u32, add: u64) {
    let sum = u64::from(*dst).saturating_add(add);
    *dst = sum.min(u64::from(u32::MAX)) as u32;
}

impl CullStats {
    pub fn record_main_world(&mut self, visible: bool, triangles: u32) {
        if visible {
            self.main_world_visible = self.main_world_visible.saturating_add(1);
            sat_add_u64(&mut self.main_triangles_visible, u64::from(triangles));
        } else {
            self.main_world_culled = self.main_world_culled.saturating_add(1);
            sat_add_u64(&mut self.main_triangles_culled, u64::from(triangles));
        }
    }

    pub fn record_main_instanced(
        &mut self,
        visible: bool,
        triangles_per_instance: u32,
        instance_count: u32,
    ) {
        let tris = u64::from(triangles_per_instance).saturating_mul(u64::from(instance_count));
        if visible {
            self.main_instanced_visible = self.main_instanced_visible.saturating_add(1);
            sat_add_u64(&mut self.main_triangles_visible, tris);
        } else {
            self.main_instanced_culled = self.main_instanced_culled.saturating_add(1);
            sat_add_u64(&mut self.main_triangles_culled, tris);
        }
    }

    pub fn record_shadow_world(&mut self, visible: bool, triangles: u32) {
        if visible {
            self.shadow_world_visible = self.shadow_world_visible.saturating_add(1);
            sat_add_u64(&mut self.shadow_triangles_visible, u64::from(triangles));
        } else {
            self.shadow_world_culled = self.shadow_world_culled.saturating_add(1);
            sat_add_u64(&mut self.shadow_triangles_culled, u64::from(triangles));
        }
    }

    pub fn record_shadow_instanced(
        &mut self,
        visible: bool,
        triangles_per_instance: u32,
        instance_count: u32,
    ) {
        let tris = u64::from(triangles_per_instance).saturating_mul(u64::from(instance_count));
        if visible {
            self.shadow_instanced_visible = self.shadow_instanced_visible.saturating_add(1);
            sat_add_u64(&mut self.shadow_triangles_visible, tris);
        } else {
            self.shadow_instanced_culled = self.shadow_instanced_culled.saturating_add(1);
            sat_add_u64(&mut self.shadow_triangles_culled, tris);
        }
    }

    pub fn to_vec(self) -> Vec<u32> {
        vec![
            self.main_world_visible,
            self.main_world_culled,
            self.main_instanced_visible,
            self.main_instanced_culled,
            self.shadow_world_visible,
            self.shadow_world_culled,
            self.shadow_instanced_visible,
            self.shadow_instanced_culled,
            self.main_triangles_visible,
            self.main_triangles_culled,
            self.shadow_triangles_visible,
            self.shadow_triangles_culled,
        ]
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{INSTANCE_FLOATS, WORLD_VERTEX_FLOATS};

    fn mul_mat4(a: &[f32; 16], b: &[f32; 16]) -> [f32; 16] {
        let mut out = [0.0f32; 16];
        for col in 0..4 {
            for row in 0..4 {
                out[col * 4 + row] = a[row] * b[col * 4]
                    + a[4 + row] * b[col * 4 + 1]
                    + a[8 + row] * b[col * 4 + 2]
                    + a[12 + row] * b[col * 4 + 3];
            }
        }
        out
    }

    fn normalize(v: [f32; 3]) -> [f32; 3] {
        let len = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt();
        [v[0] / len, v[1] / len, v[2] / len]
    }

    fn cross(a: [f32; 3], b: [f32; 3]) -> [f32; 3] {
        [
            a[1] * b[2] - a[2] * b[1],
            a[2] * b[0] - a[0] * b[2],
            a[0] * b[1] - a[1] * b[0],
        ]
    }

    fn dot(a: [f32; 3], b: [f32; 3]) -> f32 {
        a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
    }

    /// Right-handed OpenGL look-at view matrix (matches Three.js `matrixWorldInverse`).
    fn look_at(eye: [f32; 3], target: [f32; 3], up: [f32; 3]) -> [f32; 16] {
        let z = normalize([eye[0] - target[0], eye[1] - target[1], eye[2] - target[2]]);
        let x = normalize(cross(up, z));
        let y = cross(z, x);
        [
            x[0],
            y[0],
            z[0],
            0.0,
            x[1],
            y[1],
            z[1],
            0.0,
            x[2],
            y[2],
            z[2],
            0.0,
            -dot(x, eye),
            -dot(y, eye),
            -dot(z, eye),
            1.0,
        ]
    }

    /// Right-handed OpenGL perspective projection (matches Three.js `PerspectiveCamera`).
    fn perspective(fov_y_rad: f32, aspect: f32, near: f32, far: f32) -> [f32; 16] {
        let f = 1.0 / (0.5 * fov_y_rad).tan();
        let nf = 1.0 / (near - far);
        [
            f / aspect,
            0.0,
            0.0,
            0.0,
            0.0,
            f,
            0.0,
            0.0,
            0.0,
            0.0,
            (far + near) * nf,
            -1.0,
            0.0,
            0.0,
            2.0 * far * near * nf,
            0.0,
        ]
    }

    /// Right-handed OpenGL orthographic projection (matches Three.js `OrthographicCamera`).
    fn ortho(left: f32, right: f32, bottom: f32, top: f32, near: f32, far: f32) -> [f32; 16] {
        let w = 1.0 / (right - left);
        let h = 1.0 / (top - bottom);
        let p = 1.0 / (far - near);
        [
            2.0 * w,
            0.0,
            0.0,
            0.0,
            0.0,
            2.0 * h,
            0.0,
            0.0,
            0.0,
            0.0,
            -2.0 * p,
            0.0,
            -(right + left) * w,
            -(top + bottom) * h,
            -(far + near) * p,
            1.0,
        ]
    }

    /// Exact WebGPU clip-space projection matching `live.wgsl::to_clip`.
    fn to_clip(vp: &[f32; 16], p: [f32; 3]) -> [f32; 4] {
        let x = vp[0] * p[0] + vp[4] * p[1] + vp[8] * p[2] + vp[12];
        let y = vp[1] * p[0] + vp[5] * p[1] + vp[9] * p[2] + vp[13];
        let z = vp[2] * p[0] + vp[6] * p[1] + vp[10] * p[2] + vp[14];
        let w = vp[3] * p[0] + vp[7] * p[1] + vp[11] * p[2] + vp[15];
        [x, y, 0.5 * (z + w), w]
    }

    fn point_in_wgpu_clip(vp: &[f32; 16], p: [f32; 3]) -> bool {
        let c = to_clip(vp, p);
        c[3] > 0.0
            && c[0] >= -c[3]
            && c[0] <= c[3]
            && c[1] >= -c[3]
            && c[1] <= c[3]
            && c[2] >= 0.0
            && c[2] <= c[3]
    }

    #[test]
    fn perspective_frustum_accepts_inside_and_rejects_outside_each_plane() {
        let proj = perspective(std::f32::consts::FRAC_PI_2, 1.0, 1.0, 100.0);
        let view = look_at([0.0, 0.0, 0.0], [0.0, 0.0, -1.0], [0.0, 1.0, 0.0]);
        let vp = mul_mat4(&proj, &view);
        let frustum = Frustum::from_vp(&vp);

        // Inside at z = -10 (half-extent at z=-10 is 10 for 90 deg fov)
        assert!(frustum.intersects_aabb(Some(Aabb {
            min: [-1.0, -1.0, -11.0],
            max: [1.0, 1.0, -9.0],
        })));
        // Strictly outside left (x < -10 at z = -10)
        assert!(!frustum.intersects_aabb(Some(Aabb {
            min: [-20.0, -1.0, -11.0],
            max: [-12.0, 1.0, -9.0],
        })));
        // Strictly outside right
        assert!(!frustum.intersects_aabb(Some(Aabb {
            min: [12.0, -1.0, -11.0],
            max: [20.0, 1.0, -9.0],
        })));
        // Strictly outside bottom
        assert!(!frustum.intersects_aabb(Some(Aabb {
            min: [-1.0, -20.0, -11.0],
            max: [1.0, -12.0, -9.0],
        })));
        // Strictly outside top
        assert!(!frustum.intersects_aabb(Some(Aabb {
            min: [-1.0, 12.0, -11.0],
            max: [1.0, 20.0, -9.0],
        })));
        // Behind near plane (and behind camera)
        assert!(!frustum.intersects_aabb(Some(Aabb {
            min: [-1.0, -1.0, -0.5],
            max: [1.0, 1.0, 5.0],
        })));
        // Beyond far plane
        assert!(!frustum.intersects_aabb(Some(Aabb {
            min: [-1.0, -1.0, -120.0],
            max: [1.0, 1.0, -101.0],
        })));
        // Straddling near plane (behind camera + inside frustum) must stay visible
        assert!(frustum.intersects_aabb(Some(Aabb {
            min: [-1.0, -1.0, -5.0],
            max: [1.0, 1.0, 5.0],
        })));
        // Giant box enclosing the entire frustum must stay visible
        assert!(frustum.intersects_aabb(Some(Aabb {
            min: [-500.0, -500.0, -500.0],
            max: [500.0, 500.0, 500.0],
        })));
    }

    #[test]
    fn keeps_an_offscreen_caster_only_when_its_shadow_can_enter_the_picture() {
        let view = Frustum::from_vp(&ortho(-5., 5., -5., 5., 1., 40.));
        let tower = Some(Aabb {
            min: [8., 0., -15.],
            max: [9., 6., -14.],
        });
        assert!(!view.intersects_aabb(tower));
        assert!(view.receives_shadow(tower, [0.7, 0.7, 0.]));
        assert!(!view.receives_shadow(tower, [-0.7, 0.7, 0.]));
        assert!(view.receives_shadow(tower, [0., 0., 0.]));
        assert!(view.receives_shadow(None, [-0.7, 0.7, 0.]));
    }

    #[test]
    fn offscreen_shadow_caster_culled_in_main_but_kept_in_shadow_pass() {
        // Main camera looks at town center (40, 0, 40) from south-east
        let main_vp = mul_mat4(
            &perspective(40.0f32.to_radians(), 16.0 / 9.0, 1.0, 220.0),
            &look_at([55.0, 18.0, 55.0], [40.0, 0.0, 40.0], [0.0, 1.0, 0.0]),
        );
        // Directional sun shines from south-west across a wide orthographic shadow box
        let light_vp = mul_mat4(
            &ortho(-45.0, 45.0, -45.0, 45.0, 1.0, 180.0),
            &look_at([15.0, 60.0, 65.0], [40.0, 0.0, 40.0], [0.0, 1.0, 0.0]),
        );

        let main_frustum = Frustum::from_vp(&main_vp);
        let shadow_frustum = Frustum::from_vp(&light_vp);

        // Tall tower behind/side of camera: outside main view, inside shadow box
        let offscreen_caster = Aabb {
            min: [52.0, 0.0, 62.0],
            max: [56.0, 12.0, 66.0],
        };
        assert!(!main_frustum.intersects_aabb(Some(offscreen_caster)));
        assert!(shadow_frustum.intersects_aabb(Some(offscreen_caster)));

        // Far-away island corner outside both camera and shadow box
        let distant_chunk = Aabb {
            min: [140.0, 0.0, 140.0],
            max: [155.0, 8.0, 155.0],
        };
        assert!(!main_frustum.intersects_aabb(Some(distant_chunk)));
        assert!(!shadow_frustum.intersects_aabb(Some(distant_chunk)));
    }

    #[test]
    fn randomized_conservative_guarantee_has_zero_false_negatives() {
        let cameras = [
            mul_mat4(
                &perspective(48.0f32.to_radians(), 1.5, 0.5, 250.0),
                &look_at([80.0, 28.0, 115.0], [60.0, 2.0, 60.0], [0.0, 1.0, 0.0]),
            ),
            mul_mat4(
                &perspective(30.0f32.to_radians(), 0.75, 1.0, 140.0),
                &look_at([20.0, 6.0, 25.0], [50.0, 4.0, 45.0], [0.0, 1.0, 0.0]),
            ),
            mul_mat4(
                &ortho(-55.0, 55.0, -55.0, 55.0, 2.0, 200.0),
                &look_at([25.0, 75.0, 110.0], [65.0, 0.0, 65.0], [0.0, 1.0, 0.0]),
            ),
        ];

        // Deterministic xorshift32
        let mut rng: u32 = 0x51a7_cafe;
        let mut next_f32 = || -> f32 {
            rng ^= rng << 13;
            rng ^= rng >> 17;
            rng ^= rng << 5;
            (rng as f32) / (u32::MAX as f32)
        };

        for vp in &cameras {
            let frustum = Frustum::from_vp(vp);
            let mut culled = 0u32;
            let mut kept = 0u32;
            for _ in 0..600 {
                let cx = next_f32() * 200.0 - 20.0;
                let cy = next_f32() * 40.0 - 10.0;
                let cz = next_f32() * 200.0 - 20.0;
                let hx = 0.2 + next_f32() * 14.0;
                let hy = 0.2 + next_f32() * 10.0;
                let hz = 0.2 + next_f32() * 14.0;
                let aabb = Aabb {
                    min: [cx - hx, cy - hy, cz - hz],
                    max: [cx + hx, cy + hy, cz + hz],
                };
                let visible = frustum.intersects_aabb(Some(aabb));
                if visible {
                    kept += 1;
                } else {
                    culled += 1;
                    // Verify NO corner or interior sample point lies inside WebGPU clip space.
                    for sx in [0.0f32, 0.5, 1.0] {
                        for sy in [0.0f32, 0.5, 1.0] {
                            for sz in [0.0f32, 0.5, 1.0] {
                                let p = [
                                    aabb.min[0] + (aabb.max[0] - aabb.min[0]) * sx,
                                    aabb.min[1] + (aabb.max[1] - aabb.min[1]) * sy,
                                    aabb.min[2] + (aabb.max[2] - aabb.min[2]) * sz,
                                ];
                                assert!(
                                    !point_in_wgpu_clip(vp, p),
                                    "false cull for point {p:?} inside {aabb:?}"
                                );
                            }
                        }
                    }
                }
            }
            assert!(kept > 0 && culled > 0, "expected mix of kept/culled boxes");
        }
    }

    #[test]
    fn world_bounds_ignore_packed_u32_nan_patterns_and_pad_by_role() {
        let mut verts = vec![0.0f32; WORLD_VERTEX_FLOATS * 2];
        // Vertex 0 at (10, 2, 30) with NaN-like bit patterns in packed u32 slots (6 and 11)
        verts[0] = 10.0;
        verts[1] = 2.0;
        verts[2] = 30.0;
        verts[6] = f32::from_bits(0x7fc0_1234);
        verts[11] = f32::from_bits(0xffc0_abcd);
        // Vertex 1 at (22, 9, 44)
        verts[WORLD_VERTEX_FLOATS] = 22.0;
        verts[WORLD_VERTEX_FLOATS + 1] = 9.0;
        verts[WORLD_VERTEX_FLOATS + 2] = 44.0;
        verts[WORLD_VERTEX_FLOATS + 11] = f32::from_bits(0x7f80_0001);

        let opaque = world_chunk_bounds(&verts, WORLD_VERTEX_FLOATS, ROLE_OPAQUE).unwrap();
        assert!((opaque.min[0] - (10.0 - STATIC_EPSILON)).abs() < 1e-5);
        assert!((opaque.max[1] - (9.0 + STATIC_EPSILON)).abs() < 1e-5);

        let water = world_chunk_bounds(&verts, WORLD_VERTEX_FLOATS, ROLE_WATER).unwrap();
        assert!((water.min[1] - (2.0 - WATER_WAVE_PAD)).abs() < 1e-5);
        assert!((water.max[1] - (9.0 + WATER_WAVE_PAD)).abs() < 1e-5);

        // Non-finite position coordinate falls back to None (conservatively always visible)
        verts[1] = f32::NAN;
        assert!(world_chunk_bounds(&verts, WORLD_VERTEX_FLOATS, ROLE_OPAQUE).is_none());
    }

    #[test]
    fn instanced_bounds_cover_rotation_scale_sway_and_updates() {
        // Local tree canopy mesh from (-1, 0, -1) to (1, 5, 1)
        let mut mesh = vec![0.0f32; WORLD_VERTEX_FLOATS * 2];
        mesh[0] = -1.0;
        mesh[1] = 0.0;
        mesh[2] = -1.0;
        mesh[WORLD_VERTEX_FLOATS] = 1.0;
        mesh[WORLD_VERTEX_FLOATS + 1] = 5.0;
        mesh[WORLD_VERTEX_FLOATS + 2] = 1.0;
        let local = local_mesh_bounds(&mesh, WORLD_VERTEX_FLOATS);
        assert!(local.is_some());

        // Instance 0: 45-degree Y rotation, scale 2 on XZ, translated to (30, 1, 40), sway = 0.04
        let c = std::f32::consts::FRAC_PI_4.cos() * 2.0;
        let s = std::f32::consts::FRAC_PI_4.sin() * 2.0;
        let mut inst = vec![0.0f32; INSTANCE_FLOATS];
        // Column-major 4x4: col0 = (c, 0, -s, 0), col1 = (0, 1, 0, 0), col2 = (s, 0, c, 0), col3 = (30, 1, 40, 1)
        inst[0] = c;
        inst[2] = -s;
        inst[5] = 1.0;
        inst[8] = s;
        inst[10] = c;
        inst[12] = 30.0;
        inst[13] = 1.0;
        inst[14] = 40.0;
        inst[15] = 1.0;
        inst[19] = 0.04;

        let bounds = instanced_chunk_bounds(local, &inst, INSTANCE_FLOATS).unwrap();
        // Max rotated local corner in X/Z is 2 * sqrt(2) ~= 2.8284, plus sway * 5.0 = 0.20 in X and 0.13 in Z
        let diag = 2.0 * std::f32::consts::SQRT_2;
        assert!(bounds.min[0] <= 30.0 - diag - 0.20);
        assert!(bounds.max[0] >= 30.0 + diag + 0.20);
        assert!(bounds.min[2] <= 40.0 - diag - 0.13);
        assert!(bounds.max[2] >= 40.0 + diag + 0.13);
        assert!(bounds.min[1] <= 1.0);
        assert!(bounds.max[1] >= 6.0);

        // Moving the instance (e.g. trader ship sailing via update_instances) moves world bounds
        inst[12] = 120.0;
        inst[14] = 10.0;
        let moved = instanced_chunk_bounds(local, &inst, INSTANCE_FLOATS).unwrap();
        assert!(moved.min[0] > 110.0);
        assert!(moved.max[2] < 20.0);

        // Non-finite sway falls back to conservative None
        inst[19] = f32::INFINITY;
        assert!(instanced_chunk_bounds(local, &inst, INSTANCE_FLOATS).is_none());
    }

    #[test]
    fn degenerate_and_infinite_far_matrices_are_conservative() {
        let box_a = Some(Aabb {
            min: [-5.0, -5.0, -50.0],
            max: [5.0, 5.0, -40.0],
        });
        assert!(Frustum::from_vp(&[0.0; 16]).intersects_aabb(box_a));
        assert!(Frustum::from_vp(&[f32::NAN; 16]).intersects_aabb(box_a));
        assert!(Frustum::from_vp(&[1.0; 4]).intersects_aabb(box_a));
        assert!(Frustum::unbounded().intersects_aabb(box_a));

        // Infinite far plane perspective matrix: near = 1.0, fov = 90 deg, aspect = 1.0
        let inf_far: [f32; 16] = [
            1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, -1.0, -1.0, 0.0, 0.0, -2.0, 0.0,
        ];
        let frustum = Frustum::from_vp(&inf_far);
        // Far away object straight ahead stays visible
        assert!(frustum.intersects_aabb(Some(Aabb {
            min: [-1.0, -1.0, -100_000.0],
            max: [1.0, 1.0, -99_000.0],
        })));
        // Object behind near plane is still culled
        assert!(!frustum.intersects_aabb(Some(Aabb {
            min: [-1.0, -1.0, 1.0],
            max: [1.0, 1.0, 5.0],
        })));
    }

    #[test]
    fn cull_stats_order_and_totals_are_exact() {
        let mut s = CullStats::default();
        s.record_main_world(true, 100);
        s.record_main_world(false, 250);
        s.record_main_instanced(true, 40, 10);
        s.record_main_instanced(false, 40, 25);
        s.record_shadow_world(true, 80);
        s.record_shadow_world(false, 120);
        s.record_shadow_instanced(true, 40, 5);
        s.record_shadow_instanced(false, 40, 30);

        assert_eq!(
            s.to_vec(),
            vec![
                1,    // main_world_visible
                1,    // main_world_culled
                1,    // main_instanced_visible
                1,    // main_instanced_culled
                1,    // shadow_world_visible
                1,    // shadow_world_culled
                1,    // shadow_instanced_visible
                1,    // shadow_instanced_culled
                500,  // main_triangles_visible: 100 + 40*10
                1250, // main_triangles_culled: 250 + 40*25
                280,  // shadow_triangles_visible: 80 + 40*5
                1320, // shadow_triangles_culled: 120 + 40*30
            ]
        );
    }

    #[test]
    fn aabb_dist_sq_to_point_handles_inside_face_and_corner() {
        let b = Aabb {
            min: [10.0, 0.0, 20.0],
            max: [16.0, 4.0, 26.0],
        };
        assert_eq!(b.dist_sq_to_point([12.0, 2.0, 22.0]), 0.0);
        assert_eq!(b.dist_sq_to_point([7.0, 2.0, 22.0]), 9.0);
        assert_eq!(b.dist_sq_to_point([20.0, 7.0, 26.0]), 25.0);
    }
}

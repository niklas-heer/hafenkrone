//! CPU-side 3D picking and screen projection backed by lazily rebuilt BVHs.
//!
//! Stores pickable world geometry for buildings (reused from building models,
//! construction sites, and Kontor coastal beacon), council landmarks, and the
//! visiting trader ship partitioned into front-facing (`0..front_index_count`)
//! and double-sided (`front_index_count..`) triangles so raycasts, plane hits,
//! and world-to-screen projections match Three.js without invoking `THREE.Raycaster`.

use super::*;
use culling::Aabb;

const LEAF_MAX: usize = 4;
const TRI_EPS: f64 = 1e-12;
const DIR_EPS: f64 = 1e-12;

#[derive(Clone, Copy, Debug)]
struct Ray {
    origin: [f64; 3],
    dir: [f64; 3],
}

struct PickTarget {
    building_id: u32,
    bounds: Aabb,
    positions: Vec<[f32; 3]>,
    indices: Vec<u32>,
    front_index_count: usize,
}

#[derive(Clone, Copy, Debug)]
struct BvhNode {
    bounds: Aabb,
    /// For leaves (`count > 0`): start offset in `bvh_order`.
    /// For internal nodes (`count == 0`): left child index in `bvh_nodes`.
    left_or_start: u32,
    /// For leaves (`count > 0`): number of targets in `bvh_order`.
    /// For internal nodes (`count == 0`): right child index in `bvh_nodes`.
    right: u32,
    count: u32,
}

#[derive(Default)]
struct MeshPicker {
    targets: BTreeMap<u32, PickTarget>,
    bvh_nodes: Vec<BvhNode>,
    bvh_order: Vec<u32>,
    bvh_dirty: bool,
    total_triangles: u32,
    queries: u32,
    hits: u32,
    bvh_rebuilds: u32,
}

#[derive(Default)]
pub(super) struct BuildingPicker {
    buildings: MeshPicker,
    landmarks: MeshPicker,
    trader: MeshPicker,
}

impl BuildingPicker {
    pub(super) fn clear(&mut self) {
        self.buildings.clear();
        self.landmarks.clear();
        self.trader.clear();
    }

    pub(super) fn remove(&mut self, key: u32) {
        self.buildings.remove(key);
    }

    pub(super) fn upsert(
        &mut self,
        key: u32,
        building_id: u32,
        positions: &[f32],
        indices: &[u32],
        front_index_count: u32,
    ) -> Result<(), &'static str> {
        self.buildings
            .upsert(key, building_id, positions, indices, front_index_count)
    }

    pub(super) fn pick_ndc(
        &mut self,
        ndc_x: f32,
        ndc_y: f32,
        proj_inv: &[f32],
        cam_world: &[f32],
    ) -> Option<u32> {
        self.buildings.pick_ndc(ndc_x, ndc_y, proj_inv, cam_world)
    }

    #[cfg(test)]
    fn pick_ray(&mut self, ray: &Ray) -> Option<u32> {
        self.buildings.pick_ray(ray)
    }

    pub(super) fn stats(&self) -> Vec<u32> {
        self.buildings.stats()
    }

    pub(super) fn clear_landmarks(&mut self) {
        self.landmarks.clear();
    }

    pub(super) fn remove_landmark(&mut self, key: u32) {
        self.landmarks.remove(key);
    }

    pub(super) fn upsert_landmark(
        &mut self,
        key: u32,
        landmark_id: u32,
        positions: &[f32],
        indices: &[u32],
        front_index_count: u32,
    ) -> Result<(), &'static str> {
        self.landmarks
            .upsert(key, landmark_id, positions, indices, front_index_count)
    }

    pub(super) fn pick_landmark_ndc(
        &mut self,
        ndc_x: f32,
        ndc_y: f32,
        proj_inv: &[f32],
        cam_world: &[f32],
    ) -> Option<u32> {
        self.landmarks.pick_ndc(ndc_x, ndc_y, proj_inv, cam_world)
    }

    pub(super) fn clear_trader(&mut self) {
        self.trader.clear();
    }

    pub(super) fn set_trader(
        &mut self,
        positions: &[f32],
        indices: &[u32],
        front_index_count: u32,
    ) -> Result<(), &'static str> {
        self.trader
            .upsert(0, 1, positions, indices, front_index_count)
    }

    pub(super) fn pick_trader_ndc(
        &mut self,
        ndc_x: f32,
        ndc_y: f32,
        proj_inv: &[f32],
        cam_world: &[f32],
    ) -> bool {
        self.trader
            .pick_ndc(ndc_x, ndc_y, proj_inv, cam_world)
            .is_some()
    }
}

impl MeshPicker {
    fn clear(&mut self) {
        self.targets.clear();
        self.bvh_nodes.clear();
        self.bvh_order.clear();
        self.bvh_dirty = false;
        self.total_triangles = 0;
    }

    fn remove(&mut self, key: u32) {
        if let Some(old) = self.targets.remove(&key) {
            let tris = (old.indices.len() / 3) as u32;
            self.total_triangles = self.total_triangles.saturating_sub(tris);
            self.bvh_dirty = true;
        }
    }

    fn upsert(
        &mut self,
        key: u32,
        building_id: u32,
        positions: &[f32],
        indices: &[u32],
        front_index_count: u32,
    ) -> Result<(), &'static str> {
        let front = front_index_count as usize;
        if !positions.len().is_multiple_of(3)
            || !indices.len().is_multiple_of(3)
            || !front.is_multiple_of(3)
            || front > indices.len()
        {
            return Err("invalid pick geometry");
        }
        if positions.is_empty() || indices.is_empty() {
            self.remove(key);
            return Ok(());
        }

        let vert_count = positions.len() / 3;
        let mut verts = Vec::with_capacity(vert_count);
        for &[x, y, z] in positions.as_chunks::<3>().0 {
            verts.push([x, y, z]);
        }

        let mut min = [f32::INFINITY; 3];
        let mut max = [f32::NEG_INFINITY; 3];
        for &idx in indices {
            let Some(&p) = verts.get(idx as usize) else {
                return Err("pick index out of bounds");
            };
            if !p[0].is_finite() || !p[1].is_finite() || !p[2].is_finite() {
                return Err("non-finite pick vertex");
            }
            min[0] = min[0].min(p[0]);
            min[1] = min[1].min(p[1]);
            min[2] = min[2].min(p[2]);
            max[0] = max[0].max(p[0]);
            max[1] = max[1].max(p[1]);
            max[2] = max[2].max(p[2]);
        }

        let bounds = Aabb { min, max };
        if !bounds.is_finite() {
            self.remove(key);
            return Ok(());
        }

        let new_tris = (indices.len() / 3) as u32;
        if let Some(old) = self.targets.insert(
            key,
            PickTarget {
                building_id,
                bounds,
                positions: verts,
                indices: indices.to_vec(),
                front_index_count: front,
            },
        ) {
            let old_tris = (old.indices.len() / 3) as u32;
            self.total_triangles = self.total_triangles.saturating_sub(old_tris);
        }
        self.total_triangles = self.total_triangles.saturating_add(new_tris);
        self.bvh_dirty = true;
        Ok(())
    }

    fn pick_ndc(
        &mut self,
        ndc_x: f32,
        ndc_y: f32,
        proj_inv: &[f32],
        cam_world: &[f32],
    ) -> Option<u32> {
        let ray = ray_from_ndc(ndc_x, ndc_y, proj_inv, cam_world)?;
        self.pick_ray(&ray)
    }

    fn pick_ray(&mut self, ray: &Ray) -> Option<u32> {
        self.queries = self.queries.saturating_add(1);
        if self.targets.is_empty() {
            return None;
        }
        self.ensure_bvh();
        if self.bvh_nodes.is_empty() {
            return None;
        }

        let mut best_t = f64::INFINITY;
        let mut best_id: Option<u32> = None;

        ray_aabb_near(ray, self.bvh_nodes[0].bounds, best_t)?;

        // Fixed stack handles up to 2^64 balanced leaves without heap allocation.
        let mut stack = [0u32; 64];
        let mut sp = 1usize;
        stack[0] = 0;

        while sp > 0 {
            sp -= 1;
            let node = self.bvh_nodes[stack[sp] as usize];
            if ray_aabb_near(ray, node.bounds, best_t).is_none() {
                continue;
            }
            if node.count > 0 {
                let start = node.left_or_start as usize;
                let end = start + node.count as usize;
                for &key in &self.bvh_order[start..end] {
                    let Some(target) = self.targets.get(&key) else {
                        continue;
                    };
                    if ray_aabb_near(ray, target.bounds, best_t).is_none() {
                        continue;
                    }
                    if let Some(t) = intersect_target(ray, target, best_t) {
                        best_t = t;
                        best_id = Some(target.building_id);
                    }
                }
            } else {
                let left = node.left_or_start;
                let right = node.right;
                let l_near = ray_aabb_near(ray, self.bvh_nodes[left as usize].bounds, best_t);
                let r_near = ray_aabb_near(ray, self.bvh_nodes[right as usize].bounds, best_t);
                match (l_near, r_near) {
                    (Some(lt), Some(rt)) => {
                        // Push farther child first so the nearer child is popped first.
                        let (first, second) = if lt <= rt {
                            (right, left)
                        } else {
                            (left, right)
                        };
                        if sp + 2 <= stack.len() {
                            stack[sp] = first;
                            stack[sp + 1] = second;
                            sp += 2;
                        }
                    }
                    (Some(_), None) => {
                        if sp < stack.len() {
                            stack[sp] = left;
                            sp += 1;
                        }
                    }
                    (None, Some(_)) => {
                        if sp < stack.len() {
                            stack[sp] = right;
                            sp += 1;
                        }
                    }
                    (None, None) => {}
                }
            }
        }

        if best_id.is_some() {
            self.hits = self.hits.saturating_add(1);
        }
        best_id
    }

    fn ensure_bvh(&mut self) {
        if !self.bvh_dirty {
            return;
        }
        self.bvh_nodes.clear();
        self.bvh_order.clear();
        self.bvh_dirty = false;
        if self.targets.is_empty() {
            return;
        }

        let mut items: Vec<(u32, Aabb, [f32; 3])> = self
            .targets
            .iter()
            .map(|(&key, target)| {
                let b = target.bounds;
                let centroid = [
                    0.5 * (b.min[0] + b.max[0]),
                    0.5 * (b.min[1] + b.max[1]),
                    0.5 * (b.min[2] + b.max[2]),
                ];
                (key, b, centroid)
            })
            .collect();
        self.bvh_nodes.reserve(items.len() * 2);
        self.bvh_order.reserve(items.len());
        build_bvh_node(&mut items, &mut self.bvh_nodes, &mut self.bvh_order);
        self.bvh_rebuilds = self.bvh_rebuilds.saturating_add(1);
    }

    fn stats(&self) -> Vec<u32> {
        vec![
            self.targets.len() as u32,
            self.total_triangles,
            self.bvh_nodes.len() as u32,
            self.queries,
            self.hits,
            self.bvh_rebuilds,
        ]
    }
}

fn build_bvh_node(
    slice: &mut [(u32, Aabb, [f32; 3])],
    nodes: &mut Vec<BvhNode>,
    order: &mut Vec<u32>,
) -> u32 {
    let mut bounds = slice[0].1;
    let mut c_min = slice[0].2;
    let mut c_max = slice[0].2;
    for &(_, b, c) in &slice[1..] {
        bounds = bounds.union(b);
        for axis in 0..3 {
            c_min[axis] = c_min[axis].min(c[axis]);
            c_max[axis] = c_max[axis].max(c[axis]);
        }
    }

    let node_idx = nodes.len() as u32;
    if slice.len() <= LEAF_MAX {
        let start = order.len() as u32;
        for &(key, _, _) in slice.iter() {
            order.push(key);
        }
        nodes.push(BvhNode {
            bounds,
            left_or_start: start,
            right: 0,
            count: slice.len() as u32,
        });
        return node_idx;
    }

    let ext = [
        c_max[0] - c_min[0],
        c_max[1] - c_min[1],
        c_max[2] - c_min[2],
    ];
    let axis = if ext[0] >= ext[1] && ext[0] >= ext[2] {
        0
    } else if ext[1] >= ext[2] {
        1
    } else {
        2
    };

    let mid = slice.len() / 2;
    slice.select_nth_unstable_by(mid, |a, b| a.2[axis].total_cmp(&b.2[axis]));

    nodes.push(BvhNode {
        bounds,
        left_or_start: 0,
        right: 0,
        count: 0,
    });

    let (left_slice, right_slice) = slice.split_at_mut(mid);
    let left = build_bvh_node(left_slice, nodes, order);
    let right = build_bvh_node(right_slice, nodes, order);
    nodes[node_idx as usize].left_or_start = left;
    nodes[node_idx as usize].right = right;
    node_idx
}

/// Computes the exact perspective/orthographic pick ray matching Three.js
/// `Raycaster.setFromCamera(ndc, camera)` from column-major `projectionMatrixInverse`
/// and `matrixWorld`.
fn ray_from_ndc(ndc_x: f32, ndc_y: f32, proj_inv: &[f32], cam_world: &[f32]) -> Option<Ray> {
    if proj_inv.len() != 16
        || cam_world.len() != 16
        || !ndc_x.is_finite()
        || !ndc_y.is_finite()
        || proj_inv.iter().any(|v| !v.is_finite())
        || cam_world.iter().any(|v| !v.is_finite())
    {
        return None;
    }

    let origin = [
        f64::from(cam_world[12]),
        f64::from(cam_world[13]),
        f64::from(cam_world[14]),
    ];

    let view = mul_mat4_point(proj_inv, [f64::from(ndc_x), f64::from(ndc_y), 0.5])?;
    let world = mul_mat4_point(cam_world, view)?;

    let dx = world[0] - origin[0];
    let dy = world[1] - origin[1];
    let dz = world[2] - origin[2];
    let len = (dx * dx + dy * dy + dz * dz).sqrt();
    if !len.is_finite() || len < DIR_EPS {
        return None;
    }
    Some(Ray {
        origin,
        dir: [dx / len, dy / len, dz / len],
    })
}

fn mul_mat4_point(m: &[f32], p: [f64; 3]) -> Option<[f64; 3]> {
    let x = p[0];
    let y = p[1];
    let z = p[2];
    let w = f64::from(m[3]) * x + f64::from(m[7]) * y + f64::from(m[11]) * z + f64::from(m[15]);
    if !w.is_finite() || w.abs() < DIR_EPS {
        return None;
    }
    let inv_w = 1.0 / w;
    let ox = (f64::from(m[0]) * x + f64::from(m[4]) * y + f64::from(m[8]) * z + f64::from(m[12]))
        * inv_w;
    let oy = (f64::from(m[1]) * x + f64::from(m[5]) * y + f64::from(m[9]) * z + f64::from(m[13]))
        * inv_w;
    let oz = (f64::from(m[2]) * x + f64::from(m[6]) * y + f64::from(m[10]) * z + f64::from(m[14]))
        * inv_w;
    if !ox.is_finite() || !oy.is_finite() || !oz.is_finite() {
        return None;
    }
    Some([ox, oy, oz])
}

fn mul_mat4_point_f64(m: &[f64], p: [f64; 3]) -> Option<[f64; 3]> {
    let x = p[0];
    let y = p[1];
    let z = p[2];
    let w = m[3] * x + m[7] * y + m[11] * z + m[15];
    if !w.is_finite() || w.abs() < DIR_EPS {
        return None;
    }
    let inv_w = 1.0 / w;
    let ox = (m[0] * x + m[4] * y + m[8] * z + m[12]) * inv_w;
    let oy = (m[1] * x + m[5] * y + m[9] * z + m[13]) * inv_w;
    let oz = (m[2] * x + m[6] * y + m[10] * z + m[14]) * inv_w;
    if !ox.is_finite() || !oy.is_finite() || !oz.is_finite() {
        return None;
    }
    Some([ox, oy, oz])
}

fn ray_from_ndc_f64(ndc_x: f64, ndc_y: f64, proj_inv: &[f64], cam_world: &[f64]) -> Option<Ray> {
    if proj_inv.len() != 16
        || cam_world.len() != 16
        || !ndc_x.is_finite()
        || !ndc_y.is_finite()
        || proj_inv.iter().any(|v| !v.is_finite())
        || cam_world.iter().any(|v| !v.is_finite())
    {
        return None;
    }

    let origin = [cam_world[12], cam_world[13], cam_world[14]];
    let view = mul_mat4_point_f64(proj_inv, [ndc_x, ndc_y, 0.5])?;
    let world = mul_mat4_point_f64(cam_world, view)?;

    let dx = world[0] - origin[0];
    let dy = world[1] - origin[1];
    let dz = world[2] - origin[2];
    let len = (dx * dx + dy * dy + dz * dz).sqrt();
    if !len.is_finite() || len < DIR_EPS {
        return None;
    }
    Some(Ray {
        origin,
        dir: [dx / len, dy / len, dz / len],
    })
}

/// Intersects a screen-space pick ray with horizontal plane `y = plane_y`,
/// matching Three.js `Ray.intersectPlane(new Plane(Vector3(0, 1, 0), -plane_y))`.
fn pick_horizontal_plane(
    ndc_x: f64,
    ndc_y: f64,
    proj_inv: &[f64],
    cam_world: &[f64],
    plane_y: f64,
) -> Option<[f64; 2]> {
    if !plane_y.is_finite() {
        return None;
    }
    let ray = ray_from_ndc_f64(ndc_x, ndc_y, proj_inv, cam_world)?;
    let denom = ray.dir[1];
    let t = if denom == 0.0 {
        if ray.origin[1] == plane_y {
            0.0
        } else {
            return None;
        }
    } else {
        let t = (plane_y - ray.origin[1]) / denom;
        if !t.is_finite() || t < 0.0 {
            return None;
        }
        t
    };
    let x = ray.origin[0] + ray.dir[0] * t;
    let z = ray.origin[2] + ray.dir[2] * t;
    if !x.is_finite() || !z.is_finite() {
        return None;
    }
    Some([x, z])
}

/// Projects a world point to NDC `[ndc_x, ndc_y, ndc_z]` and computes
/// Three.js `PerspectiveCamera.getViewSize(distance).y` at the point's distance
/// from the camera eye.
fn project_world_point_f64(
    wx: f64,
    wy: f64,
    wz: f64,
    proj: &[f64],
    proj_inv: &[f64],
    cam_world: &[f64],
    cam_world_inv: &[f64],
) -> Option<[f64; 4]> {
    if proj.len() != 16
        || proj_inv.len() != 16
        || cam_world.len() != 16
        || cam_world_inv.len() != 16
        || !wx.is_finite()
        || !wy.is_finite()
        || !wz.is_finite()
        || proj.iter().any(|v| !v.is_finite())
        || proj_inv.iter().any(|v| !v.is_finite())
        || cam_world.iter().any(|v| !v.is_finite())
        || cam_world_inv.iter().any(|v| !v.is_finite())
    {
        return None;
    }

    let view = mul_mat4_point_f64(cam_world_inv, [wx, wy, wz])?;
    let ndc = mul_mat4_point_f64(proj, view)?;

    let dx = wx - cam_world[12];
    let dy = wy - cam_world[13];
    let dz = wz - cam_world[14];
    let dist = (dx * dx + dy * dy + dz * dz).sqrt();
    if !dist.is_finite() {
        return None;
    }

    let min_v = mul_mat4_point_f64(proj_inv, [-1.0, -1.0, 0.5])?;
    let max_v = mul_mat4_point_f64(proj_inv, [1.0, 1.0, 0.5])?;
    if min_v[2].abs() < DIR_EPS || max_v[2].abs() < DIR_EPS {
        return None;
    }
    let min_y = min_v[1] * (-dist / min_v[2]);
    let max_y = max_v[1] * (-dist / max_v[2]);
    let view_height = max_y - min_y;
    if !view_height.is_finite() {
        return None;
    }
    Some([ndc[0], ndc[1], ndc[2], view_height])
}

fn ray_aabb_near(ray: &Ray, bounds: Aabb, max_t: f64) -> Option<f64> {
    let mut t_min = 0.0f64;
    let mut t_max = max_t;
    for axis in 0..3 {
        let lo = f64::from(bounds.min[axis]);
        let hi = f64::from(bounds.max[axis]);
        let d = ray.dir[axis];
        let o = ray.origin[axis];
        if d.abs() < 1e-15 {
            if o < lo || o > hi {
                return None;
            }
        } else {
            let inv = 1.0 / d;
            let t0 = (lo - o) * inv;
            let t1 = (hi - o) * inv;
            let (near, far) = if t0 <= t1 { (t0, t1) } else { (t1, t0) };
            t_min = t_min.max(near);
            t_max = t_max.min(far);
            if t_max < t_min {
                return None;
            }
        }
    }
    Some(t_min)
}

#[inline]
fn sub3(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

#[inline]
fn cross3(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}

#[inline]
fn dot3(a: [f64; 3], b: [f64; 3]) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

#[inline]
fn f32_to_f64(p: [f32; 3]) -> [f64; 3] {
    [f64::from(p[0]), f64::from(p[1]), f64::from(p[2])]
}

#[inline]
fn intersect_triangle(
    ray: &Ray,
    a: [f32; 3],
    b: [f32; 3],
    c: [f32; 3],
    double_sided: bool,
    max_t: f64,
) -> Option<f64> {
    let va = f32_to_f64(a);
    let edge1 = sub3(f32_to_f64(b), va);
    let edge2 = sub3(f32_to_f64(c), va);
    let pvec = cross3(ray.dir, edge2);
    let det = dot3(edge1, pvec);

    if double_sided {
        if det.abs() <= TRI_EPS {
            return None;
        }
        let inv_det = 1.0 / det;
        let tvec = sub3(ray.origin, va);
        let u = dot3(tvec, pvec) * inv_det;
        if !(0.0..=1.0).contains(&u) {
            return None;
        }
        let qvec = cross3(tvec, edge1);
        let v = dot3(ray.dir, qvec) * inv_det;
        if v < 0.0 || u + v > 1.0 {
            return None;
        }
        let t = dot3(edge2, qvec) * inv_det;
        (t >= 0.0 && t < max_t).then_some(t)
    } else {
        if det <= TRI_EPS {
            return None;
        }
        let tvec = sub3(ray.origin, va);
        let u = dot3(tvec, pvec);
        if u < 0.0 || u > det {
            return None;
        }
        let qvec = cross3(tvec, edge1);
        let v = dot3(ray.dir, qvec);
        if v < 0.0 || u + v > det {
            return None;
        }
        let t = dot3(edge2, qvec) / det;
        (t >= 0.0 && t < max_t).then_some(t)
    }
}

fn intersect_target(ray: &Ray, target: &PickTarget, mut best_t: f64) -> Option<f64> {
    let mut hit = false;
    let verts = &target.positions;
    let (front, double) = target.indices.split_at(target.front_index_count);

    for &[i0, i1, i2] in front.as_chunks::<3>().0 {
        let a = verts[i0 as usize];
        let b = verts[i1 as usize];
        let c = verts[i2 as usize];
        if let Some(t) = intersect_triangle(ray, a, b, c, false, best_t) {
            best_t = t;
            hit = true;
        }
    }

    for &[i0, i1, i2] in double.as_chunks::<3>().0 {
        let a = verts[i0 as usize];
        let b = verts[i1 as usize];
        let c = verts[i2 as usize];
        if let Some(t) = intersect_triangle(ray, a, b, c, true, best_t) {
            best_t = t;
            hit = true;
        }
    }

    hit.then_some(best_t)
}

// Match the gameplay picker's conservative sphere before transferring detailed
// geometry. A first tap in a city should never copy every roof into Wasm.
fn intersects_sphere(ray: &Ray, sphere: &[f32]) -> bool {
    if !sphere.iter().all(|v| v.is_finite()) {
        return true;
    }
    let delta: [f64; 3] = std::array::from_fn(|i| f64::from(sphere[i]) - ray.origin[i]);
    let along = delta
        .iter()
        .zip(ray.dir)
        .map(|(d, axis)| d * axis)
        .sum::<f64>()
        .max(0.0);
    let distance_sq = delta
        .iter()
        .zip(ray.dir)
        .map(|(d, axis)| (d - axis * along).powi(2))
        .sum::<f64>();
    distance_sq <= (f64::from(sphere[3]) + 0.001).powi(2)
}

#[wasm_bindgen]
impl Viewer {
    pub fn pick_candidates(
        &self,
        ndc_x: f32,
        ndc_y: f32,
        proj_inv: &[f32],
        cam_world: &[f32],
        spheres: &[f32],
    ) -> Vec<u8> {
        let Some(ray) = ray_from_ndc(ndc_x, ndc_y, proj_inv, cam_world) else {
            return vec![];
        };
        spheres
            .as_chunks::<4>()
            .0
            .iter()
            .map(|s| u8::from(intersects_sphere(&ray, s)))
            .collect()
    }

    pub fn pick_clear(&mut self) {
        self.picking.clear();
    }

    pub fn pick_remove(&mut self, key: u32) {
        self.picking.remove(key);
    }

    pub fn pick_upsert(
        &mut self,
        key: u32,
        building_id: u32,
        positions: &[f32],
        indices: &[u32],
        front_index_count: u32,
    ) -> Result<(), JsValue> {
        self.picking
            .upsert(key, building_id, positions, indices, front_index_count)
            .map_err(JsValue::from_str)
    }

    pub fn pick_building(
        &mut self,
        ndc_x: f32,
        ndc_y: f32,
        proj_inv: &[f32],
        cam_world: &[f32],
    ) -> Option<u32> {
        self.picking.pick_ndc(ndc_x, ndc_y, proj_inv, cam_world)
    }

    pub fn pick_stats(&self) -> Vec<u32> {
        self.picking.stats()
    }

    pub fn pick_plane(
        &self,
        ndc_x: f64,
        ndc_y: f64,
        proj_inv: &[f64],
        cam_world: &[f64],
        plane_y: f64,
    ) -> Vec<f64> {
        match pick_horizontal_plane(ndc_x, ndc_y, proj_inv, cam_world, plane_y) {
            Some([x, z]) => vec![x, z],
            None => vec![],
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub fn project_world_point(
        &self,
        wx: f64,
        wy: f64,
        wz: f64,
        proj: &[f64],
        proj_inv: &[f64],
        cam_world: &[f64],
        cam_world_inv: &[f64],
    ) -> Vec<f64> {
        match project_world_point_f64(wx, wy, wz, proj, proj_inv, cam_world, cam_world_inv) {
            Some(out) => out.to_vec(),
            None => vec![],
        }
    }

    pub fn pick_landmark_clear(&mut self) {
        self.picking.clear_landmarks();
    }

    pub fn pick_landmark_remove(&mut self, key: u32) {
        self.picking.remove_landmark(key);
    }

    pub fn pick_landmark_upsert(
        &mut self,
        key: u32,
        landmark_id: u32,
        positions: &[f32],
        indices: &[u32],
        front_index_count: u32,
    ) -> Result<(), JsValue> {
        self.picking
            .upsert_landmark(key, landmark_id, positions, indices, front_index_count)
            .map_err(JsValue::from_str)
    }

    pub fn pick_landmark(
        &mut self,
        ndc_x: f32,
        ndc_y: f32,
        proj_inv: &[f32],
        cam_world: &[f32],
    ) -> Option<u32> {
        self.picking
            .pick_landmark_ndc(ndc_x, ndc_y, proj_inv, cam_world)
    }

    pub fn pick_trader_clear(&mut self) {
        self.picking.clear_trader();
    }

    pub fn pick_trader_set(
        &mut self,
        positions: &[f32],
        indices: &[u32],
        front_index_count: u32,
    ) -> Result<(), JsValue> {
        self.picking
            .set_trader(positions, indices, front_index_count)
            .map_err(JsValue::from_str)
    }

    pub fn pick_trader(
        &mut self,
        ndc_x: f32,
        ndc_y: f32,
        proj_inv: &[f32],
        cam_world: &[f32],
    ) -> bool {
        self.picking
            .pick_trader_ndc(ndc_x, ndc_y, proj_inv, cam_world)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tap_candidates_keep_tangencies_and_unknown_bounds() {
        let ray = Ray {
            origin: [0.; 3],
            dir: [0., 0., -1.],
        };
        assert!(intersects_sphere(&ray, &[1., 0., -12., 1.]));
        assert!(intersects_sphere(&ray, &[0., 0., 0., 1.]));
        assert!(intersects_sphere(&ray, &[f32::NAN, 0., 0., 1.]));
        assert!(!intersects_sphere(&ray, &[0., 0., 10., 1.]));
        assert!(!intersects_sphere(&ray, &[2., 0., -12., 1.]));
    }

    fn box_mesh(cx: f32, cy: f32, cz: f32, hx: f32, hy: f32, hz: f32) -> (Vec<f32>, Vec<u32>) {
        let x0 = cx - hx;
        let x1 = cx + hx;
        let y0 = cy - hy;
        let y1 = cy + hy;
        let z0 = cz - hz;
        let z1 = cz + hz;
        let positions = vec![
            x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1, // +Z
            x0, y0, z0, x1, y0, z0, x1, y1, z0, x0, y1, z0, // -Z
        ];
        // Outward-facing CCW triangles.
        let indices = vec![
            0, 1, 2, 0, 2, 3, // +Z
            5, 4, 7, 5, 7, 6, // -Z
            4, 0, 3, 4, 3, 7, // -X
            1, 5, 6, 1, 6, 2, // +X
            3, 2, 6, 3, 6, 7, // +Y
            4, 5, 1, 4, 1, 0, // -Y
        ];
        (positions, indices)
    }

    fn perspective_inv(fov_rad: f32, aspect: f32, near: f32, far: f32) -> [f32; 16] {
        let f = 1.0 / (0.5 * fov_rad).tan();
        let a = -(far + near) / (far - near);
        let b = -(2.0 * far * near) / (far - near);
        // Exact analytical inverse of Three.js PerspectiveCamera projection matrix (column-major).
        [
            aspect / f,
            0.0,
            0.0,
            0.0,
            0.0,
            1.0 / f,
            0.0,
            0.0,
            0.0,
            0.0,
            0.0,
            1.0 / b,
            0.0,
            0.0,
            -1.0,
            a / b,
        ]
    }

    fn look_at_world(eye: [f32; 3], target: [f32; 3]) -> [f32; 16] {
        let mut z = [eye[0] - target[0], eye[1] - target[1], eye[2] - target[2]];
        let zl = (z[0] * z[0] + z[1] * z[1] + z[2] * z[2]).sqrt();
        z = [z[0] / zl, z[1] / zl, z[2] / zl];
        let up = [0.0f32, 1.0, 0.0];
        let mut x = [
            up[1] * z[2] - up[2] * z[1],
            up[2] * z[0] - up[0] * z[2],
            up[0] * z[1] - up[1] * z[0],
        ];
        let xl = (x[0] * x[0] + x[1] * x[1] + x[2] * x[2]).sqrt();
        x = [x[0] / xl, x[1] / xl, x[2] / xl];
        let y = [
            z[1] * x[2] - z[2] * x[1],
            z[2] * x[0] - z[0] * x[2],
            z[0] * x[1] - z[1] * x[0],
        ];
        [
            x[0], x[1], x[2], 0.0, y[0], y[1], y[2], 0.0, z[0], z[1], z[2], 0.0, eye[0], eye[1],
            eye[2], 1.0,
        ]
    }

    #[test]
    fn picks_closest_building_and_handles_edits_and_removal() {
        let mut picker = BuildingPicker::default();
        let (p1, i1) = box_mesh(0.0, 1.0, 0.0, 0.5, 1.0, 0.5);
        let (p2, i2) = box_mesh(0.0, 1.0, -4.0, 0.5, 1.0, 0.5);
        picker.upsert(10, 10, &p1, &i1, i1.len() as u32).unwrap();
        picker.upsert(20, 20, &p2, &i2, i2.len() as u32).unwrap();

        let proj_inv = perspective_inv(45.0f32.to_radians(), 16.0 / 9.0, 0.35, 920.0);
        let cam_world = look_at_world([0.0, 1.0, 8.0], [0.0, 1.0, 0.0]);

        // Front box occludes back box.
        assert_eq!(picker.pick_ndc(0.0, 0.0, &proj_inv, &cam_world), Some(10));
        // Demolish front box -> ray now hits back box.
        picker.remove(10);
        assert_eq!(picker.pick_ndc(0.0, 0.0, &proj_inv, &cam_world), Some(20));
        // Replace back box with shorter construction site below the ray -> miss.
        let (p_low, i_low) = box_mesh(0.0, 0.2, -4.0, 0.5, 0.2, 0.5);
        picker
            .upsert(20, 20, &p_low, &i_low, i_low.len() as u32)
            .unwrap();
        assert_eq!(picker.pick_ndc(0.0, 0.0, &proj_inv, &cam_world), None);
        // Clear on island reload.
        picker.clear();
        assert_eq!(picker.stats()[0], 0);
        assert_eq!(picker.stats()[1], 0);
    }

    #[test]
    fn respects_front_vs_double_sided_winding() {
        let mut picker = BuildingPicker::default();
        // Single quad facing -Z (away from camera at +Z).
        let verts = vec![-1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 2.0, 0.0, -1.0, 2.0, 0.0];
        let cw_from_pos_z = vec![0, 2, 1, 0, 3, 2];
        let proj_inv = perspective_inv(45.0f32.to_radians(), 1.0, 0.1, 100.0);
        let cam_world = look_at_world([0.0, 1.0, 5.0], [0.0, 1.0, 0.0]);

        // Front-sided: back face culled -> miss.
        picker
            .upsert(1, 7, &verts, &cw_from_pos_z, cw_from_pos_z.len() as u32)
            .unwrap();
        assert_eq!(picker.pick_ndc(0.0, 0.0, &proj_inv, &cam_world), None);

        // Double-sided (front_index_count = 0): hits from both sides.
        picker.upsert(1, 7, &verts, &cw_from_pos_z, 0).unwrap();
        assert_eq!(picker.pick_ndc(0.0, 0.0, &proj_inv, &cam_world), Some(7));
    }

    #[test]
    fn supports_multiple_keys_for_same_building_like_kontor_beacon() {
        let mut picker = BuildingPicker::default();
        let (p_main, i_main) = box_mesh(0.0, 1.0, 0.0, 1.0, 1.0, 1.0);
        let (p_beacon, i_beacon) = box_mesh(6.0, 2.0, 0.0, 0.6, 2.0, 0.6);
        picker
            .upsert(1, 1, &p_main, &i_main, i_main.len() as u32)
            .unwrap();
        picker
            .upsert(0xffff_fffe, 1, &p_beacon, &i_beacon, i_beacon.len() as u32)
            .unwrap();

        let proj_inv = perspective_inv(45.0f32.to_radians(), 1.5, 0.2, 200.0);
        let cam_world = look_at_world([6.0, 2.0, 10.0], [6.0, 2.0, 0.0]);
        assert_eq!(picker.pick_ndc(0.0, 0.0, &proj_inv, &cam_world), Some(1));

        // Removing beacon extension keeps main Kontor intact.
        picker.remove(0xffff_fffe);
        assert_eq!(picker.pick_ndc(0.0, 0.0, &proj_inv, &cam_world), None);
        let cam_main = look_at_world([0.0, 1.0, 10.0], [0.0, 1.0, 0.0]);
        assert_eq!(picker.pick_ndc(0.0, 0.0, &proj_inv, &cam_main), Some(1));
    }

    #[test]
    fn bvh_matches_brute_force_across_dense_city_grid() {
        let mut picker = BuildingPicker::default();
        let mut id = 1u32;
        for gz in 0..20 {
            for gx in 0..20 {
                let x = gx as f32 * 2.5;
                let z = gz as f32 * 2.5;
                let h = 0.8 + ((gx * 7 + gz * 13) % 5) as f32 * 0.4;
                let (p, i) = box_mesh(x, h * 0.5, z, 0.7, h * 0.5, 0.7);
                picker.upsert(id, id, &p, &i, i.len() as u32).unwrap();
                id += 1;
            }
        }
        assert_eq!(picker.stats()[0], 400);

        let proj_inv = perspective_inv(42.0f32.to_radians(), 16.0 / 9.0, 0.35, 920.0);
        let cam_world = look_at_world([24.0, 18.0, 42.0], [24.0, 1.0, 24.0]);

        for sy in -4..=4 {
            for sx in -4..=4 {
                let nx = sx as f32 * 0.18;
                let ny = sy as f32 * 0.18;
                let ray = ray_from_ndc(nx, ny, &proj_inv, &cam_world).unwrap();
                let bvh_hit = picker.pick_ray(&ray);

                let mut brute_t = f64::INFINITY;
                let mut brute_id = None;
                for target in picker.buildings.targets.values() {
                    if let Some(t) = intersect_target(&ray, target, brute_t) {
                        brute_t = t;
                        brute_id = Some(target.building_id);
                    }
                }
                assert_eq!(bvh_hit, brute_id, "mismatch at ndc=({nx}, {ny})");
            }
        }
        // Only one BVH build for all 81 queries.
        assert_eq!(picker.stats()[5], 1);
    }

    #[test]
    fn rejects_malformed_inputs_without_panicking() {
        let mut picker = BuildingPicker::default();
        assert!(picker.upsert(1, 1, &[0.0, 1.0], &[0, 1, 2], 3).is_err());
        assert!(picker
            .upsert(1, 1, &[0.0, 0.0, 0.0], &[0, 1, 2], 3)
            .is_err());
        assert!(picker
            .upsert(
                1,
                1,
                &[f32::NAN, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0],
                &[0, 1, 2],
                3
            )
            .is_err());
        assert!(picker.upsert(1, 1, &[0.0; 9], &[0, 1, 2], 1).is_err());
        // Invalid ray inputs return None safely.
        assert_eq!(picker.pick_ndc(f32::NAN, 0.0, &[0.0; 16], &[0.0; 16]), None);
        assert_eq!(picker.pick_ndc(0.0, 0.0, &[0.0; 8], &[0.0; 16]), None);
    }

    #[test]
    fn handles_flat_pads_mixed_sidedness_and_portrait_offcenter_rays() {
        let mut picker = BuildingPicker::default();
        // Flat horizontal pad at y = 0.03 (zero height AABB) + vertical back-facing double-sided fin.
        let verts = vec![
            // Flat pad (CCW from +Y -> front-facing from above)
            -1.0, 0.03, -1.0, -1.0, 0.03, 1.0, 1.0, 0.03, 1.0, 1.0, 0.03, -1.0,
            // Vertical fin at x = 3.0 facing -Z (double-sided)
            2.5, 0.0, 0.0, 3.5, 0.0, 0.0, 3.5, 2.0, 0.0, 2.5, 2.0, 0.0,
        ];
        // First 6 indices = front-facing pad; next 6 indices = double-sided fin.
        let indices = vec![0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6];
        picker.upsert(42, 42, &verts, &indices, 6).unwrap();

        // Straight-down ray (dir.x == 0, dir.z == 0) onto zero-thickness AABB must hit without NaN.
        let vertical = Ray {
            origin: [0.0, 10.0, 0.0],
            dir: [0.0, -1.0, 0.0],
        };
        assert_eq!(picker.pick_ray(&vertical), Some(42));

        // Portrait iPad viewport (820x1180), off-center tap aiming right at the fin at x = 3.0.
        let proj_inv = perspective_inv(42.0f32.to_radians(), 820.0 / 1180.0, 0.35, 920.0);
        let cam_world = look_at_world([0.0, 1.0, 12.0], [0.0, 1.0, 0.0]);
        // At z=0 (dist=12), half_h = 12 * tan(21deg) = 4.60636, half_w = half_h * (820/1180) = 3.201.
        // x = 3.0 -> ndc_x = 3.0 / 3.201 ~= 0.937.
        assert_eq!(picker.pick_ndc(0.937, 0.0, &proj_inv, &cam_world), Some(42));
        // Mirror side at x = -3.0 misses.
        assert_eq!(picker.pick_ndc(-0.937, 0.0, &proj_inv, &cam_world), None);

        // Replacing same key updates triangle count cleanly.
        picker.upsert(42, 42, &verts, &indices[0..6], 6).unwrap();
        assert_eq!(picker.stats()[0], 1);
        assert_eq!(picker.stats()[1], 2);
        // Empty indices removes the target.
        picker.upsert(42, 42, &verts, &[], 0).unwrap();
        assert_eq!(picker.stats()[0], 0);
        assert_eq!(picker.stats()[1], 0);
    }

    fn perspective_f64(fov_rad: f64, aspect: f64, near: f64, far: f64) -> ([f64; 16], [f64; 16]) {
        let f = 1.0 / (0.5 * fov_rad).tan();
        let a = -(far + near) / (far - near);
        let b = -(2.0 * far * near) / (far - near);
        let proj = [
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
            a,
            -1.0,
            0.0,
            0.0,
            b,
            0.0,
        ];
        let proj_inv = [
            aspect / f,
            0.0,
            0.0,
            0.0,
            0.0,
            1.0 / f,
            0.0,
            0.0,
            0.0,
            0.0,
            0.0,
            1.0 / b,
            0.0,
            0.0,
            -1.0,
            a / b,
        ];
        (proj, proj_inv)
    }

    fn look_at_f64(eye: [f64; 3], target: [f64; 3]) -> ([f64; 16], [f64; 16]) {
        let mut z = [eye[0] - target[0], eye[1] - target[1], eye[2] - target[2]];
        let zl = (z[0] * z[0] + z[1] * z[1] + z[2] * z[2]).sqrt();
        z = [z[0] / zl, z[1] / zl, z[2] / zl];
        let up = [0.0f64, 1.0, 0.0];
        let mut x = [
            up[1] * z[2] - up[2] * z[1],
            up[2] * z[0] - up[0] * z[2],
            up[0] * z[1] - up[1] * z[0],
        ];
        let xl = (x[0] * x[0] + x[1] * x[1] + x[2] * x[2]).sqrt();
        x = [x[0] / xl, x[1] / xl, x[2] / xl];
        let y = [
            z[1] * x[2] - z[2] * x[1],
            z[2] * x[0] - z[0] * x[2],
            z[0] * x[1] - z[1] * x[0],
        ];
        let world = [
            x[0], x[1], x[2], 0.0, y[0], y[1], y[2], 0.0, z[0], z[1], z[2], 0.0, eye[0], eye[1],
            eye[2], 1.0,
        ];
        let tx = -(x[0] * eye[0] + x[1] * eye[1] + x[2] * eye[2]);
        let ty = -(y[0] * eye[0] + y[1] * eye[1] + y[2] * eye[2]);
        let tz = -(z[0] * eye[0] + z[1] * eye[1] + z[2] * eye[2]);
        let world_inv = [
            x[0], y[0], z[0], 0.0, x[1], y[1], z[1], 0.0, x[2], y[2], z[2], 0.0, tx, ty, tz, 1.0,
        ];
        (world, world_inv)
    }

    #[test]
    fn picks_horizontal_planes_and_projects_world_points_with_round_trip_parity() {
        let fov = 42.0f64.to_radians();
        let aspect = 1180.0 / 820.0;
        let (proj, proj_inv) = perspective_f64(fov, aspect, 0.35, 920.0);
        let eye = [30.4, 11.2, 34.8];
        let target = [24.0, 0.92, 24.0];
        let (cam_world, cam_world_inv) = look_at_f64(eye, target);

        // Project points on both LAND_ELEVATION (0.52) and marker plane (0.60) and unproject back.
        for &(wx, wy, wz) in &[
            (24.0, 0.52, 24.0),
            (21.25, 0.52, 26.75),
            (25.5, 0.6, 22.25),
            (18.0, 0.6, 19.5),
        ] {
            let projected =
                project_world_point_f64(wx, wy, wz, &proj, &proj_inv, &cam_world, &cam_world_inv)
                    .expect("projection succeeds");
            let [ndc_x, ndc_y, _ndc_z, view_h] = projected;
            let dist =
                ((wx - eye[0]).powi(2) + (wy - eye[1]).powi(2) + (wz - eye[2]).powi(2)).sqrt();
            let expected_view_h = 2.0 * (0.5 * fov).tan() * dist;
            assert!(
                (view_h - expected_view_h).abs() < 1e-11,
                "view height mismatch: {view_h} vs {expected_view_h}"
            );

            let hit = pick_horizontal_plane(ndc_x, ndc_y, &proj_inv, &cam_world, wy)
                .expect("plane hit succeeds");
            assert!(
                (hit[0] - wx).abs() < 1e-10,
                "x mismatch: {} vs {wx}",
                hit[0]
            );
            assert!(
                (hit[1] - wz).abs() < 1e-10,
                "z mismatch: {} vs {wz}",
                hit[1]
            );
        }

        // Camera looking upward above plane must miss (t < 0).
        let (up_world, _) = look_at_f64([0.0, 4.0, 0.0], [0.0, 10.0, -5.0]);
        assert_eq!(
            pick_horizontal_plane(0.0, 0.0, &proj_inv, &up_world, 0.52),
            None
        );

        // Horizontal ray parallel to plane: misses when above, returns origin when coplanar.
        let (flat_above, _) = look_at_f64([2.0, 1.0, 5.0], [2.0, 1.0, 0.0]);
        assert_eq!(
            pick_horizontal_plane(0.0, 0.0, &proj_inv, &flat_above, 0.52),
            None
        );
        let coplanar = pick_horizontal_plane(0.0, 0.0, &proj_inv, &flat_above, 1.0)
            .expect("coplanar origin hits");
        assert!((coplanar[0] - 2.0).abs() < 1e-12);
        assert!((coplanar[1] - 5.0).abs() < 1e-12);

        // Malformed inputs return None cleanly.
        assert_eq!(
            pick_horizontal_plane(f64::NAN, 0.0, &proj_inv, &cam_world, 0.52),
            None
        );
        assert_eq!(
            pick_horizontal_plane(0.0, 0.0, &proj_inv, &cam_world, f64::INFINITY),
            None
        );
        assert_eq!(
            project_world_point_f64(
                f64::NAN,
                0.6,
                0.0,
                &proj,
                &proj_inv,
                &cam_world,
                &cam_world_inv
            ),
            None
        );
        assert_eq!(
            project_world_point_f64(
                0.0,
                0.6,
                0.0,
                &[0.0; 8],
                &proj_inv,
                &cam_world,
                &cam_world_inv
            ),
            None
        );
    }

    #[test]
    fn picks_landmarks_and_trader_independently_of_buildings() {
        let mut picker = BuildingPicker::default();
        let proj_inv = perspective_inv(45.0f32.to_radians(), 16.0 / 9.0, 0.35, 920.0);
        let cam_world = look_at_world([0.0, 2.0, 10.0], [0.0, 1.0, 0.0]);

        // Place a building and verify landmarks/trader do not pollute building stats.
        let (pb, ib) = box_mesh(5.0, 1.0, 0.0, 0.5, 1.0, 0.5);
        picker.upsert(100, 100, &pb, &ib, ib.len() as u32).unwrap();
        assert_eq!(picker.stats()[0], 1);

        // Two overlapping landmarks along the ray: closer one (id 2) wins.
        let (pl1, il1) = box_mesh(0.0, 1.0, -3.0, 0.8, 1.2, 0.8);
        let (pl2, il2) = box_mesh(0.0, 1.0, 0.5, 0.8, 1.2, 0.8);
        picker
            .upsert_landmark(1, 1, &pl1, &il1, il1.len() as u32)
            .unwrap();
        picker
            .upsert_landmark(2, 2, &pl2, &il2, il2.len() as u32)
            .unwrap();
        assert_eq!(
            picker.stats()[0],
            1,
            "landmarks do not alter building count"
        );
        assert_eq!(
            picker.pick_landmark_ndc(0.0, 0.0, &proj_inv, &cam_world),
            Some(2)
        );
        picker.remove_landmark(2);
        assert_eq!(
            picker.pick_landmark_ndc(0.0, 0.0, &proj_inv, &cam_world),
            Some(1)
        );
        picker.clear_landmarks();
        assert_eq!(
            picker.pick_landmark_ndc(0.0, 0.0, &proj_inv, &cam_world),
            None
        );

        // Trader ship hit, repositioned miss, and clear.
        let (pt, it) = box_mesh(0.0, 1.0, 0.0, 1.0, 1.0, 0.5);
        picker.set_trader(&pt, &it, it.len() as u32).unwrap();
        assert!(picker.pick_trader_ndc(0.0, 0.0, &proj_inv, &cam_world));
        let (pt_far, it_far) = box_mesh(8.0, 1.0, 0.0, 1.0, 1.0, 0.5);
        picker
            .set_trader(&pt_far, &it_far, it_far.len() as u32)
            .unwrap();
        assert!(!picker.pick_trader_ndc(0.0, 0.0, &proj_inv, &cam_world));

        // Full picker clear drops buildings, landmarks, and trader together.
        picker
            .upsert_landmark(1, 1, &pl1, &il1, il1.len() as u32)
            .unwrap();
        picker.set_trader(&pt, &it, it.len() as u32).unwrap();
        picker.clear();
        assert_eq!(picker.stats()[0], 0);
        assert_eq!(
            picker.pick_landmark_ndc(0.0, 0.0, &proj_inv, &cam_world),
            None
        );
        assert!(!picker.pick_trader_ndc(0.0, 0.0, &proj_inv, &cam_world));
    }
}

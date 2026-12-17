//! Ray, BVH, plane, projection, and triangle math for CPU-side 3D picking.
use super::super::culling::Aabb;

pub(super) const LEAF_MAX: usize = 4;
const TRI_EPS: f64 = 1e-12;
const DIR_EPS: f64 = 1e-12;

#[derive(Clone, Copy, Debug)]
pub(super) struct Ray {
    pub(super) origin: [f64; 3],
    pub(super) dir: [f64; 3],
}

pub(super) struct PickTarget {
    pub(super) building_id: u32,
    pub(super) bounds: Aabb,
    pub(super) positions: Vec<[f32; 3]>,
    pub(super) indices: Vec<u32>,
    pub(super) front_index_count: usize,
}

#[derive(Clone, Copy, Debug)]
pub(super) struct BvhNode {
    pub(super) bounds: Aabb,
    /// For leaves (`count > 0`): start offset in `bvh_order`.
    /// For internal nodes (`count == 0`): left child index in `bvh_nodes`.
    pub(super) left_or_start: u32,
    /// For leaves (`count > 0`): number of targets in `bvh_order`.
    /// For internal nodes (`count == 0`): right child index in `bvh_nodes`.
    pub(super) right: u32,
    pub(super) count: u32,
}

pub(super) fn build_bvh_node(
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
pub(super) fn ray_from_ndc(ndc_x: f32, ndc_y: f32, proj_inv: &[f32], cam_world: &[f32]) -> Option<Ray> {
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

pub(super) fn ray_from_ndc_f64(ndc_x: f64, ndc_y: f64, proj_inv: &[f64], cam_world: &[f64]) -> Option<Ray> {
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
pub(super) fn pick_horizontal_plane(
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
pub(super) fn project_world_point_f64(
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

pub(super) fn ray_aabb_near(ray: &Ray, bounds: Aabb, max_t: f64) -> Option<f64> {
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

pub(super) fn intersect_target(ray: &Ray, target: &PickTarget, mut best_t: f64) -> Option<f64> {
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
pub(super) fn intersects_sphere(ray: &Ray, sphere: &[f32]) -> bool {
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


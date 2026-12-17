//! CPU-side 3D picking and screen projection backed by lazily rebuilt BVHs.
//!
//! Stores pickable world geometry for buildings (reused from building models,
//! construction sites, and Kontor coastal beacon), council landmarks, and the
//! visiting trader ship partitioned into front-facing (`0..front_index_count`)
//! and double-sided (`front_index_count..`) triangles so raycasts, plane hits,
//! and world-to-screen projections match Three.js without invoking `THREE.Raycaster`.

use super::*;
use culling::Aabb;


mod math;
use math::*;
#[cfg(test)]
mod tests;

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


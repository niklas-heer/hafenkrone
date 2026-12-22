//! Partition static island geometry once per edit. A species shares its mesh
//! and transform buffer across cells. WebGPU shares static buffers, while
//! WebGL packs dense scenery into small local vertex ranges.
use super::*;
use culling::Aabb;

type Cell = (i32, i32);

fn coord(x: f64, size: f64) -> i32 {
    if x.is_finite() {
        (x / size).floor() as i32
    } else {
        0
    }
}

// Preserve first-seen cell order and the original draw order within cells.
fn bucket<T: Default>(keys: &mut BTreeMap<Cell, usize>, groups: &mut Vec<T>, cell: Cell) -> usize {
    *keys.entry(cell).or_insert_with(|| {
        groups.push(T::default());
        groups.len() - 1
    })
}

fn triangles(data: &[f32], indices: &[u32], size: f64) -> Result<Vec<Vec<u32>>, &'static str> {
    if !data.len().is_multiple_of(WORLD_VERTEX_FLOATS) || !indices.len().is_multiple_of(3) {
        return Err("invalid static mesh stride");
    }
    let vertices = data.len() / WORLD_VERTEX_FLOATS;
    let mut keys = BTreeMap::new();
    let mut groups: Vec<Vec<u32>> = Vec::new();
    for tri in indices.chunks_exact(3) {
        let mut x = 0.;
        let mut z = 0.;
        for &idx in tri {
            if idx as usize >= vertices {
                return Err("invalid static mesh index");
            }
            let offset = idx as usize * WORLD_VERTEX_FLOATS;
            x += data[offset] as f64;
            z += data[offset + 2] as f64;
        }
        let cell = if indices.len() > 256 * 3 {
            (coord(x * (1. / 3.), size), coord(z * (1. / 3.), size))
        } else {
            (0, 0)
        };
        let i = bucket(&mut keys, &mut groups, cell);
        groups[i].extend_from_slice(tri);
    }
    Ok(groups)
}

fn bounds(data: &[f32], indices: &[u32], role: u32) -> Option<Aabb> {
    let mut b = Aabb {
        min: [f32::INFINITY; 3],
        max: [f32::NEG_INFINITY; 3],
    };
    for &idx in indices {
        let start = idx as usize * WORLD_VERTEX_FLOATS;
        let p: [f32; 3] = data[start..start + 3].try_into().ok()?;
        if !p.iter().all(|n| n.is_finite()) {
            return None;
        }
        b = b.union(Aabb { min: p, max: p });
    }
    b.is_finite()
        .then(|| b.expand_by(culling::world_role_padding(role)))
}

// The road mesh is ordered by material. Even a small visible section can
// reference vertices spanning almost the entire island. Keep triangle order
// and all 12 words (including packed material flags) intact when remapping.
#[derive(Default)]
struct CellMesh {
    remap: Vec<u32>,
    vertices: Vec<f32>,
    indices: Vec<u32>,
}

impl CellMesh {
    // `triangles` already checked each index against the source stride.
    fn pack(&mut self, data: &[f32], cell: &[u32]) {
        self.remap
            .resize(data.len() / WORLD_VERTEX_FLOATS, u32::MAX);
        self.vertices.clear();
        self.indices.clear();
        for &src in cell {
            let dst = &mut self.remap[src as usize];
            if *dst == u32::MAX {
                *dst = (self.vertices.len() / WORLD_VERTEX_FLOATS) as u32;
                let start = src as usize * WORLD_VERTEX_FLOATS;
                self.vertices
                    .extend_from_slice(&data[start..start + WORLD_VERTEX_FLOATS]);
            }
            self.indices.push(*dst);
        }
        // Clear only the entries touched by this cell. A full reset per
        // cell would make loading a large network quadratic.
        for &src in cell {
            self.remap[src as usize] = u32::MAX;
        }
    }
}

fn trees(data: &[f32]) -> Result<Vec<Vec<f32>>, &'static str> {
    if !data.len().is_multiple_of(INSTANCE_FLOATS) {
        return Err("invalid tree stride");
    }
    let mut keys = BTreeMap::new();
    let mut groups: Vec<Vec<f32>> = Vec::new();
    for instance in data.chunks_exact(INSTANCE_FLOATS) {
        let cell = if data.len() > 16 * INSTANCE_FLOATS {
            (
                coord(instance[12] as f64, 32.),
                coord(instance[14] as f64, 32.),
            )
        } else {
            (0, 0)
        };
        let i = bucket(&mut keys, &mut groups, cell);
        groups[i].extend_from_slice(instance);
    }
    Ok(groups)
}

#[wasm_bindgen]
impl Viewer {
    pub fn upload_world_cells(
        &mut self,
        base: u32,
        data: &[f32],
        indices: &[u32],
        role: u32,
    ) -> Result<Vec<u32>, JsValue> {
        // A 24-tile road cell can span the whole screen at street level.
        // Use tighter bounds for both WebGL passes, including shadow casters.
        let compact = self.backend_name == "webgl" && (role == ROLE_OPAQUE || role == ROLE_ROAD);
        let cells = triangles(data, indices, if compact { 8. } else { 24. })?;
        if cells.is_empty() {
            return Ok(Vec::new());
        }
        base.checked_add(cells.len() as u32)
            .ok_or("too many world cells")?;
        if compact && cells.len() > 1 {
            let mut mesh = CellMesh::default();
            let mut counts = Vec::with_capacity(cells.len());
            for (i, cell) in cells.iter().enumerate() {
                mesh.pack(data, cell);
                self.upload_world(base + i as u32, &mesh.vertices, &mesh.indices, role)?;
                counts.push(cell.len() as u32 / 3);
            }
            return Ok(counts);
        }
        if role == ROLE_TERRAIN {
            let explicit_destroy = self.is_webgpu();
            self.grass.grow(&self.device, data, indices, explicit_destroy);
        }
        let ordered: Vec<_> = cells.iter().flatten().copied().collect();
        let vertices = self.share(self.device.create_buffer_init(&util::BufferInitDescriptor {
            label: Some("island vertices"),
            contents: bytemuck::cast_slice(data),
            usage: BufferUsages::VERTEX,
        }));
        let index = self.share(self.device.create_buffer_init(&util::BufferInitDescriptor {
            label: Some("island indices"),
            contents: bytemuck::cast_slice(&ordered),
            usage: BufferUsages::INDEX,
        }));
        let rich = needs_rich_shader(data);
        let mut first = 0;
        let mut counts = Vec::with_capacity(cells.len());
        for (i, cell) in cells.iter().enumerate() {
            let count = cell.len() as u32;
            self.world_chunks.insert(
                base + i as u32,
                WorldChunk {
                    vertices: vertices.clone(),
                    indices: index.clone(),
                    first,
                    count,
                    overview_count: count,
                    role,
                    rich,
                    bounds: bounds(data, cell, role),
                    lamps: if i == 0 && role == ROLE_OPAQUE {
                        lamps::lamps_in(data, indices)
                    } else {
                        Vec::new()
                    },
                },
            );
            counts.push(count / 3);
            first += count;
        }
        if role == ROLE_OPAQUE {
            self.lamps_dirty = true;
            self.static_shadow_dirty = true;
        }
        Ok(counts)
    }

    pub fn upload_tree_cells(
        &mut self,
        base: u32,
        data: &[f32],
        indices: &[u32],
        poses: &[f32],
    ) -> Result<u32, JsValue> {
        let cells = trees(poses)?;
        if cells.is_empty() || data.is_empty() || indices.is_empty() {
            return Ok(0);
        }
        base.checked_add(cells.len() as u32)
            .ok_or("too many tree cells")?;
        let ordered: Vec<_> = cells.iter().flatten().copied().collect();
        self.upload_instanced(base, data, indices, &ordered)?;
        let shared = self
            .instanced_chunks
            .remove(&base)
            .ok_or("missing tree geometry")?;
        let mut first = 0;
        for (i, cell) in cells.iter().enumerate() {
            let count = (cell.len() / INSTANCE_FLOATS) as u32;
            self.instanced_chunks.insert(
                base + i as u32,
                InstancedChunk {
                    vertices: shared.vertices.clone(),
                    indices: shared.indices.clone(),
                    index_count: shared.index_count,
                    rich: shared.rich,
                    instances: shared.instances.clone(),
                    instance_count: count,
                    pose: None,
                    static_start: Some(first),
                    local_bounds: shared.local_bounds,
                    world_bounds: culling::instanced_chunk_bounds(
                        shared.local_bounds,
                        cell,
                        INSTANCE_FLOATS,
                    ),
                },
            );
            first += count;
        }
        if is_static_shadow_instanced(base) {
            self.static_shadow_dirty = true;
        }
        Ok(cells.len() as u32)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tighter_road_cells_can_drop_distant_geometry_without_losing_crossings() {
        let mut data = vec![0.; 6 * WORLD_VERTEX_FLOATS];
        for (i, x) in [5., 6., 9., 9., 10., 11.].iter().enumerate() {
            data[i * WORLD_VERTEX_FLOATS] = *x;
        }
        let road = [0, 1, 2, 3, 4, 5].repeat(140);
        assert_eq!(triangles(&data, &road, 24.).unwrap().len(), 1);
        let cells = triangles(&data, &road, 8.).unwrap();
        assert_eq!(cells, [[0, 1, 2].repeat(140), [3, 4, 5].repeat(140)]);
        // The first cell's triangle crosses the border at x=8.
        assert!(bounds(&data, &cells[0], ROLE_OPAQUE).unwrap().max[0] >= 9.);
    }

    #[test]
    fn sparse_cells_keep_triangle_order_shared_edges_and_packed_words() {
        let mut data = vec![0.; 10_000 * WORLD_VERTEX_FLOATS];
        for i in [3, 5, 6, 9_999] {
            data[i * WORLD_VERTEX_FLOATS] = i as f32;
            data[i * WORLD_VERTEX_FLOATS + 11] = f32::from_bits(0xffc00001 + i as u32);
        }
        let mut mesh = CellMesh::default();
        for cell in [[9_999, 3, 5, 5, 3, 6], [3, 6, 5, 5, 6, 9_999]] {
            mesh.pack(&data, &cell);
            assert_eq!(mesh.vertices.len(), 4 * WORLD_VERTEX_FLOATS);
            assert_eq!(mesh.indices, [0, 1, 2, 2, 1, 3]);
            let src = bytemuck::cast_slice::<f32, u32>(&data)
                .as_chunks::<WORLD_VERTEX_FLOATS>()
                .0;
            let dst = bytemuck::cast_slice::<f32, u32>(&mesh.vertices)
                .as_chunks::<WORLD_VERTEX_FLOATS>()
                .0;
            for (&local, global) in mesh.indices.iter().zip(cell) {
                assert_eq!(dst[local as usize], src[global as usize]);
            }
            assert_eq!(
                bounds(&data, &cell, ROLE_OPAQUE),
                bounds(&mesh.vertices, &mesh.indices, ROLE_OPAQUE)
            );
        }
    }

    #[test]
    fn keeps_shared_vertices_and_bounds_at_cell_edges() {
        let mut data = vec![0.; 4 * WORLD_VERTEX_FLOATS];
        for (i, x) in [-2., 0., 1., 88.].iter().enumerate() {
            data[i * WORLD_VERTEX_FLOATS] = *x;
            data[i * WORLD_VERTEX_FLOATS + 11] = f32::from_bits(0xffc00001);
        }
        let cells = triangles(&data, &[0, 1, 2, 1, 2, 3].repeat(140), 24.).unwrap();
        assert_eq!(cells, vec![[0, 1, 2].repeat(140), [1, 2, 3].repeat(140)]);
        let b = bounds(&data, &cells[1], ROLE_OPAQUE).unwrap();
        assert!(b.min[0] < 0. && b.max[0] > 88.);
        data[0] = f32::NAN;
        assert!(bounds(&data, &cells[0], ROLE_OPAQUE).is_none());
        assert!(triangles(&data, &[0, 1, 4], 24.).is_err());
    }
    #[test]
    fn trees_retain_tints_and_cell_order() {
        let mut data = vec![0.; 18 * INSTANCE_FLOATS];
        for (i, p) in data.chunks_exact_mut(INSTANCE_FLOATS).enumerate() {
            p[12] = if i % 2 == 0 { 32. } else { -0.1 };
            p[17] = i as f32;
        }
        let cells = trees(&data).unwrap();
        assert_eq!(cells.len(), 2);
        for (i, cell) in cells.iter().enumerate() {
            assert_eq!(cell.len(), 9 * INSTANCE_FLOATS);
            for (j, p) in cell.chunks_exact(INSTANCE_FLOATS).enumerate() {
                assert_eq!(p[17], (j * 2 + i) as f32);
            }
        }
        assert!(trees(&[]).unwrap().is_empty());
        assert!(trees(&[0.]).is_err());
    }
}

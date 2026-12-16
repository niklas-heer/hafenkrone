//! Partition static island geometry once per edit. A species shares its mesh
//! and transform buffer across cells. Roads and terrain share vertices even
//! where two cells meet. Each pass draws just the visible ranges.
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

fn triangles(data: &[f32], indices: &[u32]) -> Result<Vec<Vec<u32>>, &'static str> {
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
            (coord(x * (1. / 3.), 24.), coord(z * (1. / 3.), 24.))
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
        let cells = triangles(data, indices)?;
        if cells.is_empty() {
            return Ok(Vec::new());
        }
        base.checked_add(cells.len() as u32)
            .ok_or("too many world cells")?;
        let ordered: Vec<_> = cells.iter().flatten().copied().collect();
        let vertices = self.device.create_buffer_init(&util::BufferInitDescriptor {
            label: Some("island vertices"),
            contents: bytemuck::cast_slice(data),
            usage: BufferUsages::VERTEX,
        });
        let index = self.device.create_buffer_init(&util::BufferInitDescriptor {
            label: Some("island indices"),
            contents: bytemuck::cast_slice(&ordered),
            usage: BufferUsages::INDEX,
        });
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
                    role,
                    bounds: bounds(data, cell, role),
                },
            );
            counts.push(count / 3);
            first += count;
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
        Ok(cells.len() as u32)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn keeps_shared_vertices_and_bounds_at_cell_edges() {
        let mut data = vec![0.; 4 * WORLD_VERTEX_FLOATS];
        for (i, x) in [-2., 0., 1., 88.].iter().enumerate() {
            data[i * WORLD_VERTEX_FLOATS] = *x;
            data[i * WORLD_VERTEX_FLOATS + 11] = f32::from_bits(0xffc00001);
        }
        let cells = triangles(&data, &[0, 1, 2, 1, 2, 3].repeat(140)).unwrap();
        assert_eq!(cells, vec![[0, 1, 2].repeat(140), [1, 2, 3].repeat(140)]);
        let b = bounds(&data, &cells[1], ROLE_OPAQUE).unwrap();
        assert!(b.min[0] < 0. && b.max[0] > 88.);
        data[0] = f32::NAN;
        assert!(bounds(&data, &cells[0], ROLE_OPAQUE).is_none());
        assert!(triangles(&data, &[0, 1, 4]).is_err());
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

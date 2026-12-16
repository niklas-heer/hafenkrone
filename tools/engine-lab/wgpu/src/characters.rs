//! Bulk instance updates for close-up articulated resident and handcart meshes.
//!
//! Near walkers and carts reuse the game's sculpted Three.js part geometries in
//! `Viewer::instanced_chunks` at keys `>= CHARACTER_KEY_BASE`, sharing the main
//! textured/shadowed instanced pipeline, directional shadow pass, and harbour
//! reflection pass without interfering with `motion.mjs` (`0x4000_0000..`).

use super::*;

pub const CHARACTER_KEY_BASE: u32 = 0x5000_0000;

fn validate_character_ranges(ranges: &[u32], pose_count: usize) -> Result<usize, &'static str> {
    if !ranges.len().is_multiple_of(2) {
        return Err("invalid character range length");
    }
    let mut start = 0usize;
    for pair in ranges.chunks_exact(2) {
        let key = pair[0];
        let count = pair[1] as usize;
        if key < CHARACTER_KEY_BASE {
            return Err("invalid character batch key");
        }
        start = start
            .checked_add(count)
            .ok_or("character batch count overflow")?;
        if start > pose_count {
            return Err("character batch out of bounds");
        }
    }
    Ok(start)
}

#[wasm_bindgen]
impl Viewer {
    /// Updates multiple near-character instanced part batches in one JS->Wasm call.
    ///
    /// `ranges` contains `[key, count]` pairs (each `key >= 0x5000_0000`), and `poses`
    /// contains concatenated 20-float (`mat4` + linear RGBA tint/sway) instance payloads.
    /// Passing `count == 0` hides a batch without freeing its uploaded mesh buffers.
    pub fn update_character_batches(
        &mut self,
        ranges: &[u32],
        poses: &[f32],
    ) -> Result<(), JsValue> {
        if !poses.len().is_multiple_of(INSTANCE_FLOATS) {
            return Err("invalid character pose stride".into());
        }
        validate_character_ranges(ranges, poses.len() / INSTANCE_FLOATS)?;
        for pair in ranges.chunks_exact(2) {
            if !self.instanced_chunks.contains_key(&pair[0]) {
                return Err("unknown character mesh".into());
            }
        }
        let mut start = 0usize;
        for pair in ranges.chunks_exact(2) {
            let key = pair[0];
            let count = pair[1];
            let chunk = self
                .instanced_chunks
                .get_mut(&key)
                .ok_or("unknown character mesh")?;
            chunk.motion_start = None;
            chunk.instance_count = count;
            if count == 0 {
                chunk.world_bounds = None;
                continue;
            }
            let count_usize = count as usize;
            let slice = &poses[start * INSTANCE_FLOATS..(start + count_usize) * INSTANCE_FLOATS];
            let bytes = bytemuck::cast_slice(slice);
            if bytes.len() as u64 > chunk.instances.size() {
                chunk.instances = self.device.create_buffer(&BufferDescriptor {
                    label: Some("char_inst"),
                    size: (bytes.len() as u64).max(256).next_power_of_two(),
                    usage: BufferUsages::VERTEX | BufferUsages::COPY_DST,
                    mapped_at_creation: false,
                });
            }
            self.queue.write_buffer(&chunk.instances, 0, bytes);
            chunk.world_bounds =
                culling::instanced_chunk_bounds(chunk.local_bounds, slice, INSTANCE_FLOATS);
            start += count_usize;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_valid_and_empty_character_ranges() {
        assert_eq!(validate_character_ranges(&[], 0), Ok(0));
        assert_eq!(
            validate_character_ranges(
                &[
                    CHARACTER_KEY_BASE,
                    3,
                    CHARACTER_KEY_BASE + 1,
                    0,
                    CHARACTER_KEY_BASE + 2,
                    2
                ],
                5
            ),
            Ok(5)
        );
    }

    #[test]
    fn rejects_invalid_keys_odd_ranges_and_overflows() {
        assert!(validate_character_ranges(&[CHARACTER_KEY_BASE], 0).is_err());
        assert!(validate_character_ranges(&[0x4000_0000, 1], 1).is_err());
        assert!(validate_character_ranges(&[CHARACTER_KEY_BASE, 4], 3).is_err());
        assert!(validate_character_ranges(
            &[CHARACTER_KEY_BASE, u32::MAX, CHARACTER_KEY_BASE + 1, 1],
            10
        )
        .is_err());
    }
}

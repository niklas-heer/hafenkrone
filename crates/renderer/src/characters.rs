//! Bulk instance updates for close-up articulated resident and handcart meshes.
//!
//! Near walkers and carts reuse the game's sculpted Three.js part geometries in
//! `Viewer::instanced_chunks` at keys `>= CHARACTER_KEY_BASE`, sharing the main
//! textured/shadowed instanced pipeline, directional shadow pass, and harbour
//! reflection pass without interfering with `motion.mjs` (`0x4000_0000..`).

use super::*;

const CHARACTER_KEY_BASE: u32 = 0x5000_0000;

#[derive(Clone, Copy)]
pub(super) enum PoseStream {
    Buildings,
    Characters,
}

impl PoseStream {
    pub(super) fn validate_ranges(
        self,
        ranges: &[u32],
        pose_count: usize,
    ) -> Result<usize, &'static str> {
        let keys = match self {
            Self::Buildings => 0x4000_0000..=CHARACTER_KEY_BASE - 1,
            Self::Characters => CHARACTER_KEY_BASE..=u32::MAX,
        };
        if !ranges.len().is_multiple_of(2) {
            return Err("invalid pose range length");
        }
        let mut start = 0usize;
        for pair in ranges.chunks_exact(2) {
            let key = pair[0];
            let count = pair[1] as usize;
            if !keys.contains(&key) {
                return Err("invalid pose batch key");
            }
            start = start
                .checked_add(count)
                .ok_or("pose batch count overflow")?;
            if start > pose_count {
                return Err("pose batch out of bounds");
            }
        }
        if start != pose_count {
            return Err("unassigned poses");
        }
        Ok(start)
    }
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
            return Err("invalid pose stride".into());
        }
        self.upload_poses(PoseStream::Characters, ranges, poses)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn validate_character_ranges(ranges: &[u32], count: usize) -> Result<usize, &'static str> {
        PoseStream::Characters.validate_ranges(ranges, count)
    }

    #[test]
    fn streams_cannot_overwrite_each_other_or_leave_poses_unassigned() {
        let buildings = PoseStream::Buildings;
        let actors = PoseStream::Characters;
        assert_eq!(
            buildings.validate_ranges(&[CHARACTER_KEY_BASE - 1, 2], 2),
            Ok(2)
        );
        assert!(buildings
            .validate_ranges(&[CHARACTER_KEY_BASE, 2], 2)
            .is_err());
        assert!(actors
            .validate_ranges(&[CHARACTER_KEY_BASE - 1, 2], 2)
            .is_err());
        assert!(actors.validate_ranges(&[CHARACTER_KEY_BASE, 1], 2).is_err());
    }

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

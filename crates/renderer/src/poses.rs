//! Part matrices for close-up articulated residents, one batch per frame.
//!
//! JavaScript still solves gait and gestures with the game's `computeResidentPose`.
//! This module turns those joint values into world matrices. `characters.mjs` packs the
//! rows and reads the parts. `composeWalkers` in `characters.test.mjs` is the Three.js
//! reference: keep the row layout, the part order and the prop offsets in step.

mod carts;

use super::*;

const INPUT_FLOATS: usize = 19;
const PARTS: usize = 8;

/// An affine column-major matrix. Its bottom row is always `0 0 0 1`.
/// `f64` matches the JavaScript reference before the final rounding to `f32`.
#[derive(Clone, Copy)]
struct Affine([[f64; 3]; 4]);

/// Rotations around x, y and z in Three's two orders used here.
#[derive(Clone, Copy)]
enum Euler {
    /// Three's default, used by the handcart rig.
    Xyz([f64; 3]),
    /// Used by the resident rig.
    Yxz([f64; 3]),
}

impl Affine {
    /// Same as Three's `Matrix4.compose` after `Quaternion.setFromEuler`.
    fn new(at: [f64; 3], rotation: Euler, scale: [f64; 3]) -> Self {
        let ([rx, ry, rz], order) = match rotation {
            Euler::Xyz(angles) => (angles, -1.0),
            Euler::Yxz(angles) => (angles, 1.0),
        };
        let (s1, c1) = (rx / 2.0).sin_cos();
        let (s2, c2) = (ry / 2.0).sin_cos();
        let (s3, c3) = (rz / 2.0).sin_cos();
        let x = s1 * c2 * c3 + c1 * s2 * s3;
        let y = c1 * s2 * c3 - s1 * c2 * s3;
        let z = c1 * c2 * s3 - order * (s1 * s2 * c3);
        let w = c1 * c2 * c3 + order * (s1 * s2 * s3);
        let (x2, y2, z2) = (x + x, y + y, z + z);
        let (xx, xy, xz) = (x * x2, x * y2, x * z2);
        let (yy, yz, zz) = (y * y2, y * z2, z * z2);
        let (wx, wy, wz) = (w * x2, w * y2, w * z2);
        let [sx, sy, sz] = scale;
        Self([
            [(1.0 - (yy + zz)) * sx, (xy + wz) * sx, (xz - wy) * sx],
            [(xy - wz) * sy, (1.0 - (xx + zz)) * sy, (yz + wx) * sy],
            [(xz + wy) * sz, (yz - wx) * sz, (1.0 - (xx + yy)) * sz],
            at,
        ])
    }

    /// `self * Affine::new(at, rotation, [1, 1, 1])`
    fn child(&self, at: [f64; 3], rotation: Euler) -> Self {
        let a = &self.0;
        let mut out = Self::new(at, rotation, [1.0; 3]).0;
        for (i, column) in out.iter_mut().enumerate() {
            let [x, y, z] = *column;
            for (row, value) in column.iter_mut().enumerate() {
                *value = a[0][row] * x + a[1][row] * y + a[2][row] * z;
                if i == 3 {
                    *value += a[3][row];
                }
            }
        }
        Self(out)
    }

    fn write(&self, out: &mut Vec<f32>) {
        for (i, [x, y, z]) in self.0.iter().enumerate() {
            let w = if i == 3 { 1.0 } else { 0.0 };
            out.extend([*x as f32, *y as f32, *z as f32, w]);
        }
    }
}

fn compose(inputs: &[f64], rig: &[f64]) -> Result<Vec<f32>, &'static str> {
    if !inputs.len().is_multiple_of(INPUT_FLOATS) {
        return Err("invalid walker pose stride");
    }
    let &[hip, hip_half_width, shoulder_x, shoulder_y, neck_y, neck_z, collar_y, hand_y, hand_z] =
        rig
    else {
        return Err("invalid walker rig");
    };
    let mut out = Vec::with_capacity(inputs.len() / INPUT_FLOATS * PARTS * 16);
    for row in inputs.chunks_exact(INPUT_FLOATS) {
        let &[x, y, z, yaw, width, height, bob, torso_pitch, torso_roll, torso_yaw, left_leg, right_leg, left_arm_x, left_arm_z, right_arm_x, right_arm_z, head_yaw, head_pitch, prop] =
            row
        else {
            unreachable!("chunks_exact yields full rows");
        };
        let root = Affine::new(
            [x, y, z],
            Euler::Yxz([0.0, yaw, 0.0]),
            [width, height, width],
        );
        let hip_y = hip + bob;
        let torso = root.child(
            [0.0, hip_y, 0.0],
            Euler::Yxz([torso_pitch, torso_yaw, torso_roll]),
        );
        let right_arm = torso.child(
            [shoulder_x, shoulder_y, 0.0],
            Euler::Yxz([right_arm_x, 0.0, right_arm_z]),
        );

        root.child(
            [-hip_half_width, hip_y, 0.0],
            Euler::Yxz([left_leg, 0.0, 0.0]),
        )
        .write(&mut out);
        root.child(
            [hip_half_width, hip_y, 0.0],
            Euler::Yxz([right_leg, 0.0, 0.0]),
        )
        .write(&mut out);
        torso.write(&mut out);
        torso
            .child([0.0, collar_y, 0.0], Euler::Yxz([0.0; 3]))
            .write(&mut out);
        torso
            .child(
                [-shoulder_x, shoulder_y, 0.0],
                Euler::Yxz([left_arm_x, 0.0, left_arm_z]),
            )
            .write(&mut out);
        right_arm.write(&mut out);
        torso
            .child(
                [0.0, neck_y, neck_z],
                Euler::Yxz([head_pitch, head_yaw, 0.0]),
            )
            .write(&mut out);

        match prop as u32 {
            // Basket: hangs from the hand and stays nearly level.
            1 => {
                let tilt = -right_arm_x * 0.82;
                let (sin, cos) = tilt.sin_cos();
                right_arm
                    .child(
                        [0.022, hand_y - 0.056 * cos, hand_z - 0.056 * sin],
                        Euler::Yxz([tilt, 0.0, 0.14]),
                    )
                    .write(&mut out);
            }
            // Sack: rests on the shoulder.
            2 => torso
                .child([0.128, 0.165, 0.038], Euler::Yxz([0.14, 0.18, -0.22]))
                .write(&mut out),
            // Satchel
            3 => right_arm
                .child(
                    [0.032, hand_y + 0.008, hand_z],
                    Euler::Yxz([-right_arm_x * 0.5, 0.0, 0.0]),
                )
                .write(&mut out),
            // Lantern
            4 => right_arm
                .child(
                    [0.0, hand_y, hand_z + 0.014],
                    Euler::Yxz([-right_arm_x * 0.85, 0.0, 0.0]),
                )
                .write(&mut out),
            _ => out.extend([0.0; 16]),
        }
    }
    Ok(out)
}

/// The same batch without a `Viewer`, so Node can check the real Wasm without a GPU.
#[wasm_bindgen]
pub fn pose_walkers(inputs: &[f64], rig: &[f64]) -> Result<Vec<f32>, JsValue> {
    Ok(compose(inputs, rig)?)
}

#[wasm_bindgen]
impl Viewer {
    /// Composes every near walker's part matrices in one call.
    ///
    /// `inputs` holds 19 values per walker: position, yaw, width, height, bob, torso
    /// pitch/roll/yaw, left/right leg, left arm x/z, right arm x/z, head yaw/pitch and
    /// the prop (0 none, 1 basket, 2 sack, 3 satchel, 4 lantern). `rig` holds the nine
    /// joint offsets. Returns eight column-major `mat4` per walker: legs, torso,
    /// collar, arms, head, prop. The prop matrix is zero when nothing is carried.
    pub fn pose_walkers(&self, inputs: &[f64], rig: &[f64]) -> Result<Vec<f32>, JsValue> {
        Ok(compose(inputs, rig)?)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const RIG: [f64; 9] = [
        0.195, 0.052, 0.124, 0.212, 0.268, 0.004, 0.242, -0.194, 0.022,
    ];

    fn walker(prop: f64) -> [f64; INPUT_FLOATS] {
        [
            12.5, 0.75, -40.25, 2.3, 0.9, 1.1, 0.01, 0.12, -0.05, 0.2, 0.4, -0.4, -0.52, 0.18,
            -0.44, -0.22, 0.3, -0.1, prop,
        ]
    }

    // Position and basis columns printed by `composeWalkers` in `characters.test.mjs`.
    #[expect(clippy::excessive_precision, reason = "verbatim Three.js reference output")]
    #[rustfmt::skip]
    const THREE: [(usize, usize, [f32; 12]); 11] = [
        (1, 0, [-0.59964842, 0.0, -0.67113471, 0.26135215, 1.01316714, -0.2335141, 0.61815596, -0.42836016, -0.55231279, 12.53118134, 0.97549999, -40.21509933]),
        (1, 1, [-0.59964842, 0.0, -0.67113471, -0.26135215, 1.01316714, 0.2335141, 0.61815596, 0.42836016, -0.55231279, 12.46881866, 0.97549999, -40.28490067]),
        (1, 2, [-0.72335082, -0.05458172, -0.53363776, 0.02836295, 1.09072471, -0.11312816, 0.53475147, -0.13168342, -0.71584409, 12.5, 0.97549999, -40.25]),
        (1, 3, [-0.72335082, -0.05458172, -0.53363776, 0.02836295, 1.09072471, -0.11312816, 0.53475147, -0.13168342, -0.71584409, 12.50686359, 1.23945534, -40.27737808]),
        (1, 4, [-0.75482702, 0.12747493, -0.47891358, -0.10769711, 1.00540447, 0.34889039, 0.47816059, 0.42768201, -0.67743433, 12.59570885, 1.21350181, -40.20781326]),
        (1, 5, [-0.66180974, -0.28086311, -0.5649789, -0.35509554, 1.00587571, 0.08121572, 0.49589819, 0.34544188, -0.69584686, 12.41631699, 1.19996548, -40.34015274]),
        (1, 6, [-0.84907329, -0.0132288, -0.29825726, -0.00143953, 1.0994451, -0.02854591, 0.29845011, -0.03233215, -0.84866232, 12.50973988, 1.26728749, -40.28318024]),
        (1, 7, [-0.67726648, -0.12977231, -0.58312649, -0.06328048, 1.09185243, -0.0891643, 0.5893265, -0.03189657, -0.67971557, 12.4903574, 0.94671494, -40.37414551]),
        (2, 7, [-0.80614692, -0.26085529, -0.3384909, -0.09477983, 1.02847326, -0.30484638, 0.3887724, -0.2901676, -0.77620399, 12.43241182, 1.14347920, -40.36417224]),
        (3, 7, [-0.66180974, -0.28086311, -0.5649789, -0.23831715, 1.05701709, -0.07259618, 0.56143814, 0.11760399, -0.69679886, 12.4720974, 1.01148474, -40.38864899]),
        (4, 7, [-0.66180974, -0.28086311, -0.5649789, -0.14937663, 1.06254733, -0.17862041, 0.59134972, -0.04592579, -0.67741686, 12.50305843, 1.01726151, -40.38096237]),
    ];

    #[test]
    fn every_part_and_prop_matches_three() {
        let inputs: Vec<f64> = (0..5).flat_map(|prop| walker(prop as f64)).collect();
        let out = compose(&inputs, &RIG).unwrap();
        assert_eq!(out.len(), 5 * PARTS * 16);
        for (row, part, expected) in THREE {
            let start = (row * PARTS + part) * 16;
            for (column, want) in expected.chunks_exact(3).enumerate() {
                let got = &out[start + column * 4..][..4];
                for axis in 0..3 {
                    assert!(
                        (got[axis] - want[axis]).abs() < 1e-5,
                        "walker {row} part {part} column {column}: {got:?} != {want:?}"
                    );
                }
                assert_eq!(got[3], if column == 3 { 1.0 } else { 0.0 });
            }
        }
    }

    #[test]
    fn a_free_hand_leaves_a_zero_prop_matrix() {
        for prop in [0.0, 9.0, -1.0, f64::NAN] {
            let out = compose(&walker(prop), &RIG).unwrap();
            assert_eq!(out.len(), PARTS * 16);
            assert!(out[7 * 16..].iter().all(|v| *v == 0.0));
        }
    }

    #[test]
    fn rejects_partial_rows_and_wrong_rigs() {
        assert_eq!(compose(&[], &RIG), Ok(Vec::new()));
        assert!(compose(&walker(0.0)[1..], &RIG).is_err());
        assert!(compose(&walker(0.0), &RIG[1..]).is_err());
    }
}

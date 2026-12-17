//! Part matrices for close-up handcarts and the carrier pushing each one.
//!
//! The gait and the resting stance are the game's `animateCarrierPush`. The joint
//! offsets come from its sculpted rig through `packCartRig` in `characters.mjs`.
//! `characters.test.mjs` compares every part with the game's own Three.js rig.

use super::*;

const INPUT_FLOATS: usize = 8;
const PARTS: usize = 10;

/// Joint rotations for one carrier. `lift` raises the torso above the hips.
struct Push {
    hip_y: f64,
    lift: f64,
    left_leg: [f64; 3],
    right_leg: [f64; 3],
    torso: [f64; 3],
    head: [f64; 3],
    left_arm: [f64; 3],
    right_arm: [f64; 3],
}

impl Push {
    fn walking(time: f64, hip: f64) -> Self {
        let (sin, cos) = (time * 8.2).sin_cos();
        let leg = sin * 0.48;
        let effort = sin * 0.035;
        Self {
            // The hips sink as the legs part, so the planted boot stays on the ground.
            hip_y: hip - hip * (1.0 - leg.cos()) * 0.85,
            lift: cos.abs() * 0.007,
            left_leg: [leg, 0.0, 0.0],
            right_leg: [-leg, 0.0, 0.0],
            torso: [0.18 + sin.abs() * 0.025, -sin * 0.045, cos * 0.028],
            head: [-0.12, (time * 0.9).sin() * 0.14, -cos * 0.02],
            left_arm: [-0.58 - effort, 0.05, -0.12],
            right_arm: [-0.58 + effort, -0.05, 0.12],
        }
    }

    fn resting(time: f64, hip: f64) -> Self {
        let sway = (time * 0.75).sin();
        Self {
            hip_y: hip,
            lift: (time * 1.85).sin() * 0.003,
            left_leg: [0.03, -0.06, 0.0],
            right_leg: [-0.04, 0.08, 0.0],
            torso: [0.08, 0.0, sway * 0.024],
            head: [
                (time * 0.9).sin() * 0.05,
                (time * 0.62).sin() * 0.32,
                0.03 * sway,
            ],
            left_arm: [-0.56, 0.06, -0.12],
            right_arm: [-0.56, -0.06, 0.12],
        }
    }
}

fn compose(inputs: &[f64], rig: &[f64]) -> Result<Vec<f32>, &'static str> {
    if !inputs.len().is_multiple_of(INPUT_FLOATS) {
        return Err("invalid cart pose stride");
    }
    let &[wheel_x, wheel_y, wheel_z, cargo_y, cargo_z, carrier_z, hip_half_width, hip, neck_y, shoulder_x, shoulder_y] =
        rig
    else {
        return Err("invalid cart rig");
    };
    let mut out = Vec::with_capacity(inputs.len() / INPUT_FLOATS * PARTS * 16);
    for row in inputs.chunks_exact(INPUT_FLOATS) {
        let &[x, y, z, yaw, scale, time, moving, carrier_lift] = row else {
            unreachable!("chunks_exact yields full rows");
        };
        let pose = if moving != 0.0 {
            Push::walking(time, hip)
        } else {
            Push::resting(time, hip)
        };
        // A stopped cart sends its frozen time, so its wheels keep their angle.
        let roll = [time * 7.2, 0.0, 0.0];
        let cart = Affine::new([x, y, z], Euler::Xyz([0.0, yaw, 0.0]), [scale; 3]);
        // Carrier stands behind the axle and can occupy a different surface (e.g. footway curb transition).
        let carrier = cart.child(
            [0.0, carrier_lift / scale.max(1e-4), carrier_z],
            Euler::Xyz([0.0; 3]),
        );
        let torso = carrier.child([0.0, pose.hip_y + pose.lift, 0.0], Euler::Xyz(pose.torso));
        for part in [
            cart,
            cart.child([-wheel_x, wheel_y, wheel_z], Euler::Xyz(roll)),
            cart.child([wheel_x, wheel_y, wheel_z], Euler::Xyz(roll)),
            cart.child([0.0, cargo_y, cargo_z], Euler::Xyz([0.0; 3])),
            carrier.child(
                [-hip_half_width, pose.hip_y, 0.0],
                Euler::Xyz(pose.left_leg),
            ),
            carrier.child(
                [hip_half_width, pose.hip_y, 0.0],
                Euler::Xyz(pose.right_leg),
            ),
            torso,
            torso.child([0.0, neck_y, 0.0], Euler::Xyz(pose.head)),
            torso.child([-shoulder_x, shoulder_y, 0.0], Euler::Xyz(pose.left_arm)),
            torso.child([shoulder_x, shoulder_y, 0.0], Euler::Xyz(pose.right_arm)),
        ] {
            part.write(&mut out);
        }
    }
    Ok(out)
}

/// The same batch without a `Viewer`, so Node can check the real Wasm without a GPU.
#[wasm_bindgen]
pub fn pose_carts(inputs: &[f64], rig: &[f64]) -> Result<Vec<f32>, JsValue> {
    Ok(compose(inputs, rig)?)
}

#[wasm_bindgen]
impl Viewer {
    /// Poses every near handcart and its carrier in one call.
    ///
    /// `inputs` holds eight values per cart: position, yaw, scale, animation time in
    /// seconds, whether it moves (0 or 1), and carrier vertical lift relative to the axle. `rig` holds eleven joint offsets: wheel
    /// x/y/z, cargo y/z, carrier z, hip half width, hip, neck, shoulder x/y. Returns
    /// ten column-major `mat4` per cart: cart body, left/right wheel, cargo, left/right
    /// leg, torso, head, left/right arm.
    pub fn pose_carts(&self, inputs: &[f64], rig: &[f64]) -> Result<Vec<f32>, JsValue> {
        Ok(compose(inputs, rig)?)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const RIG: [f64; 11] = [
        0.22, 0.15, 0.14, 0.24, 0.14, -0.44, 0.044, 0.265, 0.238, 0.104, 0.194,
    ];
    const MOVING: [f64; INPUT_FLOATS] = [12.5, 0.75, -40.25, 2.3, 0.78, 3.7, 1.0, 0.0];
    const RESTING: [f64; INPUT_FLOATS] = [12.5, 0.75, -40.25, 2.3, 0.78, 3.7, 0.0, 0.0];

    // Position and basis columns read from the game's Three.js cart rig.
    #[expect(clippy::excessive_precision, reason = "verbatim Three.js reference output")]
    #[rustfmt::skip]
    const THREE: [(usize, usize, [f32; 12]); 20] = [
        (0, 0, [-0.5196953, 0.0, -0.58165007, 0.0, 0.78, 0.0, 0.58165007, 0.0, -0.5196953, 12.5, 0.75, -40.25]),
        (0, 1, [-0.5196953, 0.0, -0.58165007, 0.58047639, 0.04952595, -0.51864664, 0.03693176, -0.77842609, -0.03299796, 12.69576397, 0.867, -40.19479433]),
        (0, 2, [-0.5196953, 0.0, -0.58165007, 0.58047639, 0.04952595, -0.51864664, 0.03693176, -0.77842609, -0.03299796, 12.46709804, 0.867, -40.45072036]),
        (0, 3, [-0.5196953, 0.0, -0.58165007, 0.0, 0.78, 0.0, 0.58165007, 0.0, -0.5196953, 12.58143101, 0.9372, -40.32275734]),
        (0, 4, [-0.5196953, 0.0, -0.58165007, -0.23845563, 0.71143931, 0.2130564, 0.530524, 0.31977197, -0.47401495, 12.26694056, 0.9412567, -39.99574147]),
        (0, 5, [-0.5196953, 0.0, -0.58165007, 0.23845563, 0.71143931, -0.2130564, 0.530524, -0.31977197, -0.47401495, 12.22120738, 0.9412567, -40.04692667]),
        (0, 6, [-0.54024808, 0.01635609, -0.56237398, 0.12389113, 0.76399041, -0.09679688, 0.54880142, -0.15636856, -0.53175735, 12.24407397, 0.94384975, -40.02133407]),
        (0, 7, [-0.52590895, 0.00729533, -0.5759918, 0.05230913, 0.77731986, -0.03791553, 0.57365803, -0.06419198, -0.52459113, 12.27356006, 1.12567947, -40.04437173]),
        (0, 8, [-0.54048395, -0.08473333, -0.55596525, -0.24728539, 0.72835956, 0.12939199, 0.50510102, 0.26591843, -0.53156406, 12.32429465, 1.09036286, -39.98162577]),
        (0, 9, [-0.53538917, 0.11726194, -0.55498475, -0.15024835, 0.7065771, 0.29423501, 0.54697703, 0.30886639, -0.46240425, 12.21192305, 1.09376492, -40.09859956]),
        (1, 0, [-0.5196953, 0.0, -0.58165007, 0.0, 0.78, 0.0, 0.58165007, 0.0, -0.5196953, 12.5, 0.75, -40.25]),
        (1, 1, [-0.5196953, 0.0, -0.58165007, 0.58047639, 0.04952595, -0.51864664, 0.03693176, -0.77842609, -0.03299796, 12.69576397, 0.867, -40.19479433]),
        (1, 2, [-0.5196953, 0.0, -0.58165007, 0.58047639, 0.04952595, -0.51864664, 0.03693176, -0.77842609, -0.03299796, 12.46709804, 0.867, -40.45072036]),
        (1, 3, [-0.5196953, 0.0, -0.58165007, 0.0, 0.78, 0.0, 0.58165007, 0.0, -0.5196953, 12.58143101, 0.9372, -40.32275734]),
        (1, 4, [-0.48389775, -0.00140295, -0.6117524, 0.01744688, 0.77964903, -0.01558852, 0.61150517, -0.02335439, -0.48364863, 12.26694056, 0.9567, -39.99574147]),
        (1, 5, [-0.56447836, -0.00249267, -0.53829171, -0.0232598, 0.77937608, 0.02078227, 0.53779472, 0.03109192, -0.56410117, 12.22120738, 0.9567, -40.04692667]),
        (1, 6, [-0.51927621, 0.00668839, -0.58198581, 0.05095128, 0.77747656, -0.03652618, 0.57978978, -0.06233346, -0.51803316, 12.24407397, 0.95794657, -40.02133407]),
        (1, 7, [-0.64174728, 0.02794195, -0.44246997, 0.05242322, 0.77777071, -0.02691714, 0.44024111, -0.05188423, -0.64179108, 12.25620038, 1.14298599, -40.0300273]),
        (1, 8, [-0.51376902, -0.09763442, -0.57871316, -0.32867565, 0.68507022, 0.17621325, 0.48622394, 0.35992542, -0.49238194, 12.30796325, 1.10808143, -39.96789362]),
        (1, 9, [-0.5154594, 0.11089111, -0.57480847, -0.20457197, 0.68347174, 0.31530412, 0.5484997, 0.3591233, -0.42258554, 12.19995379, 1.10947262, -40.08894667]),
    ];

    #[test]
    fn every_part_matches_three_while_moving_and_resting() {
        let out = compose(&[MOVING, RESTING].concat(), &RIG).unwrap();
        assert_eq!(out.len(), 2 * PARTS * 16);
        for (row, part, expected) in THREE {
            let start = (row * PARTS + part) * 16;
            for (column, want) in expected.chunks_exact(3).enumerate() {
                let got = &out[start + column * 4..][..4];
                for axis in 0..3 {
                    assert!(
                        (got[axis] - want[axis]).abs() < 1e-5,
                        "cart {row} part {part} column {column}: {got:?} != {want:?}"
                    );
                }
                assert_eq!(got[3], if column == 3 { 1.0 } else { 0.0 });
            }
        }
    }

    #[test]
    fn rejects_partial_rows_and_wrong_rigs() {
        assert_eq!(compose(&[], &RIG), Ok(Vec::new()));
        assert!(compose(&MOVING[1..], &RIG).is_err());
        assert!(compose(&MOVING, &RIG[1..]).is_err());
    }

    #[test]
    fn carrier_lift_offsets_carrier_independently_of_cart_wheels() {
        let mut lifted = MOVING;
        lifted[7] = 0.072;
        let base = compose(&MOVING, &RIG).unwrap();
        let high = compose(&lifted, &RIG).unwrap();
        // Parts 0..4 (cart body, left/right wheels, cargo) stay locked to axle y
        for part in 0..4 {
            let y0 = base[part * 16 + 13];
            let y1 = high[part * 16 + 13];
            assert!(
                (y1 - y0).abs() < 1e-6,
                "cart part {part} shifted: {y0} -> {y1}"
            );
        }
        // Parts 4..10 (carrier legs, torso, head, arms) shift by exact world-space carrier_lift
        for part in 4..PARTS {
            let y0 = base[part * 16 + 13];
            let y1 = high[part * 16 + 13];
            assert!(
                ((y1 - y0) - 0.072).abs() < 1e-5,
                "carrier part {part} lift mismatch: {}",
                y1 - y0
            );
        }
    }
}

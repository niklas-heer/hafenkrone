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

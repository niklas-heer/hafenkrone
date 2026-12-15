//! Bevy WebGPU replay of the city and the shared pedestrian / cart tracks.
use std::cell::Cell;

use bevy::{
    asset::RenderAssetUsages, core_pipeline::tonemapping::Tonemapping, mesh::Indices, prelude::*,
    render::render_resource::PrimitiveTopology, window::WindowResolution,
};
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
extern "C" {
    fn next_pose() -> usize;
}

// Keep the driver independent of Bevy's scheduling and input events.
thread_local! {
    static MARKERS: Cell<usize> = const { Cell::new(0) };
}

#[wasm_bindgen]
pub fn marker_count() -> usize {
    MARKERS.get()
}

#[derive(Resource)]
struct Replay {
    city: Option<Mesh>,
    poses: Vec<Transform>,
    agents: Vec<f32>,
    frame_stride: usize,
}

#[derive(Component)]
struct Traveler {
    offset: usize,
    half_height: f32,
}

#[derive(Component)]
struct Marker;

#[derive(Component)]
struct Sail;

type Part = (Mesh3d, MeshMaterial3d<StandardMaterial>);

#[derive(Resource)]
struct MarkerAssets {
    tower: Part,
    roof: Part,
    sail: Part,
}

/// Each pose is xyz + quaternion. Every frame contains the same ordered set
/// of agents, with four floats per agent (x, ground elevation, z, kind).
#[wasm_bindgen]
pub fn launch(
    data: Vec<f32>,
    triangles: Vec<u32>,
    poses: Vec<f32>,
    agents: Vec<f32>,
) -> Result<(), JsValue> {
    if data.is_empty()
        || !data.len().is_multiple_of(6)
        || triangles.is_empty()
        || !triangles.len().is_multiple_of(3)
        || triangles.iter().any(|&i| i as usize >= data.len() / 6)
    {
        return Err("invalid city mesh".into());
    }
    let frame_count = poses.len() / 7;
    if frame_count == 0
        || !poses.len().is_multiple_of(7)
        || !agents.len().is_multiple_of(4 * frame_count)
    {
        return Err("incomplete replay frame".into());
    }
    let frame_stride = agents.len() / frame_count;
    let positions: Vec<[f32; 3]> = data.chunks_exact(6).map(|p| [p[0], p[1], p[2]]).collect();
    let colors: Vec<[f32; 4]> = data
        .chunks_exact(6)
        .map(|p| [p[3], p[4], p[5], 1.])
        .collect();
    drop(data);
    // Keep a CPU copy for picking only on pointer presses.
    let mesh = Mesh::new(
        PrimitiveTopology::TriangleList,
        RenderAssetUsages::MAIN_WORLD | RenderAssetUsages::RENDER_WORLD,
    )
    .with_inserted_attribute(Mesh::ATTRIBUTE_NORMAL, vec![[0., 1., 0.]; positions.len()])
    .with_inserted_attribute(Mesh::ATTRIBUTE_POSITION, positions)
    .with_inserted_attribute(Mesh::ATTRIBUTE_COLOR, colors)
    .with_inserted_indices(Indices::U32(triangles));
    let poses = poses
        .chunks_exact(7)
        .map(|p| {
            Transform::from_xyz(p[0], p[1], p[2])
                .with_rotation(Quat::from_xyzw(p[3], p[4], p[5], p[6]).normalize())
        })
        .collect();
    App::new()
        .insert_resource(Replay {
            city: Some(mesh),
            poses,
            agents,
            frame_stride,
        })
        .add_plugins(DefaultPlugins.set(WindowPlugin {
            primary_window: Some(Window {
                canvas: Some("#view".into()),
                resolution: WindowResolution::new(1180, 820).with_scale_factor_override(1.0),
                ..default()
            }),
            ..default()
        }))
        .add_systems(Startup, setup)
        .add_systems(Update, (play_frame, pointer_ray.pipe(edit), spin))
        .run();
    Ok(())
}

fn setup(
    mut commands: Commands,
    mut replay: ResMut<Replay>,
    mut mats: ResMut<Assets<StandardMaterial>>,
    mut meshes: ResMut<Assets<Mesh>>,
) {
    let mut unlit = |base_color| {
        MeshMaterial3d(mats.add(StandardMaterial {
            base_color,
            unlit: true,
            ..default()
        }))
    };
    commands.spawn((
        Mesh3d(meshes.add(replay.city.take().expect("single startup"))),
        unlit(Color::WHITE),
    ));
    commands.spawn((
        Camera3d::default(),
        Camera {
            clear_color: ClearColorConfig::Custom(Color::BLACK),
            ..default()
        },
        Projection::Perspective(PerspectiveProjection {
            fov: 42f32.to_radians(),
            near: 0.35,
            far: 920.,
            ..default()
        }),
        Msaa::Off,
        Tonemapping::None,
        replay.poses[0],
    ));

    // Shared handles let Bevy batch visible entities by mesh and material.
    let pedestrian = (
        Mesh3d(meshes.add(Cuboid::new(0.22, 0.55, 0.22))),
        unlit(Color::linear_rgb(0.90, 0.22, 0.07)),
        0.275,
    );
    let cart = (
        Mesh3d(meshes.add(Cuboid::new(0.55, 0.45, 0.80))),
        unlit(Color::linear_rgb(0.27, 0.12, 0.04)),
        0.225,
    );
    for offset in (0..replay.frame_stride).step_by(4) {
        let (mesh, paint, half_height) = if replay.agents[offset + 3] == 1.0 {
            cart.clone()
        } else {
            pedestrian.clone()
        };
        commands.spawn((
            Traveler {
                offset,
                half_height,
            },
            mesh,
            paint,
        ));
    }
    commands.insert_resource(MarkerAssets {
        tower: (
            Mesh3d(meshes.add(Cylinder::new(0.46, 2.0))),
            unlit(Color::linear_rgb(0.92, 0.63, 0.18)),
        ),
        roof: (
            Mesh3d(meshes.add(Cone::new(0.57, 0.58))),
            unlit(Color::linear_rgb(0.54, 0.09, 0.04)),
        ),
        sail: (
            Mesh3d(meshes.add(Cuboid::new(0.16, 1.94, 0.05))),
            unlit(Color::linear_rgb(1., 0.94, 0.82)),
        ),
    });
}

fn spin(time: Res<Time>, mut sails: Query<&mut Transform, With<Sail>>) {
    for mut sail in &mut sails {
        sail.rotate_z(time.delta_secs() * 1.25);
    }
}

fn play_frame(
    replay: Res<Replay>,
    mut camera: Single<&mut Transform, With<Camera3d>>,
    mut travelers: Query<(&Traveler, &mut Transform), Without<Camera3d>>,
) {
    let frame = next_pose() % replay.poses.len();
    **camera = replay.poses[frame];
    let start = frame * replay.frame_stride;
    for (traveler, mut transform) in &mut travelers {
        let xyz = &replay.agents[start + traveler.offset..];
        transform.translation = Vec3::new(xyz[0], xyz[1] + traveler.half_height, xyz[2]);
    }
}

// Use the last rendered camera, even if the driver has advanced since the press.
fn pointer_ray(
    camera: Single<(&Camera, &GlobalTransform)>,
    window: Single<&Window>,
    mouse: Res<ButtonInput<MouseButton>>,
    touches: Res<Touches>,
) -> Option<Ray3d> {
    let position = if mouse.just_pressed(MouseButton::Left) {
        window.cursor_position()?
    } else {
        touches.iter_just_pressed().next()?.position()
    };
    camera.0.viewport_to_world(camera.1, position).ok()
}

fn edit(
    In(ray): In<Option<Ray3d>>,
    mut commands: Commands,
    mut ray_cast: MeshRayCast,
    markers: Query<(), With<Marker>>,
    parents: Query<&ChildOf>,
    travelers: Query<(), With<Traveler>>,
    assets: Res<MarkerAssets>,
) {
    let Some(ray) = ray else { return };
    let static_only = |entity| !travelers.contains(entity);
    let picks = MeshRayCastSettings::default().with_filter(&static_only);
    let Some(&(entity, ref hit)) = ray_cast.cast_ray(ray, &picks).first() else {
        return;
    };
    let tower = parents.get(entity).map_or(entity, ChildOf::parent);
    if markers.contains(tower) {
        commands.entity(tower).despawn();
        MARKERS.set(markers.iter().len() - 1);
    } else {
        commands
            .spawn((
                Marker,
                assets.tower.clone(),
                Transform::from_translation(hit.point + Vec3::Y * 0.95),
            ))
            .with_children(|tower| {
                tower.spawn((assets.roof.clone(), Transform::from_xyz(0., 1.29, 0.)));
                for angle in [0., std::f32::consts::FRAC_PI_2] {
                    tower.spawn((
                        Sail,
                        assets.sail.clone(),
                        Transform::from_xyz(0., 0.65, 0.57)
                            .with_rotation(Quat::from_rotation_z(angle)),
                    ));
                }
            });
        MARKERS.set(markers.iter().len() + 1);
    }
}

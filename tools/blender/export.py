"""Run in a fresh Blender background process or with the official bpy module."""
import base64
from collections import defaultdict
from importlib import import_module
from math import cos, pi, sin, sqrt
from pathlib import Path
import sys
import bpy
from mathutils import Vector

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
ART = HERE.parents[1] / "src/render/art"

# 24 stratified Fibonacci hemisphere directions (unit vectors in +Z hemisphere).
_PHI = pi * (3.0 - sqrt(5.0))
_HEMI_DIRS = []
for _i in range(24):
    _z = (_i + 0.5) / 24.0
    _r = sqrt(max(0.0, 1.0 - _z * _z))
    _t = _PHI * _i
    _HEMI_DIRS.append((_r * cos(_t), _r * sin(_t), _z))


def _bake_vertex_ao(depsgraph, positions, face_groups):
    """Compute raytraced hemisphere ambient occlusion per exported Y-up vertex."""
    scene = bpy.context.scene
    count = len(positions)
    normals = [Vector((0.0, 0.0, 0.0)) for _ in range(count)]
    for faces in face_groups.values():
        for a, b, c in faces:
            pa = Vector(positions[a - 1])
            pb = Vector(positions[b - 1])
            pc = Vector(positions[c - 1])
            fn = (pb - pa).cross(pc - pa)
            normals[a - 1] += fn
            normals[b - 1] += fn
            normals[c - 1] += fn

    ao_bytes = bytearray(count)
    for i, pos in enumerate(positions):
        # Convert exported Y-up (x, y, z) back to Blender Z-up (x, -z, y).
        origin_b = Vector((pos[0], -pos[2], pos[1]))
        n_yup = normals[i]
        if n_yup.length_squared < 1e-12:
            n_b = Vector((0.0, 0.0, 1.0))
        else:
            n_yup.normalize()
            n_b = Vector((n_yup.x, -n_yup.z, n_yup.y))

        up = Vector((1.0, 0.0, 0.0)) if abs(n_b.z) > 0.92 else Vector((0.0, 0.0, 1.0))
        t_u = up.cross(n_b).normalized()
        t_v = n_b.cross(t_u)
        ray_origin = origin_b + n_b * 0.012

        occluded = 0.0
        for dx, dy, dz in _HEMI_DIRS:
            direction = t_u * dx + t_v * dy + n_b * dz
            hit, hit_loc, _, _, _, _ = scene.ray_cast(depsgraph, ray_origin, direction, distance=1.35)
            if hit:
                dist = (hit_loc - ray_origin).length
                occluded += max(0.0, 1.0 - dist / 1.35) ** 1.35
        visibility = 1.0 - min(1.0, (occluded / len(_HEMI_DIRS)) * 1.45)
        # Keep crevices warm and readable (never pitch black), grounding eaves and arches.
        ao = 0.48 + 0.52 * visibility
        ao_bytes[i] = max(0, min(255, round(ao * 255)))
    return bytes(ao_bytes)


def export(asset):
    """Emit a single Y-up OBJ object per shared paint, plus baked vertex AO comment."""
    scene = bpy.context.scene
    depsgraph = bpy.context.evaluated_depsgraph_get()
    faces = defaultdict(list)
    vertices = {}
    for original in scene.objects:
        if original.type != "MESH":
            continue
        obj = original.evaluated_get(depsgraph)
        mesh = obj.data
        mesh.calc_loop_triangles()
        for tri in mesh.loop_triangles:
            material = mesh.materials[tri.material_index].name
            face = []
            for index in tri.vertices:
                x, y, z = obj.matrix_world @ mesh.vertices[index].co
                key = tuple(round(v, 4) or 0 for v in (x, z, -y))
                face.append(vertices.setdefault(key, len(vertices) + 1))
            if len(set(face)) == 3:
                faces[material].append(face)
    count = sum(map(len, faces.values()))
    if not count:
        raise ValueError(f"{asset} contains no faces")
    positions = list(vertices.keys())
    ao_b64 = base64.b64encode(_bake_vertex_ao(depsgraph, positions, faces)).decode("ascii")
    with (ART / f"{asset}.obj").open("w", newline="\n") as out:
        print(f"# Hafenkrone {asset} | tools/blender/{asset}.py | Y up", file=out)
        for start in range(0, len(ao_b64), 120):
            print("# ao", ao_b64[start:start + 120], file=out)
        for vertex in positions:
            print("v", *vertex, file=out)
        for material in sorted(faces):
            print("o", material, file=out)
            for face in faces[material]:
                print("f", *face, file=out)
    print(f"{asset} · {len(vertices)} vertices, {count} triangles, {len(faces)} paints")


if __name__ == "__main__":
    if not bpy.app.background:
        raise RuntimeError("Run the exporter in a separate background process.")
    ART.mkdir(parents=True, exist_ok=True)
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    default_assets = [
        "kontor",
        "cog",
        "windmill",
        "chapel",
        "market",
        "tavern",
        "guildhall",
        *(f"house_t{t}_{f}" for t in (1, 2, 3) for f in range(4)),
    ]
    houses_mod = None
    for name in args or default_assets:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        if name.startswith("house_t"):
            if houses_mod is None:
                houses_mod = import_module("houses")
            houses_mod.BUILDERS[name]()
        else:
            import_module(name).build()
        bpy.context.view_layer.update()
        export(name)

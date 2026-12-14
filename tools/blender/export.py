"""Run in a fresh Blender background process or with the official bpy module."""
from collections import defaultdict
from importlib import import_module
from pathlib import Path
import sys
import bpy

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
ART = HERE.parents[1] / "src/render/art"


def export(asset):
    """Emit a single Y-up OBJ object per shared paint. No external material files."""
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
    with (ART / f"{asset}.obj").open("w", newline="\n") as out:
        print(f"# Hafenkrone {asset} | tools/blender/{asset}.py | Y up", file=out)
        for vertex in vertices:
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
    for name in args or ["kontor", "cog"]:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        import_module(name).build()
        bpy.context.view_layer.update()
        export(name)

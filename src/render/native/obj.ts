// Reads the two OBJ models that tools/blender writes. Those files hold only
// named objects, vertices and faces, so anything else is an export mistake.
import { BufferGeometry, Float32BufferAttribute } from "./geometry.ts";
import { MeshStandardMaterial } from "./materials.ts";
import { Group, Mesh } from "./scene.ts";

export class OBJLoader {
  /** One flat-shaded mesh per named object, each with its own placeholder material. */
  parse(text: string): Group {
    const group = new Group();
    const vertices: [number, number, number][] = [];
    let name = "";
    let position: number[] = [], normal: number[] = [];

    const finish = () => {
      if (position.length) {
        const geometry = new BufferGeometry();
        geometry.setAttribute("position", new Float32BufferAttribute(position, 3));
        geometry.setAttribute("normal", new Float32BufferAttribute(normal, 3));
        const mesh = new Mesh(geometry, new MeshStandardMaterial());
        mesh.name = name;
        group.add(mesh);
      }
      position = [];
      normal = [];
    };

    text.split("\n").forEach((source, number) => {
      const fail = (): never => { throw new Error(`Unsupported OBJ line ${number + 1}: ${source.trim()}`); };
      const line = source.trim();
      if (!line || line.startsWith("#")) return;
      const [kind, ...words] = line.split(/\s+/);
      if (kind === "o") {
        finish();
        name = words.join(" ");
      } else if (kind === "v") {
        const [x = NaN, y = NaN, z = NaN] = words.map(Number);
        if (words.length !== 3 || !Number.isFinite(x + y + z)) fail();
        vertices.push([x, y, z]);
      } else if (kind === "f") {
        // Indices count from one. Larger faces are convex and fan out from their first corner.
        const face = words.map(word => vertices[Number(word) - 1] ?? fail());
        if (face.length < 3) fail();
        for (let i = 1; i + 1 < face.length; i++) {
          const a = face[0]!, b = face[i]!, c = face[i + 1]!;
          // Use the written coordinates. Rounding them first would tip exact
          // diagonals to one side and change which way their paint is projected.
          const ux = c[0] - b[0], uy = c[1] - b[1], uz = c[2] - b[2];
          const vx = a[0] - b[0], vy = a[1] - b[1], vz = a[2] - b[2];
          const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
          const scale = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
          position.push(...a, ...b, ...c);
          for (let corner = 0; corner < 3; corner++) normal.push(nx * scale, ny * scale, nz * scale);
        }
      } else fail();
    });
    finish();
    return group;
  }
}

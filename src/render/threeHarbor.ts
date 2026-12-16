import * as THREE from "#island-scene";
import chapel from "./art/chapel.obj?raw";
import cog from "./art/cog.obj?raw";
import guildhall from "./art/guildhall.obj?raw";
import house_t1_0 from "./art/house_t1_0.obj?raw";
import house_t1_1 from "./art/house_t1_1.obj?raw";
import house_t1_2 from "./art/house_t1_2.obj?raw";
import house_t1_3 from "./art/house_t1_3.obj?raw";
import house_t2_0 from "./art/house_t2_0.obj?raw";
import house_t2_1 from "./art/house_t2_1.obj?raw";
import house_t2_2 from "./art/house_t2_2.obj?raw";
import house_t2_3 from "./art/house_t2_3.obj?raw";
import house_t3_0 from "./art/house_t3_0.obj?raw";
import house_t3_1 from "./art/house_t3_1.obj?raw";
import house_t3_2 from "./art/house_t3_2.obj?raw";
import house_t3_3 from "./art/house_t3_3.obj?raw";
import kontor from "./art/kontor.obj?raw";
import market from "./art/market.obj?raw";
import tavern from "./art/tavern.obj?raw";
import windmill from "./art/windmill.obj?raw";
import type { PaintedMaterialBank } from "./threeTextures.ts";

const models = {
  kontor,
  cog,
  windmill,
  chapel,
  market,
  tavern,
  guildhall,
  house_t1_0,
  house_t1_1,
  house_t1_2,
  house_t1_3,
  house_t2_0,
  house_t2_1,
  house_t2_2,
  house_t2_3,
  house_t3_0,
  house_t3_1,
  house_t3_2,
  house_t3_3,
};

export type BlenderModelName = keyof typeof models;

interface ParsedPart {
  paint: keyof PaintedMaterialBank;
  geo: THREE.BufferGeometry;
}

const templateCache = new Map<BlenderModelName, ParsedPart[]>();

/** Project the town's painted materials at tile scale. Adjacent planks and
 * masonry share a texture origin, including across separate Blender objects. */
function projectPaint(geometry: THREE.BufferGeometry, glass: boolean) {
  const pos = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = Math.abs(normal.getX(i));
    const y = Math.abs(normal.getY(i));
    const z = Math.abs(normal.getZ(i));
    const top = y > x && y > z;
    uv[2 * i] = !top && x > z ? pos.getZ(i) : pos.getX(i);
    uv[2 * i + 1] = top ? -pos.getZ(i) : pos.getY(i);
  }
  // The exporter emits each window quad as a pair of triangles. Fit one
  // sash to the pane, regardless of which wall it faces or its size.
  if (glass) {
    for (let start = 0; start + 12 <= uv.length; start += 12) {
      for (let axis = 0; axis < 2; axis++) {
        let min = Infinity, max = -Infinity;
        for (let i = start + axis; i < start + 12; i += 2) {
          min = Math.min(min, uv[i]!);
          max = Math.max(max, uv[i]!);
        }
        if (max > min) {
          for (let i = start + axis; i < start + 12; i += 2) uv[i] = (uv[i]! - min) / (max - min);
        }
      }
    }
  }
  geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
}

/** Parse optional Blender raytraced vertex AO packed in `# ao <base64>` lines. */
function parseBakedAo(source: string): Map<string, Float32Array> | null {
  const chunks: string[] = [];
  const objectFaces = new Map<string, number[]>();
  let current: number[] | null = null;
  for (const raw of source.split("\n")) {
    const line = raw.trim();
    if (line.startsWith("# ao ")) {
      chunks.push(line.slice(5).trim());
    } else if (line.startsWith("o ")) {
      const name = line.slice(2).trim();
      current = [];
      objectFaces.set(name, current);
    } else if (line.startsWith("f ") && current) {
      const parts = line.slice(2).trim().split(/\s+/);
      if (parts.length >= 3) {
        const a = Number(parts[0]) - 1;
        for (let i = 1; i + 1 < parts.length; i++) {
          current.push(a, Number(parts[i]) - 1, Number(parts[i + 1]) - 1);
        }
      }
    }
  }
  if (!chunks.length) return null;
  const bin = atob(chunks.join(""));
  const lut = new Float32Array(bin.length);
  for (let i = 0; i < bin.length; i++) lut[i] = bin.charCodeAt(i) / 255;

  const colorsByObject = new Map<string, Float32Array>();
  for (const [name, indices] of objectFaces) {
    const col = new Float32Array(indices.length * 3);
    for (let i = 0; i < indices.length; i++) {
      const ao = lut[indices[i]!] ?? 1;
      // Warm crevice shading (slight golden tint in shadow pockets, never flat grey).
      col[i * 3] = Math.pow(ao, 0.92);
      col[i * 3 + 1] = ao;
      col[i * 3 + 2] = Math.pow(ao, 1.08);
    }
    colorsByObject.set(name, col);
  }
  return colorsByObject;
}

function getParsedTemplate(name: BlenderModelName, mats: PaintedMaterialBank): ParsedPart[] {
  const cached = templateCache.get(name);
  if (cached) return cached;

  const source = models[name];
  const group = new THREE.OBJLoader().parse(source);
  const bakedAo = parseBakedAo(source);
  const parts: ParsedPart[] = [];
  for (const mesh of group.children) {
    if (!(mesh instanceof THREE.Mesh) || !Object.hasOwn(mats, mesh.name)) {
      throw new Error(`Unknown paint in ${name}: ${mesh.name}`);
    }
    const paint = mesh.name as keyof PaintedMaterialBank;
    mesh.material.dispose();
    projectPaint(mesh.geometry, paint === "windowGlow");
    if (bakedAo && paint !== "windowGlow") {
      const ao = bakedAo.get(paint);
      const pos = mesh.geometry.getAttribute("position");
      if (ao && pos && ao.length === pos.count * 3) {
        mesh.geometry.setAttribute("color", new THREE.BufferAttribute(ao, 3));
      }
    }
    parts.push({ paint, geo: mesh.geometry });
  }
  templateCache.set(name, parts);
  return parts;
}

/** Reflect a Blender model's geometry across x=0 while preserving outward winding
 * and positive world matrix determinants (no negative scales). */
export function mirrorBlenderModel(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const geo = obj.geometry;
    const pos = geo.getAttribute("position") as THREE.BufferAttribute | undefined;
    const norm = geo.getAttribute("normal") as THREE.BufferAttribute | undefined;
    const uv = geo.getAttribute("uv") as THREE.BufferAttribute | undefined;
    const col = geo.getAttribute("color") as THREE.BufferAttribute | undefined;
    if (!pos) return;
    for (let i = 0; i < pos.count; i++) {
      pos.setX(i, -pos.getX(i));
      if (norm) norm.setX(i, -norm.getX(i));
    }
    // Swap vertex 1 and 2 in every triangle to restore counter-clockwise front faces.
    const swapAttr = (attr: THREE.BufferAttribute | undefined) => {
      if (!attr) return;
      const itemSize = attr.itemSize;
      const arr = attr.array as Float32Array;
      for (let i = 0; i + 2 < attr.count; i += 3) {
        const b = (i + 1) * itemSize;
        const c = (i + 2) * itemSize;
        for (let k = 0; k < itemSize; k++) {
          const tmp = arr[b + k]!;
          arr[b + k] = arr[c + k]!;
          arr[c + k] = tmp;
        }
      }
      attr.needsUpdate = true;
    };
    swapAttr(pos);
    swapAttr(norm);
    swapAttr(uv);
    swapAttr(col);
    geo.boundingBox = null;
    geo.boundingSphere = null;
  });
}

/** The OBJ is bundled locally. Every island owns cloned geometry and uses the
 * renderer's material bank, so picking, batching and disposal work as usual. */
export function harborModel(name: BlenderModelName, mats: PaintedMaterialBank) {
  const parts = getParsedTemplate(name, mats);
  const group = new THREE.Group();
  group.name = name;
  for (const { paint, geo } of parts) {
    const mesh = new THREE.Mesh(geo.clone(), mats[paint]);
    mesh.name = "";
    mesh.castShadow = paint !== "cobble";
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

import * as THREE from "#island-scene";

/** Limb matrices per texture row. One row is one upload call, so wide rows keep the calls few. */
const LIMBS_PER_ROW = 256;
const ROW_FLOATS = LIMBS_PER_ROW * 16;

/** Bone texture without bones: world matrices are written directly and only used row spans are uploaded. */
class LimbPalette extends THREE.Skeleton {
  private readonly matrices: Float32Array;
  private readonly texture: THREE.DataTexture;
  private readonly rowStart: number[];
  private readonly rowEnd: number[];

  constructor(limbs: number) {
    super([], []);
    const rows = Math.max(1, Math.ceil(limbs / LIMBS_PER_ROW));
    this.matrices = new Float32Array(rows * ROW_FLOATS);
    this.texture = new THREE.DataTexture(this.matrices, LIMBS_PER_ROW * 4, rows, THREE.RGBAFormat, THREE.FloatType);
    this.boneTexture = this.texture;
    this.rowStart = new Array<number>(rows).fill(Infinity);
    this.rowEnd = new Array<number>(rows).fill(0);
  }

  // Three calls this once per frame to flatten the bones. There are none.
  override update(): void {}

  begin(): void {
    this.rowStart.fill(Infinity);
    this.rowEnd.fill(0);
    this.texture.clearUpdateRanges();
  }

  write(limb: number, matrix: THREE.Matrix4): void {
    matrix.toArray(this.matrices, limb * 16);
    const row = Math.floor(limb / LIMBS_PER_ROW);
    this.rowStart[row] = Math.min(this.rowStart[row]!, limb * 16);
    this.rowEnd[row] = Math.max(this.rowEnd[row]!, (limb + 1) * 16);
  }

  /** Three uploads each range as a single texture row, so a range must never cross one. */
  commit(): void {
    this.texture.clearUpdateRanges();
    for (let row = 0; row < this.rowStart.length; row++) {
      const start = this.rowStart[row]!;
      if (start !== Infinity) this.texture.addUpdateRange(start, this.rowEnd[row]! - start);
    }
    if (this.texture.updateRanges.length) this.texture.needsUpdate = true;
  }
}

interface LimbGroup {
  readonly firstLimb: number;
  readonly sourceStart: number;
  readonly indexCount: number;
  visible: boolean;
}

/**
 * Draws many rigid limbs in one ordinary indexed draw. Each limb's vertices follow
 * exactly one matrix, so joints move as they do on the separate meshes. This needs
 * no WebGL extension. A group (one building's workers) is shown by adding its
 * triangles to the front of the index buffer.
 */
export class LimbPool {
  readonly mesh: THREE.SkinnedMesh;
  private readonly palette: LimbPalette;
  private readonly sourceIndices: Uint32Array;
  private readonly index: THREE.BufferAttribute;
  private readonly groups: LimbGroup[] = [];
  /** Shown groups in index-buffer order. */
  private readonly shown: number[] = [];
  private drawn = 0;

  constructor(groups: readonly (readonly THREE.BufferGeometry[])[], material: THREE.Material) {
    let limbs = 0, vertices = 0, indices = 0;
    for (const group of groups) {
      for (const geometry of group) {
        limbs++;
        vertices += geometry.getAttribute("position").count;
        indices += geometry.getIndex()!.count;
      }
    }

    const positions = new Float32Array(vertices * 3);
    const normals = new Float32Array(vertices * 3);
    const colors = material.vertexColors ? new Float32Array(vertices * 3) : null;
    const uvs = colors ? null : new Float32Array(vertices * 2);
    const skinIndices = limbs > 65_536 ? new Float32Array(vertices * 4) : new Uint16Array(vertices * 4);
    const skinWeights = new Uint8Array(vertices * 4);
    this.sourceIndices = new Uint32Array(indices);

    let limb = 0, vertex = 0, write = 0;
    for (const group of groups) {
      const firstLimb = limb, sourceStart = write;
      for (const geometry of group) {
        const count = geometry.getAttribute("position").count;
        positions.set(geometry.getAttribute("position").array, vertex * 3);
        normals.set(geometry.getAttribute("normal").array, vertex * 3);
        colors?.set(geometry.getAttribute("color").array, vertex * 3);
        if (uvs && geometry.hasAttribute("uv")) uvs.set(geometry.getAttribute("uv").array, vertex * 2);
        for (let v = vertex; v < vertex + count; v++) {
          skinIndices[v * 4] = limb;
          skinWeights[v * 4] = 255;
        }
        const index = geometry.getIndex()!;
        for (let i = 0; i < index.count; i++) this.sourceIndices[write++] = index.getX(i) + vertex;
        vertex += count;
        limb++;
      }
      this.groups.push({ firstLimb, sourceStart, indexCount: write - sourceStart, visible: false });
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
    if (colors) geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    if (uvs) geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
    geometry.setAttribute("skinIndex", new THREE.BufferAttribute(skinIndices, 4));
    geometry.setAttribute("skinWeight", new THREE.BufferAttribute(skinWeights, 4, true));
    this.index = new THREE.BufferAttribute(vertices > 65_535 ? new Uint32Array(indices) : new Uint16Array(indices), 1);
    this.index.setUsage(THREE.DynamicDrawUsage);
    geometry.setIndex(this.index);
    geometry.setDrawRange(0, 0);

    this.palette = new LimbPalette(limbs);
    this.mesh = new THREE.SkinnedMesh(geometry, material);
    this.mesh.bind(this.palette, new THREE.Matrix4());
    // Limbs live in world space. A fixed sphere stops Three from posing every
    // vertex on the CPU just to find a depth-sorting centre.
    this.mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.visible = false;
  }

  /** Start a frame. Unchanged groups keep their previous matrices. */
  begin(): void {
    this.palette.begin();
  }

  setVisible(group: number, visible: boolean): void {
    const info = this.groups[group]!;
    if (visible === info.visible) return;
    info.visible = visible;
    const { sourceStart, indexCount } = info;
    let from = this.drawn;
    if (visible) {
      this.index.array.set(this.sourceIndices.subarray(sourceStart, sourceStart + indexCount), from);
      this.shown.push(group);
      this.drawn += indexCount;
    } else {
      const at = this.shown.indexOf(group);
      from = 0;
      for (let i = 0; i < at; i++) from += this.groups[this.shown[i]!]!.indexCount;
      this.index.array.copyWithin(from, from + indexCount, this.drawn);
      this.shown.splice(at, 1);
      this.drawn -= indexCount;
    }
    // Keep one range that also covers earlier changes still waiting for upload.
    for (const range of this.index.updateRanges) from = Math.min(from, range.start);
    this.index.clearUpdateRanges();
    if (this.drawn > from) {
      this.index.addUpdateRange(from, this.drawn - from);
      this.index.needsUpdate = true;
    }
    this.mesh.geometry.setDrawRange(0, this.drawn);
    this.mesh.visible = this.drawn > 0;
  }

  pose(group: number, limbs: readonly THREE.Object3D[]): void {
    const { firstLimb } = this.groups[group]!;
    for (let i = 0; i < limbs.length; i++) this.palette.write(firstLimb + i, limbs[i]!.matrixWorld);
  }

  finish() {
    if (this.drawn) this.palette.commit();
  }

  /** One rigid mesh per group, all sharing a textured material. */
  poseParts(parts: readonly THREE.Mesh[], roots: readonly THREE.Group[], changed?: ReadonlySet<THREE.Group>): void {
    this.begin();
    for (let i = 0; i < parts.length; i++) {
      if (changed && !changed.has(roots[i]!)) continue;
      const part = parts[i]!;
      let node: THREE.Object3D | null = part;
      while (node && node.visible) node = node.parent;
      this.setVisible(i, !node);
      if (!node) this.palette.write(i, part.matrixWorld);
    }
    this.finish();
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.palette.dispose();
  }
}

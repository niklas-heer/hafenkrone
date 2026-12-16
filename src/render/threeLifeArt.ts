import * as THREE from "#island-scene";

const oak = 0x784226,
  ivory = 0xfff0cc,
  trim = 0xffbf43,
  dark = 0x442d28,
  skin = 0xedb388;
export const coats = [0xc54335, 0x298485, 0x335580, 0xc97822, 0x894872, 0x5e8039];
const tau = Math.PI * 2;

function instances(geometry: THREE.BufferGeometry, max: number, glow = false) {
  const mesh = new THREE.InstancedMesh(
    geometry,
    glow
      ? new THREE.MeshBasicMaterial({ toneMapped: false })
      : new THREE.MeshStandardMaterial({ roughness: 0.87 }),
    max,
  );
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.receiveShadow = !glow;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  return mesh;
}

/** Miniatures share a small set of shapes, including all moving joints.
 * Dimensions are full widths. Local +Z points towards the viewer. */
export class LifeArt extends THREE.Group {
  private ball = instances(new THREE.SphereGeometry(0.5, 9, 6), 1536);
  private box = instances(new THREE.BoxGeometry(), 640);
  private cone = instances(new THREE.ConeGeometry(0.5, 1, 7), 256);
  private tube = instances(new THREE.CylinderGeometry(0.4, 0.5, 1, 9), 384);
  private shade = new THREE.InstancedMesh(
    new THREE.CircleGeometry(0.5, 12).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.29, depthWrite: false }),
    16,
  );
  private lamp = instances(new THREE.SphereGeometry(0.5, 8, 5), 64, true);
  private pools = [this.ball, this.box, this.cone, this.tube, this.lamp, this.shade];
  private base = new THREE.Matrix4();
  private local = new THREE.Matrix4();
  private v = new THREE.Vector3();
  private rot = new THREE.Quaternion();
  private angles = new THREE.Euler();
  private tint = new THREE.Color();
  private size = new THREE.Vector3();

  constructor() {
    super();
    this.name = "island-miniatures";
    this.shade.frustumCulled = false;
    this.add(...this.pools);
  }
  begin() {
    for (const mesh of this.pools) mesh.count = 0;
  }
  finish() {
    for (const mesh of this.pools) {
      mesh.visible = mesh.count > 0;
      if (!mesh.visible) continue;
      for (const attr of [mesh.instanceMatrix, mesh.instanceColor!]) {
        attr.clearUpdateRanges();
        attr.addUpdateRange(0, mesh.count * attr.itemSize);
        attr.needsUpdate = true;
      }
    }
  }
  dispose() {
    for (const mesh of this.pools) {
      mesh.dispose();
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
  }
  at(x: number, y: number, z: number, yaw = 0, scale = 1) {
    this.base.makeRotationY(yaw).scale(this.size.setScalar(scale)).setPosition(x, y, z);
  }
  private draw(
    mesh: THREE.InstancedMesh,
    color: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    pitch = 0,
    roll = 0,
    yaw = 0,
  ) {
    if (mesh.count === mesh.instanceMatrix.count) return;
    this.rot.setFromEuler(this.angles.set(pitch, yaw, roll, "YXZ"));
    this.local.compose(this.v.set(x, y, z), this.rot, this.size.set(w, h, d)).premultiply(this.base);
    mesh.setMatrixAt(mesh.count, this.local);
    mesh.setColorAt(mesh.count++, this.tint.setHex(color));
  }

  yard(t: number, id: number, wet: number, night: boolean, family: number | undefined, season: number) {
    // A linen line tied to two poles, a shift with sleeves and a checked towel.
    const wind = Math.sin(t * 2.7 + id);
    if (season === 3) {
      // Evergreen swags strung with berries and glass candle cups.
      for (const x of [0.02, 0.88]) {
        this.draw(this.tube, oak, x, 0.35, 0.95, 0.033, 0.7, 0.033);
        this.draw(this.lamp, 0xffcb58, x, 0.72, 0.95, 0.094, 0.14, 0.094);
        this.draw(this.cone, dark, x, 0.82, 0.95, 0.15, 0.09, 0.15);
      }
      for (let i = 0; i < 9; i++) {
        const x = 0.05 + 0.1 * i,
          y = 0.64 - 0.17 * Math.sin((i * Math.PI) / 8);
        this.draw(this.ball, i % 2 ? 0x326643 : 0x20462b, x, y, 0.94, 0.16, 0.14, 0.12);
        this.draw(this.ball, i % 2 ? 0xe43421 : trim, x, y - 0.046, 0.99, 0.052, 0.052, 0.052);
      }
    } else if (!night && wet < 0.22 && (id % 3 || family !== undefined)) {
      for (const x of [0.02, 0.88]) this.draw(this.tube, oak, x, 0.35, 0.97, 0.033, 0.7, 0.033);
      this.draw(this.box, dark, 0.45, 0.65, 0.97, 0.88, 0.012, 0.012);
      for (let i = 0; i < 3; i++) {
        const x = family !== undefined ? 0.38 + i * 0.21 : 0.19 + i * 0.26,
          sway = 0.24 * Math.sin(t * 2.7 + id + i * 0.5);
        const color = i === 0 ? ivory : i === 1 ? coats[id % 6]! : 0xe7d8ac;
        this.draw(this.box, color, x, 0.52, 0.97 - sway * 0.13, 0.17, 0.27, 0.017, sway);
        this.draw(
          this.box,
          i === 1 ? ivory : 0x588aaa,
          x,
          0.42,
          0.97 - sway * 0.23 + 0.011,
          0.17,
          0.027,
          0.013,
          sway,
        );
        if (!i) this.draw(this.box, color, x, 0.59, 0.97 - sway * 0.06, 0.25, 0.095, 0.02, sway);
        this.draw(this.box, oak, x + 0.05, 0.655, 0.985, 0.012, 0.054, 0.013);
      }
    }
    // A row of primroses, summer poppies, marigolds or winter berries.
    const bloom = [0xe886b6, 0xf55c43, 0xf59513, 0xcd2c28][season]!;
    for (let i = 0; i < 3; i++) {
      const x = 0.55 + i * 0.145,
        z = 0.51,
        y = (season === 1 ? 0.29 : 0.24) + 0.038 * Math.sin(id + i);
      this.draw(this.tube, 0xaf5232, x, 0.07, z, 0.125, 0.14, 0.125, Math.PI);
      this.draw(this.ball, 0x53823d, x, 0.16, z, 0.15, 0.13, 0.13);
      this.draw(this.ball, i === 1 ? ivory : bloom, x + wind * 0.012, y, z, 0.085, 0.085, 0.085);
    }
    if (id % 3 === 0 && family === undefined) return;
    const fur = id % 2 ? 0xcd7133 : 0x716765;
    const z = night || wet > 0.3 ? 0.58 : 0.8;
    this.draw(this.ball, fur, 0.777, 0.092, z, 0.34, 0.17 + wind * 0.009, 0.22);
    this.draw(this.ball, ivory, 0.72, 0.077, z + 0.054, 0.18, 0.11, 0.12);
    this.draw(this.ball, fur, 0.676, 0.142, z + 0.02, 0.166, 0.15, 0.16);
    for (const side of [-1, 1]) {
      this.draw(this.cone, fur, 0.676 + side * 0.047, 0.222, z + 0.015, 0.06, 0.09, 0.044, 0, -side * 0.28);
      this.draw(this.box, dark, 0.676 + side * 0.032, 0.149, z + 0.094, 0.032, 0.009, 0.01, 0, side * 0.1);
    }
    this.draw(
      this.ball,
      0x593824,
      0.82,
      0.055,
      z + 0.086,
      0.22,
      0.053,
      0.063,
      0,
      0.06 + 0.12 * Math.sin(t * 1.9 + id),
      0.28,
    );
    if (family !== undefined) this.keepsake(family, wind);
  }

  private keepsake(family: number, wind: number) {
    // At the left end of the line, clear of the doorway and the cat.
    const x = 0.11,
      z = 0.84;
    this.draw(this.box, oak, x, 0.135, z, 0.26, 0.27, 0.18);
    this.draw(this.box, 0xcd864b, x, 0.28, z, 0.29, 0.032, 0.2);
    switch (family) {
      case 0:
        this.draw(this.box, 0x90412b, x, 0.408, z, 0.231, 0.204, 0.115);
        this.draw(this.box, ivory, x, 0.51, z, 0.158, 0.105, 0.016, 0, 0.26);
        this.draw(this.box, 0xba6036, x, 0.446, z + 0.057, 0.23, 0.09, 0.024);
        this.draw(this.ball, trim, x, 0.412, z + 0.077, 0.039, 0.041, 0.013);
        break;
      case 1:
        this.draw(this.box, 0xc3362a, x, 0.475, z, 0.259, 0.259, 0.018, 0, Math.PI / 4 + wind * 0.08);
        this.draw(this.box, trim, x, 0.475, z + 0.016, 0.325, 0.02, 0.013, 0, wind * 0.08);
        this.draw(this.box, ivory, x, 0.475, z + 0.016, 0.019, 0.348, 0.013, 0, wind * 0.08);
        break;
      case 2:
        this.draw(this.tube, 0x985032, x, 0.347, z, 0.226, 0.099, 0.166, Math.PI);
        for (let i = -1; i < 2; i++)
          this.draw(this.ball, 0xffbb4a, x + i * 0.062, 0.413, z, 0.075, 0.123, 0.107, 0, -0.39 * i);
        break;
      case 3:
        this.draw(this.box, 0x285783, x, 0.333, z, 0.237, 0.076, 0.119);
        this.draw(this.cone, ivory, x, 0.47, z, 0.196, 0.216, 0.022);
        this.draw(this.box, 0xca432f, x + 0.047, 0.583, z, 0.103, 0.044, 0.023, wind * 0.22);
        break;
      case 4:
        this.draw(this.box, ivory, x, 0.405, z, 0.288, 0.215, 0.019, -0.25);
        this.draw(this.ball, 0x418770, x, 0.408, z + 0.014, 0.155, 0.143, 0.017, -0.25);
        this.draw(this.ball, 0xba3a23, x + 0.04, 0.366, z + 0.04, 0.031, 0.031, 0.016);
        break;
      case 5:
        for (const dir of [-1, 1]) {
          this.draw(this.cone, trim, x + dir * 0.067, 0.365, z, 0.129, 0.135, 0.127);
          this.draw(this.ball, 0xe89c41, x + dir * 0.067, 0.42, z, 0.067, 0.062, 0.065);
        }
    }
  }

  figure(t: number, index: number, gait: number, role: "child" | "lantern" | "lute" | "pipe" | "seller") {
    const child = role === "child",
      color = coats[index % coats.length]!;
    this.draw(this.shade, 0x291e18, 0, -0.01, 0.01, 0.41, 1, 0.24);
    const rise = Math.abs(gait) * 0.023,
      y = 0.34 + rise;
    for (const side of [-1, 1]) {
      const swing = gait * side;
      this.draw(
        this.tube,
        0x514056,
        0.057 * side,
        0.136 + rise,
        0.049 * swing,
        0.07,
        0.215,
        0.074,
        0.52 * swing,
      );
      this.draw(
        this.ball,
        dark,
        0.057 * side,
        0.042 + 0.046 * Math.max(0, swing),
        0.109 * swing + 0.026,
        0.087,
        0.082,
        0.15,
      );
      const hand = role === "lute" ? (side < 0 ? 0.06 : 0.18) : role === "pipe" ? 0.045 : 0.146;
      const arm =
        role === "lantern" && side === 1
          ? 0.13
          : role === "pipe"
            ? 0.124
            : role === "lute"
              ? side * 0.043 + 0.064 + Math.sin(t * 12) * 0.022
              : -0.056 + 0.04 * Math.sin(t * 2 + index);
      this.draw(
        this.tube,
        color,
        0.135 * side,
        y + 0.045,
        0.046 - swing * 0.052,
        0.074,
        0.19,
        0.08,
        -0.65 - swing * 0.57,
        side * 0.25,
      );
      this.draw(this.ball, skin, side * hand, y + arm, 0.144 - swing * 0.1, 0.074, 0.075, 0.08);
    }
    this.draw(this.tube, color, 0, y, 0, 0.275, 0.265, 0.183);
    this.draw(this.tube, oak, 0, y - 0.042, 0, 0.271, 0.041, 0.187);
    this.draw(this.ball, ivory, 0, y + 0.117, 0, 0.27, 0.064, 0.2);
    const head = y + 0.218 + 0.009 * Math.sin(t * 4.2 + index);
    this.draw(this.ball, skin, 0, head, 0.01, child ? 0.235 : 0.2, 0.226, 0.196);
    this.draw(this.ball, dark, 0, head + 0.04, -0.026, 0.23, 0.203, 0.206);
    for (const side of [-1, 1]) this.draw(this.ball, dark, 0.043 * side, head, 0.099, 0.019, 0.023, 0.016);
    this.draw(this.ball, skin, 0, head - 0.019, 0.107, 0.04, 0.04, 0.041);
    this.draw(this.ball, child ? trim : color, -0.022, head + 0.101, 0, 0.285, 0.103, 0.251, 0, 0.14);
    if (role === "lute") {
      this.draw(this.ball, 0xe89c41, -0.066, y + 0.011, 0.153, 0.201, 0.235, 0.1, 0, -0.71);
      this.draw(this.box, oak, 0.11, y + 0.115, 0.173, 0.385, 0.049, 0.056, 0, 0.54);
      this.draw(this.ball, dark, -0.043, y + 0.026, 0.204, 0.055, 0.055, 0.012);
      this.draw(this.box, ivory, 0.079, y + 0.094, 0.203, 0.364, 0.012, 0.012, 0, 0.54);
    } else if (role === "pipe") {
      this.draw(this.tube, trim, 0, y + 0.105, 0.175, 0.043, 0.259, 0.043, -0.77);
    } else if (role === "lantern") {
      this.draw(this.box, oak, 0.155, y + 0.199, 0.125, 0.021, 0.42, 0.021);
      this.draw(this.lamp, 0xffd065, 0.155, y + 0.46, 0.125, 0.155, 0.195, 0.155);
      this.draw(this.tube, 0xc54622, 0.155, y + 0.561, 0.125, 0.126, 0.04, 0.126);
    }
  }

  gull(t: number) {
    this.draw(this.ball, ivory, 0, 0, 0, 0.105, 0.116, 0.256);
    this.draw(this.ball, 0xfffafa, 0, 0.054, 0.094, 0.104, 0.095, 0.099);
    this.draw(this.cone, trim, 0, 0.047, 0.163, 0.053, 0.101, 0.048, Math.PI / 2);
    const flap = Math.sin(t * 9) * 0.75;
    for (const s of [-1, 1]) {
      const x = Math.cos(flap) * s,
        y = Math.sin(flap);
      this.draw(this.ball, 0xe6e5dc, 0.135 * x, 0.135 * y, 0, 0.284, 0.036, 0.117, 0, s * flap);
      this.draw(this.ball, 0x343e4c, 0.27 * x, 0.26 * y, -0.034, 0.109, 0.03, 0.088, 0, s * flap);
    }
  }

  // Each pair of posts sits just inside a corner of the original footprint.
  // Leave the central roof, fountain jet and the front approach open.
  district(kind: import("../engine/story.ts").Work, level: number, t: number, season: number) {
    const flowers = kind === "garden",
      dock = kind === "quay";
    const edge = dock ? 1.39 : 0.91,
      top = flowers ? 1.24 : dock ? 2.16 : 2.55;
    const paint = flowers ? 0x295a3c : dock ? 0x164565 : 0x54406b;
    const bloom = [0xe78498, 0xffdb5e, 0xd95129, 0xf5eddb][season]!;
    for (const side of [-1, 1]) {
      const x = side * edge;
      for (const row of [-1, 1]) {
        if (row === 1 && level < 2) continue;
        const z = row * edge;
        this.draw(this.tube, oak, x, top / 2, z, 0.085, top, 0.085);
        this.draw(this.tube, paint, x, 0.19, z, 0.155, 0.38, 0.155);
        this.draw(this.ball, trim, x, top, z, 0.135, 0.135, 0.135);
        if (flowers) {
          for (let j = 0; j < 7; j++) {
            const angle = j * 1.6;
            this.draw(
              this.ball,
              j % 2 ? bloom : 0x487436,
              x + 0.04 * Math.cos(angle),
              0.37 + j * 0.136,
              z + 0.04 * Math.sin(angle),
              0.176,
              0.18,
              0.176,
            );
          }
        } else {
          this.draw(
            this.box,
            paint,
            x - side * 0.115,
            top - 0.36,
            z,
            0.245,
            0.59,
            0.037,
            Math.sin(t * 2 + side) * 0.1,
          );
          this.draw(this.box, trim, x - side * 0.115, top - 0.36, z, 0.136, 0.136, 0.044, 0, Math.PI / 4);
        }
      }
      if (level < 2) continue;
      this.draw(this.box, trim, x, top - 0.06, 0, 0.076, 0.087, edge * 2);
      for (let j = -4; j <= 4; j++) {
        const z = j * edge * 0.2;
        if (dock)
          this.draw(
            this.box,
            j % 2 ? ivory : paint,
            x - side * 0.17,
            top - 0.085,
            z,
            0.49,
            0.038,
            edge * 0.202,
            0,
            side * 0.26,
          );
        else if (flowers) {
          this.draw(
            this.ball,
            j % 2 ? 0x205d38 : 0x48834c,
            x,
            top + 0.036 * Math.cos(j),
            z,
            0.21,
            0.16,
            0.23,
          );
          this.draw(this.ball, bloom, x + 0.057 * side, top + 0.087, z, 0.092, 0.081, 0.099);
        } else if (j % 2 === 0) {
          this.draw(this.tube, oak, x, top - 0.182, z, 0.016, 0.25, 0.016);
          this.draw(this.lamp, 0xffdb82, x, top - 0.32, z, 0.119, 0.133, 0.119);
        }
      }
      if (level < 3) continue;
      const z = side * edge;
      if (flowers) {
        for (let j = 0; j <= 12; j++) {
          const a = (Math.PI * j) / 12;
          const u = edge * Math.cos(a),
            v = top + 0.42 * Math.sin(a);
          this.draw(this.ball, j % 2 ? 0x205d38 : 0x48834c, u, v, z, 0.282, 0.18, 0.196);
          this.draw(this.ball, bloom, u + 0.024, v + 0.038, z + side * 0.078, 0.111, 0.094, 0.1);
          if (j % 2 === 0)
            this.draw(this.ball, ivory, u - 0.058, v + 0.081, z + side * 0.036, 0.066, 0.059, 0.059);
        }
      } else if (dock) {
        this.draw(this.cone, 0x35857a, x, top + 0.18, z, 0.48, 0.39, 0.48);
        this.draw(this.tube, trim, x, top - 0.18, z, 0.265, 0.29, 0.26, 0, 0.14 * Math.sin(t * 2));
        this.draw(this.lamp, 0xffbf55, x, top - 0.35, z, 0.12, 0.12, 0.12);
      } else {
        this.draw(this.tube, trim, x, top + 0.145, z, 0.038, 0.36, 0.038);
        this.draw(this.lamp, 0xffd079, x, top + 0.32, z, 0.205, 0.205, 0.205);
        for (let i = 0; i < 16; i++) {
          const a = (i * Math.PI) / 8,
            r = 0.212 * Math.cos(a),
            yaw = t * 0.33 + side;
          this.draw(
            this.ball,
            trim,
            x + r * Math.cos(yaw),
            top + 0.32 + 0.22 * Math.sin(a),
            z + r * Math.sin(yaw),
            0.061,
            0.061,
            0.061,
          );
        }
      }
    }
  }

  stall(t: number, opening: number, autumn: boolean, season = 0, wares = "harvest") {
    const stripe =
      wares === "cloth"
        ? 0x3461a8
        : wares === "bread"
          ? 0x9c3546
          : [0x158476, 0xce393a, 0xde781f, 0x35467a][season]!;
    if (season === 3 || wares !== "harvest") {
      for (const side of [-1, 1]) {
        this.draw(this.tube, oak, side * 0.397, 0.88, 0.18, 0.015, 0.25, 0.015);
        this.draw(this.lamp, 0xffcd6b, side * 0.397, 0.765, 0.18, 0.095, 0.134, 0.095);
      }
    }
    for (const side of [-1, 1]) this.draw(this.tube, oak, side * 0.396, 0.59, -0.248, 0.045, 1.18, 0.045);
    this.draw(this.box, oak, 0, 0.186, 0.114, 0.846, 0.365, 0.32);
    for (let i = 0; i < 6; i++)
      this.draw(this.box, i % 2 ? 0x9c5e36 : 0xb77642, (i - 2.5) * 0.136, 0.193, 0.278, 0.131, 0.312, 0.016);
    for (const side of [-1, 1]) this.draw(this.box, oak, 0, 0.197 + side * 0.12, 0.292, 0.851, 0.036, 0.022);
    this.draw(this.shade, 0x291e18, 0, -0.02, 0.02, 1.05, 1, 0.75);
    this.draw(this.box, trim, 0, 0.349, 0.114, 0.87, 0.038, 0.36);
    for (let i = 0; i < 9; i++) {
      const len = 0.046 + 0.62 * opening;
      this.draw(
        this.box,
        i % 2 ? ivory : stripe,
        (i - 4) * 0.1,
        1.11 - 0.1 * opening,
        -0.26 + len * 0.5,
        0.102,
        0.039,
        len,
        0.293,
      );
      this.draw(
        this.ball,
        i % 2 ? ivory : stripe,
        (i - 4) * 0.1,
        1.09 - 0.2 * opening,
        -0.26 + len,
        0.1,
        0.13,
        0.04,
        Math.sin(t * 2 + i) * 0.1,
      );
    }
    if (wares === "cloth") {
      for (let j = 0; j < 3; j++)
        for (let i = 0; i < 2; i++)
          this.draw(
            this.box,
            [0x246079, 0xecc476, 0xb72d36][j]!,
            (j - 1) * 0.27,
            0.41 + i * 0.079,
            0.12,
            0.246,
            0.076,
            0.25,
            0,
            0.03 * i,
          );
      return;
    }
    if (wares === "bread") {
      for (let j = 0; j < 4; j++)
        for (let i = 0; i < 2; i++)
          this.draw(
            this.ball,
            i ? 0xc47731 : 0xe7a64d,
            (j - 1.5) * 0.204,
            0.416,
            i * 0.15 + 0.04,
            0.2,
            0.107,
            0.116,
          );
      return;
    }
    if (autumn) {
      for (const side of [-1, 1])
        this.draw(this.lamp, 0xffcb58, side * 0.387, 0.851, -0.165, 0.116, 0.14, 0.116);
    }
    for (let i = 0; i < 12; i++) {
      if (autumn)
        this.draw(
          this.tube,
          0x446132,
          ((i % 6) - 2.5) * 0.127,
          0.482 + 0.019 * (i % 2),
          i < 6 ? 0.03 : 0.179,
          0.018,
          0.055,
          0.018,
          0,
          -0.33,
        );
      this.draw(
        this.ball,
        autumn ? [0xac2433, 0x9daf43, 0xe8891a][i % 3]! : [0xe8dac0, 0xe1aa37, 0x9daf43, 0xa86028][season]!,
        ((i % 6) - 2.5) * 0.127,
        0.416 + 0.019 * (i % 2),
        i < 6 ? 0.03 : 0.179,
        0.132,
        0.129,
        0.135,
      );
    }
  }

  garland(t: number, kind: string) {
    for (const s of [-1, 1]) this.draw(this.tube, oak, s * 0.824, 0.683, 0, 0.038, 1.36, 0.04);
    for (let i = 0; i < 17; i++) {
      const x = (i - 8) * 0.101,
        y = 1.144 + x * x * 0.28;
      this.draw(this.box, oak, x, y, 0, 0.112, 0.012, 0.013, 0, x * 0.54);
      if (kind !== "market" && i % 4 === 0) {
        this.draw(this.lamp, kind === "blossom" ? 0xffacb7 : 0xffce68, x, y - 0.09, 0, 0.12, 0.14, 0.12);
      }
      if (i % 2) {
        const lamp = kind === "lanterns";
        this.draw(
          lamp ? this.lamp : this.cone,
          lamp ? 0xffbc41 : coats[i % 6]!,
          x,
          y - 0.084,
          0,
          0.142,
          0.182,
          0.114,
          Math.PI + 0.19 * Math.sin(t * 2 + i),
        );
      }
    }
    if (kind === "blossom" || kind === "harvest") {
      for (let i = 0; i < 32; i++) {
        const u = (t * 0.23 + i * 0.391) % 1;
        this.draw(
          this.ball,
          kind === "harvest" ? trim : i % 2 ? 0xff849c : ivory,
          Math.cos(i * 2.4 + u * 3) * 0.89,
          1.51 * (1 - u),
          Math.sin(i * 1.65 + u * tau) * 0.57,
          0.052,
          0.017,
          0.044,
          u * 9,
          i + u * 5,
        );
      }
    }
  }
}

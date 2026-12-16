import * as THREE from "#island-scene";
import { makeMesh } from "./threeModelParts.ts";
import type { PaintedMaterialBank } from "./threeTextures.ts";

// The apron and its course of coping stones share a single surface. The old
// border overlapped the cobbles by 3 cm and itself at all four corners.
// Coordinates below refer to a 512 px atlas with gutters for the mipmaps.
export function quayGeometry(): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], index: number[] = [];
  function vertex(x: number, y: number, z: number, u: number, v: number) {
    pos.push(x, y, z);
    uv.push(u / 512, 1 - v / 512);
  }
  const corners = [[-1, 1], [1, 1], [1, -1], [-1, -1]] as const;
  const lip = 1.463;
  for (const [x, z] of corners) vertex(x * lip, .45, z * lip, 200 + x * 192, 200 + z * 192);
  index.push(0, 1, 2, 0, 2, 3);

  // A cut bevel catches the sun, with a projecting lip above the tide line.
  const profile = [[lip,.45,401], [1.48,.433,404], [1.48,.376,413], [1.44,.357,417], [1.44,-.56,505]] as const;
  for (let side = 0; side < 4; side++) {
    for (let row = 1; row < profile.length; row++) {
      const start = pos.length / 3;
      for (const [radius, y, v] of [profile[row]!, profile[row - 1]!]) {
        for (const end of [0, 1]) {
          const [x, z] = corners[(side + end) % 4]!;
          vertex(x * radius, y, z * radius, 8 + end * 496, v);
        }
      }
      index.push(start, start+1, start+2, start+2, start+1, start+3);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

/** Lower timber landing beside the skiff, clear of the merchant berth. */
export function quayLanding(mats: PaintedMaterialBank) {
  const landing = new THREE.Group();
  landing.name = "kontor-landing";
  function timber(x: number, y: number, z: number, width: number, height: number, depth: number, mat = mats.woodDark) {
    const plank = makeMesh(new THREE.BoxGeometry(width, height, depth), mat);
    plank.position.set(x, y, z);
    landing.add(plank);
    return plank;
  }
  for (const x of [-1.46, -.51]) {
    timber(x, -.2, 1.94, .09, .11, .88);
    for (const z of [1.71, 2.26]) {
      timber(x, -.17, z, .094, .82, .094);
      timber(x, .155, z, .105, .055, .105, mats.copperPatina);
    }
  }
  timber(-.985, -.105, 2.01, .87, .084, .74, mats.woodPlank);
  timber(-.985, -.19, 2.322, 1.04, .075, .058);
  for (let i = 0; i < 4; i++) {
    timber(-.86, .296 - i * .105, 1.57 + i * .135, .46, .072, .132, mats.woodPlank);
  }
  for (const x of [-1.056, -.663]) {
    timber(x, .08, 1.765, .055, .073, .79).rotation.x = .66;
  }
  // Bound bales of sailcloth waiting for the lighter.
  for (const [y, mat] of [[.032, mats.pennantCream], [.223, mats.pennantRed]] as const) {
    timber(-1.27, y, 2.055, .284, .18, .335, mat);
    for (const z of [1.965, 2.145]) timber(-1.27, y, z, .291, .19, .023, mats.ropeHemp);
  }
  return landing;
}

/** Ship-local attachments follow the swell. The other end of each line
 * stays on its post even as the deck rolls under the gangplank. */
export function merchantMooring(ship: THREE.Group, mats: PaintedMaterialBank) {
  const berth = new THREE.Group();
  berth.name = "trader-mooring";
  berth.userData.animated = true;
  berth.visible = false;
  ship.add(berth);
  const plank = new THREE.Group();
  const board = makeMesh(new THREE.BoxGeometry(.37, .048, 1), mats.woodPlank);
  board.position.z = -.5;
  plank.add(board);
  for (const x of [-.174, .174]) {
    const edge = makeMesh(new THREE.BoxGeometry(.027, .076, 1), mats.woodDark);
    edge.position.set(x, .025, -.5);
    plank.add(edge);
  }
  const ties = [-1, 1].map(() => {
    const line = makeMesh(new THREE.CylinderGeometry(.017, .017, 1, 5), mats.ropeHemp, false, false);
    line.geometry.rotateX(Math.PI / 2);
    line.geometry.translate(0, 0, -.5);
    return line;
  });
  berth.add(plank, ...ties);
  plank.position.set(.56, .8, -.46);
  ties[0]!.position.set(-1.36, 1.09, -.43);
  ties[1]!.position.set(1.38, .92, -.31);
  const inverse = new THREE.Quaternion();
  const end = new THREE.Vector3(), forward = new THREE.Vector3(0, 0, -1);
  return (moored: boolean, centreX: number, centreZ: number, baseY: number) => {
    berth.visible = moored;
    if (!moored) return;
    inverse.copy(ship.quaternion).invert();
    function join(part: THREE.Object3D, x: number, y: number, z: number) {
      end.set(centreX + x, baseY + y, centreZ + z).sub(ship.position).applyQuaternion(inverse).sub(part.position);
      part.scale.z = end.length();
      part.quaternion.setFromUnitVectors(forward, end.normalize());
    }
    join(plank, -.86, -.03, 2.26);
    join(ties[0]!, -1.46, .14, 2.26);
    join(ties[1]!, -.08, .17, 1.26);
  };
}

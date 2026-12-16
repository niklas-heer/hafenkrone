import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { DynamicDrawUsage, FloatType, RGBAFormat } from "./base.ts";
import { BufferAttribute, BufferGeometry, Float32BufferAttribute } from "./geometry.ts";
import {
  DataTexture,
  LineBasicMaterial,
  MeshBasicMaterial,
  MeshDepthMaterial,
  MeshStandardMaterial,
  PointsMaterial,
} from "./materials.ts";
import { Color, Euler, Matrix4, Quaternion, Sphere, Vector2, Vector3 } from "./math.ts";
import {
  AmbientLight,
  Bone,
  Camera,
  DirectionalLight,
  DirectionalLightShadow,
  Fog,
  FogExp2,
  Group,
  HemisphereLight,
  InstancedMesh,
  Layers,
  Light,
  Line,
  LineLoop,
  LineSegments,
  Mesh,
  Object3D,
  OrthographicCamera,
  PerspectiveCamera,
  PointLight,
  Points,
  Scene,
  Skeleton,
  SkinnedMesh,
  Sprite,
} from "./scene.ts";

function expectArrayClose(actual: ArrayLike<number>, expected: ArrayLike<number>, digits = 5): void {
  expect(actual.length).toBe(expected.length);
  for (let i = 0; i < expected.length; i++) {
    expect(actual[i]).toBeCloseTo(expected[i]!, digits);
  }
}

function makeUnitBoxGeometry(): BufferGeometry {
  const geo = new BufferGeometry();
  geo.setAttribute(
    "position",
    new Float32BufferAttribute(
      [
        -0.5, -0.5, -0.5,
         0.5, -0.5, -0.5,
         0.5,  0.5, -0.5,
        -0.5,  0.5, -0.5,
        -0.5, -0.5,  0.5,
         0.5, -0.5,  0.5,
         0.5,  0.5,  0.5,
        -0.5,  0.5,  0.5,
      ],
      3,
    ),
  );
  geo.setIndex([
    0, 1, 2, 0, 2, 3,
    4, 6, 5, 4, 7, 6,
    0, 4, 5, 0, 5, 1,
    2, 6, 7, 2, 7, 3,
    0, 3, 7, 0, 7, 4,
    1, 5, 6, 1, 6, 2,
  ]);
  return geo;
}

describe("Layers", () => {
  it("matches Three.js bitmask semantics across channels 0..31", () => {
    const a = new Layers();
    const ref = new THREE.Layers();
    expect(a.mask).toBe(ref.mask);
    expect(a.isEnabled(0)).toBe(true);
    expect(a.isEnabled(1)).toBe(false);

    a.set(1);
    ref.set(1);
    expect(a.mask).toBe(ref.mask);
    expect(a.isEnabled(0)).toBe(false);
    expect(a.isEnabled(1)).toBe(true);

    a.enable(4);
    ref.enable(4);
    expect(a.mask).toBe(ref.mask);

    a.toggle(1);
    ref.toggle(1);
    expect(a.mask).toBe(ref.mask);

    a.disable(4);
    ref.disable(4);
    expect(a.mask).toBe(ref.mask);

    const b = new Layers();
    b.set(0);
    expect(a.test(b)).toBe(false);
    a.enableAll();
    ref.enableAll();
    expect(a.mask).toBe(ref.mask);
    expect(a.test(b)).toBe(true);
    expect(a.isEnabled(31)).toBe(true);

    a.disableAll();
    ref.disableAll();
    expect(a.mask).toBe(ref.mask);
    expect(a.test(b)).toBe(false);

    a.set(31);
    ref.set(31);
    expect(a.mask).toBe(ref.mask);
    expect(a.isEnabled(31)).toBe(true);
  });
});

describe("Object3D transforms, hierarchy, events, traversal and cloning", () => {
  it("keeps rotation and quaternion synchronized across Euler orders", () => {
    for (const order of ["XYZ", "YXZ", "ZYX"] as const) {
      const obj = new Object3D();
      const ref = new THREE.Object3D();

      obj.rotation.set(0.35, -1.1, 0.72, order);
      ref.rotation.set(0.35, -1.1, 0.72, order);
      expectArrayClose(
        [obj.quaternion.x, obj.quaternion.y, obj.quaternion.z, obj.quaternion.w],
        [ref.quaternion.x, ref.quaternion.y, ref.quaternion.z, ref.quaternion.w],
      );

      obj.quaternion.setFromAxisAngle(new Vector3(1, 2, -1).normalize(), 0.9);
      ref.quaternion.setFromAxisAngle(new THREE.Vector3(1, 2, -1).normalize(), 0.9);
      expectArrayClose(
        [obj.rotation.x, obj.rotation.y, obj.rotation.z],
        [ref.rotation.x, ref.rotation.y, ref.rotation.z],
      );
    }
  });

  it("matches Three.js for local/world transforms, rotate, translate and applyMatrix4", () => {
    const parent = new Group();
    const child = new Object3D();
    parent.add(child);
    parent.position.set(3, -2, 5);
    parent.rotation.set(0.2, 0.8, -0.3);
    parent.scale.set(1.5, 0.75, 2);

    child.position.set(-1, 4, 2);
    child.rotateX(0.4).rotateY(-0.6).rotateZ(0.25);
    child.translateX(1.2).translateY(-0.5).translateZ(2.3);
    child.rotateOnWorldAxis(new Vector3(0, 1, 0), 0.35);

    const refParent = new THREE.Group();
    const refChild = new THREE.Object3D();
    refParent.add(refChild);
    refParent.position.set(3, -2, 5);
    refParent.rotation.set(0.2, 0.8, -0.3);
    refParent.scale.set(1.5, 0.75, 2);

    refChild.position.set(-1, 4, 2);
    refChild.rotateX(0.4).rotateY(-0.6).rotateZ(0.25);
    refChild.translateX(1.2).translateY(-0.5).translateZ(2.3);
    refChild.rotateOnWorldAxis(new THREE.Vector3(0, 1, 0), 0.35);

    parent.updateMatrixWorld(true);
    refParent.updateMatrixWorld(true);
    expectArrayClose(child.matrix.elements, refChild.matrix.elements);
    expectArrayClose(child.matrixWorld.elements, refChild.matrixWorld.elements);

    const wp = child.getWorldPosition(new Vector3());
    const rwp = refChild.getWorldPosition(new THREE.Vector3());
    expectArrayClose([wp.x, wp.y, wp.z], [rwp.x, rwp.y, rwp.z]);

    const wq = child.getWorldQuaternion(new Quaternion());
    const rwq = refChild.getWorldQuaternion(new THREE.Quaternion());
    expectArrayClose([wq.x, wq.y, wq.z, wq.w], [rwq.x, rwq.y, rwq.z, rwq.w]);

    const ws = child.getWorldScale(new Vector3());
    const rws = refChild.getWorldScale(new THREE.Vector3());
    expectArrayClose([ws.x, ws.y, ws.z], [rws.x, rws.y, rws.z]);

    const wd = child.getWorldDirection(new Vector3());
    const rwd = refChild.getWorldDirection(new THREE.Vector3());
    expectArrayClose([wd.x, wd.y, wd.z], [rwd.x, rwd.y, rwd.z]);

    const pWorld = child.localToWorld(new Vector3(0.5, -1.5, 2.5));
    const rpWorld = refChild.localToWorld(new THREE.Vector3(0.5, -1.5, 2.5));
    expectArrayClose([pWorld.x, pWorld.y, pWorld.z], [rpWorld.x, rpWorld.y, rpWorld.z]);

    const pBack = child.worldToLocal(pWorld.clone());
    expectArrayClose([pBack.x, pBack.y, pBack.z], [0.5, -1.5, 2.5]);

    const m = new Matrix4().compose(
      new Vector3(2, -1, 0.5),
      new Quaternion().setFromEuler(new Euler(0.3, -0.4, 0.5)),
      new Vector3(1.1, 0.9, 1.2),
    );
    const rm = new THREE.Matrix4().fromArray(m.elements);
    child.applyMatrix4(m);
    refChild.applyMatrix4(rm);
    child.updateMatrix();
    refChild.updateMatrix();
    expectArrayClose(child.matrix.elements, refChild.matrix.elements);
  });

  it("matches Three.js lookAt for Object3D (+Z), Camera (-Z), and Light (-Z), including parented nodes", () => {
    const parent = new Group();
    parent.position.set(4, 2, -3);
    parent.rotation.set(0.25, -0.7, 0.15);
    const node = new Object3D();
    node.position.set(1, 3, 2);
    parent.add(node);
    node.lookAt(10, -1, 6);

    const refParent = new THREE.Group();
    refParent.position.set(4, 2, -3);
    refParent.rotation.set(0.25, -0.7, 0.15);
    const refNode = new THREE.Object3D();
    refNode.position.set(1, 3, 2);
    refParent.add(refNode);
    refNode.lookAt(10, -1, 6);

    parent.updateMatrixWorld(true);
    refParent.updateMatrixWorld(true);
    expectArrayClose(node.matrixWorld.elements, refNode.matrixWorld.elements);

    const cam = new PerspectiveCamera(42, 1.5, 0.35, 920);
    cam.position.set(12, 18, 22);
    cam.lookAt(5, 0.45, 7);
    cam.updateMatrixWorld();

    const refCam = new THREE.PerspectiveCamera(42, 1.5, 0.35, 920);
    refCam.position.set(12, 18, 22);
    refCam.lookAt(5, 0.45, 7);
    refCam.updateMatrixWorld();

    expectArrayClose(cam.matrixWorld.elements, refCam.matrixWorld.elements);
    expectArrayClose(cam.matrixWorldInverse.elements, refCam.matrixWorldInverse.elements);

    const dir = cam.getWorldDirection(new Vector3());
    const refDir = refCam.getWorldDirection(new THREE.Vector3());
    expectArrayClose([dir.x, dir.y, dir.z], [refDir.x, refDir.y, refDir.z]);
  });

  it("handles add, remove, removeFromParent, clear, attach and lifecycle events", () => {
    const a = new Group();
    const b = new Group();
    const child = new Object3D();
    const added = vi.fn();
    const removed = vi.fn();
    const childAdded = vi.fn();
    const childRemoved = vi.fn();

    child.addEventListener("added", added);
    child.addEventListener("removed", removed);
    a.addEventListener("childadded", childAdded);
    a.addEventListener("childremoved", childRemoved);

    a.add(a);
    expect(a.children).toHaveLength(0);

    a.add(child);
    expect(child.parent).toBe(a);
    expect(added).toHaveBeenCalledTimes(1);
    expect(childAdded).toHaveBeenCalledTimes(1);

    a.position.set(5, 2, -1);
    a.rotation.y = Math.PI / 3;
    child.position.set(1, 0, 2);
    child.rotation.z = 0.4;
    a.updateMatrixWorld(true);
    const worldBefore = child.matrixWorld.clone();

    b.position.set(-3, 4, 2);
    b.rotation.x = -0.5;
    b.scale.set(2, 2, 2);
    b.attach(child);
    expect(child.parent).toBe(b);
    expect(a.children).toHaveLength(0);
    expect(removed).toHaveBeenCalledTimes(1);
    expect(childRemoved).toHaveBeenCalledTimes(1);
    expect(added).toHaveBeenCalledTimes(2);
    expectArrayClose(child.matrixWorld.elements, worldBefore.elements, 4);

    child.removeFromParent();
    expect(child.parent).toBeNull();
    expect(b.children).toHaveLength(0);

    a.add(new Object3D(), new Object3D(), new Object3D());
    expect(a.children).toHaveLength(3);
    a.clear();
    expect(a.children).toHaveLength(0);
  });

  it("supports getObjectBy*, traverse, traverseVisible and traverseAncestors", () => {
    const root = new Group();
    root.name = "root";
    const visibleBranch = new Group();
    visibleBranch.name = "visible";
    const hiddenBranch = new Group();
    hiddenBranch.name = "hidden";
    hiddenBranch.visible = false;
    const leafA = new Object3D();
    leafA.name = "leaf";
    const leafB = new Object3D();
    leafB.name = "leaf";
    visibleBranch.add(leafA);
    hiddenBranch.add(leafB);
    root.add(visibleBranch, hiddenBranch);

    expect(root.getObjectById(leafB.id)).toBe(leafB);
    expect(root.getObjectByName("leaf")).toBe(leafA);
    expect(root.getObjectsByProperty("name", "leaf")).toEqual([leafA, leafB]);

    const all: string[] = [];
    root.traverse((o) => all.push(o.name));
    expect(all).toEqual(["root", "visible", "leaf", "hidden", "leaf"]);

    const vis: string[] = [];
    root.traverseVisible((o) => vis.push(o.name));
    expect(vis).toEqual(["root", "visible", "leaf"]);

    const ancestors: string[] = [];
    leafA.traverseAncestors((o) => ancestors.push(o.name));
    expect(ancestors).toEqual(["visible", "root"]);
  });

  it("respects matrixAutoUpdate, matrixWorldAutoUpdate and updateWorldMatrix", () => {
    const root = new Group();
    const frozen = new Group();
    const leaf = new Object3D();
    root.add(frozen);
    frozen.add(leaf);

    frozen.position.set(10, 0, 0);
    frozen.updateMatrix();
    frozen.matrixAutoUpdate = false;
    frozen.position.set(999, 0, 0);

    root.position.set(1, 2, 3);
    root.updateMatrixWorld();
    expectArrayClose(
      [frozen.matrixWorld.elements[12]!, frozen.matrixWorld.elements[13]!, frozen.matrixWorld.elements[14]!],
      [11, 2, 3],
    );

    const staticRoot = new Group();
    const staticChild = new Object3D();
    staticRoot.add(staticChild);
    staticChild.position.set(4, 5, 6);
    staticChild.matrixWorldAutoUpdate = false;
    staticRoot.updateMatrixWorld();
    expect(staticChild.matrixWorld.elements[12]).toBe(0);
    staticRoot.updateMatrixWorld(true);
    expect(staticChild.matrixWorld.elements[12]).toBe(0);
    staticChild.updateWorldMatrix(true, false);
    expect(staticChild.matrixWorld.elements[12]).toBe(0);
    staticChild.matrixWorldAutoUpdate = true;
    staticRoot.updateMatrixWorld(true);
    expect(staticChild.matrixWorld.elements[12]).toBe(4);

    // updateWorldMatrix(true, false) updates ancestors without touching siblings
    const top = new Group();
    const mid = new Group();
    const sibling = new Object3D();
    const target = new Object3D();
    top.add(mid, sibling);
    mid.add(target);
    top.position.set(2, 0, 0);
    mid.position.set(0, 3, 0);
    sibling.position.set(7, 8, 9);
    target.position.set(0, 0, 5);
    target.updateWorldMatrix(true, false);
    expectArrayClose(
      [target.matrixWorld.elements[12]!, target.matrixWorld.elements[13]!, target.matrixWorld.elements[14]!],
      [2, 3, 5],
    );
    expect(sibling.matrixWorld.elements[12]).toBe(0);
  });

  it("clones and copies deeply or shallowly with isolated userData", () => {
    const root = new Group();
    root.name = "house";
    root.position.set(1, 2, 3);
    root.rotation.set(0.1, 0.2, 0.3, "YXZ");
    root.layers.set(2);
    root.castShadow = true;
    root.receiveShadow = true;
    root.renderOrder = 5;
    root.userData = { buildingId: 42, nested: { ok: true }, fn: () => 1 };
    const depth = new MeshDepthMaterial();
    root.customDepthMaterial = depth;

    const child = new Mesh(makeUnitBoxGeometry(), new MeshStandardMaterial({ color: 0x336699 }));
    child.name = "roof";
    root.add(child);

    const deep = root.clone(true);
    expect(deep).not.toBe(root);
    expect(deep.id).not.toBe(root.id);
    expect(deep.name).toBe("house");
    expect(deep.rotation.order).toBe("YXZ");
    expect(deep.layers.mask).toBe(root.layers.mask);
    expect(deep.customDepthMaterial).toBe(depth);
    expect(deep.children).toHaveLength(1);
    expect(deep.children[0]).not.toBe(child);
    expect((deep.children[0] as Mesh).geometry).toBe(child.geometry);
    expect((deep.children[0] as Mesh).material).toBe(child.material);

    deep.userData.nested.ok = false;
    expect(root.userData.nested.ok).toBe(true);

    const shallow = root.clone(false);
    expect(shallow.children).toHaveLength(0);
  });
});

describe("Scene and FogExp2", () => {
  it("clones scene background, fog and overrides cleanly", () => {
    const scene = new Scene();
    scene.background = new Color(0x88bbee);
    scene.fog = new FogExp2(0x88bbee, 0.0064);
    const mat = new MeshBasicMaterial();
    scene.overrideMaterial = mat;
    scene.add(new Group());

    expect(scene.isScene).toBe(true);
    expect(scene.fog).toBeInstanceOf(FogExp2);
    expect(scene.fog.isFogExp2).toBe(true);
    expect(scene.fog.density).toBe(0.0064);

    const copy = scene.clone();
    expect(copy.background).toBeInstanceOf(Color);
    expect(copy.background).not.toBe(scene.background);
    expect((copy.background as Color).getHex()).toBe(0x88bbee);
    expect(copy.fog).toBeInstanceOf(FogExp2);
    expect(copy.fog).not.toBe(scene.fog);
    expect((copy.fog as FogExp2).density).toBe(0.0064);
    expect(copy.overrideMaterial).toBe(mat);
    expect(copy.children).toHaveLength(1);

    const linearFog = new Fog(0x112233, 10, 200);
    const linearClone = linearFog.clone();
    expect(linearClone).not.toBe(linearFog);
    expect(linearClone.near).toBe(10);
    expect(linearClone.far).toBe(200);
    expect(linearClone.color.getHex()).toBe(0x112233);
  });
});

describe("Camera, PerspectiveCamera and OrthographicCamera", () => {
  it("matches Three.js PerspectiveCamera projection, viewSize, focal length and view offsets", () => {
    const cam = new PerspectiveCamera(42, 16 / 9, 0.35, 920);
    const ref = new THREE.PerspectiveCamera(42, 16 / 9, 0.35, 920);

    expect(cam).toBeInstanceOf(Camera);
    expect(cam.isCamera).toBe(true);
    expect(cam.isPerspectiveCamera).toBe(true);
    expectArrayClose(cam.projectionMatrix.elements, ref.projectionMatrix.elements);
    expectArrayClose(cam.projectionMatrixInverse.elements, ref.projectionMatrixInverse.elements);

    expect(cam.getEffectiveFOV()).toBeCloseTo(ref.getEffectiveFOV(), 6);
    expect(cam.getFilmWidth()).toBeCloseTo(ref.getFilmWidth(), 6);
    expect(cam.getFilmHeight()).toBeCloseTo(ref.getFilmHeight(), 6);
    expect(cam.getFocalLength()).toBeCloseTo(ref.getFocalLength(), 6);

    const size = cam.getViewSize(25, new Vector2());
    const refSize = ref.getViewSize(25, new THREE.Vector2());
    expectArrayClose([size.x, size.y], [refSize.x, refSize.y]);

    cam.zoom = 1.75;
    cam.filmOffset = 4.2;
    cam.updateProjectionMatrix();
    ref.zoom = 1.75;
    ref.filmOffset = 4.2;
    ref.updateProjectionMatrix();
    expectArrayClose(cam.projectionMatrix.elements, ref.projectionMatrix.elements);

    cam.setViewOffset(1920, 1080, 320, 180, 640, 360);
    ref.setViewOffset(1920, 1080, 320, 180, 640, 360);
    expectArrayClose(cam.projectionMatrix.elements, ref.projectionMatrix.elements);
    expectArrayClose(cam.projectionMatrixInverse.elements, ref.projectionMatrixInverse.elements);

    const offsetSize = cam.getViewSize(18, new Vector2());
    const refOffsetSize = ref.getViewSize(18, new THREE.Vector2());
    expectArrayClose([offsetSize.x, offsetSize.y], [refOffsetSize.x, refOffsetSize.y]);

    cam.clearViewOffset();
    ref.clearViewOffset();
    expectArrayClose(cam.projectionMatrix.elements, ref.projectionMatrix.elements);

    cam.setFocalLength(50);
    ref.setFocalLength(50);
    expect(cam.fov).toBeCloseTo(ref.fov, 6);
    expectArrayClose(cam.projectionMatrix.elements, ref.projectionMatrix.elements);

    const cloned = cam.clone();
    expect(cloned).toBeInstanceOf(PerspectiveCamera);
    expect(cloned.fov).toBe(cam.fov);
    expect(cloned.zoom).toBe(cam.zoom);
    expectArrayClose(cloned.projectionMatrix.elements, cam.projectionMatrix.elements);
  });

  it("matches Three.js OrthographicCamera projection, zoom and view offsets", () => {
    const cam = new OrthographicCamera(-26, 26, 26, -26, 2, 110);
    const ref = new THREE.OrthographicCamera(-26, 26, 26, -26, 2, 110);

    expect(cam).toBeInstanceOf(Camera);
    expect(cam.isOrthographicCamera).toBe(true);
    expectArrayClose(cam.projectionMatrix.elements, ref.projectionMatrix.elements);
    expectArrayClose(cam.projectionMatrixInverse.elements, ref.projectionMatrixInverse.elements);

    cam.zoom = 2.5;
    cam.updateProjectionMatrix();
    ref.zoom = 2.5;
    ref.updateProjectionMatrix();
    expectArrayClose(cam.projectionMatrix.elements, ref.projectionMatrix.elements);

    cam.setViewOffset(1024, 1024, 128, 256, 512, 512);
    ref.setViewOffset(1024, 1024, 128, 256, 512, 512);
    expectArrayClose(cam.projectionMatrix.elements, ref.projectionMatrix.elements);

    cam.clearViewOffset();
    ref.clearViewOffset();
    expectArrayClose(cam.projectionMatrix.elements, ref.projectionMatrix.elements);
  });
});

describe("InstancedMesh", () => {
  it("matches Three.js for matrices, lazy colors, bounding box/sphere and cloning", () => {
    const geo = makeUnitBoxGeometry();
    const mat = new MeshStandardMaterial({ color: 0xffffff });
    const inst = new InstancedMesh(geo, mat, 4);

    const refGeo = new THREE.BoxGeometry(1, 1, 1);
    const refInst = new THREE.InstancedMesh(refGeo, new THREE.MeshStandardMaterial(), 4);

    expect(inst.isInstancedMesh).toBe(true);
    expect(inst.isMesh).toBe(true);
    expect(inst.instanceColor).toBeNull();
    inst.instanceMatrix.setUsage(DynamicDrawUsage);

    const transforms = [
      new Matrix4().makeTranslation(2, 0, -3),
      new Matrix4().compose(new Vector3(-4, 5, 1), new Quaternion().setFromEuler(new Euler(0.4, 0.7, -0.2)), new Vector3(2, 1, 3)),
      new Matrix4().makeTranslation(0, -2, 4),
    ];
    inst.count = transforms.length;
    refInst.count = transforms.length;

    transforms.forEach((m, i) => {
      inst.setMatrixAt(i, m);
      refInst.setMatrixAt(i, new THREE.Matrix4().fromArray(m.elements));
      inst.setColorAt(i, new Color(0.2 * (i + 1), 0.3 * (i + 1), 0.1 * (i + 1)));
    });

    expect(inst.instanceColor).not.toBeNull();
    expect(inst.instanceColor!.count).toBe(4);

    const outMat = new Matrix4();
    inst.getMatrixAt(1, outMat);
    expectArrayClose(outMat.elements, transforms[1]!.elements);

    const outCol = new Color();
    inst.getColorAt(2, outCol);
    expectArrayClose([outCol.r, outCol.g, outCol.b], [0.6, 0.9, 0.3]);

    inst.computeBoundingBox();
    refInst.computeBoundingBox();
    expectArrayClose(
      [inst.boundingBox!.min.x, inst.boundingBox!.min.y, inst.boundingBox!.min.z],
      [refInst.boundingBox!.min.x, refInst.boundingBox!.min.y, refInst.boundingBox!.min.z],
      4,
    );
    expectArrayClose(
      [inst.boundingBox!.max.x, inst.boundingBox!.max.y, inst.boundingBox!.max.z],
      [refInst.boundingBox!.max.x, refInst.boundingBox!.max.y, refInst.boundingBox!.max.z],
      4,
    );

    inst.computeBoundingSphere();
    refInst.computeBoundingSphere();
    expectArrayClose(
      [inst.boundingSphere!.center.x, inst.boundingSphere!.center.y, inst.boundingSphere!.center.z],
      [refInst.boundingSphere!.center.x, refInst.boundingSphere!.center.y, refInst.boundingSphere!.center.z],
      3,
    );
    expect(inst.boundingSphere!.radius).toBeCloseTo(refInst.boundingSphere!.radius, 3);

    const clone = inst.clone();
    expect(clone).toBeInstanceOf(InstancedMesh);
    expect(clone.count).toBe(3);
    expect(clone.instanceMatrix).not.toBe(inst.instanceMatrix);
    expect(clone.instanceColor).not.toBe(inst.instanceColor);
    const clonedMat = new Matrix4();
    clone.getMatrixAt(1, clonedMat);
    expectArrayClose(clonedMat.elements, transforms[1]!.elements);

    const onDispose = vi.fn();
    inst.addEventListener("dispose", onDispose);
    inst.dispose();
    expect(onDispose).toHaveBeenCalledOnce();
  });
});

describe("Skeleton, Bone and SkinnedMesh", () => {
  it("supports custom DataTexture Skeleton subclasses (LimbPalette pattern)", () => {
    class CustomPalette extends Skeleton {
      readonly tex: DataTexture;
      constructor() {
        super([], []);
        this.tex = new DataTexture(new Float32Array(16 * 4), 16, 1, RGBAFormat, FloatType);
        this.boneTexture = this.tex;
      }
      override update(): void {}
    }

    const palette = new CustomPalette();
    const mesh = new SkinnedMesh(makeUnitBoxGeometry(), new MeshStandardMaterial());
    mesh.bind(palette, new Matrix4());
    mesh.boundingSphere = new Sphere(new Vector3(), Infinity);

    expect(mesh.isSkinnedMesh).toBe(true);
    expect(mesh.skeleton).toBe(palette);
    expect(mesh.skeleton.boneTexture).toBe(palette.tex);

    const onDispose = vi.fn();
    palette.tex.addEventListener("dispose", onDispose);
    palette.dispose();
    expect(onDispose).toHaveBeenCalledOnce();
    expect(palette.boneTexture).toBeNull();
  });

  it("matches Three.js SkinnedMesh bone transforms, bind modes, pose and bounds", () => {
    const geo = new BufferGeometry();
    geo.setAttribute("position", new Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 2, 0], 3));
    geo.setAttribute("skinIndex", new BufferAttribute(new Uint16Array([0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]), 4));
    geo.setAttribute("skinWeight", new Float32BufferAttribute([2, 0, 0, 0, 0.5, 0.5, 0, 0, 1, 0, 0, 0], 4));

    const rootBone = new Bone();
    rootBone.name = "root";
    const childBone = new Bone();
    childBone.name = "tip";
    childBone.position.set(0, 1, 0);
    rootBone.add(childBone);
    rootBone.updateMatrixWorld(true);

    const skeleton = new Skeleton([rootBone, childBone]);
    expect(skeleton.getBoneByName("tip")).toBe(childBone);

    const mesh = new SkinnedMesh(geo, new MeshStandardMaterial());
    mesh.add(rootBone);
    mesh.bind(skeleton);
    mesh.normalizeSkinWeights();
    expect(geo.getAttribute("skinWeight").getX(0)).toBeCloseTo(1, 6);

    childBone.rotation.z = Math.PI / 2;
    mesh.updateMatrixWorld(true);
    skeleton.computeBoneTexture();
    skeleton.update();
    expect(skeleton.boneTexture).not.toBeNull();

    // Parity against Three.js
    const refGeo = new THREE.BufferGeometry();
    refGeo.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 2, 0], 3));
    refGeo.setAttribute("skinIndex", new THREE.Uint16BufferAttribute([0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4));
    refGeo.setAttribute("skinWeight", new THREE.Float32BufferAttribute([2, 0, 0, 0, 0.5, 0.5, 0, 0, 1, 0, 0, 0], 4));
    const refRoot = new THREE.Bone();
    const refChild = new THREE.Bone();
    refChild.position.set(0, 1, 0);
    refRoot.add(refChild);
    refRoot.updateMatrixWorld(true);
    const refSkel = new THREE.Skeleton([refRoot, refChild]);
    const refMesh = new THREE.SkinnedMesh(refGeo, new THREE.MeshStandardMaterial());
    refMesh.add(refRoot);
    refMesh.bind(refSkel);
    refMesh.normalizeSkinWeights();
    refChild.rotation.z = Math.PI / 2;
    refMesh.updateMatrixWorld(true);
    refSkel.update();

    const p = mesh.applyBoneTransform(2, new Vector3(0, 2, 0));
    const rp = refMesh.applyBoneTransform(2, new THREE.Vector3(0, 2, 0));
    expectArrayClose([p.x, p.y, p.z], [rp.x, rp.y, rp.z]);

    mesh.computeBoundingBox();
    refMesh.computeBoundingBox();
    expectArrayClose(
      [mesh.boundingBox!.min.x, mesh.boundingBox!.min.y, mesh.boundingBox!.min.z],
      [refMesh.boundingBox!.min.x, refMesh.boundingBox!.min.y, refMesh.boundingBox!.min.z],
    );
    expectArrayClose(
      [mesh.boundingBox!.max.x, mesh.boundingBox!.max.y, mesh.boundingBox!.max.z],
      [refMesh.boundingBox!.max.x, refMesh.boundingBox!.max.y, refMesh.boundingBox!.max.z],
    );

    mesh.pose();
    expectArrayClose([childBone.position.x, childBone.position.y, childBone.position.z], [0, 1, 0]);
    expectArrayClose([childBone.rotation.x, childBone.rotation.y, childBone.rotation.z], [0, 0, 0]);
    skeleton.dispose();
  });
});

describe("Line, LineSegments, LineLoop, Points and Sprite", () => {
  it("computes line distances matching Three.js and preserves material types", () => {
    const pts = [0, 0, 0, 3, 0, 0, 3, 4, 0, 3, 4, 12];
    const lineGeo = new BufferGeometry();
    lineGeo.setAttribute("position", new Float32BufferAttribute(pts, 3));
    const lineMat = new LineBasicMaterial({ color: 0xfff8e4 });
    const line = new Line(lineGeo, lineMat);
    line.computeLineDistances();

    const refLineGeo = new THREE.BufferGeometry();
    refLineGeo.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    const refLine = new THREE.Line(refLineGeo);
    refLine.computeLineDistances();

    expect(line.isLine).toBe(true);
    expectArrayClose(
      line.geometry.getAttribute("lineDistance").array,
      refLine.geometry.getAttribute("lineDistance").array,
    );

    const segGeo = new BufferGeometry();
    segGeo.setAttribute("position", new Float32BufferAttribute(pts, 3));
    const seg = new LineSegments(segGeo, lineMat);
    seg.computeLineDistances();

    const refSegGeo = new THREE.BufferGeometry();
    refSegGeo.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    const refSeg = new THREE.LineSegments(refSegGeo);
    refSeg.computeLineDistances();

    expect(seg.isLineSegments).toBe(true);
    expect(seg).toBeInstanceOf(Line);
    expectArrayClose(
      seg.geometry.getAttribute("lineDistance").array,
      refSeg.geometry.getAttribute("lineDistance").array,
    );

    const loop = new LineLoop(segGeo, lineMat);
    expect(loop.isLineLoop).toBe(true);
    expect(loop).toBeInstanceOf(Line);

    const pGeo = new BufferGeometry().setFromPoints([new Vector3(1, 2, 3), new Vector3(4, 5, 6)]);
    const pMat = new PointsMaterial({ size: 23, sizeAttenuation: false });
    const points = new Points(pGeo, pMat);
    expect(points.isPoints).toBe(true);
    expect(points.material.size).toBe(23);
    expect(points.clone().geometry).toBe(pGeo);

    const sprite = new Sprite();
    expect(sprite.isSprite).toBe(true);
    expect(sprite.center.x).toBe(0.5);
    expect(sprite.center.y).toBe(0.5);
    sprite.center.set(0.25, 0.75);
    const clonedSprite = sprite.clone();
    expect(clonedSprite.center.x).toBe(0.25);
    expect(clonedSprite.center.y).toBe(0.75);
  });
});

describe("Lights and DirectionalLightShadow", () => {
  it("matches Three.js defaults and shadow matrix projection", () => {
    const ambient = new AmbientLight(0x404040, 0.5);
    expect(ambient).toBeInstanceOf(Light);
    expect(ambient.isLight).toBe(true);
    expect(ambient.isAmbientLight).toBe(true);

    const hemi = new HemisphereLight(0xeef7ff, 0x7c914f, 0.96);
    expect(hemi.isHemisphereLight).toBe(true);
    expect(hemi.groundColor.getHex()).toBe(0x7c914f);
    expectArrayClose([hemi.position.x, hemi.position.y, hemi.position.z], [0, 1, 0]);

    const point = new PointLight(0xffcb6b, 1.5, 15, 1.7);
    expect(point.isPointLight).toBe(true);
    expect(point.distance).toBe(15);
    expect(point.decay).toBe(1.7);
    expect(point.power).toBeCloseTo(1.5 * 4 * Math.PI, 6);
    point.power = 4 * Math.PI * 2;
    expect(point.intensity).toBeCloseTo(2, 6);

    const sun = new DirectionalLight(0xfff0d2, 2.05);
    const refSun = new THREE.DirectionalLight(0xfff0d2, 2.05);
    expect(sun.isDirectionalLight).toBe(true);
    expect(sun.shadow).toBeInstanceOf(DirectionalLightShadow);
    expect(sun.shadow.camera).toBeInstanceOf(OrthographicCamera);
    expectArrayClose([sun.position.x, sun.position.y, sun.position.z], [0, 1, 0]);
    expect(sun.shadow.camera.left).toBe(refSun.shadow.camera.left);
    expect(sun.shadow.camera.right).toBe(refSun.shadow.camera.right);
    expect(sun.shadow.camera.near).toBe(refSun.shadow.camera.near);
    expect(sun.shadow.camera.far).toBe(refSun.shadow.camera.far);
    expect(sun.shadow.mapSize.x).toBe(512);
    expect(sun.shadow.mapSize.y).toBe(512);

    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -26;
    sun.shadow.camera.right = 26;
    sun.shadow.camera.top = 26;
    sun.shadow.camera.bottom = -26;
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 110;
    sun.shadow.camera.updateProjectionMatrix();
    sun.position.set(82, 34, 48);
    sun.target.position.set(64, 0.45, 64);
    sun.updateMatrixWorld();
    sun.target.updateMatrixWorld();
    sun.shadow.updateMatrices(sun);

    refSun.shadow.mapSize.set(2048, 2048);
    refSun.shadow.camera.left = -26;
    refSun.shadow.camera.right = 26;
    refSun.shadow.camera.top = 26;
    refSun.shadow.camera.bottom = -26;
    refSun.shadow.camera.near = 2;
    refSun.shadow.camera.far = 110;
    refSun.shadow.camera.updateProjectionMatrix();
    refSun.position.set(82, 34, 48);
    refSun.target.position.set(64, 0.45, 64);
    refSun.updateMatrixWorld();
    refSun.target.updateMatrixWorld();
    refSun.shadow.updateMatrices(refSun);

    expectArrayClose(sun.shadow.camera.matrixWorld.elements, refSun.shadow.camera.matrixWorld.elements);
    expectArrayClose(sun.shadow.camera.projectionMatrix.elements, refSun.shadow.camera.projectionMatrix.elements);
    expectArrayClose(sun.shadow.matrix.elements, refSun.shadow.matrix.elements);

    const crate = new Vector3(64, 0.5, 64).applyMatrix4(sun.shadow.matrix);
    const refCrate = new THREE.Vector3(64, 0.5, 64).applyMatrix4(refSun.shadow.matrix);
    expectArrayClose([crate.x, crate.y, crate.z], [refCrate.x, refCrate.y, refCrate.z]);

    const clonedSun = sun.clone();
    expect(clonedSun.target).not.toBe(sun.target);
    expect(clonedSun.shadow).not.toBe(sun.shadow);
    expect(clonedSun.shadow.camera).not.toBe(sun.shadow.camera);
    expectArrayClose(clonedSun.shadow.matrix.elements, sun.shadow.matrix.elements);
  });
});

describe("Scene update scalability", () => {
  it("updates a deep and wide 1,000-node island hierarchy accurately", () => {
    const scene = new Scene();
    const buildings = new Group();
    buildings.position.set(10, 0, -5);
    scene.add(buildings);

    for (let i = 0; i < 250; i++) {
      const root = new Group();
      root.position.set(i % 25, 0, Math.floor(i / 25));
      root.rotation.y = (i % 4) * (Math.PI / 2);
      for (let j = 0; j < 3; j++) {
        const part = new Object3D();
        part.position.set(0, j + 1, 0);
        root.add(part);
      }
      buildings.add(root);
    }

    scene.updateMatrixWorld(true);
    let visited = 0;
    scene.traverse(() => {
      visited++;
    });
    expect(visited).toBe(1 + 1 + 250 * 4);

    const sampleLeaf = buildings.children[13]!.children[2]!;
    const pos = sampleLeaf.getWorldPosition(new Vector3());
    expectArrayClose([pos.x, pos.y, pos.z], [23, 3, -5]);
  });
});

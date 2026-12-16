import * as T from "three";

// One low-poly body per instance. The joint tag holds the local pivot, swing
// direction and clothing swatch. Retain the game's full rig at street level.
function figure() {
  const geo = new T.InstancedBufferGeometry();
  const positions = [], tags = [], faces = [];
  function part(x, y, height, width, depth, taper, sides, swatch, swing = 0) {
    const start = positions.length / 3;
    for (let ring = 0; ring < 2; ring++) {
      const k = (ring ? taper : 1) / Math.cos(Math.PI / sides);
      for (let i = 0; i < sides; i++) {
        const theta = (i + 0.5) * 2 * Math.PI / sides;
        positions.push(x + Math.cos(theta) * width * k, y + height * ring, Math.sin(theta) * depth * k);
        tags.push(y + height, swing, swatch);
      }
    }
    for (let i = 0; i < sides; i++) {
      const a = start + i, b = start + (i + 1) % sides;
      faces.push(a, a + sides, b, b, a + sides, b + sides);
    }
    for (let i = 1; i < sides - 1; i++) {
      faces.push(start, start + i, start + i + 1);
      faces.push(start + sides, start + sides + i + 1, start + sides + i);
    }
  }
  for (const side of [-1, 1]) {
    part(0.031 * side, 0.006, 0.123, 0.023, 0.032, 1.1, 4, 3, side);
    part(0.073 * side, 0.133, 0.124, 0.02, 0.025, 1.18, 4, 0, -side);
  }
  part(0, 0.095, 0.169, 0.069, 0.057, 0.89, 6, 0);
  part(0, 0.259, 0.083, 0.049, 0.05, 1.05, 6, 1);
  part(0, 0.329, 0.049, 0.072, 0.071, 0.67, 6, 2);
  geo.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  geo.setAttribute("joint", new T.Float32BufferAttribute(tags, 3));
  geo.setIndex(faces);
  geo.computeVertexNormals();
  return geo;
}

const stride = 12;
const prelude = `
attribute vec3 joint;
attribute vec4 originYaw;
attribute vec4 shapePhase;
attribute vec4 wardrobe;
varying vec3 cloth;
vec3 dye(float value) {
  uint word = uint(value);
  vec3 srgb = vec3((uvec3(word) >> uvec3(16, 8, 0)) & uvec3(255)) / 255.;
  return mix(srgb / 12.92, pow((srgb + .055) / 1.055, vec3(2.4)), step(vec3(.04045), srgb));
}
`;
const pose = `
  float phase = shapePhase.z;
  float stride = shapePhase.w;
  float angle = joint.y * sin(phase) * .55 * stride;
  float ca = cos(angle), sa = sin(angle);
  vec3 transformed = position;
  transformed.y -= joint.x;
  transformed.yz = mat2(ca, sa, -sa, ca) * transformed.yz;
  transformed.y += joint.x;
  if (joint.x > .15) transformed.y += .008 * abs(cos(phase)) * stride;
  transformed *= shapePhase.xyx;
  float s = sin(originYaw.w), c = cos(originYaw.w);
  transformed.xz = mat2(c, -s, s, c) * transformed.xz;
  transformed += originYaw.xyz;
  cloth = dye(wardrobe[int(joint.z)]);
`;

export function animatedWalkers(group, stats) {
  const material = new T.MeshLambertMaterial({ flatShading: true });
  material.customProgramCacheKey = () => "grove-walker-v1";
  material.onBeforeCompile = shader => {
    shader.vertexShader = prelude + shader.vertexShader.replace("#include <begin_vertex>", pose);
    shader.fragmentShader = "varying vec3 cloth;\n" + shader.fragmentShader.replace(
      "#include <color_fragment>", "diffuseColor.rgb *= cloth;");
  };
  let used = 0, mesh, buffer;
  function allocate(size) {
    const geometry = figure();
    const next = new T.InstancedInterleavedBuffer(new Float32Array(size * stride), stride);
    next.setUsage(T.DynamicDrawUsage);
    for (const [i, attr] of ["originYaw", "shapePhase", "wardrobe"].entries()) {
      geometry.setAttribute(attr, new T.InterleavedBufferAttribute(next, 4, 4 * i));
    }
    if (mesh) {
      next.array.set(buffer.array);
      group.remove(mesh);
      mesh.geometry.dispose();
    }
    buffer = next;
    mesh = new T.Mesh(geometry, material);
    mesh.name = "grove-walkers";
    mesh.frustumCulled = false; // The game's camera and shadow frusta already selected these people.
    mesh.receiveShadow = true;
    mesh.visible = false;
    group.add(mesh);
  }
  return {
    begin() { used = 0; },
    add(person, ground) {
      if (!buffer || used === buffer.count) allocate(buffer ? buffer.count * 2 : 128);
      const a = person.appearance, data = buffer.array;
      let i = used++ * stride;
      data[i++] = person.x;
      data[i++] = ground;
      data[i++] = person.z;
      data[i++] = person.yaw;
      data[i++] = a.buildScale;
      data[i++] = a.heightScale;
      data[i++] = person.gaitPhase;
      data[i++] = Math.min(1, person.speed * .75);
      data[i++] = a.garmentColor;
      data[i++] = a.skinColor;
      data[i++] = a.hatStyle === null ? a.hairColor : a.hatColor;
      data[i] = a.legColor;
    },
    end() {
      stats.walkers = used;
      stats.uploadBytes = used * stride * 4;
      if (!mesh) return;
      mesh.visible = used > 0;
      mesh.geometry.instanceCount = used;
      if (used) {
        buffer.clearUpdateRanges();
        buffer.addUpdateRange(0, used * stride);
        buffer.needsUpdate = true;
      }
    },
    dispose() {
      if (mesh) {
        group.remove(mesh);
        mesh.geometry.dispose();
      }
      material.dispose();
    },
  };
}

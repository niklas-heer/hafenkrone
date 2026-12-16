import * as THREE from "three";
import {
  MeshBasicNodeMaterial,
  MeshStandardNodeMaterial,
} from "three/webgpu";
import {
  Fn,
  If,
  attribute,
  cameraPosition,
  clamp,
  diffuseColor,
  dot,
  exp,
  float,
  floor,
  fract,
  instanceColor,
  int,
  inverse,
  ivec2,
  length,
  mat3,
  mat4,
  materialColor,
  materialEmissive,
  materialOpacity,
  max,
  min,
  mix,
  normalLocal,
  normalView,
  normalize,
  positionLocal,
  positionView,
  positionViewDirection,
  positionWorld,
  pow,
  sin,
  smoothstep,
  subBuild,
  texture,
  textureSize,
  transpose,
  uniform,
  uv,
  varying,
  vec2,
  vec3,
  vec4,
  vertexColor,
  vertexStage,
} from "three/tsl";

// Shared procedural value noise matching GLSL_NOISE_HELPERS in src/render/threeTerrainShaders.ts.
const hkHash21 = Fn(([pIn]) => {
  const p = fract(pIn.mul(vec2(123.34, 456.21))).toVar();
  p.addAssign(dot(p, p.add(45.32)));
  return fract(p.x.mul(p.y));
});

const hkValueNoise = Fn(([p]) => {
  const i = floor(p);
  const f = fract(p);
  const u = f.mul(f).mul(float(3.0).sub(f.mul(2.0)));
  const a = hkHash21(i);
  const b = hkHash21(i.add(vec2(1.0, 0.0)));
  const c = hkHash21(i.add(vec2(0.0, 1.0)));
  const d = hkHash21(i.add(vec2(1.0, 1.0)));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
});

const hkReflection = Fn(([delta, sight, reach, ripple]) => {
  const along = dot(delta, sight);
  const across = dot(delta, vec2(sight.y.negate(), sight.x)).add(ripple.mul(0.62));
  const width = float(0.17).add(max(0.0, along).mul(0.14));
  return float(1.0)
    .sub(smoothstep(0.0, width, across.abs()))
    .mul(smoothstep(-0.4, 0.15, along))
    .mul(float(1.0).sub(smoothstep(0.3, reach, along)));
});

function copyCommonProps(target, source) {
  target.name = source.name;
  target.side = source.side;
  target.transparent = source.transparent;
  target.opacity = source.opacity;
  target.depthTest = source.depthTest;
  target.depthWrite = source.depthWrite;
  target.blending = source.blending;
  target.fog = source.fog;
  target.toneMapped = source.toneMapped;
  target.alphaTest = source.alphaTest;
  target.polygonOffset = source.polygonOffset;
  target.polygonOffsetFactor = source.polygonOffsetFactor;
  target.polygonOffsetUnits = source.polygonOffsetUnits;
  if (source.color && target.color) target.color.copy(source.color);
  if (source.emissive && target.emissive) target.emissive.copy(source.emissive);
  if ("emissiveIntensity" in source && "emissiveIntensity" in target) {
    target.emissiveIntensity = source.emissiveIntensity;
  }
  if ("roughness" in source && "roughness" in target) target.roughness = source.roughness;
  if ("metalness" in source && "metalness" in target) target.metalness = source.metalness;
  if ("bumpMap" in source && "bumpMap" in target) target.bumpMap = source.bumpMap;
  if ("bumpScale" in source && "bumpScale" in target) target.bumpScale = source.bumpScale;
  if ("flatShading" in source && "flatShading" in target) target.flatShading = source.flatShading;
}

/**
 * TSL replacement for applyTerrainSurfaceShader (src/render/threeTerrainShaders.ts).
 */
export function createTerrainNodeMaterial(source, { seed, groundWear, paving }) {
  const mat = new MeshStandardNodeMaterial();
  copyCommonProps(mat, source);
  // Vertex colors are applied inside colorNode so yard paving replaces grass color after vertex tinting.
  mat.vertexColors = false;
  mat.map = null;

  const seedOffX = ((Math.imul(seed, 2654435761) >>> 0) % 1024) * 0.0625;
  const seedOffZ = ((Math.imul(seed ^ 0x9e3779b9, 2246822519) >>> 0) % 1024) * 0.0625;
  const uSeedOffset = uniform(new THREE.Vector2(seedOffX, seedOffZ));
  const uIslandSize = uniform(new THREE.Vector2(groundWear.image.width, groundWear.image.height));
  const terrainMap = source.map;
  const pavingTex = paving ?? terrainMap;

  const vTerrainMask = varying(attribute("aTerrainMask", "vec4"), "vTerrainMask");
  const vTerrainWash = varying(
    vertexStage(
      Fn(() => {
        const hkGround = positionWorld.xz.add(uSeedOffset);
        const hkRotX = hkGround.x.mul(0.7986355).add(hkGround.y.mul(0.6018150));
        const hkRotY = hkGround.x.mul(-0.6018150).add(hkGround.y.mul(0.7986355));
        const hkGroundRot = vec2(hkRotX, hkRotY);
        return vec3(
          hkValueNoise(hkGround.mul(0.085)),
          hkValueNoise(hkGround.mul(0.14)),
          hkValueNoise(hkGroundRot.mul(0.36).add(vec2(5.3, 2.7))),
        );
      })(),
    ),
    "vTerrainWash",
  );

  mat.colorNode = Fn(() => {
    const hkWp = positionWorld.xz.add(uSeedOffset);
    // GLSL column-major mat2(0.7986355, -0.6018150, 0.6018150, 0.7986355) * hkWp
    const hkWpRot = vec2(
      hkWp.x.mul(0.7986355).add(hkWp.y.mul(0.6018150)),
      hkWp.x.mul(-0.6018150).add(hkWp.y.mul(0.7986355)),
    );

    const hkViewDist = positionView.z.negate();
    const hkDetailFade = float(1.0).sub(smoothstep(44.0, 128.0, hkViewDist));
    const hkMacroFade = float(1.0).sub(smoothstep(88.0, 210.0, hkViewDist));

    const hkUvA = hkWp.div(10.5);
    const hkUvB = hkWpRot.div(23.5).add(vec2(0.37, 0.71));
    const hkTileMix = smoothstep(0.22, 0.78, vTerrainWash.x);
    const hkSampleA = texture(terrainMap, hkUvA).rgb;
    const hkSampleB = texture(terrainMap, hkUvB).rgb;
    const sampled = mix(hkSampleA, hkSampleB, hkTileMix).toVar();
    sampled.assign(mix(sampled, vec3(0.79), smoothstep(56.0, 145.0, hkViewDist).mul(0.42)));

    const hkWet = clamp(vTerrainMask.x, 0.0, 1.0);
    const hkSand = clamp(vTerrainMask.y, 0.0, 1.0);
    const hkRock = clamp(vTerrainMask.z, 0.0, 1.0);
    const hkForest = clamp(vTerrainMask.w, 0.0, 1.0);
    const hkMeadow = clamp(float(1.0).sub(hkSand).sub(hkRock.mul(0.9)), 0.0, 1.0);

    const hkMacroA = vTerrainWash.y;
    const hkMacroB = vTerrainWash.z;
    const hkMicro = hkValueNoise(hkWp.mul(1.65).add(vec2(hkMacroA.mul(0.8), hkMacroB.mul(-0.8))));
    const hkTurf = hkValueNoise(
      vec2(hkWp.x.mul(3.9).add(hkMacroA.mul(1.3)), hkWp.y.mul(5.2).sub(hkMacroB.mul(1.3))),
    );

    const hkMeadowGrain = hkMacroA.mul(0.52).add(hkMacroB.mul(0.48)).sub(0.5).mul(0.32).mul(hkMacroFade)
      .add(hkMicro.sub(0.5).mul(0.17).mul(hkDetailFade))
      .add(hkTurf.sub(0.5).mul(0.14).mul(hkDetailFade));
    const hkForestGrain = hkMicro.sub(0.5).mul(0.11).add(hkTurf.sub(0.5).mul(0.07)).mul(hkDetailFade).mul(hkForest);
    const hkWarmShift = hkMacroB.sub(0.5).mul(0.24).mul(hkMeadow).mul(hkMacroFade);
    const hkMeadowTint = vec3(
      float(1.0).add(hkMeadowGrain).add(hkWarmShift).sub(hkForestGrain.mul(0.4)),
      float(0.89).add(hkMeadowGrain).add(hkWarmShift.mul(0.32)).sub(hkForestGrain.mul(0.22)),
      float(1.2).add(hkMeadowGrain).sub(hkWarmShift.mul(0.6)).sub(hkForestGrain.mul(0.35)),
    );
    sampled.mulAssign(mix(vec3(1.0), hkMeadowTint, hkMeadow));

    If(hkSand.greaterThan(0.01), () => {
      const hkRipple = sin(hkWp.x.mul(2.25).add(hkWp.y.mul(1.35)).add(hkMacroA.mul(2.6)).mul(3.14159));
      const hkSandDetail = hkRipple.mul(0.036)
        .add(hkMicro.sub(0.5).mul(0.095))
        .add(hkTurf.sub(0.5).mul(0.06))
        .mul(hkDetailFade);
      sampled.mulAssign(float(1.0).add(hkSandDetail.mul(hkSand)));
    });

    If(hkRock.greaterThan(0.01), () => {
      const hkStrata = sin(positionWorld.y.mul(29.0).add(hkMacroB.mul(3.8)).add(hkMacroA.mul(2.2)));
      const hkCrag = hkValueNoise(hkWpRot.mul(2.6));
      const hkRockRelief = hkStrata.mul(0.13).add(hkCrag.sub(0.5).mul(0.18)).mul(hkDetailFade);
      sampled.mulAssign(float(1.0).add(hkRockRelief.mul(hkRock)));
    });

    sampled.mulAssign(mix(1.0, 0.83, hkWet.mul(0.7)));
    const hkTile = positionWorld.xz.add(0.5).div(uIslandSize);
    const wear = texture(groundWear, hkTile).r;
    const dirt = smoothstep(0.06, 0.55, wear.add(hkTurf.sub(0.5).mul(0.17)));
    sampled.mulAssign(mix(vec3(1.0), vec3(1.12, 0.65, 0.88), dirt.mul(hkMeadow)));

    // Multiply by material color & vertex colors (which carry seasonal biome hues).
    const diffuse = materialColor.rgb.mul(sampled).mul(vertexColor().rgb).toVar();

    // Yard paving replaces meadow color with cobble pigment.
    const yard = texture(pavingTex, positionWorld.xz.mul(0.9)).rgb;
    const paved = smoothstep(0.25, 0.47, wear.add(hkTurf.sub(0.5).mul(0.17))).mul(float(1.0).sub(hkWet));
    diffuse.assign(mix(diffuse, yard.mul(float(0.57).add(hkMicro.mul(0.29))), paved));
    diffuse.mulAssign(float(1.0).sub(float(0.36).mul(smoothstep(0.51, 0.92, wear))));

    return diffuse;
  })();

  mat.roughnessNode = Fn(() => {
    const r = float(source.roughness).toVar();
    const hkRoughWet = clamp(vTerrainMask.x, 0.0, 1.0);
    const hkRoughSand = clamp(vTerrainMask.y, 0.0, 1.0);
    const hkRoughRock = clamp(vTerrainMask.z, 0.0, 1.0);
    r.assign(mix(r, 0.80, hkRoughRock.mul(0.65)));
    r.assign(mix(r, 0.88, hkRoughSand.mul(0.35)));
    r.assign(mix(r, 0.35, hkRoughWet.mul(0.82)));
    return r;
  })();

  return mat;
}

/**
 * TSL replacement for applyWaterSurfaceShader (src/render/threeTerrainShaders.ts).
 */
export function createWaterNodeMaterial(source, { harbourLight, quay, timeHandle }) {
  const mat = new MeshStandardNodeMaterial();
  copyCommonProps(mat, source);
  // Keep vertexColors = true so bathymetry vertex colors multiply after colorNode (matching GLSL order).
  mat.vertexColors = true;
  mat.map = null;

  const waterMap = source.map;
  const uWaterTime = uniform(timeHandle?.value ?? 0);
  const uQuay = uniform(new THREE.Vector2(quay?.x ?? -1000, quay?.y ?? -1000));
  const uHarbourLight = uniform(harbourLight);
  const uMapRepeat = uniform(waterMap.repeat.clone());
  const uMapOffset = uniform(waterMap.offset.clone());

  const vSeaPos = varying(vertexStage(positionLocal.xz), "vSeaPos");

  const mapUv = Fn(() => uv().mul(uMapRepeat).add(uMapOffset));

  const rotatedUv = Fn(([baseUv]) => {
    const scaled = baseUv.mul(0.63);
    // GLSL column-major mat2(0.8191520, -0.5735764, 0.5735764, 0.8191520) * scaled
    return vec2(
      scaled.x.mul(0.8191520).add(scaled.y.mul(0.5735764)),
      scaled.x.mul(-0.5735764).add(scaled.y.mul(0.8191520)),
    ).add(vec2(uWaterTime.mul(-0.011), uWaterTime.mul(0.014)));
  });

  mat.colorNode = Fn(() => {
    const calmWater = materialColor.rgb.mul(vec3(0.69, 0.81, 0.89));
    const baseUv = mapUv();
    const uv2 = rotatedUv(baseUv);
    const hkWaterA = texture(waterMap, baseUv);
    const hkWaterB = texture(waterMap, uv2);
    const sampled = mix(hkWaterA.rgb, hkWaterB.rgb, 0.38);
    const diffuse = materialColor.rgb.mul(sampled).toVar();

    const dock = vSeaPos.sub(uQuay);
    const wall = dock.abs();
    const tower = dock.sub(uHarbourLight.xy);
    const edge = min(max(wall.x, wall.y).sub(1.44), length(tower).sub(0.95));
    const surge = hkWaterB.g.sub(0.7);
    If(edge.lessThan(0.74), () => {
      const wash = float(1.0).sub(smoothstep(0.015, 0.18, edge.sub(0.08).sub(surge.mul(0.58)).abs()));
      diffuse.mulAssign(mix(0.46, 1.0, smoothstep(0.0, 0.65, edge)));
      diffuse.addAssign(vec3(0.49, 0.68, 0.68).mul(wash).mul(smoothstep(0.52, 0.78, hkWaterA.g)));
    });

    const viewDist = positionView.z.negate();
    diffuse.assign(mix(diffuse, calmWater, smoothstep(36.0, 115.0, viewDist)));
    return diffuse;
  })();

  mat.emissiveNode = Fn(() => {
    const baseEmissive = materialEmissive.toVar();
    const dock = vSeaPos.sub(uQuay);
    const wall = dock.abs();
    If(uHarbourLight.z.greaterThan(0.01).and(max(wall.x, wall.y).lessThan(10.0)), () => {
      const baseUv = mapUv();
      const uv2 = rotatedUv(baseUv);
      const hkWaterA = texture(waterMap, baseUv);
      const hkWaterB = texture(waterMap, uv2);
      const surge = hkWaterB.g.sub(0.7);
      const tower = dock.sub(uHarbourLight.xy);
      const sight = normalize(cameraPosition.xz.sub(vSeaPos).add(vec2(0.0001)));
      const glimmer = hkReflection(tower, sight, float(5.0), surge)
        .add(hkReflection(dock.sub(vec2(-1.24, 1.48)), sight, float(2.8), surge));
      baseEmissive.addAssign(
        vec3(1.0, 0.51, 0.115)
          .mul(uHarbourLight.z)
          .mul(glimmer)
          .mul(float(0.05).add(float(0.86).mul(smoothstep(0.55, 0.91, hkWaterA.r)))),
      );
    });
    return baseEmissive;
  })();

  // Match GLSL water shadow softening: rippled sky remains visible inside cast shadows.
  mat.receivedShadowNode = Fn(([shadowColor]) => {
    const uv2 = rotatedUv(mapUv());
    const surge = texture(waterMap, uv2).g.sub(0.7);
    const shadowWeight = clamp(float(0.31).add(surge.mul(0.21)), 0.0, 1.0);
    return mix(vec3(1.0), shadowColor, shadowWeight);
  });

  // Match GLSL lights_fragment_end: compress direct sun specular & boost sky indirect diffuse.
  const baseSetupLightingModel = MeshStandardNodeMaterial.prototype.setupLightingModel;
  mat.setupLightingModel = function (builder) {
    const model = baseSetupLightingModel.call(this, builder);
    const baseFinish = model.finish?.bind(model);
    model.finish = (b) => {
      if (baseFinish) baseFinish(b);
      const { directDiffuse, directSpecular, indirectDiffuse, indirectSpecular } = b.context.reflectedLight;
      const dampedSpec = directSpecular.mul(float(0.24).div(vec3(1.0).add(directSpecular.mul(2.0))));
      const boostedIndirect = indirectDiffuse.mul(1.28);
      b.context.outgoingLight.assign(directDiffuse.add(boostedIndirect).add(dampedSpec).add(indirectSpecular));
    };
    return model;
  };

  return {
    material: mat,
    sync() {
      if (timeHandle) uWaterTime.value = timeHandle.value;
      uMapRepeat.value.copy(waterMap.repeat);
      uMapOffset.value.copy(waterMap.offset);
    },
  };
}

/**
 * TSL replacement for applyShoreRibbonShader (src/render/threeTerrainShaders.ts).
 */
export function createShoreRibbonNodeMaterial(source, { waveSpeed, swashAmp, breakStrength, timeHandle }) {
  const mat = new MeshBasicNodeMaterial();
  copyCommonProps(mat, source);
  mat.map = null;

  const ribbonMap = source.map;
  const uShoreTime = uniform(timeHandle?.value ?? 0);
  const uWaveSpeed = uniform(waveSpeed);
  const uSwashAmp = uniform(swashAmp);
  const uBreakStrength = uniform(breakStrength);
  const uMapRepeat = uniform(ribbonMap.repeat.clone());
  const uMapOffset = uniform(ribbonMap.offset.clone());

  const vWavePhase = varying(attribute("aWavePhase", "float"), "vWavePhase");
  const vCoastExposure = varying(attribute("aCoastExposure", "float"), "vCoastExposure");
  const vRawV = varying(vertexStage(uv().y), "vRawV");
  const vShoreWorldXZ = varying(vertexStage(positionWorld.xz), "vShoreWorldXZ");

  const sampleRibbon = Fn(() => {
    const mapUv = uv().mul(uMapRepeat).add(uMapOffset);
    const hkLocalLap = sin(uShoreTime.mul(uWaveSpeed).add(vWavePhase));
    const hkSlowSwell = float(0.5).add(
      float(0.5).mul(sin(uShoreTime.mul(uWaveSpeed.mul(0.41)).add(vWavePhase.mul(0.62)).add(1.35))),
    );
    const hkSwashShift = hkLocalLap.mul(uSwashAmp).mul(float(0.62).add(vCoastExposure.mul(0.56)));

    const hkUv1 = vec2(mapUv.x, clamp(mapUv.y.sub(hkSwashShift), 0.0, 1.0));
    const hkUv2 = vec2(
      mapUv.x.mul(0.59).add(0.37).sub(uShoreTime.mul(0.011)),
      clamp(mapUv.y.sub(hkSwashShift.mul(0.65)), 0.0, 1.0),
    );

    const hkTex1 = texture(ribbonMap, hkUv1);
    const hkTex2 = texture(ribbonMap, hkUv2);
    const rgb = mix(hkTex1.rgb, hkTex2.rgb, 0.34).toVar();
    const alpha = mix(hkTex1.a, max(hkTex1.a.mul(0.85), hkTex2.a.mul(0.92)), 0.42).toVar();

    const hkEdgeFade = smoothstep(0.0, 0.12, vRawV).mul(smoothstep(1.0, 0.84, vRawV));
    const hkPatch = hkValueNoise(
      vShoreWorldXZ.mul(0.24).add(vec2(hkSlowSwell.mul(0.25), hkSlowSwell.mul(-0.18))),
    );
    const hkCoveCalm = mix(0.28, 1.06, smoothstep(0.14, 0.78, hkPatch.add(vCoastExposure.mul(0.44))));
    const hkBreakMask = mix(1.0, hkCoveCalm, uBreakStrength);

    const crestNorm = vRawV.sub(0.24).div(0.14);
    const hkCrestGlow = max(0.0, hkLocalLap)
      .mul(exp(crestNorm.mul(crestNorm).negate()))
      .mul(float(0.12).add(vCoastExposure.mul(0.14)));
    rgb.assign(min(vec3(1.0), rgb.add(vec3(hkCrestGlow))));

    const hkPulse = float(0.74)
      .add(hkLocalLap.mul(0.5).add(0.5).mul(0.3))
      .mul(float(0.86).add(hkSlowSwell.mul(0.14)));
    const hkShoreDepth = positionView.z.negate();
    const hkDistSoft = float(1.0).sub(smoothstep(65.0, 165.0, hkShoreDepth).mul(0.32));

    alpha.mulAssign(clamp(hkEdgeFade.mul(hkBreakMask).mul(hkPulse).mul(hkDistSoft), 0.0, 1.0));
    return vec4(rgb, alpha);
  });

  const ribbonSample = sampleRibbon();
  mat.colorNode = materialColor.rgb.mul(ribbonSample.rgb);
  mat.opacityNode = materialOpacity.mul(ribbonSample.a);

  return {
    material: mat,
    sync() {
      if (timeHandle) uShoreTime.value = timeHandle.value;
      uMapRepeat.value.copy(ribbonMap.repeat);
      uMapOffset.value.copy(ribbonMap.offset);
    },
  };
}

/**
 * TSL replacement for SmokePool's onBeforeCompile Fresnel + per-instance opacity fade
 * (src/render/threeBatch.ts).
 */
export function createSmokeNodeMaterial(source) {
  const mat = new MeshStandardNodeMaterial();
  copyCommonProps(mat, source);
  const vSmokeOpacity = varying(attribute("aSmokeOpacity", "float"), "vSmokeOpacity");
  const fresnel = pow(max(0.0, dot(normalView, positionViewDirection)), 3.0);
  mat.opacityNode = materialOpacity.mul(0.72).mul(vSmokeOpacity).mul(fresnel);
  return mat;
}

/**
 * TSL replacement for createResidentMaterials cloth onBeforeCompile (src/render/threeResidentsGeo.ts).
 * Keeps undyed trim vertices (undyed == 1) in pure vertexColor instead of multiplying by instanceColor.
 */
export function createResidentClothNodeMaterial(source) {
  const mat = new MeshStandardNodeMaterial();
  copyCommonProps(mat, source);
  mat.vertexColors = true;

  mat.setupDiffuseColor = function (builder) {
    const { object, geometry } = builder;
    const vCol = geometry.hasAttribute("color") ? vertexColor() : vec4(1.0);
    let col = materialColor.mul(vCol);
    if (object.instanceColor) {
      const tinted = vCol.rgb.mul(instanceColor.rgb);
      const undyed = geometry.hasAttribute("undyed") ? attribute("undyed", "float") : float(0.0);
      col = vec4(materialColor.rgb.mul(mix(tinted, vCol.rgb, undyed)), materialColor.a.mul(vCol.a));
    }
    diffuseColor.assign(col);
    diffuseColor.a.assign(diffuseColor.a.mul(materialOpacity));
    if (builder.isOpaque()) {
      diffuseColor.a.assign(1.0);
    }
  };
  return mat;
}

/**
 * TSL replacement for LimbPool / Machinery SkinnedMesh (src/render/threeLimbPool.ts & threeMachinery.ts).
 * LimbPalette puts world matrices directly in skeleton.boneTexture with skeleton.bones = [].
 * Three's default SkinningNode would see bones.length === 0 and attempt a 0-length uniform buffer.
 * This node material reads skeleton.boneTexture directly via textureLoad and applies the exact
 * inverse-transpose normal transform for non-uniformly stretched machinery parts.
 */
export function createLimbPoolNodeMaterial(source, boneTexture, inverseTransposeNormals = true) {
  const mat = new MeshStandardNodeMaterial();
  copyCommonProps(mat, source);
  mat.map = source.map;
  mat.vertexColors = source.vertexColors;

  const boneTexNode = texture(boneTexture);
  const baseSetupPosition = MeshStandardNodeMaterial.prototype.setupPosition;

  mat.setupPosition = function (builder) {
    const { object, geometry } = builder;
    if (object.isSkinnedMesh === true) {
      const skinAttr = geometry.getAttribute("skinIndex");
      const skinType = skinAttr?.array instanceof Float32Array ? "vec4" : "uvec4";
      const skinIndex = attribute("skinIndex", skinType);
      const texWidth = int(textureSize(boneTexNode).x).toConst();
      const j = int(skinIndex.x).mul(4).toConst();
      const y = j.div(texWidth).toConst();
      const x = j.sub(y.mul(texWidth)).toConst();
      const boneMat = mat4(
        boneTexNode.load(ivec2(x, y)),
        boneTexNode.load(ivec2(x.add(1), y)),
        boneTexNode.load(ivec2(x.add(2), y)),
        boneTexNode.load(ivec2(x.add(3), y)),
      ).toConst();

      positionLocal.assign(boneMat.mul(vec4(positionLocal, 1.0)).xyz);
      if (builder.hasGeometryAttribute("normal")) {
        const m3 = mat3(boneMat);
        const normalMat = inverseTransposeNormals ? transpose(inverse(m3)) : m3;
        normalLocal.assign(normalMat.mul(normalLocal));
      }
      if (this.positionNode !== null) {
        positionLocal.assign(subBuild(this.positionNode, "POSITION", "vec3"));
      }
      return positionLocal;
    }
    return baseSetupPosition.call(this, builder);
  };

  return mat;
}

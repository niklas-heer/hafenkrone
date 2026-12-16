import * as THREE from "#island-scene";
// Only the reference renderer compiles GLSL material hooks.
const lightsFragment = import.meta.env?.DEV && !THREE.nativeScene
  ? (await import("three/src/renderers/shaders/ShaderChunk/lights_fragment_begin.glsl.js")).default
  : "";

export interface ShaderTimeHandle {
  value: number;
}

export interface ShoreShaderOptions {
  /** Angular frequency (rad/s) for the local traveling coastal wave train. */
  waveSpeed: number;
  /** Cross-shore UV swash amplitude along V. */
  swashAmp: number;
  /** Strength of sheltered-cove foam breakup in [0, 1]. */
  breakStrength: number;
  /** Cache key suffix differentiating foam vs outer coastal ripple programs. */
  cacheKey: string;
}

const GLSL_NOISE_HELPERS = /* glsl */ `
float hkHash21( vec2 p ) {
  p = fract( p * vec2( 123.34, 456.21 ) );
  p += dot( p, p + 45.32 );
  return fract( p.x * p.y );
}
float hkValueNoise( vec2 p ) {
  vec2 i = floor( p );
  vec2 f = fract( p );
  vec2 u = f * f * ( 3.0 - 2.0 * f );
  float a = hkHash21( i );
  float b = hkHash21( i + vec2( 1.0, 0.0 ) );
  float c = hkHash21( i + vec2( 0.0, 1.0 ) );
  float d = hkHash21( i + vec2( 1.0, 1.0 ) );
  return mix( mix( a, b, u.x ), mix( c, d, u.x ), u.y );
}
`;

/**
 * Enhances the island terrain MeshStandardMaterial with:
 * - World-space dual-scale rotated anti-tiling of the painterly detail map
 * - Biome-aware procedural brushwork (meadow tufts, wind-rippled sand, stratified bluff rock, woodland humus)
 * - Wet coastal tide-line specular sheen via per-vertex `aTerrainMask` roughness modulation
 *
 * Keeps vertex colors authoritative so seasonal tinting (`threeSeasons.ts`) and daylight lighting stay consistent.
 */
export function applyTerrainSurfaceShader(
  material: THREE.MeshStandardMaterial,
  seed: number,
  wear: THREE.DataTexture,
  paving: THREE.Texture,
): void {
  const seedOffX = ((Math.imul(seed, 2654435761) >>> 0) % 1024) * 0.0625;
  const seedOffZ = ((Math.imul(seed ^ 0x9e3779b9, 2246822519) >>> 0) % 1024) * 0.0625;
  const uSeedOffset = { value: new THREE.Vector2(seedOffX, seedOffZ) };

  material.customProgramCacheKey = () => "hk-terrain-surface-v3";
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTerrainSeedOffset = uSeedOffset;
    shader.uniforms.uGroundWear = { value: wear };
    shader.uniforms.uPaving = { value: paving };
    shader.uniforms.uIslandSize = { value: new THREE.Vector2(wear.image.width, wear.image.height) };

    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        /* glsl */ `
        #include <common>
        attribute vec4 aTerrainMask;
        uniform vec2 uTerrainSeedOffset;
        ${GLSL_NOISE_HELPERS}
        varying vec3 vTerrainWorldPos;
        varying vec4 vTerrainMask;
        varying vec3 vTerrainWash;
        `,
      )
      .replace(
        "#include <begin_vertex>",
        /* glsl */ `
        #include <begin_vertex>
        vTerrainWorldPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
        vTerrainMask = aTerrainMask;
        // These pigments vary over several tiles. Interpolate the broad wash
        // across the mesh and keep the fine brush strokes per pixel.
        vec2 hkGround = vTerrainWorldPos.xz + uTerrainSeedOffset;
        mat2 hkGrainRot = mat2( 0.7986355, -0.6018150, 0.6018150, 0.7986355 );
        vTerrainWash = vec3(
          hkValueNoise( hkGround * 0.085 ),
          hkValueNoise( hkGround * 0.14 ),
          hkValueNoise( ( hkGrainRot * hkGround ) * 0.36 + vec2( 5.3, 2.7 ) )
        );
        `,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        /* glsl */ `
        #include <common>
        uniform vec2 uTerrainSeedOffset;
        varying vec3 vTerrainWorldPos;
        varying vec4 vTerrainMask;
        varying vec3 vTerrainWash;
        uniform sampler2D uGroundWear;
        uniform sampler2D uPaving;
        uniform vec2 uIslandSize;
        ${GLSL_NOISE_HELPERS}
        `,
      )
      .replace(
        "#include <map_fragment>",
        /* glsl */ `
        #ifdef USE_MAP
          vec2 hkWp = vTerrainWorldPos.xz + uTerrainSeedOffset;
          mat2 hkRot = mat2( 0.7986355, -0.6018150, 0.6018150, 0.7986355 );
          vec2 hkWpRot = hkRot * hkWp;

          float hkViewDist = vViewPosition.z;
          float hkDetailFade = 1.0 - smoothstep( 44.0, 128.0, hkViewDist );
          float hkMacroFade = 1.0 - smoothstep( 88.0, 210.0, hkViewDist );

          // Dual-scale rotated map lookup removes axis-aligned grid repetition across large islands
          vec2 hkUvA = hkWp / 10.5;
          vec2 hkUvB = hkWpRot / 23.5 + vec2( 0.37, 0.71 );
          float hkTileMix = smoothstep( 0.22, 0.78, vTerrainWash.x );
          vec4 hkSampleA = texture2D( map, hkUvA );
          vec4 hkSampleB = texture2D( map, hkUvB );
          vec4 sampledDiffuseColor = mix( hkSampleA, hkSampleB, hkTileMix );
          // Keep distant chart-scale views softly painterly without high-frequency shimmer (matches sRGB ~228 linear mean)
          sampledDiffuseColor.rgb = mix( sampledDiffuseColor.rgb, vec3( 0.79 ), smoothstep( 56.0, 145.0, hkViewDist ) * 0.42 );

          float hkWet = clamp( vTerrainMask.x, 0.0, 1.0 );
          float hkSand = clamp( vTerrainMask.y, 0.0, 1.0 );
          float hkRock = clamp( vTerrainMask.z, 0.0, 1.0 );
          float hkForest = clamp( vTerrainMask.w, 0.0, 1.0 );
          float hkMeadow = clamp( 1.0 - hkSand - hkRock * 0.9, 0.0, 1.0 );

          // Organic multi-scale surface relief and painterly pigment variation
          float hkMacroA = vTerrainWash.y;
          float hkMacroB = vTerrainWash.z;
          float hkMicro = hkValueNoise( hkWp * 1.65 + vec2( hkMacroA * 0.8, -hkMacroB * 0.8 ) );
          float hkTurf = hkValueNoise( vec2( hkWp.x * 3.9 + hkMacroA * 1.3, hkWp.y * 5.2 - hkMacroB * 1.3 ) );

          // Meadow & woodland brushwork: sunlit grass sweeps, tactile meadow turf, clover dapples, humus depth
          float hkMeadowGrain = ( ( hkMacroA * 0.52 + hkMacroB * 0.48 ) - 0.5 ) * 0.32 * hkMacroFade
            + ( hkMicro - 0.5 ) * 0.17 * hkDetailFade
            + ( hkTurf - 0.5 ) * 0.14 * hkDetailFade;
          float hkForestGrain = ( ( hkMicro - 0.5 ) * 0.11 + ( hkTurf - 0.5 ) * 0.07 ) * hkDetailFade * hkForest;
          float hkWarmShift = ( hkMacroB - 0.5 ) * 0.24 * hkMeadow * hkMacroFade;
          vec3 hkMeadowTint = vec3(
            1.0 + hkMeadowGrain + hkWarmShift - hkForestGrain * 0.4,
            0.89 + hkMeadowGrain + hkWarmShift * 0.32 - hkForestGrain * 0.22,
            1.2 + hkMeadowGrain - hkWarmShift * 0.6 - hkForestGrain * 0.35
          );
          sampledDiffuseColor.rgb *= mix( vec3( 1.0 ), hkMeadowTint, hkMeadow );

          // Beach wind-swept sand ripples & fine quartz/shingle mineral fleck
          if ( hkSand > 0.01 ) {
            float hkRipple = sin( ( hkWp.x * 2.25 + hkWp.y * 1.35 + hkMacroA * 2.6 ) * 3.14159 );
            float hkSandDetail = ( hkRipple * 0.036 + ( hkMicro - 0.5 ) * 0.095 + ( hkTurf - 0.5 ) * 0.06 ) * hkDetailFade;
            sampledDiffuseColor.rgb *= ( 1.0 + hkSandDetail * hkSand );
          }

          // Stratified coastal bluff rock ledges & weathered stone crevices
          if ( hkRock > 0.01 ) {
            float hkStrata = sin( vTerrainWorldPos.y * 29.0 + hkMacroB * 3.8 + hkMacroA * 2.2 );
            float hkCrag = hkValueNoise( hkWpRot * 2.6 );
            float hkRockRelief = ( hkStrata * 0.13 + ( hkCrag - 0.5 ) * 0.18 ) * hkDetailFade;
            sampledDiffuseColor.rgb *= ( 1.0 + hkRockRelief * hkRock );
          }

          // Wet tide-line sand & splash-zone coastal rock deepen organically
          sampledDiffuseColor.rgb *= mix( 1.0, 0.83, hkWet * 0.7 );
          vec2 hkTile = (vTerrainWorldPos.xz + 0.5) / uIslandSize;
          float wear = texture2D(uGroundWear, hkTile).r;
          float dirt = smoothstep(.06, .55, wear + (hkTurf - .5) * .17);
          sampledDiffuseColor.rgb *= mix(vec3(1.), vec3(1.12, .65, .88), dirt * hkMeadow);
          diffuseColor *= sampledDiffuseColor;
        #endif
        `,
      )
      .replace(
        "#include <color_fragment>",
        /* glsl */ `
        #include <color_fragment>
        #ifdef USE_MAP
          // Paving has its own pigment. Only the verge uses meadow colour.
          vec3 yard = texture2D(uPaving, vTerrainWorldPos.xz * .9).rgb;
          float paved = smoothstep(.25, .47, wear + (hkTurf - .5) * .17) * (1. - hkWet);
          diffuseColor.rgb = mix(diffuseColor.rgb, yard * (.57 + hkMicro * .29), paved);
          diffuseColor.rgb *= 1. - .36 * smoothstep(.51, .92, wear);
        #endif
        `,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        /* glsl */ `
        #include <roughnessmap_fragment>
        float hkRoughWet = clamp( vTerrainMask.x, 0.0, 1.0 );
        float hkRoughSand = clamp( vTerrainMask.y, 0.0, 1.0 );
        float hkRoughRock = clamp( vTerrainMask.z, 0.0, 1.0 );
        roughnessFactor = mix( roughnessFactor, 0.80, hkRoughRock * 0.65 );
        roughnessFactor = mix( roughnessFactor, 0.88, hkRoughSand * 0.35 );
        roughnessFactor = mix( roughnessFactor, 0.35, hkRoughWet * 0.82 );
        `,
      );
  };
}

/**
 * Enhances a chained coastal surf/ripple ribbon MeshBasicMaterial with asynchronous
 * traveling wave swash, exposure-aware surf breakup (lively headlands vs delicate coves),
 * secondary anti-repetition modulation, and clean chart-scale distance softening.
 */
export function applyShoreRibbonShader(
  material: THREE.MeshBasicMaterial,
  opts: ShoreShaderOptions,
): ShaderTimeHandle {
  const timeUniform: ShaderTimeHandle = { value: 0 };

  material.customProgramCacheKey = () => opts.cacheKey;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uShoreTime = timeUniform;
    shader.uniforms.uWaveSpeed = { value: opts.waveSpeed };
    shader.uniforms.uSwashAmp = { value: opts.swashAmp };
    shader.uniforms.uBreakStrength = { value: opts.breakStrength };

    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        /* glsl */ `
        #include <common>
        attribute float aWavePhase;
        attribute float aCoastExposure;
        varying float vWavePhase;
        varying float vCoastExposure;
        varying float vShoreDepth;
        varying float vRawV;
        varying vec2 vShoreWorldXZ;
        `,
      )
      .replace(
        "#include <project_vertex>",
        /* glsl */ `
        #include <project_vertex>
        vWavePhase = aWavePhase;
        vCoastExposure = aCoastExposure;
        vShoreDepth = -mvPosition.z;
        vRawV = uv.y;
        vShoreWorldXZ = ( modelMatrix * vec4( transformed, 1.0 ) ).xz;
        `,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        /* glsl */ `
        #include <common>
        uniform float uShoreTime;
        uniform float uWaveSpeed;
        uniform float uSwashAmp;
        uniform float uBreakStrength;
        varying float vWavePhase;
        varying float vCoastExposure;
        varying float vShoreDepth;
        varying float vRawV;
        varying vec2 vShoreWorldXZ;
        ${GLSL_NOISE_HELPERS}
        `,
      )
      .replace(
        "#include <map_fragment>",
        /* glsl */ `
        #ifdef USE_MAP
          // Spatially asynchronous traveling swash around coves and headlands
          float hkLocalLap = sin( uShoreTime * uWaveSpeed + vWavePhase );
          float hkSlowSwell = 0.5 + 0.5 * sin( uShoreTime * ( uWaveSpeed * 0.41 ) + vWavePhase * 0.62 + 1.35 );
          float hkSwashShift = hkLocalLap * uSwashAmp * ( 0.62 + vCoastExposure * 0.56 );

          vec2 hkUv1 = vec2( vMapUv.x, clamp( vMapUv.y - hkSwashShift, 0.0, 1.0 ) );
          // Staggered irrational-ratio secondary U lookup breaks up long-shore texture periodicity
          vec2 hkUv2 = vec2(
            vMapUv.x * 0.59 + 0.37 - uShoreTime * 0.011,
            clamp( vMapUv.y - hkSwashShift * 0.65, 0.0, 1.0 )
          );

          vec4 hkTex1 = texture2D( map, hkUv1 );
          vec4 hkTex2 = texture2D( map, hkUv2 );
          vec4 sampledDiffuseColor = vec4(
            mix( hkTex1.rgb, hkTex2.rgb, 0.34 ),
            mix( hkTex1.a, max( hkTex1.a * 0.85, hkTex2.a * 0.92 ), 0.42 )
          );

          // Strict cross-shore edge feathering guarantees zero hard polygon seams at every swash phase
          float hkEdgeFade = smoothstep( 0.0, 0.12, vRawV ) * smoothstep( 1.0, 0.84, vRawV );

          // Organic along-shore patchiness: calmer coves break into delicate wispy arcs, headlands stay livelier
          float hkPatch = hkValueNoise( vShoreWorldXZ * 0.24 + vec2( hkSlowSwell * 0.25, -hkSlowSwell * 0.18 ) );
          float hkCoveCalm = mix( 0.28, 1.06, smoothstep( 0.14, 0.78, hkPatch + vCoastExposure * 0.44 ) );
          float hkBreakMask = mix( 1.0, hkCoveCalm, uBreakStrength );
          float hkCrestGlow = max( 0.0, hkLocalLap ) * exp( -pow( ( vRawV - 0.24 ) / 0.14, 2.0 ) ) * ( 0.12 + vCoastExposure * 0.14 );
          sampledDiffuseColor.rgb = min( vec3( 1.0 ), sampledDiffuseColor.rgb + vec3( hkCrestGlow ) );
          float hkPulse = ( 0.74 + ( hkLocalLap * 0.5 + 0.5 ) * 0.3 ) * ( 0.86 + hkSlowSwell * 0.14 );
          float hkDistSoft = 1.0 - smoothstep( 65.0, 165.0, vShoreDepth ) * 0.32;

          sampledDiffuseColor.a *= clamp( hkEdgeFade * hkBreakMask * hkPulse * hkDistSoft, 0.0, 1.0 );
          diffuseColor *= sampledDiffuseColor;
        #endif
        `,
      );
  };

  return timeUniform;
}

/**
 * Enhances the coastal water MeshStandardMaterial with rotated counter-drifting anti-tiling
 * up close and the smooth chart-scale distance dissolve over bathymetry vertex colors.
 */
export function applyWaterSurfaceShader(material: THREE.MeshStandardMaterial, harbourLight: THREE.Vector3, quay?: { x: number; y: number }): ShaderTimeHandle {
  const timeUniform: ShaderTimeHandle = { value: 0 };

  material.customProgramCacheKey = () => "hk-water-surface-v2";
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWaterTime = timeUniform;
    shader.uniforms.uQuay = { value: new THREE.Vector2(quay?.x ?? -1000, quay?.y ?? -1000) };
    shader.uniforms.uHarbourLight = { value: harbourLight };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vSeaPosition;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvSeaPosition = position.xz;");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        /* glsl */ `
        #include <common>
        uniform float uWaterTime;
        uniform vec2 uQuay;
        uniform vec3 uHarbourLight;
        varying vec2 vSeaPosition;
        float hkReflection(vec2 delta, vec2 sight, float reach, float ripple) {
          float along = dot(delta, sight);
          float across = dot(delta, vec2(-sight.y, sight.x)) + ripple * .62;
          float width = .17 + max(0., along) * .14;
          return (1. - smoothstep(0., width, abs(across))) * smoothstep(-.4,.15,along)
                 * (1. - smoothstep(.3, reach, along));
        }
        `,
      )
      .replace(
        "#include <map_fragment>",
        /* glsl */ `
        vec3 calmWater = diffuseColor.rgb * vec3( 0.69, 0.81, 0.89 );
        #ifdef USE_MAP
          mat2 hkWRot = mat2( 0.8191520, -0.5735764, 0.5735764, 0.8191520 );
          vec2 hkWUv2 = hkWRot * ( vMapUv * 0.63 ) + vec2( -uWaterTime * 0.011, uWaterTime * 0.014 );
          vec4 hkWaterA = texture2D( map, vMapUv );
          vec4 hkWaterB = texture2D( map, hkWUv2 );
          vec4 sampledDiffuseColor = mix( hkWaterA, hkWaterB, 0.38 );
          diffuseColor *= sampledDiffuseColor;
          // A dark waterline and a broken band of wash where waves hit masonry.
          vec2 dock = vSeaPosition - uQuay;
          vec2 wall = abs(dock);
          vec2 tower = dock - uHarbourLight.xy;
          float edge = min(max(wall.x, wall.y) - 1.44, length(tower) - .95);
          float surge = hkWaterB.g - 0.7;
          if (edge < 0.74) {
            float wash = 1.0 - smoothstep(.015, .18, abs(edge - .08 - surge * .58));
            diffuseColor.rgb *= mix(.46, 1., smoothstep(0., .65, edge));
            diffuseColor.rgb += vec3(.49, .68, .68) * wash * smoothstep(.52, .78, hkWaterA.g);
          }
          if (uHarbourLight.z > .01 && max(wall.x, wall.y) < 10.) {
            vec2 sight = normalize(cameraPosition.xz - vSeaPosition + vec2(.0001));
            float glimmer = hkReflection(tower, sight, 5., surge) +
              hkReflection(dock - vec2(-1.24, 1.48), sight, 2.8, surge);
            totalEmissiveRadiance += vec3(1.,.51,.115) * uHarbourLight.z * glimmer * (.05 + .86 * smoothstep(.55, .91, hkWaterA.r));
          }
        #endif
        diffuseColor.rgb = mix( diffuseColor.rgb, calmWater, smoothstep( 36.0, 115.0, vViewPosition.z ) );
        `,
      )
      // On water the rippled sky remains visible inside the cast shadow.
      // Keep the full shadow map strength on buildings and terrain.
      .replace("#include <lights_fragment_begin>", lightsFragment.replace(
        "directionalLightShadow.shadowIntensity,",
        "directionalLightShadow.shadowIntensity * (.31 + .21 * surge),",
      ))
      .replace(
        "#include <lights_fragment_end>",
        /* glsl */ `
        #include <lights_fragment_end>
        // The moving sky reflection fills shadows without bleaching the sea.
        reflectedLight.directSpecular *= .24 / (1. + 2. * reflectedLight.directSpecular);
        reflectedLight.indirectDiffuse *= 1.28;
        `,
      );
  };

  return timeUniform;
}

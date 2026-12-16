// The dome and the sea share this sky, so the reflected clouds match the real ones.
const sky = /* glsl */ `
  uniform sampler2D uPattern;
  uniform vec3 uHorizon, uHaze, uZenith, uGlow, uSunDir, uSunColor;
  uniform vec2 uCloudDrift;
  uniform float uGlowStrength, uNight, uCover;

  vec4 clouds(vec3 d) {
    vec2 at = d.xz / (d.y + .16) * .085;
    float broad = texture2D(uPattern, at + uCloudDrift).r;
    float fine = texture2D(uPattern, at * 2.7 - uCloudDrift * 1.6).r;
    float density = smoothstep(uCover, uCover + .34, broad * .74 + fine * .26);
    float facing = max(0., dot(d, uSunDir));
    vec3 shade = mix(uHaze, uZenith, .38);
    vec3 lit = mix(uHaze * 1.12, uSunColor, .46 * (1. - uNight * .8)) + uGlow * pow(facing, 5.) * uGlowStrength * .7;
    return vec4(mix(lit, shade, smoothstep(.3, 1., density) * .62), density * smoothstep(.015, .2, d.y) * mix(.82, .5, uNight));
  }
  vec3 skyColor(vec3 d) {
    float t = clamp(d.y, 0., 1.);
    vec3 c = t < .14 ? mix(uHorizon, uHaze, t / .14) : mix(uHaze, uZenith, pow((t - .14) / .86, .75));
    float facing = max(0., dot(d, uSunDir)), band = pow(1. - min(1., t * 1.45), 1.6);
    c = mix(c, uGlow, min(.9, (pow(facing, 2.8) * band + pow(facing, 14.) * .48) * uGlowStrength));
    vec4 cloud = clouds(d);
    return mix(c, cloud.rgb, cloud.a);
  }
`;

export const dome = {
  vertex: /* glsl */ `
    varying vec3 vDir;
    void main() {
      vDir = position;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
    }`,
  fragment: /* glsl */ `
    #include <common>
    #include <dithering_pars_fragment>
    varying vec3 vDir;
    ${sky}
    void main() {
      vec3 d = normalize(vDir);
      vec3 c = skyColor(d);
      float facing = dot(d, uSunDir), veil = 1. - clouds(d).a * .8;
      float disc = smoothstep(.9992, .9996, facing);
      float halo = pow(max(0., facing), 420.) * .5 + pow(max(0., facing), 60.) * .12;
      c += mix(uSunColor * 2.2, vec3(.86, .92, 1.), uNight) * (disc + halo) * veil;
      gl_FragColor = vec4(c, 1.);
      #include <colorspace_fragment>
      gl_FragColor.rgb += (rand(gl_FragCoord.xy) - .5) / 255.;
    }`,
};

export const sea = {
  vertex: /* glsl */ `
    #include <common>
    #include <shadowmap_pars_vertex>
    varying vec3 vWorld;
    varying vec4 vMirror;
    uniform mat4 uMirrorMatrix;
    void main() {
      vec3 transformedNormal = normalMatrix * vec3(0., 1., 0.);
      vec4 worldPosition = modelMatrix * vec4(position, 1.);
      vec4 mvPosition = viewMatrix * worldPosition;
      gl_Position = projectionMatrix * mvPosition;
      vWorld = worldPosition.xyz;
      vMirror = uMirrorMatrix * vec4(worldPosition.x, 0., worldPosition.z, 1.);
      #include <shadowmap_vertex>
    }`,
  fragment: /* glsl */ `
    #include <common>
    #include <packing>
    #include <lights_pars_begin>
    #include <shadowmap_pars_fragment>
    #include <shadowmask_pars_fragment>
    varying vec3 vWorld;
    varying vec4 vMirror;
    uniform sampler2D uWaves, uShore, uMirror;
    uniform vec4 uShoreFrame;
    uniform vec2 uDriftA, uDriftB, uDriftC;
    uniform vec3 uSkyLight, uFogColor;
    uniform float uSunPower, uSwash, uBreath, uFogDensity, uMirrorStrength;
    ${sky}

    // The mirrored island is already tone mapped. Undo only the display curve.
    vec4 mirrored(vec2 uv) {
      vec4 c = texture2D(uMirror, uv);
      return vec4(pow(c.rgb, vec3(2.2)), c.a);
    }
    void main() {
      vec2 p = vWorld.xz;
      vec3 toEye = cameraPosition - vWorld;
      float range = length(toEye);
      vec3 V = toEye / range;

      vec2 coast = texture2D(uShore, (p - uShoreFrame.xy) / uShoreFrame.zw).rg;
      float depth = max(0., -coast.r), off = coast.g;
      float gust = texture2D(uPattern, p * .0065 + uCloudDrift * .9).r;

      // Three wind-wave layers at unrelated angles and scales.
      vec4 a = texture2D(uWaves, mat2(.82, .57, -.57, .82) * p * .046 + uDriftA) - .5;
      vec4 b = texture2D(uWaves, mat2(.96, -.28, .28, .96) * p * .117 + uDriftB) - .5;
      vec4 c = texture2D(uWaves, mat2(.36, .93, -.93, .36) * p * .34 + uDriftC) - .5;
      vec4 e = texture2D(uWaves, mat2(.77, -.64, .64, .77) * p * .83 + uDriftB * 2.) - .5;
      float lee = mix(.42, 1., smoothstep(.1, 3.5, off)) * mix(.5, 1.3, gust);
      vec2 slope = (a.xy * .17 + b.xy * .30 + c.xy * .34 + e.xy * .20 * exp(-range * .03)) * lee / (1. + range * .006);
      vec3 N = normalize(vec3(-slope.x, 1., -slope.y));

      float shadow = getShadowMask();
      float sun = uSunPower * mix(.22, 1., shadow);
      vec3 light = uSkyLight + uSunColor * sun * (.42 + .5 * dot(N, uSunDir));

      // Pale sand, turquoise shelf, then the cold dark of the fairway.
      vec3 body = mix(vec3(.060, .285, .275), vec3(.010, .128, .178), smoothstep(.04, .5, depth) * .5 + smoothstep(.2, 3.2, off) * .5);
      body = mix(body, vec3(.0045, .050, .100), smoothstep(.25, .9, depth) * .35 + smoothstep(1., 8.5, off + a.z * 1.6) * .65);
      body *= mix(.8, 1.16, gust);
      // At night the water keeps its depth instead of glowing turquoise.
      body = mix(body, vec3(dot(body, vec3(.2, .5, .3))) * vec3(.30, .48, .72), uNight * .62);
      body += vec3(.008, .058, .056) * smoothstep(.0, .34, a.z * .5 + b.z * .8 + c.z * .35) * lee * (1. - uNight * .7);
      float shallow = (1. - smoothstep(.08, .62, depth)) * smoothstep(.0, .14, off);
      float net = min(texture2D(uPattern, p * .21 + slope * .25 + uDriftB).g, texture2D(uPattern, p * .17 - slope * .2 - uDriftA * 1.7).g);
      vec3 col = body * light;
      col += vec3(.5, .78, .62) * uSunColor * net * shallow * sun * .15;

      // Sky first, then whatever the harbour puts in front of it.
      float graze = 1. - max(0., dot(N, V));
      float fresnel = .03 + .85 * graze * graze * graze * graze;
      vec3 R = reflect(-V, N);
      R.y = abs(R.y);
      col = mix(col, skyColor(normalize(R)), clamp(fresnel + .05 + .10 * uGlowStrength * (1. - uNight), 0., .84));

      // The path of light leans toward the eye, so a low sun and the moon
      // still draw a ribbon from the usual high camera.
      vec3 low = normalize(vec3(uSunDir.x, mix(uSunDir.y, length(uSunDir.xz) * V.y / max(.12, length(V.xz)), .62), uSunDir.z));
      float path = pow(max(0., dot(normalize(R), low)), 26.);
      float glint = smoothstep(.26, .58, e.z * .95 + c.z * .7 + b.z * .3);
      float fine = exp(-range * .011);
      vec3 sparkle = mix(uSunColor, vec3(.72, .85, 1.), uNight);
      col += sparkle * path * (.015 + .075 * uGlowStrength + glint * mix(.5, 1.9, fine)) * mix(.3, 1., shadow) * mix(min(1.4, uSunPower), .55, uNight);
      col += sparkle * smoothstep(.50, .74, e.z + c.z * .8 + b.z * .25) * sun * .55 * exp(-range * .03) * mix(.25, 1., gust) * (1. - uNight * .7);

      // Crests travel down the distance field, so they always meet the beach square on.
      vec2 ragged = p + slope * 1.7;
      float lace = texture2D(uPattern, ragged * .19 + uDriftA).g * .62 + texture2D(uPattern, ragged * .47 - uDriftB).g * .5;
      float patchy = texture2D(uPattern, p * .031 + uCloudDrift * 2.).r;
      float wave = off * .92 + uSwash + patchy * 1.6 + a.z * .35;
      float trail = fract(wave);
      trail = smoothstep(0., .07, trail) * pow(1. - trail, 2.6);
      float reach = (1. - smoothstep(.35, 2.3, off)) * smoothstep(.30, .70, patchy) * step(.001, off);
      float foam = smoothstep(.98 - trail * 1.0, 1.36 - trail * .9, lace + reach * .5) * reach * .85;
      float lip = off + b.z * .2 - .05 * uBreath;
      foam = max(foam, (1. - smoothstep(.06, .34, lip)) * smoothstep(.22, .7, lace + .25) * .82);
      foam = max(foam, smoothstep(.62, .80, a.z * .5 + b.z * .5 + c.z * .55) * smoothstep(.55, .9, lace) * smoothstep(.5, .8, gust) * .5 * smoothstep(3., 8., off));
      vec3 foamLight = uSkyLight * .8 + uSunColor * sun * .58;
      foamLight *= mix(1., .42, uNight);

      float dist = range * uFogDensity, haze = 1. - exp(-dist * dist);
      vec3 far = mix(uFogColor, skyColor(normalize(vec3(-V.x, .03, -V.z))), .6);

      gl_FragColor = vec4(col, 1.);
      #include <tonemapping_fragment>
      col = gl_FragColor.rgb;

      if (uMirrorStrength > .001) {
        vec2 uv = vMirror.xy / vMirror.w;
        vec2 bend = slope * vec2(.045, .12) * smoothstep(0., .45, off) * min(1., 22. / range);
        vec2 stretch = vec2(0., min(.026, .42 / range));
        // Three taps smear lamps and masts down the screen, like real ripples do.
        vec4 m = mirrored(uv + bend) * .5 + mirrored(uv + bend * 1.5 + stretch) * .27 + mirrored(uv + bend * .6 - stretch) * .23;
        vec2 rim = smoothstep(vec2(0.), vec2(.05), uv) * smoothstep(vec2(0.), vec2(.05), 1. - uv);
        float glow = max(m.r, max(m.g, m.b));
        float keep = m.a * rim.x * rim.y * uMirrorStrength * mix(.46, .42, uNight) * (1. + fresnel);
        col = mix(col, m.rgb / max(m.a, .25), min(.75, keep));
        // Lamps and lit windows pull long broken ribbons across dark water.
        if (uNight > .02) {
          vec3 lamps = vec3(0.);
          for (int i = 0; i < 6; i++) {
            float k = float(i) - 1.5;
            vec3 l = mirrored(uv + bend * (1. + k * .35) + stretch * k * 1.15).rgb;
            lamps += l * smoothstep(.30, .80, l.r) * smoothstep(.04, .3, l.r - l.b);
          }
          col += lamps * vec3(1., .70, .36) * (.16 + .5 * smoothstep(-.05, .3, c.z + b.z)) * uNight * rim.x * rim.y * uMirrorStrength;
        }
      }

      gl_FragColor = vec4(mix(foamLight, far, haze), 1.);
      #include <tonemapping_fragment>
      col = mix(col, gl_FragColor.rgb, clamp(foam, 0., .92));
      gl_FragColor = vec4(far, 1.);
      #include <tonemapping_fragment>
      col = mix(col, gl_FragColor.rgb, haze);

      float body_ = mix(.60, .985, smoothstep(.03, .46, depth));
      gl_FragColor = vec4(col, max(max(body_, foam), haze));
      #include <colorspace_fragment>
      gl_FragColor.rgb += (rand(gl_FragCoord.xy) - .5) / 255.;
    }`,
};

// One blended triangle: a little scattered sunlight and darker corners.
export const air = {
  vertex: /* glsl */ `
    varying vec2 vAt;
    void main() { vAt = position.xy; gl_Position = vec4(position.xy, 0., 1.); }`,
  fragment: /* glsl */ `
    varying vec2 vAt;
    uniform vec3 uGlow;
    uniform vec2 uSunScreen;
    uniform float uAir, uNight;
    void main() {
      float corner = smoothstep(.75, 1.9, dot(vAt, vAt)) * mix(.17, .28, uNight);
      float beam = exp(-dot(vAt - uSunScreen, vAt - uSunScreen) * .55) * uAir;
      gl_FragColor = vec4(uGlow * beam, corner);
    }`,
};

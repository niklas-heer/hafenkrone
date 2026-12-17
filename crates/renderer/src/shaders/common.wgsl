struct LiveFrame {
    vp: mat4x4f,
    inv_vp: mat4x4f,
    light_vp: mat4x4f,
    camera_pos: vec4f,      // xyz = camera world pos, w = seconds
    sun_dir: vec4f,         // xyz = dir toward sun (unit), w = key_intensity
    key_color: vec4f,       // rgb = linear key color, w = night_factor
    hemi_sky: vec4f,        // rgb = linear hemi sky, w = hemi_intensity
    hemi_ground: vec4f,     // rgb = linear hemi ground, w = exposure
    fill_dir: vec4f,        // xyz = dir toward fill light (unit), w = fill_intensity
    fill_color: vec4f,      // rgb = linear fill color, w = fog_density
    fog_color: vec4f,       // rgb = linear fog color, w = shadow_normal_bias
    sky_horizon: vec4f,     // rgb = linear sky horizon, w = shadow_bias
    sky_haze: vec4f,        // rgb = linear sky haze, w = foam_opacity_scale
    sky_zenith: vec4f,      // rgb = linear sky zenith, w = sky_glow_strength
    sky_glow: vec4f,        // rgb = linear sky glow color, w = water_emissive_intensity
    water_tint: vec4f,      // rgb = linear water tint, w = paving_layer
    window_emissive: vec4f, // rgb = linear window emissive, w = window_emissive_intensity
    island_info: vec4f,     // x = map_w, y = map_h, z = seed_off_x, w = seed_off_z
    foam_color: vec4f,      // rgb = linear foam color, w = water_layer
    water_emissive: vec4f,  // rgb = linear water emissive, w = shadow_texel_size
    street_focus: vec4f,    // xyz = followed traveller, w = view depth (0 = not following)
    beacon: vec4f, // world-space light position and animated intensity
};

@group(0) @binding(0) var<uniform> live: LiveFrame;
@group(0) @binding(1) var tex_array: texture_2d_array<f32>;
@group(0) @binding(2) var tex_sampler: sampler;
@group(0) @binding(3) var shadow_map: texture_depth_2d;
@group(0) @binding(4) var shadow_sampler: sampler_comparison;
@group(0) @binding(5) var ground_wear: texture_2d<f32>;
@group(0) @binding(6) var wear_sampler: sampler;

fn to_clip(vp: mat4x4f, pos: vec3f) -> vec4f {
    let p = vp * vec4f(pos, 1.0);
    return vec4f(p.xy, 0.5 * (p.z + p.w), p.w);
}

fn aces_srgb(linear_rgb: vec3f) -> vec3f {
    let x = max(linear_rgb * live.hemi_ground.w, vec3f(0.0));
    let mapped = clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0.0), vec3f(1.0));
    return select(
        1.055 * pow(mapped, vec3f(1.0 / 2.4)) - 0.055,
        12.92 * mapped,
        mapped <= vec3f(0.0031308),
    );
}

fn apply_fog(color: vec3f, world_pos: vec3f) -> vec3f {
    let dist = length(world_pos - live.camera_pos.xyz);
    let d = dist * live.fill_color.w;
    let fog_t = 1.0 - exp(-d * d);
    return mix(color, live.fog_color.rgb, clamp(fog_t, 0.0, 1.0));
}

fn hash21(p_in: vec2f) -> f32 {
    var p = fract(p_in * vec2f(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
}

fn value_noise(p: vec2f) -> f32 {
    let i = floor(p);
    let f = fract(p);
    let u = f * f * (3.0 - 2.0 * f);
    let a = hash21(i);
    let b = hash21(i + vec2f(1.0, 0.0));
    let c = hash21(i + vec2f(0.0, 1.0));
    let d = hash21(i + vec2f(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

fn hash31(p: vec3f) -> f32 {
    let q = fract(p * vec3f(0.1031, 0.1030, 0.0973));
    let r = q + dot(q, q.yxz + 33.33);
    return fract((r.x + r.y) * r.z);
}

fn value_noise3(p: vec3f) -> f32 {
    let i = floor(p);
    let f = fract(p);
    let u = f * f * (3.0 - 2.0 * f);
    let n000 = hash31(i + vec3f(0.0, 0.0, 0.0));
    let n100 = hash31(i + vec3f(1.0, 0.0, 0.0));
    let n010 = hash31(i + vec3f(0.0, 1.0, 0.0));
    let n110 = hash31(i + vec3f(1.0, 1.0, 0.0));
    let n001 = hash31(i + vec3f(0.0, 0.0, 1.0));
    let n101 = hash31(i + vec3f(1.0, 0.0, 1.0));
    let n011 = hash31(i + vec3f(0.0, 1.0, 1.0));
    let n111 = hash31(i + vec3f(1.0, 1.0, 1.0));
    let nx00 = mix(n000, n100, u.x);
    let nx10 = mix(n010, n110, u.x);
    let nx01 = mix(n001, n101, u.x);
    let nx11 = mix(n011, n111, u.x);
    return mix(mix(nx00, nx10, u.y), mix(nx01, nx11, u.y), u.z);
}

// 8-tap Vogel-disk PCF with hardware 2x2 bilinear comparison sampling (32 depth taps).
// Always uses textureSampleCompareLevel so callers can skip back-lit / night pixels safely.
fn sample_shadow(world_pos: vec3f, normal: vec3f) -> f32 {
    if live.sun_dir.w <= 0.001 {
        return 1.0;
    }
    let sun_l = live.sun_dir.xyz;
    let ndl = max(dot(normal, sun_l), 0.0);
    let slope_bias = live.fog_color.w * (0.35 + 0.75 * (1.0 - ndl));
    let biased = world_pos + normal * slope_bias;
    let clip = live.light_vp * vec4f(biased, 1.0);
    let inv_w = 1.0 / max(abs(clip.w), 1e-5);
    let ndc = clip.xyz * inv_w;
    let uv = vec2f(ndc.x * 0.5 + 0.5, 0.5 - ndc.y * 0.5);
    let depth = 0.5 * (ndc.z + 1.0) - live.sky_horizon.w;
    let edge = max(abs(uv.x - 0.5), abs(uv.y - 0.5));
    if edge >= 0.50 || depth <= 0.0 || depth >= 1.0 {
        return 1.0;
    }

    let texel = live.water_emissive.w;
    let radius = 1.15 * texel;
    let clamped_d = clamp(depth, 0.0, 1.0);
    let lo = vec2f(0.0005);
    let hi = vec2f(0.9995);
    var acc = 0.0;
    acc += textureSampleCompareLevel(shadow_map, shadow_sampler, clamp(uv + vec2f(0.25, 0.0) * radius, lo, hi), clamped_d);
    acc += textureSampleCompareLevel(shadow_map, shadow_sampler, clamp(uv + vec2f(-0.32, 0.29) * radius, lo, hi), clamped_d);
    acc += textureSampleCompareLevel(shadow_map, shadow_sampler, clamp(uv + vec2f(0.05, -0.56) * radius, lo, hi), clamped_d);
    acc += textureSampleCompareLevel(shadow_map, shadow_sampler, clamp(uv + vec2f(0.49, 0.45) * radius, lo, hi), clamped_d);
    acc += textureSampleCompareLevel(shadow_map, shadow_sampler, clamp(uv + vec2f(-0.74, -0.14) * radius, lo, hi), clamped_d);
    acc += textureSampleCompareLevel(shadow_map, shadow_sampler, clamp(uv + vec2f(0.55, -0.63) * radius, lo, hi), clamped_d);
    acc += textureSampleCompareLevel(shadow_map, shadow_sampler, clamp(uv + vec2f(-0.18, 0.88) * radius, lo, hi), clamped_d);
    acc += textureSampleCompareLevel(shadow_map, shadow_sampler, clamp(uv + vec2f(-0.52, -0.82) * radius, lo, hi), clamped_d);
    let pcf = acc * 0.125;

    // Smoothly fade shadows out at the outer edge of the orthographic shadow box.
    let fade = 1.0 - smoothstep(0.44, 0.50, edge);
    return mix(1.0, pcf, fade);
}

fn safe_normalize(v: vec3f) -> vec3f {
    let len = length(v);
    return select(vec3f(0.0, 1.0, 0.0), v / len, len > 1e-4);
}

fn shade_surface(
    albedo: vec3f,
    normal: vec3f,
    world_pos: vec3f,
    roughness: f32,
    metallic: f32,
    shadow: f32,
    wrap_foliage: f32,
) -> vec3f {
    let n = safe_normalize(normal);
    let sun_l = live.sun_dir.xyz;
    let fill_l = live.fill_dir.xyz;
    let v = normalize(live.camera_pos.xyz - world_pos);

    let ndl_raw = dot(n, sun_l);
    let ndl = select(
        max(ndl_raw, 0.0),
        max((ndl_raw + 0.28) / 1.28, 0.0),
        wrap_foliage > 0.5,
    );
    let fill_ndl = max(dot(n, fill_l), 0.0);

    // Hemisphere sky/ground ambient (matches Three.js HemisphereLight)
    let hemi_t = clamp(n.y * 0.5 + 0.5, 0.0, 1.0);
    let ambient = mix(live.hemi_ground.rgb, live.hemi_sky.rgb, hemi_t) * live.hemi_sky.w * 0.33;

    // Diffuse response (balanced sun-vs-shadow contrast matching Three.js; cool moonlit foliage grading at night)
    var diff_color = albedo * (1.0 - 0.78 * metallic);
    let night_mix = live.key_color.w;
    if wrap_foliage > 0.5 && night_mix > 0.01 {
        let luma = dot(diff_color, vec3f(0.299, 0.587, 0.114));
        let moon_foliage = vec3f(luma * 0.64, luma * 0.78, luma * 0.96);
        diff_color = mix(diff_color, moon_foliage, night_mix * 0.56);
    }
    let key_diff = live.key_color.rgb * (live.sun_dir.w * 0.44 * ndl * shadow);
    let fill_diff = live.fill_color.rgb * (live.fill_dir.w * 0.22 * fill_ndl);

    // Blinn-Phong / microfacet-inspired specular (skip on back-lit or fully shadowed fragments)
    let r = clamp(roughness, 0.08, 1.0);
    let f0 = mix(vec3f(0.04), albedo, metallic);
    var spec = vec3f(0.0);
    if ndl_raw > 0.0 && shadow > 0.001 && live.sun_dir.w > 0.001 {
        let h = normalize(sun_l + v);
        let ndh = max(dot(n, h), 0.0);
        let spec_pow = mix(140.0, 6.0, r * r);
        let spec_norm = (spec_pow + 8.0) / 28.0;
        let spec_term = pow(ndh, spec_pow) * spec_norm * (1.0 - r * 0.88) * 0.09;
        spec = f0 * live.key_color.rgb * (live.sun_dir.w * spec_term * ndl_raw * shadow);
    }

    // Subtle rim/ambient sky bounce for metallic surfaces
    let omv = 1.0 - max(dot(n, v), 0.0);
    let omv2 = omv * omv;
    let fresnel = omv2 * omv2;
    let env_spec = f0 * mix(live.hemi_ground.rgb, live.hemi_sky.rgb, hemi_t) * ((1.0 - r) * (0.14 + 0.25 * fresnel));

    var direct = key_diff + fill_diff;
    if live.beacon.w > .001 {
        let delta = live.beacon.xyz - world_pos;
        let d2 = max(.08, dot(delta,delta));
        // Match the harbour's warm 15-unit point light and 1.7 falloff.
        if d2 < 225. {
            let taper = 1. - (d2/225.)*(d2/225.);
            let incidence = max(0., dot(n,delta)*inverseSqrt(d2));
            direct += vec3f(1.,.597,.147) * (.36*live.beacon.w*incidence*taper*taper*pow(d2,-.85));
        }
    }
    return diff_color * (ambient + direct) + spec + env_spec;
}

// ============================================================================
// SKY DOME PASS
// ============================================================================
struct SkyOut {
    @builtin(position) position: vec4f,
    @location(0) ndc: vec2f,
};

@vertex fn vs_sky(@builtin(vertex_index) idx: u32) -> SkyOut {
    let pos = array<vec2f, 3>(
        vec2f(-1.0, -1.0),
        vec2f(3.0, -1.0),
        vec2f(-1.0, 3.0),
    );
    let p = pos[idx];
    return SkyOut(vec4f(p, 1.0, 1.0), p);
}

@fragment fn fs_sky(i: SkyOut) -> @location(0) vec4f {
    let near_p = live.inv_vp * vec4f(i.ndc, -1.0, 1.0);
    let far_p = live.inv_vp * vec4f(i.ndc, 1.0, 1.0);
    let dir = normalize(far_p.xyz / far_p.w - near_p.xyz / near_p.w);
    let elev = clamp(dir.y, 0.0, 1.0);

    let low = mix(live.sky_horizon.rgb, live.sky_haze.rgb, smoothstep(0.0, 0.18, elev));
    var sky = mix(low, live.sky_zenith.rgb, smoothstep(0.14, 0.72, elev));

    let sun_l = normalize(live.sun_dir.xyz);
    let sun_dot = max(dot(dir, sun_l), 0.0);
    let glow = pow(sun_dot, 8.0) * live.sky_zenith.w * 0.45 + pow(sun_dot, 64.0) * live.sky_zenith.w * 0.35;
    sky += live.sky_glow.rgb * glow;

    return vec4f(aces_srgb(sky), 1.0);
}


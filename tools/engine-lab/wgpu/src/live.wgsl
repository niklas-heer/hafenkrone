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

// ============================================================================
// OPAQUE WORLD & TERRAIN & INSTANCED PASSES
// ============================================================================
struct WorldIn {
    @location(0) pos: vec3f,
    @location(1) normal: vec3f,
    @location(2) uv: vec2f,
    @location(3) color: vec3f,
    @location(4) packed: u32,
};

struct InstanceIn {
    @location(5) col0: vec4f,
    @location(6) col1: vec4f,
    @location(7) col2: vec4f,
    @location(8) col3: vec4f,
    @location(9) tint: vec4f, // rgb = linear instanceColor, w = wind sway amp
};

struct WorldOut {
    @builtin(position) position: vec4f,
    @location(0) world_pos: vec3f,
    @location(1) normal: vec3f,
    @location(2) uv: vec2f,
    @location(3) color: vec3f,
    @location(4) @interpolate(flat) packed: u32,
};

@vertex fn vs_world(v: WorldIn) -> WorldOut {
    var out: WorldOut;
    out.position = to_clip(live.vp, v.pos);
    out.world_pos = v.pos;
    out.normal = v.normal;
    out.uv = v.uv;
    out.color = v.color;
    out.packed = v.packed;
    return out;
}

fn pose_instance(v: WorldIn, inst: InstanceIn) -> WorldOut {
    let model = mat4x4f(inst.col0, inst.col1, inst.col2, inst.col3);
    var wp = (model * vec4f(v.pos, 1.0)).xyz;
    let sway = inst.tint.w;
    if sway > 0.0 {
        let t = live.camera_pos.w;
        let phase = wp.x * 0.45 + wp.z * 0.38;
        let lift = max(v.pos.y, 0.0);
        wp.x += sin(t * 1.15 + phase) * sway * lift;
        wp.z += cos(t * 0.9 + phase * 1.1) * sway * 0.65 * lift;
    }
    let rot = mat3x3f(inst.col0.xyz, inst.col1.xyz, inst.col2.xyz);
    let wn = normalize(rot * v.normal);

    var out: WorldOut;
    out.position = to_clip(live.vp, wp);
    out.world_pos = wp;
    out.normal = wn;
    out.uv = v.uv;
    out.color = v.color * inst.tint.rgb;
    out.packed = v.packed;
    return out;
}

@vertex fn vs_instanced(v: WorldIn, inst: InstanceIn) -> WorldOut {
    return pose_instance(v, inst);
}

// Screen-space height-map normal perturbation (Mikkelsen / Three.js perturbNormalArb).
// Reads linear height packed in tex_array.a using explicit UV gradients so mipmaps and
// anisotropic filtering match the base tap while untextured/unbumped fragments skip the
// extra taps safely in non-uniform control flow.
fn perturb_bump_normal(
    n: vec3f,
    d_pos_dx: vec3f,
    d_pos_dy: vec3f,
    uv: vec2f,
    d_uv_dx: vec2f,
    d_uv_dy: vec2f,
    tex_layer: i32,
    h0: f32,
    bump_scale: f32,
) -> vec3f {
    let lx = length(d_pos_dx);
    let ly = length(d_pos_dy);
    if lx <= 1e-6 || ly <= 1e-6 {
        return n;
    }
    let sigma_x = d_pos_dx / lx;
    let sigma_y = d_pos_dy / ly;
    let r1 = cross(sigma_y, n);
    let r2 = cross(n, sigma_x);
    let det = dot(sigma_x, r1);
    if abs(det) <= 1e-4 {
        return n;
    }
    let hx = textureSampleGrad(tex_array, tex_sampler, uv + d_uv_dx, tex_layer, d_uv_dx, d_uv_dy).a;
    let hy = textureSampleGrad(tex_array, tex_sampler, uv + d_uv_dy, tex_layer, d_uv_dx, d_uv_dy).a;
    let db_x = bump_scale * (hx - h0);
    let db_y = bump_scale * (hy - h0);
    let grad = sign(det) * (db_x * r1 + db_y * r2);
    return safe_normalize(abs(det) * n - grad);
}

// Port of StreetSightline. Open a narrow screen-door view through buildings
// between the camera and the followed traveller. Only the main colour pass
// calls this, so shadows and reflections keep the whole building.
fn hides_traveller(world_pos: vec3f, pixel: vec2f) -> bool {
    let focus = live.street_focus;
    let depth = (live.vp * vec4f(world_pos, 1.0)).w;
    if focus.w <= depth + 0.56 { return false; }
    // Extend the camera ray to the traveller's depth and measure the miss there.
    let eye = live.camera_pos.xyz;
    let sight = eye + (world_pos - eye) * (focus.w / depth) - focus.xyz;
    let cut = 1.0 - smoothstep(0.54, 0.68, length(sight));
    // All layers share one pattern, so overlapping walls fade like one surface.
    let grain = fract(52.982 * fract(dot(pixel, vec2f(0.06711, 0.00584))));
    return grain < cut;
}

// Keep discard unreachable from the ordinary opaque pass. Even a disabled
// conditional discard defeated early depth rejection in WebKit on Apple GPUs.
@fragment fn fs_world(i: WorldOut, @builtin(front_facing) front: bool) -> @location(0) vec4f {
    return shade_world(i, front);
}

@fragment fn fs_street(i: WorldOut, @builtin(front_facing) front: bool) -> @location(0) vec4f {
    let color = shade_world(i, front);
    // Bit 27 marks buildings. Keep derivatives and texture taps before discard.
    if (i.packed & 0x08000000u) != 0u && hides_traveller(i.world_pos, i.position.xy) {
        discard;
    }
    return color;
}

fn shade_world(i: WorldOut, front: bool) -> vec4f {
    let tex_layer = i.packed & 0xffu;
    let roughness = f32((i.packed >> 8u) & 0xffu) * (1.0 / 255.0);
    let emissive_mask = f32((i.packed >> 16u) & 0xffu) * 0.01;
    let kind = (i.packed >> 24u) & 0x07u;
    let flags = (i.packed >> 28u) & 0x0fu;
    let metallic = select(0.0, 0.45, (flags & 1u) != 0u);
    let bump_bits = (flags >> 1u) & 0x07u;
    let bump_scale = f32(bump_bits) * 0.0064;
    let is_foliage = select(0.0, 1.0, kind == 3u);
    let is_building = (i.packed & 0x08000000u) != 0u;

    let d_pos_dx = dpdx(i.world_pos);
    let d_pos_dy = dpdy(i.world_pos);
    let d_uv_dx = dpdx(i.uv);
    let d_uv_dy = dpdy(i.uv);
    let texel = textureSample(tex_array, tex_sampler, i.uv, i32(tex_layer));
    var albedo = texel.rgb * i.color;

    var geo_n = safe_normalize(i.normal);
    if !front {
        geo_n = -geo_n;
    }
    let cam_delta = live.camera_pos.xyz - i.world_pos;
    let cam_d2 = dot(cam_delta, cam_delta);
    var n = geo_n;

    // Architectural grounding: gently deepen eave soffits and lower wall skirts
    // while keeping stonework bright, warm, and sunlit.
    if is_foliage < 0.5 && emissive_mask <= 0.005 {
        let eave_ao = mix(1.0, 0.85, smoothstep(-0.08, -0.75, geo_n.y));
        var skirt_ao = 1.0;
        if is_building && abs(geo_n.y) < 0.45 {
            skirt_ao = mix(0.94, 1.0, smoothstep(0.35, 0.85, i.world_pos.y));
        }
        let patina = 1.0 + (value_noise(i.world_pos.xz * 0.38) - 0.5) * 0.045;
        albedo *= eave_ao * skirt_ao * patina;
    } else if is_foliage > 0.5 {
        // Painterly 3D leaf-cluster breakup and dappled micro-relief on woodland canopies.
        let crown = clamp(geo_n.y * 0.5 + 0.5, 0.0, 1.0);
        let detail_fade = 1.0 - smoothstep(450.0, 2200.0, cam_d2);
        var leaf = 0.5;
        if detail_fade > 0.01 {
            let p_coarse = i.world_pos * 4.4;
            let p_fine = i.world_pos * 10.8;
            let c0 = value_noise3(p_coarse);
            let f0 = value_noise3(p_fine);
            leaf = c0 * 0.62 + f0 * 0.38;
            let eps = 0.14;
            let gx = value_noise3(p_coarse + vec3f(eps, 0.0, 0.0)) - c0;
            let gy = value_noise3(p_coarse + vec3f(0.0, eps, 0.0)) - c0;
            let gz = value_noise3(p_coarse + vec3f(0.0, 0.0, eps)) - c0;
            n = safe_normalize(geo_n + vec3f(gx, gy, gz) * (1.35 * detail_fade));
        }
        let dapple = mix(0.84, 1.15, mix(0.5, leaf, detail_fade));
        albedo *= mix(vec3f(0.78, 0.85, 0.87), vec3f(1.10, 1.06, 0.92), crown) * dapple;
    }
    if bump_scale > 0.0 && tex_layer != 0u && cam_d2 < 1024.0 {
        n = perturb_bump_normal(
            geo_n,
            d_pos_dx,
            d_pos_dy,
            i.uv,
            d_uv_dx,
            d_uv_dy,
            i32(tex_layer),
            texel.a,
            bump_scale,
        );
    }
    var shadow = 0.0;
    if is_foliage > 0.5 || dot(n, live.sun_dir.xyz) > 0.0 {
        shadow = sample_shadow(i.world_pos, geo_n);
    }
    var lit = shade_surface(albedo, n, i.world_pos, roughness, metallic, shadow, is_foliage);

    // Warm glowing windows respond directly to Hafenkrone daylight curve.
    if emissive_mask > 0.005 {
        let glow_strength = emissive_mask * live.window_emissive.w;
        lit += texel.rgb * live.window_emissive.rgb * glow_strength * 0.85;
    }

    let fogged = apply_fog(lit, i.world_pos);
    return vec4f(aces_srgb(fogged), 1.0);
}

// ============================================================================
// PAINTERLY TERRAIN PASS (recreates threeTerrainShaders.ts)
// ============================================================================
struct TerrainOut {
    @builtin(position) position: vec4f,
    @location(0) world_pos: vec3f,
    @location(1) normal: vec3f,
    @location(2) mask: vec4f,   // wet, sand, rock, forest
    @location(3) color: vec3f,
    @location(4) @interpolate(flat) packed: u32,
};

@vertex fn vs_terrain(v: WorldIn) -> TerrainOut {
    var out: TerrainOut;
    out.position = to_clip(live.vp, v.pos);
    out.world_pos = v.pos;
    out.normal = v.normal;
    out.mask = unpack4x8unorm(bitcast<u32>(v.uv.x));
    out.color = v.color;
    out.packed = v.packed;
    return out;
}

@fragment fn fs_terrain(i: TerrainOut) -> @location(0) vec4f {
    let tex_layer = i32(i.packed & 0xffu);
    let paving_layer = i32(live.water_tint.w);
    let wp = i.world_pos.xz + live.island_info.zw;
    let rot = mat2x2f(0.7986355, 0.6018150, -0.6018150, 0.7986355);
    let wp_rot = rot * wp;

    let view_dist = length(live.camera_pos.xyz - i.world_pos);
    let detail_fade = 1.0 - smoothstep(44.0, 128.0, view_dist);
    let macro_fade = 1.0 - smoothstep(88.0, 210.0, view_dist);

    let wash_a = value_noise(wp * 0.085);
    let macro_a = value_noise(wp * 0.14);
    let macro_b = value_noise(wp_rot * 0.36 + vec2f(5.3, 2.7));

    // Dual-scale rotated painterly terrain map + ground wear + yard paving
    let sample_a = textureSample(tex_array, tex_sampler, wp / 10.5, tex_layer).rgb;
    let sample_b = textureSample(tex_array, tex_sampler, wp_rot / 23.5 + vec2f(0.37, 0.71), tex_layer).rgb;
    var detail = mix(sample_a, sample_b, smoothstep(0.22, 0.78, wash_a));
    detail = mix(detail, vec3f(0.79), smoothstep(56.0, 145.0, view_dist) * 0.42);

    let wear_uv = clamp((i.world_pos.xz + 0.5) / max(live.island_info.xy, vec2f(1.0)), vec2f(0.0), vec2f(1.0));
    let wear = textureSample(ground_wear, wear_sampler, wear_uv).r;
    let yard_uv = i.world_pos.xz * 0.9;
    let d_yard_dx = dpdx(yard_uv);
    let d_yard_dy = dpdy(yard_uv);

    var micro = 0.5;
    var turf = 0.5;
    if detail_fade > 0.005 || wear > 0.02 {
        micro = value_noise(wp * 1.65 + vec2f(macro_a * 0.8, -macro_b * 0.8));
        turf = value_noise(vec2f(wp.x * 3.9 + macro_a * 1.3, wp.y * 5.2 - macro_b * 1.3));
    }

    let wet = clamp(i.mask.x, 0.0, 1.0);
    let sand = clamp(i.mask.y, 0.0, 1.0);
    let rock = clamp(i.mask.z, 0.0, 1.0);
    let forest = clamp(i.mask.w, 0.0, 1.0);
    let meadow = clamp(1.0 - sand - rock * 0.9, 0.0, 1.0);

    // Meadow & woodland brushwork
    let meadow_grain = ((macro_a * 0.52 + macro_b * 0.48) - 0.5) * 0.32 * macro_fade
        + (micro - 0.5) * 0.17 * detail_fade
        + (turf - 0.5) * 0.14 * detail_fade;
    let forest_grain = ((micro - 0.5) * 0.11 + (turf - 0.5) * 0.07) * detail_fade * forest;
    let warm_shift = (macro_b - 0.5) * 0.24 * meadow * macro_fade;
    let meadow_tint = vec3f(
        1.0 + meadow_grain + warm_shift - forest_grain * 0.4,
        0.89 + meadow_grain + warm_shift * 0.32 - forest_grain * 0.22,
        1.2 + meadow_grain - warm_shift * 0.6 - forest_grain * 0.35,
    );
    detail *= mix(vec3f(1.0), meadow_tint, meadow);

    // Beach sand ripples
    if sand > 0.005 && detail_fade > 0.005 {
        let ripple = sin((wp.x * 2.25 + wp.y * 1.35 + macro_a * 2.6) * 3.14159);
        let sand_detail = (ripple * 0.036 + (micro - 0.5) * 0.095 + (turf - 0.5) * 0.06) * detail_fade;
        detail *= 1.0 + sand_detail * sand;
    }

    // Coastal bluff rock strata
    if rock > 0.005 && detail_fade > 0.005 {
        let strata = sin(i.world_pos.y * 29.0 + macro_b * 3.8 + macro_a * 2.2);
        let crag = value_noise(wp_rot * 2.6);
        let rock_relief = (strata * 0.13 + (crag - 0.5) * 0.18) * detail_fade;
        detail *= 1.0 + rock_relief * rock;
    }

    // Wet tide-line & worn earth around buildings
    detail *= mix(1.0, 0.83, wet * 0.7);
    let dirt = smoothstep(0.06, 0.55, wear + (turf - 0.5) * 0.17);
    detail *= mix(vec3f(1.0), vec3f(1.12, 0.65, 0.88), dirt * meadow);

    var albedo = i.color * detail;
    if wear > 0.14 && wet < 0.995 {
        let paved = smoothstep(0.25, 0.47, wear + (turf - 0.5) * 0.17) * (1.0 - wet);
        if paved > 0.001 {
            let yard = textureSampleGrad(tex_array, tex_sampler, yard_uv, paving_layer, d_yard_dx, d_yard_dy).rgb;
            albedo = mix(albedo, yard * (0.57 + micro * 0.29), paved);
        }
    }
    albedo *= 1.0 - 0.36 * smoothstep(0.51, 0.92, wear);

    var roughness = 0.93;
    roughness = mix(roughness, 0.80, rock * 0.65);
    roughness = mix(roughness, 0.88, sand * 0.35);
    roughness = mix(roughness, 0.35, wet * 0.82);

    let n = normalize(i.normal);
    var shadow = 0.0;
    if dot(n, live.sun_dir.xyz) > 0.0 {
        shadow = sample_shadow(i.world_pos, n);
    }
    let lit = shade_surface(albedo, n, i.world_pos, roughness, 0.0, shadow, 0.0);
    let fogged = apply_fog(lit, i.world_pos);
    return vec4f(aces_srgb(fogged), 1.0);
}

// ============================================================================
// ANIMATED WATER PASS (3-wave vertex displacement + counter-drifting ripples + Fresnel)
// ============================================================================
struct WaterOut {
    @builtin(position) position: vec4f,
    @location(0) world_pos: vec3f,
    @location(1) normal: vec3f,
    @location(2) uv: vec2f,
    @location(3) color: vec3f,
    @location(4) @interpolate(flat) packed: u32,
};

@vertex fn vs_water(v: WorldIn) -> WaterOut {
    let t = live.camera_pos.w;
    let center = live.island_info.xy * 0.5;
    let dist = length(v.pos.xz - center);
    let outer_damp = 1.0 - smoothstep(85.0, 175.0, dist);

    // Exact 3-wave Hafenkrone swell from threeWaves.ts
    let a = v.pos.x * 0.44 + t * 1.35;
    let b = v.pos.z * 0.36 + t * 1.05;
    let c = (v.pos.x + v.pos.z) * 0.28 - t * 0.85;
    let wave_y = (sin(a) * 0.032 + cos(b) * 0.024 + sin(c) * 0.014) * outer_damp;

    let dhdx = (cos(a) * 0.032 * 0.44 + cos(c) * 0.014 * 0.28) * outer_damp * 0.7;
    let dhdz = (-sin(b) * 0.024 * 0.36 + cos(c) * 0.014 * 0.28) * outer_damp * 0.7;
    let wave_n = normalize(vec3f(-dhdx, 1.0, -dhdz));

    let wp = vec3f(v.pos.x, v.pos.y + wave_y, v.pos.z);

    var out: WaterOut;
    out.position = to_clip(live.vp, wp);
    out.world_pos = wp;
    out.normal = wave_n;
    out.uv = v.uv;
    out.color = v.color;
    out.packed = v.packed;
    return out;
}

@fragment fn fs_water(i: WaterOut) -> @location(0) vec4f {
    let t = live.camera_pos.w;
    let water_layer = i32(i.packed & 0xffu);
    let view_dist = length(live.camera_pos.xyz - i.world_pos);
    let close_fade = 1.0 - smoothstep(36.0, 118.0, view_dist);

    // Counter-drifting rotated painterly water map (matches threeTerrainShaders.ts)
    let rot = mat2x2f(0.8191520, 0.5735764, -0.5735764, 0.8191520);
    let uv_a = i.uv + vec2f(t * 0.014, t * 0.009);
    let uv_b = rot * (i.uv * 0.63) + vec2f(-t * 0.011, t * 0.014);
    let tex_a = textureSample(tex_array, tex_sampler, uv_a, water_layer).rgb;
    let tex_b = textureSample(tex_array, tex_sampler, uv_b, water_layer).rgb;
    let sampled = mix(tex_a, tex_b, 0.38);

    let base_col = i.color * live.water_tint.rgb;
    let calm_water = base_col * vec3f(0.69, 0.81, 0.89);
    let albedo = mix(calm_water, base_col * sampled, close_fade);

    // Organic ripple normal derived from counter-drifting water texture contrast + value noise
    let p = i.world_pos.xz;
    let n1 = value_noise(p * 0.85 + vec2f(t * 0.42, t * 0.24)) - 0.5;
    let n2 = value_noise((rot * p) * 1.45 + vec2f(-t * 0.31, t * 0.37)) - 0.5;
    let crest_dx = (tex_a.g - tex_b.g) * 0.35 + n1 * 0.28 + n2 * 0.18;
    let crest_dz = (tex_a.b - tex_b.r) * 0.35 + n2 * 0.28 - n1 * 0.18;
    let ripple_amp = 0.22 * close_fade + 0.03;
    let n = normalize(i.normal + vec3f(crest_dx * ripple_amp, 0.0, crest_dz * ripple_amp));

    let sun_l = normalize(live.sun_dir.xyz);
    let fill_l = normalize(live.fill_dir.xyz);
    let v = normalize(live.camera_pos.xyz - i.world_pos);
    let shadow_raw = sample_shadow(i.world_pos, vec3f(0.0, 1.0, 0.0));
    // Keep rippled sky visible inside cast shadows on water
    let shadow = mix(1.0, shadow_raw, 0.36);

    let ndl = max(dot(n, sun_l), 0.0);
    let fill_ndl = max(dot(n, fill_l), 0.0);
    let hemi_t = clamp(n.y * 0.5 + 0.5, 0.0, 1.0);
    let ambient = mix(live.hemi_ground.rgb, live.hemi_sky.rgb, hemi_t) * live.hemi_sky.w * 0.44;
    let key_diff = live.key_color.rgb * (live.sun_dir.w * 0.36 * ndl * shadow);
    let fill_diff = live.fill_color.rgb * (live.fill_dir.w * 0.20 * fill_ndl);

    // Subtle Fresnel sky tint & soft-compressed sunlit ripple highlights (matches threeTerrainShaders.ts)
    let ndv = max(dot(n, v), 0.0);
    let fresnel = 0.02 + 0.98 * pow(1.0 - ndv, 4.5);
    let sky_refl = mix(live.sky_zenith.rgb, live.sky_horizon.rgb, pow(1.0 - ndv, 1.8));

    let h = normalize(sun_l + v);
    let ndh = max(dot(n, h), 0.0);
    let raw_spec = (pow(ndh, 160.0) * 1.4 + pow(ndh, 42.0) * 0.18) * live.sun_dir.w * shadow;
    let compressed_spec = raw_spec * 0.22 / (1.0 + 2.0 * raw_spec);
    let spec = live.key_color.rgb * (compressed_spec * (0.25 + 0.75 * close_fade));

    var lit = albedo * (ambient + key_diff + fill_diff);
    lit = mix(lit, sky_refl, clamp(fresnel * 0.16, 0.0, 0.22));
    lit += spec;
    lit += live.water_emissive.rgb * live.sky_glow.w;

    let fogged = apply_fog(lit, i.world_pos);
    return vec4f(aces_srgb(fogged), 0.96);
}

// ============================================================================
// COASTAL FOAM & RIPPLE RIBBON PASS
// ============================================================================
struct FoamOut {
    @builtin(position) position: vec4f,
    @location(0) world_pos: vec3f,
    @location(1) uv: vec2f,
    @location(2) params: vec3f, // x = wave_phase, y = coast_exposure, z = base_opacity
    @location(3) @interpolate(flat) packed: u32,
};

@vertex fn vs_foam(v: WorldIn) -> FoamOut {
    let t = live.camera_pos.w;
    let kind = (v.packed >> 24u) & 0x0fu;
    let is_ripple = kind == 5u;
    let lap = sin(t * 1.55 - select(0.0, 1.45, is_ripple));
    let lift = lap * select(0.012, 0.009, is_ripple);
    let wp = vec3f(v.pos.x, v.pos.y + lift, v.pos.z);

    var out: FoamOut;
    out.position = to_clip(live.vp, wp);
    out.world_pos = wp;
    out.uv = v.uv;
    out.params = v.normal; // packed (wavePhase, coastExposure, baseOpacity)
    out.packed = v.packed;
    return out;
}

@fragment fn fs_foam(i: FoamOut) -> @location(0) vec4f {
    let t = live.camera_pos.w;
    let tex_layer = i32(i.packed & 0xffu);
    let kind = (i.packed >> 24u) & 0x0fu;
    let is_ripple = kind == 5u;

    let wave_speed = select(1.55, 1.38, is_ripple);
    let swash_amp = select(0.11, 0.085, is_ripple);
    let wave_phase = i.params.x;
    let exposure = i.params.y;
    let base_opacity = i.params.z;

    let local_lap = sin(t * wave_speed + wave_phase);
    let slow_swell = 0.5 + 0.5 * sin(t * (wave_speed * 0.41) + wave_phase * 0.62 + 1.35);
    let swash_shift = local_lap * swash_amp * (0.62 + exposure * 0.56);

    let uv1 = vec2f(i.uv.x + t * select(0.022, -0.016, is_ripple), clamp(i.uv.y - swash_shift, 0.0, 1.0));
    let uv2 = vec2f(i.uv.x * 0.59 + 0.37 - t * 0.011, clamp(i.uv.y - swash_shift * 0.65, 0.0, 1.0));
    let tex1 = textureSample(tex_array, tex_sampler, uv1, tex_layer);
    let tex2 = textureSample(tex_array, tex_sampler, uv2, tex_layer);

    let edge_fade = smoothstep(0.0, 0.20, i.uv.y) * smoothstep(1.0, 0.72, i.uv.y);
    let patch_n = value_noise(i.world_pos.xz * 0.24 + vec2f(slow_swell * 0.25, -slow_swell * 0.18));
    let cove_calm = mix(0.28, 1.0, smoothstep(0.14, 0.78, patch_n + exposure * 0.44));
    let pulse = (0.72 + (local_lap * 0.5 + 0.5) * 0.28) * (0.86 + slow_swell * 0.14);
    let view_dist = length(live.camera_pos.xyz - i.world_pos);
    let dist_soft = 1.0 - smoothstep(65.0, 165.0, view_dist) * 0.38;

    let rgb = mix(tex1.rgb, tex2.rgb, 0.34) * live.foam_color.rgb;
    let alpha = mix(tex1.a, max(tex1.a * 0.85, tex2.a * 0.92), 0.42)
        * edge_fade * cove_calm * pulse * dist_soft * base_opacity * 0.62 * live.sky_haze.w;

    let fogged = apply_fog(rgb, i.world_pos);
    return vec4f(aces_srgb(fogged), clamp(alpha, 0.0, 0.92));
}

// ============================================================================
// ACTORS & PLACEMENT OVERLAYS (with real lighting + directional shadows)
// ============================================================================
struct ActorGeom {
    world_pos: vec3f,
    normal: vec3f,
    color: vec3f,
    unlit: f32,
    cast_shadow: f32,
};

fn build_actor_vertex(item: vec4f, i: u32) -> ActorGeom {
    let corners = array<u32, 36>(
        0,2,1, 1,2,3,
        4,5,6, 6,5,7,
        0,4,2, 2,4,6,
        1,3,5, 5,3,7,
        2,6,3, 3,6,7,
        0,1,4, 4,1,5,
    );
    let face_normals = array<vec3f, 6>(
        vec3f(0.0, 0.0, -1.0),
        vec3f(0.0, 0.0, 1.0),
        vec3f(-1.0, 0.0, 0.0),
        vec3f(1.0, 0.0, 0.0),
        vec3f(0.0, 1.0, 0.0),
        vec3f(0.0, -1.0, 0.0),
    );
    let c = corners[i % 36u];
    let face = (i % 36u) / 6u;
    let unit = vec3f(f32(c & 1u), f32((c >> 1u) & 1u), f32((c >> 2u) & 1u)) - 0.5;
    var n = face_normals[face];
    let second = i >= 36u;
    let t = live.camera_pos.w;

    let cart = item.w == 1.0;
    var size = select(vec3f(0.22, 0.55, 0.22), vec3f(0.55, 0.45, 0.8), cart);
    var paint = select(vec3f(0.9, 0.22, 0.07), vec3f(0.27, 0.12, 0.04), cart);
    var center = item.xyz;

    if item.w >= 10.0 {
        // Windmill sails
        let angle = -t * 0.92 + select(0.0, 1.570796, second);
        let yaw = item.w - 20.0;
        let v = unit * vec3f(0.18, 2.54, 0.075);
        let ca = cos(angle);
        let sa = sin(angle);
        let cy = cos(yaw);
        let sy = sin(yaw);
        let x = ca * v.x - sa * v.y;
        let y = sa * v.x + ca * v.y;
        let blade = vec3f(cy * x + sy * v.z, y, -sy * x + cy * v.z);
        let nx = ca * n.x - sa * n.y;
        let ny = sa * n.x + ca * n.y;
        let bn = normalize(vec3f(cy * nx + sy * n.z, ny, -sy * nx + cy * n.z));
        return ActorGeom(center + blade, bn, vec3f(0.94, 0.82, 0.58), 0.0, 1.0);
    } else if item.w == 2.0 {
        // Fallback conifer (only when instanced woodland is absent)
        let variation = fract(sin(dot(item.xz, vec2f(3.1, 7.7))) * 426.3);
        size = vec3f(0.16, 0.57, 0.16);
        paint = vec3f(0.24, 0.13, 0.06);
        if !second {
            let width = select(0.86, 0.06, unit.y > 0.0);
            let height = (unit.y + 0.5) * (1.13 + 0.63 * variation);
            let wind = 0.026 * height * sin(t + center.z);
            let green = mix(vec3f(0.05, 0.20, 0.11), vec3f(0.24, 0.46, 0.09), variation);
            let fn_tree = normalize(vec3f(n.x, max(n.y, 0.45), n.z));
            return ActorGeom(center + vec3f(unit.x * width + wind, height + 0.37, unit.z * width), fn_tree, green, 0.0, 1.0);
        }
    } else if item.w >= 6.0 {
        // District freight wagon: timber bed, canvas top, wheels & straps
        let side = select(-1.0, 1.0, second);
        var offset = vec3f(0.0);
        if item.w < 8.0 {
            size = select(vec3f(0.42, 0.21, 0.8), vec3f(0.38, 0.17, 0.68), second);
            offset.y = select(0.105, 0.315, second);
            paint = select(vec3f(0.29, 0.11, 0.035), vec3f(0.90, 0.67, 0.34), second);
        } else if fract(item.w) == 0.5 {
            size = vec3f(0.39, 0.18, 0.04);
            offset = vec3f(0.0, 0.315, 0.22 * side);
            paint = vec3f(0.36, 0.17, 0.065);
        } else {
            size = vec3f(0.065, 0.25, 0.25);
            offset = vec3f(0.241 * side, 0.0, select(-0.23, 0.23, fract(item.w) > 0.0));
            paint = vec3f(0.078, 0.04, 0.018);
        }
        let v = offset + (unit + vec3f(0.0, 0.5, 0.0)) * size;
        let horizontal = floor(item.w) == 6.0 || floor(item.w) == 8.0;
        let wp = center + select(v, vec3f(v.z, v.y, -v.x), horizontal);
        let wn = select(n, vec3f(n.z, n.y, -n.x), horizontal);
        return ActorGeom(wp, wn, paint, 0.0, 1.0);
    } else if item.w >= 5.0 {
        // Commuter / district walker with coat & head
        let id = u32(fract(item.w) * 256.0);
        let coats = array<vec3f, 6>(
            vec3f(0.04, 0.22, 0.28), vec3f(0.61, 0.16, 0.10),
            vec3f(0.18, 0.36, 0.20), vec3f(0.88, 0.55, 0.16),
            vec3f(0.24, 0.16, 0.34), vec3f(0.12, 0.30, 0.56),
        );
        let height = 0.27 + 0.017 * f32(id % 7u);
        let hair = mix(vec3f(0.09, 0.04, 0.02), vec3f(0.65, 0.39, 0.11), f32(id % 5u) * 0.25);
        size = select(vec3f(0.14, height, 0.13), vec3f(0.112), second);
        paint = select(coats[id % 6u], mix(vec3f(0.71, 0.39, 0.21), hair, unit.y + 0.5), second);
        if second {
            center.y += height;
        }
    } else if item.w >= 3.0 {
        // Placement preview pad (green valid / red invalid)
        size = vec3f(0.92, 0.04, 0.92);
        paint = select(vec3f(0.16, 0.85, 0.32), vec3f(0.95, 0.16, 0.12), item.w == 4.0);
        if second {
            size = vec3f(0.0);
        }
        return ActorGeom(center + (unit + vec3f(0.0, 0.5, 0.0)) * size, n, paint, 1.0, 0.0);
    } else if second {
        // Head for standard pedestrian / canvas lid for standard carrier
        if cart {
            size = vec3f(0.46, 0.20, 0.68);
            paint = vec3f(0.92, 0.78, 0.52);
            center.y += 0.42;
        } else {
            size = vec3f(0.16, 0.16, 0.16);
            paint = vec3f(0.76, 0.48, 0.30);
            center.y += 0.54;
        }
    }
    return ActorGeom(center + (unit + vec3f(0.0, 0.5, 0.0)) * size, n, paint, 0.0, 1.0);
}

struct ActorOut {
    @builtin(position) position: vec4f,
    @location(0) world_pos: vec3f,
    @location(1) normal: vec3f,
    @location(2) color: vec3f,
    @location(3) unlit: f32,
};

@vertex fn vs_actor(@location(0) item: vec4f, @builtin(vertex_index) i: u32) -> ActorOut {
    let g = build_actor_vertex(item, i);
    return ActorOut(to_clip(live.vp, g.world_pos), g.world_pos, g.normal, g.color, g.unlit);
}

@fragment fn fs_actor(i: ActorOut) -> @location(0) vec4f {
    let n = normalize(i.normal);
    var shadow = 0.0;
    if i.unlit < 0.5 && dot(n, live.sun_dir.xyz) > 0.0 {
        shadow = sample_shadow(i.world_pos, n);
    }
    let lit = shade_surface(i.color, n, i.world_pos, 0.82, 0.0, shadow, 0.0);
    let base = mix(lit, i.color * 1.15, i.unlit);
    let fogged = apply_fog(base, i.world_pos);
    return vec4f(aces_srgb(fogged), 1.0);
}

// ============================================================================
// SHADOW MAP PASSES (Depth32Float, uniform bind group only)
// ============================================================================
@vertex fn vs_shadow_world(v: WorldIn) -> @builtin(position) vec4f {
    return to_clip(live.light_vp, v.pos);
}

@vertex fn vs_shadow_instanced(v: WorldIn, inst: InstanceIn) -> @builtin(position) vec4f {
    let model = mat4x4f(inst.col0, inst.col1, inst.col2, inst.col3);
    var wp = (model * vec4f(v.pos, 1.0)).xyz;
    let sway = inst.tint.w;
    if sway > 0.0 {
        let t = live.camera_pos.w;
        let phase = wp.x * 0.45 + wp.z * 0.38;
        let lift = max(v.pos.y, 0.0);
        wp.x += sin(t * 1.15 + phase) * sway * lift;
        wp.z += cos(t * 0.9 + phase * 1.1) * sway * 0.65 * lift;
    }
    return to_clip(live.light_vp, wp);
}

@vertex fn vs_shadow_actor(@location(0) item: vec4f, @builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
    let g = build_actor_vertex(item, i);
    if g.cast_shadow < 0.5 {
        return vec4f(2.0, 2.0, 2.0, 1.0);
    }
    return to_clip(live.light_vp, g.world_pos);
}

// ============================================================================
// ARTICULATED WALKERS & FREIGHT HANDCARTS (per-frame poses + matching shadows)
// ============================================================================
fn srgb_u24_to_linear(word: u32) -> vec3f {
    let s = vec3f(
        f32((word >> 16u) & 0xffu),
        f32((word >> 8u) & 0xffu),
        f32(word & 0xffu),
    ) * (1.0 / 255.0);
    return select(
        pow((s + 0.055) / 1.055, vec3f(2.4)),
        s / 12.92,
        s <= vec3f(0.04045),
    );
}

fn rot_x(v: vec3f, ca: f32, sa: f32) -> vec3f {
    return vec3f(v.x, v.y * ca - v.z * sa, v.y * sa + v.z * ca);
}

fn rot_y(v: vec3f, cy: f32, sy: f32) -> vec3f {
    return vec3f(v.x * cy + v.z * sy, v.y, -v.x * sy + v.z * cy);
}

struct FigureVertIn {
    @location(0) pos: vec3f,
    @location(1) normal: vec3f,
    @location(2) joint: vec4f, // x = pivot_y, y = swing_dir / pivot_z, z = part_id, w = swatch_id
};

struct WalkerInstIn {
    @location(3) origin_yaw: vec4f, // xyz = world pos, w = yaw
    @location(4) pose: vec4f,       // x = width_scale, y = height_scale, z = gait_phase, w = stride_amp
    @location(5) wardrobe: vec4u,   // x = garment|(prop<<24)|(hat<<27)|(torsoStyle<<28), y = skin|(headYaw<<24), z = hat|(hatStyle<<24), w = leg|(tint<<24)
};

struct CartInstIn {
    @location(3) origin_yaw: vec4f, // xyz = world pos, w = yaw
    @location(4) motion: vec4f,     // x = scale, y = wheel_phase, z = moving_amp, w = cargo_height
    @location(5) colors: vec4u,     // x = cargoMain|(hasCargo<<24), y = cargoAccent, z = coat, w = skin
};

struct FigureGeom {
    world_pos: vec3f,
    normal: vec3f,
    color: vec3f,
    emissive: f32,
    visible: f32,
};

fn deform_walker(v: FigureVertIn, inst: WalkerInstIn) -> FigureGeom {
    let part = u32(v.joint.z + 0.5);
    let swatch = u32(v.joint.w + 0.5);
    let prop_kind = (inst.wardrobe.x >> 24u) & 0x7u;
    let has_hat = (inst.wardrobe.x >> 27u) & 0x1u;
    let torso_style = (inst.wardrobe.x >> 28u) & 0x3u;
    let hat_style = (inst.wardrobe.z >> 24u) & 0x3u;

    // Cull optional parts cleanly (hat brim, hand prop, shoulder sack) in both main & shadow passes
    if part == 5u && (has_hat == 0u || (hat_style != 0u && hat_style != 1u)) {
        return FigureGeom(inst.origin_yaw.xyz, vec3f(0.0, 1.0, 0.0), vec3f(0.0), 0.0, 0.0);
    }
    if part == 6u && prop_kind != 1u && prop_kind != 3u && prop_kind != 4u {
        return FigureGeom(inst.origin_yaw.xyz, vec3f(0.0, 1.0, 0.0), vec3f(0.0), 0.0, 0.0);
    }
    if part == 7u && prop_kind != 2u {
        return FigureGeom(inst.origin_yaw.xyz, vec3f(0.0, 1.0, 0.0), vec3f(0.0), 0.0, 0.0);
    }

    var p = v.pos;
    var n = v.normal;
    let phase = inst.pose.z;
    let stride = clamp(inst.pose.w, 0.0, 1.25);

    // Shape distant torso silhouettes (0=tunic, 1=dress, 2=coat, 3=cape) so mid-range crowds match near rigs
    if part == 1u && swatch == 0u {
        if torso_style == 1u && p.y < 0.24 {
            // Ankle-length flared dress skirt
            let hem = clamp((0.24 - p.y) / 0.085, 0.0, 1.0);
            p.y = mix(p.y, 0.042, hem * 0.86);
            p.x *= 1.0 + hem * 0.36;
            p.z *= 1.0 + hem * 0.38;
        } else if torso_style == 2u {
            // Longer merchant overcoat with broader shoulders
            if p.y < 0.24 {
                let hem = clamp((0.24 - p.y) / 0.085, 0.0, 1.0);
                p.y = mix(p.y, 0.095, hem * 0.72);
                p.x *= 1.0 + hem * 0.16;
                p.z *= 1.0 + hem * 0.14;
            } else {
                p.x *= 1.07;
                p.z *= 1.04;
            }
        } else if torso_style == 3u && p.y > 0.28 {
            // Draped shoulder capelet
            let cape = clamp((p.y - 0.28) / 0.14, 0.0, 1.0);
            p.x *= 1.0 + cape * 0.16;
            p.z *= 1.0 + cape * 0.14;
        }
    }

    // Shape headgear variants (0=straw sunhat, 1=hanseatic beret, 2=linen coif, 3=mariner cap)
    if has_hat != 0u {
        if part == 5u {
            if hat_style == 0u {
                p.x *= 1.18;
                p.z *= 1.18;
            } else if hat_style == 1u {
                // Compact tilted beret puff
                p.x = p.x * 0.86 + 0.012;
                p.z *= 0.86;
                p.y += 0.032 + p.x * 0.12;
            }
        } else if part == 4u {
            if hat_style == 0u {
                p.x *= 0.86;
                p.z *= 0.86;
            } else if hat_style == 1u {
                p.x = p.x * 1.08 + 0.01;
                p.y = 0.532 + (p.y - 0.532) * 0.72;
            } else if hat_style == 2u {
                p.z -= 0.016;
                p.y -= 0.012;
            }
        }
    }

    // Shape lantern & satchel slightly differently from market basket
    if part == 6u {
        let center = vec3f(0.145, 0.155, 0.048);
        if prop_kind == 4u {
            // Compact glowing evening lantern
            p = center + (p - center) * vec3f(0.68, 1.08, 0.68) + vec3f(0.0, 0.02, 0.025);
        } else if prop_kind == 3u {
            // Flatter leather satchel
            p = center + (p - center) * vec3f(0.75, 0.88, 1.05);
        }
    }

    // Articulated limb swing (legs + counter-swinging arms & hand props; calmer stride for long dresses)
    if part == 0u || part == 2u || part == 6u {
        let leg_amp = select(0.56, 0.28, torso_style == 1u);
        let amp = select(leg_amp, 0.48, part == 2u || part == 6u);
        var angle = v.joint.y * sin(phase) * amp * stride;
        // Hold right arm steadily forward when carrying lantern or basket
        if (part == 2u && v.joint.y < 0.0) || part == 6u {
            if prop_kind == 4u {
                angle = -0.68 + cos(phase) * 0.06 * stride;
            } else if prop_kind == 1u {
                angle = -0.36 + cos(phase) * 0.08 * stride;
            }
        }
        let ca = cos(angle);
        let sa = sin(angle);
        let pivot = vec3f(0.0, v.joint.x, 0.0);
        p = pivot + rot_x(p - pivot, ca, sa);
        n = rot_x(n, ca, sa);
    }

    // Grounded stride-synced hip drop keeps planted boot flush at y=0 across stride cycle
    let stride_drop = 0.195 * (1.0 - cos(abs(sin(phase)) * 0.56 * stride)) * 0.85;
    p.y -= stride_drop;

    // Subtle upper-body forward lean while walking (no upward float off soles)
    if part >= 1u {
        if part == 1u || part == 7u {
            let lean = 0.06 * stride;
            let cl = cos(lean);
            let sl = sin(lean);
            let pivot = vec3f(0.0, 0.195, 0.0);
            p = pivot + rot_x(p - pivot, cl, sl);
            n = rot_x(n, cl, sl);
        }
    }

    // Subtle head & hat glance yaw (packed in 0..126 so u32 bit patterns stay non-NaN in JS Float32Array)
    if part == 3u || part == 4u || part == 5u {
        let head_u7 = f32((inst.wardrobe.y >> 24u) & 0x7fu);
        let head_yaw = (head_u7 * (1.0 / 126.0) - 0.5) * 0.9;
        let ch = cos(head_yaw);
        let sh = sin(head_yaw);
        p = rot_y(p, ch, sh);
        n = rot_y(n, ch, sh);
    }

    // Scale to resident proportions & rotate into world heading
    let scale = vec3f(inst.pose.x, inst.pose.y, inst.pose.x);
    p *= scale;
    let cy = cos(inst.origin_yaw.w);
    let sy = sin(inst.origin_yaw.w);
    let wp = inst.origin_yaw.xyz + rot_y(p, cy, sy);
    let wn = safe_normalize(rot_y(n / max(scale, vec3f(0.05)), cy, sy));

    // Resolve Hanseatic clothing & prop colors
    let garment = srgb_u24_to_linear(inst.wardrobe.x & 0xffffffu);
    let skin = srgb_u24_to_linear(inst.wardrobe.y & 0xffffffu);
    let hat = srgb_u24_to_linear(inst.wardrobe.z & 0xffffffu);
    let leg = srgb_u24_to_linear(inst.wardrobe.w & 0xffffffu);
    let tint_mix = f32((inst.wardrobe.w >> 24u) & 0x7fu) * (1.0 / 126.0);
    let collar = vec3f(0.86, 0.79, 0.66);
    let boot = leg * 0.55;
    var prop_col = mix(vec3f(0.56, 0.34, 0.12), vec3f(0.38, 0.22, 0.09), tint_mix);
    var emissive = 0.0;
    if prop_kind == 2u {
        prop_col = mix(vec3f(0.58, 0.45, 0.28), vec3f(0.42, 0.31, 0.18), tint_mix);
    } else if prop_kind == 3u {
        prop_col = mix(vec3f(0.32, 0.16, 0.07), vec3f(0.22, 0.12, 0.06), tint_mix);
    } else if prop_kind == 4u {
        prop_col = vec3f(1.0, 0.80, 0.36);
        if part == 6u {
            emissive = 1.0;
        }
    }

    var color = garment;
    if swatch == 1u {
        color = skin;
    } else if swatch == 2u {
        color = hat;
    } else if swatch == 3u {
        color = leg;
    } else if swatch == 4u {
        color = collar;
    } else if swatch == 5u {
        color = prop_col;
    } else if swatch == 6u {
        color = boot;
    } else if swatch == 7u {
        color = vec3f(0.10, 0.052, 0.026);
    }

    return FigureGeom(wp, wn, color, emissive, 1.0);
}

fn deform_cart(v: FigureVertIn, inst: CartInstIn) -> FigureGeom {
    let part = u32(v.joint.z + 0.5);
    let swatch = u32(v.joint.w + 0.5);
    let has_cargo = (inst.colors.x >> 24u) & 0x1u;

    if part == 2u && has_cargo == 0u {
        return FigureGeom(inst.origin_yaw.xyz, vec3f(0.0, 1.0, 0.0), vec3f(0.0), 0.0, 0.0);
    }

    var p = v.pos;
    var n = v.normal;
    let wheel_phase = inst.motion.y;
    let moving = clamp(inst.motion.z, 0.0, 1.0);

    if part == 1u {
        // Rolling spoked wheels around local axle (0, 0.15, 0.14)
        let angle = wheel_phase * 7.2;
        let ca = cos(angle);
        let sa = sin(angle);
        let pivot = vec3f(0.0, v.joint.x, v.joint.y);
        p = pivot + rot_x(p - pivot, ca, sa);
        n = rot_x(n, ca, sa);
    } else if part == 2u {
        // Cargo height variation
        let cargo_h = clamp(inst.motion.w, 0.55, 1.35);
        p.y = 0.22 + (p.y - 0.22) * cargo_h;
    } else if part == 3u {
        // Carrier pusher striding legs synced to detailed 8.2 cadence with grounded hip drop
        let step_a = sin(wheel_phase * 8.2) * 0.48 * moving;
        let angle = v.joint.y * step_a;
        let ca = cos(angle);
        let sa = sin(angle);
        let pivot = vec3f(0.0, v.joint.x, -0.44);
        p = pivot + rot_x(p - pivot, ca, sa);
        p.y -= 0.19 * (1.0 - cos(abs(step_a))) * 0.85;
        n = rot_x(n, ca, sa);
    } else if part == 4u {
        // Matching hip drop + tiny torso lift so pusher stays locked to legs and ground
        let step_a = sin(wheel_phase * 8.2) * 0.48 * moving;
        p.y += abs(cos(wheel_phase * 8.2)) * 0.007 * moving - 0.19 * (1.0 - cos(abs(step_a))) * 0.85;
    }

    let scale = inst.motion.x;
    p *= scale;
    // Apply independent world-space carrier ground offset (encoded in top byte of colors.y: 127 = 0.0, range [-0.25, +0.25])
    if part == 3u || part == 4u {
        let lift_u8 = f32((inst.colors.y >> 24u) & 0xffu);
        p.y += (lift_u8 / 254.0 - 0.5) * 0.5;
    }
    let cy = cos(inst.origin_yaw.w);
    let sy = sin(inst.origin_yaw.w);
    let wp = inst.origin_yaw.xyz + rot_y(p, cy, sy);
    let wn = safe_normalize(rot_y(n, cy, sy));

    let wood_light = vec3f(0.42, 0.25, 0.12);
    let wood_dark = vec3f(0.19, 0.10, 0.048);
    let wheel_col = vec3f(0.11, 0.06, 0.030);
    let cargo_main = srgb_u24_to_linear(inst.colors.x & 0xffffffu);
    let cargo_accent = srgb_u24_to_linear(inst.colors.y & 0xffffffu);
    let coat = srgb_u24_to_linear(inst.colors.z & 0xffffffu);
    let skin = srgb_u24_to_linear(inst.colors.w & 0xffffffu);
    let trousers = vec3f(0.11, 0.08, 0.055);
    let apron = vec3f(0.84, 0.79, 0.68);

    var color = wood_light;
    if swatch == 1u {
        color = wood_dark;
    } else if swatch == 2u {
        color = wheel_col;
    } else if swatch == 3u {
        color = cargo_main;
    } else if swatch == 4u {
        color = cargo_accent;
    } else if swatch == 5u {
        color = coat;
    } else if swatch == 6u {
        color = skin;
    } else if swatch == 7u {
        color = trousers;
    } else if swatch == 8u {
        color = apron;
    }

    return FigureGeom(wp, wn, color, 0.0, 1.0);
}

struct FigureOut {
    @builtin(position) position: vec4f,
    @location(0) world_pos: vec3f,
    @location(1) normal: vec3f,
    @location(2) color: vec3f,
    @location(3) emissive: f32,
};

@vertex fn vs_walker(v: FigureVertIn, inst: WalkerInstIn) -> FigureOut {
    let g = deform_walker(v, inst);
    if g.visible < 0.5 {
        return FigureOut(vec4f(2.0, 2.0, 2.0, 1.0), g.world_pos, g.normal, g.color, 0.0);
    }
    return FigureOut(to_clip(live.vp, g.world_pos), g.world_pos, g.normal, g.color, g.emissive);
}

@vertex fn vs_shadow_walker(v: FigureVertIn, inst: WalkerInstIn) -> @builtin(position) vec4f {
    let g = deform_walker(v, inst);
    if g.visible < 0.5 {
        return vec4f(2.0, 2.0, 2.0, 1.0);
    }
    return to_clip(live.light_vp, g.world_pos);
}

@vertex fn vs_cart(v: FigureVertIn, inst: CartInstIn) -> FigureOut {
    let g = deform_cart(v, inst);
    if g.visible < 0.5 {
        return FigureOut(vec4f(2.0, 2.0, 2.0, 1.0), g.world_pos, g.normal, g.color, 0.0);
    }
    return FigureOut(to_clip(live.vp, g.world_pos), g.world_pos, g.normal, g.color, g.emissive);
}

@vertex fn vs_shadow_cart(v: FigureVertIn, inst: CartInstIn) -> @builtin(position) vec4f {
    let g = deform_cart(v, inst);
    if g.visible < 0.5 {
        return vec4f(2.0, 2.0, 2.0, 1.0);
    }
    return to_clip(live.light_vp, g.world_pos);
}

@fragment fn fs_figure(i: FigureOut) -> @location(0) vec4f {
    let n = safe_normalize(i.normal);
    var shadow = 0.0;
    if dot(n, live.sun_dir.xyz) > 0.0 {
        shadow = sample_shadow(i.world_pos, n);
    }
    var lit = shade_surface(i.color, n, i.world_pos, 0.86, 0.0, shadow, 0.0);
    if i.emissive > 0.5 {
        let glow = max(live.window_emissive.w, 0.45);
        lit += live.window_emissive.rgb * glow * 1.15;
    }
    let fogged = apply_fog(lit, i.world_pos);
    return vec4f(aces_srgb(fogged), 1.0);
}

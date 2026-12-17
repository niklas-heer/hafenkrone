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


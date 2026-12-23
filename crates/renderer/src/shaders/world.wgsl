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
    if only_shade(v.packed) { out.position = vec4f(2., 2., 2., 1.); }
    return out;
}
// Kind 3 marks boughs that only cast shadows. Their needle cards are drawn instead.
// Kind 2 marks crops, which are brought in before the snow.
fn only_shade(packed: u32) -> bool {
    let kind = (packed >> 24u) & 7u;
    return kind == 3u || (kind == 2u && live.season.w > .12);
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
    // Kind 7 marks solid parts that move, so no weathering sticks to the world.
    out.packed = select(v.packed, v.packed | 0x07000000u, ((v.packed >> 24u) & 7u) == 0u);
    return out;
}

@vertex fn vs_instanced(v: WorldIn, inst: InstanceIn) -> WorldOut {
    var out = pose_instance(v, inst);
    if only_shade(v.packed) { out.position = vec4f(2., 2., 2., 1.); }
    return out;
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
    return shade_world(i, front, true);
}
// Most chunks hold neither rock, people nor crowns. Without that code in the
// shader a GPU fits more of these pixels into flight.
@fragment fn fs_house(i: WorldOut, @builtin(front_facing) front: bool) -> @location(0) vec4f {
    return shade_world(i, front, false);
}

@fragment fn fs_street(i: WorldOut, @builtin(front_facing) front: bool) -> @location(0) vec4f {
    let color = shade_world(i, front, true);
    // Bit 27 marks buildings. Keep derivatives and texture taps before discard.
    if (i.packed & 0x08000000u) != 0u && hides_traveller(i.world_pos, i.position.xy) {
        discard;
    }
    return color;
}

// Sun, rain and soot. Large soft patches keep big roofs from looking printed,
// streaks run down the walls, and fine grain carries the close view.
fn weathering(p: vec3f, n: vec3f, dx: vec3f, dy: vec3f) -> vec3f {
    let wall = abs(n.y) < .3;
    let side = select(p.x, p.z, abs(n.x) > abs(n.z));
    let sx = select(dx.x, dx.z, abs(n.x) > abs(n.z)); let sy = select(dy.x, dy.z, abs(n.x) > abs(n.z));
    // On slopes the second axis follows the fall of the roof.
    let at = select(vec2f(p.x + p.y * n.x, p.z + p.y * n.z), vec2f(side, p.y), wall);
    let gx = select(dx.xz, vec2f(sx, dx.y), wall); let gy = select(dy.xz, vec2f(sy, dy.y), wall);
    let broad = textureSampleGrad(materials, tex_sampler, at * vec2f(.135, select(.135, .06, wall)) + .31, CLOUDS, gx * .135, gy * .135);
    let grain = textureSampleGrad(materials, tex_sampler, at * 1.6, CLOUDS, gx * 1.6, gy * 1.6);
    let tone = 1. + (broad.a - .5) * .42 + (broad.r - .45) * .22 + (grain.b - .5) * .20 + (grain.g - .7) * .07;
    let worn = mix(vec3f(1.05, 1.01, .95), vec3f(.95, .99, 1.04), broad.g);
    let splash = select(1., mix(.80, 1., smoothstep(.50, .86, p.y + (broad.r - .45) * .5)), wall);
    return worn * tone * splash;
}

struct Stone { color: vec3f, n: vec3f };

// Stone breaks off in shallow scoops that meet in sharp ridges. Gives the slope
// of the scoop at this point, and a random tone in w.
fn flake(q: vec3f) -> vec4f {
    let home = floor(q);
    var best = 9.;
    var id = vec3f(0.);
    var slope = vec3f(0.);
    for (var k = 0; k < 27; k++) {
        let cell = home + vec3f(f32(k % 3), f32((k / 3) % 3), f32(k / 9)) - 1.;
        let away = cell + vec3f(hash31(cell), hash31(cell + 17.3), hash31(cell + 41.7)) - q;
        let d = dot(away, away);
        if d < best { best = d; id = cell; slope = away; }
    }
    return vec4f(slope, hash31(id + 67.3));
}

// Boulders the ice left behind: speckled granite with a few fine cracks, lichen
// on the weather side, and a dark band where the sea keeps them wet.
fn field_stone(p: vec3f, n: vec3f, dx: vec3f, dy: vec3f, base: vec3f, d2: f32, cliff: bool) -> Stone {
    let w = pow(abs(n), vec3f(4.)); let blend = w / (w.x + w.y + w.z);
    let s = 1. / 1.7;
    let tx = textureSampleGrad(materials, tex_sampler, p.zy * s, ROCK, dx.zy * s, dy.zy * s);
    let ty = textureSampleGrad(materials, tex_sampler, p.xz * s, ROCK, dx.xz * s, dy.xz * s);
    let tz = textureSampleGrad(materials, tex_sampler, p.xy * s, ROCK, dx.xy * s, dy.xy * s);
    let tex = tx * blend.x + ty * blend.y + tz * blend.z;
    let near = 1. - smoothstep(120., 900., d2);
    let q = p * 5.2;
    let c = value_noise3(q);
    let grad = vec3f(value_noise3(q + vec3f(.16, 0., 0.)), value_noise3(q + vec3f(0., .16, 0.)), value_noise3(q + vec3f(0., 0., .16))) - c;
    var color = base * mix(vec3f(1.), tone_of(tex) / vec3f(.27, .25, .215), .8) * (.86 + .28 * c);
    let lichen = smoothstep(.56, .74, value_noise3(p * 2.3 + 4.) + n.y * .16) * smoothstep(.1, .5, p.y);
    // Lichen hardly takes on the red ore.
    let bare = select(0., smoothstep(1.25, 1.8, base.r / max(base.b, .001)), cliff);
    color = mix(color, vec3f(.36, .36, .20) * (.8 + .4 * c), lichen * select(.5, .22, cliff) * (1. - bare));
    var bumps = grad * -1.1;
    if cliff {
        // Ore is never pure. Streaks and lumps of the grey stone run through it.
        let mixed = value_noise3(p * vec3f(6., 15., 6.) + 11.) * .65 + value_noise3(p * vec3f(17., 34., 17.)) * .35;
        color = mix(color, luminance(color) * vec3f(1.22, 1.10, .98), bare * smoothstep(.46, .66, mixed) * .8);
        color *= 1. - bare * (1. - smoothstep(.24, .44, mixed)) * .35;
        // Rust weeps down the face in broad, faint stains.
        let weep = smoothstep(.50, .85, value_noise3(p * vec3f(3.7, .7, 3.7) + 3.)) * (1. - abs(n.y));
        color = mix(color, luminance(color) * vec3f(1.55, .93, .60), weep * .30);
        if near > .01 {
            // Small flakes sit inside the large.
            let large = flake(p * vec3f(5.2, 7.4, 5.2) + (c - .5) * .7);
            let small = flake(p * vec3f(13., 21., 13.) + 5.);
            let grain = value_noise3(vec3f(p.x * 5., p.y * 74. + p.x * 9., p.z * 5.));
            color *= 1. + near * ((large.w - .5) * .06 + (small.w - .5) * .07 + (grain - .5) * .16);
            bumps = grad * -.5 + large.xyz * .30 + small.xyz * .22;
            bumps -= n * dot(bumps, n);
        }
    }
    let wet = 1. - smoothstep(.05, .17, p.y + (c - .5) * .10);
    color *= mix(vec3f(1.), vec3f(.44, .46, .42), wet);
    return Stone(color, safe_normalize(n + bumps * near));
}

// Share of snow on a surface. Pass how far it faces up, roughened by a texture.
fn snow_on(up: f32) -> f32 {
    let depth = saturate(live.season.w * 2.6);
    return smoothstep(1.02 - depth * .72, 1.22 - depth * .62, up) * .94 * saturate(depth * 12.);
}

// People. The coordinates measure the cloth in world units, so threads and
// strands move with the body and stay equally fine on every garment.
fn figure_grain(stuff: u32, uv: vec2f, dx: vec2f, dy: vec2f) -> f32 {
    let size = max(length(dx), length(dy));
    if stuff == 2u {
        let strands = value_noise3(vec3f(uv.x * 520., uv.y * 34., 3.)) - .5;
        return 1. + strands * .55 * (1. - smoothstep(.0009, .0030, size));
    }
    if stuff != 0u { return 1.; }
    let threads = sin(uv.x * 1500.) * sin(uv.y * 1500.) * (1. - smoothstep(.0004, .0011, size));
    let nap = value_noise3(vec3f(uv * 95., 7.)) - .5;
    return 1. + threads * .09 + nap * .16 * (1. - smoothstep(.004, .012, size));
}

// Wool catches light on its fuzz. Skin lets a little warm light through where the shade begins.
fn figure_glow(stuff: u32, albedo: vec3f, n: vec3f, view: vec3f) -> vec3f {
    let sun = dot(n, live.sun_dir.xyz);
    let sky = live.hemi_sky.rgb * live.hemi_sky.w;
    if stuff == 0u {
        let rim = pow(1. - saturate(dot(n, view)), 3.);
        return albedo * sky * rim * .30;
    }
    if stuff == 1u {
        let edge = smoothstep(-.45, .05, sun) * (1. - smoothstep(.05, .55, sun));
        return albedo * (live.key_color.rgb * live.sun_dir.w * vec3f(.10, .026, .012) * edge + sky * vec3f(.05, .022, .012));
    }
    return vec3f(0.);
}

fn shade_world(i: WorldOut, front: bool, rich: bool) -> vec4f {
    let tex_layer = i.packed & 0xffu;
    let roughness = f32((i.packed >> 8u) & 0xffu) * (1.0 / 255.0);
    let mark = (i.packed >> 16u) & 0xffu;
    let is_rock = rich && (mark == 200u || mark == 220u);
    let is_figure = rich && mark >= 230u;
    let emissive_mask = select(f32(mark) * 0.01, 0., mark >= 200u);
    let kind = (i.packed >> 24u) & 0x07u;
    let flags = (i.packed >> 28u) & 0x0fu;
    let metallic = select(0.0, 0.45, (flags & 1u) != 0u);
    let bump_bits = (flags >> 1u) & 0x07u;
    let bump_scale = f32(bump_bits) * 0.0064;
    let is_foliage = select(0.0, 1.0, rich && kind == 6u);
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
        albedo *= eave_ao * skirt_ao;
        if is_rock {
            let stone = field_stone(i.world_pos, geo_n, d_pos_dx, d_pos_dy, albedo, cam_d2, mark == 220u);
            albedo = stone.color; n = stone.n;
        } else if is_figure { albedo *= figure_grain(mark - 230u, i.uv, d_uv_dx, d_uv_dy);
        } else if kind == 0u { albedo *= weathering(i.world_pos, geo_n, d_pos_dx, d_pos_dy); }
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
        albedo = turn_leaves(albedo);
        // Below its leaves a crown is dark.
        albedo *= vec3f(.34, .38, .34);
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
    if live.season.w > .01 && (kind != 7u || is_rock) && !is_figure && emissive_mask < .005 && i.world_pos.y > .05 {
        let drift = textureSampleGrad(materials, tex_sampler, i.world_pos.xz * .42, CLOUDS, d_pos_dx.xz * .42, d_pos_dy.xz * .42);
        let cover = snow_on(geo_n.y + .06 + (drift.a - .5) * .34 + (drift.r - .45) * .16 + (select(luminance(texel.rgb), .45, is_rock) - .4) * .46);
        // Meltwater darkens the tiles where the blanket wears thin.
        let damp = saturate(live.season.w * 5.) * smoothstep(.2, .5, geo_n.y);
        albedo = mix(albedo, mix(vec3f(luminance(albedo)), albedo, .38) * .56, damp);
        albedo = mix(albedo, vec3f(.62, .67, .78) * (.90 + .14 * drift.b), cover);
    }
    var shadow = 0.0;
    if is_foliage > 0.5 || dot(n, live.sun_dir.xyz) > 0.0 {
        shadow = sample_shadow(i.world_pos, geo_n);
    }
    var lit = shade_surface(albedo, n, i.world_pos, roughness, metallic, shadow, is_foliage);

    if is_figure { lit += figure_glow(mark - 230u, albedo, geo_n, cam_delta / sqrt(cam_d2)); }

    // By day a window mirrors the sky. After dark it glows from within.
    if emissive_mask > 0.005 {
        let day = 1. - smoothstep(.0, .5, live.key_color.w);
        if day > .01 {
            let view = cam_delta / sqrt(cam_d2);
            let r = reflect(-view, geo_n);
            let sheen = .10 + .9 * pow(1. - saturate(dot(geo_n, view)), 5.);
            // The warm paint of the pane belongs to the evening.
            let glass = mix(lit, vec3f(luminance(lit)), .86) * vec3f(.26, .32, .40) + sky_clear(vec3f(r.x, abs(r.y) + .05, r.z)) * sheen * (.5 + .5 * shadow);
            lit = mix(lit, glass, day * .97);
        }
        // Lamps behind the glass would tint the mirrored sky pink.
        let glow_strength = emissive_mask * live.window_emissive.w * (1. - .9 * day);
        lit += texel.rgb * live.window_emissive.rgb * glow_strength * 0.85;
    }

    return solid(lit, i.world_pos);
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
    // The depth map decides how deep the water looks. A shallower drop in the
    // mesh never hides its own slope behind the edge of the shelf.
    let p = vec3f(v.pos.x, max(v.pos.y, -.44), v.pos.z);
    out.position = to_clip(live.vp, p);
    out.world_pos = p;
    out.normal = v.normal;
    out.mask = unpack4x8unorm(bitcast<u32>(v.uv.x));
    out.color = v.color;
    out.packed = v.packed;
    return out;
}

fn tone_of(t: vec4f) -> vec3f { return t.rgb * t.rgb; } // baked colours are square roots

// rgb = tint of the meadow at a point, w = how dry it is. Grass blades share it.
fn turf_mix(field: vec4f, patches: vec4f) -> vec4f {
    let dry = saturate(smoothstep(.50, .86, field.a * .62 + patches.r * .45) * .85);
    // Lush hollows, golden rises and cool sage drifts.
    var tint = mix(vec3f(.70, .87, .74), vec3f(1.20, 1.07, .82), smoothstep(.30, .72, field.r * .6 + patches.a * .45));
    tint = mix(tint, vec3f(.80, .94, 1.16), smoothstep(.55, .85, patches.g * .55 + field.b * .5) * .55);
    return vec4f(tint * (.80 + .42 * patches.r), dry);
}
fn turf_tone(wp: vec2f) -> vec4f {
    return turf_mix(textureSampleLevel(materials, tex_sampler, wp / 61., CLOUDS, 1.),
        textureSampleLevel(materials, tex_sampler, (TURN_B * wp) / 19., CLOUDS, 1.));
}

struct Turf { color: vec3f, height: f32 };
// Three scales of the same blades. Turning them breaks up the repeat.
fn meadow(wp: vec2f, dx: vec2f, dy: vec2f, dry: f32, far: f32) -> Turf {
    let q = TURN_A * wp;
    let near = textureSampleGrad(materials, tex_sampler, wp / 3.1, GRASS, dx / 3.1, dy / 3.1);
    let wide = textureSampleGrad(materials, tex_sampler, q / 8.3, GRASS, dx / 8.3, dy / 8.3);
    var turf = Turf(tone_of(near), near.a);
    if dry > .01 {
        let straw = textureSampleGrad(materials, tex_sampler, q / 3.7, DRY, dx / 3.7, dy / 3.7);
        let w = smoothstep(.28, .72, dry + (straw.a - near.a) * .45);
        turf = Turf(mix(turf.color, tone_of(straw), w), mix(near.a, straw.a, w));
    }
    // Seen from afar the wide copy still shows clumps.
    turf.color *= mix(1., .55 + wide.a * 1.25, .30 + .35 * far);
    return turf;
}

@fragment fn fs_terrain(i: TerrainOut) -> @location(0) vec4f {
    let p = i.world_pos.xz;
    let wp = p + live.island_info.zw;
    let dx = dpdx(p);
    let dy = dpdy(p);
    let foot = max(length(dx), length(dy));
    let far = smoothstep(.012, .09, foot);
    // The model drops to the deep in one tile. Light it as the gentle slope it means.
    let geo_n = normalize(mix(i.normal, vec3f(0., 1., 0.), smoothstep(-.12, -.32, i.world_pos.y)));
    let t = live.camera_pos.w;

    // Nobody sees the floor of the open sea, so spare its paint.
    if i.world_pos.y < -.3 && offshore(p, coast_at(p).g) > 4.5 {
        skylight = vec3f(0.);
        return solid(vec3f(.004, .017, .025) * sea_light(), i.world_pos);
    }

    // Broad patches: r and a vary over a field, b over a doorstep.
    // They are too soft to need the slower anisotropic filter.
    let detail = log2(max(foot, 1e-5) * f32(textureDimensions(materials).x));
    let field = textureSampleLevel(materials, tex_sampler, wp / 61., CLOUDS, detail - log2(61.));
    let patches = textureSampleLevel(materials, tex_sampler, (TURN_B * wp) / 19., CLOUDS, detail - log2(19.));
    let speck = textureSampleLevel(materials, tex_sampler, (TURN_A * wp) / 6.7, CLOUDS, detail - log2(6.7) - .5);
    let rough_edge = (patches.b - .5) * .5 + (speck.r - .5) * .55;

    let wet = saturate(i.mask.x);
    let rock_mask = saturate(i.mask.z);
    let forest = saturate(i.mask.w);
    let sunk = 1. - smoothstep(-.03, .05, i.world_pos.y);
    // Turf never reaches down to the waterline, whatever the mask between two corners says.
    let shore = max(saturate(i.mask.y), 1. - smoothstep(.07, .15, i.world_pos.y));

    // --- Paving around buildings: where it lies closed, nothing grows ------
    let wear_uv = clamp((p + .5) / max(live.island_info.xy, vec2f(1.)), vec2f(0.), vec2f(1.));
    let px = 1. / max(live.island_info.xy, vec2f(1.));
    // A wider tap rounds the square lots into yards.
    let wear = .4 * textureSampleLevel(ground_wear, wear_sampler, wear_uv, 0.).r
        + .15 * (textureSampleLevel(ground_wear, wear_sampler, wear_uv + px * vec2f(.5, .2), 0.).r
        + textureSampleLevel(ground_wear, wear_sampler, wear_uv + px * vec2f(-.2, .5), 0.).r
        + textureSampleLevel(ground_wear, wear_sampler, wear_uv + px * vec2f(-.5, -.2), 0.).r
        + textureSampleLevel(ground_wear, wear_sampler, wear_uv + px * vec2f(.2, -.5), 0.).r);
    let worn = wear * (1. - sunk);
    var stones = vec4f(0.);
    var laid = 0.;
    if worn > .15 {
        stones = textureSampleGrad(tex_array, tex_sampler, p * .9, i32(live.water_tint.w), dx * .9, dy * .9);
        laid = smoothstep(.255, .315, worn + rough_edge * .13 + (stones.a - .5) * .03);
    }

    // --- Meadow and woodland floor -----------------------------------------
    var albedo = vec3f(0.);
    var height = .5;
    var roughness = .94;
    var layer = GRASS;
    var scale = 3.1;
    var relief = .11;
    let grassy = 1. - max(shore, rock_mask * .9);
    if grassy > .001 && laid < .996 {
        let tint = turf_mix(field, patches);
        let turf = meadow(wp, dx, dy, saturate(tint.w + smoothstep(.35, .8, shore) * .5), far);
        albedo = turf.color * tint.rgb * live.season.rgb;
        height = turf.height;
        if forest > .02 {
            let floor_tex = textureSampleGrad(materials, tex_sampler, (TURN_B * wp) / 3.3, LITTER, dx / 3.3, dy / 3.3);
            let w = smoothstep(.34, .98, forest * 1.02 + rough_edge * 1.1 + (floor_tex.a - turf.height) * .34);
            albedo = mix(albedo * mix(1., .80, smoothstep(.1, .5, forest)), tone_of(floor_tex) * (.8 + .5 * patches.r), w);
            height = mix(height, floor_tex.a, w);
        }
        // Frost settles on raised blades first.
        let snow = saturate(live.season.w * 2.6);
        let frost = smoothstep(1.02 - snow * .95, 1.30 - snow * .95, height * .75 + patches.r * .45 + (field.b - .5) * .5);
        // Wind packs the snow into soft blue hollows and pale crests.
        let crest = smoothstep(.25, .75, patches.r * .55 + speck.g * .25 + field.b * .3);
        albedo = mix(albedo, mix(vec3f(.44, .51, .68), vec3f(.64, .67, .73), crest) * (.80 + .3 * height), frost * .94);
    }

    // --- Worn earth and yards -----------------------------------------------
    if worn > .02 && laid < .996 {
        let soil = textureSampleGrad(materials, tex_sampler, wp / 2.7, SAND, dx / 2.7, dy / 2.7);
        let earth = smoothstep(.185, .30, worn + rough_edge * .12 - (height - .45) * .20) * .80;
        albedo = mix(albedo, tone_of(soil) * vec3f(.56, .47, .38) * (.75 + .5 * speck.r), earth);
        height = mix(height, soil.a, earth);
    }
    if laid > 0. {
        // Feet and wheels polish some streets. Quiet corners gather dirt, and moss grows in the joints.
        let joint = 1. - smoothstep(.30, .52, stones.a);
        let quiet = smoothstep(.46, .64, patches.a * .6 + speck.r * .45);
        var paving = stones.rgb * mix(vec3f(1.05, 1., .92), vec3f(.92, .98, 1.06), field.b) * (.36 + .46 * patches.r + .18 * speck.r);
        paving *= mix(vec3f(1.), vec3f(.74, .70, .62), quiet * (.55 + .45 * joint));
        paving = mix(paving, vec3f(.105, .125, .045), joint * smoothstep(.52, .66, speck.a * .5 + patches.a * .5) * .75);
        albedo = mix(albedo, paving, laid);
        // Boots clear the streets, so snow stays only in quiet spots.
        let drift = snow_on(.30 + speck.r * .62 + patches.r * .55 - worn * .55 + (stones.a - .5) * .1);
        albedo = mix(albedo, vec3f(.60, .65, .76), drift * laid * .8);
        roughness = mix(roughness, .82, laid);
        relief *= 1. - laid;
        height = mix(height, .28 + .42 * smoothstep(.2, .6, stones.a), laid);
    }

    // --- Beach and seabed --------------------------------------------------
    var bed = vec2f(0.);
    if shore > .001 {
        // Look through the moving surface: the bed shifts with the waves above.
        if i.world_pos.y < 0. {
            let view = normalize(live.camera_pos.xyz - i.world_pos);
            let above = p - view.xz / max(view.y, .2) * i.world_pos.y;
            bed = (swell_at(above, dx, dy) * .10 + chop_at(above, dx, dy) * .09) * min(-i.world_pos.y * 1.6, .7);
        }
        let q = wp + bed;
        // Water softens single pebbles.
        let calm_bed = 1. + 11. * sunk;
        let grains = textureSampleGrad(materials, tex_sampler, q / 4.3, SAND, dx * calm_bed / 4.3, dy * calm_bed / 4.3);
        let w = smoothstep(.40, .60, shore + rough_edge * .55 + (grains.a - height) * .30);
        // Authored shingle and tide wrack stay visible in the brightness.
        let authored = mix(1., clamp(luminance(i.color) / .50, .55, 1.15), saturate(i.mask.y * 1.2 - .2) * (1. - sunk));
        var beach = tone_of(grains) * authored * (.90 + .25 * patches.r) * vec3f(1.06, 1., .93);
        beach = mix(beach, vec3f(luminance(beach)) * vec3f(.98, 1., 1.05), .6 * saturate(live.season.w * 2.6));
        var damp = max(wet, sunk);
        damp = smoothstep(.20, .95, damp + (speck.r - .5) * .35 + (patches.b - .5) * .4 * (1. - sunk));
        beach *= mix(vec3f(1.), vec3f(.62, .58, .54), damp);
        beach = mix(beach, vec3f(.60, .65, .76), snow_on(.42 + (patches.r - .5) * .7 + (speck.r - .5) * .4) * (1. - damp) * .9);
        if sunk > .01 {
            let ripples = textureSampleGrad(materials, tex_sampler, (TURN_B * q) / 9.5, FOAM, dx / 9.5, dy / 9.5).a;
            beach *= 1. + (ripples - .5) * .22 * sunk;
            // Weed and stones gather in patches below the tide line.
            let weed = smoothstep(.50, .66, patches.a * .55 + field.r * .25 + speck.r * .32) * smoothstep(-.06, -.24, i.world_pos.y);
            beach = mix(beach, vec3f(.050, .070, .030) * (.6 + speck.b * .9), weed * .72);
            // The shelf sinks into the colour of the open seabed without an edge.
            let bottom = coast_at(p);
            beach = mix(beach, vec3f(.012, .050, .075), smoothstep(.24, .66, max(-bottom.r, 0.) + max(0., bottom.g - 2.5) * .10));
        }
        albedo = mix(albedo, beach, w);
        height = mix(height, grains.a, w);
        roughness = mix(roughness, mix(.92, .34, damp * (1. - sunk)), w);
        if w > .5 { layer = SAND; scale = 4.3; relief = mix(.10, .02, sunk); }
    }

    // --- Rocky bluffs ------------------------------------------------------
    if rock_mask > .01 {
        // Project onto the slope so the stone does not smear down it.
        let side = select(wp.x, wp.y, abs(geo_n.x) > abs(geo_n.z));
        let wall = vec2f(side, i.world_pos.y * 1.7) / 2.6;
        let flat_tex = textureSampleGrad(materials, tex_sampler, wp / 3.4, ROCK, dx / 3.4, dy / 3.4);
        let wall_tex = textureSampleGrad(materials, tex_sampler, wall, ROCK, dx / 2.6, dy / 2.6);
        let stone = mix(wall_tex, flat_tex, smoothstep(.55, .85, geo_n.y));
        let w = smoothstep(.30, .52, rock_mask + rough_edge * .35 + (stone.a - height) * .35);
        albedo = mix(albedo, tone_of(stone) * vec3f(1.18, 1.10, 1.) * mix(1., .62, wet), w);
        height = mix(height, stone.a, w);
        roughness = mix(roughness, mix(.86, .42, wet), w);
        if w > .5 { layer = ROCK; scale = 3.4; relief = .20; }
    }

    // Hollows between blades and pebbles stay darker than their tips.
    let close = 1. - smoothstep(.012, .055, foot);
    albedo *= mix(1., .66 + .62 * height, .75 * close);
    var n = geo_n;
    if close > .01 && relief > .004 {
        let e = .012;
        let at = (wp + bed) / scale;
        let lod = detail - log2(scale) - .5;
        let h0 = textureSampleLevel(materials, tex_sampler, at, layer, lod).a;
        let hx = textureSampleLevel(materials, tex_sampler, at + vec2f(e / scale, 0.), layer, lod).a;
        let hy = textureSampleLevel(materials, tex_sampler, at + vec2f(0., e / scale), layer, lod).a;
        n = normalize(geo_n - vec3f(hx - h0, 0., hy - h0) * (relief * .30 / e * close));
    }

    var shadow = 0.;
    if dot(geo_n, live.sun_dir.xyz) > 0. {
        shadow = sample_shadow(i.world_pos + vec3f(bed.x, 0., bed.y) * 2.4, geo_n);
        // Light scattered in the water fills shadows on the seabed.
        shadow = mix(shadow, 1., .72 * smoothstep(-.02, -.34, i.world_pos.y));
    }
    var lit = shade_surface(albedo, n, i.world_pos, roughness, 0., shadow, 0.);

    // Sunlight folded by the waves dances over the shallows.
    if i.world_pos.y < -.01 && live.sun_dir.w > .01 {
        let c = p + bed * 1.5;
        let one = textureSampleGrad(materials, tex_sampler, c / 3.6 + vec2f(t * .012, t * .008), FOAM, dx / 3.6, dy / 3.6).b;
        let two = textureSampleGrad(materials, tex_sampler, (TURN_A * c) / 4.4 - vec2f(t * .009, -t * .008), FOAM, dx / 4.4, dy / 4.4).b;
        let web = (min(one, two) * 2.4 - .16) * (.45 + .8 * patches.r);
        let deep = smoothstep(-.02, -.16, i.world_pos.y) * (1. - smoothstep(.24, .60, max(-coast_at(p).r, 0.)));
        lit += albedo * live.key_color.rgb * live.sun_dir.w * shadow * web * deep * .34
            * smoothstep(.30, .80, live.sun_dir.y) * smoothstep(.36, .62, patches.a) * (1. - .8 * saturate(live.season.w * 2.6)) * (1. - .93 * live.key_color.w);
    }
    return solid(lit, i.world_pos);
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
    return vec4f(present(fogged), 0.96);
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
    return vec4f(present(fogged), clamp(alpha, 0.0, 0.92));
}


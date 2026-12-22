// ============================================================================
// LEAVES. Small painted cards on the surface of each crown.
// ============================================================================
struct LeafOut {
    @builtin(position) position: vec4f,
    @location(0) world_pos: vec3f,
    @location(1) normal: vec3f,
    @location(2) uv: vec2f,
    @location(3) color: vec3f,
    @location(4) @interpolate(flat) layer: u32,
};

fn place_leaf(v: WorldIn, centre: vec3f, normal: vec3f, grow: f32, color: vec3f) -> LeafOut {
    let layer = v.packed & 255u;
    let size = f32((v.packed >> 8u) & 255u) / 255. * grow;
    let spin = f32((v.packed >> 16u) & 255u) / 255. * 6.2831853;
    let t = live.camera_pos.w;
    var p = centre;
    var n = normal;
    var uv = v.uv;
    // Gusts travel over the canopy, single sprays tremble on their own.
    let gust = sin(t * .9 - centre.x * .34 - centre.z * .27) * .5 + .5;
    let tremble = vec2f(sin(t * 2.6 + spin * 3.), cos(t * 2.1 + spin * 5.)) * (.012 + .030 * gust * gust) * size;
    if layer == u32(LEAVES) {
        let view = normalize(live.camera_pos.xyz - centre);
        // Lean with the crown's surface so clusters differ from each other.
        let face = normalize(view + n * .55);
        let across = normalize(cross(vec3f(0., 1., 0.), face) + vec3f(1e-5, 0., 0.));
        let along = cross(face, across);
        let q = v.uv - .5;
        let turn = spin + (tremble.x + tremble.y) * 2.;
        let c = cos(turn); let s = sin(turn);
        let r = vec2f(q.x * c - q.y * s, q.x * s + q.y * c) * size * 1.22;
        p += across * (r.x + tremble.x) + along * (r.y + tremble.y);
        // Each cluster curves like a small cushion.
        n = normalize(n + (across * r.x + along * r.y) * (1.5 / max(size, .02)));
    } else {
        let tip = 1. - v.uv.y;
        p += vec3f(tremble.x, tremble.y * .6, tremble.y) * tip * 1.6;
    }
    var out: LeafOut;
    out.position = to_clip(live.vp, p);
    out.world_pos = p;
    out.normal = n;
    out.uv = uv;
    out.color = color;
    out.layer = layer;
    return out;
}

@vertex fn vs_leaves(v: WorldIn) -> LeafOut {
    return place_leaf(v, v.pos, v.normal, 1., v.color);
}
@vertex fn vs_leaves_instanced(v: WorldIn, inst: InstanceIn) -> LeafOut {
    let posed = pose_instance(v, inst);
    return place_leaf(v, posed.world_pos, posed.normal, length(inst.col0.xyz), posed.color);
}

struct LeafShade { color: vec4f, cover: f32 };
fn leaf_cover(i: LeafOut, grain: vec4f) -> f32 {
    // Averaging thins out distant leaves. Lift them back to full crowns.
    let spread = max(length(dpdx(i.uv)), length(dpdy(i.uv)));
    return saturate((grain.a - .5) / max(fwidth(grain.a), .02) + .5 + smoothstep(.02, .16, spread) * .9 * grain.a);
}
fn shade_leaf(i: LeafOut, grain: vec4f) -> vec4f {
    let needle = i.layer == u32(NEEDLES);
    var albedo = i.color * mix(vec3f(.80, .92, .78), vec3f(1.12, 1.02, .82), grain.g) * mix(.50, 1.18, grain.r) * mix(.72, 1.08, grain.b);
    let autumn = smoothstep(1.04, 1.28, live.season.r);
    albedo *= select(mix(vec3f(.56, .62, .58), vec3f(.82, .86, .74), autumn), vec3f(.92, .92, .95), needle);
    if !needle { albedo = turn_leaves(albedo); }
    let n = normalize(i.normal);
    let sun = live.sun_dir.xyz;
    let view = normalize(live.camera_pos.xyz - i.world_pos);
    let shadow = sample_shadow(i.world_pos + n * .10, n);
    albedo = mix(albedo, vec3f(.62, .67, .78), snow_on(n.y + (grain.r - .45) * .8));
    var lit = shade_surface(albedo, n, i.world_pos, .82, 0., shadow, 1.);
    // Sunlight that passes through the leaf blade warms the far side.
    let through = pow(saturate(dot(-view, sun) * .6 + .45), 2.) * saturate(.55 - dot(n, sun) * .75);
    lit += albedo * vec3f(1.16, 1.06, .46) * live.key_color.rgb * live.sun_dir.w * shadow * through * select(.24, .16, needle) * (1. - live.key_color.w);
    return solid(lit, i.world_pos);
}

// Four samples per pixel give soft leaf edges without sorting.
struct LeafSamples { @location(0) color: vec4f, @builtin(sample_mask) mask: u32 };
fn soft_edge(leaf: LeafShade, pixel: vec2f) -> LeafSamples {
    let dither = fract(52.9829189 * fract(dot(floor(pixel), vec2f(.06711056, .00583715))));
    let count = u32(leaf.cover * 4. + dither * .98);
    let turn = u32(dither * 3.99);
    let run = (1u << min(count, 4u)) - 1u;
    return LeafSamples(leaf.color, ((run << turn) | (run >> (4u - turn))) & 15u);
}
@fragment fn fs_leaves_soft(i: LeafOut) -> LeafSamples {
    let grain = textureSample(materials, tex_sampler, i.uv, i32(i.layer));
    let cover = leaf_cover(i, grain);
    // Half of every card is air. Don't light it.
    if cover < .005 { return LeafSamples(vec4f(0.), 0u); }
    return soft_edge(LeafShade(shade_leaf(i, grain), cover), i.position.xy);
}
@fragment fn fs_leaves(i: LeafOut) -> @location(0) vec4f {
    let grain = textureSample(materials, tex_sampler, i.uv, i32(i.layer));
    if leaf_cover(i, grain) < .5 {
        discard;
        return vec4f(0.);
    }
    return shade_leaf(i, grain);
}

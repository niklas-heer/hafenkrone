// ============================================================================
// MEADOW. Grass tufts and wild flowers, built from the vertex index.
// ============================================================================
struct TuftIn {
    @location(0) at: vec2f,
    @location(1) height_rank: vec2f,
    @location(2) look: u32,
    @builtin(vertex_index) vertex: u32,
};
struct BladeOut {
    @builtin(position) position: vec4f,
    @location(0) world_pos: vec3f,
    @location(1) normal: vec3f,
    @location(2) root: vec3f,  // xz of the tuft, contrast
    @location(3) blade: vec3f, // height along the blade, tone, kind
};

fn wear_near(p: vec2f) -> f32 {
    let size = max(live.island_info.xy, vec2f(1.));
    return textureSampleLevel(ground_wear, wear_sampler, clamp((p + .5) / size, vec2f(0.), vec2f(1.)), 0.).r;
}
fn breeze(p: vec2f) -> vec2f {
    let t = live.camera_pos.w;
    let gust = sin(t * .9 - p.x * .34 - p.y * .27) * .5 + .5;
    let ripple = sin(t * 2.3 - p.x * 1.9 - p.y * 1.3);
    return vec2f(.55, .38) * (.10 + .34 * gust * gust + .13 * ripple * (.4 + gust));
}
// Size of one pixel at a distance, for a picture about a thousand pixels high.
fn pixel_at(distance: f32) -> f32 {
    return distance * .002 / length(vec3f(live.vp[0].y, live.vp[1].y, live.vp[2].y));
}

@vertex fn vs_grass(v: TuftIn) -> BladeOut {
    let k = v.vertex / 9u;
    let corner = v.vertex % 9u;
    // Two triangles for the lower half and one for the tip.
    let row = array<f32, 9>(0., 0., .52, .52, 0., .52, .52, .52, 1.)[corner];
    let side = array<f32, 9>(-1., 1., -1., -1., 1., 1., -1., 1., 0.)[corner];
    let kind = v.look >> 24u;
    let tone = f32((v.look >> 16u) & 255u) / 255.;
    let spin = f32(v.look & 255u) / 255. * 6.2831853;
    let seed = fract(tone * 17.31 + f32(k) * .618034);
    let seed2 = fract(tone * 41.77 + f32(k) * .381966 + .21);

    let base = vec3f(v.at.x, v.height_rank.x * 2., v.at.y);
    let distance = length(live.camera_pos.xyz - base);
    let near = 11. / max(distance, 11.);
    let standing = near * near;
    var grow = saturate((standing - v.height_rank.y) / (.30 * standing)) * (1. - smoothstep(30., 56., distance));
    // People keep the grass short around their houses.
    let wear = wear_near(v.at);
    grow *= (1. - smoothstep(.13, .215, wear + (seed - .5) * .05)) * mix(1., .62, smoothstep(.02, .13, wear));

    let tall = select(select(.128, .15, kind == 2u), .27, kind == 1u);
    let height = tall * f32((v.look >> 8u) & 255u) / 255. * (.72 + .5 * seed) * grow;
    let angle = spin + f32(k) * 1.2566 + seed;
    let dir = vec2f(cos(angle), sin(angle));
    let spread = select(.055, .035, kind == 1u) * (.3 + seed2) * mix(1.6, 1., near);
    let lean = height * (.25 + .65 * seed2);
    let bend = dir * lean * row * row + breeze(v.at) * height * row * row * 1.5;
    let width = max(select(.0105, .0085, kind == 1u), pixel_at(distance) * .62) * (1. - .45 * row) * min(1., grow * 3.);
    // Turn the flat side towards the camera so blades never vanish edge on.
    let sight = normalize(live.camera_pos.xz - v.at + 1e-4);
    let across = normalize(mix(vec2f(-dir.y, dir.x), vec2f(-sight.y, sight.x), .65) + 1e-4);

    let p = base + vec3f(dir.x * spread + bend.x + across.x * width * side,
        height * row - length(bend) * .28 * row - .004,
        dir.y * spread + bend.y + across.y * width * side);
    var out: BladeOut;
    out.position = to_clip(live.vp, p);
    if grow < .02 { out.position = vec4f(2., 2., 2., 1.); }
    out.world_pos = p;
    out.normal = normalize(vec3f(dir.x * .42 + across.x * side * .25, 1., dir.y * .42 + across.y * side * .25));
    out.root = vec3f(v.at, mix(.28, 1., smoothstep(.12, .75, near)));
    out.blade = vec3f(row, seed, f32(kind));
    return out;
}

@fragment fn fs_grass(i: BladeOut) -> @location(0) vec4f {
    let wp = i.root.xy + live.island_info.zw;
    let ground = turf_tone(wp);
    // The blade takes the colour of the turf it grows from.
    var albedo = mix(textureSampleLevel(materials, tex_sampler, wp / 3.1, GRASS, 6.).rgb,
        textureSampleLevel(materials, tex_sampler, (TURN_A * wp) / 3.7, DRY, 6.).rgb, smoothstep(.28, .72, ground.w));
    albedo = albedo * albedo * ground.rgb * live.season.rgb;
    if i.blade.z > 1.5 {
        albedo *= vec3f(.62, .80, .62);
    } else if i.blade.z > .5 {
        albedo = mix(vec3f(.27, .30, .115), vec3f(.44, .39, .19), i.blade.y) * live.season.rgb;
    }
    let row = i.blade.x;
    let contrast = i.root.z;
    albedo *= mix(1., mix(.58, 1.62, row) * mix(.80, 1.22, i.blade.y), contrast);
    albedo = mix(albedo, albedo * vec3f(1.16, 1.06, .70), row * contrast * .7);
    albedo = mix(albedo, vec3f(.60, .70, .82), saturate(live.season.w * (.6 + row * 1.6)));
    let n = normalize(i.normal);
    let shadow = sample_shadow(vec3f(i.world_pos.x, i.world_pos.y + .02, i.world_pos.z), vec3f(0., 1., 0.));
    var lit = shade_surface(albedo, n, i.world_pos, .9, 0., shadow, 0.);
    // Low sun shines through the blades.
    let view = normalize(live.camera_pos.xyz - i.world_pos);
    let through = pow(saturate(dot(-view, live.sun_dir.xyz)), 3.) * row;
    lit += albedo * vec3f(1.2, 1.1, .4) * live.key_color.rgb * live.sun_dir.w * shadow * through * .5 * contrast * (1. - live.key_color.w);
    return solid(lit, i.world_pos);
}

struct PetalOut {
    @builtin(position) position: vec4f,
    @location(0) world_pos: vec3f,
    @location(1) face: vec3f, // card uv, 0 = stem or 1 = blossom
    @location(2) tint: vec3f,
    @location(3) @interpolate(flat) species: u32,
};
@vertex fn vs_flower(v: TuftIn) -> PetalOut {
    let k = v.vertex / 9u;
    let corner = v.vertex % 9u;
    let species = v.look >> 24u;
    let tone = f32((v.look >> 16u) & 255u) / 255.;
    let size = f32((v.look >> 8u) & 255u) / 255.;
    let seed = fract(tone * 23.7 + f32(k) * .618034);
    let angle = f32(v.look & 255u) / 255. * 6.2831853 + f32(k) * 2.2;
    let dir = vec2f(cos(angle), sin(angle));
    let base = vec3f(v.at.x, v.height_rank.x * 2., v.at.y);
    let distance = length(live.camera_pos.xyz - base);
    // Blossoms follow the seasons: spring and summer only.
    let bloom = smoothstep(.90, .96, live.season.g + (tone - .5) * .03) * (1. - saturate(live.season.w * 4.));
    let grow = bloom * (1. - smoothstep(.10, .19, wear_near(v.at))) * (1. - smoothstep(38., 84., distance));
    let height = (.085 + .075 * size) * (.75 + .4 * seed) * grow;
    let head = base + vec3f(dir.x * .055, height, dir.y * .055)
        + vec3f(breeze(v.at) * height * 1.2, 0.).xzy;

    let own = (.021 + .012 * size) * array<f32, 5>(1.1, .72, 1.25, .95, .85)[species];
    let drawn = max(own, pixel_at(distance) * .85);
    var p: vec3f;
    var face = vec3f(0.);
    if corner < 3u {
        let sight = normalize(live.camera_pos.xz - v.at + 1e-4);
        let w = max(.004, pixel_at(distance) * .4);
        p = select(base + vec3f(dir.x * .03 - sight.y * w * (f32(corner) * 2. - 1.), 0., dir.y * .03 + sight.x * w * (f32(corner) * 2. - 1.)),
            head, corner == 2u);
    } else {
        let quad = array<vec2f, 6>(vec2f(-1., -1.), vec2f(1., -1.), vec2f(-1., 1.), vec2f(-1., 1.), vec2f(1., -1.), vec2f(1., 1.))[corner - 3u];
        // Blossoms look up, slightly to their side and a little to the camera.
        let up = normalize(vec3f(dir.x * .35, 1., dir.y * .35) + normalize(live.camera_pos.xyz - base) * .55);
        let a = normalize(cross(up, vec3f(dir.y, 0., -dir.x)));
        let b = cross(up, a);
        let radius = drawn * min(1., grow * 2.);
        p = head + (a * quad.x + b * quad.y) * radius;
        face = vec3f(quad, 1.);
    }
    var out: PetalOut;
    out.position = to_clip(live.vp, p);
    if grow < .02 { out.position = vec4f(2., 2., 2., 1.); }
    out.world_pos = p;
    out.face = face;
    let hue = array<vec3f, 5>(vec3f(.86, .85, .78), vec3f(.90, .60, .035), vec3f(.60, .060, .034), vec3f(.115, .20, .70), vec3f(.68, .20, .46))[species];
    // A blossom drawn larger than life gives back what it gained in colour.
    out.tint = mix(vec3f(.14, .20, .05), hue * (.82 + .3 * seed), (.10 + .90 * own * own / (drawn * drawn)) * (1. - .45 * smoothstep(24., 60., distance)));
    out.species = species;
    return out;
}

fn shade_petal(i: PetalOut) -> LeafShade {
    let r = length(i.face.xy);
    let blur = max(fwidth(r), .001);
    let petals = array<f32, 5>(11., 5., 4., 9., 5.)[i.species];
    let lobes = abs(cos(atan2(i.face.y, i.face.x) * petals * .5));
    let edge = mix(.62 + .36 * sqrt(lobes), .92, smoothstep(.35, 1., blur));
    var cover = 1.;
    var albedo = vec3f(.10, .20, .045);
    if i.face.z > .5 {
        cover = saturate((edge - r) / blur + .5);
        albedo = i.tint * mix(.62, 1.08, smoothstep(.1, .8, r)) * mix(.8, 1.06, lobes);
        let heart = array<vec3f, 5>(vec3f(.80, .50, .03), vec3f(.72, .36, .02), vec3f(.03, .02, .03), vec3f(.10, .06, .30), vec3f(.80, .62, .18))[i.species];
        albedo = mix(mix(heart, i.tint, smoothstep(.22, .60, blur)), albedo, smoothstep(.24, .34 + blur * .5, r));
    }
    let shadow = sample_shadow(i.world_pos, vec3f(0., 1., 0.));
    let lit = shade_surface(albedo, vec3f(0., 1., 0.), i.world_pos, .85, 0., shadow, 0.);
    return LeafShade(solid(lit, i.world_pos), cover);
}
@fragment fn fs_flower_soft(i: PetalOut) -> LeafSamples {
    return soft_edge(shade_petal(i), i.position.xy);
}
@fragment fn fs_flower(i: PetalOut) -> @location(0) vec4f {
    let petal = shade_petal(i);
    if petal.cover < .5 { discard; }
    return petal.color;
}

// The sea surface and the picture mirrored in it. The reflected scene only
// reads group zero, so its image is never sampled while we draw into it.
struct Weather {
    mirror_vp: mat4x4f,
    mirror: vec4f, // x = weight
    lamps: vec4f,  // world XZ of the quay and lighthouse
}
@group(1) @binding(0) var<uniform> weather: Weather;
@group(1) @binding(1) var mirror_map: texture_2d<f32>;

fn reflected_clip(p: vec3f) -> vec4f {
    return to_clip(live.vp, p * vec3f(1,-1,1));
}
// Use the very same joint transforms for the reflected gait and rolling wheels.
fn reflected_figure(g: FigureGeom) -> FigureOut {
    let clip = select(vec4f(2.,2.,2.,1.), reflected_clip(g.world_pos), g.visible >= .5);
    return FigureOut(clip, g.world_pos, g.normal, g.color, g.emissive);
}
@vertex fn vs_mirror_walker(v: FigureVertIn, inst: WalkerInstIn) -> FigureOut {
    return reflected_figure(deform_walker(v, inst));
}
@vertex fn vs_mirror_cart(v: FigureVertIn, inst: CartInstIn) -> FigureOut {
    return reflected_figure(deform_cart(v, inst));
}
@vertex fn vs_quay(v: WorldIn) -> WorldOut {
    return WorldOut(reflected_clip(v.pos), v.pos, v.normal, v.uv, v.color, v.packed);
}
@vertex fn vs_ship(v: WorldIn, inst: InstanceIn) -> WorldOut {
    var p = pose_instance(v, inst);
    p.position = reflected_clip(p.world_pos);
    return p;
}
@fragment fn fs_mirror(i: WorldOut, @builtin(front_facing) front: bool) -> @location(0) vec4f {
    let texel = textureSample(tex_array, tex_sampler, i.uv, i32(i.packed & 255u)).rgb;
    if i.world_pos.y < 0.015 { discard; }
    // Reflection reverses face winding. Keep window lights, skip shadow taps.
    let n = select(i.normal, -i.normal, front);
    let sunlight = live.key_color.rgb * max(0., dot(n, live.sun_dir.xyz)) * live.sun_dir.w * .38;
    let ambient = live.hemi_sky.rgb * live.hemi_sky.w * .26;
    let mark = (i.packed >> 16u) & 255u;
    let glow = select(f32(mark) * .01, 0., mark >= 200u) * live.window_emissive.w;
    let lit = texel * (i.color * (ambient + sunlight) + live.window_emissive.rgb * glow);
    return vec4f(present(apply_fog(lit, i.world_pos)), 1.);
}

fn mirror_at(uv: vec2f, lod: f32) -> vec4f {
    return textureSampleLevel(mirror_map, wear_sampler, uv, lod);
}

// A lamp's broken streak of light, pointing from the lamp towards the viewer.
fn lantern(offset: vec2f, sight: vec2f, ripple: vec2f, reach: f32) -> f32 {
    let along = dot(offset, sight);
    let sideways = dot(offset, vec2f(-sight.y, sight.x)) + ripple.x * .8;
    let width = .10 + max(0., along) * .075;
    return exp(-sideways * sideways / (width * width)) * smoothstep(0., .5, along)
        * exp(-max(0., along) / reach) * mix(.18, 1., smoothstep(-.10, .22, ripple.y));
}

// White water: a thin lip on the shore, then ragged lines rolling onto beaches.
fn surf(p: vec2f, dx: vec2f, dy: vec2f, depth: f32, off: f32, push: vec2f) -> f32 {
    if off > 4.2 { return 0.; }
    let t = live.camera_pos.w;
    let q = p + push * .5;
    let broad = textureSampleGrad(materials, tex_sampler, p * .043 + vec2f(t * .0021, 0.), CLOUDS, dx * .043, dy * .043);
    let one = textureSampleGrad(materials, tex_sampler, q * .21 + vec2f(t * .006, t * .004), FOAM, dx * .21, dy * .21);
    let two = textureSampleGrad(materials, tex_sampler, (TURN_A * q) * .37 - vec2f(t * .005, t * .007), FOAM, dx * .37, dy * .37);
    let lace = saturate(one.r * .75 + two.r * .55);
    let beach = 1. - smoothstep(.16, .42, depth);
    // Lines keep their distance from land, so they arrive parallel to the shore.
    let phase = fract(off * .62 + t * .085 + broad.a * 1.9);
    let front = smoothstep(0., .035, phase) * exp(-phase * 4.6);
    let ragged = smoothstep(.34, .66, broad.r + broad.b * .3 - .1);
    let near = (1. - smoothstep(.5, 2.7, off)) * beach * ragged;
    let line = near * saturate(front * 1.45 - (1. - lace) * mix(.35, 1.25, smoothstep(.0, .22, phase)));
    let wash = near * exp(-phase * 2.2) * lace * .32;
    let breath = .035 * sin(t * .9 + broad.a * 17.);
    let shore = mix(1. - smoothstep(.015, .20, off + breath), 1. - smoothstep(.006, .075, depth + breath * .5), beach);
    let lip = shore * (.28 + .72 * lace) * mix(.55, .92, beach);
    return saturate(max(line, lip) + wash);
}

@fragment fn fs_ocean(i: WaterOut) -> @location(0) vec4f {
    let p = i.world_pos.xz;
    let dx = dpdx(p);
    let dy = dpdy(p);
    let delta = live.camera_pos.xyz - i.world_pos;
    let dist = length(delta);
    let view = delta / dist;
    let coast = coast_at(p);
    let depth = max(0., -coast.r);
    let off = coast.g;
    let night = live.key_color.w;
    let t = live.camera_pos.w;

    // Wind: gusts roughen wide patches and the lee of the quays stays calm.
    let gusts = textureSampleLevel(materials, tex_sampler, p * .0125 + vec2f(-t * .0016, -t * .0011), CLOUDS, 1.5);
    let gust = smoothstep(.30, .72, gusts.a * .75 + gusts.r * .3);
    let lee = mix(.38, 1., smoothstep(.1, 4.5, off));
    let swell_size = .044 * mix(.55, 1., smoothstep(.5, 6., off));
    let chop_size = .066 * lee * mix(.55, 1.25, gust);
    let fine_size = chop_size * .85;
    // Far waves hide behind each other. Flatten them and let them blur instead.
    let flat = 1. / (1. + dist * .0075);
    // Real crests are short and bent. Without this warp they weave like cloth.
    let sway = textureSampleLevel(materials, tex_sampler, p * .13, CLOUDS, 5.);
    let sway2 = textureSampleLevel(materials, tex_sampler, TURN_A * p * .17 + .5, CLOUDS, 5.);
    let bent = p + (vec2f(sway.a, sway2.a) - .5) * .7;
    let calm = i.normal.xz * -1. + (swell_at(p, dx, dy) * swell_size + chop_at(bent, dx, dy) * chop_size) * flat;
    let patchy = mix(.35, 1.25, smoothstep(.36, .64, sway2.r));
    let slope = calm + chop_at((TURN_A * bent) * 2.7 + 1.7, dx * 2.7, dy * 2.7) * TURN_A * fine_size * patchy * flat;
    // Waves too small for this pixel still scatter light. Remember them.
    let foot = max(length(dx), length(dy));
    let lost = 1.3 * swell_size * swell_size * (1. - 1. / (1. + foot * foot * 1.4))
        + 1.2 * chop_size * chop_size * (1. - 1. / (1. + foot * foot * 26.))
        + 1.2 * fine_size * fine_size * (1. - 1. / (1. + foot * foot * 280.))
        + 1.2 * chop_size * chop_size * (1. - flat * flat);
    let n = normalize(vec3f(-slope.x, 1., -slope.y));

    // Crisp ripples below the drawn waves split the glare into glints.
    let fine_fade = 1. - smoothstep(.012, .06, foot);
    let ripple_slope = slope + chop_at(p * 9.1 + .4, dx * 9.1, dy * 9.1) * .075 * fine_fade;
    var color_lamps = vec3f(0.);

    var shadow = 1.;
    if off < 16. && dist < 140. && live.sun_dir.w > .001 {
        shadow = sample_shadow(i.world_pos + vec3f(slope.x, 0., slope.y) * .6, vec3f(0., 1., 0.));
    }

    shadow *= cloud_shade(vec3f(p.x, 0., p.y));

    // Reflection. Rough water far away reflects a taller slice of sky.
    let ndv = max(dot(n, view), .02);
    let rough = sqrt(lost + .0004);
    let fresnel = .024 + .976 * pow(1. - ndv, 5. * exp(-2.69 * rough)) / (1. + 22.7 * pow(rough, 1.5));
    let r = reflect(-view, n);
    let ray = normalize(vec3f(r.x, abs(r.y) + rough * .9 + .012, r.z));
    var seen = sky_at(ray, 2.5 + 26. * rough);

    let edge = smoothstep(0., .035, depth);
    if weather.mirror.x > 0. && off < 34. {
        // Reproject with the exact camera that drew the cached reflection.
        let clip = weather.mirror_vp * vec4f(p.x, 0., p.y, 1.);
        let uv = vec2f(.5) + vec2f(.5, -.5) * clip.xy / max(.0001, clip.w);
        let rim = smoothstep(vec2f(0.), vec2f(.05), min(uv, 1. - uv));
        let weight = rim.x * rim.y * weather.mirror.x;
        if weight > .001 {
            // Long waves bend the picture. Short ones only blur it, mostly downwards.
            let push = calm * min(1., 14. / dist) * smoothstep(0., .5, off + .12);
            let bend = vec2f(dot(push, normalize(vec2f(-view.z, view.x) + 1e-5)) * .13, -dot(push, normalize(view.xz + 1e-5)) * .36);
            let blur = sqrt(lost + fine_size * fine_size * 1.2) * min(1., 16. / dist);
            let streak = vec2f(0., .16 * blur + .002);
            let lod = clamp(log2(blur * 46.), 0., 4.);
            var m = mirror_at(uv + bend, lod) * .30;
            m += mirror_at(uv + bend * 1.2 - streak, lod) * .22 + mirror_at(uv + bend * .8 + streak, lod) * .22;
            m += mirror_at(uv + bend * 1.4 - streak * 2.2, lod + .6) * .14 + mirror_at(uv + bend * .6 + streak * 2.2, lod + .6) * .12;
            if night > .02 {
                // Every lit window draws a long broken column towards the viewer.
                var glow = vec3f(0.);
                for (var k = 0; k < 6; k++) {
                    let f = (f32(k) + .5) / 6.;
                    let tap = mirror_at(uv + bend * (.5 + f) + vec2f(ripple_slope.x * .05, -.15 * f * f), 1.5 + 2.2 * f);
                    glow += max(tap.rgb - .10, vec3f(0.)) * tap.a * (1. - f);
                }
                let broken = .35 + 1.3 * smoothstep(-.05, .10, ripple_slope.y);
                // Everything lit after dusk burns the same amber, however bright it is.
                let heat = max(glow.r, max(glow.g, glow.b));
                color_lamps = mix(glow, heat * vec3f(1., .55, .19), .8) * weight * night * broken * .34;
            }
            seen = mix(seen, m.rgb / max(m.a, .02), saturate(m.a * 1.15) * weight);
        }
    }
    // A touch more mirror than physics allows from above. Harbours need it.
    let shine = saturate(fresnel * 1.12 + .034);

    // Sunlight on wave facets that happen to tilt just right.
    let sun = live.key_color.rgb * live.sun_dir.w * shadow;
    let h = normalize(view + live.sun_dir.xyz);
    let miss = h.xz / max(h.y, .05) + ripple_slope;
    let spread = 2. * (lost + .0022 + .000035 * dist);
    let facets = exp(-dot(miss, miss) / spread) / (3.14159 * spread);
    // Two drifting grains only line up here and there, which breaks the glare into points.
    let grain_a = textureSampleGrad(materials, tex_sampler, p * .83 + vec2f(t * .021, -t * .013), CLOUDS, dx * .83, dy * .83).b;
    let grain_b = textureSampleGrad(materials, tex_sampler, TURN_A * p * 1.07 - vec2f(t * .017, t * .019), CLOUDS, dx * 1.07, dy * 1.07).b;
    let points = mix(1., .12 + 3.2 * smoothstep(.50, .74, grain_a * .5 + grain_b * .5), fine_fade);
    let sparkle = points * min(facets * (.02 + .98 * pow(1. - max(dot(h, view), 0.), 5.)) / (4. * pow(max(h.y, .2), 4.) * max(view.y, .12)), 4.5) * mix(.62, .52, smoothstep(.35, .75, live.sun_dir.y))
        // From high above, the glare would cover half the sea in grey.
        * mix(1., .13, smoothstep(24., 70., dist) * smoothstep(.35, .75, view.y));

    // Light scattered back from just below the surface gives waves their shape.
    let path = depth * 2.1 + offshore(p, off);
    let light = sea_light();
    let lean = dot(slope, live.sun_dir.xz) + dot(slope, view.xz) * .6;
    // The seabed carries the crisp shadow. Up here it only dims the haze in the water.
    var body = sea_body(path) * mix(.82 + .18 * shadow, 1., night);
    let weed = textureSampleLevel(materials, tex_sampler, TURN_A * p / 9.7, CLOUDS, 1.);
    body *= 1. - .30 * smoothstep(.50, .66, weed.a * .6 + weed.r * .5) * smoothstep(.2, .9, path) * (1. - smoothstep(2.4, 4.6, path));
    body *= max(.35, 1. + lean * 3.4) * mix(.90, 1.10, gust);
    body += vec3f(.004, .030, .026) * light * max(0., lean) * 5.;
    // The seabed ends at the edge of the map, so open water covers it fully.
    let veil = mix(.30, 1., smoothstep(2.6, 4.9, path)) * edge;

    var color = body * veil;
    var cover = veil;
    color = color * (1. - shine * edge) + seen * shine * edge;
    cover = cover + (1. - cover) * shine * edge;
    color += mix(sun, vec3f(luminance(sun)), .45 * (1. - night)) * sparkle * edge;

    if night > .01 && distance(p, weather.lamps.xy) < 14. {
        let sight = normalize(delta.xz + 1e-4);
        let ripple = vec2f(dot(ripple_slope, vec2f(-sight.y, sight.x)), dot(ripple_slope, sight)) * vec2f(1.6, 3.6);
        let ribbon = lantern(p - weather.lamps.zw, sight, ripple, 3.4)
            + .7 * lantern(p - weather.lamps.xy - vec2f(-1.24, 1.48), sight, ripple, 1.8);
        color += vec3f(1., .47, .13) * ribbon * night * .55;
    }

    color += color_lamps * edge;

    let foam = surf(p, dx, dy, depth, off, slope) * live.sky_haze.w * smoothstep(0., .012, depth + .004);
    let froth = mix(live.foam_color.rgb, vec3f(luminance(live.foam_color.rgb)), .6 * night) * (live.hemi_sky.rgb * live.hemi_sky.w * .30 + sun * .34) * mix(1., .42, night);
    color = mix(color, froth, foam * .9);
    cover = cover + (1. - cover) * foam * .9;

    let clear = 1. - fog_amount(i.world_pos);
    color = color * clear + haze(-delta) * (1. - clear) * cover;
    if !HDR_OUT { return vec4f(aces_srgb(color / max(cover, .001)) * cover, cover); }
    return vec4f(present(color), cover);
}

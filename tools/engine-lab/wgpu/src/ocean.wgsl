// Compiled with live.wgsl. The reflected scene only reads group zero,
// so its colour attachment is never sampled while we write to it.
struct Weather {
    mirror_vp: mat4x4f,
    shore: vec4f,
    tide: vec4f, // mirror weight, swash phase, breath, cloud cover
    currents: vec4f,
    wind: vec4f,
    lamps: vec4f, // world XZ of the quay and lighthouse
}
@group(1) @binding(0) var<uniform> weather: Weather;
@group(1) @binding(1) var swell: texture_2d<f32>;
@group(1) @binding(2) var pattern: texture_2d<f32>;
@group(1) @binding(3) var coast_map: texture_2d<f32>;
@group(1) @binding(4) var mirror_map: texture_2d<f32>;
@group(1) @binding(5) var wave_sampler: sampler;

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
    let glow = f32((i.packed >> 16u) & 255u) * .01 * live.window_emissive.w;
    let lit = texel * (i.color * (ambient + sunlight) + live.window_emissive.rgb * glow);
    return vec4f(aces_srgb(apply_fog(lit, i.world_pos)), 1.);
}

// Sky and reflected sky use the same drifting field. Use explicit LOD for
// reflected rays so high-frequency variation in the waves cannot erase clouds.
fn sky_at(d: vec3f) -> vec3f {
    let h = max(0., d.y);
    let uv = d.xz * (.085 / (h + .16));
    let broad = textureSampleLevel(pattern, wave_sampler, uv + weather.wind.zw, 0.).r;
    let fine = textureSampleLevel(pattern, wave_sampler, uv * 2.7 - 2. * weather.wind.zw, 0.).r;
    let density = smoothstep(weather.tide.w, weather.tide.w + .34, broad * .74 + fine * .26)
        * smoothstep(.015,.2,h) * mix(.82,.5,live.key_color.w);
    let low = mix(live.sky_horizon.rgb,live.sky_haze.rgb,smoothstep(0.,.16,h));
    let high = mix(low,live.sky_zenith.rgb,smoothstep(.12,.84,h));
    let facing = clamp(dot(d,live.sun_dir.xyz),0.,1.);
    let f2 = facing * facing;
    let f3 = f2 * facing;
    let f6 = f3 * f3;
    let f14 = f6 * f6 * f2;
    let glow = live.sky_glow.rgb * live.sky_zenith.w * (f3 * .5 + f14 * .48);
    let lit = mix(live.sky_haze.rgb,live.key_color.rgb,.37*(1.-live.key_color.w)) + glow;
    let cloud = mix(lit,live.sky_zenith.rgb,.55*density);
    let disc = smoothstep(.9992,.9996,facing) + select(0., .38 * pow(facing,420.), facing > .95);
    return mix(high + glow,cloud,density) + live.key_color.rgb * disc * (1.-density);
}
@fragment fn fs_clouds(i: SkyOut) -> @location(0) vec4f {
    let far = live.inv_vp * vec4f(i.ndc,1.,1.);
    return vec4f(aces_srgb(sky_at(normalize(far.xyz / far.w - live.camera_pos.xyz))),1.);
}

fn mirror_at(uv: vec2f) -> vec4f {
    return textureSampleLevel(mirror_map, wear_sampler, uv, 0.);
}

fn lantern(offset: vec2f, sight: vec2f, ripple: f32, reach: f32) -> f32 {
    let along = dot(offset, sight);
    let sideways = dot(offset, vec2f(-sight.y,sight.x));
    let width = .20 + max(0., along)*.064;
    return (1.-smoothstep(.02,width,abs(sideways+.26*ripple)))
        * smoothstep(0.,.75,along)*(1.-smoothstep(1.,reach,along));
}

@fragment fn fs_ocean(i: WaterOut) -> @location(0) vec4f {
    let p = i.world_pos.xz;
    let dpx = dpdx(p);
    let dpy = dpdy(p);
    let delta = live.camera_pos.xyz - i.world_pos;
    let dist = length(delta);
    let view = delta / dist;
    let coast = textureSample(coast_map, wear_sampler, (p-weather.shore.xy)/weather.shore.zw).rg;
    let depth = max(0., -coast.r);
    let off = coast.g;
    let night = live.key_color.w;
    let gust = textureSample(pattern, wave_sampler, p*.031 + weather.wind.zw*2.).r;
    let a = textureSample(swell, wave_sampler, mat2x2f(.82,.57,-.57,.82)*p*.046 + weather.currents.xy).xyz - .5;
    let b = textureSample(swell, wave_sampler, mat2x2f(.96,-.28,.28,.96)*p*.117 + weather.currents.zw).xyz - .5;
    let c = textureSample(swell, wave_sampler, mat2x2f(.36,.93,-.93,.36)*p*.34 + weather.wind.xy).xyz - .5;
    let lee = mix(.42,1.,smoothstep(.1,3.5,off))*mix(.56,1.3,gust);
    let slope = (a.xy*.18 + b.xy*.32 + c.xy*.38) * lee / (1. + dist*.006);
    let n = normalize(vec3f(-slope.x,1.,-slope.y));
    let r = reflect(-view,n);
    let ray = vec3f(r.x,abs(r.y),r.z);
    let omv = 1.-clamp(dot(n,view),0.,1.);
    let omv2 = omv*omv;
    let fresnel = .03 + .85 * omv2 * omv2;
    var shadow = 1.0;
    if off < 18.0 && dist < 72.0 && live.sun_dir.w > 0.001 {
        shadow = sample_shadow(i.world_pos, n);
    }
    let sun = .5 * live.sun_dir.w * mix(.22,1.,shadow);
    let ambient = live.hemi_sky.rgb * live.hemi_sky.w * .45;
    let key = live.key_color.rgb * sun;
    let shelf = mix(vec3f(.060,.285,.275),vec3f(.010,.128,.178),
                    .42*smoothstep(.04,.62,depth) + .58*smoothstep(.2,3.4,off));
    var body = mix(shelf,vec3f(.0045,.050,.100),
                   .30*smoothstep(.24,.95,depth) + .70*smoothstep(1.0,8.5,off+a.z*1.6));
    body *= mix(.8,1.16,gust);
    body += vec3f(.008,.058,.056) * smoothstep(0.,.34,a.z*.5+b.z*.8+c.z*.35) * lee;
    var col = body * (ambient + key * (.42 + .5*dot(n,live.sun_dir.xyz)));
    var foam = 0.0;
    if off < 2.4 || depth < 0.65 {
        let lace = textureSampleGrad(pattern, wave_sampler, (p+slope*1.7)*.19 + weather.currents.xy, dpx*.19, dpy*.19).g*.62
                 + textureSampleGrad(pattern, wave_sampler, p*.47 - weather.currents.zw, dpx*.47, dpy*.47).g*.5;
        let shallow = (1.-smoothstep(.08,.62,depth))*smoothstep(0.,.14,off);
        col += vec3f(.5,.78,.62) * key * lace * shallow * .12;
        // The local coast distance directs each breaker toward the nearest beach or pier.
        let phase = fract(off*.92 + weather.tide.y + gust*1.6 + a.z*.35);
        let trail = smoothstep(0.,.07,phase)*pow(1.-phase,2.6);
        let reach = (1.-smoothstep(.35,2.3,off))*smoothstep(.30,.70,gust)*step(.001,off);
        let crest = smoothstep(.98-trail,1.36-trail*.9,lace+reach*.5)*reach*.85;
        let lip = (1.-smoothstep(.06,.34,off+b.z*.2-.05*weather.tide.z))*smoothstep(.22,.7,lace+.25)*.82;
        foam = max(crest,lip);
    }
    let g = clamp(dot(ray,live.sun_dir.xyz),0.,1.);
    let g2 = g*g;
    let g4 = g2*g2;
    let g8 = g4*g4;
    let g16 = g8*g8;
    let glint = g16*g16*g16;
    var lit = mix(col,sky_at(ray),min(.84,fresnel+.04)) + key*glint*(.35+max(0.,b.z+c.z));
    if night > .01 && distance(p,weather.lamps.xy) < 12. {
        let sight = normalize(delta.xz + vec2f(.0001));
        let ribbon = lantern(p-weather.lamps.zw,sight,c.x,5.) +
            lantern(p-weather.lamps.xy-vec2f(-1.24,1.48),sight,b.x,2.8);
        lit += vec3f(1.,.51,.115) * ribbon * night * (.04+.8*smoothstep(-.06,.40,b.z+c.z));
    }
    lit = mix(lit,(ambient*.8 + key*.58)*mix(1.,.42,night),foam);
    var result = aces_srgb(apply_fog(lit,i.world_pos));
    let clarity = smoothstep(.03,.58,depth) * .55 + smoothstep(.08,2.2,off) * .45;
    // Feather shallow cove beaches/banks softly across world-space coast distance `off` (~0.38 tiles)
    // while keeping deep vertical quays/piers (depth >= 0.22) full-bodied right up to the masonry wall.
    let shore_fade = smoothstep(0.0, 0.16, depth) * mix(smoothstep(0.0, 0.38, off), 1.0, smoothstep(0.10, 0.22, depth));
    if weather.tide.x > 0. && off < 32.0 {
        // Reproject with the exact camera that drew the cached reflection.
        let clip = weather.mirror_vp * vec4f(p.x,0.,p.y,1.);
        let uv = vec2f(.5) + vec2f(.5,-.5)*clip.xy/max(.0001,clip.w);
        let rim = smoothstep(vec2f(0.),vec2f(.05),min(uv,vec2f(1.)-uv));
        let weight = rim.x*rim.y*weather.tide.x*(1.-foam)*shore_fade;
        if weight > 0.001 {
            let bend = slope*vec2f(.045,-.12)*smoothstep(0.,.45,off)*min(1.,22./dist);
            let streak = vec2f(0.,min(.026,.42/dist));
            let m = mirror_at(uv+bend)*.5 + mirror_at(uv+bend*1.5-streak)*.27 + mirror_at(uv+bend*.6+streak)*.23;
            result = mix(result,m.rgb/max(.25,m.a),min(.76,m.a*weight*.48*(1.+fresnel)));
            if night > .02 {
                var lamps = vec3f(0.);
                for(var k=0.; k<5.; k+=1.) {
                    let l = mirror_at(uv+bend*(1.+k*.35)-streak*(k-1.5)).rgb;
                    lamps += l*smoothstep(.55,.95,l.r)*smoothstep(.08,.35,l.r-l.b);
                }
                result += lamps*vec3f(1.,.7,.36)*(.06+.13*smoothstep(-.05,.3,c.z+b.z))*night*weight;
            }
        }
    }
    let body_alpha = mix(0.62, 0.985, clarity) * shore_fade;
    let foam_alpha = foam * smoothstep(0.0, 0.04, depth) * mix(smoothstep(0.0, 0.14, off), 1.0, smoothstep(0.08, 0.18, depth));
    return vec4f(result, max(foam_alpha, body_alpha));
}

// Mesh vertices are static except for swimming bodies, flags and rain.
// Instances supply their current transform, tint, opacity and material flags.
struct EffectOut {
    @builtin(position) clip: vec4f,
    @location(0) world: vec3f,
    @location(1) normal: vec3f,
    @location(2) uv: vec2f,
    @location(3) color: vec4f,
    @location(4) @interpolate(flat) style: vec4f,
}

fn effect_normal(a: vec4f, b: vec4f, c: vec4f, normal: vec3f) -> vec3f {
    return safe_normalize(mat3x3f(cross(b.xyz,c.xyz),cross(c.xyz,a.xyz),cross(a.xyz,b.xyz)) * normal);
}

@vertex fn vs_effect(
    @location(0) position: vec3f, @location(1) normal: vec3f,
    @location(2) uv: vec2f, @location(3) color: vec4f,
    @location(4) a: vec4f, @location(5) b: vec4f,
    @location(6) c: vec4f, @location(7) d: vec4f,
    @location(8) tint: vec4f, @location(9) style: vec4f,
) -> EffectOut {
    let p = (mat4x4f(a,b,c,d) * vec4f(position,1.)).xyz;
    return EffectOut(to_clip(live.vp,p),p,effect_normal(a,b,c,normal),uv,color*tint,style);
}

// Three.js points have a fixed screen size. Each vertex normal holds its corner,
// and style.yz holds the half extent in clip units.
@vertex fn vs_point(
    @location(0) position: vec3f, @location(1) corner: vec3f,
    @location(2) uv: vec2f, @location(3) color: vec4f,
    @location(4) a: vec4f, @location(5) b: vec4f,
    @location(6) c: vec4f, @location(7) d: vec4f,
    @location(8) tint: vec4f, @location(9) style: vec4f,
) -> EffectOut {
    let p = (mat4x4f(a,b,c,d) * vec4f(position,1.)).xyz;
    var clip = to_clip(live.vp,p);
    clip = vec4f(clip.xy + corner.xy*abs(style.yz)*clip.w,clip.zw);
    if style.y < 0. && clip.z >= 0. && clip.z <= clip.w { clip.z = 0.; }
    return EffectOut(clip,p,vec3f(0.,1.,0.),uv,color*tint,style);
}
@fragment fn fs_point(i: EffectOut) -> @location(0) vec4f {
    let map = textureSample(tex_array,tex_sampler,i.uv,i32(i.style.x));
    let alpha = i.color.a*map.a;
    let rgb = pow(max(i.color.rgb*map.rgb,vec3f(0.)),vec3f(1./2.2));
    return vec4f(rgb*alpha,alpha*(1.-i.style.w));
}

// Uses the shadow pass's uniform-only bind group.
@vertex fn vs_shadow_effect(
    @location(0) position: vec3f,
    @location(4) a: vec4f, @location(5) b: vec4f,
    @location(6) c: vec4f, @location(7) d: vec4f,
) -> @builtin(position) vec4f {
    return to_clip(live.light_vp,(mat4x4f(a,b,c,d) * vec4f(position,1.)).xyz);
}

// Reflect across sea level with the same inexpensive light as the quay.
@vertex fn vs_effect_mirror(
    @location(0) position: vec3f, @location(1) normal: vec3f,
    @location(2) uv: vec2f, @location(3) color: vec4f,
    @location(4) a: vec4f, @location(5) b: vec4f,
    @location(6) c: vec4f, @location(7) d: vec4f,
    @location(8) tint: vec4f, @location(9) style: vec4f,
) -> EffectOut {
    let p = (mat4x4f(a,b,c,d) * vec4f(position,1.)).xyz;
    return EffectOut(to_clip(live.vp,p*vec3f(1.,-1.,1.)),p,effect_normal(a,b,c,normal),uv,color*tint,style);
}
@fragment fn fs_effect_mirror(i: EffectOut, @builtin(front_facing) front: bool) -> @location(0) vec4f {
    let map = textureSample(tex_array,tex_sampler,i.uv,i32(abs(i.style.x))).rgb;
    // Reflection reverses the winding.
    if i.world.y < .015 || (i.style.z < 0. && front) { discard; }
    let rgb = i.color.rgb*map;
    if i.style.y < .5 { return vec4f(pow(max(rgb,vec3f(0.)),vec3f(1./2.2)),1.); }
    let normal = safe_normalize(i.normal);
    let n = select(normal,-normal,front);
    let sunlight = live.key_color.rgb*max(0.,dot(n,live.sun_dir.xyz))*live.sun_dir.w*.38;
    let ambient = live.hemi_sky.rgb*live.hemi_sky.w*.26;
    return vec4f(aces_srgb(apply_fog(rgb*(ambient+sunlight),i.world)),1.);
}

@fragment fn fs_effect(i: EffectOut, @builtin(front_facing) front: bool) -> @location(0) vec4f {
    // Layer zero is white. Negative indices address a linear opacity mask.
    let map = textureSample(tex_array, tex_sampler, i.uv, i32(abs(i.style.x))).rgb;
    if i.style.z < 0. && !front { discard; }
    var alpha = i.color.a;
    var rgb = i.color.rgb;
    if i.style.x < 0. { alpha *= map.r; } else { rgb *= map; }
    let normal = safe_normalize(i.normal);
    let to_cam = live.camera_pos.xyz - i.world;
    let cam_dist = length(to_cam);
    if i.style.y > .5 {
        let n = select(-normal,normal,front);
        var shadow = 1.;
        // Smoke puffs (style.z > .5) have receiveShadow=false and high overdraw; skip shadow PCF.
        if i.style.z <= .5 {
            shadow = 0.;
            if dot(n, live.sun_dir.xyz) > 0. { shadow = sample_shadow(i.world, n); }
        }
        var lit = shade_surface(rgb,n,i.world,.82,0.,shadow,0.);
        if i.style.z > .5 {
            // Lift lit chimney smoke toward warm sunlit sky haze so puffs read as soft wisps, never dark smudges.
            let sky_lift = max(lit, live.sky_haze.rgb * mix(0.92, 0.35, live.key_color.w));
            lit = mix(lit, sky_lift, 0.62);
        }
        rgb = aces_srgb(apply_fog(lit, i.world));
    } else {
        rgb = pow(max(rgb,vec3f(0.)),vec3f(1./2.2));
    }
    if i.style.z > .5 {
        let facing = max(0.,dot(normal, to_cam / max(cam_dist, 1e-4)));
        let near_fade = smoothstep(1.2, 3.6, cam_dist);
        alpha *= .58 * facing*facing*facing * near_fade;
    }
    // With premultiplied blending, zero source alpha adds only emitted light.
    return vec4f(rgb*alpha,alpha*(1.-i.style.w));
}

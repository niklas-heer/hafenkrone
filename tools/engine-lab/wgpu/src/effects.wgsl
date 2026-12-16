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

@vertex fn vs_effect(
    @location(0) position: vec3f, @location(1) normal: vec3f,
    @location(2) uv: vec2f, @location(3) color: vec4f,
    @location(4) a: vec4f, @location(5) b: vec4f,
    @location(6) c: vec4f, @location(7) d: vec4f,
    @location(8) tint: vec4f, @location(9) style: vec4f,
) -> EffectOut {
    let p = (mat4x4f(a,b,c,d) * vec4f(position,1.)).xyz;
    let n = mat3x3f(cross(b.xyz,c.xyz),cross(c.xyz,a.xyz),cross(a.xyz,b.xyz)) * normal;
    return EffectOut(to_clip(live.vp,p),p,safe_normalize(n),uv,color*tint,style);
}

@fragment fn fs_effect(i: EffectOut, @builtin(front_facing) front: bool) -> @location(0) vec4f {
    // Layer zero is white. Negative indices address a linear opacity mask.
    let map = textureSample(tex_array, tex_sampler, i.uv, i32(abs(i.style.x))).rgb;
    if i.style.z < 0. && !front { discard; }
    var alpha = i.color.a;
    var rgb = i.color.rgb;
    if i.style.x < 0. { alpha *= map.r; } else { rgb *= map; }
    let normal = safe_normalize(i.normal);
    if i.style.y > .5 {
        let n = select(-normal,normal,front);
        rgb = aces_srgb(apply_fog(shade_surface(rgb,n,i.world,.82,0.,sample_shadow(i.world,n),0.), i.world));
    } else {
        rgb = pow(max(rgb,vec3f(0.)),vec3f(1./2.2));
    }
    if i.style.z > .5 {
        let facing = max(0.,dot(normal,safe_normalize(live.camera_pos.xyz-i.world)));
        alpha *= .72 * facing*facing*facing;
    }
    // With premultiplied blending, zero source alpha adds only emitted light.
    return vec4f(rgb*alpha,alpha*(1.-i.style.w));
}

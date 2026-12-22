// Halve the scene depth into linear world units along the view axis.
fn flatten(d: f32, at: vec2f) -> f32 {
    let ndc = vec2f(at.x * lens.size.z * 2. - 1., 1. - at.y * lens.size.w * 2.);
    let q = lens.inv_vp * vec4f(ndc, d * 2. - 1., 1.);
    return dot(q.xyz / q.w - lens.eye.xyz, lens.forward.xyz);
}
@fragment fn fs_depth(i: Screen) -> @location(0) vec4f {
    let p = vec2i(i.at.xy) * 2;
    let limit = vec2i(lens.size.xy) - 1;
    let q = min(p, limit);
    let d = textureLoad(scene_depth, q, 0);
    return vec4f(min(flatten(d, vec2f(q) + .5), 4000.), 0., 0., 1.);
}
@fragment fn fs_grade_deep(i: Screen) -> @location(0) vec4f {
    let d = textureLoad(scene_depth, vec2i(i.at.xy), 0);
    return graded(i, occlusion(i.uv, min(flatten(d, i.at.xy), 4000.)));
}

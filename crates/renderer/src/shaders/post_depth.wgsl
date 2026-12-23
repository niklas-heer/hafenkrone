// Halve the scene depth into linear world units along the view axis.
fn flatten(d: f32) -> f32 { return 1. / max(lens.depth.x + d * lens.depth.y, 1. / 4000.); }
@fragment fn fs_depth(i: Screen) -> @location(0) vec4f {
    let p = vec2i(i.at.xy) * 2;
    let limit = vec2i(lens.size.xy) - 1;
    let q = min(p, limit);
    let d = textureLoad(scene_depth, q, 0);
    return vec4f(flatten(d), 0., 0., 1.);
}
@fragment fn fs_grade_deep(i: Screen) -> @location(0) vec4f {
    let d = textureLoad(scene_depth, vec2i(i.at.xy), 0);
    return graded(i, occlusion(i.uv, flatten(d)));
}

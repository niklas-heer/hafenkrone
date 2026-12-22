// ============================================================================
// ACTORS & PLACEMENT OVERLAYS (with real lighting + directional shadows)
// ============================================================================
struct ActorGeom {
    world_pos: vec3f,
    normal: vec3f,
    color: vec3f,
    unlit: f32,
    cast_shadow: f32,
};

fn build_actor_vertex(item: vec4f, i: u32) -> ActorGeom {
    let corners = array<u32, 36>(
        0,2,1, 1,2,3,
        4,5,6, 6,5,7,
        0,4,2, 2,4,6,
        1,3,5, 5,3,7,
        2,6,3, 3,6,7,
        0,1,4, 4,1,5,
    );
    let face_normals = array<vec3f, 6>(
        vec3f(0.0, 0.0, -1.0),
        vec3f(0.0, 0.0, 1.0),
        vec3f(-1.0, 0.0, 0.0),
        vec3f(1.0, 0.0, 0.0),
        vec3f(0.0, 1.0, 0.0),
        vec3f(0.0, -1.0, 0.0),
    );
    let c = corners[i % 36u];
    let face = (i % 36u) / 6u;
    let unit = vec3f(f32(c & 1u), f32((c >> 1u) & 1u), f32((c >> 2u) & 1u)) - 0.5;
    var n = face_normals[face];
    let second = i >= 36u;
    let t = live.camera_pos.w;

    let cart = item.w == 1.0;
    var size = select(vec3f(0.22, 0.55, 0.22), vec3f(0.55, 0.45, 0.8), cart);
    var paint = select(vec3f(0.9, 0.22, 0.07), vec3f(0.27, 0.12, 0.04), cart);
    var center = item.xyz;

    if item.w >= 10.0 {
        // Windmill sails
        let angle = -t * 0.92 + select(0.0, 1.570796, second);
        let yaw = item.w - 20.0;
        let v = unit * vec3f(0.18, 2.54, 0.075);
        let ca = cos(angle);
        let sa = sin(angle);
        let cy = cos(yaw);
        let sy = sin(yaw);
        let x = ca * v.x - sa * v.y;
        let y = sa * v.x + ca * v.y;
        let blade = vec3f(cy * x + sy * v.z, y, -sy * x + cy * v.z);
        let nx = ca * n.x - sa * n.y;
        let ny = sa * n.x + ca * n.y;
        let bn = normalize(vec3f(cy * nx + sy * n.z, ny, -sy * nx + cy * n.z));
        return ActorGeom(center + blade, bn, vec3f(0.94, 0.82, 0.58), 0.0, 1.0);
    } else if item.w == 2.0 {
        // Fallback conifer (only when instanced woodland is absent)
        let variation = fract(sin(dot(item.xz, vec2f(3.1, 7.7))) * 426.3);
        size = vec3f(0.16, 0.57, 0.16);
        paint = vec3f(0.24, 0.13, 0.06);
        if !second {
            let width = select(0.86, 0.06, unit.y > 0.0);
            let height = (unit.y + 0.5) * (1.13 + 0.63 * variation);
            let wind = 0.026 * height * sin(t + center.z);
            let green = mix(vec3f(0.05, 0.20, 0.11), vec3f(0.24, 0.46, 0.09), variation);
            let fn_tree = normalize(vec3f(n.x, max(n.y, 0.45), n.z));
            return ActorGeom(center + vec3f(unit.x * width + wind, height + 0.37, unit.z * width), fn_tree, green, 0.0, 1.0);
        }
    } else if item.w >= 6.0 {
        // District freight wagon: timber bed, canvas top, wheels & straps
        let side = select(-1.0, 1.0, second);
        var offset = vec3f(0.0);
        if item.w < 8.0 {
            size = select(vec3f(0.42, 0.21, 0.8), vec3f(0.38, 0.17, 0.68), second);
            offset.y = select(0.105, 0.315, second);
            paint = select(vec3f(0.29, 0.11, 0.035), vec3f(0.90, 0.67, 0.34), second);
        } else if fract(item.w) == 0.5 {
            size = vec3f(0.39, 0.18, 0.04);
            offset = vec3f(0.0, 0.315, 0.22 * side);
            paint = vec3f(0.36, 0.17, 0.065);
        } else {
            size = vec3f(0.065, 0.25, 0.25);
            offset = vec3f(0.241 * side, 0.0, select(-0.23, 0.23, fract(item.w) > 0.0));
            paint = vec3f(0.078, 0.04, 0.018);
        }
        let v = offset + (unit + vec3f(0.0, 0.5, 0.0)) * size;
        let horizontal = floor(item.w) == 6.0 || floor(item.w) == 8.0;
        let wp = center + select(v, vec3f(v.z, v.y, -v.x), horizontal);
        let wn = select(n, vec3f(n.z, n.y, -n.x), horizontal);
        return ActorGeom(wp, wn, paint, 0.0, 1.0);
    } else if item.w >= 5.0 {
        // Commuter / district walker with coat & head
        let id = u32(fract(item.w) * 256.0);
        let coats = array<vec3f, 6>(
            vec3f(0.04, 0.22, 0.28), vec3f(0.61, 0.16, 0.10),
            vec3f(0.18, 0.36, 0.20), vec3f(0.88, 0.55, 0.16),
            vec3f(0.24, 0.16, 0.34), vec3f(0.12, 0.30, 0.56),
        );
        let height = 0.27 + 0.017 * f32(id % 7u);
        let hair = mix(vec3f(0.09, 0.04, 0.02), vec3f(0.65, 0.39, 0.11), f32(id % 5u) * 0.25);
        size = select(vec3f(0.14, height, 0.13), vec3f(0.112), second);
        paint = select(coats[id % 6u], mix(vec3f(0.71, 0.39, 0.21), hair, unit.y + 0.5), second);
        if second {
            center.y += height;
        }
    } else if item.w >= 3.0 {
        // Placement preview pad (green valid / red invalid)
        size = vec3f(0.92, 0.04, 0.92);
        paint = select(vec3f(0.16, 0.85, 0.32), vec3f(0.95, 0.16, 0.12), item.w == 4.0);
        if second {
            size = vec3f(0.0);
        }
        return ActorGeom(center + (unit + vec3f(0.0, 0.5, 0.0)) * size, n, paint, 1.0, 0.0);
    } else if second {
        // Head for standard pedestrian / canvas lid for standard carrier
        if cart {
            size = vec3f(0.46, 0.20, 0.68);
            paint = vec3f(0.92, 0.78, 0.52);
            center.y += 0.42;
        } else {
            size = vec3f(0.16, 0.16, 0.16);
            paint = vec3f(0.76, 0.48, 0.30);
            center.y += 0.54;
        }
    }
    return ActorGeom(center + (unit + vec3f(0.0, 0.5, 0.0)) * size, n, paint, 0.0, 1.0);
}

struct ActorOut {
    @builtin(position) position: vec4f,
    @location(0) world_pos: vec3f,
    @location(1) normal: vec3f,
    @location(2) color: vec3f,
    @location(3) unlit: f32,
};

@vertex fn vs_actor(@location(0) item: vec4f, @builtin(vertex_index) i: u32) -> ActorOut {
    let g = build_actor_vertex(item, i);
    return ActorOut(to_clip(live.vp, g.world_pos), g.world_pos, g.normal, g.color, g.unlit);
}

@fragment fn fs_actor(i: ActorOut) -> @location(0) vec4f {
    let n = normalize(i.normal);
    var shadow = 0.0;
    if i.unlit < 0.5 && dot(n, live.sun_dir.xyz) > 0.0 {
        shadow = sample_shadow(i.world_pos, n);
    }
    let lit = shade_surface(i.color, n, i.world_pos, 0.82, 0.0, shadow, 0.0);
    let base = mix(lit, i.color * 1.15, i.unlit);
    return solid(base, i.world_pos);
}

// ============================================================================
// SHADOW MAP PASSES (Depth32Float, uniform bind group only)
// ============================================================================
@vertex fn vs_shadow_world(v: WorldIn) -> @builtin(position) vec4f {
    return to_clip(live.light_vp, v.pos);
}

@vertex fn vs_shadow_instanced(v: WorldIn, inst: InstanceIn) -> @builtin(position) vec4f {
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
    return to_clip(live.light_vp, wp);
}

@vertex fn vs_shadow_actor(@location(0) item: vec4f, @builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
    let g = build_actor_vertex(item, i);
    if g.cast_shadow < 0.5 {
        return vec4f(2.0, 2.0, 2.0, 1.0);
    }
    return to_clip(live.light_vp, g.world_pos);
}

// ============================================================================
// ARTICULATED WALKERS & FREIGHT HANDCARTS (per-frame poses + matching shadows)
// ============================================================================
fn srgb_u24_to_linear(word: u32) -> vec3f {
    let s = vec3f(
        f32((word >> 16u) & 0xffu),
        f32((word >> 8u) & 0xffu),
        f32(word & 0xffu),
    ) * (1.0 / 255.0);
    return select(
        pow((s + 0.055) / 1.055, vec3f(2.4)),
        s / 12.92,
        s <= vec3f(0.04045),
    );
}

fn rot_x(v: vec3f, ca: f32, sa: f32) -> vec3f {
    return vec3f(v.x, v.y * ca - v.z * sa, v.y * sa + v.z * ca);
}

fn rot_y(v: vec3f, cy: f32, sy: f32) -> vec3f {
    return vec3f(v.x * cy + v.z * sy, v.y, -v.x * sy + v.z * cy);
}

struct FigureVertIn {
    @location(0) pos: vec3f,
    @location(1) normal: vec3f,
    @location(2) joint: vec4f, // x = pivot_y, y = swing_dir / pivot_z, z = part_id, w = swatch_id
};

struct WalkerInstIn {
    @location(3) origin_yaw: vec4f, // xyz = world pos, w = yaw
    @location(4) pose: vec4f,       // x = width_scale, y = height_scale, z = gait_phase, w = stride_amp
    @location(5) wardrobe: vec4u,   // x = garment|(prop<<24)|(hat<<27)|(torsoStyle<<28), y = skin|(headYaw<<24), z = hat|(hatStyle<<24), w = leg|(tint<<24)
};

struct CartInstIn {
    @location(3) origin_yaw: vec4f, // xyz = world pos, w = yaw
    @location(4) motion: vec4f,     // x = scale, y = wheel_phase, z = moving_amp, w = cargo_height
    @location(5) colors: vec4u,     // x = cargoMain|(hasCargo<<24), y = cargoAccent, z = coat, w = skin
};

struct FigureGeom {
    world_pos: vec3f,
    normal: vec3f,
    color: vec3f,
    emissive: f32,
    visible: f32,
};

fn deform_walker(v: FigureVertIn, inst: WalkerInstIn) -> FigureGeom {
    let part = u32(v.joint.z + 0.5);
    let swatch = u32(v.joint.w + 0.5);
    let prop_kind = (inst.wardrobe.x >> 24u) & 0x7u;
    let has_hat = (inst.wardrobe.x >> 27u) & 0x1u;
    let torso_style = (inst.wardrobe.x >> 28u) & 0x3u;
    let hat_style = (inst.wardrobe.z >> 24u) & 0x3u;

    // Cull optional parts cleanly (hat brim, hand prop, shoulder sack) in both main & shadow passes
    if part == 5u && (has_hat == 0u || (hat_style != 0u && hat_style != 1u)) {
        return FigureGeom(inst.origin_yaw.xyz, vec3f(0.0, 1.0, 0.0), vec3f(0.0), 0.0, 0.0);
    }
    if part == 6u && prop_kind != 1u && prop_kind != 3u && prop_kind != 4u {
        return FigureGeom(inst.origin_yaw.xyz, vec3f(0.0, 1.0, 0.0), vec3f(0.0), 0.0, 0.0);
    }
    if part == 7u && prop_kind != 2u {
        return FigureGeom(inst.origin_yaw.xyz, vec3f(0.0, 1.0, 0.0), vec3f(0.0), 0.0, 0.0);
    }

    var p = v.pos;
    var n = v.normal;
    let phase = inst.pose.z;
    let stride = clamp(inst.pose.w, 0.0, 1.25);

    // Shape distant torso silhouettes (0=tunic, 1=dress, 2=coat, 3=cape) so mid-range crowds match near rigs
    if part == 1u && swatch == 0u {
        if torso_style == 1u && p.y < 0.26 {
            // Ankle-length flared dress skirt
            let hem = clamp((0.265 - p.y) / 0.094, 0.0, 1.0);
            p.y = mix(p.y, 0.041, hem);
            p.x *= 1.0 + hem * 0.15;
            p.z *= 1.0 + hem * 0.21;
        } else if torso_style == 2u {
            // Longer merchant overcoat with broader shoulders
            if p.y < 0.26 {
                let hem = clamp((0.265 - p.y) / 0.094, 0.0, 1.0);
                p.y = mix(p.y, 0.097, hem);
                p.x *= 1.0 + hem * 0.16;
                p.z *= 1.0 + hem * 0.14;
            } else {
                p.x *= 1.05;
                p.z *= 1.04;
            }
        } else if torso_style == 3u && p.y > 0.34 {
            // Draped shoulder capelet
            let cape = clamp((p.y - 0.34) / 0.08, 0.0, 1.0);
            p.x *= 1.0 + cape * 0.34;
            p.z *= 1.0 + cape * 0.24;
        }
    }

    // Shape headgear variants (0=straw sunhat, 1=hanseatic beret, 2=linen coif, 3=mariner cap)
    if has_hat != 0u {
        if part == 5u {
            if hat_style == 0u {
                p.x *= 1.18;
                p.z *= 1.18;
            } else if hat_style == 1u {
                // Compact tilted beret puff
                p.x = p.x * 0.86 + 0.012;
                p.z *= 0.86;
                p.y += 0.032 + p.x * 0.12;
            }
        } else if part == 4u {
            if hat_style == 0u {
                p.x *= 0.86;
                p.z *= 0.86;
            } else if hat_style == 1u {
                p.x = p.x * 1.08 + 0.01;
                p.y = 0.612 + (p.y - 0.612) * 0.72;
            } else if hat_style == 2u {
                p.z -= 0.016;
                p.y -= 0.012;
            }
        }
    }

    // Shape lantern & satchel slightly differently from market basket
    if part == 6u {
        let center = vec3f(0.130, 0.205, 0.030);
        if prop_kind == 4u {
            // Compact glowing evening lantern
            p = center + (p - center) * vec3f(0.68, 1.08, 0.68) + vec3f(0.0, 0.02, 0.025);
        } else if prop_kind == 3u {
            // Flatter leather satchel
            p = center + (p - center) * vec3f(0.75, 0.88, 1.05);
        }
    }

    // Articulated limb swing (legs + counter-swinging arms & hand props; calmer stride for long dresses)
    if part == 0u || part == 2u || part == 6u {
        let leg_amp = select(0.56, 0.28, torso_style == 1u);
        let amp = select(leg_amp, 0.48, part == 2u || part == 6u);
        var angle = v.joint.y * sin(phase) * amp * stride;
        // Hold right arm steadily forward when carrying lantern or basket
        if (part == 2u && v.joint.y < 0.0) || part == 6u {
            if prop_kind == 4u {
                angle = -0.68 + cos(phase) * 0.06 * stride;
            } else if prop_kind == 1u {
                angle = -0.36 + cos(phase) * 0.08 * stride;
            }
        }
        let ca = cos(angle);
        let sa = sin(angle);
        let pivot = vec3f(0.0, v.joint.x, 0.0);
        p = pivot + rot_x(p - pivot, ca, sa);
        n = rot_x(n, ca, sa);
    }

    // Grounded stride-synced hip drop keeps planted boot flush at y=0 across stride cycle
    let stride_drop = 0.265 * (1.0 - cos(abs(sin(phase)) * 0.56 * stride)) * 0.85;
    p.y -= stride_drop;

    // Subtle upper-body forward lean while walking (no upward float off soles)
    if part >= 1u {
        if part == 1u || part == 7u {
            let lean = 0.06 * stride;
            let cl = cos(lean);
            let sl = sin(lean);
            let pivot = vec3f(0.0, 0.265, 0.0);
            p = pivot + rot_x(p - pivot, cl, sl);
            n = rot_x(n, cl, sl);
        }
    }

    // Subtle head & hat glance yaw (packed in 0..126 so u32 bit patterns stay non-NaN in JS Float32Array)
    if part == 3u || part == 4u || part == 5u {
        let head_u7 = f32((inst.wardrobe.y >> 24u) & 0x7fu);
        let head_yaw = (head_u7 * (1.0 / 126.0) - 0.5) * 0.9;
        let ch = cos(head_yaw);
        let sh = sin(head_yaw);
        p = rot_y(p, ch, sh);
        n = rot_y(n, ch, sh);
    }

    // Scale to resident proportions & rotate into world heading
    let scale = vec3f(inst.pose.x, inst.pose.y, inst.pose.x);
    p *= scale;
    let cy = cos(inst.origin_yaw.w);
    let sy = sin(inst.origin_yaw.w);
    let wp = inst.origin_yaw.xyz + rot_y(p, cy, sy);
    let wn = safe_normalize(rot_y(n / max(scale, vec3f(0.05)), cy, sy));

    // Resolve Hanseatic clothing & prop colors
    let garment = srgb_u24_to_linear(inst.wardrobe.x & 0xffffffu);
    let skin = srgb_u24_to_linear(inst.wardrobe.y & 0xffffffu);
    let hat = srgb_u24_to_linear(inst.wardrobe.z & 0xffffffu);
    let leg = srgb_u24_to_linear(inst.wardrobe.w & 0xffffffu);
    let tint_mix = f32((inst.wardrobe.w >> 24u) & 0x7fu) * (1.0 / 126.0);
    let collar = vec3f(0.86, 0.79, 0.66);
    let boot = leg * 0.55;
    var prop_col = mix(vec3f(0.56, 0.34, 0.12), vec3f(0.38, 0.22, 0.09), tint_mix);
    var emissive = 0.0;
    if prop_kind == 2u {
        prop_col = mix(vec3f(0.58, 0.45, 0.28), vec3f(0.42, 0.31, 0.18), tint_mix);
    } else if prop_kind == 3u {
        prop_col = mix(vec3f(0.32, 0.16, 0.07), vec3f(0.22, 0.12, 0.06), tint_mix);
    } else if prop_kind == 4u {
        prop_col = mix(vec3f(.05, .055, .075), vec3f(1.0, 0.80, 0.36), saturate(live.window_emissive.w));
        if part == 6u {
            emissive = 1.0;
        }
    }

    var color = garment;
    // A linen apron over the front of a skirt
    if torso_style == 1u && part == 1u && swatch == 0u && v.pos.y < 0.30 && v.normal.z > 0.75 { color = collar; }
    if swatch == 1u {
        color = skin;
        // Hair around the back of the head. Under a hat its colour is not known, a coif covers it.
        if part == 3u && v.normal.z < 0.25 && v.pos.y > 0.545 {
            color = select(vec3f(.10, .055, .03), hat, has_hat == 0u || hat_style == 2u);
        }
    } else if swatch == 2u {
        color = hat;
    } else if swatch == 3u {
        color = leg;
    } else if swatch == 4u {
        color = collar;
    } else if swatch == 5u {
        color = prop_col;
    } else if swatch == 6u {
        color = boot;
    } else if swatch == 7u {
        color = vec3f(0.10, 0.052, 0.026);
    }

    return FigureGeom(wp, wn, color, emissive, 1.0);
}

fn deform_cart(v: FigureVertIn, inst: CartInstIn) -> FigureGeom {
    let part = u32(v.joint.z + 0.5);
    let swatch = u32(v.joint.w + 0.5);
    let has_cargo = (inst.colors.x >> 24u) & 0x1u;

    if part == 2u && has_cargo == 0u {
        return FigureGeom(inst.origin_yaw.xyz, vec3f(0.0, 1.0, 0.0), vec3f(0.0), 0.0, 0.0);
    }

    var p = v.pos;
    var n = v.normal;
    let wheel_phase = inst.motion.y;
    let moving = clamp(inst.motion.z, 0.0, 1.0);

    if part == 1u {
        // Rolling spoked wheels around local axle (0, 0.15, 0.14)
        let angle = wheel_phase * 7.2;
        let ca = cos(angle);
        let sa = sin(angle);
        let pivot = vec3f(0.0, v.joint.x, v.joint.y);
        p = pivot + rot_x(p - pivot, ca, sa);
        n = rot_x(n, ca, sa);
    } else if part == 2u {
        // Cargo height variation
        let cargo_h = clamp(inst.motion.w, 0.55, 1.35);
        p.y = 0.22 + (p.y - 0.22) * cargo_h;
    } else if part == 3u {
        // Carrier pusher striding legs synced to detailed 8.2 cadence with grounded hip drop
        let step_a = sin(wheel_phase * 8.2) * 0.48 * moving;
        let angle = v.joint.y * step_a;
        let ca = cos(angle);
        let sa = sin(angle);
        let pivot = vec3f(0.0, v.joint.x, -0.44);
        p = pivot + rot_x(p - pivot, ca, sa);
        p.y -= 0.265 * (1.0 - cos(abs(step_a))) * 0.85;
        n = rot_x(n, ca, sa);
    } else if part == 4u {
        // Matching hip drop + tiny torso lift so pusher stays locked to legs and ground
        let step_a = sin(wheel_phase * 8.2) * 0.48 * moving;
        p.y += abs(cos(wheel_phase * 8.2)) * 0.007 * moving - 0.265 * (1.0 - cos(abs(step_a))) * 0.85;
    }

    let scale = inst.motion.x;
    p *= scale;
    // Apply independent world-space carrier ground offset (encoded in top byte of colors.y: 127 = 0.0, range [-0.25, +0.25])
    if part == 3u || part == 4u {
        let lift_u8 = f32((inst.colors.y >> 24u) & 0xffu);
        p.y += (lift_u8 / 254.0 - 0.5) * 0.5;
    }
    let cy = cos(inst.origin_yaw.w);
    let sy = sin(inst.origin_yaw.w);
    let wp = inst.origin_yaw.xyz + rot_y(p, cy, sy);
    let wn = safe_normalize(rot_y(n, cy, sy));

    let wood_light = vec3f(0.42, 0.25, 0.12);
    let wood_dark = vec3f(0.19, 0.10, 0.048);
    let wheel_col = vec3f(0.11, 0.06, 0.030);
    let cargo_main = srgb_u24_to_linear(inst.colors.x & 0xffffffu);
    let cargo_accent = srgb_u24_to_linear(inst.colors.y & 0xffffffu);
    let coat = srgb_u24_to_linear(inst.colors.z & 0xffffffu);
    let skin = srgb_u24_to_linear(inst.colors.w & 0xffffffu);
    let trousers = vec3f(0.11, 0.08, 0.055);
    let apron = vec3f(0.84, 0.79, 0.68);

    var color = wood_light;
    if swatch == 1u {
        color = wood_dark;
    } else if swatch == 2u {
        color = wheel_col;
    } else if swatch == 3u {
        color = cargo_main;
    } else if swatch == 4u {
        color = cargo_accent;
    } else if swatch == 5u {
        color = coat;
    } else if swatch == 6u {
        color = skin;
    } else if swatch == 7u {
        color = trousers;
    } else if swatch == 8u {
        color = apron;
    }

    return FigureGeom(wp, wn, color, 0.0, 1.0);
}

struct FigureOut {
    @builtin(position) position: vec4f,
    @location(0) world_pos: vec3f,
    @location(1) normal: vec3f,
    @location(2) color: vec3f,
    @location(3) emissive: f32,
};

@vertex fn vs_walker(v: FigureVertIn, inst: WalkerInstIn) -> FigureOut {
    let g = deform_walker(v, inst);
    if g.visible < 0.5 {
        return FigureOut(vec4f(2.0, 2.0, 2.0, 1.0), g.world_pos, g.normal, g.color, 0.0);
    }
    return FigureOut(to_clip(live.vp, g.world_pos), g.world_pos, g.normal, g.color, g.emissive);
}

@vertex fn vs_shadow_walker(v: FigureVertIn, inst: WalkerInstIn) -> @builtin(position) vec4f {
    let g = deform_walker(v, inst);
    if g.visible < 0.5 {
        return vec4f(2.0, 2.0, 2.0, 1.0);
    }
    return to_clip(live.light_vp, g.world_pos);
}

@vertex fn vs_cart(v: FigureVertIn, inst: CartInstIn) -> FigureOut {
    let g = deform_cart(v, inst);
    if g.visible < 0.5 {
        return FigureOut(vec4f(2.0, 2.0, 2.0, 1.0), g.world_pos, g.normal, g.color, 0.0);
    }
    return FigureOut(to_clip(live.vp, g.world_pos), g.world_pos, g.normal, g.color, g.emissive);
}

@vertex fn vs_shadow_cart(v: FigureVertIn, inst: CartInstIn) -> @builtin(position) vec4f {
    let g = deform_cart(v, inst);
    if g.visible < 0.5 {
        return vec4f(2.0, 2.0, 2.0, 1.0);
    }
    return to_clip(live.light_vp, g.world_pos);
}

@fragment fn fs_figure(i: FigureOut) -> @location(0) vec4f {
    let n = safe_normalize(i.normal);
    var shadow = 0.0;
    if dot(n, live.sun_dir.xyz) > 0.0 {
        shadow = sample_shadow(i.world_pos, n);
    }
    var lit = shade_surface(i.color, n, i.world_pos, 0.86, 0.0, shadow, 0.0);
    if i.emissive > 0.5 {
        lit += live.window_emissive.rgb * live.window_emissive.w * 1.15;
    }
    return solid(lit, i.world_pos);
}

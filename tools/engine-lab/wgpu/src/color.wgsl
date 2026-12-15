struct Frame {
    vp: mat4x4f,
    seconds: f32,
    night: f32,
    waterStart: f32,
    waterEnd: f32,
};
@group(0) @binding(0) var<uniform> frame: Frame;
struct Output { @builtin(position) position:vec4f, @location(0) color:vec3f };

fn project(pos:vec3f, color:vec3f) -> Output {
    let p = frame.vp * vec4f(pos, 1);
    let light = mix(vec3f(1), vec3f(.22, .31, .55), frame.night);
    return Output(vec4f(p.xy, .5*(p.z+p.w), p.w), color * light);
}

@vertex fn vs(@location(0) pos:vec3f, @location(1) color:vec3f,
              @builtin(instance_index) chunk:u32, @builtin(vertex_index) id:u32) -> Output {
    if chunk == 0 && f32(id) >= frame.waterStart && f32(id) < frame.waterEnd {
        let wave = sin(pos.x * 2.5 + pos.z + frame.seconds) * cos(pos.z + frame.seconds);
        return project(pos + vec3f(0, .025 * wave, 0), color * (.94 + .12 * wave));
    }
    return project(pos, color);
}

// Two boxes per item. The second is a head, contact shadow, trunk or sail.
@vertex fn actor(@location(0) item:vec4f, @builtin(vertex_index) i:u32) -> Output {
    let corners = array<u32, 36>(0,2,1,1,2,3, 4,5,6,6,5,7, 0,4,2,2,4,6,
                                  1,3,5,5,3,7, 2,6,3,3,6,7, 0,1,4,4,1,5);
    let c = corners[i%36u];
    let unit = vec3f(f32(c&1u),f32((c>>1u)&1u),f32((c>>2u)&1u)) - .5;
    let second = i>=36u;
    let cart = item.w == 1;
    var size = select(vec3f(.22,.55,.22),vec3f(.55,.45,.8),cart);
    var paint = select(vec3f(.9,.22,.07),vec3f(.27,.12,.04),cart);
    var center = item.xyz;
    if item.w >= 10 {
        let angle = -frame.seconds * .92 + select(0., 1.570796, second);
        let yaw = item.w - 20;
        let v = unit * vec3f(.18, 2.54, .075);
        let x = cos(angle)*v.x - sin(angle)*v.y;
        let y = sin(angle)*v.x + cos(angle)*v.y;
        let blade = vec3f(cos(yaw)*x+sin(yaw)*v.z, y, -sin(yaw)*x+cos(yaw)*v.z);
        return project(center+blade, vec3f(.96,.81,.56));
    } else if item.w == 2 {
        let variation = fract(sin(dot(item.xz, vec2f(3.1, 7.7))) * 426.3);
        size = vec3f(.16,.57,.16);
        paint = vec3f(.24,.13,.06);
        if !second {
            let width = select(.86,.06,unit.y>0);
            let height = (unit.y+.5) * (1.13 + .63 * variation);
            let wind = .026 * height * sin(frame.seconds+center.z);
            let green = mix(vec3f(.033,.18,.11),vec3f(.24,.46,.085), variation);
            let shade = array<f32,6>(.68,.94,.76,1.,1.,.55);
            return project(center + vec3f(unit.x*width+wind, height+.37, unit.z*width),
                           green * shade[i/6u]);
        }
    } else if item.w >= 6 {
        // A timber wagon, two axles and the straps over its canvas cover.
        // Keep the whole assembly inside its .55 by .8 traffic reservation.
        let shade = array<f32,6>(.68,.94,.76,1.,1.,.55);
        let side = select(-1.,1.,second);
        var offset = vec3f(0.);
        if item.w < 8 {
            size = select(vec3f(.42,.21,.8),vec3f(.38,.17,.68),second);
            offset.y = select(.105,.315,second);
            paint = select(vec3f(.29,.11,.035),vec3f(.9,.67,.34),second);
        } else if fract(item.w) == .5 {
            size = vec3f(.39,.18,.04);
            offset = vec3f(0.,.315,.22*side);
            paint = vec3f(.36,.17,.065);
        } else {
            size = vec3f(.065,.25,.25);
            offset = vec3f(.241*side,0.,select(-.23,.23,fract(item.w)>.0));
            paint = vec3f(.078,.04,.018);
        }
        let v = offset + (unit + vec3f(0,.5,0))*size;
        let horizontal = floor(item.w)==6 || floor(item.w)==8;
        return project(center + select(v,vec3f(v.z,v.y,-v.x),horizontal),paint*shade[(i%36u)/6u]);
    } else if item.w >= 5 {
        // Keep the same coat as a resident crosses intersections and turns.
        let id = u32(fract(item.w) * 256.);
        let coats = array<vec3f, 6>(vec3f(.02,.18,.23),vec3f(.61,.14,.08),
            vec3f(.16,.33,.18),vec3f(.91,.55,.13),vec3f(.19,.13,.28),vec3f(.08,.27,.54));
        let height = .27 + .017 * f32(id % 7u);
        let shade = array<f32,6>(.68,.94,.76,1.,1.,.55);
        let hair = mix(vec3f(.09,.04,.02),vec3f(.65,.39,.11),f32(id%5u)*.25);
        size = select(vec3f(.14,height,.13),vec3f(.112),second);
        paint = select(coats[id%6u],mix(vec3f(.71,.39,.21),hair,unit.y+.5),second);
        paint *= shade[(i%36u)/6u];
        if second { center.y += height; }
    } else if item.w >= 3 {
        size = vec3f(.92, .04, .92);
        paint = select(vec3f(.11,.87,.27),vec3f(.97,.11,.08),item.w == 4);
        if second { size = vec3f(0); }
    } else if second {
        center.x += .07;
        size = vec3f(size.x*1.35,.012,size.z*1.1);
        paint = vec3f(.08,.06,.04);
    }
    return project(center + (unit + vec3f(0,.5,0)) * size, paint);
}

@fragment fn fs(i:Output) -> @location(0) vec4f {
    let rgb=select(1.055*pow(i.color,vec3f(1.0/2.4))-0.055,12.92*i.color,i.color<=vec3f(0.0031308));
    return vec4f(rgb,1);
}

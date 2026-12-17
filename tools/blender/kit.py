"""Shared Hanseatic architectural geometry kit for Hafenkrone Blender models.

All functions work in game-local Y-up coordinates (1 tile = 1.0, +Z = front/south,
+Y = up, +X = right/east) and convert cleanly to Blender Z-up on mesh creation.
Every part is assigned a paint name matching PaintedMaterialBank in threeTextures.ts.
"""
from math import atan2, cos, hypot, pi, sin
import bmesh
import bpy
from mathutils import Vector

# Material name shortcuts matching PaintedMaterialBank keys
OAK = "woodDark"
PLANK = "woodPlank"
LOG = "timberLog"
LIME = "plasterPlain"
FACHWERK = "plasterFachwerk"
STONE = "stoneMasonry"
SLATE = "stoneDark"
COBBLE = "cobble"
RED = "roofTerracotta"
CRIMSON = "roofCrimson"
SHINGLE = "roofShingle"
ROOF_SLATE = "roofSlate"
COPPER = "copperPatina"
BRASS = "gold"
GLASS = "windowGlow"
CREAM = "pennantCream"
BLUE = "pennantBlue"
PENNANT_RED = "pennantRed"
OCHRE = "pennantOchre"
STRIPE_RED = "stripeRed"
STRIPE_OCHRE = "stripeOchre"
STRIPE_BLUE = "stripeBlue"
ROPE = "ropeHemp"
WOOL = "woolWhite"
FOLIAGE_OAK = "foliageOak"
FOLIAGE_SUN = "foliageOakSun"
FOLIAGE_PINE = "foliagePineLight"
BARK = "bark"


def _rot_y(pt, cx, cz, yaw):
    if abs(yaw) < 1e-7:
        return pt
    x, y, z = pt
    dx, dz = x - cx, z - cz
    c, s = cos(yaw), sin(yaw)
    return (cx + dx * c + dz * s, y, cz - dx * s + dz * c)


def part(name, paint, vertices, faces):
    """Create a Blender mesh from game-local Y-up (x, y, z) vertices."""
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([(x, -z, y) for x, y, z in vertices], [], faces)
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.to_mesh(mesh)
    bm.free()
    mat = bpy.data.materials.get(paint) or bpy.data.materials.new(paint)
    mesh.materials.append(mat)
    bpy.context.collection.objects.link(bpy.data.objects.new(name, mesh))


def loft(name, paint, rings, cap_start=True, cap_end=True):
    """Loft a closed tube through rings of equal vertex count."""
    n = len(rings[0])
    faces = []
    if cap_start:
        faces.append(list(range(n)))
    if cap_end:
        faces.append(list(range(n * (len(rings) - 1), n * len(rings))))
    for j in range(len(rings) - 1):
        for i in range(n):
            a, b = j * n + i, j * n + (i + 1) % n
            faces.append([a, b, b + n, a + n])
    part(name, paint, [v for ring in rings for v in ring], faces)


def box(name, paint, x, y, z, width, height, depth, yaw=0.0):
    """Axis-aligned or Y-rotated rectangular prism centered at (x, y, z)."""
    hw, hh, hd = width / 2, height / 2, depth / 2
    rings = [
        [_rot_y((x + a * hw, y + h, z + b * hd), x, z, yaw)
         for a, b in [(-1, -1), (1, -1), (1, 1), (-1, 1)]]
        for h in (-hh, hh)
    ]
    loft(name, paint, rings)


def prism(name, paint, x, y, z, w_bot, d_bot, w_top, d_top, height, yaw=0.0):
    """Tapered rectangular frustum centered at (x, y, z) spanning [y - h/2, y + h/2]."""
    hh = height / 2
    rings = [
        [_rot_y((x + a * w_bot / 2, y - hh, z + b * d_bot / 2), x, z, yaw)
         for a, b in [(-1, -1), (1, -1), (1, 1), (-1, 1)]],
        [_rot_y((x + a * w_top / 2, y + hh, z + b * d_top / 2), x, z, yaw)
         for a, b in [(-1, -1), (1, -1), (1, 1), (-1, 1)]],
    ]
    loft(name, paint, rings)


def beam(name, paint, a, b, thickness, sides=4):
    """Arbitrary-axis structural timber or iron bar from point a to point b."""
    va, vb = Vector(a), Vector(b)
    axis = vb - va
    if axis.length < 1e-6:
        return
    axis.normalize()
    ref = Vector((0, 0, 1)) if abs(axis.z) < 0.95 else Vector((1, 0, 0))
    u = axis.cross(ref).normalized()
    v = axis.cross(u)
    r = thickness / (2 * cos(pi / sides))
    angles = [(i + 0.5) * 2 * pi / sides for i in range(sides)]
    rings = [
        [tuple(p + (u * cos(t) + v * sin(t)) * r) for t in angles]
        for p in (va, vb)
    ]
    loft(name, paint, rings)


def lathe(name, paint, x, z, profile, n=8, phase=0.5, scale_x=1.0, scale_z=1.0):
    """Surface of revolution around vertical axis (x, *, z). profile = [(y, r), ...]."""
    angles = [(i + phase) * 2 * pi / n for i in range(n)]
    rings = [
        [(x + r * cos(a) * scale_x, y, z + r * sin(a) * scale_z) for a in angles]
        for y, r in profile
    ]
    loft(name, paint, rings)


def relief_z(name, paint, outline, z0, z1, cx=0.0, cz=0.0, yaw=0.0):
    """Extrude a 2D (x, y) polygon along Z from z0 to z1, optionally rotated around (cx, cz)."""
    rings = [
        [_rot_y((px, py, d), cx, cz, yaw) for px, py in outline]
        for d in (z0, z1)
    ]
    loft(name, paint, rings)


def bell_gable_roof(
    name,
    roof_paint,
    gable_paint,
    trim_paint,
    x,
    y_eave,
    z,
    span_x,
    span_z,
    height,
    eave_out=0.14,
    gable_out=0.12,
    ridge_paint=None,
    yaw=0.0,
    rafters=True,
    bell=0.16,
):
    """Swept bell-cast gable roof with ridge running along X (rotated by yaw)."""
    hz = span_z / 2 + eave_out
    hx = span_x / 2 + gable_out
    t = 0.048  # roof slab thickness

    # 5-point graceful bell-cast cross-section in (dz, dy)
    pts = []
    for k in range(-2, 3):
        u = k / 2.0
        au = abs(u)
        dz = u * hz
        # Bell-cast curve: steeper near ridge, gentle flare at eave
        dy = height * ((1.0 - au) ** (1.0 + bell))
        pts.append((dz, dy))

    outer = [(dz, y_eave + dy) for dz, dy in pts]
    inner = [(dz, y_eave + dy - t) for dz, dy in reversed(pts)]
    profile = outer + inner

    rings = [
        [_rot_y((x + dx, py, z + dz), x, z, yaw) for dz, py in profile]
        for dx in (-hx, hx)
    ]
    loft(f"{name}-roof", roof_paint, rings)

    # Rolled ridge tiles
    r_paint = ridge_paint or trim_paint
    beam(
        f"{name}-ridge",
        r_paint,
        _rot_y((x - hx - 0.025, y_eave + height + 0.015, z), x, z, yaw),
        _rot_y((x + hx + 0.025, y_eave + height + 0.015, z), x, z, yaw),
        0.075,
        8,
    )

    # Eave fascia beams (shortened slightly at gable ends so end caps never coplanar-overlap roof edges)
    for s in (-1, 1):
        beam(
            f"{name}-eave",
            trim_paint,
            _rot_y((x - hx + 0.025, y_eave - 0.025, z + s * (hz - 0.005)), x, z, yaw),
            _rot_y((x + hx - 0.025, y_eave - 0.025, z + s * (hz - 0.005)), x, z, yaw),
            0.048,
        )

    # Solid gable end walls + timber verge boards
    g_hz = span_z / 2
    g_hx = span_x / 2
    for s in (-1, 1):
        if gable_paint:
            g_prof = [
                (z - g_hz, y_eave - 0.01),
                (z + g_hz, y_eave - 0.01),
                (z + g_hz * 0.45, y_eave + height * 0.56),
                (z, y_eave + height - 0.02),
                (z - g_hz * 0.45, y_eave + height * 0.56),
            ]
            d0 = x + s * (g_hx - 0.04)
            d1 = x + s * (g_hx + 0.006)
            g_rings = [
                [_rot_y((d, py, pz), x, z, yaw) for pz, py in g_prof]
                for d in (d0, d1)
            ]
            loft(f"{name}-gable", gable_paint, g_rings)

        # Raking bargeboards (cleanly proud of roof edge to avoid oblique Z-fighting)
        vx = x + s * (hx + 0.012)
        for k in (-1, 1):
            beam(
                f"{name}-verge",
                trim_paint,
                _rot_y((vx, y_eave - 0.01, z + k * hz), x, z, yaw),
                _rot_y((vx, y_eave + height + 0.01, z), x, z, yaw),
                0.052,
            )

    if rafters:
        steps = max(3, int(round(span_x / 0.42)))
        for i in range(steps + 1):
            rx = x - span_x / 2 + (i / steps) * span_x
            for s in (-1, 1):
                beam(
                    f"{name}-rafter",
                    trim_paint,
                    _rot_y((rx, y_eave - 0.03, z + s * (span_z / 2 - 0.02)), x, z, yaw),
                    _rot_y((rx, y_eave - 0.035, z + s * (hz - 0.02)), x, z, yaw),
                    0.036,
                )


def bell_hip_roof(
    name,
    roof_paint,
    trim_paint,
    x,
    y_eave,
    z,
    span_x,
    span_z,
    height,
    ridge_x=None,
    eave_out=0.14,
    ridge_paint=None,
    yaw=0.0,
):
    """Bell-cast hipped roof with graceful flared eaves and rolled ridge."""
    w0 = span_x + eave_out * 2
    d0 = span_z + eave_out * 2
    rx = ridge_x if ridge_x is not None else max(0.08, span_x - span_z * 0.65)

    # 4 vertical tiers creating subtle concave bell-cast slope
    tiers = [
        (0.0, w0, d0),
        (0.22, w0 * 0.80 + rx * 0.20, d0 * 0.74),
        (0.62, w0 * 0.36 + rx * 0.64, d0 * 0.34),
        (1.0, rx, 0.045),
    ]
    rings = [
        [_rot_y((x + a * tw / 2, y_eave + frac * height, z + b * td / 2), x, z, yaw)
         for a, b in [(-1, -1), (1, -1), (1, 1), (-1, 1)]]
        for frac, tw, td in tiers
    ]
    loft(f"{name}-hip", roof_paint, rings)

    # Eave soffit collar
    box(f"{name}-soffit", trim_paint, x, y_eave - 0.02, z, w0 - 0.02, 0.045, d0 - 0.02, yaw=yaw)

    # Rolled ridge beam
    r_paint = ridge_paint or trim_paint
    beam(
        f"{name}-ridge",
        r_paint,
        _rot_y((x - rx / 2 - 0.02, y_eave + height + 0.015, z), x, z, yaw),
        _rot_y((x + rx / 2 + 0.02, y_eave + height + 0.015, z), x, z, yaw),
        0.072,
        8,
    )


def archway_portal(
    name,
    frame_paint,
    door_paint,
    x,
    y_base,
    z,
    w,
    h,
    depth=0.09,
    yaw=0.0,
    keystone_paint=LIME,
    hinges=True,
    door_recess=True,
):
    """Semicircular voussoir stone/timber archway with recessed plank door and iron hinges."""
    hw = w / 2
    arch_r = hw * 0.82
    spring_y = y_base + h - arch_r

    # Recessed oak door leaf
    if door_recess and door_paint:
        door_poly = [(x - arch_r, y_base), (x + arch_r, y_base)]
        for i in range(9):
            ang = i * pi / 8
            door_poly.append((x + arch_r * cos(ang), spring_y + arch_r * sin(ang)))
        door_front = z + depth * 0.35
        relief_z(f"{name}-door", door_paint, door_poly, z - 0.01, door_front, cx=x, cz=z, yaw=yaw)
        # Center vertical meeting stile cleanly proud of the oak leaf
        box(
            f"{name}-stile",
            OAK,
            *_rot_y((x, y_base + (h - 0.05) / 2, door_front + 0.014), x, z, yaw),
            0.028,
            h - 0.08,
            0.022,
            yaw=yaw,
        )
        if hinges:
            # Split left/right iron strap hinges cleanly flanking the stile (no coplanar overlap)
            strap_w = max(0.05, arch_r * 0.72)
            for hy in (y_base + h * 0.28, y_base + h * 0.62):
                for s in (-1, 1):
                    box(
                        f"{name}-hinge",
                        SLATE,
                        *_rot_y((x + s * (0.018 + strap_w * 0.5), hy, door_front + 0.011), x, z, yaw),
                        strap_w,
                        0.026,
                        0.016,
                        yaw=yaw,
                    )

    # Vertical stone jambs
    jamb_w = max(0.05, (w - arch_r * 2) * 0.85)
    jamb_h = max(0.05, spring_y - y_base)
    for s in (-1, 1):
        box(
            f"{name}-jamb",
            frame_paint,
            *_rot_y((x + s * (arch_r + jamb_w * 0.48), y_base + jamb_h / 2, z + depth * 0.45), x, z, yaw),
            jamb_w,
            jamb_h,
            depth,
            yaw=yaw,
        )

    # 7 radial voussoir arch stones with contrast keystone
    inner_r = arch_r - 0.005
    outer_r = arch_r + jamb_w * 1.05
    n_seg = 7
    for i in range(n_seg):
        a = i * pi / n_seg + 0.012
        b = (i + 1) * pi / n_seg - 0.012
        seg_paint = keystone_paint if (i == n_seg // 2 and keystone_paint) else frame_paint
        extra = 0.022 if i == n_seg // 2 else 0.0
        poly = [
            (x + cos(a) * inner_r, spring_y + sin(a) * inner_r),
            (x + cos(a) * (outer_r + extra), spring_y + sin(a) * (outer_r + extra)),
            (x + cos(b) * (outer_r + extra), spring_y + sin(b) * (outer_r + extra)),
            (x + cos(b) * inner_r, spring_y + sin(b) * inner_r),
        ]
        relief_z(f"{name}-voussoir", seg_paint, poly, z, z + depth + (0.015 if i == n_seg // 2 else 0), cx=x, cz=z, yaw=yaw)


def open_archway(name, paint, x, y_base, z, w, h, depth=0.16, pier_w=0.14, yaw=0.0, keystone_paint=None):
    """True open Romanesque/Hanseatic archway (for cloisters and open belfries)."""
    hw = w / 2
    arch_r = max(0.08, hw - pier_w)
    spring_y = y_base + h - arch_r - 0.06
    pier_h = max(0.05, spring_y - y_base)

    # Flanking piers with moulded capitals and bases
    for s in (-1, 1):
        px = x + s * (hw - pier_w / 2)
        box(f"{name}-pier", paint, *_rot_y((px, y_base + pier_h / 2, z), x, z, yaw), pier_w, pier_h, depth, yaw=yaw)
        box(f"{name}-cap", SLATE, *_rot_y((px, spring_y - 0.015, z), x, z, yaw), pier_w + 0.035, 0.04, depth + 0.035, yaw=yaw)
        box(f"{name}-base", SLATE, *_rot_y((px, y_base + 0.025, z), x, z, yaw), pier_w + 0.03, 0.05, depth + 0.03, yaw=yaw)

    # Spandrel arch blocks forming a clean semicircular vault
    top_y = y_base + h
    n_seg = 6
    for i in range(n_seg):
        a = i * pi / n_seg
        b = (i + 1) * pi / n_seg
        ax = x + cos(a) * arch_r
        ay = spring_y + sin(a) * arch_r
        bx = x + cos(b) * arch_r
        by = spring_y + sin(b) * arch_r
        # Outer edge meets top cornice cleanly
        ox_a = x + (hw if i == 0 else max(-hw, min(hw, cos(a) * (arch_r + pier_w * 1.15))))
        ox_b = x + (-hw if i == n_seg - 1 else max(-hw, min(hw, cos(b) * (arch_r + pier_w * 1.15))))
        oy_a = spring_y if i == 0 else top_y
        oy_b = spring_y if i == n_seg - 1 else top_y
        if i == 0:
            poly = [(ax, ay), (ox_a, spring_y), (ox_a, top_y), (ox_b, top_y), (bx, by)]
        elif i == n_seg - 1:
            poly = [(ax, ay), (ox_a, top_y), (ox_b, top_y), (ox_b, spring_y), (bx, by)]
        else:
            poly = [(ax, ay), (ox_a, oy_a), (ox_b, oy_b), (bx, by)]
        seg_paint = keystone_paint if (keystone_paint and i in (2, 3)) else paint
        relief_z(f"{name}-arch", seg_paint, poly, z - depth / 2, z + depth / 2, cx=x, cz=z, yaw=yaw)


def window_bay(
    name,
    frame_paint,
    glass_paint,
    x,
    y,
    z,
    w,
    h,
    yaw=0.0,
    shutter_paint=None,
    sill_paint=None,
    depth=0.055,
    arched=False,
    mullions=True,
    flower_bloom=None,
):
    """Deep recessed mullioned casement window with sill, lintel, optional shutters & flowerbox.
    Each layer is separated along local +Z so panes never Z-fight, and glass stays razor-thin (0.004)
    so oblique views never show glowing glass side edges."""
    frame_t = 0.032
    frame_d = max(0.022, depth * 0.46)
    frame_front = z + frame_d
    # Outer surround backing
    box(f"{name}-frame", frame_paint, *_rot_y((x, y, z + frame_d * 0.5), x, z, yaw), w + frame_t * 1.6, h + frame_t * 1.6, frame_d, yaw=yaw)
    # Razor-thin glowing glass pane cleanly separated in front of backing frame (zero Z-fighting, zero thick side streaks)
    glass_d = 0.004
    glass_z = frame_front + 0.009
    glass_front = glass_z + glass_d * 0.5
    box(f"{name}-glass", glass_paint, *_rot_y((x, y, glass_z), x, z, yaw), w, h, glass_d, yaw=yaw)

    if arched:
        # Stone arched hood molding above window
        r = w * 0.56
        ay = y + h / 2 - 0.02
        for i in range(5):
            a = i * pi / 5
            b = (i + 1) * pi / 5
            poly = [
                (x + cos(a) * (r - 0.025), ay + sin(a) * (r - 0.025)),
                (x + cos(a) * (r + 0.035), ay + sin(a) * (r + 0.035)),
                (x + cos(b) * (r + 0.035), ay + sin(b) * (r + 0.035)),
                (x + cos(b) * (r - 0.025), ay + sin(b) * (r - 0.025)),
            ]
            relief_z(f"{name}-hood", frame_paint, poly, z, glass_front + 0.026, cx=x, cz=z, yaw=yaw)

    # Sill and lintel
    sp = sill_paint or frame_paint
    box(f"{name}-sill", sp, *_rot_y((x, y - h / 2 - 0.024, z + (glass_front - z) * 0.55 + 0.022), x, z, yaw), w + 0.09, 0.038, (glass_front - z) + 0.044, yaw=yaw)
    if not arched and mullions:
        box(f"{name}-lintel", sp, *_rot_y((x, y + h / 2 + 0.024, z + (glass_front - z) * 0.55 + 0.012), x, z, yaw), w + 0.08, 0.036, (glass_front - z) + 0.026, yaw=yaw)

    if mullions:
        mull_z = glass_front + 0.010
        box(f"{name}-mull", frame_paint, *_rot_y((x, y, mull_z), x, z, yaw), 0.022, h + 0.01, 0.018, yaw=yaw)
        box(f"{name}-trans", frame_paint, *_rot_y((x, y + h * 0.08, mull_z + 0.002), x, z, yaw), w + 0.01, 0.022, 0.018, yaw=yaw)

    if shutter_paint:
        sw = max(0.075, w * 0.38)
        for s in (-1, 1):
            sx = x + s * (w / 2 + frame_t * 0.85 + sw / 2 + 0.008)
            box(f"{name}-shut", shutter_paint, *_rot_y((sx, y, z + 0.024), x, z, yaw), sw, h + 0.02, 0.026, yaw=yaw)

    if flower_bloom:
        fy = y - h / 2 - 0.068
        fz = z + depth + 0.032
        box(f"{name}-fbox", OAK, *_rot_y((x, fy, fz), x, z, yaw), w + 0.07, 0.062, 0.068, yaw=yaw)
        box(f"{name}-fleaf", FOLIAGE_OAK, *_rot_y((x, fy + 0.044, fz), x, z, yaw), w + 0.04, 0.045, 0.06, yaw=yaw)
        for fx in (-w * 0.3, 0.0, w * 0.3):
            box(f"{name}-fblm", flower_bloom, *_rot_y((x + fx, fy + 0.072, fz + 0.006), x, z, yaw), 0.046, 0.038, 0.046, yaw=yaw)


def dormer(name, wall_paint, roof_paint, trim_paint, glass_paint, x, y, z, w, h, d, yaw=0.0):
    """Projecting roof dormer with gable cheeks, mullioned window and pitched hood."""
    box(f"{name}-body", wall_paint, x, y + h / 2, z, w, h, d, yaw=yaw)
    for s in (-1, 1):
        box(
            f"{name}-post",
            trim_paint,
            *_rot_y((x + s * (w / 2 + 0.006), y + h / 2, z + d / 2 - 0.01), x, z, yaw),
            0.032,
            h + 0.02,
            0.034,
            yaw=yaw,
        )
    window_bay(
        f"{name}-win",
        trim_paint,
        glass_paint,
        *_rot_y((x, y + h * 0.52, z + d / 2), x, z, yaw),
        w * 0.54,
        h * 0.58,
        yaw=yaw,
        depth=0.03,
    )
    # Pitched dormer hood projecting forward along +Z
    bell_gable_roof(
        f"{name}-hood",
        roof_paint,
        wall_paint,
        trim_paint,
        x,
        y + h,
        z + 0.04,
        d + 0.14,
        w + 0.04,
        h * 0.68,
        eave_out=0.06,
        gable_out=0.06,
        yaw=yaw + pi / 2,
        rafters=False,
    )


def chimney(name, stone_paint, cap_paint, pot_paint, x, y_base, z, h, pots=1):
    """Stepped Hanseatic brick/stone chimney stack with moulded crown and terracotta pots."""
    w = 0.22 if pots == 1 else 0.28
    d = 0.22
    box(f"{name}-base", stone_paint, x, y_base + h * 0.22, z, w + 0.06, h * 0.44, d + 0.06)
    box(f"{name}-shaft", stone_paint, x, y_base + h * 0.68, z, w, h * 0.58, d)
    box(f"{name}-lip", cap_paint, x, y_base + h - 0.015, z, w + 0.075, 0.055, d + 0.075)
    offsets = [0.0] if pots == 1 else [-0.068, 0.068]
    for ox in offsets:
        lathe(
            f"{name}-pot",
            pot_paint,
            x + ox,
            z,
            [
                (y_base + h + 0.01, 0.042),
                (y_base + h + 0.095, 0.034),
                (y_base + h + 0.13, 0.045),
            ],
            n=6,
        )


def onion_spire(name, paint, x, y_base, z, radius, height, n=12, orb_paint=BRASS):
    """Graceful Hanseatic patinated copper baroque onion dome & needle spire."""
    profile = [
        (y_base, radius * 1.02),
        (y_base + height * 0.06, radius * 1.06),
        (y_base + height * 0.15, radius * 0.72),
        (y_base + height * 0.28, radius * 0.92),
        (y_base + height * 0.42, radius * 0.76),
        (y_base + height * 0.55, radius * 0.42),
        (y_base + height * 0.72, radius * 0.18),
        (y_base + height * 0.90, radius * 0.06),
        (y_base + height, radius * 0.018),
    ]
    lathe(name, paint, x, z, profile, n=n)
    if orb_paint:
        r_orb = max(0.032, radius * 0.16)
        lathe(
            f"{name}-orb",
            orb_paint,
            x,
            z,
            [
                (y_base + height - 0.01, r_orb * 0.35),
                (y_base + height + r_orb * 0.8, r_orb),
                (y_base + height + r_orb * 1.7, r_orb * 0.3),
                (y_base + height + r_orb * 3.1, 0.008),
            ],
            n=8,
        )


def barrel(name, wood_paint, hoop_paint, x, y_base, z, r=0.105, h=0.28):
    """Bulging staved wooden cask with twin dark iron hoops."""
    lathe(
        f"{name}-stave",
        wood_paint,
        x,
        z,
        [
            (y_base, r * 0.84),
            (y_base + h * 0.25, r * 1.04),
            (y_base + h * 0.5, r * 1.12),
            (y_base + h * 0.75, r * 1.04),
            (y_base + h, r * 0.84),
        ],
        n=10,
    )
    for frac in (0.22, 0.78):
        lathe(
            f"{name}-hoop",
            hoop_paint,
            x,
            z,
            [
                (y_base + h * (frac - 0.045), r * 1.08),
                (y_base + h * (frac + 0.045), r * 1.08),
            ],
            n=10,
        )


def sack(name, paint, tie_paint, x, y_base, z, r=0.12, h=0.28, yaw=0.0):
    """Sculpted pinched-neck flour/grain sack tied with hemp cord."""
    lathe(
        f"{name}-body",
        paint,
        x,
        z,
        [
            (y_base, r * 0.86),
            (y_base + h * 0.25, r * 1.08),
            (y_base + h * 0.56, r * 0.95),
            (y_base + h * 0.76, r * 0.42),
            (y_base + h * 0.84, r * 0.32),
            (y_base + h * 0.96, r * 0.52),
            (y_base + h, r * 0.14),
        ],
        n=9,
        scale_x=1.08,
        scale_z=0.9,
    )
    lathe(
        f"{name}-tie",
        tie_paint,
        x,
        z,
        [
            (y_base + h * 0.78, r * 0.44),
            (y_base + h * 0.85, r * 0.44),
        ],
        n=8,
    )


def crate(name, plank_paint, frame_paint, x, y_base, z, size=0.22, yaw=0.0):
    """Braced wooden shipping crate with corner cleats and diagonal strut."""
    box(f"{name}-core", plank_paint, x, y_base + size / 2, z, size * 0.92, size * 0.92, size * 0.92, yaw=yaw)
    h = size / 2
    t = size * 0.11
    for sy in (-1, 1):
        box(f"{name}-rim", frame_paint, x, y_base + h + sy * (h - t / 2), z, size, t, size, yaw=yaw)
    for sx in (-1, 1):
        for sz in (-1, 1):
            box(
                f"{name}-post",
                frame_paint,
                *_rot_y((x + sx * (h - t / 2), y_base + h, z + sz * (h - t / 2)), x, z, yaw),
                t,
                size,
                t,
                yaw=yaw,
            )


def stepped_gable(name, wall_paint, coping_paint, glass_paint, trim_paint, x, y_base, z, half_w, height, depth=0.14, yaw=0.0, attic_windows=True):
    """Authentic Hanseatic stepped brick/plaster show gable with stone coping & attic lights."""
    steps = [
        (1.0, 0.0),
        (1.0, 0.25),
        (0.76, 0.25),
        (0.76, 0.50),
        (0.50, 0.50),
        (0.50, 0.76),
        (0.24, 0.76),
        (0.24, 1.0),
    ]
    right = [(x + sx * half_w, y_base + sy * height) for sx, sy in steps]
    left = [(x - sx * half_w, y_base + sy * height) for sx, sy in reversed(steps)]
    outline = right + left
    relief_z(f"{name}-wall", wall_paint, outline, z - depth / 2, z + depth / 2, cx=x, cz=z, yaw=yaw)

    # Horizontal coping stones on each tread + crown cap
    treads = [
        (-half_w, -half_w * 0.76, y_base + height * 0.25),
        (half_w * 0.76, half_w, y_base + height * 0.25),
        (-half_w * 0.76, -half_w * 0.50, y_base + height * 0.50),
        (half_w * 0.50, half_w * 0.76, y_base + height * 0.50),
        (-half_w * 0.50, -half_w * 0.24, y_base + height * 0.76),
        (half_w * 0.24, half_w * 0.50, y_base + height * 0.76),
        (-half_w * 0.24, half_w * 0.24, y_base + height),
    ]
    for ax, bx, ty in treads:
        box(
            f"{name}-cope",
            coping_paint,
            *_rot_y(((ax + bx) / 2, ty + 0.022, z), x, z, yaw),
            abs(bx - ax) + 0.05,
            0.048,
            depth + 0.065,
            yaw=yaw,
        )

    # Recessed attic windows
    w_win = min(0.2, half_w * 0.34)
    if attic_windows:
        spots = [(-0.34 * half_w, height * 0.26), (0.34 * half_w, height * 0.26), (0.0, height * 0.62)] if half_w > 0.55 else [(0.0, height * 0.42)]
    else:
        spots = [(0.0, height * 0.45)]
    for wx, wy in spots:
        window_bay(
            f"{name}-win",
            trim_paint,
            glass_paint,
            *_rot_y((x + wx, y_base + wy, z + depth / 2), x, z, yaw),
            w_win,
            w_win * 1.25,
            yaw=yaw,
            depth=0.032,
            mullions=attic_windows,
        )


def lantern_post(name, x, y_base, z, h=1.02, arm_yaw=0.0):
    """Turned timber lantern post with wrought bracket, glowing glass & copper cap."""
    lathe(
        f"{name}-pole",
        OAK,
        x,
        z,
        [(y_base, 0.042), (y_base + 0.12, 0.032), (y_base + h, 0.024)],
        n=6,
    )
    lathe(
        f"{name}-glass",
        GLASS,
        x,
        z,
        [(y_base + h, 0.042), (y_base + h + 0.12, 0.056)],
        n=6,
    )
    lathe(
        f"{name}-cap",
        COPPER,
        x,
        z,
        [(y_base + h + 0.12, 0.075), (y_base + h + 0.19, 0.012)],
        n=6,
    )

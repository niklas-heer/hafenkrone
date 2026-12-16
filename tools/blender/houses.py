"""Twelve sculpted Hanseatic house silhouettes (3 tiers x 4 forms) with raytraced AO.

Each form stays strictly inside [-1.10, +1.10] on X/Z, keeps clear height tiers:
  Tier 1 (Pioneer Cottage, roofShingle):    peak ~1.68..1.80
  Tier 2 (Settler Timberhouse, roofTerracotta): peak ~2.22..2.36
  Tier 3 (Patrician Townhouse, roofCrimson):    peak ~2.78..3.04

Window shutters use CREAM (`pennantCream`) so threeHouseLooks.tint() paints all
shutters with `look.shutter` while keeping `house-door` leaf painted with `look.door`
in threeModels.ts. Plaster walls use FACHWERK (`plasterFachwerk`) / LIME (`plasterPlain`)
so `look.wall` tints every neighbor cleanly.
"""
from math import cos, pi, sin
from kit import (
    BARK,
    BRASS,
    COPPER,
    CREAM,
    CRIMSON,
    FACHWERK,
    GLASS,
    LIME,
    LOG,
    OAK,
    PLANK,
    RED,
    ROPE,
    SHINGLE,
    SLATE,
    STONE,
    beam,
    bell_gable_roof,
    bell_hip_roof,
    box,
    chimney,
    dormer,
    lathe,
    relief_z,
    stepped_gable,
    window_bay,
)


def _timber_frame(prefix, x, y_base, z, w, h, d, bays_x=2, jetty_corbels=False):
    """Projecting dark oak corner posts, sill/top plates, diagonal knee braces and optional corbels."""
    hw, hd = w / 2, d / 2
    t = 0.052
    # Sill & wall plate beams
    box(f"{prefix}-sill", OAK, x, y_base + t * 0.45, z, w + 0.03, t, d + 0.03)
    box(f"{prefix}-plate", OAK, x, y_base + h - t * 0.45, z, w + 0.035, t, d + 0.035)
    # Corner & intermediate vertical posts
    for sx in (-1, 1):
        for sz in (-1, 1):
            box(f"{prefix}-cp", OAK, x + sx * (hw + 0.004), y_base + h / 2, z + sz * (hd + 0.004), t, h, t)
    if bays_x >= 2:
        for sz in (-1, 1):
            box(f"{prefix}-mp", OAK, x, y_base + h / 2, z + sz * (hd + 0.004), t * 0.85, h, t * 0.85)
    for sx in (-1, 1):
        box(f"{prefix}-sp", OAK, x + sx * (hw + 0.004), y_base + h / 2, z, t * 0.85, h, t * 0.85)

    # Characteristic Hanseatic diagonal corner knee braces on front & sides
    br_y0 = y_base + h * 0.56
    br_y1 = y_base + h - t * 0.6
    for sx in (-1, 1):
        beam(f"{prefix}-brf", OAK, (x + sx * hw, br_y0, z + hd + 0.012), (x + sx * (hw - 0.22), br_y1, z + hd + 0.012), 0.038)
        beam(f"{prefix}-brb", OAK, (x + sx * hw, br_y0, z - hd - 0.012), (x + sx * (hw - 0.22), br_y1, z - hd - 0.012), 0.038)

    if jetty_corbels:
        # Carved oak brackets under front cantilevered upper storey
        n_c = 4
        for i in range(n_c):
            cx = x - hw + 0.14 + i * ((w - 0.28) / (n_c - 1))
            beam(
                f"{prefix}-corb",
                OAK,
                (cx, y_base - 0.13, z + (hd - 0.09)),
                (cx, y_base + 0.01, z + (hd + 0.01)),
                0.052,
            )


def _quoins(prefix, x, y_base, z, w, h, d, count=2):
    hw, hd = w / 2, d / 2
    step = h / (count + 0.4)
    for sx in (-1, 1):
        for i in range(count):
            qy = y_base + step * (0.45 + i)
            box(f"{prefix}-q", SLATE, x + sx * (hw - 0.01), qy, z + (hd - 0.01), 0.085, step * 0.55, 0.085)


def _curved_show_gable(name, wall_paint, coping_paint, glass_paint, trim_paint, x, y_base, z, half_w, height, depth=0.13):
    """Curved Flemish bell-gable facing +Z with smooth stone coping rim and attic light."""
    pts = [
        (1.0, 0.0),
        (1.0, 0.20),
        (0.86, 0.28),
        (0.74, 0.44),
        (0.66, 0.62),
        (0.50, 0.64),
        (0.42, 0.78),
        (0.28, 0.92),
        (0.0, 1.0),
    ]
    right = [(x + sx * half_w, y_base + sy * height) for sx, sy in pts]
    left = [(x - sx * half_w, y_base + sy * height) for sx, sy in reversed(pts[:-1])]
    relief_z(f"{name}-wall", wall_paint, right + left, z - depth / 2, z + depth / 2)
    # Continuous smooth stone coping rim framing the bell curve behind the plaster face
    cope_r = [(x + sx * (half_w + 0.045), y_base + sy * height + (0.045 if sy > 0.01 else 0.0)) for sx, sy in pts]
    cope_l = [(x - sx * (half_w + 0.045), y_base + sy * height + (0.045 if sy > 0.01 else 0.0)) for sx, sy in reversed(pts[:-1])]
    relief_z(f"{name}-cope", coping_paint, cope_r + cope_l, z - depth / 2 - 0.022, z + depth / 2 - 0.015)
    window_bay(f"{name}-win", trim_paint, glass_paint, x, y_base + height * 0.42, z + depth / 2, 0.20, 0.26, depth=0.03)


# ============================================================================
# TIER 1: PIONEER COTTAGES (peak y ~1.68..1.80, roofShingle)
# ============================================================================

def _t1_base(form):
    hx = -0.06 if form == 1 else 0.08
    hz = -0.10
    # Stepped fieldstone foundation plinth + corner quoins
    box("Plinth-low", SLATE, hx, 0.045, hz, 1.44, 0.09, 1.28)
    box("Plinth", STONE, hx, 0.145, hz, 1.38, 0.15, 1.22)
    # Cottage walls (timberLog for form 3, plasterFachwerk otherwise)
    wall_paint = LOG if form == 3 else FACHWERK
    box("Wall", wall_paint, hx, 0.55, hz, 1.32, 0.66, 1.16)
    _timber_frame("T1", hx, 0.22, hz, 1.32, 0.66, 1.16, bays_x=2, jetty_corbels=False)

    # Shuttered sunlit front window + side casements + rear light
    window_bay("Front-win", OAK, GLASS, hx + 0.28, 0.56, hz + 0.58, 0.24, 0.25, shutter_paint=CREAM, sill_paint=SLATE)
    for sx in (-1, 1):
        window_bay("Side-win", OAK, GLASS, hx + sx * 0.66, 0.56, hz, 0.22, 0.23, yaw=sx * pi / 2, depth=0.042)
    window_bay("Rear-win", OAK, GLASS, hx, 0.56, hz - 0.58, 0.24, 0.22, yaw=pi, depth=0.04)

    # Stone doorstep under house-door (at hx - 0.26, z = hz + 0.68)
    box("Stoop", STONE, hx - 0.26, 0.075, hz + 0.68, 0.44, 0.15, 0.20)
    box("Stoop-cap", SLATE, hx - 0.26, 0.16, hz + 0.68, 0.46, 0.032, 0.22)
    return hx, hz


def build_t1_0():
    hx, hz = _t1_base(0)
    bell_gable_roof("T1-0", SHINGLE, LIME, OAK, hx, 0.88, hz, 1.34, 1.18, 0.72, eave_out=0.14, gable_out=0.12, rafters=True)
    # Gable cross-timbers & attic light
    for sx in (-1, 1):
        window_bay("Attic", OAK, GLASS, hx + sx * 0.67, 1.14, hz, 0.15, 0.16, yaw=sx * pi / 2, depth=0.03, mullions=False)
    chimney("Ch", STONE, SLATE, RED, hx - 0.34, 1.14, hz - 0.22, 0.48, pots=1)


def build_t1_1():
    hx, hz = _t1_base(1)
    bell_hip_roof("T1-1", SHINGLE, OAK, hx, 0.88, hz, 1.34, 1.18, 0.72, ridge_x=0.46, eave_out=0.15)
    chimney("Ch", STONE, SLATE, RED, hx + 0.26, 1.18, hz - 0.18, 0.46, pots=1)
    # Cozy timber lean-to woodshed & stacked firewood logs on right flank
    box("Shed-post-f", OAK, hx + 0.94, 0.28, hz + 0.34, 0.05, 0.54, 0.05)
    box("Shed-post-b", OAK, hx + 0.94, 0.28, hz - 0.34, 0.05, 0.54, 0.05)
    beam("Shed-roof-1", SHINGLE, (hx + 0.66, 0.72, hz), (hx + 1.00, 0.52, hz), 0.76)
    for i, (ox, oy) in enumerate(((0.76, 0.10), (0.85, 0.10), (0.80, 0.19))):
        beam(f"Log-{i}", BARK, (hx + ox, oy, hz - 0.25), (hx + ox, oy, hz + 0.25), 0.095, sides=6)


def build_t1_2():
    hx, hz = _t1_base(2)
    # Steep fisher cottage with street-facing planked gable & loft hatch
    bell_gable_roof("T1-2", SHINGLE, PLANK, OAK, hx, 0.88, hz, 1.18, 1.34, 0.84, eave_out=0.12, gable_out=0.11, yaw=pi / 2, rafters=True)
    window_bay("Loft", OAK, GLASS, hx, 1.14, hz + 0.59, 0.22, 0.24, shutter_paint=CREAM, depth=0.04)
    beam("Hoist", OAK, (hx, 1.48, hz + 0.54), (hx, 1.48, hz + 0.82), 0.05)
    chimney("Ch", STONE, SLATE, RED, hx + 0.28, 1.18, hz - 0.26, 0.50, pots=1)


def build_t1_3():
    hx, hz = _t1_base(3)
    # Log cabin with eyebrow roof dormer & massive exterior fieldstone hearth chimney
    bell_gable_roof("T1-3", SHINGLE, PLANK, OAK, hx, 0.88, hz, 1.32, 1.18, 0.64, eave_out=0.15, gable_out=0.10, rafters=True)
    dormer("Drm", PLANK, SHINGLE, OAK, GLASS, hx + 0.14, 1.00, hz + 0.32, 0.36, 0.24, 0.40)
    # Exterior fieldstone hearth breast & stepped chimney on right gable
    box("Hearth", STONE, hx + 0.76, 0.45, hz - 0.30, 0.30, 0.90, 0.42)
    box("Hearth-sh", SLATE, hx + 0.76, 0.92, hz - 0.30, 0.34, 0.06, 0.46)
    chimney("Ch", STONE, SLATE, RED, hx + 0.77, 0.95, hz - 0.30, 0.68, pots=1)


# ============================================================================
# TIER 2: SETTLER HALF-TIMBERED HOUSES (peak y ~2.22..2.36, roofTerracotta)
# ============================================================================

def _t2_base():
    # Ground stone storey with corner quoins & carved belt molding
    box("Base-plinth", SLATE, 0.0, 0.045, -0.04, 1.54, 0.09, 1.40)
    box("Base", STONE, 0.0, 0.28, -0.04, 1.48, 0.42, 1.34)
    _quoins("T2", 0.0, 0.08, -0.04, 1.48, 0.40, 1.34, count=2)

    # Ground front window next to arched doorway (door at x=-0.32, z=0.63)
    window_bay("Gnd-win", OAK, GLASS, 0.32, 0.28, 0.63, 0.26, 0.24, shutter_paint=CREAM, sill_paint=SLATE)

    # Jettied overhanging half-timbered upper storey with carved oak corbels
    box("Upper", FACHWERK, 0.0, 0.87, -0.04, 1.62, 0.78, 1.48)
    _timber_frame("T2U", 0.0, 0.48, -0.04, 1.62, 0.78, 1.48, bays_x=2, jetty_corbels=True)

    # Upper shuttered casements on front, flanks & rear
    for wx in (-0.42, 0.42):
        window_bay("Up-F", OAK, GLASS, wx, 0.90, 0.70, 0.25, 0.30, shutter_paint=CREAM, sill_paint=OAK)
        window_bay("Up-B", OAK, GLASS, wx, 0.90, -0.78, 0.24, 0.28, yaw=pi, depth=0.04)
    for sx in (-1, 1):
        window_bay("Up-S", OAK, GLASS, sx * 0.81, 0.90, -0.04, 0.25, 0.29, yaw=sx * pi / 2, shutter_paint=CREAM)


def build_t2_0():
    _t2_base()
    bell_gable_roof("T2-0", RED, FACHWERK, OAK, 0.0, 1.26, -0.04, 1.64, 1.50, 0.88, eave_out=0.14, gable_out=0.14, ridge_paint=SLATE, rafters=True)
    dormer("Drm", LIME, RED, OAK, GLASS, 0.14, 1.42, 0.44, 0.40, 0.34, 0.42)
    chimney("Ch", STONE, SLATE, RED, 0.44, 1.62, -0.26, 0.56, pots=2)


def build_t2_1():
    _t2_base()
    bell_hip_roof("T2-1", RED, OAK, 0.0, 1.26, -0.04, 1.64, 1.50, 0.90, ridge_x=0.64, eave_out=0.15, ridge_paint=SLATE)
    dormer("Drm", FACHWERK, RED, OAK, GLASS, 0.0, 1.44, 0.46, 0.44, 0.36, 0.44)
    chimney("Ch", STONE, SLATE, RED, 0.44, 1.62, -0.26, 0.56, pots=2)


def build_t2_2():
    _t2_base()
    # Merchant's street-facing gable with loft window, projecting hoist beam & suspended bale
    bell_gable_roof("T2-2", RED, FACHWERK, OAK, 0.0, 1.26, -0.04, 1.50, 1.62, 0.96, eave_out=0.12, gable_out=0.12, yaw=pi / 2, ridge_paint=SLATE, rafters=True)
    window_bay("Loft", OAK, GLASS, 0.0, 1.52, 0.71, 0.26, 0.32, shutter_paint=CREAM)
    beam("Hoist", OAK, (0.0, 1.88, 0.64), (0.0, 1.88, 0.98), 0.056)
    beam("Rope", ROPE, (0.0, 1.86, 0.92), (0.0, 1.56, 0.92), 0.022, sides=6)
    lathe("Bale", ROPE, 0.0, 0.92, [(1.46, 0.06), (1.53, 0.08), (1.60, 0.05)], n=7)
    chimney("Ch", STONE, SLATE, RED, 0.44, 1.62, -0.26, 0.58, pots=2)


def build_t2_3():
    _t2_base()
    # Broad cross-gable rising flush from the street facade
    bell_gable_roof("T2-3", RED, FACHWERK, OAK, 0.0, 1.26, -0.04, 1.64, 1.50, 0.86, eave_out=0.10, gable_out=0.12, ridge_paint=SLATE, rafters=True)
    dormer("Cross", FACHWERK, RED, OAK, GLASS, -0.14, 1.24, 0.36, 0.76, 0.48, 0.76)
    chimney("Ch", STONE, SLATE, RED, 0.44, 1.62, -0.26, 0.56, pots=2)


# ============================================================================
# TIER 3: HANSEATIC PATRICIAN TOWNHOUSES (peak y ~2.78..3.04, roofCrimson)
# ============================================================================

def _t3_base():
    # Grand rusticated limestone ground storey with moulded belt cornice
    box("Plinth", SLATE, 0.0, 0.045, -0.02, 1.66, 0.09, 1.52)
    box("Base", STONE, 0.0, 0.33, -0.02, 1.60, 0.54, 1.46)
    _quoins("T3", 0.0, 0.09, -0.02, 1.60, 0.50, 1.46, count=3)
    box("Belt", SLATE, 0.0, 0.62, -0.02, 1.70, 0.075, 1.56)

    # Ground flanking windows beside central arched patrician portal (door at x=0, z=0.71)
    for wx in (-0.54, 0.54):
        window_bay("Gnd-F", SLATE, GLASS, wx, 0.34, 0.71, 0.22, 0.28, depth=0.045, arched=False, mullions=False)
    # Stone stoop step under central doorway
    box("Stoop", STONE, 0.0, 0.032, 0.77, 0.66, 0.064, 0.14)

    # Tall jettied half-timbered patrician upper storey with carved corbels
    box("Mid", FACHWERK, 0.0, 1.13, -0.02, 1.74, 0.96, 1.60)
    _timber_frame("T3U", 0.0, 0.65, -0.02, 1.74, 0.96, 1.60, bays_x=2, jetty_corbels=True)

    # Tall shuttered leaded windows on front, rear & flanks
    for wx in (-0.48, 0.0, 0.48):
        window_bay("Mid-F", OAK, GLASS, wx, 1.17, 0.78, 0.25, 0.38, shutter_paint=CREAM if wx != 0 else None, sill_paint=SLATE)
    for wx in (-0.44, 0.44):
        window_bay("Mid-B", OAK, GLASS, wx, 1.17, -0.82, 0.26, 0.36, yaw=pi, depth=0.042, mullions=False)
    for sx in (-1, 1):
        for sz in (-0.34, 0.32):
            window_bay("Mid-S", OAK, GLASS, sx * 0.87, 1.17, sz, 0.22, 0.35, yaw=sx * pi / 2, shutter_paint=CREAM, mullions=False)


def build_t3_0():
    _t3_base()
    # Grand crimson bell-cast gable roof with twin dormers & copper ridge finials
    bell_gable_roof("T3-0", CRIMSON, FACHWERK, OAK, 0.0, 1.62, -0.02, 1.76, 1.62, 1.06, eave_out=0.14, gable_out=0.14, ridge_paint=COPPER, rafters=False)
    for dx in (-0.42, 0.42):
        dormer("Drm", LIME, CRIMSON, OAK, GLASS, dx, 1.84, 0.46, 0.36, 0.36, 0.44)
    chimney("Ch", STONE, SLATE, RED, 0.48, 2.04, -0.26, 0.64, pots=2)


def build_t3_1():
    _t3_base()
    # Patrician Hipped Manor with projecting corner Erker oriel turret & verdigris spirelet
    bell_hip_roof("T3-1", CRIMSON, OAK, 0.0, 1.62, -0.02, 1.78, 1.64, 1.04, ridge_x=0.62, eave_out=0.15, ridge_paint=COPPER)
    dormer("Drm", FACHWERK, CRIMSON, OAK, GLASS, -0.22, 1.84, 0.48, 0.44, 0.36, 0.46)
    # Corner polygonal Erker oriel turret on front-right corner (x=0.76, z=0.66)
    ox, oz = 0.76, 0.66
    lathe("Oriel-corbel", SLATE, ox, oz, [(0.62, 0.14), (0.86, 0.29)], n=6)
    lathe("Oriel-body", LIME, ox, oz, [(0.86, 0.285), (1.70, 0.285)], n=6)
    lathe("Oriel-band", OAK, ox, oz, [(1.66, 0.31), (1.72, 0.31)], n=6)
    window_bay("Oriel-win", OAK, GLASS, ox, 1.32, oz + 0.26, 0.15, 0.28, depth=0.03, mullions=True)
    lathe("Oriel-cap", COPPER, ox, oz, [(1.70, 0.35), (1.92, 0.24), (2.22, 0.10), (2.42, 0.02)], n=6)
    lathe("Oriel-fin", BRASS, ox, oz, [(2.40, 0.018), (2.46, 0.048), (2.54, 0.008)], n=6)
    chimney("Ch", STONE, SLATE, RED, 0.48, 2.04, -0.26, 0.64, pots=2)


def build_t3_2():
    _t3_base()
    # Iconic Hanseatic stepped brick-trade show gables at both ends of a steep street-facing roof
    bell_gable_roof("T3-2", CRIMSON, LIME, OAK, 0.0, 1.62, -0.02, 1.50, 1.72, 1.06, eave_out=0.11, gable_out=0.0, yaw=pi / 2, ridge_paint=COPPER, rafters=False)
    stepped_gable("Gable-F", LIME, SLATE, GLASS, OAK, 0.0, 1.62, 0.74, 0.87, 1.28, depth=0.14, yaw=0.0)
    stepped_gable("Gable-B", LIME, SLATE, GLASS, OAK, 0.0, 1.62, -0.78, 0.87, 1.28, depth=0.14, yaw=pi, attic_windows=False)
    # Finial orb atop front stepped gable
    lathe("Gable-orb", BRASS, 0.0, 0.74, [(2.91, 0.02), (2.97, 0.052), (3.03, 0.01)], n=7)
    chimney("Ch", STONE, SLATE, RED, 0.48, 2.04, -0.26, 0.64, pots=2)


def build_t3_3():
    _t3_base()
    # Hipped patrician manor with curved Flemish show gable crowned by a gilded finial
    bell_hip_roof("T3-3", CRIMSON, OAK, 0.0, 1.62, -0.02, 1.78, 1.64, 1.04, ridge_x=0.88, eave_out=0.15, ridge_paint=COPPER)
    bell_gable_roof("T3-3-wing", CRIMSON, LIME, OAK, 0.0, 1.64, 0.36, 0.80, 0.82, 0.72, eave_out=0.04, gable_out=0.0, yaw=pi / 2, ridge_paint=COPPER, rafters=False)
    _curved_show_gable("Flemish", LIME, SLATE, GLASS, OAK, 0.0, 1.62, 0.76, 0.52, 0.94, depth=0.13)
    lathe("Gable-ball", BRASS, 0.0, 0.76, [(2.55, 0.02), (2.62, 0.056), (2.69, 0.01)], n=7)
    chimney("Ch", STONE, SLATE, RED, 0.48, 2.04, -0.26, 0.64, pots=2)


BUILDERS = {
    "house_t1_0": build_t1_0,
    "house_t1_1": build_t1_1,
    "house_t1_2": build_t1_2,
    "house_t1_3": build_t1_3,
    "house_t2_0": build_t2_0,
    "house_t2_1": build_t2_1,
    "house_t2_2": build_t2_2,
    "house_t2_3": build_t2_3,
    "house_t3_0": build_t3_0,
    "house_t3_1": build_t3_1,
    "house_t3_2": build_t3_2,
    "house_t3_3": build_t3_3,
}

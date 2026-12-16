"""Hanseatic 3x3 Market Square with octagonal pavilion well-house and 3 craft stalls.

Stall footprints and open plaza lanes match the 3 animated villager patrol paths
in threeModels.ts (`buildMarket3D`).
"""
from math import cos, pi, sin
from kit import (
    BLUE,
    BRASS,
    COBBLE,
    COPPER,
    CREAM,
    FOLIAGE_OAK,
    FOLIAGE_SUN,
    GLASS,
    OAK,
    OCHRE,
    PENNANT_RED,
    PLANK,
    RED,
    ROPE,
    SLATE,
    STONE,
    STRIPE_BLUE,
    STRIPE_OCHRE,
    STRIPE_RED,
    barrel,
    beam,
    bell_hip_roof,
    box,
    crate,
    lantern_post,
    lathe,
    loft,
    _rot_y,
)


def _stall(name, x, z, yaw, awning_paint, goods_kind):
    y0 = 0.08
    # Timber trestle counter with plank skirting and overhanging oak countertop
    box(f"{name}-base", PLANK, x, y0 + 0.17, z, 0.90, 0.34, 0.44, yaw=yaw)
    box(f"{name}-top", OAK, x, y0 + 0.355, z, 0.98, 0.048, 0.52, yaw=yaw)
    for sx in (-0.42, 0.0, 0.42):
        box(
            f"{name}-trim",
            OAK,
            *_rot_y((x + sx, y0 + 0.17, z + 0.225), x, z, yaw),
            0.045,
            0.34,
            0.028,
            yaw=yaw,
        )

    # 4 corner timber canopy posts + knee braces
    for sx in (-0.43, 0.43):
        beam(
            f"{name}-pb",
            OAK,
            _rot_y((x + sx, y0, z - 0.20), x, z, yaw),
            _rot_y((x + sx, y0 + 0.90, z - 0.20), x, z, yaw),
            0.05,
        )
        beam(
            f"{name}-pf",
            OAK,
            _rot_y((x + sx, y0, z + 0.22), x, z, yaw),
            _rot_y((x + sx, y0 + 0.74, z + 0.22), x, z, yaw),
            0.046,
        )
        # Side rafter connecting back post to front post
        beam(
            f"{name}-raf",
            OAK,
            _rot_y((x + sx, y0 + 0.90, z - 0.25), x, z, yaw),
            _rot_y((x + sx, y0 + 0.71, z + 0.34), x, z, yaw),
            0.042,
        )
    # Cross lintel poles
    beam(f"{name}-lin-b", OAK, _rot_y((x - 0.47, y0 + 0.90, z - 0.20), x, z, yaw), _rot_y((x + 0.47, y0 + 0.90, z - 0.20), x, z, yaw), 0.042)
    beam(f"{name}-lin-f", OAK, _rot_y((x - 0.47, y0 + 0.73, z + 0.24), x, z, yaw), _rot_y((x + 0.47, y0 + 0.73, z + 0.24), x, z, yaw), 0.038)

    # Gently sagged draped striped canvas awning + scalloped front valance
    profile = [
        (-0.27, y0 + 0.92),
        (-0.08, y0 + 0.84),
        (0.12, y0 + 0.77),
        (0.32, y0 + 0.72),
        (0.35, y0 + 0.62),
    ]
    thick = [(dz, py - 0.025) for dz, py in reversed(profile)]
    full = profile + thick
    rings = [
        [_rot_y((x + dx, py, z + dz), x, z, yaw) for dz, py in full]
        for dx in (-0.52, 0.52)
    ]
    loft(f"{name}-awning", awning_paint, rings)

    # Rich wares displayed on counter
    cy = y0 + 0.38
    if goods_kind == "produce":
        for bx, mound_paint in ((-0.28, FOLIAGE_SUN), (0.0, OCHRE), (0.28, PENNANT_RED)):
            px, _, pz = _rot_y((x + bx, cy, z + 0.03), x, z, yaw)
            lathe(f"{name}-bsk", ROPE, px, pz, [(cy, 0.08), (cy + 0.11, 0.115)], n=8)
            lathe(f"{name}-mnd", mound_paint, px, pz, [(cy + 0.09, 0.098), (cy + 0.15, 0.072), (cy + 0.18, 0.02)], n=7)
        # Extra crate beside stall back corner
        cx, _, cz = _rot_y((x - 0.30, y0, z - 0.34), x, z, yaw)
        crate(f"{name}-cr", PLANK, OAK, cx, y0, cz, size=0.20, yaw=yaw + 0.15)
    elif goods_kind == "barrels":
        bx, _, bz = _rot_y((x - 0.26, cy, z + 0.01), x, z, yaw)
        barrel(f"{name}-br", OAK, SLATE, bx, cy, bz, r=0.10, h=0.24)
        cx, _, cz = _rot_y((x + 0.18, cy, z + 0.02), x, z, yaw)
        crate(f"{name}-cr", PLANK, OAK, cx, cy, cz, size=0.22, yaw=yaw)
        bx2, _, bz2 = _rot_y((x + 0.58, y0, z - 0.06), x, z, yaw)
        barrel(f"{name}-br2", PLANK, SLATE, bx2, y0, bz2, r=0.105, h=0.28)
    else:
        # Stacked dyed cloth rolls
        for rx, ry, r_paint in (
            (-0.22, cy + 0.052, PENNANT_RED),
            (-0.22, cy + 0.145, OCHRE),
            (0.20, cy + 0.052, BLUE),
            (0.20, cy + 0.145, CREAM),
            (0.0, cy + 0.052, FOLIAGE_OAK),
        ):
            a = _rot_y((x + rx - 0.13, ry, z + 0.04), x, z, yaw)
            b = _rot_y((x + rx + 0.13, ry, z + 0.04), x, z, yaw)
            beam(f"{name}-roll", r_paint, a, b, 0.092, sides=8)


def build():
    # Grand 3x3 warm cobblestone square with bevelled stone border curbs & corner bollards
    box("Plaza", COBBLE, 0.0, 0.04, 0.0, 2.84, 0.08, 2.84)
    for s in (-1.42, 1.42):
        box("Curb-x", SLATE, 0.0, 0.048, s, 2.92, 0.096, 0.085)
        box("Curb-z", SLATE, s, 0.048, 0.0, 0.085, 0.096, 2.92)
    for sx in (-1.38, 1.38):
        for sz in (-1.38, 1.38):
            lathe("Bollard", SLATE, sx, sz, [(0.08, 0.065), (0.28, 0.052), (0.33, 0.03)], n=7)

    # 3 richly detailed market stalls keeping patrol lanes completely clear
    _stall("Produce", -0.84, -0.78, 0.22, STRIPE_OCHRE, "produce")
    _stall("Barrels", 0.84, -0.78, -0.22, STRIPE_RED, "barrels")
    _stall("Cloth", 0.86, 0.74, -pi * 0.72, STRIPE_BLUE, "cloth")

    # Ornate central octagonal roofed stone well-house / market pavilion at (0, 0.08, 0.12)
    wx, wz = 0.0, 0.12
    lathe("Well-step", SLATE, wx, wz, [(0.08, 0.50), (0.15, 0.46)], n=8)
    lathe("Well-basin", STONE, wx, wz, [(0.14, 0.37), (0.46, 0.34)], n=8)
    lathe("Well-coping", SLATE, wx, wz, [(0.45, 0.39), (0.51, 0.38)], n=8)
    lathe("Well-water", BLUE, wx, wz, [(0.40, 0.28), (0.43, 0.28)], n=8)

    # 4 carved oak corner posts with diagonal knee braces supporting well pavilion roof
    for sx in (-0.28, 0.28):
        for sz in (-0.24, 0.24):
            beam("Well-post", OAK, (wx + sx, 0.15, wz + sz), (wx + sx, 1.07, wz + sz), 0.056)
            beam("Well-brace", OAK, (wx + sx, 0.84, wz + sz), (wx + sx * 0.4, 1.05, wz + sz), 0.036)
    # Windlass roller, iron crank handle & hanging bucket
    beam("Windlass", PLANK, (wx - 0.29, 0.76, wz), (wx + 0.29, 0.76, wz), 0.064, sides=8)
    beam("Crank-arm", SLATE, (wx + 0.31, 0.76, wz), (wx + 0.31, 0.84, wz + 0.08), 0.024)
    beam("Well-rope", ROPE, (wx + 0.04, 0.76, wz), (wx + 0.04, 0.58, wz), 0.018, sides=6)
    lathe("Bucket", OAK, wx + 0.04, wz, [(0.48, 0.054), (0.58, 0.068)], n=8)

    # Sweeping bell-cast terracotta pavilion hip roof + copper crest + brass orb finial
    bell_hip_roof("Well", RED, OAK, wx, 1.06, wz, 0.74, 0.64, 0.46, ridge_x=0.22, eave_out=0.14, ridge_paint=COPPER)
    lathe("Well-fin", BRASS, wx, wz, [(1.52, 0.022), (1.58, 0.048), (1.68, 0.01)], n=7)

    # Warm corner lantern post at (-1.12, 0.08, 0.96)
    lantern_post("Market-lamp", -1.12, 0.08, 0.96, h=1.02)

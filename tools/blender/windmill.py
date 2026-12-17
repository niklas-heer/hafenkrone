"""Hanseatic Galerieholländer coastal windmill (2x2).

The rotating 4-blade lattice sail rotor (y=2.22, z=0.56) and roof weathervane
(y=2.60) are animated in threeIndustries.ts.
"""
from math import cos, pi, sin
from kit import (
    BRASS,
    COBBLE,
    COPPER,
    GLASS,
    LIME,
    OAK,
    PLANK,
    ROOF_SLATE,
    ROPE,
    SLATE,
    STONE,
    WOOL,
    archway_portal,
    barrel,
    beam,
    box,
    lathe,
    sack,
    window_bay,
)


def build():
    # Octagonal cobblestone apron & chamfered dressed-stone plinth
    lathe("Apron", COBBLE, 0, 0, [(0.0, 0.96), (0.075, 0.93)], n=8)
    lathe("Plinth-low", SLATE, 0, 0, [(0.07, 0.78), (0.19, 0.74), (0.24, 0.70)], n=12)

    # Gracefully battered 16-sided stone & limewashed mill tower
    lathe(
        "Stone-base",
        STONE,
        0,
        0,
        [(0.22, 0.67), (0.56, 0.62), (0.86, 0.57)],
        n=16,
    )
    lathe(
        "Upper-tower",
        LIME,
        0,
        0,
        [(0.85, 0.565), (1.28, 0.505), (1.72, 0.45), (2.02, 0.42), (2.07, 0.455)],
        n=16,
    )
    # Stone stringcourse belts & rusticated lower quoins
    lathe("Belt-mid", SLATE, 0, 0, [(0.82, 0.595), (0.88, 0.595)], n=16)
    lathe("Belt-top", SLATE, 0, 0, [(1.98, 0.45), (2.06, 0.475)], n=16)
    for i in range(8):
        a = i * pi / 4 + 0.15
        if abs(((a + pi) % (2 * pi)) - pi - (-0.45)) < 0.42:
            continue
        box(
            "Quoin",
            SLATE,
            sin(a) * 0.65,
            0.34 + (i % 2) * 0.14,
            cos(a) * 0.65,
            0.12,
            0.10,
            0.08,
            yaw=a,
        )

    # Arched stone mill entrance portal facing front-left (-0.45 rad) + stone steps
    door_ang = -0.45
    door_r = 0.61
    dx, dz = sin(door_ang) * door_r, cos(door_ang) * door_r
    archway_portal("Door", SLATE, PLANK, dx, 0.21, dz, 0.44, 0.58, depth=0.11, yaw=door_ang)
    for step_i, (sr, sy, sw) in enumerate(((0.73, 0.16, 0.46), (0.83, 0.10, 0.52))):
        box(
            f"Step-{step_i}",
            STONE,
            sin(door_ang) * sr,
            sy,
            cos(door_ang) * sr,
            sw,
            0.07,
            0.14,
            yaw=door_ang,
        )

    # Recessed arched mullioned mill windows around the tapered shaft
    for wy, ang, wr in (
        (1.36, 0.35, 0.50),
        (1.36, -1.88, 0.50),
        (1.68, 1.65, 0.455),
        (1.68, -0.82, 0.455),
    ):
        window_bay(
            "Mill-win",
            OAK,
            GLASS,
            sin(ang) * wr,
            wy,
            cos(ang) * wr,
            0.15,
            0.22,
            yaw=ang,
            sill_paint=SLATE,
            depth=0.055,
            arched=True,
        )

    # Cantilevered octagonal timber miller's gallery (Galerieholländer)
    lathe("Gallery-deck", PLANK, 0, 0, [(0.83, 0.77), (0.89, 0.77)], n=8, phase=0.5)
    lathe("Gallery-skirt", OAK, 0, 0, [(0.81, 0.785), (0.84, 0.785)], n=8, phase=0.5)
    for i in range(8):
        a = (i + 0.5) * pi / 4
        ca, sa = cos(a), sin(a)
        # Angled knee brace corbel from tower wall up to outer deck rim
        beam("Corbel", OAK, (ca * 0.57, 0.56, sa * 0.57), (ca * 0.74, 0.84, sa * 0.74), 0.056)
        # Horizontal floor joist
        beam("Joist", OAK, (ca * 0.55, 0.82, sa * 0.55), (ca * 0.76, 0.82, sa * 0.76), 0.048)
        # Turned gallery balustrade post + finial cap
        beam("Post", OAK, (ca * 0.73, 0.88, sa * 0.73), (ca * 0.73, 1.11, sa * 0.73), 0.044)
        # Handrail & mid-rail segments to next corner
        b = (i + 1.5) * pi / 4
        cb, sb = cos(b), sin(b)
        for ry, rt in ((1.09, 0.036), (0.98, 0.022)):
            beam("Rail", OAK, (ca * 0.73, ry, sa * 0.73), (cb * 0.73, ry, sb * 0.73), rt)
        # Intermediate vertical baluster
        mid_a = (a + b) / 2
        cm, sm = cos(mid_a) * 0.675, sin(mid_a) * 0.675
        beam("Baluster", PLANK, (cm, 0.88, sm), (cm, 1.09, sm), 0.026)

    # Shingled boat-shaped ogee Dutch mill cap + copper collar
    lathe(
        "Cap",
        ROOF_SLATE,
        0,
        0,
        [
            (2.04, 0.49),
            (2.14, 0.48),
            (2.26, 0.41),
            (2.40, 0.30),
            (2.51, 0.16),
            (2.58, 0.045),
        ],
        n=14,
        scale_x=1.0,
        scale_z=1.18,
    )
    lathe("Cap-collar", COPPER, 0, 0, [(2.54, 0.11), (2.60, 0.045)], n=10)
    # Front timber windshaft housing dormer projecting toward rotor (+Z, clearing z=0.65 sail plane)
    box("Shaft-hood", OAK, 0, 2.22, 0.42, 0.24, 0.24, 0.32)
    box("Shaft-cap", ROOF_SLATE, 0, 2.36, 0.43, 0.28, 0.06, 0.34)

    # Rear timber tail-pole & A-frame winding braces descending to the gallery
    beam("Tail-main", OAK, (0, 2.24, -0.44), (0, 0.94, -0.76), 0.062)
    beam("Tail-brace-L", PLANK, (-0.30, 2.12, -0.34), (-0.18, 1.04, -0.72), 0.038)
    beam("Tail-brace-R", PLANK, (0.30, 2.12, -0.34), (0.18, 1.04, -0.72), 0.038)
    beam("Tail-cross", OAK, (-0.22, 1.48, -0.58), (0.22, 1.48, -0.58), 0.034)
    # Winding wheel at base of tail-pole
    lathe("Wind-wheel", OAK, 0, -0.74, [(1.02, 0.12), (1.06, 0.12)], n=8)

    # Sculpted pinched-neck flour sacks & iron-hooped grain barrels beside base
    sack("Flour-1", WOOL, ROPE, 0.56, 0.075, 0.46, r=0.125, h=0.31)
    sack("Flour-2", WOOL, ROPE, 0.39, 0.075, 0.61, r=0.11, h=0.26)
    sack("Flour-3", ROPE, OAK, 0.66, 0.075, 0.26, r=0.105, h=0.25)
    barrel("Cask-1", PLANK, SLATE, -0.60, 0.075, 0.54, r=0.11, h=0.29)
    barrel("Cask-2", OAK, SLATE, -0.74, 0.075, 0.35, r=0.095, h=0.25)
    # Brass lantern beside mill entrance
    box("Lantern-arm", OAK, sin(door_ang + 0.34) * 0.66, 0.64, cos(door_ang + 0.34) * 0.66, 0.04, 0.04, 0.16, yaw=door_ang + 0.34)
    lathe("Lantern-gl", GLASS, sin(door_ang + 0.34) * 0.72, cos(door_ang + 0.34) * 0.72, [(0.54, 0.04), (0.63, 0.048)], n=6)
    lathe("Lantern-cap", BRASS, sin(door_ang + 0.34) * 0.72, cos(door_ang + 0.34) * 0.72, [(0.63, 0.06), (0.68, 0.01)], n=6)

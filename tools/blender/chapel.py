"""Hanseatic stone-and-terracotta island chapel (3x2).

Preserves the open 4-arch belfry interior at (-0.82, 2.46, 0) for the animated
swinging brass bell in threeModels.ts.
"""
from math import cos, pi, sin
from kit import (
    BRASS,
    COPPER,
    GLASS,
    LIME,
    OAK,
    PLANK,
    RED,
    SLATE,
    STONE,
    archway_portal,
    beam,
    bell_gable_roof,
    box,
    lathe,
    open_archway,
    relief_z,
    window_bay,
)


def build():
    # Stepped dressed stone plinth with chamfered upper coping
    box("Plinth-low", SLATE, 0.06, 0.045, 0.0, 2.74, 0.09, 1.68)
    box("Plinth-up", STONE, 0.06, 0.115, 0.0, 2.62, 0.06, 1.56)

    # Romanesque-Hanseatic limestone nave
    box("Nave", STONE, 0.22, 0.67, 0.0, 1.72, 1.06, 1.32)
    box("Nave-cornice", SLATE, 0.22, 1.19, 0.0, 1.78, 0.06, 1.40)

    # Semicircular eastern apse with stepped base, lancet lights & bell-cast terracotta roof
    lathe("Apse-base", SLATE, 1.04, 0.0, [(0.14, 0.51), (0.24, 0.49)], n=12)
    lathe("Apse-wall", STONE, 1.04, 0.0, [(0.23, 0.48), (1.02, 0.46)], n=12)
    lathe("Apse-cornice", SLATE, 1.04, 0.0, [(1.00, 0.50), (1.06, 0.50)], n=12)
    lathe(
        "Apse-roof",
        RED,
        1.04,
        0.0,
        [(1.04, 0.55), (1.16, 0.44), (1.30, 0.28), (1.44, 0.12), (1.52, 0.02)],
        n=12,
    )
    lathe("Apse-finial", COPPER, 1.04, 0.0, [(1.50, 0.04), (1.60, 0.01)], n=6)
    for ang in (-0.75, 0.0, 0.75):
        # +X is east -> yaw = pi/2 + ang
        yaw = pi / 2 - ang
        window_bay(
            "Apse-win",
            SLATE,
            GLASS,
            1.04 + cos(ang) * 0.47,
            0.66,
            sin(ang) * 0.47,
            0.13,
            0.34,
            yaw=yaw,
            depth=0.04,
            arched=True,
        )

    # Stepped exterior stone buttresses with sloped weatherings along both nave flanks
    for bx in (-0.30, 0.22, 0.74):
        for sz in (-1, 1):
            box("Butt-low", SLATE, bx, 0.36, sz * 0.71, 0.18, 0.46, 0.20)
            box("Butt-mid", STONE, bx, 0.76, sz * 0.69, 0.15, 0.42, 0.16)
            # Sloped cap
            beam("Butt-cap", SLATE, (bx, 0.96, sz * 0.77), (bx, 1.08, sz * 0.63), 0.16)

    # Sweeping bell-cast terracotta nave roof meeting the western tower east wall cleanly (never entering the belfry)
    bell_gable_roof(
        "Nave",
        RED,
        STONE,
        SLATE,
        0.37,
        1.22,
        0.0,
        1.46,
        1.36,
        0.90,
        eave_out=0.14,
        gable_out=0.08,
        ridge_paint=COPPER,
        rafters=True,
    )
    # Eastern gable ridge cross
    box("Nave-cross-v", BRASS, 1.08, 2.22, 0.0, 0.036, 0.24, 0.036)
    box("Nave-cross-h", BRASS, 1.08, 2.26, 0.0, 0.036, 0.036, 0.15)

    # Tall arched stained-glass lancet windows along both nave flanks
    for wx in (-0.04, 0.48):
        for sz in (-1, 1):
            window_bay(
                "Lancet",
                SLATE,
                GLASS,
                wx,
                0.73,
                sz * 0.66,
                0.20,
                0.44,
                yaw=0.0 if sz == 1 else pi,
                depth=0.055,
                arched=True,
            )

    # Arched oak southern side portal + stone doorstep
    archway_portal("South-door", SLATE, OAK, 0.22, 0.14, 0.66, 0.38, 0.52, depth=0.09, yaw=0.0)
    box("South-step", STONE, 0.22, 0.10, 0.80, 0.50, 0.08, 0.18)

    # Tall western stone bell tower centered at tx = -0.82
    tx = -0.82
    box("Tower-base", SLATE, tx, 0.24, 0.0, 0.98, 0.20, 0.98)
    box("Tower-shaft", STONE, tx, 1.20, 0.0, 0.92, 1.80, 0.92)
    # Rusticated stone corner quoins on all 4 corners
    for sx in (-1, 1):
        for sz in (-1, 1):
            for qi in range(6):
                qy = 0.42 + qi * 0.28
                box("T-quoin", SLATE, tx + sx * 0.45, qy, sz * 0.45, 0.10, 0.13, 0.10)

    # Grand western arched entrance portal facing -X (yaw = -pi/2) + steps
    archway_portal("West-door", SLATE, PLANK, tx - 0.46, 0.14, 0.0, 0.46, 0.62, depth=0.10, yaw=-pi / 2)
    box("West-step-1", STONE, tx - 0.58, 0.10, 0.0, 0.18, 0.08, 0.60)
    box("West-step-2", SLATE, tx - 0.69, 0.05, 0.0, 0.14, 0.06, 0.68)

    # Carved circular stone rose window with wheel tracery on western tower face
    ry = 1.32
    rx = tx - 0.46
    for seg in range(12):
        a = seg * 2 * pi / 12
        b = (seg + 1) * 2 * pi / 12
        poly = [
            (0.145 * cos(a), ry + 0.145 * sin(a)),
            (0.195 * cos(a), ry + 0.195 * sin(a)),
            (0.195 * cos(b), ry + 0.195 * sin(b)),
            (0.145 * cos(b), ry + 0.145 * sin(b)),
        ]
        # Extrude along X via relief_z rotated by -pi/2 around (rx, 0)
        rings = [
            [(d, py, pz) for pz, py in poly]
            for d in (rx - 0.055, rx + 0.01)
        ]
        from kit import loft
        loft("Rose-rim", SLATE, rings)
    # Glowing circular rose glass + stone wheel spokes
    glass_ring = [(0.148 * cos(i * 2 * pi / 12), ry + 0.148 * sin(i * 2 * pi / 12)) for i in range(12)]
    from kit import loft
    loft("Rose-glass", GLASS, [[(d, py, pz) for pz, py in glass_ring] for d in (rx - 0.025, rx + 0.005)])
    for i in range(4):
        ang = i * pi / 4
        beam(
            "Rose-spoke",
            SLATE,
            (rx - 0.04, ry - 0.14 * sin(ang), -0.14 * cos(ang)),
            (rx - 0.04, ry + 0.14 * sin(ang), 0.14 * cos(ang)),
            0.022,
        )

    # Flanking narrow slit lancets on tower north/south faces
    for sz in (-1, 1):
        window_bay("T-lancet", SLATE, GLASS, tx, 1.30, sz * 0.46, 0.14, 0.36, yaw=0.0 if sz == 1 else pi, depth=0.045, arched=True)

    # Moulded stone stringcourse cleanly above the nave ridge (y=2.12)
    box("Belfry-ledge", SLATE, tx, 2.12, 0.0, 1.02, 0.09, 1.02)

    # Open 4-arch stone belfry (east/west span sits cleanly between N/S corner piers with zero coplanar overlap)
    by = 2.16
    bh = 0.64
    open_archway("Belfry-S", STONE, tx, by, 0.36, 0.86, bh, depth=0.14, pier_w=0.18, yaw=0.0, keystone_paint=LIME)
    open_archway("Belfry-N", STONE, tx, by, -0.36, 0.86, bh, depth=0.14, pier_w=0.18, yaw=pi, keystone_paint=LIME)
    open_archway("Belfry-E", STONE, tx + 0.36, by, 0.0, 0.58, bh, depth=0.14, pier_w=0.10, yaw=pi / 2, keystone_paint=LIME)
    open_archway("Belfry-W", STONE, tx - 0.36, by, 0.0, 0.58, bh, depth=0.14, pier_w=0.10, yaw=-pi / 2, keystone_paint=LIME)
    # Upper belfry cornice & timber bell beam
    box("Belfry-top", SLATE, tx, 2.83, 0.0, 1.00, 0.11, 1.00)
    box("Bell-beam", OAK, tx, 2.73, 0.0, 0.72, 0.07, 0.09)

    # Verdigris copper transition collar & concave octagonal bell-cast terracotta spire
    lathe("Spire-collar", COPPER, tx, 0.0, [(2.88, 0.56), (2.98, 0.52)], n=8)
    lathe(
        "Spire",
        RED,
        tx,
        0.0,
        [
            (2.97, 0.52),
            (3.20, 0.38),
            (3.50, 0.24),
            (3.84, 0.12),
            (4.20, 0.025),
        ],
        n=8,
    )
    lathe("Spire-cap", COPPER, tx, 0.0, [(4.10, 0.07), (4.21, 0.03)], n=8)
    # Golden cross finial atop spire
    lathe("Cross-orb", BRASS, tx, 0.0, [(4.19, 0.02), (4.24, 0.068), (4.29, 0.02)], n=8)
    box("Cross-v", BRASS, tx, 4.48, 0.0, 0.052, 0.42, 0.052)
    box("Cross-h", BRASS, tx, 4.56, 0.0, 0.28, 0.052, 0.052)

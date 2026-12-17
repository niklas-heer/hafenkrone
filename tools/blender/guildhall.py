"""Grand Hanseatic 3x3 Civic Guildhall with stone arcade cloister, twin corner
copper turrets, gilded clock dials and open 4-arch stone belfry.

Leaves animated anchors clear for threeIndustries.ts:
- guildhall-bell pivot at (0, 3.70, -0.20) inside open belfry (y = 3.22..3.78)
- guildhall-vane pivot at (0, 4.94, -0.20) atop central onion spire
- 4 fluttering banners hanging from gold crossbars
"""
from math import cos, pi, sin
from kit import (
    BLUE,
    BRASS,
    COBBLE,
    COPPER,
    CREAM,
    CRIMSON,
    GLASS,
    LIME,
    OAK,
    PLANK,
    SLATE,
    STONE,
    archway_portal,
    beam,
    bell_hip_roof,
    box,
    dormer,
    lathe,
    onion_spire,
    open_archway,
    window_bay,
)


def build():
    # Grand stepped civic cobblestone plaza & raised stone podium
    box("Plaza", COBBLE, 0.0, 0.07, 0.0, 2.84, 0.14, 2.84)
    box("Podium", STONE, 0.0, 0.20, -0.06, 2.58, 0.14, 2.36)
    box("Podium-lip", SLATE, 0.0, 0.285, -0.06, 2.66, 0.055, 2.44)

    # Ceremonial broad front stairway + flanking stone balustrades
    box("Step-1", STONE, 0.0, 0.20, 1.20, 1.38, 0.10, 0.24)
    box("Step-2", SLATE, 0.0, 0.115, 1.33, 1.52, 0.08, 0.22)
    for sx in (-0.74, 0.74):
        box("Balus", SLATE, sx, 0.22, 1.24, 0.12, 0.24, 0.34)
        lathe("Balus-orb", STONE, sx, 1.38, [(0.34, 0.045), (0.39, 0.068), (0.44, 0.02)], n=7)

    base_y = 0.30
    hall_z = -0.14

    # Ground-floor Romanesque stone arcade cloister (open stone arches front + sides)
    for ax in (-0.66, 0.0, 0.66):
        open_archway("Arcade-F", STONE, ax, base_y, hall_z + 0.78, 0.66, 0.78, depth=0.20, pier_w=0.14, keystone_paint=LIME)
    for side_x in (-1.04, 1.04):
        for sz in (-0.34, 0.26):
            open_archway(
                "Arcade-S",
                STONE,
                side_x,
                base_y,
                hall_z + sz,
                0.60,
                0.78,
                depth=0.18,
                pier_w=0.12,
                yaw=pi / 2,
                keystone_paint=LIME,
            )

    # Recessed inner cloister core wall with grand arched oak portal & glowing windows
    box("Cloister-core", SLATE, 0.0, base_y + 0.39, hall_z - 0.04, 1.94, 0.78, 1.34)
    archway_portal("Main-portal", STONE, PLANK, 0.0, base_y, hall_z + 0.63, 0.48, 0.62, depth=0.08)
    for sx in (-0.66, 0.66):
        window_bay("Cloister-win", STONE, GLASS, sx, base_y + 0.38, hall_z + 0.63, 0.26, 0.42, depth=0.05, arched=True)

    # Moulded stone belt cornice between arcade and Piano Nobile
    box("Belt-cornice", SLATE, 0.0, base_y + 0.81, hall_z, 2.28, 0.085, 1.80)

    # Stately Piano Nobile upper civic council hall
    upper_y = base_y + 0.84
    box("Upper-hall", LIME, 0.0, upper_y + 0.44, hall_z, 2.12, 0.88, 1.56)
    for px in (-1.02, -0.36, 0.36, 1.02):
        for sz in (-0.76, 0.76):
            box("Pilaster", STONE, px, upper_y + 0.44, hall_z + sz, 0.14, 0.88, 0.14)
            box("Pil-cap", SLATE, px, upper_y + 0.85, hall_z + sz, 0.18, 0.055, 0.18)

    # Tall arched council windows on front, rear & flanks
    for wx in (-0.68, 0.0, 0.68):
        window_bay("Hall-F", SLATE, GLASS, wx, upper_y + 0.45, hall_z + 0.78, 0.24, 0.44, depth=0.055, arched=True)
        window_bay("Hall-B", SLATE, GLASS, wx, upper_y + 0.45, hall_z - 0.78, 0.24, 0.42, yaw=pi, depth=0.05, arched=True)
    for side_x in (-1.06, 1.06):
        for wz in (-0.34, 0.28):
            window_bay("Hall-S", SLATE, GLASS, side_x, upper_y + 0.45, hall_z + wz, 0.24, 0.44, yaw=pi / 2 if side_x > 0 else -pi / 2, depth=0.05, arched=True)

    # Upper civic stone cornice
    box("Upper-cornice", SLATE, 0.0, upper_y + 0.90, hall_z, 2.30, 0.09, 1.74)

    # Grand bell-cast crimson hipped roof with gilded ridge crest & twin copper-hooded dormers
    roof_y = upper_y + 0.94
    bell_hip_roof("Hall", CRIMSON, SLATE, 0.0, roof_y, hall_z, 2.18, 1.62, 0.94, ridge_x=1.42, eave_out=0.14, ridge_paint=BRASS)
    for dx in (-0.64, 0.64):
        dormer("Civic-dorm", LIME, COPPER, SLATE, GLASS, dx, roof_y + 0.08, hall_z + 0.58, 0.36, 0.32, 0.38)

    # Twin octagonal front corner turrets with patinated copper baroque spires
    for tx in (-1.08, 1.08):
        tz = hall_z + 0.76
        lathe("Turret-shaft", STONE, tx, tz, [(base_y, 0.275), (base_y + 1.88, 0.245)], n=8)
        lathe("Turret-band1", SLATE, tx, tz, [(base_y + 0.78, 0.295), (base_y + 0.86, 0.295)], n=8)
        lathe("Turret-band2", SLATE, tx, tz, [(base_y + 1.82, 0.295), (base_y + 1.91, 0.295)], n=8)
        window_bay("Turret-win", SLATE, GLASS, tx, base_y + 1.44, tz + 0.24, 0.11, 0.24, depth=0.035, arched=True, mullions=False)
        onion_spire("Turret-spire", COPPER, tx, base_y + 1.90, tz, 0.275, 0.94, n=10, orb_paint=BRASS)

    # Soaring central civic clock & bell tower
    tower_z = hall_z - 0.06
    box("Tower-shaft", STONE, 0.0, roof_y + 0.50, tower_z, 0.86, 1.24, 0.86)
    for sx in (-1, 1):
        for sz in (-1, 1):
            box("Tower-pil", SLATE, sx * 0.42, roof_y + 0.50, tower_z + sz * 0.42, 0.10, 1.24, 0.10)
    box("Tower-ledge", SLATE, 0.0, roof_y + 1.11, tower_z, 0.96, 0.09, 0.96)

    # Ornate gilded Hanseatic clock dials on front & rear of tower (clean Z separation)
    cy = roof_y + 0.74
    for s in (1, -1):
        cz = tower_z + s * 0.435
        beam("Dial-rim", BRASS, (0, cy, cz - s * 0.015), (0, cy, cz + s * 0.024), 0.48, sides=12)
        beam("Dial-face", BLUE, (0, cy, cz + s * 0.020), (0, cy, cz + s * 0.042), 0.40, sides=12)
        for i in range(0, 12, 3):
            t = i * pi / 6
            beam("Dial-tick", BRASS, (0.145 * cos(t), cy + 0.145 * sin(t), cz + s * 0.054), (0.185 * cos(t), cy + 0.185 * sin(t), cz + s * 0.054), 0.020)
        beam("Dial-h1", BRASS, (0, cy, cz + s * 0.064), (0, cy + 0.14, cz + s * 0.064), 0.020)
        beam("Dial-h2", BRASS, (0, cy, cz + s * 0.064), (0.10, cy, cz + s * 0.064), 0.020)

    # Open 4-arch stone belfry lantern stage (interior clear for swinging bell at y=3.70!)
    belfry_y = roof_y + 1.14
    belfry_h = 0.56
    open_archway("Belfry-F", STONE, 0.0, belfry_y, tower_z + 0.34, 0.78, belfry_h, depth=0.14, pier_w=0.15, keystone_paint=LIME)
    open_archway("Belfry-B", STONE, 0.0, belfry_y, tower_z - 0.34, 0.78, belfry_h, depth=0.14, pier_w=0.15, yaw=pi, keystone_paint=LIME)
    open_archway("Belfry-E", STONE, 0.34, belfry_y, tower_z, 0.54, belfry_h, depth=0.14, pier_w=0.08, yaw=pi / 2, keystone_paint=LIME)
    open_archway("Belfry-W", STONE, -0.34, belfry_y, tower_z, 0.54, belfry_h, depth=0.14, pier_w=0.08, yaw=-pi / 2, keystone_paint=LIME)
    box("Belfry-top", SLATE, 0.0, belfry_y + belfry_h + 0.02, tower_z, 0.92, 0.085, 0.92)

    # Grand tiered verdigris patinated copper onion dome & spire (top at spire_base_y + 1.06 = 4.88)
    spire_base_y = belfry_y + belfry_h + 0.04
    onion_spire("Civic-spire", COPPER, 0.0, spire_base_y, tower_z, 0.45, 1.04, n=12, orb_paint=BRASS)

    # Ceremonial gilded banner crossbars & wall brackets matching animated banners in threeIndustries.ts
    for bx, by, bz in (
        (-0.36, upper_y + 0.56, hall_z + 0.96),
        (0.36, upper_y + 0.56, hall_z + 0.96),
    ):
        box("Banner-bar", BRASS, bx, by, bz, 0.28, 0.032, 0.032)
        beam("Banner-arm", BRASS, (bx, by, hall_z + 0.80), (bx, by, bz), 0.024)
    for side in (-1, 1):
        bx = side * 1.41
        by = base_y + 1.48
        bz = hall_z + 0.76
        box("Banner-bar-s", BRASS, bx, by, bz, 0.28, 0.032, 0.032, yaw=pi / 2)
        beam("Banner-arm-s", BRASS, (side * 1.30, by, bz), (bx, by, bz), 0.024)

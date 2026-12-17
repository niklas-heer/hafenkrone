"""Hanseatic jettied Harbour Tavern with beer-garden patio (2x2).

Leaves animated anchors clear for threeIndustries.ts:
- tavern-sign pivot at (0.66, 1.16, 0.52)
- tavern-bunting cord from (-0.10, 0.94, 0.78) to (0.80, 1.02, 0.76)
- chimney smoke at (0.28, 2.32, -0.48)
"""
from kit import (
    BRASS,
    COBBLE,
    COPPER,
    CRIMSON,
    FACHWERK,
    GLASS,
    LIME,
    OAK,
    PENNANT_RED,
    PLANK,
    ROOF_SLATE,
    SLATE,
    STONE,
    STRIPE_BLUE,
    WOOL,
    archway_portal,
    barrel,
    beam,
    bell_gable_roof,
    box,
    chimney,
    dormer,
    lantern_post,
    lathe,
    loft,
    window_bay,
)


def _patio_table(name, tx, tz):
    y0 = 0.08
    box(f"{name}-top", PLANK, tx, y0 + 0.25, tz, 0.56, 0.052, 0.34)
    for sx in (-0.21, 0.21):
        box(f"{name}-leg", OAK, tx + sx, y0 + 0.125, tz, 0.055, 0.24, 0.28)
    beam(f"{name}-stretch", OAK, (tx - 0.21, y0 + 0.08, tz), (tx + 0.21, y0 + 0.08, tz), 0.04)
    for sz in (-0.25, 0.25):
        box(f"{name}-bench", PLANK, tx, y0 + 0.125, tz + sz, 0.52, 0.038, 0.11)
        for sx in (-0.19, 0.19):
            box(f"{name}-bleg", OAK, tx + sx, y0 + 0.06, tz + sz, 0.042, 0.12, 0.08)
    # Golden ale tankards with creamy foam heads
    for mx, mz in ((-0.13, -0.05), (0.11, 0.05)):
        lathe(f"{name}-mug", BRASS, tx + mx, tz + mz, [(y0 + 0.276, 0.036), (y0 + 0.345, 0.032)], n=7)
        lathe(f"{name}-foam", WOOL, tx + mx, tz + mz, [(y0 + 0.345, 0.035), (y0 + 0.368, 0.028)], n=7)


def build():
    ix, iz = -0.14, -0.24
    # Warm cobblestone terrace + stone edge curb
    box("Terrace", COBBLE, 0.0, 0.04, 0.0, 1.88, 0.08, 1.88)

    # Ground limestone tavern storey with corner quoins
    box("Ground", STONE, ix, 0.33, iz, 1.26, 0.50, 1.02)
    for sx in (-1, 1):
        for sz in (-1, 1):
            box("Quoin", SLATE, ix + sx * 0.62, 0.24, iz + sz * 0.50, 0.09, 0.18, 0.09)
            box("Quoin2", SLATE, ix + sx * 0.62, 0.46, iz + sz * 0.50, 0.09, 0.14, 0.09)

    # Arched tavern portal (depth=0.076 stays cleanly recessed 0.014 under the z=0.36 jetty sill) & glowing taproom window
    archway_portal("Portal", SLATE, OAK, ix - 0.17, 0.08, iz + 0.51, 0.44, 0.44, depth=0.076)
    window_bay("Tap-win", OAK, GLASS, ix + 0.33, 0.36, iz + 0.51, 0.24, 0.22, sill_paint=SLATE, depth=0.05)

    # Carved oak jetty corbel brackets & sill beam supporting overhanging Fachwerk storey
    box("Jetty-sill", OAK, ix, 0.585, iz, 1.44, 0.065, 1.20)
    for cx in (-0.54, -0.18, 0.18, 0.54):
        beam("Corbel-f", OAK, (ix + cx, 0.44, iz + 0.50), (ix + cx, 0.58, iz + 0.60), 0.06)
        beam("Corbel-b", OAK, (ix + cx, 0.44, iz - 0.50), (ix + cx, 0.58, iz - 0.60), 0.06)

    # Cantilevered half-timbered upper storey with bold oak framing & knee braces
    box("Upper", FACHWERK, ix, 0.92, iz, 1.38, 0.64, 1.14)
    box("Top-plate", OAK, ix, 1.23, iz, 1.44, 0.06, 1.20)
    for sx in (-0.69, 0.0, 0.69):
        for sz in (-0.57, 0.57):
            box("Post", OAK, ix + sx, 0.91, iz + sz, 0.06, 0.64, 0.06)
    for sx in (-1, 1):
        beam("Brace", OAK, (ix + sx * 0.67, 0.94, iz + 0.58), (ix + sx * 0.44, 1.21, iz + 0.58), 0.042)

    # Shuttered upper windows with crimson flowerboxes
    for wx in (ix - 0.34, ix + 0.34):
        window_bay("Up-win", OAK, GLASS, wx, 0.94, iz + 0.57, 0.22, 0.26, shutter_paint=PENNANT_RED, flower_bloom=PENNANT_RED)
    for side in (-1, 1):
        window_bay("Side-win", OAK, GLASS, ix + side * 0.69, 0.94, iz, 0.22, 0.26, yaw=side * 1.5708)

    # Steep bell-cast crimson gable roof + projecting front dormer + stepped hearth chimney
    bell_gable_roof(
        "Tavern",
        CRIMSON,
        LIME,
        OAK,
        ix,
        1.25,
        iz,
        1.40,
        1.16,
        0.88,
        eave_out=0.14,
        gable_out=0.13,
        ridge_paint=SLATE,
        rafters=True,
    )
    dormer("Tavern-dorm", FACHWERK, CRIMSON, OAK, GLASS, ix - 0.10, 1.40, iz + 0.44, 0.42, 0.34, 0.42)
    chimney("Hearth", STONE, SLATE, CRIMSON, ix + 0.42, 1.54, iz - 0.24, 0.68, pots=1)

    # Wrought-iron tavern sign post & scrolled bracket at (0.66, *, 0.28) — strut tucked clear of swinging sign at z=0.64
    spx, spz = 0.66, 0.28
    box("Sign-post", OAK, spx, 0.64, spz, 0.068, 1.16, 0.068)
    beam("Sign-arm", ROOF_SLATE, (spx, 1.18, spz - 0.02), (spx, 1.18, spz + 0.48), 0.044)
    beam("Sign-strut", ROOF_SLATE, (spx, 1.02, spz + 0.02), (spx, 1.18, spz + 0.16), 0.032)

    # Beer-garden patio tables & blue-striped sloped canopy (front posts at x = -0.82, -0.10; z = 0.78)
    _patio_table("Patio-L", -0.46, 0.62)
    _patio_table("Patio-R", 0.28, 0.64)
    for px in (-0.82, -0.10):
        beam("Awning-post", OAK, (px, 0.08, 0.78), (px, 0.94, 0.78), 0.052)
    # Draped striped canopy overhanging both posts cleanly (-0.88..-0.04 vs left post outer edge -0.846)
    awn_prof = [(0.30, 1.07), (0.58, 0.98), (0.84, 0.92), (0.86, 0.84)]
    awn_full = awn_prof + [(pz, py - 0.028) for pz, py in reversed(awn_prof)]
    loft("Patio-awning", STRIPE_BLUE, [[(px, py, pz) for pz, py in awn_full] for px in (-0.88, -0.04)])

    # Warm corner patio lantern post at (0.80, 0.08, 0.86) — keeps bunting forward of the swinging sign (z<=0.81)
    lantern_post("Patio-lamp", 0.80, 0.08, 0.86, h=0.96)

    # Stacked iron-hooped ale barrels beside entrance
    barrel("Ale-1", OAK, SLATE, 0.68, 0.08, -0.06, r=0.11, h=0.29)
    barrel("Ale-2", PLANK, SLATE, -0.78, 0.08, 0.18, r=0.105, h=0.28)
    barrel("Ale-3", OAK, SLATE, 0.66, 0.08, -0.34, r=0.095, h=0.25)

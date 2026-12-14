"""Original Hanseatic trading cog ("Kogge") for Hafenkrone, built procedurally with bpy.

Call build() to add static meshes to the current scene. All geometry is authored in
game units (three.js: x = bow, y = up, z = starboard) and converted to Blender z-up
axes as (x, y, z) -> (x, -z, y). The origin sits on the waterline amidships and the
bow points along +X. Every part is a closed solid whose winding is made outward by a
signed-volume check, so flat per-triangle normals and box-projected UVs work.

Replaces hull, rudder, forecastle, sterncastle, rails and stern windows of
buildTraderShip3D. The bowsprit (base ~x 1.43, y 0.68), mast (x 0.16), cargo
(deck y ~0.53), lantern post (x -1.55, y 1.29) and rigging keep their coordinates.
"""

import math

import bmesh
import bpy

# ---------------------------------------------------------------- vector helpers


def _add(*vs):
    return tuple(sum(c) for c in zip(*vs))


def _mul(v, s):
    return (v[0] * s, v[1] * s, v[2] * s)


def _cross(a, b):
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def _norm(v):
    n = math.sqrt(sum(c * c for c in v)) or 1.0
    return (v[0] / n, v[1] / n, v[2] / n)


def _curve(pts, x):
    """Smooth monotone-tangent cubic Hermite through sorted (x, y) control points."""
    if x <= pts[0][0]:
        return pts[0][1]
    if x >= pts[-1][0]:
        return pts[-1][1]
    i = next(k for k in range(len(pts) - 1) if x <= pts[k + 1][0])
    (x0, y0), (x1, y1) = pts[i], pts[i + 1]

    def slope(k):
        a, b = pts[max(k - 1, 0)], pts[min(k + 1, len(pts) - 1)]
        return (b[1] - a[1]) / (b[0] - a[0])

    h = x1 - x0
    t = (x - x0) / h
    m0, m1 = slope(i) * h, slope(i + 1) * h
    t2, t3 = t * t, t * t * t
    return (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * m0 + (-2 * t3 + 3 * t2) * y1 + (t3 - t2) * m1


X, Y, Z = (1.0, 0.0, 0.0), (0.0, 1.0, 0.0), (0.0, 0.0, 1.0)

# ---------------------------------------------------------------- hull lines (game units)

STERN, BOW = -1.33, 1.50  # station range at the waterline
KEEL_W = 0.03  # keel half-width
WALL = 0.05  # bulwark thickness
BOOT = 0.095  # top of the cream boot-top band; the waterline is y = 0
STRAKES = ("pennantRed", "woodDark", "timberLog", "woodDark", "timberLog")  # sheer strake first
STRAKE_EDGES = (0.0, 0.14, 0.35, 0.57, 0.79, 1.0)  # strake edges, as a fraction from sheer to boot-top
SHEER = [(-1.33, 1.20), (-1.10, 1.17), (-0.90, 1.10), (-0.73, 1.05), (-0.55, 0.88), (-0.30, 0.76),
         (0.10, 0.72), (0.50, 0.76), (0.80, 0.89), (0.97, 0.99), (1.20, 1.05), (1.40, 1.10), (1.50, 1.17)]
HALF = [(-1.33, 0.34), (-1.15, 0.45), (-0.90, 0.54), (-0.50, 0.61), (0.10, 0.625), (0.55, 0.60),
        (0.90, 0.50), (1.15, 0.36), (1.35, 0.19), (1.45, 0.095), (1.50, 0.035)]
FULLNESS = [(-1.33, 1.35), (-0.90, 2.3), (-0.30, 3.2), (0.40, 3.2), (1.00, 2.0), (1.50, 1.2)]
STATIONS = [-1.33, -1.205, -1.185, -1.05, -0.88, -0.73, -0.71, -0.42, -0.12, 0.18, 0.48,
            0.72, 0.95, 0.97, 1.13, 1.27, 1.39, 1.46, 1.50]
POOP, AFT_DECK, MAIN_DECK, FORE_DECK = 1.14, 0.98, 0.535, 0.92


def sheer(x0):
    return _curve(SHEER, x0)


def half_beam(x0):
    return _curve(HALF, x0)


def deck(x0):
    if x0 < -1.195:
        return POOP
    if x0 < -0.72:
        return AFT_DECK
    return MAIN_DECK if x0 < 0.96 else FORE_DECK


def keel(x0):
    return -0.17 + 0.10 * min(1.0, abs(x0 - 0.1) / 1.4) ** 3


def rake(x0, y):
    """Actual x of a hull point: the stern rakes aft and the bow sweeps forward with height."""
    ws = max(0.0, 1 - (x0 - STERN) / 0.9) ** 2
    wb = max(0.0, 1 - (BOW - x0) / 1.0) ** 2
    return x0 - ws * (0.10 * y + 0.08 * y * y) + wb * (0.18 * y + 0.20 * y * y)


def side_z(x0, y):
    """Outer half-breadth of the smooth hull at station x0 and height y."""
    k, s, w = keel(x0), sheer(x0), half_beam(x0)
    h = min(1.0, max(0.0, (y - k) / (s - k)))
    g = (1 - (1 - h) ** _curve(FULLNESS, x0)) * (1 + 0.1 * h * (1 - h))
    return KEEL_W + (w - KEEL_W) * g


def lap(x0):
    return 0.016 * min(1.0, half_beam(x0) / 0.25)


# ---------------------------------------------------------------- mesh assembly


class _Part:
    """Collects closed solids (each oriented outward) and emits one Blender object."""

    def __init__(self, name):
        self.name, self.v, self.f, self.m = name, [], [], []

    def solid(self, verts, faces, mats):
        vol = 0.0
        for f in faces:
            a = verts[f[0]]
            for k in range(1, len(f) - 1):
                b, c = verts[f[k]], verts[f[k + 1]]
                vol += a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])
        if vol < 0:
            faces = [f[::-1] for f in faces]
        base = len(self.v)
        self.v += verts
        self.f += [[i + base for i in f] for f in faces]
        self.m += mats

    def loft(self, rings, mat, cap0=None, cap1=None):
        """Closed loft through equal-length closed rings; mat is a name or fn(i, j)."""
        n = len(rings[0])
        verts = [p for r in rings for p in r]
        faces, mats = [], []
        for i in range(len(rings) - 1):
            for j in range(n):
                a, b = i * n + j, i * n + (j + 1) % n
                faces.append([a, b, b + n, a + n])
                mats.append(mat(i, j) if callable(mat) else mat)
        first = mat(0, 0) if callable(mat) else mat
        last = (len(rings) - 1) * n
        faces += [list(range(n))[::-1], [last + j for j in range(n)]]
        mats += [cap0 or first, cap1 or cap0 or first]
        self.solid(verts, faces, mats)

    def box(self, c, a, ha, b, hb, n, n0, n1, mat):
        """Box centred on c spanning +-ha along a, +-hb along b and n0..n1 along n."""
        quad = [(-1, -1), (1, -1), (1, 1), (-1, 1)]
        rings = [[_add(c, _mul(a, sa * ha), _mul(b, sb * hb), _mul(n, d)) for sa, sb in quad] for d in (n0, n1)]
        self.loft(rings, mat)

    def cube(self, c, hx, hy, hz, mat):
        self.box(c, X, hx, Y, hy, Z, -hz, hz, mat)

    def prism(self, outline, offset, mat, side_mat=None):
        self.loft([outline, [_add(p, offset) for p in outline]], side_mat or mat, mat, mat)

    def sweep(self, path, side, hw, hh, mat):
        """Rectangular bar along a polyline; side is the fixed width direction."""
        rings = []
        for i, p in enumerate(path):
            t = _norm(_add(path[min(i + 1, len(path) - 1)], _mul(path[max(i - 1, 0)], -1)))
            up = _norm(_cross(side, t))
            rings.append([_add(p, _mul(side, sw * hw), _mul(up, su * hh)) for sw, su in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
        self.loft(rings, mat)

    def emit(self):
        names = sorted(set(self.m))
        me = bpy.data.meshes.new(self.name)
        me.from_pydata([(x, -z, y) for x, y, z in self.v], [], self.f)
        for nm in names:
            me.materials.append(bpy.data.materials.get(nm) or bpy.data.materials.new(nm))
        for poly, nm in zip(me.polygons, self.m):
            poly.material_index = names.index(nm)
        bm = bmesh.new()
        bm.from_mesh(me)
        bmesh.ops.triangulate(bm, faces=bm.faces[:], quad_method="BEAUTY", ngon_method="EAR_CLIP")
        bm.to_mesh(me)
        bm.free()
        me.update()
        ob = bpy.data.objects.new(self.name, me)
        bpy.context.scene.collection.objects.link(ob)
        return ob


# ---------------------------------------------------------------- hull


def _station_ring(x0):
    """Closed cross-section: deck, inner bulwark, cap, clinker strakes, boot-top, keel."""
    d, s, w, k, e = deck(x0), sheer(x0), half_beam(x0), keel(x0), lap(x0)
    wi = max(w - WALL, 0.012)
    half = [(d, wi, "woodDark"), (s, wi, "woodDark")]  # (y, z, material of next segment)
    tops = [s - (s - BOOT) * f for f in STRAKE_EDGES]
    for i, mat in enumerate(STRAKES):
        half.append((tops[i], side_z(x0, tops[i]), mat))
        half.append((tops[i + 1], side_z(x0, tops[i + 1]) + e, "woodDark"))  # lapped lower edge
    half += [(BOOT, side_z(x0, BOOT), "pennantCream"), (0.0, side_z(x0, 0.0), "woodDark"),
             (k * 0.55, side_z(x0, k * 0.55), "woodDark"), (k, KEEL_W, "woodDark")]
    pts = [(y, z) for y, z, _ in half] + [(y, -z) for y, z, _ in reversed(half)]
    mats = [m for _, _, m in half] + [m for _, _, m in reversed(half[:-1])] + ["woodPlank"]
    return [(rake(x0, y), y, z) for y, z in pts], mats


def _hull(part):
    rings, segmats = zip(*(_station_ring(x0) for x0 in STATIONS))
    deck_seg = len(segmats[0]) - 1

    def mat(i, j):
        if j == deck_seg and deck(STATIONS[i]) != deck(STATIONS[i + 1]):
            return "woodDark"  # castle breastwork walls between paired stations
        return segmats[i][j]

    part.loft(list(rings), mat, "woodDark", "woodDark")


def _hull_point(x0, y, side, out=0.0):
    """Surface point and outward plan normal on the hull side at station x0, height y."""
    z = side * (side_z(x0, y) + lap(x0) * 0.5 + out)
    dx = rake(x0 + 0.02, y) - rake(x0 - 0.02, y)
    dz = side * (side_z(x0 + 0.02, y) - side_z(x0 - 0.02, y))
    return (rake(x0, y), y, z), _norm((dx, 0.0, dz)), _norm((-dz * side, 0.0, dx * side))


def _side_window(part, glow, x0, y, side):
    c, t, n = _hull_point(x0, y, side)
    part.box(c, t, 0.075, Y, 0.085, n, -0.04, 0.022, "woodDark")
    glow.box(c, t, 0.05, Y, 0.06, n, -0.03, 0.032, "windowGlow")


def _shield(part, c, a, n, w, h, mat, depth=0.02):
    outline = [(-w, h * 0.5), (w, h * 0.5), (w, -h * 0.05), (0, -h * 0.5), (-w, -h * 0.05)]
    part.prism([_add(c, _mul(a, u), _mul(Y, v), _mul(n, -0.03)) for u, v in outline], _mul(n, 0.03 + depth), mat)


def _hull_details(trim, glow):
    for side in (1, -1):
        # Painted cargo ports with ochre trim along the waist
        for x0 in (-0.36, 0.06, 0.46):
            c, t, n = _hull_point(x0, 0.43, side)
            trim.box(c, t, 0.075, Y, 0.06, n, -0.04, 0.018, "pennantOchre")
            trim.box(c, t, 0.05, Y, 0.038, n, -0.03, 0.026, "pennantBlue")
        # Amber cabin windows in the aftcastle sides
        for x0 in (-1.06, -0.88):
            _side_window(trim, glow, x0, 0.79, side)
        # Heraldic pavises hung on the sheer strake of the aftcastle
        for i, x0 in enumerate((-1.13, -0.97, -0.81)):
            c, t, n = _hull_point(x0, sheer(x0) - 0.085, side, 0.008)
            _shield(trim, c, t, n, 0.058, 0.13, "pennantCream" if i == 1 else "pennantBlue")
            if i == 1:
                trim.box(c, t, 0.016, Y, 0.016, n, 0.0, 0.034, "gold")


# ---------------------------------------------------------------- posts, stem, rudder


def _stem(part):
    ys = [-0.08, 0.15, 0.40, 0.65, 0.90, 1.08, 1.20]
    path = [(rake(BOW, y) + 0.02, y, 0.0) for y in ys]
    hx, hy = path[-1][0], path[-1][1]
    path += [(hx + 0.05, hy + 0.07, 0.0), (hx + 0.06, hy + 0.13, 0.0), (hx + 0.02, hy + 0.165, 0.0)]
    part.sweep(path, Z, 0.036, 0.036, lambda i, j: "gold" if i >= len(ys) else "woodDark")
    part.cube((hx - 0.015, hy + 0.17, 0.0), 0.028, 0.028, 0.045, "gold")


def _sternpost(part):
    part.sweep([(rake(STERN, y) - 0.022, y, 0.0) for y in (-0.08, 0.3, 0.7, 1.0, 1.16)], Z, 0.04, 0.026, "woodDark")


def _rudder(part):
    def hinge(y):
        return rake(STERN, y) - 0.05

    outline = [(hinge(-0.16), -0.16), (hinge(0.35), 0.35), (hinge(0.92), 0.92), (hinge(0.92) - 0.07, 0.92),
               (hinge(0.58) - 0.11, 0.58), (hinge(0.22) - 0.26, 0.22), (hinge(-0.16) - 0.3, -0.16)]
    part.prism([(x, y, -0.03) for x, y in outline], (0, 0, 0.06), "woodDark")
    for y in (0.02, 0.36, 0.7):
        part.cube((hinge(y) - 0.035, y, 0.0), 0.06, 0.016, 0.038, "stoneDark")
    part.cube((hinge(0.82) - 0.035, 0.82, 0.0), 0.05, 0.05, 0.036, "pennantRed")


# ---------------------------------------------------------------- rails and castles


def _side_rail(part, x_from, x_to, top, posts, side):
    """Open balustrade on the gunwale: turned posts with gaps under a moulded top rail."""
    def at(x0, y):
        return (rake(x0, y), y, side * (half_beam(x0) - WALL * 0.5))

    for i in range(posts):
        x0 = x_from + (x_to - x_from) * i / (posts - 1)
        y0, y1 = sheer(x0) - 0.01, top(x0)
        part.cube(at(x0, (y0 + y1) / 2), 0.017, (y1 - y0) / 2, 0.017, "woodDark")
    xs = [x_from + (x_to - x_from) * i / 4 for i in range(5)]
    path = [at(x0, top(x0) + 0.014) for x0 in xs]
    part.sweep(path, Z, 0.03, 0.016, "woodDark")


def _cross_rail(part, x0, y0, y1, half_w, posts, mat):
    """Transverse breastwork rail across the deck at station x0."""
    for i in range(posts):
        z = half_w * (2 * (i + 1) / (posts + 1) - 1)
        part.cube((rake(x0, (y0 + y1) / 2), (y0 + y1) / 2, z), 0.017, (y1 - y0) / 2, 0.017, "woodDark")
    part.sweep([(rake(x0, y1), y1 + 0.014, z) for z in (-half_w - 0.02, 0.0, half_w + 0.02)], X, 0.028, 0.016, mat)


def _castles(rails, glow):
    aft_top = lambda x0: sheer(x0) + 0.095  # noqa: E731
    fore_top = lambda x0: 1.09  # noqa: E731
    for side in (1, -1):
        _side_rail(rails, -1.30, -0.75, aft_top, 6, side)
        _side_rail(rails, 0.985, 1.2, fore_top, 3, side)
        for x0, y in ((-0.75, aft_top(-0.75)), (0.985, fore_top(0.985))):
            rails.cube((rake(x0, y), y + 0.045, side * (half_beam(x0) - WALL * 0.5)), 0.026, 0.026, 0.026, "gold")
    # Breastworks: aftcastle front, raised poop step and forecastle front
    wi = lambda x0: half_beam(x0) - WALL  # noqa: E731
    _cross_rail(rails, -0.745, AFT_DECK - 0.01, aft_top(-0.75) + 0.0, wi(-0.745), 5, "pennantRed")
    _cross_rail(rails, -1.215, POOP - 0.01, POOP + 0.11, wi(-1.215), 3, "pennantBlue")
    _cross_rail(rails, 0.99, FORE_DECK - 0.01, fore_top(0.99), wi(0.99), 5, "pennantRed")

    # Aftcastle front wall: cabin door flanked by amber windows (faces the bow)
    def wall(z, y, hz, hy, out0, out1, mat, x0=-0.72):
        rails.box((rake(x0, y), y, z), Z, hz, Y, hy, X, out0, out1, mat)

    wall(0.0, 0.72, 0.1, 0.18, -0.03, 0.02, "pennantRed")
    wall(0.0, 0.70, 0.072, 0.15, -0.03, 0.035, "woodPlank")
    for z in (-0.3, 0.3):
        wall(z, 0.78, 0.075, 0.09, -0.03, 0.02, "woodDark")
        glow.box((rake(-0.72, 0.78), 0.78, z), Z, 0.05, Y, 0.062, X, -0.03, 0.03, "windowGlow")
    # Forecastle front wall: blue-framed crew door (faces the stern)
    rails.box((rake(0.96, 0.71), 0.71, 0.0), Z, 0.085, Y, 0.16, X, -0.02, 0.03, "pennantBlue")
    rails.box((rake(0.96, 0.70), 0.70, 0.0), Z, 0.058, Y, 0.135, X, -0.035, 0.03, "woodPlank")


# ---------------------------------------------------------------- stern gallery


def _stern(part, glow):
    xs = lambda y: rake(STERN, y)  # noqa: E731  transom surface x at height y
    zs = lambda y: side_z(STERN, y)  # noqa: E731  transom half-width at height y

    def panel(y0, y1, inset, out, mat, z0=None, z1=None):
        """Slab following the raked transom between heights y0..y1."""
        zl = lambda y: zs(y) - inset if z0 is None else z0  # noqa: E731
        zr = lambda y: -zs(y) + inset if z1 is None else z1  # noqa: E731
        ring = lambda dx: [(xs(y0) + dx, y0, zr(y0)), (xs(y0) + dx, y0, zl(y0)),  # noqa: E731
                           (xs(y1) + dx, y1, zl(y1)), (xs(y1) + dx, y1, zr(y1))]
        part.loft([ring(0.03), ring(-out)], mat)

    # Lower tier: blue window band with two amber cabin windows and gold sill
    panel(0.6, 0.92, 0.05, 0.012, "pennantBlue")
    panel(0.56, 0.6, 0.03, 0.022, "gold")
    for z in (-0.115, 0.115):
        panel(0.65, 0.87, 0.0, 0.024, "woodDark", z + 0.07, z - 0.07)
        glow_ring = lambda dx: [(xs(0.68) + dx, 0.68, z - 0.045), (xs(0.68) + dx, 0.68, z + 0.045),  # noqa: E731
                                (xs(0.84) + dx, 0.84, z + 0.045), (xs(0.84) + dx, 0.84, z - 0.045)]
        glow.loft([glow_ring(0.02), glow_ring(-0.034)], "windowGlow")

    # Stepped gallery: projecting balcony with an open carved balustrade
    zg = zs(0.96) + 0.03
    zsamp = [zg * (i / 4 - 1) for i in range(9)]
    reach = lambda z: 0.04 + 0.055 * math.cos(0.5 * math.pi * z / zg)  # noqa: E731
    floor = [[(xs(y) + (0.03 if f else -reach(z)), y, z) for f, y in ((1, 0.935), (0, 0.935), (0, 0.985), (1, 0.985))]
             for z in zsamp]
    part.loft(floor, "woodDark")
    for z in zsamp[1:-1:2] + [zsamp[0] * 0.97, zsamp[-1] * 0.97]:
        x = xs(1.02) - reach(z) + 0.022
        part.cube((x, 1.025, z), 0.015, 0.04, 0.015, "woodDark")
    part.sweep([(xs(1.07) - reach(z) + 0.022, 1.075, z) for z in zsamp], X, 0.026, 0.014, "pennantRed")

    # Upper tier: heraldic shield on the transom, gold-crested taffrail carrying the lantern
    _shield(part, (xs(1.06), 1.06, 0.0), Z, (-1, 0, 0), 0.07, 0.13, "gold", 0.012)
    _shield(part, (xs(1.06) - 0.004, 1.062, 0.0), Z, (-1, 0, 0), 0.052, 0.105, "pennantRed", 0.02)
    wt = side_z(STERN, 1.2) - 0.005
    zt = [wt * (i / 3 - 1) for i in range(7)]
    crest = lambda z: 1.245 + 0.025 * math.cos(0.5 * math.pi * z / wt)  # noqa: E731
    xa = xs(1.2) - 0.01
    part.loft([[(xa, POOP - 0.01, z), (xa + 0.07, POOP - 0.01, z), (xa + 0.07, crest(z), z), (xa, crest(z), z)]
               for z in zt], "woodDark")
    part.sweep([(xa + 0.035, crest(z) + 0.01, z) for z in zt], X, 0.045, 0.011, "gold")


# ---------------------------------------------------------------- entry point


def build():
    """Add the cog's static meshes to the current scene and return the new objects."""
    hull, trim, rails, stern, glow = (_Part(n) for n in ("CogHull", "CogTrim", "CogRails", "CogStern", "CogWindows"))
    _hull(hull)
    _stem(hull)
    _sternpost(hull)
    _rudder(trim)
    _hull_details(trim, glow)
    _castles(rails, glow)
    _stern(stern, glow)
    return [p.emit() for p in (hull, trim, rails, stern, glow)]

"""Hafenkrone's Hanseatic customs house. Coordinates relative to the flagpole.

Design in game units (one tile = 1). The quay, flags, canopy, crane, people
and rigging have their own animations in threeModels.ts.
"""
from math import cos, sin, pi
import bmesh
import bpy
from mathutils import Vector

OAK, LIME, STONE, SLATE = "woodDark", "plasterPlain", "stoneMasonry", "stoneDark"
RED, COPPER, BRASS = "roofTerracotta", "copperPatina", "gold"
GLASS, BLUE = "windowGlow", "pennantBlue"


def part(name, paint, vertices, faces):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([(x - .2, .35 - z, y) for x, y, z in vertices], [], faces)
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(bpy.data.materials.get(paint) or bpy.data.materials.new(paint))
    bpy.context.collection.objects.link(bpy.data.objects.new(name, mesh))


def loft(name, paint, rings):
    n = len(rings[0])
    faces = [list(range(n)), list(range(n * (len(rings)-1), n * len(rings)))]
    for j in range(len(rings)-1):
        for i in range(n):
            a, b = j*n+i, j*n+(i+1)%n
            faces.append([a, b, b+n, a+n])
    part(name, paint, [v for ring in rings for v in ring], faces)


def box(name, paint, x, y, z, width, height, depth):
    loft(name, paint, [[(x+a*width/2, y+h, z+b*depth/2)
                        for a,b in [(-1,-1), (1,-1), (1,1), (-1,1)]]
                       for h in [-height/2, height/2]])


def beam(name, paint, a, b, thickness, sides=4):
    axis = (Vector(b) - Vector(a)).normalized()
    u = axis.cross(Vector((0,0,1)) if abs(axis.z)<.95 else Vector((1,0,0))).normalized()
    v = axis.cross(u)
    angles = [(i+.5)*2*pi/sides for i in range(sides)]
    loft(name, paint, [[Vector(p)+(u*cos(t)+v*sin(t))*thickness/(2*cos(pi/sides))
                        for t in angles] for p in (a,b)])


def lathe(name, paint, x, z, profile, n=8):
    angles = [(i+.5)*2*pi/n for i in range(n)]
    loft(name, paint, [[(x+r*cos(a), y, z+r*sin(a)) for a in angles]
                       for y,r in profile])


def relief(name, paint, outline, z, depth):
    loft(name, paint, [[(x,y,d) for x,y in outline] for d in (z, z+depth)])


def warehouse():
    box("Quay plinth", SLATE, 0,.50,0, 1.87,.12,1.46)
    box("Bonded stone", STONE, 0,.84,0, 1.78,.63,1.38)
    for x in (-.43,.43):
        # Semicircular, recessed timber loading doors with voussoirs.
        arch = [(x-.283,.45), (x+.283,.45)]
        arch.extend((x+.283*cos(i*pi/10), .825+.24*sin(i*pi/10)) for i in range(11))
        relief("Loading door", "woodPlank", arch, .685,.024)
        box("Meeting stile", OAK, x,.746,.72, .033,.58,.024)
        for side in (-1,1):
            box("Jamb", SLATE, x+.297*side,.642,.709, .065,.39,.052)
        for i in range(9):
            a, b = i*pi/9+.012, (i+1)*pi/9-.012
            relief("Arch stone", SLATE if i!=4 else LIME,
                   [(x+cos(t)*r,.82+.85*sin(t)*r) for t,r in
                    [(a,.27),(a,.34),(b,.34),(b,.27)]], .691,.06)
    # Landward gate with a covered gallery and a pair of tall windows.
    box("Oak frame", OAK, 0,.779,-.711, .62,.654,.07)
    box("Gate", "woodPlank", 0,.763,-.754, .528,.59,.041)
    box("Gate stile", OAK, 0,.765,-.78, .032,.6,.039)
    for side in (-1,1):
        box("Light reveal", SLATE, side*.588,.835,-.714, .29,.398,.067)
        box("Light", GLASS, side*.588,.847,-.75, .203,.31,.027)
        box("Mullion", OAK, side*.588,.847,-.776, .027,.315,.026)
        box("Hinge", OAK, 0,.763+side*.178,-.785, .484,.04,.019)
    box("Stone doorstep", STONE, 0,.485,-.857, .68,.069,.17)
    box("Projecting storey", LIME, 0,1.51,0, 1.87,.69,1.44)
    for y in (1.14,1.31,1.819):
        box("Tie beam", OAK, 0,y,0, 1.96,.07,1.53)
    for x in (-.93,-.33,.33,.93):
        for side in (-1,1):
            box("Post", OAK, x,1.49,.73*side, .065,.68,.07)
            beam("Knee brace", OAK, (x,1.53,.738*side),
                 (x-(.21 if x>0 else -.21),1.81,.738*side),.042)
    for side in (-1,1):
        for x in (-.62,0,.62):
            box("Window reveal", OAK, x,1.555,.733*side, .294,.37,.075)
            box("Honey glass", GLASS, x,1.56,.778*side, .226,.283,.027)
            box("Mullion", OAK, x,1.56,.796*side, .025,.32,.022)
            box("Transom", OAK, x,1.61,.798*side, .25,.022,.021)
            for s in (-1,1):
                box("Shutter", BLUE, x+s*.184,1.547,.773*side, .095,.32,.04)
        for z in (-.4,0,.4):
            box("Quay window", OAK, side*.94,1.56,z, .068,.36,.25)
            box("Glass", GLASS, side*.974,1.56,z, .03,.284,.19)
            box("Mullion", OAK, side*.99,1.56,z, .024,.3,.025)
            box("Post", OAK, side*.936,1.5,z+.197, .055,.66,.05)
            box("Cellar arch", SLATE, side*.897,.81,z, .036,.32,.224)
            box("Cellar light", GLASS, side*.922,.81,z, .022,.21,.128)


def roof():
    # Swept eaves with a rolled ridge and raking fascia boards.
    profile = [(-.953,1.83),(-.755,1.94),(-.095,2.77),(0,2.82),
               (.095,2.77),(.755,1.94),(.953,1.83)]
    loft("Tiled roof", RED,
         [[(x,y,z) for z,y in profile] + [(x,1.79,.953),(x,1.79,-.953)]
          for x in (-1.064,1.064)])
    beam("Ridge tiles", "roofCrimson", (-1.09,2.803,0),(1.09,2.803,0),.09,8)
    for s in (-1,1):
        box("Eave", OAK, 0,1.796,s*.93, 2.155,.068,.07)
        x = s*1.07
        loft("Limewashed gable", LIME, [[(d,1.828,-.81),(d,1.828,.81),(d,2.72,0)]
                                        for d in (s*1.058,x)])
        for k in (-1,1):
            beam("Verge", OAK, (x,1.87,k*.873),(x,2.798,0),.066)
            beam("Gable brace", OAK, (x,1.84,k*.51),(x,2.39,0),.047)
        box("King post", OAK,x,2.26,0, .058,.89,.06)
        box("Gable sill", OAK,x,2.127,0, .065,.053,1.15)
        for z in (-.16,.16):
            box("Attic light", GLASS,s*1.084,2.286,z, .027,.22,.123)
    # Keep the landward roof clear of the smoke stack and oriel.
    for x in (-.694,.694):
        box("Dormer", LIME, x,2.167,.609, .282,.28,.284)
        box("Dormer window", OAK, x,2.18,.756, .179,.198,.02)
        box("Glass", GLASS, x,2.18,.768, .105,.136,.013)
        loft("Dormer hood", COPPER, [[(x-.19,2.28,d),(x+.19,2.28,d),(x,2.476,d)]
                                      for d in (.26,.815)])
    box("Smoke stack", STONE, -.62,2.581,-.34, .191,.582,.182)
    box("Chimney lip", SLATE, -.62,2.841,-.34, .234,.08,.23)


def clock():
    # A stepped Flemish gable breaking the roofline above the loading bay.
    box("Clock bay", LIME, 0,2.065,.72, .724,.531,.267)
    for i, width in enumerate((.821,.624,.431,.229)):
        y = 2.32+.142*i
        box("Gable step", LIME, 0,y,.76, width,.156,.194)
        box("Copper drip edge", COPPER, 0,y+.08,.761, width+.051,.04,.235)
    for x in (-.342,.342):
        box("Clock pillar", OAK, x,2.111,.862, .051,.542,.056)
    box("Clock sill", OAK, 0,1.917,.86, .813,.059,.073)
    for paint,diameter,z in ((OAK,.532,.86),(BRASS,.485,.891),(BLUE,.414,.912)):
        beam("Dial", paint, (0,2.218,z-.024),(0,2.218,z+.015),diameter,20)
    for i in range(12):
        t = i*pi/6
        beam("Hour", BRASS, (.154*cos(t),2.218+.154*sin(t),.934),
             (.19*cos(t),2.218+.19*sin(t),.934),.019)
    lathe("Finial", BRASS, 0,.76, [(2.824,.036),(2.901,.052),(2.991,.005)])


def turret():
    x, z = .916,-.637
    lathe("Council oriel", LIME, x,z,[(1.54,.195),(1.8,.283),(2.715,.283)])
    for y in (1.89,2.259,2.621):
        lathe("Gallery stringcourse", OAK, x,z,[(y,.294),(y+.059,.305)])
    for i in range(8):
        t = i*pi/4
        def at(angle, radius, y):
            return (x+cos(angle)*radius, y, z+sin(angle)*radius)
        beam("Lantern pane", GLASS, at(t,.249,2.469), at(t,.277,2.469), .186)
        beam("Lantern rib", OAK, at(t+pi/8,.281,1.91), at(t+pi/8,.281,2.7),.043)
    lathe("Verdigris cupola", COPPER, x,z,
          [(2.66,.35),(2.725,.36),(2.802,.252),(2.962,.228),
           (3.08,.154),(3.165,.07),(3.324,.024)],12)
    lathe("Lantern finial", BRASS, x,z, [(3.295,.025),(3.35,.067),(3.415,.019),(3.521,.006)])


def build():
    warehouse()
    roof()
    clock()
    turret()

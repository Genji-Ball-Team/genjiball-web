# Builds public/fighter.glb: the fighter, skinned, with its sword and sheath.
# blender -b --factory-startup -P tools/fighter-model.py
#
# Everything is written in the game's axes: x is the fighter's left, y up, z ahead, metres, feet at the origin.
# The bones all point up and have no parents, so in the game each one is simply placed where a pose wants it (src/view/fighter.ts).
import math
import os

import bmesh
import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

# What a part is made of. model.ts holds the colours, in this order.
SUIT, PLATE, MAIN, CLOTH, LIGHT, STEEL, EDGE, WRAP = range(8)

SHOULDER, ELBOW, WRIST = 1.095, 0.86, 0.64
HIP, KNEE, ANKLE = 0.735, 0.405, 0.075
ARM_X, LEG_X = 0.165, 0.082
GRIP = 0.582
BONES = {"pelvis": (0, 0.78, 0), "chest": (0, 0.89, 0), "head": (0, 1.15, 0), "sword": (-ARM_X, GRIP, 0)}
for name, x in (("L", 1), ("R", -1)):
    BONES |= {
        f"shoulder{name}": (x * ARM_X, SHOULDER, 0), f"arm{name}": (x * ARM_X, SHOULDER, 0), f"fore{name}": (x * ARM_X, ELBOW, 0),
        f"hand{name}": (x * ARM_X, WRIST, 0), f"thigh{name}": (x * LEG_X, HIP, 0), f"shin{name}": (x * LEG_X, KNEE, 0),
        f"foot{name}": (x * LEG_X, ANKLE, 0),
    }
BONES |= {"clothA": (-0.09, 0.8, -0.03), "clothB": (-0.13, 0.63, -0.04), "sheath": (0.15, 0.83, 0.1)}

SLOPE = math.radians(35)
CUT = Vector((-math.sin(SLOPE), math.cos(SLOPE), 0))  # as seen from the front
CUT_BACK = Vector((math.sin(SLOPE), math.cos(SLOPE), 0))  # as seen from behind

parts = []  # (bmesh, kind, weights: point -> {bone: share})


def rigid(bone):
    return lambda p: {bone: 1}


of_sword = rigid("sword")  # these parts stay whole when the fighter is cut in two: their kind is 10 higher


def bend(upper, lower, at, soft):
    """From one bone to the next around a joint at height `at`."""
    def weights(p):
        t = min(1, max(0, (p.y - at) / soft * 0.5 + 0.5))
        t = t * t * (3 - 2 * t)
        return {upper: t, lower: 1 - t}
    return weights


def add(bm, kind, weights, bevel=0.0, angle=24, smooth=False):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bevel:
        # only the edges that show
        weight = bm.edges.layers.float.new("bevel_weight_edge")
        back = bm.verts.layers.float.get("back")
        for e in bm.edges:
            hidden = back and all(v[back] > 0.5 for v in e.verts)
            e[weight] = float(not hidden and len(e.link_faces) == 2 and e.calc_face_angle(0) > math.radians(angle))
    mesh = bpy.data.meshes.new("part")
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new("part", mesh)
    bpy.context.scene.collection.objects.link(obj)
    for f in mesh.polygons:
        f.use_smooth = True
    if bevel:
        m = obj.modifiers.new("bevel", "BEVEL")
        m.width, m.segments, m.limit_method, m.harden_normals = bevel, 1, "WEIGHT", True
    elif not smooth:
        mesh.set_sharp_from_angle(angle=math.radians(angle))
    parts.append((obj, kind, weights))
    return obj


def mirrored(rows):
    """Rows of points for x >= 0, from the middle out, to rows from side to side."""
    return [[(-x, y, z) for x, y, z in reversed(row[1:] if row[0][0] == 0 else row)] + list(row) for row in rows]


def sheet(rows, thick):
    """A plate: a grid of points, made `thick` towards its back."""
    bm = bmesh.new()
    layer = bm.verts.layers.float.new("back")
    grid = [[bm.verts.new(p) for p in row] for row in rows]
    for a, b in zip(grid, grid[1:]):
        for i in range(len(a) - 1):
            bm.faces.new((a[i], a[i + 1], b[i + 1], b[i]))
    bm.normal_update()
    # its back is towards the body
    if sum((f.normal.dot(f.calc_center_median() - plate_inside) for f in bm.faces)) < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
        bm.normal_update()
    front = list(bm.verts)
    backs = {v: bm.verts.new(v.co - v.normal * thick) for v in front}
    for v in backs.values():
        v[layer] = 1
    for f in list(bm.faces):
        bm.faces.new([backs[v] for v in reversed(f.verts)])
    for e in [e for e in bm.edges if len(e.link_faces) == 1 and e.verts[0] in backs and e.verts[1] in backs]:
        a, b = e.verts
        bm.faces.new((a, b, backs[b], backs[a]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


plate_inside = Vector((0, 1, 0))


def around(x, y, z):
    global plate_inside
    plate_inside = Vector((x, y, z))


def loft(rings, caps=True):
    bm = bmesh.new()
    grid = [[bm.verts.new(p) for p in ring] for ring in rings]
    n = len(grid[0])
    for a, b in zip(grid, grid[1:]):
        for i in range(n):
            bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
    if caps:
        bm.faces.new(grid[0])
        bm.faces.new(grid[-1])
    return bm


def oval(y, rx, rz, n=14, cx=0.0, cz=0.0, power=2.0, turn=0.0):
    """A ring at height y; a higher power is squarer."""
    ring = []
    for i in range(n):
        a = (i / n) * math.tau + turn
        c, s = math.cos(a), math.sin(a)
        r = (abs(c) ** power + abs(s) ** power) ** (-1 / power)
        ring.append((cx + c * r * rx, y, cz + s * r * rz))
    return ring


def tube(points, across, up, n=6):
    """A bar along `points`; `across` and `up` give its half sizes at each point as vectors."""
    return loft([[tuple(Vector(p) + a * math.cos(t) + u * math.sin(t)) for t in [(i + 0.5) / n * math.tau for i in range(n)]] for p, a, u in zip(points, across, up)])


def box(centre, size, turn=None):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    m = Matrix.Translation(centre) @ (turn or Matrix()).to_4x4() @ Matrix.Diagonal((*size, 1))
    bmesh.ops.transform(bm, matrix=m, verts=bm.verts)
    return bm


def sliced(bm, normal, point, keep):
    """The part of a solid on the side of the plane `normal` points to (keep 1) or the other one, closed again."""
    out = bm.copy()
    r = bmesh.ops.bisect_plane(out, geom=[*out.verts, *out.edges, *out.faces], plane_co=point, plane_no=normal, clear_outer=keep < 0, clear_inner=keep > 0)
    bmesh.ops.holes_fill(out, edges=[e for e in r["geom_cut"] if isinstance(e, bmesh.types.BMEdge)], sides=0)
    return out


def cut(bm, normal, point, gap, kind, weights, bevel, sink=0.004, below=None, **more):
    """A solid in two, with a slice of light a little sunk between the halves. `below` is what the lower half is made of."""
    normal, point = normal.normalized(), Vector(point)
    for side in (1, -1):
        add(sliced(bm, normal, point + normal * side * gap / 2, side), kind if side > 0 or below is None else below, weights, bevel, **more)
    inner = bm.copy()
    bmesh.ops.recalc_face_normals(inner, faces=inner.faces)
    inner.normal_update()
    moved = [(v, v.co - v.normal * sink) for v in inner.verts]
    for v, co in moved:
        v.co = co
    a = sliced(inner, normal, point - normal * gap * 0.6, 1)
    b = sliced(a, normal, point + normal * gap * 0.6, -1)
    for x in (inner, a, bm):
        x.free()
    add(b, LIGHT, weights)


def flip(rows):
    return [[(-x, y, z) for x, y, z in reversed(row)] for row in rows]


def body():
    torso = [
        (0.665, 0.05, 0.05, 0), (0.70, 0.115, 0.078, -0.004), (0.755, 0.138, 0.094, -0.01), (0.81, 0.122, 0.084, -0.006), (0.865, 0.098, 0.072, 0),
        (0.90, 0.096, 0.072, 0.002), (0.95, 0.11, 0.082, 0.002), (1.06, 0.146, 0.094, -0.003), (1.11, 0.128, 0.076, -0.008),
        (1.14, 0.07, 0.056, -0.006), (1.16, 0.045, 0.046, 0), (1.2, 0.042, 0.044, 0.006),
    ]
    def weights(p):
        if p.y > 1.13:
            t = min(1, (p.y - 1.13) / 0.05)
            return {"head": t, "chest": 1 - t}
        return bend("chest", "pelvis", 0.89, 0.12)(p)
    add(loft([oval(y, rx, rz, 14, cz=cz, power=2.3) for y, rx, rz, cz in torso]), SUIT, weights, smooth=True)
    for side, x in (("L", 1), ("R", -1)):
        arm = [
            (1.145, 0.024, 0.026, 0), (1.13, 0.045, 0.045, 0), (1.095, 0.054, 0.054, 0), (1.05, 0.05, 0.052, 0), (0.99, 0.043, 0.049, 0.002), (0.92, 0.037, 0.041, 0),
            (0.885, 0.034, 0.036, -0.002), (0.86, 0.034, 0.037, -0.003), (0.835, 0.035, 0.036, 0), (0.78, 0.035, 0.037, 0), (0.67, 0.026, 0.028, 0), (0.615, 0.022, 0.026, 0),
        ]
        def arm_weights(p, s=side):
            return bend(f"arm{s}", f"fore{s}", ELBOW, 0.07)(p) if p.y > 0.7 else bend(f"fore{s}", f"hand{s}", WRIST, 0.03)(p)
        add(loft([oval(y, rx, rz, 8, cx=x * ARM_X, cz=cz) for y, rx, rz, cz in arm]), SUIT, arm_weights, smooth=True)
        leg = [
            (0.80, 0.03, 0.04, 0, 0), (0.775, 0.058, 0.072, 0, 0), (0.735, 0.072, 0.086, 0.004, 0), (0.67, 0.072, 0.084, 0.006, 0.004), (0.58, 0.064, 0.074, 0.004, 0.006), (0.49, 0.053, 0.06, 0, 0.004),
            (0.435, 0.046, 0.051, 0, 0.004), (0.405, 0.045, 0.05, 0, 0.005), (0.375, 0.044, 0.048, 0, 0), (0.33, 0.044, 0.048, 0, -0.006), (0.12, 0.03, 0.033, 0, 0), (0.06, 0.03, 0.034, 0, 0),
        ]
        def leg_weights(p, s=side):
            if p.y > 0.6:
                return bend("pelvis", f"thigh{s}", 0.77, 0.08)(p)
            return bend(f"thigh{s}", f"shin{s}", KNEE, 0.09)(p)
        add(loft([oval(y, rx, rz, 10, cx=x * (LEG_X + cx), cz=cz) for y, rx, rz, cx, cz in leg]), SUIT, leg_weights, smooth=True)


def armour():
    chest = rigid("chest")
    around(0, 1.02, -0.02)
    front = mirrored([
        [(0, 1.108, 0.078), (0.058, 1.128, 0.068), (0.118, 1.115, 0.045)],
        [(0, 1.055, 0.122), (0.078, 1.058, 0.108), (0.152, 1.05, 0.038)],
        [(0, 0.99, 0.124), (0.066, 0.985, 0.108), (0.13, 0.965, 0.036)],
        [(0, 0.915, 0.095), (0.034, 0.925, 0.092), (0.082, 0.94, 0.072)],
    ])
    cut(sheet(front, 0.02), CUT, (0, 1.02, 0), 0.016, MAIN, chest, 0.004)
    around(0, 1.02, 0.03)
    back = mirrored([
        [(0, 1.128, -0.082), (0.06, 1.13, -0.078), (0.108, 1.118, -0.055)],
        [(0, 1.05, -0.122), (0.088, 1.055, -0.108), (0.152, 1.05, -0.05)],
        [(0, 0.965, -0.118), (0.068, 0.965, -0.104), (0.122, 0.96, -0.05)],
        [(0, 0.90, -0.092), (0.03, 0.905, -0.09), (0.07, 0.918, -0.074)],
    ])
    cut(sheet(back, 0.02), CUT_BACK, (0, 1.02, 0), 0.02, MAIN, chest, 0.004)
    # collar
    add(loft([oval(1.118, 0.088, 0.078, 10, cz=-0.004), oval(1.15, 0.066, 0.062, 10), oval(1.178, 0.064, 0.062, 10, cz=0.004), oval(1.172, 0.052, 0.05, 10, cz=0.004)]), PLATE, chest, angle=40)
    # shoulders: a small guard on the sword side, a big one on the other, its lower edge at the slope of the cut
    around(-0.13, 1.06, 0)
    small = [
        [(0.118, 1.146, 0.05), (0.112, 1.158, 0), (0.118, 1.146, -0.052)],
        [(0.182, 1.158, 0.066), (0.186, 1.176, 0), (0.182, 1.158, -0.068)],
        [(0.232, 1.105, 0.07), (0.244, 1.115, 0), (0.232, 1.105, -0.072)],
        [(0.236, 1.04, 0.05), (0.25, 1.015, 0), (0.236, 1.04, -0.052)],
    ]
    add(sheet(flip(small), 0.014), MAIN, rigid("shoulderR"), 0.004)
    around(0.13, 1.03, 0)
    under = [
        [(0.222, 1.115, 0.074), (0.234, 1.12, 0), (0.222, 1.115, -0.076)],
        [(0.25, 1.035, 0.08), (0.266, 1.03, 0), (0.252, 1.03, -0.082)],
        [(0.262, 0.995, 0.058), (0.278, 0.95, 0), (0.266, 0.912, -0.06)],
    ]
    add(sheet(under, 0.012), MAIN, rigid("shoulderL"), 0.004)
    cap = [
        [(0.112, 1.15, 0.056), (0.106, 1.164, 0), (0.112, 1.15, -0.058)],
        [(0.186, 1.168, 0.078), (0.192, 1.192, 0), (0.186, 1.168, -0.08)],
        [(0.248, 1.11, 0.092), (0.262, 1.118, 0), (0.248, 1.11, -0.094)],
        [(0.266, 1.062, 0.082), (0.284, 1.05, 0), (0.268, 1.036, -0.084)],
    ]
    add(sheet(cap, 0.014), MAIN, rigid("shoulderL"), 0.004)
    for side, x in (("L", 1), ("R", -1)):
        # forearm guard: six sides, a point over the elbow
        def ring(y, wide, deep, lift=0.0):
            return [(x * (ARM_X + a * wide), y + (lift if a > 0.6 else 0), b * deep) for a, b in ((1.08, 0), (0.5, 0.95), (-0.55, 0.85), (-0.95, 0), (-0.55, -0.85), (0.5, -0.95))]
        add(loft([ring(0.662, 0.034, 0.036), ring(0.69, 0.036, 0.038), ring(0.78, 0.05, 0.052), ring(0.826, 0.048, 0.05, 0.05)]), MAIN, rigid(f"fore{side}"), 0.0035)
        # shin guard with a point over the knee
        def shin(y, wide, deep, lift=0.0, z=0.0):
            return [(x * LEG_X + a * wide, y + lift * max(0, b), z + b * deep) for a, b in ((0, 1.12), (0.86, 0.5), (0.9, -0.42), (0.42, -0.95), (-0.42, -0.95), (-0.9, -0.42), (-0.86, 0.5))]
        add(loft([shin(0.092, 0.042, 0.046), shin(0.13, 0.042, 0.045), shin(0.29, 0.058, 0.064, 0, -0.006), shin(0.365, 0.054, 0.062, 0.085, 0.004)]), MAIN, rigid(f"shin{side}"), 0.004)
        # thigh plate, outside
        around(x * LEG_X, 0.62, 0)
        thigh = [
            [(0.108, 0.725, 0.102), (0.17, 0.735, 0.046), (0.174, 0.735, -0.045)],
            [(0.104, 0.64, 0.106), (0.17, 0.63, 0.05), (0.174, 0.63, -0.045)],
            [(0.105, 0.535, 0.088), (0.156, 0.515, 0.042), (0.158, 0.545, -0.034)],
        ]
        add(sheet(thigh if x > 0 else flip(thigh), 0.012), PLATE, rigid(f"thigh{side}"), 0.0035)
        boot(side, x)
        hand(side, x)
    # belt with a knot at the back
    add(loft([oval(0.80, 0.134, 0.1, 14, cz=-0.006, power=2.3), oval(0.815, 0.136, 0.102, 14, cz=-0.006, power=2.3), oval(0.85, 0.118, 0.092, 14, cz=-0.002, power=2.3), oval(0.862, 0.112, 0.086, 14, power=2.3)]), PLATE, rigid("pelvis"), angle=30)
    add(box((0, 0.826, 0.098), (0.05, 0.034, 0.016)), MAIN, rigid("pelvis"), 0.004)


def boot(side, x):
    cx, foot = x * LEG_X, rigid(f"foot{side}")
    def slice_(z, wide, high, low=0.014):
        return [(cx + a * wide, low + b * (high - low), z) for a, b in ((-0.9, 0), (-1, 0.45), (-0.55, 1), (0.55, 1), (1, 0.45), (0.9, 0))]
    add(loft([slice_(-0.062, 0.028, 0.07), slice_(-0.045, 0.036, 0.1), slice_(0.028, 0.039, 0.1), slice_(0.075, 0.042, 0.062), slice_(0.125, 0.04, 0.044), slice_(0.152, 0.026, 0.03)]), PLATE, foot, 0.004, angle=48)
    def sole(z, wide):
        return [(cx - wide, 0, z), (cx - wide, 0.016, z), (cx + wide, 0.016, z), (cx + wide, 0, z)]
    add(loft([sole(-0.07, 0.026), sole(-0.05, 0.038), sole(0.09, 0.046), sole(0.135, 0.042), sole(0.164, 0.022)]), WRAP, foot)


def hand(side, x):
    """A fist round a bar that runs ahead through GRIP."""
    cx, bone = x * ARM_X, rigid(f"hand{side}")
    # the back of the hand, from the wrist down over the knuckles
    def slab(y, out, wide, thick):
        return [(cx + x * (out + a * thick), y, b * wide) for a, b in ((0.5, 1), (0.5, -1), (-0.5, -1), (-0.5, 1))]
    add(loft([slab(0.645, 0.002, 0.026, 0.044), slab(0.622, 0.01, 0.036, 0.04), slab(0.592, 0.024, 0.042, 0.022), slab(0.566, 0.027, 0.04, 0.018)]), WRAP, bone, 0.005)
    add(box((cx + x * 0.037, 0.598, 0), (0.008, 0.042, 0.062), Matrix.Rotation(x * -0.16, 3, "Z")), MAIN, bone, 0.003)
    for i in range(4):
        z, long = 0.0315 - i * 0.021, (0.95, 1.0, 0.97, 0.88)[i]
        points, across, up = [], [], []
        for k in range(5):
            a = math.radians(10 - k * 60 * long)
            out = Vector((x * math.cos(a), math.sin(a), 0))
            points.append((cx + out.x * 0.0255, GRIP + out.y * 0.0255, z))
            across.append(out * 0.0095)
            up.append(Vector((0, 0, 0.0098)))
        add(tube(points, across, up, 4), WRAP, bone, angle=50)
    thumb = [(cx - x * 0.012, 0.628, 0.03), (cx - x * 0.026, 0.606, 0.044), (cx - x * 0.026, 0.584, 0.05), (cx - x * 0.014, 0.566, 0.051)]
    add(tube(thumb, [Vector((x * 0.011, 0.004, 0))] * 3 + [Vector((x * 0.007, 0.004, 0))], [Vector((0, 0.002, 0.011))] * 4, 6), WRAP, bone, smooth=True)


def head():
    bone = rigid("head")
    skull = [(1.168, 0.03, 0.036, -0.004), (1.185, 0.044, 0.052, -0.006), (1.23, 0.062, 0.074, -0.004), (1.28, 0.073, 0.086, -0.002), (1.33, 0.066, 0.078, -0.004), (1.36, 0.04, 0.05, -0.004)]
    add(loft([oval(y, rx, rz, 10, cz=cz, power=2.2) for y, rx, rz, cz in skull]), SUIT, bone, smooth=True)
    around(0, 1.24, -0.03)
    mask = mirrored([
        [(0, 1.322, 0.094), (0.04, 1.322, 0.084), (0.074, 1.32, 0.036)],
        [(0, 1.262, 0.106), (0.044, 1.264, 0.092), (0.082, 1.268, 0.03)],
        [(0, 1.21, 0.104), (0.034, 1.212, 0.088), (0.069, 1.216, 0.03)],
        [(0, 1.152, 0.072), (0.016, 1.158, 0.068), (0.04, 1.178, 0.036)],
    ])
    cut(sheet(mask, 0.014), CUT, (0, 1.248, 0), 0.02, PLATE, bone, 0.003, sink=0.003, below=MAIN)
    # the hat: the logo's disc, pulled up into a low cone, with the cut straight through it
    n, tilt = 32, Matrix.Translation((0, 1.3, 0)) @ Matrix.Rotation(math.radians(5), 4, "X") @ Matrix.Translation((0, -1.3, 0))
    outline = [(0.0, 1.448), (0.05, 1.434), (0.145, 1.374), (0.236, 1.312), (0.24, 1.304), (0.232, 1.299), (0.0, 1.372)]
    bm = bmesh.new()
    rings = [[bm.verts.new((r * math.sin(i / n * math.tau), y, r * math.cos(i / n * math.tau))) for i in range(n)] if r else [bm.verts.new((0, y, 0))] for r, y in outline]
    for a, b in zip(rings, rings[1:]):
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new([v for v in ((a[0], b[i], b[j]) if len(a) == 1 else (a[i], a[j], b[0]) if len(b) == 1 else (a[i], a[j], b[j], b[i]))])
    bmesh.ops.transform(bm, matrix=tilt, verts=bm.verts)
    along = math.radians(57)  # so that it climbs at about the logo's slope for someone a little above
    cut(bm, Vector((math.sin(along), 0, math.cos(along))), (0, 1.3, 0), 0.034, MAIN, bone, 0.0, sink=0.007, angle=30)


def cloth():
    """A panel over the sword-side hip, its hem at the slope of the cut."""
    def weights(p):
        t = min(1, max(0, (0.72 - p.y) / 0.16))
        return {"clothA": 1 - t, "clothB": t}
    around(0, 0.7, 0)
    angles = [60, 95, 130, 165, 200]
    def row(t):
        out = []
        for i, a in enumerate(angles):
            a, low = math.radians(a), 0.665 - i * 0.048
            y = 0.835 + (low - 0.835) * t
            r = 1 + 0.36 * t
            out.append((-math.sin(a) * 0.144 * r, y, math.cos(a) * 0.114 * r - 0.006 - 0.012 * t))
        return out
    add(sheet([row(t) for t in (0, 0.3, 0.6, 0.9)], 0.007), CLOTH, weights, 0.0, angle=50)
    add(sheet([row(t) for t in (0.9, 1.0)], 0.009), MAIN, weights, 0.0, angle=50)


def sword():
    """Along z from the grip; the edge faces down, the tip curves up."""
    bone, o = of_sword, Vector((-ARM_X, GRIP, 0))
    START, LONG, TIP = 0.072, 0.8, 0.075
    def curve(t):
        return 0.045 * t * t
    def section(t, high=1.0):
        # spine, flats, ridge, edge: a real blade's cross-section
        w, thick = (0.022 - 0.004 * t) * high, (0.0068 - 0.0016 * t) * (0.4 + 0.6 * high)
        spine = 0.022 - 0.004 * t
        c, z = curve(t), START + LONG * t
        low = spine - 2 * w
        return [Vector((0, c + spine, z)), Vector((thick, c + spine - w * 0.35, z)), Vector((thick * 1.05, c + spine - w * 0.95, z)), Vector((0, c + low, z)),
                Vector((-thick * 1.05, c + spine - w * 0.95, z)), Vector((-thick, c + spine - w * 0.35, z))]
    body_t = [i / 8 * (1 - TIP / LONG) for i in range(9)]
    rings = [section(t) for t in body_t] + [section(1 - TIP / LONG * 0.55, 0.8), section(1 - TIP / LONG * 0.2, 0.48), section(1.0, 0.1)]
    bm = bmesh.new()
    grid = [[bm.verts.new(o + p) for p in ring] for ring in rings]
    for a, b in zip(grid, grid[1:]):
        for i in range(6):
            bm.faces.new((a[i], a[(i + 1) % 6], b[(i + 1) % 6], b[i]))
    bm.faces.new(grid[0])
    bm.faces.new(grid[-1])
    # the ground edge is brighter than the flats
    edge = [f for f in bm.faces if len(f.verts) == 4 and min(v.co.y - o.y - curve((v.co.z - START) / LONG) for v in f.verts) < -0.004 and len({round(v.co.x, 6) for v in f.verts}) > 1]
    ground = bm.copy()
    bm.faces.index_update()
    edge = {f.index for f in edge}
    for part, dropped in ((bm, True), (ground, False)):
        part.faces.ensure_lookup_table()
        bmesh.ops.delete(part, geom=[f for f in part.faces if (f.index in edge) == dropped], context="FACES")
    add(bm, STEEL, bone, angle=12)
    add(ground, EDGE, bone, angle=60)
    def bar(z0, z1, wide, high, kind, bevel=0.0, n=8, mid=None):
        steps = [(z0, 1), (z1, 1)] if mid is None else [(z0, 1), ((z0 + z1) / 2, mid), (z1, 1)]
        add(loft([[tuple(o + Vector((math.cos((i + 0.5) / n * math.tau) * wide * k, math.sin((i + 0.5) / n * math.tau) * high * k, z))) for i in range(n)] for z, k in steps]), kind, bone, bevel)
    bar(0.066, 0.098, 0.0105, 0.0255, MAIN)  # collar of the blade
    # guard: the logo's disc again
    n = 20
    guard = loft([[tuple(o + Vector((math.cos(i / n * math.tau) * 0.045, math.sin(i / n * math.tau) * 0.047, z))) for i in range(n)] for z in (0.056, 0.066)])
    cut(guard, CUT, o, 0.011, PLATE, bone, 0.0, sink=0.002, angle=40)
    bar(0.046, 0.057, 0.0165, 0.021, MAIN)
    bar(-0.16, 0.048, 0.0135, 0.0185, WRAP, mid=0.92)
    bar(-0.18, -0.156, 0.0165, 0.021, MAIN, 0.004)
    # the diamonds a wrapped grip leaves open
    for side in (1, -1):
        bm = bmesh.new()
        for i in range(8):
            z = -0.142 + i * 0.0235
            bm.faces.new([bm.verts.new(o + Vector((side * out, y, z + d))) for y, d, out in ((0, -0.0085, 0.0131), (0.0088, 0, 0.0124), (0, 0.0085, 0.0131), (-0.0088, 0, 0.0124))])
        add(bm, MAIN, bone)


def sheath():
    """At the other hip, pointing back and down, as if the sword had just been drawn from it."""
    bone, start = rigid("sheath"), Vector(BONES["sheath"])
    ahead = Vector((0.1, -0.4, -0.9)).normalized()
    side = ahead.cross(Vector((0, 1, 0))).normalized()
    up = side.cross(ahead).normalized()
    if up.y < 0:
        up = -up
    def ring(t, wide=0.014, high=0.026):
        at = start + ahead * (0.8 * t) + up * (0.045 * t * t)
        return [tuple(at + side * math.cos((i + 0.5) / 8 * math.tau) * wide + up * math.sin((i + 0.5) / 8 * math.tau) * high) for i in range(8)]
    add(loft([ring(t) for t in (0.03, 0.25, 0.5, 0.75, 0.95)]), PLATE, bone, angle=50)
    add(loft([ring(t, 0.017, 0.029) for t in (0, 0.04)]), MAIN, bone, angle=50)
    add(loft([ring(t, 0.017, 0.029) for t in (0.17, 0.2)]), MAIN, bone, angle=50)
    add(loft([ring(0.93, 0.016, 0.028), ring(0.985, 0.016, 0.028), ring(1.0, 0.008, 0.016)]), MAIN, bone, angle=50)


def open_sky(tree, at, normal, far=0.16, rays=48):
    """How much of what a point faces is free, 0 to 1: shade for free."""
    x = normal.orthogonal().normalized()
    y, free = normal.cross(x), 0
    for i in range(rays):
        up, turn = math.sqrt(1 - (i + 0.5) / rays), i * 2.39996
        out = math.sqrt(1 - up * up)
        free += tree.ray_cast(at + normal * 0.002, normal * up + (x * math.cos(turn) + y * math.sin(turn)) * out, far)[0] is None
    return free / rays


def assemble():
    to_blender = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
    depsgraph = bpy.context.evaluated_depsgraph_get()
    done, counts, points, faces = [], {}, [], []
    meshes = [bpy.data.meshes.new_from_object(obj.evaluated_get(depsgraph), depsgraph=depsgraph) for obj, _, _ in parts]
    for mesh in meshes:
        faces += [[len(points) + i for i in f.vertices] for f in mesh.polygons]
        points += [v.co.copy() for v in mesh.vertices]
    tree = BVHTree.FromPolygons(points, faces)
    for (obj, kind, weights), mesh in zip(parts, meshes):
        final = bpy.data.objects.new("done", mesh)
        bpy.context.scene.collection.objects.link(final)
        mesh.attributes.new("_KIND", "FLOAT", "POINT").data.foreach_set("value", [
            kind + (10 if weights is of_sword else 0) + 0.98 * (1 if weights is of_sword else max(0.6 * (kind == WRAP), open_sky(tree, v.co, v.normal))) for v in mesh.vertices])
        for v in mesh.vertices:
            for bone, share in weights(v.co).items():
                if share > 0.001:
                    (final.vertex_groups.get(bone) or final.vertex_groups.new(name=bone)).add([v.index], share, "REPLACE")
        mesh.transform(to_blender)
        mesh.calc_loop_triangles()
        if os.environ.get("PARTS"):
            print("part", len(done), "kind", kind, len(mesh.loop_triangles))
        counts[kind] = counts.get(kind, 0) + len(mesh.loop_triangles)
        done.append(final)
        bpy.data.objects.remove(obj)
    print("triangles:", sum(counts.values()), counts)

    frame = bpy.data.armatures.new("bones")
    rig = bpy.data.objects.new("fighter", frame)
    bpy.context.scene.collection.objects.link(rig)
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    for name, at in BONES.items():
        bone = frame.edit_bones.new(name)
        bone.head = to_blender @ Vector(at)
        bone.tail = bone.head + Vector((0, 0, 0.1))
        bone.roll = 0
    bpy.ops.object.mode_set(mode="OBJECT")
    for obj in done:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = done[0]
    bpy.ops.object.join()
    whole = bpy.context.view_layer.objects.active
    whole.name = whole.data.name = "fighter"
    whole.data.materials.clear()
    whole.parent = rig
    whole.modifiers.new("bones", "ARMATURE").object = rig


bpy.ops.wm.read_factory_settings(use_empty=True)
body()
armour()
head()
cloth()
sword()
sheath()
assemble()
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public", "fighter.glb")
bpy.ops.export_scene.gltf(filepath=out, export_attributes=True, export_animations=False, export_texcoords=False, export_materials="NONE", export_yup=True)
print("bytes:", os.path.getsize(out))

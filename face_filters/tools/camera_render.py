"""The camera of the opening screen, modeled and rendered with Blender (Python 3.13: pip install bpy).

python camera_render.py camera.png 2400 1714 220     (output, width, height, quality; needs an NVIDIA RTX card)
The printed "seat" is the center of the lens in the picture: PHOTO.lens in js/opening3d.js.
"""
import bpy, sys, math, json, time
from math import sin, cos, pi, radians as rad
from mathutils import Matrix, Vector
from bpy_extras.object_utils import world_to_camera_view
OUT, W, H, SPP = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4])
CROP = [float(v) for v in sys.argv[5].split(',')] if len(sys.argv) > 5 else None
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene; col = sc.collection

# ---------- materials
def mat(name, color, metal=0., rough=.4, grain=None, bump=0., spec=.5, coat=0., **kw):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; b = nt.nodes['Principled BSDF']
    I = b.inputs; I['Base Color'].default_value = (*color, 1); I['Metallic'].default_value = metal; I['Roughness'].default_value = rough
    I['Specular IOR Level'].default_value = spec; I['Coat Weight'].default_value = coat; I['Coat Roughness'].default_value = .12
    for k, v in kw.items(): I[k.replace('_', ' ')].default_value = v
    L = nt.links
    if grain or bump:
        tc = nt.nodes.new('ShaderNodeTexCoord')
        n = nt.nodes.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = grain or 200; n.inputs['Detail'].default_value = 3
        L.new(tc.outputs['Object'], n.inputs['Vector'])
        if bump:
            bp = nt.nodes.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = bump; bp.inputs['Distance'].default_value = .004
            L.new(n.outputs[0], bp.inputs['Height']); L.new(bp.outputs[0], I['Normal'])
        # uneven roughness, like handled metal
        n2 = nt.nodes.new('ShaderNodeTexNoise'); n2.inputs['Scale'].default_value = 5; n2.inputs['Detail'].default_value = 6
        L.new(tc.outputs['Object'], n2.inputs['Vector'])
        r = nt.nodes.new('ShaderNodeMapRange'); r.inputs['From Min'].default_value = .3; r.inputs['From Max'].default_value = .7
        r.inputs['To Min'].default_value = rough * .95; r.inputs['To Max'].default_value = rough * 1.06
        L.new(n2.outputs[0], r.inputs[0]); L.new(r.outputs[0], I['Roughness'])
    return m
CHROME = mat('satin', (.50, .495, .485), 1, .27, 420, .16)
POLISH = mat('polished', (.74, .73, .71), 1, .13, 60, .02)
BLACK = mat('black paint', (.012, .012, .013), 0, .34, 240, .12, coat=.35)
MATTE = mat('matte black', (.006, .006, .006), 0, .62, 300, .1, spec=.3)
VOID = mat('void', (.001, .001, .001), 0, .9, spec=.0)
WHITE = mat('white ink', (.78, .77, .74), 0, .5)
AMBER = mat('amber ink', (.95, .52, .06), 0, .45)
RED = mat('red', (.55, .012, .01), 0, .25, coat=.8)
INK = mat('black ink', (.01, .01, .01), 0, .5)
def leather():
    m = mat('leather', (.014, .0135, .013), 0, .46, spec=.55); nt = m.node_tree; b = nt.nodes['Principled BSDF']; L = nt.links; N = nt.nodes.new
    tc = N('ShaderNodeTexCoord'); warp = N('ShaderNodeTexNoise'); warp.inputs['Scale'].default_value = 9; warp.inputs['Detail'].default_value = 4
    L.new(tc.outputs['Object'], warp.inputs['Vector'])
    add = N('ShaderNodeVectorMath'); add.operation = 'MULTIPLY_ADD'; add.inputs[1].default_value = (.035,) * 3
    L.new(warp.outputs[1], add.inputs[0]); L.new(tc.outputs['Object'], add.inputs[2])
    def cells(scale):
        v = N('ShaderNodeTexVoronoi'); v.feature = 'DISTANCE_TO_EDGE'; v.inputs['Scale'].default_value = scale; L.new(add.outputs[0], v.inputs['Vector'])
        r = N('ShaderNodeMapRange'); r.interpolation_type = 'SMOOTHERSTEP'; r.inputs['From Max'].default_value = .28; L.new(v.outputs[0], r.inputs[0]); return r
    a, c = cells(36), cells(80); mx = N('ShaderNodeMath'); mx.operation = 'MULTIPLY_ADD'; mx.inputs[1].default_value = .25
    L.new(c.outputs[0], mx.inputs[0]); L.new(a.outputs[0], mx.inputs[2])
    fine = N('ShaderNodeTexNoise'); fine.inputs['Scale'].default_value = 210; L.new(tc.outputs['Object'], fine.inputs['Vector'])
    m2 = N('ShaderNodeMath'); m2.operation = 'MULTIPLY_ADD'; m2.inputs[1].default_value = .22; L.new(fine.outputs[0], m2.inputs[0]); L.new(mx.outputs[0], m2.inputs[2])
    bp = N('ShaderNodeBump'); bp.inputs['Strength'].default_value = .7; bp.inputs['Distance'].default_value = .0085
    L.new(m2.outputs[0], bp.inputs['Height']); L.new(bp.outputs[0], b.inputs['Normal'])
    rr = N('ShaderNodeMapRange'); rr.inputs['To Min'].default_value = .62; rr.inputs['To Max'].default_value = .40; rr.inputs['From Max'].default_value = 1.3
    L.new(mx.outputs[0], rr.inputs[0]); L.new(rr.outputs[0], b.inputs['Roughness']); return m
LEATHER = leather()
def glass(name, film, ior=1.52, tint=(1, 1, 1), rough=0.):
    return mat(name, tint, 0, rough, spec=.5, Transmission_Weight=1., IOR=ior, Thin_Film_Thickness=film, Thin_Film_IOR=1.88)
G1, G2, G3 = glass('coating violet', 215), glass('coating amber', 330), glass('coating green', 470)
WINDOW = mat('window', (.008, .010, .016), 0, .02, spec=.8, coat=1, Thin_Film_Thickness=300, Thin_Film_IOR=1.9)
FROST = mat('frosted', (.35, .36, .36), 0, .35, spec=.6)

# ---------- shapes
def obj(name, verts, faces, m, parent=None, angle=32):
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces); me.validate(); me.update()
    import bmesh
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    me.shade_smooth(); me.set_sharp_from_angle(angle=rad(angle)); me.materials.append(m)
    o = bpy.data.objects.new(name, me); col.objects.link(o); o.parent = parent; return o
def bevel(o, w, seg=4, ang=30):
    b = o.modifiers.new('b', 'BEVEL'); b.width = w; b.segments = seg; b.limit_method = 'ANGLE'; b.angle_limit = rad(ang); b.harden_normals = True; b.miter_outer = 'MITER_ARC'
    return o
def prism(pts, z0, z1, m, parent=None, bev=0, name='prism', seg=4, ang=30, cap=True):
    n = len(pts); v = [(x, y, z0) for x, y in pts] + [(x, y, z1) for x, y in pts]
    f = ([tuple(range(n))[::-1], tuple(range(n, 2 * n))] if cap else []) + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    o = obj(name, v, f, m, parent); return bevel(o, bev, seg, ang) if bev else o
def rrect(cx, cy, w, h, r, k=14):
    p = []
    for sx, sy, a in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)):
        for i in range(k + 1):
            t = rad(a + 90 * i / k); p.append((cx + sx * (w / 2 - r) + r * cos(t), cy + sy * (h / 2 - r) + r * sin(t)))
    return p
def rounded(prof, c=.006):
    """round the corners of a profile"""
    out = [prof[0]]
    for a, p, b in zip(prof, prof[1:], prof[2:]):
        a, p, b = Vector(a), Vector(p), Vector(b); u, v = a - p, b - p; d = min(c, u.length * .45, v.length * .45)
        if u.length < 1e-6 or v.length < 1e-6: continue
        s, e = p + u.normalized() * d, p + v.normalized() * d
        for i in range(5): t = i / 4; out.append(tuple((1 - t) ** 2 * s + 2 * t * (1 - t) * p + t * t * e))
    return out + [prof[-1]]
def lathe(prof, m, parent=None, c=.006, n=256, name='lathe', angle=32):
    p = rounded(prof, c) if c else prof; k = len(p); v = []; f = []
    for r, z in p:
        for i in range(n): a = 2 * pi * i / n; v.append((r * cos(a), r * sin(a), z))
    for j in range(k - 1):
        for i in range(n): q = (i + 1) % n; f.append((j * n + i, j * n + q, (j + 1) * n + q, (j + 1) * n + i))
    return obj(name, v, f, m, parent, angle)
def knurl(r, d, n, z0, z1, m, parent=None, duty=.55, bev=.0035, cap=True):
    pts = []
    for i in range(n):
        for t, rr in ((0, r - d), (.12, r), (duty, r), (duty + .12, r - d)): a = 2 * pi * (i + t) / n; pts.append((rr * cos(a), rr * sin(a)))
    return prism(pts, z0, z1, m, parent, bev, 'knurl', 2, 25, cap)
def dome(r, z, sag, m, parent=None, thick=.05, n=128, back=None):
    """a glass element, from its rim: front bulges by sag, back by back"""
    R = (r * r + sag * sag) / (2 * abs(sag)); s = 1 if sag > 0 else -1
    front = [(r * i / 24, z + s * (math.sqrt(R * R - (r * i / 24) ** 2) - (R - abs(sag)))) for i in range(25)]
    b = -.3 * sag if back is None else back; Rb = (r * r + b * b) / (2 * abs(b)); sb = 1 if b > 0 else -1
    rear = [(r * i / 24, z - thick + sb * (math.sqrt(Rb * Rb - (r * i / 24) ** 2) - (Rb - abs(b)))) for i in range(24, -1, -1)]
    front[0] = (1e-5, front[0][1]); rear[-1] = (1e-5, rear[-1][1])
    return lathe(front + rear, m, parent, 0, n, 'glass', 60)
FONT = bpy.data.fonts.load('C:/Windows/Fonts/bahnschrift.ttf')
def text(s, size, mx, m, parent=None, ext=.0015):
    c = bpy.data.curves.new('t', 'FONT'); c.body = s; c.font = FONT; c.size = size; c.align_x = 'CENTER'; c.align_y = 'CENTER'; c.extrude = ext; c.materials.append(m)
    o = bpy.data.objects.new('t', c); col.objects.link(o); o.parent = parent; o.matrix_local = mx; return o
def around(s, size, r, deg, z, m, parent, flip=False):
    a = rad(deg); n = Vector((cos(a), sin(a), 0)); up = Vector((0, 0, -1 if flip else 1)); rt = up.cross(n)
    return text(s, size, Matrix.Translation(n * (r + .0008) + Vector((0, 0, z))) @ Matrix((rt, up, n)).transposed().to_4x4(), m, parent)
def cut(o, cutters):
    for c in cutters:
        b = o.modifiers.new('c', 'BOOLEAN'); b.operation = 'DIFFERENCE'; b.solver = 'EXACT'; b.object = c; c.hide_render = True; c.hide_viewport = False; c.display_type = 'WIRE'
def empty(loc, rot=(0, 0, 0), parent=None):
    e = bpy.data.objects.new('e', None); col.objects.link(e); e.location = loc; e.rotation_euler = rot; e.parent = parent; return e

root = empty((0, 0, 0))
D = .74; F = -D / 2; LX, LZ = .36, .97
front = lambda x, z, y=F: empty((x, y, z), (pi / 2, 0, 0), root)   # local z goes toward the viewer
top = lambda x, z, y=0: empty((x, y, z), (0, 0, 0), root)

# ---------- body
prism(rrect(0, 0, 3.44, D, .33), 0, .17, CHROME, root, .022, 'base')
prism(rrect(0, 0, 3.405, D - .035, .315), .165, 1.46, LEATHER, root, 0, 'leather')
prism(rrect(0, 0, 3.425, D - .015, .325), .168, .186, MATTE, root, .004)
prism(rrect(0, 0, 3.425, D - .015, .325), 1.432, 1.45, MATTE, root, .004)
plate = prism(rrect(0, 0, 3.44, D, .33), 1.445, 2.0, CHROME, root, 0, 'top')
hump = [(-.62, 1.9), (-.62, 1.96), (-.40, 2.215), (1.12, 2.215), (1.34, 1.96), (1.34, 1.9)]
h = obj('hump', [(x, F + .035, z) for x, z in hump] + [(x, -F - .06, z) for x, z in hump],
        [tuple(range(6)), tuple(range(6, 12))[::-1]] + [(i, i + 6, (i + 1) % 6 + 6, (i + 1) % 6) for i in range(6)], CHROME, root)
def hole(x, z, w, hh, r, depth, target):
    p = rrect(x, z, w, hh, r, 6); o = prism([(a, b) for a, b in p], -.1, depth, VOID, None); o.parent = root
    o.matrix_local = Matrix(((1, 0, 0, 0), (0, 0, 1, F), (0, 1, 0, 0), (0, 0, 0, 1))); return o
WIN = [(.98, 1.80, .46, .25), (.36, 1.81, .32, .19), (-.24, 1.80, .19, .15)]
cut(plate, [hole(x, z, w, hh, .03, .07, plate) for x, z, w, hh in WIN]); bevel(plate, .016, 4, 40); bevel(h, .03, 5, 20)
for i, (x, z, w, hh) in enumerate(WIN):
    e = front(x, z)
    rim = prism(rrect(0, 0, w - .004, hh - .004, .03, 6), -.075, -.012, BLACK, e, .006); inner = prism(rrect(0, 0, w - .05, hh - .05, .016, 6), -.2, .1, VOID, e); cut(rim, [inner])
    rim.modifiers.move(1, 0)
    if i == 1:
        for k in range(17): prism(rrect(-.12 + k * .015, 0, .011, hh - .05, .004, 3), -.06, -.032, FROST, e, .003, 'rib', 2)
        prism(rrect(0, 0, w - .05, hh - .05, .01, 3), -.07, -.055, FROST, e)
    else:
        prism(rrect(0, 0, w - .048, hh - .048, .016, 6), -.05, -.028, WINDOW, e, .004)
# fine line on the top plate
prism(rrect(0, 0, 3.4435, D + .0035, .3315), 1.545, 1.553, MATTE, root, 0)

# ---------- top controls
t = 2.0
e = top(-1.02, t, .02)   # shutter speeds
lathe([(0, 0), (.235, 0), (.235, .03), (0, .03)], POLISH, e); knurl(.225, .010, 84, .03, .15, CHROME, e)
lathe([(.223, .145), (.215, .162), (.15, .168), (.0001, .168)], CHROME, e, .004)
for i, s in enumerate(['1000', '500', '250', '125', '60', '30', '15', '8', '4', '2', '1', 'B']):
    a = 2 * pi * i / 12; text(s, .044, Matrix.Translation((.178 * sin(a), .178 * cos(a), .1685)) @ Matrix.Rotation(-a, 4, 'Z'), AMBER if s == '125' else INK, e, .0008)
lathe([(.1, .166), (.1, .186), (.0001, .186)], POLISH, e, .008)
e = top(-1.40, t, -.02)  # shutter button and film lever
lathe([(0, 0), (.20, 0), (.20, .045), (.17, .06), (.0001, .06)], CHROME, e); knurl(.135, .007, 60, .06, .125, POLISH, e)
lathe([(.128, .12), (.12, .13), (.085, .13), (.075, .118), (.0001, .112)], CHROME, e, .004); lathe([(.062, .10), (.062, .145), (.045, .152), (.0001, .146)], mat('button', (.93, .56, .07), 0, .28, coat=.8), e, .008)
lev = [(-.02, .17), (.12, .19), (.34, .23), (.50, .235), (.56, .19), (.50, .15), (.34, .145), (.14, .06), (.0, .1)]
prism(lev, .048, .078, CHROME, e, .010)
e = top(-.70, t, .16); lathe([(0, 0), (.06, 0), (.06, .02), (.045, .028), (.0001, .026)], WINDOW, e)
e = top(1.50 - .02, t, .0)   # rewind knob with its crank
lathe([(0, 0), (.175, 0), (.175, .025), (0, .025)], MATTE, e); knurl(.168, .009, 64, .025, .13, CHROME, e)
lathe([(.166, .125), (.158, .142), (.11, .146), (.10, .138), (.0001, .138)], CHROME, e, .004)
prism(rrect(-.03, 0, .24, .05, .024), .138, .16, POLISH, e, .006); k = empty((-.13, 0, .155), parent=e); lathe([(.0, 0), (.026, 0), (.026, .055), (.02, .062), (.0001, .062)], POLISH, k)
e = top(.36, 2.215, .03)   # flash shoe
for s in (-1, 1):
    prism(rrect(s * .165, 0, .03, .36, .006, 3), 0, .062, POLISH, e, .004); prism(rrect(s * .142, 0, .075, .36, .006, 3), .048, .066, POLISH, e, .004)
prism(rrect(0, 0, .33, .36, .01, 3), 0, .012, CHROME, e, .003); lathe([(0, .0), (.03, 0), (.03, .018), (.0001, .018)], POLISH, e, .003)

# ---------- front controls
def screw(x, z, r=.028, a=20, y=F):
    e = front(x, z, y); o = lathe([(r, -.01), (r, .004), (r * .7, .009), (.0001, .010)], POLISH, e, .002, 48); s = prism(rrect(0, 0, r * 1.7, .0065, .001, 2), .004, .03, VOID, e); s.rotation_euler[2] = rad(a); cut(o, [s])
for x, z, a in ((-1.33, .085, 20), (1.33, .085, 70), (-1.30, 1.50, 110), (1.36, 1.50, 40)): screw(x, z, .022, a)
e = front(-.80, 1.20, F + .016)  # self-timer
lathe([(.105, 0), (.105, .035), (.09, .045), (.0001, .045)], CHROME, e); lathe([(.07, .04), (.07, .085), (.055, .095), (.0001, .09)], POLISH, e, .008)
prism([(-.040, .0), (-.034, -.30), (-.02, -.335), (.02, -.335), (.034, -.30), (.040, .0), (.028, .04), (-.028, .04)], .045, .075, CHROME, e, .010)
e = front(-.60, .58, F + .016)   # lens release
lathe([(.10, 0), (.10, .03), (.08, .038), (.08, .02), (.0001, .02)], CHROME, e); lathe([(.066, .02), (.066, .085), (.052, .097), (.0001, .092)], POLISH, e, .008); lathe([(.024, .092), (.022, .0975), (.0001, .098)], RED, e, .002)
e = front(1.42, 1.2, F + .02); lathe([(.062, 0), (.062, .03), (.05, .036), (.032, .036), (.032, .0), (.0001, .0)], CHROME, e)
for s in (-1, 1):   # strap rings
    e = empty((s * 1.715, -.02, 1.60), (0, s * pi / 2, 0), root); lathe([(.075, -.03), (.075, .02), (.05, .03), (.0001, .03)], CHROME, e)
    bpy.ops.mesh.primitive_torus_add(major_radius=.085, minor_radius=.0125, major_segments=96, minor_segments=20); o = bpy.context.object
    o.data.materials.append(POLISH); o.data.shade_smooth(); o.parent = root; o.location = (s * 1.765, -.03, 1.53); o.rotation_euler = (rad(78), 0, rad(62 * s))
    bpy.ops.mesh.primitive_torus_add(major_radius=.034, minor_radius=.013, major_segments=64, minor_segments=16); o = bpy.context.object
    o.data.materials.append(POLISH); o.data.shade_smooth(); o.parent = root; o.location = (s * 1.765, -.02, 1.605); o.rotation_euler = (rad(90), 0, 0)

# ---------- lens (local z: out of the body)
E = front(LX, LZ, F)
lathe([(.80, -.03), (.80, .035), (.77, .055), (.6, .055)], CHROME, E, .008)
lathe([(.735, .05), (.735, .085), (.6, .085)], POLISH, E, .006)
for a in (45, 135, 225, 315): 
    q = empty((.77 * cos(rad(a)), .77 * sin(rad(a)), .05), parent=E); lathe([(.016, 0), (.016, .006), (.0001, .007)], POLISH, q, .002, 32)
lathe([(.675, .08), (.675, .235), (.5, .235)], BLACK, E)
q = empty((.768 * cos(rad(158)), .768 * sin(rad(158)), .053), (0, 0, 0), E); lathe([(.024, -.01), (.024, .006), (.016, .016), (.0001, .019)], RED, q, .003, 48)
for i, s in enumerate(['16', '11', '8', '4']):
    for g in (-1, 1): around(s, .05, .675, 104 + g * (30 - i * 7.2), .165, WHITE, E); 
for g in range(-4, 5):
    if g: around('|', .035, .675, 104 + g * 7.4, .213, WHITE, E)
q = empty((.676 * cos(rad(104)), .676 * sin(rad(104)), .195), (0, rad(90), rad(104)), E); lathe([(.016, -.01), (.016, .001), (.0001, .0012)], AMBER, q, 0, 32)
knurl(.722, .013, 96, .262, .478, BLACK, E, .52, .0035, False)
for z in (.237, .478): lathe([(.60, z), (.7245, z), (.7245, z + .024), (.60, z + .024)], BLACK, E, .006)
lathe([(.728, .355), (.728, .385), (.6, .385), (.6, .355), (.728, .355)], POLISH, E, .003)
lathe([(.69, .50), (.69, .66), (.5, .66)], BLACK, E)
for i, s in enumerate(['\u221e', '10', '5', '3', '2', '1.5', '1.2', '1', '0.9', '0.8', '0.7']): around(s, .066, .69, 118 + i * 17 - 40, .608, WHITE, E)
for i, s in enumerate(['\u221e', '30', '15', '10', '7', '5', '4', '3.5', '3', '2.6']): around(s, .052, .69, 122 + i * 17 - 40, .538, AMBER, E)
knurl(.7045, .008, 150, .674, .742, CHROME, E, .5, .002, False)
for z in (.662, .742): lathe([(.60, z), (.7065, z), (.7065, z + .012), (.60, z + .012)], POLISH, E, .003)
lathe([(.682, .75), (.682, .885), (.5, .885)], BLACK, E)
for i, s in enumerate(['1.4', '2', '2.8', '4', '5.6', '8', '11', '16']):
    around(s, .072, .682, 84 + i * 14, .832, AMBER if s == '5.6' else WHITE, E); around('|', .03, .682, 84 + i * 14, .775, WHITE, E)
lathe([(.665, .88), (.665, .905), (.655, .915), (.655, 1.045), (.645, 1.06), (.618, 1.06), (.610, 1.05)] + [p for k in range(9) for p in ((.610, 1.045 - k * .012), (.600, 1.039 - k * .012))] + [(.60, .925), (.585, .92)], BLACK, E, .0025)
lathe([(.656, 1.020), (.6585, 1.022), (.6585, 1.032), (.656, 1.034)], POLISH, E, .001)
lathe([(.60, .925), (.50, .885), (.490, .885), (.488, .86), (.47, .80)], MATTE, E, .003)
lathe([(.499, .886), (.4965, .8895), (.489, .8895), (.487, .884)], POLISH, E, .001)
# lettering of the front ring: only the optical data
def ring_text(s, size, mid, step):
    for i, ch in enumerate(s):
        if ch == ' ': continue
        a = rad(mid - (i - (len(s) - 1) / 2) * step); rh = Vector((cos(a), sin(a), 0)); nn = (rh * -.37 + Vector((0, 0, .93))).normalized(); rt = Vector((sin(a), -cos(a), 0)); up = nn.cross(rt)
        text(ch, size, Matrix.Translation(rh * .543 + Vector((0, 0, .9035)) + nn * .001) @ Matrix((rt, up, nn)).transposed().to_4x4(), WHITE, E, .0008)
ring_text('f = 50 mm', .058, 62, 5.6); ring_text('1 : 1.4', .058, 283, 5.6); ring_text('\u00d8 52', .058, 345, 5.6)
dome(.487, .862, .115, G1, E, .09, back=.05)
lathe([(.488, .86), (.47, .74), (.43, .73), (.43, .55), (.36, .53), (.36, .30), (.30, .28), (.30, .0), (.0001, .0)], VOID, E, .004)
for k in range(5): lathe([(.468 - .008 * k, .745 - .004 * k), (.455 - .008 * k, .742 - .004 * k), (.452 - .008 * k, .735 - .004 * k)], MATTE, E, 0)
dome(.43, .70, .07, G2, E, .07, back=-.06)
dome(.36, .50, -.05, G3, E, .05, back=.05)
# the diaphragm: ten blades
for i in range(10):
    a = 2 * pi * i / 10; pts = []
    for j in range(13): th = a + rad(-8 + 78 * j / 12); pts.append((.36 * cos(th), .36 * sin(th)))
    R = .245; b0, b1 = a + rad(62), a - rad(2); pts += [(R * cos(b0), R * sin(b0)), (R * cos((b0 + b1) / 2) * .97, R * sin((b0 + b1) / 2) * .97), (R * cos(b1), R * sin(b1))]
    o = prism(pts, 0, .002, mat('blade', (.03, .03, .034), .6, .38, spec=.4), E); o.location.z = .37 + .0012 * i; o.rotation_euler = (rad(.6), 0, 0)
dome(.29, .27, .08, G1, E, .05); dome(.25, .16, .10, G2, E, .05)

# ---------- set and light
root.rotation_euler = (0, 0, rad(27))
FLOOR = mat('floor', (.0055, .0055, .0062), 0, .34, spec=.32)
n = 24; prof = [(-14, 0)] + [(3.2 + 3 * sin(pi / 2 * i / n), 3 - 3 * cos(pi / 2 * i / n)) for i in range(n + 1)] + [(6.2, 14)]
v = [(s * 18, y, z) for y, z in prof for s in (-1, 1)]; obj('set', v, [(2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2) for i in range(len(prof) - 1)], FLOOR)
world = bpy.data.worlds.new('w'); sc.world = world; world.use_nodes = True; world.node_tree.nodes['Background'].inputs[0].default_value = (.010, .011, .014, 1); world.node_tree.nodes['Background'].inputs[1].default_value = .5
def light(loc, aim, size, power, color, spread=150, shape='RECTANGLE'):
    l = bpy.data.lights.new('l', 'AREA'); l.shape = shape; l.size, l.size_y = size; l.energy = power; l.color = color; l.spread = rad(spread)
    o = bpy.data.objects.new('l', l); col.objects.link(o); o.location = loc; o.rotation_euler = (Vector(aim) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); return o
light((-4.2, -4.6, 5.2), (0, 0, 1.1), (2.2, 2.0), 300, (.93, .97, 1))        # key, window-like
light((4.8, -3.4, 2.6), (.4, 0, 1.0), (.55, 3.4), 80, (1, .87, .70))         # warm strip on the right
light((-.6, 2.6, 5.6), (0, 0, 1.4), (5.2, .8), 420, (.92, .95, 1))          # hair light on the top
light((-5.2, 1.4, 2.2), (-1, 0, 1), (.6, 3.2), 230, (.6, .77, 1))         # cold edge on the left
light((1.0, -7.0, 4.6), (.3, -.5, 1.0), (2.4, 1.5), 60, (1, .97, .93))       # window in the lens
light((6.4, -6.0, 2.2), (.3, -.5, 1.0), (1.2, 1.2), 26, (1, .80, .55))
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); col.objects.link(cam); sc.camera = cam
cam.data.lens = 80; cam.data.sensor_width = 36
tgt = Vector((.10, -.25, 1.03)); dist = 11.6; el = rad(11); cam.location = tgt + Vector((0, -cos(el), sin(el))) * dist
cam.rotation_euler = (tgt - cam.location).to_track_quat('-Z', 'Y').to_euler()
foc = E.matrix_world @ Vector((0, 0, .9))

# ---------- render
r = sc.render; r.engine = 'CYCLES'; r.resolution_x, r.resolution_y = W, H; r.resolution_percentage = 100
p = bpy.context.preferences.addons['cycles'].preferences; p.compute_device_type = 'OPTIX'; p.get_devices()
for d in p.devices: d.use = d.type == 'OPTIX'
c = sc.cycles; c.device = 'GPU'; c.samples = SPP; c.use_adaptive_sampling = True; c.adaptive_threshold = .012; c.use_denoising = True; c.denoiser = 'OPENIMAGEDENOISE'
c.max_bounces = 14; c.transmission_bounces = 12; c.glossy_bounces = 8; c.sample_clamp_indirect = 6; c.caustics_refractive = True
bpy.context.view_layer.update()
E_w = E.matrix_world
cam.data.dof.use_dof = True; cam.data.dof.aperture_fstop = 9; cam.data.dof.focus_distance = (cam.matrix_world.inverted() @ (E_w @ Vector((0, 0, .75)))).z * -1
sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = 'AgX - Medium High Contrast'; sc.view_settings.exposure = .25
def px(v): q = world_to_camera_view(sc, cam, E_w @ Vector(v)); return (q.x * W, (1 - q.y) * H)
info = {'rim': px((0, 0, 1.06)), 'left': px((-.655, 0, 1.06)), 'right': px((.655, 0, 1.06)), 'up': px((0, .655, 1.06)), 'down': px((0, -.655, 1.06)), 'seat': px((0, 0, 1.12))}
print('INFO', json.dumps(info))
if CROP: r.use_border = True; r.use_crop_to_border = True; r.border_min_x, r.border_max_x = CROP[0], CROP[2]; r.border_min_y, r.border_max_y = 1 - CROP[3], 1 - CROP[1]
r.image_settings.file_format = 'PNG'; r.filepath = OUT; t0 = time.time(); bpy.ops.render.render(write_still=True); print('TIME', round(time.time() - t0))

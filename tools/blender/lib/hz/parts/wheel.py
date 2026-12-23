"""Parametric sports-car wheel: cast twin-spoke alloy rim (concave dish, crowned spokes, machined lip), tyre with a
real tread (circumferential + shoulder grooves as geometry) and raised sidewall lettering (normal map painted in UV
space), cross-drilled vented floating brake disc, monobloc caliper with logo, lug bolts, centre cap and valve.

    from hz.parts import wheel
    spec = wheel.WheelSpec(rim_in=19, rim_width_in=9, tyre_width_mm=245, aspect=35, caliper_color='#c3141b')
    w = wheel.build(spec, tex_dir=hz.paths.tmp('my_wheel_tex'))
    w['root'], w['spin'], w['caliper'], w['parts'] (name -> LOD0 object), w['lods'], w['materials']

Frame (Blender): axle = X, outer face +X (a right-hand wheel), centre at the origin, Z up, +Y forward. In three.js:
outer face +X, up +Y, forward -Z; roll the wheel by rotating `<name>_spin` about its local X (negative angle =
forward travel). Left-hand wheels: rotate the instance 180 deg about the vertical axis (lettering stays readable).

Hierarchy:  <name> (empty) -> <name>_spin (empty: rim, tyre, brake_disc, lug_bolts, centre_cap, valve_stem)
                           -> brake_caliper (does not spin)
LODs: rim/tyre/brake_disc are rebuilt at lower detail (detail 1..3, the right way for procedural parts);
brake_caliper uses hz.lod.make_lods (decimation). All parts switch at the same distances (wheel radius x 12/30/70).
"""
import math
from dataclasses import dataclass
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

from .. import bake, hardsurface as hs, lod, materials as M, mesh, paths, scene, shape2d, textures as T, uv
from ..shape2d import Circle, Line
from ..util import log, timer, warn

TAU = 2 * math.pi


@dataclass
class WheelSpec:
    name: str = 'wheel'
    rim_in: float = 19.0            # rim (bead seat) diameter, inches
    rim_width_in: float = 9.0       # rim width between flanges, inches
    tyre_width_mm: float = 245.0
    aspect: float = 35.0            # sidewall height as % of width
    et_mm: float = 45.0             # offset: hub mounting face outboard of the rim centre plane
    spoke_pairs: int = 5
    disc_mm: float = 370.0
    rim_color: str = '#3b3f45'      # gunmetal
    rim_metallic: float = 0.75
    rim_roughness: float = 0.34
    lip_color: str = '#e8e9eb'      # diamond-cut aluminium
    caliper_color: str = '#c3141b'
    caliper_angle_deg: float = 155.0  # around the axle in the YZ plane, from +Y (front) towards +Z (up)
    brand: str = 'MOSTLY'
    model: str = 'UPRIGHT SPORT'
    font_bold: str = 'C:/Windows/Fonts/ariblk.ttf'
    font_regular: str = 'C:/Windows/Fonts/arialbd.ttf'
    segments: int = 256
    tex_scale: float = 1.0
    lod_levels: int = 3             # extra LOD levels (0 = LOD0 only)
    bake_samples: int = 256


class _Dims:
    def __init__(self, s):
        inch = 0.0254
        self.Rb = s.rim_in * inch / 2                       # bead seat radius
        self.W = s.rim_width_in * inch                      # width between flange inner faces
        self.xo = self.W / 2                                # outer flange inner face
        self.ft = 0.0085                                    # flange axial thickness
        self.Rf = self.Rb + 0.0178                          # flange top
        self.Rw = self.Rb - 0.0215                          # drop-centre well
        self.tb = 0.0055                                    # barrel wall
        self.et = s.et_mm / 1000
        self.x_pad = self.et + 0.022                        # hub pad front face
        self.r_bore = 0.0335
        self.r_pad = 0.095
        self.r_li = self.Rb - 0.0153                        # lip inner edge (top of the dish)
        self.x_li = self.x_pad + 0.043                      # dish front at the lip
        self.x_front = self.xo + self.ft                    # lip front face
        self.S = s.tyre_width_mm / 1000
        self.H = self.S * s.aspect / 100
        self.Rt = self.Rb + self.H                          # tyre outer radius
        self.Th = min(self.S * 0.415, self.xo - 0.012)      # tread half width
        self.pcd_r = 0.065
        self.disc_r = s.disc_mm / 2000
        self.win_in = 0.100
        self.win_out = self.Rw - self.tb - 0.0018           # stay clear of the barrel underside

    def dish_x(self, r):
        s = min(max((r - self.r_pad) / (self.r_li - self.r_pad), 0.0), 1.0)
        return self.x_pad + (self.x_li - self.x_pad) * s ** 1.7

    def dish_back(self, r):
        s = min(max((r - self.r_pad) / (self.win_out + 0.002 - self.r_pad), 0.0), 1.0)
        return self.et + 0.002 + 0.020 * s * s


def _arc(cx, cr, rad, a0, a1, n):
    return [(cx + rad * math.cos(a0 + (a1 - a0) * i / n), cr + rad * math.sin(a0 + (a1 - a0) * i / n))
            for i in range(n + 1)]


def _boolean(obj, cutters, op='DIFFERENCE'):
    """Manifold solver (fast) with an EXACT fallback when the result looks wrong."""
    tool = scene.join(cutters, name=f'_{obj.name}_cut')
    before = len(obj.data.polygons)
    backup = obj.data.copy()
    try:
        hs.boolean(obj, tool, operation=op, solver='MANIFOLD', delete_cutter=False)
        ok = len(obj.data.polygons) > before * 0.5
    except Exception as e:  # noqa: BLE001
        warn(f'manifold boolean failed on {obj.name}: {e}')
        ok = False
    if not ok:
        warn(f'{obj.name}: falling back to EXACT boolean')
        obj.data = backup
        obj.modifiers.clear()
        hs.boolean(obj, tool, operation=op, solver='EXACT', delete_cutter=False)
    elif backup.users == 0:
        bpy.data.meshes.remove(backup)
    scene.delete(tool)


def _finish(obj, bevel_width, bevel_segments, angle=32):
    obj.data.shade_smooth()
    if bevel_segments > 0:
        hs.bevel(obj, width=bevel_width, segments=bevel_segments, angle=angle)
        hs.weighted_normal(obj, weight=50)
    else:
        mesh.smooth(obj, angle=angle)
        hs.weighted_normal(obj, weight=50)
    scene.apply_modifiers(obj)
    return obj


# ---------------------------------------------------------------------------------------------- rim
SPOKE = dict(r_h=0.075, r_s=0.235, hw_hub=0.0138, hw_rim=0.0094, delta=math.radians(7.0))


def _rim_profile(d, detail=0):
    n_dish = (24, 12, 7, 5)[detail]
    n_arc = (10, 6, 4, 3)[detail]
    P, lip = [], []

    def add(pts, is_lip=False):
        for p in pts:
            P.append(p)
            lip.append(is_lip)
    xb = d.x_pad + 0.0045                                   # raised boss around the centre cap
    add([(d.et + 0.002, d.r_bore), (xb - 0.0025, d.r_bore), (xb, d.r_bore + 0.0025), (xb, 0.0445),
         (xb - 0.0015, 0.0468), (d.x_pad + 0.0006, 0.0482), (d.x_pad, 0.0492), (d.x_pad, d.r_pad - 0.004)])
    for i in range(n_dish + 1):
        r = d.r_pad + (d.r_li - d.r_pad) * i / n_dish
        add([(d.dish_x(r), r)])
    # S-shaped step from the dish up to the lip ring
    add([(d.x_li + 0.0035, d.r_li + 0.0015), (d.x_li + 0.0075, d.r_li + 0.0035), (d.x_front - 0.0022, d.r_li + 0.0052)])
    add([(d.x_front - 0.0006, d.r_li + 0.0068), (d.x_front, d.r_li + 0.0090)], is_lip=True)
    add([(d.x_front, d.Rf - d.ft / 2)], is_lip=True)
    roll = _arc(d.xo + d.ft / 2, d.Rf - d.ft / 2, d.ft / 2, 0.0, math.pi, n_arc)[1:]
    add(roll[:max(1, int(len(roll) * 0.6))], is_lip=True)
    add(roll[max(1, int(len(roll) * 0.6)):])
    xo, Rb, Rw, Rf, ft = d.xo, d.Rb, d.Rw, d.Rf, d.ft
    add([(xo, Rb + 0.005), (xo - 0.0015, Rb + 0.0012), (xo - 0.005, Rb), (xo - 0.020, Rb - 0.0013),
         (xo - 0.0235, Rb - 0.0004), (xo - 0.0275, Rb - 0.0020), (xo - 0.039, Rw + 0.004), (xo - 0.045, Rw),
         (-0.015, Rw), (-0.022, Rw + 0.0025), (-xo + 0.042, Rb - 0.006), (-xo + 0.028, Rb - 0.0020),
         (-xo + 0.0235, Rb - 0.0004), (-xo + 0.020, Rb - 0.0013), (-xo + 0.005, Rb), (-xo + 0.0015, Rb + 0.0012),
         (-xo, Rb + 0.005)])
    add(_arc(-xo - ft / 2, Rf - ft / 2, ft / 2, 0.0, math.pi, n_arc))
    tb = d.tb
    add([(-xo - ft, Rb - 0.001), (-xo - ft + 0.004, Rb - tb), (-xo + 0.040, Rb - tb - 0.002),
         (-0.030, Rw - tb + 0.004), (-0.020, Rw - tb), (d.x_pad - 0.004, Rw - tb)])
    r0 = Rw - tb
    nb = (12, 6, 4, 3)[detail]
    for i in range(1, nb + 1):
        r = r0 - (r0 - d.r_pad) * i / nb
        add([(d.dish_back(r), r)])
    add([(d.et, d.r_pad - 0.004), (d.et, d.r_bore + 0.002)])
    return P, [1 if f else 0 for f in lip]


def _spoke(d, phi, sign, delta=None):
    delta = SPOKE['delta'] if delta is None else delta
    a = phi + sign * delta
    H = Vector((SPOKE['r_h'] * math.cos(phi), SPOKE['r_h'] * math.sin(phi)))
    P = Vector((SPOKE['r_s'] * math.cos(a), SPOKE['r_s'] * math.sin(a)))
    dv = (P - H).normalized()
    n = Vector((-dv.y, dv.x))
    hw0, hw1 = SPOKE['hw_hub'], SPOKE['hw_rim']
    left = (tuple(H + n * hw0), tuple((P + n * hw1) - (H + n * hw0)))
    right = (tuple(H - n * hw0), tuple((P - n * hw1) - (H - n * hw0)))
    return left, right, (H, P)


def _window_outlines(d, pairs, step=0.0012):
    outs = []
    for k in range(pairs):
        phi = math.pi / 2 + TAU * k / pairs
        phi2 = math.pi / 2 + TAU * (k + 1) / pairs
        A_l, A_r, _ = _spoke(d, phi, -1)
        B_l, B_r, _ = _spoke(d, phi, +1)
        A2_l, A2_r, _ = _spoke(d, phi2, -1)
        mid = (phi + phi2) / 2
        rin = (d.win_in + d.win_out) / 2
        inside = (rin * math.cos(mid), rin * math.sin(mid))
        L1 = Line(B_l[0], B_l[1], inside=inside)
        L2 = Line(A2_r[0], A2_r[1], inside=inside).reversed()
        outs.append(shape2d.filleted_outline([L1, Circle(d.win_out, inside=True), L2, Circle(d.win_in, inside=False)],
                                             [0.0065, 0.0065, 0.013, 0.013], step=step))
        inside_s = (0.19 * math.cos(phi), 0.19 * math.sin(phi))
        LA = Line(A_l[0], A_l[1], inside=inside_s)
        LB = Line(B_r[0], B_r[1], inside=inside_s).reversed()
        outs.append(shape2d.filleted_outline([LA, Circle(d.win_out, inside=True), LB], [0.0045, 0.0045, 0.0035],
                                             step=step * 0.85))
    return outs


def _crown_spokes(rim, d, pairs, height=0.0024):
    """Raise the front face of every spoke into a soft crown (highest on the centreline, zero at the edges), so the
    spokes catch a highlight along their length like a real cast wheel."""
    lines = []
    for k in range(pairs):
        phi = math.pi / 2 + TAU * k / pairs
        for sign in (-1, 1):
            lines.append(_spoke(d, phi, sign)[2])
    hw0, hw1 = SPOKE['hw_hub'], SPOKE['hw_rim']
    bm = mesh.bm_of(rim)
    for v in bm.verts:
        y, z = v.co.y, v.co.z
        r = math.hypot(y, z)
        if r < d.r_pad - 0.002 or r > d.win_out + 0.006 or abs(v.co.x - d.dish_x(r)) > 0.0012:
            continue
        p = Vector((y, z))
        best = 9.0
        for H, P in lines:
            seg = P - H
            t = min(max((p - H).dot(seg) / seg.length_squared, 0.0), 1.0)
            best = min(best, (p - (H + seg * t)).length / (hw0 + (hw1 - hw0) * t))
        if best < 1.0:
            ramp = float(T.smoothstep(d.r_pad, d.r_pad + 0.014, r) * (1 - T.smoothstep(d.win_out - 0.006, d.win_out + 0.004, r)))
            v.co.x += height * (1 - best * best) * ramp
    mesh.write(bm, rim)


def build_rim(s, d, mats, coll, detail=0, name='rim'):
    prof, seg_mats = _rim_profile(d, detail)
    segs = (s.segments, s.segments // 2, max(48, s.segments // 4), max(40, s.segments // 6))[detail]
    paint = mats['rim_paint'] if detail == 0 else mats['rim_paint_lod']
    rim = mesh.revolve(prof, segs, axis='X', name=name, closed=True, mats=seg_mats, uv_u=1.0, collection=coll,
                       materials=[paint, mats['rim_lip']])
    step = (0.0012, 0.0025, 0.005, 0.009)[detail]
    cutters = [mesh.prism(o, d.et - 0.012, d.x_front + 0.03, axis='X', name=f'_win{i}', collection=coll)
               for i, o in enumerate(_window_outlines(d, s.spoke_pairs, step))]
    if detail <= 2:
        for k in range(s.spoke_pairs):
            a = math.pi / 2 + TAU * (k + 0.5) / s.spoke_pairs
            cutters.append(mesh.cylinder(0.0122, 0.06, (32, 16, 10)[detail], axis='X', name=f'_lug{k}', collection=coll,
                                         center=(d.x_pad, d.pcd_r * math.cos(a), d.pcd_r * math.sin(a))))
    _boolean(rim, cutters)
    if detail <= 1:
        _crown_spokes(rim, d, s.spoke_pairs)
    return _finish(rim, 0.0016, (3, 2, 1, 0)[detail])


# ---------------------------------------------------------------------------------------------- tyre
def _tyre_profile(d, detail=0):
    xo, Rb, Rf, Rt, Th = d.xo, d.Rb, d.Rf, d.Rt, d.Th
    side = [(xo - 0.004, Rb + 0.001), (xo + 0.0004, Rb + 0.004), (xo + 0.0004, Rf - 0.003), (xo + 0.004, Rf + 0.0015),
            (xo + 0.0095, Rf + 0.0035), (xo + 0.0125, Rf + 0.0065), (xo + 0.0130, Rf + 0.0095),
            (xo + 0.0117, Rf + 0.0125), (xo + 0.0098, Rf + 0.0150)]
    h0 = Rf + 0.016
    span = (Rt - 0.0115) - h0
    xs_max = d.S / 2 - 0.002
    for t in (0.0, 0.18, 0.36, 0.54, 0.70, 0.84, 0.94, 1.0):
        side.append((xs_max - 0.010 * t ** 2.2 - 0.0012 * (1 - t) ** 3, h0 + span * t))
    sx, _ = side[-1]
    side += [(sx - 0.0035, Rt - 0.0068), (Th + 0.0025, Rt - 0.0035), (Th, Rt - 0.0016)]
    scale = Th / 0.101
    grooves = [(gx * scale, gw) for gx, gw in ((0.058, 0.0105), (0.019, 0.0125), (-0.021, 0.0125), (-0.061, 0.0100))]
    if detail >= 3:
        grooves = []
    depth = 0.0078
    step = (0.006, 0.010, 0.016, 0.04)[detail]

    def crown(x):
        return Rt - 0.0016 * (x / Th) ** 2
    tread = []
    edges = [Th]
    for gx, gw in grooves:
        edges += [gx + gw / 2, gx - gw / 2]
    edges.append(-Th)
    for i in range(0, len(edges), 2):
        a, b = edges[i], edges[i + 1]
        n = max(2 if detail < 3 else 4, int((a - b) / step))
        for j in range(n + 1):
            if i == 0 and j == 0:
                continue  # tread edge already in `side`
            x = a - (a - b) * j / n
            tread.append((x, crown(x)))
        if i + 2 < len(edges):
            top = crown(b)
            c = edges[i + 2]
            tread += [(b - 0.0006, top - depth + 0.0016), (b - 0.0016, top - depth + 0.0002),
                      (c + 0.0016, top - depth + 0.0002), (c + 0.0006, top - depth + 0.0016)]
    tread.pop()  # -Th comes with the mirrored shoulder
    inner = [(-x, r) for x, r in reversed(side)]
    liner = [(-xo + 0.012, Rb + 0.012), (-Th - 0.004, Rt - 0.027), (-Th + 0.014, Rt - 0.0145),
             (Th - 0.014, Rt - 0.0145), (Th + 0.004, Rt - 0.027), (xo - 0.012, Rb + 0.012)]
    pts = side + tread + inner + liner

    def lengths(seq, start):
        out = [0.0]
        prev = start
        for p in seq:
            out.append(out[-1] + math.dist(prev, p))
            prev = p
        return out
    # explicit V layout: outer sidewall 0..0.5 (lettering), tread 0.5..0.9, inner sidewall 0.9..0.99, liner 0.99..1
    L_side = lengths(side[1:], side[0])
    v = [0.5 * x / L_side[-1] for x in L_side]
    L_tread = lengths(tread + [inner[0]], side[-1])
    v += [0.5 + 0.4 * x / L_tread[-1] for x in L_tread[1:-1]]
    L_inner = lengths(inner[1:], inner[0])
    v += [0.9 + 0.09 * x / L_inner[-1] for x in L_inner]
    v += [0.99 + 0.01 * (i + 1) / len(liner) for i in range(len(liner))]
    return pts, v, side


def _tread_cutters(d, coll, count=64):
    """Angled shoulder grooves (open into the outer circumferential grooves, running out over the shoulders) and
    short blind sipes in the centre ribs, as twisted boxes."""
    bm = bmesh.new()
    Rt = d.Rt

    def box(x0, x1, theta0, slant, width, r_in0, r_in1, r_out):
        xm = (x0 + x1) / 2
        vs = []
        for x, rin in ((x0, r_in0), (x1, r_in1)):
            th = theta0 + (x - xm) * slant / Rt          # slant: circumferential metres per lateral metre
            for side in (-1, 1):
                a = th + side * width / (2 * Rt)
                for r in (rin, r_out):
                    vs.append(bm.verts.new((x, r * math.cos(a), r * math.sin(a))))

        def q(xi, si, ri):
            return vs[xi * 4 + si * 2 + ri]
        for f in ([q(0, 0, 0), q(0, 1, 0), q(0, 1, 1), q(0, 0, 1)], [q(1, 0, 0), q(1, 0, 1), q(1, 1, 1), q(1, 1, 0)],
                  [q(0, 0, 0), q(0, 0, 1), q(1, 0, 1), q(1, 0, 0)], [q(0, 1, 0), q(1, 1, 0), q(1, 1, 1), q(0, 1, 1)],
                  [q(0, 0, 0), q(1, 0, 0), q(1, 1, 0), q(0, 1, 0)], [q(0, 0, 1), q(0, 1, 1), q(1, 1, 1), q(1, 0, 1)]):
            bm.faces.new(f)
    depth = 0.0078
    s = d.Th / 0.101
    for i in range(count):
        th = TAU * i / count
        box(0.058 * s + 0.003, d.Th + 0.030, th, 0.35, 0.0048, Rt - depth + 0.0002, Rt - 0.020, Rt + 0.02)
        box(-d.Th - 0.030, -0.061 * s - 0.003, th + TAU / count / 2, -0.30, 0.0045, Rt - 0.020, Rt - depth + 0.0002,
            Rt + 0.02)
        box(-0.021 * s + 0.0055, -0.021 * s + 0.0160, th + TAU / count * 0.25, 0.6, 0.0018, Rt - 0.0045, Rt - 0.0045,
            Rt + 0.02)
        box(0.019 * s + 0.0060, 0.019 * s + 0.0165, th + TAU / count * 0.75, 0.6, 0.0018, Rt - 0.0045, Rt - 0.0045,
            Rt + 0.02)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    uvl = mesh.uv_layer(bm)
    for f in bm.faces:
        for l in f.loops:
            l[uvl].uv = (0.5, 0.95)  # a flat region of the tyre normal map
    return mesh.to_object(bm, '_tread_cut', collection=coll)


def tyre_maps(s, d, tex_dir):
    """Sidewall lettering, framing rings and bead serrations painted straight into the tyre's UV space (revolve UVs
    are analytic: u = angle / 180 deg, v = position along the profile), converted to a normal map + ORM."""
    _, v_all, side = _tyre_profile(d, 0)
    W, H = int(4096 * s.tex_scale), int(1024 * s.tex_scale)
    r_s = np.array([p[1] for p in side], np.float32)
    v_s = np.array(v_all[:len(side)], np.float32)

    def v_of_r(r):
        return float(np.interp(r, r_s, v_s))
    rmid = (d.Rf + 0.016 + d.Rt - 0.0115) / 2
    ppm_v = (v_of_r(rmid + 0.006) - v_of_r(rmid - 0.006)) / 0.012 * H     # pixels per metre, radially
    ppm_u = W / (math.pi * rmid)                                            # pixels per metre, around
    letters = np.zeros((H, W), np.float32)
    items = [(s.brand, s.font_bold, 0.024, 90),
             (s.model, s.font_bold, 0.0105, 90 - 47),
             (f'{int(s.tyre_width_mm)}/{int(s.aspect)} ZR{int(s.rim_in)} 97Y', s.font_regular, 0.0105, 90 + 45),
             ('RACE COMPOUND  -  TUBELESS', s.font_regular, 0.0062, 90 + 76),
             ('DOT HZ26 4426', s.font_regular, 0.0062, 90 - 78)]
    for txt, font, size, theta in items:
        font = font if font and Path(font).exists() else None
        mask, _ = T.text_mask(txt, size=size, ppm=ppm_v, font=font, pad=3)
        mh, mw = mask.shape
        mask = T.resample(mask, max(1, int(round(mw * ppm_u / ppm_v))), mh)[:, ::-1]   # reads towards -u
        T.paste(letters, mask, theta / 180.0 * W, (1.0 - v_of_r(rmid)) * H)
    rows = np.arange(H, dtype=np.float32)
    v_row = 1.0 - (rows + 0.5) / H
    r_row = np.interp(v_row, v_s, r_s)                            # radius of every texture row on the outer side
    on_side = (v_row <= v_s[-1]).astype(np.float32)
    rings = np.zeros(H, np.float32)
    for rr in (rmid - 0.0178, rmid + 0.0178):
        rings = np.maximum(rings, np.exp(-((r_row - rr) / 0.00042) ** 2))
    r0, r1 = d.Rf + 0.0165, d.Rf + 0.0215                         # serrated band above the rim protector
    serr = np.where((r_row > r0) & (r_row < r1), 0.5 + 0.5 * np.sin((r_row - r0) / 0.0007 * TAU), 0.0)
    serr = serr * T.smoothstep(r0, r0 + 0.0008, r_row) * (1 - T.smoothstep(r1 - 0.0008, r1, r_row))
    rings *= on_side
    serr *= on_side
    lettering = T.smoothstep(0.15, 0.85, T.blur(letters, 1.1, wrap=(True, False)))
    height = lettering * 0.0006 + rings[:, None] * 0.00032 + serr[:, None] * 0.00012
    nrm = T.height_to_normal(height, texel_m=(1.0 / ppm_u, 1.0 / ppm_v), wrap=(True, False))
    T.save_png(nrm, tex_dir / 'tyre_normal.png')
    ones = np.ones((1, W), np.float32)
    m = T.resample(np.maximum(lettering, rings[:, None] * ones), W // 2, H // 2)
    sb = T.resample(serr[:, None] * ones, W // 2, H // 2)
    noise = T.fbm(W // 2, H // 2, scale=48, octaves=4, seed=5)
    rough = 0.88 - 0.25 * m + 0.04 * sb + 0.05 * (noise - 0.5)
    T.save_png(T.pack_orm(1.0, rough, 0.0), tex_dir / 'tyre_orm.png')


def build_tyre(s, d, mats, coll, detail=0, name='tyre'):
    prof, vlist, _ = _tyre_profile(d, detail)
    segs = (s.segments + 32, (s.segments + 32) // 2, max(64, s.segments // 3), max(40, s.segments // 6))[detail]
    tyre = mesh.revolve(prof, segs, axis='X', name=name, closed=True, uv_u=2.0, uv_v=vlist, collection=coll,
                        materials=[mats['tyre_rubber']])
    if detail <= 1:
        _boolean(tyre, [_tread_cutters(d, coll, 64)])
    mesh.smooth(tyre, angle=38)
    return tyre


# ---------------------------------------------------------------------------------------------- brakes
def build_disc(s, d, mats, coll, detail=0, name='brake_disc'):
    R = d.disc_r
    r_in = 0.118 * R / 0.185
    x_out, x_in = d.et - 0.035, d.et - 0.067             # friction ring faces (outer plate face, inner plate face)
    ring_prof = [(x_in, r_in), (x_in, R - 0.0012), (x_in + 0.0012, R), (x_out - 0.0012, R), (x_out, R - 0.0012),
                 (x_out, r_in)]
    ring = mesh.revolve(ring_prof, (192, 96, 64, 32)[detail], axis='X', name=name, closed=True, collection=coll)
    cut = []
    if detail <= 1:
        gap0, gap1 = x_in + 0.011, x_out - 0.011
        for k in range(36):
            a0, a1 = TAU * k / 36 + 0.012, TAU * (k + 1) / 36 - 0.012
            outline = [(r * math.cos(a), r * math.sin(a)) for r, a in
                       [(r_in + 0.003, a0 + j * (a1 - a0) / 8) for j in range(9)] +
                       [(R + 0.01, a1 - j * (a1 - a0) / 8) for j in range(9)]]
            cut.append(mesh.prism(outline, gap0, gap1, axis='X', name=f'_vent{k}', collection=coll))
        for row, rr in enumerate((r_in + 0.017, r_in + 0.033, r_in + 0.049)):
            for k in range(24):
                a = TAU * k / 24 + math.radians(4.2) * row + math.radians(3)
                cut.append(mesh.cylinder(0.0034, 0.08, (16, 8)[detail], axis='X', name=f'_hole{row}_{k}',
                                         collection=coll, center=((x_in + x_out) / 2, rr * math.cos(a), rr * math.sin(a))))
        _boolean(ring, cut)
    hx1 = d.et
    hat_prof = [(hx1, 0.036), (hx1, 0.096), (hx1 - 0.002, 0.100), (x_out + 0.004, 0.100), (x_out - 0.002, r_in - 0.006),
                (x_out - 0.008, r_in - 0.006), (x_out - 0.008, r_in - 0.012), (hx1 - 0.006, 0.094), (hx1 - 0.006, 0.036)]
    hat = mesh.revolve(hat_prof, (160, 80, 48, 32)[detail], axis='X', name=f'_{name}_hat', closed=True, collection=coll)
    parts = [(ring, 0), (hat, 1)]
    if detail <= 1:
        holes = []
        for k in range(s.spoke_pairs):
            a = math.pi / 2 + TAU * (k + 0.5) / s.spoke_pairs
            holes.append(mesh.cylinder(0.0075, 0.03, (24, 12)[detail], axis='X', name=f'_hb{k}', collection=coll,
                                       center=(hx1, d.pcd_r * math.cos(a), d.pcd_r * math.sin(a))))
        _boolean(hat, holes)
        bob = []
        rb = r_in - 0.0045
        for k in range(10):
            a = TAU * k / 10 + 0.15
            bob.append(mesh.cylinder(0.0055, 0.016, (20, 10)[detail], axis='X', name=f'_bob{k}', collection=coll,
                                     center=(x_out - 0.004, rb * math.cos(a), rb * math.sin(a))))
        parts.append((scene.join(bob, name=f'_{name}_bobbins'), 2))
    slots = [mats['brake_disc_iron'], mats['brake_disc_hat'], mats['brake_disc_bobbin']]
    for o, slot in parts:
        M.set_all(o, slots, slot)
    disc = scene.join([o for o, _ in parts], name=name)
    _finish(disc, 0.0008, (2, 1, 0, 0)[detail], angle=35)
    uv.box_project(disc, tile=2 * (R + 0.005), offset=(0.5, 0.5))
    return disc


def disc_textures(d, tex_dir, size=1024):
    """Machined friction faces: concentric ring heights (normal map), polished band roughness, iron vs oxidised
    edge colour. Planar (box-projected) UVs over the disc's diameter."""
    R = d.disc_r
    span = 2 * (R + 0.005)
    ys, xs = np.mgrid[0:size, 0:size].astype(np.float32)
    px = span / size
    rx = (xs + 0.5) * px - span / 2
    ry = (ys + 0.5) * px - span / 2
    r = np.sqrt(rx * rx + ry * ry)
    bins = np.random.default_rng(7).normal(0, 1, 4000).astype(np.float32)
    bins = np.convolve(bins, np.ones(3) / 3, mode='same')
    rings = bins[np.clip((r / 0.00025).astype(int), 0, len(bins) - 1)]
    r_in = 0.118 * R / 0.185
    band = T.smoothstep(r_in + 0.002, r_in + 0.006, r) * (1 - T.smoothstep(R - 0.006, R - 0.002, r))
    T.save_png(T.height_to_normal(rings * 6e-6 * band, texel_m=(px, px), wrap=(False, False)), tex_dir / 'disc_normal.png')
    streak = (rings - rings.min()) / (rings.max() - rings.min())
    rough = 0.55 - 0.22 * band + 0.08 * (streak - 0.5) * band
    T.save_png(T.pack_orm(1.0, rough, 1.0), tex_dir / 'disc_orm.png')
    iron = np.array([0.62, 0.63, 0.64], np.float32)
    oxide = np.array([0.36, 0.31, 0.27], np.float32)
    col = oxide[None, None, :] * (1 - band[..., None]) + iron[None, None, :] * band[..., None]
    col *= (0.93 + 0.07 * streak)[..., None]
    T.save_png(col, tex_dir / 'disc_basecolor.png', colorspace='sRGB')


def build_caliper(s, d, mats, coll):
    R = d.disc_r
    x_out, x_in = d.et - 0.035, d.et - 0.067
    r0, r1 = R - 0.050, R + 0.022
    xo0, xo1 = x_out + 0.006, x_out + 0.024              # outer half (towards the spokes)
    xi0, xi1 = x_in - 0.020, x_in - 0.006                # inner half
    br0 = R + 0.007                                       # bridge over the disc edge
    prof = [(xi0, r0), (xi1, r0), (xi1, br0), (xo0, br0), (xo0, r0), (xo1, r0), (xo1, r1), (xi0, r1)]
    span = math.radians(70)
    c = math.radians(s.caliper_angle_deg)
    body = mesh.revolve(prof, 360, axis='X', name='brake_caliper', closed=True, angle=span, start=c - span / 2,
                        cap=True, collection=coll)
    # inspection window through the bridge, showing the pads and the disc edge
    win = mesh.revolve([(x_in - 0.002, br0 - 0.004), (x_out + 0.002, br0 - 0.004), (x_out + 0.002, r1 + 0.01),
                        (x_in - 0.002, r1 + 0.01)], 360, axis='X', name='_cal_win', closed=True, angle=span * 0.5,
                       start=c - span * 0.25, cap=True, collection=coll)
    _boolean(body, [win])
    _finish(body, 0.0035, 4, angle=30)
    pads = []
    for a0, a1 in ((x_out + 0.0005, x_out + 0.006), (x_in - 0.006, x_in - 0.0005)):
        pads.append(mesh.revolve([(a0, R - 0.045), (a1, R - 0.045), (a1, R - 0.004), (a0, R - 0.004)], 360, axis='X',
                                 name='_pad', closed=True, angle=span * 0.8, start=c - span * 0.4, cap=True,
                                 collection=coll))
    font = s.font_bold if Path(s.font_bold).exists() else None
    logo = mesh.text_mesh(s.brand, size=0.016, depth=0.0006, bevel=0.0001, font=font, name='_caliper_logo',
                          collection=coll)
    rc = (r0 + r1) / 2 + 0.002
    t_dir = Vector((0, math.sin(c), -math.cos(c)))   # reading direction (decreasing angle) seen from +X
    up = Vector((0, math.cos(c), math.sin(c)))
    basis = Matrix((t_dir, up, Vector((1, 0, 0)))).transposed()  # columns: text X -> t_dir, Y -> up, Z -> +X
    logo.data.transform(Matrix.Translation(Vector((xo1 - 0.0001, rc * math.cos(c), rc * math.sin(c)))) @ basis.to_4x4())
    slots = [mats['caliper_paint'], mats['caliper_logo'], mats['brake_pad']]
    for o, slot in ((body, 0), (logo, 1), *((p, 2) for p in pads)):
        M.set_all(o, slots, slot)
    cal = scene.join([body, logo] + pads, name='brake_caliper')
    uv.box_project(cal, tile=0.2)
    return cal


# ---------------------------------------------------------------------------------------------- small parts
def build_bolts(s, d, mats, coll):
    hexo = [(0.0098 * math.cos(math.radians(30 + 60 * i)), 0.0098 * math.sin(math.radians(30 + 60 * i))) for i in range(6)]
    head = mesh.prism(hexo, d.x_pad - 0.014, d.x_pad - 0.0065, axis='X', name='lug_bolts', collection=coll,
                      center=(0, d.pcd_r, 0))
    washer = mesh.revolve([(d.x_pad - 0.0175, 0.0), (d.x_pad - 0.0175, 0.0114), (d.x_pad - 0.0140, 0.0114),
                           (d.x_pad - 0.0140, 0.0)], 40, axis='X', name='_washer', closed=False, collection=coll,
                          center=(0, d.pcd_r, 0))
    bolt = scene.join([head, washer], name='lug_bolts')
    _finish(bolt, 0.0007, 2, angle=30)
    # built at angle 0 (+Y); the lug holes sit between the spoke pairs
    mesh.radial_copies(bolt, s.spoke_pairs, axis='X', angle_offset=math.pi / 2 + TAU * 0.5 / s.spoke_pairs)
    M.assign(bolt, mats['lug_bolt'])
    uv.box_project(bolt, tile=0.05)
    return bolt


def build_cap(s, d, mats, coll):
    x0 = d.x_pad - 0.009
    prof = [(x0, 0.0), (x0, 0.0318), (x0 + 0.0055, 0.0322), (x0 + 0.0080, 0.0300), (x0 + 0.0098, 0.0230),
            (x0 + 0.0106, 0.0120), (x0 + 0.0108, 0.0)]
    cap = mesh.revolve(prof, 96, axis='X', name='centre_cap', closed=False, collection=coll)
    font = s.font_bold if Path(s.font_bold).exists() else None
    logo = mesh.text_mesh('HZ', size=0.022, depth=0.0009, bevel=0.0002, font=font, name='_cap_logo', collection=coll)
    # text XY plane -> YZ plane facing +X: X(text) -> +Y, Y(text) -> +Z, Z(text) -> +X
    logo.data.transform(Matrix.Translation((x0 + 0.0100, 0, 0)) @
                        Matrix(((0, 0, 1, 0), (1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1))))
    for o, slot in ((cap, 0), (logo, 1)):
        M.set_all(o, [mats['cap_paint'], mats['cap_logo']], slot)
    cap = scene.join([cap, logo], name='centre_cap')
    mesh.smooth(cap, angle=40)
    uv.box_project(cap, tile=0.07)
    return cap


def build_valve(s, d, mats, coll):
    base = mesh.revolve([(0.0, 0.0), (0.0, 0.0042), (0.016, 0.0036), (0.016, 0.0)], 24, axis='X', name='valve_stem',
                        closed=False, collection=coll)
    capm = mesh.revolve([(0.016, 0.0), (0.016, 0.0044), (0.0275, 0.0044), (0.0285, 0.0035), (0.0285, 0.0)], 24,
                        axis='X', name='_valve_cap', closed=False, collection=coll)
    for o, slot in ((base, 0), (capm, 1)):
        M.set_all(o, [mats['valve_rubber'], mats['lug_bolt']], slot)
    v = scene.join([base, capm], name='valve_stem')
    mesh.smooth(v, angle=40)
    a = math.pi / 2 + TAU * 0.5 / s.spoke_pairs
    r = d.r_li - 0.007
    radial = Vector((0, math.cos(a), math.sin(a)))
    direction = (Vector((1, 0, 0)) * math.cos(math.radians(38)) - radial * math.sin(math.radians(38))).normalized()
    rot = Vector((1, 0, 0)).rotation_difference(direction).to_matrix().to_4x4()
    v.data.transform(Matrix.Translation(Vector((d.dish_x(r) - 0.004, 0, 0)) + radial * r) @ rot)
    uv.box_project(v, tile=0.05)
    return v


# ---------------------------------------------------------------------------------------------- materials
def make_materials(s, tex_dir):
    # lathe marks on the diamond-cut lip: a 1D ring-height texture repeated 16x per metre of profile
    lip_h = np.cumsum(np.random.default_rng(3).normal(0, 1, 1024).astype(np.float32))
    lip_h = lip_h - np.convolve(lip_h, np.ones(64) / 64, mode='same')
    lip_h = (lip_h - lip_h.mean()) / (np.abs(lip_h).max() + 1e-6)
    T.save_png(T.height_to_normal(np.repeat(lip_h[:, None], 8, axis=1) * 4e-6, texel_m=(0.01, (1 / 16) / 1024)),
               tex_dir / 'rim_lip_normal.png')
    m = {}
    m['rim_paint'] = M.car_paint('rim_paint', s.rim_color, metallic=s.rim_metallic, roughness=s.rim_roughness,
                                 clearcoat=1.0, clearcoat_roughness=0.045)
    m['rim_paint_lod'] = M.car_paint('rim_paint_lod', s.rim_color, metallic=s.rim_metallic, roughness=s.rim_roughness,
                                     clearcoat=1.0, clearcoat_roughness=0.045)
    m['rim_lip'] = M.pbr('rim_lip', s.lip_color, 1.0, 0.17, normal=tex_dir / 'rim_lip_normal.png', uv_scale=(1.0, 16.0),
                         clearcoat=1.0, clearcoat_roughness=0.03)
    m['tyre_rubber'] = M.pbr('tyre_rubber', '#272727', normal=tex_dir / 'tyre_normal.png', orm=tex_dir / 'tyre_orm.png',
                             specular=0.42)
    m['brake_disc_iron'] = M.pbr('brake_disc_iron', '#ffffff', base_color=tex_dir / 'disc_basecolor.png',
                                 normal=tex_dir / 'disc_normal.png', orm=tex_dir / 'disc_orm.png')
    m['brake_disc_hat'] = M.pbr('brake_disc_hat', '#1f2023', 0.0, 0.42, clearcoat=0.4, clearcoat_roughness=0.2)
    m['brake_disc_bobbin'] = M.metal('brake_disc_bobbin', '#bfc1c3', roughness=0.3)
    m['caliper_paint'] = M.pbr('caliper_paint', s.caliper_color, 0.0, 0.28, clearcoat=1.0, clearcoat_roughness=0.04)
    m['caliper_logo'] = M.pbr('caliper_logo', '#f0f0f0', 0.0, 0.32, clearcoat=1.0, clearcoat_roughness=0.04)
    m['brake_pad'] = M.pbr('brake_pad', '#2b2826', 0.25, 0.75)
    m['lug_bolt'] = M.chrome('lug_bolt', roughness=0.12)
    m['cap_paint'] = M.pbr('cap_paint', '#101113', 0.0, 0.25, clearcoat=1.0, clearcoat_roughness=0.03)
    m['cap_logo'] = M.chrome('cap_logo', roughness=0.08)
    m['valve_rubber'] = M.rubber('valve_rubber', '#1a1a1a', roughness=0.6)
    return m


# ---------------------------------------------------------------------------------------------- assembly
def build(spec=None, tex_dir=None, bake_ao=True):
    """Build the whole wheel (LOD0 + spec.lod_levels extra levels) in the current scene."""
    s = spec or WheelSpec()
    d = _Dims(s)
    tex_dir = Path(tex_dir) if tex_dir else paths.TMP / f'{s.name}_tex'
    tex_dir.mkdir(parents=True, exist_ok=True)
    coll = scene.collection(s.name)
    with timer('textures'):
        disc_textures(d, tex_dir, size=int(1024 * s.tex_scale))
        tyre_maps(s, d, tex_dir)
    mats = make_materials(s, tex_dir)
    with timer('rim'):
        rim = build_rim(s, d, mats, coll)
    with timer('tyre'):
        tyre = build_tyre(s, d, mats, coll)
    with timer('brakes'):
        disc = build_disc(s, d, mats, coll)
        caliper = build_caliper(s, d, mats, coll)
    bolts = build_bolts(s, d, mats, coll)
    cap = build_cap(s, d, mats, coll)
    valve = build_valve(s, d, mats, coll)
    if bake_ao:
        with timer('rim AO bake'):
            uv.add_uv(rim, 'UVAtlas', copy=True)
            uv.smart_project(rim, angle=55, margin=0.003, uv_name='UVAtlas')
            uv.atlas(rim, margin=0.003, uv_name='UVAtlas')
            bake.bake_ao(rim, tex_dir / 'rim_ao.png', size=int(2048 * s.tex_scale), distance=0.06,
                         samples=s.bake_samples, uv_map='UVAtlas')
            rim.data.uv_layers.active = rim.data.uv_layers['UVMap']
            M.car_paint('rim_paint', s.rim_color, metallic=s.rim_metallic, roughness=s.rim_roughness, clearcoat=1.0,
                        clearcoat_roughness=0.045, ao=tex_dir / 'rim_ao.png', uv_map='UVAtlas')
    root = scene.empty(s.name, size=0.2, collection=coll)
    spin = scene.empty(f'{s.name}_spin', size=0.15, collection=coll, parent=root)
    parts = {'rim': rim, 'tyre': tyre, 'brake_disc': disc, 'lug_bolts': bolts, 'centre_cap': cap, 'valve_stem': valve}
    for o in parts.values():
        o.parent = spin
    caliper.parent = root
    parts['brake_caliper'] = caliper
    scene.props(root, radius=round(d.Rt, 4), width=round(d.S, 4), rim_diameter_in=s.rim_in,
                tyre=f'{int(s.tyre_width_mm)}/{int(s.aspect)} R{int(s.rim_in)}', spin_node=spin.name,
                spin_axis='x', outer_face='+x', hz_asset='wheel')
    scene.props(spin, spins=True)
    scene.props(caliper, spins=False)
    distances = [round(d.Rt * f, 2) for f in lod.DIST_FACTORS[:s.lod_levels + 1]]
    for small in (bolts, cap, valve):
        scene.props(small, lod_max_distance=distances[min(2, len(distances) - 1)] if s.lod_levels else 0.0)
    lod_sets = {}
    if s.lod_levels:
        with timer('LODs'):
            for key, fn in (('rim', build_rim), ('tyre', build_tyre), ('brake_disc', build_disc)):
                levels = [parts[key]]
                for n in range(1, s.lod_levels + 1):
                    o = fn(s, d, mats, coll, detail=min(n, 3), name=f'{key}_LOD{n}')
                    o.parent = spin
                    levels.append(o)
                lod.register(levels, distances)
                lod_sets[key] = [o.name for o in levels]
            lod_sets['brake_caliper'] = [o.name for o in lod.make_lods(caliper, ratios=(0.35, 0.12, 0.05)[:s.lod_levels],
                                                                       distances=distances)]
    return {'root': root, 'spin': spin, 'caliper': caliper, 'parts': parts, 'materials': mats, 'lods': lod_sets,
            'dims': {'radius': d.Rt, 'width': d.S}}

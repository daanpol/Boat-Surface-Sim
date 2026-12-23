"""Sunglasses and cap of the crews without a helmet."""
import bmesh
import numpy as np

import hz
from head_art import Board, curve, letter
from head_shell import (Form, Skin, both, boxed, fill, finish, lengths, plate, polar, ramp, ribbon, sheet, soften, spaced, strap, stud, unit)

EYES = 1.664


# ---- sunglasses -------------------------------------------------------------------------------------------------------

class Front:
    """Front of a pair of glasses as a drawing board for plate(): (to his left, above the eyes) in metres. It is bent
    round the face with `wrap` (radius) and leans by `tilt` (metres ahead per metre up)."""

    def __init__(self, y, wrap, tilt=-.10):
        self.y, self.wrap, self.tilt = y, wrap, tilt

    def to(self, uv, lift=0.0):
        uv = np.atleast_2d(np.asarray(uv, float))
        turn, z = uv[:, 0] / self.wrap, uv[:, 1]
        p = np.stack([-self.wrap * np.sin(turn), self.y - self.wrap * (1 - np.cos(turn)) + self.tilt * z, EYES + z], -1)
        n = unit(np.stack([-np.sin(turn), np.cos(turn), np.full(len(uv), -self.tilt)], -1))
        return p + np.broadcast_to(lift, len(uv))[:, None] * n


def lens(name, board, outline, middle, m, bulge):
    """One lens: domed over its middle, so that it mirrors the world like a real one."""
    o = np.array(outline)
    co, tris = fill([o], .011)
    reach = np.linalg.norm(o - middle, axis=1).max()
    lift = -.0016 + bulge * (1 - (np.linalg.norm(co - middle, axis=1) / reach) ** 2)
    ccw = lambda t: np.cross(co[t[1]] - co[t[0]], co[t[2]] - co[t[0]]) > 0
    glass = hz.mesh.from_pydata(name, board.to(co, lift), [t if ccw(t) else t[::-1] for t in tris], materials=[m], smooth=True)
    hz.uv.ensure_uv(glass)
    glass['unwrap'] = True
    return glass


def temple(skin, hinge, m, high, thick, drop=.030):
    """Arm from the hinge along the head to the ear, over it and down behind it, never closer than its own thickness."""
    y = np.array([hinge[1], .118, .095, .070, .048, .032, .020, .010])
    z = np.array([hinge[2], hinge[2] - .0005, 1.6765, 1.6775, 1.6780, 1.6750, 1.6660, 1.6780 - drop])
    x = []
    for a, b in zip(y, z):
        hit = skin.hit((.16, a, b if a > .05 else 1.681), (-1, 0, 0))
        x.append((hit[0] if hit is not None else .07) + .0016 + thick / 2)
    x = np.maximum(np.array(x), np.interp(y, [.05, hinge[1]], [0, hinge[0]]))
    x[0] = hinge[0]
    x[1:-1] = (x[:-2] + 2 * x[1:-1] + x[2:]) / 4
    path = np.array(hz.shape2d.resample(hz.shape2d.catmull_rom(list(zip(x, y, z)), 6), 12))
    h, t = high / 2, thick / 2
    size = [(1, 1.1), (1, 1), (.92, 1), (.80, .95), (.72, .95), (.68, .95), (.66, .95), (.68, 1), (.74, 1), (.84, 1), (.88, 1), (.60, .8)]
    return ribbon('temple', path, [(1, 0, 0)] * len(path), [(-h, -t * .6), (-h * .7, t), (h * .7, t), (h, -t * .6), (0, -t)], m, closed_profile=True, cap=True, scales=size)


def glasses(name, fig, frame, tint, board, outline, holes, height, hinge, arm, bulge, bridge=()):
    skin = Skin(fig)
    parts = [plate('front', board, outline, .0002, .0008, frame, holes=holes, step=0, base=-height, floor_lift=-height, back=True), *bridge]
    parts += both(temple(skin, hinge, frame, *arm))
    screw = hz.materials.pbr('alloy_hinge', '#b9bcc0', 1, .3)
    parts += both(stud('hinge', np.array(hinge) + [.0008, .0015, 0], (.85, .5, 0), [(0, .0022), (.0012, .0022), (.0016, .0014), (.0016, 0)], screw, 6))
    panes = [lens(f'{name}_pane{k}', board, h, np.mean(h, 0), tint, bulge) for k, h in enumerate(holes)]
    return [finish(name, parts, detail=2.0), finish(name + '_lens', panes, detail=2.0)]


def pair(half):
    return [half, [(-x, y) for x, y in half][::-1]]


def sunglasses_classic(fig, detail='near'):
    """Thick acetate frame with keyhole bridge and deep green lenses for the skipper of the Riva. At most 900 triangles."""
    frame = hz.materials.pbr('plastic_gloss_tortoise', '#2a1409', 0, .12)
    tint = hz.materials.pbr('visor_tint', '#1c2a1e', 0, .04, alpha=.80, alpha_mode='BLEND')
    pane = soften([(.0125, .0150), (.0570, .0185), (.0595, .0060), (.0520, -.0170), (.0390, -.0215), (.0215, -.0205), (.0130, -.0100)], .010, 2)
    rim = [(0, .0165), (.0100, .0190), (.0600, .0250), (.0690, .0235), (.0680, .0120), (.0640, .0040), (.0560, -.0215), (.0400, -.0270), (.0200, -.0258), (.0095, -.0130), (.0060, .0010), (0, .0050)]
    outline = soften(rim[1:-1] + [(-x, y) for x, y in rim[-2:0:-1]], .0045)
    board = Front(.1640, .150)
    hinge = tuple(board.to((-.0672, .0185), -.003)[0])
    return glasses('sunglasses_classic', fig, frame, tint, board, outline, pair(pane), .0042, hinge, (.0125, .0042), .0022)


def sunglasses_sport(fig, detail='near'):
    """Wrap-around half frame with one long lens per eye. At most 900 triangles."""
    frame = hz.materials.pbr('plastic_satin_frame', '#121316', 0, .35)
    tint = hz.materials.pbr('visor_tint', '#2b1d16', 0, .04, alpha=.84, alpha_mode='BLEND')
    pane = soften([(.0090, .0135), (.0620, .0165), (.0720, .0080), (.0660, -.0080), (.0480, -.0185), (.0260, -.0205), (.0125, -.0085)], .009, 2)
    rim = [(0, .0125), (.0080, .0165), (.0630, .0200), (.0800, .0140), (.0790, .0040), (.0690, -.0100), (.0490, -.0212), (.0250, -.0232), (.0100, -.0100), (.0055, .0020), (0, .0045)]
    outline = soften(rim[1:-1] + [(-x, y) for x, y in rim[-2:0:-1]], .004)
    board = Front(.1650, .092, -.14)
    hinge = tuple(board.to((-.0785, .0090), -.002)[0])
    return glasses('sunglasses_sport', fig, frame, tint, board, outline, pair(pane), .0034, hinge, (.0100, .0036), .0012)


# ---- cap --------------------------------------------------------------------------------------------------------------

# 5 mm over the skull, with a stiff front that stands up above the forehead.
CROWN = Form(centre=(0, .046, 1.700), width=.0905,
             side=[(0, .1125), (22, .1175), (45, .1140), (68, .1030), (90, .0955), (120, .0965), (150, .1030), (180, .1105), (205, .1120), (270, .1100), (325, .1110)],
             power=[(0, 2.25), (90, 2.15), (180, 2.2), (270, 2.3)])
HEM = [(0, 6.5), (30, 4.5), (62, -3.5), (95, -8.5), (130, -11.5), (150, -13.5), (158.5, -13.5), (162, -4), (170, 7), (180, 10.5)]
TOP = polar(180, 87)
SPAN = 54.0                     # the brim runs from here to there, degrees either side of the middle


def cap_panels(m, columns=26, rows=6):
    """Dome from the button to the hem. The hem rises at the back to the opening above the strap."""
    hem = np.array(HEM, float)
    half = np.array([0, 14, 28, 41, 54, 68, 84, 100, 116, 132, 146, 156, 162, 171, 180.0])
    azimuth = np.concatenate([half, 360 - half[-2:0:-1]])
    edge = polar(azimuth, np.interp(np.minimum(azimuth, 360 - azimuth), hem[:, 0], hem[:, 1]))
    t = np.array([.07, .24, .42, .60, .77, .90, 1])
    turn = np.arccos(np.clip(edge @ TOP, -1, 1))[None, :]
    d = (np.sin((1 - t[:, None]) * turn)[..., None] * TOP + np.sin(t[:, None] * turn)[..., None] * edge) / np.sin(turn)[..., None]
    n = len(azimuth)
    shell = sheet('cap_panels', CROWN.at(d), m['cloth'], face='auto', cuts=(0, 5, n - 5, n // 2))
    inner = sheet('cap_band', [CROWN.at(d[-1]), CROWN.at(d[-1], -.0016), CROWN.at(unit(d[-1] + [0, 0, .20]), -.0022)], m['band'], face='flip', cuts=(0, n // 2))
    return [shell, inner]


def cap_brim(m):
    """Curved brim: 72 mm long, low at the sides, 3 mm thick."""
    azimuth = np.linspace(-SPAN, SPAN, 15)
    hem = np.array(HEM, float)
    root = CROWN.at(polar(azimuth, np.interp(np.abs(azimuth), hem[:, 0], hem[:, 1]) + .6), -.0004)
    across = azimuth / SPAN
    full = np.sqrt(np.clip(1 - np.abs(across) ** 2.6, 0, 1))
    reach = .074 * full + .0015
    tip = root + np.stack([.010 * across * (1 - across ** 2), reach, -full * (.0195 + .012 * across ** 2)], -1)
    rows = []
    for f in np.linspace(0, 1, 5):
        p = root + f * (tip - root)
        p[:, 2] += .0035 * np.sin(np.pi * f) * np.sqrt(np.clip(1 - across ** 2, 0, 1))
        rows.append(p)
    o = sheet('cap_brim', np.array(rows), m['cloth'], m['under'], closed=False, face='keep')
    if o.data.polygons[len(o.data.polygons) // 2].normal.z < 0:
        hz.mesh.flip(o)
    mod = hz.hardsurface.solidify(o, .0030)
    mod.material_offset = 1
    return hz.mesh.smooth(boxed(o), 50)


def cap(fig, detail='near'):
    """Six-panel cap with button, curved brim and rear strap. Seams and eyelets are painted with height. At most 1,200 triangles."""
    m = hz.materials.pbr
    m = dict(cloth=m('paint_cloth', '#16233f', 0, .92), under=m('fabric_brim', '#131d33', 0, .92), band=m('fabric_band', '#0f1626', 0, .94),
             buckle=m('alloy_buckle', '#a9adb2', 1, .32))
    button = stud('cap_button', CROWN.at(TOP, -.0005), CROWN.normal(TOP), [(-.002, .0072), (.0018, .0070), (.0036, .0046), (.0042, 0)], m['cloth'], 10)
    back = strap('cap_strap', CROWN, [(150, -10.8), (165, -11.2), (180, -11.2), (195, -11.2), (210, -10.8)], [-.0024, -.0010, -.0010, -.0010, -.0024], .019, m['cloth'], n=9, thick=.0015, lanes=1)
    at = polar(180, -11.2)
    clasp = ribbon('cap_buckle', CROWN.at(polar([174, 180, 186], -11.2), .0006), CROWN.normal(polar([174, 180, 186], -11.2)), [(-.0115, 0), (-.0115, .0020), (.0115, .0020), (.0115, 0)],
                   m['buckle'], closed_profile=True, cap=True, sharp=range(4))
    return [finish('cap', [*cap_panels(m), cap_brim(m), button, back, clasp], detail=1.2)]


def paint_cap(c):
    """Navy cloth, six seams, eyelets, rows of stitches on the brim, the name on the front."""
    p = c.t.p
    c.fill(np.ones(c.t.face.shape), '#16233f', rough=.92)
    q = p - CROWN.c
    azimuth = np.degrees(np.arctan2(q[..., 0], q[..., 1]))
    out = np.hypot(q[..., 0], q[..., 1])
    dome = np.abs(CROWN.height(p)) < .0012
    thread = '#2c3d63'
    for k in range(6):
        away = np.abs((azimuth - 60 * k + 180) % 360 - 180)
        d = np.where((away < 90) & dome, out * np.sin(np.radians(np.minimum(away, 90))), 1.0)
        c.seam(d, width=.0018, depth=.0006, thread=thread, along=q[..., 2], pitch=.0032)
        spot = CROWN.at(polar(60 * k + 30, 52))
        r = np.linalg.norm(p - spot, axis=-1)
        c.fill(np.clip((.0052 - r) / .0006, 0, 1), '#22325a', rough=.8, height=.0007)
        c.fill(np.clip((.0024 - r) / .0005, 0, 1), '#05070c', height=-.0016)
    brim = (CROWN.height(p) > .0015) & (p[..., 1] > .10) & (p[..., 2] < 1.725)
    hem = np.array(HEM, float)
    root = CROWN.at(polar(azimuth, np.interp(np.abs(azimuth), hem[:, 0], hem[:, 1])))
    span = np.clip(1 - np.abs(p[..., 0] / .092) ** 2.6, .02, 1)
    ahead = (p[..., 1] - root[..., 1]) / (.074 * np.sqrt(span))
    for k in range(6):
        d = np.where(brim, np.abs(ahead - (.13 + .15 * k)) * .066, 1.0)
        c.seam(d, width=.0012, depth=.00025, thread=thread, along=p[..., 0], pitch=.0030, puff=.0003)
    letter(c, 'KEEL', CROWN.at(polar(0, 26)), (-1, 0, 0), (0, -.35, 1), .050, '#e9e6dd', both=False, slant=.15, depth=.010, height=.0008, rough=.75)

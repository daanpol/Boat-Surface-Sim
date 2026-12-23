"""Pictures of the Riva cockpit for checking: the driver's view, close-ups, and overlays from the photo cameras.

A stand-in deck (table B1 of the dossier) and dark water are drawn around it. They are never exported; the exterior
of the boat is built in its own file.
"""
import math
from pathlib import Path

import bpy
import numpy as np

import hz
from kf import helm as H, view
from kf.soft.base import FINISHES
from kf.soft.shell import Curve, Shell, unit

import helm_shape as A

REFS = Path('C:/Claude Scratch/BoatSim/refs/aquarama')
# name: (eye, look, vertical field, size)
VIEWS = {
    'helm': (None, None, 64, (1920, 1080)),
    'dash': ((-.45, 1.74, -.62), (-.40, 1.46, -1.42), 46, (1800, 1100)),
    'wheel': ((-.35, 1.72, -.80), (-.64, 1.46, -1.30), 40, (1600, 1200)),
    'pad': ((-.50, 1.62, -1.00), (-1.05, 1.42, -1.16), 34, (1500, 1100)),
    'gas': ((-.55, 1.62, -.72), (-1.04, 1.28, -1.16), 38, (1400, 1100)),
    'seats': ((-.02, 1.92, -1.30), (-.12, 1.10, -.40), 72, (1800, 1200)),
    'port': ((.55, 1.95, .35), (-.70, 1.15, -.75), 52, (1800, 1200)),
    'shelf': ((.30, 1.95, -.95), (-.10, 1.62, -1.65), 48, (1600, 1100)),
    'aft': ((.10, 2.15, .95), (0, 1.25, -1.0), 58, (1600, 1200)),
}


def deck():
    """Planked foredeck and side decks from the offset table, with the hole for the cockpit."""
    rows = np.array([r[:4] for r in A.M['offsets']['rows']], dtype=float)
    z = rows[:, 0]
    half, rail = rows[:, 1], rows[:, 2]
    crown = np.where(np.isnan(rows[:, 3]), np.interp(z, [-1.8, .9, 2.7], [1.63, 1.36, 1.14]), rows[:, 3])
    s = Shell()
    for front in (True, False):
        zz = np.linspace(-4.30, -1.90, 60) if front else np.linspace(-1.9, 2.4, 90)
        t = np.linspace(-1, 1, 81)
        b, r, c = (np.interp(zz, z, v)[:, None] for v in (half, rail, crown))
        k = np.abs(t)[None]
        y = r + .012 + (c - r) * (1 - k ** 2.2) * np.where(k > .93, 1, 1)
        P = np.stack([b * t[None], y, np.repeat(zz[:, None], len(t), 1)], -1)
        du, dv = np.gradient(P, axis=0), np.gradient(P, axis=1)
        N = unit(np.cross(du, dv))
        N *= np.sign(N[..., 1:2].mean())
        x, zc = P[:-1, :-1, 0], P[:-1, :-1, 2]
        foot = np.interp(np.abs(x), [0, .46, .80, .92, 1.03, 1.05], [-1.96, -1.88, -1.71, -1.64, -1.55, 9])
        hole = (zc > foot) & (zc < .62) & (np.abs(x) < np.interp(zc, [-1.5, -.5, 0, .4, .62], [1.09, 1.085, 1.03, .95, .7]))
        i = np.arange(P.shape[0] * P.shape[1]).reshape(P.shape[:2])
        F = np.stack([i[:-1, :-1], i[1:, :-1], i[1:, 1:], i[:-1, 1:]], -1)[~hole]
        s.add(P.reshape(-1, 3), N.reshape(-1, 3), P[..., [0, 2]].reshape(-1, 2), F, 'deck_wood')
    return s


def standin():
    FINISHES['deck_wood'] = ('mahogany_deck_standin', '#8c451c', .2, 0.)
    H.mats.use('mahogany_deck_standin', '#8c451c', .2)
    n = H.Node('standin')
    n.add(deck().geo())
    from helm import forget_materials
    forget_materials()
    H.scene([n])
    m = bpy.data.materials['mahogany_deck_standin']
    t = m.node_tree                                     # golden seams every 38 mm
    b = next(x for x in t.nodes if x.type == 'BSDF_PRINCIPLED')
    uv, sep = t.nodes.new('ShaderNodeUVMap'), t.nodes.new('ShaderNodeSeparateXYZ')
    uv.uv_map = 'UVMap'
    k, c, mix = t.nodes.new('ShaderNodeMath'), t.nodes.new('ShaderNodeMath'), t.nodes.new('ShaderNodeMix')
    k.operation, k.inputs[1].default_value = 'PINGPONG', .019
    c.operation, c.inputs[1].default_value = 'LESS_THAN', .002
    mix.data_type = 'RGBA'
    t.links.new(uv.outputs[0], sep.inputs[0]), t.links.new(sep.outputs[0], k.inputs[0]), t.links.new(k.outputs[0], c.inputs[0]), t.links.new(c.outputs[0], mix.inputs[0])
    ins, src = [i for i in mix.inputs if i.type == 'RGBA'], b.inputs['Base Color'].links[0].from_socket
    t.links.new(src, ins[0])
    ins[1].default_value = (.62, .36, .06, 1)
    t.links.new(next(o for o in mix.outputs if o.type == 'RGBA'), b.inputs['Base Color'])
    bpy.ops.object.light_add(type='AREA', location=(0, 1.95, 1.40))          # daylight through the two deck lights
    bpy.context.object.data.energy, bpy.context.object.data.size = 4, .3
    bpy.ops.mesh.primitive_plane_add(size=400, location=(0, 0, .38))
    w = bpy.context.object
    m = bpy.data.materials.new('water_standin')
    q = next(x for x in m.node_tree.nodes if x.type == 'BSDF_PRINCIPLED')
    q.inputs['Base Color'].default_value, q.inputs['Roughness'].default_value = (.006, .022, .030, 1), .06
    nz, bp = m.node_tree.nodes.new('ShaderNodeTexNoise'), m.node_tree.nodes.new('ShaderNodeBump')
    nz.inputs['Scale'].default_value, nz.inputs['Detail'].default_value = 220, 6
    bp.inputs['Distance'].default_value, bp.inputs['Strength'].default_value = .12, .6
    m.node_tree.links.new(nz.outputs[0], bp.inputs['Height']), m.node_tree.links.new(bp.outputs[0], q.inputs['Normal'])
    w.data.materials.append(m)


def shots(out, names, samples, scale, station):
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    standin()
    cams = view.cameras('aquarama')
    for name in names:
        size = lambda s: (int(s[0] * scale) // 2 * 2, int(s[1] * scale) // 2 * 2)
        if name.startswith('p') and name[1:] in cams:
            c = cams[name[1:]]
            W, Hh = c['size']
            width = int(1500 * scale) if W > Hh else int(1000 * scale)
            H.sky(turn=150, strength=1.)
            view.compare(out / f'{name}.png', REFS / c['file'], c, width=width, light=None, samples=samples, side=True)
            hz.log(f'{name} done')
            continue
        eye, look, fov, px = VIEWS[name]
        if eye is None:
            eye = np.array(station['eye'])
            a = math.radians(-13)
            look = eye + (0, math.sin(a), -math.cos(a))
        H.shot(out / f'{name}.jpg', eye, look, fov=fov, size=size(px), samples=samples, light=dict(turn=150))

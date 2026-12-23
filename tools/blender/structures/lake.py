"""lake - what the four Lake Washington packages (people, vehicles, raceday, seattle) share on top of st.py.

    save('raceday', parts, max_kb=260)          bake occlusion, round what nobody sees, export
    pictures('pits', [...], view, size)         a Cycles picture in shots/structures-seattle
    p.add(ink(block(...), '#c8281f'))           a colour per vertex instead of another material
"""
import math

import numpy as np

import st
from kf.helm.geo import Chunk, Geo, unit

SHOTS = 'C:/Claude Scratch/BoatSim/shots/structures-seattle'


def rgb(hex_colour):
    """sRGB hex to linear factors."""
    v = np.array([int(hex_colour.lstrip('#')[i:i + 2], 16) / 255 for i in (0, 2, 4)])
    return np.where(v <= .04045, v / 12.92, ((v + .055) / 1.055) ** 2.4)


def ink(geo, colour):
    """Give a piece its own colour per vertex. Its material should be white then."""
    return st.tinted(geo, rgb(colour) if isinstance(colour, str) else colour)


def _snap_normals(N, step=16 / 2047):
    """Normals on the coarse points of the octahedral map of kit-file.js: 0.4 degrees, half the bytes."""
    n = N / np.maximum(np.abs(N).sum(1, keepdims=True), 1e-12)
    u, v, z = n.T
    s = lambda a: np.where(a < 0, -1., 1.)
    low = z < 0
    u, v = np.where(low, (1 - np.abs(v)) * s(u), u), np.where(low, (1 - np.abs(u)) * s(v), v)
    u, v = np.round(u / step) * step, np.round(v / step) * step
    z = 1 - np.abs(u) - np.abs(v)
    low = z < 0
    u, v = np.where(low, (1 - np.abs(v)) * s(u), u), np.where(low, (1 - np.abs(u)) * s(v), v)
    return unit(np.stack([u, v, z], 1))


def thrift(part, shades=20, grid=None):
    """Round occlusion and normals of all levels, drop UVs that no surface uses. Fewer different bytes pack better.
    grid: also round positions to this many metres."""
    for g in [part, *part.levels.values()]:
        for c in g.chunks:
            c.N = _snap_normals(c.N)
            if grid:
                c.P = np.round(c.P / grid) * grid
            if c.mat.startswith(('plain', 'light')) and not c.mat.endswith('_slots'):
                c.uv = np.zeros_like(c.uv)
            if c.C is not None:
                c.C = c.C.copy()
                c.C[:, 3] = np.round(c.C[:, 3] * shades) / shades
    return part


def save(package, parts, max_kb=None, rays=48, shades=20, grid=None):
    """Bake and export with st.export. A package over its budget fails."""
    import hz
    hz.scene.reset()
    for p in parts:
        st.bake_part(p, rays)
        thrift(p, shades, grid)
    return st.export(package, parts, max_kb=max_kb, bake=False)


def pictures(name, items, view=None, size=(1200, 700), samples=48, **kw):
    kw.setdefault('on', 'ground')
    return st.shot(f'{SHOTS}/{name}.png', items, view, size, samples=samples, **kw)


__all__ = ['SHOTS', 'rgb', 'ink', 'thrift', 'save', 'pictures', 'Chunk', 'Geo', 'unit', 'math', 'np']

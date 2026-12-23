"""como_arch - masonry for the lake: walls with openings, roofs, towers, balustrades, stairs. Built on st.py.

A wall is described as its viewer sees it from outside: u to the right, v up, w out of the wall. So outlines run from
left to right as seen from outside, which is counter-clockwise from above with north up. (x, z) in metres, y up.
The front of a building faces -z: seen from the lake, +x is on the LEFT.

    made('melzi', build, height=17)        calls build() once per level -> Part with hand made levels
    lv()                                   the level that is being built: 0 near, 1 middle, 2 far
    house(outline, 0, 12, 'stucco_cream', {0: holes, ...})
    hole(u, v, w, h, shut='open', ...)     one opening with its dressing
    roof(outline, 12, slope=.38)           hipped roof, any convex outline, sides may be gables

Colours are albedo. Dirt sits in the vertex colour: splash above the ground, soot under the eaves, streaks at the sills.
"""
import json
import math
from contextlib import contextmanager
from types import SimpleNamespace

import bpy
import numpy as np

import hz
import st
from st import *  # noqa: F401,F403
from st import Geo, chunk, unit

# ---- colours of the lake (albedo, sRGB) ---------------------------------------------------------------

for _name, _colour, *_r in (
        ('stucco_ochre', '#d6a75e'), ('stucco_yellow', '#e3c27c'), ('stucco_cream', '#e8dabb'), ('stucco_rose', '#d9a48d'),
        ('stucco_white', '#ece8dd'), ('stucco_terra', '#c27a55'), ('stucco_grey', '#c6c1b4'), ('stucco_trim', '#e9e4d6'),
        ('stone_lake', '#8d877b'), ('stone_dark', '#6f6b63'), ('ashlar_como', '#aca89d'), ('ashlar_pale', '#c9c4b6'),
        ('tile_clay', '#a8623f'), ('tile_old', '#8f6048'), ('shingle_slate', '#6d6c69'),
        ('plain_gutter', '#5b4a3e', .5), ('plain_eaves', '#8a7a66', .8), ('plain_frame', '#e4e0d4', .45),
        ('plain_frame_brown', '#5a4030', .5), ('plain_iron', '#24282a', .45), ('plain_dark', '#15161a', .9),
        ('siding_green', '#35513f', .6), ('siding_brown', '#6a4a35', .6), ('siding_grey', '#8f9a95', .6),
        ('siding_white', '#dedbd0', .6), ('batten_door', '#5a3f2a', .6), ('metal_copper', '#6f8f7c', .6, .2)):
    mat(_name, _colour, *_r)


def _stand_in(surface, engine=st.surface_maps):
    """Pictures only: the engine's surface when it was dumped, else the stand-in of como_preview.py."""
    files, size = engine(surface)
    folder = hz.paths.TMP / 'como-surfaces'
    if files or not (folder / f'{surface}-albedo.png').exists():
        return files, size
    return {k: folder / f'{surface}-{k}.png' for k in ('albedo', 'normal', 'rough')}, json.loads((folder / 'sizes.json').read_text())[surface]


st.surface_maps = _stand_in


def _evening(on='water', sun=(318, 14), sea='#0b2c33', strength=1., base=st.scenery):
    """The light of the cruise: low warm sun, weaker sky, so that walls are judged in the light they are seen in."""
    base(on, sun, sea, strength)
    k = np.clip((sun[1] - 4) / 40, 0, 1)
    lamp = bpy.data.lights['kf_view_sun']
    lamp.color, lamp.energy = (1., .72 + .24 * k, .46 + .42 * k), 6.0 * strength
    background = next(n for n in bpy.context.scene.world.node_tree.nodes if n.type == 'BACKGROUND')
    background.inputs['Strength'].default_value *= .8


st.scenery = _evening


def linear(material):
    """Linear rgb of a material."""
    known = st._known.get(material, st.SURFACES[material.split('_')[0]])
    return np.array(hz.util.color(known[0])[:3])


# ---- levels -------------------------------------------------------------------------------------------

_level = [0]


@contextmanager
def level(n):
    _level.append(n)
    try:
        yield
    finally:
        _level.pop()


def lv():
    return _level[-1]


def made(name, build, floor=None, reach=None, **extras):
    """Part with three hand made levels from one build function."""
    p = part(name, **extras)
    p.floor, p.reach = floor, reach
    p.add(build(p))
    for n in (1, 2):
        with level(n):
            p.lod(n, build(part(name)))
    return p


# ---- outlines -----------------------------------------------------------------------------------------

def ring(poly):
    """Closed outline that runs from left to right as seen from outside."""
    p = np.asarray(poly, float)
    x, z = p[:, 0], p[:, 1]
    return p if np.sum(x * np.roll(z, -1) - np.roll(x, -1) * z) < 0 else p[::-1]


def box_plan(x0, z0, x1, z1):
    """Rectangle whose first side is the front (at z0), then its right end as seen from the front, back, left."""
    x0, x1, z0, z1 = min(x0, x1), max(x0, x1), min(z0, z1), max(z0, z1)
    return np.array([(x1, z0), (x0, z0), (x0, z1), (x1, z1)])


def normals(p, closed=True):
    q = np.roll(p, -1, 0) if closed else p[1:]
    d = unit(q - (p if closed else p[:-1]))
    return d, np.stack([-d[:, 1], d[:, 0]], 1)


def grow(p, by, closed=True):
    """The outline moved outwards by `by` metres (one value or one per side) with mitred corners."""
    p = np.asarray(p, float)
    _, n = normals(p, closed)
    m = len(n)
    by = np.broadcast_to(np.asarray(by, float), (m,))
    out = []
    for i in range(len(p)):
        j, k = (i - 1) % m, i % m
        if not closed and i == 0:
            j = k
        if not closed and i == len(p) - 1:
            k = j
        a, b = n[j], n[k]
        det = a[0] * b[1] - a[1] * b[0]
        if abs(det) < 1e-3:
            out.append(p[i] + a * by[j])
        else:
            out.append(p[i] + np.array([by[j] * b[1] - by[k] * a[1], by[k] * a[0] - by[j] * b[0]]) / det)
    return np.array(out)


def lot(a, b, depth):
    """Site of a building from the left and right end of its front (world x, z, seen from outside) and its depth.
    Returns (site, width): the origin is the middle of the plan, the front lies at z = -depth / 2."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    d = unit(b - a)
    n = np.array([-d[1], d[0]])
    m = (a + b) / 2 - n * depth / 2
    return Site(m[0], m[1], math.atan2(n[0], -n[1]) % (2 * math.pi)), float(np.linalg.norm(b - a))


class Site:
    """Place of a part in the world: origin and heading (radians, 0 = the front looks north, clockwise)."""

    def __init__(self, x, z, heading):
        self.x, self.z, self.heading = x, z, heading
        self.r, self.f = np.array([math.cos(heading), math.sin(heading)]), np.array([math.sin(heading), -math.cos(heading)])

    def local(self, points):
        d = np.asarray(points, float).reshape(-1, 2) - (self.x, self.z)
        return np.stack([d @ self.r, -(d @ self.f)], 1)

    def world(self, points):
        q = np.asarray(points, float).reshape(-1, 2)
        return (self.x, self.z) + q[:, :1] * self.r - q[:, 1:] * self.f


# ---- flat faces ---------------------------------------------------------------------------------------

class Faces:
    """Collects flat faces in the frame of a wall and turns them into one Geo."""

    def __init__(self):
        self.by = {}

    def poly(self, material, P, c=None, uv=None, n=None):
        """Convex face, counter-clockwise seen from outside. uv defaults to metres along the wall and up."""
        P = np.asarray(P, float)
        n = unit(np.cross(P[1] - P[0], P[2] - P[0])) if n is None else np.asarray(n, float)
        if uv is None:
            uv = P[:, [0, 2]] if abs(n[1]) > .7 else P[:, [2, 1]] if abs(n[0]) > .7 else P[:, [0, 1]]
        c = np.ones((len(P), 3)) if c is None else np.broadcast_to(np.asarray(c, float), (len(P), 3))
        b = self.by.setdefault(material, [[], [], [], [], [], 0])
        k = b[5]
        b[0].append(P), b[1].append(np.tile(n, (len(P), 1))), b[2].append(np.asarray(uv, float)), b[3].append(c)
        b[4] += [(k, k + i, k + i + 1) for i in range(1, len(P) - 1)]
        b[5] += len(P)
        return self

    def rect(self, material, u0, v0, u1, v1, w=0., c=None, own=False, k=1.):
        """Face towards the viewer. own: uv starts at its corner (glass, shutters). k: scale of the uv."""
        uv = np.array([(0, 0), (u1 - u0, 0), (u1 - u0, v1 - v0), (0, v1 - v0)]) * k if own else None
        return self.poly(material, [(u0, v0, w), (u1, v0, w), (u1, v1, w), (u0, v1, w)], c, uv)

    def box(self, material, u0, v0, w0, u1, v1, w1, skip='b', c=None, front=None):
        """Box from the lower left back corner to the upper right front corner. skip: letters of f b l r t d."""
        a = {'f': [(u0, v0, w1), (u1, v0, w1), (u1, v1, w1), (u0, v1, w1)], 'b': [(u1, v0, w0), (u0, v0, w0), (u0, v1, w0), (u1, v1, w0)],
             'l': [(u0, v0, w0), (u0, v0, w1), (u0, v1, w1), (u0, v1, w0)], 'r': [(u1, v0, w1), (u1, v0, w0), (u1, v1, w0), (u1, v1, w1)],
             't': [(u0, v1, w1), (u1, v1, w1), (u1, v1, w0), (u0, v1, w0)], 'd': [(u0, v0, w0), (u1, v0, w0), (u1, v0, w1), (u0, v0, w1)]}
        for k, P in a.items():
            if k not in skip:
                self.poly(front if front and k == 'f' else material, P, c)
        return self

    def geo(self, M=None):
        g = Geo()
        for material, (P, N, uv, C, F, n) in self.by.items():
            g.add(chunk(material, np.concatenate(P), np.concatenate(N), np.concatenate(uv), F, None, np.concatenate([np.concatenate(C), np.ones((n, 1))], 1)))
        return g if M is None else g.moved(M)


def wall_frame(a, b, y=0.):
    """Matrix from wall coordinates (u, v, w) to the part. a: left end, b: right end, seen from outside."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    d = unit(b - a)
    M = np.eye(4)
    M[:3, 0], M[:3, 2], M[:3, 3] = (d[0], 0, d[1]), (-d[1], 0, d[0]), (a[0], y, a[1])
    return M


def moulding(path, profile, material, y=0., closed=True, caps=True, tint=None, back=False):
    """Carry a profile of (out, up) points along an outline: cornices, plinths, copings, garden walls.
    Walk the profile from the foot up the outside. caps close both ends of an open path. tint: rgb per profile point."""
    p = ring(path) if closed else np.asarray(path, float)
    q = np.asarray(profile, float)
    d, n = normals(p, closed)
    rings = np.stack([grow(p, o, closed) for o in q[:, 0]])
    along = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(np.concatenate([p, p[:1]]), axis=0), axis=1))])
    v = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(q, axis=0), axis=1))])
    colour = np.ones((len(q), 3)) if tint is None else np.broadcast_to(np.asarray(tint, float), (len(q), 3))
    P, N, uv, C, F = [], [], [], [], []
    for i in range(len(n)):
        k = (i + 1) % len(p)
        for j in range(len(q) - 1):
            do, du = q[j + 1] - q[j]
            if abs(do) + abs(du) < 1e-6:
                continue
            normal = unit(np.array([n[i, 0] * du, -do, n[i, 1] * du]))
            at_ = len(P) * 4
            c = [(rings[j, i], j), (rings[j, k], j), (rings[j + 1, k], j + 1), (rings[j + 1, i], j + 1)]
            P.append([(e[0], y + q[m, 1], e[1]) for e, m in c])
            N.append([normal] * 4)
            uv.append([(along[i] + (e - p[i]) @ d[i], v[m]) for e, m in c])
            C.append([colour[m] for _, m in c])
            F += [(at_, at_ + 1, at_ + 2), (at_, at_ + 2, at_ + 3)]
    C = np.concatenate([np.reshape(C, (-1, 3)), np.ones((len(P) * 4, 1))], 1)
    g = chunk(material, np.reshape(P, (-1, 3)), np.reshape(N, (-1, 3)), np.reshape(uv, (-1, 2)), F, None, C)
    if caps and not closed:
        for i, s in ((0, -1), (-1, 1)):
            V, T = fill([q])
            e = p[i] + V[:, :1] * n[i]
            g.add(chunk(material, np.stack([e[:, 0], y + V[:, 1], e[:, 1]], 1), np.tile([d[i, 0] * s, 0, d[i, 1] * s], (len(V), 1)), V, T))
    return g


# ---- openings ----------------------------------------------------------------------------------------

DRESS = dict(kind='window', arch=0., depth=.22, frame='plain_frame', panes=(2, 3), band=0., band_mat='stucco_trim', out=.035,
             sill=True, sill_mat='ashlar_como', hood=None, shut=None, shut_mat='siding_green', leaf=None, balcony=0., rail='plain_iron', key=False,
             reveal=None, door='batten_door', bars=.035)


def hole(u, v, w, h, **dress):
    """An opening: middle, sill height above the foot of the wall, width, height, and how it is dressed.
    kind: window, door, open (nothing behind), niche, dark. arch: rise of the arch / half width (1 = round).
    band: width of the raised surround. hood: cornice, gable or segment. shut: open, closed, half. balcony: depth."""
    unknown = set(dress) - set(DRESS)
    if unknown:
        hz.fail(f'hole: unknown {unknown}')
    return SimpleNamespace(u=float(u), v=float(v), w=float(w), h=float(h), **{**DRESS, **dress})


def axes(n, length, margin, end=None):
    """n equal steps between two margins."""
    return np.linspace(margin, length - (margin if end is None else end), n)


def storey(us, v, w, h, seed=None, **dress):
    """One row of equal openings. seed: a few of the open shutters are closed or half closed."""
    out = [hole(u, v, w, h, **dress) for u in us]
    if seed is not None:
        r = np.random.default_rng(seed)
        for o in out:
            if o.shut == 'open':
                o.shut = r.choice(['open', 'closed', 'half'], p=[.74, .16, .10])
    return out


def _facets(o):
    """Straight pieces of an arch at the near level: always even, more for a wide one."""
    return (8 if o.w < 1.3 else 12 if o.w < 2.6 else 16) if o.arch else 0


def _arc(o, n, w=0., grow_=0.):
    """Points of the arch from right to left, at depth w."""
    r, rise = o.w / 2 + grow_, o.arch * o.w / 2 + (grow_ if o.arch else 0)
    t = np.radians(np.linspace(0, 180, n + 1))
    return np.stack([o.u + r * np.cos(t), o.v + o.h - o.arch * o.w / 2 + rise * np.sin(t), np.full(n + 1, w)], 1)


def _outline(o, n, w=0., grow_=0., foot=None):
    """Opening as a polygon, counter-clockwise from the lower left corner. foot: v of the lower edge."""
    v0 = o.v - grow_ if foot is None else foot
    left, right = o.u - o.w / 2 - grow_, o.u + o.w / 2 + grow_
    if o.arch:
        return np.concatenate([[(left, v0, w), (right, v0, w)], _arc(o, n, w, grow_)])
    top = o.v + o.h + grow_
    return np.array([(left, v0, w), (right, v0, w), (right, top, w), (left, top, w)])


def _border(f, material, inner, outer, w0, w1, c=None):
    """Raised band between two outlines with the same number of points: face at w1, edges back to w0."""
    n = len(inner)
    a, b = np.array(inner, float), np.array(outer, float)
    a[:, 2] = b[:, 2] = w1
    back = lambda p: np.stack([p[:, 0], p[:, 1], np.full(n, w0)], 1)
    a0, b0 = back(a), back(b)
    for i in range(n):
        k = (i + 1) % n
        if math.dist(b[i], b[k]) < 1e-6 and math.dist(a[i], a[k]) < 1e-6:
            continue
        f.poly(material, [b[i], b[k], a[k], a[i]], c)
        if w1 > w0 + 1e-6:
            f.poly(material, [b0[i], b0[k], b[k], b[i]], c)


def _shutters(f, o, seed):
    leaf = o.leaf or o.w / 2
    v0, v1, t = o.v + .02, o.v + o.h - (o.arch * o.w / 2 if o.arch else 0) - .02, .045
    shade = 1 - .12 * ((math.sin(o.u * 12.9 + o.v * 78.2 + seed) * 43758.5) % 1)

    def one(u0, u1, w0):
        f.box(o.shut_mat, u0, v0, w0, u1, v1, w0 + t, skip='bf', c=shade * .8)
        f.rect(o.shut_mat, u0, v0, u1, v1, w0 + t, shade, own=True, k=3.)          # louvres of 50 mm out of siding of 150 mm
    left, right, gap = o.u - o.w / 2, o.u + o.w / 2, .01 + (o.band and o.out + .005)
    if o.shut in ('closed', 'half'):
        one(left + .02, o.u - .01, -.10)
    if o.shut == 'closed':
        one(o.u + .01, right - .02, -.10)
    if o.shut in ('open', 'half'):
        one(right + .02, right + .02 + leaf, gap)
    if o.shut == 'open':
        one(left - .02 - leaf, left - .02, gap)


def _hood(f, o):
    m, u0, u1 = o.band_mat, o.u - o.w / 2 - o.band - .10, o.u + o.w / 2 + o.band + .10
    v = o.v + o.h + o.band + .04
    f.box(m, u0 + .06, v - .04, 0, u1 - .06, v + .10, .10, skip='bt')
    f.box(m, u0, v + .10, 0, u1, v + .19, .20)
    if o.hood in ('gable', 'segment'):
        r = (u1 - u0) * (.24 if o.hood == 'gable' else .2)
        top = [(o.u, v + .19 + r)] if o.hood == 'gable' else [(o.u + (u1 - u0) / 2 * math.cos(t), v + .19 + r * math.sin(t)) for t in np.radians((35, 65, 90, 115, 145))]
        q = [(u0, v + .19), (u1, v + .19), *top]
        f.poly(m, [(a, b, .17) for a, b in q])
        for a, b in zip(q[1:], q[2:] + q[:1]):
            f.poly(m, [(*a, 0), (*a, .17), (*b, .17), (*b, 0)][::-1])


def rail_bars(f, material, u0, u1, v, h, w, gap=.12, t=.018):
    """Iron railing along u at depth w: two rails and upright bars, drawn from both sides."""
    f.box(material, u0, v + h - .03, w - .02, u1, v + h, w + .02, skip='')
    f.box(material, u0, v + .07, w - .012, u1, v + .095, w + .012, skip='')
    n = max(1, int(round((u1 - u0) / gap)))
    for k in range(n + 1):
        u = u0 + (u1 - u0) * k / n
        f.rect(material, u - t / 2, v, u + t / 2, v + h - .03, w)
        f.poly(material, [(u + t / 2, v, w), (u - t / 2, v, w), (u - t / 2, v + h - .03, w), (u + t / 2, v + h - .03, w)])


def rail_side(f, material, u, v, h, w0, w1, gap=.12, t=.018):
    """The same railing at a right angle to the wall (end of a balcony)."""
    f.box(material, u - .02, v + h - .03, w0, u + .02, v + h, w1, skip='b')
    n = max(1, int(round((w1 - w0) / gap)))
    for k in range(1, n):
        w = w0 + (w1 - w0) * k / n
        for s in (1, -1):
            f.poly(material, [(u, v, w - s * t / 2), (u, v, w + s * t / 2), (u, v + h - .03, w + s * t / 2), (u, v + h - .03, w - s * t / 2)][::s])


def balcony(f, u0, u1, v, depth, rail='plain_iron', slab='ashlar_como', h=.98, gap=.12):
    """Balcony on brackets along a wall, floor at height v. rail: material of iron bars, or 'stone' for a balustrade."""
    f.box(slab, u0, v - .16, 0, u1, v - .02, depth, skip='b')
    if lv() == 2:
        return
    n = max(2, int(round((u1 - u0) / 1.6)) + 1)
    for u in np.linspace(u0 + .25, u1 - .25, n) if lv() == 0 else ():
        a, b, c = (v - .5, 0), (v - .16, depth * .75), (v - .16, 0)
        f.poly(slab, [(u - .07, *a), (u - .07, *b), (u - .07, *c)], n=(-1, 0, 0)), f.poly(slab, [(u + .07, *a), (u + .07, *c), (u + .07, *b)], n=(1, 0, 0))
        f.poly(slab, [(u - .07, *a), (u + .07, *a), (u + .07, *b), (u - .07, *b)])
    if rail == 'stone':
        for w0, w1, y0, y1 in ((depth - .22, depth - .02, v - .02, v + .10), (depth - .24, depth, v + h - .14, v + h)):
            f.box(slab, u0, y0, w0, u1, y1, w1, skip='')
        m = max(1, int((u1 - u0) / (.24 if lv() == 0 else .48)))
        t = .055 if lv() == 0 else .09
        for k in range(m):
            u = u0 + (k + .5) * (u1 - u0) / m
            f.box(slab, u - t, v + .10, depth - .12 - t, u + t, v + h - .14, depth - .12 + t, skip='td')
    elif lv() == 0:
        rail_bars(f, rail, u0 + .03, u1 - .03, v, h, depth - .05, gap)
        for u in (u0 + .03, u1 - .03):
            rail_side(f, rail, u, v, h, 0, depth - .05, gap)
    else:
        f.box(rail, u0, v + h - .05, depth - .08, u1, v + h, depth - .03, skip='')
        f.box(rail, u0, v + .3, depth - .06, u1, v + .34, depth - .05, skip='')


def _opening(f, o, wall_mat, seed):
    """Everything in and around one opening at the near level."""
    n = _facets(o)
    q, d, m = _outline(o, n), o.depth, o.reveal or wall_mat
    back = q - (0, 0, d)
    for i in range(len(q)):
        k = (i + 1) % len(q)
        if i == 0 and o.kind in ('window', 'niche'):       # the sill board covers the lower face
            continue
        if math.dist(q[i], q[k]) > 1e-6:
            f.poly(m, [q[k], q[i], back[i], back[k]][::-1], .93)
    if o.kind == 'window':
        if o.shut != 'closed':
            f.poly('glass_window', back, uv=back[:, :2] - (o.u - o.w / 2, o.v))
            _frame(f, o, n)
    elif o.kind == 'door':
        f.poly(o.door, back, uv=back[:, :2])
    elif o.kind in ('niche', 'dark'):
        f.poly(m if o.kind == 'niche' else 'plain_dark', back, uv=back[:, :2])
    if o.band:
        foot = o.v if o.kind != 'window' or o.sill else None
        _border(f, o.band_mat, q, _outline(o, n, 0, o.band, foot), 0, o.out)
    if o.key:
        v = o.v + o.h
        f.poly(o.band_mat, [(o.u - .10, v - .03, o.out + .04), (o.u + .10, v - .03, o.out + .04), (o.u + .15, v + o.band + .06, o.out + .04), (o.u - .15, v + o.band + .06, o.out + .04)])
    if o.sill and o.kind == 'window' and not o.balcony:
        e = o.w / 2 + max(o.band, .05) + .04
        f.box(o.sill_mat, o.u - e, o.v - .09, 0, o.u + e, o.v, .09, skip='b')
        f.poly(o.sill_mat, [(o.u - o.w / 2, o.v, 0), (o.u + o.w / 2, o.v, 0), (o.u + o.w / 2, o.v + .01, -d), (o.u - o.w / 2, o.v + .01, -d)], .9)
    if o.hood:
        _hood(f, o)
    if o.shut:
        _shutters(f, o, seed)
    if o.balcony:
        balcony(f, o.u - o.w / 2 - .45, o.u + o.w / 2 + .45, o.v, o.balcony, o.rail)


def _frame(f, o, n):
    """Casement: outer frame, middle stile, glazing bars, all a little in front of the glass."""
    w, m, t = -o.depth + .035, o.frame, .065
    small = SimpleNamespace(**{**vars(o), 'w': o.w - 2 * t, 'h': o.h - 2 * t, 'v': o.v + t})
    _border(f, m, _outline(small, n, w), _outline(o, n, w), w, w, .95)
    cols, rows = o.panes
    left, right, top = o.u - o.w / 2 + t, o.u + o.w / 2 - t, o.v + o.h - t
    for k in range(1, cols):
        u = left + (right - left) * k / cols
        half = .045 if cols == 2 or k == cols / 2 else o.bars / 2
        f.rect(m, u - half, o.v + t, u + half, top - (0 if not o.arch else .02), w + .004)
    spring = top - (o.arch * o.w / 2 if o.arch else 0)
    for k in range(1, rows):
        v = o.v + t + (spring - o.v - t) * k / (rows if not o.arch else rows - 1)
        f.rect(m, left, v - o.bars / 2, right, v + o.bars / 2, w + .002)


# ---- walls -------------------------------------------------------------------------------------------

def soil(u, v, height, holes=(), base=0., eaves=True, seed=0.):
    """Dirt factors for points of a wall: splash above the ground, soot under the eaves, streaks at the sills."""
    u, v = np.asarray(u, float), np.asarray(v, float)
    slow = .975 + .025 * np.sin(u * .43 + seed) * np.sin(v * .61 + seed * 1.7 + u * .13)
    t = slow * (1 - .24 * np.clip(1 - (v - base) / .8, 0, 1)) * (1 - (.13 if eaves else 0) * np.clip((v - height + .7) / .7, 0, 1))
    for o in holes:
        if o.kind == 'window':
            t = np.where((np.abs(np.abs(u - o.u) - o.w / 2) < 1e-3) & (np.abs(v - o.v) < 1e-3), t * .84, t)
    return np.stack([t, t ** 1.04, t ** 1.10], -1)


def _average(o, wall_colour):
    """Area and mean colour of an opening with its dressing, for the far level."""
    glass, a = np.array([.075, .09, .10]), o.w * o.h * (1 - .1 * o.arch)
    if o.kind == 'open':
        return a, wall_colour * .35
    s = linear(o.shut_mat) * .8 if o.shut else glass
    if o.kind == 'door':
        glass = linear(o.door) * .7
    inside = s if o.shut == 'closed' else glass * .75 + linear(o.frame) * .25 if o.kind == 'window' else glass
    total, colour = a, inside * a
    if o.shut in ('open', 'half'):
        b = o.h * (o.leaf or o.w / 2) * (2 if o.shut == 'open' else 1)
        total, colour = total + b, colour + s * b
    return total, colour / total


def wall(a, b, y0, y1, material, holes=(), u0=0., base=0., eaves=True, seed=0., lines=()):
    """One straight wall with openings. a: left end, b: right end seen from outside, y0 to y1.
    lines: extra heights where the dirt may change. u0: start of the texture."""
    L, H = float(np.linalg.norm(np.subtract(b, a))), y1 - y0
    M, f = wall_frame(a, b, y0), Faces()
    holes = sorted(holes, key=lambda o: (o.v, o.u))
    for o in holes:
        if o.u - o.w / 2 < -1e-6 or o.u + o.w / 2 > L + 1e-6 or o.v < -1e-6 or o.v + o.h > H + 1e-6:
            hz.fail(f'opening at u={o.u:.2f} v={o.v:.2f} ({o.w:.2f} x {o.h:.2f}) leaves the wall of {L:.2f} x {H:.2f} m')
    if lv() == 2:
        c = linear(material)
        parts_ = [_average(o, c) for o in holes]
        area = sum(k for k, _ in parts_)
        mean = (c * max(L * H - area, 0) + sum((k * q for k, q in parts_), np.zeros(3))) / max(L * H, area, 1e-6)
        _grid(f, material, [0, L], [0, H], [], u0, lambda u, v: np.minimum(mean / c, 1) * soil(u, v, H, (), base, eaves, seed))
        return f.geo(M)
    heights = {0., H, *lines, *(k for k in (base + .8, H - .7) if 0 < k < H)}
    if lv() == 1:
        _grid(f, material, [0, L], sorted(heights), [], u0, lambda u, v: soil(u, v, H, (), base, eaves, seed))
        for o in holes:
            _painted(f, o)
        return f.geo(M)
    xs = {0., L}
    for o in holes:
        xs |= {o.u - o.w / 2, o.u + o.w / 2} | ({o.u} if o.arch else set())
        heights |= {o.v, o.v + o.h} | ({o.v + o.h - o.arch * o.w / 2} if o.arch else set())
    _grid(f, material, _apart(xs), _apart(heights), holes, u0, lambda u, v: soil(u, v, H, holes, base, eaves, seed))
    for o in holes:
        _opening(f, o, material, seed)
    return f.geo(M)


def _apart(values, least=.004):
    """Sorted values without near doubles."""
    out = []
    for v in sorted(values):
        if not out or v - out[-1] > least:
            out.append(v)
    return out


def _grid(f, material, xs, ys, holes, u0, tint):
    def face(P):
        P = np.array(P)
        f.poly(material, [(*p, 0) for p in P], tint(P[:, 0], P[:, 1]), P + (u0, 0), (0, 0, 1))
    for v0, v1 in zip(ys, ys[1:]):
        for a, b in zip(xs, xs[1:]):
            u, v = (a + b) / 2, (v0 + v1) / 2
            o = next((o for o in holes if abs(u - o.u) < o.w / 2 and o.v < v < o.v + o.h), None)
            if o is None:
                face([(a, v0), (b, v0), (b, v1), (a, v1)])
            elif o.arch and abs(v0 - _spring(o)) < .005:
                for T in _spandrel(o, u < o.u, ys):
                    face(T)


def _spring(o):
    return o.v + o.h - o.arch * o.w / 2


def _spandrel(o, left, ys):
    """Triangles between an arch and the upper corner of its opening. They share every point of the wall around them."""
    n = _facets(o)
    q = _arc(o, n)[:, :2]
    q = q[n // 2:] if left else q[:n // 2 + 1]              # one half, walked over the crown to the left
    corner = np.array([o.u - o.w / 2 if left else o.u + o.w / 2, o.v + o.h])
    edge = [corner, *[(corner[0], y) for y in sorted(ys, reverse=True) if _spring(o) + .005 < y < corner[1] - .005]]
    foot, near = (q[0], q[1]) if not left else (q[-1], q[-2])
    out = [(near, a, b) for a, b in zip(edge, [*edge[1:], foot])]
    chain = q[1:] if not left else q[:-1]
    out += [(corner, a, b) for a, b in zip(chain, chain[1:])]
    return [T if np.cross(np.subtract(T[1], T[0]), np.subtract(T[2], T[0])) > 0 else (T[0], T[2], T[1]) for T in out]


def _painted(f, o):
    """An opening at the middle level: flat faces a hand in front of the wall."""
    w = .02
    n = 6 if o.arch else 0
    if o.band:
        f.poly(o.band_mat, _outline(o, n, w, o.band, o.v))
        w += .02
    q = _outline(o, n, w)
    kind = {'window': o.shut_mat if o.shut == 'closed' else 'glass_window', 'door': o.door, 'niche': 'plain_dark'}.get(o.kind, 'plain_dark')
    f.poly(kind, q, uv=q[:, :2] - (o.u - o.w / 2, o.v))
    leaf, v1 = o.leaf or o.w / 2, o.v + o.h - (o.arch * o.w / 2 if o.arch else 0)
    if o.shut in ('open', 'half'):
        f.rect(o.shut_mat, o.u + o.w / 2, o.v, o.u + o.w / 2 + leaf, v1, w + .02, .92, own=True, k=3.)
    if o.shut == 'open':
        f.rect(o.shut_mat, o.u - o.w / 2 - leaf, o.v, o.u - o.w / 2, v1, w + .02, .92, own=True, k=3.)
    if o.balcony:
        balcony(f, o.u - o.w / 2 - .45, o.u + o.w / 2 + .45, o.v, o.balcony, o.rail)
    if o.hood:
        f.box(o.band_mat, o.u - o.w / 2 - .2, o.v + o.h + .1, 0, o.u + o.w / 2 + .2, o.v + o.h + .28, .16, skip='b')


# ---- houses ------------------------------------------------------------------------------------------

CORNICE = [(0, -.42), (.06, -.42), (.06, -.30), (.18, -.22), (.18, -.12), (.34, -.04), (.34, 0)]
CORNICE_SMALL = [(0, -.22), (.05, -.22), (.05, -.14), (.18, -.05), (.18, 0)]
BAND = [(0, -.09), (.05, -.09), (.05, .07), (.03, .09), (0, .09)]


def simple(profile):
    """Profile with the detail of the level that is being built: far away only the largest step stays."""
    q = np.asarray(profile, float)
    out = q[:, 0].max()
    return q if lv() == 0 else np.array([(0, q[0, 1]), (out, q[0, 1] * .4 + q[-1, 1] * .6), (out, q[-1, 1])])


def house(outline_, y0, y1, material, sides=None, plinth=0., plinth_mat='ashlar_como', cornice=None, cornice_mat='stucco_trim', bands=(), band=BAND,
          band_mat='stucco_trim', quoins=0., quoin_mat='stucco_trim', skip=(), seed=0., plain=(), eaves=True):
    """Walls on an outline. sides: {side number: holes}. The first side runs from the first point to the second.
    plain: sides nobody sees, drawn one level coarser. skip: sides without a wall (built against another house)."""
    p, sides, g = ring(outline_), sides or {}, Geo()
    if not np.allclose(p[0], outline_[0]):
        hz.fail('house: give the outline from left to right as seen from outside (counter-clockwise, north up)')
    u = 0.
    for i in range(len(p)):
        a, b = p[i], p[(i + 1) % len(p)]
        if i not in skip:
            with level(min(2, lv() + (1 if i in plain else 0))):
                g.add(wall(a, b, y0, y1, material, sides.get(i, ()), u, plinth, eaves, seed + i, [plinth] if plinth else ()))
        u += float(np.linalg.norm(b - a))
    if lv() < 2:
        for v in bands:
            g.add(moulding(p, simple(band), band_mat, y0 + v))
    if plinth and lv() < 2:
        g.add(moulding(p, [(.05, 0), (.05, plinth - .05), (0, plinth)], plinth_mat, y0, tint=[(.72, .72, .70), (.95, .95, .95), (1, 1, 1)]))
    if cornice is not None:
        g.add(moulding(p, simple(cornice), cornice_mat, y1))
    if quoins and lv() == 0:
        g.add(corner_stones(p, y0 + plinth, y1 - (.45 if cornice is not None else 0), quoins, quoin_mat))
    return g


def corner_stones(p, y0, y1, size, material, h=.42):
    """Alternating long and short blocks on every outer corner."""
    g = Geo()
    d, n = normals(p)
    m = max(1, int((y1 - y0) / h))
    for i in range(len(p)):
        j = i - 1
        if d[j][0] * d[i][1] - d[j][1] * d[i][0] > -.3:        # only corners that stick out
            continue
        f, h1 = Faces(), (y1 - y0) / m
        for k in range(m):
            a, b = (size, size * .6) if k % 2 else (size * .6, size)
            v0, v1 = k * h1 + .012, (k + 1) * h1 - .012
            f.rect(material, -.03, v0, a, v1, .03, .96 if k % 3 else 1)
            f.poly(material, [(-.03, v0, -b), (-.03, v0, .03), (-.03, v1, .03), (-.03, v1, -b)], .96 if k % 3 else 1)
        g.add(f.geo(wall_frame(p[i], p[(i + 1) % len(p)], y0)))
    return g


# ---- roofs -------------------------------------------------------------------------------------------

def _clip(q, n, c):
    """The part of a convex polygon with n . p <= c."""
    out = []
    for a, b in zip(q, np.roll(q, -1, 0)):
        da, db = a @ n - c, b @ n - c
        if da <= 1e-9:
            out.append(a)
        if (da < -1e-9 and db > 1e-9) or (da > 1e-9 and db < -1e-9):
            out.append(a + (b - a) * da / (da - db))
    return np.array(out).reshape(-1, 2)


def roof(outline_, y, slope=.38, over=.45, material='tile_clay', gables=(), edge=.10, under='plain_eaves', caps=True, verge=.22, gutter='plain_gutter', slopes=None):
    """Hipped roof on a convex outline: the eaves lie `over` outside the walls at height y, every side rises with
    `slope` (rise / run). gables: sides that end upright. Returns Geo, .top is the height of the ridge."""
    p = ring(outline_)
    m = len(p)
    if not np.allclose(p[0], np.asarray(outline_, float)[0]):
        hz.fail('roof: outline must run counter-clockwise (north up)')
    e = grow(p, [verge if i in gables else over for i in range(m)])
    d, n = normals(e)
    s = np.broadcast_to(np.asarray(slope if slopes is None else slopes, float), (m,))
    planes = [i for i in range(m) if i not in gables]
    height = lambda i, q: s[i] * ((e[i] - q) @ n[i])
    f, top, seams = Faces(), y, []
    N = {i: unit([n[i][0] * s[i], 1, n[i][1] * s[i]]) for i in planes}
    for i in planes:
        q = e.copy()
        for j in planes:
            if j != i and len(q) > 2:                          # s_i (e_i - q) n_i <= s_j (e_j - q) n_j
                q = _clip(q, s[j] * n[j] - s[i] * n[i], s[j] * (e[j] @ n[j]) - s[i] * (e[i] @ n[i]))
        if len(q) < 3:
            continue
        h = height(i, q) + y + edge
        top = max(top, h.max())
        up = math.hypot(1, s[i])
        uv = np.stack([(q - e[i]) @ d[i], ((e[i] - q) @ n[i]) * up], 1)
        dirt = .94 + .06 * np.sin(q[:, :1] * .7 + q[:, 1:] * .9) - .10 * (uv[:, 1:] < .01)
        f.poly(material, np.stack([q[:, 0], h, q[:, 1]], 1), dirt * [1, 1, 1], uv, N[i])
        for a, b in zip(range(len(q)), np.roll(range(len(q)), -1)):
            for j in planes:
                if j > i and max(abs(height(i, q[k]) - height(j, q[k])) for k in (a, b)) < 1e-4 and math.dist(q[a], q[b]) > .3:
                    seams.append((np.array([q[a][0], h[a], q[a][1]]), np.array([q[b][0], h[b], q[b][1]]), N[i], N[j]))
    if caps and lv() < 2:
        for a, b, ni, nj in seams:
            t, crest = unit(b - a), unit(ni + nj) * .085
            for k, sign in ((ni, 1), (nj, -1)):
                side = np.cross(t, k)
                side = side * (1 if side @ (k - unit(ni + nj)) > 0 else -1) * .16 + k * .02
                P = [a + side, b + side, b + crest, a + crest]
                P = P if np.cross(P[1] - P[0], P[2] - P[0]) @ k > 0 else P[::-1]
                f.poly(material, P, .92, [(0, 0), (math.dist(a, b), 0), (math.dist(a, b), .18), (0, .18)])
    g = f.geo()
    if lv() < 2:
        g.add(moulding(e, [(0, 0), (.05, .02), (.05, edge + .01), (-.02, edge + .03)], gutter, y))
        soffit = Faces()
        for i in range(m):
            k = (i + 1) % m
            soffit.poly(under, [(p[i][0], y, p[i][1]), (p[k][0], y, p[k][1]), (e[k][0], y, e[k][1]), (e[i][0], y, e[i][1])], .8, n=(0, -1, 0))
        g.add(soffit.geo())
    g.top = top
    return g


def gable_wall(a, b, y, rise, material, holes=(), u0=0., apex=.5):
    """Triangle above a wall, from a to b, apex at the share `apex` of its length."""
    L = float(np.linalg.norm(np.subtract(b, a)))
    f = Faces()
    P = np.array([(0, 0), (L, 0), (L * apex, rise)])
    f.poly(material, [(*q, 0) for q in P], .97, P + (u0, y))
    for o in holes:
        q = _outline(o, _facets(o), .03)
        f.poly('plain_dark' if o.kind != 'window' else 'glass_window', q, uv=q[:, :2])
    return f.geo(wall_frame(a, b, y))


UP = rot('x', -90)                                         # lathe axis upright


def turned(profile, material, seg=16, **kw):
    """Turned part standing upright. profile: (radius, height) up the outside, then inwards."""
    return lathe(profile, material, max(4, seg if lv() == 0 else seg // 2 if lv() == 1 else seg // 3), **kw).moved(UP)


def steps(width, count, rise, run, material='ashlar_como', foot=0.):
    """Straight flight in front of a wall: top at height count * rise at z = 0, going down towards -z. foot: body below."""
    n = count if lv() == 0 else max(2, count // 3) if lv() == 1 else 1
    rise, run = rise * count / n, run * count / n
    q = [(n * run, foot)]
    for k in range(n):
        q += [((n - k) * run, (k + 1) * rise), ((n - k - 1) * run, (k + 1) * rise)]
    if lv() == 2:
        q = [(run, foot), (run, 0), (0, rise)]
    q = np.array(q + [(0, foot)])
    tint = np.where(q[:, 1:] < .3, .82, 1.) * np.ones(3)
    return moulding([(width / 2, 0), (-width / 2, 0)], q, material, closed=False, tint=tint)


# ---- balustrades -------------------------------------------------------------------------------------

def baluster(h, r=.075, material='ashlar_pale'):
    """Vase baluster with square foot and head, standing on y = 0."""
    if lv() == 0:
        g = lathe([(r * .55, .07), (r * .72, .09), (r, h * .30), (r * .86, h * .42), (r * .48, h * .66), (r * .62, h * .80), (r * .5, h - .06)], material, 7).moved(UP)
        b = Faces()
        for y in (0, h - .06):
            b.box(material, -r * .95, y, -r * .95, r * .95, y + .06 + .01 * (y == 0), r * .95, skip='td')
        return g.add(b.geo())
    return lathe([(r * .8, 0), (r, h * .3), (r * .5, h * .68), (r * .75, h)], material, 4).moved(UP)


def pier(size, h, material='ashlar_pale', ball=0.):
    """Square post with foot and cap, standing on y = 0."""
    s = size / 2
    q = box_plan(-s, -s, s, s)
    if lv() == 2:
        return block(size, h, size, material, 0)
    g = moulding(q, [(.03, 0), (.03, .14), (0, .17), (0, h - .16), (.05, h - .11), (.05, h - .03), (.02, h)] if lv() == 0 else [(0, 0), (0, h - .1), (.05, h - .1), (.05, h)], material)
    e = grow(q, .02 if lv() == 0 else .05)
    g.add(Faces().poly(material, [(x, h, z) for x, z in e], n=(0, 1, 0)).geo())
    if ball:
        g.add(ball_on(ball, material), move(0, h, 0))
    return g


def ball_on(r, material, seg=10):
    """Stone ball on a small neck."""
    a = np.radians(np.linspace(-62, 90, 7 if lv() == 0 else 4))
    return turned([(r * .55, 0), (r * .4, r * .25), *[(max(r * math.cos(t), 1e-4), r * 1.15 + r * math.sin(t)) for t in a]], material, seg)


def balustrade(length, h=.95, gap=.27, posts=(0., 1.), post=.36, material='ashlar_pale'):
    """Stone balustrade along +x from 0 to length, its middle on z = 0, its foot on y = 0. posts: places as shares of the
    length."""
    foot, head = .12, .13
    g = Geo()
    path = [(length, 0), (0, 0)]
    if lv() == 2:
        g.add(moulding(path, [(.10, 0), (.10, h - head), (.14, h - head), (.14, h), (-.14, h), (-.14, h - head), (-.10, h - head), (-.10, 0)], material, closed=False,
                       tint=[(.62,) * 3, (.62,) * 3, (.9,) * 3, (1,) * 3, (1,) * 3, (.9,) * 3, (.62,) * 3, (.62,) * 3]))
        return g
    base = [(.14, 0), (.14, foot - .02), (.12, foot), (-.12, foot), (-.14, foot - .02), (-.14, 0)]
    rail = [(.10, h - head), (.15, h - head + .05), (.15, h - .03), (.12, h), (-.12, h), (-.15, h - .03), (-.15, h - head + .05), (-.10, h - head), (.10, h - head)]
    if lv() == 1:
        base, rail = [(.14, 0), (.14, foot), (-.14, foot), (-.14, 0)], [(.14, h - head), (.14, h), (-.14, h), (-.14, h - head), (.14, h - head)]
    g.add(moulding(path, base, material, closed=False)).add(moulding(path, rail, material, closed=False))
    one, xs = baluster(h - foot - head, material=material), sorted(k * length for k in posts)
    edges = [0., *(v for x in xs for v in (x - post / 2, x + post / 2)), length]
    for a, b in zip(edges[::2], edges[1::2]):               # free runs between the posts and to the ends
        n = int(round((b - a) / gap))
        for k in range(n):
            g.add(one, move(a + (k + .5) * (b - a) / n, foot, 0))
    for x in xs:
        g.add(pier(post, h + .08, material), move(x, 0, 0))
    return g


# ---- weather -----------------------------------------------------------------------------------------

def weather(geo, f, only=None):
    """Multiply the colours by f(P, N) -> factors. only: start of the material names."""
    for c in geo.chunks:
        if only is None or c.mat.startswith(only):
            c.C = np.ones((len(c.P), 4)) if c.C is None else c.C.copy()
            c.C[:, :3] *= f(c.P, c.N)
    return geo


def waterline(P, N=None):
    """Lake side stone: black and green up to a hand above the mean water, pale tide mark, then clean."""
    y = P[:, 1:2]
    wet = np.clip(1 - (y - .26) / .34, 0, 1)
    pale = np.clip(1 - np.abs(y - .75) / .25, 0, 1) * .06
    return (1 - wet) * (1 + pale - .05) + wet * np.array([[.26, .29, .18]])

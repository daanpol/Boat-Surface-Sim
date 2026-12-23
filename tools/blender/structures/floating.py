"""floating - the two I-90 bridges over Lake Washington: pontoon modules to repeat and the four high ends.

Line, deck heights, widths, arches and masts are lidar and aerial photo measurements (i90-lines.json, made from
geo/washington/processed/bridges.json). Modules run from z = 0 to z = -length, x to the right (south when driving east).
The ends are built where they stand: their axes are the axes of the lake, only shifted by END[name]['at'].
"""
import json
from pathlib import Path

from st import *  # noqa: F401,F403
import st
from lake import *  # noqa: F401,F403

LINES = json.loads((Path(__file__).parent / 'i90-lines.json').read_text())
CONC = mat('concrete_bridge', '#beb8aa', .88, 0)
PONT = mat('concrete_pontoon', '#aaa496', .9, 0)
ROAD = mat('asphalt_i90', '#84827d', .9, 0)
STEEL_ = mat('steel_girder', '#a3a79f', .55, 0)
ARCH = mat('concrete_arch', '#cfc9b9', .85, 0)
TRUSS = mat('steel_truss', '#6f7a74', .55, 0)
GANTRY = mat('steel_gantry', '#8b7562', .5, 0)
SIGN = mat('plain_signback', '#8d9294', .5, 0)
MARK = mat('plain_mark', '#e6e4d8', .7, 0)
MAST = mat('metal_mast', '#8d9295', .5, 1)
LAMP_ = mat('light_road', '#ffe9c4', .3, 0)
MURROW, HADLEY = 109.7, 100.5                                        # pontoon lengths
ROW_M, ROW_H = 2.65, 2.40                                            # road above the water on the pontoons


class Way:
    """A path with its right hand side. s: distance along it."""

    def __init__(self, points, step=None):
        P = np.asarray(points, float)
        self.P = resample(P, step=step) if step else P
        T = np.gradient(self.P, axis=0)
        T[:, 1] = 0
        T = unit(T)
        self.R = np.stack([-T[:, 2], 0 * T[:, 0], T[:, 0]], 1)
        self.s = lengths(self.P)
        self.T = T

    def at(self, s, r=0., h=0.):
        f = lambda A: np.array([np.interp(s, self.s, A[:, k]) for k in range(3)])
        return f(self.P) + unit(f(self.R)) * r + (0, h, 0)

    def part(self, a, b):
        k = (self.s > a + .5) & (self.s < b - .5)
        return Way(np.concatenate([[self.at(a)], self.P[k], [self.at(b)]]))


def ribbon(way, bands):
    """Strips along a way. bands: (r0, h0, r1, h1, material, side) with side u d l r: where the strip looks."""
    g, k = Geo(), len(way.P)
    for r0, h0, r1, h1, material, side in bands:
        A, B = way.P + way.R * r0 + (0, h0, 0), way.P + way.R * r1 + (0, h1, 0)
        n = unit(np.cross(way.T, B - A))
        want = {'u': np.tile((0, 1., 0), (k, 1)), 'd': np.tile((0, -1., 0), (k, 1)), 'r': way.R, 'l': -way.R}[side]
        n = np.where(np.einsum('ij,ij->i', n, want)[:, None] < 0, -n, n)
        w = math.hypot(r1 - r0, h1 - h0)
        v0 = h0 if side in 'lr' else 0
        uv = np.concatenate([np.stack([way.s, np.full(k, v0)], 1), np.stack([way.s, np.full(k, v0 + (w if h1 >= h0 else -w))], 1)])
        g.add(st.chunk(material, np.concatenate([A, B]), np.concatenate([n, n]), uv, grid_faces(2, k)))
    return g


def barrier(r, h=.86, w=.36, inner=1, foot=0.):
    """New Jersey wall. inner: +1 when the road lies to its right."""
    a, b = (r, r + w) if inner > 0 else (r - w, r)
    lo, hi = min(a, b), max(a, b)
    return [(lo, foot, lo + .10, h, CONC, 'l'), (lo + .10, h, hi - .10, h, CONC, 'u'), (hi - .10, h, hi, foot, CONC, 'r')]


def dashes(way, r, on=3., every=12.2, w=.14, solid=False):
    g = Geo()
    L = way.s[-1]
    for s in ([0.] if solid else np.arange(1., L - on, every)):
        e = L if solid else s + on
        k = max(2, int((e - s) / 40) + 1) if solid else 2
        q = [(way.at(t, r - w / 2, .012), way.at(t, r + w / 2, .012)) for t in np.linspace(s, e, k)]
        for (a, b), (c, d) in zip(q, q[1:]):
            g.add(quad(a, b, d, c, MARK) if np.cross(b - a, d - b)[1] > 0 else quad(b, a, c, d, MARK))
    return g


def murrow_deck(way, lv, on_pontoon, girders=True):
    """Four lanes between barriers. on_pontoon: nothing below. girders: plate girders, else a truss comes there."""
    g = ribbon(way, [(-9.05, 0, 9.05, 0, ROAD, 'u')] + (barrier(-9.4) + barrier(9.4, inner=-1) if lv < 2 else [(-9.4, 0, -9.4, .86, CONC, 'l'), (-9.1, .86, -9.05, 0, CONC, 'r'), (9.4, 0, 9.4, .86, CONC, 'r'), (9.1, .86, 9.05, 0, CONC, 'l')]))
    if not on_pontoon:
        g.add(ribbon(way, [(-9.4, -.38, -9.4, 0, CONC, 'l'), (9.4, -.38, 9.4, 0, CONC, 'r'), (-9.4, -.38, 9.4, -.38, CONC, 'd')]))
        for r in (-6.6, 6.6) if girders else ():
            g.add(ribbon(way, [(r - .3, -2.6, r - .3, -.38, STEEL_, 'l'), (r + .3, -2.6, r + .3, -.38, STEEL_, 'r'), (r - .3, -2.6, r + .3, -2.6, STEEL_, 'd')]))
        if lv < 2 and girders:
            for r in (-2.2, 2.2):
                g.add(ribbon(way, [(r - .15, -1.5, r - .15, -.38, STEEL_, 'l'), (r + .15, -1.5, r + .15, -.38, STEEL_, 'r')]))
    if lv == 0:
        for r in (-3.6, 0, 3.6):
            g.add(dashes(way, r))
        for r in (-7.3, 7.3):
            g.add(dashes(way, r, solid=True))
    return g


def hadley_road(way, lv, on_pontoon, west=False):
    """Path, four lanes and, unless it runs on a viaduct of its own, the rail deck. r = 0 is the middle of the lanes."""
    edge = 9.0 if west else 23.3
    bands = [(-9.9, 0, 8.75, 0, ROAD, 'u')] + barrier(-10.3, .95) + barrier(-6.95, .86) + barrier(9.0 if west else 9.3, inner=-1)
    if not west:
        bands += [(9.3, .10, 23.0, .10, CONC, 'u')] + barrier(23.3, .95, inner=-1)
    if lv == 2:
        bands = [(-10.1, 0, edge, 0, ROAD, 'u'), (-10.3, 0, -10.3, .95, CONC, 'l'), (-10.0, .95, -9.95, 0, CONC, 'r'), (edge, 0, edge, .95, CONC, 'r'), (edge - .3, .95, edge - .3, 0, CONC, 'l')]
    g = ribbon(way, bands)
    if not on_pontoon:
        g.add(ribbon(way, [(-10.3, -.40, -10.3, 0, CONC, 'l'), (edge, -.40, edge, 0, CONC, 'r'), (-10.3, -.40, edge, -.40, CONC, 'd')]))
        for r, w in ((-4.5, 5.6), (4.0, 5.6)) if west else ((-4.5, 5.6), (4.5, 5.6), (16.5, 6.6)):
            g.add(ribbon(way, [(r - w / 2, -2.9, r - w / 2 - .5, -.40, CONC, 'l'), (r + w / 2, -2.9, r + w / 2 + .5, -.40, CONC, 'r'), (r - w / 2, -2.9, r + w / 2, -2.9, CONC, 'd')]))
    if lv == 0:
        for r in (-3.2, .4, 4.0):
            g.add(dashes(way, r))
    return g if west else g.add(tracks(way, 16.4, lv, .10))


def tracks(way, r, lv, h=0.):
    """Two tracks 5.6 m apart on plinths."""
    g = Geo()
    if lv < 2:
        for c in (r - 2.8, r + 2.8):
            g.add(ribbon(way, [(c - 1.25, h + .02, c + 1.25, h + .02, mat('concrete_plinth', '#8f8b82', .92, 0), 'u')]))
            for q in (-.75, .75) if lv == 0 else ():
                g.add(ribbon(way, [(c + q - .04, h + .20, c + q + .04, h + .20, mat('metal_rail', '#8b8580', .35, 1), 'u'), (c + q - .05, h, c + q - .05, h + .20, mat('rust_rail', '#5a3d2e', .9, 0), 'l'), (c + q + .05, h, c + q + .05, h + .20, mat('rust_rail', '#5a3d2e', .9, 0), 'r')]))
    return g


def catenary(way, stations, r, h, lv):
    """Portals over both tracks, 7 m high: two posts and a beam with round corners."""
    g = Geo()
    for s in stations:
        w = 13.1
        if lv == 2:
            g.add(bar(way.at(s, r, h), way.at(s, r, h + 7), .3, .3, MAST, up=way.T[0], caps=False))
            continue
        P = [way.at(s, r, h), way.at(s, r, h + 6.3), way.at(s, r + .7, h + 7.0), way.at(s, r + w - .7, h + 7.0), way.at(s, r + w, h + 6.3), way.at(s, r + w, h)]
        g.add(sweep(rect(.26, .26), P, MAST, up=way.T[0], caps=False))
        for q in (3.85, 9.45) if lv == 0 else ():                    # what holds the wires
            g.add(rod(way.at(s, r + q, h + 6.9), way.at(s, r + q, h + 5.4), .035, MAST, 3, caps=False))
    return g


def pontoon(way, half, top, lv, mid=0., low=-1.2):
    """Concrete box in the water with a waterline stain and a kerb."""
    a, b = mid - half, mid + half
    split = [(low, .25), (.25, .8), (.8, top)] if lv < 2 else [(low, top)]
    g = Geo()
    for y0, y1 in split:
        s = ribbon(way, [(a, y0, a, y1, PONT, 'l'), (b, y0, b, y1, PONT, 'r')])
        g.add(ink(s, '#8a8f84' if y1 == .25 else '#d3d2c8' if y1 == .8 else '#ffffff') if lv < 2 else s)
    g.add(ribbon(way, [(a, top, b, top, PONT, 'u')]))
    for s, sign in ((way.s[0], -1), (way.s[-1], 1)):
        p = [way.at(s, r, 0) for r in (a, b)]
        P = np.array([p[0] + (0, low, 0), p[1] + (0, low, 0), p[1] + (0, top, 0), p[0] + (0, top, 0)])
        P[:, 1] = [low, low, top, top]
        g.add(quad(*P, PONT, True))
    return g


def flat(way, y):
    """The same way at a fixed height above the water."""
    P = way.P.copy()
    P[:, 1] = y
    return Way(P)


def joint(way, s, half, h, mid=0.):
    """Steel cover over the gap between two pontoons."""
    return quad(way.at(s - .25, mid - half, h), way.at(s - .25, mid + half, h), way.at(s + .25, mid + half, h), way.at(s + .25, mid - half, h), mat('steel_joint', '#4a4c4e', .5, 0), True)


def murrow_module(lv):
    """One pontoon of 109.7 m with the road on its deck."""
    way = Way([(0, 0, -s) for s in np.linspace(0, MURROW, {0: 9, 1: 4, 2: 2}[lv])])
    g = pontoon(flat(way, 0), 9.15, 2.35, lv).add(murrow_deck(Way(way.P + (0, ROW_M, 0)), lv, True))
    g.add(ribbon(Way(way.P + (0, ROW_M, 0)), [(-9.4, -.45, -9.4, 0, CONC, 'l'), (9.4, -.45, 9.4, 0, CONC, 'r'), (-9.4, -.45, -9.1, -.45, CONC, 'd'), (9.1, -.45, 9.4, -.45, CONC, 'd')]))
    if lv < 2:
        g.add(joint(Way(way.P + (0, ROW_M, 0)), .3, 9.0, .01))
        g.add(rod((-9.25, 3.45, -.6), (-9.25, 6.2, -.6), .07, MAST, 5)), g.add(rod((-9.25, 6.15, -.6), (-7.9, 6.35, -.6), .045, MAST, 4)), g.add(block(.42, .10, .22, LAMP_, 0), move(-7.8, 6.27, -.6))
        for z in np.arange(-9, -MURROW, -18.3) if lv == 0 else ():   # hatches, bollards and fenders on the sides
            for s in (-1, 1):
                g.add(block(.18, 1.5, .5, mat('timber_fender', '#5d5348', .9, 0), 0), move(s * 9.24, .3, z))
    return g


def hadley_module(lv):
    """One pontoon of 100.5 m: path, four lanes and two light rail tracks."""
    way = Way([(0, 0, -s) for s in np.linspace(0, HADLEY, {0: 9, 1: 4, 2: 2}[lv])])
    road = Way(way.P + (0, ROW_H, 0))
    g = pontoon(flat(way, 0), 16.0, 2.0, lv, mid=6.5).add(hadley_road(road, lv, True))
    g.add(ribbon(road, [(-10.3, -.55, -10.3, 0, CONC, 'l'), (23.3, -.55, 23.3, 0, CONC, 'r'), (-10.3, -.55, -9.5, -.55, CONC, 'd'), (22.5, -.55, 23.3, -.55, CONC, 'd')]))
    g.add(catenary(road, (25.1, 75.4), 9.75, .1, lv))
    if lv < 2:
        g.add(joint(road, .3, 16.6, .115, 6.5))
        g.add(ribbon(road, [(-10.12, .95, -10.12, 1.75, mat('grid_rail', '#4a4b4a', .6, 0), 'l'), (-10.10, .95, -10.10, 1.75, mat('grid_rail'), 'r')]))
    return g


def wires_hadley(way, length, stations, h):
    """Contact and messenger wires over both tracks for Part.wire."""
    out = []
    ss = [0, *stations, length]
    for r in (13.6, 19.2):
        out.append([way.at(s, r, h + 5.4) for s in (0, length)])
        line = []
        for a, b in zip(ss, ss[1:]):
            for t in (0, .5):
                dip = .9 if t else (0 if a else .9)
                line.append(way.at(a + (b - a) * t, r, h + 6.6 - dip))
        out.append(line + [way.at(length, r, h + 5.7)])
    return out


# ---- the high ends -------------------------------------------------------------------------------

END = {   # which line, from x to x, the pontoons below it, columns, arch, wide platform
    'i90_murrow_west': dict(line='murrow', x=(-865, -256.6), float=(-476, -256.6), columns=-330, arch=(-585, -516), platform=(-476, -457), at=(-560, 0, -1550)),
    'i90_murrow_east': dict(line='murrow', x=(1279.2, 1794), float=(1279.2, 1534), columns=1370, arch=(1573, 1640), platform=(1514, 1534), at=(1536, 0, -1500)),
    'i90_hadley_west': dict(line='hadley', x=(-893, 94.5), float=(-408, 94.5), columns=0, arch=None, platform=(-408, -385), at=(-400, 0, -1590)),
    'i90_hadley_east': dict(line='hadley', x=(1200, 1786), float=(1200, 1360), columns=1230, arch=None, platform=(1337, 1360), at=(1493, 0, -1555)),
}
RAIL_WEST = [(-893, 15.9), (-653, 15.5), (-585, 15.3), (-480, 14.9), (-420, 14.2), (-380, 13.3)]


def _across(way, s):
    """Axes at a place of the way: x to the right, z back along it."""
    M, r, t = np.eye(4), unit(np.array([np.interp(s, way.s, way.R[:, k]) for k in range(3)])), None
    M[:3, 0], M[:3, 2] = r, np.cross(r, (0, 1, 0))
    p = way.at(s)
    M[:3, 3] = p[0], 0, p[2]
    return M


def bent(way, s, columns, base, lv, cap, depth, radius=1.0, square=False):
    """Pier under the deck. On the pontoons a frame of thin posts, else columns that widen towards the girders and
    stand on a long footing in the water; the girders get haunches there."""
    g = Geo()
    top = way.at(s)[1] - depth
    if top - base < 1.2:
        return g
    if square:
        beam = min(1.6, (top - base) * .5)
        g.add(bar(way.at(s, cap[0], -depth - beam / 2), way.at(s, cap[1], -depth - beam / 2), .9, beam, CONC))
        for r in columns:
            c = way.at(s, r)
            g.add(bar((c[0], base, c[2]), (c[0], top - beam + .02, c[2]), radius * 1.6, radius * 1.6, CONC, up=way.T[0], caps=False))
        return g
    M = _across(way, s)
    for r in columns:
        h = top - base
        g.add(block(radius * 2.2, h, radius * 1.7, CONC, .25 if lv == 0 else 0, taper=(1.35, 2.3)), M @ move(r, base, 0))
        if lv < 2:                                                   # haunch: the girder grows towards the pier
            for m in (-1, 1):
                w = radius * 2.6
                a, b, c, d = (r - w, top, m * 9.), (r + w, top, m * 9.), (r + w, top - 1.9, m * radius * 1.7), (r - w, top - 1.9, m * radius * 1.7)
                q = Geo().add(quad(*((a, b, c, d) if m > 0 else (b, a, d, c)), CONC))
                for x, n in ((r - w, -1), (r + w, 1)):
                    T = np.array([(x, top, m * 9.), (x, top - 1.9, m * radius * 1.7), (x, top, m * radius * 1.7)])
                    q.add(st.chunk(CONC, T, np.tile((n, 0, 0), (3, 1)), T[:, [2, 1]], [[0, 1, 2]]))
                if q.chunks[0].N[0][1] > 0:
                    q.chunks[0].N *= -1
                    q.chunks[0].F = q.chunks[0].F[:, ::-1]
                g.add(q, M)
    lo, hi = min(columns), max(columns)
    g.add(block(hi - lo + radius * 4.4, 2.9, radius * 4.0, PONT, .2 if lv == 0 else 0), M @ move((lo + hi) / 2, -1.3, 0))
    return g


def arch_over(way, a, b, lv, rise=11.2, half=10.0):
    """The concrete arch over the road: two ribs that lean towards each other, flat on top, dense hangers, and eye
    shaped braces between them."""
    g, n = Geo(), {0: 19, 1: 11, 2: 7}[lv]
    f = lambda t: 1 - abs(2 * (t - a) / (b - a) - 1) ** 2.5
    rib = lambda t, m, h=0.: way.at(t, m * (half - 3.4 * f(t)), rise * f(t) - .9 + h)
    s = a + (b - a) * (.5 - .5 * np.cos(np.linspace(0, math.pi, n)))
    for m in (-1, 1):
        g.add(sweep(rect(1.5, 1.5), [rib(t, m) for t in s], ARCH, up=(0, 1, 0)))
        for t in np.linspace(a, b, {0: 19, 1: 10}.get(lv, 2))[1:-1]:
            if f(t) * rise > 2.2:
                g.add(rod(rib(t, m, -.6), way.at(t, m * half, -.2), .10, TRUSS, 4 if lv == 0 else 3, caps=False))
    for u in (.24, .41, .59, .76) if lv < 2 else (.3, .7):           # each brace is a ring stretched across the road
        t0 = a + (b - a) * u
        k = {0: 7, 1: 4, 2: 2}[lv]
        for side in (-1, 1):
            P = []
            for x in np.linspace(-1, 1, k):
                t = t0 + side * 2.6 * math.sqrt(max(0, 1 - x * x)) if k > 2 else t0
                e = rib(t0, 1)
                c = way.at(t, x * (half - 3.4 * f(t0)), rise * f(t0) - .7)
                P.append((c[0], e[1] + .2, c[2]))
            g.add(sweep(rect(.9, .8), P, ARCH, up=(0, 1, 0), caps=False))
            if k == 2:
                break
    return g


def deck_truss(way, a, b, lv, half=7.6, top=-.40, deep=5.2, bay=7.2):
    """Steel trusses under the road between the shore and the arch."""
    g = Geo()
    n = max(2, int(round((b - a) / bay)))
    if lv == 2:
        return ribbon(way.part(a, b), [(m * half, top - deep, m * half, top - deep + .8, TRUSS, 'l' if m < 0 else 'r') for m in (-1, 1)] + [(m * half, top - .8, m * half, top, TRUSS, 'l' if m < 0 else 'r') for m in (-1, 1)])
    s = np.linspace(a, b, n + 1)
    for m in (-1, 1):
        w = way.part(a, b)
        for h in (top - .35, top - deep):
            g.add(ribbon(w, [(m * half - .3, h - .35, m * half - .3, h + .35, TRUSS, 'l'), (m * half + .3, h - .35, m * half + .3, h + .35, TRUSS, 'r'), (m * half - .3, h - .35, m * half + .3, h - .35, TRUSS, 'd')]))
        for i in range(n):
            lo, hi = way.at(s[i], m * half, top - deep), way.at(s[i], m * half, top - .3)
            lo1, hi1 = way.at(s[i + 1], m * half, top - deep), way.at(s[i + 1], m * half, top - .3)
            g.add(bar(*((lo, hi1) if i % 2 else (hi, lo1)), .34, .34, TRUSS, caps=False))
            if lv == 0:
                g.add(bar(lo, hi, .26, .26, TRUSS, up=(1, 0, 0), caps=False))
    for i in range(0, n + 1, 1 if lv == 0 else 3):
        g.add(bar(way.at(s[i], -half, top - deep), way.at(s[i], half, top - deep), .3, .3, TRUSS, caps=False))
    return g


def sign_gantry(way, s, r0, r1, lv, h=.8):
    """Brown portal over the lanes with one large and one small sign."""
    if lv == 2:
        return Geo()
    g = sweep(rect(.5, .6), [way.at(s, r0, h), way.at(s, r0, 7.3), way.at(s, r1, 7.3), way.at(s, r1, h)], GANTRY, up=way.T[0], caps=False)
    for r, w, t in ((r0 + (r1 - r0) * .36, 8.4, 2.8), (r0 + (r1 - r0) * .82, 3.6, 2.2)):
        a, b = way.at(s + .5, r - w / 2, 7.6 - t / 2), way.at(s + .5, r + w / 2, 7.6 - t / 2)
        g.add(quad(a, b, b + (0, t, 0), a + (0, t, 0), SIGN)), g.add(quad(b, a, a + (0, t, 0), b + (0, t, 0), mat('plain_signgreen', '#1f6b45', .4, 0)).moved(move(*(way.T[0] * .06))))
    return g


def bridge_end(name, lv):
    e = END[name]
    line = [p for p in LINES[e['line']] if e['x'][0] - 1 < p[0] < e['x'][1] + 1]
    first, last = LINES[e['line']], e['x']
    ends = [[x, *[float(np.interp(x, [p[0] for p in first], [p[k] for p in first])) for k in (1, 2)]] for x in last]
    P = np.array([ends[0], *[p for p in line if last[0] + 5 < p[0] < last[1] - 5], ends[1]])
    murrow, west = e['line'] == 'murrow', name.endswith('west')
    # The lidar line is smoothed; on the pontoons the road is level.
    P[:, 1] = np.convolve(np.pad(P[:, 1], 2, 'edge'), np.ones(5) / 5, 'valid')
    low = ROW_M if murrow else ROW_H
    on = P[:, 0] >= e['columns'] if west else P[:, 0] <= e['columns']
    P[on, 1] = low
    P[:, 1] = np.maximum(P[:, 1], low)
    O = np.array(e['at'], float)
    P = P - O
    if lv:
        P = np.concatenate([P[:1], P[1:-1][::{1: 2, 2: 4}[lv]], P[-1:]])
    way = Way(P)
    s_of = lambda x: float(np.interp(x - O[0], way.P[:, 0], way.s))
    a, b = (0, s_of(e['columns'])) if west else (s_of(e['columns']), way.s[-1])
    high, level_ = way.part(a, b), way.part(b, way.s[-1]) if west else way.part(0, a)
    g = Geo()
    deck = (lambda w, on_: murrow_deck(w, lv, on_)) if murrow else (lambda w, on_: hadley_road(w, lv, on_, west=False))
    f0, f1 = s_of(e['float'][0]), s_of(e['float'][1])
    g.add(pontoon(flat(way.part(f0, f1), 0), 9.15 if murrow else 16.0, low - .30, lv, mid=0 if murrow else 6.5))
    p0, p1 = s_of(e['platform'][0]), s_of(e['platform'][1])
    g.add(pontoon(flat(way.part(p0, p1), 0), 25 if murrow else 29.5, low - .25, lv, mid=0 if murrow else 6.5))
    g.add(deck(level_, True))
    skirt = (9.4, 9.4) if murrow else (10.3, 23.3)
    g.add(ribbon(level_, [(-skirt[0], -.45, -skirt[0], 0, CONC, 'l'), (skirt[1], -.45, skirt[1], 0, CONC, 'r')]))
    if murrow and west:                                             # trusses from the shore to the arch
        cut = s_of(e['arch'][0])
        g.add(murrow_deck(way.part(0, cut), lv, False, False)), g.add(murrow_deck(way.part(cut, b), lv, False)), g.add(deck_truss(way, 0, cut, lv))
    elif murrow or not west:
        g.add(deck(high, False))
    else:                                                            # the tracks leave the road and run lower
        cut = s_of(-380)
        g.add(hadley_road(way.part(cut, b), lv, False)), g.add(hadley_road(way.part(0, cut), lv, False, west=True))
        R = way.part(0, cut)
        Q = R.P + R.R * 16.4
        Q[:, 1] = np.interp(Q[:, 0] + O[0], *np.array(RAIL_WEST).T) - O[1]
        rail_ = Way(Q)
        g.add(ribbon(rail_, [(-6.6, 0, 6.6, 0, CONC, 'u'), (-6.6, -.4, -6.6, 1.0, CONC, 'l'), (-6.35, 1.0, -6.3, 0, CONC, 'r'), (6.6, -.4, 6.6, 1.0, CONC, 'r'), (6.35, 1.0, 6.3, 0, CONC, 'l'), (-6.6, -.4, 6.6, -.4, CONC, 'd'),
                             (-3.2, -2.5, -3.8, -.4, CONC, 'l'), (3.2, -2.5, 3.8, -.4, CONC, 'r'), (-3.2, -2.5, 3.2, -2.5, CONC, 'd')])), g.add(tracks(rail_, 0, lv))
        for s in np.arange(22, rail_.s[-1] - 5, 37.):
            g.add(bent(rail_, s, (0,), low - .3 if s > f0 else -3., lv, (-3.4, 3.4), 2.5, .95))
        g.add(catenary(rail_, np.arange(20, rail_.s[-1], 53.4), -5.9, 0, lv))
    # Columns: close together on the pontoons, far apart between them and the shore.
    depth = 2.6 if murrow else 2.9
    cols, beam = ((-5.6, 5.6), (-8.2, 8.2)) if murrow else ((-6.5, 4.6, 16.5), (-9.4, 21.0))
    if not murrow and west:
        narrow = ((-5.2, 5.0), (-9.4, 8.2))
    for s in np.arange(a + 6, b, 18.3 if lv < 2 else 36.6):
        if f0 - 2 < s < f1 + 2:
            c, w = narrow if (not murrow and west and s < s_of(-380)) else (cols, beam)
            g.add(bent(way, s, c, low - .3, lv, w, depth, .45, True))
    shore = (0, f0) if west else (f1, way.s[-1])
    for s in np.arange(shore[0] + 14, shore[1] - 8, 43.):
        c, w = narrow if (not murrow and west) else (cols, beam)
        g.add(bent(way, s, c, -3., lv, w, 5.8 if murrow and west and s < s_of(e['arch'][0]) else depth, 1.15))
    if not murrow:
        for x in (-790, -640, -470) if west else (1700,):
            g.add(sign_gantry(way, s_of(x), -7.2, 9.2, lv))
        rail_top = [(-10.12, .95, -10.12, 2.35, mat('grid_rail', '#4a4b4a', .6, 0), 'l'), (-10.10, .95, -10.10, 2.35, mat('grid_rail'), 'r')]
        g.add(ribbon(way, rail_top) if lv < 2 else Geo())
    if e['arch']:
        g.add(arch_over(way, s_of(e['arch'][0]), s_of(e['arch'][1]), lv))
    if not murrow:
        level_masts = [x for x in np.arange(-14, 1786, 53.4) if (x > (-380 if west else e['x'][0])) and x < e['x'][1] and e['x'][0] < x]
        g.add(catenary(way, [s_of(x) for x in level_masts], 9.75, .1, lv))
    if lv < 2:
        for s in np.arange(20, way.s[-1], 55 if lv == 0 else 110):   # road lamps on the north wall
            q = way.at(s, -9.25 if murrow else -6.8, .8)
            g.add(rod(q, q + (0, 8.0, 0), .08, MAST, 5 if lv == 0 else 3)), g.add(rod(q + (0, 8, 0), way.at(s, (-9.25 if murrow else -6.8) + 2.2, 9.0), .05, MAST, 3)), g.add(block(.7, .1, .3, LAMP_, 0), move(*way.at(s, (-9.25 if murrow else -6.8) + 2.3, 8.9)))
    return g


def module_places():
    """Rows for the world: [kind, x, y, z, heading] of every pontoon module."""
    rows = []
    for kind, line, first, step, count in (('i90_murrow', 'murrow', -256.6, MURROW, 14), ('i90_hadley', 'hadley', 94.5, HADLEY, 11)):
        L = np.array(LINES[line])
        z = lambda x: float(np.interp(x, L[:, 0], L[:, 2]))
        for i in range(count):
            x = first + i * step * math.cos(math.atan2(z(1200) - z(100), 1100))
            rows.append([kind, round(x, 2), 0, round(z(x), 2), round(90 + math.degrees(math.atan2(z(1200) - z(100), 1100)), 3)])
    return rows

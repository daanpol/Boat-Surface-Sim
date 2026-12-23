"""towers - downtown Seattle as seen over the ridge from Lake Washington, 5.5 km away.

Footprints and heights are building parts of OpenStreetMap (ODbL, seattle-towers.json, made by
geo/washington/work/towers_group.py): x east, z south, metres about the middle of each tower, y = 0 its ground.
The fronts are cut into strips of glass and stone per few storeys, so nothing lies on top of anything else.

    tower('columbia', level)   Geo          TOWERS[name]   {'at': [x, y, z] in the lake frame, 'height', 'parts'}
"""
import json
from pathlib import Path

from st import *  # noqa: F401,F403
import st
from lake import *  # noqa: F401,F403

TOWERS = json.loads((Path(__file__).parent / 'seattle-towers.json').read_text())
MIRROR = {'dark': '#2a3440', 'blue': '#5d7f95', 'green': '#5f7f80', 'bronze': '#4a3d34', 'pale': '#86a0ae', 'grey': '#5a6a75'}   # glass as it looks from 5 km
FACE = mat('plain_front', '#ffffff', .55, 0)                          # stone, metal and panels, colour per vertex
ROOF = mat('gravel_roof', '#8f8d88', .95, 0)
GLASSES = {'dark': mat('glass_dark', '#0b1014', .08, 0), 'blue': mat('glass_blue', '#2c4a5e', .07, 0), 'green': mat('glass_green', '#2f4c4b', .08, 0), 'bronze': mat('glass_bronze', '#2b211a', .10, 0),
           'pale': mat('glass_pale', '#54707f', .08, 0), 'grey': mat('glass_grey', '#27323a', .08, 0)}

# front: kind, glass, colour of stone or metal, storey height of one strip pair, share of glass, width of a pier bay.
# bands: glass and spandrel strips. piers: glass between upright strips. skin: curtain wall with thin lines.
LOOK = {
    'columbia': ('bands', 'dark', '#15181b', 7.6, .62, 0), '1201third': ('piers', 'blue', '#b7a692', 0, .5, 6.5), 'twounion': ('bands', 'green', '#c9ced0', 7.8, .52, 0), 'municipal': ('bands', 'grey', '#a48d80', 7.2, .5, 0),
    'rainiersquare': ('skin', 'blue', '#9db0bb', 8.4, .9, 0), 'f5': ('skin', 'blue', '#8ba1ad', 9.0, .92, 0), 'safeco': ('piers', 'bronze', '#2f2823', 0, .6, 5.6), 'twoandu': ('skin', 'pale', '#dfe4e6', 8.0, .84, 0),
    'wellsfargo': ('bands', 'bronze', '#6d4c3f', 7.4, .5, 0), '901fifth': ('piers', 'grey', '#b3aa9d', 0, .45, 5.2), '800fifth': ('bands', 'bronze', '#9b8874', 7.8, .5, 0), 'fourthmadison': ('bands', 'pale', '#c3c9c8', 7.8, .6, 0),
    'marion': ('piers', 'grey', '#c9c2b4', 0, .5, 6.0), 'qualtrics': ('skin', 'pale', '#cfd7db', 8.2, .86, 0), 'rainier': ('piers', 'grey', '#dcd7cb', 0, .38, 3.6), 'hyatt': ('bands', 'pale', '#d7dadb', 6.6, .58, 0),
    'doppler': ('skin', 'grey', '#7d8d96', 8.2, .82, 0), 'dayone': ('skin', 'blue', '#a8b6bd', 8.2, .84, 0), 'reinvent': ('skin', 'grey', '#c4b48a', 8.2, .82, 0), 'blackfoot': ('bands', 'dark', '#6e7a81', 8.0, .66, 0),
    'firstlight': ('skin', 'pale', '#dce1e3', 6.4, .82, 0), 'qwest': ('bands', 'grey', '#c7bfb0', 7.6, .5, 0), 'jackson': ('piers', 'bronze', '#b9a68e', 0, .5, 6.4), 'oneunion': ('bands', 'grey', '#d4d6d3', 7.6, .5, 0),
    '1111third': ('bands', 'dark', '#4b4f53', 7.6, .6, 0), 'olive8': ('skin', 'green', '#a9bfb9', 6.2, .84, 0), 'premiere': ('bands', 'grey', '#d3cdc0', 6.0, .46, 0), 'kinects': ('bands', 'pale', '#e4e6e5', 6.2, .55, 0),
    'nexus': ('skin', 'pale', '#eceeed', 6.2, .78, 0),
}


def ccw(points):
    """Outline with the solid on the left when seen from above with x right and z down the page."""
    P = np.asarray(points, float)
    a = np.sum(P[:, 0] * np.roll(P[:, 1], -1) - np.roll(P[:, 0], -1) * P[:, 1])
    return P if a > 0 else P[::-1]


def thin(P, tolerance):
    """Closed outline without the corners that lie within the tolerance of their neighbours' line."""
    P = list(P)
    while len(P) > 5:
        d = []
        for i in range(len(P)):
            a, b, c = P[i - 1], P[i], P[(i + 1) % len(P)]
            e = c - a
            d.append(abs(e[0] * (b - a)[1] - e[1] * (b - a)[0]) / max(np.linalg.norm(e), .01))
        i = int(np.argmin(d))
        if d[i] > tolerance:
            break
        P.pop(i)
    return np.array(P)


def cap(points, y, material=ROOF, colour=None):
    """Flat roof."""
    P = ccw(points)
    V, F = fill([P])
    g = st.chunk(material, np.stack([V[:, 0], np.full(len(V), y), V[:, 1]], 1), np.tile((0, 1, 0), (len(V), 1)), V, F)
    return ink(g, colour) if colour else g


def grown(points, d):
    """Outline moved outwards by d (corners mitred)."""
    P = ccw(points)
    e = unit(np.roll(P, -1, 0) - P)
    n = np.stack([e[:, 1], -e[:, 0]], 1)
    m = n + np.roll(n, 1, 0)
    return P + m / np.maximum((m * m).sum(1, keepdims=True), .3) * 2 * d


def walls(points, rows, rng=None, top=None):
    """Walls along an outline in horizontal strips. rows: (y0, y1, material, colour or None). top: outline at the last
    y, for walls that lean. Glass strips get a slightly different tilt each, so that the sky breaks up in them."""
    P = ccw(points)
    Q = P if top is None else np.asarray(top, float)
    lo, hi = rows[0][0], rows[-1][1]
    by = {}
    for y0, y1, material, colour in rows:
        t0, t1 = (y0 - lo) / (hi - lo), (y1 - lo) / (hi - lo)
        A, B = P + (Q - P) * t0, P + (Q - P) * t1
        for i in range(len(P)):
            j = (i + 1) % len(P)
            a, b, c, d = (A[j][0], y0, A[j][1]), (A[i][0], y0, A[i][1]), (B[i][0], y1, B[i][1]), (B[j][0], y1, B[j][1])
            w = math.dist(a, b)
            if w < .05:
                continue
            g = quad(a, b, c, d, material)
            ch = g.chunks[0]
            out = np.array([P[j][1] - P[i][1], 0, P[i][0] - P[j][0]])
            if ch.N[0] @ out < 0:
                g = quad(b, a, d, c, material)
                ch = g.chunks[0]
            if rng is not None and material.startswith('glass'):
                ch.N = unit(ch.N + rng.normal(0, .006, 3))
            shade = 1. if colour is None else rgb(colour) if isinstance(colour, str) else np.asarray(colour)
            if rng is not None and material.startswith('glass'):
                shade = rng.uniform(.78, 1.12) * np.ones(3)
            ch.C = np.concatenate([np.tile(np.ones(3) * shade, (4, 1)), np.ones((4, 1))], 1)
            by.setdefault(material, []).append(ch)
    return Geo([c for v in by.values() for c in v])


def strips_of(lo, hi, look, level):
    """The strips of one wall from foot to roof."""
    kind, glass, colour, storey, share, _ = look
    glass = GLASSES[glass]
    H = hi - lo
    if level == 2:
        return [(lo, hi, FACE, None)]
    if kind == 'piers':
        n = max(1, int(round(H / {0: 26, 1: 60}[level])))
        rows, y = [], lo
        for i in range(n):                                          # a dark belt now and then
            y1 = lo + H * (i + 1) / n
            rows += [(y, y1 - 1.6, glass, None), (y1 - 1.6, y1, FACE, colour)]
            y = y1
        return rows
    n = max(1, int(round(H / (storey * {0: .62, 1: 2.4}[level] * (1.5 if look[1] == 'dark' else 1)))))
    h = H / n
    # Panels are never as hard against the glass as their own colour says: blinds, dirt and reflections even them out.
    k = {0: .30, 1: .62}[level]
    colour = rgb(colour) * (1 - k) + mean_colour(look) * k
    rows = []
    for i in range(n):
        y = lo + i * h
        rows += [(y, y + h * (1 - share), FACE, colour), (y + h * (1 - share), y + h, glass, None)]
    return rows


def mean_colour(look):
    """What is left of a front far away: glass that mirrors a pale sky and its frame."""
    k = look[4]
    return rgb(MIRROR[look[1]]) * k + rgb(look[2]) * (1 - k)


def block_of(points, lo, hi, look, level, rng, roof=True):
    P = ccw(points)
    if len(P) > 10:                                                  # shallow curves need few corners at this distance
        P = thin(P, {0: 1.2, 1: 2.5, 2: 4.}[level])
    rows = strips_of(lo, hi, look, level)
    if level == 2:
        g = walls(P, rows)
        ink(g, mean_colour(look))
    else:
        g = walls(P, rows, rng)
    kind, bay = look[0], look[5]
    if kind == 'piers' and level < 2:                                # upright strips in front of the glass
        bay *= {0: 1, 1: 2.6}[level]
        for i in range(len(P)):
            a, b = P[i], P[(i + 1) % len(P)]
            w = np.linalg.norm(b - a)
            if w < 3:
                continue
            e = (b - a) / w
            out = np.array([e[1], -e[0]])
            n = max(1, int(round(w / bay)))
            half = w / n * (1 - look[4]) / 2
            for k in range(n + 1):
                m = a + e * np.clip(w * k / n, half, w - half) + out * .35
                p, q = m - e * half, m + e * half
                s = quad((q[0], lo, q[1]), (p[0], lo, p[1]), (p[0], hi, p[1]), (q[0], hi, q[1]), FACE)
                if s.chunks[0].N[0] @ np.array([out[0], 0, out[1]]) < 0:
                    s = quad((p[0], lo, p[1]), (q[0], lo, q[1]), (q[0], hi, q[1]), (p[0], hi, p[1]), FACE)
                g.add(ink(s, look[2]))
                if level == 0:                                       # one lit flank
                    r = p - out * .35
                    g.add(ink(quad((p[0], lo, p[1]), (r[0], lo, r[1]), (r[0], hi, r[1]), (p[0], hi, p[1]), FACE, True), np.array(rgb(look[2])) * .8))
    return g.add(cap(P, hi, colour=None)) if roof else g


def plant(points, y, level, rng, h=5.):
    """Machine room and masts on a roof."""
    if level == 2:
        return Geo()
    P = ccw(points)
    c = P.mean(0)
    Q = c + (P - c) * .55
    g = walls(Q, [(y, y + h, FACE, '#7e8386')]).add(cap(Q, y + h))
    return g


def rainier(level, rng):
    """Rainier Tower: a white shaft on a pedestal that narrows towards its foot."""
    t, look = TOWERS['rainier'], LOOK['rainier']
    big = max(t['parts'], key=lambda p: p['h'])
    P = ccw(big['pts'])
    c = P.mean(0)
    g = block_of(P, 37.5, big['h'], look, level, rng)
    n = {0: 9, 1: 5, 2: 3}[level]
    rows = []
    for v in np.linspace(0, 1, n):                                   # circular flare from the stem to the edge
        k = .40 + .60 * (1 - math.sqrt(max(0, 1 - v ** 2.0)))
        rows.append((37.5 * v, c + (P - c) * k))
    for (y0, A), (y1, B) in zip(rows, rows[1:]):
        g.add(walls(A, [(y0, y1, FACE, '#cfc9bc')], top=B))
    return g.add(plant(P, big['h'], level, rng))


def smith(level, rng):
    """Smith Tower: cream terracotta, a base of 21 storeys and a slim tower with a pyramid."""
    look, c = ('piers', 'grey', '#e2dac6', 0, .42, 3.4), np.zeros(2)
    a = math.radians(-1)
    turn_ = lambda w, d, cx=0., cz=0.: np.array([(cx + x * math.cos(a) - z * math.sin(a), cz + x * math.sin(a) + z * math.cos(a)) for x, z in ((-w / 2, -d / 2), (w / 2, -d / 2), (w / 2, d / 2), (-w / 2, d / 2))])
    g = block_of(turn_(36, 32, 8, 2), 0, 74, look, level, rng)
    g.add(ink(walls(grown(turn_(36, 32, 8, 2), .8), [(71, 74.6, FACE, None)]), '#d8cfb9'))
    shaft = turn_(15, 15)
    g.add(block_of(shaft, 74, 117, look, level, rng)), g.add(ink(walls(grown(shaft, .7), [(114, 118, FACE, None)]), '#d8cfb9'))
    tip = np.tile(c, (4, 1))
    return g.add(walls(turn_(12.5, 12.5), [(118, 141, FACE, '#d9d2c0')], top=turn_(3.0, 3.0))).add(walls(turn_(3.0, 3.0), [(141, 148, FACE, '#8fa3a0')], top=tip + turn_(.3, .3)))


def third1201(level, rng):
    """1201 Third: granite shaft with a barrel vault over each front."""
    t, look = TOWERS['1201third'], LOOK['1201third']
    g = Geo()
    shaft = max((p for p in t['parts'] if p['h'] > 180 and p['lo'] < 60), key=lambda p: len(p['pts']))
    g.add(block_of(shaft['pts'], 0, shaft['h'], look, level, rng))
    for p in t['parts']:
        if p['lo'] < 180 or p['h'] < 215:
            continue
        P = ccw(p['pts'])
        if p['lo'] < 200:                                            # vaults: a round roof across the short side
            e0, e1 = P[1] - P[0], P[2] - P[1]
            along, across = (e0, e1) if np.linalg.norm(e0) > np.linalg.norm(e1) else (e1, -e0)
            c, n = P.mean(0), {0: 9, 1: 5, 2: 3}[level]
            rise = np.linalg.norm(across) / 2
            y0 = p['h'] - rise
            if y0 > p['lo'] + 1:
                g.add(block_of(P, p['lo'], y0, look, level, rng, roof=False))
            y0 = max(y0, p['lo'])
            arc_ = [(c + across / 2 * math.cos(t_), y0 + rise * math.sin(t_)) for t_ in np.linspace(0, math.pi, n)]
            G = [[(q[0] + s * along[0] / 2, y, q[1] + s * along[1] / 2) for q, y in arc_] for s in (-1, 1)]
            s = patch(np.array(G), FACE)
            if s.chunks[0].N[:, 1].mean() < 0:
                s = patch(np.array(G), FACE, flip=True)
            g.add(ink(s, '#8ea3ad'))
            for k, side in enumerate(G):
                V = np.array(side + [side[0]])
                out = np.array([along[0], 0, along[1]]) * (1 if k else -1)
                g.add(ink(st.chunk(FACE, V[:-1], np.tile(unit(out), (n, 1)), V[:-1, [0, 1]], [[0, i, i + 1] for i in range(1, n - 1)]), '#7d97a6'))
        else:
            g.add(block_of(P, p['lo'], p['h'], look, level, rng))
    return g


def space_needle(level):
    """Space Needle, 184 m: three pairs of legs that meet at the waist, saucer, mast."""
    n, g, white = {0: 24, 1: 12, 2: 7}[level], Geo(), '#e6e4dc'
    legs = [(0, 15.5), (30, 10.2), (60, 6.4), (92, 4.1), (120, 4.6), (145, 8.0), (152, 12.0)]
    legs = legs if level == 0 else legs[::2]
    for k in range(3):
        a = 2 * math.pi * k / 3 + .4
        d, e = np.array([math.cos(a), 0, math.sin(a)]), np.array([-math.sin(a), 0, math.cos(a)])
        for s in (-1, 1) if level < 2 else (0,):
            path = [d * r + e * s * (.7 + 1.1 * abs(y - 92) / 92) + (0, y, 0) for y, r in legs]
            g.add(ink(sweep(rect(1.5 if level < 2 else 3.0, 1.1), path, FACE, up=d, caps=False), white))
    up = Geo()
    up.add(ink(lathe([(2.6, 0), (2.6, 150)], FACE, {0: 8, 1: 6, 2: 4}[level]), '#b9b9b2'))
    saucer = [(9.5, 146), (12.0, 149.5), (19.8, 153.2), (21.0, 154.4), (20.8, 155.6), (15.5, 156.2), (15.2, 158.8), (17.0, 159.2), (16.4, 160.4), (9.0, 164.5), (4.0, 166.2), (2.6, 170.5), (.8, 173), (.35, 184), (0, 184)]
    up.add(ink(lathe(saucer if level == 0 else saucer[::2] + saucer[-1:], FACE, n), white))
    up.add(lathe([(15.7, 156.3), (15.4, 158.7)], GLASSES['dark'], n)) if level < 2 else None
    up.add(ink(lathe([(16.0, 1), (16.0, 9), (0, 9.5)], FACE, n), '#a9b0b2'))
    return g.add(up, rot('x', -90))


def fill_in(level):
    """The other 150 houses of 24 to 175 m between the towers, one part: prisms with a few belts of windows."""
    d, g = json.loads((Path(__file__).parent / 'seattle-fill.json').read_text()), Geo()
    stones = ['#b9ae9c', '#a08672', '#c9c5ba', '#8d7b6c', '#d6d1c4', '#93989a', '#a9a49a', '#7f6656', '#bfc6c8']
    for i, (y, h, pts) in enumerate(d['rows']):
        rng = np.random.default_rng(i)
        look = ('bands', ('grey', 'blue', 'pale', 'bronze')[i % 4], stones[i * 5 % 9], {0: 8.5, 1: 16.}.get(level, 9.), .48, 0)
        g.add(block_of(pts, 0, h, look, level, rng), move(0, y, 0))
    return g


def tower(name, level):
    """Geo of one tower. A fixed seed per name keeps the glass the same between levels and runs."""
    rng = np.random.default_rng(sum(map(ord, name)))
    special = {'rainier': rainier, 'smith': smith, '1201third': third1201}
    if name == 'needle':
        return space_needle(level)
    if name == 'fill':
        return fill_in(level)
    if name in special:
        return special[name](level, rng)
    t, look, g = TOWERS[name], LOOK[name], Geo()
    parts_ = [p for p in t['parts'] if level < 2 or p['h'] > .5 * t['height']]
    for p in parts_:
        if name == 'rainiersquare' and p['h'] == 157:                # that is its neighbour, Rainier Tower
            continue
        g.add(block_of(p['pts'], p['lo'], p['h'], look, level if p['h'] - p['lo'] > 9 else max(level, 1), rng))
    high = max(parts_, key=lambda p: p['h'] * 1000 + len(p['pts']))
    if len(t['parts']) < 4:
        g.add(plant(high['pts'], high['h'], level, rng))
    if name == 'columbia' and level < 2:
        for x, z in ((-9, 4), (-5, -3)):
            g.add(ink(rod((x, 286, z), (x, 303, z), .5, FACE, 4), '#d9dadb'))
    return g


PLACES = {**{n: t['at'] for n, t in TOWERS.items()}, 'needle': [-5486, 36.0, -4910], 'fill': [-4450, 0, -3700]}

"""The two Seven Mile bridges as modules. Sizes: lidar NOAA 2018/19 (deck, barrier), NAIP 0.3 m (spans, footings),
photos in refs/structures/keys-bridges (pier shapes), NRHP 79000684 (old slab). Numbers and sources in the log.

Spans run from z = 0 to z = -length with the deck top on y = 0. The engine bends them along the real line.
Piers stand on mean water level, y = `top` is where the span rests. `stretch` = height above which everything is
moved up when the real pier is taller.
"""
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from st import *  # noqa: E402,F403

NEW, OLD = 41.148, 24.384                    # 135 ft and 80 ft

mat('concrete_deck', '#c6bfb2', .85)
mat('concrete_new', '#b7b4a9', .84)
mat('concrete_soffit', '#aaa89f', .86)
mat('plain_yellow', '#d9a321', .7)
mat('plain_line', '#e6e4dc', .7)
mat('boardcon_pier', '#a89d86', .92)
mat('boardcon_slab', '#b0a898', .9)
mat('asphalt_old', '#a9a59b', .93)
mat('steel_tint', '#dfe3e4', .55)
mat('rust_rail', '#5a3325', .9)
mat('steel_band_tint', '#dfe3e4', .5)
mat('timber_fender', '#8d8474', .92)
mat('concrete_pole', '#b9b6ae', .8)
mat('metal_arm', '#8f9497', .5)
mat('plain_insulator', '#5d6468', .3)
mat('light_red', '#ff3a22', .3)
mat('light_green', '#38ff8a', .3)


# ---- the new bridge -------------------------------------------------------------------------------

def half_profile():
    """Right half of the box girder from the crown outwards and back to the middle of the soffit:
    (x, y, material of the piece that starts here, fillet)."""
    return [(0, 0, 'plain_yellow'), (.09, -.002, 'concrete_deck'), (3.52, -.072, 'plain_line'), (3.68, -.075, 'concrete_deck'),
            (5.42, -.11, 'concrete_new'), (5.44, -.03, 'concrete_new'), (5.62, .22, 'concrete_new'), (5.70, .74, 'concrete_new'),
            (5.74, .765, 'concrete_new'), (5.98, .765, 'concrete_new'), (6.02, .73, 'concrete_new'), (6.03, -.17, 'concrete_new'),
            (6.16, -.20, 'concrete_new'), (6.17, -.40, 'concrete_soffit'), (6.10, -.43, 'concrete_soffit'), (3.95, -.60, 'concrete_soffit'),
            (3.52, -.70, 'concrete_soffit'), (3.24, -.90, 'concrete_soffit'), (3.06, -1.25, 'concrete_soffit'), (2.70, -2.05, 'concrete_soffit'),
            (2.62, -2.14, 'concrete_soffit'), (0, -2.14, None)]


def girder(rings, simple=False):
    """Sweep the section over z = -s. rings: (s, shade). A shade below 1 draws the joint between two segments."""
    pts = half_profile()
    if simple:
        keep = [0, 4, 6, 8, 9, 11, 13, 15, 18, 20, 21]
        pts = [pts[i][:2] + ('concrete_new' if 4 <= i < 12 else 'concrete_deck' if i < 4 else 'concrete_soffit',) for i in keep]
    g = Geo()
    P = np.array([p[:2] for p in pts])
    d = unit(np.diff(P, axis=0))
    n = np.stack([-d[:, 1], d[:, 0]], 1)          # outwards when walking from the crown to the soffit
    along = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])
    for side in (1, -1):
        for i in range(len(pts) - 1):
            # Soft corners share the mean normal, the hard ones of barrier and slab stay sharp.
            na = unit(n[i - 1] + n[i]) if i and n[i - 1] @ n[i] > .55 else n[i]
            nb = unit(n[i] + n[i + 1]) if i + 1 < len(n) and n[i] @ n[i + 1] > .55 else n[i]
            V, N, uv, C = [], [], [], []
            for s, shade in rings:
                for q, m, u in ((P[i], na, along[i]), (P[i + 1], nb, along[i + 1])):
                    V.append((side * q[0], q[1], -s))
                    N.append((side * m[0], m[1], 0))
                    uv.append((s, u))
                    C.append((shade, shade, shade, 1))
            g.add(chunk(pts[i][2], V, N, uv, grid_faces(len(rings), 2), C=C))
    return g


def new_span():
    p = part('smb_span', length=NEW, spline=True)
    n = 8
    rings = []
    for k in range(n + 1):
        s = NEW * k / n
        rings += [(s, .4), (s + .015, .4), (s + .03, 1)] if k == 0 else [(s - .03, 1), (s - .015, .4), (s, .4)] if k == n else \
            [(s - .03, 1), (s - .008, .62), (s + .008, .62), (s + .03, 1)]
    p.add(girder(rings))
    # Reflective posts and drain pipes that every span has.
    for s in (6.4, 20.5, 34.7):
        for x in (-1, 1):
            p.add(rod((x * 5.9, -.42, -s), (x * 5.9, -.75, -s), .055, 'plain_insulator', 7))
    p.lod(1, girder([(0, 1), (NEW / 4, 1), (NEW / 2, 1), (NEW * .75, 1), (NEW, 1)], True))
    p.lod(2, girder([(0, 1), (NEW, 1)], True))
    p.reach, p.shares = 5, None
    return p


def column(w, y0, y1, x, chamfer=.05, seg=1):
    return block(w, y1 - y0, w, 'concrete_new', chamfer, seg).moved(move(x, y0, 0))


def growth(geo, low=-.15, high=.45):
    """Barnacles and algae between the tides: the engine draws the band, this only darkens the wet foot."""
    for c in geo.chunks:
        k = np.clip((high - c.P[:, 1]) / (high - low), 0, 1)[:, None]
        c.C = np.ones((len(c.P), 4)) if c.C is None else c.C
        c.C[:, :3] *= 1 - .35 * k
    return geo


def pier_low(name, capital=False):
    """Two square columns with a tie just above the water. Every seventh pier has wide capitals for two spans."""
    top, x = 6.62, 2.02
    p = part(name, top=top, stretch=2.6, blocks=[[0, 5.6, 1.5]])
    for side in (-1, 1):
        p.add(column(1.12, .75, top, side * x))
        p.add(column(1.42, -4, .8, side * x, .06))
        if capital:
            a = [(-.56, -1.75), (.56, -1.75), (1.28, -.62), (1.28, 0), (-1.28, 0), (-1.28, -.62)]
            cap = sheet(outline(a, .03, 2), 'concrete_new', 1.16, .03, 1, back=True)
            p.add(cap, move(side * x - .58, top, 0) @ rot('y', 90) @ move(0, 0, 1.16))
        else:
            p.add(block(.8, .12, .8, 'concrete_new', .02).moved(move(side * x, top, 0)))
    p.add(block(2 * x - 1.0, 1.3, .78, 'concrete_new', .04).moved(move(0, .92, 0)))
    p.floor, p.reach = 0, 4
    lod = Geo()
    for side in (-1, 1):
        lod.add(block(1.12, top + 4, 1.12, 'concrete_new', 0, bottom=False).moved(move(side * x, -4, 0)))
        if capital:
            lod.add(block(1.16, .9, 2.4, 'concrete_new', 0).moved(move(side * x, top - .9, 0)))
    lod.add(block(2 * x - 1.0, 1.3, .78, 'concrete_new', 0).moved(move(0, .92, 0)))
    p.lod(1, lod)
    p.lod(2, lod)
    return growth(p)


def pier_high():
    """Hollow box pier of match cast rings on a wide footing, for everything above about nine metres."""
    top = 19.7
    p = part('smb_pier_high', top=top, stretch=4, blocks=[[0, 10.4, 4.7]])
    p.add(block(10.4, 5.7, 4.7, 'concrete_new', .12, 2).moved(move(0, -4, 0)))
    ring = 1.72
    n = int((top - .5 - 1.7) / ring)
    for k in range(n + 1):                                # the joints of the rings show as thin lines
        y0 = 1.7 + k * ring
        y1 = min(top - .45, y0 + ring)
        p.add(tinted(block(6.2, y1 - y0 - .012, 2.75, 'concrete_new', .035, 1, bottom=False).moved(move(0, y0 + .006, 0)), .97 + .06 * ((k * 7) % 3) / 2))
    p.add(block(5.5, .45, 2.5, 'concrete_new', .03).moved(move(0, top - .45, 0)))
    for side in (-1, 1):
        p.add(block(.9, .12, .9, 'concrete_new', .02).moved(move(side * 1.9, top, 0)))
    p.floor, p.reach = 0, 5
    lod = block(10.4, 5.7, 4.7, 'concrete_new', .12, 1).moved(move(0, -4, 0))
    lod.add(block(6.2, top - 1.7, 2.75, 'concrete_new', 0, bottom=False).moved(move(0, 1.7, 0)))
    p.lod(1, lod)
    far = block(10.4, 5.7, 4.7, 'concrete_new', 0, bottom=False).moved(move(0, -4, 0))
    p.lod(2, far.add(block(6.2, top - 1.7, 2.75, 'concrete_new', 0, bottom=False).moved(move(0, 1.7, 0))))
    return growth(p)


# ---- the old bridge ---------------------------------------------------------------------------------

DEPTH, GAUGE = 2.40, 1.14                    # plate girder depth, half distance of the girders
WEB_TOP = -.68                               # under slab and floor beam
SLAB = 3.55


def rivets(a, b, n, r=.022, axis='x', side=1):
    """A row of flat domes. Only in the full level: from a boat that passes at 15 m they are what makes it steel."""
    g = Geo()
    a, b = np.asarray(a, float), np.asarray(b, float)
    t = np.radians(np.arange(6) * 60)
    for k in range(n):
        c = a + (b - a) * (k + .5) / n
        u = {'x': np.stack([0 * t, np.cos(t), np.sin(t)], 1), 'y': np.stack([np.cos(t), 0 * t, np.sin(t)], 1)}[axis]
        w = np.array([side, 0, 0]) if axis == 'x' else np.array([0, side, 0])
        P = np.concatenate([c + u * r, [c + w * r * .6]])
        N = np.concatenate([unit(u + w * .6), [w]])
        g.add(chunk('steel_tint', P, N, P[:, 1:], [[i, (i + 1) % 6, 6] for i in range(6)]))
    return g


def old_span(detail=2):
    """Deck plate girders of 1909 under the road slab of 1938. detail: 2 full, 1 middle, 0 far."""
    L, g = OLD, Geo()
    ends = .09
    y0, y1 = WEB_TOP - DEPTH, WEB_TOP
    z0, z1 = -ends, -(L - ends)
    # Slab with its deep edge and the curb.
    prof = [(0, 0), (3.05, -.05), (3.05, .18), (3.08, .20), (SLAB, .20), (SLAB, -.40), (SLAB - .22, -.40), (SLAB - .34, -.26), (0, -.26)]
    kinds = ['asphalt_old'] + ['boardcon_slab'] * 7
    for side in (1, -1):
        for i in range(len(prof) - 1):
            a, b = np.array(prof[i]), np.array(prof[i + 1])
            n = unit(np.array([-(b - a)[1], (b - a)[0]]))
            V = [(side * q[0], q[1], z) for z in (0, -L) for q in (a, b)]
            w = np.linalg.norm(b - a)
            g.add(chunk(kinds[i], V, [(side * n[0], n[1], 0)] * 4, [(0, 0), (0, w), (L, 0), (L, w)], [[0, 1, 2], [1, 3, 2]]))
    for z, d in ((0, 1), (-L, -1)):
        for side in (1, -1):
            g.add(quad((side * SLAB, .2, z), (0, 0, z), (0, -.26, z), (side * SLAB, -.40, z), 'boardcon_slab', True))
    # Girders: web, flange angles and cover plates.
    for side in (1, -1):
        x = side * GAUGE
        g.add(block(.016, DEPTH, L - 2 * ends, 'steel_tint', 0).moved(move(x, y0, -L / 2)))
        for y, h in ((y0, .045), (y1 - .045, .045)):
            g.add(block(.44, h, L - 2 * ends, 'steel_tint', .006 if detail == 2 else 0).moved(move(x, y, -L / 2)))
        if detail:
            for y in (y0 + .045, y1 - .045 - .15):
                for s in (-1, 1):
                    g.add(block(.018, .15, L - 2 * ends, 'steel_tint', 0).moved(move(x + s * .017, y, -L / 2)))
            n = 21
            for k in range(n + 1):
                z = z0 - .12 - (L - 2 * ends - .24) * k / n
                wide = .15 if k % 2 == 0 else .10
                for s in (-1, 1):
                    g.add(block(wide, DEPTH - .09, .014, 'steel_tint', 0).moved(move(x + s * (.018 + wide / 2), y0 + .045, z)))
                if detail == 2:
                    g.add(rivets((x + side * .027, y0 + .25, z + .045), (x + side * .027, y1 - .25, z + .045), 14, side=side))
            if detail == 2:
                for y in (y0 + .08, y0 + .155, y1 - .08, y1 - .155):
                    g.add(rivets((x + side * .027, y, z0 - .05), (x + side * .027, y, z1 + .05), 150, side=side))
                g.add(rivets((x + .16, y0, z0), (x + .16, y0, z1), 120, axis='y', side=-1))
                g.add(rivets((x - .16, y0, z0), (x - .16, y0, z1), 120, axis='y', side=-1))
    if detail == 0:
        for side in (1, -1):
            g.add(block(.09, .95, L, 'grid_oldrail', 0).moved(move(side * (SLAB + .06), .1, -L / 2)))
            g.add(quad((side * SLAB, -.4, 0), (side * SLAB, -.4, -L), (side * 1.3, y0 + .3, -L), (side * 1.3, y0 + .3, 0), 'grid_brace', True))
        return g
    # Floor beams with their brackets, stubs between them.
    bays = 10
    first = .45
    step = (L - 2 * first) / bays
    beam = i_section(.19, .40, .022, .014) if detail == 2 else [(-.095, -.2), (.095, -.2), (.095, .2), (-.095, .2)]
    for k in range(bays + 1):
        z = -(first + step * k)
        g.add(shape_beam((-SLAB + .02, -.27 - .2, z), (SLAB - .02, -.27 - .2, z), beam, 'steel_tint'))
        for side in (-1, 1):
            a, b = (side * (SLAB - .38), -.66, z), (side * (GAUGE + .20), y0 + .24, z)
            g.add(shape_beam(a, b, l_section(.10, .10, .014) if detail == 2 else [(-.05, -.05), (.05, -.05), (.05, .05), (-.05, .05)], 'steel_tint', up=(0, 0, 1)))
            if detail == 2:
                g.add(block(.012, .34, .26, 'steel_tint', 0).moved(move(side * (SLAB - .34), -.86, z)))
        if k < bays:
            for side in (-1, 1):
                g.add(shape_beam((side * (GAUGE + .1), -.37, z - step / 2), (side * (SLAB - .95), -.37, z - step / 2), [(-.06, -.1), (.06, -.1), (.06, .1), (-.06, .1)], 'steel_tint'))
    # Wind bracing between the bottom flanges, cross frames.
    w = GAUGE - .1
    n = 10
    for k in range(n):
        s = 1 if k % 2 else -1
        a, b = -(ends + (L - 2 * ends) * k / n), -(ends + (L - 2 * ends) * (k + 1) / n)
        g.add(bar((s * w, y0 + .09, a), (-s * w, y0 + .09, b), .10, .014, 'steel_tint'))
        if detail == 2:
            g.add(bar((-s * w, y1 - .12, a), (s * w, y1 - .12, b), .10, .014, 'steel_tint'))
    for z in (-.35, -L / 3, -L * 2 / 3, -L + .35):
        for s in (-1, 1):
            g.add(bar((s * w, y0 + .2, z), (-s * w, y1 - .2, z), .09, .09 if detail == 1 else .014, 'steel_tint', up=(0, 0, 1)))
        g.add(bar((-w, y0 + .16, z), (w, y0 + .16, z), .09, .09, 'steel_tint'))
    # Guard rails: the rails of the railway on posts of the same.
    posts = 10
    rail = [(-.034, -.065), (.034, -.065), (.034, -.03), (.01, -.02), (.01, .025), (.03, .035), (.03, .065), (-.03, .065), (-.03, .035), (-.01, .025), (-.01, -.02), (-.034, -.03)] \
        if detail == 2 else [(-.03, -.06), (.03, -.06), (.03, .06), (-.03, .06)]
    for side in (-1, 1):
        x = side * (SLAB + .055)
        for y in (.56, .93):
            g.add(shape_beam((x, y, 0), (x, y, -L), rail, 'rust_rail'))
        for k in range(posts):
            z = -(L * (k + .5) / posts)
            g.add(bar((x + side * .05, -.62, z), (x + side * .05, 1.02, z), .12, .075, 'rust_rail', up=(0, 0, 1), chamfer=.012 if detail == 2 else 0))
    return g


mat('grid_oldrail', '#5a3325', .9)
mat('grid_brace', '#c9ced0', .6)


def bearings(top):
    g = Geo()
    for side in (-1, 1):
        for z in (-.33, .33):
            shoe = [(-.34, 0), (.34, 0), (.34, .05), (.12, .30), (-.12, .30), (-.34, .05)]
            g.add(sheet(outline(shoe), 'steel_tint', .36, .008, 1, back=True), move(side * GAUGE, top, z + .18))
    return g


def tapered(rings, material, corners, seg):
    """Stack of rounded rectangles: rings (y, half x, half z, corner radius)."""
    g = Geo()
    for (y0, a0, b0, r0), (y1, a1, b1, r1) in zip(rings, rings[1:]):
        lo, n = rect(2 * a0, 2 * b0, r0, seg)
        hi, _ = rect(2 * a1, 2 * b1, r1, seg)
        slope = math.atan2(((a0 - a1) + (b0 - b1)) / 2, max(1e-6, abs(y1 - y0))) if abs(y1 - y0) > .02 else (math.pi / 2 if a0 > a1 else -math.pi / 2)
        s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(np.concatenate([lo, lo[:1]]), axis=0), axis=1))])
        i = np.r_[0:len(lo), 0]
        rows = max(1, int(round(abs(y1 - y0) / corners)))
        V, N, uv = [], [], []
        for k in range(rows + 1):
            t = k / rows
            q = lo + (hi - lo) * t
            V.append(np.stack([q[i, 0], np.full(len(i), y0 + (y1 - y0) * t), q[i, 1]], 1))
            N.append(np.stack([n[i, 0] * math.cos(slope), np.full(len(i), math.sin(slope)), n[i, 1] * math.cos(slope)], 1))
            uv.append(np.stack([s, np.full(len(i), y0 + (y1 - y0) * t + (0 if abs(y1 - y0) > .02 else t * abs(a0 - a1)))], 1))
        g.add(chunk(material, np.concatenate(V), np.concatenate(N), np.concatenate(uv), grid_faces(rows + 1, len(i))))
    y, a, b, r = rings[-1]
    q, _ = rect(2 * a, 2 * b, r, seg)
    V = np.concatenate([np.stack([q[:, 0], np.full(len(q), y), q[:, 1]], 1), [[0, y, 0]]])
    g.add(chunk(material, V, np.tile([0, 1, 0], (len(V), 1)), V[:, [0, 2]], [[i, (i + 1) % len(q), len(q)] for i in range(len(q))]))
    return g


def weather(geo, seed, top):
    """Brown runs under the bearings, pale lime, dark tide mark, single patches. Vertex colours, so every variant differs."""
    rng = np.random.default_rng(seed)
    runs = [(rng.uniform(-1.6, 1.6), rng.uniform(.10, .35), rng.uniform(1.5, 4.5), rng.choice([0, 0, 1])) for _ in range(7)]
    for c in geo.chunks:
        if not c.mat.startswith('boardcon'):
            continue
        C = np.ones((len(c.P), 4))
        for x, w, reach, lime in runs:
            k = np.exp(-((c.P[:, 0] - x) / w) ** 2) * np.clip(1 - (top - c.P[:, 1]) / reach, 0, 1)
            C[:, :3] *= 1 - k[:, None] * (np.array([.12, .2, .32]) if not lime else np.array([-.12, -.14, -.16]))
        C[:, :3] *= (1 - .10 * rng.random())
        c.C = np.clip(C, 0, 1)
    return growth(geo, -.2, .55)


def collar(y, a, b, r, h=.42):
    """Steel band with bolted lugs that holds a cracked pier together."""
    g = Geo()
    t = .035
    p, n = rect(2 * a + 2 * t, 2 * b + 2 * t, r + t, 3)
    i = np.r_[0:len(p), 0]
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p[i], axis=0), axis=1))])
    V = np.concatenate([np.stack([p[i, 0], np.full(len(i), yy), p[i, 1]], 1) for yy in (y, y + h)])
    N = np.concatenate([np.stack([n[i, 0], 0 * s, n[i, 1]], 1)] * 2)
    g.add(chunk('steel_band_tint', V, N, np.concatenate([np.stack([s, 0 * s], 1), np.stack([s, 0 * s + h], 1)]), grid_faces(2, len(i))))
    inner = p - n * .1
    for yy, up in ((y, -1), (y + h, 1)):
        V = np.concatenate([np.stack([q[i, 0], np.full(len(i), yy), q[i, 1]], 1) for q in (p, inner)])
        g.add(chunk('steel_band_tint', V, np.tile([0, up, 0], (len(V), 1)), V[:, [0, 2]], grid_faces(2, len(i))))
    for zz in (-1, 1):
        for x in (-.42, .42):
            g.add(block(.07, h * .8, .22, 'steel_band_tint', .008).moved(move(x, y + h * .1, zz * (b + t + .11))))
        for dy in (.12, .30):
            g.add(rod((-.75, y + dy, zz * (b + t + .12)), (.75, y + dy, zz * (b + t + .12)), .018, 'rust_rail', 6))
    return g


def old_pier(name, shape, collars=(), seed=1):
    """shape 'rect': west of Pigeon Key, 'oval': round nosed with a coping, near Knights Key and in the deep channel."""
    top = 5.72
    p = part(name, top=top, stretch=1.6, blocks=[[0, 5.2, 2.7]])
    if shape == 'rect':
        body = [(-4, 2.70, 1.42, .10), (.95, 2.52, 1.30, .10), (1.12, 2.38, 1.16, .16), (1.12, 2.28, 1.06, .12), (top - .02, 1.92, .74, .10), (top, 1.90, .72, .10)]
    else:
        body = [(-4, 2.95, 1.45, 1.40), (.35, 2.86, 1.36, 1.30), (.45, 2.72, 1.22, 1.20), (top - .62, 2.28, .84, .82), (top - .60, 2.44, 1.00, .98),
                (top - .06, 2.44, 1.00, .98), (top, 2.38, .94, .92)]
    seg = 2 if shape == 'rect' else 7
    p.add(tapered(body, 'boardcon_pier', .55, seg))
    p.add(bearings(top))
    for y in collars:
        k = (y - .4) / (top - .4)
        a, b, r = (2.30 - .38 * k, 1.08 - .34 * k, .14) if shape == 'rect' else (2.72 - .44 * k, 1.22 - .38 * k, 1.2 - .38 * k)
        p.add(collar(y, a, b, r))
    weather(p, seed, top)
    p.floor, p.reach = 0, 4
    lo = tapered([body[0], body[2], body[-3] if shape == 'rect' else body[3], body[-1]] if shape == 'rect' else [body[0], body[2], body[3], body[4], body[-1]], 'boardcon_pier', 9, 1 if shape == 'rect' else 3)
    for y in collars:
        k = (y - .4) / (top - .4)
        a, b, r = (2.34 - .38 * k, 1.12 - .34 * k, .14) if shape == 'rect' else (2.76 - .44 * k, 1.26 - .38 * k, 1.2 - .38 * k)
        q, n = rect(2 * a, 2 * b, r, 1 if shape == 'rect' else 3)
        i = np.r_[0:len(q), 0]
        V = np.concatenate([np.stack([q[i, 0], np.full(len(i), yy), q[i, 1]], 1) for yy in (y, y + .42)])
        lo.add(chunk('steel_band_tint', V, np.concatenate([np.stack([n[i, 0], 0 * n[i, 0], n[i, 1]], 1)] * 2), V[:, :2], grid_faces(2, len(i))))
    lo.add(block(2.8, .3, .8, 'steel_tint', 0).moved(move(0, top, 0)))
    weather(lo, seed, top)
    p.lod(1, lo)
    p.lod(2, lo)
    return p


def draw_end():
    """What is left at the swing span: rest pier, the first panel of the old draw machinery, rust everywhere."""
    p = part('old_draw_end', top=5.72, blocks=[[0, 9, 4]])
    body = [(-4, 4.4, 2.2, .3), (1.0, 4.2, 2.0, .3), (1.2, 4.0, 1.8, .3), (5.7, 3.6, 1.5, .25)]
    p.add(weather(tapered(body, 'boardcon_pier', .55, 2), 11, 5.7))
    g = Geo()
    for s in (-1, 1):
        g.add(bar((s * 2.2, 5.7, -1), (s * 2.2, 8.7, -1), .3, .3, 'rust_rail', up=(0, 0, 1), chamfer=.02))
        g.add(bar((s * 2.2, 5.7, 1), (s * 2.2, 8.9, 1), .3, .3, 'rust_rail', up=(0, 0, 1), chamfer=.02))
        g.add(bar((s * 2.2, 5.9, -1), (s * 2.2, 8.6, 1), .14, .14, 'rust_rail'))
        g.add(bar((s * 2.2, 8.6, -1), (s * 2.2, 5.9, 1), .14, .14, 'rust_rail'))
        g.add(bar((s * 2.2, 8.75, -1.6), (s * 2.2, 8.75, 1.6), .24, .34, 'rust_rail'))
    for z in (-1, 1):
        g.add(bar((-3.7, 8.75, z), (3.7, 8.75, z), .24, .36, 'rust_rail'))
        g.add(bar((-2.2, 6.1, z), (2.2, 8.4, z), .12, .12, 'rust_rail'))
        g.add(bar((2.2, 6.1, z), (-2.2, 8.4, z), .12, .12, 'rust_rail'))
    for x in np.linspace(-3.4, 3.4, 8):
        if abs(x - .5) > .6:
            g.add(bar((x, 9.0, -1.7), (x + .1, 9.0, 1.5 - .5 * abs(x) * .3), .7, .07, 'timber_fender'))
    p.add(g)
    p.floor = 0
    return p


def fender():
    """Six metres of the timber fender that guided boats into the draw. Laid end to end along a curve."""
    L, p = 6.0, part('timber_fender', length=6.0, blocks=[[0, 1.2, 6]])
    rng = np.random.default_rng(4)
    for k in range(4):
        z = -(.75 + 1.5 * k)
        lean = rng.uniform(-.03, .03)
        p.add(tube([(.0, -4, z), (lean, 2.15 + rng.uniform(-.15, .35), z + rng.uniform(-.05, .05))], .16, 'timber_fender', 9))
        p.add(tube([(1.25, -4, z), (.18, 1.7, z)], .15, 'timber_fender', 8))
    for y in (.35, .85, 1.35, 1.85):
        a, b = rng.uniform(-.02, .02, 2)
        p.add(bar((-.24, y + a, 0), (-.24, y + b, -L), .13, .30, 'timber_fender', chamfer=.012))
    p.add(bar((-.02, 2.02, 0), (-.02, 2.02, -L), .5, .10, 'timber_fender', chamfer=.01))
    p.floor = 0
    return growth(p, -.1, .6)


def pole():
    """Spun concrete transmission pole on its own footing between the bridges, 138 kV."""
    H = 20.0
    p = part('tx_pole', height=H, stretch=6, clamps=[[-1.5, 13.7, 0], [1.5, 14.9, 0], [-1.5, 16.2, 0], [0, 19.9, 0]], blocks=[[0, 2.4, 2.4]])
    p.add(lathe([(0, 1.75, 0), (1.12, 1.75, .05), (1.2, 1.67, .05), (1.2, -4)][::-1], 'concrete_new', 20).moved(rot('x', -90)))
    p.add(lathe([(.42, 1.7), (.40, 5.5), (.36, 9), (.31, 14), (.235, H - .1, .02), (0, H, 0)], 'concrete_pole', 14).moved(rot('x', -90)))
    for x, y in ((-1.5, 13.7), (1.5, 14.9), (-1.5, 16.2)):
        s = math.copysign(1, x)
        p.add(tube([(s * .28, y + .32, 0), (s * .9, y + .52, 0), (x, y + .55, 0)], [.07, .055, .045], 'metal_arm', 7))
        p.add(lathe([(0, 0), (.05, .02), (.07, .1), (.04, .14), (.075, .2), (.04, .25), (.075, .32), (.04, .37), (.07, .43), (.03, .5), (0, .55)], 'plain_insulator', 7).moved(move(x, y, 0) @ rot('x', -90)))
    p.floor = 0
    return growth(p)


def arch():
    """Spandrel wall arch of the west end, seen only from far away."""
    L = 13.106                                   # 43 ft
    p = part('old_arch', length=L, spline=True)
    w, y0, rise = 3.6, -9.2, 5.9
    n = 14
    a = [(-(1.2 + (L - 2.4) * k / n), y0 + 2.2 + rise * math.sin(math.pi * k / n) ** .8) for k in range(n + 1)]
    for side in (-1, 1):
        for (z0, h0), (z1, h1) in zip([(0, y0 - 4), (-1.2, y0 - 4), *a[0:1]][:1] + a, a + [(-L, y0 - 4)]):
            if z0 == 0:
                continue
            p.add(quad((side * w, h0, z0), (side * w, h1, z1), (side * w, .25, z1), (side * w, .25, z0), 'boardcon_slab', True))
        for z0, z1 in ((0, -1.2), (-L + 1.2, -L)):
            p.add(quad((side * w, y0 - 4, z0), (side * w, y0 - 4, z1), (side * w, .25, z1), (side * w, .25, z0), 'boardcon_slab', True))
    for (z0, h0), (z1, h1) in zip(a, a[1:]):
        p.add(quad((-w, h0, z0), (w, h0, z0), (w, h1, z1), (-w, h1, z1), 'boardcon_slab', True))
    p.add(quad((-w, 0, 0), (w, 0, 0), (w, 0, -L), (-w, 0, -L), 'asphalt_old', True))
    for z in (-1.2, -L + 1.2):
        p.add(quad((-w, y0 - 4, z), (w, y0 - 4, z), (w, y0 + 2.4, z), (-w, y0 + 2.4, z), 'boardcon_slab', True))
    p.shares = (1, .8)
    return p


def parts():
    span = part('old_span', length=OLD, spline=False)
    span.add(old_span(2))
    span.lod(1, old_span(1))
    span.lod(2, old_span(0))
    span.reach = 3.5
    return [new_span(), pier_low('smb_pier'), pier_low('smb_pier_cap', True), pier_high(), span,
            old_pier('old_pier_rect', 'rect', (4.95,), 1), old_pier('old_pier_rect2', 'rect', (4.95, 4.0, 3.1), 5),
            old_pier('old_pier_oval', 'oval', (), 2), old_pier('old_pier_oval2', 'oval', (4.3, 2.9), 7),
            draw_end(), fender(), pole(), arch()]


if __name__ == '__main__':
    export('keys_bridges', parts(), max_kb=420)

"""shore - buildings and water works along Lake Washington: log boom, moorage, rowing centre, bath house, tunnel
portal and a set of six lake houses with boat house, dock and lift.

Every builder takes a level (0, 1, 2) and returns a Geo. Front towards the lake at -z, ground or water at y = 0.
"""
from st import *  # noqa: F401,F403
import st
from gear import PLAIN, both, pick, tone, twin_sided
from lake import *  # noqa: F401,F403

GLASS_H = mat('glass_house', '#16222a', .06, 0)
TRIM_W = mat('plain_trimwhite', '#eceae4', .55, 0)
TRIM_D = mat('plain_trimdark', '#26282b', .5, 0)
LAP = mat('siding_tint', '#ffffff', .7, 0)
CEDAR = mat('batten_cedar', '#8d5c3a', .72, 0)
STUC = mat('stucco_tint', '#ffffff', .88, 0)
SHINGLE = mat('shingle_grey', '#5f5e5b', .93, 0)
SHAKE = mat('shingle_cedar', '#7b6551', .93, 0)
SEAM = mat('seam_zinc', '#7f878b', .42, 1)
SEAM_G = mat('seam_green', '#4e6a5c', .45, .4)
RUBBLE = mat('stone_wall', '#8a857b', .92, 0)
CONCRETE = mat('concrete_wall', '#b9b4a8', .88, 0)
PILE = mat('timber_pile', '#6d5d4c', .92, 0)
PLANK = mat('planks_pier', '#a09686', .88, 0)
RUST = mat('rust_chain', '#5d3a28', .9, 0)
FLATROOF = mat('gravel_flat', '#8e8c86', .95, 0)
RAILING = mat('glass_rail', '#6f858c', .08, 0)


# ---- house kit -----------------------------------------------------------------------------------

def box(x0, x1, y0, y1, z0, z1, m, sides='fblr'):
    """Walls of a box, sharp corners. f front (-z), b back, l left (-x), r right."""
    g = Geo()
    if 'f' in sides:
        g.add(quad((x1, y0, z0), (x0, y0, z0), (x0, y1, z0), (x1, y1, z0), m))
    if 'b' in sides:
        g.add(quad((x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1), m))
    if 'l' in sides:
        g.add(quad((x0, y0, z0), (x0, y0, z1), (x0, y1, z1), (x0, y1, z0), m))
    if 'r' in sides:
        g.add(quad((x1, y0, z1), (x1, y0, z0), (x1, y1, z0), (x1, y1, z1), m))
    return g


def pane(face, u, y, w, h, lv, at=0., frame=TRIM_W, bars=(1, 1), edge=.09):
    """Window on a wall. face: f b l r, at: position of that wall, u: middle along it (x or z)."""
    d = {'f': (0, -1), 'b': (0, 1), 'l': (-1, 0), 'r': (1, 0)}[face]
    r = {'f': (-1, 0), 'b': (1, 0), 'l': (0, 1), 'r': (0, -1)}[face]     # to the right for somebody who looks at it

    def p(a, b, off):
        base = (u + a * abs(r[0]), at) if face in 'fb' else (at, u + a * abs(r[1]))
        return (base[0] + d[0] * off, y + b, base[1] + d[1] * off)
    s = r[0] + r[1]

    def q(a0, a1, b0, b1, off, m):
        a, b = (a0, a1) if s > 0 else (a1, a0)
        return quad(p(a, b0, off), p(b, b0, off), p(b, b1, off), p(a, b1, off), m)
    g = Geo()
    off = pick(lv, .03, .04, .06)
    if lv == 0:
        g.add(q(-w / 2 - edge, w / 2 + edge, -edge, h + edge, .02, frame))
    g.add(q(-w / 2, w / 2, 0, h, off, GLASS_H))
    if lv == 0:
        for i in range(1, bars[0]):
            c = -w / 2 + w * i / bars[0]
            g.add(q(c - .03, c + .03, 0, h, off + .015, frame))
        for i in range(1, bars[1]):
            c = h * i / bars[1]
            g.add(q(-w / 2, w / 2, c - .03, c + .03, off + .015, frame))
    return g


def gable(x0, x1, z0, z1, eave, ridge, m, lv, along='x', over=.45, wall=None, fascia=TRIM_W):
    """Saddle roof. along: direction of the ridge. wall: material of the gable triangles."""
    g = Geo()
    a0, a1, b0, b1 = (x0, x1, z0, z1) if along == 'x' else (z0, z1, x0, x1)
    c, half = (b0 + b1) / 2, (b1 - b0) / 2
    slope = (ridge - eave) / half
    P = lambda a, b, y: (a, y, b) if along == 'x' else (b, y, a)
    e, lo = half + over, eave - over * slope
    for s in (-1, 1):
        A = [P(a0 - over, c + s * e, lo), P(a1 + over, c + s * e, lo), P(a1 + over, c, ridge), P(a0 - over, c, ridge)]
        n = np.cross(np.subtract(A[1], A[0]), np.subtract(A[2], A[0]))
        A = A if n[1] > 0 else [A[1], A[0], A[3], A[2]]
        g.add(quad(*A, m))
        g.add(quad(*[np.subtract(p, (0, .12, 0)) for p in (A[1], A[0], A[3], A[2])], fascia))
        if lv < 2:                                                   # eaves board
            g.add(quad(*[np.add(p, (0, h, 0)) for p, h in ((A[0], -.16), (A[1], -.16), (A[1], 0), (A[0], 0))], fascia, True))
    for a, s in ((a0, -1), (a1, 1)):
        if wall:
            T = np.array([P(a, c - half, eave), P(a, c + half, eave), P(a, c, ridge)])
            n = np.array(P(s, 0, 0), float)
            g.add(st.chunk(wall, T, np.tile(n, (3, 1)), [(0, eave), (2 * half, eave), (half, ridge)], [[0, 1, 2]]))
        for t in (-1, 1) if lv < 2 else ():
            q = a + s * over
            g.add(quad(P(q, c + t * e, lo - .16), P(q, c, ridge - .16), P(q, c, ridge + .02), P(q, c + t * e, lo + .02), fascia, True))
    return g


def hip(x0, x1, z0, z1, eave, ridge, m, lv, over=.5, fascia=TRIM_W):
    """Hipped roof with the ridge along the longer side."""
    x0, x1, z0, z1 = x0 - over, x1 + over, z0 - over, z1 + over
    w, d = x1 - x0, z1 - z0
    k = min(w, d) / 2
    a, b = ((x0 + k, (z0 + z1) / 2), (x1 - k, (z0 + z1) / 2)) if w >= d else (((x0 + x1) / 2, z0 + k), ((x0 + x1) / 2, z1 - k))
    A, B = np.array((a[0], ridge, a[1])), np.array((b[0], ridge, b[1]))
    c = [np.array(p) for p in ((x0, eave, z0), (x1, eave, z0), (x1, eave, z1), (x0, eave, z1))]
    faces = [(c[1], c[0], A, B), (c[3], c[2], B, A), (c[2], c[1], B, B), (c[0], c[3], A, A)] if w >= d else [(c[2], c[1], A, B), (c[0], c[3], B, A), (c[1], c[0], A, A), (c[3], c[2], B, B)]
    g = Geo()
    for p, q, r, s in faces:
        n = unit(np.cross(q - p, r - q if np.linalg.norm(r - q) > .1 else s - q))
        n = n if n[1] > 0 else -n
        u = unit(q - p)
        up = np.cross(n, u)
        uv = [((v - p) @ u, (v - p) @ up) for v in (p, q, r, s)]
        g.add(st.chunk(m, np.array([p, q, r, s]), np.tile(n, (4, 1)), uv, [[0, 1, 2], [0, 2, 3]]))
    g.add(box(x0, x1, eave - .2, eave, z0, z1, fascia)), g.add(quad((x0, eave - .2, z1), (x0, eave - .2, z0), (x1, eave - .2, z0), (x1, eave - .2, z1), fascia))
    return g


def slab_roof(x0, x1, z0, z1, y, lv, t=.32, m=FLATROOF, edge=TRIM_D):
    """Flat roof with a broad edge."""
    g = box(x0, x1, y, y + t, z0, z1, edge)
    g.add(quad((x0, y + t, z1), (x1, y + t, z1), (x1, y + t, z0), (x0, y + t, z0), m)), g.add(quad((x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1), edge))
    return g


def deck(x0, x1, z0, z1, y, lv, posts=True, glass=True, foot=0.):
    """Balcony or terrace with a rail on three sides."""
    g = box(x0, x1, y - .3, y, z0, z1, TRIM_D).add(quad((x0, y, z1), (x1, y, z1), (x1, y, z0), (x0, y, z0), PLANK)).add(quad((x0, y - .3, z0), (x1, y - .3, z0), (x1, y - .3, z1), (x0, y - .3, z1), TRIM_D))
    for a, b in (((x0, z1), (x0, z0)), ((x0, z0), (x1, z0)), ((x1, z0), (x1, z1))):
        A, B = np.array((a[0], y, a[1])), np.array((b[0], y, b[1]))
        g.add(quad(A + (0, .1, 0), B + (0, .1, 0), B + (0, .98, 0), A + (0, .98, 0), RAILING if glass else mat('grid_rail', '#d8d6cf', .6, 0), True))
        if lv < 2:
            g.add(bar(A + (0, 1.02, 0), B + (0, 1.02, 0), .07, .05, TRIM_D if glass else TRIM_W))
            for t in np.linspace(0, 1, max(2, int(np.linalg.norm(B - A) / 1.9) + 1)) if lv == 0 else (0, 1):
                g.add(bar(A + (B - A) * t, A + (B - A) * t + (0, 1.0, 0), .06, .06, TRIM_D if glass else TRIM_W, up=(0, 0, 1), caps=False))
    if posts:
        for x in (x0 + .2, x1 - .2) if lv else np.linspace(x0 + .2, x1 - .2, max(2, int((x1 - x0) / 3.5) + 1)):
            g.add(bar((x, foot, z0 + .2), (x, y - .3, z0 + .2), .2, .2, TRIM_D if glass else TRIM_W, up=(0, 0, 1), caps=False))
    return g


def chimney(x, z, y0, y1, m='brick_chimney', w=.9, d=.7):
    mat(m)
    return block(w, y1 - y0, d, m, 0).moved(move(x, y0, z)).add(block(w + .16, .14, d + .16, CONCRETE, 0), move(x, y1, z))


BASE = -2.5                                                          # the slope falls towards the lake


def house_1(lv):
    """Modern: three shifted boxes, cedar and white, glass to the lake. 18 x 11 m."""
    g = box(-9, 9, BASE, 3.2, -4.5, 5.5, CONCRETE).add(slab_roof(-9.3, 9.3, -4.8, 5.8, 3.2, lv))
    g.add(box(-7, 5.5, 3.5, 6.6, -5.6, 4.5, CEDAR)), g.add(slab_roof(-8.0, 6.8, -7.0, 5.2, 6.6, lv, .38)), g.add(quad((-7, 3.5, -5.6), (5.5, 3.5, -5.6), (5.5, 3.5, -4.5), (-7, 3.5, -4.5), CEDAR))
    for x, w in ((-4.2, 4.6), (1.6, 6.0)):
        g.add(pane('f', x, 3.8, w, 2.6, lv, -5.6, TRIM_D, (3, 1)))
    for x, w in ((-6.2, 4.4), (-.6, 5.4), (5.6, 5.6)):
        g.add(pane('f', x, .2, w, 2.7, lv, -4.5, TRIM_D, (3, 1)))
    g.add(pane('r', 0, 4.2, 5, 1.6, lv, 5.5, TRIM_D, (3, 1))), g.add(pane('l', -1, 4.2, 5, 1.6, lv, -7, TRIM_D, (3, 1))), g.add(pane('r', 1, .4, 3, 2.2, lv, 9, TRIM_D, (2, 1))), g.add(pane('l', 0, .4, 3, 2.2, lv, -9, TRIM_D, (2, 1)))
    g.add(pane('b', -2, 4.3, 7, 1.4, lv, 4.5, TRIM_D, (4, 1)))
    g.add(deck(5.5, 9.3, -4.8, 2.0, 3.55, lv, False)), g.add(deck(-9, 9, -8.2, -4.5, .1, lv, True, foot=BASE))
    return g


def house_2(lv):
    """Traditional: grey shingle style, steep gables, white trim, porch. 16 x 11 m."""
    g = box(-8, 8, BASE, 6.0, -5, 6, LAP)
    g.add(box(-8.05, 8.05, BASE, .3, -5.05, 6.05, RUBBLE)), g.add(gable(-8, 8, -5, 6, 6.0, 10.6, SHINGLE, lv, 'x', .5, LAP))
    for x in (-4.6, 4.6):                                            # cross gables to the lake
        g.add(box(x - 2.6, x + 2.6, .3, 6.4, -6.6, -5, LAP, 'flr')), g.add(gable(x - 2.6, x + 2.6, -6.6, .5, 6.4, 9.6, SHINGLE, lv, 'z', .4, LAP))
        g.add(pane('f', x, 3.9, 2.4, 1.7, lv, -6.6, bars=(3, 2))), g.add(pane('f', x, .9, 3.4, 2.1, lv, -6.6, bars=(4, 2))), g.add(pane('f', x, 7.2, .9, 1.1, lv, -6.6, bars=(2, 2)))
    g.add(pane('f', 0, 3.9, 2.8, 1.7, lv, -5, bars=(3, 2))), g.add(pane('f', 0, .5, 3.0, 2.3, lv, -5, bars=(4, 1)))
    for s, f in ((8, 'r'), (-8, 'l')):
        for z in (-2.2, 2.8):
            g.add(pane(f, z, 3.8, 1.6, 1.7, lv, s, bars=(2, 2))), g.add(pane(f, z, .9, 1.6, 1.8, lv, s, bars=(2, 2)))
    for x in (-5, 0, 5):
        g.add(pane('b', x, 3.8, 1.8, 1.6, lv, 6, bars=(2, 2)))
    g.add(deck(-8, 8, -9.4, -6.6, .3, lv, True, False, BASE)), g.add(chimney(3.2, 2.4, 6, 11.8))
    return g


def house_3(lv):
    """North-west contemporary: long low roofs with wide eaves, stone and cedar. 21 x 10 m."""
    g = box(-10.5, 3, BASE, 3.0, -4, 5.5, CEDAR).add(box(3, 10.5, BASE, 5.6, -5.2, 5, RUBBLE))
    g.add(gable(-10.5, 3, -4, 5.5, 3.0, 5.2, SHAKE, lv, 'x', 1.3, CEDAR, TRIM_D)), g.add(gable(3, 10.5, -5.2, 5, 5.6, 7.9, SHAKE, lv, 'z', 1.4, GLASS_H, TRIM_D))
    g.add(pane('f', 6.75, .3, 6.2, 4.9, lv, -5.2, TRIM_D, (4, 2)))
    for x, w in ((-8, 3.6), (-3.6, 3.8), (.6, 3.4)):
        g.add(pane('f', x, .3, w, 2.4, lv, -4, TRIM_D, (3, 1)))
    g.add(pane('r', 0, 3.0, 4.6, 1.6, lv, 10.5, TRIM_D, (3, 1))), g.add(pane('l', .5, .8, 3.6, 1.7, lv, -10.5, TRIM_D, (2, 1))), g.add(pane('b', -4, .9, 6, 1.4, lv, 5.5, TRIM_D, (4, 1)))
    g.add(deck(-11, 11, -8.6, -4, .15, lv, True, foot=BASE)), g.add(chimney(2.6, .6, 0, 8.6, 'stone_chimney', 1.7, 1.1))
    return g


def house_4(lv):
    """White stucco villa with hipped tile-brown roof and arched ground floor. 17 x 12 m."""
    g = box(-8.5, 8.5, BASE, 6.3, -5, 6.5, STUC).add(hip(-8.5, 8.5, -5, 6.5, 6.3, 9.3, SHAKE, lv, .8))
    g.add(box(-3.2, 3.2, .2, 6.9, -6.8, -5, STUC, 'flr')), g.add(hip(-3.2, 3.2, -6.8, -1, 6.9, 8.7, SHAKE, lv, .6))
    g.add(pane('f', 0, .3, 4.6, 2.9, lv, -6.8, bars=(4, 1))), g.add(pane('f', 0, 3.9, 4.6, 2.3, lv, -6.8, bars=(4, 1)))
    for x in (-6, 6):
        g.add(pane('f', x, .5, 3.0, 2.5, lv, -5, bars=(3, 1))), g.add(pane('f', x, 3.9, 2.6, 1.8, lv, -5, bars=(3, 1)))
    for s, f in ((8.5, 'r'), (-8.5, 'l')):
        for z in (-2.5, 1, 4.4):
            g.add(pane(f, z, 3.9, 1.3, 1.7, lv, s, bars=(2, 1))), g.add(pane(f, z, .8, 1.3, 1.9, lv, s, bars=(2, 1)))
    for x in (-6, -2, 2, 6):
        g.add(pane('b', x, 3.9, 1.4, 1.6, lv, 6.5, bars=(2, 1)))
    g.add(deck(-8.5, 8.5, -9.6, -6.8, .2, lv, True, False, BASE)), g.add(box(-8.6, 8.6, 3.3, 3.55, -5.1, 6.6, TRIM_W)), g.add(chimney(-5.6, 3, 6, 10.6, 'stucco_chimney'))
    return g


def house_5(lv):
    """Compact house of the fifties, renewed: one roof plane that rises to the lake. 13 x 10 m."""
    g = box(-6.5, 6.5, BASE, 3.6, -5, 5, LAP)
    lo, hi, o = 5.0, 6.9, 1.0
    for s in (-1, 1):
        x = 6.5 * s
        P = [(x, 3.6, -5), (x, 3.6, 5), (x, lo, 5), (x, hi - .2, -5)]
        g.add(quad(*(P if s < 0 else P[::-1]), LAP))
    g.add(quad((6.5, 3.6, -5), (-6.5, 3.6, -5), (-6.5, hi - .2, -5), (6.5, hi - .2, -5), LAP)), g.add(quad((-6.5, 3.6, 5), (6.5, 3.6, 5), (6.5, lo, 5), (-6.5, lo, 5), LAP))
    k = (hi - lo) / 10
    c = [(-6.5 - o, lo - k * o, 5 + o), (6.5 + o, lo - k * o, 5 + o), (6.5 + o, hi + k * 1.6, -6.6), (-6.5 - o, hi + k * 1.6, -6.6)]
    g.add(quad(*c, SEAM)), g.add(quad(*[np.subtract(p, (0, .25, 0)) for p in c[::-1]], TRIM_D))
    for a, b in ((0, 1), (1, 2), (2, 3), (3, 0)):
        g.add(quad(np.subtract(c[a], (0, .25, 0)), np.subtract(c[b], (0, .25, 0)), c[b], c[a], TRIM_D, True))
    for x in (-3.3, 3.3):
        g.add(pane('f', x, 3.4, 5.4, 2.9, lv, -5, TRIM_D, (3, 2))), g.add(pane('f', x, .2, 4.6, 2.3, lv, -5, TRIM_D, (3, 1)))
    g.add(pane('r', 0, 3.8, 3.2, 1.2, lv, 6.5, TRIM_D, (2, 1))), g.add(pane('l', 0, 3.8, 3.2, 1.2, lv, -6.5, TRIM_D, (2, 1))), g.add(pane('b', 0, 3.4, 6, 1.0, lv, 5, TRIM_D, (4, 1)))
    return g.add(deck(-6.5, 6.5, -8.0, -5, 2.95, lv, True, foot=BASE))


def house_6(lv):
    """Large new house: white board and batten gables, black windows, metal roofs. 23 x 12 m."""
    WB = mat('batten_tint', '#ffffff', .7, 0)
    g = Geo()
    for x0, x1, z0, h, r, a in ((-11.5, -4.5, -6.5, 6.2, 10.4, 'z'), (4.5, 11.5, -6.5, 6.2, 10.4, 'z'), (-4.5, 4.5, -3.5, 5.6, 9.0, 'x')):
        g.add(box(x0, x1, BASE, h, z0, 5.5, WB)), g.add(gable(x0, x1, z0, 5.5, h, r, SEAM, lv, a, .35, WB, TRIM_D))
    g.add(box(-11.6, 11.6, BASE, .25, -3.6, 5.6, RUBBLE, 'blr'))
    for x in (-8, 8):
        g.add(pane('f', x, .3, 5.0, 2.7, lv, -6.5, TRIM_D, (4, 1))), g.add(pane('f', x, 3.7, 4.2, 2.2, lv, -6.5, TRIM_D, (3, 1))), g.add(pane('f', x, 6.8, 2.0, 1.7, lv, -6.5, TRIM_D, (2, 1)))
    g.add(pane('f', 0, .3, 7.6, 2.8, lv, -3.5, TRIM_D, (5, 1))), g.add(pane('f', 0, 3.6, 6.0, 1.6, lv, -3.5, TRIM_D, (4, 1)))
    for s, f in ((11.5, 'r'), (-11.5, 'l')):
        for z in (-3.6, 1.6):
            g.add(pane(f, z, 3.8, 2.0, 1.8, lv, s, TRIM_D, (2, 1))), g.add(pane(f, z, .7, 2.0, 2.0, lv, s, TRIM_D, (2, 1)))
    for x in (-8, 0, 8):
        g.add(pane('b', x, 3.6, 3, 1.5, lv, 5.5, TRIM_D, (3, 1)))
    return g.add(deck(-11.5, 11.5, -10, -6.5, .25, lv, True, foot=BASE)).add(deck(-4.5, 4.5, -6.5, -3.5, .25, lv, False)).add(chimney(4.4, 1, 6, 10.6, 'stone_chimney', 1.3, 1.0))


def piles(points, y, lv, r=.15, low=-3.):
    g = Geo()
    for x, z in points:
        g.add(rod((x, low, z), (x, y, z), r, PILE, pick(lv, 7, 5, 3), caps=False))
    return g


def house_boathouse(lv):
    """Boat house over the water, 6 x 10 m, open to the lake."""
    g = piles([(x, z) for x in (-2.9, 2.9) for z in ((-4.8, 0, 4.8) if lv < 2 else (-4.8, 4.8))], .9, lv, .17)
    g.add(box(-3, 3, .7, 3.5, -5, 5, LAP, 'blr')), g.add(box(-2.98, 2.98, .7, 3.5, -4.98, 4.98, mat('siding_inside', '#24221e', .95, 0), 'b').moved(np.diag([-1., 1, -1, 1])) if lv < 2 else Geo())
    g.add(quad((-2.95, .7, -5), (-2.95, .7, 5), (-2.95, 3.5, 5), (-2.95, 3.5, -5), mat('siding_inside'), True)), g.add(quad((2.95, .7, 5), (2.95, .7, -5), (2.95, 3.5, -5), (2.95, 3.5, 5), mat('siding_inside'), True))
    g.add(gable(-3, 3, -5, 5, 3.5, 5.6, SHINGLE, lv, 'z', .4, LAP))
    for s in (-1, 1):
        g.add(quad((s * 3.0, .75, 5), (s * 1.9, .75, 5), (s * 1.9, .75, -5), (s * 3.0, .75, -5), PLANK, True)), g.add(pane('r' if s > 0 else 'l', 1.5, 1.8, 1.6, 1.0, lv, s * 3, bars=(2, 1))), g.add(pane('r' if s > 0 else 'l', -2, 1.8, 1.6, 1.0, lv, s * 3, bars=(2, 1)))
    return g.add(quad((3, 3.1, -5), (-3, 3.1, -5), (-3, 3.5, -5), (3, 3.5, -5), TRIM_W, True))


def house_dock(lv):
    """Private pile dock: 24 m out, 1.8 m wide, with a head of 8 x 3 m. It starts at the shore at z = 12."""
    g = Geo()
    for x0, x1, z0, z1 in ((-.9, .9, -9, 12), (-4, 4, -12, -9)):
        g.add(quad((x0, .75, z1), (x1, .75, z1), (x1, .75, z0), (x0, .75, z0), PLANK)), g.add(box(x0, x1, .45, .75, z0, z1, PILE)), g.add(quad((x0, .45, z0), (x1, .45, z0), (x1, .45, z1), (x0, .45, z1), PILE))
    g.add(piles([(s * .8, z) for z in (np.arange(-8, 12, 4.) if lv < 2 else (-8, 8)) for s in (-1, 1)], .5, lv, .13)), g.add(piles([(-3.9, -11.9), (3.9, -11.9), (-3.9, -9.1), (3.9, -9.1)], 1.7, lv, .15))
    if lv < 2:
        for x, z in ((-3.9, -11.9), (3.9, -11.9), (-3.9, -9.1), (3.9, -9.1)):
            g.add(tone(lathe([(.17, 0), (0, .22)], PLAIN, 7), '#e4e2da'), move(x, 1.7, z) @ rot('x', -90))
        for x in (-2.6, .8):                                         # two chairs and a dock box
            g.add(tone(block(.6, .08, .55, PLAIN, 0), '#c9b18a'), move(x, 1.13, -10.4)), g.add(tone(block(.6, .75, .08, PLAIN, 0).moved(rot('x', 14)), '#c9b18a'), move(x, 1.1, -10.15))
        g.add(tone(block(1.2, .6, .55, PLAIN, .03 if lv == 0 else 0), '#ecebe6'), move(3.0, .75, -9.5))
        g.add(bar((-.75, .85, -4), (-.75, 1.75, -4), .05, .05, TRIM_W, up=(0, 0, 1)))
    return g


def house_lift(lv):
    """Boat lift with a cloth canopy, 3.4 x 7.6 m."""
    g, A = Geo(), mat('metal_lift', '#a9aeb1', .5, 1)
    for sx in (-1, 1):
        for sz in (-1, 1):
            g.add(bar((sx * 1.6, -2.5, sz * 2.6), (sx * 1.6, 3.1, sz * 2.6), .13, .13, A, up=(0, 0, 1), caps=False))
        g.add(bar((sx * 1.6, .1, -2.6), (sx * 1.6, .1, 2.6), .10, .16, A)), g.add(bar((sx * .8, .35, -2.6), (sx * .8, .35, 2.6), .18, .12, PILE))
    for z in (-2.6, 2.6):
        g.add(bar((-1.6, .1, z), (1.6, .1, z), .10, .16, A))
    n = pick(lv, 7, 5, 3)
    x = np.linspace(-1.75, 1.75, n)
    y = 3.1 + .75 * np.cos(x / 1.75 * math.pi / 2)
    roof = [[(a, b, z) for a, b in zip(x, y)] for z in ((-3.8, 0, 3.8) if lv == 0 else (-3.8, 3.8))]
    c = mat('fabric_lift_tint', '#ffffff', .85, 0)
    s = patch(np.array(roof), c)
    s = s if s.chunks[0].N[:, 1].mean() > 0 else patch(np.array(roof), c, flip=True)
    g.add(twin_sided(s))
    for sx in (-1, 1):
        g.add(twin_sided(quad((sx * 1.75, 2.75, -3.8), (sx * 1.75, 2.75, 3.8), (sx * 1.75, 3.12, 3.8), (sx * 1.75, 3.12, -3.8), c)))
    return g


# ---- public buildings ----------------------------------------------------------------------------

def mbrsc(lv):
    """Mount Baker Rowing and Sailing Center, main building, 29.7 x 23.9 m: boat bays below, hall with a long balcony."""
    g = box(-14.8, 14.8, -.5, 4.2, -9, 11.9, mat('batten_grey', '#8f9a9c', .72, 0)).add(box(-14.8, 14.8, 4.2, 7.8, -7, 8, mat('siding_blue', '#5f7585', .7, 0)))
    g.add(gable(-14.8, 14.8, -7, 8, 7.8, 10.6, SEAM, lv, 'x', 1.1, mat('siding_blue'))), g.add(slab_roof(-15.2, 15.2, -9.4, 12.3, 4.1, lv, .25, FLATROOF))
    for i in range(5):                                               # roller doors of the shell bays
        x = -11.6 + i * 5.8
        if lv == 0:
            g.add(quad((x + 2.35, -.1, -9.02), (x - 2.35, -.1, -9.02), (x - 2.35, 3.55, -9.02), (x + 2.35, 3.55, -9.02), TRIM_W))
        g.add(quad((x + 2.2, 0, -9.04), (x - 2.2, 0, -9.04), (x - 2.2, 3.4, -9.04), (x + 2.2, 3.4, -9.04), mat('seam_door', '#c9cdcd', .5, .3) if i != 2 else mat('plain_open', '#1b1c1d', .9, 0)))
    for x in (-11, -5.5, 0, 5.5, 11):
        g.add(pane('f', x, 4.9, 4.4, 2.3, lv, -7, TRIM_W, (4, 1))), g.add(pane('b', x, 5.2, 2.4, 1.5, lv, 8, TRIM_W, (2, 1)))
    for s, f in ((14.8, 'r'), (-14.8, 'l')):
        for z in (-3.5, 4.5):
            g.add(pane(f, z, 5.0, 2.6, 1.8, lv, s, TRIM_W, (2, 1)))
        g.add(pane(f, 5, 1.0, 3.4, 1.5, lv, s, TRIM_W, (3, 1)))
    A, B = np.array((-15.1, 4.35, -9.3)), np.array((15.1, 4.35, -9.3))
    g.add(quad(B, A, A + (0, 1.05, 0), B + (0, 1.05, 0), mat('grid_rail', '#d8d6cf', .6, 0), True)), g.add(bar(A + (0, 1.07, 0), B + (0, 1.07, 0), .08, .06, TRIM_W))
    return g


def mbrsc_shed(lv):
    """Second hall of the rowing centre, 29.4 x 17 m, one storey with a saw of two roofs."""
    m = mat('batten_grey')
    g = box(-14.7, 14.7, -.5, 4.4, -8.5, 8.5, m)
    for x0, x1 in ((-14.7, 0), (0, 14.7)):
        g.add(gable(x0, x1, -8.5, 8.5, 4.4, 6.6, SEAM, lv, 'z', .6, m))
        for d in (-3.6, 3.6):
            x = (x0 + x1) / 2 + d
            g.add(quad((x + 2.5, 0, -8.53), (x - 2.5, 0, -8.53), (x - 2.5, 3.6, -8.53), (x + 2.5, 3.6, -8.53), mat('seam_door')))
    for s, f in ((14.7, 'r'), (-14.7, 'l')):
        for z in (-4.5, 0, 4.5):
            g.add(pane(f, z, 2.0, 2.6, 1.2, lv, s, TRIM_W, (2, 1)))
    return g


def bathhouse_seward(lv):
    """Seward Park bath house of 1927, 47.4 x 14.7 m: brick, hipped roofs, two storeys in the middle, arcade to the beach."""
    br, sh = mat('brick_bath', '#8a5a44', .88, 0), mat('tile_bath', '#7d4a37', .82, 0)
    g = Geo()
    for x0, x1, h, r, d in ((-23.7, -8, 4.0, 6.6, 5.6), (8, 23.7, 4.0, 6.6, 5.6), (-8, 8, 6.9, 9.9, 7.3)):
        g.add(box(x0, x1, -.5, h, -d, d, br)), g.add(hip(x0, x1, -d, d, h, r, sh, lv, .7, TRIM_W))
        g.add(box(x0 - .05, x1 + .05, -.5, .5, -d - .05, d + .05, CONCRETE))
    for x in (-20.5, -16, -11.5, 11.5, 16, 20.5):
        g.add(pane('f', x, 1.0, 2.6, 2.1, lv, -5.6, TRIM_W, (3, 2))), g.add(pane('b', x, 1.4, 1.8, 1.5, lv, 5.6, TRIM_W, (2, 2)))
    for x in (-5.2, 0, 5.2):
        g.add(pane('f', x, .2, 3.4, 2.9, lv, -7.3, TRIM_W, (3, 2))), g.add(pane('f', x, 4.2, 2.4, 1.9, lv, -7.3, TRIM_W, (3, 2))), g.add(pane('b', x, 4.2, 2.0, 1.7, lv, 7.3, TRIM_W, (2, 2)))
    for s, f in ((23.7, 'r'), (-23.7, 'l')):
        g.add(pane(f, -2.5, 1.2, 1.8, 1.8, lv, s, TRIM_W, (2, 2))), g.add(pane(f, 2.5, 1.2, 1.8, 1.8, lv, s, TRIM_W, (2, 2)))
    return g


def tunnel_portal(lv):
    """East portal of the Mount Baker tunnel, 1940: two bores in a stepped concrete front with a relief between them.
    Bores 8.8 m wide with their middles at x = -9 and 9, road at y = 0, front at z = 0."""
    g, c = Geo(), mat('concrete_portal', '#b4ab98', .88, 0)
    arc_ = lambda x, r, n: [(x + r * math.cos(a), 3.0 + r * math.sin(a)) for a in np.linspace(0, math.pi, n)]
    n = pick(lv, 17, 9, 6)
    hole = lambda x, r: [(x - r, 0), (x + r, 0), *arc_(x, r, n)[0:], ]
    front = sheet([(-24, -1), (24, -1), (24, 11.5), (17.5, 11.5), (17.5, 13), (-17.5, 13), (-17.5, 11.5), (-24, 11.5)], c, 1.2, .12 if lv == 0 else 0, 1, holes=[hole(-9, 4.4), hole(9, 4.4)])
    turn_ = rot('y', 180)
    g.add(front, turn_)
    for x in (-9, 9):                                                # ring round each bore, dark tube behind it
        path = [(x - 4.75, 0), *arc_(x, 4.75, n)[::-1], (x + 4.75, 0)]
        if lv < 2:
            g.add(sweep(rect(.7, .5), [(-a, b, -.15) for a, b in path], c, up=(0, 0, -1)))
        tube_ = [(x - 4.4, 0), *arc_(x, 4.4, n)[::-1], (x + 4.4, 0)]
        G = [[(-a, b, z) for a, b in tube_] for z in (0, 26)]
        s = patch(np.array(G), mat('concrete_bore', '#6a675f', .9, 0))
        mid = np.array((-x, 2, 13))
        if np.einsum('ij,ij->', s.chunks[0].N, s.chunks[0].P - mid) > 0:
            s = patch(np.array(G), mat('concrete_bore'), flip=True)
        s.chunks[0].C = np.array([[.9, .9, .9, 1.] if p[2] < 1 else [.06, .06, .06, 1.] for p in s.chunks[0].P])
        g.add(s), g.add(tone(quad((-x + 4.6, -.2, 25.9), (-x - 4.6, -.2, 25.9), (-x - 4.6, 7.6, 25.9), (-x + 4.6, 7.6, 25.9), PLAIN), '#0b0b0b'))
        g.add(quad((-x - 4.4, .0, 26), (-x + 4.4, .0, 26), (-x + 4.4, .0, 0), (-x - 4.4, .0, 0), mat('asphalt_portal', '#6f6e6a', .92, 0)))
    if lv < 2:
        for x, w, h, d in ((0, 6.2, 12.0, .9), (0, 4.6, 12.8, 1.3), (-16.2, 2.2, 12.4, .8), (16.2, 2.2, 12.4, .8), (-22.5, 2.0, 11.0, .6), (22.5, 2.0, 11.0, .6)):
            g.add(block(w, h, d, c, .10 if lv == 0 else 0), move(x, 0, -d / 2))
        for k, y in enumerate((2.4, 5.0, 7.6)):                      # panels of the relief
            g.add(ink(block(3.4, 2.1, .16, c, .05 if lv == 0 else 0), '#c9b491'), move(0, y, -1.38))
        for y in (11.9, 12.5):
            g.add(block(35.2, .28, .5, c, 0), move(0, y - .3, -.2))
    return g.add(box(-24, 24, -1, 11.4, 0, 4, c, 'lr')).add(quad((-24, 11.4, 4), (24, 11.4, 4), (24, 11.4, 0), (-24, 11.4, 0), c))


def moorage_covered(lv):
    """Covered moorage as at Leschi and Lakewood: 48 x 21 m low metal roof over two rows of slips and a middle walk."""
    g, L, W = Geo(), 48., 21.
    roof, post = mat('seam_moorage', '#a7aba8', .5, .6), mat('timber_post', '#7d7264', .9, 0)
    e, r, h = 3.7, 5.3, L / 2
    for s in (-1, 1):
        A = [(s * (W / 2 + .5), e, h + .5), (s * (W / 2 + .5), e, -h - .5), (0, r, -h - .5), (0, r, h + .5)]
        A = A if np.cross(np.subtract(A[1], A[0]), np.subtract(A[2], A[0]))[1] > 0 else [A[1], A[0], A[3], A[2]]
        g.add(quad(*A, roof)), g.add(ink(quad(*[np.subtract(p, (0, .15, 0)) for p in (A[1], A[0], A[3], A[2])], mat('timber_under', '#5b5247', .9, 0)), (.7, .7, .7)))
        g.add(box(*sorted((s * (W / 2 + .5), s * (W / 2 + .42))), e - .5, e + .05, -h - .5, h + .5, mat('siding_fascia', '#d9d6cb', .7, 0)))
    for z in (-h - .45, h + .45):                                    # gable boards
        T = np.array([(-W / 2 - .4, e - .45, z), (W / 2 + .4, e - .45, z), (W / 2 + .4, e, z), (0, r - .02, z), (-W / 2 - .4, e, z)])
        for n in (-1, 1):
            g.add(st.chunk(mat('siding_fascia'), T, np.tile((0, 0, n), (5, 1)), T[:, :2], [[0, 1, 2], [0, 2, 3], [0, 3, 4]]))
    for z in np.linspace(-h, h, pick(lv, 9, 5, 3)):
        for x in (-W / 2, -1.3, 1.3, W / 2):
            g.add(rod((x, -2.5, z), (x, e if abs(x) > 2 else r - .3, z), .13, post, pick(lv, 5, 4, 3), caps=False))
        if lv < 2:
            g.add(bar((-W / 2, e - .2, z), (W / 2, e - .2, z), .14, .28, post))
            for s in (-1, 1):                                        # fingers between the slips
                g.add(block(8.2, .28, .9, PLANK, 0), move(s * 5.4, .22, z))
    g.add(block(2.4, .34, L, PLANK, 0), move(0, .20, 0))
    return g


# ---- on the water --------------------------------------------------------------------------------

def log_boom(lv):
    """Boom log of 12 m with its chains, afloat."""
    n, m = pick(lv, 10, 7, 5), pick(lv, 7, 4, 2)
    z = np.linspace(-5.7, 5.7, m)
    r = .29 + .03 * np.sin(z * 1.9) - .006 * z
    path = np.stack([.05 * np.sin(z * .5), .02 + .02 * np.cos(z * .7), z], 1)
    g = ink(tube(path, r, mat('timber_log', '#7a6852', .92, 0), n), '#e8e2d6')
    if lv < 2:
        for s in (-1, 1):                                            # chain through the ends, in flat links
            for k in range(5 if lv == 0 else 2):
                a, b = np.array((0, .22 - .05 * k, s * (5.45 + .13 * k))), np.array((0, .20 - .05 * k, s * (5.62 + .13 * k)))
                g.add(bar(a, b, .07 if k % 2 else .025, .025 if k % 2 else .07, RUST))
            g.add(ink(lathe([(.315, 0), (.315, .10)], RUST, n), '#ffffff'), move(0, .02, s * 5.2 - .05))
    return g


def log_boom_pipe(lv):
    """Boom pipe of 2026: 12 m of black plastic, 18 inch."""
    g = tone(lathe([(0, -5.9), (.20, -5.88), (.235, -5.8), (.235, 5.8), (.20, 5.88), (0, 5.9)], PLAIN, pick(lv, 12, 8, 5)), '#1c1d1f')
    if lv < 2:
        for z in (-5.2, 0, 5.2):
            g.add(tone(lathe([(.245, -.12), (.245, .12)], PLAIN, pick(lv, 12, 8)), '#e0b21a' if z else '#d8d8d2'), move(0, 0, z))
    return g


def log_dolphin(lv):
    """Seven piles tied together with a white cap and a light."""
    g, n = Geo(), pick(lv, 8, 5, 4)
    for i in range(7):
        a = 2 * math.pi * i / 6
        d = np.array([math.cos(a), 0, math.sin(a)]) * (0 if i == 6 else 1)
        g.add(rod(d * .95 + (0, -3, 0), d * .42 + (0, 3.2 + (.5 if i == 6 else 0), 0), .17, PILE, n))
    for y in (1.7, 2.7) if lv < 2 else ():
        g.add(lathe([(.74 - .05 * (y - 1.7), -.06), (.74 - .05 * (y - 1.7), .06)], RUST, 12 if lv == 0 else 7), move(0, y, 0) @ rot('x', -90))
    g.add(tone(lathe([(.24, 0), (.22, .16), (0, .30)], PLAIN, n), '#e8e6de'), move(0, 3.7, 0) @ rot('x', -90))
    return g.add(block(.14, .20, .14, mat('light_amberlamp', '#e8a43a', .3, 0), 0), move(0, 3.98, 0)) if lv < 2 else g

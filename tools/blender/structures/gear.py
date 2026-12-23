"""gear - tents, stands, towers and small things of a race day. raceday.py packs them.

Every builder takes a level (0, 1, 2) and returns a Geo. The front, the side towards water or spectator, is -z.
"""
from st import *  # noqa: F401,F403
import st
from carkit import ALLOY, GLASS, PAINT, TRIM, WHITE, axle, rect_z, side_plate, skin, slab, wheel
from lake import *  # noqa: F401,F403

CLOTH = mat('fabric_canopy_tint', '#f4f4f2', .82, 0)
CLOTH_W = mat('fabric_white', '#eeeeea', .82, 0)
FLAG = mat('fabric_flag_tint_sway', '#ffffff', .8, 0)
ALU = mat('metal_alu', '#b9bdc0', .42, 1)
RISER = mat('metal_riser', '#8f9497', .5, 1)
GALV = mat('metal_galv', '#a4a9ac', .55, 1)
STEEL = mat('steel_dark', '#2a2d31', .55, 0)
DECK = mat('planks_dock', '#a59a89', .88, 0)
TIMBER = mat('timber_dock', '#7c6a55', .9, 0)
MESH = mat('grid_link', '#aeb3b5', .5, 1)
RAIL = mat('grid_rail', '#aeb3b5', .5, 1)
PLAIN = mat('plain_ink', '#ffffff', .45, 0)                          # colour per vertex
PANEL = mat('plain_panel', '#e6e7e5', .5, 0)
FOIL = mat('glass_foil', '#5c6a70', .12, 0)


def tone(geo, colour):
    return ink(geo.painted(PLAIN), colour)


def pick(lv, *values):
    return values[min(lv, len(values) - 1)]


def both(geo):
    return geo.add(geo.mirrored())


def twin_sided(geo):
    """Cloth seen from both sides."""
    g = Geo(geo.chunks)
    for c in geo.chunks:
        g.chunks.append(Chunk(c.mat, c.P, -c.N, c.uv, c.F[:, ::-1], c.label, c.C))
    return g


# ---- tents ---------------------------------------------------------------------------------------

def roof_peak(w, d, eave, peak, lv, sag=.10, valance=.28, material=CLOTH, cx=0., cz=0., cap=.12):
    """Four sided roof of hanging cloth: every side sags between ridge and eave."""
    g = Geo()
    n, m = pick(lv, 5, 3, 2), pick(lv, 5, 3, 2)
    x, z = w / 2, d / 2
    for a in ((1, 1, -1, 1), (-1, 1, -1, -1), (-1, -1, 1, -1), (1, -1, 1, 1)):
        A, B = np.array([a[0] * x, eave, a[1] * z]), np.array([a[2] * x, eave, a[3] * z])
        top = np.array([0, peak, 0])
        dip = lambda i: sag * 2 * i * (1 - i)
        G = []
        for i in np.linspace(0, 1, n):
            foot = A + (B - A) * i
            k = cap / max(np.linalg.norm(foot[[0, 2]]), .01)
            G.append([foot + (top - foot) * j * (1 - k) + (cx, -sag * 4 * j * (1 - j) - dip(i) * (1 - j) ** 2, cz) for j in np.linspace(0, 1, m)])
        g.add(skin(np.array(G), material, (cx, -50, cz)))
        if valance:
            low = [[A + (B - A) * i + (cx, -dip(i), cz), A + (B - A) * i + (cx, -valance, cz)] for i in np.linspace(0, 1, n)]
            g.add(skin(np.array(low), material, (cx, eave, cz)))
    ends = []                                                        # lid over the opening at the top
    for sx, sz in ((1, 1), (-1, 1), (-1, -1), (1, -1)):
        foot = np.array([sx * x, eave, sz * z])
        ends.append(foot + (np.array([0, peak, 0]) - foot) * (1 - cap / np.linalg.norm(foot[[0, 2]])) + (cx, .004, cz))
    return g.add(quad(*ends, material) if np.cross(ends[1] - ends[0], ends[2] - ends[0])[1] > 0 else quad(*ends[::-1], material))


def tent_3x3(lv):
    """Pop-up canopy, 10 x 10 ft."""
    g = twin_sided(roof_peak(3.05, 3.05, 2.18, 3.30, lv, .06))
    e = 1.47
    for sx in (-1, 1):
        for sz in (-1, 1):
            g.add(tone(bar((sx * e, 0, sz * e), (sx * e, 2.16, sz * e), .04, .04, PLAIN, up=(0, 0, 1), caps=False), '#d9dadb'))
            if lv == 0:
                g.add(tone(block(.16, .05, .16, PLAIN, 0), '#3a3d40'), move(sx * e, 0, sz * e))
    if lv == 0:                                                      # scissor bars under the roof
        for s in (-1, 1):
            for x0, y0, x1, y1 in ((-e, 2.10, 0, 1.80), (0, 1.80, e, 2.10), (-e, 1.80, 0, 2.10), (0, 2.10, e, 1.80)):
                g.add(tone(rod((x0, y0, s * e), (x1, y1, s * e), .012, PLAIN, 3, caps=False), '#c5c7c9'))
                g.add(tone(rod((s * e, y0, x0), (s * e, y1, x1), .012, PLAIN, 3, caps=False), '#c5c7c9'))
    return g


def tent_6x12(lv):
    """Pit tent: frame tent with a hipped roof, 6 x 12 m, open at the front."""
    e, r, x, z, rx = 2.6, 4.45, 6.0, 3.0, 3.1

    def cloth(a, b, c, d, i, j):
        p = np.array(a) * (1 - i) * (1 - j) + np.array(b) * i * (1 - j) + np.array(c) * i * j + np.array(d) * (1 - i) * j
        return p - (0, .40 * j * (1 - j) + .05 * abs(math.sin(i * math.pi * 4)) * (1 - j), 0)
    g = Geo()
    for a, b, c, d, m in (((-x, e, -z), (x, e, -z), (rx, r, 0), (-rx, r, 0), 9), ((x, e, z), (-x, e, z), (-rx, r, 0), (rx, r, 0), 9),
                          ((x, e, -z), (x, e, z), (rx, r, 0), (rx, r, 0), 5), ((-x, e, z), (-x, e, -z), (-rx, r, 0), (-rx, r, 0), 5)):
        g.add(skin([[cloth(a, b, c, d, i, j) for j in np.linspace(0, 1, pick(lv, 4, 3, 2))] for i in np.linspace(0, 1, pick(lv, m, 3, 2))], CLOTH, (0, -50, 0)))
        a, b = np.array(a), np.array(b)
        g.add(skin([[a + (b - a) * i, a + (b - a) * i - (0, .35, 0)] for i in np.linspace(0, 1, pick(lv, 5, 2, 2))], CLOTH, (0, e, 0)))
    g = twin_sided(g)
    for a, b in (((x, 0, z), (-x, 0, z)), ((-x, 0, z), (-x, 0, -z * .1)), ((x, 0, -z * .1), (x, 0, z))):          # curtains with folds
        a, b = np.array(a, float), np.array(b, float)
        m = pick(lv, int(np.linalg.norm(b - a) * 2.2), 5, 2)
        out = unit(np.cross((0, 1, 0), b - a)) * (.035 if lv == 0 else 0)
        g.add(twin_sided(skin(np.array([[a + (b - a) * i + out * (-1) ** k, a + (b - a) * i + (0, e - .1, 0)] for k, i in enumerate(np.linspace(0, 1, m))]), CLOTH_W, (0, 1, 0))))
    for sx in (-1, -1 / 3, 1 / 3, 1):
        for sz in (-1, 1):
            g.add(tone(bar((sx * (x - .05), 0, sz * (z - .05)), (sx * (x - .05), e, sz * (z - .05)), .07, .07, PLAIN, up=(0, 0, 1), caps=False), '#cfd1d3'))
    return g


def tent_hospitality(lv):
    """Two high peaks on 10 x 20 m with walls of white cloth and clear foil."""
    g = Geo()
    for cx in (-5, 5):
        g.add(roof_peak(10, 10, 3.0, 7.2, lv, .75, .45, CLOTH, cx, 0, .25))
    g = twin_sided(g)
    for cx in (-5, 5):
        g.add(tone(rod((cx, 0, 0), (cx, 7.7, 0), .06, PLAIN, pick(lv, 6, 4, 3)), '#c9ccce'))
        g.add(tone(lathe([(0, -.14), (.11, 0), (0, .16)], PLAIN, pick(lv, 7, 5, 4)), '#e0b23a'), move(cx, 7.75, 0) @ rot('x', -90))
    k = pick(lv, 8, 6, 4)
    for i in range(k + 1):
        for s in (-1, 1):
            g.add(tone(bar((-10 + 20 * i / k, 0, s * 5), (-10 + 20 * i / k, 3.0, s * 5), .09, .09, PLAIN, up=(1, 0, 0), caps=False), '#d9dadb'))
    w = 5 if lv < 2 else 20
    for i in range(4 if lv < 2 else 1):                              # back wall with foil windows
        x0 = -10 + i * 5
        g.add(twin_sided(quad((x0 + w, 0, 4.98), (x0, 0, 4.98), (x0, 2.95, 4.98), (x0 + w, 2.95, 4.98), CLOTH_W)))
        if lv < 2:
            g.add(quad((x0 + .5, .9, 5.0), (x0 + w - .5, .9, 5.0), (x0 + w - .5, 2.4, 5.0), (x0 + .5, 2.4, 5.0), FOIL))
    for s in (-1, 1):
        g.add(twin_sided(quad((s * 9.98, 0, -5), (s * 9.98, 0, 5), (s * 9.98, 2.95, 5), (s * 9.98, 2.95, -5), CLOTH_W)))
        for z0 in (-4.6, .4) if lv < 2 else ():
            g.add(quad(*[(s * 10.0, y, zz) for y, zz in ((.8, z0), (.8, z0 + 4.2), (2.4, z0 + 4.2), (2.4, z0))][::-s], FOIL))
    for x0 in (-10, 5) if lv < 2 else ():                            # the front is half open
        g.add(twin_sided(quad((x0, 0, -4.98), (x0 + 5, 0, -4.98), (x0 + 5, 2.95, -4.98), (x0, 2.95, -4.98), FOIL)))
    return g


# ---- stands and towers ---------------------------------------------------------------------------

STAND = dict(rows=10, rise=.28, tread=.66, length=9.14, first=.45)


def seats():
    """Places for sitting figures: the foot of the first one, steps along a row and from row to row (extras `seats`)."""
    s = STAND
    return dict(rows=s['rows'], count=17, first=[round(-s['length'] / 2 + .57, 3), s['first'], round(-s['rows'] * s['tread'] / 2 + .42, 3)], step=[.5, 0, 0], row=[0, s['rise'], s['tread']])


def grandstand(lv):
    """Aluminium stand with ten rows, 9.14 m long. The lowest foot board is .45 m above the ground."""
    s, g = STAND, Geo()
    n, L, dy, dz, y0 = s['rows'], s['length'], s['rise'], s['tread'], s['first']
    z0, h = -n * dz / 2, L / 2
    k = pick(lv, 1, 1, 2)
    for i in range(0, n, k):
        y, z = y0 + i * dy, z0 + i * dz
        if lv == 0:
            g.add(block(L, .045, .27, ALU, 0), move(0, y + .385, z + .44)), g.add(block(L, .045, .40, ALU, 0), move(0, y - .045, z + .20))
            g.add(quad((h, y - .02, z + .575), (-h, y - .02, z + .575), (-h, y + dy - .06, z + .575), (h, y + dy - .06, z + .575), RISER, True))
        else:
            g.add(quad((-h, y + .43, z + .57 * k), (h, y + .43, z + .57 * k), (h, y + .43, z + .30), (-h, y + .43, z + .30), ALU, True))
            g.add(quad((-h, y, z + .30), (h, y, z + .30), (h, y, z - .05), (-h, y, z - .05), ALU, True))
            g.add(quad((h, y, z + .30), (-h, y, z + .30), (-h, y + .43, z + .30), (h, y + .43, z + .30), RISER, True))
    H, zb = y0 + n * dy, z0 + n * dz                                 # back edge
    frames_ = pick(lv, 6, 4, 2)
    for x in np.linspace(-h + .1, h - .1, frames_):
        g.add(bar((x, y0 - .12, z0 + .05), (x, H - dy - .12, zb - .1), .06, .10, GALV)), g.add(bar((x, .02, z0 + .05), (x, .02, zb), .07, .06, GALV))
        for t in (0, .33, .66, 1) if lv < 2 else (1,):
            z = z0 + .1 + (zb - z0 - .2) * t
            g.add(bar((x, 0, z), (x, y0 - .12 + (H - dy - y0) * t, z), .06, .06, GALV, up=(0, 0, 1), caps=False))
    if lv == 0:
        X = np.linspace(-h + .1, h - .1, 6)
        for a, b in zip(X, X[1:]):
            g.add(rod((a, .1, zb - .1), (b, H - .5, zb - .1), .022, GALV, 3, caps=False)), g.add(rod((b, .1, zb - .1), (a, H - .5, zb - .1), .022, GALV, 3, caps=False))
    # Guard rails with wire mesh at the back and along both ends.
    hb = H - dy
    for y in (1.12, .6) if lv == 0 else (1.12,):
        g.add(rod((-h, hb + .35 + y, zb + .02), (h, hb + .35 + y, zb + .02), .021, ALU, pick(lv, 4, 3), caps=False))
        for m in (-1, 1):
            g.add(rod((m * (h + .02), y0 + y + .1, z0 + .1), (m * (h + .02), hb + .1 + y, zb), .021, ALU, pick(lv, 4, 3), caps=False))
    if lv < 2:
        g.add(quad((h, hb + .35, zb + .02), (-h, hb + .35, zb + .02), (-h, hb + 1.47, zb + .02), (h, hb + 1.47, zb + .02), MESH, True))
        for m in (-1, 1):
            x = m * (h + .02)
            g.add(quad((x, y0 + .1, z0 + .1), (x, hb + .1, zb), (x, hb + 1.2, zb), (x, y0 + 1.2, z0 + .1), MESH, True))
            for t in np.linspace(0, 1, pick(lv, 6, 3)):
                y, z = y0 + (hb - y0) * t, z0 + .1 + (zb - z0 - .1) * t
                g.add(bar((x, y - .1, z), (x, y + 1.22, z), .04, .04, ALU, up=(0, 0, 1), caps=False))
        for x in np.linspace(-h, h, pick(lv, 6, 3)):
            g.add(bar((x, H - 1.0, zb + .02), (x, hb + 1.5, zb + .02), .04, .04, ALU, up=(0, 0, 1), caps=False))
    return g


def scaffold(w, d, heights, lv, x0=0., z0=0., brace=True):
    """Tube frames: posts at the corners, ledgers at every height, one diagonal per bay and side."""
    g, k = Geo(), pick(lv, 4, 3, 3)
    X, Z = (x0 - w / 2, x0 + w / 2), (z0 - d / 2, z0 + d / 2)
    for x in X:
        for z in Z:
            g.add(rod((x, 0, z), (x, heights[-1], z), .026, GALV, k, caps=False))
            if lv == 0:
                g.add(block(.15, .02, .15, GALV, 0), move(x, 0, z))
    line = lambda a, b: g.add(rod(a, b, .022, GALV, 3, caps=False))
    for i, y in enumerate(heights):
        for z in Z:
            line((X[0], y, z), (X[1], y, z))
        for x in X:
            line((x, y, Z[0]), (x, y, Z[1]))
        if brace and lv < 2 and i:
            a, s = heights[i - 1], i % 2
            for z in Z:
                line((X[s], a, z), (X[1 - s], y, z))
            for x in X if lv == 0 else ():
                line((x, a, Z[s]), (x, y, Z[1 - s]))
    return g


def rail(points, lv, h=1.05, material=GALV):
    g = Geo()
    for a, b in zip(points, points[1:]):
        for y in (h, h * .52) if lv == 0 else (h,):
            g.add(rod(np.add(a, (0, y, 0)), np.add(b, (0, y, 0)), .021, material, 3, caps=False))
        g.add(rod(a, np.add(a, (0, h, 0)), .021, material, 3, caps=False))
    return g


def cloth_wall(x0, x1, y0, y1, z, material=CLOTH):
    """Banner across the front."""
    return twin_sided(quad((x1, y0, z), (x0, y0, z), (x0, y1, z), (x1, y1, z), material))


def tv_tower(lv):
    """Camera platform on scaffolding, deck at 5.2 m, long lens towards the water."""
    g, c = scaffold(2.1, 2.1, (.25, 2.0, 3.7, 5.1), lv), 1.15
    g.add(block(2.4, .06, 2.4, DECK, 0), move(0, 5.12, 0))
    g.add(rail([(-c, 5.18, c), (-c, 5.18, -c), (c, 5.18, -c), (c, 5.18, c), (-c, 5.18, c)], lv))
    if lv == 2:
        return g.add(tone(block(.25, 1.3, .9, PLAIN, 0), '#4a4d50'), move(0, 5.2, -.4)).add(tone(block(2.6, .3, 2.6, PLAIN, 0, taper=.3), '#e6e6e2'), move(0, 7.35, 0))
    g.add(cloth_wall(-c, c, 5.2, 6.18, -c - .03))
    for y in np.arange(.4, 5.1, .32) if lv == 0 else ():             # ladder
        g.add(rod((.2, y, 1.10), (.6, y, 1.10), .013, GALV, 3, caps=False))
    for x in (.2, .6):
        g.add(rod((x, .1, 1.10), (x, 6.1, 1.10), .018, GALV, 3, caps=False))
    b = .02 if lv == 0 else 0                                        # pedestal, camera, box lens, view finder
    g.add(tone(lathe([(.24, 0), (.10, .10), (.07, 1.0), (0, 1.02)], PLAIN, 6), '#26282b'), move(0, 5.18, -.35) @ rot('x', -90))
    g.add(tone(block(.22, .28, .42, PLAIN, b), '#2b2e32'), move(0, 6.22, -.22)), g.add(tone(block(.26, .26, .62, PLAIN, b), '#dcdcd8'), move(0, 6.22, -.74))
    g.add(quad((.11, 6.25, -1.054), (-.11, 6.25, -1.054), (-.11, 6.45, -1.054), (.11, 6.45, -1.054), GLASS))
    g.add(tone(block(.20, .16, .10, PLAIN, 0), '#17191b'), move(0, 6.50, -.02)), g.add(tone(rod((0, 6.30, 0), (.12, 6.05, .45), .014, PLAIN, 4), '#17191b'))
    g.add(twin_sided(roof_peak(2.6, 2.6, 7.35, 7.85, 1, .03, .15)))
    for sx in (-1, 1):
        for sz in (-1, 1):
            g.add(rod((sx * 1.12, 5.1, sz * 1.12), (sx * 1.2, 7.36, sz * 1.2), .018, GALV, 3, caps=False))
    return g


def judges_tower(lv):
    """Official stand: scaffold tower of 5 x 3.6 m with two decks, the upper one a cabin with glass towards the lake."""
    w, d = 5.0, 3.6
    x, z, y0 = w / 2 + .1, d / 2 + .1, 6.1
    levels = (.3, 2.2, 4.1, 6.0)
    g = scaffold(w / 2 - .06, d, levels, lv, -w / 4).add(scaffold(w / 2 - .06, d, levels, lv, w / 4, brace=lv == 0))
    for y in (3.9, 6.0):
        g.add(block(w + .3, .10, d + .3, DECK, 0), move(0, y, 0))
    g.add(rail([(x, 4.0, z), (x, 4.0, -z), (0, 4.0, -z), (-x, 4.0, -z), (-x, 4.0, z)], lv)), g.add(cloth_wall(-x, x, 4.02, 4.98, -z - .02))
    for a, b in (((x, -z), (-x, -z)), ((-x, -z), (-x, z)), ((-x, z), (x, z)), ((x, z), (x, -z))):
        A, B = np.array((a[0], y0, a[1])), np.array((b[0], y0, b[1]))
        for lo, hi, m in ((0, .95, PANEL), (.95, 2.05, GLASS), (2.05, 2.35, PANEL)):
            g.add(quad(A + (0, lo, 0), B + (0, lo, 0), B + (0, hi, 0), A + (0, hi, 0), m))
        out = unit(np.cross(B - A, (0, 1, 0)))
        for t in np.linspace(0, 1, 5) if lv == 0 else ():
            p = A + (B - A) * t + out * .01
            g.add(tone(bar(p + (0, .95, 0), p + (0, 2.05, 0), .07, .05, PLAIN, up=out, caps=False), '#dadbd9'))
    g.add(block(w + 1.2, .14, d + 1.3, PANEL, .03 if lv == 0 else 0), move(0, y0 + 2.35, -.1))
    g.add(quad((x, y0 + .06, -z - .012), (-x, y0 + .06, -z - .012), (-x, y0 + .88, -z - .012), (x, y0 + .88, -z - .012), CLOTH))
    if lv == 2:
        return g
    n = pick(lv, 17, 6)                                              # stair at the back, then one flight inside
    for i in range(n):
        g.add(block(.9, .04, .27, GALV, 0), move(-1.6, .2 + 3.75 * i / n, z + 3.6 - 3.3 * i / n))
    for s in (-2.08, -1.12):
        g.add(bar((s, .05, z + 3.75), (s, 3.95, z + .25), .05, .2, GALV)), g.add(rod((s, 1.1, z + 3.75), (s, 4.95, z + .25), .02, GALV, 3))
    n = pick(lv, 9, 3)
    for i in range(n):
        g.add(block(.8, .04, .25, GALV, 0), move(1.7, 4.1 + 1.95 * i / n, 1.6 - 2.0 * i / n))
    for sx in (-1, 1):
        g.add(tone(block(.42, .62, .40, PLAIN, .02 if lv == 0 else 0), '#1d1f22'), move(sx * 2.30, 5.35, -z - .28))
        g.add(rod((sx * 2.30, 5.9, -z - .28), (sx * 2.30, 6.05, -z), .03, GALV, 3))
    return g.add(tone(rod((-2.1, y0 + 2.45, 1.2), (-2.1, y0 + 5.0, 1.2), .03, PLAIN, 4), '#d8dadb'))


def start_clock(lv):
    """The start clock of H1 races: a dial of 3.7 m on a frame. The hand is a part of its own, one turn a minute."""
    g, n, R, y = Geo(), pick(lv, 36, 16, 10), 1.85, 3.35
    face = move(0, y, -.16) @ rot('y', 180)
    g.add(tone(lathe([(R + .06, -.18), (R + .06, .02), (R, .03), (R, 0)], PLAIN, n), '#1b1d20'), face)
    g.add(tone(lathe([(R, 0), (0, 0)], PLAIN, n), '#f2f2ee'), face), g.add(tone(lathe([(0, 0), (R + .06, 0)], PLAIN, n).moved(rot('x', 0)), '#3a3d41'), move(0, y, .02))
    g.add(tone(lathe([(R * .98, .004), (0, .004)], PLAIN, pick(lv, 40, 16, 10), 90, 180), '#c8281f'), face)     # the last quarter before the start
    k = pick(lv, 60, 12, 0)
    for i in range(k):
        a = 2 * math.pi * i / k
        big = lv == 1 or i % 5 == 0
        r0, r1, h = (R * .80 if big else R * .90), R * .96, (.045 if big else .018)
        e, t = np.array([math.sin(a), math.cos(a), 0]), np.array([math.cos(a), -math.sin(a), 0])
        g.add(tone(quad(*[p + (0, 0, .008) for p in (e * r0 + t * h, e * r1 + t * h, e * r1 - t * h, e * r0 - t * h)], PLAIN), '#17191b'), face)
    for text, ang in (('60', 0), ('15', 270), ('30', 180), ('45', 90)) if lv < 2 else ():
        a = math.radians(ang)
        c, w, h = np.array([math.sin(a), math.cos(a), 0]) * R * .62, .36, .26
        P = [c + (-w, -h, .010), c + (w, -h, .010), c + (w, h, .010), c + (-w, h, .010)]
        g.add(st.chunk(mat(f'decal_n{text}', '#ffffff', .5, 0), P, np.tile((0, 0, 1), (4, 1)), [(0, 0), (1, 0), (1, 1), (0, 1)], [[0, 1, 2], [0, 2, 3]]), face)
    for s in (-1, 1):
        g.add(bar((s * 1.25, 0, .10), (s * 1.25, 4.6, .10), .10, .10, GALV, up=(0, 0, 1))), g.add(bar((s * 1.25, 0, 1.6), (s * 1.25, 3.6, .16), .07, .07, GALV)), g.add(bar((s * 1.25, .06, -.5), (s * 1.25, .06, 1.7), .12, .10, GALV))
    for yy in (.9, 4.2):
        g.add(bar((-1.25, yy, .12), (1.25, yy, .12), .08, .08, GALV))
    return g


def start_clock_hand(lv):
    """Pointer, origin at the shaft, points up."""
    g = tone(twin_sided(quad((.05, -.38, -.03), (-.05, -.38, -.03), (-.018, 1.62, -.03), (.018, 1.62, -.03), PLAIN)), '#111214')
    return g.add(tone(lathe([(.11, -.02), (.11, .02), (0, .03)], PLAIN, pick(lv, 10, 6, 5)), '#c8281f'), rot('y', 180))


def line_pole(lv):
    """Start and finish line pole: chequered board on a mast, 7 m."""
    g = tone(rod((0, 0, 0), (0, 7.0, 0), .06, PLAIN, pick(lv, 8, 5, 3)), '#e8e8e4').add(tone(block(.6, .12, .6, PLAIN, 0), '#8d9092'))
    if lv == 2:
        return g.add(tone(block(.9, 1.5, .1, PLAIN, 0), '#8a8a88'), move(0, 5.4, -.06))
    for i in range(5):
        for j in range(3):
            x, y = .45 - j * .3, 6.95 - i * .3
            g.add(tone(twin_sided(quad((x, y - .3, -.07), (x - .3, y - .3, -.07), (x - .3, y, -.07), (x, y, -.07), PLAIN)), '#131416' if (i + j) % 2 else '#f4f4f0'))
    return g


# ---- small gear ----------------------------------------------------------------------------------

def speaker_stack(lv):
    g = tone(block(.85, .08, .7, PLAIN, 0), '#5a5d60')
    for i in range(3):
        w, y = .72 if i < 1 else .60, .08 + i * .62
        g.add(tone(block(w, .60, .58, PLAIN, .02 if lv == 0 else 0), '#1b1c1f'), move(0, y, 0))
        if lv == 0:
            g.add(tone(quad((w / 2 - .04, y + .04, -.293), (-w / 2 + .04, y + .04, -.293), (-w / 2 + .04, y + .56, -.293), (w / 2 - .04, y + .56, -.293), PLAIN), '#3b3e42'))
            for sx in (-1, 1):
                g.add(tone(lathe([(.13, 0), (0, .008)], PLAIN, 9), '#26282b'), move(sx * .16, y + .30, -.294) @ rot('y', 180))
    return g


def tool_cart(lv):
    """Roller cabinet of a team with things on top."""
    g = slab([(-.28, .16), (.28, .16), (.28, .98), (-.28, .98)], 1.15, PAINT, .02 if lv == 0 else 0, 1)
    if lv == 2:
        return g
    for i in range(5):
        y = .20 + i * .152
        for x0, x1 in ((-.55, -.01), (.01, .55)):
            g.add(tone(quad((x1, y, -.284), (x0, y, -.284), (x0, y + .14, -.284), (x1, y + .14, -.284), PLAIN), '#c9ccce' if i % 2 else '#b9bcbf'))
    for x in (-.45, .45):
        for z in (-.2, .2):
            g.add(tone(lathe([(0, -.03), (.075, -.03), (.075, .03), (0, .03)], PLAIN, 7), '#1a1b1d'), move(x, .075, z) @ rot('y', 90))
    g.add(tone(block(1.18, .03, .60, PLAIN, 0), '#26282b'), move(0, .98, 0)), g.add(tone(block(.34, .20, .22, PLAIN, .02), '#c8281f'), move(-.30, 1.01, .05)), g.add(tone(block(.22, .12, .3, PLAIN, .01), '#2f6fb0'), move(.25, 1.01, 0))
    return g.add(tone(tube([(.58, .90, -.2), (.70, .92, -.2), (.70, .92, .2), (.58, .90, .2)], .014, PLAIN, 4), '#c9ccce'))


def boat_dolly(lv):
    """Steel launching dolly for a race boat: 6 x 2.6 m frame on four wheels with padded bunks."""
    g = Geo()
    for s in (-1, 1):
        g.add(bar((s * 1.1, .42, -3), (s * 1.1, .42, 3), .08, .12, GALV)), g.add(tone(bar((s * .85, .60, -2.6), (s * .85, .60, 2.4), .16, .10, PLAIN), '#2f3a4a'))
        for z in (-2.0, 1.7):
            g.add(wheel(.26, .20, .55, 5, max(lv, 1), ALLOY), move(s * 1.32, .26, z) @ (rot('y', 90) if s > 0 else rot('y', -90))), g.add(bar((s * .85, .42, z), (s * .85, .58, z), .08, .08, GALV, up=(0, 0, 1)))
    for z in (-2.95, -2.0, 0, 1.7, 2.95):
        g.add(bar((-1.2, .40, z), (1.2, .40, z), .07, .10, GALV))
    return g.add(bar((0, .40, -2.95), (0, .46, -4.6), .08, .08, GALV)).add(bar((-.35, .46, -4.6), (.35, .46, -4.6), .05, .05, GALV))


def fuel_cans(lv):
    """What stands in every pit: four fuel cans."""
    g = Geo()
    for c, x, z, a in (('#c4261d', 0, 0, 4), ('#c4261d', .26, .05, -8), ('#e2b21c', .54, -.02, 10), ('#2b5fa8', .16, .42, 60)):
        M = move(x - .27, 0, z - .1) @ rot('y', a)
        g.add(tone(block(.17, .36, .34, PLAIN, .03, 1 if lv else 2, taper=(.92, .96)), c), M)
        if lv < 2:
            g.add(tone(rod((0, .36, .08), (0, .44, .13), .024, PLAIN, 6), '#1c1d1f'), M), g.add(tone(tube([(0, .36, -.12), (0, .43, -.10), (0, .43, .03), (0, .37, .05)], .014, PLAIN, 4), c), M)
    return g


def drum(lv):
    """Fuel drum, 208 l."""
    full = [(.27, 0), (.292, .01), (.285, .03), (.285, .28), (.297, .30), (.285, .32), (.285, .56), (.297, .58), (.285, .60), (.285, .85), (.292, .87), (.27, .885), (.27, .87), (0, .87)]
    return lathe(full if lv == 0 else [(.288, 0), (.288, .88), (0, .88)], PAINT, pick(lv, 14, 8, 6)).moved(rot('x', -90))


def generator(lv):
    """Trailer generator in a sound proof hood."""
    g = slab([(-1.25, .50, .05), (1.25, .50, .05), (1.25, 1.62, .12), (-1.25, 1.62, .12)], 1.05, PAINT, .04 if lv == 0 else .01, 1)
    g.add(both(bar((.42, .46, -1.3), (.42, .46, 1.35), .08, .10, STEEL))), g.add(bar((0, .46, -1.2), (0, .44, -2.35), .07, .08, STEEL)), g.add(axle(.1, .68, .32, .18, max(lv, 1), .55, 5, WHITE))
    if lv < 2:
        for z in (-1.0, .35):
            g.add(side_plate(rect_z(z, z + .7, .70, 1.45), .529, TRIM, r=.02, seg=1))
        for k in range(5 if lv == 0 else 0):
            g.add(tone(quad((.4, .7 + k * .15, -1.256), (-.4, .7 + k * .15, -1.256), (-.4, .78 + k * .15, -1.256), (.4, .78 + k * .15, -1.256), PLAIN), '#17191b'))
        g.add(tone(rod((.25, 1.6, .9), (.25, 1.82, .9), .045, PLAIN, 6), '#6d6a66')), g.add(bar((0, 0, -2.0), (0, .45, -2.0), .05, .05, STEEL, up=(0, 0, 1)))
    return g


def toilet(lv):
    """Portable toilet."""
    b = lambda v: v if lv == 0 else 0
    g = slab([(-.58, .12), (.58, .12), (.58, 2.05), (-.58, 2.05)], 1.10, PAINT, b(.04), 1)
    g.add(tone(block(1.16, .14, 1.22, PLAIN, b(.02)), '#3b3e41')), g.add(tone(block(1.18, .20, 1.24, PLAIN, b(.04), taper=.82), '#e9e9e4'), move(0, 2.05, 0))
    if lv < 2:
        g.add(tone(quad((.445, .16, -.583), (-.445, .16, -.583), (-.445, 1.98, -.583), (.445, 1.98, -.583), PLAIN), '#1b1c1e')), g.add(quad((.42, .18, -.587), (-.42, .18, -.587), (-.42, 1.95, -.587), (.42, 1.95, -.587), PAINT))
        g.add(tone(block(.05, .16, .04, PLAIN, 0), '#d5d7d8'), move(-.34, 1.0, -.60)), g.add(tone(rod((.40, 2.0, .45), (.40, 2.45, .45), .05, PLAIN, 6), '#d9d9d4'))
        g.add(tone(side_plate(rect_z(-.35, .35, 1.75, 1.92), .552, PLAIN, r=0), '#1b1c1e'))
    return g


def barrier_crowd(lv):
    """Steel crowd barrier, 2.3 x 1.1 m."""
    P = [(-1.13, .18, 0), (-1.13, 1.0, 0), (-1.05, 1.08, 0), (1.05, 1.08, 0), (1.13, 1.0, 0), (1.13, .18, 0)] if lv == 0 else [(-1.13, .18, 0), (-1.13, 1.08, 0), (1.13, 1.08, 0), (1.13, .18, 0)]
    g = tube(P, .019, GALV, pick(lv, 5, 3, 3), closed=True, up=(0, 0, 1))
    if lv == 0:
        for x in np.linspace(-1.0, 1.0, 14):
            g.add(rod((x, .19, 0), (x, 1.07, 0), .008, GALV, 3, caps=False))
    else:
        g.add(quad((-1.1, .2, 0), (1.1, .2, 0), (1.1, 1.06, 0), (-1.1, 1.06, 0), RAIL, True))
    for x in (-.85, .85):
        g.add(tube([(x, .02, -.33), (x, .16, 0), (x, .02, .33)], .017, GALV, pick(lv, 4, 3, 3)))
    return g


def fence_panel(lv):
    """Temporary fence: chain link in a tube frame, 3.66 x 1.83 m, with feet."""
    k = pick(lv, 5, 3, 3)
    g = tube([(-1.8, .10, 0), (-1.8, 1.86, 0), (1.8, 1.86, 0), (1.8, .10, 0)], .021, GALV, k, closed=True, up=(0, 0, 1))
    g.add(quad((-1.8, .12, 0), (1.8, .12, 0), (1.8, 1.85, 0), (-1.8, 1.85, 0), MESH, True))
    for x in (-1.8, 1.8):
        g.add(block(.09, .05, .85, GALV, 0), move(x, 0, 0)), g.add(rod((x, 0, 0), (x, .12, 0), .02, GALV, k))
    return g if lv == 2 else g.add(rod((-1.8, 1.0, 0), (1.8, 1.0, 0), .017, GALV, 3, caps=False))


def banner_wall(lv):
    """Banner on a frame, 6 x 2.4 m: one colour per stand, white panels and a dark foot."""
    wave = lambda x, y: .04 * math.sin(x * 1.7) * math.sin(y * 1.4) if lv == 0 else 0
    g = twin_sided(skin([[(x, y, wave(x, y)) for y in np.linspace(.12, 2.5, pick(lv, 3, 2, 2))] for x in np.linspace(3, -3, pick(lv, 9, 3, 2))], CLOTH, (0, 1, 9)))
    if lv < 2:
        for x, w, y, h, c in ((-2.1, 1.3, 1.3, .55, '#f4f4f0'), (0, 1.5, 1.3, .55, '#f4f4f0'), (2.1, 1.3, 1.3, .55, '#f4f4f0'), (0, 5.8, .35, .22, '#15171a')):
            g.add(tone(quad((x + w / 2, y, -.05), (x - w / 2, y, -.05), (x - w / 2, y + h, -.05), (x + w / 2, y + h, -.05), PLAIN), c))
        for x in (-2.95, 0, 2.95):
            g.add(rod((x, 0, .07), (x, 2.55, .07), .022, GALV, 4, caps=False)), g.add(rod((x, .05, .95), (x, 1.9, .07), .018, GALV, 3, caps=False))
    return g


def flag_teardrop(lv):
    """Feather flag, 4.4 m. The cloth sways: UV0.x is the distance from the mast."""
    n, m = pick(lv, 9, 5, 3), pick(lv, 4, 3, 2)
    y = np.linspace(0, 1, n)
    bend = np.maximum(0, y - .55) / .45
    mast = np.stack([.62 * bend ** 2, .55 + 3.85 * y - .18 * bend ** 4, 0 * y], 1)
    width = np.interp(y, (0, .12, .5, .85, 1), (.55, .80, .86, .55, .04))
    G = [[p + (w * t, -.22 * w * t, 0) for t in np.linspace(0, 1, m)] for p, w in zip(mast, width)]
    uv = [[(w * t, p[1]) for t in np.linspace(0, 1, m)] for p, w in zip(mast, width)]
    g = twin_sided(patch(np.array(G), FLAG, uv=np.array(uv)))
    pole = np.concatenate([[(0, .05, 0)], mast])
    return g.add(tone(tube(pole, np.linspace(.022, .010, len(pole)), PLAIN, pick(lv, 5, 3, 3), up=(0, 0, 1)), '#d9dbdc')).add(tone(block(.5, .05, .5, PLAIN, 0), '#2a2c2f'))


def flag_pole(lv):
    """Aluminium pole of 9 m with a flag of 1.5 x 2.4 m."""
    g = lathe([(.085, 0), (.075, 2), (.04, 9), (0, 9.02)], ALU, pick(lv, 8, 5, 3)).moved(rot('x', -90))
    T, V = np.linspace(0, 1, pick(lv, 9, 5, 2)), np.linspace(0, 1, pick(lv, 3, 2, 2))
    G = [[(.05 + 2.4 * t, 8.85 - 1.5 * (1 - v) - .10 * t * t, .07 * math.sin(t * 7) * t) for v in V] for t in T]
    g.add(twin_sided(patch(np.array(G), FLAG, uv=np.array([[(2.4 * t, 1.5 * v) for v in V] for t in T]))))
    return g if lv == 2 else g.add(tone(lathe([(0, -.08), (.06, -.05), (.08, 0), (.05, .06), (0, .08)], PLAIN, pick(lv, 7, 5)), '#d8a93a'), move(0, 9.08, 0) @ rot('x', -90))


# ---- water side ----------------------------------------------------------------------------------

def pit_dock(lv):
    """Floating pit dock, 6.1 x 2.4 m, deck .50 m above the water, with fenders along the front and cleats."""
    g, L, W = Geo(), 6.1, 2.44
    g.add(block(L, .06, W, DECK, 0), move(0, .44, 0))
    for s in (-1, 1):
        g.add(bar((-L / 2, .32, s * (W / 2 + .01)), (L / 2, .32, s * (W / 2 + .01)), .06, .24, TIMBER)), g.add(bar((s * (L / 2 + .01), .32, -W / 2), (s * (L / 2 + .01), .32, W / 2), .06, .24, TIMBER))
        g.add(tone(block(L * .92, .62, .85, PLAIN, .05 if lv == 0 else 0), '#2b3033'), move(0, -.35, s * .72))
    if lv < 2:
        for x in (-2.5, -.85, .85, 2.5):
            g.add(tone(lathe([(0, -.42), (.07, -.40), (.115, -.30), (.115, .30), (.07, .40), (0, .42)], PLAIN, pick(lv, 8, 5)), '#e8e6de'), move(x, .18, -W / 2 - .15) @ rot('x', -90))
        for x in (-2.6, 0, 2.6):
            for s in (-1, 1):
                g.add(tone(bar((x - .13, .57, s * 1.08), (x + .13, .57, s * 1.08), .035, .03, PLAIN), '#c5c8ca')), g.add(tone(block(.09, .07, .05, PLAIN, 0), '#c5c8ca'), move(x, .50, s * 1.08))
    return g


def barge_committee(lv):
    """Small committee barge: 9 x 4.5 m deck on two pontoons with a canopy, rail and mast."""
    g, L, W, b = Geo(), 9.0, 4.5, .02 if lv == 0 else 0
    g.add(block(W, .14, L, mat('metal_deck', '#9fa4a6', .55, 1), b), move(0, .62, 0))
    for s in (-1, 1):
        g.add(lathe([(0, -4.7), (.16, -4.55), (.38, -4.0), (.40, 4.3), (.32, 4.5), (0, 4.52)], ALU, pick(lv, 10, 6, 5)), move(s * 1.65, .22, 0))
    c, z = W / 2 - .1, L / 2 - .1
    g.add(rail([(-c, .76, z), (-c, .76, 0), (-c, .76, -z), (c, .76, -z), (c, .76, 0), (c, .76, z), (-c, .76, z)], lv, 1.0, ALU))
    g.add(twin_sided(roof_peak(3.8, 4.6, 2.95, 3.35, max(lv, 1), .05, .2, CLOTH, 0, .4, .8)))
    for sx in (-1, 1):
        for sz in (-1.85, 2.65):
            g.add(rod((sx * 1.85, .76, sz), (sx * 1.85, 2.96, sz), .024, ALU, pick(lv, 4, 3), caps=False))
    g.add(rod((0, .7, 3.9), (0, 6.2, 3.9), .04, ALU, pick(lv, 5, 3)))
    if lv < 2:
        g.add(cloth_wall(-c, c, .80, 1.70, -z))
        for s in (-1, 1):
            g.add(twin_sided(quad((s * c, .80, -z), (s * c, .80, 0), (s * c, 1.70, 0), (s * c, 1.70, -z), CLOTH)))
        g.add(tone(block(1.0, .85, .6, PLAIN, b), '#e4e5e2'), move(-.9, .76, -1.6)), g.add(tone(block(1.5, .75, .7, PLAIN, b), '#d9d3c2'), move(.9, .76, 2.6)), g.add(bar((-.7, 5.2, 3.9), (.7, 5.2, 3.9), .04, .04, ALU))
        g.add(tone(block(.42, 1.30, .45, PLAIN, .08 if lv == 0 else 0), '#17191b'), move(0, .05, 4.75))
    return g

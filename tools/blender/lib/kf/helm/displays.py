"""Chart plotters, engine displays, race loggers and small electronics.

    garmin(node, at, model='8622', page='garmin_engine', cover=False)     '8622' MTI, '8612' '7612' Cigarette, '7' Sea Ray
    vesselview(node, at, model='903', page=None, cover=False)             '903' MTI, '4' Cigarette
    livorsi_indicator(node, at)                                           drives and tabs in a chrome frame
    raymarine(node, at, inches=12)    p70(node, at)    volvo_evc(node, at)    keypad_remote()        the Windy
    seadoo_screen(node, at)                                               10.25 inch touch display
    logger(node, at, model, page, bracket)                                'mxs' 'mxp' 'c127', short: aim_mxs aim_mxp motec
    garmin_mono(node, at)    simrad(node, at)

Every unit stands on the panel (w = 0) with its middle on `at`, u right, v up, w out to the driver. The housing goes into
`node`. The live picture is a child node screen_<page>: one quad, material `screen`, uv 0..1 over the visible picture
with v upwards, extras page, px (pixels, width and height) and size (metres). It lies flush in the front glass, which
runs on around it as a black border, so that a reflection crosses the edge of the picture without a step. Its
proportions are those of the page the game draws (PAGES), the rest of the opening stays black.
A unit with its sun cover on has no screen node: the functions return the screen node or None.
Outlines and places were traced from photos (rectified) and from the makers' drawings, in mm.
"""
import math

import numpy as np

from . import mats
from .geo import Geo, Surf, chunk, fill, grid_faces, lathe, loop, move, near, outline, rect, rot, segs, sheet, sweep, unit
from .switches import knob, mercury_mark, nut, printed

MM = .001

mats.use('alloy_brushed_black', '#46474c', .36, 1.)          # painted trim of the plotters: dark, but a metal highlight
mats.use('plastic_gloss_violet', '#421478', .05, 1.)         # coated glass: what it mirrors turns violet, black stays black
mats.use('plastic_satin_graphite', '#303134', .42)
mats.use('plastic_cover_grey', '#cfd1d3', .55)
mats.use('plastic_satin_charcoal', '#26282b', .46)
mats.use('plastic_satin_silver', '#94948e', .42)
mats.use('rubber_key', '#1b1c1f', .62)
mats.use('rubber_key_red', '#a3202a', .55)
mats.use('rubber_key_amber', '#d79a1c', .55)
mats.use('light_white_dim', '#3d4045', .25)                  # LEDs that are off: the engine lights them by their colour word
mats.use('light_green_dim', '#17301f', .25)
mats.use('light_amber_dim', '#3a2a12', .25)
mats.use('light_red_dim', '#35151a', .25)

# Pixels of the pages that src/hifi/screens draws. They fix the proportions of the picture.
PAGES = {
    'garmin_engine': (1920, 1080), 'garmin_nav': (1280, 720), 'vesselview': (1024, 600), 'vesselview4': (480, 360),
    'raymarine': (1024, 640), 'raymarine_chart': (1024, 640), 'raymarine_sonar': (1024, 640), 'evc': (320, 136), 'p70': (480, 360), 'seadoo': (1024, 384),
    'aim_f1': (800, 480), 'aim_h1': (800, 480), 'simrad': (1024, 640), 'gpsmap_mono': (320, 360), 'livorsi_trim': (256, 372),
}


# ---- building blocks -------------------------------------------------------------------------------------------

def _inset(shape, d):
    """The outline moved inwards by d (outwards when negative). Sharp corners stay sharp: they are mitred."""
    p, n = loop(shape)
    m = n.copy()
    for i in range(len(p)):
        for j in (i - 1, (i + 1) % len(p)):
            if math.dist(p[i], p[j]) < 1e-9:
                m[i] = (n[i] + n[j]) / (1 + n[i] @ n[j])
    return p - m * d, n


def _rim(shape, section, mat, r=0., pseg=3):
    """Moulding round an outline. section: (inset, w[, fillet]) walked from the panel up the outside and then inwards,
    or from the face over the edge of a window and down into it."""
    q, m = outline([(-x, w, *f) for x, w, *f in section], r, pseg, closed=False)
    loops = [_inset(shape, -a)[0] for a, _ in q]
    n = loop(shape)[1]
    c = np.r_[0:len(n), 0]
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(loops[0][c], axis=0), axis=1))]
    t = np.r_[0, np.cumsum(np.linalg.norm(np.diff(q, axis=0), axis=1))]
    P = np.stack([np.c_[p, np.full(len(p), w)][c] for p, (_, w) in zip(loops, q)])
    N = np.stack([np.c_[n * a, np.full(len(n), b)][c] for a, b in m])
    return chunk(mat, P, N, np.stack([np.stack([s, 0 * s + x], 1) for x in t]), grid_faces(len(q), len(c)))


def _area(shape, w, mat, holes=(), shade=1.):
    """Flat face between outlines. shade < 1: the floor of a gap that no light reaches."""
    V, F = fill([loop(o)[0] for o in (shape, *holes)])
    C = None if shade == 1 else np.tile((shade ** .5,) * 3 + (shade,), (len(V), 1))
    return chunk(mat, np.c_[V, np.full(len(V), w)], np.tile((0, 0, 1.), (len(V), 1)), V, F, C=C)


def _hill(shape, top, mat, edge=.0012, step=None, bseg=3):
    """Body with walls square to the panel along `shape` whose front is the surface w = top(u, v). `edge` rounds the
    corner between them. step: inner points for a curved front."""
    def skin(q, e=2e-4):
        u, v = q[:, 0], q[:, 1]
        a, b = (top(u + e, v) - top(u - e, v)) / (2 * e), (top(u, v + e) - top(u, v - e)) / (2 * e)
        return np.stack([u, v, top(u, v)], 1), unit(np.stack([-a, -b, np.ones(len(u))], 1))
    p, n = loop(shape)
    if step:
        k = [max(1, math.ceil(math.dist(a, b) / step)) for a, b in zip(p, np.roll(p, -1, 0))]
        t = [(i, j / m) for i, m in enumerate(k) for j in range(m)]
        p, n = (np.array([x[i] * (1 - f) + x[(i + 1) % len(x)] * f for i, f in t]) for x in (p, n))
        n = unit(n)
    out, c = np.c_[n, np.zeros(len(n))], np.r_[0:len(p), 0]
    P, N = [np.c_[p, np.zeros(len(p))]], [out]
    for t in np.radians(np.linspace(0, 90, segs(bseg, 1) + 1)):
        Q, W = skin(p - n * edge * (1 - math.cos(t)))
        P.append(Q - (0, 0, edge * (1 - math.sin(t))))
        N.append(unit(out * math.cos(t) + W * math.sin(t)))
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p[c], axis=0), axis=1))]
    uv = np.stack([np.stack([s, q[c, 2]], 1) for q in P])
    V, F = fill([p - n * edge], step)
    front, normal = skin(V)
    return chunk(mat, np.stack(P)[:, c], np.stack(N)[:, c], uv, grid_faces(len(P), len(c))).add(chunk(mat, front, normal, V, F))


def _glass(shape, pic, w, mat='plastic_gloss_black', edge=.0006):
    """Front glass with its face at w and an opening for the picture (width, height, u, v). The edge of the opening is
    not rounded: on the real thing the glass covers the picture too."""
    g = _rim(shape, [(0, w - .002), (0, w, edge), (edge * 1.01, w)], mat, pseg=2)
    return g.add(_area(_inset(shape, edge * 1.01), w, mat, [rect(pic[0], pic[1], 0, 1, *pic[2:])]))


def _pane_case(shape, deep, pic, case='plastic_satin_black', lip=.0015, soft=.0014, back=0., glass='plastic_gloss_black'):
    """Glass front in a plastic case: soft rim, hair line gap, pane. back: how far the rear is drawn in."""
    wall = [(0, 0)] if not back else [(back, 0), (back * .25, deep * .45, back * .4), (0, deep * .62, .001)]
    g = _rim(shape, [*wall, (0, deep + .0002, soft), (lip, deep + .0002, .0003), (lip, deep - .0012)], case)
    g.add(_area(_inset(shape, lip), deep - .0011, case, [_inset(shape, lip + .0012)], .1))
    return g.add(_glass(_inset(shape, lip + .0004), pic, deep, glass))


def _slab(shape, deep, mat, lip=.002, face=None, holes=()):
    """Body with a flat front and hard edges, for the far set."""
    return _rim(shape, [(0, 0), (0, deep), (lip, deep)], mat).add(_area(_inset(shape, lip), deep, face or mat, holes))


def _plain(node, at, shape, deep, page, pic, case='plastic_satin_black', glass='plastic_gloss_black', lip=.002):
    """The far version of every unit: a slab with a black border round the picture."""
    node.add(_slab(shape, deep, case, lip, glass, [rect(pic[0], pic[1], 0, 1, *pic[2:])]), at)
    return _picture(node, at, page, pic, deep)


def _fit(page, w, h, u=0., v=0.):
    """Largest picture with the proportions of its page in an opening of w x h mm about (u, v). In metres."""
    a, b = PAGES[page]
    k = min(w / a, h / b) * MM
    return a * k, b * k, u * MM, v * MM


def _picture(node, at, page, pic, w):
    """The live picture as a child of node, facing along w."""
    q = node.child(f'screen_{page}', at @ move(pic[2], pic[3], w), page=page, px=list(PAGES[page]), size=[round(x, 5) for x in pic[:2]])
    uv = np.array([(0., 0), (1, 0), (1, 1), (0, 1)])
    q.add(chunk('screen', np.c_[(uv - .5) * pic[:2], np.zeros(4)], np.tile((0, 0, 1.), (4, 1)), uv, [(0, 1, 2), (0, 2, 3)]))
    return q


def _print(name, w, h, paint, u=0., v=0., z=0., ppm=None):
    """Small print on a face: size and middle in mm, z in metres."""
    return printed(f'disp_{name}', w * MM, h * MM, paint, ppm=ppm).moved(move(u * MM, v * MM, z))


def _cap(shape, h, mat, w, bevel=.0004, u=0., v=0.):
    """Flat key or lid standing h above w, its middle at (u, v) mm."""
    return sheet(shape, mat, h, bevel, 1).moved(move(u * MM, v * MM, w + h))


# ---- marks -----------------------------------------------------------------------------------------------------

def garmin_word(c, x, y, h, ink):
    """Word mark of the plotters in our own wide letters, h = capital height in mm, about the middle (x, y)."""
    s, T = .22, np.array

    def bow(cx, cy, rx, ry, a0, a1, n=30):
        t = np.radians(np.linspace(a0, a1, n))
        return np.stack([cx + rx * np.cos(t), cy + ry * np.sin(t)], 1)
    G = [np.concatenate([bow(.575, .5, .575, .5, 38, 322), bow(.575, .5, .575 - s, .5 - s, 322, 38)]), T([(.62, .54), (1.15, .54), (1.15, .09), (.93, .09), (.93, .34), (.62, .34)])]
    A = [T([(0, 0), (.235, 0), (.33, .20), (.76, .20), (.855, 0), (1.09, 0), (.655, 1), (.435, 1)]), T([(.415, .38), (.545, .70), (.675, .38)])]       # the counter runs the other way round
    bowl = np.concatenate([[(.1, 1)], bow(.66, .675, .325, .325, 90, -90, 14), [(.1, .35), (.1, .35 + s * .9)], bow(.66, .675, .325 - s, .325 - s, -90, 90, 14), [(.1, 1 - s)]])
    R = [T([(0, 0), (0, 1), (s, 1), (s, 0)]), bowl, T([(.48, .40), (.74, .40), (1.01, 0), (.74, 0)])]
    M = [T([(0, 0), (0, 1), (.25, 1), (.595, .38), (.94, 1), (1.19, 1), (1.19, 0), (.97, 0), (.97, .62), (.64, .04), (.55, .04), (.22, .62), (.22, 0)])]
    N = [T([(0, 0), (0, 1), (.23, 1), (.87, .36), (.87, 1), (1.09, 1), (1.09, 0), (.86, 0), (.22, .64), (.22, 0)])]
    word, at = [], 0.
    for letter, gap in ((G, .11), (A, .13), (R, .24), (M, .30), ([T([(0, 0), (0, 1), (s, 1), (s, 0)])], .30), (N, 0)):
        moved = [p + (at, 0) for p in letter]
        word += [moved] if letter is A else [[p] for p in moved]                 # the A has a counter, others overlap
        at += max(p[:, 0].max() for p in letter) + gap
    for loops in word:
        c.shape([(p - (at / 2, .5)) * h + (x, y) for p in loops], ink)


GARMIN_WORD = 6.85          # its width in capital heights


def power_mark(c, x, y, r, ink, line=.8):
    """Ring with a gap on top and a stroke in it."""
    c.band(x, y, r - line, r, 36, 324, ink)
    c.rect(x, y + r * .72, line, r * .95, ink, line / 2)


def aim_mark(c, x, y, w, ink):
    """Leaning oval with three italic letters, for the loggers."""
    t = np.linspace(0, 2 * math.pi, 64, endpoint=False)
    e = np.stack([np.cos(t), np.sin(t)], 1)
    lean = np.array([[1., .13], [.25, 1.]])
    c.shape([(e * (w * .48, w * .19)) @ lean + (x, y), ((e * (w * .445, w * .162)) @ lean + (x, y))[::-1]], ink)
    c.text('AiM', x, y, w * .185, ink, 'bold', skew=.30, sx=1.25, track=-.06)


# ---- Garmin ----------------------------------------------------------------------------------------------------

# mm. size: housing. glass: height of the front glass. open: opening for the picture, width, height, its middle from the
# middle of the housing. word: width of the maker's name, its height above the lower edge. power: place and radius
GARMIN = {
    '8622': dict(size=(528, 351), glass=326, open=(478, 269, 0, 2.4), deep=18, r=7, word=(45.5, 27.5), power=(236, -149, 3.5)),
    '8612': dict(size=(303, 216), glass=195, open=(257, 145, -7.3, .5), deep=15, r=6, word=(30, 20.5), power=(131, 71, 2.7), door=(21, 53)),
    '7612': dict(size=(332, 227), glass=205, open=(261, 163, -10.2, .6), deep=15, r=6, word=(31.4, 21.6), power=(142.5, 77, 2.9), door=(22, 57)),
    '7': dict(size=(223, 132), open=(154.2, 86.7, 0, 4), deep=13, word=(30, 13), power=(84, -53, 2.6), taper=7),
}
INK = '#e4e6e8'


def garmin(node, at, model='8622', page='garmin_engine', cover=False):
    """Glass helm plotter: a sheet of dark glass between two sloping metal trims. model: '8622' 22 inch (MTI),
    '8612' 12 inch, '7612' the 12 inch unit in the photos of the 2016 Cigarette, '7' 7 inch (Sea Ray).
    cover: with the grey sun cover on. Returns the screen node, None under a cover."""
    s = GARMIN[model]
    (w, h), deep, taper = s['size'], s['deep'] * MM, s.get('taper', 0)
    if cover:
        node.add(garmin_cover(w + 3, h + 3, taper), at)
        return None
    pic = _fit(page, *s['open'])
    if taper and not near():
        return _plain(node, at, _cut_corners(w, h, taper), deep, page, pic)
    g = _pane_case(_cut_corners(w, h, taper), deep, pic, lip=.0026, soft=.0016) if taper else _trimmed(s, pic)
    middle, gh = s['open'][2], s.get('glass')
    size, high = s['word']
    x, y, r = s['power']
    g.add(_print(f'garmin_word_{size:g}', size + 2, size / GARMIN_WORD + 2, lambda c: garmin_word(c, 0, 0, size / GARMIN_WORD, INK), middle, high - h / 2, deep, ppm=9))
    g.add(_print(f'power_{r}', r * 2 + 1.5, r * 2 + 1.5, lambda c: power_mark(c, 0, -.1, r, INK, r * .23), x, y, deep, ppm=9))
    if 'door' in s and near():                                 # the units with card slots
        g.add(_print('gpsmap_xsv', 39, 4.5, lambda c: c.text('GPSMAP XSV', 0, 0, 2.9, INK, 'bold', sx=1.35, fit=38), middle - s['open'][0] / 2 + 19.5, h / 2 - 21, deep, ppm=9))
        g.add(_card_door(*s['door'], deep).moved(move((w / 2 - 2.6 - s['door'][0] / 2) * MM, (1.8 + s['door'][1] / 2 - gh / 2) * MM)))
    node.add(g, at)
    return _picture(node, at, page, pic, deep)


def _trimmed(s, pic):
    """Case of the large plotters: glass between two metal trims."""
    a, b, deep, corner = (x * MM for x in (s['size'][0] / 2, s['size'][1] / 2, s['deep'], s['r']))
    v0 = s['glass'] / 2 * MM + .00055
    pane = rect(2 * a - .0032, s['glass'] * MM, .0005, 1)
    g = _rim(rect(2 * a, 2 * v0, 0, 1), [(0, 0), (0, deep - .0004, .0008), (.0010, deep - .0004), (.0010, deep - .0012)], 'plastic_satin_black')
    if near():
        g.add(_area(rect(2 * a - .002, 2 * v0, 0, 1), deep - .0012, 'plastic_satin_black', [_inset(pane, .001)], .1))
    for side in (1, -1):                                       # round outer corners, falling to the panel
        q = outline([(-a * side, v0 * side), (a * side, v0 * side), (a * side, b * side, corner), (-a * side, b * side, corner)][::-side], 0., 4)
        g.add(_hill(q, lambda u, v, k=side: deep * (.99 - .47 * (v * k - v0) / (b - v0)), 'alloy_brushed_black', .0009))
    return g.add(_glass(pane, pic, deep))


def _cut_corners(w, h, taper, notch=False):
    """Outline of the 7 inch unit and of its cover, mm: narrower below, flat cut corners. notch: scoops for the thumbs."""
    a, b, c = w / 2, h / 2, 9
    side = lambda v: a - taper * (b - v) / (2 * b)
    scoop = [(side(-28.5), -28.5, 4), (side(-21) - 4.6, -21, 10), (side(2) - 4.6, 2, 10), (side(9.5), 9.5, 4)] if notch else []
    half = [(a - taper - 2 * c, -b), (side(c - b), c - b), *scoop, (a, b - c), (a - 2.2 * c, b)]
    return outline([tuple(x * MM for x in q) for q in half + [(-u, *q) for u, *q in half[::-1]]], 5 * MM, 4)


def _card_door(w, h, z):
    """Glossy lid over the card slots with its shadow gap and a finger edge on top."""
    lid = rect(w * MM, h * MM, 1.2 * MM, 2)
    g = _cap(lid, .0009, 'plastic_gloss_black', z, .0005)
    g.add(_area(_inset(lid, -.0006), z + .00005, 'plastic_gloss_black', [_inset(lid, .0002)], .12))
    return g.add(_cap(rect((w - 3) * MM, .9 * MM, .3 * MM, 1), .0004, 'plastic_satin_graphite', z + .0009, .0002, 0, h / 2 - 1.1))


# Crest lines of the waves in the big cover, in halves of its width and height, from their left to their right end
WAVES = [((-.9, -.77), (0, -.74), (.9, -.76)), ((-.9, -.50), (-.1, -.48), (.5, -.34), (.97, -.15)), ((-.9, .32), (-.15, .72), (.45, .82), (.97, .86)), ((-.97, .58), (-.25, .92), (.15, .95))]


def garmin_cover(w, h, taper=0.):
    """Grey sun cover of w x h mm with the word and a triangle in blue-grey. taper 0: rectangular with four long waves
    that rise and fade (12 and 22 inch). Else how much narrower the lower edge is on each side: the 7 inch cover with
    cut corners and a notch for the thumbs."""
    a, b, d = w / 2 * MM, h / 2 * MM, .0170
    size = (.50 if not taper else .62) * w
    if not taper:
        g, top = _wave_cover(a, b, d)
    else:
        shape = _cut_corners(w, h, taper, True)
        top = lambda u, v: d - .0016 * ((u / a) ** 4 + (v / b) ** 4)
        g = _hill(shape, top, 'plastic_cover_grey', .003, .022, 4) if near() else _slab(shape, d, 'plastic_cover_grey')

    k = size / GARMIN_WORD                                      # height of the letters, the unit of the drawing

    def ink(c):
        garmin_word(c, 0, -.48 * k, k, '#56616f')
        c.shape([outline([(2.47 * k, .24 * k, .09 * k), (3.29 * k, .24 * k, .09 * k), (2.88 * k, .97 * k, .09 * k)], 0.)[0]], '#2f97e0')
    skin = Surf(lambda u, v: np.stack([u, v, top(u, v)], 1))
    return g.add(printed(f'disp_garmin_cover_{w:g}', size * 1.02 * MM, 2.2 * k * MM, ink, surf=(skin, 0, h * .04 * MM), lift=.0006, ppm=max(3.2, 900 / size)))


def _wave_cover(a, b, d, edge=.0036, high=.0019):
    """Shell of the big cover and its height function. The rows of the mesh follow the crests, so that these stay sharp."""
    shape = rect(2 * a, 2 * b, .006, 4)
    crests = [(np.polyfit(*zip(*q), 2), q[0][0], q[-1][0]) for q in WAVES]
    level = lambda q, x: np.polyval(q[0], np.clip(x, q[1], q[2]))

    def rise(x, y):
        h = 0.
        for q in crests:
            t = np.clip((2 * x - q[1] - q[2]) / (q[2] - q[1]), -1, 1)
            e = y - level(q, x)
            h = h + (1 - t * t) ** 1.5 * np.exp(-np.where(e > 0, e / .16, -e / .07))
        return high * h * (1 - x ** 8) * (1 - y ** 8)
    top = lambda u, v: d + rise(np.clip(u / a, -1, 1), np.clip(v / b, -1, 1))
    if not near():
        return _slab(shape, d, 'plastic_cover_grey'), top
    x = np.linspace(-1, 1, 23)
    rows = [np.full(len(x), -1.), *[level(q, x) for q in crests], np.full(len(x), 1.)]
    y = [rows[0]]
    for i, (lo, hi) in enumerate(zip(rows, rows[1:])):         # a few rows close to every crest, both of its sides apart
        k = np.minimum(1, (hi - lo) / .62)
        y += [lo + k * q for q in (.003, .05, .13, .29)] if i else []
        y += [hi - k * q for q in (.29, .13, .05, .003)] if i < len(crests) else [hi]
    X, Y = np.broadcast_to(x, (len(y), len(x))), np.array(y)
    e = 5e-4
    gu = (rise(X + e, Y) - rise(X - e, Y)) / (2 * e * a)
    gv = (rise(X, Y + e) - rise(X, Y - e)) / (2 * e * b)
    P = np.stack([X * (a - edge), Y * (b - edge), d + rise(X, Y)], -1)
    corner = (np.abs(X) == 1) & (np.abs(Y) == 1)               # these four points sit on the round corner
    P[corner] -= np.sign(P[corner]) * (.0007, .0007, 0)
    g = _rim(shape, [(0, 0), (0, d, .0034), (edge, d), (edge + .004, d - .0003)], 'plastic_cover_grey', pseg=4)
    return g.add(chunk('plastic_cover_grey', P, unit(np.stack([-gu, -gv, 0 * gu + 1], -1)), P[..., :2], grid_faces(len(y), len(x)))), top


# ---- Mercury ---------------------------------------------------------------------------------------------------

def _groove(P, U, width, mat):
    """V groove along points P on a surface with normals U: two flanks that catch the light from opposite sides."""
    r = np.cross(unit(np.gradient(P, axis=0)), U)
    g = Geo()
    for k in (-1, 1):
        n = unit(U - r * k * .8)
        C = np.repeat([(1, 1, 1, .8), (.35, .35, .35, .25)], len(P), 0)
        g.add(chunk(mat, np.concatenate([P + r * k * width / 2, P]) + np.tile(U, (2, 1)) * .00006, np.tile(n, (2, 1)), np.zeros((2 * len(P), 2)), grid_faces(2, len(P)), C=C))
    return g


def vesselview(node, at, model='903', page=None, cover=False):
    """Engine maker's display. model '903': 9 inch coated glass in a thin graphite frame with two cut marks near every
    corner (MTI). '4': small display with five keys (Cigarette). cover: with the grey rubber cover on."""
    w, h = {'903': (236, 162), '4': (89, 100)}[model]
    if cover:
        node.add(_mercury_cover(w + 4, h + 4), at)
        return None
    return (_vesselview9 if model == '903' else _vesselview4)(node, at, w, h, page or {'903': 'vesselview', '4': 'vesselview4'}[model])


def _vesselview9(node, at, w, h, page):
    """9 inch unit: coated pane, two long bars that round off to the panel, two flat short ones."""
    deep, bar, side, gap = 12 * MM, 7.5 * MM, 3.4 * MM, .4 * MM
    a, b = w / 2 * MM, h / 2 * MM
    pic = _fit(page, 192, 112)
    if not near():
        return _plain(node, at, rect(2 * a, 2 * b, .001, 1), deep, page, pic, 'plastic_satin_graphite', 'plastic_gloss_violet', .0055)
    low = deep - .0042                                         # long bars fall round to the panel, short ones are flat
    t = np.linspace(.1, .97, 5)
    section = outline([(-bar / 2, 0), (bar / 2, 0), (bar / 2, low, .0008), *zip(bar * (t[::-1] - .5), low + (deep + .0004 - low) * np.sqrt(1 - t[::-1] ** 2)), (-bar / 2, deep + .0004, .0006)], 0., 2)
    ends = np.array([-a, -a + .0004, -a + .0014, a - .0014, a - .0004, a])
    shrink = np.repeat([[.90, .97], [.97, .99], [1, 1], [1, 1], [.97, .99], [.90, .97]], 1, 0)
    g = Geo()
    for s in (1, -1):
        v = s * (b - bar / 2)
        g.add(sweep(section, np.stack([-s * ends, 0 * ends + v, 0 * ends], 1), 'plastic_satin_graphite', up=(0, 0, 1), size=shrink))
        g.add(_cap(rect(side, 2 * (b - bar) - .0004, .0004, 1), deep, 'plastic_satin_graphite', 0, .0009, s * (w / 2 - side / 2 / MM)))
        f = np.linspace(.10, .90, 4)
        slope = .92 * (deep + .0004 - low) * f / np.sqrt(1 - (f * .97) ** 2) / bar
        for q in (-1, 1):
            for i in range(2):
                u = q * (a - (17.5 + 2.1 * i) * MM - f * bar * .95)
                P = np.stack([u, s * (b - bar + f * bar), low + (deep + .0004 - low) * np.sqrt(1 - (f * .97) ** 2)], 1)
                g.add(_groove(P, unit(np.stack([0 * f, s * slope, 0 * f + 1], 1)), .9 * MM, 'plastic_satin_graphite'))
    pane = rect(2 * (a - side - gap), 2 * (b - bar - gap), .8 * MM, 2)
    g.add(_area(rect(2 * (a - side + .001), 2 * (b - bar + .001), 0, 1), deep - .0012, 'plastic_satin_black', [_inset(pane, .001)], .1))
    g.add(_glass(pane, pic, deep, 'plastic_gloss_violet'))
    g.add(_print('mercury_9', 11.5, 11.5, lambda c: mercury_mark(c, 0, 0, 5., '#c9cfe4', .7), .9, -66.2, deep, ppm=9))
    g.add(_print('mercury_power', 6, 6, lambda c: power_mark(c, 0, -.1, 2.2, '#b9c2e6', .55), -94, -63.5, deep, ppm=9))
    node.add(g, at)
    return _picture(node, at, page, pic, deep)


def _vesselview4(node, at, w, h, page):
    """Small unit: pane above, strip with five round keys below, both let into a graphite case."""
    deep = 13 * MM
    case = rect(w * MM, h * MM, 3 * MM)
    pic = _fit(page, 63, 50, 0, 3.6)
    if not near():
        return _plain(node, at, case, deep, page, pic, 'plastic_satin_graphite')
    g = _rim(case, [(0, 0), (0, deep, .0016), (.0024, deep, .0005), (.0028, deep - .0010)], 'plastic_satin_graphite')
    g.add(_area(_inset(case, .0024), deep - .0014, 'plastic_satin_black', [rect(.074, .060, 0, 1, 0, .010)], .1))
    g.add(_glass(rect(.0834, .0725, .001, 2, 0, .0110), pic, deep - .0008))
    g.add(_cap(rect(.0834, .0205, .001, 2), .002, 'plastic_satin_charcoal', deep - .003, .0004, 0, -36.8))
    g.add(_print('mercury_4', 9.5, 9.5, lambda c: mercury_mark(c, 0, 0, 4.2, '#d7dce2', .6), 0, 38.6, deep - .0008, ppm=9))
    x = [(i - 2) * 16.6 for i in range(5)]
    for u in x:
        g.add(lathe([(.0052, 0), (.0052, .0011, .0004), (.0045, .0011), (.0044, .0004)], 'alloy_satin', 16, pseg=1), move(u * MM, -.0368, deep - .001))
        g.add(lathe([(.0044, .0003), (.0044, .0017, .0005), (0, .0020)], 'plastic_satin_black', 16, pseg=1), move(u * MM, -.0368, deep - .001))

    def icons(c):
        ink = '#dfe4ea'
        for i in (-1, 1):
            for j in (-1, 1):
                c.rect(x[0] + i * 1.2, j * 1.2, 1.7, 1.7, ink, .3)
        for k, s in ((1, -1), (3, 1)):
            c.shape([np.array([(-2, -1.2 * s), (2, -1.2 * s), (0, 1.5 * s)]) + (x[k], 0)], ink)
        c.rect(x[2], 0, 4.4, 1.5, ink, .4)
        c.line([(x[4] - 1.8, -1.6), (x[4] - 1.8, 1.1), (x[4] + .6, 1.1)], .7, ink)
        c.shape([np.array([(.5, -.3), (2.2, 1.1), (.5, 2.5)]) + (x[4], 0)], ink)
    g.add(_print('vesselview_keys', 74, 6, icons, 0, -36.8, deep + .0010))
    node.add(g, at)
    return _picture(node, at, page, pic, deep - .0008)


def _mercury_cover(w, h):
    """Plain grey rubber cover with the maker's name in the upper third."""
    a, b, d = w / 2 * MM, h / 2 * MM, .018
    shape = rect(2 * a, 2 * b, .005)
    if not near():
        return _slab(shape, d, 'plastic_cover_grey')
    g = _hill(shape, lambda u, v: d - .0012 * ((u / a) ** 4 + (v / b) ** 4), 'plastic_cover_grey', .003, .020, 4)
    wide = min(w * .66, 90)
    return g.add(_print(f'mercury_cover_{w:g}', wide, wide * .17, lambda c: c.text('MERCURY', 0, 0, c.h * .72, '#3b4149', 'bold', skew=.22, sx=1.2, fit=c.w * .93), 0, h * .23, d + .0002))


# ---- Livorsi ---------------------------------------------------------------------------------------------------

def livorsi_indicator(node, at, page='livorsi_trim'):
    """LED indicator for drives and tabs (Cigarette): cast chrome frame with sloping sides and a round-cornered window.
    LEDs, scales and lettering are the live picture."""
    frame, window = rect(.0937, .1095, 0, 1), rect(.062, .090, .006, 5)
    pic = _fit(page, 62.6, 91)
    if not near():
        return _plain(node, at, frame, .0088, page, pic, 'chrome', 'chrome', .004)
    g = _rim(frame, [(0, 0), (0, .0042, .0007), (.0040, .0088, .0011), (.0052, .0088)], 'chrome')
    g.add(_area(_inset(frame, .0052), .0088, 'chrome', [_inset(window, -.0009)]))
    g.add(_rim(window, [(-.0009, .0088), (0, .0088, .0009), (.0003, .0070)], 'chrome'))
    node.add(g, at)
    return _picture(node, at, page, pic, .0071)


# ---- Raymarine and Volvo: the Windy ----------------------------------------------------------------------------

RAYMARINE = {12: dict(size=(312, 237), open=(261, 163.2, 0, 2.8), word=50, page='raymarine_chart'), 9: dict(size=(247, 188), open=(196, 122.5, 0, 2.6), word=40, page='raymarine_sonar')}


def raymarine(node, at, inches=12, page=None):
    """Glass bridge display: a black slab without any button, the maker's name on top. 12 shows the chart, 9 the sonar."""
    s = RAYMARINE[inches]
    (w, h), deep, page = s['size'], .0095, page or s['page']
    pic, shape = _fit(page, *s['open']), rect(w * MM, h * MM, .0035, 3)
    if not near():
        return _plain(node, at, shape, deep, page, pic)
    g = _pane_case(shape, deep, pic, lip=.0019, soft=.0011)
    size = s['word']
    g.add(_print(f'raymarine_{inches}', size + 2, size * .20, lambda c: c.text('Raymarine', 0, 0, size * .118, '#eceef0', 'uib', fit=size), 0, h / 2 - h * .075, deep, ppm=9))

    def swipe(c):
        for i in range(7):
            c.disc(-9 + 2.2 * i, 0, .35, '#6a7076')
        power_mark(c, 8.5, -.1, 1.9, '#8d9399', .45)
    g.add(_print('raymarine_swipe', 24, 6, swipe, w / 2 - 28, -h / 2 + 15, deep))
    node.add(g, at)
    return _picture(node, at, page, pic, deep)


def p70(node, at, page='p70'):
    """Autopilot head: barrel shaped black front on a grey body, colour display, rotary and four keys."""
    half = [(48, -57.5, 12), (54.4, -20), (55, 12), (51, 57.5, 13)]
    shape = outline([tuple(x * MM for x in q) for q in half + [(-q[0], *q[1:]) for q in half[::-1]]], 0., 5)
    top, pic = .0152, _fit(page, 73, 55, 0, 13.0)
    if not near():
        return _plain(node, at, shape, top, page, pic, 'plastic_satin_silver')
    g = _rim(shape, [(.0012, 0), (0, .004, .002), (.0003, .0105, .0022), (.0024, .0125)], 'plastic_satin_silver')
    front = _inset(shape, .0021)
    g.add(_rim(front, [(0, .0118), (0, top, .0022), (.0024, top)], 'plastic_satin_black'))
    window = rect(.0850, .0655, .004, 4, 0, .0135)
    g.add(_area(_inset(front, .0024), top, 'plastic_satin_black', [_inset(window, -.0004)]))
    g.add(_rim(window, [(-.0004, top), (0, top, .0004), (0, top - .0009)], 'plastic_satin_black', pseg=2))
    g.add(_glass(_inset(window, .0002), pic, top - .0004, edge=.0003))
    ink, red = '#dfe3e6', '#e2544f'
    g.add(_print('p70_name', 24, 4.4, lambda c: c.text('Raymarine', 0, 0, 2.5, ink, 'uib', fit=22), 0, 51.2, top, ppm=9))
    for s in (-1, 1):                                          # two keys on each side with a bright line between them
        for k in (-1, 1):
            g.add(_cap(rect(.0270, .0105, .003, 3), .0011, 'rubber_key', top, .0008, s * 35.2, -35.2 + k * 6.3))
        g.add(_cap(rect(.0275, .0013, .0004, 1), .0007, 'alloy_polished', top, .0003, s * 35.4, -35.2))
        upper, lower, tone = ('MODE', 'STANDBY', red) if s < 0 else ('MENU', 'AUTO', ink)
        g.add(_print(f'p70_{upper}', 25, 20, lambda c: c.text(upper, 0, 6.1, 2., ink, 'uib').text(lower, 0, -6.3, 2.2, tone, 'uib'), s * 35.2, -35.2, top + .0011, ppm=9))
    g.add(lathe([(.0165, 0), (.0165, .0012, .0006), (.0146, .0016), (.0144, .0004)], 'plastic_satin_black', 30, pseg=2), move(0, -.0350, top))
    g.add(knob(.028, 'knurled', 'rubber_key', .0135), move(0, -.0350, top + .0004))
    node.add(g, at)
    return _picture(node, at, page, pic, top - .0004)


def volvo_evc(node, at, page='evc'):
    """Small engine display with a green-grey picture and four keys below it. One per engine."""
    half = [(44.2, -37, 6), (45, 0), (44.2, 37, 6)]
    shape = outline([(0, -.0381)] + [tuple(x * MM for x in q) for q in half] + [(0, .0381)] + [tuple(x * MM for x in (-q[0], *q[1:])) for q in half[::-1]], 0., 4)
    inner = rect(.0726, .0560, .0014, 2)
    pic = _fit(page, 60, 25.5, 0, -1.4)
    if not near():
        return _plain(node, at, shape, .0122, page, pic)
    g = _rim(shape, [(0, 0), (.0002, .0105, .0034), (.0040, .0122, .003)], 'plastic_satin_black', pseg=4)
    g.add(_area(_inset(shape, .0040), .0122, 'plastic_satin_black', [_inset(inner, -.0014)]))
    g.add(_rim(inner, [(-.0014, .0122), (-.0002, .0118, .0010), (0, .0098)], 'plastic_satin_black', pseg=2))
    g.add(_glass(inner, pic, .0102, edge=.0003))
    ink = '#e6e9ea'

    def words(c):
        c.text('VOLVO PENTA', 0, 0, 2.5, ink, 'ROCKEB.TTF', fit=39.5, sx=1.25)
    g.add(_print('volvo_name', 42, 4, words, 0, 22.8, .0102, ppm=9))
    g.add(_print('volvo_line', 15, 1, lambda c: c.rect(0, 0, 14.4, .45, ink), 0, -15.6, .0102))
    x = (-25., -8.2, 8.4, 24.9)
    for u in x:
        g.add(_cap(rect(.0149, .0088, .0008, 2), .0014, 'rubber_key', .0101, .0005, u, -22.1))

    def icons(c):
        c.line([(x[0] + 2.4, -1.5), (x[0] + 2.4, 1.), (x[0] - 1.2, 1.)], .6, ink)
        c.line([(x[0] + 2.6, -1.5), (x[0] - 2., -1.5)], .6, ink)
        c.shape([np.array([(-.9, 2.3), (-2.8, 1.), (-.9, -.3)]) + (x[0], 0)], ink)
        for u, s in ((x[1], -1), (x[2], 1)):
            c.line([(u - s * 1.2, 2.3), (u + s * 1.4, 0), (u - s * 1.2, -2.3)], .65, ink)
        c.text('OK', x[3], 0, 3.1, ink, 'narrow')
    g.add(_print('volvo_keys', 64, 6, icons, 0, -22.1, .0115))
    node.add(g, at)
    return _picture(node, at, page, pic, .0102)


def keypad_remote():
    """Keypad for the displays, lying on a shelf: eight keys, a large rotary with a ring, two more keys. Returns a Geo."""
    shape = rect(.125, .054, .004)
    if not near():
        return _slab(shape, .0092, 'plastic_satin_black')
    g = _rim(shape, [(0, 0), (.0004, .0075, .0016), (.0030, .0092, .0010), (.0040, .0092)], 'plastic_satin_black')
    g.add(_area(_inset(shape, .0040), .0092, 'plastic_satin_black'))
    g.add(_cap(rect(.0705, .0470, .002, 2), .0004, 'plastic_gloss_black', .0092, .0002, -24.6, 0))
    x = [-50.7 + 17.4 * i for i in range(4)]
    for i, u in enumerate(x):
        for v in (11.3, -11.3):
            g.add(_cap(rect(.0158, .0180, .0018, 2), .0018, 'rubber_key', .0093, .0007, u, v))
    for v in (11.3, -11.3):
        g.add(_cap(rect(.0110, .0170, .0018, 2), .0018, 'rubber_key', .0092, .0007, 54.2, v))

    def legends(c):
        ink = '#dfe3e6'
        for u, t in zip(x, ('HOME', 'MENU', 'BACK', 'WPT')):
            c.text(t, u, 11.3, 2.4, ink, 'uib')
        for u, t in zip(x, ('SPLIT', 'STBY', 'RANGE', 'OK')):
            c.text(t, u, -11.3, 2.4, ink, 'uib')
        c.text('IN', 54.2, 11.3, 2.4, ink, 'uib')
        c.text('OUT', 54.2, -11.3, 2.4, ink, 'uib')
    g.add(_print('raymarine_keypad', 124, 28, legends, 0, 0, .0111))
    g.add(lathe([(.0172, 0), (.0172, .0014, .0007), (.0156, .0020), (.0154, .0004)], 'alloy_anodised_black', 30, pseg=2), move(.0288, 0, .0092))
    return g.add(knob(.0300, 'knurled', 'rubber_key', .0145), move(.0288, 0, .0096))


# ---- Sea-Doo ---------------------------------------------------------------------------------------------------

def seadoo_screen(node, at, page='seadoo'):
    """10.25 inch touch display of the watercraft: free standing, back drawn in, wide black chin under the picture."""
    deep = .0165
    pic = _fit(page, 243.6, 91.4, 0, 6.2)
    shape = rect(.2728, .1265, .0095, 6)
    if not near():
        return _plain(node, at, shape, deep, page, pic, 'plastic_satin_charcoal')
    node.add(_pane_case(shape, deep, pic, 'plastic_satin_charcoal', lip=.0016, soft=.0013, back=.014), at)
    return _picture(node, at, page, pic, deep)


# ---- race loggers ----------------------------------------------------------------------------------------------

SHIFT = ['green'] * 4 + ['amber'] * 3 + ['red'] * 3

# mm, from the makers' drawings. half: right half of the outline from the lower to the upper edge (u, v[, radius]).
# open: picture. leds: places of the ten shift lights. sides: places and turn of the alarm lights. press: push buttons
LOGGERS = {
    'mxs': dict(half=[(68.6, -48.5, 5), (83, -39.6, 6), (83, -17), (82.2, -6), (80.4, 4.3), (77.9, 14.5), (74.4, 24.6), (67.4, 38.3, 6), (40.4, 48.5, 5)], deep=23,
                open=(108.4, 65.2, 0, -1.5), strip=(45.7, 39.9, 37.9, 41.9), press=(83, -17.9, -32.4), mark=(0, -40.9, 17.8), eye=(-69.6, -38.1, 2.),
                sides=[(-66.5, 17.2, 30), (-68.1, 7.7, 30), (-69., -1.8, 30), (66.5, 17.2, -30), (68.1, 7.7, -30), (69., -1.8, -30)], led=(8.9, 4.)),
    'mxp': dict(half=[(94.8, -53.2, 8.5), (94.6, -14), (93.6, 12), (90.8, 45, 5), (74.7, 53.2, 6)], deep=24.9,
                open=(139.1, 78.5, 0, -.6), strip=(45.7, 39.9, 43.8, 48.), press=(94.6, -23.3, -37.7), mark=(0, -46.8, 17.4), eye=(-81., 36.3, 2.8),
                sides=[(83.9, v, 0) for v in (19.4, 10.7, 2.2, -6.4, -15.1)], led=(6.4, 4.6)),
}


def _mirrored(half):
    """Whole outline from its right half, mm to metres."""
    both = half + [(-q[0], *q[1:]) for q in half[::-1]]
    return outline([tuple(x * MM for x in q) for q in both], 0., 5)


def _shift_lights(node, at, places, w, make):
    """Ten lenses as nodes lamp_shift1..10, from left to right."""
    for i, (u, v) in enumerate(places):
        node.child(f'lamp_shift{i + 1}', at @ move(u * MM, v * MM, w)).add(make(f'light_{SHIFT[i]}_dim'))


def logger(node, at, model='mxs', page='aim_h1', bracket=0.):
    """Race dash with shift lights (nodes lamp_shift1..10). model: 'mxs' 5 inch and 'mxp' 6 inch of AiM, 'c127' 7 inch
    of MoTeC, the unit in the photos of the hydroplane. bracket: metres that a black plate reaches below it."""
    if bracket:
        w, h = {'mxs': (.166, .097), 'mxp': (.190, .106), 'c127': (.196, .1225)}[model]
        node.add(_bracket(w, h, bracket), at)
        at = at @ move(z=.0046)
    return (_c127 if model == 'c127' else _aim)(node, at, model, page)


def aim_mxs(node, at, page='aim_f1', bracket=0.):
    """AiM MXS: the logger in the photo of the F1 dash (three slanted alarm lights on each side)."""
    return logger(node, at, 'mxs', page, bracket)


def aim_mxp(node, at, page='aim_f1', bracket=0.):
    """AiM MXP: wider picture, five alarm lights on the right."""
    return logger(node, at, 'mxp', page, bracket)


def motec(node, at, page='aim_h1', bracket=0.):
    """MoTeC C127 class: arched top, lamps in collars. The logger of the hydroplane."""
    return logger(node, at, 'c127', page, bracket)


def _aim(node, at, model, page):
    """AiM body: anodised case, glass front with everything printed on it, push buttons in the sides."""
    s = LOGGERS[model]
    shape, deep, pic = _mirrored(s['half']), s['deep'] * MM, _fit(page, *s['open'])
    if not near():
        return _plain(node, at, shape, deep, page, pic, 'alloy_anodised_black')
    g = _rim(shape, [(0, 0), (0, deep, .0007), (.0011, deep, .0002), (.0013, deep - .0006)], 'alloy_anodised_black', pseg=2)
    g.add(_glass(_inset(shape, .0014), pic, deep - .0002, edge=.0003))
    z = deep - .0002
    a, b, v0, v1 = s['strip']
    g.add(_cap(outline([(x * MM, y * MM) for x, y in ((-a, v0), (a, v0), (b, v1), (-b, v1))], .0004, 2), .0002, 'plastic_satin_black', z, .0001))
    lens = rect(.0066, .0029, .0010, 1)
    _shift_lights(node, at, [(u, (v0 + v1) / 2) for u in np.linspace(-37.8, 37.8, 10)], z + .0002, lambda m: sheet(lens, m, .0003, .0002, 1).moved(move(z=.0003)))
    lamp = rect(s['led'][0] * MM, s['led'][1] * MM, .0013, 2)
    for u, v, turn in s['sides']:
        g.add(sheet(lamp, 'light_white_dim', .0003, .0002, 1), move(u * MM, v * MM, z + .0003) @ rot('z', turn))
    x, up, down = s['press']
    for k in (-1, 1):
        for v in (up, down):
            g.add(lathe([(.0040, -.001), (.0040, .0017, .0006), (0, .0018)], 'alloy_machined', 14, pseg=1), move(k * (x - .1) * MM, v * MM, deep * .55) @ rot('y', 90 * k))
    ink, italic = '#dfe2e4', dict(font='bold', skew=.22, sx=1.18)

    def legends(c, k):
        edge = k * c.w / 2
        for t, v in ((('MENU', 1.4), ('\u00ab', -1.6)) if k < 0 else (('MEM', 1.5), ('OK', -1.5))):
            c.text(t, edge - k * .4, (up - down) / 2 + v, 2., ink, align='l' if k < 0 else 'r', **italic)
        for t, v in ((('\u00bb', 0),) if k < 0 else (('VIEW', 1.5), ('QUIT', -1.5))):
            c.text(t, edge - k * .4, (down - up) / 2 + v, 2., ink, align='l' if k < 0 else 'r', **italic)
    for k in (-1, 1):
        g.add(_print(f'{model}_keys{k}', 13, up - down + 7, lambda c, k=k: legends(c, k), k * (x - 9.4), (up + down) / 2, z))
    u, v, size = s['mark']
    g.add(_print(f'aim_{size:g}', size + 1, size * .5, lambda c: aim_mark(c, 0, 0, size, ink), u, v, z, ppm=9))
    u, v, r = s['eye']
    g.add(_print(f'aim_eye_{r:g}', 7, 7, lambda c: (c.disc(0, 0, r, '#24272b'), c.disc(0, 0, r * .55, '#3b2f33')), u, v, z))
    node.add(g, at)
    return _picture(node, at, page, pic, z)


def _c127(node, at, model, page):
    """MoTeC body: solid front with a recessed window under an arched edge, every lamp in its own collar."""
    deep, floor = .0249, .0212
    t = np.radians(np.linspace(90 - 12.6, 90 + 12.6, 9))
    arch = lambda r, top: [(r * math.cos(x), top - r + r * math.sin(x)) for x in t]
    shape = outline([(-.0981, -.06125, .005), (.0981, -.06125, .005), (.0981, .0512, .0067), *arch(.412, .06125), (-.0981, .0512, .0067)], 0., 4)
    window = outline([(-.0771, -.0500, .0025), (.0771, -.0500, .0025), (.0771, .0393, .0025), *[(x * .84, y - .0186) for x, y in arch(.412, .06125)], (-.0771, .0393, .0025)], 0., 3)
    pic = _fit(page, 152.4, 91.4, 0, -4.3)
    if not near():
        return _plain(node, at, shape, deep, page, pic, 'alloy_anodised_black')
    g = _rim(shape, [(0, 0), (0, deep, .0011), (.0013, deep)], 'alloy_anodised_black')
    g.add(_area(_inset(shape, .0013), deep, 'alloy_anodised_black', [_inset(window, -.0005)]))
    g.add(_rim(window, [(-.0005, deep), (0, deep, .0005), (.0016, floor)], 'alloy_anodised_black'))
    g.add(_area(_inset(window, .0010), floor + .0001, 'plastic_gloss_black'))
    collar = lathe([(.0039, 0), (.0036, .0008), (.0027, .0007)], 'alloy_anodised_black', 14, smooth=75)
    lens = lambda m: lathe([(.0028, .0001), (.0018, .0005), (0, .0007)], m, 10, smooth=70)
    u = np.linspace(-38.7, 38.7, 10)
    places = [(x, 55.2 - 412 + math.sqrt(412 ** 2 - x * x)) for x in u]
    _shift_lights(node, at, places, deep, lens)
    sides = [(k * 89, v) for k in (-1, 1) for v in (29.8, 10.4, -9.)]
    for x, y in places + sides:
        g.add(collar, move(x * MM, y * MM, deep))
    for x, y in sides:                                         # each with the slot of its wire guide to the edge
        g.add(lens('light_white_dim'), move(x * MM, y * MM, deep))
        g.add(_area(rect(.0042, .0007, 0, 1, math.copysign(.0949, x), y * MM), deep + .00005, 'alloy_anodised_black', shade=.15))

    def badge(c):
        c.rect(0, 0, 15, 5.6, '#c9cdd0', 1.6, line=.4)
        c.text('MoTeC', 0, 0, 2.6, '#c9cdd0', 'narrowi', sx=1.25)
    g.add(_print('motec', 16, 6.5, badge, 0, -55.4, deep, ppm=9))
    g.add(_print('c127', 11, 3, lambda c: c.text('C127', 0, 0, 1.9, '#9ea3a7', 'bold', skew=.2, sx=1.2), 66, -55.6, deep, ppm=9))
    node.add(g, at)
    return _picture(node, at, page, pic, floor + .0002)        # its upper corners lie under the arch, as on the real one


def _bracket(w, h, drop):
    """Black folded plate behind a logger that reaches `drop` below it, with the screws that hold both."""
    a, low = w / 2 - .006, -h / 2 - drop
    g = sheet(outline([(-a, low), (a, low), (a, h * .16, .012), (-a, h * .16, .012)], 0., 4), 'alloy_anodised_black', .003, .0006, 2).moved(move(z=.003))
    fold = outline([(0, 0), (.003, 0), (.003, .030, .0006), (0, .030, .0006)], 0., 2)
    g.add(sweep(fold, [(-a, low + .003, 0), (a, low + .003, 0)], 'alloy_anodised_black', up=(0, 0, 1)))
    for x in (-a * .74, a * .74):
        g.add(lathe([(.006, .003), (.006, .0046), (0, .0046)], 'rubber', 14), move(x, 0))
        g.add(nut(.011, .004, 'alloy_satin'), move(x, low + .018, .003))
    return g


# ---- others ----------------------------------------------------------------------------------------------------

def garmin_mono(node, at, page='gpsmap_mono'):
    """Old monochrome chart plotter (Batboat): charcoal case with a raised soft rim, picture on the left, keys on the
    right, among them a red and an amber one."""
    shape, top, pic = rect(.160, .160, .017, 6), .0195, _fit(page, 90, 101.3, -20.5, -3.5)
    if not near():
        return _plain(node, at, shape, top, page, pic, 'plastic_satin_charcoal', 'plastic_satin_charcoal')
    g = _rim(shape, [(.0010, 0), (0, .0140, .0050), (.0055, .0222, .0050), (.0098, top + .0002, .0020), (.0115, top)], 'plastic_satin_charcoal', pseg=4)
    window = rect(.0945, .1062, .0030, 3, -.0205, -.0035)
    g.add(_area(_inset(shape, .0115), top, 'plastic_satin_charcoal', [_inset(window, -.0006)]))
    g.add(_rim(window, [(-.0006, top), (0, top, .0006), (.0020, top - .0030, .0004), (.0024, top - .0030)], 'plastic_satin_black'))
    g.add(_glass(_inset(window, .0020), pic, top - .0029, edge=.0002))
    g.add(_print('gpsmap_name', 46, 6, lambda c: c.text('GPSmap 182', 0, 0, 3.6, '#dadde0', 'narrowi', sx=1.15), -20.5, 57.6, top, ppm=9))
    ink = '#d3d7da'
    keys = [(40.5, 47, 'IN'), (60.5, 47, 'OUT'), (40.5, 35.5, 'NAV'), (60.5, 35.5, 'PAGE'), (40.5, 24, 'QUIT'), (60.5, 24, 'MENU'), (40.5, -10.5, 'MARK'), (60.5, -10.5, 'ENTER'),
            (40.5, -22, 'POWER'), (60.5, -22, 'MOB')]
    for u, v, name in keys:
        g.add(_cap(rect(.0168, .0082, .0032, 3), .0020, {'POWER': 'rubber_key_red', 'MOB': 'rubber_key_amber'}.get(name, 'rubber_key'), top, .0009, u, v))
    pad = rect(.0350, .0250, .0110, 5)
    g.add(_cap(pad, .0030, 'rubber_key', top, .0014, 50.5, 6.7))

    def legends(c):
        for u, v, name in keys:
            c.text(name, u - 50.5, v - 12.5, 2.2, {'POWER': '#f3dcdc', 'MOB': '#2a2008'}.get(name, ink), 'narrowb')
    g.add(_print('gpsmap_keys', 38, 78, legends, 50.5, 12.5, top + .0020))

    def arrows(c):
        for a in range(4):
            t = math.radians(90 * a)
            r = 13.5 if a % 2 else 9.
            d = np.array([[math.cos(t), -math.sin(t)], [math.sin(t), math.cos(t)]])
            c.shape([np.array([(-1.7, -1.), (1.7, -1.), (0, 1.5)]) @ d + (r * math.sin(t), r * math.cos(t))], ink)
    g.add(_print('gpsmap_pad', 33, 23, arrows, 50.5, 6.7, top + .0030))
    g.add(_cap(rect(.0400, .0250, .0025, 2), .0010, 'plastic_satin_charcoal', top - .0004, .0005, 50.5, -47))         # card slot
    node.add(g, at)
    return _picture(node, at, page, pic, top - .0029)


def simrad(node, at, page='simrad'):
    """Black glass plotter with a column of keys and a rotary on the right."""
    deep, w, h = .0120, 263, 163
    pic, shape = _fit(page, 197, 124, -26, 0), rect(w * MM, h * MM, .006, 4)
    if not near():
        return _plain(node, at, shape, deep, page, pic, 'plastic_satin_charcoal')
    g = _pane_case(shape, deep, pic, 'plastic_satin_charcoal', lip=.0022)
    x, ink = 101, '#d8dce0'
    for v, name in ((58, 'PAGES'), (-34, 'MENU'), (-48, 'EXIT'), (-62, 'WIN')):
        g.add(_cap(rect(.0300, .0105, .0040, 3), .0016, 'rubber_key', deep, .0008, x, v))
        g.add(_print(f'simrad_{name}', 22, 4, lambda c, t=name: c.text(t, 0, 0, 2.4, ink, 'uib'), x, v, deep + .0016))
    g.add(lathe([(.0205, 0), (.0205, .0014, .0007), (.0178, .0020), (.0176, .0004)], 'alloy_anodised_black', 34, pseg=2), move(x * MM, .012, deep))
    g.add(knob(.034, 'knurled', 'rubber_key', .0140), move(x * MM, .012, deep + .0004))
    g.add(_print('simrad_name', 34, 5, lambda c: c.text('SIMRAD', 0, 0, 3.4, '#e8eaec', 'bold', sx=1.45, fit=32), -26, -73.6, deep, ppm=9))
    node.add(g, at)
    return _picture(node, at, page, pic, deep)


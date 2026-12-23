"""The lines of the Riva Aquarama Special, hull 616. Pure functions, no meshes, numpy only.

exterior.py builds the skin from them, kit-soft fits screen and shelf to them, physics.py writes the pressure shell:

    import shape as S
    S.rail(z)            x, y of the chrome rub rail (centre)      S.chine(z)      x, y of the chine
    S.keel(z)            y of keel and stem                        S.deck(x, z)    height of the wooden deck
    S.side(t, w)         topside, t = 0 chine .. 1 rail, w = 0 stem .. 1 transom
    S.side_x(y, z)       half breadth of the topside at a height
    S.bottom(s, v)       s = 0 keel .. 1 chine
    S.shell(u, z)        deck, shoulder and upper side in one surface, u = 0 centreline .. 1 .. 2 .. 3
    S.rim(s)             outer edge of the ledge, from its start at z 1.04 round the tail to the centreline
    S.opening()          hole for the cockpit, S.well() hole for the sun pad, closed curves (x, z)

Hull-local metres: x starboard, y up from the straight aft keel, z aft of midships. Starboard half.

How the hull is lofted. The topside is ONE surface. Three long lines carry it: chine, rail and the bend of the frames (how
much of the flare lies in their upper part). Every waterline starts on the stem and runs to the transom, so the flare of the
bow turns into the tumblehome of the stern without a seam. Change a line, never a mesh.

Sources: Riva drawing "Aquarama Special" (plan of rail and chine, stem, deck centre, stern profile), twelve calibrated
photos (cameras.json: heights, ledge, hip of the quarter deck), table B1 of design/boats/aquarama.md.
"""
import numpy as np

from kf import fair
from kf.fair import batten, fade

BOW, TAIL = -4.385, 4.42            # wood behind the bow casting, chrome edge of the step
STEM = .014                         # half thickness of the stem under its chrome plate


def _table(text):
    return np.array([[float(v) for v in r.split()] for r in text.strip().splitlines()]).T


def _sweep(points, tolerance, spans=18, across=0):
    """A curve in the plane as one sweep: a batten over its own length, so the curvature itself changes evenly. Returns the
    first coordinate as a function of the second, which must run one way."""
    p = np.asarray(points, float)
    f = batten(fair.arc_length(p), p, tolerance, spans=spans, pinned=(0,))
    q = f(np.linspace(f.a, f.b, 500))
    order = np.argsort(q[:, 1 - across])
    return fair.spline(q[order, 1 - across], q[order, across])


# ---- profile --------------------------------------------------------------------------------------

# Upper stem from riva-128 and 226 less 8 mm for the chrome shoe, forefoot mean of riva-074 and the drawing.
_k = _table('''
    -4.385 1.586
    -4.330 1.507
    -4.258 1.427
    -4.178 1.332
    -4.088 1.229
    -3.970 1.100
    -3.880 1.000
    -3.795 .908
    -3.685 .784
    -3.580 .672
    -3.490 .585
    -3.350 .468
    -3.170 .355
    -2.950 .255
    -2.690 .172
    -2.470 .118
    -2.250 .079
    -1.800 .036
    -1.300 .011
    -0.800 .002
    0      .000
    1.5    .000
    3.0    .000
    4.4    .000''')
_keel = batten(_k[0], _k[1], .009, spans=22)


def keel(z):
    """Lower edge of stem and keel in the side view."""
    return _keel(z)


_kz = np.linspace(-4.40, -3.2, 160)
_stem = batten(_keel(_kz)[::-1], _kz[::-1], .0008, spans=30)     # the same curve as z(y)


def stem(y):
    """Station of the stem at a height."""
    return _stem(y)


def transom(x, y):
    """The transom leans aft by 22 degrees and is slightly round in plan."""
    return 4.10 + .40 * np.asarray(y, float) - .125 * (np.asarray(x, float) / .9) ** 2


# ---- the four lines of the topside ----------------------------------------------------------------

_E = .16


def _stretch(w):
    """Share of the length at w. Slow at the stem, where blunt lines turn quickly, then even."""
    return (np.sqrt(np.asarray(w, float) ** 2 + _E ** 2) - _E) / (np.sqrt(1 + _E ** 2) - _E)


def _unstretch(f):
    return np.sqrt((np.clip(f, 0, None) * (np.sqrt(1 + _E ** 2) - _E) + _E) ** 2 - _E ** 2)


# Rail: plan from the drawing (mean of both halves), height from riva-128. z, x, y
_r = _table('''
    -4.330 .100  1.585
    -4.200 .335  1.578
    -4.000 .594  1.566
    -3.750 .800  1.552
    -3.500 .960  1.538
    -3.250 1.085 1.523
    -3.000 1.176 1.504
    -2.670 1.243 1.479
    -2.250 1.287 1.444
    -1.800 1.306 1.408
    -1.300 1.292 1.369
    -0.800 1.260 1.327
    -0.300 1.220 1.285
    0.200  1.180 1.244
    0.700  1.133 1.203
    1.700  1.021 1.119
    2.700  .873  1.028
    3.600  .748  .945''')
_rail_x = _sweep(np.vstack([(STEM, BOW), _r[[1, 0]].T, (.682, 4.05), (.634, 4.35)]), .008, 14)
_rail_y = batten(_r[0], _r[2], .004, spans=8)
RAIL_END = 3.60


def rail(z):
    """Centre of the chrome rub rail, (x, y). Fair beyond its real end at z 3.60."""
    z = np.asarray(z, float)
    return np.stack([_rail_x(z), _rail_y(z)], -1)


# Chine: plan from the drawing, height from riva-226, 096 and 078 (25 mm below the dossier forward). It leaves the stem at z -3.915.
CHINE_START = -3.915
_c = _table('''
    -3.750 .105  1.000
    -3.500 .255  .944
    -3.250 .395  .890
    -3.000 .520  .840
    -2.670 .645  .785
    -2.250 .787  .713
    -1.800 .905  .632
    -1.300 1.000 .549
    -0.800 1.055 .478
    -0.300 1.092 .422
    0.200  1.106 .376
    0.700  1.100 .331
    1.700  1.056 .248
    2.700  .992  .180
    3.600  .932  .137
    4.070  .899  .118''')
_chine = batten(np.r_[CHINE_START, _c[0]], np.stack([np.r_[STEM, _c[1]], np.r_[1.040, _c[2]]], 1), .012, spans=8, pinned=(0,))


def chine(z):
    return _chine(z)


# Shape of a frame between chine and rail: 0 straight, 1 all of the flare (or of the tumblehome) in its upper part. Hollow
# under the flare of the bow, straight below the screen, round again where the stern leans in.
_f = _table('''
    -4.4  .80
    -3.35 .76
    -2.6  .57
    -2.0  .32
    -1.2  .06
    -0.4  .00
    0.5   .15
    1.2   .45
    2.0   .78
    2.7   .95
    3.5   1.02
    4.4   1.04''')
_bend = batten(_f[0], _f[1], .03, spans=7)


def _turn(z):
    """Aft of the rail's end the side turns out again towards the corner of the transom, under the hip of the quarter deck."""
    d = np.asarray(z, float) - 3.40
    d = (d + np.sqrt(d * d + .10 ** 2)) / 2
    return .06 * d * d


_STEM_Y = np.array([1.040, float(_rail_y(BOW))])     # where chine and rail leave the stem
_END_Y = np.array([.118, .900])                    # and where they meet the transom


def _between(pair, t):
    return pair[0] + (pair[1] - pair[0]) * np.asarray(t, float)


def _ends(t):
    """Stations where line t starts on the stem and ends on the transom."""
    return _stem(_between(_STEM_Y, t)), transom(.90, _between(_END_Y, t))


def side(t, w):
    """The topside from stem (w = 0) to transom (w = 1), t = 0 on the chine, 1 on the rail. Lines of constant t are
    waterlines of the loft: each starts on the stem and takes from chine and rail what lies at the same share of their length."""
    t, w = np.broadcast_arrays(np.asarray(t, float), np.asarray(w, float))
    g = _stretch(w)
    z0, z1 = _ends(t)
    z = z0 + (z1 - z0) * g
    (c0, c1), (r0, r1) = _ends(0.), _ends(1.)
    zr = r0 + (r1 - r0) * g
    c, r = _chine(c0 + (c1 - c0) * g), rail(zr)
    x = c[..., 0] + (r[..., 0] + _turn(zr) - c[..., 0]) * (t + _bend(z) * (t ** 3 - t))
    return np.stack([x, c[..., 1] + (r[..., 1] - c[..., 1]) * t, z], -1)


def side_at(t, z):
    """The same surface at a station."""
    t, z = np.broadcast_arrays(np.asarray(t, float), np.asarray(z, float))
    z0, z1 = _ends(t)
    return side(t, _unstretch((z - z0) / (z1 - z0)))


def side_t(y, z):
    """t of a height at a station. Height grows almost evenly with t, so a few secant steps are exact."""
    y, z = np.broadcast_arrays(np.asarray(y, float), np.asarray(z, float))
    c, r = _chine(np.maximum(z, CHINE_START))[..., 1], _rail_y(z)
    t = np.clip((y - c) / (r - c), -.3, 1.3)
    for _ in range(7):
        t = np.clip(t + (y - side_at(t, z)[..., 1]) / (r - c), -.3, 1.3)
    return t


def side_x(y, z):
    """Half breadth of the topside at a height."""
    return side_at(side_t(y, z), z)[..., 0]


# ---- bottom ---------------------------------------------------------------------------------------

_belly = batten([CHINE_START, -3.4, -2.8, -2.0, -1.0, 0.5, 4.1], [0, .020, .030, .022, .008, 0, 0], .002)


def bottom(s, v):
    """Running surface: s = 0 keel .. 1 chine, v = 0 where the chine leaves the stem .. 1 transom."""
    s, v = np.broadcast_arrays(np.asarray(s, float), np.asarray(v, float))
    end = transom(s * .90, s * .118)
    z = CHINE_START + (end - CHINE_START) * _stretch(v)
    c, k = _chine(z), _keel(z)
    k = np.minimum(k, c[..., 1])
    y = k + (c[..., 1] - k) * s - _belly(z) * 4 * s * (1 - s)
    return np.stack([c[..., 0] * s + 0, y, z], -1)


# ---- deck -----------------------------------------------------------------------------------------

def _deck_points():
    """Heights of the wood: (x, z, y, weight). Centre from the drawing, fittings from the photos, edge 38 mm over the rail."""
    centre = [(0, -4.25, 1.622), (0, -4.0, 1.635), (0, -3.5, 1.655), (0, -3.12, 1.662), (0, -2.8, 1.660), (0, -2.4, 1.650), (0, -2.06, 1.638),
              (0, -1.55, 1.612), (0, -1.38, 1.603)]
    marks = [(.48, -2.41, 1.627), (1.03, -1.54, 1.508), (1.19, -1.55, 1.432), (1.178, -.57, 1.365), (1.09, -.48, 1.396),
             (.80, 1.14, 1.277), (.76, 1.6, 1.228), (.72, 2.0, 1.183), (.66, 2.5, 1.135), (.26, 2.71, 1.180), (.26, 3.0, 1.132), (.26, 3.3, 1.100), (.26, 3.48, 1.079),
             (.33, 2.92, 1.128), (.62, 3.28, 1.043), (.41, 3.19, 1.088)]
    z = np.linspace(-4.0, 3.7, 40)
    r = rail(z)
    edge = np.stack([r[:, 0], z, r[:, 1] + .038], 1)
    rows = [(*p, 1.) for p in centre] + [(*p, 1.) for p in marks] + [(*p, 1.5) for p in edge]
    return np.array(rows)


def _fit_level():
    p = _deck_points()
    terms = [lambda x: x ** 0., lambda x: x ** 2, lambda x: x ** 4]
    return fair.Field(terms, p, .004, 14, -4.4, 4.5, robust=.02)


_level = _fit_level()


def _slope(x, z):
    """The plain sheet of the quarter deck that falls to the tail."""
    s = np.clip((z - 3.66) / .76, -1, 2)
    crown = .17 + .05 * fade(3.6, 4.25, z)
    return 1.058 - .70 * (z - 3.66) + .022 * 4 * s * (1 - s) * (s > 0) * (s < 1) - crown * x * x


def deck(x, z):
    """Height of the wooden deck, from the bow casting to the tail. One surface with a soft bend at the quarter decks."""
    x, z = np.broadcast_arrays(np.abs(np.asarray(x, float)), np.asarray(z, float))
    a, b = _level(x, np.minimum(z, 4.4)), _slope(x, z)
    d = (a - b) / 2
    return (a + b) / 2 - np.sqrt(d * d + .012 ** 2)


# ---- shoulder: deck and upper side in one surface --------------------------------------------------

_R = batten([-4.4, -2, 2.8, 3.5, 3.9, 4.4], [.030, .034, .036, .046, .060, .050], .002)      # reach of the rounding


def upper_x(y, z):
    """The side above the rail stands nearly upright, below it is the topside itself."""
    r = rail(z)
    over = np.maximum(y - r[..., 1], 0)
    x = side_x(np.minimum(y, r[..., 1]), z)
    lean = -.35 * fade(2.2, 3.4, z)
    return x + lean * over


def corner(z):
    """Where deck and side would meet without the rounding, (x, y)."""
    z = np.asarray(z, float)
    lo, hi = np.full(z.shape, .30), np.full(z.shape, 1.75)
    for _ in range(44):
        y = (lo + hi) / 2
        below = y < deck(upper_x(y, z), z)
        lo, hi = np.where(below, y, lo), np.where(below, hi, y)
    y = (lo + hi) / 2
    return np.stack([upper_x(y, z), y], -1)


_zz = np.r_[np.linspace(BOW + .01, -3.6, 60), np.linspace(-3.58, 4.30, 260)]
_corner = fair.spline(_zz, corner(_zz))


def seam(z):
    """Height where the shell of the deck ends and the topside takes over: the rail, and below the hip behind it."""
    z = np.asarray(z, float)
    r, h = _rail_y(z), _corner(z)[..., 1] - .025 - .075 * fade(3.45, 4.0, z)
    d = (r - h) / 2
    return (r + h) / 2 - np.sqrt(d * d + (.02 * fade(3.3, 3.8, z)) ** 2)


def shell(u, z):
    """u = 0 centreline .. 1 start of the shoulder .. 2 its end .. 3 the seam with the topside."""
    u, z = np.broadcast_arrays(np.asarray(u, float), np.asarray(z, float))
    c, R = _corner(z), _R(z)
    x1 = c[..., 0] - R
    p1 = np.stack([x1, deck(x1, z)], -1)
    y2 = c[..., 1] - np.minimum(R, np.maximum(.8 * (c[..., 1] - seam(z)), .004))
    p2 = np.stack([upper_x(y2, z), y2], -1)
    t = np.clip(u - 1, 0, 1)[..., None]
    h = .60
    q1, q2 = p1 + (c - p1) * h, p2 + (c - p2) * h
    turn = p1 * (1 - t) ** 3 + 3 * q1 * t * (1 - t) ** 2 + 3 * q2 * t * t * (1 - t) + p2 * t ** 3
    xd = x1 * np.clip(u, 0, 1)
    flat = np.stack([xd, deck(xd, z)], -1)
    ys = y2 + (seam(z) - y2) * np.clip(u - 2, 0, 1)
    wall = np.stack([upper_x(ys, z), ys], -1)
    p = np.where((u <= 1)[..., None], flat, np.where((u <= 2)[..., None], turn, wall))
    return np.concatenate([p, z[..., None]], -1)


def shell_u(x, z):
    """u of a plan position inboard of the shoulder."""
    return np.asarray(x, float) / (_corner(z)[..., 0] - _R(z))


# ---- ledge and tail -------------------------------------------------------------------------------

LEDGE = 1.04
_rail2_y = batten([1.04, 1.86, 2.71, 3.56, 4.07, 4.43, 4.8], [.664, .618, .574, .529, .503, .499, .499], .003)
# Outer edge of the chrome in plan: IMG_2973 and riva-188 aft, DSC_2894 and 2898 forward. x, z
_rim_p = np.array([(1.102, 1.04), (1.099, 1.3), (1.088, 1.75), (1.058, 2.5), (1.032, 3.0), (1.012, 3.37), (.996, 3.62), (.980, 3.81), (.960, 3.95),
                   (.937, 4.055), (.908, 4.135), (.862, 4.198), (.800, 4.246), (.720, 4.290), (.610, 4.334), (.478, 4.369), (.318, 4.397), (.159, 4.414), (0, 4.420)])


def _fit_rim():
    s = fair.arc_length(_rim_p)
    q = _rim_p[-5:-1][::-1] * [-1, 1]
    t = np.r_[s, 2 * s[-1] - s[-5:-1][::-1]]
    f = batten(t, np.vstack([_rim_p, q]), .004, spans=30)
    return lambda k: f(np.asarray(k, float) * s[-1])


_rim = _fit_rim()


def rim(s):
    """Outer edge of ledge and step, s = 0 at its forward end .. 1 on the centreline of the tail. (x, y, z)"""
    p = _rim(s)
    return np.stack([np.maximum(p[..., 0], 0), _rail2_y(p[..., 1]), p[..., 1]], -1)


# ---- painted lines --------------------------------------------------------------------------------

_w = _table('''
    -3.725 .875 .849 .782
    -3.076 .828 .803 .738
    -2.286 .777 .753 .690
    -1.481 .729 .705 .643
    -0.659 .681 .657 .594
    0.170  .631 .607 .544
    1.182  .575 .551 .487
    2.032  .524 .500 .436
    2.714  .485 .461 .397
    3.568  .438 .414 .350
    4.139  .412 .388 .323''')
stripes = batten(_w[0], _w[1:].T, .005, spans=5)     # z -> top of the white line, top and bottom of the turquoise


# ---- openings -------------------------------------------------------------------------------------

_open = np.array([(0, -1.885), (.18, -1.875), (.32, -1.848), (.46, -1.80), (.65, -1.715), (.80, -1.628), (.92, -1.548), (.985, -1.49), (1.020, -1.42),
                  (1.030, -1.30), (1.030, -1.10), (1.028, -.80), (1.020, -.50), (1.000, -.25), (.965, 0), (.925, .22), (.885, .40), (.850, .56),
                  (.832, .70), (.822, .80)])


def opening(step=.05):
    """Hole in the deck for screen, shelf and cockpit: along the foot of the glass, the inner edge of the side decks and the
    bulkhead at z 0.90. Closed curve (x, z), starboard and port."""
    p = _open
    s = fair.arc_length(p)
    q = p[1:4][::-1] * [-1, 1]
    f = batten(np.r_[-s[1:4][::-1], s], np.vstack([q, p]), .006, spans=26)
    half = f(np.linspace(0, s[-1], int(s[-1] / step)))
    half[0, 0] = 0
    tail = fair.rounded(np.array([half[-1], (.812, .90), (0, .90)]), .05, closed=False, steps=4)[1:]
    half = np.vstack([half, fair.densify(tail, step * 2)])
    return np.vstack([half, (half * [-1, 1])[1:-1][::-1]])


def well(step=.06):
    """Hole for the sun pad between bulkhead and quarter decks, x and z."""
    p = np.array([(0, .955), (.812, .955), (.835, 1.15), (.830, 1.35), (.800, 1.70), (.752, 2.08), (.690, 2.42), (.640, 2.672), (0, 2.672)])
    half = fair.densify(fair.rounded(p, [0, .20, .3, .8, .8, .8, .5, .14, 0], closed=False, steps=6), step)
    return np.vstack([half, (half * [-1, 1])[1:-1][::-1]])


GANGWAY = .255                      # half width of the cream gangway


_g = _table('''
    2.660 1.116
    3.000 1.077
    3.300 1.041
    3.590 1.008''')
_gang = batten(_g[0], _g[1], .003, spans=3)


def gangway(z):
    """Floor of the gangway: level part, ramp, step above the water. From the drawing."""
    z = np.asarray(z, float)
    ramp = .996 - 1.035 * (z - 3.64)
    step = .531 - .040 * (z - 4.06)
    top = -np.logaddexp(-_gang(z) / .012, -ramp / .012) * .012
    return np.logaddexp(top / .010, step / .010) * .010


def bottom_at(s, z):
    """The running surface at a station."""
    s, z = np.broadcast_arrays(np.asarray(s, float), np.asarray(z, float))
    end = transom(s * .90, s * .118)
    return bottom(s, _unstretch((z - CHINE_START) / (end - CHINE_START)))

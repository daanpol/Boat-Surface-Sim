"""The shape of the Apache 41 Warpath: every line of hull, deck, cowl and engine boxes as a function. No meshes here.

exterior.py builds the skin from it, helm.py fits the cockpit to it:

    import sys, hz; sys.path.insert(0, str(hz.paths.TOOLS / 'fleet' / 'warpath')); import shape
    shape.crest(s)      top edge of the navy cowl, s in metres from the centreline to starboard, then aft along the wing
    shape.top(x, z)     height of deck, forward cabin, side deck and the slope behind the hatches
    shape.crease(z)     (x, y) of the edge between the cabin side and the deck above it
    shape.sheer(z)      (x, y) of the deck edge at the rub rail
    shape.chine(z), shape.keel(z), shape.strake1(z), shape.strake2(z)

Hull-local metres, starboard half (x >= 0), y = 0 on the keel at the transom. Source: 14 photos calibrated together
(cameras.json, measure/). Port and starboard agree within 5 mm on the deck. Not seen in any photo: the keel aft of
z = -2 (between the measured forefoot and the measured V of the transom) and the inner strake aft of z = -0.3.
"""
import numpy as np

from kf import fair
from kf.fair import Knot, Section, batten, fade, pchip

LENGTH, BEAM = 12.50, 2.43      # 41 ft from the rail at the stem to the deck edge at the transom, beam over the rail
BOW, STERN = -6.25, 6.25


def _table(text):
    return np.array([[float(v) for v in r.split()] for r in text.strip().splitlines()])


def _line(text, tolerance):
    """Table of z, x, y to a fair curve z -> (x, y)."""
    r = _table(text)
    return batten(r[:, 0], r[:, 1:], tolerance)


def _height(text, tolerance):
    r = _table(text)
    return batten(r[:, 0], r[:, 1], tolerance)


# ---- transom --------------------------------------------------------------------------------------

RAKE = .283         # the transom leans forward by this much per metre downwards


def transom_z(y):
    """Station of the transom at a height: strake corner, chine corner and D-ring in six photos."""
    return 5.890 + RAKE * np.asarray(y, float)


# ---- hull lines -----------------------------------------------------------------------------------

STEM = -5.80        # here the chine meets the stem

# Keel and stem: silhouettes in 207, 213, 223 and 327, agreeing within 10 mm. Aft of -2 between the measured ends.
keel = _height('''
    -6.215 1.400
    -6.130 1.334
    -6.045 1.265
    -5.925 1.171
    -5.800 1.068
    -5.500 .869
    -5.000 .589
    -4.500 .389
    -4.000 .253
    -3.500 .162
    -3.000 .101
    -2.500 .064
    -2.000 .042
    -1.000 .022
    0.000  .012
    1.500  .005
    3.500  .001
    6.250  .000''', .005)

# Navy to tan, the hard chine: 13 traces in 207, 213, 223, 301 and 327, 0.2 to 1.9 px.
_chine = _line('''
    -5.500 .146  1.008
    -5.000 .344  .921
    -4.500 .502  .849
    -4.000 .638  .788
    -3.500 .756  .732
    -3.000 .858  .680
    -2.500 .940  .631
    -2.000 1.003 .589
    -1.500 1.045 .554
    -1.000 1.070 .525
    -0.500 1.083 .504
    0.000  1.089 .489
    1.000  1.091 .471
    2.000  1.091 .466
    3.000  1.094 .473
    4.000  1.102 .481
    5.000  1.109 .489
    6.037  1.106 .495''', .006)


def chine(z):
    """(x, y). In front of STEM the topside runs into the stem."""
    z = np.asarray(z, float)
    p = _chine(z)
    k = np.clip((z - STEM) / .30, 0, 1)
    on = np.stack([.146 * k, 1.068 + (1.008 - 1.068) * k], -1)      # straight from the stem to the first station
    return np.where((z < -5.5)[..., None], on, p)


# Lifting strakes: the lower outer edge. They work like steps: the panel outboard of them starts higher.
_strake1 = _line('''
    -5.000 .060 .678
    -4.500 .215 .582
    -4.000 .330 .509
    -3.500 .417 .457
    -3.000 .488 .416
    -2.500 .548 .383
    -2.000 .598 .355
    -1.500 .638 .332
    -1.000 .667 .314
    -0.500 .686 .302
    0.000  .697 .294
    1.000  .703 .287
    2.000  .703 .291
    3.000  .703 .299
    4.000  .707 .310
    5.000  .716 .323
    5.980  .730 .333''', .006)
_strake2_y = _height('''
    -4.500 .410
    -4.000 .332
    -3.500 .272
    -3.000 .228
    -2.500 .197
    -2.000 .174
    -1.500 .155
    -1.000 .140
    -0.300 .128
    2.000  .118
    6.250  .120''', .005)
S1_START, S2_START, S2_END = -5.42, -4.80, -.30


def strake1(z):
    z = np.asarray(z, float)
    p = _strake1(np.maximum(z, -5.0))
    k = np.clip((z - S1_START) / (-5.0 - S1_START), 0, 1)
    p0 = _strake1(-5.0)
    x = np.where(z < -5.0, .010 + (p0[0] - .010) * k, p[..., 0])
    y = np.where(z < -5.0, keel(z) + (p0[1] - keel(-5.0)) * k, p[..., 1])
    return np.stack([np.maximum(x, .010), y], -1)


def strake2(z):
    """On the panel between keel and outer strake; only its height is measured."""
    z = np.asarray(z, float)
    k, s = keel(z), strake1(z)
    slope = (s[..., 1] - k) / s[..., 0]
    x = np.clip((_strake2_y(np.maximum(z, -4.6)) - k) / np.maximum(slope, .05), .006, .62 * s[..., 0])
    x = np.where(z < -4.6, .006 + (x - .006) * np.clip((z - S2_START) / .2, 0, 1), x)
    return np.stack([x, k + slope * x], -1)


def strake_height(z):
    """Heights of the faces of outer and inner strake. The inner one stops bluntly in front of midships."""
    z = np.asarray(z, float)
    outer = np.interp(z, [S1_START, -5.1, -4, -2.5, 0, 6], [0, .018, .046, .062, .068, .054])
    inner = np.interp(z, [S2_START, -4.5, -4, -2, -.42, S2_END], [0, .014, .030, .044, .044, 0])
    return outer, inner


STEP = .012         # width of the narrow strip that carries a strake face, so the panel stays straight where there is none


def _strake_top(which):
    def line(z):
        low = (strake1, strake2)[which](z)
        k = keel(z)
        slope = (low[..., 1] - k) / np.maximum(low[..., 0], 1e-3)
        return np.stack([low[..., 0] + STEP * .5, low[..., 1] + slope * STEP * .5 + strake_height(z)[which]], -1)
    return line


# ---- sheer, rail ----------------------------------------------------------------------------------

# Deck edge at the rail: outlines in 141, 145 and 149, heights in 213, 207 and 327.
_sheer = _line('''
    -6.205 .018  1.436
    -6.103 .090  1.450
    -5.957 .178  1.470
    -5.800 .270  1.488
    -5.500 .440  1.519
    -5.000 .651  1.553
    -4.500 .800  1.575
    -4.000 .913  1.590
    -3.500 .996  1.600
    -3.000 1.055 1.605
    -2.500 1.096 1.607
    -2.000 1.126 1.606
    -1.500 1.148 1.600
    -1.000 1.166 1.587
    -0.500 1.179 1.569
    0.000  1.188 1.552
    1.000  1.193 1.520
    2.000  1.197 1.474
    3.000  1.200 1.417
    4.000  1.195 1.355
    5.000  1.178 1.289
    6.250  1.155 1.198''', .005)
RAIL = .053         # height of the black rubber rail, it stands 12 mm proud


def sheer(z):
    p = _sheer(z)
    return np.stack([np.maximum(p[..., 0], .0), p[..., 1]], -1)


# ---- topside --------------------------------------------------------------------------------------

def _low(z):
    """Lower edge of the topside: the chine, in front of it the stem."""
    z = np.asarray(z, float)
    c = chine(z)
    return np.stack([np.where(z < STEM, 0, c[..., 0]), np.where(z < STEM, keel(z), c[..., 1])], -1)


def _high(z):
    s = sheer(z)
    return np.stack([np.maximum(s[..., 0] - .002, .004), s[..., 1] - RAIL * .5], -1)


def _side(share, bulge):
    """A line on the topside at a share of its height, pushed out by `bulge`. It fades out at the stem."""
    def line(z):
        a, b = _low(z), _high(z)
        out = b - a
        n = np.stack([out[..., 1], -out[..., 0]], -1) / np.maximum(np.linalg.norm(out, axis=-1, keepdims=True), 1e-6)
        return a + out * share + n * (bulge * fade(-5.4, -3.8, z))[..., None]
    return line


TOPSIDE = Section([Knot(_low, name='chine'), Knot(_side(.25, .0065), smooth=True), Knot(_side(.505, .012), round=.012, name='knuckle'),
                   Knot(_side(.75, .0065), smooth=True), Knot(_high, name='rail')], BOW + .035, STERN + .02)
BOTTOM = Section([Knot(lambda z: np.stack([0 * z, keel(z)], -1)), Knot(strake2, round=.003), Knot(_strake_top(1), round=.003),
                  Knot(strake1, round=.003, name='strake'), Knot(_strake_top(0), round=.003), Knot(chine, name='chine')],
                 STEM + .012, STERN)


# ---- deck -----------------------------------------------------------------------------------------

# Edge between the cabin side and the deck above it. Seen in 145 and 149 (x), in 213 and 327 (y).
_crease = _line('''
    0.140  1.109 1.576
    0.470  1.112 1.682
    0.830  1.094 1.789
    1.085  1.079 1.856
    1.450  1.082 1.806
    2.100  1.088 1.729
    2.730  1.092 1.657
    3.500  1.093 1.604
    4.170  1.088 1.558
    4.670  1.077 1.522
    5.300  1.068 1.472
    5.885  1.062 1.427''', .012)
_side_x = pchip([-6.3, -5.5, -3, -1.2, -.2, .14, .47, .83, 1.085, 1.45, 2.1, 2.73, 3.5, 4.17, 4.67, 5.3, 5.885, 6.25],
                [.80, .86, .90, .918, .930, .9335, .9352, .9180, .9043, .9058, .9090, .9110, .9116, .9102, .9080, .9075, .9120, .952])
CABIN = (.0915, .150)       # the cowl's lower edge: fall in height and run aft per metre of half breadth
BREAK = 5.885               # here the deck breaks into the slope down to the transom


def crease_x(z):
    return sheer(z)[..., 0] * _side_x(z)


def cowl_foot(x):
    """(y, z) of the lower edge of the navy cowl on the forward cabin."""
    x = np.abs(np.asarray(x, float))
    return 1.953 - CABIN[0] * x, .919 + CABIN[1] * x


def _bend(d, r):
    """max(d, 0) with a rounded corner of half width r."""
    return np.where(d > r, d, np.where(d < -r, 0, (d + r) ** 2 / (4 * r)))


def _abs(x, r=.018):
    """|x| rounded at the centreline: the cabin top is a flat roof of two planes."""
    x = np.abs(x)
    return np.where(x > r, x, (x * x / r + r) / 2)


_crown = pchip([-6.3, -5.6, -4.5, -3.3, -2.2, -1.2, -.2, .3], [.008, .010, .022, .028, .026, .034, .078, .080])


def foredeck(x, z):
    """The deck in front of the cabin: a low crown over the sheer line, with a small roll at the edge."""
    s = sheer(z)
    t = np.clip(np.abs(x) / np.maximum(s[..., 0], 1e-3), 0, 1)
    d = np.maximum(s[..., 0] - np.abs(x), 0)
    return s[..., 1] + .006 * (1 - np.exp(-d / .012)) + _crown(z) * (1 - t ** 2.2)


def cabin(x, z):
    """Two flat planes that rise to the cowl: four marks on the lettering agree within 10 mm."""
    return 1.6825 + .295 * np.asarray(z, float) - .1357 * _abs(np.asarray(x, float))


_ledge_y = pchip([1.085, 1.45, 2.1, 2.73, 3.5, 4.17, 4.67, 5.3, 5.885], [1.856, 1.806, 1.729, 1.657, 1.604, 1.558, 1.522, 1.472, 1.427])
_ledge = batten(np.linspace(1.6, 5.885, 40), _ledge_y(np.linspace(1.6, 5.885, 40)), .004, spans=10)


def ledge(x, z):
    """Side deck and hatch deck behind the cockpit."""
    t = np.clip(np.abs(x) / np.maximum(crease_x(z), .2), 0, 1.05)
    return _ledge(z) + .045 * (1 - t ** 1.6)


def slope(x, z):
    """The slope behind the hatches, down to the rail across the transom, which is crowned."""
    t = (np.asarray(z, float) - BREAK) / (STERN - BREAK)
    end = 1.200 + .066 * (1 - (np.asarray(x, float) / 1.155) ** 2)
    return ledge(x, BREAK) + (end - ledge(x, BREAK)) * t


def _smooth_min(a, b, r):
    d = (a - b) / 2
    return (a + b) / 2 - np.sqrt(d * d + r * r) + r


def top(x, z):
    """Height of everything inboard of the crease. Under the cockpit it only joins front and back."""
    x, z = np.broadcast_arrays(np.abs(np.asarray(x, float)), np.asarray(z, float))
    f = foredeck(x, z)
    front = f + _bend(cabin(x, z) - f, .022)
    back = np.where(z > BREAK - .2, _smooth_min(ledge(x, np.minimum(z, BREAK + .3)), slope(x, z), .0022), ledge(x, z))
    w = fade(1.35, 2.0, z)
    return np.where(z < 1.35, front, np.where(z > 2.0, back, front * (1 - w) + back * w))


def crease(z):
    """(x, y) of the edge between side and deck."""
    x = crease_x(z)
    return np.stack(np.broadcast_arrays(x, top(x, z)), -1)


def deck_surface(u, z):
    """Side and deck as one surface: u = 0 at the rail, 1 at the crease, 2 at the centreline."""
    u, z = np.broadcast_arrays(np.asarray(u, float), np.asarray(z, float))
    s, xc = sheer(z), crease_x(z)
    r = _corner(z)                              # rounding of the crease, soft on the foredeck, 9 mm on the cabin
    x_in = xc * np.clip(2 - u, 0, 1)
    y_in = top(x_in, z)
    # The face of the side is ruled from the rail to the crease. On the foredeck there is no side: follow the deck.
    k = np.clip(u, 0, 1)
    hollow = .022 * fade(.35, .95, z) * (1 - fade(2.3, 3.3, z))       # beside the cockpit the side stands on a small ledge
    x_out = s[..., 0] + (xc - s[..., 0]) * k - hollow * k / .2 * np.exp(1 - k / .2) * (1 - k) ** .5
    ruled = s[..., 1] + (top(xc, z) - s[..., 1]) * k
    has = fade(-.35, .16, z)
    y_out = np.where(has > 0, foredeck(x_out, np.minimum(z, .4)) * (1 - has) + ruled * has, foredeck(x_out, z)) if np.ndim(z) else ruled
    P = np.stack([np.where(u < 1, x_out, x_in), np.where(u < 1, y_out, y_in), z], -1)
    # Round the crease: across a strip of +/- h in u the section is a quadratic curve through both tangents.
    h = r / np.maximum(s[..., 0] - xc, .02)
    h = np.minimum(h, .45)
    hi = r / np.maximum(xc, .1)
    v = np.where(u < 1, (u - 1) / h, (u - 1) / hi)
    on = (np.abs(v) < 1) & (has > .02)
    if on.any():
        ka, xb = 1 - h, xc * (1 - hi)
        A = np.stack([s[..., 0] + (xc - s[..., 0]) * ka - hollow * ka / .2 * np.exp(1 - ka / .2) * (1 - ka) ** .5, s[..., 1] + (top(xc, z) - s[..., 1]) * ka], -1)
        A[..., 1] = np.where(has < 1, foredeck(A[..., 0], np.minimum(z, .4)) * (1 - has) + A[..., 1] * has, A[..., 1])
        B = np.stack([xb, top(xb, z)], -1)
        M = np.stack([xc, top(xc, z)], -1)
        t = ((v + 1) / 2)[..., None]
        Q = A * (1 - t) ** 2 + 2 * M * t * (1 - t) + B * t * t
        P[..., :2] = np.where(on[..., None], Q, P[..., :2])
    return P


def _corner(z):
    return .010 + .05 * (1 - fade(-.3, .5, z))


def deck_u(x, z):
    """u of a plan position inboard of the crease."""
    return 2 - np.asarray(x, float) / crease_x(z)


RIB_X, RIB_WIDTH, RIB_HEIGHT = .638, .036, .012      # two moulded ribs along the foredeck
RIB_ENDS = (-4.82, -.03)

# ---- cowl -----------------------------------------------------------------------------------------

APEX = np.array([0, 2.084, 1.102])              # top edge at the centreline: 207, 064, 149
CORNER = np.array([1.048, 2.010, 1.242])        # top edge at the corner: six photos
FOOT = np.array([1.076, 1.854, 1.081])          # lower edge at the corner
WING = np.array([1.088, 1.734, 2.098])          # aft end of the wing, on the crease: five photos
_front, _aft = np.linalg.norm(CORNER - APEX), np.linalg.norm(WING - CORNER)
CREST_CORNER, CREST_END = float(_front), float(_front + _aft)


def crest(s):
    """Top edge of the navy cowl (x, y, z). s = 0 at the centreline, CREST_CORNER at the corner, CREST_END on the deck.
    The corner has a radius of 25 mm."""
    s = np.asarray(s, float)
    a = APEX + (CORNER - APEX) * (np.minimum(s, CREST_CORNER) / _front)[..., None]
    b = CORNER + (WING - CORNER) * ((s - CREST_CORNER) / _aft)[..., None]
    p = np.where((s < CREST_CORNER)[..., None], a, b)
    r = .025
    t = np.clip((s - CREST_CORNER + r) / (2 * r), 0, 1)[..., None]
    p0, p2 = CORNER + (APEX - CORNER) / _front * r, CORNER + (WING - CORNER) / _aft * r
    q = p0 * (1 - t) ** 2 + 2 * CORNER * t * (1 - t) + p2 * t * t
    return np.where((np.abs(s - CREST_CORNER) < r)[..., None], q, p)


def cowl_low(s):
    """Lower edge of the cowl on cabin and side, paired with crest(s)."""
    s = np.asarray(s, float)
    k = np.minimum(s, CREST_CORNER) / _front
    x = FOOT[0] * k
    y, z = cowl_foot(x)
    a = np.stack([x, y, z], -1)
    t = np.clip((s - CREST_CORNER) / _aft, 0, 1)
    z = FOOT[2] + (WING[2] - FOOT[2]) * t
    c = crease(z)
    b = np.stack([c[..., 0], c[..., 1], z], -1)
    return np.where((s < CREST_CORNER)[..., None], a, b)


FLAP = {'x': (.518, .864), 'chord': .112, 'raised': 78.}      # one per side, hinged on the crest, degrees when raised

# ---- hatches and engine boxes ----------------------------------------------------------------------

HATCH = {'front': 3.394, 'aft': 5.818, 'corner_f': 1.034, 'corner_a': 1.001}        # shut line, starboard hatch
BOX = {'front': 3.884, 'aft': 5.708, 'in_top': .078, 'in_low': .050, 'out_f': .893, 'out_a': .876, 'flare': .032, 'panel': 3.500}
_box_top = lambda z: 1.787 + (1.647 - 1.787) * (np.asarray(z, float) - 3.84) / (5.70 - 3.84)


def box_top(z):
    """Height of the flat lids over the engines. In front of BOX['front'] the window panel falls to the hatch deck."""
    return _box_top(z)


def box_out(z):
    """Outer edge of a lid."""
    return np.interp(z, [BOX['front'], BOX['aft']], [BOX['out_f'], BOX['out_a']])


# Windows: front panel in (x, share of the panel from the lid down), aft face in (x, y).
WINDOW_FRONT = np.array([(.140, .10), (.100, .82), (.832, .82), (.860, .60), (.846, .10)])
WINDOWS_AFT = np.array([[(.511, 1.497), (.511, 1.622), (.852, 1.612), (.856, 1.485)], [(.128, 1.507), (.134, 1.631), (.461, 1.628), (.463, 1.498)]])

# ---- transom hardware, all measured ----------------------------------------------------------------

EXHAUSTS = np.array([(-.623, 1.327, 6.346), (-.224, 1.347, 6.310), (-.016, 1.342, 6.347), (.553, 1.327, 6.318)])   # tip centres
PANEL = {'front': 5.905, 'half_front': .765, 'half_aft': .781}         # black exhaust panel on the slope
DRIVES = .23                                    # swivel caps at -0.244 and +0.221 (387, 439)
SWIVEL = np.array([0, .970, 6.343])

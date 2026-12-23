"""The shape of the DAC F1 tunnel boat (Team Vietnam 1, 2024): every surface as a function. No meshes here.

exterior.py builds the skin from it, helm.py can fit glass, liner and dash to it:

    import sys, hz; sys.path.insert(0, str(hz.paths.TOOLS / 'fleet' / 'f1')); import shape
    shape.body(a, z)        centre hull, canopy and spine. a: direction seen from the axis, 0 = outboard, pi/2 = up
    shape.on_body(y, z)     half breadth x of canopy and flank at a height and station
    shape.crest(z)          height of the centreline
    shape.SCREEN, WINDOW, SEAM, HATCH    closed outlines on the outer skin as (a, z), feed them to body() or kf.skin:
                            glass openings (outer edge of the black gasket), foot of the red canopy module, roof hatch.
                            SCREEN, SEAM and HATCH cross the centreline and contain both sides, WINDOW is starboard
    shape.angle(P)          points on the skin to (a, z)
    shape.deck(x, z)        height of the sponson deck
    shape.floor(x, z)       underside of the centre hull and roof of the tunnel (the sole must stay above it)

Hull-local metres, starboard half (x >= 0). Source: twelve photos calibrated together (cameras.json), the flanks and the
spine from 1783 points matched between nine photos (fitted.json). The boat is thinner than the KEEL 41 model: the deck
edge lies 0.10 to 0.15 m lower, and the sponsons end at z = 2.05 while only the centre hull reaches the engine at 2.6.
"""
import json
from pathlib import Path

import numpy as np

from kf import fair
from kf.fair import batten, fade, pchip, spline

LENGTH, BEAM = 5.2, 2.20
_T = json.loads((Path(__file__).parent / 'fitted.json').read_text(encoding='utf8'))


def _line(text, tolerance=.003):
    r = np.array([[float(v) for v in row.split()] for row in text.strip().splitlines()])
    return batten(r[:, 0], r[:, 1:], tolerance)


def smax(a, b, r):
    """Larger of two distances, the corner rounded over about r metres."""
    return (a + b) / 2 + np.sqrt((a - b) ** 2 / 4 + r * r)


def smin(a, b, r):
    return (a + b) / 2 - np.sqrt((a - b) ** 2 / 4 + r * r)


# ---- stations -------------------------------------------------------------------------------------

TIP = np.array([.738, .3225, -2.600])       # front end of a sponson
CAP = -2.075                                # joint of the bolted red sponson nose
NOSE_CAP = -2.045                           # joint of the bolted nose of the centre hull
NOSE = -2.513
WING_IN, WING_OUT = (.215, -1.985), (.700, -1.665)      # leading edge of the bridge, at the centre hull and at the sponson
TAIL = 2.262                                # aft end of the engine cover at the top
STERN = 2.600


# ---- sponson --------------------------------------------------------------------------------------

# Outer deck edge: hand traces in seven photos, x limited by the lower edge of the red band.
edge = _line('''
    -2.600  .7560 .3240
    -2.450  .8480 .3215
    -2.200  .9560 .3175
    -1.900  1.0330 .3105
    -1.500  1.0850 .3010
    -1.000  1.1020 .2945
    -0.400  1.1040 .2880
     0.300  1.1035 .2775
     1.000  1.1020 .2655
     1.600  1.1010 .2550
     2.050  1.1000 .2455''', .002)
band = _line('''
    -2.075  .9180 .2740
    -1.800  .9840 .2590
    -1.500  1.0400 .2440
    -1.100  1.0800 .2280
    -0.600  1.0960 .2140
     0.000  1.1010 .2000
     0.600  1.1030 .1880
     1.200  1.1040 .1760
     1.700  1.1040 .1660
     2.080  1.1030 .1580''', .002)
chine = _line('''
    -2.075  .8660 .2430
    -1.800  .9120 .1960
    -1.500  .9570 .1510
    -1.200  .9860 .1090
    -0.800  .9880 .0850
    -0.300  .9780 .0750
     0.300  .9740 .0680
     0.900  .9750 .0600
     1.500  .9690 .0520
     2.080  .9620 .0420''', .003)
keel_y = _line('''
    -2.075  .1870
    -1.700  .1140
    -1.320  .0500
    -1.020  .0290
    -0.690  .0135
    -0.360  .0040
     0.000  .0005
     0.400  .0000
     1.000  .0000
     2.080  .0000''', .003)
KEEL_X = .715           # inner corner of the running pad
PAD = .055              # its breadth
STEPS = ((-1.32, .007), (1.05, .009))       # cross steps of the bottom: station at the keel, height


def keel(z):
    z = np.asarray(z, float)
    return KEEL_X + .040 * fade(-1.5, -2.075, z), keel_y(z)[..., 0]


# Tunnel side of a sponson: a small ledge above the pad and the knuckle where the wall turns into the roof.
ledge_y = _line('''
    -2.075  .2110
    -1.580  .1620
    -1.100  .1350
    -0.140  .1000
     0.840  .0760
     2.080  .0650''', .003)
knuckle_y = _line('''
    -1.660  .2840
    -0.620  .2500
     0.355  .2090
     1.340  .1840
     2.150  .1700''', .003)


# ---- deck -----------------------------------------------------------------------------------------

# Slope of the outer deck and its height near the centre hull (plug, stickers, trailing edge, fillet line in 033 and 215).
_slope = pchip([-2.6, -2.3, -2.075, -1.83, -1.2, -.6, .66, 1.09, 1.5, 2.1], [.16, .19, .22, .27, .34, .365, .36, .34, .30, .20])
inner_y = _line('''
    -2.000  .4050
    -1.900  .4220
    -1.700  .4400
    -1.500  .4480
    -1.070  .4520
    -0.700  .4480
    -0.360  .4370
     0.120  .4110
     0.800  .3700
     1.400  .3380
     1.750  .3150
     2.150  .2890''', .003)
# Upper edge of the riser that carries the lettering, going over into the inner edge of the sponson nose.
riser_y = _line('''
    -2.600  .3500
    -2.530  .3640
    -2.310  .3985
    -2.075  .4240
    -1.820  .4420
    -1.590  .4580
    -1.345  .4740
    -1.100  .4870
    -0.850  .4950
    -0.590  .4985
    -0.300  .4950''', .003)
RISER = (.733, .772)        # x of its upper and lower edge
RISER_END = (-.605, -.505)  # it ends in a ramp


def outer_deck(x, z):
    """The deck without the raised bridge: rising inboard from the edge, then levelling out towards the centre hull."""
    e, z = edge(z), np.asarray(z, float)
    run = np.maximum(e[..., 0] - x, 0)
    rise = _slope(z) * run
    top = np.maximum(inner_y(np.maximum(z, -1.9))[..., 0] - e[..., 1], .02)
    # Bends towards the level near the centre hull. rise and top meet asymptotically.
    return e[..., 1] + rise / (1 + (rise / top) ** 3.2) ** (1 / 3.2)


def bridge(x, z):
    """Upper surface of the bridge between riser and centre hull, dished between both edges."""
    z = np.asarray(z, float)
    t = np.clip((x - .36) / (RISER[0] - .36), 0, 1)
    a, b = inner_y(z)[..., 0], riser_y(z)[..., 0]
    return a + (b - a) * (t ** 2 * (3 - 2 * t)) * .75 + (b - a) * t * .25


def deck(x, z):
    x, z = np.broadcast_arrays(np.abs(np.asarray(x, float)), np.asarray(z, float))
    low, high = outer_deck(x, z), bridge(x, z)
    across = 1 - fade(*RISER, x)
    along = 1 - fade(*RISER_END, z)
    nose = np.maximum(1 - np.maximum(z - leading(x), 0) / .20, 0) ** 2.5 * (1 - fade(.655, .715, x))
    return low + (high - low) * across * along - .058 * nose


def leading(x):
    """Station of the leading edge of the bridge at half breadth x."""
    return np.interp(x, [.10, WING_IN[0], .274, .38, .512, .62, WING_OUT[0], .80], [-2.00, WING_IN[1], -1.945, -1.856, -1.762, -1.705, WING_OUT[1], -1.60])


def trailing(x):
    """Station of the aft edge of the deck at half breadth x (side view 023 crossed with 215 and 025)."""
    return _trail(x)


_trail = pchip([.10, .33, .46, .58, .70, .80, .90, 1.01, 1.10, 1.2], [2.138, 2.142, 2.144, 2.141, 2.134, 2.117, 2.100, 2.083, 2.050, 2.02])


# ---- tunnel ---------------------------------------------------------------------------------------

_roof = _line('''
    -1.990  .3260
    -1.700  .3120
    -1.100  .2880
    -0.200  .2520
     0.500  .2260
     1.300  .2020
     2.150  .1790''', .003)
_pod = _line('''
    -2.513  .3650
    -2.350  .3420
    -2.050  .2900
    -1.700  .2620
    -1.100  .2350
    -0.200  .2120
     0.800  .1930
     1.600  .1840
     2.600  .1780''', .003)
POD_X = .200


def pod_bottom(z):
    return _pod(z)[..., 0]


def floor(x, z):
    """Roof of the tunnel with the lower centre hull in the middle."""
    x, z = np.abs(np.asarray(x, float)), np.asarray(z, float)
    a, b = _roof(z)[..., 0], pod_bottom(z)
    half = np.minimum(POD_X, on_flank(.36, z) - .02)
    return a + (b - a) * (1 - fade(half - .035, half + .02, x))


# ---- centre hull, canopy, spine -------------------------------------------------------------------

_flank = fair.Curve(-2.45, 2.62, np.array(_T['flank']).T)
_shoulder = spline(_T['ZH'], np.stack([_T['hc'], _T['g']], 1))
_upper = spline(_T['ZU'], np.stack([_T['uc'], _T['q'], _T['k']], 1))
R_SHOULDER, R_LEDGE = .028, .020


def on_flank(y, z):
    """Half breadth of the side of the centre hull below the shoulder."""
    c, t = _flank(np.asarray(z, float)), (np.asarray(y, float) - .58) / .2
    return c[..., 0] + c[..., 1] * t + c[..., 2] * t * t


def _side(x, y, c):
    t = (y - .58) / .2
    slope = (c[..., 1] + 2 * c[..., 2] * t) / .2
    return (x - (c[..., 0] + c[..., 1] * t + c[..., 2] * t * t)) / np.sqrt(1 + slope ** 2)


def _top(x, y, c):
    return (y - c[..., 0] + c[..., 1] * x * x) / np.sqrt(1 + (2 * c[..., 1] * x) ** 2)


def _dome(x, y, c):
    """Canopy and spine: x^2 = q d / (1 + k d) at a depth d under the crest."""
    d, q, k = c[..., 0] - y, np.exp(c[..., 1]), np.maximum(c[..., 2], 0)
    n = 1 + k * np.maximum(d, 0)
    x2, slope = np.where(d > 0, q * d / n, q * d), np.where(d > 0, q / n ** 2, q)
    return (x * x - x2) / np.sqrt(4 * x * x + slope ** 2 + 1e-6)


# Air duct on the engine cover: a hood over the spine that runs out aft around the engine. Top, half breadth, foot.
_hood = _line('''
    1.300  1.1760 .1340 .8300
    1.420  1.1710 .1340 .8280
    1.510  1.1605 .1335 .8240
    1.685  1.1260 .1310 .8150
    1.800  1.1050 .1290 .8080
    1.917  1.0860 .1260 .8000
    2.033  1.0760 .1220 .7900
    2.150  1.0680 .1160 .7800
    2.300  1.0640 .1080 .7700
    2.620  1.0500 .0950 .7400''', .003)


def _hooded(x, y, c, z):
    top, foot = c[..., 0], c[..., 2]
    # Under the name plate the side draws in a little before it meets the flank.
    half = c[..., 1] - .012 * fade(.95, .87, y) * (1 - fade(1.45, 1.85, z))
    r = np.minimum((top - foot) / 2, c[..., 1])       # round arch above, upright sides below
    rise = np.maximum(y - (top - r), 0)
    return (np.sqrt((x / half) ** 2 + (rise / r) ** 2) - 1) * np.minimum(half, r)


def section(z, hood=False):
    """The skin at stations z as a function (x, y) -> signed distance. Everything that depends on z is read once."""
    z = np.asarray(z, float)
    side, top, under = _flank(z), _shoulder(np.minimum(z, 2.3)), pod_bottom(z)
    over = _hood(z) if hood else _upper(np.clip(z, _T['ZU'][0], _T['ZU'][-1]))

    def field(x, y):
        x = np.abs(x)
        low = smax(_side(x, y, side), _top(x, y, top), R_SHOULDER)
        out = smin(low, _hooded(x, y, over, z), .018 + .020 * fade(1.45, 1.9, z)) if hood else smin(low, _dome(x, y, over), R_LEDGE)
        return smax(out, under - y, .014)
    return field


def solid(x, y, z, hood=False):
    """Signed distance (about, metres) to the skin of centre hull, canopy and spine. Negative inside."""
    return section(z, hood)(x, y)


def _nose_round(z):
    """Shrinks the sections of the centre hull to a blunt end over the last centimetres."""
    s = np.clip((NOSE + .05 - z) / .05, 0, 1)
    return np.sqrt(np.maximum(1 - s ** 2, 0))


def axis(z):
    """Height of the axis from which body() looks outwards."""
    return _axis(z)


_axis = pchip([-2.52, -2.2, -1.9, -1.4, -.9, -.3, .6, 1.4, 2.0, 2.6], [.378, .44, .47, .56, .62, .62, .60, .58, .50, .36])


def _ray(a, z, hood=False, reach=.95):
    a, z = np.broadcast_arrays(np.asarray(a, float), np.asarray(z, float))
    shape, a, z = a.shape, a.ravel(), z.ravel()
    c, s, y0 = np.cos(a), np.sin(a), axis(z)
    # First crossing on a coarse walk outwards, then bisection.
    r = np.linspace(.004, reach, 60)
    field = section(z, hood)
    F = np.stack([field(c * q, y0 + s * q) for q in r], 1)
    i = np.argmax(F > 0, 1)
    lo, hi = r[np.maximum(i - 1, 0)], r[i]
    for _ in range(34):
        mid = (lo + hi) / 2
        out = field(c * mid, y0 + s * mid) > 0
        lo, hi = np.where(out, lo, mid), np.where(out, mid, hi)
    d = (lo + hi) / 2
    return np.stack([c * d, y0 + s * d, z], -1).reshape(*shape, 3)


def body(a, z):
    """Skin of centre hull, canopy and spine in direction a (radians, 0 outboard, pi/2 up, -pi/2 down)."""
    z = np.asarray(z, float)
    return _blunt(_ray(a, np.maximum(z, NOSE + .05)), z)


def aft_body(a, z):
    """The same behind the front edge of the air duct."""
    return _ray(a, z, True)


def _blunt(p, z):
    """Closes the nose: sections shrink towards the axis like a flat ellipsoid."""
    k = _nose_round(np.broadcast_to(z, p.shape[:-1]))
    c = np.stack([np.zeros(k.shape), axis(np.broadcast_to(z, k.shape)), np.broadcast_to(z, k.shape)], -1)
    out = c + (p - c) * k[..., None]
    out[..., 2] = z
    return out


def on_body(y, z, hood=False):
    """Half breadth of the skin at a height and station."""
    y, z = np.broadcast_arrays(np.asarray(y, float), np.asarray(z, float))
    lo, hi, field = np.zeros(y.shape), np.full(y.shape, .7), section(z, hood)
    for _ in range(40):
        mid = (lo + hi) / 2
        out = field(mid, y) > 0
        lo, hi = np.where(out, lo, mid), np.where(out, mid, hi)
    return (lo + hi) / 2


def crest(z):
    """Height of the skin on the centreline."""
    return body(np.full(np.shape(z), np.pi / 2), z)[..., 1]


# ---- outlines on the canopy -----------------------------------------------------------------------

def angle(P):
    """Points (x, y, z) near the skin of the centre hull to surface coordinates (a, z)."""
    P = np.asarray(P, float)
    return np.stack([np.arctan2(P[..., 1] - axis(P[..., 2]), P[..., 0]), P[..., 2]], -1)


def onto(P, h=1e-5):
    """Points near the skin moved along the normal until they lie on it."""
    P = np.array(P, float)
    for _ in range(6):
        f = solid(*P.T)
        g = np.stack([(solid(*(P + d).T) - solid(*(P - d).T)) / 2 / h for d in np.eye(3) * h], 1)
        P = P - g * (f / np.maximum((g * g).sum(1), 1e-9))[:, None]
    return P


def _loop(points, radius, step=.03):
    """Starboard half of a loop that crosses the centreline (first and last point on it), to a closed loop in (a, z)."""
    q = angle(onto(fair.densify(fair.rounded(np.array(points, float), radius, closed=False), step)))
    q[0, 0] = q[-1, 0] = np.pi / 2
    return np.vstack([q, (q[1:-1] * [-1, 1] + [np.pi, 0])[::-1]])


# Seen through f1vn-265 and f1-023, met with the skin. x, y, z
WINDOW = angle(onto(fair.densify(fair.rounded(
    [(.2455, 1.0660, -.457), (.257, 1.0715, -.711), (.1905, 1.0810, -1.028), (.2495, .9115, -1.160), (.2985, .9115, -.790), (.2885, .9120, -.590),
     (.2770, .9450, -.540)], [.020, 0, .014, .028, 0, .06, .10]), .02, closed=True)))
SCREEN = _loop([(0, 1.0815, -1.1015), (.100, 1.0835, -1.084), (.172, 1.0825, -1.036), (.2405, .9125, -1.170), (.205, .9125, -1.250), (.150, .9135, -1.303),
                (.080, .914, -1.337), (0, .9145, -1.3495)], [0, .1, .016, .026, .1, .15, .2, 0], .02)
SEAM = _loop([(0, .8655, -1.4285), (.100, .8655, -1.4150), (.187, .866, -1.3690), (.252, .866, -1.3030), (.300, .8665, -1.1790), (.320, .867, -1.0600),
              (.324, .867, -.8740), (.313, .869, -.6600), (.300, .8705, -.5150), (.282, .898, -.4770), (.2745, .932, -.4745), (.2705, .9445, -.4690), (.2655, .9545, -.4470),
              (.2415, 1.030, -.4050), (.2275, 1.070, -.3910), (.2170, 1.0965, -.3890), (.2085, 1.1045, -.3690), (.180, 1.158, -.3400), (.140, 1.208, -.3100),
              (.062, 1.268, -.2820), (0, 1.283, -.2720)],
             [0, .2, .2, .2, .15, .1, .2, .2, .06, .02, .010, .010, .02, .1, .02, .008, .010, .1, .1, .1, 0])
HATCH = _loop([(0, 1.134, -1.0330), (.128, 1.129, -.9980), (.200, 1.122, -.9000), (.2375, 1.116, -.7500), (.242, 1.110, -.6270), (.231, 1.109, -.5090),
               (.218, 1.121, -.4510), (.195, 1.153, -.4020), (.147, 1.216, -.3650), (.068, 1.274, -.3390), (0, 1.290, -.3290)],
              [0, .1, .1, .2, .2, .1, .1, .1, .1, .1, 0])


# Aft edge of the engine cover and of the tray beside the engine, from the top of the centreline down (x, y, z).
TAIL = np.array([(0, 1.0648, 2.264), (.040, 1.058, 2.263), (.076, 1.037, 2.255), (.100, 1.010, 2.228), (.112, .985, 2.178), (.117, .960, 2.148), (.119, .930, 2.139),
                 (.119, .890, 2.150), (.120, .800, 2.185), (.127, .717, 2.219), (.147, .648, 2.246), (.160, .585, 2.268), (.163, .555, 2.288), (.162, .537, 2.325),
                 (.158, .526, 2.395), (.152, .517, 2.487), (.145, .508, 2.585)])
TRANSOM = ((.505, 2.600), (.178, 2.494))        # its upper and lower edge (y, z)


def lip(y):
    """Station of the front edge of the air duct at a height."""
    return HOOD + .042 * np.clip((1.171 - np.asarray(y, float)) / (1.171 - .885), 0, 1)

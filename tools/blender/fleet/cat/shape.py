"""The shape of the MTI 340X: every line of hull, deck and coaming as a function. No meshes here.

exterior.py builds the skin from it, helm.py can fit glass, liner and seats to it:

    import sys, hz; sys.path.insert(0, str(hz.paths.TOOLS / 'fleet' / 'cat')); import shape
    shape.crest(s)      inner upper edge of the black coaming, s = 0 at the bow end .. 1 at the tail, starboard
    shape.band(t, s)    the outer face of the coaming, t = 0 on the deck .. 1 on the crest
    shape.deck(x, z)    height of the silver deck
    shape.sundeck(x, z) height of the EVA deck behind the seats
    shape.glass_foot(s) lower edge of the windscreen on the band

Hull-local metres, starboard half (x >= 0). Source: nine photos calibrated together (cameras.json). The comment behind a
table names what was marked. Everything under the chine is an estimate that follows the KEEL 41 hull and the pressure
shell, because no photo shows it.
"""
import numpy as np

from kf import fair
from kf.fair import batten, fade, pchip

LENGTH, BEAM = 10.3632, 3.048
# The photos give 3.11 m over the rub rail when tip to transom is 10.363 m. The maker says 3.048 m, rail included.
WIDE = .974


def _table(text):
    return np.array([[float(v) for v in r.split()] for r in text.strip().splitlines()])


def _line(text, tolerance=.004):
    """Table of z, x, y to a fair curve z -> (x, y)."""
    r = _table(text)
    return batten(r[:, 0], r[:, 1:] * [WIDE, 1], tolerance)


def _height(text, tolerance=.006):
    r = _table(text)
    return batten(r[:, 0], r[:, 1], tolerance)


# ---- hull lines -----------------------------------------------------------------------------------

# Hull to deck joint, the bright rail along the side. x: outline in cat2-030, y: mean of cat2-041 and cat2-011.
joint = _line('''
    -4.85  1.216 .818
    -4.44  1.311 .841
    -3.928 1.4055 .874
    -3.415 1.4655 .905
    -2.903 1.5055 .931
    -2.391 1.5325 .950
    -1.623 1.550 .964
    -0.600 1.556 .9575
    0.428  1.555 .929
    1.456  1.5465 .8795
    2.490  1.535 .807
    3.528  1.523 .716
    4.570  1.514 .615
    5.200  1.510 .558''')

# Nose of a sponson: the lower edge of the bevel runs from the sharp tip to the start of the joint.
TIP = np.array([.874 * WIDE, .794, -5.1816])
TIP_OUT = np.array([1.216 * WIDE, .818, -4.85])
TIP_TOP = np.array([.894 * WIDE, .868, -5.082])     # upper inner corner of the bevel, on the deck
_nose = np.cross(TIP_OUT - TIP, TIP_TOP - TIP)
_nose /= np.linalg.norm(_nose) * (1 if _nose[2] < 0 else -1)


def nose(P):
    """Signed distance to the bevel plane, positive in front of it."""
    return (np.asarray(P) - TIP) @ _nose


_chine_y = _height('''
    -4.850 .818
    -4.500 .690
    -4.117 .600
    -3.264 .437
    -2.202 .328
    -1.293 .286
    -0.446 .256
    0.350  .239
    1.360  .222
    2.870  .217
    3.667  .209
    4.432  .199
    5.200  .185''', .004)
_flare = pchip([-4.85, -4.5, -4.1, -3.3, -2.2, -1.3, 0, 1.4, 5.2], [0, .034, .056, .068, .07, .066, .06, .058, .060])


def chine(z):
    """Outer lower corner of the topside. In front of TIP_OUT it follows the lower edge of the nose."""
    z = np.asarray(z, float)
    f = np.clip((z - TIP[2]) / (TIP_OUT[2] - TIP[2]), 0, 1)[..., None]
    on_nose = TIP[:2] + (TIP_OUT[:2] - TIP[:2]) * f
    aft = np.stack([joint(z)[..., 0] - _flare(z), _chine_y(z)], -1)
    return np.where((z < TIP_OUT[2])[..., None], on_nose, aft)


# Lowest line of a sponson. Outline against the water and the lift in cat2-041, aft of 0 the datum.
keel_y = _height('''
    -5.1816 .794
    -4.889 .612
    -4.650 .520
    -4.403 .441
    -4.117 .357
    -3.912 .305
    -3.416 .200
    -3.117 .150
    -2.716 .092
    -2.202 .046
    -1.900 .029
    -1.400 .013
    -0.900 .005
    -0.446 .002
    0.350  .000
    2.000  .000
    3.600  .000
    5.200  .000''', .006)

# Tunnel wall under the deck: inner edge of the sponson deck in cat2-030 up to the bridge, the pressure shell behind it.
wall_x = pchip([-5.1816, -4.951, -4.709, -4.642, -4.437, -4.232, -4.10, -3.3, -2.5, -1.4, -.2, 1.07, 2.6, 3.8, 5.2],
               [.8513, .8425, .8337, .824, .7656, .6954, .640, .628, .615, .604, .610, .617, .635, .652, .665])
roof_y = _height('''
    -4.260 .868
    -4.040 .812
    -3.320 .748
    -2.511 .690
    -1.435 .627
    -0.219 .560
    0.400  .518
    1.066  .508
    2.591  .500
    3.787  .478
    5.182  .455
    5.640  .435''', .006)

# Shallow steps of the running surface (estimate): station, height.
STEPS = ((.92, .020), (2.72, .020))


def step_lift(z):
    """How far the bottom sits above the keel line behind a step. It comes back to zero over 1.5 m."""
    z = np.asarray(z, float)
    return sum(h * np.where(z >= s, 1 - fade(s + .1, s + 1.6, z), 0) for s, h in STEPS)


# ---- deck -----------------------------------------------------------------------------------------

# Heights along four lines: centre, 0.45, 0.73 of the way out, and where the round shoulder begins.
_centre = _height('''
    -5.19  .845
    -4.70  .905
    -4.44  .934
    -3.966 .978
    -3.40  1.030
    -2.781 1.079
    -2.506 1.097
    -2.376 1.106
    -1.80  1.140
    -1.114 1.172
    -0.844 1.183
    -0.392 1.191
    0.500  1.186
    1.500  1.170
    2.830  1.140
    3.690  .985
    4.480  .800
    5.000  .665
    5.660  .500''')
_inner = _height('''
    -5.19  .850
    -4.93  .884
    -4.44  .940
    -3.93  .972
    -3.417 1.019
    -2.905 1.060
    -2.184 1.110
    -1.776 1.130
    -1.023 1.160
    -0.300 1.178
    0.500  1.175
    1.500  1.150
    2.830  1.142
    3.500  1.030
    4.050  .905
    4.600  .770
    5.200  .612
    5.660  .500''')
_blade = _height('''
    -5.19  .852
    -4.934 .896
    -4.696 .920
    -4.440 .944
    -3.928 .972
    -3.416 1.008
    -2.905 1.053
    -2.184 1.106
    -1.605 1.126
    -0.854 1.153
    -0.300 1.160
    0.300  1.152
    0.770  1.133
    1.300  1.090
    1.720  1.060
    2.000  1.088
    2.350  1.132
    2.720  1.150
    3.050  1.116
    3.515  1.034
    4.091  .899
    4.600  .768
    5.200  .608
    5.660  .500''')
_edge = _height('''
    -5.19  .815
    -4.85  .866
    -4.697 .884
    -4.441 .908
    -3.929 .942
    -3.417 .980
    -2.905 1.020
    -2.475 1.056
    -2.185 1.076
    -1.600 1.098
    -0.854 1.117
    -0.367 1.120
    0.300  1.112
    0.770  1.096
    1.040  1.080
    1.322  1.062
    1.517  1.050
    1.720  1.043
    2.000  1.068
    2.320  1.118
    2.650  1.146
    2.850  1.138
    3.173  1.086
    3.517  1.022
    4.091  .888
    4.356  .824
    4.700  .738
    5.200  .604''', .007)
_soft = pchip([-5.19, -4.85, -4.0, -2, 0, 2, 3, 4.2, 4.8, 5.2], [.11, .13, .155, .175, .175, .165, .16, .155, .125, .085])  # round shoulder


def shoulder_start(z):
    return joint(z)[..., 0] - _soft(z)


# Creases of the foredeck: the bridge lies lower than the sponsons and meets them in two facets that fade out aft.
_plan = lambda text: _line(text)
crease_a = _plan('-4.2 .540 0\n-4.119 .547 0\n-3.929 .574 0\n-3.417 .617 0\n-2.905 .664 0\n-2.379 .707 0\n-2.0 .735 0')
crease_b = _plan('-4.2 .683 0\n-3.929 .705 0\n-3.417 .737 0\n-2.905 .763 0\n-2.44 .787 0\n-2.0 .806 0')
crease_c = _plan('-4.8 .857 0\n-4.442 .850 0\n-3.93 .848 0\n-3.417 .846 0\n-2.905 .842 0\n-2.44 .838 0\n-2.0 .834 0')
CREASE_END = -2.15


def _drop(z):
    """Depth of the bridge below the sponson decks."""
    return .050 * np.clip((CREASE_END - np.asarray(z, float)) / (CREASE_END + 4.277), 0, 1.6) ** 1.35


def _bend(d, r):
    """max(d, 0) with a rounded corner of half width r."""
    return np.where(d > r, d, np.where(d < -r, 0, (d + r) ** 2 / (4 * r)))


def _relief(x, z):
    a, b, c = (f(z)[..., 0] for f in (crease_a, crease_b, crease_c))
    b, c = np.maximum(b, a + .02), np.maximum(c, a + .04)
    s1, s2 = .38 / (b - a), .62 / np.maximum(c - b, .02)
    rise = s1 * _bend(x - a, .004) + (s2 - s1) * _bend(x - b, .004) - s2 * _bend(x - c, .004)
    return -_drop(z) * (1 - rise)


# Engine bed: a flat plateau that stays level while the deck falls away towards the transom.
BED_OUT = ((1.074, 4.369), (1.312, 5.222), (1.408, 5.177))      # apex, top corner, low corner in plan (x, z)
BED_IN = ((.905, 4.485), (.710, 5.220), (.618, 5.183))


def _symmetric_weights():
    """Cardinal splines through the four deck lines, even about the centreline, so both halves meet tangent."""
    q = np.array([-1., -.73, -.45, 0, .45, .73, 1.])
    f = fair.spline(q, np.eye(7))

    def weights(t):
        v = f(t)
        return np.stack([v[..., 3], v[..., 2] + v[..., 4], v[..., 1] + v[..., 5], v[..., 0] + v[..., 6]], -1)
    return weights


_weights = _symmetric_weights()


def _base(x, z):
    """Deck without the engine bed, from the centre to the start of the shoulder."""
    Y = np.stack([_centre(z), _inner(z), _blade(z), _edge(z)], -1)
    return (_weights(np.clip(x / shoulder_start(z), 0, 1.0)) * Y).sum(-1)


def bed_edge(side, z, low=False):
    """x of the top edge of the engine bed, or of the foot of its facet."""
    (ax, az), (tx, tz), (lx, lz) = side
    t = (np.asarray(z, float) - az) / (tz - az)
    return (ax + ((lx if low else tx) - ax) * t) * WIDE


def _bed(x, z):
    top = .772 - .030 * (z - 4.68)
    y = top
    for side in (BED_OUT, BED_IN):
        x_top, x_low = bed_edge(side, z), bed_edge(side, z, True)
        run = np.where(np.abs(x_low - x_top) < 1e-3, 1e-3 * np.sign(side[2][0] - side[1][0]), x_low - x_top)
        fall = np.maximum(top - _base(np.clip(x_low, 0, None), z), 1e-3)
        y = np.minimum(y, top - fall * (x - x_top) / run)
    return np.where(z > 4.36, y, -1.)


def _smooth_max(a, b, r):
    d = (a - b) / 2
    return (a + b) / 2 + np.sqrt(d * d + r * r)


def deck(x, z):
    """Height of the silver deck at a plan position, from the centreline to the start of the shoulder."""
    x, z = np.broadcast_arrays(np.abs(np.asarray(x, float)), np.asarray(z, float))
    y = _base(x, z) + _relief(x, z)
    bed = _bed(x, z)
    return np.where(bed > y - .05, _smooth_max(y, bed, .003), y)


def deck_surface(u, z):
    """The deck as a surface: u = 0 at the joint, 1 at the start of the round shoulder, 2 at the centreline."""
    u, z = np.broadcast_arrays(np.asarray(u, float), np.asarray(z, float))
    j, e = joint(z), shoulder_start(z)
    y_e = deck(e, z)
    # Shoulder: a superellipse that leaves the deck in its own slope and stands upright on the joint.
    a = np.clip(1 - u, 0, 1) * np.pi / 2
    lean = .012 * np.clip((y_e - j[..., 1]) / .3, 0, 1)          # the high side at the hip leans in a little
    sx, cy = np.maximum(np.sin(a), 0) ** .86, np.maximum(np.cos(a), 0) ** .86
    slope = (_base(e, z) - _base(e - .01, z)) / .01
    x_s = e + (j[..., 0] - e) * sx - lean * cy * sx
    y_s = j[..., 1] + (y_e - j[..., 1]) * cy + slope * (x_s - e) * cy
    x_d = e * np.clip(2 - u, 0, 1)
    on = u < 1
    return np.stack([np.where(on, x_s, x_d), np.where(on, y_s, deck(x_d, z)), z], -1)


def deck_u(x, z):
    """u of a plan position inboard of the shoulder."""
    return 2 - np.asarray(x, float) / shoulder_start(z)


# Front edge of the deck: over the tunnel mouth from the centreline to the tip. x, z
mouth = np.array([(0, -4.277), (.179, -4.231), (.368, -4.180), (.542, -4.129), (.606, -4.1125), (.640, -4.113), (.668, -4.130),
                  (.688, -4.165), (.714, -4.232), (.786, -4.437), (.840, -4.622), (.850, -4.662), (.856, -4.709), (.865, -4.951),
                  (.869, -5.080), (.874, -5.1816)]) * [WIDE, 1]
# Rear edge: transom corner, engine bed, the swept notch, tail.
stern = np.array([(1.510, 5.188), (1.413, 5.188), (1.320, 5.236), (.716, 5.236), (.621, 5.190), (.560, 5.190), (.515, 5.209),
                  (.466, 5.258), (.385, 5.352), (.295, 5.450), (.233, 5.545), (.171, 5.636), (.120, 5.650), (0, 5.650)]) * [WIDE, 1]


# ---- coaming --------------------------------------------------------------------------------------

# Outer edge on the deck: cat2-030 with heights from 029, 011 and 036. x, z
_foot = np.array([(0, -.392), (.112, -.388), (.240, -.367), (.383, -.326), (.511, -.265), (.639, -.183), (.752, -.088), (.864, .024),
                  (.976, .152), (1.070, .296), (1.156, .457), (1.210, .601), (1.253, .769), (1.320, 1.037), (1.368, 1.325), (1.381, 1.520),
                  (1.376, 1.711), (1.350, 2.000), (1.306, 2.288), (1.266, 2.490), (1.130, 2.947), (.971, 3.394), (.851, 3.714),
                  (.726, 4.044), (.605, 4.372), (.485, 4.705), (.349, 5.035), (.238, 5.330), (.140, 5.600), (.120, 5.650)]) * [WIDE, 1]
# Inner upper edge, where the pad begins and later the ridge beside the sun deck. x, y, z
_crest = np.array([(0, 1.355, -.129), (.148, 1.354, -.126), (.320, 1.352, -.107), (.492, 1.352, -.067), (.645, 1.352, -.002),
                   (.798, 1.351, .090), (.932, 1.349, .204), (1.050, 1.344, .357), (1.146, 1.332, .530), (1.212, 1.319, .721),
                   (1.264, 1.304, .952), (1.292, 1.289, 1.220), (1.300, 1.270, 1.508), (1.279, 1.259, 1.796), (1.230, 1.270, 2.083),
                   (1.165, 1.325, 2.330), (1.105, 1.357, 2.530), (1.035, 1.345, 2.760), (.900, 1.280, 3.200), (.690, 1.120, 3.830),
                   (.500, .946, 4.378), (.318, .783, 4.906), (.160, .632, 5.402), (.110, .570, 5.610)]) * [WIDE, 1, 1]
# Lower edge of the glass on the band.
_glass = np.array([(0, 1.277, -.246), (.223, 1.279, -.239), (.433, 1.284, -.205), (.605, 1.287, -.138), (.758, 1.286, -.037),
                   (.912, 1.282, .110), (1.045, 1.271, .302), (1.150, 1.252, .520), (1.225, 1.230, .770), (1.285, 1.205, 1.050),
                   (1.325, 1.180, 1.330), (1.337, 1.165, 1.560), (1.318, 1.165, 1.830), (1.270, 1.195, 2.120), (1.200, 1.262, 2.350)]) * [WIDE, 1, 1]


def _along(points, tolerance):
    """Fair curve through plan or 3D points, parameter 0..1 by arc length, square to the centreline at the start."""
    p = np.asarray(points, float)
    s = fair.arc_length(p)
    q = p[1:7] * ([-1] + [1] * (p.shape[1] - 1))
    f = batten(np.r_[-s[6:0:-1], s], np.vstack([q[::-1], p]), tolerance, spans=46)
    return lambda t: f(np.asarray(t, float) * s[-1])


_foot_c, crest, glass_foot = _along(_foot, .004), _along(_crest, .006), _along(_glass, .005)


def foot(s):
    """Outer edge of the coaming on the deck, (x, y, z)."""
    p = _foot_c(s)
    x, z = np.maximum(p[..., 0], 0), p[..., 1]
    return np.stack([x, deck(x, z), z], -1)


def _match():
    """Pairs every crest parameter with the foot parameter straight across the band: by direction seen from inside the
    cockpit where the front fans out, by station where the sides run together."""
    s = np.linspace(0, 1, 241)
    c, f = crest(s), foot(s)
    angle = lambda p: np.arctan2(p[:, 0], -(p[:, 2] - 1.35))
    front = np.interp(angle(c), angle(f), s)
    aft = np.interp(c[:, 2], f[90:, 2], s[90:])
    w = fade(1.2, 2.2, c[:, 2])
    return batten(s, front * (1 - w) + aft * w, .003, spans=30)


_pair = _match()


def band(t, s):
    """Outer face of the black coaming: t = 0 on the deck, 1 on the crest, s along it from the bow to the tail."""
    t, s = np.broadcast_arrays(np.asarray(t, float), np.asarray(s, float))
    a, b = foot(np.clip(_pair(s), 0, 1)), crest(s)
    b = np.stack([np.maximum(b[..., 0], 0), b[..., 1], b[..., 2]], -1)
    # Nearly flat in front where the glass lies on it, full and round where it becomes the ridge of the sun deck.
    belly = .006 + .030 * fade(.45, .62, s) * (1 - fade(.80, 1.0, s) * .6)
    d = b - a
    out = np.stack([-d[..., 0], np.zeros(t.shape), -d[..., 2]], -1)
    flat = np.linalg.norm(out, axis=-1, keepdims=True)
    out = out / np.maximum(flat, 1e-9)
    size = np.maximum(np.linalg.norm(d, axis=-1), 1e-9)
    normal = out * (d[..., 1] / size)[..., None] + np.array([0, 1., 0]) * (flat[..., 0] / size)[..., None]
    return a + d * t[..., None] + normal * (belly * 4 * t * (1 - t))[..., None]


# ---- sun deck -------------------------------------------------------------------------------------

BULKHEAD = 2.845         # front edge of the sun deck
_sun = _height('''
    2.80   1.206
    3.114  1.140
    3.400  1.078
    3.691  1.014
    3.903  .967
    4.200  .888
    4.483  .803
    4.800  .708
    5.180  .600
    5.660  .488''', .004)
eva_edge = pchip([2.824, 3.193, 3.505, 3.819, 4.135, 4.451, 4.769, 5.061, 5.215, 5.650],
                 np.array([.945, .813, .703, .592, .482, .376, .271, .180, .140, .095]) * WIDE)      # half width


def sundeck(x, z):
    """Height of the painted structure under the EVA pads."""
    return _sun(z) + .006 * (1 - (np.asarray(x, float) / np.maximum(eva_edge(z), .05)) ** 2)

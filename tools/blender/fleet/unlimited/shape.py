"""Lines of the U-11 Miss FLAV-R-PAC as functions, hull-local metres (x starboard, y up, z aft), starboard half.

Measured in twelve photos with the cameras of cameras.json; see design/log/boat-unlimited.md. y = 0 is the running shoe of
the sponsons and the propeller hub. The real boat has a starboard sponson about 0.15 m wider than the port one; both
sides here follow the starboard one, which is also the breadth of the physics hull.

    hood(u, z)      cockpit pod: u = 0 crown, 1 widest line, 2 bottom centre      z NOSE .. HOOD_END (bottom to POD_END)
    WINDSHIELD, SIDE_WINDOW, LID_SEAM    closed curves on it in (u, z), starboard half (they cross u = 0 where needed)
    deck(x, z)      height of the deck everywhere, outline(s) its edge
    crown(u, z), skirt(v, z), saddle(v, z), duct(u, s)    engine cowling
"""
import numpy as np

from kf import fair

pi = np.pi
fade, pchip, batten = fair.fade, fair.pchip, fair.batten


def smin(a, b, k):
    """Smooth minimum, the two meet over a width of about k."""
    return -k * np.logaddexp(-a / k, -b / k)


def ramp(t, k):
    """0 left of zero, t right of it, rounded over about k metres."""
    return .5 * (t + np.sqrt(t * t + k * k))


def arc_n(a, n):
    """Unit superellipse in polar form: (cos-like, sin-like) of the angle a from the first axis."""
    c, s = np.abs(np.cos(a)), np.abs(np.sin(a))
    r = (c ** n + s ** n) ** (-1 / n)
    return r * np.cos(a), r * np.sin(a)


# ---- cockpit pod -----------------------------------------------------------------------------------

NOSE, HOOD_END, POD_END = -3.085, -.90, 3.30
_t = lambda z: np.sqrt(np.maximum(np.asarray(z, float) - NOSE, 1e-9))         # a blunt nose is straight in this measure


def _along(points, tolerance, pinned=(0,)):
    p = np.array(points, float)
    return batten(_t(p[:, 0]), p[:, 1], tolerance, pinned=pinned)


_crown = _along([(NOSE, .535), (-3.03, .637), (-2.98, .684), (-2.87, .757), (-2.81, .797), (-2.69, .842), (-2.60, .893), (-2.50, .932), (-2.40, .974), (-2.30, 1.014),
                 (-2.20, 1.058), (-2.04, 1.124), (-1.83, 1.182), (-1.66, 1.216), (-1.46, 1.230), (-1.31, 1.229), (-1.14, 1.209), (-.98, 1.189), (-.80, 1.187), (-.3, 1.187), (0, 1.187)], .006)
_half = _along([(NOSE, 0), (-2.96, .115), (-2.85, .160), (-2.64, .222), (-2.48, .268), (-2.30, .313), (-2.10, .350), (-1.90, .374), (-1.70, .387), (-1.40, .395), (-1.10, .402),
                (-.8, .425), (-.3, .47), (.5, .47), (3.3, .42)], .004)
_wide = _along([(NOSE, .535), (-2.9, .56), (-2.6, .61), (-2.3, .665), (-2.0, .70), (-1.7, .72), (-1.1, .73), (0, .73), (3.3, .6)], .004)
_floor = _along([(NOSE, .535), (-3.0, .468), (-2.85, .428), (-2.6, .375), (-2.35, .325), (-2.1, .285), (-1.8, .262), (-1.4, .250), (-.5, .238), (1, .225), (3.3, .212)], .004)


def crown_line(z):
    return _crown(_t(z))


def hood(u, z):
    """The pod: half an ellipse above its widest line, a fuller curve below it. Level at u = 0 and 2, upright at u = 1."""
    u, z = np.broadcast_arrays(np.asarray(u, float), np.asarray(z, float))
    t, a = _t(z), u * pi / 2
    w, m = _half(t), _wide(t)
    up, down = _crown(t) - m, m - _floor(t)
    n = 2.0
    y1, x1 = arc_n(a, n)
    x2, y2 = arc_n(np.maximum(a - pi / 2, 0), 2.7)
    top = u <= 1
    return np.stack([w * np.where(top, x1, x2), m + np.where(top, up * y1, -down * y2), z], -1)


def on_hood(points, axis=1):
    """(height y, z) points of the starboard side to (u, z). axis 0: the first column is x."""
    p = np.asarray(points, float)
    return np.stack([fair.locate(hood, p[:, 0], axis, p[:, 1], 0, 1), p[:, 1]], 1)


def _loop(points, radius, step=.03, steps=5):
    return fair.densify(fair.rounded(np.array(points, float), radius, steps=steps), step, closed=True)


# Clear openings inside the rows of bolts, in side view (y, z). The skin outside them is the black band.
SIDE_WINDOW = on_hood(_loop([(1.009, -1.952), (.994, -1.60), (.968, -1.222), (.864, -1.226), (.848, -1.60), (.841, -1.945)], [.045, 0, .05, .05, 0, .05]))


def _windshield():
    """Starboard half from the crown to the crown, u may be a little negative so that the loop closes beyond x = 0."""
    side = _loop([(1.06, -2.168), (.93, -2.133), (.826, -2.146), (.822, -2.40), (.815, -2.60)], [0, 0, .05, 0, 0], .03)
    q = on_hood(side)
    a = int(np.argmin(np.abs(side - [1.035, -2.16]).sum(1)))
    b = int(np.argmin(np.abs(side - [.815, -2.60]).sum(1)))
    run = q[a:b + 1]
    top = fair.rounded(np.array([(-.02, -2.207), (.27, -2.186), run[0]]), [0, .05, 0], closed=False, steps=5)
    foot = np.array([(.40, -2.650), (.28, -2.680), (.14, -2.697), (-.02, -2.702)])
    return np.vstack([fair.densify(top, .04), run[1:], foot])


WINDSHIELD = _windshield()
# The lid that swings up and forward: seam in (u, z), it crosses the crown at both ends.
LID_SEAM = np.vstack([fair.densify(fair.rounded(np.array([(-.02, -2.005), (.12, -1.995), (.24, -1.93), (.335, -1.80), (.41, -1.62), (.448, -1.42), (.452, -1.24), (.43, -1.13), (.34, -1.035), (.16, -.992), (-.02, -.985)]),
                                            [0, .3, .3, .5, .5, .5, .3, .12, .15, .3, 0], closed=False, steps=6), .05)])
# Lower and upper edge of the black band in side view (y, z).
BAND_LOW = batten([-2.87, -2.7, -2.41, -2.1, -1.66, -1.215], [.757, .772, .779, .783, .790, .806], .004)
BAND_TOP = batten([-2.18, -2.08, -1.96, -1.736, -1.515, -1.29, -1.15], [1.064, 1.060, 1.050, 1.042, 1.033, 1.018, 1.000], .004)
BAND_AFT = -1.168


def bolts(curve, out=.022, pitch=.073, closed=True):
    """Bolt places (u, z) on a parallel curve outside an opening, one every `pitch` metres."""
    from kf import skin
    c = skin.offset(hood, curve, out) if closed else curve
    c = c[c[:, 0] > -1e-9]
    P = hood(c[:, 0], c[:, 1])
    s = fair.arc_length(P)
    n = max(2, round(s[-1] / pitch))
    t = (np.arange(n) + .5) / n * s[-1]
    return np.stack([np.interp(t, s, c[:, k]) for k in (0, 1)], 1)

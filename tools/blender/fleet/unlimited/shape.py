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


def soft(t, values, blur, n=None, ends=True):
    """A smooth curve near few points: monotone between them, then blurred over `blur` (the unit of t), so it never
    swings out between distant points as a batten may. The end points stay."""
    t, y = np.asarray(t, float), np.asarray(values, float)
    n = n or int(min(400, max(60, 5 * (t[-1] - t[0]) / blur)))
    g = np.linspace(t[0], t[-1], n)
    v = pchip(t, y)(g).reshape(n, -1)
    m = min(int(4 * blur / (g[1] - g[0])) + 1, n - 1)
    k = np.exp(-.5 * (np.arange(-m, m + 1) * (g[1] - g[0]) / blur) ** 2)
    e = np.vstack([2 * v[0] - v[m:0:-1], v, 2 * v[-1] - v[-2:-m - 2:-1]])          # odd reflection keeps ends and slopes
    v = np.stack([np.convolve(e[:, c], k / k.sum(), 'valid') for c in range(v.shape[1])], 1)
    return fair.spline(g, v.reshape(n, *y.shape[1:]))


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


# ---- surfaces along a curve ------------------------------------------------------------------------

class Ribbon:
    """S(u, s): a folded strip along a curve. knots are functions s -> (n, 3), u = k at knot k. Between two knots the
    strip is flat, at an inner knot it turns over `round` metres (number or function of s) on both sides."""

    def __init__(self, knots, rounds, half=.3):
        self.knots, self.rounds, self.half = knots, rounds, half

    def __call__(self, u, s):
        u, s = np.broadcast_arrays(np.asarray(u, float), np.asarray(s, float))
        shape, u, s = u.shape, u.ravel(), s.ravel()
        K = np.stack([k(s) for k in self.knots], 1)
        n = len(self.knots)
        r = np.zeros((len(s), n))
        for i in range(1, n - 1):
            r[:, i] = self.rounds[i - 1](s) if callable(self.rounds[i - 1]) else self.rounds[i - 1]
        d = np.diff(K, axis=1)
        size = np.maximum(np.linalg.norm(d, axis=2), 1e-9)
        r[:, 1:-1] = np.minimum(r[:, 1:-1], .48 * np.minimum(size[:, :-1], size[:, 1:]))
        i = np.clip(np.floor(u).astype(int), 0, n - 2)
        f, at = np.clip(u, 0, n - 1) - i, np.arange(len(u))
        h0, h1 = np.where(i > 0, self.half, 0.), np.where(i < n - 2, self.half, 0.)
        a, b, L = K[at, i], K[at, i + 1], size[at, i]
        t0, t1 = r[at, i] / L, 1 - r[at, i + 1] / L
        t = t0 + (t1 - t0) * np.clip((f - h0) / (1 - h0 - h1), 0, 1)
        out = a + (b - a) * t[:, None]
        for side in (0, 1):                 # the two halves of a rounding belong to neighbouring spans
            on = (f < h0) if side == 0 else (f > 1 - h1)
            if not on.any():
                continue
            c = i[on] + side
            m = at[on]
            X = K[m, c]
            P0 = X - d[m, c - 1] / size[m, c - 1][:, None] * r[m, c][:, None]
            P3 = X + d[m, np.minimum(c, n - 2)] / size[m, np.minimum(c, n - 2)][:, None] * r[m, c][:, None]
            q = ((u[on] - c) / self.half / 2 + .5)[:, None]
            P1, P2 = P0 + (X - P0) * .62, P3 + (X - P3) * .62
            out[on] = P0 * (1 - q) ** 3 + 3 * P1 * q * (1 - q) ** 2 + 3 * P2 * q * q * (1 - q) + P3 * q ** 3
        return out.reshape(*shape, 3)

    def lines(self, bends=2, flats=1, first=0, last=None):
        """u values: `bends` steps in every rounding (one number or one per inner knot), `flats` in every flat span."""
        n = len(self.knots)
        last = n - 1 if last is None else last
        bends = bends if hasattr(bends, '__len__') else [bends] * (n - 2)
        flats = flats if hasattr(flats, '__len__') else [flats] * (n - 1)
        out = []
        for i in range(n - 1):
            lo, hi = i + (self.half if i > 0 else 0), i + 1 - (self.half if i < n - 2 else 0)
            out += list(np.linspace(lo, hi, flats[i] + 1))
            if i < n - 2:
                out += list(np.linspace(hi, i + 1 + self.half, bends[i] + 1))
        out = np.unique(np.round(out, 9))
        return out[(out >= first - 1e-9) & (out <= last + 1e-9)]


# ---- deck ------------------------------------------------------------------------------------------

STERN, TRANSOM, BULLNOSE, STEP = 4.36, 3.72, -1.93, -.985
KNUCKLE = 1.22      # half breadth where the flat deck starts to fall outwards

_ridge = soft([-4.60, -4.34, -4.2, -3.83, -3.38, -2.76, -2.16, -1.61, -1.06, -.25, .56, 1.09, 1.63, 2.17, 2.70, 2.97, 3.16, 3.75, 4.40],
                [.500, .545, .575, .618, .664, .708, .748, .772, .788, .797, .787, .780, .763, .729, .680, .646, .615, .545, .480], .30)


def _breadth(z):
    """Half breadth of the deck at a station, without the round nose: sponson, step, afterbody."""
    return np.interp(z, [-4.6, -4.0, -3.5, -3.0, -2.5, -2.0, -1.4, -1.0, -.8, -.5, -.2, .67, 1.4, 2.4, 3.35, 4.4],
                     [1.75, 1.80, 2.0, 2.10, 2.15, 2.167, 2.151, 2.10, 1.92, 1.75, 1.68, 1.603, 1.578, 1.54, 1.505, 1.46])


def _slope():
    z = np.array([-4.6, -4.0, -3.5, -3.0, -2.5, -2.0, -1.5, -1.05, -.2, .4, 1.4, 2.2, 3.0, 3.8, 4.4])
    e = np.array([.505, .500, .492, .486, .485, .481, .471, .464, .628, .628, .613, .586, .541, .490, .449])
    s = (_ridge(z) + .012 - e) / (_breadth(z) - KNUCKLE)
    return soft(z, np.clip(s, .1, .45), .35)


_fall = _slope()


def deck(x, z):
    """Height of the deck: nearly flat between the sponsons, falling outwards from the knuckle. Rounded over at the nose."""
    x, z = np.broadcast_arrays(np.abs(np.asarray(x, float)), np.asarray(z, float))
    inner = np.minimum(x, KNUCKLE) / KNUCKLE
    return _ridge(z) + .012 + .022 * (1 - inner ** 2) - _fall(z) * ramp(x - KNUCKLE, .12)


def deck_surface(x, z):
    x, z = np.broadcast_arrays(np.asarray(x, float), np.asarray(z, float))
    return np.stack([x, deck(x, z), z], -1)


# Stations around one sponson, from its aft outer corner forward, around the nose and back along the tunnel:
# deck edge (x, z), chine and lower edge of the tunnel wall (x, y, z), edge of the running shoe (x, z).
SPONSON = [
    ((2.110, -1.020), (2.040, .170, -1.035), (1.690, -.990)), ((2.151, -1.37), (2.044, .173, -1.37), (1.692, -1.37)),
    ((2.167, -1.80), (2.048, .178, -1.80), (1.695, -1.80)), ((2.163, -2.25), (2.052, .183, -2.25), (1.697, -2.25)),
    ((2.143, -2.65), (2.050, .189, -2.65), (1.698, -2.65)), ((2.100, -3.02), (2.030, .200, -3.02), (1.692, -3.02)),
    ((2.040, -3.35), (1.980, .220, -3.34), (1.688, -3.32)), ((1.945, -3.68), (1.905, .262, -3.66), (1.686, -3.62)),
    ((1.820, -3.98), (1.795, .322, -3.96), (1.682, -3.89)), ((1.690, -4.18), (1.670, .368, -4.16), (1.655, -4.08)),
    ((1.545, -4.340), (1.535, .400, -4.325), (1.580, -4.235)), ((1.410, -4.440), (1.410, .412, -4.425), (1.480, -4.325)),
    ((1.295, -4.475), (1.300, .408, -4.455), (1.385, -4.362)), ((1.200, -4.435), (1.208, .380, -4.405), (1.322, -4.330)),
    ((1.137, -4.340), (1.143, .325, -4.305), (1.298, -4.250)), ((1.108, -4.20), (1.110, .238, -4.17), (1.293, -4.13)),
    ((1.100, -4.00), (1.100, .150, -3.99), (1.292, -3.97)), ((1.100, -3.70), (1.100, .072, -3.70), (1.293, -3.69)),
    ((1.100, -3.30), (1.100, .050, -3.30), (1.296, -3.30)), ((1.100, -2.80), (1.100, .053, -2.80), (1.299, -2.80)),
    ((1.101, -2.35), (1.101, .059, -2.35), (1.302, -2.35)), ((1.102, -1.93), (1.102, .066, -1.93), (1.305, -1.93))]
# Afterbody from the same corner aft: deck edge, painted line on the side.
AFTER = [((2.110, -1.020), (2.040, .170, -1.035)), ((2.060, -.940), (1.985, .195, -1.010)), ((1.925, -.810), (1.850, .240, -.975)),
         ((1.828, -.675), (1.715, .295, -.915)), ((1.740, -.45), (1.640, .335, -.790)), ((1.685, -.22), (1.616, .350, -.55)),
         ((1.650, .05), (1.603, .357, -.22)), ((1.605, .67), (1.585, .357, .45)), ((1.578, 1.40), (1.565, .356, 1.30)),
         ((1.542, 2.40), (1.531, .356, 2.35)), ((1.506, 3.35), (1.497, .357, 3.33)), ((1.470, 4.20), (1.462, .359, 4.19)), ((1.464, 4.36), (1.456, .359, 4.36))]

_keel = soft([-4.55, -4.41, -4.26, -4.03, -3.79, -3.44, -3.0, -2.6, -1.8, -.9], [.44, .350, .259, .175, .095, .032, .008, .001, 0, 0], .05)
_cross = soft([-4.55, -4.36, -4.1, -3.95, -3.78, -3.5, -3.2, -2.84, -2.3, -1.6, -.9], [.05, .14, .34, .28, .22, .20, .165, .12, .045, .005, 0], .08)


def shoe(x, z):
    """Height of the running surface: flat aft, rising and turning outwards to the nose."""
    x, z = np.broadcast_arrays(np.asarray(x, float), np.asarray(z, float))
    return _keel(z) + _cross(z) * (x - 1.31)


def shoe_surface(x, z):
    x, z = np.broadcast_arrays(np.asarray(x, float), np.asarray(z, float))
    return np.stack([x, shoe(x, z), z], -1)


def _inward(plan, s, distance):
    """Parallel of a plan curve towards the inside of the sponson, plan(s) -> (n, 2)."""
    d = plan(s, 1)
    n = np.stack([-d[..., 1], d[..., 0]], -1) / np.linalg.norm(d, axis=-1, keepdims=True)
    return plan(s) + n * np.asarray(distance)[..., None]


class Edge:
    """The strip from the deck over its edge and down the side. s runs along the deck edge in metres."""

    def __init__(self, rows, crest_round, low_round, shoe_round=None, flip=1, blur=.05):
        plan = np.array([r[0] for r in rows], float)
        self.s = np.r_[0, np.cumsum(np.hypot(*np.diff(plan, axis=0).T))]
        self.plan = soft(self.s, plan, blur)
        self.low = soft(self.s, [r[1] for r in rows], blur)
        self.round, self.flip = soft(self.s, np.broadcast_to(crest_round, len(rows)), .1), flip
        knots, rounds = [self.top, self.crest, self.low], [self.round]
        if shoe_round is not None:
            self.foot = soft(self.s, [r[2] for r in rows], blur)
            r = soft(self.s, np.broadcast_to(shoe_round, len(rows)), .1)
            self.sole = lambda s: shoe_surface(*np.moveaxis(_inward(self.foot, s, flip * r(s)), -1, 0))
            knots += [lambda s: shoe_surface(*np.moveaxis(self.foot(s), -1, 0)), self.sole]
            rounds += [soft(self.s, np.broadcast_to(low_round, len(rows)), .1), r]
        self.ribbon = Ribbon(knots, rounds)

    @property
    def length(self):
        return self.s[-1]

    def inset(self, s):
        """Where the strip leaves the deck, in plan."""
        return _inward(self.plan, s, self.flip * self.round(s))

    def top(self, s):
        return deck_surface(*np.moveaxis(self.inset(s), -1, 0))

    def crest(self, s):
        """The corner that is rounded off: straight on from the deck, so strip and deck share one tangent plane."""
        a, b = self.inset(s), self.plan(s)
        h = 1e-4
        rise = (deck(*np.moveaxis(a + (b - a) * h, -1, 0)) - deck(*np.moveaxis(a, -1, 0))) / h
        return np.stack([b[..., 0], deck(*np.moveaxis(a, -1, 0)) + rise, b[..., 1]], -1)


_o = np.ones
OUTER = Edge(SPONSON, np.r_[.030, .045, .05, .05, .05, .05, .05, .055, .065, .08, .09, .09, .085, .07, .05, .03, .02, .018, .016, .016, .016, .016],
             np.r_[.010, .010, .010, .010, .010, .012, .014, .02, .04, .07, .10, .12, .12, .10, .07, .04, .02, .012, .012, .012, .012, .012],
             np.r_[.006, .006, .006, .006, .006, .007, .008, .010, .015, .025, .035, .04, .04, .035, .025, .015, .01, .008, .006, .006, .006, .006], flip=-1)
AFT = Edge(AFTER, np.r_[.030, .030, .028, .024, .020, .018, .016, .014, .014, .014, .014, .014, .014], .01)


# ---- below: tunnel, afterbody, bullnose --------------------------------------------------------------

_roof = soft([-2.0, -1.5, -.5, .5, 1.5, 2.5, 3.2, 3.8], [.400, .393, .375, .350, .318, .280, .250, .225], .3)
_bilge = soft([-1.0, 0, 1.5, 3.0, 4.36], [.215, .205, .185, .165, .145], .4)


def roof(z):
    return _roof(z)


def bullnose(u, x):
    """The round front edge of the deck between the sponsons: u 0 deck, 1 foremost, 2 tunnel roof."""
    u, x = np.broadcast_arrays(np.asarray(u, float), np.asarray(x, float))
    y0, h = deck(x, BULLNOSE), 1e-3
    slope = (deck(x, BULLNOSE + h) - y0) / h
    y2 = _roof(BULLNOSE)
    ym = y2 + (y0 - y2) * .50
    front = BULLNOSE - .265
    P = [np.stack(np.broadcast_arrays(a, b), -1) for a, b in (
        (y0, BULLNOSE), (y0 - slope * .15, BULLNOSE - .15), (ym + (y0 - ym) * .55, front), (ym, front),
        (ym - (ym - y2) * .55, front), (y2, BULLNOSE - .15), (y2, BULLNOSE))]
    k = np.where(u < 1, 0, 3)
    t = np.where(u < 1, u, u - 1)[..., None]
    pick = lambda i: np.where(k[..., None] == 0, P[i], P[i + 3])
    q = pick(0) * (1 - t) ** 3 + 3 * pick(1) * t * (1 - t) ** 2 + 3 * pick(2) * t * t * (1 - t) + pick(3) * t ** 3
    return np.stack([x, q[..., 0], q[..., 1]], -1)


# ---- engine cowling -----------------------------------------------------------------------------------

MOUTH, NECK, TAIL = -.500, -.30, 1.80          # mouth at the crown, where the duct has grown into the cowl, aft edge at the crown
_ctop = batten([MOUTH, -.37, -.14, .10, .34, .62, .84, 1.13, 1.43, 1.67, 1.80, 2.1], [1.744, 1.755, 1.754, 1.742, 1.717, 1.674, 1.640, 1.566, 1.482, 1.395, 1.330, 1.17], .006)
_cwide = soft([-.9, -.55, -.25, .1, .4, .8, 1.2, 1.8, 2.1], [.500, .498, .470, .442, .432, .434, .440, .452, .458], .15)
_cmid = soft([-.9, -.55, 0, .5, 1.0, 1.5, 1.8, 2.1], [1.485, 1.480, 1.450, 1.385, 1.285, 1.165, 1.085, 1.0], .2)
_cbase = soft([-1.2, -.8, -.4, 0, .4, .8, 1.5, 2.1], [.425, .468, .512, .541, .560, .574, .588, .590], .2)
_lean = lambda y: (1.744 - y) * .60            # rake of the mouth: how far a point lies ahead of the crown


def _full(z):
    return 2.8 - .45 * fade(-.4, .5, z)


def crown(u, w):
    """Upper half of the cowl: u 0 crown to 1 widest line. w is the station at the crown; ahead of NECK stations lean
    forward so that the mouth is one flat raked edge."""
    u, w = np.broadcast_arrays(np.asarray(u, float), np.asarray(w, float))
    y1, x1 = arc_n(u * pi / 2, _full(w))
    m = _cmid(w)
    y = m + (_ctop(w) - m) * y1
    z = w - _lean(y) * (1 - fade(MOUTH, .55, w)) + _tail_sweep(y) * fade(.9, TAIL, w)
    return np.stack([_cwide(w) * x1, y, z], -1)


def _tail_sweep(y):
    """The aft edge runs from the crown down and aft to the lower corners."""
    return .22 * (1 - fade(.75, 1.33, y))


def duct(u, w):
    """Underside of the intake: u 0 widest line to 1 centre, for w MOUTH to about NECK. The lip rises in the middle."""
    u, w = np.broadcast_arrays(np.asarray(u, float), np.asarray(w, float))
    x1, y1 = arc_n(u * pi / 2, 3.2)
    m = _cmid(w)
    x = _cwide(w) * x1
    y = m - .212 * y1 + .034 * np.exp(-(x / .17) ** 2) * y1
    z = w - _lean(y) * (1 - fade(MOUTH, .55, w))
    return np.stack([x, y, z], -1)


def _base_y(x, z):
    return deck(x, z) - .012


def skirt(v, w):
    """Lower half of the cowl: v 0 widest line to 1 the edge on the deck."""
    v, w = np.broadcast_arrays(np.asarray(v, float), np.asarray(w, float))
    lean = 1 - fade(MOUTH, .55, w)
    x0, y0, x1 = _cwide(w), _cmid(w), _cbase(w)
    y1 = _base_y(x1, w)
    y = y0 + (y1 - y0) * v
    x = x0 + (x1 - x0) * 1.25 * v * v / (.25 + v)
    z = w - _lean(y) * lean * (1 - v) ** 2 + _tail_sweep(y) * fade(.9, TAIL, w)
    return np.stack([x, y, z], -1)


SADDLE0 = -1.10


def _joint(v):
    """Station of the joint between cowl and hood: further forward at the deck than on the crown."""
    return -.93 - .17 * fade(.1, .8, v)


def saddle(v, q):
    """The front of the cowl between hood and intake, v 0 crown (inside the duct at the aft end) to 1 deck edge.
    q 0 at the joint with the hood, 1 where it has become skirt(v, NECK)."""
    v, q = np.broadcast_arrays(np.asarray(v, float), np.asarray(q, float))
    z = _joint(v) + (NECK - _joint(v)) * q
    t = _t(z)
    m = _wide(t)
    ub = 1 - np.arcsin(np.clip((_base_y(_cbase(z), z) - m) / (_crown(t) - m), 0, 1)) / (pi / 2)
    y1, x1 = arc_n(v * ub * pi / 2, 2.15)
    grow = (_cbase(z) / arc_n(ub * pi / 2, 2.15)[1] - _half(t)) * fade(0, .35, q) + .012
    low = np.stack([(_half(t) + grow) * x1, m + (_crown(t) + .006 - m) * y1, z], -1)
    b = fade(.42, 1.0, q)[..., None]
    return low * (1 - b) + skirt(v, np.full(v.shape, NECK)) * b + np.stack([0 * z, 0 * z, 0 * z], -1)


# ---- tail ---------------------------------------------------------------------------------------------

# Fin: leading and trailing edge as (y, z), the centre plane leans outwards.
FIN_LEAD = np.array([(.55, 3.135), (.603, 3.178), (1.653, 4.047), (1.985, 4.322)])
FIN_TAIL = np.array([(.55, 4.470), (.596, 4.489), (1.649, 4.923), (1.993, 5.060)])
FIN_TOP = 1.990
FIN_X = lambda y: 1.236 + (np.asarray(y, float) - .60) * .1262
WING_Y, WING_LEAD, WING_TAIL, WING_HALF = 1.922, 4.345, 5.330, 1.375
CANARD_LEAD, CANARD_TAIL, CANARD_Y, CANARD_HALF = -4.175, -3.375, .530, 1.082
SPAR_Y, SPAR_Z = .500, -2.855

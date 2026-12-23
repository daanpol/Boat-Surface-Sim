"""Real propellers: helical blades with camber, cup and rake, and the disc that replaces them at speed.

    propeller(Wheel(...))     blades and hub around the z axis, disc centre at the origin, thrust towards -z
    blur(Wheel(...))          thin cone through the middle of the blades, for the spinning state

Axes: z aft. hand = +1 turns clockwise seen from astern when the boat runs ahead (rotation about z is negative then).
A blade is described by its outline as the diver behind the boat sees it: rows (r/R, leading edge, trailing edge),
arc lengths over R from the generator line, positive in the direction of rotation.
"""
import math
from dataclasses import dataclass, field

import numpy as np

from kf.helm.geo import Geo, chunk, grid_faces, lathe, near, rot, segs, unit

# Racing cleaver: straight cut-off trailing edge, the leading edge sweeps in a curve to a pointed tip.
CLEAVER = [(.20, .30, -.15), (.34, .43, -.15), (.50, .52, -.14), (.66, .52, -.12), (.80, .43, -.09), (.90, .30, -.06), (.965, .15, -.035), (1.0, .02, -.015)]
# Broad cleaver of the eighties (Apache): wider, the tip sits further back.
WIDE = [(.20, .30, -.22), (.34, .46, -.24), (.50, .58, -.26), (.66, .60, -.27), (.80, .50, -.27), (.90, .34, -.26), (.965, .14, -.25), (1.0, -.10, -.235)]
# Round ear of a stock outboard or duoprop wheel.
EAR = [(.26, .22, -.24), (.40, .33, -.33), (.55, .42, -.42), (.70, .44, -.50), (.82, .38, -.54), (.91, .26, -.53), (.97, .08, -.48), (1.0, -.16, -.38)]
# Old bronze three-blader of an inboard: symmetric leaves.
LEAF = [(.20, .16, -.16), (.36, .30, -.30), (.52, .39, -.39), (.68, .42, -.42), (.81, .38, -.38), (.90, .29, -.29), (.965, .17, -.17), (1.0, .03, -.03)]


@dataclass
class Wheel:
    R: float                                # radius, metres
    blades: int
    pitch: float                            # metres per turn
    hub: list = field(default_factory=list)  # lathe profile (radius, z) from the aft end round the outside to the bow
    outline: list = field(default_factory=lambda: CLEAVER)
    hand: int = 1
    rake: float = 12.                       # degrees the blade leans aft
    root: float = .035                      # radius where the blade leaves the hub
    thick: tuple = (.013, .0035)            # greatest thickness at the root and at the tip
    wedge: bool = True                      # cleaver section: thickest at the cut-off trailing edge
    camber: float = .022                    # height of the mean line over the chord
    cup: float = .004                       # aftward curl of the trailing edge
    z: float = 0.                           # shift of the blades along the shaft
    metal: str = 'alloy_polished'
    turn: float = 0.                        # first blade, degrees from straight up
    seg: int = 16                           # steps round the hub
    grip: float = 0.                        # length of hub the blade root may use, metres (0: 90 % of the hub)

    def length(self):
        z = [p[1] for p in self.hub] or [-.06, .06]
        return self.grip or .9 * (max(z) - min(z))
    rows: tuple = (.0, .10, .26, .44, .62, .77, .88, .95, 1.)   # stations between root and tip
    cols: tuple = (0., .07, .27, .52, .77, .92, 1.)             # stations from the leading to the trailing edge


def _mean(w, r, s):
    """Mean surface at radius r and chord fraction s (0 leading edge)."""
    o = np.array(w.outline)
    le, te = (np.interp(r / w.R, o[:, 0], o[:, k]) * w.R for k in (1, 2))
    if r / w.R > .6:                          # round the polygon of the outline off: cubic through its points
        from .form import through
        d = through(o, 12)
        le, te = (np.interp(r / w.R, d[:, 0], d[:, k]) * w.R for k in (1, 2))
    # A blade foot is never longer than its hub: near the hub the chord is limited, further out it sweeps freely.
    free = 2 * math.pi / w.pitch * (w.length() + 2.6 * max(0., r - w.root)) * r
    k = min(1., free / (le - te))
    le, te = le * k, te * k
    a = (le + (te - le) * s) / r              # angle ahead of the generator line
    chord = (le - te) / math.cos(math.atan(w.pitch / (2 * math.pi * r)))
    z = w.z + (r - w.root) * math.tan(math.radians(w.rake)) - w.pitch / (2 * math.pi) * a
    z -= w.camber * chord * 4 * s * (1 - s) * math.cos(math.atan(w.pitch / (2 * math.pi * r)))
    z += w.cup * np.maximum(0, (s - .82) / .18) ** 2 * min(1, (r / w.R) * 1.4)
    phi = math.pi / 2 - w.hand * a
    return np.stack([r * np.cos(phi), r * np.sin(phi), z], -1)


def _thickness(w, r, s):
    k = np.clip((r - w.root) / (w.R - w.root), 0, 1)
    t = w.thick[0] + (w.thick[1] - w.thick[0]) * k ** .75
    t = t * (1 + .8 * math.exp(-(r - w.root) / (.055 * w.R)))                  # fillet at the hub
    if w.wedge:
        return .0008 + t * np.clip(s, 0, 1) ** .8
    lens = np.sqrt(np.clip(1 - np.abs(2 * s - .9) ** 2.2 / 1.24, 0, 1))
    return np.maximum(.0011, t * lens)


def _stations(w):
    """Radii and chord fractions of the blade grid, fewer inside geo.detail()."""
    if near():
        return w.root * .97 + (w.R - w.root * .97) * np.array(w.rows), np.array(w.cols)
    fine = segs(10, 2) > 3
    return w.root * .97 + (w.R - w.root * .97) * np.array((0, .4, .78, 1.) if fine else (0, .6, 1.)), np.array((0., .4, 1.) if fine else (0., 1.))


def _side(w, side):
    """Points and normals of one face of a blade: side +1 pressure (aft), -1 suction (ahead)."""
    rr, ss = _stations(w)

    def P(r, s):
        e = 1e-4
        m = _mean(w, r, s)
        n = np.cross(_mean(w, min(r + e, w.R), s) - _mean(w, max(r - e, w.root * .9), s), _mean(w, r, s + e) - _mean(w, r, s - e))
        n = unit(n)
        n = np.where((n[:, 2] < 0)[:, None], -n, n)                             # aft
        return m + n * (side * .5 * _thickness(w, r, s))[:, None]
    G = np.stack([P(r, ss) for r in rr])
    e = 2e-4
    dr = np.stack([P(min(r + e, w.R), ss) - P(max(r - e, w.root * .9), ss) for r in rr])
    ds = np.stack([P(r, ss + e) - P(r, ss - e) for r in rr])
    N = unit(np.cross(dr, ds))
    N = np.where((N[..., 2:] * side) < 0, -N, N)
    out = unit(np.stack([G[0, :, 0], G[0, :, 1], 0 * ss], 1))                     # the root turns into the hub
    N[0] = unit(N[0] + .9 * out)
    return G, N, rr


def blade(w):
    aft, na, rr = _side(w, 1)
    bow, nb, _ = _side(w, -1)
    n, m = aft.shape[:2]
    chord = _stations(w)[1] * w.R * .9
    uv = np.stack(np.meshgrid(rr, chord, indexing='ij'), -1)
    F = grid_faces(n, m)
    g = Geo()
    g.add(chunk(w.metal, aft, na, uv, F)).add(chunk(w.metal, bow, nb, uv, F))
    if not near():
        return g                                                      # the edges are thinner than a pixel out there

    def edge(a, b, other):
        """Strip between the two faces, looking away from the blade."""
        d = np.gradient(a, axis=0)
        k = unit(np.cross(d, b - a))
        k = np.where(np.sum(k * (a - other), 1)[:, None] < 0, -k, k)
        q = np.stack([a, b], 1)
        g.add(chunk(w.metal, q, np.stack([k, k], 1), np.stack([np.stack([rr[:len(a)] if len(a) == n else chord, 0 * k[:, 0]], 1), np.stack([rr[:len(a)] if len(a) == n else chord, 0 * k[:, 0] + .01], 1)], 1), grid_faces(len(a), 2)))
    edge(aft[:, 0], bow[:, 0], aft[:, 1])
    edge(aft[:, -1], bow[:, -1], aft[:, -2])
    edge(aft[-1], bow[-1], aft[-2])
    return g


def propeller(w, extra=None):
    """All blades, the hub and what sits on the shaft (extra: Geo, nut or cone)."""
    b, g = blade(w), Geo()
    for i in range(w.blades):
        g.add(b, rot('z', w.turn + 360 * i / w.blades))
    if w.hub:
        g.add(lathe(w.hub, w.metal, w.seg))
    if extra:
        g.add(extra)
    return g


def blur(w, around=40):
    """Disc of the turning blades: a thin cone through their middle. uv: u once around, v from the hub (0) to the tip (1)."""
    rr = np.linspace(w.root, w.R, 3)
    t = np.linspace(0, 2 * math.pi, around + 1)
    o = np.array(w.outline)
    P, uv = [], []
    for r in rr:
        z = _mean(w, r, np.array([.15, .5, .85]))[:, 2].mean()
        P.append(np.stack([r * np.cos(t), r * np.sin(t), 0 * t + z], 1))
        uv.append(np.stack([t / (2 * math.pi), 0 * t + (r - w.root) / (w.R - w.root)], 1))
    P = np.stack(P)
    slope = (P[-1, 0, 2] - P[0, 0, 2]) / (w.R - w.root)
    N = unit(np.stack([-slope * np.cos(t), -slope * np.sin(t), 1 + 0 * t], 1))
    return chunk('alloy_blur', P, np.broadcast_to(N, P.shape), np.stack(uv), grid_faces(3, around + 1))


def nut(r, z, length=.03, metal='alloy_nut', shaft=None, sides=6):
    """Propeller nut on the threaded end of the shaft. z: its forward face."""
    if not near():
        return Geo()
    g = lathe([(r, z), (r, z + length), (0, z + length)], metal, sides, smooth=10)
    s = shaft or r * .55
    return g.add(lathe([(s, z + length), (s, z + length * 1.6), (0, z + length * 1.75)], 'alloy_polished', 8))

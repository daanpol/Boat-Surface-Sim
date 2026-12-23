"""Windscreen of the Riva: chrome band with a cream cap, centre post, raked side posts with roof latches, triangular side
panes, wavy cream skirt and wipers. The hand searchlight on the port post belongs to the exterior."""
import math

import numpy as np

from kf import helm as H
from kf.soft import glazing as G, hardware as W
from kf.soft.base import detail_of, frame
from kf.soft.shell import Curve, Shell, box_outline, cap as lid, fillet, loft, plate, sweep, tube, unit

from helm_shape import CORNER, FRAME_TOP, GLASS_FOOT, POST_FOOT, TAIL

INSIDE = (0, 1.5, -.9)
FRONT = G.Sheet(GLASS_FOOT, FRAME_TOP - (0, .030, -.004), bulge=.006, inside=INSIDE)


def side_sheet(side):
    """Triangular pane between the side post and the tail."""
    k = np.array([side, 1, 1])
    low = np.array([POST_FOOT + (.004, .006, .030), (1.066, 1.470, -1.20), (1.083, 1.424, -.80), TAIL + (0, -.014, .0)])
    top = np.array([CORNER + (0, -.030, .024), CORNER * .66 + TAIL * .34 + (.004, -.030, 0), CORNER * .33 + TAIL * .67 + (.004, -.028, 0), TAIL + (0, -.004, 0)])
    return G.Sheet(low * k, top * k, inside=INSIDE)


def panes(s, d):
    """The four panes with their cream bead."""
    L = FRONT.length
    bead = G.bead([(-.0042, -.0050), (.0042, -.0050), (.0060, .003), (-.0060, .003)], [.002, .002, .0008, .0008], d)
    for u0, u1, r in ((.020, L / 2 - .020, [.022, .022, .075, .024]), (L / 2 + .020, L - .020, [.022, .022, .024, .075])):
        out = FRONT.outline(u0=u0, u1=u1, v0=.012, radii=r, inset=.004, detail=d)
        G.pane(s, d, FRONT, out)
        G.rim(s, d, FRONT, out, bead, 'skirt')
    for side in (-1, 1):
        g = side_sheet(side)
        out = g.outline(u0=.014, u1=g.length - .205, v0=.012, radii=[.016, .060, .030, .020], inset=.004, detail=d)
        G.pane(s, d, g, out)
        G.rim(s, d, g, out, bead, 'skirt')


def band(s, d):
    """Chrome band along the top edge from tail to tail with the cream cap on it."""
    k = np.array([.10, .24, .45, .70, 1.])[:, None]
    tail = CORNER + (TAIL - CORNER) * k + np.array([.012, .010, 0]) * np.sin(math.pi * k) ** .7
    line = Curve(np.concatenate([tail[::-1] * (-1, 1, 1), FRAME_TOP, tail]))       # one flowing line, no corner at the post
    P = line.points(n=d.pick(75, 33, 17))
    T = unit(np.gradient(P, axis=0))
    N = P - (0, 1.30, -.80)                    # outwards: forward and up in the middle, sideways at the tails
    N = unit(N - T * (N * T).sum(1, keepdims=True))
    E = np.cross(N, T)
    E *= np.sign(E[:, 1:2])
    metal = G.bead([(-.0110, -.034), (-.0040, -.037), (.0040, -.037), (.0110, -.034), (.0125, -.012), (.0105, .0), (-.0105, .0), (-.0125, -.012)],
                   [.0025, .001, .001, .0025, .008, .002, .002, .008], d)
    cream = G.bead([(-.0090, -.0015), (.0095, -.0015), (.0100, .004), (.0050, .0080), (-.0050, .0080), (-.0095, .004)], [.0005, .0005, .003, .004, .004, .003], d)
    G.extrude(s, metal, P, N, E, 'chrome')
    G.extrude(s, cream, P, N, E, 'skirt')
    for side in (-1, 1):            # web that closes the narrow aft corner of the side pane
        g = side_sheet(side)
        L = g.length
        web = [(L - .235, .0), (L - .004, .0), (L - .004, float(g.tall(L - .004)) + .004), (L - .16, float(g.tall(L - .16)) + .004), (L - .185, float(g.tall(L - .185)) * .5)]
        t = Shell()
        lid(t, [fillet(web, [.002, .002, .002, .002, .05], d, True)], 0., 'chrome', 1)
        uv = t.P[0]
        X, n = g.surface(uv[:, 0], uv[:, 1]), g.normal(uv[:, 0], uv[:, 1])
        for w in (-.005, .005):
            s.add(X + n * w, n * np.sign(w), uv[:, :2], t.faces[3][0], 'chrome')


def posts(s, d):
    """Centre post that flares into the band and the foot, side posts with latches."""
    tall = float(FRONT.tall(FRONT.length / 2))
    n = d.pick(21, 11, 6)
    k = max(2, n // 3)
    v = np.concatenate([np.linspace(-.012, .10, k, endpoint=False), np.linspace(.10, tall - .13, 3, endpoint=False), np.linspace(tall - .13, tall + .012, n - k)])
    wide = .038 + .034 * np.exp(-np.clip(v, 0, 1) / .028) + .150 * np.exp((np.clip(v, 0, tall) - tall) / .030)
    thick = .017 + .006 * np.exp(-np.clip(v, 0, 1) / .03)
    u = np.full(len(v), FRONT.length / 2)
    P, N = FRONT.surface(u, v), FRONT.normal(u, v)
    sec = box_outline(1, 1, .24, 'far' if d.far else 'mid')
    X = np.array([1., 0, 0])
    loft(s, [p + X * (sec[:, :1] * w) + m * (sec[:, 1:2] * t) for p, m, w, t in zip(P, N, wide, thick)], 'chrome')
    if not d.far:                    # cast bracket with two hooks for the roof
        top = FRONT.surface(np.array([FRONT.length / 2]), np.array([tall - .012]))[0]
        q = Shell()
        plate(q, fillet([(-.056, -.012), (.056, -.012), (.050, .012), (.018, .020), (-.018, .020), (-.050, .012)], [.006, .006, .008, .010, .010, .008], d, True), .011, 'chrome', .004, d)
        for x in (-.038, .038):
            tube(q, [(x, -.004, .006), (x * 1.06, -.010, .020), (x * 1.10, -.022, .024), (x * 1.08, -.031, .017)], .0042, 'chrome', d)
        s.join(q, frame(top - N[-1] * .013, -N[-1], P[-1] - P[-3]))
    for side in (-1, 1):
        k = np.array([side, 1, 1])
        a, b = (POST_FOOT + (.0, -.012, 0)) * k, (CORNER + (0, -.020, .004)) * k
        out = np.array([.55 * side, .35, -.75])
        out = unit(out - unit(b - a) * (out @ unit(b - a)))
        t = np.linspace(0, 1, d.pick(9, 5, 3))[:, None]
        flare = 1 + .55 * np.exp(-t[:, 0] / .05) + .75 * np.exp((t[:, 0] - 1) / .045)
        sweep(s, box_outline(.040, .017, .0045, d), a + (b - a) * t, 'chrome', ups=np.tile(out, (len(t), 1)), scale=np.column_stack([flare, np.ones(len(t))]))
        if d.far:
            continue
        q = Shell()                  # latch: base plate, lever and claw
        plate(q, box_outline(.024, .078, .004, d), .004, 'chrome', .0014, d)
        plate(q, box_outline(.013, .050, .003, d, (0, -.004)), .011, 'chrome', .003, d)
        tube(q, [(0, .022, .008), (0, .040, .016), (0, .056, .013), (0, .062, .004)], .0045, 'chrome', d)
        for y in (-.034, .034):
            q.join(W.screw.shell(.0055, 'flat', detail=d), frame((0, y, .004)))
        s.join(q, frame(a + (b - a) * .70 - out * .0085, -out, b - a))


def skirt(s, d):
    """Cream rubber foot of the glass: smooth on top, wavy on the deck side, and the strip under the side panes."""
    foot = Curve(GLASS_FOOT)
    n = d.pick(181, 61, 21)
    x = np.linspace(0, foot.length, n)
    P, T = foot.at(x), foot.tangent(x)
    out = unit(np.cross(T, (0, 1, 0)))
    out *= np.sign((out * (P - (0, 1.5, -1))).sum(1, keepdims=True))
    wave = .0032 * np.sin(x * 2 * math.pi / .060) if not d.far else 0 * x
    # (outwards, up) from the glass foot to the deck edge
    rows = [(-.012, -.012), (-.011, .008), (-.006, .0125), (.012, .0120), (.030, .004), (.050, -.010), (.066, -.022), (.0705, -.027), (.0705, -.036)]
    X = np.stack([P + out * (o + (wave[:, None] if i > 5 else 0)) + np.array([0, 1., 0]) * u for i, (o, u) in enumerate(rows)])
    du, dv = np.gradient(X, axis=0), np.gradient(X, axis=1)
    N = unit(np.cross(dv, du))
    N *= np.sign(N[4, :, 1].mean())
    uv = np.stack(np.meshgrid(np.cumsum([0] + [math.dist(a, b) for a, b in zip(rows, rows[1:])]), x, indexing='ij'), -1)
    s.grid(X, N, uv, 'skirt')
    for side in (-1, 1):            # strip between pad and side glass
        k = np.array([side, 1, 1])
        p = Curve([(1.030, 1.521, -1.560), (1.056, 1.478, -1.24), (1.072, 1.434, -.84), (1.078, 1.400, -.50), (1.078, 1.392, -.42)]).points(n=d.pick(15, 7, 4)) * k
        sec = fillet([(.018, -.014), (.018, .008), (-.022, .013), (-.034, .008), (-.036, -.014)], [.002, .005, .006, .004, .002], d, True)
        t = unit(np.gradient(p, axis=0))
        o = unit(np.cross(t, (0, 1, 0)))
        o *= np.sign(o[:, :1] * side)
        G.extrude(s, sec, p, o, np.tile((0., 1, 0), (len(p), 1)), 'skirt')


def wipers(node, d):
    """Two wipers, parked along the glass foot. Each hangs in a node wiper_<n> that turns about its local Z."""
    for i, side in enumerate((-1, 1)):
        u = FRONT.length / 2 + side * .578
        at = lambda v: FRONT.surface(np.array([u]), np.array([v]))[0]
        n, up = FRONT.normal(np.array([u]), np.array([.05]))[0], unit(at(.2) - at(0.))
        q = G.wiper.shell(arm=.30, blade=.40, detail=d, kink=-.012 * side, turnin=3 * side)
        F = np.array(frame(at(0.) + n * .030 + up * .014, n, up))
        w = node.child(f'wiper_{i + 1}', F @ H.rot('z', 77 * side), sweep=[0., -1.75 * side], blade=[.10, .50])
        w.add(q.geo())


def windscreen(d):
    """(glass, frame) as shells."""
    d = detail_of(d)
    glass, s = Shell(), Shell()
    panes(glass, d)
    for build in (band, posts, skirt):
        build(s, d)
    return glass, s

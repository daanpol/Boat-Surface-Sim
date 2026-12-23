"""Belts: webbing, buckles, adjusters and whole harnesses laid on a seat.

    harness(seat='race', points=5)      shoulder, lap and crotch belts on an empty seat, buckle resting on the pan
    lap_belt(seat='sport')              two halves with a push button buckle
    strap(path, ups)                    webbing along any 3D path
    hang(a, b, length)                  points of a slack line between two hooks (belts, lanyards, cords)

`seat` is a style of seats.bucket or a seats.Form. Belts are relaxed as strings with weight that may not sink into the
seat, so they bridge the crease between back and pan and lie flat on the bolsters. When a driver sits in the seat the
crew kit draws its own straps from the anchors: leave the harness out of that seat (points() gives the anchors).
"""
import math

import numpy as np
from mathutils import Matrix

from .base import frame, part
from .hardware import move, turn
from .seats import Form, form
from .shell import Shell, box_outline, cap, circle_outline, fillet, lathe, plate, sweep, tube, turned, unit


def hang(a, b, length=None, n=17, down=(0, 0, -1)):
    """Slack line from a to b. `length` defaults to 6 % more than the distance."""
    a, b, g = (np.asarray(v, float) for v in (a, b, down))
    L = np.linalg.norm(b - a)
    length = max(length or L * 1.06, L)
    sag = math.sqrt(max(3 / 8 * L * (length - L), 0))
    t = np.linspace(0, 1, n)[:, None]
    return a + (b - a) * t + g * sag * 4 * t * (1 - t)


def relax(P, N, lift, weight=.0004, steps=160):
    """Let a string sink onto the points P (with normals N) it was laid on. It never comes nearer than `lift`."""
    X = P + N * lift
    ends = X[[0, -1]].copy()
    for _ in range(steps):
        X[1:-1] += .5 * ((X[:-2] + X[2:]) / 2 - X[1:-1])
        X[:, 2] -= weight
        low = lift - ((X - P) * N).sum(1)
        X += N * np.maximum(low, 0)[:, None]
        X[[0, -1]] = ends
    return X


@part
def strap(s, d, path=((0, 0, .05), (0, .2, .03), (0, .5, .05)), width=.050, ups=(0, 0, 1), thick=.0020, mat='webbing', roll=None):
    """Webbing along a path. `ups` is the direction the flat side looks, one or per point."""
    P = np.asarray(path, float)
    ups = np.broadcast_to(np.asarray(ups, float), P.shape)
    sec = box_outline(width, thick, thick * .48, 'mid' if d.near else 'far')
    sweep(s, sec, P, mat, ups=ups, roll=roll, ends=(True, True))


@part
def camlock(s, d, size=.062, tongues=5, mat='steel', body='black'):
    """Rotary buckle of a racing harness, looks along +Z. Tongues leave at the angles of a five or six point belt."""
    r = size / 2
    lathe(s, fillet([(r * .96, 0), (r * .96, .012), (r * .80, .017)], [0, .003, 0], d), body, d)
    lathe(s, fillet([(r * .82, .0165), (r * .82, .022), (r * .62, .024), (r * .58, .021), (0, .021)], [0, .0015, .0015, .001, 0], d), mat, d)
    q = Shell()              # turning bar
    plate(q, box_outline(r * 1.36, r * .34, r * .12, d), .009, mat, .0022, d, z=.020)
    turned(q, [(r * .30, .020), (r * .30, .031), (0, .032)], [0, .002, 0], mat, d)
    s.join(q, turn(math.radians(35)))
    angles = {4: (70, 110, 188, 352), 5: (70, 110, 188, 352, 270), 6: (70, 110, 188, 352, 255, 285)}[tongues]
    for a in angles:
        s.join(tongue.shell(detail=d), turn(math.radians(a - 90)) @ move(0, r * .80, .0075))


@part
def tongue(s, d, width=.052, length=.050, mat='steel'):
    """Belt tongue: plate with a slot for the webbing, pin end at the origin, along +Y."""
    out = fillet([(-.011, 0), (.011, 0), (.011, length * .30), (width / 2 + .006, length * .52), (width / 2 + .006, length), (-width / 2 - .006, length),
                  (-width / 2 - .006, length * .52), (-.011, length * .30)], [.002, .002, .008, .008, .006, .006, .008, .008], d, True)
    plate(s, out, .0026, mat, .0009, d, holes=[box_outline(width, .008, .003, d, (0, length * .80))], bottom=True)


@part
def adjuster(s, d, width=.052, mat='steel'):
    """Three-bar slide with a tilt lock."""
    w = width
    plate(s, box_outline(w + .016, .046, .006, d), .0030, mat, .0011, d, bottom=True,
          holes=[box_outline(w, .009, .003, d, (0, .011)), box_outline(w, .009, .003, d, (0, -.011))])
    tube(s, [(-w / 2 - .003, 0, .0048), (w / 2 + .003, 0, .0048)], .0036, mat, d)


@part
def push_buckle(s, d, width=.052, mat='black'):
    """Push button belt buckle, along +Y, button looks up."""
    plate(s, box_outline(width + .010, .085, .012, d), .019, mat, .005, d, bottom=True)
    plate(s, box_outline(width - .012, .026, .005, d, (0, .022)), .003, 'red_plastic', .001, d, z=.018)


@part
def anchor(s, d, mat='steel'):
    """Floor or side anchor: plate, bolt and eye for a belt end, belt leaves along +Y."""
    plate(s, box_outline(.040, .055, .010, d), .005, mat, .002, d)
    turned(s, [(.010, .005), (.010, .012), (0, .013)], [0, .002, 0], mat, d, sides=6)
    q = Shell()
    plate(q, box_outline(.064, .034, .008, d), .003, mat, .001, d, bottom=True, holes=[box_outline(.052, .009, .003, d, (0, .006))])
    s.join(q, move(0, .034, .012) @ turn(math.radians(20), 'X'))


def _on(f, u0, v0, u1, v1, lift, n, bow=0.):
    """Pattern line laid on the seat: points and normals."""
    t = np.linspace(0, 1, n)
    return f.at(u0 + (u1 - u0) * t + bow * np.sin(math.pi * t), v0 + (v1 - v0) * t, 0.), np.full(n, lift)


@part
def harness(s, d, seat='race', points=5, belt=.075, lap=.050, webbing='webbing', mat='steel', spread=.075, lift=.028, buckle=.115, shoulder=None, recline=0., width=1., tabs=True):
    """Racing harness on an empty seat. lift: height of the pads over the form of the seat (0.028 for 'race', about
    0.004 for the sewn buckets). buckle: how far in front of the seat origin the lock rests."""
    f = seat if isinstance(seat, Form) else form(seat, recline=recline, width=width)
    n = d.pick(34, 18, 9)
    top = shoulder or f.v_at(z=f.side.p[-1, 1] - .245)
    vb = f.v_at(y=buckle)
    hip = f.v_at(y=.02)
    r = .031

    def lay(u0, v0, u1, v1, w, bow=0., low=lift, start=None):
        (P, N), _ = _on(f, u0, v0, u1, v1, lift, n, bow)
        depth = np.full(len(P), lift)
        if start is not None:          # comes out of a slot below the pads
            depth = np.interp(np.linspace(0, 1, n), [0, .045, .10, 1], [start, lift + .010, lift + .004, lift])
        X = relax(P + N * (depth - lift)[:, None], N, lift, steps=60 if start is not None else 160)
        T = unit(np.gradient(X, axis=0))
        U = unit(N - T * (N * T).sum(1, keepdims=True))
        for _ in range(6):             # webbing cannot kink: its flat side turns slowly
            U[1:-1] = unit(U[:-2] + U[1:-1] * 2 + U[2:])
        strap_into(s, d, X, w, U, webbing)
        return X, U
    C, Nc = f.at(0., vb, lift + .006)
    t = f.side.tangent(np.array([vb]))[0]
    lock = frame(C[0], Nc[0], (0, t[0], t[1]))
    s.join(camlock.shell(detail=d, tongues=points, mat=mat), lock)
    for k in (-1, 1):
        a = math.radians(70)
        end = np.array([k * math.cos(a), math.sin(a)]) * (r * .8 + .040)
        X, U = lay(k * spread, top, end[0], vb + end[1], belt, bow=k * .006, start=.006)
        _slide(s, d, X, U, .46, belt, mat, webbing, tabs)
        a = math.radians(-8)
        end = np.array([k * math.cos(a), math.sin(a)]) * (r * .8 + .040)
        X, U = lay(k * (f.row(hip)[0, 0] - .012), hip + .05, end[0], vb + end[1], lap, bow=0.)
        _slide(s, d, X, U, .42, lap, mat, webbing, tabs)
    crotch = f.v_at(y=.19)
    for u, a in {4: (), 5: ((0, 270),), 6: ((-.035, 255), (.035, 285))}[points]:
        a = math.radians(a)
        end = np.array([math.cos(a), math.sin(a)]) * (r * .8 + .040)
        if vb + end[1] - crotch > .01:
            lay(u, crotch, end[0], vb + end[1], lap, start=.006)


def strap_into(shell, d, path, width, ups, mat):
    shell.join(strap.shell(path=path, width=width, ups=ups, mat=mat, detail=d))


def _slide(s, d, X, U, share, width, mat, webbing, tabs):
    """Adjuster on a laid strap with its free end."""
    i = int(share * (len(X) - 1))
    y = X[min(i + 1, len(X) - 1)] - X[max(i - 1, 0)]
    s.join(adjuster.shell(width=width, mat=mat, detail=d), frame(X[i] + U[i] * .0008, U[i], y))
    if tabs and not d.far:
        # The loose end lies on the strap, lifts a little and folds at its tip.
        k = min(len(X) - 1, i + max(3, len(X) // 4))
        P = X[i:k + 1] + U[i:k + 1] * np.interp(np.arange(k - i + 1), [0, 1, k - i], [.006, .0045, .0075])[:, None]
        strap_into(s, d, P, width, U[i:k + 1], webbing)


@part
def lap_belt(s, d, seat='sport', width_=.050, webbing='webbing', lift=.004, front=.13):
    """Two halves of a lap belt on an empty seat with a push button buckle."""
    f = seat if isinstance(seat, Form) else form(seat)
    n = d.pick(26, 14, 8)
    hip, vb = f.v_at(y=.02), f.v_at(y=front)
    for k, u1 in ((-1, -.055), (1, .035)):
        (P, N), _ = _on(f, k * (f.row(hip)[0, 0] - .012), hip + .04, u1, vb, lift, n)
        X = relax(P, N, lift)
        strap_into(s, d, X, width_, N, webbing)
    P, N = f.at(-.03, vb, lift + .001)
    s.join(push_buckle.shell(width=width_, detail=d), frame(P[0], N[0], (1, 0, 0)))


def points(seat='race', recline=0., width=1.):
    """Anchor points (Blender metres, seat frame) for the crew kit: shoulder, lap and crotch belts."""
    f = seat if isinstance(seat, Form) else form(seat, recline=recline, width=width)
    top, hip, crotch = f.v_at(z=f.side.p[-1, 1] - .245), f.v_at(y=.02), f.v_at(y=.19)
    side = f.row(hip)[0, 0] - .012
    where = {'belt_anchor_shoulder_L': (-.075, top), 'belt_anchor_shoulder_R': (.075, top), 'belt_anchor_lap_L': (-side, hip + .05),
             'belt_anchor_lap_R': (side, hip + .05), 'belt_anchor_crotch': (0, crotch)}
    return {k: tuple(f.at(u, v)[0][0]) for k, (u, v) in where.items()}


@part
def lanyard(s, d, a=(0, 0, .3), b=(.25, .1, .05), length=.55, coil=.009, wire=.0022, turns=46, mat='red_plastic'):
    """Coiled kill-switch cord between two points, sagging under its weight."""
    P = hang(a, b, length, 60)
    c = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]
    if d.far:
        tube(s, P[::10], coil * .7, mat, d, ends=None)
        return
    n = turns * d.pick(9, 6, 5)
    t = np.linspace(0, c[-1], n)
    mid = np.column_stack([np.interp(t, c, P[:, i]) for i in range(3)])
    from .shell import frames
    _, R, U = frames(mid)
    a = np.linspace(0, turns * 2 * math.pi, n)[:, None]
    ease = np.clip(np.minimum(t, c[-1] - t) / .04, 0, 1)[:, None]
    tube(s, mid + (R * np.cos(a) + U * np.sin(a)) * coil * ease, wire, mat, 'far', ends=None, sides=d.pick(5, 4, 3))

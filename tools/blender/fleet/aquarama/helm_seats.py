"""Upholstery, floor and walls of the Riva cockpit, drawn in simulator axes with the sewing engine of kf.soft."""
import math

import numpy as np

from kf import helm as H
from kf.soft import floors as F, hardware as W, seats as S
from kf.soft.base import detail_of, frame
from kf.soft.quilt import Net, Seam, Skin, channel, cord, normal_of
from kf.soft.shell import TO_SIM, Curve, Shell, box_outline, cap, fillet, inset, plate, sweep, tube, unit

from helm_shape import FLOOR, PAD_HEIGHT, PAD_TOP, POINT, wall_x

UP = np.array([0, 1., 0])
AFT = np.array([0, 0, 1.])


def skin(surface, outline, want, **kw):
    """A cover whose outside looks along `want`."""
    q = np.asarray(outline)[:, :2].mean(0)
    n = normal_of(surface, q[:1], q[1:2])[0]
    return Skin(surface, outline, flip=n @ np.asarray(want, float) < 0, **kw)


def pleats(width, side, count, L):
    """Seams of a Riva cushion: `count` pleats between two plain side panels, which are set off by a piped seam."""
    e = np.linspace(-width / 2 + side, width / 2 - side, count + 1)
    return (channel(e[1:-1], -1, L + 1, depth=.0030, fold=.0013) +
            channel([e[0], e[-1]], -1, L + 1, fold=0., depth=.0055, reach=.010, welt=.0028, cord='cream'))


# ---- front seats --------------------------------------------------------------------------------------------

def seat(s, d, x0, width, count, seed):
    """One front seat: slab cushion with raised front corners, back that curves round the body, cane panel, box."""
    w = width / 2
    # Cushion: a runs across, b from the back to the front edge.
    D = .49
    z0 = -.590

    def top(a, b):
        t = b / D
        y = 1.052 + .150 * np.maximum(t, 0) ** 1.25 - .020 * np.clip((t - .90) / .10, 0, 1) ** 2
        ear = np.clip((np.abs(a) - w + .120) / .075, 0, 1)
        ear = ear * ear * (3 - 2 * ear)
        y += .022 * ear * np.clip((t - .20) / .75, 0, 1) ** 1.3 - .016 * np.exp(-((a / (w * .62)) ** 4 + ((b - .22) / .15) ** 2))
        return np.column_stack([x0 + a, y, z0 - b - .020 * ear * np.clip((t - .6) / .4, 0, 1)])
    out = fillet([(-w, 0), (w, 0), (w, D), (-w, D)], [.03, .03, .085, .085], d, True)
    bend = [Seam([(-w + .10, D - .115), (w - .10, D - .115)], depth=.0035, reach=.030, pucker=0, dirt=.05)]
    q = skin(top, out, UP, seams=pleats(width, .115, count, D) + (bend if not d.far else []), cover='cream', roll=.042, slack=.0014, seed=seed,
             pulls=[] if d.far else S.corners(out, .042, (.09, .0013)))
    q.sew(s, d)
    q.wall(s, d, .125, 'cream', down=-UP, bulge=.007, welt=0 if d.far else .003, cord_finish='cream')
    back(s, d, x0, width, count, seed + 1)
    box(s, d, x0, width)


def back(s, d, x0, width, count, seed):
    """Backrest: the cream face runs up, over a top 125 mm deep and ends behind it in turquoise piping. The front edge
    is nearly straight; the piping cuts the outer corners of the top in a long ellipse, so front edge and piping meet
    at the ends ("photos"). The outside is one turquoise cover."""
    w = width / 2
    prof = Curve([(1.02, -.622), (1.12, -.616), (1.25, -.606), (1.37, -.596), (1.434, -.588), (1.470, -.568), (1.488, -.532), (1.496, -.485), (1.490, -.442), (1.472, -.424)])
    L = prof.length

    def at(a, b):
        p = prof.at(b)
        r = np.abs(a) / w
        drop = np.clip((np.abs(a) - w + .075) / .075, 0, 1.1) ** 2.2 * np.clip(b / L * 1.6 - .5, 0, 1)      # rounded shoulders
        return np.column_stack([x0 + a, p[:, 0] - .034 * drop + .003 * np.sin(a * 9 + seed), p[:, 1] - .036 * np.clip(r, 0, 1.05) ** 3.2])
    Lf = L - .150                         # the pattern leaves the side edge here, at the front of the top
    k = np.linspace(0, math.pi / 2, d.pick(13, 8, 5))
    arc = np.column_stack([w - .235 * (1 - np.cos(k)), Lf + (L - Lf) * np.sin(k)])
    line = np.concatenate([[(-w, 0), (w, 0)], arc, arc[::-1] * (-1, 1)])
    out = fillet(line, [.02, .02] + [.02] * (len(line) - 2), 'far' if d.far else 'mid', True)
    q = skin(at, out, -AFT, seams=pleats(width, .115, count, L), cover='cream', roll=.026, slack=.0013, seed=seed)
    q.sew(s, d)
    P, N, uv = q.smooth_rim(d)
    if not d.far:
        cord(s, P + N * .001, .0034, 'piping', d, q.lining(uv) * .3 + N, True)
    # Outside: one soft surface. It leaves the rim aft, turns the corner and runs on as the back, which leans 9 degrees
    # and curves forward to the ears like the face.
    low = .985

    def rear(x, y):
        return -.531 + (y - 1.0) * .165 - .035 * np.clip(np.abs(x - x0) / w, 0, 1) ** 4
    m = d.pick(9, 6, 4)
    t = np.linspace(0, 1, m)
    Y = np.maximum(low, low + (P[:, 1] - 1.02) * (1.460 - low) / (1.472 - 1.02))
    X = x0 + uv[:, 0] * (1 - .055 / w)
    Y -= .050 * (np.abs(uv[:, 0]) / w) ** 5 * np.clip((Y - 1.2) / .25, 0, 1)
    goal = np.column_stack([X, Y, rear(X, Y)])
    rings = [np.column_stack([P[:, :2] * (1 - k ** 2.4) + goal[:, :2] * k ** 2.4, P[:, 2] + (goal[:, 2] - P[:, 2]) * (1 - (1 - k) ** 2.4)]) for k in t]
    mid = np.array([x0, 1.20])
    for k in np.linspace(1, 0, d.pick(7, 5, 3))[1:]:
        q2 = mid + (goal[:, :2] - mid) * max(k, 1e-3)
        rings.append(np.column_stack([q2, rear(q2[:, 0], q2[:, 1])]))
    rings = np.array(rings)
    du, dv = np.gradient(rings, axis=0), np.gradient(rings, axis=1)
    dv[:, 0] = dv[:, -1] = (rings[:, 1] - rings[:, -2]) / 2
    M = unit(np.cross(du, dv))
    M *= np.sign((M[m] @ AFT).mean())
    M[0] = unit(M[1] * .7 + N * .6)
    M[-1] = M[-2].mean(0)
    s.grid(rings, M, np.stack([rings[..., 0], rings[..., 1]], -1), 'turq', np.interp(rings[..., 1], [.98, 1.1], [.6, 1.]))
    n = unit(np.array([0, -.155, 1.]))
    M4 = frame((x0, 1.0, -.531), n, UP)
    cane(s, d, x0, width, M4)


def cane_label(w, h):
    """Six-way woven cane in front of a dark gap, drawn once for a repeat that fills w x h millimetres."""
    def paint(c):
        c.fill('#1c1109')
        light, deep = '#a8854a', '#7d5f31'
        p = 12.7
        n = int(max(w, h) / p) + 4
        for i in range(-n, n):              # two verticals, two levels, two diagonals per repeat
            for o in (-1.6, 1.6):
                c.rect(i * p + o, 0, 2.2, h, deep if i % 2 else light)
        for i in range(-n, n):
            for o in (-1.6, 1.6):
                c.rect(0, i * p + o, w, 2.1, light)
        for i in range(-2 * n, 2 * n):
            for q in (-1, 1):
                a = np.array([(-w, -w * q), (w, w * q)]) + (i * p + p / 2, 0)
                c.line(a, 2.3, light if q > 0 else deep)
    return paint


def cane(s, d, x0, width, M4):
    """Mahogany frame with a wavy top rail round a woven panel (it folds down as a table)."""
    w, y0, y1 = width - .235, .068, .372
    if width > .8:
        w = width - .29
    r = w / 2
    k = np.linspace(0, 1, 13)
    outer = fillet([(-r, y0), (r, y0), (r - .010, y1 - .012), (-r + .010, y1 - .012)], [.030, .030, .062, .062], d, True)
    inner = [(-r + .032, y0 + .030), (r - .032, y0 + .030), (r - .042, y1 - .050)]
    wave = [(r - .042 - (2 * r - .084) * t, y1 - .046 - .016 * (1 - math.cos(4 * math.pi * t)) / 2 * (1 if .12 < t < .88 else .4)) for t in k[1:-1]]
    hole = fillet(inner + wave + [(-r + .042, y1 - .050)], [.018, .018, .040] + [.03] * len(wave) + [.040], 'mid' if d.near else d, True)
    q = Shell()
    plate(q, outer, .016, 'cane_frame', .006, d, holes=[hole])
    for i in range(len(q.UV)):
        q.UV[i] = q.UV[i][:, ::-1]          # grain along the rails
    s.join(q, M4)
    CANES.append((w, y1 - y0, (y0 + y1) / 2, M4))


CANES = []          # (width, height, middle, placement): the prints are added by helm.py


def box(s, d, x0, width):
    """Cream cloth box under a seat with a chrome bead at the floor."""
    x1, x2 = x0 - width / 2 + .005, x0 + width / 2 - .028
    if x0 > 0:
        x1, x2 = x0 - width / 2 + .052, x0 + width / 2 - .030
    z1, z2 = -1.005, -.492
    out = fillet([(x1, -z2), (x2, -z2), (x2, -z1), (x1, -z1)], .030, d, True)
    q = Shell()
    k = [(0, 0), (1, .350)]
    P = np.stack([np.column_stack([out[:, 0], out[:, 1] + .050 * t * (out[:, 1] < .7), np.full(len(out), FLOOR + h)]) for t, h in k])
    N = np.stack([np.column_stack([out[:, 2:4], 0 * out[:, 0]])] * 2)
    q.grid(P, N, np.stack([np.column_stack([np.full(len(out), h), out[:, 4]]) for _, h in k]), 'cloth', np.array([.45, .9])[:, None] * np.ones(len(out)))
    if not d.far:
        path = np.column_stack([out[:, :2] + out[:, 2:4] * .003, np.full(len(out), FLOOR + .004)])
        tube(q, path[:-1], .0045, 'chrome', d, closed=True, sides=d.pick(8, 5, 4))
    s.join(q, TO_SIM)


# ---- rear bench ---------------------------------------------------------------------------------------------

def bench(s, d):
    """Rear bench: cushion with plain middle, pleated back that curves forward at the ends, cream roll behind it."""
    D, w = .53, .925
    z0 = .505

    def top(a, b):
        t = b / D
        y = .945 + .045 * t - .012 * np.exp(-((b - .24) / .16) ** 2)
        return np.column_stack([a - .022 * np.sign(a) * (1 - t) * np.abs(a) / w, y, z0 - b])
    out = fillet([(-w, 0), (w, 0), (w, D), (-w, D)], [.05, .05, .05, .05], d, True)
    e = np.r_[np.linspace(-w, -.280, 12)[1:-1], np.linspace(.280, w, 12)[1:-1]]
    lines = channel(e, -1, 1, depth=.0030, fold=.0013) + channel([-.280, .280], -1, 1, fold=0., depth=.0055, reach=.010, welt=.0028, cord='cream')
    q = skin(top, out, UP, seams=lines, cover='cream', roll=.045, slack=.0014, seed=77)
    q.sew(s, d)
    q.wall(s, d, .10, 'cream', down=-UP, bulge=.006, welt=0 if d.far else .003, cord_finish='cream')
    prof = Curve([(.93, .380), (1.02, .400), (1.12, .430), (1.21, .468), (1.262, .505), (1.275, .545), (1.255, .580)])
    L, w = prof.length, .860

    def at(a, b):
        p = prof.at(b)
        e = np.abs(a) / w
        return np.column_stack([a * (1 - .02 * b / L), p[:, 0], p[:, 1] - .200 * e ** 3.2])
    out = fillet([(-w, 0), (w, 0), (w, L), (-w, L)], [.03, .03, .05, .05], d, True)
    n = 22
    q = skin(at, out, -AFT, seams=channel(np.linspace(-w, w, n + 1)[1:-1], -1, L + 1, depth=.0030, fold=.0013), cover='cream', roll=.030, slack=.0013, seed=81)
    q.sew(s, d)
    # Panel under the bench.
    x = .955
    P = np.array([[[-x, FLOOR, .010], [x, FLOOR, .010]], [[-x, .93, -.005], [x, .93, -.005]]])
    s.grid(P, np.broadcast_to(-AFT, P.shape), P[..., [1, 0]], 'cloth', np.array([[.4, .4], [.6, .6]]))
    roll(s, d)


def roll(s, d):
    """Cream head roll on the bulkhead: two long cushions that follow its curve with a gap on the centre line."""
    line = Curve([(-.915, 1.352, .560), (-.80, 1.375, .660), (-.62, 1.402, .735), (-.35, 1.422, .770), (0, 1.428, .782), (.35, 1.422, .770), (.62, 1.402, .735), (.80, 1.375, .660), (.915, 1.352, .560)])
    L, W_ = line.length, .235

    def at(a, b):
        p, t = line.at(a), line.tangent(a)
        out = unit(np.cross(t, UP))
        out *= np.where(out[:, 2:3] < 0, -1, 1)
        k = b / W_ - .5
        ends = np.clip(np.minimum(a, L - a) / .22, 0, 1)[:, None]
        return p + out * (b - W_ * .5)[:, None] * (.45 + .55 * ends) + UP * (.052 * (1 - np.abs(2 * k) ** 2.4) - .010 * k)[:, None]
    for a, b, i in ((.0, L / 2 - .004, 0), (L / 2 + .004, L, 1)):
        q = skin(at, fillet([(a, 0), (b, 0), (b, W_), (a, W_)], [.05 if i == 0 else .018, .018 if i == 0 else .05] * 1 + ([.018, .05] if i == 0 else [.05, .018]), d, True), UP,
                 cover='cream', roll=.030, slack=.0014, seed=91 + i)
        q.sew(s, d)
        q.wall(s, d, .030, 'cream', bulge=.002)


# ---- walls, pads, floor ---------------------------------------------------------------------------------------

def pads(s, d):
    """Turquoise pads with vertical pleats, from the dash along both sides and round behind the rear bench."""
    p = PAD_TOP.points(step=.05)
    line = np.concatenate([p * (-1, 1, 1), p[::-1][1:]])
    # Fine pleats beside the driver, plainer ones where they are only seen over the shoulder.
    cut = [0, int(np.argmax(line[:, 2] > -.58)), len(line) - 1 - int(np.argmax(line[::-1, 2] > -.58)), len(line) - 1]
    for i, (a, b) in enumerate(zip(cut[:-1], cut[1:])):
        path = line[a:b + 1] @ TO_SIM[:3, :3]             # simulator -> library axes
        q = S.coaming.shell(detail='mid' if d.near and i else d, path=path, height=PAD_HEIGHT, bulge=.015, pitch=.088, roll=.020, cover='turq', side=-1, seed=21 + i)
        s.join(q, TO_SIM)


POCKET = [(-1.072, 1.282), (-1.128, 1.170), (-1.118, 1.040), (-1.010, .945), (-.780, .935), (-.640, .985), (-.600, 1.120), (-.610, 1.240)]


def walls(s, d):
    """Mahogany side walls with a pocket beside each front seat."""
    for side in (-1, 1):
        def at(a, b):
            """a = metres aft from z -1.75, b = height above the floor."""
            y, z = FLOOR + b, a - 1.75
            return np.column_stack([side * wall_x(y, z), y, z])
        hole = fillet([(z + 1.75, y - FLOOR) for z, y in POCKET], [.05, .06, .06, .09, .09, .09, .07, .05], 'far' if d.far else 'mid', True)
        w = skin(at, [(0, 0), (2.30, 0), (2.30, .74), (0, .81)], (-side, 0, 0), cover='wall', roll=0., slack=0., holes=[hole])
        Q, T = w.pattern(d, rings=[])
        s.add(at(Q[:, 0], Q[:, 1]), w.lining(Q), np.column_stack([Q[:, 1], Q[:, 0]]), T, 'wall', np.interp(Q[:, 1], [0, .25], [.5, 1.]))
        # pocket: chrome edge, walls that go outboard, dark back
        h = np.asarray(hole)
        P = at(h[:, 0], h[:, 1])
        deep = np.array([side * .115, 0, 0])
        n2 = h[:, 2:4]
        N = np.column_stack([0 * n2[:, 0], -n2[:, 1], -n2[:, 0]])
        s.grid(np.stack([P, P + deep * .5, P + deep]), np.stack([N] * 3), np.stack([np.column_stack([np.full(len(h), t), h[:, 4]]) for t in (0, .055, .11)]), 'dark',
               np.array([.8, .4, .2])[:, None] * np.ones(len(h)))
        T2 = Shell()
        cap(T2, [h], 0, 'dark')
        q = T2.P[0]
        s.add(at(q[:, 0], q[:, 1]) + deep, np.tile((-side, 0., 0), (len(q), 1)), q[:, [1, 0]], T2.faces[3][0], 'dark', .25)
        sec = fillet([(-.0065, 0), (.0065, 0), (.0055, .0055), (-.0055, .0055)], [.0005, .0005, .003, .003], d, True)
        from kf.soft.glazing import extrude
        M = w.lining(h[:, :2])
        t = np.roll(P[:-1], -1, 0) - np.roll(P[:-1], 1, 0)
        t = unit(np.concatenate([t, t[:1]]))
        extrude(s, sec[:, [1, 0, 3, 2, 4]] * (1, -1, 1, -1, 1), P, M, np.cross(M, t), 'chrome', closed=True)
        armrest(s, d, side, at)


def armrest(s, d, side, at):
    """Carved mahogany arm rest that stands in the front of the pocket and runs out aft along its floor ("photos")."""
    out = fillet([(-1.085, 1.255), (-1.030, 1.268), (-1.012, 1.190), (-.985, 1.105), (-.900, 1.045), (-.660, 1.030), (-.640, .960), (-.990, .955), (-1.100, 1.030)][::-1],
                 [.045, .06, .025, .03, .09, .10, .10, .022, .022], 'far' if d.far else 'mid', True)
    q = Shell()
    plate(q, np.column_stack([out[:, 0] + 1.75, out[:, 1] - FLOOR, out[:, 2:]]), .052, 'cane_frame', .020, d)
    P, N, UV, C = q.arrays()
    base = at(P[:, 0], P[:, 1])
    M = np.column_stack([-side * N[:, 2], N[:, 1], N[:, 0]])
    for k in (3, 4):
        for F_ in q.faces[k]:
            s.add(base + np.array([-side, 0, 0]) * (P[:, 2:3] - .062), M, UV[:, ::-1], F_, 'cane_frame', np.interp(P[:, 2], [0, .052], [.35, .95]))


def floor(s, d):
    """Cream cloth soles with bright strips, the well of the cabin with its gratings, and two flush latches."""
    q = Shell()
    joint = .485
    def sheet(pts, z=FLOOR, mat='cloth', occ=1.):
        t = Shell()
        plate(t, F.rounded(pts, .004, d), .006, mat, .0018, 'far' if d.far else 'mid', z=z - .006, wall=False)
        for i in range(len(t.UV)):
            t.UV[i] = t.UV[i][:, ::-1]
        q.join(t)
    g = .002
    # library axes here: y = metres to the bow
    xs = [-.985, -.540, -.146, .077, .486, .985]
    for a, b in zip(xs[:-1], xs[1:]):
        sheet([(a + g, .02), (b - g, .02), (b - g, joint - g), (a + g, joint - g)])
    sheet([(-.985, joint + g), (.985, joint + g), (.985, 1.018), (-.985, 1.018)])
    for side in (-1, 1):
        sheet([(side * .985 if side < 0 else .335, 1.018), (-.375 if side < 0 else .985, 1.018), (-.375 if side < 0 else .985, 1.50), (side * .985 if side < 0 else .335, 1.50)])
    cap(q, [box_outline(1.98, 1.0, 0, 'far', (0, .51))], FLOOR - .012, 'void', occ=.2)
    for x in xs[1:-1]:
        q.join(F.moulding.shell(path=[(x, .03, FLOOR), (x, joint, FLOOR)], width=.014, height=.0045, pitch=.21, detail=d))
    q.join(F.moulding.shell(path=[(-.385, .505, FLOOR), (-.385, 1.0, FLOOR)], width=.014, height=.0045, pitch=.21, detail=d))
    if not d.far:
        for x in (-.375, .310):
            q.join(W.latch_lever.shell(detail='mid' if d.near else 'far'), frame((x, joint - .045, FLOOR - .001), (0, 0, 1), (1, 0, 0)))
    s.join(q, TO_SIM)


def bulkheads(s, d):
    """Cream panels under the dash: down and forward to a crease, then aft to the floor as a foot rest; mahogany
    outboard of them; between them the dark mouth of the cabin with its gratings."""
    prof = np.array([(1.415, -1.445), (1.285, -1.455), (.915, -1.632), (FLOOR, -1.452)])        # y, z
    n = unit(np.column_stack([np.diff(prof[:, 1]), -np.diff(prof[:, 0])]))                         # y, z of the faces
    n *= np.where(n[:, 1:] < 0, -1, 1)
    edge = lambda y: np.interp(y, [FLOOR, .915, 1.415], [.835, .870, .775])

    def strip(x0, x1, mat, lift):
        for i in range(3):
            (y0, za), (y1, zb) = prof[i], prof[i + 1]
            P = np.array([[[x0(y0), y0, za + lift], [x1(y0), y0, za + lift]], [[x0(y1), y1, zb + lift], [x1(y1), y1, zb + lift]]])
            N = np.broadcast_to((0, n[i][0], n[i][1]), P.shape)
            uv = np.stack([np.array([[y0, y0], [y1, y1]]), P[..., 0]], -1)
            s.grid(P, N, uv, mat, np.array([[.35, .35], [.8, .8]]) if i < 1 else np.array([[.8, .8], [.6, .6]]) if i == 1 else np.array([[.6, .6], [.55, .55]]))
    c = lambda v: (lambda y: v)
    for side in (-1, 1):
        inner = -.378 if side < 0 else .318
        strip(c(inner), lambda y, side=side: side * edge(y), 'cloth', 0.)
        strip(lambda y, side=side: side * edge(y), c(side * 1.05), 'dark', -.012)
        q = [(inner, y, z + .001) for y, z in prof]
        tube(s, q, .0045, 'cloth', d, ends=None)
        if not d.far:
            tube(s, [(inner, FLOOR + .005, -1.447), (side * .83, FLOOR + .005, -1.447)], .0042, 'chrome', d, ends='flat')
            tube(s, [(side * edge(y), y, z) for y, z in prof], .0050, 'cane_frame', d, ends=None)
    cabin(s, d)


def cabin(s, d):
    """What you see of the cabin: mahogany sides, two gratings, a chrome tube and two round vents."""
    x0, x1, y0 = -.375, .315, .470
    z0, z1 = -1.02, -2.45

    def quad(p, n, mat, occ, along):
        p = np.asarray(p, float).reshape(2, 2, 3)
        uv = np.stack([p @ np.abs(np.cross(n, along)), p @ np.asarray(along, float)], -1)
        s.grid(p, np.broadcast_to(np.asarray(n, float), p.shape), uv, mat, np.asarray(occ, float).reshape(2, 2))
    fold = [(FLOOR, -1.452), (.915, -1.632), (1.285, -1.455), (1.43, -1.445)]
    for x, n in ((x0, (1, 0, 0)), (x1, (-1, 0, 0))):
        quad([(x, y0, z0), (x, y0, -1.452), (x, FLOOR, z0), (x, FLOOR, -1.452)], n, 'dark', [.6, .5, .85, .6], AFT)
        for (ya, za), (yb, zb) in zip([(y0, -1.452)] + fold[:-1], fold):
            for a, b, i, j in ((0., .25, .6, .45), (.25, .6, .45, .35), (.6, 1., .35, .3)):
                at = lambda y, z, t: (x, y, z + (z1 - z) * t)
                quad([at(ya, za, a), at(ya, za, b), at(yb, zb, a), at(yb, zb, b)], n, 'dark', [i, j, i, j], AFT)
    quad([(x0, y0, z1), (x1, y0, z1), (x0, 1.43, z1), (x1, 1.43, z1)], (0, 0, 1), 'dark', [.35] * 4, (1, 0, 0))
    quad([(x0, y0, z0), (x1, y0, z0), (x0, FLOOR, z0), (x1, FLOOR, z0)], (0, 0, -1), 'dark', [.4, .4, .7, .7], (1, 0, 0))
    quad([(x0, 1.43, -1.46), (x1, 1.43, -1.46), (x0, 1.43, z1), (x1, 1.43, z1)], (0, -1, 0), 'cloth', [.5, .5, .3, .3], AFT)
    quad([(x0, y0 - .004, z0), (x1, y0 - .004, z0), (x0, y0 - .004, z1), (x1, y0 - .004, z1)], (0, 1, 0), 'dark', [.4, .4, .2, .2], (1, 0, 0))
    for c, L in ((-1.235, .40), (-1.665, .42)):
        q = F.grating.shell(width=x1 - x0 - .01, length=L, detail='far', mat='wall')
        s.join(q, frame(((x0 + x1) / 2, y0, c), UP, -AFT))
    sill = Shell()
    plate(sill, box_outline(x1 - x0 + .02, .040, .006, d), .012, 'wall', .004, d)
    s.join(sill, frame(((x0 + x1) / 2, FLOOR - .006, z0 - .012), UP, -AFT))
    if not d.far:
        tube(s, [(.240, 1.440, -1.432), (.262, .485, -1.442)], .0085, 'chrome', d)
        for z, y in ((-1.62, .93), (-1.86, .80)):
            s.join(W.vent_round.shell(detail='mid'), frame((x1 - .001, y, z), (-1, 0, 0), UP))


def counted(s, what, build, *a):
    n = s.tris
    build(s, *a)
    COUNT[what] = COUNT.get(what, 0) + s.tris - n


COUNT = {}


def liner(d):
    d = detail_of(d)
    s = Shell()
    for build in (walls, floor, bulkheads):
        counted(s, build.__name__, build, detail_of('mid') if d.near and build is walls else d)
    return s


def upholstery(d):
    d = detail_of(d)
    CANES.clear()
    s = Shell()
    counted(s, 'driver seat', seat, d, -.675, .590, 6, 5)
    counted(s, 'double seat', seat, detail_of('mid') if d.near else d, .505, .950, 9, 9)
    counted(s, 'bench', bench, detail_of('mid') if d.near else d)       # two metres behind the driver
    counted(s, 'pads', pads, d)
    return s

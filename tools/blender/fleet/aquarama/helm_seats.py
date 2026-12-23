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
        ear = np.clip((np.abs(a) / w - .55) / .45, 0, 1)
        y += .036 * ear ** 2 * np.clip((t - .35) / .65, 0, 1) - .016 * np.exp(-((a / (w * .62)) ** 4 + ((b - .22) / .15) ** 2))
        return np.column_stack([x0 + a, y, z0 - b - .018 * ear ** 2 * np.clip((t - .6) / .4, 0, 1)])
    out = fillet([(-w, 0), (w, 0), (w, D), (-w, D)], [.03, .03, .085, .085], d, True)
    bend = [Seam([(-w + .10, D - .115), (w - .10, D - .115)], depth=.0035, reach=.030, pucker=0, dirt=.05)]
    q = skin(top, out, UP, seams=pleats(width, .115, count, D) + (bend if not d.far else []), cover='cream', roll=.042, slack=.0014, seed=seed,
             pulls=[] if d.far else S.corners(out, .042, (.09, .0013)))
    q.sew(s, d)
    q.wall(s, d, .125, 'cream', bulge=.007, welt=0 if d.far else .003, cord_finish='cream')
    back(s, d, x0, width, count, seed + 1)
    box(s, d, x0, width)


def back(s, d, x0, width, count, seed):
    """Backrest: the cream face runs up, over a top 125 mm deep and ends behind it in turquoise piping. The front edge
    is nearly straight, the piping sweeps 17 cm forward to the ends, where both meet in a point ("photos"). The
    outside is one turquoise cover."""
    w = width / 2
    prof = Curve([(1.02, -.622), (1.12, -.616), (1.25, -.606), (1.37, -.596), (1.434, -.587), (1.470, -.564), (1.484, -.528), (1.482, -.486), (1.464, -.446)])
    L = prof.length

    def at(a, b):
        p = prof.at(b)
        e = np.clip(np.abs(a) / w, 0, 1.05) ** 3.2
        k = np.clip((b - L + .15) / .15, 0, 1)
        k = k * k * (3 - 2 * k)
        return np.column_stack([x0 + a, p[:, 0] + .014 * e * (b / L) + .003 * np.sin(a * 9 + seed), p[:, 1] - e * (.032 + .130 * k)])
    out = fillet([(-w, 0), (w, 0), (w, L), (-w, L)], [.02, .02, .060, .060], d, True)
    q = skin(at, out, -AFT, seams=pleats(width, .115, count, L), cover='cream', roll=.026, slack=.0013, seed=seed)
    q.sew(s, d)
    P, N, uv = q.smooth_rim(d)
    if not d.far:
        cord(s, P + N * .001, .0034, 'piping', d, q.lining(uv) * .3 + N, True)
    # Outside: straight aft from the rim, then round the corner to the flat back that leans 9 degrees.
    t = np.linspace(0, 1, d.pick(10, 6, 4))
    low, high = .985, 1.452
    Y = low + (high - low) * np.clip(uv[:, 1] / (L * .84), 0, 1)
    X = x0 + uv[:, 0] * (1 - .060 / w)
    goal = np.column_stack([X, Y, -.533 + (Y - 1.0) * .155])
    rings = np.stack([np.column_stack([P[:, :2] * (1 - k ** 2.6) + goal[:, :2] * k ** 2.6, P[:, 2] + (goal[:, 2] - P[:, 2]) * (1 - (1 - k) ** 2.2)]) for k in t])
    du, dv = np.gradient(rings, axis=0), np.gradient(rings, axis=1)
    dv[:, 0] = dv[:, -1] = (rings[:, 1] - rings[:, -2]) / 2
    M = unit(np.cross(du, dv))
    M *= np.sign((M[-1] @ AFT).mean())
    M[0] = unit(M[1] * .7 + N * .6)
    M[-1] = unit(M[-1] + AFT * 1.5)
    s.grid(rings, M, np.stack([rings[..., 0], rings[..., 1]], -1), 'turq', np.interp(rings[..., 1], [.98, 1.1], [.6, 1.]))
    n = unit(np.array([0, -.155, 1.]))
    T = Shell()
    loop = np.column_stack([goal[:-1, 0] - x0, (goal[:-1, 1] - 1.0) * math.hypot(1, .155)])
    keep = np.r_[True, np.linalg.norm(np.diff(loop, axis=0), axis=1) > 1e-4]
    cap(T, [fillet(loop[keep], 0, 'far', True)], 0, 'turq')
    M4 = frame((x0, 1.0, -.533), n, UP)
    s.join(T, M4)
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
    k = [(0, 0), (1, .385)]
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
    q.wall(s, d, .10, 'cream', bulge=.006, welt=0 if d.far else .003, cord_finish='cream')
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
    path = line @ TO_SIM[:3, :3]             # simulator -> library axes
    q = S.coaming.shell(detail=d, path=path, height=PAD_HEIGHT, bulge=.030, pitch=.088, roll=.020, cover='turq', side=-1, seed=21)
    s.join(q, TO_SIM)


POCKET = [(-1.072, 1.282), (-1.128, 1.170), (-1.118, 1.040), (-1.010, .945), (-.780, .935), (-.640, .985), (-.600, 1.120), (-.610, 1.240)]


def walls(s, d):
    """Mahogany side walls with a pocket beside each front seat."""
    for side in (-1, 1):
        def at(a, b):
            """a = metres aft from z -1.75, b = height above the floor."""
            y, z = FLOOR + b, a - 1.75
            return np.column_stack([side * wall_x(y, z), y, z])
        hole = fillet([(z + 1.75, y - FLOOR) for z, y in POCKET], [.05, .06, .06, .09, .09, .09, .07, .05], d, True)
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
    """Carved mahogany arm rest in the pocket: a post at the front that sweeps down and aft into a rounded bar."""
    line = Curve([(-1.060, 1.262), (-1.058, 1.200), (-1.046, 1.130), (-1.010, 1.068), (-.940, 1.022), (-.840, .996), (-.720, .985), (-.620, .990)])
    n = d.pick(25, 12, 6)
    t = np.linspace(0, 1, n)
    q = line.at(t * line.length)
    P = at(q[:, 0] + 1.75, q[:, 1] - FLOOR) + np.array([side, 0, 0]) * .030
    wide = np.interp(t, [0, .03, .10, .35, .6, 1], [.018, .034, .040, .062, .070, .060])
    deep = np.interp(t, [0, .03, .10, .35, .6, 1], [.020, .040, .048, .064, .070, .070])
    sec = box_outline(1, 1, .36, 'far' if d.far else 'mid')
    sweep(s, sec, P, 'cane_frame', up=(1, 0, 0), scale=np.column_stack([wide, deep]), ends=(True, True))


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
    cap(q, [box_outline(1.98, 1.50, 0, 'far', (0, .75))], FLOOR - .012, 'void', occ=.2)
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
    zz = np.array([z0, -1.45, -1.80, z1])
    dark = [.85, .65, .50, .35]
    for x, n in ((x0, (1, 0, 0)), (x1, (-1, 0, 0))):
        for a, b, i, j in zip(zz[:-1], zz[1:], dark[:-1], dark[1:]):
            top = FLOOR if a > -1.44 else 1.43
            quad([(x, y0, a), (x, y0, b), (x, top, a), (x, top, b)], n, 'dark', [i * .7, j * .7, i, j], AFT)
    quad([(x0, y0, z1), (x1, y0, z1), (x0, 1.43, z1), (x1, 1.43, z1)], (0, 0, 1), 'dark', [.35] * 4, (1, 0, 0))
    quad([(x0, y0, z0), (x1, y0, z0), (x0, FLOOR, z0), (x1, FLOOR, z0)], (0, 0, -1), 'dark', [.4, .4, .7, .7], (1, 0, 0))
    quad([(x0, 1.43, -1.46), (x1, 1.43, -1.46), (x0, 1.43, z1), (x1, 1.43, z1)], (0, -1, 0), 'cloth', [.5, .5, .3, .3], AFT)
    for c, L in ((-1.235, .40), (-1.665, .42)):
        q = F.grating.shell(width=x1 - x0 - .01, length=L, detail='near' if d.near else 'far', mat='wall')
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
        counted(s, build.__name__, build, d)
    return s


def upholstery(d):
    d = detail_of(d)
    CANES.clear()
    s = Shell()
    counted(s, 'driver seat', seat, d, -.675, .590, 6, 5)
    counted(s, 'double seat', seat, d, .505, .950, 9, 9)
    counted(s, 'bench', bench, detail_of('mid') if d.near else d)       # two metres behind the driver
    counted(s, 'pads', pads, d)
    return s

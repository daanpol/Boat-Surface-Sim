"""Seats and pads, sewn with quilt.Skin.

Frame of every seat: origin on the floor under the middle of the seat, X starboard, +Y is where the occupant looks
(to the bow), +Z up. Pads and cushions lie on z = 0 with their top along +Z.

    cushion(...)       box cushion of any outline, with holes, pleats, quilting, piping
    bucket(style)      one-piece bucket: 'mti', 'sport', 'cigarette', 'race', or your own table of stations
    coaming(path)      pleated pad along a cockpit side           pocket(...)  stand-up bolster well (Apache)
    headrest, saddle, sunpad, bench_back, pedestals and frames

A `Form` is the body of a bucket: rows (y, z, half width, bolster height, half width of the centre panel) from the
front lip over the pan and up the back. form(style) returns it, so belts can be laid on the same surface.
"""
import math

import numpy as np
from mathutils import Matrix

from .base import detail_of, frame, part
from .hardware import bar, move, screw, stadium, turn
from .quilt import (Net, Patch, Seam, Skin, _natural, _runs, _spline, along, border, channel, cord, crown, diamonds, draped, normal_of,
                    ogee, plane, rows, swelled, total)
from .shell import Curve, Shell, box_outline, cap, circle_outline, ellipse_outline, fillet, inside, lathe, plate, sweep, tube, unit


def within(seams, line, margin=.003):
    """The parts of a pattern that lie inside a closed line, at least `margin` from it."""
    p = np.asarray(line, float)[:, :2]
    net = Net([p], [True])
    out = []
    for seam in seams:
        s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(seam.line, axis=0), axis=1))]
        t = np.linspace(0, s[-1], max(3, int(s[-1] / .003)))
        q = np.column_stack([np.interp(t, s, seam.line[:, i]) for i in range(2)])
        ok = inside(q, p) & (net.query(q)[0] > margin)
        for a, b in _runs(ok):
            if b - a > 4:
                keep = {k: getattr(seam, k) for k in seam.__dataclass_fields__ if k != 'line'}
                out.append(Seam(q[a:b][:: 2 if b - a > 8 else 1] if (b - a) % 2 else q[a:b], **keep))
    return out


def fullness(outline, rise, reach=.11):
    """Crown for an outline of any shape: rises from the rim and levels out."""
    net = Net([np.asarray(outline, float)[:, :2]], [True])
    return lambda a, b: rise * (1 - np.exp(-(net.query(np.column_stack([a, b]))[0] / reach) ** 1.5))


# ---- cushions -------------------------------------------------------------------------------------------

def corners(outline, r=.03, size=(.10, .0015)):
    """Fold sources near the sharp corners of an outline."""
    o = np.asarray(outline, float)[:, :2]
    lo, hi = o.min(0), o.max(0)
    c = (lo + hi) / 2
    return [(*(np.array(p) + (c - p) / np.linalg.norm(c - p) * r * 1.5), *size) for p in ((lo[0], lo[1]), (hi[0], lo[1]), (hi[0], hi[1]), (lo[0], hi[1]))]


@part
def cushion(s, d, width=.50, length=.50, height=.10, radius=.05, roll=.028, rise=.014, outline=None, holes=(), seams=(), cover='vinyl_white',
            side=None, welt=.0030, piping=None, regions=(), slack=.0012, seed=1, foot=0., pulls=True):
    """Box cushion with its top along +Z. `outline` (rows or points) replaces width, length and radius; `seams` come
    from quilt.pleats, diamonds, ogee, border ... `side` is another cloth for the band, `piping` for the cord."""
    out = box_outline(width, length, radius, d) if outline is None else np.asarray(outline, float)
    swell = crown(width, length, rise) if outline is None else fullness(out, rise)
    skin = Skin(swelled(plane((0, 0, height)), swell), out, list(seams), cover, roll, slack, corners(out, roll) if pulls and not d.far else [],
                list(regions), seed=seed, holes=list(holes), shift=(seed * .37, seed * .19))
    skin.sew(s, d)
    for k in range(1 + len(holes)):
        skin.wall(s, d, height - roll, side, welt=0 if d.far else welt, cord_finish=piping, foot=foot, which=k, floor=0.)


@part
def sunpad(s, d, width=1.6, length=1.9, height=.09, bands=(.33, .34, .33), covers=('vinyl_grey', 'vinyl_white', 'vinyl_grey'), lines=9, seed=5):
    """Sun pad of three panels side by side; the middle one has light cross seams."""
    x = -width / 2
    for i, (share, cover) in enumerate(zip(bands, covers)):
        w = width * share - .004
        q = Shell()
        cross = rows(np.linspace(-length / 2, length / 2, lines + 2)[1:-1], -w / 2, w / 2, depth=.0022, reach=.012, group='cross') if i == 1 else ()
        cushion_into(q, d, width=w, length=length, height=height, radius=.03, roll=.022, seams=cross, cover=cover, seed=seed + i)
        s.join(q, move(x + width * share / 2))
        x += width * share


def cushion_into(shell, d, **kw):
    shell.join(cushion.shell(detail=d, **kw))


@part
def headrest(s, d, width=.26, height=.17, thick=.085, cover='vinyl_black', seam=True, seed=7):
    """Head pad that looks along +Z: two halves with a seam and a soft edge."""
    lines = [Seam([(0, -height), (0, height)], depth=.004, reach=.012, thread=(-.004, .004))] if seam else ()
    cushion_into(s, d, width=width, length=height, height=thick, radius=min(width, height) * .30, roll=thick * .45, rise=.012, seams=lines, cover=cover, seed=seed)


# ---- buckets --------------------------------------------------------------------------------------------

STYLES = {
    # y, z, half width, bolster, centre panel
    'mti': [(.500, .235, .205, .000, .100), (.497, .330, .238, .004, .108), (.440, .405, .256, .020, .118), (.300, .412, .268, .052, .120),
            (.120, .385, .272, .075, .110), (.015, .378, .268, .085, .098), (-.062, .440, .262, .090, .086), (-.105, .560, .262, .095, .080),
            (-.150, .720, .276, .095, .094), (-.185, .850, .288, .082, .118), (-.212, .960, .246, .050, .126), (-.230, 1.060, .178, .022, .118),
            (-.238, 1.140, .120, .000, .095)],
    'sport': [(.470, .280, .225, .000, .150), (.468, .350, .250, .004, .158), (.420, .415, .265, .020, .165), (.280, .425, .275, .055, .170),
              (.110, .405, .278, .075, .168), (.010, .400, .275, .085, .160), (-.060, .460, .268, .090, .155), (-.100, .580, .270, .100, .155),
              (-.150, .740, .282, .098, .160), (-.190, .880, .278, .085, .160), (-.222, 1.000, .250, .055, .155), (-.240, 1.075, .220, .020, .145)],
    'cigarette': [(.450, .500, .235, .000, .140), (.452, .570, .262, .006, .150), (.405, .640, .285, .030, .155), (.280, .655, .298, .085, .155),
                  (.120, .635, .300, .105, .150), (.020, .635, .296, .108, .148), (-.045, .700, .290, .110, .145), (-.080, .820, .290, .112, .142),
                  (-.120, .960, .296, .105, .140), (-.150, 1.080, .268, .070, .130), (-.172, 1.180, .190, .030, .120), (-.186, 1.265, .150, .006, .105)],
    'race': [(.430, .160, .205, .010, .120), (.420, .215, .222, .040, .130), (.320, .238, .235, .080, .138), (.150, .205, .240, .105, .140),
             (.020, .185, .238, .115, .136), (-.060, .235, .236, .120, .130), (-.115, .370, .238, .120, .128), (-.170, .540, .246, .125, .132),
             (-.215, .680, .250, .110, .130), (-.245, .780, .205, .085, .110), (-.268, .870, .178, .098, .095), (-.285, .950, .160, .085, .080),
             (-.293, 1.000, .125, .050, .060)],
}


class Form:
    """Body of a bucket from a table of stations. Pattern coordinates: u across (metres), v along the side profile."""

    def __init__(self, stations, width=1., flat=.52, recline=0., pivot=None):
        t = np.asarray(stations, float).copy()
        t[:, 2:] *= width
        if recline:             # lean the back further around the hip
            i = np.argmin(t[:, 1] + 2 * (t[:, 0] > .1)) if pivot is None else pivot
            c = t[i, :2].copy()
            a = math.radians(recline)
            back = t[i:, :2] - c
            t[i:, :2] = c + np.column_stack([back[:, 0] * math.cos(a) - back[:, 1] * math.sin(a), back[:, 0] * math.sin(a) + back[:, 1] * math.cos(a)])
        self.side = Curve(t[:, :2])
        self.v = np.interp(self.side.t, self.side._f, self.side._s)
        self.length = self.side.length
        self.flat = flat
        self.cols = t[:, 2:]
        self.m = _natural(self.v, self.cols)

    def row(self, v):
        """half width, bolster height, centre panel half width at v"""
        return _spline(self.v, self.cols, self.m, np.clip(np.atleast_1d(v), 0, self.length))

    def rise(self, u, v):
        half, high, _ = self.row(v).T
        k = np.clip((np.abs(u) / half - self.flat) / (1 - self.flat), 0, 1)
        return high * k * k * (3 - 2 * k)

    def surface(self, lift=0., extra=None):
        def at(u, v):
            v = np.asarray(v, float)
            p, t = self.side.at(v), self.side.tangent(v)
            h = lift + (extra(u, v) if extra else 0)
            # Bolsters rise along a smoothed direction, or they would fold over each other where pan and back meet.
            w = .13
            b, k = unit(self.side.at(v + w) - self.side.at(v - w)), self.rise(u, v)
            return np.column_stack([u, p[:, 0] + t[:, 1] * h + b[:, 1] * k, p[:, 1] - t[:, 0] * h - b[:, 0] * k])
        return at

    def outline(self, inset=0., v0=0., v1=None, r0=.07, r1=.06, n=44):
        v1 = self.length if v1 is None else v1
        k = np.linspace(0, math.pi / 2, 9)
        v = np.unique(np.r_[v0 + r0 * (1 - np.cos(k)), np.linspace(v0 + r0, v1 - r1, n), v1 - r1 * (1 - np.cos(k))])
        half = self.row(v)[:, 0] - inset
        for d, r in ((v - v0, r0), (v1 - v, r1)):
            x = np.clip(r - d, 0, r)
            half = half - (r - np.sqrt(np.maximum(r * r - x * x, 0)))
        return np.concatenate([np.column_stack([half, v]), np.column_stack([-half, v])[::-1]])

    def line(self, side, share=1., offset=0., v0=0., v1=None, column=2, n=60):
        """Polyline along the seat at a share of a table column (0 half width, 2 centre panel), side is -1 or 1."""
        v = np.linspace(v0, self.length if v1 is None else v1, n)
        return np.column_stack([side * (self.row(v)[:, column] * share + offset), v])

    def at(self, u, v, lift=0.):
        """Point and outward normal on the seat."""
        f = self.surface(lift)
        a, b = np.atleast_1d(np.asarray(u, float)), np.atleast_1d(np.asarray(v, float))
        return f(a, b), -normal_of(f, a, b)

    def v_at(self, z=None, y=None):
        """Pattern coordinate of a height on the back, or of a distance forward on the pan."""
        v = np.linspace(0, self.length, 400)
        p = self.side.at(v)
        low = v[np.argmin(p[:, 1] + 10 * (p[:, 0] > .25))]
        if z is not None:
            k = v >= low
            return float(np.interp(z, p[k, 1], v[k]))
        k = v <= low
        return float(np.interp(-y, -p[k, 0], v[k]))


def form(style='mti', **kw):
    return Form(STYLES[style] if isinstance(style, str) else style, **kw)


def _flat_seam(line, **kw):
    """Butt seam with a shallow valley, for panels of different cloth."""
    return Seam(line, **{'depth': .0026, 'reach': .006, 'pucker': .0002, **kw})


@part
def bucket(s, d, style='mti', width=1., recline=0., center='vinyl_white', wing='vinyl_black', strip='vinyl_black', piping='vinyl_white', shell='gelcoat',
           quilt=True, seed=11, base=True):
    """One-piece bucket seat. `center`, `wing`, `strip` and `piping` are finishes; `shell` is the hard back.
    Styles: mti (wavy quilt, dark strips, painted shell), sport (cross stitched centre, dark wings, bolster roll),
    cigarette (wrapped shell with head hump), race (bare shell with loose pads and belt slots)."""
    f = form(style, width=width, recline=recline)
    if style == 'race':
        return _race(s, d, f, wing, shell, seed)
    L = f.length
    roll = .030
    out = f.outline(r0=.075, r1=.06)
    seams, regions = [], []
    share = {'mti': .66, 'sport': .64, 'cigarette': .60}.get(style, .62)
    hip, top = f.v_at(z=f.side.at(f.v_at(y=.02))[0, 1] + .03), f.v_at(z=f.side.p[-1, 1] - .10)
    # The wing runs up one side, over the head and down the other: the border is one arch.
    crest = L - .052
    left, right = (f.line(k, share, column=0, v0=.02, v1=crest - .05) for k in (-1, 1))
    k = share * f.row(crest)[0, 0]
    arch = np.concatenate([left, fillet([left[-1], (-k, crest), (k, crest), right[-1]], [0, .035, .035, 0], 'mid')[:, :2], right[::-1]])
    regions.append((np.concatenate([[(-.6, -.1), (-.6, L + .1), (.6, L + .1), (.6, -.1)], arch[::-1]]), wing))
    seams.append(_flat_seam(arch, welt=.0028 if style != 'cigarette' else 0., cord=piping, depth=.006, reach=.010))
    if style == 'mti':
        w = .017
        v0, v1 = .16, crest - .012
        a, b = [f.line(k, v0=v0, v1=v1) for k in (-1, 1)], [f.line(k, offset=w, v0=v0, v1=v1) for k in (-1, 1)]
        for i in range(2):
            seams += [_flat_seam(a[i]), _flat_seam(b[i])]
            regions.append((np.concatenate([a[i], b[i][::-1]]), strip))
        neck = f.v_at(z=f.side.p[-1, 1] - .27)
        for v in (neck, neck + w):
            k = f.row(v)[0, 2] + w
            seams.append(_flat_seam([(-k, v), (k, v)]))
        k = f.row(neck)[0, 2]
        regions.append(([(-k, neck), (k, neck), (k, neck + w), (-k, neck + w)], strip))
        if quilt and not d.far:
            field_ = np.concatenate([a[0], a[1][::-1]])
            wave = ogee(.30, v1 - v0, (.072, .040), (0, (v0 + v1) / 2), thread=d.near)
            for lo, hi in ((v0, neck), (neck + w, v1)):
                box = [(-.2, lo), (.2, lo), (.2, hi), (-.2, hi)]
                seams += within(within(wave, field_, .002), box, .002)
    elif style == 'sport':
        ends = [(-share * f.row(v)[0, 0], share * f.row(v)[0, 0], v) for v in [*np.linspace(.24, hip - .07, 2), *np.linspace(hip + .10, top - .12, 4)]]
        for a, b, v in ends:
            seams.append(Seam([(a, v), (b, v)], depth=.0016, reach=.007, thread=(-.004, .004), group='rows'))
        v = f.v_at(y=.30)           # the front flips up as a bolster
        k = f.row(v)[0, 0]
        seams.append(Seam([(-k, v), (k, v)], depth=.014, reach=.018, pucker=.0006))
    else:
        for k in (-1, 1):
            seams.append(_flat_seam(f.line(k, v0=.10, v1=top), thread=(.004,)))
        for v in (hip + .17, hip + .34):
            k = f.row(v)[0, 2] + .004
            seams.append(_flat_seam([(-k, v), (k, v)], thread=(-.004, .004)))
        v = f.v_at(z=f.side.p[-1, 1] - .23)
        k = share * f.row(v)[0, 0]
        seams.append(Seam([(-k, v), (k, v)], depth=.010, reach=.020))
    seams.append(Seam([(-.30, hip), (.30, hip)], depth=.013, reach=.026, pucker=.0008, dirt=.4))      # pan meets back
    sat = lambda u, v: -.012 * np.exp(-((u / .15) ** 2 + ((v - f.v_at(y=.13)) / .13) ** 2)) - .006 * np.exp(-((u / .15) ** 2 + ((v - hip - .20) / .14) ** 2))
    skin = Skin(f.surface(extra=sat), out, seams, center, roll, .0016, [], regions, seed=seed, flip=True)
    skin.sew(s, d)
    if d.near and style != 'cigarette':
        for side in (-1, 1):
            skin.topstitch(s, f.line(side, offset=-.026, column=0, v0=.10, v1=L - .10, n=160))
    panel = None
    if style in ('mti', 'cigarette'):       # sculpted middle of the hard back, wide at the shoulders
        lo, hi = hip + .02, L - .10
        wide = [(lo, .085), (lo + .22, .115), (hi - .20, .185), (hi - .06, .150), (hi, .095)] if style == 'mti' else [(lo, .150), (hi - .16, .175), (hi, .100)]
        panel = fillet([(w, v) for v, w in wide] + [(-w, v) for v, w in wide[::-1]], .03, 'mid', True)[:-1, :2]
    skin.back(s, d, {'mti': .045, 'sport': .050, 'cigarette': .060}.get(style, .05), shell, wrap={'cigarette': .050}.get(style, .034), reach=.07,
              cloth=wing, panel=panel)


def _race(s, d, f, pad, shell, seed):
    """Moulded shell with loose pads, belt slots and head wings."""
    out = f.outline(r0=.05, r1=.05)
    body = Skin(f.surface(), out, [], shell, .006, 0., flip=True)
    body.sew(s, d)
    body.back(s, d, .004, shell, reach=.02)
    hip = f.v_at(y=.0)
    top = f.length
    seat, back, head = (.05, hip - .015), (hip + .035, f.v_at(z=f.side.p[-1, 1] - .27)), (f.v_at(z=f.side.p[-1, 1] - .20), top - .03)
    for i, ((v0, v1), inset, lift) in enumerate(((seat, .045, .024), (back, .045, .022), (head, .050, .030))):
        line = f.outline(inset, v0, v1, .035, .035)
        mid = (v0 + v1) / 2
        w = f.row(mid)[0, 0]
        seams = [Seam([(-.3, v), (.3, v)], depth=.0035, reach=.012, fold=.0, thread=(0.,)) for v in np.linspace(v0, v1, 4)[1:-1]] if i < 2 else []
        q = Skin(f.surface(lift), line, seams, pad, .018, .001, seed=seed + i, flip=True)
        q.sew(s, d)
        q.wall(s, d, .008)
    v = f.v_at(z=f.side.p[-1, 1] - .245)
    for x in (-1, 1):
        slot_ring(s, d, f, x * .075, v, .080, .022)
    slot_ring(s, d, f, 0, f.v_at(y=.19), .060, .020)


def slot_ring(s, d, f, u, v, width, height):
    """Plastic ring with a dark slot for a belt, laid on the seat."""
    P, N = f.at(u, v, .004)
    hole = box_outline(width, height, height * .45, d)
    q = Shell()
    plate(q, box_outline(width + .022, height + .022, height * .45 + .010, d), .006, 'black', .003, d, holes=[hole], z=-.002)
    cap(q, [hole], .0004, 'slot', occ=.1)
    t = f.side.tangent(np.array([v]))[0]
    s.join(q, frame(P[0], N[0], (0, t[0], t[1])))


# ---- stand-up pockets and coamings ----------------------------------------------------------------------

@part
def coaming(s, d, path=((0, -.8, 0), (0, 0, 0), (0, .8, 0)), height=.20, bulge=.014, pitch=.085, roll=.018, cover='vinyl_grey', side=1, seams=True,
            section=None, seed=21, edge='gasket'):
    """Pleated pad along a cockpit side. It hangs down from `path` (its top edge, on the wall) and faces to the right of
    the walk (side=1) or to the left (-1). It is roll + bulge thick; the edge rolls back onto the wall. `section`
    replaces the gentle bulge: points (out from the wall, up) from the bottom to the top."""
    sec = section or [(roll, -height), (roll + bulge * .75, -height * .74), (roll + bulge, -height * .42), (roll + bulge * .80, -height * .16), (roll + bulge * .2, 0)]
    f = along(path, sec, flip=side < 0)
    L, H = f.length, f.height
    lines = channel(np.arange(1, round(L / pitch)) * L / round(L / pitch), -.02, H + .02) if seams else ()
    skin = Skin(f, [(0, 0), (L, 0), (L, H), (0, H)], list(lines), cover, roll, .0010, seed=seed, flip=side > 0)
    skin.sew(s, d)
    skin.wall(s, d, .010, foot=.002)


@part
def pocket(s, d, width=.45, depth=.73, height=.90, radius=.20, pitch=.045, cover='vinyl_grey', seed=31):
    """Padded stand-up well, U shaped in plan and open to the bow, lined with channel pleats. Origin at the floor in
    the middle of the round end's centre line; the rim pad goes on top (see cushion with an outline)."""
    w = width / 2
    k = np.linspace(0, math.pi, 25)
    pts = [(-w, y, 0) for y in np.linspace(depth, radius + .02, 5)]
    pts += [(-w * math.cos(t) if radius >= w else -(w - radius) * np.sign(math.cos(t)) - radius * math.cos(t), radius * (1 - math.sin(t)), 0) for t in k]
    pts += [(w, y, 0) for y in np.linspace(radius + .02, depth, 5)]
    c = Curve(pts)
    f = along(c.points(step=.03), [(0, 0), (.022, height * .10), (.026, height * .5), (.022, height * .9), (.0, height)], flip=False)
    n = round(f.length / pitch)
    lines = channel(np.arange(1, n) * f.length / n, -.02, f.height + .02, depth=.007, fold=0., reach=.013)
    skin = Skin(f, [(0, 0), (f.length, 0), (f.length, f.height), (0, f.height)], lines, cover, .012, .0008, seed=seed, flip=False)
    side = normal_of(f, np.array([f.length / 2]), np.array([f.height / 2]))[0]
    skin.flip = side[1] < 0          # the cloth looks into the well, towards the bow in the round end
    skin.sew(s, d)


# ---- benches --------------------------------------------------------------------------------------------

@part
def bench_seat(s, d, width=.66, depth=.50, height=.13, roll=.045, front=.05, panels=6, margin=.10, cover='vinyl_white', side=None, piping=None, sat=.012, seed=41):
    """Seat cushion of a classic bench: plain rolls at both sides, pleats between them that run fore and aft, a raised
    front roll and a hollow where people sit. Lies on z = 0, front along +Y."""
    w = width / 2
    inner = np.linspace(-w + margin, w - margin, panels + 1)
    out = box_outline(width, depth, .055, d)
    lines = channel(inner[1:-1], -depth, depth) + channel([inner[0], inner[-1]], -depth, depth, fold=0., depth=.0045, reach=.010, welt=.0026, cord=piping)

    def shape(a, b):
        r = .012 * np.exp(-((b - depth / 2 + .055) / .045) ** 2)                    # front roll
        side_ = .012 * np.exp(-((np.abs(a) - w + .05) / .05) ** 2)
        return r + side_ - sat * np.exp(-((a / (w * .75)) ** 4 + ((b + .02) / (depth * .36)) ** 4))
    skin = Skin(swelled(plane((0, 0, height)), total(crown(width, depth, .012), shape)), out, lines, cover, roll, .0014,
                corners(out, roll), seed=seed)
    skin.sew(s, d)
    skin.wall(s, d, height - roll, side, bulge=.006, welt=0 if d.far else .003, cord_finish=piping, floor=0.)


@part
def bench_back(s, d, width=.66, height=.50, thick=.12, lean=14, panels=6, margin=.10, top=.055, cover='vinyl_white', shell='vinyl_grey', piping=None, seed=43):
    """Backrest of a classic bench: the pleated face runs up, over a round top and ends behind it in a piping; the
    outside is another vinyl that wraps the ends. Stands on z = 0, face to +Y."""
    a = math.radians(lean)
    up, out = np.array([0, -math.sin(a), math.cos(a)]), np.array([0, math.cos(a), math.sin(a)])
    k = np.linspace(0, math.radians(150), 9)
    face = [up * z for z in np.linspace(0, height - top, 6)]
    over = [up * (height - top) + up * top * math.sin(t) - out * top * (1 - math.cos(t)) for t in k[1:]]
    prof = Curve([p + out * .012 * math.sin(math.pi * min(i / 5, 1)) for i, p in enumerate(face)] + over)
    L = prof.length
    w = width / 2
    inner = np.linspace(-w + margin, w - margin, panels + 1)
    lines = channel(inner[1:-1], -.1, L + .1) + channel([inner[0], inner[-1]], -.1, L + .1, fold=0., depth=.0045, reach=.010, welt=.0026, cord=piping)
    r = .05
    outline = fillet([(-w, 0), (w, 0), (w, L), (-w, L)], [.02, .02, r, r], d, True)
    skin = Skin(draped(prof), outline, lines, cover, .028, .0014, seed=seed, flip=True)
    skin.sew(s, d)
    P, N, q = skin.smooth_rim(d)
    if not d.far:
        cord(s, P + N * .001, .0036, piping or shell, d, skin.lining(q) * .4 + N, True)
    # Outside: from the rim to a full, softly bent back.
    n = d.pick(9, 6, 4)
    t = np.linspace(0, 1, n)
    mid = up * (height * .46) - out * thick
    rings = []
    for x in t:
        to = np.column_stack([P[:, 0] * (1 - .16 * x ** 2), P[:, 1:] * (1 - x) + mid[1:] * x])
        deep = -out * thick * (math.sin(x * math.pi / 2) ** .7 - x) * .9
        rings.append(to + deep)
    rings = np.array(rings)
    du, dv = np.gradient(rings, axis=0), np.gradient(rings, axis=1)
    dv[:, 0] = dv[:, -1] = (rings[:, 1] - rings[:, -2]) / 2
    M = unit(np.cross(du, dv))
    if (M[n // 2] @ -out).mean() < 0:
        M = -M
    M[0] = unit(M[1] * .6 + N)
    s.grid(rings, M, np.stack([rings[..., 0], rings[..., 2]], -1), shell)
    q = rings[-1]
    s.add(np.concatenate([q[:-1], [q[:-1].mean(0)]]), np.tile(-out, (len(q), 1)), np.zeros((len(q), 2)),
          [(i, (i + 1) % (len(q) - 1), len(q) - 1) for i in range(len(q) - 1)], shell)


# ---- saddle ---------------------------------------------------------------------------------------------

@part
def saddle(s, d, cover='vinyl_blue', lower='leather_twill_black', thread='thread', seed=51):
    """Saddle of a stand-up racer (Sea-Doo Ergolock): front hump, narrow waist for the knees, sitting hollow and a
    separate rear wedge. Origin under the sitting point on the footwell floor level (0.40 m below the seat top)."""
    # y, top, half width at the top, knee half width, bottom half width
    t = np.array([(.62, .545, .115, .150, .215), (.50, .560, .150, .165, .225), (.34, .545, .165, .150, .225), (.20, .480, .150, .118, .215),
                  (.05, .425, .150, .118, .210), (-.12, .410, .165, .150, .215), (-.28, .425, .168, .165, .218), (-.38, .455, .160, .168, .215)])
    u = np.array([-.52, -.44, -.33, -.22, -.13, -.055, 0, .055, .13, .22, .33, .44, .52])
    grid = []
    for y, top, a, knee, low in t:
        half = [(0, top), (a * .42, top - .004), (a * .86, top - .030), (max(a, knee) * .99, top - .095), (knee, top - .20), ((knee + low) / 2, top - .31), (low, top - .39)]
        grid.append([(-x, y, z) for x, z in half[::-1]] + [(x, y, z) for x, z in half[1:]])
    v = np.r_[0, np.cumsum(np.hypot(np.diff(t[:, 0]), np.diff(t[:, 1])))]
    f = Patch(grid, u, v)
    L = v[-1]
    line = lambda k: np.column_stack([k * np.interp(np.linspace(0, L, 30), v, [.20, .20, .20, .17, .17, .19, .20, .20]), np.linspace(0, L, 30)])
    seams = [Seam(line(k), depth=.005, reach=.010, thread=(-.004 * k, -.011 * k)) for k in (-1, 1)]
    seams.append(Seam([(-.16, .30), (0, .27), (.16, .30)], depth=.003, reach=.008, thread=(-.004, .004)))
    a, b = line(-1), line(1)
    regions = [(np.concatenate([[(-.7, -.1)], [(-.7, L + .1)], a[::-1]]), lower), (np.concatenate([[(.7, L + .1)], [(.7, -.1)], b]), lower)]
    for k in (-1, 1):       # the pressed X on the flank
        for m in (-1, 1):
            seams.append(Seam([(k * .30, .42 - m * .10), (k * .42, .42 + m * .10)], depth=.004, reach=.012, dirt=.1, group='x'))
    skin = Skin(f, fillet([(-.50, 0), (.50, 0), (.50, L), (-.50, L)], .05, d, True), seams, cover, .016, .001, regions=regions, seed=seed)
    skin.flip = normal_of(f, np.array([0.]), np.array([L / 2]))[0][2] < 0
    skin.sew(s, d)
    skin.wall(s, d, .012)
    wedge = Curve([(0, -.375, .455), (0, -.43, .520), (0, -.52, .545), (0, -.62, .535), (0, -.70, .505)])
    w = Skin(draped(wedge), fillet([(-.155, 0), (.155, 0), (.115, wedge.length), (-.115, wedge.length)], .05, d, True),
             [Seam([(-.085, .06), (.085, .06), (.06, wedge.length - .05), (-.06, wedge.length - .05)], closed=True, depth=.003, reach=.009, thread=(.004,))],
             cover, .035, .001, seed=seed + 1)
    w.flip = normal_of(draped(wedge), np.array([0.]), np.array([.15]))[0][2] < 0
    w.sew(s, d)
    w.wall(s, d, .055, lower, foot=.02)


# ---- frames and pedestals -------------------------------------------------------------------------------

@part
def pedestal(s, d, width=.42, depth=.40, height=.24, taper=.08, mat='gelcoat'):
    """Moulded box base with soft corners, narrower at the floor."""
    low, high = box_outline(width - taper, depth - taper, .05, d), box_outline(width, depth, .05, d)
    n = d.pick(6, 4, 2)
    rings, norms = [], []
    for t in np.linspace(0, 1, n):
        q = low[:, :2] * (1 - t) + high[:, :2] * t
        rings.append(np.column_stack([q, np.full(len(q), height * t)]))
        norms.append(unit(np.column_stack([high[:, 2:4], np.full(len(q), -taper / 2 / height)])))
    s.grid(np.array(rings), np.array(norms), np.stack([np.column_stack([high[:, 4], np.full(len(high), height * t)]) for t in np.linspace(0, 1, n)]), mat,
           np.stack([np.full(len(high), .55 + .45 * t) for t in np.linspace(0, 1, n)]))
    cap(s, [high], height, mat)


@part
def lattice(s, d, width=.44, depth=.46, height=.34, mat='alloy'):
    """Machined seat frame of the Cigarette: two plates with triangular windows and cross tubes."""
    t = .012
    for x in (-1, 1):
        q = Shell()
        out = fillet([(-depth / 2, 0), (depth / 2, 0), (depth / 2 - .03, height * .22), (depth * .36, height), (-depth * .42, height), (-depth / 2 + .02, height * .22)],
                     [.012, .012, .02, .02, .02, .02], d, True)
        m, h = depth, height
        holes = [[(-.36 * m, .20 * h), (-.06 * m, .20 * h), (-.28 * m, .76 * h)], [(-.20 * m, .84 * h), (.16 * m, .84 * h), (-.01 * m, .36 * h)],
                 [(.02 * m, .20 * h), (.37 * m, .20 * h), (.24 * m, .74 * h)]]
        holes = [fillet(k if np.cross(np.subtract(k[1], k[0]), np.subtract(k[2], k[0])) > 0 else k[::-1], .014, d, True) for k in holes]
        plate(q, out, t, mat, .0012, d, holes=holes)
        back = Shell()
        back.join(q, Matrix.Scale(-1, 4, (0, 0, 1)))
        M = Matrix(((0, 0, 1, 0), (1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
        s.join(q, move(x * width / 2) @ M)
        s.join(back, move(x * width / 2 + t) @ M)
        plate(foot := Shell(), box_outline(.05, depth + .02, .012, d), .008, mat, .002, d)
        for y in (-.42, .42):
            foot.join(screw.shell(.014, 'hex', detail=d), move(0, y * depth, .008))
        s.join(foot, move(x * width / 2 + t / 2))
    for y, z in ((-.38, .10), (.38, .10), (.26, .93), (-.34, .93)):
        tube(s, [(-width / 2, y * depth, z * height), (width / 2, y * depth, z * height)], .011, mat, d, ends=None)


@part
def grab_billet(s, d, length=.32, mat='alloy'):
    """Machined grab bar with chamfered ends on two posts (back of the Cigarette seats). Along X."""
    q = Shell()
    bar(q, length, .030, .022, mat, d, edge=.004, z=.045, ramp=.8, axis='X')
    s.join(q)
    for x in (-.30, .30):
        lathe(p := Shell(), fillet([(.014, 0), (.011, .010), (.011, .048)], [0, .004, 0], d), mat, d)
        s.join(p, move(x * length))


@part
def armrest(s, d, length=.34, width=.075, height=.06, cover='vinyl_black', seed=61):
    """Padded armrest along Y with a stitched top seam."""
    cushion_into(s, d, width=width, length=length, height=height, radius=.028, roll=.024, rise=.004,
                 seams=[Seam([(0, -length), (0, length)], depth=.0015, reach=.006, thread=(-.0035, .0035))], cover=cover, seed=seed, welt=0.)

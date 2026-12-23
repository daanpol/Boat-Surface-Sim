"""Vests: the race buoyancy vest of the watercraft rider and the race jacket of the offshore crews.

    watercraft(fig)   segmented foam vest with four belts, at most 3,000 triangles
    offshore(fig)     bulky race jacket with a high collar and two belts, at most 3,500 triangles

One object each, weighted to chest, spine and collar bones. The outer cloth is the slot `paint_fabric_*`: its graphics
come from paint_watercraft and paint_offshore. Sewing tools: small.py.
"""
from functools import lru_cache

import numpy as np

import hz
import paint
import small
from small import MM, beside, ramp, swell, unit

# ---- padded cloth ---------------------------------------------------------------------------------------------------


def straight(value):
    return lambda x: np.full(np.shape(x), float(value))


def between(a, b, share=.5):
    return lambda x: a(x) + share * (b(x) - a(x))


class Foam:
    """Height of padded cloth above its sheet: a thickness that seams, belts and edges press down.
    press(line, along, floor, radius, half): `line` as in small.beside, flat over +-half, foam full after `radius`."""

    def __init__(self, sheet, thickness, fine):
        self.sheet, self.thickness, self.fine, self.lines = sheet, thickness, fine, []
        self.pitch = sheet.spacing

    def press(self, line, along='v', floor=5 * MM, radius=20 * MM, half=0.0, where=None, sewn=True):
        self.lines.append((line, along, floor, radius, half, where, sewn))
        return self

    def edge(self, line, along='v', floor=7 * MM, radius=16 * MM):
        """A border of the piece: pressed, but without a seam of its own."""
        return self.press(line, along, floor, radius, sewn=False)

    def __call__(self, u, v):
        _, _, pu, pv = self.sheet.at(u, v)
        lu, lv = np.linalg.norm(pu, axis=-1), np.linalg.norm(pv, axis=-1)
        h, detail = self.thickness(u, v), 0
        for line, along, floor, radius, half, where, sewn in self.lines:
            gap = np.abs(v - line(u)) * lv if along == 'v' else np.abs(u - line(v)) * lu
            d = np.maximum(gap - half, 0)
            share = 1 if where is None else where(u, v)
            low = np.minimum(h, floor)
            h = h + share * (low + (h - low) * swell(d, radius(u, v) if callable(radius) else radius) - h)
            if self.fine:
                run = u * self.pitch[0] if along == 'v' else v * self.pitch[1]
                detail = detail + share * gathers(d, run)
                if sewn:
                    detail = detail + share * stitches(gap, run)
        return h + detail


def gathers(d, run):
    """Small folds that run into a seam."""
    wave = np.sin(run / .0017 + 1.6 * np.sin(run / .0061)) + .6 * np.sin(run / .0029 + 2 * np.sin(run / .013))
    return .55 * MM * wave * np.exp(-((d - .004) / .006) ** 2)


def stitches(d, run, pitch=.0042):
    dash = ramp(np.abs(np.mod(run, pitch) / pitch - .5), .42, .34)
    return .45 * MM * dash * np.exp(-(d / .0007) ** 2)


def tape(fine):
    """Bound edge: a 9 mm tape folded over the foam, sewn on with two rows."""
    if not fine:
        return lambda p, along: [(10.2 * MM, 1.5 * MM)]

    def edge(p, along):
        row = lambda x, shift: stitches(np.full(along.shape, abs(shift) * MM), along + x)
        flat = [(x * MM, 7.9 * MM + row(0, x - 2.6) + row(.002, x - 5.6)) for x in np.linspace(.5, 7.0, 14)]
        turn = [((7.0 + 3.4 * np.sin(a)) * MM, (4.3 + 3.6 * np.cos(a)) * MM) for a in np.linspace(.25, 2.4, 9)]
        return [(.2 * MM, 6.8 * MM), *flat, *turn, (9.0 * MM, 0)]
    return edge


def dive(fine):
    """An edge that disappears in a seam under the next piece."""
    return lambda p, along: [(2.5 * MM, 2.5 * MM), (6 * MM, 0)] if fine else [(6 * MM, 0)]


def mixed(a, b, share):
    """Edge a where share(points) is 0, edge b where it is 1. The shorter section is stretched to the longer one."""
    def edge(p, along):
        pairs = [np.array([[np.broadcast_to(x, along.shape) for x in q] for q in e(p, along)]) for e in (a, b)]
        n = max(map(len, pairs))
        first, last = (np.stack([q[min(int(i * len(q) / n), len(q) - 1)] for i in range(n)]) for q in pairs)
        return first + (last - first) * share(p)
    return edge


def dense(sheet, low, high, left, right, size):
    """Even fine grid between two rows and two columns."""
    p = sheet.at(*small.lines(sheet, [low, high], [left, between(left, right), right]))[0]
    n = max(np.linalg.norm(p[1] - p[0], axis=-1).max(), .02) / size * 1.2
    m = max(np.linalg.norm(np.diff(p, axis=1), axis=-1).sum(-1).max(), .02) / size * 1.2
    rows = [between(low, high, k) for k in np.linspace(0, 1, int(n))]
    columns = [between(left, right, k) for k in np.linspace(0, 1, int(m))]
    return small.lines(sheet, rows, columns)


def mirrored(obj):
    """The same piece on the other side of the body."""
    twin = hz.scene.duplicate(obj, obj.name + '_l')
    twin.data.transform(np.diag([-1.0, 1, 1, 1]).tolist())
    return hz.mesh.flip(twin)


def welded(half):
    """A right half and its mirror image as one piece."""
    whole = hz.scene.join([half, mirrored(half)], half.name)
    return hz.mesh.merge(whole, .02 * MM)


def spine_weights(p):
    """Foam follows the chest and gives way to the spine at the lower edge."""
    x, z = np.abs(p[:, 0]), p[:, 2]
    collar = .35 * ramp(x, .06, .15) * ramp(z, 1.38, 1.47)
    chest, upper = ramp(z, 1.12, 1.29), ramp(z, 1.00, 1.15)
    side = lambda s: collar * (p[:, 0] * s > 0)
    return {'chest': chest * (1 - collar), 'spine2': upper * (1 - chest), 'spine1': (1 - upper) * (1 - chest),
            'clavicle_R': side(1), 'clavicle_L': side(-1)}


def sewn_together(name, game, fine):
    """The game object and its fine twin out of their pieces. Hardware pieces carry the mark 'hard'."""
    out = []
    for suffix, pieces in (('', game), ('_hi', fine)):
        soft = [o for o in pieces if not o.get('hard')]
        hard = [o for o in pieces if o.get('hard')]
        for o in pieces:
            small.weigh(o, spine_weights, rigid=bool(o.get('hard')))
        if not suffix:
            small.unfold(soft)
            small.unfold(hard, hard=True)
        out.append(hz.scene.join(pieces, name + suffix) if suffix else small.assemble(name, pieces))
    return out


# ---- the watercraft vest ------------------------------------------------------------------------------------------------

BELT = .030                                 # width of the webbing
BELTS = (1.088, 1.151, 1.214, 1.277)        # height of the four belts at the front opening
GAP = 7 * MM                                # inner side of the foam above the skin


def _round_the_ribs(front, side, rear, x=.007):
    """A row of the lower front: from the front opening under the arm to the seam with the back panel."""
    return (0, .02, (front + rear) / 2), [(x, .15, front), (.13, .09, (2 * front + side) / 3), (.165, 0, side), (.122, -.05, rear)]


WRAP = [_round_the_ribs(1.040, 1.032, 1.026, .012),
        *[_round_the_ribs(z, 1.067 + .0477 * k, 1.062 + .046 * k) for k, z in enumerate(BELTS)],
        ((0, .02, 1.28), [(.007, .137, 1.318), (.08, .14, 1.312), (.145, .105, 1.290), (.172, .04, 1.250), (.176, -.02, 1.240),
                          (.141, -.094, 1.250)])]
CHEST = [((.05, .03, 1.30), [(.007, .137, 1.318), (.08, .14, 1.312), (.150, .104, 1.296)]),
         ((.07, .02, 1.34), [(.018, .122, 1.350), (.085, .125, 1.350), (.141, .106, 1.335)]),
         ((.085, .01, 1.37), [(.038, .103, 1.388), (.09, .105, 1.390), (.135, .096, 1.380)]),
         ((.095, 0, 1.39), [(.056, .082, 1.424), (.095, .08, 1.430), (.134, .075, 1.420)]),
         ((.105, -.005, 1.40), [(.071, .056, 1.460), (.105, .05, 1.462), (.138, .043, 1.452)]),
         ((.112, -.01, 1.405), [(.081, .024, 1.495), (.112, .02, 1.490), (.143, .012, 1.474)]),
         ((.116, -.012, 1.405), [(.087, -.012, 1.512), (.116, -.014, 1.502), (.145, -.018, 1.488)]),
         ((.116, -.02, 1.40), [(.093, -.062, 1.490), (.114, -.066, 1.484), (.134, -.070, 1.473)])]
BACK = [((.03, .02, 1.02), [(0, -.080, 1.020), (.06, -.085, 1.021), (.122, -.048, 1.026)]),
        ((.03, .02, 1.09), [(0, -.066, 1.070), (.06, -.070, 1.081), (.122, -.042, 1.112)]),
        ((.03, .02, 1.15), [(0, -.066, 1.126), (.06, -.078, 1.138), (.124, -.060, 1.172)]),
        ((.03, .01, 1.21), [(0, -.075, 1.184), (.06, -.092, 1.197), (.132, -.080, 1.233)]),
        ((.03, .01, 1.27), [(0, -.085, 1.243), (.07, -.105, 1.257), (.145, -.100, 1.292)]),
        ((.03, 0, 1.33), [(0, -.092, 1.302), (.07, -.113, 1.317), (.146, -.108, 1.346)]),
        ((.03, 0, 1.38), [(0, -.089, 1.376), (.07, -.112, 1.382), (.142, -.108, 1.390)]),
        ((.03, 0, 1.40), [(0, -.084, 1.430), (.07, -.100, 1.437), (.140, -.090, 1.437)]),
        ((.06, -.01, 1.40), [(0, -.080, 1.474), (.03, -.079, 1.476), (.060, -.066, 1.488), (.083, -.046, 1.501), (.146, -.050, 1.477)])]


@lru_cache(maxsize=1)
def _race_sheets(fig):
    skin = small.skin_of(fig)
    return (small.drape(WRAP, skin, GAP, across=28, mirrored=True), small.drape(CHEST, skin, GAP, across=14),
            small.drape(BACK, skin, GAP, across=16, mirrored='welded'))


def _wrap_columns(sheet):
    """Columns of the lower front: opening, front pad, groove at the corner of the ribs, side pad, groove, rear pad."""
    w = sheet.width
    corner, flank, first = straight(.37 * w), straight(.69 * w), straight(0)
    return dict(first=first, near=beside(sheet, first, 9 * MM, 'u'), front=straight(.19 * w), before=beside(sheet, corner, -10 * MM, 'u'),
                corner=corner, after=beside(sheet, corner, 10 * MM, 'u'), side=straight(.53 * w), flank=flank, rear=straight(.85 * w),
                last=straight(w))


def _wrap(sheet, fine, cloths, belt, thickness, bulge, seams):
    """Lower front half: from the front opening round the ribs, with a groove for the belt on every inner station.
    A pad is thickness(share of the width) high at most, and `bulge` times its clear height above the belts."""
    row, w, at, top = [straight(r) for r in sheet.row], sheet.width, _wrap_columns(sheet), len(sheet.row) - 1

    def room(u, v):
        """Clear height of the pad between the belts above and below it: narrow pads bulge less."""
        k = np.clip(np.searchsorted(sheet.row, v, 'right') - 1, 0, top - 1)
        rows = np.array(sheet.row)
        length = (rows[k + 1] - rows[k]) * np.linalg.norm(sheet.at(u, (rows[k] + rows[k + 1]) / 2)[3], axis=-1)
        return length - np.where((k == 0) | (k == top - 1), .5, 1) * belt

    foam = Foam(sheet, lambda u, v: np.minimum(thickness(u / w), 12 * MM + bulge * room(u, v)), fine)
    for r in row[1:top]:
        foam.press(r, floor=12 * MM, radius=lambda u, v: np.minimum(.6 * thickness(u / w), .5 * room(u, v)), half=belt / 2, sewn=False)
    for name in seams:
        foam.press(at[name], 'u', 8.5 * MM, 18 * MM)
    foam.edge(at['first'], 'u').edge(at['last'], 'u').edge(row[0], radius=14 * MM).edge(row[top], floor=6 * MM)
    if fine:
        u, v = dense(sheet, row[0], row[top], at['first'], at['last'], fine)
    else:
        step = lambda line, mm: beside(sheet, line, mm * MM)
        rows = [row[0], step(row[0], 9)]
        half = belt / MM / 2
        for k in range(1, top):
            low, high = step(row[k], -half), step(row[k], half)
            above = step(row[k + 1], -half) if k < top - 1 else row[top]
            rows += [low, high, between(high, above, .25), between(high, above, .75)]
        u, v = small.lines(sheet, [*rows, row[top]], list(at.values()))
    under_arm = lambda p: ramp(p[..., 0], .138, .150) * ramp(-p[..., 1], -.118, -.108)
    bound = tape(fine)
    return small.cloth('wrap', sheet, u, v, foam, {'left': bound, 'right': bound, 'bottom': bound, 'top': mixed(dive(fine), bound, under_arm)},
                       cloths, taped=lambda p: p[2] < 1.2 or p[0] > .144 or p[0] < .012 or p[1] < 0)


def _chest_foam(sheet, fine, plain=False):
    """Foam of the upper front. plain: one bulky pad, else thinner with a seam across the chest."""
    row, w = sheet.row, sheet.width
    cut = lambda u: row[2] + (row[1] - row[2]) * u / w      # a seam that drops towards the arm
    thick = lambda u, v: (29 - 12 * ramp(v, row[2], row[5]) - 14 * ramp(v, row[6] - .6, row[7] - .5)) * MM
    if plain:
        thick = lambda u, v: (36 - 16 * ramp(v, row[2], row[5]) - 17 * ramp(v, row[6] - .6, row[7] - .5)) * MM
    foam = Foam(sheet, thick, fine)
    if not plain:
        foam.press(cut, floor=8 * MM, radius=18 * MM)
    foam.edge(straight(0), 'u').edge(straight(w), 'u').edge(straight(row[0]), floor=6 * MM, radius=17 * MM)
    return foam, cut


def _chest(sheet, fine, cloths, plain=False):
    """Upper front half: chest pad and shoulder strap. Its end lies under the yoke of the back."""
    row, (first, last), (foam, cut) = [straight(r) for r in sheet.row], (straight(0), straight(sheet.width)), _chest_foam(sheet, fine, plain)
    if fine:
        u, v = dense(sheet, row[0], row[7], first, last, fine)
    else:
        step = lambda line, mm, along='v': beside(sheet, line, mm * MM, along)
        rows = [row[0], step(row[0], 10), step(cut, -10), cut, step(cut, 10), row[3], row[4], row[5], row[6], row[7]]
        u, v = small.lines(sheet, rows, [first, step(first, 10, 'u'), between(first, last), step(last, -10, 'u'), last])
    hidden = lambda p: ramp(-p[..., 1], .030, .052)                      # the strap ends under the yoke
    side = mixed(tape(fine), lambda p, along: [(0, 0)], hidden)
    return small.cloth('chest', sheet, u, v, foam, {'left': side, 'right': side, 'bottom': dive(fine)}, cloths)


def _back(sheet, fine, cloths):
    """Right half of the back: a spine of short segments, slanted pads beside it and the yoke that carries the lettering."""
    row, w, first = [straight(r) for r in sheet.row], sheet.width, straight(0)
    last, top = straight(w), len(row) - 1
    here = np.arange(len(sheet.nodes))
    spine_at = [np.interp(np.interp(j, sheet.row, (.034, .036, .040, .046, .053, .060, .06, .06, .06)), line[:, 0], np.arange(w + 1))
                for j, line in zip(here, sheet.nodes)]
    spine = lambda v: np.interp(v, here, spine_at)
    below = lambda u, v: ramp(v, sheet.row[5] - .5, sheet.row[5] + .3) * -1 + 1
    thick = lambda u, v: (30 - 8 * ramp(u / w, .55, 1) - 5 * ramp(v, sheet.row[5], sheet.row[7]) - 6 * ramp(v, sheet.row[7], sheet.row[8])) * MM
    foam = Foam(sheet, thick, fine)
    for r in row[1:6]:
        foam.press(r, floor=8 * MM, radius=19 * MM)
    foam.press(spine, 'u', 8 * MM, 17 * MM, where=below)
    foam.edge(last, 'u').edge(row[0], radius=15 * MM).edge(row[top], floor=6 * MM)
    if fine:
        u, v = dense(sheet, row[0], row[top], first, last, fine)
    else:
        step = lambda line, mm, along='v': beside(sheet, line, mm * MM, along)
        rows = [row[0], step(row[0], 10)]
        for r in row[1:6]:
            rows += [step(r, -10), r, step(r, 10)]
        rows += [row[6], row[7], step(row[top], -9), row[top]]
        columns = [first, step(spine, -9, 'u'), spine, step(spine, 10, 'u'), between(spine, last), step(last, -10, 'u'), last]
        u, v = small.lines(sheet, rows, columns)
    arm = lambda p: ramp(p[..., 2], 1.245, 1.262)
    neck = lambda p: 1 - ramp(p[..., 0], .080, .092)
    return small.cloth('back', sheet, u, v, foam, {'right': mixed(dive(fine), tape(fine), arm), 'bottom': tape(fine),
                                                    'top': mixed(dive(fine), tape(fine), neck)}, cloths,
                       taped=lambda p: p[2] < 1.05 or (p[2] > 1.25 and not (p[2] > 1.47 and p[0] > .09)))


def _belts(sheet, fine, width, make_buckle):
    """A belt on every inner station of the lower front, with buckles over the front opening."""
    at, w, pieces = _wrap_columns(sheet), sheet.width, []
    start = np.interp(.028, sheet.nodes[sheet.row[2], :, 0], np.arange(w + 1))
    for k in range(1, len(sheet.row) - 1):
        r = sheet.row[k]
        stops = [start, *[float(at[c](r)) for c in ('front', 'before', 'after', 'side', 'flank', 'rear')], .96 * w, w]
        u = np.linspace(start, w, 80) if fine else np.array(stops)
        p, n, *_ = sheet.at(u, r)
        belt = small.ribbon(f'belt{k}', p + n * ((12.4 - 7 * ramp(u / w, .95, 1)) * MM)[:, None], n, width + .001, fine=bool(fine))
        middle, out, *_ = sheet.at(0, r)
        buckle = make_buckle(width, fine=bool(fine))
        small.place(buckle, (0, middle[1] + out[1] * .0115, middle[2] + out[2] * .0115), (1, 0, 0), (0, out[1], out[2]))
        pieces += [belt, mirrored(belt), *buckle]
    return pieces


def _collar(chest, back, skin, fine, start=2.3, lean=.45, form=((-7.5, 0), (-6.5, 15), (1.0, 22), (8.6, 17), (10.5, 0)), taper=.16, count=17,
            material='fabric_neoprene'):
    """Padded collar round the neck from station `start` of the chest to the other side. `form`: half-round section in mm,
    (towards the neck negative, upwards). `lean`: how far it leans away from the neck."""
    k = int(start)
    v = np.linspace(chest.row[k] + (start - k) * (chest.row[k + 1] - chest.row[k]), chest.row[6] + .8, 30)
    p, n, pu, pv = chest.at(0, v)
    away = -unit(pu - (pu * unit(pv)).sum(-1, keepdims=True) * unit(pv))
    u = np.linspace(np.interp(.080, back.nodes[-1, :, 0], np.arange(back.width + 1)), 0, 30)
    q, m, qu, qv = back.at(u, back.row[-1])
    toward = unit(qv - (qv * unit(qu)).sum(-1, keepdims=True) * unit(qu))
    half = lambda a, b: np.concatenate([a, b])
    base, out, inward = half(p, q), half(n, m), half(away, toward)
    flip = np.array([-1, 1, 1])
    whole = lambda a: np.concatenate([a, a[-2::-1] * flip])
    count = 220 if fine else count
    calm = whole(base)
    for _ in range(25):
        calm[1:-1] += .25 * (calm[:-2] + calm[2:] - 2 * calm[1:-1])
    base, out, inward = small.spline(calm, count), unit(small.spline(whole(out), count)), unit(small.spline(whole(inward), count))
    ahead = unit(np.gradient(base, axis=0))
    up = unit(np.array([0, 0, 1.0]) + lean * out)
    up = unit(up - (up * ahead).sum(-1, keepdims=True) * ahead)
    side = np.cross(ahead, up)
    side *= np.sign((side * inward).sum(-1).sum())                       # towards the neck
    run = np.linspace(0, 1, count)
    size = (.30 + .70 * ramp(np.minimum(run, 1 - run), 0, taper))[:, None, None]
    form = np.array(form, float)
    if fine:
        form = small.spline(form, 44)
        groove = np.exp(-((np.arange(44) - 30) / 1.2) ** 2)                   # a seam on the side of the neck
        form = form * (1 - .05 * groove[:, None])
    form = form * MM * size
    grid = (base + 5 * MM * out + 3 * MM * inward)[:, None] + form[..., :1] * side[:, None] + form[..., 1:] * up[:, None]
    obj = small.grid_mesh('collar', skin.out(grid, 5 * MM), [material if not isinstance(material, str) else small.finish(material)])
    return hz.mesh.recalc_normals(obj)


def _handle(sheet, fine):
    """Loop between the shoulder blades to pull the rider out of the water."""
    x = np.linspace(-.052, .052, 60 if fine else 9)
    v = sheet.row[7] + .3
    u = np.interp(np.abs(x), sheet.nodes[int(v), :, 0], np.arange(sheet.width + 1))
    p, n, *_ = sheet.at(u, v)
    flip = np.stack([np.where(x < 0, -1, 1), 1 + 0 * x, 1 + 0 * x], -1)
    lift = 22 * MM + 13 * MM * np.sqrt(np.clip(1 - (x / .044) ** 2, 0, 1))
    return small.ribbon('handle', p * flip + n * flip * lift[:, None], n * flip, .025, fine=bool(fine))


def _pocket(sheet, fine, cloths):
    """Flat pocket with a flap on the right chest and a whistle in an elastic loop on it."""
    foam, cut = _chest_foam(sheet, 0)
    w, step = sheet.width, lambda line, mm, along='v': beside(sheet, line, mm * MM, along)
    left, right, low, high = straight(.22 * w), straight(.80 * w), step(cut, 13), step(cut, 62)
    made = []
    for name, a, b, lift in (('pocket', low, high, 5), ('flap', between(low, high, .66), step(high, 2), 7)):
        rows = [a, between(a, b), b] if name == 'pocket' else [a, b]
        u, v = dense(sheet, a, b, left, right, fine) if fine else small.lines(sheet, rows, [left, between(left, right), right])
        rim = [(1.2 * MM, -.8 * MM), (1.6 * MM, -7 * MM)] if fine else [(1.4 * MM, -7 * MM)]
        height = lambda u, v, lift=lift: foam(u, v) + lift * MM
        edge = lambda p, along, lift=lift: [(far, _height_near(sheet, foam, p) + lift * MM + drop) for far, drop in rim]
        made.append(small.cloth(name, sheet, u, v, height, dict.fromkeys(('left', 'right', 'bottom', 'top'), edge), cloths[:1]))
    return made


def _whistle(sheet, fine):
    """Whistle in a webbing loop on the left shoulder strap."""
    foam, _ = _chest_foam(sheet, 0)
    u, v = .5 * sheet.width, sheet.row[4] - .4
    p, n, pu, pv = sheet.at(u, v)
    lift, tight = foam(u, v), bool(fine)
    made = small.place(small.whistle(fine=tight), p + n * (lift - .5 * MM) - .008 * unit(pv), pv, n)
    x = np.linspace(-1, 1, 40 if tight else 6)
    loop = p - .019 * unit(pv) + x[:, None] * .017 * unit(pu) + n * (lift + (9.5 * (1 - np.abs(x) ** 3) - 1.5)[:, None] * MM)
    up = n + .5 * (x ** 3)[:, None] * unit(pu)
    made.append(small.ribbon('loop', loop, up, .014, thick=.0016, fine=tight))
    for o in made:
        o.data.transform(np.diag([-1.0, 1, 1, 1]).tolist())
        hz.mesh.flip(o)
    return made


def _height_near(sheet, foam, p):
    """Foam height at points that lie on the sheet."""
    flat = sheet.nodes.reshape(-1, 3)
    k = np.array([np.argmin(((flat - q) ** 2).sum(1)) for q in p])
    v, u = np.unravel_index(k, sheet.nodes.shape[:2])
    return foam(u, v)


def _race_pieces(fig, fine):
    wrap, chest, back = _race_sheets(fig)
    cloths = [hz.materials.pbr('paint_fabric_vest', '#222427', 0, .6), small.finish('fabric_binding')]
    pads = lambda s: (33 - 8 * ramp(s, .30, .62) - 5 * ramp(s, .75, 1)) * MM
    halves = [_wrap(wrap, fine, cloths, BELT, pads, .44, ('corner', 'flank')), _chest(chest, fine, cloths)]
    return [*halves, *map(mirrored, halves), welded(_back(back, fine, cloths)), *_belts(wrap, fine, BELT, small.side_release),
            _collar(chest, back, small.skin_of(fig), fine), _handle(back, fine),
            *_pocket(chest, fine, cloths), *_whistle(chest, fine)]


def watercraft(fig, detail='near'):
    """Race buoyancy vest: 6 mm above the skin, foam segments with sewn channels, four belts. Max 3,000 triangles."""
    return sewn_together('vest_watercraft', _race_pieces(fig, 0), _race_pieces(fig, 1.1 * MM))


def paint_watercraft(canvas):
    """Black cloth. In the colour of the boat: the pad across the chest and a chevron under the lettering on the back."""
    x, y, z = np.moveaxis(canvas.t.p, -1, 0)
    ax, fine = np.abs(x), canvas.t.metres
    front, rear = y > .02, y < -.03
    canvas.fill(np.ones(z.shape), '#222427', rough=.56)
    seam = 1.3885 - .515 * (ax - .038)                       # the seam across the chest, see _chest_foam
    chest = paint.soft(np.maximum(1.316 - .154 * (ax - .007) - z, z - seam), fine) * front * (z > 1.27)
    canvas.fill(chest, '#f0f0ee', rough=.5, accent=1)
    canvas.fill(paint.soft(np.abs(z - seam - .016) - .0022, fine) * front, '#c9ccd0', rough=.5)
    chevron = np.interp(ax, (0, .06, .146), (1.302, 1.317, 1.346))          # lower seam of the yoke, see BACK
    canvas.fill(paint.soft(np.maximum(chevron + .001 - z, z - chevron - .021), fine) * rear, '#f0f0ee', rough=.5, accent=1)
    canvas.fill(paint.soft(np.abs(z - chevron - .0265) - .0016, fine) * rear, '#c9ccd0', rough=.5)
    canvas.decal(paint.text('KEEL 42', slant=.18), (0, -.14, 1.394), (1, 0, 0), (0, .12, 1), .186, '#f4f4f2', rough=.45)
    canvas.decal(paint.text('KEEL', slant=.18), (-.093, .12, 1.412), (-1, 0, 0), (0, -.4, 1), .058, '#f4f4f2', rough=.45)


# ---- the offshore jacket ------------------------------------------------------------------------------------------------------

WIDE = .044                                 # width of the two belts
ROOM = 15 * MM                              # space for the race suit

JACKET = [_round_the_ribs(1.030, 1.020, 1.014, .010), _round_the_ribs(1.105, 1.085, 1.080), _round_the_ribs(1.212, 1.170, 1.166), WRAP[-1]]
SHELL = [((.03, .02, 1.02), [(0, -.080, 1.012), (.06, -.085, 1.012), (.122, -.048, 1.014)]),
         ((.03, .02, 1.09), [(0, -.066, 1.080), (.06, -.070, 1.080), (.122, -.042, 1.080)]),
         ((.03, .02, 1.17), [(0, -.070, 1.170), (.06, -.085, 1.168), (.125, -.063, 1.166)]),
         ((.03, .01, 1.27), [(0, -.085, 1.262), (.07, -.105, 1.262), (.142, -.097, 1.262)]),
         *BACK[6:]]


@lru_cache(maxsize=1)
def _jacket_sheets(fig):
    skin = small.skin_of(fig)
    return (small.drape(JACKET, skin, ROOM, across=26, mirrored=True), small.drape(CHEST, skin, ROOM, across=14),
            small.drape(SHELL, skin, ROOM, across=16, mirrored='welded'))


def _jacket_back(sheet, fine, cloths):
    """Right half of the back: one broad pad, pressed in by the two belts, with a seam under the yoke."""
    row, w, first = [straight(r) for r in sheet.row], sheet.width, straight(0)
    last, top = straight(w), len(row) - 1
    thick = lambda u, v: (30 - 7 * ramp(u / w, .5, 1) - 9 * ramp(v, sheet.row[4], sheet.row[6])) * MM
    foam = Foam(sheet, thick, fine)
    for r in row[1:3]:
        foam.press(r, floor=12 * MM, radius=20 * MM, half=WIDE / 2, sewn=False)
    foam.press(row[3], floor=10 * MM, radius=20 * MM)
    foam.edge(last, 'u').edge(row[0], radius=15 * MM).edge(row[top], floor=6 * MM)
    if fine:
        u, v = dense(sheet, row[0], row[top], first, last, fine)
    else:
        step = lambda line, mm, along='v': beside(sheet, line, mm * MM, along)
        rows = [row[0], step(row[0], 10), step(row[1], -22), step(row[1], 22), step(row[1], 34), step(row[2], -34), step(row[2], -22), step(row[2], 22),
                step(row[2], 36), step(row[3], -13), row[3], step(row[3], 13), row[4], row[5], step(row[top], -9), row[top]]
        u, v = small.lines(sheet, rows, [first, straight(.36 * w), straight(.68 * w), step(last, -11, 'u'), last])
    arm = lambda p: ramp(p[..., 2], 1.245, 1.262)
    neck = lambda p: 1 - ramp(p[..., 0], .080, .092)
    return small.cloth('back', sheet, u, v, foam, {'right': mixed(dive(fine), tape(fine), arm), 'bottom': tape(fine),
                                                    'top': mixed(dive(fine), tape(fine), neck)}, cloths,
                       taped=lambda p: p[2] < 1.04 or (p[2] > 1.25 and not (p[2] > 1.47 and p[0] > .09)))


def _back_belts(sheet, fine):
    out = []
    for k in (1, 2):
        u = np.linspace(-sheet.width, sheet.width, 90 if fine else 11)
        p, n, *_ = sheet.at(np.abs(u), sheet.row[k])
        flip = np.stack([np.where(u < 0, -1, 1), 1 + 0 * u, 1 + 0 * u], -1)
        out.append(small.ribbon(f'back_belt{k}', p * flip + n * flip * 12.4 * MM, n * flip, WIDE + .001, fine=bool(fine)))
    return out


def _loop(name, sheet, foam, u, v0, v1, width, high, fine):
    """A webbing loop that stands on the cloth between two points of a column."""
    t = np.linspace(0, 1, 50 if fine else 8)
    p, n, *_ = sheet.at(u, v0 + (v1 - v0) * t)
    lift = foam(np.full(t.shape, float(u)), v0 + (v1 - v0) * t) - MM + high * np.sqrt(np.clip(1 - (2 * t - 1) ** 4, 0, 1))
    return small.ribbon(name, p + n * lift[:, None], n, width, fine=bool(fine))


def _leg_loop(sheet, fine):
    """Folded leg strap that hangs from the front hem, with its steel slide."""
    p, n, _, pv = sheet.at(.40 * sheet.width, .15)
    down, out = -unit(pv), n
    path = [p + out * 13 * MM - down * .012, p + out * 17 * MM + down * .022, p + out * 15 * MM + down * .060, p + out * 9 * MM + down * .088,
            p + out * 3 * MM + down * .084, p + out * 3 * MM + down * .040, p + out * 2 * MM + down * .006]
    away = [out, out, out, out * .3 + down, -out, -out, -out]
    points, up = (path, away) if not fine else (small.spline(path, 120), unit(small.spline(away, 120)))
    slide = small.plate('slide', [(-.004, -.021), (-.004, .021), (.004, .021), (.004, -.021)], .0, .0042, .0014, small.finish('alloy_steel'), bool(fine))
    return [small.ribbon('leg', points, up, .032, fine=bool(fine)), *small.place([slide], p + out * 17.6 * MM + down * .030, down, out)]


def _zip(sheet, fine):
    """Zip in the front opening, from the hem to the V."""
    v = np.linspace(.4, sheet.row[-1] - .3, 260 if fine else 9)
    p, n, *_ = sheet.at(0, v)
    p[:, 0], n[:, 0] = 0, 0
    band = small.ribbon('zip', p + n * 5 * MM, n, .024, fine=bool(fine), material=small.finish('plastic_zip'))
    if fine:
        co = np.array([q.co[:] for q in band.data.vertices])
        teeth = 1.3 * MM * (np.abs(co[:, 0]) < .0035) * (np.mod(co[:, 2] / .0032, 1) < .6)
        band.data.vertices.foreach_set('co', (co + [[0, 1, 0]] * teeth[:, None]).ravel())
    return band


def _bottle(sheet, fine):
    """Small emergency air bottle in a holder on the right front, mouthpiece up."""
    tight, w = bool(fine), sheet.width
    p, n, pu, pv = sheet.at(.45 * w, (sheet.row[1] + sheet.row[2]) / 2)
    axis = unit(pv)
    ring = [(-.071, .012), (-.069, .019), (-.062, .0215), (.048, .0215), (.060, .014), (.064, .009), (.076, .009), (.078, .006), (.078, 0)]
    body = hz.mesh.revolve(ring, 40 if tight else 12, axis='X', name='bottle', materials=[small.finish('paint_bottle'), small.finish('plastic_buckle')],
                           mats=[0, 0, 0, 0, 0, 1, 1, 1], seam=False)
    mouth = small.plate('mouthpiece', [(.058, -.011), (.058, .011), (.074, .011), (.078, .006), (.078, -.006), (.074, -.011)], .004, .021, .004, small.finish('plastic_buckle'), tight)
    bands = []
    for x in (-.040, .024):
        a = np.linspace(-1.95, 1.95, 40 if tight else 8)
        path = np.column_stack([np.full(a.shape, x), .0222 * np.sin(a), .0222 * np.cos(a)])
        bands.append(small.ribbon('holder', path, path * [0, 1, 1], .026, fine=tight))
    for o in (body, mouth, *bands):
        o['hard'] = 1
    return small.place([body, mouth, *bands], p + n * 38 * MM, axis, n)


def _knife_pocket(sheet, fine, cloths):
    """Pocket on the left chest with the grip of a rescue knife in it."""
    foam, _ = _chest_foam(sheet, 0, True)
    w, tight = sheet.width, bool(fine)
    left, right = straight(.24 * w), straight(.80 * w)
    low, high = straight(sheet.row[1] + 1.2), straight(sheet.row[3] - .2)
    rim = [(1.2 * MM, -.8 * MM), (1.6 * MM, -9 * MM)] if fine else [(1.6 * MM, -9 * MM)]
    edge = lambda p, along: [(far, _height_near(sheet, foam, p) + 7 * MM + drop) for far, drop in rim]
    u, v = dense(sheet, low, high, left, right, fine) if fine else small.lines(sheet, [low, between(low, high), high], [left, between(left, right), right])
    pocket = small.cloth('pocket', sheet, u, v, lambda u, v: foam(u, v) + 7 * MM, dict.fromkeys(('left', 'right', 'bottom', 'top'), edge), cloths[:1])
    p, n, pu, pv = (a[0] for a in sheet.at(np.array([.52 * w]), np.array([sheet.row[3] - .2])))
    grip = small.plate('knife', [(-.030, -.0085), (-.030, .0085), (.012, .0085), (.026, .0115), (.034, .0075), (.034, -.0075), (.026, -.0115), (.012, -.0085)],
                       0, .0115, .003, small.finish('plastic_orange'), tight)
    pieces = [pocket, *small.place([grip], p + n * (foam(.52 * w, sheet.row[3] - .2) - 1 * MM) - unit(pv) * .004, pv, n)]
    for o in pieces:
        o.data.transform(np.diag([-1.0, 1, 1, 1]).tolist())
        hz.mesh.flip(o)
    return pieces


def _jacket_pieces(fig, fine):
    wrap, chest, back = _jacket_sheets(fig)
    shell = hz.materials.pbr('paint_fabric_jacket', '#e9e9e6', 0, .6)
    cloths = [shell, small.finish('fabric_binding')]
    pads = lambda s: (42 - 10 * ramp(s, .30, .62) - 8 * ramp(s, .75, 1)) * MM
    halves = [_wrap(wrap, fine, cloths, WIDE, pads, .42, ('flank',)), _chest(chest, fine, cloths, True),
              _loop('lift', chest, _chest_foam(chest, 0, True)[0], .55 * chest.width, chest.row[5] - .2, chest.row[6] + .9, .025, 20 * MM, fine), *_leg_loop(wrap, fine)]
    high = ((-11, 0), (-13, 26), (-11, 52), (-3, 66), (6, 63), (11, 42), (13, 0))
    return [*halves, *map(mirrored, halves), welded(_jacket_back(back, fine, cloths)), *_belts(wrap, fine, WIDE, small.centre_release), *_back_belts(back, fine),
            _collar(chest, back, small.skin_of(fig), fine, start=4.0, lean=.55, form=high, taper=.24, count=17, material=shell), _zip(wrap, fine),
            *_bottle(wrap, fine), *_knife_pocket(chest, fine, cloths)]


def offshore(fig, detail='near'):
    """Race jacket of offshore powerboat crews: 14 mm room for the suit, bulky pads, high collar, two wide belts. Max 3,500 triangles."""
    return sewn_together('vest_offshore', _jacket_pieces(fig, 0), _jacket_pieces(fig, 1.2 * MM))


def paint_offshore(canvas):
    """Colour of the boat with dark grey panels, silver reflective bands and lettering."""
    x, y, z = np.moveaxis(canvas.t.p, -1, 0)
    ax, texel = np.abs(x), canvas.t.metres
    front, rear = y > .0, y < -.035
    dark, white, silver = '#33363b', '#f3f3f1', '#c9ced2'
    canvas.fill(np.ones(z.shape), '#efefec', rough=.58, accent=1)
    low = z < 1.265
    canvas.fill(paint.soft(np.abs(y + .012) - .062 + .25 * np.clip(z - 1.05, 0, 1), texel) * low * (ax > .12), dark, rough=.65)          # sides
    canvas.fill(paint.soft(np.maximum(1.262 - z, z - 1.462), texel) * rear, dark, rough=.65)                                             # yoke
    canvas.fill(paint.soft(np.maximum(1.352 + .30 * (ax - .08) - z, z - 1.70), texel) * front * (z > 1.29), dark, rough=.65)              # shoulders
    for low_edge, high_edge, where in ((1.274, 1.298, rear), (1.326, 1.349, front)):
        tilt = .30 * (ax - .08) * front
        canvas.fill(paint.soft(np.maximum(low_edge + tilt - z, z - high_edge - tilt), texel) * where * (z > 1.262), silver, rough=.22, metal=.55)
    canvas.decal(paint.text('KEEL 42', slant=.18), (0, -.16, 1.385), (1, 0, 0), (0, .12, 1), .200, white, rough=.45)
    canvas.decal(paint.text('CREW', spacing=.12), (0, -.17, 1.327), (1, 0, 0), (0, .05, 1), .092, white, rough=.45)
    canvas.decal(paint.text('CREW', spacing=.08), (.094, .12, 1.405), (-1, 0, 0), (0, -.4, 1), .052, white, rough=.45)

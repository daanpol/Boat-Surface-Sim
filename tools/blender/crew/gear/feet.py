"""Footwear: watercraft boots, racing boots, boat shoes and driving loafers. Each builder makes both feet as one object
with weights on shin, foot and toe. Shoes stand on soles below z = 0, the foot itself stays on the floor.

Every shoe is a stack of smooth loops around the right foot (class Last). u runs once around the foot: 0 at the tip of
the toes, a quarter on the outside, half at the heel, three quarters on the inside. v climbs from the sole to the
opening. The left foot is the mirror image. Foot axes: x outwards, y towards the toes, z up, origin under the ankle.
"""
from functools import lru_cache

import numpy as np

import hz
import paint
import small
from small import MM, beside, ramp, unit
from vests import between, mirrored, stitches, straight

TURN = np.radians(17.0)                          # the feet point outwards
ANKLE = np.array([.182, -.050, 0.0])
AXES = np.array([[np.cos(TURN), -np.sin(TURN), 0], [np.sin(TURN), np.cos(TURN), 0], [0, 0, 1]])   # rows: x, y, z of the foot


def world(p):
    return np.asarray(p, float) @ AXES + ANKLE


def local(p):
    return (np.asarray(p, float) - ANKLE) @ AXES.T


# ---- the last -----------------------------------------------------------------------------------------------------------

class Last:
    """The outer form of a shoe around the right foot. levels: rows of (z of the loop, z where the foot is measured,
    room in front, at the sides, behind) in millimetres."""

    def __init__(self, skin, levels, around=48, steps=3, least=2.2):
        levels = np.array(levels, float) * MM
        self.z = levels[:, 0]
        t = np.arange(len(levels))
        rows = np.linspace(0, len(levels) - 1, (len(levels) - 1) * steps + 1)
        loops = []
        for r in rows:
            z, at, front, side, back = (np.interp(r, t, c) for c in levels.T)
            points = self._slice(skin, at)
            room = lambda a: side + (front - side) * ramp(np.cos(a), .2, 1) + (back - side) * ramp(-np.cos(a), .2, 1)
            loops.append(np.column_stack([small.hull_loop(points, room, around), np.full(around, z)]))
        nodes = world(np.array(loops))
        for _ in range(3):
            nodes[1:-1] += .22 * (nodes[:-2] + nodes[2:] - 2 * nodes[1:-1])
            nodes = skin.out(nodes, least * MM)
        self.sheet = small.Sheet(nodes, (t * steps).tolist(), closed=True)
        p, n, *_ = self.sheet.at(np.arange(around), steps)
        self.sheet.side = np.sign(((p - p.mean(0)) * n).sum())
        self.steps = steps

    @staticmethod
    def _slice(skin, z):
        """The outermost skin of the foot at one height, seen from outside."""
        middle = np.array([.012, np.interp(z, (.03, .08), (.06, -.005)), z])
        a = np.linspace(0, 2 * np.pi, 241)[:-1]
        way = np.column_stack([np.sin(a), np.cos(a), 0 * a])
        far = world(middle + .19 * way)
        hits = [skin.tree.ray_cast(o, d, .24)[0] for o, d in zip(far, world(middle) - far)]
        return np.array([local(h)[:2] for h in hits if h is not None])

    def row(self, z):
        """v of a height above the floor."""
        return np.interp(z, self.z, np.array(self.sheet.row, float))

    def line(self, *stops):
        """A line around the shoe through (share of the way round, height in mm), closed and smooth."""
        around = self.sheet.width
        s = np.array(sorted(stops), float)
        u = np.concatenate([s[-3:, 0] - 1, s[:, 0], s[:3, 0] + 1])
        z = np.tile(s[:, 1], 3)[len(s) - 3:len(s) * 2 + 3] * MM
        dense = np.linspace(0, 1, 400)
        slope = np.gradient(z, u)
        k = np.clip(np.searchsorted(u, dense, 'right') - 1, 0, len(u) - 2)
        h = u[k + 1] - u[k]
        t = (dense - u[k]) / h
        value = ((1 + 2 * t) * (1 - t) ** 2 * z[k] + t * (1 - t) ** 2 * h * slope[k] + t * t * (3 - 2 * t) * z[k + 1]
                 + t * t * (t - 1) * h * slope[k + 1])
        return lambda u: self.row(np.interp(np.mod(np.asarray(u, float) / around, 1), dense, value))


@lru_cache(maxsize=None)
def _last(fig, levels, around=48):
    return Last(small.skin_of(fig), levels, around)


def _grid(last, rows, columns, fine):
    """Crossing points of the rows with even columns, starting and ending at the heel. Fine: `fine` metres apart."""
    sheet, n = last.sheet, last.sheet.width
    if fine:
        dense = []
        for a, b in zip(rows, rows[1:]):
            p, q = (sheet.at(np.arange(n), r(np.arange(n)))[0] for r in (a, b))
            m = max(1, int(np.linalg.norm(q - p, axis=1).max() / fine))
            dense += [between(a, b, k / m) for k in range(m)]
        rows, columns = [*dense, rows[-1]], int(.60 / fine)
    return small.lines(sheet, rows, [straight(c) for c in np.linspace(.5 * n, 1.5 * n, columns + 1)])


def _upper(name, last, rows, columns, height, materials, slot, fine, rim=None):
    """The upper as one mesh from the first to the last row. slot(u, v) -> material index of a quad."""
    u, v = _grid(last, rows, columns, fine)
    rim = rim or [(.8 * MM, -1.2 * MM), (-.6 * MM, -3.6 * MM), (-9 * MM, -4 * MM)]
    obj = small.cloth(name, last.sheet, u, v, height, {'top': lambda p, along: rim}, materials[:1])
    for m in materials[1:]:
        obj.data.materials.append(m)
    cell = lambda a: (a[:-1, :-1] + a[1:, 1:] + a[:-1, 1:] + a[1:, :-1]) / 4
    index = slot(cell(u), cell(v)).astype(int)
    index = np.concatenate([index, np.repeat(index[-1:], len(rim), 0)])
    obj.data.polygons.foreach_set('material_index', index.ravel().astype(np.int32))
    return hz.mesh.merge(obj, .01 * MM)


def _sole(name, last, columns, section, materials, fine, tread=None, groove=None):
    """Rubber sole: `section(u, y)` gives the rings [(outwards, z), ...] from the upper to the bottom in metres, first
    ring on the upper. tread(x, y) -> depth of the pattern under the foot."""
    sheet, n = last.sheet, last.sheet.width
    count = columns if not fine else 2 * int(.30 / fine)
    u = np.linspace(.5 * n, 1.5 * n, count + 1)[:-1]
    base, out, *_ = sheet.at(u, 0)
    out = unit(out * [1, 1, 0])
    rings = section(u / n, local(base)[:, 1])
    points = []
    for k, (far, z) in enumerate(rings):
        far, z = np.broadcast_to(far, u.shape), np.broadcast_to(z, u.shape)
        if k == 0:
            p, m, *_ = sheet.at(u, last.row(z))
            points.append(p + m * far[:, None])
        else:
            points.append(np.column_stack([(base + out * far[:, None])[:, :2], z]))
    points = np.array(points)
    if fine:
        points = _between_rings(points, fine)
        if groove is not None:
            along = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(base, axis=0), axis=1))])
            points = points + out * groove(u / n, along, points[..., 2])[..., None]
    wall = small.grid_mesh(name, points[::-1], materials[:1], closed=True)
    half = count // 2
    inner = points[-1]
    left, right = inner[:half + 1], np.concatenate([inner[:1], inner[:half - 1:-1]])
    m = max(1, int(.09 / fine)) if fine else 1
    t = np.linspace(0, 1, m + 1)[:, None, None]
    floor = left + (right - left) * t
    if fine and tread is not None:
        q = local(floor)
        rim = np.minimum(t[..., 0], 1 - t[..., 0]) * np.linalg.norm(right - left, axis=-1)
        floor = floor + np.array([0, 0, 1.0]) * (tread(q[..., 0], q[..., 1]) * ramp(rim, .001, .004))[..., None]
    bottom = small.grid_mesh(name + '_b', floor, materials[:1])
    obj = hz.mesh.merge(hz.scene.join([wall, bottom], name), .01 * MM)
    return hz.mesh.recalc_normals(obj)


def _between_rings(points, fine):
    """Smooth surface through the rings of a sole, corners slightly rounded."""
    out = []
    for a, b in zip(points, points[1:]):
        m = max(2, int(np.linalg.norm(b - a, axis=1).max() / fine))
        out += [a + (b - a) * k / m for k in range(m)]
    out = np.array([*out, points[-1]])
    for _ in range(3):
        out[1:-1] += .25 * (out[:-2] + out[2:] - 2 * out[1:-1])
    return out


def _across(last, top, bottom, end=.012, count=24, sides=(1, -1)):
    """Path of a strap over the instep, cut by a plane through top and bottom (y, z in metres of the foot), from the
    outer side down to height `end` on the inner side. Returns (shares of the way round, v)."""
    n, z = last.sheet.width, np.linspace(end, top[1] + .03, 80)
    halves = []
    for side in sides:
        share = np.linspace(0, .5, 200) * side
        path = []
        for h in z:
            y = local(last.sheet.at(share * n, last.row(h))[0])[:, 1]
            want = np.interp(h, *zip(*sorted([bottom[::-1], top[::-1]]))) if h < top[1] else top[0] + (h - top[1]) * (top[0] - bottom[0]) / (top[1] - bottom[1])
            if y[0] < want:
                break
            path.append((np.interp(-want, -y, share), float(last.row(h))))
        halves.append(path)
    whole = halves[0] + (halves[1][::-1] if len(halves) > 1 else [(0.0, halves[0][-1][1])])
    p = small.spline([(u * 100, v) for u, v in whole], count)
    return p[:, 0] / 100, p[:, 1]


def _on_sheet(sheet, u, v, move):
    """Grid position reached by walking `move` metres (a vector) from (u, v) over the sheet."""
    for part in (move * .5, move * .5):
        _, _, pu, pv = sheet.at(u, v)
        a, b, c = (pu * pu).sum(-1), (pu * pv).sum(-1), (pv * pv).sum(-1)
        x, y = (part * pu).sum(-1), (part * pv).sum(-1)
        d = a * c - b * b
        u, v = u + (c * x - b * y) / d, v + (a * y - b * x) / d
    return u, v


def _band(name, last, share, v, width, lift, material, fine, thick=2.2 * MM, detail=None):
    """A strap that follows the curved upper over its whole width. detail(across, along) -> height for the fine one."""
    sheet, n = last.sheet, last.sheet.width
    share, v = np.asarray(share, float), np.asarray(v, float)
    if fine:
        t = np.linspace(0, 1, len(v))
        s = np.linspace(0, 1, 3 * len(v) * 8)
        share, v = small.spline(np.column_stack([share * 100, v]), len(s)).T
        share, lift = share / 100, np.interp(s, t, np.broadcast_to(lift, t.shape))
        x = np.linspace(-1, 1, max(9, int(width / fine)))
        z = np.sqrt(np.clip(1 - (np.clip(np.abs(x) - .92, 0, None) / .08) ** 2, 0, 1)) * thick
    else:
        x, z = np.array([-1, -1 + .1, 1 - .1, 1]), np.array([-.5, 1, 1, -.5]) * thick
    p, m, *_ = sheet.at(share * n, v)
    ahead = unit(np.gradient(p, axis=0))
    side = np.cross(ahead, m)
    U, V = _on_sheet(sheet, np.broadcast_to((share * n)[:, None], (len(v), len(x))), np.broadcast_to(v[:, None], (len(v), len(x))),
                     side[:, None] * (x * width / 2)[:, None])
    q, k, *_ = sheet.at(U, V)
    along = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])[:, None]
    high = np.broadcast_to(lift, len(p))[:, None] + z + (detail(x * width / 2, along) if fine and detail else 0)
    return small.grid_mesh(name, q + k * high[..., None], [material])


def webbing(x, along):
    """Ribs and edge seams of webbing."""
    half = np.abs(x).max()
    return .18 * MM * np.sin(2 * np.pi * along / .0034) * (np.abs(x) < half - .0035) - .3 * MM * np.exp(-((np.abs(x) - half + .003) / .0006) ** 2)


def seamed(x, along):
    """A leather or rubber strap with a stitched border."""
    return stitches(np.abs(np.abs(x) - np.abs(x).max() + 2.6 * MM), along)


def _tube(name, path, radius, material, fine, sides=5):
    """Lace or cord along 3D points."""
    path = small.spline(path, len(path) * (10 if fine else 1))
    a = np.linspace(0, 2 * np.pi, (16 if fine else sides) + 1)[:-1]
    ahead = unit(np.gradient(path, axis=0))
    first = unit(np.cross(ahead, [.31, .17, .93]))
    second = np.cross(ahead, first)
    grid = path[:, None] + radius * (np.cos(a)[:, None] * first[:, None] + np.sin(a)[:, None] * second[:, None])
    return hz.mesh.recalc_normals(small.grid_mesh(name, grid, [material], closed=True))


def foot_weights(p):
    """The shoe bends at the ball of the foot, a shaft follows the shin above the ankle."""
    side = 'R' if p[:, 0].mean() > 0 else 'L'
    q = local(p * [1 if side == 'R' else -1, 1, 1])
    shin = ramp(q[:, 2], .070, .135) * (1 - ramp(q[:, 1], .055, .100))
    toe = ramp(q[:, 1], .108, .154)
    return {'shin_' + side: shin, 'toe_' + side: toe * (1 - shin), 'foot_' + side: (1 - toe) * (1 - shin)}


def _pair(name, build, fig):
    """Both feet as one object, and the fine twin for the normal map. build(fine) -> pieces of the right foot."""
    out = []
    for suffix, fine in (('', 0), ('_hi', 1.0 * MM)):
        right = build(fine)
        both = [*right, *map(mirrored, right)]
        for o in both:
            small.weigh(o, foot_weights, rigid=bool(o.get('hard')))
        if fine:
            out.append(hz.scene.join(both, name + suffix))
            continue
        small.unfold([o for o in right if not o.get('hard')])
        small.unfold([o for o in right if o.get('hard')], hard=True)
        for a, b in zip(right, both[len(right):]):
            _copy_uv(a, b)
        out.append(small.assemble(name, both))
    return out


def _copy_uv(a, b):
    """The mirrored piece lies on the same place of the texture. Its corners run the other way round."""
    hz.uv.ensure_uv(b)
    source, target = a.data.uv_layers.active.data, b.data.uv_layers.active.data
    for p, q in zip(a.data.polygons, b.data.polygons):
        corner = {a.data.loops[i].vertex_index: source[i].uv[:] for i in p.loop_indices}
        for i in q.loop_indices:
            target[i].uv = corner[b.data.loops[i].vertex_index]


def _right_foot(canvas):
    """Texel positions in the axes of the foot, the left foot folded onto the right one."""
    return local(canvas.t.p * np.where(canvas.t.p[..., :1] < 0, [-1, 1, 1], [1, 1, 1]))


# ---- watercraft boots ---------------------------------------------------------------------------------------------------

BOOT = ((0, 13, 8, 4, 4), (14, 16, 8.5, 5, 5), (27, 22, 7, 5, 5), (37, 28, 7, 5, 5), (45, 36, 6, 5, 5), (55, 50, 5, 5, 5),
        (68, 63, 5, 5, 5), (82, 78, 5, 5, 5), (98, 95, 5.5, 5, 5), (117, 115, 5.5, 5.5, 5), (140, 139, 5.5, 5.5, 5.5), (165, 164, 6, 6, 6))


def boots_rider(fig, detail='near'):
    """Neoprene watercraft boots over the ankle: rubber sole, rubber toe cap and heel, instep strap, heel loop. Both feet max 2,600."""
    last = _last(fig, BOOT)
    n = last.sheet.width
    rubber = last.line((0, 36), (.10, 31), (.20, 17), (.33, 15), (.42, 34), (.5, 52), (.58, 34), (.67, 15), (.80, 17), (.90, 31))
    top = last.line((0, 163), (.13, 158), (.27, 152), (.40, 157), (.5, 165), (.60, 157), (.73, 152), (.87, 158))
    cloths = [hz.materials.pbr('rubber_boot', '#1b1c1e', 0, .62), hz.materials.pbr('paint_fabric_boot', '#26282c', 0, .72)]

    def build(fine):
        sheet = last.sheet

        def height(u, v):
            lv = np.linalg.norm(sheet.at(u, v)[3], axis=-1)
            above = (v - rubber(u)) * lv
            h = 1.9 * MM * (1 - ramp(above, -.7 * MM, .7 * MM))
            if not fine:
                return h
            run = np.mod(u, n) * sheet.spacing[0]
            share, z = np.mod(u / n, 1), np.interp(v, sheet.row, last.z)
            front, back = np.minimum(share, 1 - share), np.abs(share - .5)
            ribs = .9 * MM * np.sin(z / .0011) * (ramp(z, .078, .086) * ramp(-z, -.128, -.118) * ramp(-front, -.13, -.09)
                                                 + ramp(z, .085, .092) * ramp(-z, -.135, -.125) * ramp(-back, -.10, -.06))
            hem = (top(u) - v) * lv
            toe = .8 * MM * (np.abs(np.mod(above / .0075, 1) - .5) < .16) * ramp(-above, .004, .006) * ramp(-front, -.17, -.12)
            return h + ribs - toe + stitches(np.abs(above - 2.2 * MM), run) + stitches(np.abs(hem - 7 * MM), run) + stitches(np.abs(hem - 9.5 * MM), run + .002) \
                - .5 * MM * np.exp(-((hem - 11.5 * MM) / .0009) ** 2)

        rows = [straight(0), between(straight(0), rubber, .55), beside(sheet, rubber, -.9 * MM), beside(sheet, rubber, .9 * MM),
                between(rubber, straight(last.row(.068)), .6), straight(last.row(.074)), straight(last.row(.092)), straight(last.row(.112)),
                straight(last.row(.134)), top]
        upper = _upper('boot', last, rows, 24, height, cloths, lambda u, v: v > rubber(u), fine)

        def section(s, y):
            heel, toe = ramp(-y, .000, .030), ramp(y, .125, .205)
            low = -(15 + 3 * heel - 8 * toe) * MM
            return [(.6 * MM, (13 + 7 * toe + 5 * heel) * MM), (3.6 * MM, (11 + 7 * toe + 5 * heel) * MM), (4.6 * MM, -2 * MM + 3 * MM * toe),
                    (3.2 * MM, low + 1.5 * MM), (.5 * MM, low)]
        lugs = lambda x, y: 2.2 * MM * (np.abs(np.mod((y + .35 * np.abs(x - .01)) / .011, 1) - .5) < .17)
        ridge = lambda s, along, z: -1.1 * MM * (np.abs(np.mod(along / .006, 1) - .5) < .2) * ramp(-z, .001, .003) * ramp(z, -.012, -.009)
        sole = _sole('boot_sole', last, 24, section, [hz.materials.pbr('rubber_sole', '#141517', 0, .7)], fine, lugs, ridge)

        share, v = _across(last, (.082, .083), (.050, .010), end=.008, count=13)
        strap = _band('strap', last, share, v, .032, 2.0 * MM, small.finish('fabric_webbing'), fine, detail=webbing)
        h = np.array([.112, .125, .142, .158, .170])
        p, m, *_ = sheet.at(.5 * n, last.row(np.minimum(h, .165)))
        p[-1, 2] = .170
        loop = p + m * (np.array([1.2, 6, 9, 7.5, 1]) * MM)[:, None]
        loop = small.ribbon('heel_loop', loop, m, .018, fine=bool(fine))
        q, k, *_ = sheet.at(share[2:5] * n, v[2:5])
        buckle = small.place([small.plate('strap_buckle', [(-.017, -.019), (.013, -.019), (.018, -.013), (.018, .013), (.013, .019), (-.017, .019)],
                                          0, .0065, .002, small.finish('plastic_buckle'), bool(fine))], q[1] + k[1] * 3.6 * MM, q[2] - q[0], k[1])
        return [upper, sole, strap, loop, *buckle]
    return _pair('boots_rider', build, fig)


def paint_boots_rider(canvas):
    """Dark neoprene with a panel in the colour of the boat at the outer ankle."""
    q = _right_foot(canvas)
    canvas.fill(np.ones(q.shape[:-1]), '#26282c', rough=.72)
    band = np.maximum(np.abs(q[..., 2] - .147 - .10 * q[..., 1]) - .0045, -1)
    canvas.fill(paint.soft(band, canvas.t.metres), '#efefed', rough=.6, accent=1)


# ---- racing boots -------------------------------------------------------------------------------------------------------

RACE = ((0, 13, 7, 3, 3), (13, 15, 8, 3.5, 3.5), (27, 21, 8, 4, 4), (37, 27, 7, 4, 4), (44, 35, 5, 4, 4), (52, 49, 4, 4, 4),
        (65, 62, 4, 4, 4), (79, 77, 4, 4, 4), (95, 94, 4, 4, 4), (113, 113, 4.5, 4, 4), (132, 132, 5, 5, 5), (152, 152, 5, 5, 5))


def boots_race(fig, detail='near'):
    """Ankle-high racing boots: suede, thin rolled-up sole, laces under a flap, ankle strap. Both feet max 2,400."""
    last = _last(fig, RACE)
    sheet, n = last.sheet, last.sheet.width
    top = last.line((0, 146), (.13, 147), (.27, 140), (.40, 134), (.5, 128), (.60, 134), (.73, 140), (.87, 147))
    cap = last.line((0, 38), (.07, 35), (.13, 26), (.18, 8), (.5, 4), (.82, 8), (.87, 26), (.93, 35))
    suede = hz.materials.pbr('paint_leather_alcantara_boot', '#23262c', 0, .82)
    rubber, lace = hz.materials.pbr('rubber_sole', '#141517', 0, .7), hz.materials.pbr('fabric_braid_lace', '#1c1d20', 0, .7)

    def build(fine):
        def height(u, v):
            lv = np.linalg.norm(sheet.at(u, v)[3], axis=-1)
            z, share = np.interp(v, sheet.row, last.z), np.mod(u / n, 1)
            front, back = np.minimum(share, 1 - share), np.abs(share - .5)
            hem = (top(u) - v) * lv
            collar = 2.6 * MM * small.swell(np.clip(hem, 0, None), 8 * MM) * ramp(-hem, -.030, -.020)
            if not fine:
                return collar
            run = np.mod(u, n) * sheet.spacing[0]
            seam = (v - cap(u)) * lv
            side = np.abs((front - .175 - .55 * np.clip(z - .03, 0, .06)) * .56)
            ribs = .7 * MM * np.sin(z / .0010) * (ramp(z, .094, .100) * ramp(-z, -.130, -.124) * ramp(-back, -.09, -.05))
            creases = .5 * MM * np.sin(z / .0021 + 9 * share) * ramp(-front, -.16, -.05) * ramp(z, .036, .044) * ramp(-z, -.075, -.055)
            return collar + ribs + creases + sum(stitches(np.abs(seam - d * MM), run + d * MM) for d in (2, 4.2)) \
                - .7 * MM * np.exp(-(seam / .0007) ** 2) + sum(stitches(np.abs(side - d * MM), z * 1.4) for d in (1, 3.2)) * (z > .02) * (z < .095)

        rows = [straight(last.row(h * MM)) for h in (0, 16, 28, 38, 48, 60, 73, 88, 104)]
        rows += [beside(sheet, top, -.026), beside(sheet, top, -.012), beside(sheet, top, -.004), top]
        upper = _upper('boot', last, rows, 24, height, [suede], lambda u, v: 0 * v, fine)

        def section(s, y):
            heel, toe = ramp(-y, .015, .050), ramp(y, .150, .205)
            up = (6 + 26 * heel + 13 * toe) * MM
            return [(.4 * MM, up), (2.0 * MM, up - 1.5 * MM), (2.6 * MM, -3 * MM + 4 * MM * toe), (1.0 * MM, (-11.5 + 5 * toe + 1.5 * heel) * MM),
                    (-3 * MM, (-12.5 + 6 * toe) * MM)]
        tread = lambda x, y: 1.0 * MM * ((np.abs(np.mod((x + y) / .008, 1) - .5) < .14) | (np.abs(np.mod((x - y) / .008, 1) - .5) < .14))
        sole = _sole('boot_sole', last, 24, section, [rubber], fine, tread)

        pieces = [upper, sole]
        for k, (y, z) in enumerate(((.112, .058), (.098, .066), (.084, .074))):
            share, v = _across(last, (y, z), (y - .012, z - .030), end=z - .013, count=4)
            pieces.append(_band(f'lace{k}', last, share, v, .006, .3 * MM, lace, fine, thick=2.2 * MM))
        # The flap over the laces: a broad band down the front.
        z = np.linspace(.072, .128, 5)
        flap = _band('flap', last, np.interp(z, (.072, .128), (.012, .020)), last.row(z), .050, np.array([1.6, 1.8, 1.8, 2.4, 2.8]) * MM, suede, fine,
                     thick=2.0 * MM, detail=seamed)
        share = np.linspace(-.30, .40, 13)
        strap = _band('ankle_strap', last, share, last.row(.118 - .010 * np.abs(share) / .3), .030,
                      (1.2 + 3.4 * ramp(-np.abs(share), -.16, -.09)) * MM, suede, fine, thick=2.6 * MM, detail=seamed)
        return [*pieces, flap, strap]
    return _pair('boots_race', build, fig)


def paint_boots_race(canvas):
    """Charcoal suede with a slanted double bar in the colour of the boat and small lettering on the ankle strap."""
    q, fine = _right_foot(canvas), canvas.t.metres
    x, y, z = np.moveaxis(q, -1, 0)
    canvas.fill(np.ones(z.shape), '#23262c', rough=.82)
    low = (z > .010) & (z < .096)
    for at, width, tone in ((.050, .0075, 1), (.028, .0038, 0)):
        bar = paint.soft(np.abs(y - at - .55 * (z - .04)) - width, fine) * low
        canvas.fill(bar, '#efefed', rough=.7, accent=tone)


# ---- boat shoes -----------------------------------------------------------------------------------------------------------

DECK = ((0, 13, 7, 4, 4), (14, 16, 8, 4.5, 4), (28, 21, 8, 4, 4), (38, 27, 7, 3.5, 3.5), (45, 36, 5, 3.2, 3.4), (53, 49, 4, 3, 3), (65, 62, 3.5, 3, 3),
        (78, 76, 3.5, 3, 3), (92, 91, 3.5, 3, 3))


def _moccasin(last, seam, top, fine, ridge, plump):
    """Height of a moccasin upper: a puckered, hand-sewn ridge along `seam`, soft folds, a rolled top edge."""
    sheet, n = last.sheet, last.sheet.width

    def height(u, v):
        lv = np.linalg.norm(sheet.at(u, v)[3], axis=-1)
        share, z = np.mod(u / n, 1), np.interp(v, sheet.row, last.z)
        front = np.minimum(share, 1 - share)
        d, hem = (v - seam(u)) * lv, (top(u) - v) * lv
        near = ramp(-front, -.235, -.205)
        h = near * (ridge * np.exp(-(d / .0022) ** 2) + plump * ramp(-d, 0, .003)) + 1.6 * MM * np.exp(-((hem - .003) / .0035) ** 2)
        if not fine:
            return h
        run = np.mod(u, n) * sheet.spacing[0]
        pucker = np.sin(2 * np.pi * run / .0062)
        crease = .5 * MM * np.sin(z / .0019 + 7 * share) * ramp(-front, -.14, -.04) * ramp(d, .012, .02)
        return h + near * (.8 * MM * pucker * np.exp(-((d + .0035) / .004) ** 2) + .9 * MM * np.maximum(0, np.sin(2 * np.pi * run / .0062 + 1)) ** 2
                           * np.exp(-(d / .0016) ** 2)) + crease + stitches(np.abs(hem - 8.5 * MM), run)
    return height


def shoes_deck(fig, detail='near'):
    """Leather boat shoes: white soles with waves, moccasin seam, lace round the ankle. Both feet max 2,200."""
    last = _last(fig, DECK)
    sheet, n = last.sheet, last.sheet.width
    seam = last.line((0, 42), (.05, 42), (.10, 43), (.15, 46), (.20, 52), (.25, 56), (.5, 60), (.75, 56), (.80, 52), (.85, 46), (.90, 43), (.95, 42))
    top = last.line((0, 88), (.045, 86), (.09, 74), (.15, 63), (.25, 53), (.36, 53), (.5, 68), (.64, 53), (.75, 53), (.85, 63), (.91, 74), (.955, 86))
    leather, white = hz.materials.pbr('leather_hide_deck', '#6a4128', 0, .5), hz.materials.pbr('rubber_sole_white', '#e6e3da', 0, .6)
    lace = hz.materials.pbr('leather_lace', '#c9b794', 0, .6)

    def build(fine):
        height = _moccasin(last, seam, top, fine, 1.9 * MM, 2.0 * MM)
        rows = [straight(0), straight(last.row(.014)), between(straight(last.row(.014)), seam, .55), beside(sheet, seam, -3 * MM), seam, beside(sheet, seam, 3 * MM),
                between(seam, top, .55), beside(sheet, top, -6 * MM), beside(sheet, top, -2.4 * MM), top]
        upper = _upper('shoe', last, rows, 26, height, [leather], lambda u, v: 0 * v, fine)

        def section(s, y):
            toe = ramp(y, .14, .205)
            return [(.4 * MM, (7 + 3 * toe) * MM), (4.4 * MM, (6 + 3 * toe) * MM), (4.8 * MM, -4 * MM + 2 * MM * toe), (3.6 * MM, (-14.5 + 5 * toe) * MM),
                    (0, (-16 + 6 * toe) * MM)]
        waves = lambda x, y: 1.2 * MM * (np.abs(np.mod((y + .0022 * np.sin(x / .0016)) / .0052, 1) - .5) < .13)
        welt = lambda s, along, z: -.8 * MM * np.exp(-((z - .0005) / .0008) ** 2) + .35 * MM * np.sin(2 * np.pi * along / .0022) * ramp(z, .002, .003)
        sole = _sole('shoe_sole', last, 26, section, [white], fine, waves, welt)

        on = lambda share, v, up: (lambda p, m: p + m * up)(*sheet.at(np.asarray(share) * n, v)[:2])
        pieces = [upper, sole]
        for k, (a, b) in enumerate(((.145, .225), (.275, .365), (.635, .725), (.775, .855))):
            s = np.linspace(a, b, 4)
            v = beside(sheet, top, -7.5 * MM)(s * n)
            pieces.append(_band(f'side_lace{k}', last, s, v, .0046, np.array([-1.5, 1.2, 1.2, -1.5]) * MM, lace, fine, thick=1.6 * MM))
        for k, (y, z) in enumerate(((.074, .083), (.060, .092))):
            share, v = _across(last, (y, z - .004), (y - .016, z - .030), end=z - .017, count=5)
            pieces.append(_band(f'lace{k}', last, share, np.minimum(v, sheet.row[-1]), .0046, 2.4 * MM, lace, fine, thick=1.6 * MM))
        knot = local(on(0, last.row(.084), 5 * MM))
        for k, way in enumerate((1, -1)):
            loop = [(0, 0, 0), (.012, .010, .008), (.030, .014, .006), (.037, .004, -.004), (.026, -.006, -.001), (.010, -.004, .003), (0, 0, .001)]
            tail = [(0, 0, 0), (.010, .014, .003), (.022, .026, -.006), (.030, .036, -.014)]
            for name, path in ((f'bow{k}', loop), (f'tail{k}', tail)):
                pieces.append(_tube(name, world(knot + np.array(path) * [way, 1, 1]), 1.6 * MM, lace, fine, 3))
        return pieces
    return _pair('shoes_deck', build, fig)


# ---- driving loafers --------------------------------------------------------------------------------------------------------

SOFT = ((0, 13, 6, 3, 3), (13, 15, 7.5, 3.5, 3.5), (26, 20, 7.5, 3.5, 3.5), (36, 26, 6.5, 3, 3.2), (43, 34, 4.5, 3, 3.2), (50, 46, 3.5, 2.8, 2.8), (61, 58, 3, 2.6, 2.6),
        (74, 72, 3, 2.6, 2.6))


def loafers(fig, detail='near'):
    """Soft suede driving loafers: hand-sewn apron, saddle strap, rubber pebbles under the foot and up the heel. Both max 2,000."""
    last = _last(fig, SOFT)
    sheet, n = last.sheet, last.sheet.width
    seam = last.line((0, 39), (.05, 39), (.10, 40), (.15, 43), (.20, 48), (.25, 52), (.5, 58), (.75, 52), (.80, 48), (.85, 43), (.90, 40), (.95, 39))
    top = last.line((0, 63), (.04, 62), (.08, 57), (.14, 51.5), (.24, 46), (.36, 48), (.5, 63), (.64, 48), (.76, 46), (.86, 51.5), (.92, 57), (.96, 62))
    suede = hz.materials.pbr('leather_alcantara_loafer', '#2f3f58', 0, .85)
    rubber = hz.materials.pbr('rubber_sole_loafer', '#3a2b20', 0, .65)

    def build(fine):
        height = _moccasin(last, seam, top, fine, 1.8 * MM, 1.8 * MM)
        rows = [straight(0), straight(last.row(.012)), between(straight(last.row(.012)), seam, .55), beside(sheet, seam, -3 * MM), seam, beside(sheet, seam, 3 * MM),
                between(seam, top, .5), beside(sheet, top, -6 * MM), beside(sheet, top, -2.4 * MM), top]
        upper = _upper('loafer', last, rows, 26, height, [suede], lambda u, v: 0 * v, fine)
        section = lambda s, y: [(.2 * MM, 2 * MM), (.6 * MM, -2 * MM), (-1.5 * MM, -7 * MM + 3 * MM * ramp(y, .15, .205)), (-7 * MM, -9 * MM + 3 * MM * ramp(y, .15, .205))]
        dots = lambda x, y: -3 * MM * np.sqrt(np.clip(1 - ((np.mod(x / .010 + .5 * (np.floor(y / .009) % 2), 1) - .5) ** 2 * 100 + (np.mod(y / .009, 1) - .5) ** 2 * 81) / 12, 0, 1))
        sole = _sole('loafer_sole', last, 26, section, [rubber], fine, dots)
        share, v = _across(last, (.112, .056), (.100, .030), end=.043, count=7)
        saddle = _band('saddle', last, share, v, .021, 1.0 * MM, suede, fine, thick=2.0 * MM, detail=seamed)
        pebbles = []
        for h, shares in ((.004, (.41, .455, .5, .545, .59)), (.014, (.432, .477, .523, .568)), (.024, (.455, .5, .545))):
            for s in shares:
                p, m, *_ = sheet.at(s * n, last.row(h))
                dot = hz.mesh.revolve([(-.001, .0038), (.0014, .0032), (.0026, .0016), (.0028, 0)] if fine else [(-.001, .0040), (.0026, 0)],
                                      14 if fine else 6, axis='Z', name='pebble', materials=[rubber], seam=False)
                pebbles += small.place([dot], p, (0, 0, 1), m)
        return [upper, sole, saddle, *pebbles]
    return _pair('loafers', build, fig)

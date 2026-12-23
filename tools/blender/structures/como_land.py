"""como_land - the register of the landmarks of Lake Como, the pieces they share, their pictures and their placement.

    @landmark('melzi', site, y, ids=('8cd71945',), group='melzi', height=17)    a function build(part) -> Geo
    row(base, H0, H1, us, w, **dress)      openings of one storey, heights above the lake like in the survey
    basilica(...), through(...), clock(...), veranda(...), roof_balustrade(...), leaves(...)
    look(name), place_all()

World frame: x = E - 519700, z = 5092250 - N (EPSG 32632), y above the mean water level (198.0 m).
"""
import json
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from como_arch import *  # noqa: E402,F401,F403
from como_arch import DRESS, SimpleNamespace  # noqa: E402
from como_kit import figure, tufts, vase  # noqa: E402,F401
from st import Geo, chunk, unit  # noqa: E402,F401

GEO = pathlib.Path('C:/Claude Scratch/BoatSim/geo/como/work')
LAND, ROWS, LOOKS, GROUNDS = {}, [], {}, {}

for _name, _colour, *_r in (
        ('siding_dove', '#8b8f92', .6), ('siding_night', '#2b353c', .6), ('siding_teal', '#8fa7a4', .6), ('siding_umber', '#4a3328', .6), ('glass_veranda', '#22323a', .07),
        ('ashlar_white', '#d8d3c6', .8), ('metal_verdigris', '#8fbda9', .55, .1), ('plain_white', '#e9e7e0', .5), ('stone_wall', '#8f897d', .92), ('plain_hedge', '#33491f', .95),
        ('timber_beam', '#6d5844', .85), ('plain_bronze', '#5b5a40', .5, .6), ('fabric_ivy_sway', '#2f4d1e', .8), ('plain_geranium', '#7d2a24', .9), ('gravel_roof', '#a9a396', .95),
        ('gravel_land', '#8f8a7e', .95), ('gravel_terrace', '#b9b09c', .95), ('shingle_veranda', '#66727a', .6), ('plain_wood_white', '#ebe8df', .5)):
    mat(_name, _colour, *_r)


def landmark(name, site, y, ids=(), group='', outline=None, **extras):
    """Register a building. site: Site in the world. y: height of the part's zero above the lake. ids: first eight
    letters of the surveyed volumes that it replaces."""
    def add(build):
        LAND[name] = SimpleNamespace(name=name, site=site, y=y, ids=ids, group=group, outline=outline, build=lambda: made(name, build, **extras))
        return build
    return add


# ---- pieces of buildings -----------------------------------------------------------------------------

def row(base, H0, H1, us, w, seed=None, **dress):
    """Openings of one storey between two heights above the lake."""
    return storey(us, H0 - base, w, H1 - H0, seed, **dress)


def on(plan_, side, y=0.):
    """Wall coordinates of one side of an outline."""
    p = ring(plan_)
    return wall_frame(p[side], p[(side + 1) % len(p)], y)


def long_balcony(plan_, side, u0, u1, v, depth=.9, rail='plain_iron', slab='ashlar_como'):
    f = Faces()
    balcony(f, u0, u1, v, depth, rail, slab)
    return f.geo(on(plan_, side))


def slab_face(f, material, pts, w0, w1, c=None):
    """Upright plate from convex (u, v) points: front at w1, edges back to w0."""
    f.poly(material, [(u, v, w1) for u, v in pts], c)
    for a, b in zip(pts, [*pts[1:], pts[0]]):
        if math.dist(a, b) > 1e-4:
            f.poly(material, [(*a, w0), (*b, w0), (*b, w1), (*a, w1)], c)
    f.poly(material, [(u, v, w0) for u, v in pts[::-1]], c)


def sign(f, key, u0, v0, u1, v1, w):
    """Printed board on a wall. The text belongs to the extras of the part."""
    if lv() < 2:
        f.poly('decal_' + key, [(u0, v0, w), (u1, v0, w), (u1, v1, w), (u0, v1, w)], uv=[(0, 0), (1, 0), (1, 1), (0, 1)])


def chimneys(g, spots, y):
    """A few plain stacks on a roof."""
    if lv() < 2:
        for x, z in spots:
            g.add(moulding(box_plan(x - .35, z - .3, x + .35, z + .3), [(0, -.6), (0, 1.25), (.07, 1.27), (.07, 1.37)], 'stucco_grey', y))
            g.add(Faces().poly('tile_old', [(a, y + 1.37, b) for a, b in box_plan(x - .42, z - .37, x + .42, z + .37)], n=(0, 1, 0)).geo())
    return g


def veranda(plan_, v0, v1, sides, material='plain_white', pitch=1.55):
    """Glass walls in slim posts between two heights."""
    g = Geo()
    p = ring(plan_)
    for i in sides:
        L, f = math.dist(p[i], p[(i + 1) % len(p)]), Faces()
        f.rect('glass_veranda', 0, v0 + .5, L, v1 - .45, -.06, own=True).rect(material, 0, v0, L, v0 + .5, 0).rect(material, 0, v1 - .45, L, v1, 0)
        n = max(1, int(round(L / pitch)))
        if lv() < 2:
            for k in range(0, n + 1, 1 if lv() == 0 else 2):
                u = L * k / n
                f.box(material, max(0, u - .05), v0 + .5, -.05, min(L, u + .05), v1 - .45, .02, skip='btd')
        g.add(f.geo(wall_frame(p[i], p[(i + 1) % len(p)])))
    return g


def roof_balustrade(plan_, y, sides, h=1.15, material='stucco_trim'):
    """Low balustrade on a roof or terrace edge: rails, posts, square balusters."""
    g, p = Geo(), ring(plan_)
    for i in sides:
        L, f = math.dist(p[i], p[(i + 1) % len(p)]), Faces()
        f.box(material, 0, y, -.24, L, y + .18, 0, skip='d').box(material, 0, y + h - .15, -.26, L, y + h, .02, skip='')
        n = max(1, int(round(L / 3.2)))
        for k in range(n + 1):
            u = np.clip(L * k / n, .2, L - .2)
            f.box(material, u - .2, y, -.28, u + .2, y + h + .06, .04, skip='d')
        if lv() < 2:
            m = max(1, int(L / (.30 if lv() == 0 else .75)))
            t = .075 if lv() == 0 else .15
            for k in range(m):
                u = (k + .5) * L / m
                f.box(material, u - t, y + .18, -.12 - t, u + t, y + h - .15, -.12 + t, skip='td')
        else:
            f.rect(material, 0, y + .18, L, y + h - .15, -.12, .6)
        g.add(f.geo(wall_frame(p[i], p[(i + 1) % len(p)])))
    return g


def disc(f, u, v, r, w, material, seg=20, c=None, inner=0.):
    """Round plate, or a ring, on a wall."""
    t = np.radians(np.linspace(0, 360, (seg, 12, 8)[lv()] + 1))
    P = np.stack([u + r * np.cos(t), v + r * np.sin(t), np.full(len(t), w)], 1)
    if not inner:
        return f.poly(material, P[:-1], c, uv=P[:-1, :2])
    Q = np.stack([u + inner * np.cos(t), v + inner * np.sin(t), np.full(len(t), w)], 1)
    for i in range(len(t) - 1):
        f.poly(material, [P[i], P[i + 1], Q[i + 1], Q[i]], c, n=(0, 0, 1))
    return f


def clock(f, u, v, r, w=.06):
    """Tower clock: white dial, dark ring, hours, two hands at ten to seven."""
    disc(f, u, v, r, w, 'plain_white')
    if lv():
        return

    def hand(angle, k0, k1, t0, t1, up):
        c, e = math.cos(angle), math.sin(angle)
        f.poly('plain_iron', [(u + c * r * k0 + e * t0, v + e * r * k0 - c * t0, w + up), (u + c * r * k1 + e * t1, v + e * r * k1 - c * t1, w + up), (u + c * r * k1 - e * t1, v + e * r * k1 + c * t1, w + up), (u + c * r * k0 - e * t0, v + e * r * k0 + c * t0, w + up)])
    disc(f, u, v, r, w + .02, 'plain_iron', inner=r * .90)
    for h in range(12):
        hand(h * math.pi / 6, .68, .86, .03, .03, .02)
    hand(math.radians(210), 0, .80, .035, .015, .04), hand(math.radians(-116), 0, .52, .05, .02, .05)


def bells(y, r, across):
    """Bell under its beam."""
    g = Faces().box('timber_beam', -across / 2, y + r * 1.75, -.1, across / 2, y + r * 1.75 + .2, .1, skip='').geo()
    return g.add(turned([(r, y), (r * .93, y + .05), (r * .62, y + r * .7), (r * .5, y + r * 1.3), (r * .3, y + r * 1.65), (1e-4, y + r * 1.72)] if lv() == 0 else [(r, y), (r * .5, y + r * 1.2), (1e-4, y + r * 1.7)], 'plain_bronze', 10))


def cross(y, h=1.2):
    return Faces().box('plain_iron', -.035, y, -.035, .035, y + h, .035, skip='d').box('plain_iron', -h * .28, y + h * .62, -.03, h * .28, y + h * .62 + .06, .03, skip='').geo()


def through(q, y0, y1, material, arch, bell=.5):
    """Open belfry storey: four walls with arches, floor, ceiling, bell."""
    g = house(q, y0, y1, material, {i: arch for i in range(4)}, eaves=False)
    if lv() < 2:
        s, v = abs(q[0][0]), arch[0].v
        plate = lambda y: [(s, y, -s), (-s, y, -s), (-s, y, s), (s, y, s)]
        g.add(Faces().poly('stone_dark', plate(y0 + v - .05), .6, n=(0, 1, 0)).poly('stucco_white', plate(y1 - .1), .4, n=(0, -1, 0)).geo())
        g.add(bells(y0 + v + .9, bell, 2 * s - .6))
    return g


def basilica(widths, d, high, low, inner, m, front, slits=5, roof_mat='shingle_slate', apses=True, gable=.5, trim='ashlar_white'):
    """Church with a high nave and two aisles under lean-to roofs. widths: left aisle, nave, right aisle seen from the
    front. high, low, inner: eaves of the nave, eaves of the aisles, top of the aisle roofs.
    front: holes of the nave, and a function of the width that gives the holes of an aisle."""
    g, (a0, w, a1) = Geo(), widths
    x0 = (a0 + w + a1) / 2 - a0                              # left edge of the nave, +x is left
    nave, us = box_plan(x0 - w, -d / 2, x0, d / 2), axes(slits, d, 3.)
    slit = lambda v, h: [hole(u, v, .6, h, kind='dark', arch=1, depth=.35) for u in us]
    g.add(house(nave, 0, high, m, {0: front[0], 1: slit(inner + .7, 1.4), 3: slit(inner + .7, 1.4)}, plain=(2,)))
    g.add(gable_wall(nave[0], nave[1], high, w / 2 * gable, m)).add(roof(nave, high, gable, .30, roof_mat, gables=(0, 2)))
    for s, a in ((1, a0), (-1, a1)):
        x1, x2 = (x0, x0 + a) if s > 0 else (x0 - w, x0 - w - a)
        q, (out, inn) = box_plan(x1, -d / 2, x2, d / 2), (3, 1) if s > 0 else (1, 3)
        g.add(house(q, 0, low, m, {out: slit(low * .45, 1.8), 0: front[1](a)}, skip=(inn,), plain=(2,)))
        f, n = Faces(), unit(np.array([s * (inner - low), a, 0]))
        P = _toward([(x2 + s * .35, low - .05, -d / 2 - .2), (x2 + s * .35, low - .05, d / 2 + .2), (x1, inner + .1, d / 2 + .2), (x1, inner + .1, -d / 2 - .2)], n)
        f.poly(roof_mat, P, n=n).poly('plain_eaves', [np.subtract(v, (0, .16, 0)) for v in P[::-1]], .8, n=-n)
        for z, e in ((-d / 2, -1), (d / 2, 1)):
            f.poly(m, _toward([(x1, low, z), (x2, low, z), (x1, inner, z)], (0, 0, e)), n=(0, 0, e))
            if lv() < 2:                                    # sloping cover of the front edge
                f.poly(trim, _toward([(x1, inner + .1, z + e * .2), (x2 + s * .35, low - .05, z + e * .2), (x2 + s * .35, low - .24, z + e * .2), (x1, inner - .09, z + e * .2)], (0, 0, e)), n=(0, 0, e))
        g.add(f.geo())
    if apses:
        for x, r, y in ((x0 - w / 2, w * .42, high * .68), (x0 + a0 / 2, a0 * .32, low * .85), (x0 - w - a1 / 2, a1 * .32, low * .85)):
            g.add(lathe([(r, 0), (r, y), (r + .2, y + .1), (r + .2, y + .2), (1e-3, y + r * .55)], m, (24, 14, 10)[lv()]).moved(move(x, 0, d / 2) @ UP))
    return g


def _toward(q, n):
    """The points of a face in the order that makes it look along n."""
    q = [np.asarray(v, float) for v in q]
    return q if np.cross(q[1] - q[0], q[2] - q[0]) @ np.asarray(n, float) >= 0 else q[::-1]


toward = _toward


def leaves(points, size, seed=7):
    """Tufts of ivy on a wall, points in wall coordinates (u, v, w)."""
    P = np.asarray(points, float)
    return tufts(np.stack([P[:, 0], P[:, 2], -P[:, 1]], 1), size, seed, 'fabric_ivy_sway').moved(rot('x', 90))


def statue(seed, size=1.25):
    """Garden figure, foot at y = 0."""
    return figure(seed % 2, seed).moved(scale(size))


def sloped(a, b, material='ashlar_pale', h=.92):
    """Balustrade that climbs with a flight of stairs from a to b (x, y, z)."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    if lv() == 2:
        P = [a, b, b + (0, h, 0), a + (0, h, 0)]
        return Faces().poly(material, P, .75).poly(material, P[::-1], .75).geo()
    g = bar(a + (0, .06, 0), b + (0, .06, 0), .24, .12, material).add(bar(a + (0, h - .07, 0), b + (0, h - .07, 0), .26, .14, material))
    n = max(1, int(np.linalg.norm((b - a)[[0, 2]]) / (.27 if lv() == 0 else .7)))
    f, t = Faces(), .065 if lv() == 0 else .13
    for k in range(n):
        c = a + (b - a) * (k + .5) / n
        f.box(material, c[0] - t, c[1] + .1, c[2] - t, c[0] + t, c[1] + h - .12, c[2] + t, skip='td')
    g.add(f.geo())
    for c in (a, b):
        g.add(pier(.4, h + .12, material), move(*c))
    return g


# ---- pictures ----------------------------------------------------------------------------------------

BAKED = {}


def _ground(y, x0, z0, x1, z1):
    p = part('ground')
    p.add(Faces().poly('gravel_land', [(x1, y, z0), (x0, y, z0), (x0, y, z1), (x1, y, z1)], n=(0, 1, 0)).geo())
    return p


def look(name, n=0, samples=40):
    """Picture of a group or of some landmarks at their places. LOOKS[name] = (group or names, camera, target, fov, size)."""
    which, pos, target, fov, size = LOOKS[name]
    names = [k for k, v in LAND.items() if v.group == which] if isinstance(which, str) else which
    items, c = [], np.array([target[0], 0, target[2]])
    for k in names:
        v = LAND[k]
        if k not in BAKED:
            BAKED[k] = bake_part(v.build(), 16)
            print(f'{k:24} {BAKED[k].tris():6} {BAKED[k].levels[1].tris():6} {BAKED[k].levels[2].tris():5}', flush=True)
        p, q = BAKED[k], part(k)
        q.chunks = p.levels[n].chunks if n else p.chunks
        items.append((q, move(v.site.x - c[0], v.y, v.site.z - c[2]) @ rot('y', -math.degrees(v.site.heading))))
    for g in GROUNDS.get(LAND[names[0]].group, ()):
        items.append((_ground(*g), move(-c[0], 0, -c[2])))
    d = np.subtract(pos, target)                            # evening sun over the shoulder of the camera
    sun = math.degrees(math.atan2(d[0], -d[2])) - 38
    shot(f'../structures-como/villa-{name}{"-lod%d" % n if n else ""}', items, {'pos': np.subtract(pos, c), 'look': np.subtract(target, c), 'fov': fov}, size=size, sun=(sun, 14), samples=samples)


# ---- placements --------------------------------------------------------------------------------------

def surveyed():
    """Volumes of all surveyed windows: {first eight letters: (full id, point inside, outline)}."""
    out = {}
    for f in (GEO / 'survey').glob('*.json'):
        for it in json.loads(f.read_text()):
            if it['layer'] == 'volume':
                out[it['id'][4:12]] = (it['id'], it['at'], it['xz'])
    return out


def place_all():
    """geo/como/work/structures-landmarks.json for the map builder: where each landmark stands and what it replaces."""
    known, items = surveyed(), []
    for v in LAND.values():
        missing = [i for i in v.ids if i not in known]
        if missing:
            hz.fail(f'{v.name}: volumes {missing} are not in the surveyed windows')
        items.append(dict(landmark=v.name, part=v.name, x=round(v.site.x, 2), y=round(v.y, 2), z=round(v.site.z, 2), heading=round(v.site.heading % (2 * math.pi), 5),
                          replaces=[dict(id=known[i][0], at=known[i][1]) for i in v.ids], outline=[round(float(c), 1) for q in (v.outline or ()) for c in q]))
    out = dict(frame='x = E - 519700, z = 5092250 - N (EPSG 32632), y above 198.0 m; heading radians, 0 = the front (-Z) looks north, clockwise',
               origin_utm=[519700, 5092250], columns=['kind', 'x', 'y', 'z', 'heading', 'tint', 'seed'], items=items, rows=ROWS)
    (GEO / 'structures-landmarks.json').write_text(json.dumps(out, indent=1))
    print(f'{len(items)} landmarks, {len(ROWS)} rows placed')

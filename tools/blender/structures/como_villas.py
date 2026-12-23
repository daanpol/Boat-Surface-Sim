"""The heroes of Lake Como on their surveyed footprints -> assets/structures/como_villas.bin

    node tools/blender/run.mjs tools/blender/structures/como_villas.py                       builds, packs, writes the placements
    node tools/blender/run.mjs tools/blender/structures/como_villas.py -- look bellagio      a picture (LOOKS)
    node tools/blender/run.mjs tools/blender/structures/como_villas.py -- place              placements only

Footprints, floor levels and eaves come from the official survey (como_survey.py), window axes, storeys and colours from
photos: design/log/structures-como.md says which. Heights in the tables are metres above the lake (H), like in the survey.
World frame: x = E - 519700, z = 5092250 - N, y above the mean water level.
"""
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from como_arch import *  # noqa: E402,F403
from st import Geo, chunk, unit  # noqa: E402

GEO = pathlib.Path('C:/Claude Scratch/BoatSim/geo/como/work')
LAND, ROWS = {}, []

for _name, _colour, *_r in (
        ('stucco_florence', '#e4dccb'), ('stucco_pink', '#d9aba3'), ('stucco_blush', '#e8d8cf'), ('stucco_dulac', '#e6cb8c'), ('stucco_straw', '#ead7a2'), ('stucco_corn', '#dfb96c'),
        ('stucco_sand', '#cfae84'), ('stucco_suisse', '#e2dbcd'), ('stucco_wine', '#b5686a'), ('stucco_salmon', '#d6a58b'), ('stucco_dove', '#c5c7c6'), ('siding_dove', '#8b8f92', .6),
        ('siding_night', '#2b353c', .6), ('siding_teal', '#8fa7a4', .6), ('siding_umber', '#4a3328', .6), ('glass_veranda', '#22323a', .07), ('plain_awning_green', '#2c5a47', .8),
        ('fabric_awning_cream', '#e6dcc2'), ('stone_campanile', '#b3aca1', .92), ('ashlar_white', '#d8d3c6', .8), ('metal_verdigris', '#8fbda9', .55, .1), ('plain_white', '#e9e7e0', .5),
        ('stone_wall', '#8f897d', .92), ('plain_hedge', '#33491f', .95), ('decal_sign', '#ffffff', .6)):
    mat(_name, _colour, *_r)


def landmark(name, site, y, ids=(), group='', outline=None, **extras):
    """Register a building. site: Site in the world. y: height of the part's zero above the lake. ids: first eight
    letters of the surveyed volumes that it replaces."""
    def add(build):
        LAND[name] = SimpleNamespace(name=name, site=site, y=y, ids=ids, group=group, outline=outline, build=lambda: made(name, build, **extras))
        return build
    return add


def row(base, H0, H1, us, w, seed=None, **dress):
    """Openings of one storey between two heights above the lake."""
    return storey(us, H0 - base, w, H1 - H0, seed, **dress)


def on(plan_, side, y=0.):
    """Wall coordinates of one side of an outline."""
    p = ring(plan_)
    return wall_frame(p[side], p[(side + 1) % len(p)], y)


def long_balcony(plan_, side, u0, u1, v, depth=.9, rail='plain_iron'):
    f = Faces()
    balcony(f, u0, u1, v, depth, rail)
    return f.geo(on(plan_, side))


def slab_face(f, material, pts, w0, w1, c=None):
    """Upright plate from convex (u, v) points: front at w1, edges back to w0."""
    f.poly(material, [(u, v, w1) for u, v in pts], c)
    for a, b in zip(pts, [*pts[1:], pts[0]]):
        f.poly(material, [(*a, w0), (*b, w0), (*b, w1), (*a, w1)], c)
    f.poly(material, [(u, v, w0) for u, v in pts[::-1]], c)


def sign(f, key, u0, v0, u1, v1, w):
    """Printed board on a wall. The text belongs to the extras of the part."""
    if lv() < 2:
        f.rect('decal_' + key, u0, v0, u1, v1, w)
        b = f.by['decal_' + key]
        b[2][-1] = np.array([(0, 0), (1, 0), (1, 1), (0, 1)], float)


def chimneys(g, spots, y):
    """A few plain stacks on a roof."""
    if lv() < 2:
        for x, z in spots:
            g.add(moulding(box_plan(x - .35, z - .3, x + .35, z + .3), [(0, -.6), (0, 1.25), (.07, 1.27), (.07, 1.37)], 'stucco_grey', y))
            g.add(Faces().poly('tile_old', [(a, y + 1.37, b) for a, b in box_plan(x - .42, z - .37, x + .42, z + .37)], n=(0, 1, 0)).geo())
    return g


# ---- the waterfront of Bellagio (telephoto from across the lake: 17.05 pixels per metre) -------------

GREEN = dict(shut='open', shut_mat='siding_night', band=.12, panes=(2, 4))
SHOP = dict(kind='dark', depth=.5, band=.18, band_mat='ashlar_como')

_s, _w = lot((478.9, -512.7), (478.9, -498.1), 30.)


@landmark('bellagio_florence', _s, 2.36, ('cef7ae2c', '1e5e071f'), 'bellagio', height=21, decals={'hotel_florence': dict(text='HOTEL FLORENCE', colour='#34383a', back='#e4dccb', font='serif')})
def _(p, w=_w, d=30., B=2.36, h=16.8):
    q, us = box_plan(-w / 2, -d / 2, w / 2, d / 2), (3.9, 7.3, 10.7)
    front = [*row(B, 18.05, 18.6, us, .8, panes=(2, 1), sill=False), *row(B, 14.8, 17.5, us, 1.05, 1, balcony=.75, **GREEN), *row(B, 11.1, 13.8, us, 1.05, 2, balcony=.75, **GREEN),
             *row(B, 7.6, 10.0, us, 1.05, 3, **GREEN), *row(B, B + .02, 6.0, us, 2.3, arch=1, **SHOP)]
    vs = np.linspace(2.4, d - 2.4, 8)
    side = lambda s: [*row(B, 18.05, 18.6, vs[::2], .8, panes=(2, 1), sill=False), *row(B, 14.8, 17.3, vs, 1., s, **GREEN), *row(B, 11.1, 13.6, vs, 1., s + 1, **GREEN), *row(B, 7.6, 9.8, vs, 1., s + 2, **GREEN), *row(B, B + .02, 5.6, vs[1::2], 2.4, **SHOP)]
    g = house(q, 0, h, 'stucco_florence', {0: front, 1: side(10), 3: side(20)}, plinth=.6, cornice=CORNICE_SMALL, bands=(4.4,), plain=(2,))
    g.add(roof(q, h, .34, .55))
    f = Faces()                                             # the parapet with the name, curved in the middle
    top = [(w / 2 + 3.4 * math.cos(t), h + 1.9 + 1.0 * math.sin(t)) for t in np.radians(np.linspace(0, 180, 9 if lv() == 0 else 5))]
    slab_face(f, 'stucco_florence', [(0, h), (w, h), (w, h + 1.75), *[(w / 2 + 4.6, h + 1.75)], *top, (w / 2 - 4.6, h + 1.75), (0, h + 1.75)], -.35, .05)
    sign(f, 'hotel_florence', w / 2 - 4.4, h + .55, w / 2 + 4.4, h + 1.35, .075)
    g.add(f.geo(on(q, 0)))
    # the round glass pavilion of the restaurant with its terrace
    r = 7.0
    bay = np.array([(r * math.cos(t), -d / 2 - r * .92 * math.sin(t)) for t in np.radians(np.linspace(0, 180, 11 if lv() == 0 else 6))])
    ends = len(bay) - 1
    f = Faces()
    for i in range(ends):
        L, M = math.dist(bay[i], bay[i + 1]), wall_frame(bay[i], bay[i + 1])
        k = Faces().rect('plain_white', 0, 0, L, .55, 0).rect('glass_veranda', .07, .55, L - .07, 3.1, -.05, own=True).rect('plain_white', 0, .55, .07, 3.1, 0).rect('plain_white', L - .07, .55, L, 3.1, 0).rect('plain_white', 0, 3.1, L, 3.7, 0)
        g.add(k.geo(M))
    g.add(Faces().poly('plain_white', [(x, 3.7, z) for x, z in bay], n=(0, 1, 0)).geo())
    if lv() < 2:
        for i in range(ends):
            k = Faces()
            rail_bars(k, 'plain_iron', 0, math.dist(bay[i], bay[i + 1]), 3.7, 1., -.1, .14 if lv() == 0 else .5)
            g.add(k.geo(wall_frame(bay[i], bay[i + 1])))
    return chimneys(g, ((3, 2), (-3, 8)), h + 1.6)


_s, _w = lot((484.3, -495.3), (485.45, -486.0), 13.7)


@landmark('bellagio_cream', _s, 2.1, ('d0f21c38',), 'bellagio', height=18.5)
def _(p, w=_w, d=13.7, B=2.1, h=16.1):
    q = box_plan(-w / 2, -d / 2, w / 2, d / 2)
    fr = [o for i, (a, b) in enumerate(((15.4, 17.6), (12.3, 14.7), (9.3, 11.8), (6.2, 8.5))) for o in row(B, a, b, (3.1, 5.98), 1.0, i, balcony=.55, **GREEN)]
    fr += [o for i, (a, b) in enumerate(((15.9, 17.4), (12.9, 14.5), (9.9, 11.6), (6.8, 8.4))) for o in row(B, a, b, (1.3, 8.05), .8, **{**GREEN, 'shut': 'closed', 'panes': (2, 2)})]
    fr += row(B, B + .02, 5.2, (2.4, 6.9), 2.9, **SHOP)
    left = [o for a, b in ((15.7, 17.4), (12.7, 14.5), (9.7, 11.6)) for o in row(B, a, b, (3., 8.), .9, 5, **GREEN)]
    g = house(q, 0, h, 'stucco_florence', {0: fr, 3: left}, plinth=.5, cornice=CORNICE_SMALL, plain=(1, 2))
    return chimneys(g.add(roof(q, h, .38, .6)), ((2, 1.5),), h + 1.5)


_s, _w = lot((485.45, -486.0), (486.6, -476.7), 27.)


@landmark('bellagio_pink', _s, 2.1, ('d265124c',), 'bellagio', height=18.2)
def _(p, w=_w, d=27., B=2.1, h=15.7):
    q = box_plan(-w / 2, -d / 2, w / 2, d / 2)
    T = dict(shut='open', shut_mat='siding_teal', band=.10, panes=(2, 4))
    fr = [o for i, (a, b) in enumerate(((14.9, 17.2), (12.0, 14.4), (9.1, 11.5), (6.2, 8.4))) for o in row(B, a, b, (3.2, 6.3), 1.0, i + 3, balcony=.6 if i == 0 else 0, **T)]
    fr += row(B, B + .02, 5.2, (2.2, 6.9), 2.8, **SHOP)
    g = house(q, 0, h, 'stucco_pink', {0: fr, 1: [o for a, b in ((14.9, 16.7), (12.1, 14.0), (9.2, 11.)) for o in row(B, a, b, (4., 9., 15., 21.), .9, 7, **T)]}, plinth=.5, cornice=CORNICE_SMALL, plain=(2, 3))
    g.add(long_balcony(q, 0, 2.0, 7.6, 12.0 - B, .7)).add(long_balcony(q, 0, .5, w - .4, 9.1 - B, .9))
    return chimneys(g.add(roof(q, h, .36, .6, 'tile_old')), ((-2, 3), (2, -4)), h + 1.6)


_s, _w = lot((497.6, -473.9), (497.9, -464.5), 15.8)


@landmark('bellagio_ornate', _s, 2.3, ('1a9f36e3', '5b888a15'), 'bellagio', height=21.5)
def _(p, w=_w, d=15.8, B=2.3, h=18.0):
    """The grey patrician front: two great arches, a balustrade, panels, a frieze of balusters, three small arches on top."""
    q, m, t = box_plan(-w / 2, -d / 2, w / 2, d / 2), 'stucco_dove', 'stucco_dove'
    u2, u3 = (w / 2 - 1.95, w / 2 + 1.95), (w / 2 - 2.6, w / 2, w / 2 + 2.6)
    fr = [*row(B, 18.4, 19.9, u3, 1.0, arch=1, band=.14, band_mat=t, panes=(2, 2)), *row(B, 14.6, 17.2, (1.5, w - 1.5), .95, band=.14, band_mat=t, panes=(2, 3), hood='cornice'),
          *row(B, 9.3, 12.9, u2, 2.3, arch=1, depth=.45, band=.3, band_mat=t, key=True, panes=(2, 3)), *row(B, B + .02, 6.6, (2.1, w - 2.1), 2.7, **SHOP)]
    g = house(q, 0, h, m, {0: fr}, plinth=.6, plinth_mat='ashlar_como', bands=(4.9, 11.4, 14.9), band_mat=t, cornice=None, plain=(1, 2, 3))
    f = Faces()
    for v, v1 in ((11.55, 12.45), (15.2, 16.0)):            # rows of balusters in relief
        f.box(t, .9, v1 - .12, 0, w - .9, v1, .22, skip='b')
        n = 26 if lv() == 0 else 9
        for k in range(n if lv() < 2 else 0):
            u = 1.1 + (w - 2.2) * k / (n - 1)
            f.box(t, u - .06, v, .03, u + .06, v1 - .12, .16, skip='btd')
    f.box(t, w / 2 - 1.2, 12.9, 0, w / 2 + 1.2, 14.4, .07, skip='b')
    for u in (.12, 3.0, w - 3.4, w - .52):
        f.box(t, u, 5.1, 0, u + .4, 11.3, .10, skip='b')
    g.add(f.geo(on(q, 0)))
    if lv() == 0:                                           # brackets under the wide eaves
        for i in range(4):
            L, k = math.dist(q[i], q[(i + 1) % 4]), Faces()
            for u in np.arange(.4, L, .95):
                k.box('timber_beam', u - .07, h - .32, 0, u + .07, h - .02, .95, skip='b')
            g.add(k.geo(on(q, i)))
    return g.add(roof(q, h, .34, 1.15, 'tile_clay'))


mat('timber_beam', '#6d5844', .85)
_s, _w = lot((482.7, -465.9), (483.6, -455.0), 14.4)


@landmark('bellagio_blush', _s, 2.2, ('39222f14', '2aad28f6'), 'bellagio', height=18.2)
def _(p, w=_w, d=14.4, B=2.2, h=15.6):
    q, us = box_plan(-w / 2, -d / 2, w / 2, d / 2), (2.05, 5.15, 8.15)
    T = dict(shut='open', shut_mat='siding_umber', band=.14, panes=(2, 4), hood=None)
    fr = [*row(B, 14.8, 17.1, us, 1., balcony=0, **{**T, 'shut': None}), *row(B, 11.3, 13.7, us, 1., 4, **{**T, 'shut': None}), *row(B, 8.0, 10.4, us, 1., **{**T, 'shut': 'closed'}), *row(B, B + .02, 6.0, (2.3, 5.2, 8.1), 2.2, **SHOP)]
    lf = [o for a, b in ((14.9, 16.9), (11.4, 13.4), (8.1, 10.1)) for o in row(B, a, b, (3., 7.2, 11.4), .95, 8, **T)]
    g = house(q, 0, h, 'stucco_blush', {0: fr, 1: lf, 3: lf}, plinth=.5, cornice=CORNICE_SMALL, plain=(2,))
    for u0, u1, v in ((.6, 3.4, 14.8), (6.8, 9.6, 14.8), (.3, w - .3, 11.3)):
        g.add(long_balcony(q, 0, u0, u1, v - B, .75))
    return chimneys(g.add(roof(q, h, .36, .6)), ((-2.5, 2),), h + 1.4)


_s, _w = lot((489.8, -452.4), (490.6, -433.3), 24.)


@landmark('bellagio_dulac', _s, 2.2, ('5c7fdaf5', '06c4f3ba', '93260bda'), 'bellagio', height=24.5, decals={'hotel_du_lac': dict(text='HOTEL DU LAC', colour='#f2efe4', back='#1f3440', font='serif')})
def _(p, w=_w, d=24., B=2.2, h=18.4):
    q, us = box_plan(-w / 2, -d / 2, w / 2, d / 2), (2.07, 4.85, 7.95, 11.0, 14.05, 17.0)
    T = dict(shut='open', shut_mat='siding_dove', band=.13, panes=(2, 4))
    fr = [*row(B, 17.35, 19.8, us, 1., arch=1, band=.2, balcony=.6, panes=(2, 3)), *row(B, 14.2, 16.6, us, 1., 2, **T), *row(B, 11.3, 13.5, us, 1., 3, **T)]
    vs = np.linspace(2.6, d - 2.6, 6)
    sd = [*row(B, 17.35, 19.6, vs, 1., arch=1, band=.2, panes=(2, 3)), *row(B, 14.2, 16.4, vs, 1., 5, **T), *row(B, 11.3, 13.4, vs, 1., 6, **T), *row(B, 7.4, 9.6, vs, 1., 7, **T)]
    g = house(q, 0, h, 'stucco_dulac', {0: fr, 1: sd, 3: sd}, plinth=.6, cornice=CORNICE, bands=(8.8,), quoins=.6, plain=(2,))
    for u0, u1 in ((1.1, 5.9), (13.0, 18.0)):
        g.add(long_balcony(q, 0, u0, u1, 14.2 - B, .7))
    # roof garden: low house set back behind boxes with plants, the name on the parapet
    e = box_plan(-w / 2 + .1, -d / 2 + .1, w / 2 - .1, d / 2 - .1)
    g.add(moulding(e, [(0, 0), (0, .75), (-.3, .75)], 'stucco_dulac', h)).add(Faces().poly('stucco_grey', [(x, h + .05, z) for x, z in e], n=(0, 1, 0)).geo())
    if lv() < 2:
        for i in (0, 1, 3):
            f = Faces().box('plain_hedge', .5, h + .55, -.45, math.dist(q[i], q[(i + 1) % 4]) - .5, h + 1.15, .15, skip='')
            g.add(f.geo(on(q, i)))
    f = Faces()
    sign(f, 'hotel_du_lac', w / 2 - 2.7, h + .25, w / 2 + 2.7, h + 1.05, .32)
    f.box('plain_awning_green', w / 2 - 2.8, h + .18, .05, w / 2 + 2.8, h + 1.12, .30, skip='b')
    g.add(f.geo(on(q, 0)))
    r = box_plan(-w / 2 + 2., -d / 2 + 3., w / 2 - 2., d / 2 - 1)
    n = w - 4
    g.add(house(r, h, h + 2.7, 'stucco_dulac', {0: storey(axes(5, n, 1.8), .1, 2.2, 2.2, panes=(2, 1), sill=False), 1: [], 3: []}, plain=(1, 2, 3))).add(roof(r, h + 2.7, .22, 1.1, 'tile_clay'))
    # glazed veranda on an arcade over the street
    a, v0, v1 = box_plan(-w / 2, -d / 2 - 5.7, w / 2, -d / 2), 3.9, 7.1
    g.add(house(a, 0, v0, 'stucco_dulac', {0: storey(axes(5, w, 2.1), .02, 3., 3.3, kind='dark', arch=.55, depth=.5, band=.2, band_mat='ashlar_como'), 1: [hole(2.9, .02, 3.4, 3.3, kind='dark', arch=.55, depth=.5)], 3: [hole(2.9, .02, 3.4, 3.3, kind='dark', arch=.55, depth=.5)]}, skip=(2,)))
    g.add(_veranda(a, v0, v1, (0, 1, 3), 'plain_white'))
    g.add(Faces().poly('plain_white', [(x, v1, z) for x, z in grow(a, .3)], n=(0, 1, 0)).geo())
    if lv() < 2:
        g.add(Faces().box('plain_hedge', .3, v1, -.5, w - .3, v1 + .45, .1, skip='').geo(on(a, 0)))
    return g


def _veranda(plan_, v0, v1, sides, material='plain_white', pitch=1.55, awning=None):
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
        if awning and lv() < 2:
            f.poly(awning, [(0, v1 - 1.0, 1.4), (L, v1 - 1.0, 1.4), (L, v1 - .2, .02), (0, v1 - .2, .02)]).poly(awning, [(0, v1 - 1.25, 1.4), (L, v1 - 1.25, 1.4), (L, v1 - 1.0, 1.4), (0, v1 - 1.0, 1.4)])
        g.add(f.geo(wall_frame(p[i], p[(i + 1) % len(p)])))
    return g


_s, _w = lot((485.8, -430.4), (485.9, -420.8), 12.)


@landmark('bellagio_straw', _s, 2.2, ('4e4ab923', 'c2e91675'), 'bellagio', height=16)
def _(p, w=_w, d=12., B=2.2, h=13.6):
    q = box_plan(-w / 2, -d / 2, w / 2, d / 2)
    T = dict(shut='open', shut_mat='siding_green', band=.12, panes=(2, 3), leaf=.55)
    fr = [*row(B, 13.0, 15.2, (2.8, 7.2), 1.9, balcony=0, **T), *row(B, 9.7, 12.0, (2.8, 7.2), 1.9, **T), *row(B, 6.2, 8.3, (2.8, 7.2), 1.9, kind='dark', depth=.4), *row(B, B + .02, 5.2, (2.6, 7.0), 2.7, **SHOP)]
    g = house(q, 0, h, 'stucco_straw', {0: fr, 3: [o for a, b in ((13.1, 15.), (9.8, 11.8)) for o in row(B, a, b, (3., 8.), .9, 3, **{**T, 'leaf': None})]}, plinth=.5, cornice=CORNICE_SMALL, plain=(1, 2))
    for v in (13.0, 9.7, 6.2):
        g.add(long_balcony(q, 0, .9, w - .5, v - B, 1.0))
    return chimneys(g.add(roof(q, h, .42, .65, 'tile_old')), ((2, 1),), h + 1.6)


_s, _w = lot((492.1, -421.0), (492.8, -410.6), 13.2)


@landmark('bellagio_corn', _s, 2.25, ('5a209f70',), 'bellagio', height=18)
def _(p, w=_w, d=13.2, B=2.25, h=15.2):
    q, us = box_plan(-w / 2, -d / 2, w / 2, d / 2), (1.2, 4.4, 8.3)
    T = dict(shut='open', shut_mat='siding_night', band=.12)
    fr = [*row(B, 16.2, 16.75, us, .8, panes=(2, 1), sill=False), *row(B, 13.3, 15.2, us, 1., 3, panes=(2, 3), **T), *row(B, 8.8, 11.6, us, 1., 9, panes=(2, 4), balcony=.7, **T), *row(B, 5.3, 7.3, us, 1., 4, panes=(2, 3), **T), *row(B, B + .02, 4.7, (2.6, 7.4), 2.4, **SHOP)]
    return chimneys(house(q, 0, h, 'stucco_corn', {0: fr}, plinth=.5, cornice=CORNICE_SMALL, plain=(1, 2, 3)).add(roof(q, h, .34, .6)), ((-2.5, 2.2), (3, 1)), h + 1.3)


_s, _w = lot((492.9, -409.0), (494.5, -389.3), 10.5)


@landmark('bellagio_sand', _s, 2.26, ('194e46f5', '406d3edf'), 'bellagio', height=18)
def _(p, w=_w, d=10.5, B=2.26, h=15.2):
    """The house with the painted front: dark brown shutters, iron balconies with flowers."""
    q, us = box_plan(-w / 2, -d / 2, w / 2, d / 2), (1.6, 5.5, 8.9, 12.6, 16.1)
    T = dict(shut='open', shut_mat='siding_umber', band=.13, band_mat='stucco_sand')
    fr = [*row(B, 16.5, 16.95, us, .7, panes=(1, 1), sill=False), *row(B, 13.6, 15.7, us[::2], 1., 2, panes=(2, 3), **T), *row(B, 12.9, 15.7, us[1::2], 1., 3, panes=(2, 4), balcony=.6, **T),
          *row(B, 9.6, 11.8, (us[0], us[4]), 1., 4, panes=(2, 3), **T), *row(B, 8.9, 11.8, us[1:4], 1., 5, panes=(2, 4), balcony=.6, **T), *row(B, 5.5, 7.8, us, 1., 6, panes=(2, 3), **T), *row(B, B + .02, 4.9, axes(4, w, 2.6), 2.5, arch=.5, **SHOP)]
    g = house(q, 0, h, 'stucco_sand', {0: fr, 1: [o for a, b in ((13.4, 15.4), (9.4, 11.4)) for o in row(B, a, b, (3., 7.4), .95, 3, **T)]}, plinth=.5, cornice=CORNICE_SMALL, plain=(2, 3), bands=(6.3,))
    if lv() == 0:                                           # flower boxes on the rails
        for u, v in [(u, 12.9) for u in us[1::2]] + [(u, 8.9) for u in us[1:4]]:
            g.add(Faces().box('plain_geranium', u - .8, v - B + .80, .52, u + .8, v - B + 1.08, .80, skip='').geo(on(q, 0)))
    return chimneys(g.add(roof(q, h, .36, .65, 'tile_old')), ((-6, 1.5), (4, 1.6)), h + 1.2)


mat('plain_geranium', '#7d2a24', .9)
_s, _w = lot((495.2, -386.3), (497.4, -370.1), 13.)


@landmark('bellagio_suisse', _s, 2.3, ('ce71344b', 'c98b3d8c'), 'bellagio', height=17.5, decals={'hotel_suisse': dict(text='SUISSE', colour='#eceade', back='#1e3f34', font='sans')})
def _(p, w=_w, d=13., B=2.3, h=14.4):
    q, us = box_plan(-w / 2, -d / 2, w / 2, d / 2), (2.2, 6.6, 10.6, 14.0)
    fr = [*row(B, 12.8, 15.6, us, 1.05, 2, **GREEN), *row(B, 9.0, 12.0, us, 1.05, 3, **GREEN), *row(B, 5.4, 7.7, us, 1.05, 4, **GREEN), *row(B, B + .02, 4.9, axes(4, w, 2.2), 2.6, **SHOP)]
    sd = [o for a, b in ((13.2, 15.2), (9.4, 11.4)) for o in row(B, a, b, (3.4, 9.2), .95, 6, **GREEN)]
    g = house(q, 0, h, 'stucco_suisse', {0: fr, 1: sd, 3: sd}, plinth=.5, cornice=CORNICE_SMALL, bands=(2.9, 10.2), plain=(2,))
    f = Faces()
    for u in (.0, w / 2 + .1, w - .45):
        if lv() < 2:
            f.box('stucco_trim', u, 3., 0, u + .45, h - .3, .07, skip='bd')
    g.add(f.geo(on(q, 0)))
    for u0, u1 in ((.9, 7.9), (9.2, 15.3)):
        g.add(long_balcony(q, 0, u0, u1, 9.0 - B, .75))
    f = Faces()
    f.box('steel_green', w / 2 - 2.2, h + .1, .3, w / 2 + 2.2, h + 1.3, .42, skip='')
    sign(f, 'hotel_suisse', w / 2 - 2.1, h + .2, w / 2 + 2.1, h + 1.2, .44)
    return chimneys(g.add(f.geo(on(q, 0))).add(roof(q, h, .36, .6, 'tile_old')), ((3, 2),), h + 1.4)


mat('steel_green', '#1e3f34', .5)
_s, _w = lot((497.8, -368.2), (498.2, -360.0), 10.5)


@landmark('bellagio_wine', _s, 2.36, ('c53c627c',), 'bellagio', height=15)
def _(p, w=_w, d=10.5, B=2.36, h=12.):
    q = box_plan(-w / 2, -d / 2, w / 2, d / 2)
    T = dict(shut='closed', shut_mat='siding_dove', band=.0, depth=.16)
    fr = [o for a, b in ((11.7, 13.4), (8.6, 10.5), (5.5, 7.3)) for o in row(B, a, b, (3.4, 6.5), 1.0, **T)] + row(B, B + .02, 4.7, (4.1,), 3.2, **SHOP)
    return house(q, 0, h, 'stucco_wine', {0: fr}, plinth=.4, plain=(1, 2, 3)).add(roof(q, h, .42, .6, 'tile_clay'))


_s, _w = lot((471.4, -365.8), (475.1, -341.3), 22.6)


@landmark('bellagio_metropole', _s, 2.0, ('e20abd67', 'af9b0b10'), 'bellagio', height=22.5, decals={'metropole': dict(text='ALBERGO METROPOLE', colour='#5c5650', back='#d9ab93', font='serif')})
def _(p, w=_w, d=22.6, B=2.0, h=17.6):
    """Albergo Genazzini and Metropole: five storeys of salmon plaster on the quay, rows of iron balconies, a balustrade on the roof."""
    q, us, vs = box_plan(-w / 2, -d / 2, w / 2, d / 2), axes(7, w, 2.0), axes(6, d, 2.2)
    T = dict(shut_mat='siding_dove', band=.16, panes=(2, 4))
    levels = ((15.6, 18.3), (11.7, 14.5), (7.5, 10.4))
    fr = [o for i, (a, b) in enumerate(levels) for o in row(B, a, b, us, 1.1, i + 4, shut='open' if i else 'closed', hood='cornice' if i == 2 else None, **T)] + row(B, B + .05, 5.6, us, 1.7, **SHOP)
    sd = lambda s: [o for i, (a, b) in enumerate(levels) for o in row(B, a, b, vs, 1.1, None, shut='closed', hood='cornice' if i == 2 else None, **T)] + row(B, B + .05, 5.4, vs, 1.5, **SHOP)
    g = house(q, 0, h, 'stucco_salmon', {0: fr, 1: sd(3), 3: sd(5)}, plinth=.7, cornice=CORNICE, bands=(4.3, 8.8, 12.9), quoins=.55, plain=(2,))
    for v in (15.6, 11.7, 7.5):
        g.add(long_balcony(q, 0, .8, w - .8, v - B, .95))
        for u in (vs[1], vs[3]) if v < 15 else ():
            for i in (1, 3):
                g.add(long_balcony(q, i, u - 1.4, u + 1.4, v - B, .8))
    f = Faces()
    if lv() < 2:                                            # brackets under the cornice
        for i in (0, 1, 3):
            L, k = math.dist(q[i], q[(i + 1) % 4]), Faces()
            for u in np.arange(.5, L, 1.17 if lv() == 0 else 3.5):
                k.box('stucco_trim', u - .11, h - .95, 0, u + .11, h - .42, .22, skip='bt')
            g.add(k.geo(on(q, i)))
    e = grow(q, .05)
    g.add(Faces().poly('gravel_roof', [(x, h + .02, z) for x, z in grow(q, .34)], n=(0, 1, 0)).geo())
    g.add(_roof_balustrade(e, h, (0, 1, 3)))
    if lv() < 2:
        for i, key in ((0, 1), (3, 1), (1, 0)):
            L, k = math.dist(q[i], q[(i + 1) % 4]), Faces()
            slab_face(k, 'stucco_salmon', [(L / 2 - 4.2, h), (L / 2 + 4.2, h), (L / 2 + 4.2, h + 1.5), (L / 2 + 1.6, h + 1.7), (L / 2 + 1., h + 2.7), (L / 2, h + 3.0), (L / 2 - 1., h + 2.7), (L / 2 - 1.6, h + 1.7), (L / 2 - 4.2, h + 1.5)], -.25, .12) if False else k.box('stucco_salmon', L / 2 - 4.2, h, -.25, L / 2 + 4.2, h + 1.5, .12, skip='d')
            slab_face(k, 'stucco_salmon', [(L / 2 - 1.7, h + 1.5), (L / 2 + 1.7, h + 1.5), (L / 2 + 1.0, h + 2.5), (L / 2, h + 2.8), (L / 2 - 1.0, h + 2.5)], -.2, .10)
            sign(k, 'metropole', L / 2 - 3.9, h + .4, L / 2 + 3.9, h + 1.2, .14)
            g.add(k.geo(on(q, i)))
    return g


mat('gravel_roof', '#a9a396', .95)


def _roof_balustrade(plan_, y, sides, h=1.15, material='stucco_trim'):
    """Low balustrade on a roof edge: rails, posts, flat balusters."""
    g, p = Geo(), ring(plan_)
    for i in sides:
        L, f = math.dist(p[i], p[(i + 1) % len(p)]), Faces()
        f.box(material, 0, y, -.24, L, y + .18, 0, skip='d').box(material, 0, y + h - .15, -.26, L, y + h, .02, skip='')
        n = max(1, int(round(L / 3.2)))
        for k in range(n + 1):
            u = np.clip(L * k / n, .2, L - .2)
            f.box(material, u - .2, y, -.28, u + .2, y + h + .06, .04, skip='d')
        if lv() < 2:
            m = int(L / (.30 if lv() == 0 else .75))
            t = .075 if lv() == 0 else .15
            for k in range(m):
                u = (k + .5) * L / m
                f.box(material, u - t, y + .18, -.12 - t, u + t, y + h - .15, -.12 + t, skip='td')
        else:
            f.rect(material, 0, y + .18, L, y + h - .15, -.12, .6)
        g.add(f.geo(wall_frame(p[i], p[(i + 1) % len(p)])))
    return g


# ---- the ferry hall of Bellagio ----------------------------------------------------------------------

PAVILION = Site(463.5, -425.5, math.radians(264))


@landmark('bellagio_pavilion', PAVILION, 1.35, (), 'bellagio', height=7.8, lamps=[[0, 4.6, -3, '#ffdca6'], [0, 4.6, 3, '#ffdca6']], decals={'bellagio_hall': dict(text='BELLAGIO', colour='#e8e6dc', back='#3a4144', font='serif')})
def _(p):
    """Iron hall of the landing: barrel vault 6 m wide between two flat wings, open to the lake and to the square."""
    r, n, Ln, eave, g = 3.0, 14 if lv() == 0 else 8 if lv() == 1 else 5, 10., 3.3, Geo()
    t = np.radians(np.linspace(0, 180, n + 1))
    f = Faces()
    for a, b in zip(t, t[1:]):                              # vault, outside and inside
        q = [(r * math.cos(a), eave + r * math.sin(a), -Ln / 2), (r * math.cos(b), eave + r * math.sin(b), -Ln / 2), (r * math.cos(b), eave + r * math.sin(b), Ln / 2), (r * math.cos(a), eave + r * math.sin(a), Ln / 2)]
        m = np.array([math.cos((a + b) / 2), math.sin((a + b) / 2), 0])
        f.poly('metal_zinc', q if np.cross(np.subtract(q[1], q[0]), np.subtract(q[2], q[0])) @ m > 0 else q[::-1], n=m)
        q = [np.multiply(v, (.985, 1, 1)) - (0, .05, 0) for v in q]
        f.poly('plain_hall', q if np.cross(q[1] - q[0], q[2] - q[0]) @ m < 0 else q[::-1], .7, n=-m)
        for z, s in ((-Ln / 2 - .12, -1), (Ln / 2 + .12, 1)):   # the wide face of the arch
            k = [((r + e) * math.cos(c), eave + (r + e) * math.sin(c), z) for c, e in ((a, -.45), (a, .12), (b, .12), (b, -.45))]
            f.poly('plain_hall', k if np.cross(np.subtract(k[1], k[0]), np.subtract(k[2], k[0]))[2] * s > 0 else k[::-1], n=(0, 0, s))
            f.poly('plain_hall', [(*v[:2], z) for v in ((k[1]), (k[2]))] + [(*v[:2], z - s * .14) for v in (k[2], k[1])], n=m) if s < 0 else f.poly('plain_hall', [(*v[:2], z) for v in (k[2], k[1])] + [(*v[:2], z - s * .14) for v in (k[1], k[2])], n=m)
    for s in (-1, 1):                                       # wings with glass fronts, columns
        x0, x1 = sorted((s * 3.0, s * 8.6))
        f.box('metal_zinc', x0, eave, -3.2, x1, eave + .35, 4.2, skip='')
        for z in np.linspace(-Ln / 2, Ln / 2, 4 if lv() < 2 else 2):
            g.add(turned([(.11, 0), (.11, .3), (.07, .4), (.06, eave - .3), (.14, eave)], 'plain_hall', 6), move(s * 2.85, 0, z))
        if lv() < 2:
            g.add(_veranda(box_plan(x0 + .1, -2.8, x1 - .1, 3.8), .02, eave, (0, 1, 2, 3), 'plain_hall', 1.4))
    if lv() == 0:                                           # scrolls on top, clock
        for z in (-Ln / 2 - .12, Ln / 2 + .12):
            for s in (-1, 1):
                a = np.radians(np.linspace(-90, 250, 12))
                g.add(tube([(s * (.42 + .30 * math.cos(k) * (1 - i * .03)), eave + r + .5 + .30 * math.sin(k) * (1 - i * .03), z) for i, k in enumerate(a)], .028, 'plain_hall', 4, up=(0, 0, 1)))
            g.add(rod((0, eave + r + .1, z), (0, eave + r + 1.5, z), .03, 'plain_hall', 5))
            c = [(.42 * math.cos(k), eave + r - .75 + .42 * math.sin(k)) for k in np.radians(np.arange(0, 360, 36))]
            f.poly('plain_white', [(*v, z * .98) for v in (c if z > 0 else c[::-1])], n=(0, 0, math.copysign(1, z)))
    g.add(f.geo())
    k = Faces()
    sign(k, 'bellagio_hall', -1.1 + 0, eave + r + .0 - .42, 1.1, eave + r + .02, 0)
    g.add(k.geo(), move(0, 0, -Ln / 2 - .16) @ rot('y', 180))
    return g


mat('metal_zinc', '#b9bfc0', .45, .5), mat('plain_hall', '#3a4144', .5)


# ---- San Giacomo in Bellagio -------------------------------------------------------------------------

@landmark('san_giacomo', Site(579.7, -502.0, math.radians(279)), 17.1, ('f74588e8',), 'bellagio', height=37.5)
def _(p, B=17.1):
    """Bell tower: rough stone shaft with long blind panels, white belfry storey between pilasters, balustrade with
    obelisks, octagonal drum under a green copper dome. Heights measured in the telephoto."""
    s, m, t, g = 3.4, 'stone_campanile', 'ashlar_white', Geo()
    H = lambda py: (980 - py) / 17.05 - B                   # rows of the photo
    q = box_plan(-s, -s, s, s)
    y1, y2, y3 = H(292), H(265), H(181)
    panels = [hole(s + k * 1.35, y1 - 6.4, .8, 5.2, kind='niche', depth=.14) for k in (-1, 0, 1)] + [hole(s + k * 1.35, y1 - 13.6, .8, 5.6, kind='niche', depth=.14) for k in (-1, 0, 1)]
    g.add(house(q, 0, y1, m, {i: panels for i in range(4)}, plinth=1.6, eaves=False))
    if lv() < 2:
        for i in range(4):
            f = Faces()
            for u in (0, 2 * s - .75):
                f.box(m, u, 1.6, 0, u + .75, y1, .10, skip='bd')
            g.add(f.geo(on(q, i)))
    g.add(moulding(q, simple([(.10, -.45), (.22, -.30), (.22, -.10), (.45, 0), (.45, .12), (.10, .22)]), t, y1 + .25)).add(moulding(q, [(.10, .2), (.10, y2 - y1)], t, y1))
    g.add(moulding(q, simple([(.10, 0), (.30, .12), (.30, .30), (.0, .36)]), t, y2 - .2))
    arch = [hole(s, .75, 1.8, 3.3, kind='open', arch=1, depth=.8, band=.26, band_mat=t, out=.07, key=True)]
    g.add(house(q, y2, y3, m, {i: arch for i in range(4)}, eaves=False))
    if lv() < 2:
        for i in range(4):
            f = Faces()
            for u in (0, .95, 2 * s - 1.45, 2 * s - .5):
                f.box(t, u, .15, 0, u + .5, y3 - y2 - .1, .13, skip='bd')
            g.add(f.geo(on(q, i, y2)))
        g.add(bells_(y2 + 1.6, .6, 5.4))
        g.add(Faces().poly('stone_dark', [(s, y2 + .7, -s), (-s, y2 + .7, -s), (-s, y2 + .7, s), (s, y2 + .7, s)], .6, n=(0, 1, 0)).poly('stucco_white', [(s, y3 - .1, -s), (-s, y3 - .1, -s), (-s, y3 - .1, s), (s, y3 - .1, s)], .4, n=(0, -1, 0)).geo())
    g.add(moulding(q, simple([(.13, -.6), (.22, -.45), (.22, -.2), (.55, .05), (.55, .25), (.1, .35)]), t, y3 + .2))
    y4 = y3 + .5
    g.add(Faces().poly('ashlar_como', [(x, y4, z) for x, z in grow(q, .1)], n=(0, 1, 0)).geo())
    g.add(_roof_balustrade(grow(q, .05), y4, (0, 1, 2, 3), 1.05, t))
    if lv() < 2:
        for x, z in q * .93:                                # obelisks on the corners
            g.add(moulding(box_plan(x - .28, z - .28, x + .28, z + .28), [(.0, 0), (0, 1.35), (-.08, 1.4), (-.24, 2.9)], t, y4))
    r = 2.45                                                # drum, dome, lantern
    o = np.array([(r * math.cos(a), r * math.sin(a)) for a in np.radians(22.5 - np.arange(8) * 45. - 90)])
    d0, d1 = y4, H(103)
    side_ = 2 * r * math.sin(math.radians(22.5))
    g.add(house(o, d0, d1, 'ashlar_white', {i: [hole(side_ / 2, 1.0, .75, 1.4, kind='dark', depth=.3, band=.1, band_mat=t)] for i in (0, 2, 4, 6)}, eaves=False))
    g.add(moulding(o, simple([(0, -.35), (.22, -.1), (.22, .05), (0, .1)]), t, d1 + .1))
    a = np.radians(np.linspace(0, 82, 8 if lv() == 0 else 5 if lv() == 1 else 3))
    g.add(lathe([(2.55 * math.cos(k), d1 + .15 + 2.05 * math.sin(k)) for k in a], 'metal_verdigris', (16, 10, 8)[lv()], smooth=60).moved(UP))
    top = d1 + .15 + 2.05
    g.add(turned([(.34, top - .1), (.34, top + .7), (.42, top + .75), (.2, top + 1.2), (.10, top + 1.5), (.03, top + 2.6), (1e-4, top + 2.6)], t, 8))
    return g


def bells_(y, r, across):
    g = Faces().box('timber_beam', -across / 2, y + r * 1.75, -.1, across / 2, y + r * 1.75 + .2, .1, skip='').geo()
    return g.add(turned([(r, y), (r * .93, y + .05), (r * .62, y + r * .7), (r * .5, y + r * 1.3), (r * .3, y + r * 1.65), (1e-4, y + r * 1.72)] if lv() == 0 else [(r, y), (r * .5, y + r * 1.2), (1e-4, y + r * 1.7)], 'plain_bronze', 10))


mat('plain_bronze', '#5b5a40', .5, .6)


@landmark('san_giacomo_church', Site(595.0, -495.5, math.radians(278)), 17.2, ('7a6fd809', '0374b9bc', 'b53ce54e'), 'bellagio', height=17)
def _(p):
    """Romanesque basilica: high nave, two aisles under lean-to roofs, three apses to the east."""
    g, m, d = Geo(), 'stone_campanile', 27.6
    w, a, h, k = 5.0, 5.0, 13.6, 9.2                        # nave, aisle, eaves of both
    nave = box_plan(-w / 2, -d / 2, w / 2, d / 2)
    us = axes(6, d, 3.)
    slit = [hole(u, k + 1.3, .55, 1.6, kind='dark', arch=1, depth=.35) for u in us]
    g.add(house(nave, 0, h, m, {0: [hole(w / 2, .02, 1.9, 3.6, kind='door', arch=1, depth=.4, band=.35, band_mat='ashlar_white'), hole(w / 2, 8.2, 1.7, 1.7, kind='dark', arch=1, depth=.35, band=.2, band_mat='ashlar_white')], 1: slit, 3: slit}, plain=(2,)))
    g.add(gable_wall(nave[0], nave[1], h, w / 2 * .5, m)).add(roof(nave, h, .5, .35, 'shingle_slate', gables=(0, 2)))
    for s in (-1, 1):
        x0, x1 = sorted((s * w / 2, s * (w / 2 + a)))
        q = box_plan(x0, -d / 2, x1, d / 2)
        out, inn = (1, 3) if s < 0 else (3, 1)
        low = 7.0
        g.add(house(q, 0, low, m, {out: [hole(u, 3.2, .6, 1.9, kind='dark', arch=1, depth=.35) for u in us], 0: [hole(a / 2, 3., .7, 1.9, kind='dark', arch=1, depth=.35)]}, skip=(inn,), plain=(2,)))
        f = Faces()
        P = [(s * (w / 2 + a + .35), low, -d / 2 - .2), (s * (w / 2 + a + .35), low, d / 2 + .2), (s * w / 2, k + .15, d / 2 + .2), (s * w / 2, k + .15, -d / 2 - .2)]
        n = unit(np.array([s * (k - low), a, 0]))
        f.poly('shingle_slate', P if np.cross(np.subtract(P[1], P[0]), np.subtract(P[2], P[0])) @ n > 0 else P[::-1], n=n)
        for z, e in ((-d / 2, -1), (d / 2, 1)):
            T = [(s * w / 2, low, z), (s * (w / 2 + a), low, z), (s * w / 2, k, z)]
            f.poly(m, T if np.cross(np.subtract(T[1], T[0]), np.subtract(T[2], T[0]))[2] * e > 0 else T[::-1], n=(0, 0, e))
        g.add(f.geo())
    for x, r, y in ((0, 2.3, 9.), (-w / 2 - a / 2, 1.7, 6.), (w / 2 + a / 2, 1.7, 6.)):
        b = (12, 7, 5)[lv()]
        g.add(lathe([(r, 0), (r, y), (r + .2, y + .1), (r + .2, y + .2), (1e-3, y + r * .55)], m, b * 2, 0 if False else 0, 360).moved(move(x, 0, d / 2) @ UP))
    return g


# ---- the villa over the lake: Villa Carlotta ---------------------------------------------------------

_b, _a = np.array((-1809.1, -333.2)), np.array((-1798.8, -315.8))
CARLOTTA = Site(-1822.0, -314.3, 0)                        # heading is set from the survey below
_front = (np.array((-1798.8, -315.8)), np.array((-1835.1, -295.0)))   # right and left end seen from the lake


def _heading(a, b):
    d = unit(np.subtract(b, a))
    return math.atan2(-d[1], -d[0]) % (2 * math.pi)


CARLOTTA_W = float(np.linalg.norm(_front[1] - _front[0]))


# ---- pictures ----------------------------------------------------------------------------------------

LOOKS = {   # name: (group or names, camera (x, y, z in the world), look, fov, size)
    'bellagio': ('bellagio', (322, 4.5, -430), (500, 13, -430), 46, (1700, 620)),
    'bellagio_tele': ('bellagio', (-1500, 30, -400), (500, 22, -448), 3.35, (1500, 800)),
    'bellagio_near': ('bellagio', (425, 2.5, -470), (490, 11, -440), 60, (1500, 840)),
    'giacomo': (('san_giacomo', 'san_giacomo_church'), (500, 20, -540), (582, 34, -501), 32, (900, 1000))}
BAKED = {}


def ground(y, x0, z0, x1, z1, material='gravel_land'):
    p = part('ground')
    p.add(Faces().poly(material, [(x1, y, z0), (x0, y, z0), (x0, y, z1), (x1, y, z1)], n=(0, 1, 0)).geo())
    return p


mat('gravel_land', '#8f8a7e', .95)
GROUNDS = {'bellagio': [(1.4, 462, -700, 700, -330), (9., 520, -700, 700, -330), (17., 566, -700, 700, -330)]}


def look(name, n=0, samples=40):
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
        items.append((ground(*g), move(-c[0], 0, -c[2])))
    sun = -90 - 6                                           # evening: the sun stands in the west, a little north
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
        ids = [known[i] for i in v.ids]
        items.append(dict(landmark=v.name, part=v.name, x=round(v.site.x, 2), y=round(v.y, 2), z=round(v.site.z, 2), heading=round(v.site.heading, 5),
                          replaces=[dict(id=i, at=at) for i, at, _ in ids], outline=[round(float(c), 1) for q in (v.outline or ()) for c in q]))
    out = dict(frame='x = E - 519700, z = 5092250 - N (EPSG 32632), y above 198.0 m; heading radians, 0 = the front (-Z) looks north, clockwise',
               origin_utm=[519700, 5092250], columns=['kind', 'x', 'y', 'z', 'heading', 'tint', 'seed'], items=items, rows=ROWS)
    (GEO / 'structures-landmarks.json').write_text(json.dumps(out, indent=1))
    print(f'{len(items)} landmarks, {len(ROWS)} rows placed')


if __name__ == '__main__':
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    if args[:1] == ['look']:
        for a in args[1:] or LOOKS:
            name, _, n = a.partition(':')
            look(name, int(n or 0))
    elif args[:1] == ['place']:
        place_all()
    else:
        parts = [v.build() for v in LAND.values()]
        for p in parts:
            print(f'{p.name:26} {p.tris():6} {p.levels[1].tris():6} {p.levels[2].tris():5}')
        export('como_villas', parts, max_kb=900)
        place_all()

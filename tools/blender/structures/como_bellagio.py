"""Bellagio: the waterfront, the ferry hall, San Giacomo, the Grand Hotel Villa Serbelloni. Part of como_villas.py."""
from como_land import *  # noqa: F401,F403

for _name, _colour, *_r in (
        ('stucco_florence', '#e4dccb'), ('stucco_pink', '#d9aba3'), ('stucco_blush', '#e8d8cf'), ('stucco_dulac', '#e6cb8c'), ('stucco_straw', '#ead7a2'), ('stucco_corn', '#dfb96c'),
        ('stucco_sand', '#cfae84'), ('stucco_suisse', '#e2dbcd'), ('stucco_wine', '#b5686a'), ('stucco_salmon', '#d6a58b'), ('stucco_dove', '#c5c7c6'), ('steel_green', '#1e3f34', .5),
        ('plain_awning_green', '#2c5a47', .8), ('stone_campanile', '#b3aca1', .92), ('metal_zinc', '#b9bfc0', .45, .5), ('plain_hall', '#3a4144', .5), ('stucco_serbelloni', '#e2bd70', .9),
        ('stucco_serbelloni_trim', '#dedacd', .9), ('stucco_frieze', '#b8784c', .9)):
    mat(_name, _colour, *_r)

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
    g.add(veranda(a, v0, v1, (0, 1, 3), 'plain_white'))
    g.add(Faces().poly('plain_white', [(x, v1, z) for x, z in grow(a, .3)], n=(0, 1, 0)).geo())
    if lv() < 2:
        g.add(Faces().box('plain_hedge', .3, v1, -.5, w - .3, v1 + .45, .1, skip='').geo(on(a, 0)))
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
    g.add(roof_balustrade(e, h, (0, 1, 3)))
    if lv() < 2:
        for i, key in ((0, 1), (3, 1), (1, 0)):
            L, k = math.dist(q[i], q[(i + 1) % 4]), Faces()
            k.box('stucco_salmon', L / 2 - 4.2, h, -.25, L / 2 + 4.2, h + 1.5, .12, skip='d')
            slab_face(k, 'stucco_salmon', [(L / 2 - 1.7, h + 1.5), (L / 2 + 1.7, h + 1.5), (L / 2 + 1.0, h + 2.5), (L / 2, h + 2.8), (L / 2 - 1.0, h + 2.5)], -.2, .10)
            sign(k, 'metropole', L / 2 - 3.9, h + .4, L / 2 + 3.9, h + 1.2, .14)
            g.add(k.geo(on(q, i)))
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
            g.add(veranda(box_plan(x0 + .1, -2.8, x1 - .1, 3.8), .02, eave, (0, 1, 2, 3), 'plain_hall', 1.4))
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
    sign(k, 'bellagio_hall', -1.1, eave + r - .42, 1.1, eave + r + .02, 0)
    g.add(k.geo(), move(0, 0, -Ln / 2 - .16) @ rot('y', 180))
    return g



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
        g.add(bells(y2 + 1.6, .6, 5.4))
        g.add(Faces().poly('stone_dark', [(s, y2 + .7, -s), (-s, y2 + .7, -s), (-s, y2 + .7, s), (s, y2 + .7, s)], .6, n=(0, 1, 0)).poly('stucco_white', [(s, y3 - .1, -s), (-s, y3 - .1, -s), (-s, y3 - .1, s), (s, y3 - .1, s)], .4, n=(0, -1, 0)).geo())
    g.add(moulding(q, simple([(.13, -.6), (.22, -.45), (.22, -.2), (.55, .05), (.55, .25), (.1, .35)]), t, y3 + .2))
    y4 = y3 + .5
    g.add(Faces().poly('ashlar_como', [(x, y4, z) for x, z in grow(q, .1)], n=(0, 1, 0)).geo())
    g.add(roof_balustrade(grow(q, .05), y4, (0, 1, 2, 3), 1.05, t))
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


@landmark('san_giacomo_church', Site(595.0, -495.5, math.radians(278)), 17.2, ('7a6fd809', '0374b9bc', 'b53ce54e'), 'bellagio', height=17)
def _(p):
    """Romanesque basilica: high nave, two aisles under lean-to roofs, three apses to the east."""
    w = 5.
    front = [hole(w / 2, .02, 1.9, 3.6, kind='door', arch=1, depth=.4, band=.35, band_mat='ashlar_white'), hole(w / 2, 8.4, 1.7, 1.7, kind='dark', arch=1, depth=.35, band=.2, band_mat='ashlar_white')]
    return basilica((5., w, 5.), 27.6, 13.6, 7.0, 9.2, 'stone_campanile', (front, lambda a: [hole(a / 2, 3., .7, 1.9, kind='dark', arch=1, depth=.35)]), 6)


# ---- Grand Hotel Villa Serbelloni --------------------------------------------------------------------
# Seen from the lake (photo 20_MT_Plinio): north wing (survey volume 8), the old villa with the name (24, 44), south wing (2).

TRIM = dict(band=.17, band_mat='stucco_serbelloni_trim')


def _storeys(B, us, *levels):
    """Rows of a wing: (H of the sill, H of the top, arched?) below the eaves."""
    return [o for a, b, arch in levels for o in row(B, a, b, us, 1.1 if arch else 1.05, arch=arch, panes=(2, 3), **TRIM) if o.v > .2]


def _body(q, h, sides, bands, **kw):
    g = house(q, 0, h, 'stucco_serbelloni', sides, plinth=.7, cornice=CORNICE, cornice_mat='stucco_serbelloni_trim', bands=bands, band_mat='stucco_serbelloni_trim', quoins=.6, quoin_mat='stucco_serbelloni_trim', **kw)
    return g.add(roof(q, h, .42, .7, 'tile_clay'))


_s, _w = lot((519.4, -644.9), (517.2, -627.6), 25.4)
_hotel = _s.heading


@landmark('serbelloni_north', _s, 5.5, ('2d78027f',), 'serbelloni', height=24)
def _(p, w=_w, d=25.4, B=5.5, h=17.9):
    H = B + h
    levels = ((H - 4.2, H - 1.9, 0), (H - 9.4, H - 6.3, 1), (H - 13.8, H - 11.7, 0), (H - 17.4, H - 15.6, 0))
    q, side = box_plan(-w / 2, -d / 2, w / 2, d / 2), _storeys(B, axes(6, d, 2.4), *levels)
    g = _body(q, h, {0: _storeys(B, axes(4, w, 2.2), *levels), 1: side, 3: side}, (h - 5.4, h - 10.4), plain=(2,))
    g.add(long_balcony(q, 0, w / 2 - 3.4, w / 2 + 1.0, h - 9.4, 1., 'stone'))
    n = 27.                                                 # the long wing to the south stands further back
    k, us = box_plan(-w / 2 - n + .5, -d / 2 + 8.6, -w / 2 + .5, d / 2 - 1.2), axes(7, n, 2.3)
    g.add(_body(k, h, {0: _storeys(B, us, *levels[:3])}, (h - 5.4, h - 10.4), plain=(1, 2), skip=(3,)))
    g.add(long_balcony(k, 0, us[3] - 2, us[3] + 2, h - 9.4, 1., 'stone'))
    if lv() < 2:                                            # band of roof windows
        f = Faces().box('stucco_serbelloni', 2.2, h + .35, -2.6, n - 2.2, h + 1.6, -1.6, skip='b')
        for u in np.arange(3.2, n - 3, 2.6):
            f.rect('glass_window', u, h + .5, u + 1.7, h + 1.4, -1.58, own=True)
        f.poly('tile_clay', [(1.9, h + 1.6, -1.35), (n - 1.9, h + 1.6, -1.35), (n - 1.9, h + 2.5, -4.), (1.9, h + 2.5, -4.)])
        g.add(f.geo(on(k, 0)))
    return chimneys(g, ((2, 4), (-14, 5), (-22, 4)), h + 2.6)


_s, _w = lot((506.4, -602.2), (503.1, -575.2), 20.7)


@landmark('serbelloni_villa', _s, 7.3, ('c24715a0', 'b2697785', '2d5b6861', 'be75ea5e', '42661492', '804a01b5', 'c75ef56a'), 'serbelloni', height=24.5,
          decals={'serbelloni': dict(text='GRAND HOTEL  VILLA  SERBELLONI', colour='#8a6a2c', back='#dedacd', font='serif')})
def _(p, w=_w, d=20.7, B=7.3, h=13.7):
    """The old villa: high piano nobile with arched windows and a group of five in the middle, painted frieze, the name on
    the attic, a gable with the clock, winter gardens in front of the ground floor."""
    q, trim = box_plan(-w / 2, -d / 2, w / 2, d / 2), 'stucco_serbelloni_trim'
    T = dict(arch=1, panes=(2, 4), depth=.3, **TRIM)
    k, m, vs = w / 26.9, w / 2, axes(5, d, 2.6)
    fr = [*row(B, 14.4, 17.9, [o * k for o in (2.0, 5.6, 17.2, 20.9, 24.6)], 1.15, **T), *row(B, 14.4, 18.0, [m + e for e in (-2.4, -1.2, 0, 1.2, 2.4)], .85, **{**T, 'band': .1})]
    side = row(B, 14.4, 17.9, vs, 1.15, **T)
    g = house(q, 0, h, 'stucco_serbelloni', {0: fr, 1: side, 3: side}, plinth=.6, bands=(6.3,), band_mat=trim, quoins=.6, quoin_mat=trim, plain=(2,))
    g.add(moulding(q, [(.03, 0), (.03, .95)], 'stucco_frieze', h - 1.55)).add(moulding(q, simple([(.04, -.5), (.3, -.35), (.3, -.2), (.75, .0), (.75, .15), (.1, .3)]), trim, h))
    g.add(long_balcony(q, 0, m - 3.6, m + 3.6, 14.3 - B, 1.1, 'stone'))
    g.add(moulding(grow(q, .05), [(0, 0), (0, 1.25), (.08, 1.3), (.08, 1.45), (-.35, 1.45)], trim, h + .25))
    f, c, v = Faces(), m - .4, h + 1.6                      # the name, the gable with the clock
    sign(f, 'serbelloni', 2., h + .5, w - 2., h + 1.35, .08)
    slab_face(f, trim, [(c - 2.6, v), (c + 2.6, v), (c + 1.5, v + 1.1), (c - 1.5, v + 1.1)], -.5, .12)
    slab_face(f, 'stucco_corn', [(c - 1.35, v + 1.1), (c + 1.35, v + 1.1), *((c + 1.35 * math.cos(t), v + 2.6 + 1.35 * math.sin(t)) for t in np.radians(np.linspace(0, 180, (11, 7, 4)[lv()])))], -.5, .10)
    clock(f, c, v + 2.6, .85, .14)
    g.add(f.geo(on(q, 0))).add(roof(box_plan(-w / 2 + .5, -d / 2 + .5, w / 2 - .5, d / 2 - .5), h + 1.0, .30, 0., 'tile_clay', edge=.02))
    t = box_plan(-w * .30, -d * .18, w * .16, d * .20)       # viewing platform behind the clock
    g.add(moulding(t, [(0, 0), (0, 2.2), (.3, 2.3), (.3, 2.5)], trim, h + 2.4)).add(Faces().poly('gravel_roof', [(x, h + 4.9, z) for x, z in grow(t, .3)], n=(0, 1, 0)).geo())
    g.add(roof_balustrade(grow(t, .2), h + 4.9, (0, 1, 2, 3), 1.1, trim))
    a = box_plan(-w / 2 - 1.5, -d / 2 - 5., w / 2 + 6.5, -d / 2)                # winter garden
    g.add(house(a, -1.2, .5, 'stone_wall', skip=(2,), eaves=False)).add(veranda(a, .5, 4.9, (0, 1, 3), 'plain_white', 2.1))
    return g.add(Faces().poly('shingle_veranda', [(x, 4.9 if z < -d / 2 - 1 else 6.0, z) for x, z in grow(a, [.5, .5, 0, .5])]).geo())


@landmark('serbelloni_south', Site(521.5, -560.5, _hotel), 6.0, ('2c8b9cfb', 'ef398df3'), 'serbelloni', height=27)
def _(p, B=6.0, h=20.2):
    """South wing: a long body from the villa to the end pavilion, one storey higher, and the part behind the villa."""
    H = B + h
    levels = ((H - 3.6, H - 1.6, 0), (H - 7.6, H - 5.2, 0), (H - 12.4, H - 9.3, 1), (H - 16.8, H - 14.6, 0))
    rows_ = lambda n, L, e: _storeys(B, axes(n, L, e), *levels)
    body, head, back = box_plan(-20., -6.5, 13., 6.5), box_plan(-28.6, -13.5, -14.6, 8.5), box_plan(12.5, -2.5, 40., 11.5)
    bands = (h - 8.4, h - 13.4)
    g = _body(body, h, {0: rows_(8, 33., 2.4), 1: rows_(3, 13., 2.4)}, bands, plain=(2, 3))
    g.add(_body(head, h, {0: rows_(4, 14., 2.), 1: rows_(5, 22., 2.6), 3: rows_(2, 7., 2.) }, bands, plain=(2,)))
    g.add(_body(back, h, {0: _storeys(B, axes(6, 27.5, 2.6), *levels[:2])}, bands[:1], plain=(1, 2, 3)))
    g.add(long_balcony(head, 0, 4.6, 9.4, h - 12.4, 1.0, 'stone')).add(long_balcony(body, 0, 12.5, 17.5, h - 12.4, 1.0, 'stone'))
    return chimneys(g, ((6, 2), (-8, 2), (-21, 0), (26, 6)), h + 3.0)


LOOKS.update({
    'bellagio': ('bellagio', (322, 4.5, -430), (500, 13, -430), 46, (1700, 620)),
    'bellagio_tele': ('bellagio', (-1500, 30, -400), (500, 22, -448), 3.35, (1500, 800)),
    'bellagio_near': ('bellagio', (425, 2.5, -470), (490, 11, -440), 60, (1500, 840)),
    'giacomo': (('san_giacomo', 'san_giacomo_church'), (500, 20, -540), (582, 34, -501), 32, (900, 1000)),
    'serbelloni': ('serbelloni', (300, 6., -590), (512, 17, -583), 32, (1700, 640))})
GROUNDS.update(bellagio=[(1.4, 462, -700, 700, -330), (9., 520, -700, 700, -330), (17., 566, -700, 700, -330)], serbelloni=[(5.5, 470, -700, 640, -500)])

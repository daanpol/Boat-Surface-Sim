"""Varenna: San Giorgio with its tower, the keep of Vezio, Villa Cipressi, Hotel Royal Victoria, the coral house in the lake.
Part of como_villas.py. Photos in refs/structures/varenna (San_Giorgio_bell_tower, Chiesa_di_San_Giorgio, Varenna_2019)."""
from como_land import *  # noqa: F401,F403

for _name, _colour, *_r in (('stone_varenna', '#8a857b', .92), ('tile_spire', '#8b5347', .8), ('stucco_varenna', '#dfb974', .9), ('stucco_victoria', '#e2bf74', .9), ('stucco_coral', '#c6776b', .9),
                            ('stone_vezio', '#a19883', .92), ('stucco_fresco', '#a58a72', .9)):
    mat(_name, _colour, *_r)

SAN_GIORGIO, _w = lot((2285.8, -2965.7), (2291.9, -2946.5), 23.4)


@landmark('san_giorgio_church', SAN_GIORGIO, 21.75, ('4c4cd099', '6375a7d2', '5c5f9e45'), 'varenna', height=16)
def _(p):
    """Church of San Giorgio: grey stone front with a stepped gable, round window, white portal, painted Saint Christopher."""
    a0, w, a1, m, d = 5.6, 8.7, 5.8, 'stone_varenna', 23.4
    front = [hole(w / 2 + .3, .02, 1.9, 3.6, kind='door', depth=.45, band=.42, band_mat='ashlar_white', out=.12, hood='cornice')]
    aisle = lambda a: [hole(a / 2, .02, 1.2, 2.3, kind='door', depth=.4, band=.2, band_mat='ashlar_white'), hole(a / 2, 4., 1.1, 1.7, kind='dark', arch=1, depth=.35, band=.18, band_mat='ashlar_white')]
    g, f, c = basilica((a0, w, a1), d, 12.3, 7.2, 9.7, m, (front, aisle), 5, 'tile_old', gable=.48), Faces(), a0 + w / 2
    disc(f, c, 7.6, 1.45, .05, 'ashlar_white', inner=.95), disc(f, c, 7.6, .95, .03, 'plain_dark')
    if lv() < 2:
        f.rect('stucco_fresco', c + 1.9, .6, c + 3.7, 4.4, .02)
        for u in (a0, a0 + w - .5):
            f.box(m, u, 0, 0, u + .5, 11.8, .16, skip='bd')
        f.box('ashlar_white', c - .35, 10.6, 0, c + .35, 10.8, .04, skip='b').box('ashlar_white', c - .1, 10.35, 0, c + .1, 11.05, .04, skip='b')
    half = (a0 + w + a1) / 2
    g.add(f.geo(wall_frame((half, -d / 2), (-half, -d / 2)))).add(cross(12.3 + w / 2 * .48 + .1, 1.3), move(half - c, 0, -d / 2))
    return g.add(steps(16., 6, .16, .34, 'ashlar_como', -.8), move(0, -.96, -d / 2 - .02))


@landmark('san_giorgio', Site(2289.95, -2944.0, SAN_GIORGIO.heading), 21.67, ('7854ea1a',), 'varenna', height=43.5)
def _(p):
    """The bell tower of Varenna: rough grey stone, clock, belfry with balusters, wide cornice, four pinnacles, brick red spire."""
    s, m, t, g = 2.68, 'stone_varenna', 'ashlar_como', Geo()
    q = box_plan(-s, -s, s, s)
    slit = [hole(s, 13.6, .32, 1.5, kind='dark', depth=.45), hole(s, 6.4, .3, 1.1, kind='dark', depth=.45)]
    g.add(moulding(q, [(.32, 0), (.22, 2.2), (.0, 2.5)], m)).add(house(q, 0, 24.6, m, {i: slit for i in range(4)}, eaves=False, quoins=.75, quoin_mat=t))
    for i in range(4):
        f = Faces()
        clock(f, s, 21.3, 1.05)
        if lv() < 2:                                        # the older dial below it is only a pale disc now
            disc(f, s, 17.6, 1.0, .03, 'stucco_grey', c=.85)
        g.add(f.geo(on(q, i)))
    g.add(moulding(q, simple([(0, -.35), (.12, -.25), (.12, -.05), (.34, .10), (.34, .26), (0, .34)]), t, 24.6))
    g.add(through(q, 24.6, 31.3, m, [hole(s, 1.35, 1.75, 3.7, kind='open', arch=1, depth=.7, band=.24, band_mat=t, out=.06, key=True)], .55))
    if lv() < 2:
        n = 6 if lv() == 0 else 3
        for i in range(4):
            f = Faces()
            for u in (0, 2 * s - .7):
                f.box(t, u, .3, 0, u + .7, 6.2, .10, skip='bd')
            for k in range(n):                              # balusters in the opening
                u = s - .75 + 1.5 * k / (n - 1)
                f.box(t, u - .07, .55, -.3, u + .07, 1.25, -.16, skip='td')
            f.box(t, s - 1.05, .42, 0, s + 1.05, .55, .1, skip='b').box(t, s - .9, 1.22, -.36, s + .9, 1.36, -.1, skip='')
            g.add(f.geo(on(q, i, 24.6)))
    g.add(moulding(q, simple([(0, -.55), (.16, -.42), (.16, -.2), (.5, .05), (.75, .15), (.75, .38), (.0, .5)]), t, 31.4))
    y = 31.85
    g.add(Faces().poly('ashlar_como', [(a, y, b) for a, b in grow(q, .1)], n=(0, 1, 0)).geo())
    if lv() < 2:
        for x, z in q * .98:
            g.add(moulding(box_plan(x - .32, z - .32, x + .32, z + .32), [(0, 0), (0, 1.0), (.08, 1.05), (.08, 1.15), (-.05, 1.2), (-.29, 2.9)], t, y))
        g.add(moulding(q * .8, [(0, 0), (0, .9), (-.2, 1.0)], m, y))
    o = np.array([(2.05 * math.cos(a), 2.05 * math.sin(a)) for a in np.radians(22.5 - np.arange(8) * 45. - 90)])
    f, top = Faces(), y + 10.2
    for a, b in zip(o, np.roll(o, -1, 0)):
        f.poly('tile_spire', [(a[0], y + .8, a[1]), (b[0], y + .8, b[1]), (0, top, 0)], uv=[(0, 0), (1.5, 0), (.75, 9.6)])
    return g.add(f.geo()).add(ball_on(.16, 'plain_iron', 6), move(0, top - .25, 0)).add(cross(top, 1.2))


@landmark('vezio', Site(2495.0, -3024.0, math.radians(279)), 182.7, ('d49ff97b',), 'vezio', height=19)
def _(p):
    """Keep of the castle of Vezio: square tower with merlons, a ruined wall around it."""
    s, h, m, g = 2.85, 16.7, 'stone_vezio', Geo()
    q = box_plan(-s, -s, s, s)
    slit = lambda v: [hole(s, v, .3, 1.0, kind='dark', depth=.5)]
    g.add(house(q, -2, h, m, {0: slit(15.6), 1: slit(13.4), 3: slit(14.4)}, eaves=False, quoins=.7, quoin_mat='ashlar_como'))
    g.add(Faces().poly('stone_dark', [(x, h - .3, z) for x, z in q], n=(0, 1, 0)).geo())
    for i in range(4):
        f, L = Faces(), 2 * s
        for u in (0, L / 2 - .55, L - 1.1):
            f.box(m, u, h - .02, -.5, u + 1.1, h + 1.35, 0, skip='d')
        if lv() < 2:
            f.box('ashlar_como', 0, h - .25, 0, L, h - .05, .10, skip='b')
        g.add(f.geo(on(q, i)))
    ruin, r = [(9, -8), (-7, -9), (-10, 5), (-4, 9), (8, 8)], np.random.default_rng(3)
    for a, b in zip(ruin, ruin[1:] + ruin[:1]):
        n = max(1, int(math.dist(a, b) / 3.2)) if lv() == 0 else 1
        for k in range(n):
            c, d = (np.add(a, np.subtract(b, a) * t) for t in (k / n, (k + 1) / n))
            y = 3. + 2.2 * r.random()
            g.add(moulding([c, d], [(.35, -3), (.35, y), (-.35, y), (-.35, -3)], m, closed=False))
    return g.add(rod((1.5, h, 1.5), (1.5, h + 4.2, 1.5), .03, 'plain_wood_white', 5, caps=False)) if lv() < 2 else g


_s, _w = lot((2331.6, -2871.9), (2349.8, -2861.3), 15.)


@landmark('villa_cipressi', _s, 21.1, ('3f7af670',), 'varenna', height=13)
def _(p, w=_w, d=15., B=21.1, h=10.8):
    """Yellow cube over the gardens: two high storeys with white bands, small attic, grey roof behind a parapet."""
    q = box_plan(-w / 2, -d / 2, w / 2, d / 2)
    T = dict(shut_mat='siding_umber', band=.17, panes=(2, 4), hood='cornice')
    rows_ = lambda us, s: [*row(B, B + .5, B + 3.4, us, 1.15, s, shut='open' if s % 2 else 'closed', **T), *row(B, B + 5.0, B + 7.6, us, 1.15, s + 1, shut='open' if s % 2 else 'closed', **T),
                           *row(B, B + 8.9, B + 9.8, us, 1.0, panes=(2, 1), band=.1, sill=False)]
    g = house(q, 0, h, 'stucco_varenna', {0: rows_(axes(6, w, 2.1), 3), 1: rows_(axes(3, d, 2.6), 4), 3: rows_(axes(3, d, 2.6), 5)}, plinth=.5, cornice=CORNICE, bands=(4.3, 8.4), quoins=.55, plain=(2,))
    g.add(moulding(grow(q, .05), [(0, 0), (0, .8), (.06, .82), (.06, .95), (-.3, .95)], 'stucco_varenna', h))
    g.add(roof(box_plan(-w / 2 + .5, -d / 2 + .5, w / 2 - .5, d / 2 - .5), h + .3, .26, 0., 'shingle_slate', edge=.02))
    return chimneys(g, ((4, 2), (-5, -1)), h + 2.2)


_s, _w = lot((2237.2, -2914.1), (2267.3, -2904.0), 25.)


@landmark('royal_victoria', _s, 10.55, ('52a1656d', '41947361', '47a3a88c', 'efaebe87', '8f304faa'), 'varenna', height=22,
          decals={'royal_victoria': dict(text='HOTEL ROYAL VICTORIA', colour='#5b4630', back='#e2bf74', font='serif')})
def _(p, w=_w, d=25., B=10.55, h=18.):
    """Hotel Royal Victoria: long yellow front, a row of arches over the terrace, dormers in the roof, glass veranda below."""
    q, us, vs = box_plan(-w / 2, -d / 2, w / 2, d / 2), axes(10, w, 1.8), axes(7, d, 2.4)
    T = dict(shut='open', shut_mat='siding_umber', band=.14, panes=(2, 4))
    rows_ = lambda us, s: [o for i, (a, b) in enumerate(((24.6, 26.7), (21.0, 23.4), (17.6, 19.9))) for o in row(B, a, b, us, 1.05, s + i, **T)]
    fr = rows_(us, 3) + row(B, 13.0, 16.2, us, 1.5, arch=1, band=.16, panes=(2, 3))
    side = lambda s: rows_(vs, s) + row(B, 13.2, 15.8, vs, 1., s + 4, **T)
    g = house(q, 0, h, 'stucco_victoria', {0: fr, 1: side(6), 3: side(9)}, plinth=.6, cornice=CORNICE, bands=(6.4, 13.4), plain=(2,))
    for i, k in ((1, 2), (4, 5), (7, 8)):
        g.add(long_balcony(q, 0, us[i] - 1, us[k] + 1, 21.0 - B, .8))
    g.add(roof(q, h, .42, .55, 'tile_old'))
    if lv() < 2:                                            # dormers
        for u in us[1:-1:2]:
            x = w / 2 - u
            b = box_plan(x - .75, -d / 2 + .5, x + .75, -d / 2 + 4)
            g.add(house(b, h + .1, h + 1.75, 'stucco_victoria', {0: [hole(.75, .35, .9, 1.1, panes=(2, 2), band=.1)]}, plain=(1, 2, 3), eaves=False)).add(roof(b, h + 1.75, .45, .2, 'tile_old', edge=.05))
    f = Faces()
    sign(f, 'royal_victoria', w / 2 - 4.5, 13.0, w / 2 + 4.5, 13.7, .10)
    g.add(f.geo(on(q, 0)))
    t = box_plan(-w / 2, -d / 2 - 7.6, w / 2, -d / 2)        # terrace house with the glass veranda, one floor lower
    g.add(house(t, 5.6 - B, 1.6, 'stucco_victoria', {0: storey(axes(8, w, 2.), 1.0, 1.3, 2.4, 4, **{**T, 'panes': (2, 3)})}, skip=(2,), plinth=.6, plain=(1, 3), eaves=False))
    g.add(veranda(t, 1.6, 4.9, (0, 1, 3), 'plain_white', 1.9))
    return g.add(Faces().poly('shingle_veranda', [(x, 5.0 if z < -d / 2 - 1 else 5.7, z) for x, z in grow(t, [.4, .3, 0, .3])]).geo())


_s, _w = lot((2148.6, -2912.2), (2160.2, -2893.2), 15.)


@landmark('varenna_coral', _s, 0., ('7cb6ac68',), 'varenna', height=24)
def _(p, w=_w, d=15., B=0., h=21.4):
    """The big coral house that stands in the lake: five rows of windows on a stone foot."""
    q, us, vs = box_plan(-w / 2, -d / 2, w / 2, d / 2), axes(8, w, 1.5), axes(5, d, 2.)
    T = dict(shut_mat='siding_umber', band=.10, panes=(2, 3))
    rows_ = lambda us, s: [o for i, (a, b) in enumerate(((18.6, 20.0), (15.4, 17.4), (12.2, 14.3), (9.0, 11.1), (5.9, 7.9))) for o in row(B, a, b, us, 1., s + i, shut='open' if i % 2 == s % 2 else 'closed', **T)]
    g = house(q, 0, h, 'stucco_coral', {0: rows_(us, 2), 1: rows_(vs, 3), 3: rows_(vs, 4)}, bands=(4.9, 11.6), cornice=CORNICE_SMALL, plain=(2,))
    g.add(long_balcony(q, 0, us[3] - .9, us[4] + .9, 12.2, .8))
    base = moulding(grow(q, .25), [(.3, -2.4), (.12, .1), (.08, .5), (0, 4.0), (-.25, 4.2)], 'stone_wall')
    return chimneys(g.add(weather(base, waterline)).add(roof(q, h, .34, .7, 'tile_old')), ((5, 2), (-4, 3)), h + 1.6)


LOOKS.update({
    'giorgio': (('san_giorgio', 'san_giorgio_church'), (2258, 23.4, -2937), (2289, 38, -2953), 66, (900, 1050)),
    'varenna': ('varenna', (2030, 3., -2880), (2260, 24, -2915), 40, (1500, 760)),
    'vezio': ('vezio', (2468, 184, -3050), (2495, 190, -3024), 50, (800, 800))})
GROUNDS.update(varenna=[(9., 2175, -3060, 2420, -2880), (20., 2262, -3060, 2500, -2866)], vezio=[(182., 2400, -3100, 2600, -2950)])

"""The west shore: Villa Carlotta with its stairs, Villa del Balbianello. Part of como_villas.py.
Photos: como-shore/Griante_Villa_Carlotta (frontal), balbianello/Villa_Balbianello_3724 and 3729."""
from como_land import *  # noqa: F401,F403
from como_land import toward

for _name, _colour, *_r in (('stucco_carlotta', '#e6ddd5', .9), ('ashlar_carlotta', '#dcdad0', .85), ('siding_carlotta', '#2a3338', .6), ('stucco_balbianello', '#e6d29c', .9), ('stucco_tower', '#e2dac3', .9),
                            ('plain_chimney_red', '#a5493c', .8), ('stucco_spire', '#c9bda0', .9)):
    mat(_name, _colour, *_r)

# ---- Villa Carlotta (frontal photo: 30.4 pixels per metre, height zero at the threshold) -------------

CARLOTTA, _w = lot((-1835.1, -295.0), (-1798.8, -315.8), 20.7)
THRESHOLD = 19.8                                           # metres above the lake
_H = lambda py: (1470 - py) / 30.4                         # row of the photo -> height


@landmark('carlotta', CARLOTTA, THRESHOLD, ('2399a7d6',), 'carlotta', height=21.5)
def _(p, w=_w, d=20.7):
    """White villa with dark shutters: eleven axes, rusticated strips, a two storey serliana in the middle under a clock gable."""
    q, h, foot, trim = box_plan(-w / 2, -d / 2, w / 2, d / 2), _H(1030), -2.2, 'ashlar_carlotta'
    U = lambda px: (px - 165) / 30.4 * w / 42.3
    T = dict(shut_mat='siding_carlotta', band=.13, band_mat=trim, panes=(2, 4))
    m, fr = U(802), []
    for v0, v1, closed in ((1455, 1383, (340, 432, 530, 962, 1078)), (1285, 1212, (432, 640, 962, 1078, 1180, 1275, 1380)), (1166, 1088, (432, 962, 1078))):
        fr += [hole(U(px), _H(v0) - foot, 1.15, _H(v1) - _H(v0), shut='closed' if px in closed else 'open', **T) for px in (238, 340, 432, 530, 640, 962, 1078, 1180, 1275, 1380)]
    door, upper = .02 - foot, _H(1160) - foot
    fr += [hole(m, _H(1285) - foot, 1.7, _H(1212) - _H(1285), shut='closed', **T), hole(m, door, 2.2, 5.2, kind='dark', arch=1, depth=.9, band=.3, band_mat=trim, out=.1),
           hole(m, upper, 2.2, 4.0, arch=1, depth=.6, band=.3, band_mat=trim, out=.1, panes=(2, 4), sill=False)]
    fr += [hole(m + a * 1.95, v, .8, e, depth=.6, panes=(1, 3), sill=False) for a in (-1, 1) for v, e in ((door, 3.6), (upper, 2.4))]
    side = [o for v0, v1, s in ((1455, 1383, 1), (1285, 1212, 2), (1166, 1088, 3)) for o in storey(axes(5, d, 2.4), _H(v0) - foot, 1.15, _H(v1) - _H(v0), s, shut='open', **T)]
    g = house(q, foot, h, 'stucco_carlotta', {0: fr, 1: side, 3: side}, bands=(_H(1300) - foot, _H(1200) - foot), band=[(0, -.06), (.04, -.06), (.04, .06), (0, .06)], band_mat=trim, cornice=CORNICE_SMALL, cornice_mat=trim, plain=(2,))
    f = Faces()
    if lv() < 2:
        n, tall = (22, 1)[lv()], h - foot - .3              # rusticated strips
        for a, b in ((165, 200), (563, 595), (692, 728), (880, 915), (1012, 1048), (1410, 1450)):
            for i in range(n):
                f.box(trim, U(a), foot + tall * (i + .03) / n, 0, U(b), foot + tall * (i + .97) / n, .09, skip='b')
        for v, e in ((0., 3.65), (_H(1160), 2.6)):           # columns and lintel of the serliana
            for a in (-1, 1):
                for b in (1.38, 2.50):
                    g.add(turned([(.19, 0), (.19, .15), (.15, .2), (.13, e - .25), (.2, e - .1), (.2, e)], 'ashlar_como', 8), on(q, 0) @ move(m + a * b, v, .16))
            f.box('ashlar_como', m - 2.75, v + e, 0, m + 2.75, v + e + .25, .30, skip='b')
    balcony(f, m - 2.8, m + 2.8, _H(1160), 1.2, 'stone', 'ashlar_como')
    g.add(moulding(grow(q, [.62, .55, .55, .55]), [(0, 0), (0, .10), (-.62, .42)], 'tile_old', h))               # the tiled eaves in front of the parapet
    top, r, spring = _H(985), U(880) - m, _H(912)
    for a, b in ((0, U(590)), (U(1015), w)):
        slab_face(f, trim, [(a, h), (b, h), (b, top), (a, top)], -.4, .02)
    slab_face(f, trim, [(m - r, h), (m + r, h), *((m + r * math.cos(t), spring + (_H(865) - spring) * math.sin(t)) for t in np.radians(np.linspace(0, 180, (13, 7, 4)[lv()])))], -.4, .06)
    for s, x1 in ((-1, U(590)), (1, U(1015))):              # concave shoulders of the gable
        c = [(x1 + (m + s * r - x1) * t, top + (spring - top) * t ** 2.4) for t in np.linspace(0, 1, (8, 4, 2)[lv()])]
        for a, b in zip(c, c[1:]):
            a, b = (a, b) if a[0] < b[0] else (b, a)
            slab_face(f, trim, [(a[0], h), (b[0], h), b, a], -.4, .02)
    clock(f, m, _H(943), 1.25, .08)
    g.add(f.geo(on(q, 0)))
    for i in (1, 2, 3):
        L, f = math.dist(q[i], q[(i + 1) % 4]), Faces()
        slab_face(f, trim, [(0, h), (L, h), (L, top), (0, top)], -.4, .02)
        g.add(f.geo(on(q, i)))
    g.add(roof(box_plan(-w / 2 + .5, -d / 2 + .5, w / 2 - .5, d / 2 - .5), h + .3, .24, 0., 'tile_old', edge=.02))
    if lv() < 2:                                            # finials on the parapet, weather vane over the clock
        for px, v in ((195, top), (590, top), (712, spring), (892, spring), (1028, top), (1425, top)):
            g.add(turned([(.28, 0), (.28, .25), (.14, .4), (.30, .85), (.16, 1.1), (.10, 1.5), (.02, 2.)], 'ashlar_como', 8), move(w / 2 - U(px), v, -d / 2 + .2))
        g.add(turned([(.35, 0), (.12, .65), (.35, 1.1), (.02, 1.65)], 'plain_iron', 6), move(w / 2 - m, _H(865), -d / 2 + .2)).add(cross(_H(815), 1.4), move(w / 2 - m, 0, -d / 2 + .2))
    for a, b in ((155, 585), (1015, 1460)):                 # terraces left and right of the stairs
        t = box_plan(w / 2 - U(a), -d / 2 - 2.6, w / 2 - U(b), -d / 2)
        g.add(house(t, foot - 2, -.05, 'stone_wall', skip=(2,), eaves=False)).add(Faces().poly('ashlar_como', [(x, -.04, z) for x, z in grow(t, [.1, .1, 0, .1])], n=(0, 1, 0)).geo())
        g.add(roof_balustrade(t, -.04, (0, 1, 3), .95, 'ashlar_pale'))
    return g


def flight(x0, y0, x1, y1, z0, z1, material='ashlar_como', rail='ashlar_pale'):
    """Stairs that run along x between two heights, z0 to z1 in front of the origin, with a balustrade on both sides."""
    n, f, g = max(2, int(abs(y1 - y0) / .16)) if lv() == 0 else 4 if lv() == 1 else 1, Faces(), Geo()
    lo, s = min(y0, y1) - 2.5, np.sign(x1 - x0) * np.sign(y0 - y1)
    for i in range(n):
        a, b, y, r = x0 + (x1 - x0) * i / n, x0 + (x1 - x0) * (i + 1) / n, y0 + (y1 - y0) * (i + 1) / n, abs(y1 - y0) / n
        f.box(material, min(a, b), lo, -z1, max(a, b), y, -z0, skip='dlr')
        e = a if y1 < y0 else b
        f.poly(material, toward([(e, y, -z1), (e, y, -z0), (e, y + r, -z0), (e, y + r, -z1)], (s, 0, 0)), .85)
    g.add(f.geo())
    for z in (z0 + .15, z1 - .15):
        g.add(sloped((x0, y0, -z), (x1, y1, -z), rail))
    return g


def gate_pillar(size, h, material='ashlar_como'):
    """Pillar of banded stone with a cap."""
    q = box_plan(-size / 2, -size / 2, size / 2, size / 2)
    prof, y = [(.08, 0), (.08, .5), (0, .55)], .55
    while lv() == 0 and y < h - 1.0:
        prof += [(0, y + .42), (-.03, y + .44), (-.03, y + .50), (0, y + .52)]
        y += .52
    prof += [(0, h - .4), (.14, h - .28), (.14, h - .08), (.05, h)]
    return moulding(q, prof if lv() < 2 else [(0, 0), (0, h)], material).add(Faces().poly(material, [(x, h, z) for x, z in grow(q, .05)], n=(0, 1, 0)).geo())


def bars_between(f, x0, x1, y0, y1, z, pitch=.2, t=.014):
    """Upright iron bars, seen from both sides. y1: height or a function of x."""
    n = max(1, int((x1 - x0) / (pitch if lv() == 0 else pitch * 3)))
    t = t if lv() == 0 else t * 2
    for k in range(n + 1):
        x = x0 + (x1 - x0) * k / n
        v = y1(x) if callable(y1) else y1
        P = [(x + t, y0, z), (x - t, y0, z), (x - t, v, z), (x + t, v, z)]
        f.poly('plain_iron', P), f.poly('plain_iron', P[::-1])


@landmark('carlotta_stairs', Site(*CARLOTTA.world([(0.1, -20.7 / 2)])[0], CARLOTTA.heading), THRESHOLD, (), 'carlotta', height=20)
def _(p):
    """The double stairs of Villa Carlotta: from the door down to the terrace, two more pairs of flights in zigzag, then
    the gate with its statues on the road. z = 0 is the front of the villa, everything lies before it (-z)."""
    g, m, f = Geo(), 'ashlar_como', Faces()
    terraces = ((-3.2, 0., 7.0, 19., 6.0), (-6.6, 6.8, 13.5, 17., 5.0), (-9.6, 13.3, 19.0, 21., 17.))    # height, from, to, width, balustrade in the middle
    for s in (-1, 1):
        for a in ((s * 1.6, 0., s * 6.4, -3.2, .6, 2.6), (s * 8.6, -3.2, s * 3.2, -6.6, 7.0, 9.4), (s * 2.6, -6.6, s * 8.6, -9.6, 13.5, 15.4)):
            g.add(flight(*a))
    f.box(m, -1.7, -3.4, -2.8, 1.7, 0, 0, skip='b')
    f.poly('plain_dark', toward([(.9, -3.2, -2.81), (-.9, -3.2, -2.81), (-.9, -1.0, -2.81), (.9, -1.0, -2.81)], (0, 0, -1)))
    for y, a, b, w, mid in terraces:
        f.box('stone_wall', -w / 2, y - 4., -b, w / 2, y, -a, skip='dbt')
        f.poly('stone_wall', toward([(-w / 2, y - 4., -b), (w / 2, y - 4., -b), (w / 2, y, -b), (-w / 2, y, -b)], (0, 0, -1)), n=(0, 0, -1))
        f.poly('gravel_terrace', toward([(w / 2, y + .01, -b), (-w / 2, y + .01, -b), (-w / 2, y + .01, -a), (w / 2, y + .01, -a)], (0, 1, 0)))
        g.add(balustrade(mid, .95, posts=(0, .5, 1)).moved(move(-mid / 2, y, -b + .25)))
    g.add(balustrade(3.0, .95).moved(move(-1.5, .02, -2.7)))
    y, z = -17.2, -24.5                                     # the gate on the road
    for i, x in enumerate((-19.5, -12.2, -5.3, 5.3, 12.2, 19.5)):
        h = 5.6 if abs(x) < 6 else 4.4
        g.add(gate_pillar(1.05, h), move(x, y, z)).add(statue(i), move(x, y + h, z))
    for a, b in ((-18.9, -12.8), (-11.6, -5.9), (5.9, 11.6), (12.8, 18.9)):
        f.box('stone_wall', a, y, z - .2, b, y + 1.0, z + .2, skip='d').box(m, a, y + 1.0, z - .26, b, y + 1.12, z + .26, skip='d')
        if lv() < 2:
            bars_between(f, a, b, y + 1.1, y + 2.6, z)
        f.box('plain_iron', a, y + 2.45, z - .02, b, y + 2.5, z + .02, skip='')
    if lv() < 2:
        bars_between(f, -4.7, 4.7, y + .05, lambda x: y + 3.6 + .9 * math.cos(x / 4.7 * math.pi / 2), z, .21, .016)
    for v in (.1, 1.2, 2.9):
        f.box('plain_iron', -4.7, y + v, z - .02, 4.7, y + v + .06, z + .02, skip='')
    n = (20, 5, 1)[lv()]                                    # from the gate up to the lowest terrace, between hedges
    for i in range(n):
        a, b, v = 19.0 + 5.0 * i / n, 19.0 + 5.0 * (i + 1) / n, -9.6 + (y + 9.6) * (i + 1) / n
        f.box(m, -2.6, v - 2, -b, 2.6, v, -a, skip='db')
        f.poly(m, toward([(-2.6, v, -a), (2.6, v, -a), (2.6, v + (y + 9.6) / -n, -a), (-2.6, v + (y + 9.6) / -n, -a)], (0, 0, -1)), .85)
    return g.add(f.geo()).add(steps(10.4, 5, .16, .34, m, -.6), move(0, y - .8, z - .5))


# ---- Villa del Balbianello (photos 3729 and 3724: 24.5 pixels per metre at the lower house) ----------

BALBI, _w = lot((-4008.7, 2080.2), (-3992.5, 2068.4), 16.9)
LINE = [(0, -.05), (.02, -.05), (.02, .05), (0, .05)]      # flat painted band


def red_chimneys(g, spots, y):
    for x, z in spots:
        g.add(moulding(box_plan(x - .16, z - .16, x + .16, z + .16), [(0, -.8), (0, .5), (.06, .55), (.06, .7), (-.04, .9), (.03, 1.0), (.03, 1.1)], 'plain_chimney_red', y))
    return g


def crowned_tower():
    """Slim square tower 2.8 m wide: slits, open belfry, cornice, crown of little merlons, steep pyramid."""
    s, m, r, top, y = 1.4, 'stucco_tower', 1.15, 23.0, 20.0
    q = box_plan(-s, -s, s, s)
    g = house(q, 0, 16.6, m, {i: [hole(s, v, .14, .5, kind='dark', depth=.3) for v in (8.0, 12.2)] for i in range(4)}, eaves=False)
    g.add(through(q, 16.6, 19.6, m, [hole(s, .75, .78, 1.65, kind='open', arch=1, depth=.35)], .28))
    g.add(moulding(q, simple([(0, -.35), (.08, -.3), (.08, -.15), (.28, .0), (.28, .2)]), m, 19.8))
    e = grow(q, .2)
    g.add(Faces().poly(m, [(x, y, z) for x, z in grow(q, .28)], n=(0, 1, 0)).geo())
    for i in range(4):
        L, f, n = math.dist(e[i], e[(i + 1) % 4]), Faces(), (5, 5, 1)[lv()]
        f.box(m, 0, y, -.16, L, y + (.28 if lv() < 2 else .5), -.01, skip='d')
        for k in range(n if lv() < 2 else 0):
            u = L * (k + .5) / n
            f.box(m, u - L / n * .36, y, -.17, u + L / n * .36, y + .62, 0, skip='d')
        g.add(f.geo(wall_frame(e[i], e[(i + 1) % 4])))
        if lv() < 2:
            g.add(Faces().box('ashlar_pale', s - .5, .35, 0, s + .5, .72, .06, skip='b').geo(on(q, i, 16.6)))
    f, b = Faces(), box_plan(-r, -r, r, r)
    for a, c in zip(b, np.roll(b, -1, 0)):
        f.poly('stucco_spire', [(a[0], y, a[1]), (c[0], y, c[1]), (0, top, 0)], uv=[(0, 0), (2 * r, 0), (r, 3)])
    g.add(f.geo())
    return g.add(rod((0, top - .1, 0), (0, top + .7, 0), .025, 'plain_iron', 5)).add(ball_on(.09, 'plain_iron', 6), move(0, top - .05, 0)) if lv() < 2 else g


@landmark('balbianello_church', BALBI, 0., ('c70e6810',), 'balbianello', height=23.5)
def _(p, w=_w, d=16.9):
    """The lower house on the quay with the nave of the old church: tall arched windows between ivy, two towers with crowns."""
    g, h, m, a = Geo(), 14.2, 'stucco_balbianello', 6.9
    U = lambda px: w - (1145 - px) / 24.5                    # column of photo 3724 -> metres from the left end of the front
    T = dict(shut_mat='siding_night', depth=.2)
    small = lambda u, v=11.1: hole(u, v, .95, 1.35, shut='closed', **T)
    arch = lambda u: hole(u, 1.9, 2.4, 3.0, kind='niche', arch=1, depth=1.6, band=.12, band_mat='stucco_tower')
    head = box_plan(-w / 2, -d / 2, -w / 2 + a, d / 2)       # square house at the right end
    fr = [small(2.0), small(5.1), *(hole(u, 7.4, 1.15, 2.05, shut='open', panes=(2, 3), **T) for u in (2.05, 5.1)), arch(3.9)]
    rt = [small(2.3), small(7.2), small(11.8), hole(2.6, 7.0, 1.1, 2.5, shut='open', balcony=.6, panes=(2, 4), **T), hole(6.9, 7.4, 1.0, 1.7, shut='closed', **T), arch(2.2)]
    g.add(house(head, 0, h, m, {0: fr, 1: rt}, skip=(3,), plain=(2,), bands=(10.4,), band=LINE, band_mat='stucco_tower', quoins=.55, quoin_mat='stucco_tower', cornice=CORNICE_SMALL, cornice_mat='stucco_tower'))
    nave = box_plan(-w / 2 + a, -d / 2 + .15, w / 2 - 1.2, -d / 2 + 9.2)
    n = w - a - 1.2
    tall = [hole(n - ((1145 - px) / 24.5 - a), v, 1.05, 7.2, arch=1, depth=.35, panes=(2, 7), sill=False) for px, v in ((744, 5.6), (835, 5.6), (933, 6.0))]
    g.add(house(nave, 0, h, 'stucco_tower', {0: tall}, skip=(1,), plain=(2, 3), cornice=CORNICE_SMALL, cornice_mat='stucco_tower'))
    g.add(roof(box_plan(-w / 2, -d / 2, w / 2 - 1.2, -d / 2 + 9.4), h, .40, .65, 'tile_clay')).add(roof(box_plan(-w / 2, -d / 2 + 3, -w / 2 + a, d / 2), h, .40, .65, 'tile_clay'))
    if lv() < 2:                                            # ivy between the windows
        r, wall_ = np.random.default_rng(5), on(box_plan(-w / 2, -d / 2, w / 2, d / 2), 0)
        for x0, x1, v0, v1 in ((762, 815, 6.0, 12.6), (853, 918, 5.6, 12.9), (946, 972, 5.4, 6.9)):
            u0, u1 = U(x0), U(x1)
            k = int((u1 - u0) * (v1 - v0) * (11 if lv() == 0 else 2.5))
            g.add(leaves(np.stack([r.uniform(u0, u1, k), r.uniform(v0, v1, k), r.uniform(.0, .2, k)], 1), .26 if lv() == 0 else .55), wall_)
            g.add(Faces().rect('fabric_ivy_sway', u0, v0, u1, v1, -.05, .45).geo(wall_))
        red_chimneys(g, ((-5.6, -2.2), (3.5, -5.5)), h + 1.5)
        g.add(Faces().rect('ashlar_como', U(1060), 5.6, U(1081), 6.5, .04).geo(wall_))
    for x, z in ((w / 2 - .1, -d / 2 - 1.1), (w / 2 + 1.4, -d / 2 + 6.6)):       # the towers at the church front
        g.add(crowned_tower(), move(x, 0, z))
    return g


_s, _w = lot((-4016.0, 2064.5), (-4002.4, 2054.7), 12.8)


@landmark('balbianello_villa', _s, 11.5, ('f44e4e58',), 'balbianello', height=16)
def _(p, w=_w, d=12.8, h=12.7):
    """The upper house: three storeys, plain yellow walls, dark shutters, vases on the corners of the roof."""
    q, T = box_plan(-w / 2, -d / 2, w / 2, d / 2), dict(shut_mat='siding_night', depth=.2, panes=(2, 3))
    us, vs, kinds = [(px - 925) * w / 295 for px in (957, 1013, 1080, 1130, 1186)], [d * t for t in (.24, .58, .88)], {'c': 'closed', 'o': 'open'}
    rows_ = lambda us, *codes: [hole(u, v, 1.05, 1.75, shut=kinds[c], **T) for v, code in codes for u, c in zip(us, code)]
    right = rows_(vs, (6.0, 'coo'), (2.4, 'occ')) + [hole(vs[0], 9.6, 1.05, 1.75, shut='open', **T), hole(vs[1], 9.0, 1.05, 2.5, shut='open', balcony=.65, **T), hole(vs[2], 9.6, .95, 1.6, shut='closed', **T)]
    g = house(q, 0, h, 'stucco_balbianello', {0: rows_(us, (9.6, 'ccooo'), (6.0, 'ccoco'), (2.4, 'ooooo')), 1: right, 3: rows_(vs, (9.6, 'ooc'), (6., 'coo'), (2.4, 'ooo'))}, bands=(8.5,), band=LINE, band_mat='stucco_tower', quoins=.5, quoin_mat='stucco_tower', cornice=CORNICE_SMALL, cornice_mat='stucco_tower', plain=(2,))
    g.add(roof(q, h, .34, .7, 'tile_clay'))
    if lv() < 2:
        for x, z in q * .97:
            g.add(moulding(box_plan(x - .24, z - .24, x + .24, z + .24), [(0, -.1), (0, .75), (.06, .8), (.06, .9)], 'ashlar_pale', h + .1)).add(vase(.28, .75), move(x, h + 1.0, z))
        red_chimneys(g, ((5, -4.5), (1.5, -4.8), (-1.2, -5), (-4.4, -4.6), (-6.2, 0), (-6.4, 3)), h + 1.2)
    return g


_s, _w = lot((-4012.3, 2034.8), (-4026.8, 2013.9), 6.4)


@landmark('balbianello_loggia', _s, 22.0, ('c886e623',), 'balbianello', height=9.5)
def _(p, w=_w, d=6.4, h=5.9):
    """The Loggia Durini on the crest: two closed rooms, between them three open arches under climbing fig."""
    q, m, a = box_plan(-w / 2, -d / 2, w / 2, d / 2), 'stucco_balbianello', 7.9
    T = dict(shut='open', shut_mat='siding_night', depth=.2, panes=(2, 4))
    arches = [hole(a + (w - 2 * a) * (i + .5) / 3, .15, 2.35, 4.4, kind='open', arch=1, depth=.55) for i in range(3)]
    win, end = [hole(u, .5, 1.05, 2.4, **T) for u in (2.3, 5.6, w - 5.6, w - 2.3)], [hole(d / 2, .5, 1.05, 2.4, **T)]
    g = house(q, 0, h, m, {0: win + arches, 2: win + arches, 1: end, 3: end}, quoins=.5, quoin_mat='stucco_tower', cornice=CORNICE_SMALL, cornice_mat='stucco_tower', plinth=.4)
    if lv() < 2:                                            # floor, ceiling and end walls of the open middle
        f, x, i = Faces(), w / 2 - a, d / 2 - .5
        for y, c, n, k in ((.12, 1, 1, 'ashlar_como'), (h - .1, .7, -1, 'stucco_white')):
            f.poly(k, toward([(x, y, -i), (-x, y, -i), (-x, y, i), (x, y, i)], (0, n, 0)), c)
        for s in (-1, 1):
            f.poly(m, toward([(s * x, .1, -i), (s * x, .1, i), (s * x, h, i), (s * x, h, -i)], (-s, 0, 0)), .85)
        g.add(f.geo())
        r = np.random.default_rng(9)
        for side in (0, 2):                                 # the fig follows the arches
            P = []
            for o in arches:
                n0, n1 = (90, 40) if lv() == 0 else (24, 10)
                t, y = r.uniform(-.1, np.pi + .1, n0), r.uniform(.3, 3.4, n1)
                e = 1.18 + r.uniform(0, .42, n0)
                P += [np.stack([o.u + e * np.cos(t), o.v + o.h - 1.17 + e * np.sin(t), r.uniform(.0, .18, n0)], 1), np.stack([o.u + r.choice([-1, 1], n1) * r.uniform(1.15, 1.5, n1), y, r.uniform(.0, .15, n1)], 1)]
            g.add(leaves(np.concatenate(P), .24 if lv() == 0 else .45, side), on(q, side))
    g.add(moulding(grow(q, .02), [(0, 0), (0, .75), (.05, .78), (.05, .9), (-.3, .9)], m, h)).add(Faces().poly('gravel_roof', [(x, h + .5, z) for x, z in q], n=(0, 1, 0)).geo())
    f = Faces()
    slab_face(f, m, [(w / 2 - 3.6, h + .85), (w / 2 + 3.6, h + .85), (w / 2 + 1.2, h + 1.7), (w / 2 - 1.2, h + 1.7)], -.3, .04)
    g.add(f.geo(on(q, 0)))
    if lv() < 2:
        for x in (-w / 2 + .3, -w / 4, w / 4, w / 2 - .3):
            for z in (-d / 2 + .3, d / 2 - .3):
                g.add(vase(.26, .8), move(x, h + .9, z))
    return g


@landmark('balbianello_quay', Site(-3985.0, 2065.0, 0.), 0., (), 'balbianello', height=11.6)
def _(p):
    """Mole of the water gate: old wall in the lake with statues on pedestals and three flag poles. Lies along the world axes."""
    P, g, w = np.array([(-3979.6, 2052.2), (-3976.4, 2058.6), (-3990.6, 2075.4)]) - (-3985.0, 2065.0), Geo(), 1.3
    m = moulding(P[::-1], [(.35, -2.4), (.12, .05), (.08, .5), (0, 2.25), (0, 2.42), (-w, 2.42), (-w, .5), (-w - .1, -2.4)], 'stone_wall', closed=False)
    g.add(weather(weather(m, waterline), lambda V, N: 1 - .35 * np.clip(np.sin(V[:, :1] * 2.3 + V[:, 2:3]) * .5 + .3, 0, 1) * (V[:, 1:2] < 2.3)))
    P = P[::-1]
    _, n = normals(P, False)
    along = lambda i, t: P[i] + (P[i + 1] - P[i]) * t - n[i] * w * .5
    for k, (i, t) in enumerate(((0, .06), (0, .93), (1, .85))):
        x, z = along(i, t)
        b = box_plan(x - .62, z - .62, x + .62, z + .62)
        g.add(moulding(b, [(.10, 0), (.10, .35), (0, .42), (0, 1.75), (.10, 1.85), (.10, 2.0)], 'ashlar_como', 2.4)).add(Faces().poly('ashlar_como', [(u, 4.4, v) for u, v in grow(b, .1)], n=(0, 1, 0)).geo())
        g.add(statue(k + 1), move(x, 4.38, z) @ rot('y', -math.degrees(math.atan2(n[i][0], -n[i][1]))))
    for t in (.34, .54, .74):
        x, z = along(0, t)
        g.add(rod((x, 2.4, z), (x, 11.6, z), .05, 'plain_wood_white', 6 if lv() == 0 else 4, caps=False))
    return g


def _seen(site, x, z, y):
    a, b = site.world([(x, z)])[0]
    return a, y, b


LOOKS.update({
    'carlotta': ('carlotta', _seen(CARLOTTA, 0, -78, 5.), _seen(CARLOTTA, 0, 0, 20.), 46, (1300, 900)),
    'balbianello': ('balbianello', (-3925, 1.4, 2072), (-3998, 12.5, 2062), 50, (1500, 800)),
    'balbianello_front': ('balbianello', _seen(BALBI, 1, -62, 1.4), _seen(BALBI, 1, 0, 12.), 40, (1500, 760))})
GROUNDS.update(carlotta=[(2.6, -1900, -400, -1780, -200)], balbianello=[(1.9, -4030, 2040, -3996, 2085), (11., -4060, 2020, -4005, 2060), (21.8, -4060, 2000, -4012, 2040)])

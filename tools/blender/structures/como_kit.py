"""The shore of Lake Como: walls, stairs, boat houses, landings, lamps, pots, bell towers -> assets/structures/como_kit.bin

    node tools/blender/run.mjs tools/blender/structures/como_kit.py                 builds and packs everything
    node tools/blender/run.mjs tools/blender/structures/como_kit.py -- look walls   pictures of one group (GROUPS)

Shore parts: the lake lies at -z, the face of the wall at z = 0, y = 0 is the mean water level, 6 m long about x = 0.
Things on land stand on y = 0. Sizes were read from photos against people, railings and boats (see the log).
"""
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from como_arch import *  # noqa: E402,F403
from st import Geo, chunk, unit  # noqa: E402

L = 6.                                                     # length of a shore segment
PARTS, GROUPS = {}, {}

for _name, _colour, *_r in (
        ('fabric_awning_tint', '#efece4'), ('fabric_parasol_tint', '#f1eee6'), ('fabric_leaf_sway', '#2f4a1f', .6), ('plain_lemon', '#e3b821', .5),
        ('plain_terracotta', '#b06a46', .85), ('steel_white', '#dfe3e2', .45), ('steel_black', '#1d2022', .55), ('steel_grey', '#8a9296', .5),
        ('steel_blue', '#1f4f8c', .5), ('plain_wood_red', '#a8322a', .5), ('plain_wood_white', '#ebe8df', .5), ('plain_wood_blue', '#24548c', .5),
        ('plain_gold', '#c29a3a', .35, .8), ('timber_pole', '#6d5a47', .9), ('timber_beam', '#7b6046', .85), ('timber_door', '#6a4a30', .75),
        ('metal_grating', '#8d9496', .5, .8), ('concrete_como', '#aaa59a', .85), ('plain_marble', '#d9d5c9', .55), ('light_globe', '#fff0d2', .3),
        ('light_red', '#d8281c', .3), ('light_green', '#1f9a4a', .3), ('plain_bronze', '#5b5a40', .5, .6), ('batten_white', '#ece9e0', .6),
        ('batten_blue', '#3a6ea5', .6), ('rubber_tyre', '#1a1a1b', .9) if 'rubber' in st.SURFACES else ('plain_tyre', '#1a1a1b', .9)):
    mat(_name, _colour, *_r)


def kit(group, name, floor=None, **extras):
    """Register a part. The function is called once per level."""
    def add(build):
        PARTS[name] = lambda: made(name, build, floor=floor, **extras)
        GROUPS.setdefault(group, []).append(name)
        return build
    return add


def rng(*seed):
    return np.random.default_rng(seed)


def slab(x0, z0, x1, z1, y0, y1, material, b=.02, c=1.):
    """Block with a bevelled upper edge, open below."""
    q = box_plan(x0, z0, x1, z1)
    if lv() == 2:
        b = 0
    g = moulding(q, [(0, 0), (0, y1 - y0 - b), (-b, y1 - y0)] if b else [(0, 0), (0, y1 - y0)], material, y0, tint=c)
    e = grow(q, -b)
    return g.add(Faces().poly(material, [(x, y1, z) for x, z in e], c, n=(0, 1, 0)).geo())


# ---- lake walls --------------------------------------------------------------------------------------

def face(height, material, foot=-2.4, batter=.06, rough=.035, x0=-L / 2, x1=L / 2, seed=1, cols=9):
    """Front of a wall that leans back a little, with a hand made surface. The ends stay straight for the next segment."""
    n, ys = (cols, _heights(height, foot)) if lv() == 0 else (2, _apart_from(foot, (.1, .5), height)) if lv() == 1 else (1, _apart_from(foot, (.3,), height))
    xs = np.linspace(x0, x1, n + 1)
    r = rng(seed)
    P = np.array([[(x, y, (y - foot) * batter + (rough * r.normal() if 0 < i < n and lv() == 0 else 0)) for y in ys] for i, x in enumerate(xs)])
    P[..., 2] -= (height - foot) * batter                  # the top edge lies on z = 0
    g = patch(P, material, flip=False)
    c = g.chunks[0]
    flip_ = c.N[:, 2].mean() > 0
    if flip_:
        c.N, c.F = -c.N, c.F[:, ::-1]
    c.uv = np.stack([-c.P[:, 0], c.P[:, 1]], 1)
    return g


def _apart_from(foot, rows, height):
    return [foot, *(y for y in rows if foot + .05 < y < height - .05), height]


def _heights(height, foot):
    """Rows of the surface: close around the water, wider above."""
    ys = [foot, *(y for y in (-.6, .05, .40, .75) if foot + .05 < y < height - .05)]
    n = max(1, int(round((height - ys[-1]) / .7)))
    return ys + [ys[-1] + (height - ys[-1]) * k / n for k in range(1, n + 1)]


def coping(height, x0=-L / 2, x1=L / 2, material='ashlar_como', depth=.55, thick=.16, over=.07, seed=2, count=4):
    """Cover slabs, each with its own shade and height."""
    if lv():
        return slab(x0, -over, x1, depth, height - .02, height + thick, material, .02 if lv() == 1 else 0)
    g, r = Geo(), rng(seed)
    xs = np.linspace(x0, x1, count + 1)
    for a, b in zip(xs, xs[1:]):
        g.add(slab(a + .004, -over, b - .004, depth, height - .02, height + thick + r.normal() * .004, material, .022, .92 + .1 * r.random()))
    return g


def streaks(seed):
    """Water stains that run down from the coping."""
    def f(P, N):
        k = np.sin(P[:, :1] * 3.1 + seed) * np.sin(P[:, :1] * 1.3 + seed * 2.1)
        return 1 - .16 * np.clip(k, 0, 1) * np.clip(P[:, 1:2] / 1.5, .2, 1)
    return f


for _h in (12, 22, 34):
    @kit('walls', f'como_wall_stone_{_h}', height=_h / 10)
    def _(p, h=_h / 10):
        g = weather(weather(face(h, 'stone_lake', seed=int(h * 10)), streaks(h)), waterline)
        return g.add(coping(h, seed=int(h * 7)))

    @kit('walls', f'como_wall_plaster_{_h}', height=_h / 10)
    def _(p, h=_h / 10):
        g = weather(face(h, 'stucco_grey', foot=.6, rough=.010, batter=.0, seed=int(h * 11), cols=6), streaks(h + 2))
        g.add(weather(face(.62, 'stone_lake', seed=int(h * 13), batter=.03, cols=9), streaks(h)), move(0, 0, -.10))
        g = weather(g, waterline)
        if lv() < 2:
            g.add(Faces().poly('stone_lake', [(L / 2, .62, -.10), (-L / 2, .62, -.10), (-L / 2, .68, 0), (L / 2, .68, 0)]).geo())
        return g.add(coping(h, seed=int(h * 5), depth=.5, thick=.13))


@kit('walls', 'como_wall_buttress_6', height=5.)
def _(p):
    h, g = 5., Geo()
    g.add(weather(face(h, 'stone_lake', foot=-1, batter=.05, seed=5), streaks(5.)))
    g.add(coping(h, seed=51))
    for x in (-1.75, 1.75):
        d0, d1, w = 1.25, .30, .42
        P = np.array([(x + w, -1, -d0), (x - w, -1, -d0), (x - w, h - .9, -d1), (x + w, h - .9, -d1), (x - w, h - .45, 0), (x + w, h - .45, 0), (x - w, -1, 0), (x + w, -1, 0)])
        f = Faces()
        f.poly('stone_lake', P[[0, 1, 2, 3]], uv=[(0, 0), (.84, 0), (.84, 5), (0, 5)], c=[.8, .8, .8])
        f.poly('ashlar_como', P[[3, 2, 4, 5]], uv=[(0, 0), (.84, 0), (.84, .5), (0, .5)])
        f.poly('stone_lake', P[[1, 6, 4, 2]], uv=P[[1, 6, 4, 2]][:, [2, 1]], c=.85, n=(-1, 0, 0))
        f.poly('stone_lake', P[[7, 0, 3, 5]], uv=P[[7, 0, 3, 5]][:, [2, 1]], c=.85, n=(1, 0, 0))
        g.add(f.geo())
    return g


@kit('walls', 'como_balustrade_6', height=.95)
def _(p):
    return balustrade(L, posts=(0, .5), material='ashlar_pale').moved(move(-L / 2, 0, 0))


@kit('walls', 'como_balustrade_post', height=1.5)
def _(p):
    return pier(.42, 1.08, ball=.17)


@kit('walls', 'como_railing_6', height=1.)
def _(p):
    """Cast iron railing: a post every two metres, a bar every 115 mm (Argegno, Menaggio, Varenna)."""
    g, h, m = Geo(), 1., 'plain_iron'
    f = Faces()
    f.box(m, -L / 2, h - .055, -.028, L / 2, h - .015, .028, skip='lr')
    f.box(m, -L / 2, .09, -.016, L / 2, .12, .016, skip='lr')
    g.add(f.geo())
    if lv() == 2:
        return g.add(Faces().box(m, -L / 2, .5, -.01, L / 2, .53, .01, skip='lr').geo())
    n = 52 if lv() == 0 else 17
    t = .011 if lv() == 0 else .02
    xs = [x for x in np.linspace(-L / 2, L / 2, n + 1)[:-1] if min(abs(x - k) for k in (-3, -1, 1)) > .04]
    a = np.radians((90, 210, 330) if lv() == 0 else (0, 180))
    f = Faces()
    for x in xs:
        q = np.stack([x + t * np.cos(a), t * np.sin(a)], 1)
        for i in range(len(q)):
            b, c = q[i], q[(i + 1) % len(q)]
            normal = unit(np.array([(b + c)[0] / 2 - x, 0, (b + c)[1] / 2])) if lv() == 0 else (0, 0, 1 if i else -1)
            f.poly(m, [(b[0], .03, b[1]), (b[0], h - .05, b[1]), (c[0], h - .05, c[1]), (c[0], .03, c[1])], n=normal)
        if lv() == 0:
            f.box(m, x - .024, .52, -.024, x + .024, .57, .024, skip='')
    g.add(f.geo())
    post = turned([(.055, 0), (.055, .10), (.034, .13), (.034, .55), (.046, .58), (.046, .62), (.030, .66), (.030, h - .02), (.050, h), (.050, h + .03), (.02, h + .05), (.042, h + .09), (.0005, h + .14)], m, 8)
    for x in (-3, -1, 1):
        g.add(post, move(x, 0, 0))
    return g


# ---- stairs, gates, boat houses, jetties -------------------------------------------------------------

@kit('stairs', 'como_stairs_front', height=2.2)
def _(p):
    """Flight through the wall straight into the lake, 3 m wide, wall 2.2 m high left and right."""
    h, w, rise, run = 2.2, 1.5, .165, .30
    n = 18
    g = steps(2 * w, n, rise, run, foot=-.6).moved(move(0, h - n * rise, n * run - .5))
    for x0, x1, s in ((-L / 2, -w, 3), (w, L / 2, 4)):
        g.add(weather(face(h, 'stone_lake', x0=x0, x1=x1, seed=s, cols=3, batter=0), streaks(s)))
        g.add(coping(h, x0, x1, seed=s, count=1, depth=.5))
    f = Faces()
    for x, s in ((-w, 1), (w, -1)):                        # cheeks of the cut
        q = [(x, -2, 0), (x, -2, n * run), (x, h, n * run), (x, h, 0)]
        f.poly('stone_lake', q if s > 0 else q[::-1], n=(s, 0, 0), c=.85)
        g.add(slab(min(x, x - s * .4), .45, max(x, x - s * .4), n * run - .4, h - .02, h + .16, 'ashlar_como'))
    return weather(g.add(f.geo()), waterline, ('stone', 'ashlar'))


@kit('stairs', 'como_stairs_side', height=2.2)
def _(p):
    """Flight along the wall: 1.25 m wide in front of the face, from the coping down to the water."""
    h, wide, n = 2.2, 1.25, 15
    g = weather(face(h, 'stone_lake', seed=8, batter=0), streaks(8.))
    g.add(coping(h, -L / 2, L / 2, seed=8))
    rise, run = (h + .3) / n, .29
    k = n if lv() == 0 else 5 if lv() == 1 else 1
    rise, run = rise * n / k, run * n / k
    x0 = 2.3
    q = [(x0, h + .16)]
    f, m = Faces(), 'ashlar_como'
    for i in range(k):
        a, b, y = x0 - i * run, x0 - (i + 1) * run, h - (i + 1) * rise + .16
        f.poly(m, [(a, y, 0), (a, y, -wide), (b, y, -wide), (b, y, 0)], .94 + .06 * (i % 2), n=(0, 1, 0))
        f.poly(m, [(a, y + rise, 0), (a, y + rise, -wide), (a, y, -wide), (a, y, 0)], .86, n=(-1, 0, 0))
        f.poly('stone_lake', [(a, y, -wide), (a, -2, -wide), (b, -2, -wide), (b, y, -wide)], .92, n=(0, 0, -1))
    top = h + .16
    f.poly(m, [(L / 2, top, 0), (L / 2, top, -wide), (x0, top, -wide), (x0, top, 0)], n=(0, 1, 0))
    f.poly('stone_lake', [(L / 2, top, -wide), (L / 2, -2, -wide), (x0, -2, -wide), (x0, top, -wide)], .92, n=(0, 0, -1))
    f.poly('stone_lake', [(L / 2, top, 0), (L / 2, -2, 0), (L / 2, -2, -wide), (L / 2, top, -wide)], .92, n=(1, 0, 0))
    b = x0 - k * run
    f.poly('stone_lake', [(b, h - k * rise + .16, 0), (b, h - k * rise + .16, -wide), (b, -2, -wide), (b, -2, 0)], .9, n=(-1, 0, 0))
    return weather(g.add(f.geo()), waterline, ('stone', 'ashlar'))


@kit('stairs', 'como_gate', height=4.)
def _(p):
    """Iron gate between stone pillars with vases, for the head of a stair or a garden. 6 m wide with its low walls."""
    g, o = Geo(), 1.55
    for x in (-o - .35, o + .35):
        g.add(pier(.70, 2.9, 'ashlar_pale'), move(x, 0, 0))
        g.add(vase(.34, .80), move(x, 2.9, 0))
    for a, b in ((-L / 2, -o - .7), (o + .7, L / 2)):
        g.add(slab(a, -.2, b, .2, 0, 1.1, 'stucco_grey', 0)).add(slab(a, -.26, b, .26, 1.1, 1.22, 'ashlar_como'))
    m, f = 'plain_iron', Faces()
    top = lambda x: 2.15 + .55 * math.cos(x / o * math.pi / 2)
    if lv() == 2:
        f.box(m, -o, .1, -.02, o, .2, .02, skip='').box(m, -o, 2.0, -.02, o, 2.1, .02, skip='')
        return g.add(f.geo())
    count = 24 if lv() == 0 else 8
    t = .012 if lv() == 0 else .02
    for k in range(count + 1):
        x = -o + 2 * o * k / count
        wide = .03 if k in (0, count, count // 2) else t
        f.rect(m, x - wide, .06, x + wide, top(x) + (.12 if k % 2 == 0 else 0), 0)
        f.poly(m, [(x + wide, .06, 0), (x - wide, .06, 0), (x - wide, top(x) + (.12 if k % 2 == 0 else 0), 0), (x + wide, top(x) + (.12 if k % 2 == 0 else 0), 0)])
    for v in (.10, .85, 1.95):
        f.box(m, -o, v, -.018, o, v + .045, .018, skip='')
    g.add(f.geo())
    xs = np.linspace(-o, o, 13 if lv() == 0 else 7)
    return g.add(sweep(rect(.035, .045), [(x, top(x), 0) for x in xs], m, up=(0, 0, 1)))


def vase(r, h, material='ashlar_pale', seg=10):
    """Garden vase of stone."""
    return turned([(r * .55, 0), (r * .55, h * .10), (r * .28, h * .18), (r * .30, h * .30), (r * .82, h * .55), (r * .80, h * .72), (r * .95, h * .86), (r * 1.05, h * .92), (r * 1.05, h), (r * .8, h), (r * .7, h * .85), (1e-4, h * .8)]
                  if lv() == 0 else [(r * .5, 0), (r * .3, h * .25), (r * .82, h * .6), (r, h), (1e-4, h * .9)], material, seg)


def boat_house(width, count, h=3.4, span=3.3, spring=.75, doors='open'):
    """Arches in a lake wall with a dark basin behind them."""
    g, holes_ = Geo(), []
    M = wall_frame((width / 2, 0), (-width / 2, 0), -2.4)
    pitch = width / count
    for k in range(count):
        holes_.append(hole((k + .5) * pitch, .4, span, 2. + spring + span / 2, kind='open', arch=1, depth=.7, band=.32, band_mat='ashlar_como', out=.05, reveal='ashlar_como'))
    g.add(weather(weather(wall((width / 2, 0), (-width / 2, 0), -2.4, h, 'stone_lake', holes_, base=-9, eaves=False, lines=(2.2, 2.8, 3.2)), streaks(width)), waterline))
    g.add(coping(h, -width / 2, width / 2, seed=int(width), count=max(1, int(width / 1.5))))
    f = Faces()
    for o in holes_:
        a, b, top, d = o.u - span / 2, o.u + span / 2, 2.4 + spring + span / 2 + .02, 3.6
        if lv() < 2:                                        # the basin: walls, vault and back, black at the end
            f.poly('stone_dark', [(a, 0, -.7), (a, top, -.7), (a, top, -d), (a, 0, -d)][::-1], [.7, .65, .7], n=(1, 0, 0))
            f.poly('stone_dark', [(b, 0, -.7), (b, top, -.7), (b, top, -d), (b, 0, -d)], [.7, .65, .7], n=(-1, 0, 0))
            f.poly('stone_dark', [(a, top, -.7), (b, top, -.7), (b, top, -d), (a, top, -d)][::-1], .35, n=(0, -1, 0))
            f.poly('plain_dark', [(a, 0, -d), (b, 0, -d), (b, top, -d), (a, top, -d)])
            f.poly('glass_basin', [(a, 2.41, -.35), (b, 2.41, -.35), (b, 2.41, -d), (a, 2.41, -d)], n=(0, 1, 0), uv=[(0, 0), (1, 0), (1, 1), (0, 1)])
        if doors == 'closed' and lv() < 2:
            q = _door(o, span)
            f.poly('timber_door', q, uv=q[:, :2])
            for u in (o.u - span / 4, o.u + span / 4):
                f.box('plain_iron', u - span / 4 + .1, 3.0, -.30, u + span / 4 - .05, 3.06, -.27, skip='b')
        elif doors == 'open' and lv() == 0:                 # both leaves stand open into the basin
            for u, s in ((a, 1), (b, -1)):
                f.box('timber_door', u + s * .10 - .03, 2.2, -2.2, u + s * .10 + .03, 2.4 + spring + .9, -.72, skip='')
    if lv() == 2:
        for o in holes_:
            f.poly('plain_dark', _flat(o))
    return g.add(f.geo(M))


def _door(o, span):
    from como_arch import _outline
    return _outline(o, 16 if lv() == 0 else 6, -.32, 0, 2.2)


def _flat(o):
    from como_arch import _outline
    return _outline(o, 4, .03, 0, 2.4)


mat('glass_basin', '#0b1416', .08)


@kit('stairs', 'como_boathouse_1', height=3.4)
def _(p):
    return boat_house(6., 1)


@kit('stairs', 'como_boathouse_1c', height=3.4)
def _(p):
    return boat_house(6., 1, doors='closed')


@kit('stairs', 'como_boathouse_2', height=3.4)
def _(p):
    return boat_house(9., 2)


@kit('stairs', 'como_jetty_stone', height=.9)
def _(p):
    """Stone pier 9 m into the lake, 2.4 m wide, with steps at its head."""
    w, n, y = 1.2, 9., .85
    g = Geo()
    q = box_plan(-w, -n, w, .4)
    ys = [-2.4, .05, .45, y - .14] if lv() < 2 else [-2.4, y - .14]
    g.add(weather(moulding(q, [((y - v) * .05, v) for v in ys], 'stone_lake'), waterline))
    count = 6 if lv() == 0 else 1
    r = rng(9)
    for k in range(count):
        a = -n - .06 + (n + .46) * k / count
        g.add(slab(-w - .06, a + .004, w + .06, a + (n + .46) / count - .004, y - .14, y + (r.normal() * .004 if lv() == 0 else 0), 'ashlar_como', .02, .9 + .12 * r.random()))
    if lv() < 2:
        flight = steps(1.5, 5, .2, .30, foot=-1.).moved(move(0, y - 1.02, -n))
        g.add(weather(flight, waterline))
        for z in (-8.3, -4.6):
            for x in (-.95, .95):
                g.add(bollard(), move(x, y, z))
    return g


def bollard(r=.10, h=.42):
    return turned([(r * 1.3, 0), (r, .05), (r * .85, h * .6), (r * 1.35, h * .78), (r * 1.35, h * .92), (r * .6, h), (1e-4, h)], 'plain_iron', 8)


@kit('stairs', 'como_jetty_wood', height=.8)
def _(p):
    """Private jetty of planks on round piles, 8 m long, 1.6 m wide."""
    g, y, n, w = Geo(), .80, 8., .8
    f = Faces()
    count = 40 if lv() == 0 else 1
    r = rng(12)
    for k in range(count):
        a, b = -n + n * k / count, -n + n * (k + 1) / count
        dy = r.normal() * .004 if lv() == 0 else 0
        s = .9 + .16 * r.random() if lv() == 0 else 1
        gap = .006 if lv() == 0 else 0
        P = [(w, y + dy, a + gap), (-w, y + dy, a + gap), (-w, y + dy, b - gap), (w, y + dy, b - gap)]
        f.poly('timber_deck', P, s, [(0, 0), (0, 1.6), (.2, 1.6), (.2, 0)] if lv() == 0 else [(0, 0), (0, 1.6), (n, 1.6), (n, 0)], n=(0, 1, 0))
        if lv() == 0:
            for x, s2 in ((-w, -1), (w, 1)):
                f.poly('timber_deck', [(x, y - .04, a + gap), (x, y + dy, a + gap), (x, y + dy, b - gap), (x, y - .04, b - gap)][::s2], .7, n=(s2, 0, 0))
    for x in (-w + .12, w - .12):
        f.box('timber_beam', x - .05, y - .22, -n, x + .05, y - .04, .3, skip='t')
    f.box('timber_beam', -w, y - .2, -n - .03, w, y, -n + .03, skip='')
    g.add(f.geo())
    if lv() < 2:
        for z in (-7.7, -5.2, -2.7):
            for x, h in ((-w - .02, 1.5 if z == -7.7 else y - .03), (w + .02, 1.7 if z == -7.7 else y - .03)):
                g.add(pile(.085, h), move(x, 0, z))
    return g


mat('timber_deck', '#94826c', .85)


def pile(r, top, material='timber_pole', seg=8, foot=-2.4):
    """Round timber pile in the lake, dark and slimy below the splash line."""
    ys = [foot, .02, .35, .7, top - .03, top] if top > .8 else [foot, .02, .35, top]
    q = [(r, y) for y in ys]
    if top > .8:
        q[-1] = (r * .8, top)
    g = turned(q + [(1e-4, top)], material, seg, smooth=60)
    return weather(g, waterline)


# ---- poles and landings ------------------------------------------------------------------------------

@kit('landing', 'como_pole_wood', height=2.6)
def _(p):
    return pile(.13, 2.5)


@kit('landing', 'como_poles_three', height=3.2)
def _(p):
    """Three leaning piles bound with an iron band."""
    g = Geo()
    for k in range(3):
        a = math.radians(90 + 120 * k)
        g.add(pile(.14, 3.0 + .15 * k, foot=-2.6), move(.17 * math.cos(a), 0, .17 * math.sin(a)) @ rot('y', 0) @ rot('x', 3.2 * math.sin(a)) @ rot('z', -3.2 * math.cos(a)))
    if lv() < 2:
        g.add(turned([(.37, 2.2), (.38, 2.22), (.38, 2.30), (.37, 2.32)], 'plain_iron', 9))
    return g


def white_pile(top, r=.30, seg=12):
    """Steel pile of the Navigazione: white above, black below, rust at the collar."""
    g = turned([(r, -2.4), (r, .95)], 'steel_black', seg, smooth=60)
    g.add(turned([(r, .95), (r, top - .05), (r - .05, top), (1e-4, top + .02)], 'steel_white', seg, smooth=40))
    return weather(g, lambda P, N: 1 - .25 * np.clip(1 - np.abs(P[:, 1:2] - .95) / .5, 0, 1) * [.3, .8, 1.])


@kit('landing', 'como_pole_white', height=4.2)
def _(p):
    """Fender dolphin of the landings: a high and a low steel pile joined by a collar."""
    g = white_pile(4.2, .28)
    g.add(white_pile(2.25, .24), move(-.56, 0, 0))
    if lv() < 2:
        f = Faces().box('steel_white', -.86, 1.85, -.31, .30, 2.27, .31, skip='')
        g.add(f.geo())
    return g


for _name, _a in (('red', 'plain_wood_red'), ('blue', 'plain_wood_blue')):
    @kit('landing', f'como_pole_striped_{_name}', height=3.4)
    def _(p, a=_a):
        """Painted mooring pole of a hotel landing: a spiral band, gold cap."""
        top, r, seg, turns = 3.2, .10, 10 if lv() == 0 else 6 if lv() == 1 else 4, 4
        if lv() == 2:
            return pile(r, top, 'plain_wood_white', 4).add(turned([(r * 1.02, 1.), (r * 1.02, 1.6)], a, 4)).add(turned([(r * 1.02, 2.2), (r * 1.02, 2.8)], a, 4))
        g, F = turned([(r, -2.4), (r, .6)], a, seg, smooth=60), Faces()
        n = 20
        th = np.linspace(0, 2 * np.pi, seg + 1)
        for i in range(n):                                  # rings of slanted quads, two colours
            y0, y1 = .6 + (top - .6) * i / n, .6 + (top - .6) * (i + 1) / n
            for j in range(seg):
                stripe = (j / seg + turns * (y0 - .6) / (top - .6)) % 1 < .5
                q = [(r * math.cos(t), y, r * math.sin(t)) for t, y in ((th[j], y0), (th[j], y1), (th[j + 1], y1), (th[j + 1], y0))]
                F.poly(a if stripe else 'plain_wood_white', q)
        g.add(F.geo())
        g.add(turned([(r * 1.15, top), (r * 1.15, top + .05), (r * .5, top + .08), (r * .95, top + .16), (1e-4, top + .26)], 'plain_gold', 8))
        return weather(g, waterline)


def tube_rail(points, h, material='steel_grey', posts=1.6, t=.03, mid=(.5,)):
    """Railing of square tube along a polyline of (x, z), foot at height y of each point (x, y, z)."""
    P = np.asarray(points, float)
    g = Geo()
    for a, b in zip(P, P[1:]):
        for k in (1., *mid) if lv() < 2 else (1.,):
            g.add(bar(a + (0, h * k, 0), b + (0, h * k, 0), t * 1.3, t, material, caps=False))
        n = max(1, int(round(np.linalg.norm(b - a) / posts)))
        for i in range(n + 1):
            q = a + (b - a) * i / n
            g.add(bar(q, q + (0, h, 0), t, t, material, up=(0, 0, 1), caps=False))
    return g


@kit('landing', 'como_landing', height=4.6, lamps=[[-2.6, 3.0, 7.0, '#ffe2b0']])
def _(p):
    """Landing stage of the Navigazione Laghi: steel pontoon 11 x 4.5 m, grated gangway to the quay, two pairs of
    white piles with brackets. The quay edge lies at z = +9.5, y = 1.2. Boats berth at z = -2.25."""
    g, f, deck = Geo(), Faces(), .85
    x, z = 5.5, 2.25
    f.box('steel_black', -x, -.35, -z, x, .45, z, skip='d')
    f.box('steel_white', -x - .05, .45, -z - .05, x + .05, deck, z + .05, skip='d')
    f.poly('metal_grating', [(x, deck + .005, -z), (-x, deck + .005, -z), (-x, deck + .005, z), (x, deck + .005, z)], n=(0, 1, 0))
    g0, y1 = 9.5, 1.25
    f.poly('metal_grating', [(1., deck + .06, z - .3), (-1., deck + .06, z - .3), (-1., y1, g0), (1., y1, g0)], n=(0, 1, 0))
    for s in (-1, 1):
        q = [(s * 1.05, deck - .16, z - .3), (s * 1.05, deck + .10, z - .3), (s * 1.05, y1 + .05, g0), (s * 1.05, y1 - .2, g0)]
        for m in (1, -1):
            f.poly('steel_white', q if m * s < 0 else q[::-1], n=(m, 0, 0))
    if lv() == 0:                                           # tyres and rubbing strakes at the berth
        for u in (-4.6, -1.6, 1.6, 4.6):
            g.add(tube(np.array([(u + .32 * math.cos(t), .42 + .32 * math.sin(t), -z - .14) for t in np.radians(np.arange(0, 360, 45))]), .11, 'plain_tyre', 5, closed=True, up=(0, 0, 1)))
    g.add(f.geo())
    side = lambda a: [(a, deck, z), (1.1 * np.sign(a), deck, z)]
    for q in (side(-x + .1), side(x - .1), [(-x + .1, deck, z), (-x + .1, deck, -z + .3)], [(x - .1, deck, z), (x - .1, deck, -z + .3)]):
        g.add(tube_rail(q, 1.05))
    for s in (-1, 1):
        g.add(tube_rail([(s * 1.0, deck + .06, z - .2), (s * 1.0, y1, g0)], 1.05))
        for zz in (-1.1, 2.9):
            g.add(white_pile(3.9 + .3 * (zz > 0), .29, 12), move(s * (x + .42), 0, zz))
        g.add(Faces().box('steel_white', -.1, 2.9, -1.1, .1, 3.35, 2.9, skip='').geo(), move(s * (x + .42), 0, 0))
        if lv() < 2:
            g.add(Faces().box('steel_white', min(0, -s * 1.1), 3.0, -.09, max(0, -s * 1.1), 3.30, .09, skip='').geo(), move(s * (x + .42), 0, -1.1))
    return g


@kit('landing', 'como_landing_shelter', height=3.2, lamps=[[0, 2.6, 0, '#ffe2b0']])
def _(p):
    """Waiting shelter on the quay: slim steel posts, glass back, curved blue roof."""
    g, w, d = Geo(), 2.6, .9
    f = Faces()
    for x in (-w, 0, w):
        f.box('steel_blue', x - .04, 0, d - .08, x + .04, 2.5, d, skip='d')
    for a, b in ((-w, 0), (0, w)):
        f.poly('glass_shelter', [(b - .05, .35, d - .05), (a + .05, .35, d - .05), (a + .05, 2.3, d - .05), (b - .05, 2.3, d - .05)], uv=[(0, 0), (2.5, 0), (2.5, 2), (0, 2)])
        f.poly('glass_shelter', [(a + .05, .35, d - .04), (b - .05, .35, d - .04), (b - .05, 2.3, d - .04), (a + .05, 2.3, d - .04)], uv=[(0, 0), (2.5, 0), (2.5, 2), (0, 2)])
    f.box('timber_deck', -w + .3, .42, d - .6, w - .3, .47, d - .18, skip='')
    g.add(f.geo())
    n = 6 if lv() == 0 else 3 if lv() == 1 else 1
    zs = np.linspace(-1.1, d + .25, n + 1)
    ys = 2.62 - .12 * ((zs - .1) / 1.2) ** 2
    q = np.array([*zip(zs, ys)])
    top, low = Faces(), Faces()
    for (z0, y0), (z1, y1) in zip(q, q[1:]):
        top.poly('steel_blue', [(w + .25, y0, z0), (-w - .25, y0, z0), (-w - .25, y1, z1), (w + .25, y1, z1)], n=unit(np.array([0, z1 - z0, y0 - y1])))
        low.poly('steel_white', [(w + .25, y0 - .07, z0), (-w - .25, y0 - .07, z0), (-w - .25, y1 - .07, z1), (w + .25, y1 - .07, z1)][::-1], .8, n=(0, -1, 0))
    top.box('steel_blue', -w - .25, ys[0] - .13, -1.12, w + .25, ys[0] + .02, -1.09, skip='')
    return g.add(top.geo()).add(low.geo())


@kit('landing', 'como_ferry_ramp', height=10.4, lamps=[[-3.0, 8.0, .2, '#ffe2b0'], [3.0, 8.0, .2, '#ffe2b0']])
def _(p):
    """Berth of the car ferries (Varenna, Bellagio, Menaggio, Cadenabbia): two pale green hoist towers on piers in the
    lake, between them the ramp. The quay edge lies at z = +12, y = 1.4; the ferry lies against z = -3."""
    g, m = Geo(), 'concrete_ferry'
    for s in (-1, 1):
        x, w = s * 4.35, 1.05
        q = box_plan(x - w, -w, x + w, w)
        g.add(weather(slab(x - 1.35, -1.35, x + 1.35, 1.6, -2.4, 1.35, 'concrete_como', .05), waterline))
        if lv() == 2:
            g.add(moulding(q, [(0, 1.35), (0, 10.0)], m))
        else:                                               # courses with a shadow joint every 1.25 m
            prof, y = [(.04, 1.35)], 1.35
            for k in range(6 if lv() == 0 else 0):
                prof += [(.04, y + 1.22), (0, y + 1.23), (0, y + 1.25), (.04, y + 1.26)]
                y += 1.25
            g.add(moulding(q, [*prof, (.04, 10.0)], m))
            for i in range(4):                              # glass bricks under the roof
                g.add(Faces().rect('glass_bricks', .45, 0, 1.65, .85, .055, own=True).geo(wall_frame(q[i], q[(i + 1) % 4], 8.95)))
        e = grow(q, .28)
        g.add(moulding(e, [(0, 0), (0, .22), (-.15, .30)], m, 10.0))
        f = Faces().poly(m, [(a, 10.3, b) for a, b in grow(e, -.15)], n=(0, 1, 0)).poly(m, [(a, 10.0, b) for a, b in e[::-1]], .6, n=(0, -1, 0))
        g.add(f.geo())
        if lv() < 2:                                        # hoist cable, bracket, lamp
            inner = x - s * (w + .02)
            g.add(Faces().box('steel_black', min(inner, inner - s * .5), 8.2, -.25, max(inner, inner - s * .5), 8.65, .25, skip='').geo())
            g.add(rod((inner - s * .4, 8.3, 0), (inner - s * .4, 1.3, 0), .025, 'steel_black', 5, caps=False))
            g.add(bar((x - s * .7, 8.9, 1.1), (x - s * 1.5, 9.1, 1.9), .06, .06, 'steel_grey')).add(Faces().box('steel_grey', x - s * 1.5 - .3, 9.0, 1.75, x - s * 1.5 + .3, 9.12, 2.05, skip='').geo())
    deck_, f = [(-3.4, .72), (-2.4, 1.0), (.4, 1.12), (12.2, 1.42)], Faces()
    for (z0, y0), (z1, y1) in zip(deck_, deck_[1:]):
        for x0, x1, c in ((-2.9, -2.6, 'plain_ramp_yellow'), (-2.6, 2.6, 'metal_grating'), (2.6, 2.9, 'plain_ramp_yellow')):
            f.poly(c, [(x1, y0, z0), (x0, y0, z0), (x0, y1, z1), (x1, y1, z1)], n=(0, 1, 0))
        for s in (-1, 1):
            q = [(s * 2.9, y0 - .45, z0), (s * 2.9, y0 + .06, z0), (s * 2.9, y1 + .06, z1), (s * 2.9, y1 - .45, z1)]
            f.poly('steel_ferry', q if s < 0 else q[::-1], n=(s, 0, 0))
    f.poly('steel_ferry', [(2.9, .30, -3.4), (-2.9, .30, -3.4), (-2.9, .74, -3.4), (2.9, .74, -3.4)], n=(0, 0, -1))
    g.add(f.geo())
    for s in (-1, 1):
        g.add(tube_rail([(s * 3.0, 1.15, 1.6), (s * 3.0, 1.45, 12.)], 1.05, 'steel_ferry', 2.))
    if lv() < 2:
        g.add(bar((-3.2, 2.3, 11.6), (3.0, 2.3, 11.6), .09, .12, 'plain_wood_red')).add(Faces().box('plain_wood_red', -3.6, 1.4, 11.3, -3.1, 2.45, 11.9, skip='d').geo())
    return g


mat('concrete_ferry', '#b7cbb6', .8), mat('steel_ferry', '#5f8470', .55), mat('glass_bricks', '#8fa3a0', .2), mat('plain_ramp_yellow', '#d3a92c', .6)
mat('glass_shelter', '#27343a', .08)
PLACES = ['BELLAGIO', 'VARENNA', 'TREMEZZO', 'LENNO', 'VILLA CARLOTTA', 'CADENABBIA', 'MENAGGIO', 'ISOLA COMACINA', 'SAN GIOVANNI', 'BALBIANELLO']
for _place in PLACES:
    _key = 'como_' + _place.lower().replace(' ', '_')

    @kit('landing' if _place == 'BELLAGIO' else 'signs', f'como_sign_{_place.lower().replace(" ", "_")}', height=3.2, decals={_key: dict(text=_place, colour='#ffffff', back='#1c4a86', font='sans')})
    def _(p, key=_key):
        """Name board of a landing on two posts, white on blue, read from the lake."""
        f, w, m = Faces(), 1.7, 'decal_' + key
        for x in (-w + .2, w - .2):
            f.box('steel_white', x - .04, 0, -.04, x + .04, 2.35, .04, skip='d')
        f.box('steel_white', -w - .03, 2.32, -.045, w + .03, 2.98, .045, skip='')
        for s in (-1, 1):
            f.poly(m, [(-s * w, 2.35, s * .05), (s * w, 2.35, s * .05), (s * w, 2.95, s * .05), (-s * w, 2.95, s * .05)], uv=[(0, 0), (1, 0), (1, 1), (0, 1)])
        return f.geo()


# ---- promenade ---------------------------------------------------------------------------------------

def lamp_post(h=3.6):
    return turned([(.17, 0), (.17, .12), (.12, .18), (.12, .52), (.15, .56), (.075, .72), (.06, 1.0), (.075, 1.04), (.055, 1.10), (.042, h - .25), (.07, h - .2), (.05, h - .1), (.075, h)]
                  if lv() == 0 else [(.15, 0), (.13, .5), (.06, .7), (.045, h)], 'plain_iron', 8)


def globe(r=.21):
    n = 8 if lv() == 0 else 6 if lv() == 1 else 4
    a = np.radians(np.linspace(-70, 90, 6 if lv() == 0 else 4 if lv() == 1 else 3))
    return turned([(max(r * math.cos(t), 1e-4), r + r * math.sin(t)) for t in a], 'light_globe', n if lv() == 0 else n * 2 if lv() == 1 else n * 3, smooth=80)


@kit('promenade', 'como_lamp', height=4.05, lamps=[[0, 3.82, 0, '#ffdca6']])
def _(p):
    g = lamp_post(3.6).add(globe(), move(0, 3.62, 0))
    if lv() < 2:
        g.add(turned([(.10, 3.60), (.12, 3.64), (.09, 3.68)], 'plain_iron', 8)).add(turned([(.07, 4.02), (.02, 4.08), (1e-4, 4.16)], 'plain_iron', 6))
    return g


@kit('promenade', 'como_lamp_double', height=5.6, lamps=[[-.78, 4.55, 0, '#ffdca6'], [.78, 4.55, 0, '#ffdca6']])
def _(p):
    """Two hanging lanterns on scrolled arms (Argegno, Varenna)."""
    g = lamp_post(5.3)
    if lv() < 2:
        g.add(turned([(.05, 5.3), (.02, 5.42), (.04, 5.5), (1e-4, 5.62)], 'plain_iron', 6))
    for s in (-1, 1):
        t = np.radians(np.linspace(180, 0, 9 if lv() == 0 else 5 if lv() == 1 else 3))
        g.add(tube([(s * (.39 + .39 * math.cos(a)), 4.72 + .45 * math.sin(a), 0) for a in t], .022, 'plain_iron', 6 if lv() == 0 else 4, up=(0, 0, 1)))
        shade = [(.05, 4.72), (.09, 4.66), (.27, 4.50), (.27, 4.47)]
        g.add(turned(shade[::-1], 'plain_iron', 9), move(s * .78, 0, 0))
        g.add(turned([(1e-4, 4.38), (.12, 4.42), (.16, 4.49)], 'light_globe', 8), move(s * .78, 0, 0))
        if lv() == 0:
            g.add(turned([(.26, 4.475), (1e-4, 4.49)][::-1], 'plain_marble', 9), move(s * .78, 0, 0))
    return g


@kit('promenade', 'como_bench', height=.45)
def _(p):
    """Stone bench on two scrolled feet."""
    g = slab(-.95, -.23, .95, .23, .36, .46, 'ashlar_pale', .015)
    for x in (-.62, .62):
        g.add(slab(x - .09, -.19, x + .09, .19, 0, .37, 'ashlar_pale', 0))
    if lv() == 0:
        g.add(Faces().poly('ashlar_pale', [(-.95, .36, -.23), (.95, .36, -.23), (.95, .36, .23), (-.95, .36, .23)], .6, n=(0, -1, 0)).geo())
    return g


@kit('promenade', 'como_bench_wood', height=.85)
def _(p):
    """Promenade bench: cast iron ends, painted slats."""
    g, f = Geo(), Faces()
    slats = [(-.18, .45), (-.06, .455), (.06, .45), (.17, .50), (.21, .62), (.25, .74), (.28, .84)]
    for k, (z, y) in enumerate(slats if lv() == 0 else slats[1::2]):
        t = (.05, .012) if k < (3 if lv() == 0 else 1) else (.012, .05)
        f.box('timber_bench', -.9, y - t[1], z - t[0], .9, y + t[1], z + t[0], skip='')
    if lv() < 2:
        for x in (-.72, .72):
            f.box('plain_iron', x - .025, 0, -.2, x + .025, .43, -.15, skip='d').box('plain_iron', x - .025, 0, .17, x + .025, .45, .22, skip='d').box('plain_iron', x - .025, .39, -.2, x + .025, .43, .22, skip='')
    return f.geo()


mat('timber_bench', '#3f5a43', .6)


def crown(r, seed, material='fabric_leaf_sway', squash=1., tufts=70):
    """Leafy ball: a dark core and pointed tufts of leaves that break its outline."""
    k, g = rng(seed), Faces()
    count = tufts if lv() == 0 else tufts // 3 if lv() == 1 else 0
    core = turned([(max(r * c * .86, 1e-4), r * squash * .86 * s) for c, s in ((math.cos(a), math.sin(a)) for a in np.radians(np.linspace(-90, 90, 5)))], material, 8, smooth=100)
    core = weather(core, lambda P, N: (.42 + .22 * N[:, 1:2]) if count else (.62 + .3 * N[:, 1:2]))
    i = np.arange(count) + .5                              # directions spread evenly over the ball
    y, a = 1 - 2 * i / max(count, 1), i * math.pi * (3 - math.sqrt(5))
    for n, (yy, aa) in enumerate(zip(y, a)):
        d = np.array([math.sqrt(1 - yy * yy) * math.cos(aa), yy, math.sqrt(1 - yy * yy) * math.sin(aa)])
        A = unit(np.cross(d, (0, 1, .01)))
        B = np.cross(d, A)
        size = r * k.uniform(.30, .46) * (1 if lv() == 0 else 1.6)
        c = d * [1, squash, 1] * r * .80
        tip = d * [1, squash, 1] * r * k.uniform(1.02, 1.20) + (0, k.uniform(-.06, .1) * r, 0)
        turn = k.uniform(0, 6.28)
        foot = [c + size * (math.cos(turn + q) * A + math.sin(turn + q) * B) for q in (0, 2.1, 4.2)]
        shade = (.62 + .38 * (yy + 1) / 2) * k.uniform(.75, 1.2)
        for q in range(3):
            T = np.array([foot[q], foot[(q + 1) % 3], tip])
            if np.cross(T[1] - T[0], T[2] - T[0]) @ d < 0:
                T = T[::-1]
            m = unit(unit(np.cross(T[1] - T[0], T[2] - T[0])) * .6 + d)
            g.poly(material, T, np.array([1.05, 1, .8]) * shade, T[:, :2], m)
    return core.add(g.geo())


@kit('promenade', 'como_pot_lemon', height=1.95)
def _(p):
    """Lemon tree in a big terracotta pot."""
    r, h = .36, .62
    g = turned([(r * .68, 0), (r * .70, .05), (r * .92, h * .6), (r * .97, h - .12), (r * 1.10, h - .11), (r * 1.12, h - .02), (r * 1.06, h), (r * .92, h), (r * .90, h - .06), (1e-4, h - .06)]
               if lv() == 0 else [(r * .68, 0), (r * 1.05, h), (1e-4, h - .04)], 'plain_terracotta', 12)
    g.add(crown(.48, 3, squash=.92), move(0, 1.42, 0))
    if lv() < 2:
        g.add(rod((0, h - .1, 0), (0, 1.05, 0), .025, 'timber_pole', 5, caps=False))
    if lv() == 0:
        k = rng(6)
        for _ in range(11):
            a, b = k.random() * 2 * math.pi, k.uniform(-.7, .6)
            q = np.array([.47 * math.cos(b) * math.cos(a), 1.42 + .45 * math.sin(b), .47 * math.cos(b) * math.sin(a)])
            g.add(turned([(1e-4, -.05), (.036, 0), (1e-4, .05)], 'plain_lemon', 5, smooth=90), move(*q))
    return weather(g, lambda P, N: 1 - .22 * np.clip(1 - P[:, 1:2] / .25, 0, 1), 'plain_terracotta')


def figure(arm=0, seed=0):
    """Draped figure of 1.75 m: robe, torso, head, one hand raised (arm = 1) or at the hip."""
    n = 10 if lv() == 0 else 6 if lv() == 1 else 4
    rows = [(0, .27, .22, 0, 0), (.25, .24, .20, 0, 0), (.6, .21, .18, .01, -.02), (.92, .205, .165, .03, -.02), (1.08, .155, .125, .035, 0), (1.25, .185, .135, .02, .01), (1.40, .20, .12, .01, .01), (1.47, .10, .085, 0, 0), (1.52, .055, .06, 0, -.01)]
    rows = rows if lv() == 0 else rows[::2] if lv() == 1 else [rows[0], rows[3], rows[6], rows[8]]
    P = np.zeros((len(rows), n, 3))
    for i, (y, a, b, dx, dz) in enumerate(rows):
        for j in range(n):
            t = 2 * math.pi * j / n
            fold = 1 + (.07 * math.sin(5 * t + y * 3 + seed) if y < 1. and lv() == 0 else 0)
            P[i, j] = a * fold * math.cos(t) + dx, y, b * fold * math.sin(t) + dz
    g = patch(P, 'plain_marble', wrap_v=True)
    if (np.einsum('ij,ij->i', g.chunks[0].N, g.chunks[0].P * [1, 0, 1]).mean()) < 0:
        g.chunks[0].N *= -1
        g.chunks[0].F = g.chunks[0].F[:, ::-1]
    head = np.radians(np.linspace(-80, 90, 6 if lv() == 0 else 3))
    g.add(turned([(max(.085 * math.cos(t), 1e-4), .115 * math.sin(t)) for t in head], 'plain_marble', 8 if lv() == 0 else 8, smooth=80), move(.0, 1.63, -.02))
    if lv() < 2:
        r = [.05, .045, .035, .03]
        for s in (-1, 1):
            if arm and s > 0:
                path = [(.17, 1.38, 0), (.33, 1.30, -.06), (.36, 1.52, -.12), (.33, 1.72, -.14)]
            else:
                path = [(s * .18, 1.38, 0), (s * .28, 1.15, .03), (s * .24, .98, -.12), (s * .12, .98, -.17)]
            g.add(tube(path, r, 'plain_marble', 5 if lv() == 0 else 4, caps='flat'))
    return g


for _k in (0, 1):
    @kit('promenade', f'como_statue_{"ab"[_k]}', height=3.2)
    def _(p, k=_k):
        """Garden statue on a panelled plinth."""
        g = pier(.62, 1.25, 'ashlar_pale').add(slab(-.26, -.26, .26, .26, 1.25, 1.35, 'plain_marble', .01))
        g = weather(g.add(figure(k, k * 2), move(0, 1.35, 0)), lambda P, N: 1 - .25 * np.clip(N[:, 1:2], 0, 1) * (P[:, 1:2] > 1.4) - .12 * (np.sin(P[:, :1] * 9 + P[:, 1:2] * 4) > .4))
        return g


@kit('promenade', 'como_vase', height=.8)
def _(p):
    return vase(.34, .80)


# ---- harbour, cafe, lido -----------------------------------------------------------------------------

@kit('harbour', 'como_mole_head', height=2.4)
def _(p):
    """Round head of a harbour mole, 5 m wide. It continues to +z (2.5 m of straight mole)."""
    g, r, h = Geo(), 2.5, 1.7
    n = 12 if lv() == 0 else 8 if lv() == 1 else 5
    arc_ = [(r * math.cos(t), r * math.sin(t) * -1) for t in np.linspace(0, math.pi, n + 1)]
    path = [(r, 2.5), *arc_, (-r, 2.5)]
    ys = [-2.4, .05, .45, h] if lv() < 2 else [-2.4, h]
    g.add(weather(moulding(path, [((h - y) * .08, y) for y in ys], 'stone_lake', closed=False, caps=False), waterline))
    g.add(moulding(path, [(0, h), (.08, h), (.08, h + .16), (.06, h + .18), (-.5, h + .18)] if lv() < 2 else [(0, h + .18)] * 2, 'ashlar_como', closed=False, caps=False)) if lv() < 2 else None
    f = Faces()
    q = [(x * .81, z * .81 if z < 2 else z) for x, z in path] if lv() < 2 else path
    f.poly('stone_paving', [(x, h + .17, z) for x, z in q], n=(0, 1, 0))
    return g.add(f.geo())


mat('stone_paving', '#9c978b', .9)
for _name, _light in (('red', 'light_red'), ('green', 'light_green')):
    @kit('harbour', f'como_light_{_name}', height=5.2, lamps=[[0, 4.85, 0, '#ff3322' if _name == 'red' else '#22ff66']])
    def _(p, light=_light, body='steel_' + _name):
        """Harbour light: tapering post with a lantern."""
        mat('steel_red', '#b3261e', .45), mat('steel_green', '#1e7a43', .45)
        g = turned([(.42, 0), (.42, .18), (.20, .30), (.13, 4.3), (.30, 4.42), (.30, 4.48), (.1, 4.48)], body, 10, smooth=20)
        g.add(turned([(.13, 4.48), (.15, 4.6), (.15, 4.95), (.10, 5.05)], light, 8))
        g.add(turned([(.20, 5.02), (.19, 5.06), (.03, 5.2), (1e-4, 5.22)], body, 8))
        return g


@kit('harbour', 'como_awning_4', height=3.)
def _(p):
    """Shop awning 4 m wide: wall at z = 0, sheet falls to -z. Foot of the wall at y = 0."""
    f, w, m = Faces(), 2., 'fabric_awning_tint'
    a, b = (2.95, 0), (2.25, -1.55)
    n = unit(np.array([0, 1.55, -.7]))
    f.poly(m, [(w, b[0], b[1]), (-w, b[0], b[1]), (-w, a[0], a[1]), (w, a[0], a[1])], uv=[(0, 0), (4, 0), (4, 1.7), (0, 1.7)], n=n)
    f.poly(m, [np.subtract(v, n * .012) for v in ((w, b[0], b[1]), (w, a[0], a[1]), (-w, a[0], a[1]), (-w, b[0], b[1]))], .55, uv=[(0, 0), (0, 1.7), (4, 1.7), (4, 0)], n=-n)
    waves = 16 if lv() == 0 else 1
    for k in range(waves):
        x0, x1 = w - 2 * w * k / waves, w - 2 * w * (k + 1) / waves
        drop = .26 if k % 2 == 0 or waves == 1 else .20
        for s in (1, -1):
            f.poly(m, [(x0, b[0] - drop, b[1] - .006 * s), (x1, b[0] - drop, b[1] - .006 * s), (x1, b[0], b[1] - .006 * s), (x0, b[0], b[1] - .006 * s)][::s], .92 if s > 0 else .6, uv=[(0, 0), (.25, 0), (.25, .26), (0, .26)][::s], n=(0, 0, -s))
    g = f.geo()
    if lv() == 0:
        for x in (-w + .1, w - .1):
            g.add(bar((x, 2.35, 0), (x, 2.27, -1.5), .03, .03, 'steel_grey', caps=False))
    return g


@kit('harbour', 'como_parasol', height=2.7)
def _(p):
    """Square cafe parasol, 3 m."""
    f, m, w = Faces(), 'fabric_parasol_tint', 1.5
    top = (0, 2.75, 0)
    q = [(w, 2.2, -w), (-w, 2.2, -w), (-w, 2.2, w), (w, 2.2, w)]
    for a, b in zip(q, q[1:] + q[:1]):
        f.poly(m, [a, b, top], uv=[(0, 0), (3, 0), (1.5, 1.7)])
        f.poly(m, [np.subtract(v, (0, .015, 0)) for v in (b, a, top)], .5, uv=[(3, 0), (0, 0), (1.5, 1.7)])
        if lv() < 2:
            a2, b2 = (a[0], 2.02, a[2]), (b[0], 2.02, b[2])
            f.poly(m, [a2, b2, b, a], .9), f.poly(m, [np.multiply(v, (.992, 1, .992)) for v in (b2, a2, a, b)], .6)
    g = f.geo().add(rod((0, 0, 0), (0, 2.7, 0), .025, 'plain_wood_white', 6 if lv() == 0 else 4, caps=False))
    if lv() < 2:
        g.add(slab(-.35, -.35, .35, .35, 0, .08, 'concrete_como', .01))
    return g


@kit('harbour', 'como_cafe_table', height=.95)
def _(p):
    """Round table with four chairs."""
    m, g = 'metal_chair', turned([(.02, .02), (.02, .70), (.36, .71), (.37, .73), (.36, .745), (1e-4, .745)], 'plain_marble', 12)
    if lv() < 2:
        g.add(turned([(.22, 0), (.20, .02), (.03, .04)], 'plain_iron', 8))
    f = Faces()
    if lv() < 2:
        f.box(m, -.21, .43, -.21, .21, .46, .21, skip='d')
        f.box(m, -.21, .60 if lv() == 0 else .46, .19, .21, .84, .22, skip='')
        if lv() == 0:
            for x in (-.19, .19):
                for z in (-.19, .19):
                    f.box(m, x - .012, 0, z - .012, x + .012, .84 if z > 0 else .44, z + .012, skip='td')
    else:
        f.box(m, -.21, .40, -.21, .21, .46, .21, skip='d')
    chair = f.geo()
    for a in (20, 110, 200, 290):
        g.add(chair, rot('y', a) @ move(0, 0, .72))
    return g


mat('metal_chair', '#9aa0a2', .45, .7)


@kit('harbour', 'como_cabin', height=2.7)
def _(p):
    """Striped changing cabin of a lido, 1.6 m square, gable roof."""
    f, w, h = Faces(), .8, 2.05
    n = 8 if lv() < 2 else 2
    q = box_plan(-w, -w, w, w)
    g = Geo()
    for i in range(4):
        F = Faces()
        for k in range(n):
            a, b = 2 * w * k / n, 2 * w * (k + 1) / n
            m = ('batten_white', 'batten_blue')[k % 2]
            ya, yb = (h + (.62 * (1 - abs(u - w) / w) if i in (0, 2) else 0) for u in (a, b))
            F.poly(m, [(a, 0, 0), (b, 0, 0), (b, yb, 0), (a, ya, 0)])
        if i == 0 and lv() < 2:
            F.rect('batten_white', .42, .05, 1.18, 1.9, .02, .97).box('plain_iron', 1.06, .95, .02, 1.10, 1.05, .06)
        g.add(F.geo(wall_frame(q[i], q[(i + 1) % 4])))
    e, y = w + .14, h - .05
    for s in (-1, 1):
        n_ = unit(np.array([s * .62, w, 0]))
        P = [(0, h + .66, -e), (0, h + .66, e), (s * e, y, e), (s * e, y, -e)]
        f.poly('batten_white', P if s > 0 else P[::-1], n=n_)
        f.poly('batten_white', [np.subtract(v, (0, .05, 0)) for v in (P[::-1] if s > 0 else P)], .6, n=-n_)
    return g.add(f.geo())


@kit('harbour', 'como_pergola_6', height=3.1)
def _(p):
    """Pergola with six stone columns, 6 x 3 m, chestnut beams."""
    g, f = Geo(), Faces()
    col = turned([(.20, 0), (.20, .10), (.15, .16), (.145, 1.2), (.125, 2.35), (.17, 2.42), (.17, 2.5)] if lv() == 0 else [(.17, 0), (.13, 2.5)], 'ashlar_pale', 10)
    for x in (-2.8, 0, 2.8):
        for z in (-1.35, 1.35):
            g.add(col, move(x, 0, z))
            if lv() == 0:
                f.box('ashlar_pale', x - .2, 2.5, z - .2, x + .2, 2.58, z + .2, skip='')
    for z in (-1.35, 1.35):
        f.box('timber_beam', -3.0, 2.56, z - .08, 3.0, 2.76, z + .08, skip='')
    if lv() < 2:
        for x in np.linspace(-2.9, 2.9, 9 if lv() == 0 else 5):
            f.box('timber_beam', x - .05, 2.76, -1.75, x + .05, 2.88, 1.75, skip='')
    return g.add(f.geo())


def tufts(points, size, seed, material='fabric_leaf_sway', hang=0.):
    """Loose pointed leaf tufts at points, light on top, dark below. hang: how far the tips droop."""
    k, g = rng(seed), Faces()
    top = points[:, 1].max()
    for c in points:
        d = unit(np.array([k.normal() * .6, 1. - 2 * hang * k.random(), k.normal() * .6]))
        A = unit(np.cross(d, (1, .3, .1)))
        B, r, turn = np.cross(d, A), size * k.uniform(.7, 1.3), k.uniform(0, 6.28)
        foot = [c + r * (math.cos(turn + q) * A + math.sin(turn + q) * B) for q in (0, 2.1, 4.2)]
        shade = np.clip(1 - (top - c[1]) * .9, .4, 1) * k.uniform(.7, 1.15)
        for q in range(3):
            T = np.array([foot[q], foot[(q + 1) % 3], c + d * r * .8])
            n = np.cross(T[1] - T[0], T[2] - T[0])
            T, n = (T, n) if n @ d > 0 else (T[::-1], -n)
            g.poly(material, T, np.array([1.05, 1, .8]) * shade, T[:, [0, 2]], unit(unit(n) * .6 + d))
    return g.geo()


@kit('harbour', 'como_pergola_leaves_6', height=3.3)
def _(p):
    """Vine or wisteria on the pergola: a loose roof of leaves with ends that hang over the beams."""
    k, n = rng(21), (330, 90, 24)[lv()]
    x, z = k.uniform(-3.1, 3.1, n), k.uniform(-1.9, 1.9, n)
    edge = np.clip((np.abs(z) - 1.4) / .5, 0, 1)
    y = 2.98 + .12 * np.sin(x * 2.1) * np.cos(z * 1.7) + k.normal(size=n) * .06 - edge * k.random(n) * .5
    return tufts(np.stack([x, y, z], 1), (.20, .36, .75)[lv()], 22, hang=.35)


# ---- roofs and towers for the houses of the generator ------------------------------------------------

@kit('roof', 'como_chimney_a', height=1.7)
def _(p):
    """Plastered stack with a tile hat on four little posts."""
    g = slab(-.32, -.28, .32, .28, -.8, 1.05, 'stucco_grey', 0)
    if lv() < 2:
        g.add(slab(-.38, -.34, .38, .34, 1.05, 1.13, 'ashlar_como', .01))
        f = Faces()
        for x in (-.28, .28):
            for z in (-.24, .24):
                f.box('brick_como', x - .06, 1.13, z - .06, x + .06, 1.36, z + .06, skip='td')
        g.add(f.geo())
    return g.add(roof(box_plan(-.36, -.32, .36, .32), 1.36 if lv() < 2 else 1.1, .55, .06, 'tile_old', edge=.03, caps=False))


mat('brick_como', '#97593f', .88)


@kit('roof', 'como_chimney_b', height=1.5)
def _(p):
    """Brick stack with a stone slab laid on edge bricks, two flues."""
    g = slab(-.55, -.27, .55, .27, -.8, .95, 'brick_como', 0)
    if lv() < 2:
        g.add(slab(-.62, -.34, .62, .34, .95, 1.03, 'brick_como', .01))
        for x in (-.5, 0, .5):
            g.add(slab(x - .06, -.24, x + .06, .24, 1.03, 1.27, 'brick_como', 0))
    return g.add(slab(-.62, -.36, .62, .36, 1.27 if lv() < 2 else .95, 1.34, 'ashlar_como', .01))


@kit('roof', 'como_chimney_c', height=2.2)
def _(p):
    """Round villa chimney with a flared pot."""
    g = slab(-.26, -.26, .26, .26, -.8, .7, 'stucco_grey', 0)
    return g.add(turned([(.20, .7), (.17, .8), (.16, 1.45), (.25, 1.62), (.27, 1.80), (.22, 1.80), (.18, 1.7), (1e-4, 1.7)] if lv() == 0 else [(.18, .7), (.16, 1.4), (.26, 1.7), (.26, 1.8), (1e-4, 1.8)], 'plain_terracotta', 10))


@kit('roof', 'como_dormer', height=1.7)
def _(p):
    """Gabled dormer, front at z = -1, for a roof of 20 to 25 degrees. y = 0: roof surface at the front."""
    w, h, g = .72, 1.05, Geo()
    g.add(wall((w, -1), (-w, -1), -.3, h, 'stucco_cream', [hole(w, .45, .8, .82, panes=(2, 2), shut=None, band=.09)], base=-9, eaves=False))
    for a, b in (((-w, -1), (-w, 1.6)), ((w, 1.6), (w, -1))):
        g.add(wall(a, b, -.3, h, 'stucco_cream', base=-9, eaves=False))
    g.add(gable_wall((w, -1), (-w, -1), h, .36, 'stucco_cream'))
    return g.add(roof(box_plan(-w, -1, w, 1.9), h, .5, .18, 'tile_old', gables=(0, 2), edge=.05, verge=.16))


@kit('roof', 'como_loggia_3', height=4.4)
def _(p):
    """Open loggia of three round arches, 7.4 x 3.2 m, to stand on a terrace or a roof."""
    w, d, h, g = 3.7, 1.6, 3.7, Geo()
    us = axes(3, 2 * w, 1.35)
    q = box_plan(-w, -d, w, d)
    arches = [hole(u, .9, 1.75, 2.35, kind='open', arch=1, depth=.42, band=.14, out=.03) for u in us]
    g.add(house(q, 0, h, 'stucco_yellow', {0: arches, 1: [hole(d, .9, 1.75, 2.35, kind='open', arch=1, depth=.42, band=.14)], 3: [hole(d, .9, 1.75, 2.35, kind='open', arch=1, depth=.42, band=.14)]}, cornice=CORNICE_SMALL, plinth=.35))
    f = Faces()
    if lv() < 2:                                            # inside: floor, back wall, ceiling, inner faces of the front
        i = .42
        f.poly('stucco_yellow', [(w - i, .1, d - i), (-w + i, .1, d - i), (-w + i, h - .1, d - i), (w - i, h - .1, d - i)], .8, n=(0, 0, -1))
        f.poly('stucco_white', [(w - i, h - .15, -d + i), (-w + i, h - .15, -d + i), (-w + i, h - .15, d - i), (w - i, h - .15, d - i)], .75, n=(0, -1, 0))
        f.poly('ashlar_como', [(w - i, .1, -d + i), (-w + i, .1, -d + i), (-w + i, .1, d - i), (w - i, .1, d - i)], n=(0, 1, 0))
    g.add(f.geo())
    return g.add(roof(q, h, .36, .4))


# ---- bell towers -------------------------------------------------------------------------------------

def bells(y, r=.42, across=1.6):
    """Bell on its beam."""
    g = Faces().box('timber_beam', -across / 2, y + r * 1.75, -.09, across / 2, y + r * 1.75 + .16, .09, skip='').geo()
    return g.add(turned([(r, y), (r * .93, y + .05), (r * .62, y + r * .7), (r * .5, y + r * 1.3), (r * .3, y + r * 1.65), (1e-4, y + r * 1.72)] if lv() == 0 else [(r, y), (r * .5, y + r * 1.2), (1e-4, y + r * 1.7)], 'plain_bronze', 10))


def shaft(half, y0, y1, material, sides=None, **kw):
    return house(box_plan(-half, -half, half, half), y0, y1, material, sides or {}, **kw)


def cross(y, h=1.2, material='plain_iron'):
    f = Faces().box(material, -.03, y, -.03, .03, y + h, .03, skip='d').box(material, -h * .28, y + h * .62, -.025, h * .28, y + h * .62 + .055, .025, skip='')
    return f.geo()


@kit('towers', 'como_tower_romanesque', height=27.)
def _(p):
    """Comacine tower of grey stone: blind panels with little round arches, paired openings with a column, pyramid roof."""
    s, m, g = 2.3, 'stone_tower', Geo()
    floors = [(0, 6.2, 0), (6.2, 10.4, 0), (10.4, 14.4, 1), (14.4, 18.4, 2), (18.4, 22.6, 3)]
    g.add(shaft(s + .12, -1, 1.2, 'ashlar_como', eaves=False))
    for y0, y1, kind in floors:
        h, holes_ = y1 - y0, []
        if kind == 1:
            holes_ = [hole(s, 1.3, .42, 1.7, kind='dark', arch=1, depth=.5)]
        elif kind == 2:
            holes_ = [hole(s, 1.0, .95, 2.2, kind='dark', arch=1, depth=.5)]
        elif kind == 3:
            holes_ = [hole(s - .62, .8, .98, 2.5, kind='open', arch=1, depth=.55), hole(s + .62, .8, .98, 2.5, kind='open', arch=1, depth=.55)]
        g.add(shaft(s, y0, y1, m, {i: holes_ for i in range(4)}, eaves=False, base=-9) if False else house(box_plan(-s, -s, s, s), y0, y1, m, {i: holes_ for i in range(4)}, eaves=False))
        if lv() < 2:                                        # corner strips and a cornice of little arches
            q = box_plan(-s, -s, s, s)
            for i in range(4):
                f = Faces()
                f.box(m, 0, .02, 0, .42, h, .10, skip='bd').box(m, 2 * s - .42, .02, 0, 2 * s, h, .10, skip='bd')
                f.box(m, .42, h - .34, 0, 2 * s - .42, h, .10, skip='blr')
                if lv() == 0:
                    n = 7
                    w = (2 * s - .84) / n
                    for k in range(n):
                        u = .42 + (k + .5) * w
                        for a in (-1, 1):                    # hanging arches as little corbels
                            f.poly(m, [(u + a * w / 2, h - .62, .10), (u + a * w * .28, h - .34, .10), (u + a * w / 2, h - .34, .10)][::a], n=(0, 0, 1))
                g.add(f.geo(wall_frame(q[i], q[(i + 1) % 4], y0)))
            g.add(moulding(q, [(.10, -.10), (.17, -.04), (.17, .06), (0, .12)], 'ashlar_como', y1))
    top = 22.6
    if lv() < 2:
        for a in (0, 90, 180, 270):                         # middle columns of the paired openings
            g.add(turned([(.13, 19.2), (.09, 19.35), (.09, 20.6), (.16, 20.8), (.16, 20.9)], 'ashlar_pale', 7), rot('y', a) @ move(0, 0, -s + .28))
        g.add(bells(19.9, .5, 3.4))
        f = Faces()
        f.poly('stone_dark', [(s, 19.1, -s), (-s, 19.1, -s), (-s, 19.1, s), (s, 19.1, s)], .6, n=(0, 1, 0))
        f.poly('timber_beam', [(s, top - .05, -s), (-s, top - .05, -s), (-s, top - .05, s), (s, top - .05, s)], .4, n=(0, -1, 0))
        g.add(f.geo())
    r = roof(box_plan(-s, -s, s, s), top + .1, .62, .30, 'shingle_slate', edge=.08)
    return g.add(r).add(cross(r.top - .05))


mat('stone_tower', '#948d7e', .92)


def octagon(r, a0=22.5):
    """Eight corners from left to right as seen from outside, flat side to the front."""
    return np.array([(r * math.cos(t), r * math.sin(t)) for t in np.radians(a0 - np.arange(8) * 45. - 90)])


@kit('towers', 'como_tower_baroque', height=33.)
def _(p):
    """Plastered tower with pilasters, clock, open belfry, cornice and an onion of copper."""
    s, m, t, g = 2.4, 'stucco_yellow', 'stucco_trim', Geo()
    q = box_plan(-s, -s, s, s)
    g.add(house(q, -1, 15.5, m, {i: [hole(s, 5.5 + 1, .5, 1.1, kind='dark', depth=.35)] for i in range(4)}, plinth=1.8, eaves=False))
    if lv() < 2:
        for i in range(4):
            f = Faces()
            for a in (0, 2 * s - .7):
                f.box(t, a, 1.8, 0, a + .7, 16.5, .09, skip='bd')
            f.box(t, .7, 15.6, 0, 2 * s - .7, 16.5, .06, skip='blr')
            g.add(f.geo(wall_frame(q[i], q[(i + 1) % 4], -1)))
            dial = [(s + .95 * math.cos(k), 13.4 + .95 * math.sin(k), .06) for k in np.radians(np.arange(0, 360, 30 if lv() == 0 else 60))]
            d = Faces().poly('plain_marble', dial, uv=[(a, b) for a, b, _ in dial])
            if lv() == 0:
                for ang, r, w in ((60, .72, .035), (-20, .5, .05)):
                    c, e = math.cos(math.radians(ang)), math.sin(math.radians(ang))
                    d.poly('plain_iron', [(s + e * w, 13.4 - c * w, .075), (s + c * r, 13.4 + e * r, .075), (s - e * w, 13.4 + c * w, .075)])
            g.add(d.geo(wall_frame(q[i], q[(i + 1) % 4], 0)))
    g.add(moulding(q, simple(CORNICE), t, 15.9))
    b0, b1, b = 15.9, 21.3, s - .15
    qb = box_plan(-b, -b, b, b)
    g.add(house(qb, b0, b1, m, {i: [hole(b, .9, 1.55, 3.6, kind='open', arch=1, depth=.6, band=.22, out=.05, key=True)] for i in range(4)}, eaves=False))
    if lv() < 2:
        for i in range(4):
            f = Faces()
            for a in (.05, 2 * b - .65):
                f.box(t, a, .1, 0, a + .6, b1 - b0, .10, skip='bd')
            g.add(f.geo(wall_frame(qb[i], qb[(i + 1) % 4], b0)))
        g.add(bells(b0 + 1.7, .55, 3.2))
        f = Faces().poly('stone_dark', [(b, b0 + .9, -b), (-b, b0 + .9, -b), (-b, b0 + .9, b), (b, b0 + .9, b)], .6, n=(0, 1, 0))
        g.add(f.poly('stucco_white', [(b, b1 - .1, -b), (-b, b1 - .1, -b), (-b, b1 - .1, b), (b, b1 - .1, b)], .4, n=(0, -1, 0)).geo())
    g.add(moulding(qb, simple(CORNICE), t, b1 + .4))
    e = grow(qb, .34)
    g.add(Faces().poly('metal_copper', [(x, b1 + .4, z) for x, z in e], n=(0, 1, 0)).geo())
    prof = [(1.75, b1 + .4), (1.70, b1 + 1.3), (1.95, b1 + 2.0), (1.80, b1 + 2.9), (1.05, b1 + 3.9), (.42, b1 + 4.7), (.38, b1 + 5.2), (.55, b1 + 5.5), (.30, b1 + 6.2), (.06, b1 + 7.0), (1e-4, b1 + 7.0)]
    g.add(turned(prof if lv() < 2 else prof[::2] + [prof[-1]], 'metal_copper', 16, smooth=50) if lv() == 0 else lathe(prof if lv() == 1 else prof[::2] + [prof[-1]], 'metal_copper', 8 if lv() == 1 else 6, smooth=50).moved(UP))
    return g.add(ball_on(.16, 'plain_gold', 8), move(0, b1 + 6.95, 0)).add(cross(b1 + 7.25, 1.3))


@kit('towers', 'como_tower_slim', height=21.)
def _(p):
    """Small old tower of a hamlet: rendered stone, one round opening per side, low stone roof."""
    s, m, g = 1.45, 'stucco_grey', Geo()
    q = box_plan(-s, -s, s, s)
    g.add(house(q, -1, 13.6, m, {0: [hole(s, 7, .3, .9, kind='dark', depth=.4)], 2: [hole(s, 7, .3, .9, kind='dark', depth=.4)]}, eaves=False, plinth=1.3))
    g.add(moulding(q, simple([(0, -.12), (.10, -.06), (.10, .06), (0, .10)]), 'ashlar_como', 13.6))
    g.add(house(q, 13.6, 17.6, m, {i: [hole(s, .9, 1.05, 2.2, kind='open', arch=1, depth=.42)] for i in range(4)}, eaves=False))
    if lv() < 2:
        g.add(bells(15.2, .38, 2.4))
        f = Faces().poly('stone_dark', [(s, 14.5, -s), (-s, 14.5, -s), (-s, 14.5, s), (s, 14.5, s)], .6, n=(0, 1, 0))
        g.add(f.poly('timber_beam', [(s, 17.5, -s), (-s, 17.5, -s), (-s, 17.5, s), (s, 17.5, s)], .4, n=(0, -1, 0)).geo())
    g.add(moulding(q, simple(CORNICE_SMALL), 'ashlar_como', 17.75))
    r = roof(q, 17.75, .75, .28, 'shingle_slate', edge=.07)
    return g.add(r).add(cross(r.top - .05, .9))


@kit('roof', 'como_shutters', height=1.9)
def _(p):
    """A pair of open louvred shutters for a window of 1.1 m, colour of the instance. Wall at z = 0, sill at y = 0."""
    f, h = Faces(), 1.9
    for u in (.57, -1.11):
        f.rect('siding_shutter_tint', -u - .54, 0, -u, h, .05, own=True, k=3.)
        if lv() < 2:
            f.box('siding_shutter_tint', -u - .54, 0, .01, -u, h, .05, skip='bf', c=.7)
    return f.geo(rot('y', 180))


mat('siding_shutter_tint', '#e6e6e2', .6)


# ---- pictures ----------------------------------------------------------------------------------------

def _land(y, z0=.5, depth=60., wide=120.):
    """Ground behind a wall, for the pictures only."""
    p = part('land')
    p.add(Faces().poly('gravel_land', [(wide, y, z0), (-wide, y, z0), (-wide, y, depth), (wide, y, depth)], n=(0, 1, 0)).geo())
    return p


mat('gravel_land', '#b3aa98', .95)
# scene: (land height or None, [(part, x, y, z, turn in degrees)], camera, look, fov)
SCENES = {
    'shore': (2.2, [('como_wall_stone_22', 0, 0, 0, 0), ('como_wall_stone_22', -6, 0, 0, 0), ('como_wall_stone_22', 6, 0, 0, 0), ('como_stairs_front', 12, 0, 0, 0), ('como_stairs_side', -12, 0, 0, 0),
                    ('como_wall_plaster_22', 18, 0, 0, 0), ('como_wall_plaster_22', -18, 0, 0, 0), ('como_balustrade_6', 6, 2.36, .22, 0), ('como_balustrade_6', 0, 2.36, .22, 0), ('como_balustrade_post', 9, 2.36, .22, 0),
                    ('como_railing_6', -6, 2.36, .22, 0), ('como_gate', 12, 2.2, 5.4, 0), ('como_lamp', -3.4, 2.2, 1.3, 0), ('como_lamp_double', -9, 2.2, 1.5, 0), ('como_bench', 1, 2.2, 1.6, 0), ('como_pot_lemon', 4, 2.2, 1.3, 0),
                    ('como_pot_lemon', 8, 2.2, 1.3, 0), ('como_statue_a', -1.2, 2.2, 2, 0), ('como_statue_b', 16.5, 2.2, 1.2, 0), ('como_railing_6', -18, 2.33, .2, 0), ('como_pole_striped_red', 9.2, 0, -2.4, 0), ('como_pole_striped_red', 14.8, 0, -2.4, 0)],
              (-7, 1.7, -17), (1, 1.9, 0), 52),
    'boats': (3.4, [('como_boathouse_2', 0, 0, 0, 0), ('como_wall_stone_34', -7.5, 0, 0, 0), ('como_boathouse_1c', 7.5, 0, 0, 0), ('como_boathouse_1', 13.5, 0, 0, 0), ('como_jetty_wood', -8, 0, 0, 0), ('como_jetty_stone', -14, 0, 0, 0),
                    ('como_wall_stone_34', -13.5, 0, 0, 0), ('como_pole_wood', -10, 0, -6, 0), ('como_poles_three', 10.5, 0, -5, 0), ('como_pergola_6', 1, 3.4, 3, 0), ('como_pergola_leaves_6', 1, 3.4, 3, 0), ('como_parasol', -6, 3.4, 2.5, 0),
                    ('como_cafe_table', -6, 3.4, 2.5, 0), ('como_railing_6', 0, 3.56, .2, 0), ('como_railing_6', 6, 3.56, .2, 0)],
              (-4, 1.6, -21), (0, 2.2, 0), 50),
    'landing': (1.25, [('como_landing', 0, 0, -9.5, 0), ('como_landing_shelter', -5, 1.25, 2.2, 0), ('como_sign_bellagio', 5, 1.25, 1.6, 0), ('como_wall_stone_12', 6, 0, 0, 0), ('como_wall_stone_12', 0, 0, 0, 0), ('como_wall_stone_12', -6, 0, 0, 0), ('como_wall_stone_12', 12, 0, 0, 0),
                       ('como_wall_stone_12', -12, 0, 0, 0), ('como_pole_white', 11, 0, -10, 0), ('como_pole_white', 14, 0, -9, 180), ('como_lamp_double', 1.8, 1.25, 1.5, 0), ('como_light_red', -11, 1.25, 1.5, 0), ('como_cabin', 9, 1.25, 3, 0), ('como_cabin', 10.9, 1.25, 3, 0)],
                (-9, 2.0, -27), (0, 1.8, -5), 40),
    'ferry': (1.4, [('como_ferry_ramp', 0, 0, -12, 0), ('como_wall_stone_12', 6, 0, 0, 0), ('como_wall_stone_12', 0, 0, 0, 0), ('como_wall_stone_12', -6, 0, 0, 0), ('como_wall_stone_12', 12, 0, 0, 0), ('como_wall_stone_12', -12, 0, 0, 0), ('como_pole_white', 9, 0, -17, 0)],
              (-13, 2.2, -31), (0, 4.0, -8), 40),
    'roofs': (0, [('como_chimney_a', 6, .8, 0, 20), ('como_chimney_b', 3.6, .8, 0, 20), ('como_chimney_c', 1.4, .8, 0, 20), ('como_dormer', -1.2, .3, 0, 20), ('como_loggia_3', -7.5, 0, 0, 15), ('como_shutters', 8.6, .8, 0, 10), ('como_awning_4', 11.5, 0, 0, 10)],
              (2, 2.6, -19), (1.5, 1.6, 0), 48),
    'towers': (0, [('como_tower_romanesque', 11, 0, 0, 25), ('como_tower_baroque', 0, 0, 0, 25), ('como_tower_slim', -10, 0, 0, 25)], (4, 4, -52), (0.5, 15, 0), 42)}


def look(name, n=0, size=(1500, 840), samples=48):
    """A scene from the parts, in the evening sun. n: the level to look at."""
    y, rows, pos, target, fov = SCENES[name]
    done, items = {}, [(_land(y), np.eye(4))]
    for kind, x, h, z, turn in rows:
        if kind not in done:
            p = PARTS[kind]()
            bake_part(p, 24)
            q = part(kind)
            q.chunks, q.wires = (p.levels[n].chunks if n else p.chunks), p.wires
            done[kind] = q
        items.append((done[kind], move(x, h, z) @ rot('y', turn)))
    water = name not in ('roofs', 'towers')
    shot(f'../structures-como/kit-{name}{"-lod%d" % n if n else ""}', items if water else items[1:], {'pos': pos, 'look': target, 'fov': fov}, size=size, on='water' if water else 'ground', sun=(318, 16), samples=samples)


# ---- run ---------------------------------------------------------------------------------------------

if __name__ == '__main__':
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    if args[:1] == ['look']:
        for a in args[1:] or SCENES:
            name, _, n = a.partition(':')
            look(name, int(n or 0))
    else:
        parts = [build() for build in PARTS.values()]
        for p in parts:
            print(f'{p.name:28} {p.tris():6} {p.levels[1].tris():6} {p.levels[2].tris():5}')
        export('como_kit', parts, max_kb=350)

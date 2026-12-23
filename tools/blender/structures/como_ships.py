"""Ships of Lake Como: car ferry, motor vessel, hydrofoil, taxi launch, lucia, moored boats -> assets/structures/como_ships.bin

    node tools/blender/run.mjs tools/blender/structures/como_ships.py                    builds and packs
    node tools/blender/run.mjs tools/blender/structures/como_ships.py -- look ferry      a picture (LOOKS)

Bow at -z, y = 0 is the waterline, x to starboard. Profiles were measured in side views (design/log/structures-como.md):
Ghisallo at Menaggio, A. Manzoni at Bellagio, Voloire at Como. Published lengths set the scale.
"""
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from como_arch import *  # noqa: E402,F403
from st import Geo, chunk, unit  # noqa: E402

PARTS = {}
for _name, _colour, *_r in (
        ('plain_ship_white', '#e6e8e4', .35), ('plain_ship_blue', '#131d47', .35), ('plain_ship_black', '#15171b', .45), ('plain_ship_red', '#8e2a24', .6),
        ('plain_ship_sky', '#2c5fa8', .35), ('plain_ship_green', '#3d6246', .7), ('plain_deck', '#7b827f', .8), ('plain_deck_green', '#4c6a55', .8), ('plain_orange', '#cf4f28', .5),
        ('plain_jackets', '#bb5a62', .7), ('glass_ship', '#17252b', .07), ('metal_rail', '#c9cdcc', .4, .6), ('plain_shadow', '#1b1d20', .9), ('plain_foil', '#1d4a52', .45),
        ('plain_mahogany', '#4b1f0f', .16), ('timber_teak', '#a98a5e', .7), ('plain_seat', '#e8e2d2', .6), ('fabric_cover_tint', '#e4e2da', .8),
        ('plain_boat_tint', '#f0efea', .3), ('plain_boat_inside', '#d8d5c9', .6), ('timber_boat', '#8a6338', .55), ('plain_motor', '#1f2226', .35), ('plain_car_a', '#8f1d1f', .25),
        ('plain_car_b', '#b9bec2', .25), ('plain_car_c', '#23364f', .25), ('plain_rubber', '#1a1a1b', .9), ('light_nav', '#fff1d6', .3), ('fabric_net', '#5f7f78', .95),
        ('fabric_flag_green_sway', '#1f7a43'), ('fabric_flag_white_sway', '#ecebe4'), ('fabric_flag_red_sway', '#c3302b')):
    mat(_name, _colour, *_r)


def ship(name, **extras):
    def add(build):
        PARTS[name] = lambda: made(name, lambda p: weather(build(p), worn, 'plain_ship_white'), floor=0., **{'float': True, **extras})
        return build
    return add


def worn(P, N):
    """White paint in use: a little darker towards every edge near the water, slow uneven shade along the ship."""
    slow = .97 + .03 * np.sin(P[:, 2:3] * .7 + P[:, 1:2] * 1.9)
    return slow * (1 - .10 * np.clip(1 - (P[:, 1:2] - 1.) / 1.2, 0, 1)) * np.array([[1., .992, .975]])


# ---- parts of ships ----------------------------------------------------------------------------------

def facing(q, n):
    """The points of a face in the order that makes it look along n."""
    q = [np.asarray(p, float) for p in q]
    return q if np.cross(q[1] - q[0], q[2] - q[0]) @ np.asarray(n, float) >= 0 else q[::-1]


def hull(stations, bands):
    """Skin of a hull from stations [(z, [(x, y), ...])], starboard points from the keel up, bow first. A point may
    carry its own shift along z (x, y, dz) for a raked stem.
    bands: [(material, first row, last row)], the colour changes sharply between them. Returns Geo and the points."""
    step = (1, 2, 4)[lv()]
    keep = list(range(0, len(stations), step))
    keep += [len(stations) - 1] if keep[-1] != len(stations) - 1 else []
    P = np.array([[(q[0], q[1], stations[i][0] + (q[2] if len(q) > 2 else 0)) for q in stations[i][1]] for i in keep], float)
    g = Geo()
    for material, a, b in bands:
        side = patch(P[:, a:b + 1], material)
        c = side.chunks[0]
        if np.einsum('ij,ij->i', c.N, c.P * [1, 0, 0]).mean() < 0:
            c.N, c.F = -c.N, c.F[:, ::-1]
        c.uv = c.P[:, [2, 1]].copy()
        g.add(side).add(side.mirrored())
        f = Faces()
        for k, s in ((0, -1), (-1, 1)):                     # flat plates at bow and stern
            for i in range(a, b):
                A, B = P[k][i], P[k][i + 1]
                if max(A[0], B[0]) > .02:
                    q = [A, B, B * [-1, 1, 1], A * [-1, 1, 1]] if A[0] > .001 else [A, B, B * [-1, 1, 1]]
                    f.poly(material, facing(q, (0, 0, s)), n=(0, 0, s))
        g.add(f.geo())
    return g, P


def deck(P, row, material, y=0., z0=-1e9, z1=1e9):
    """Deck from side to side at one row of the hull points, between two stations."""
    f = Faces()
    for a, b in zip(P, P[1:]):
        A, B = a[row], b[row]
        if A[2] >= z0 - 1e-6 and B[2] <= z1 + 1e-6 and max(A[0], B[0]) > .01:
            q = [(A[0], A[1] + y, A[2]), (-A[0], A[1] + y, A[2]), (-B[0], B[1] + y, B[2]), (B[0], B[1] + y, B[2])]
            f.poly(material, facing(q if A[0] > .01 else q[1:], (0, 1, 0)), n=(0, 1, 0))
    return f.geo()


def well(P, row, y, material, inset=.12, side_mat='plain_ship_white', flare=1., z0=-1e9, z1=1e9):
    """Floor lower than the gunwale and the inner sides. flare: width of the floor against the gunwale."""
    f = Faces()
    for a, b in zip(P, P[1:]):
        A, B = a[row], b[row]
        if A[2] < z0 - 1e-6 or B[2] > z1 + 1e-6:
            continue
        xa, xb = max(A[0] - inset, 0.), max(B[0] - inset, 0.)
        if xb < .02:
            continue
        ya, yb = min(y, A[1] - .02), min(y, B[1] - .02)
        q = [(xa * flare, ya, A[2]), (-xa * flare, ya, A[2]), (-xb * flare, yb, B[2]), (xb * flare, yb, B[2])]
        f.poly(material, facing(q if xa > .01 else q[1:], (0, 1, 0)), n=(0, 1, 0))
        for s in (-1, 1):
            q = [(s * xa * flare, ya, A[2]), (s * xb * flare, yb, B[2]), (s * xb, B[1], B[2]), (s * xa, A[1], A[2])]
            q = q if xa > .01 else [q[0], q[1], q[2]]
            q = facing(q, (-s, .2, 0))
            f.poly(side_mat, q, .82)
            if inset > .01 and xa > .01:                    # the gunwale itself
                f.poly(side_mat, facing([(s * xa, A[1], A[2]), (s * xb, B[1], B[2]), (s * B[0], B[1], B[2]), (s * A[0], A[1], A[2])], (0, 1, 0)), n=(0, 1, 0))
    return f.geo()


def tier(outline_, y0, y1, material, rake=0., panes=None, glass='glass_ship', roof_=None):
    """One storey of a superstructure on any outline. rake: metres the walls lean in per metre of height (one, or one per
    side). panes: {side: [(u0, u1, v0, v1, slant0, slant1), ...]} windows flush with the wall, v = height above the water,
    slants move their two upper corners."""
    p = ring(outline_)
    h, lean = y1 - y0, np.broadcast_to(np.asarray(rake, float), (len(p),))
    q = grow(p, -lean * h)
    f = Faces()
    for i in range(len(p)):
        k = (i + 1) % len(p)
        a, b, c, d = (p[i][0], y0, p[i][1]), (p[k][0], y0, p[k][1]), (q[k][0], y1, q[k][1]), (q[i][0], y1, q[i][1])
        L, n = math.dist(p[i], p[k]), unit(np.cross(np.subtract(b, a), np.subtract(d, a)))
        f.poly(material, [a, b, c, d], uv=[(0, y0), (L, y0), (L, y1), (0, y1)], n=n)
        row = (panes or {}).get(i, ())
        for u0, u1, v0, v1, *s in _band(row) if lv() == 2 else row:
            s0, s1 = (*s, 0, 0)[:2]
            e = np.subtract(b, a) / L
            up = np.array([e[2] * lean[i], 1, -e[0] * lean[i]])     # upwards in the leaning wall
            spot = [a + e * u + up * (v - y0) + n * .012 for u, v in ((u0, v0), (u1, v0), (u1 + s1, v1), (u0 + s0, v1))]
            f.poly(glass, spot, uv=[(0, 0), (u1 - u0, 0), (u1 - u0, v1 - v0), (0, v1 - v0)], n=n)
    return f.geo().add(_lid(q, y1, roof_ or material))


def _band(panes):
    """Far away a row of windows becomes one dark strip, lower by the bars between them."""
    if not panes:
        return ()
    v0, v1 = min(p[2] for p in panes), max(p[3] for p in panes)
    return [(min(p[0] for p in panes), max(p[1] for p in panes), v0, v0 + (v1 - v0) * .85)]


def _lid(q, y, material, up=1):
    V, F = fill([q])
    return chunk(material, np.stack([V[:, 0], np.full(len(V), y), V[:, 1]], 1), np.tile([0, up, 0], (len(V), 1)), V, F)


def panes_row(u0, u1, v0, v1, count, gap=.12, slant=(0, 0)):
    """Windows of equal width between u0 and u1. slant: lean of the two ends."""
    w = (u1 - u0 - gap * (count - 1)) / count
    return [(u0 + k * (w + gap), u0 + k * (w + gap) + w, v0, v1, slant[0] if k == 0 else 0, slant[1] if k == count - 1 else 0) for k in range(count)]


def flipped(row, n):
    """The same windows on the other side of the ship, where u runs the other way."""
    return [(n - b, n - a, v0, v1, -(t[1] if len(t) > 1 else 0), -(t[0] if t else 0)) for a, b, v0, v1, *t in row]


def plate(points, half, material, thick=.10, both=True):
    """Wall in a plane along the ship from (z, y) points, outer face at x = half."""
    q = np.asarray(points, float)
    V, F = fill([q])
    g, f = Geo(), Faces()
    for s, x in ((1, half), (-1, half - thick)):
        g.add(chunk(material, np.stack([np.full(len(V), x), V[:, 1], V[:, 0]], 1), np.tile([s, 0, 0], (len(V), 1)), V, F))
    ccw = np.sum(q[:, 0] * np.roll(q[:, 1], -1) - np.roll(q[:, 0], -1) * q[:, 1]) > 0
    for a, b in zip(q, np.roll(q, -1, 0)):
        d = b - a
        n = unit(np.array([0, -d[0], d[1]]) * (1 if ccw else -1))
        f.poly(material, facing([(half, a[1], a[0]), (half, b[1], b[0]), (half - thick, b[1], b[0]), (half - thick, a[1], a[0])], n), n=n)
    g.add(f.geo())
    return g.add(g.mirrored()) if both else g


def pane(f, q, x, s, material='glass_ship'):
    """Window in a side wall at x from (z, y) points. s: +1 starboard, -1 port."""
    P = np.array(facing([(x + s * .012, y, z) for z, y in q], (s, 0, 0)))
    z = P[:, 2] - P[:, 2].min()
    f.poly(material, P, uv=np.stack([z, P[:, 1] - P[:, 1].min()], 1), n=(s, 0, 0))


def board(f, material, x, s, z0, z1, y0, y1):
    """Printed name on a side wall: reads from left to right for the viewer outside."""
    left, right = (max(z0, z1), min(z0, z1)) if s > 0 else (min(z0, z1), max(z0, z1))
    f.poly(material, [(x, y0, left), (x, y0, right), (x, y1, right), (x, y1, left)], uv=[(0, 0), (1, 0), (1, 1), (0, 1)], n=(s, 0, 0))


def rails(p, path, h=1.05, posts=1.5, mid=(.5,), colour='#d9dcda'):
    """Ship's rail along points (x, y, z): the tubes are lines of the engine, the stanchions thin bars."""
    q = np.asarray(path, float)
    if lv() == 2:
        return Geo()
    if lv() == 0:
        for k in (1., *mid):
            p.wire(q + (0, h * k, 0), .02 if k == 1 else .012, colour)
    f, t = Faces(), .018
    for a, b in zip(q, q[1:]):
        n = max(1, int(round(np.linalg.norm(b - a) / (posts if lv() == 0 else posts * 3))))
        for i in range(n + 1):
            c = a + (b - a) * i / n
            for d in (np.array((t, 0, 0)), np.array((0, 0, t))):
                P = [c - d, c + d, c + d + (0, h, 0), c - d + (0, h, 0)]
                f.poly('metal_rail', P), f.poly('metal_rail', P[::-1])
        if lv() == 1:
            P = [a + (0, h - .04, 0), b + (0, h - .04, 0), b + (0, h, 0), a + (0, h, 0)]
            f.poly('metal_rail', P), f.poly('metal_rail', P[::-1])
    return f.geo()


def life_ring(pos, r=.36):
    """Life ring flat against a side wall."""
    if lv():
        return Geo()
    ring_ = [(0, r * math.sin(a), r * math.cos(a)) for a in np.radians(np.arange(0, 360, 45))]
    return tube(ring_, .075, 'plain_orange', 4, closed=True, up=(1, 0, 0)).moved(move(*pos))


def box(material, x0, y0, z0, x1, y1, z1, skip=''):
    return Faces().box(material, min(x0, x1), y0, min(z0, z1), max(x0, x1), y1, max(z0, z1), skip=skip).geo()


def flag(pos, h=1.6, w=.9):
    """Italian flag on a staff, moves in the wind."""
    x, y, z = pos
    if lv() == 2:
        return Geo()
    f, d = Faces(), w * .62
    for k, m in enumerate(('green', 'white', 'red')):
        a, b = k * w / 3, (k + 1) * w / 3
        q, uv = [(x, y + h - .02 - d, z + a), (x, y + h - .02 - d, z + b), (x, y + h - .02, z + b), (x, y + h - .02, z + a)], [(a, 0), (b, 0), (b, d), (a, d)]
        f.poly(f'fabric_flag_{m}_sway', q, uv=uv, n=(-1, 0, 0)), f.poly(f'fabric_flag_{m}_sway', q[::-1], uv=uv[::-1], n=(1, 0, 0))
    return f.geo().add(rod((x, y, z), (x, y + h, z), .02, 'metal_rail', 5, caps=False))


def car(material):
    """Parked car, 4.2 m, for the ferry deck. Front at -z."""
    body = [(-2.1, .45), (2.1, .42), (2.1, .92), (1.75, 1.0), (1.0, 1.45), (-.45, 1.42), (-1.1, .92), (-2.05, .78)]
    g, f = plate(body, .86, material, 1.72, both=False), Faces()
    if lv() < 2:
        for s in (-1, 1):
            pane(f, [(-.95, .94), (-.42, 1.34), (.95, 1.37), (1.5, 1.0)], s * .862, s)
        f.poly('glass_ship', facing([(.74, .96, -1.08), (-.74, .96, -1.08), (-.66, 1.40, -.52), (.66, 1.40, -.52)], (0, .6, -.5)))
        f.poly('glass_ship', facing([(-.74, 1.04, 1.72), (.74, 1.04, 1.72), (.66, 1.44, 1.06), (-.66, 1.44, 1.06)], (0, .6, .4)))
        for z in (-1.3, 1.3):
            for s in (-1, 1):
                g.add(turned([(.32, 0), (.32, .2), (1e-4, .2)], 'plain_rubber', 8), move(s * .70, .32, z) @ rot('z', -90 * s))
    return g.add(f.geo())


# ---- car ferry ---------------------------------------------------------------------------------------

FERRY = 49.6                                               # Ghisallo, length over all


@ship('como_ferry', length=FERRY, beam=11.2, draft=1.6, height=16.5, lamps=[[0, 13.2, -3., '#fff0d0'], [3.2, 5.0, -8.2, '#ffe2b0'], [-3.2, 5.0, -8.2, '#ffe2b0']],
      decals={'como_ghisallo': dict(text='GHISALLO', colour='#14161a', back='#e6e8e4', font='sans')})
def _(p):
    """Ghisallo class: double ended hull, saloons over the car deck towards the stern, wheelhouse on a portal, open bow deck."""
    k = FERRY / 1408.                                       # metres per pixel of the measured side view, bow to the right
    Z, Y = (lambda px: FERRY / 2 - (px - 35) * k), (lambda py: (490 - py) * k)
    half, end, floor = 5.3, FERRY / 2, 1.5
    rows = []
    for z in np.linspace(-end, end, 17):
        t = abs(z) / end
        rise = .75 * np.clip((t - .55) / .45, 0, 1) ** 1.6
        dk = half * (1 - .30 * np.clip((t - .42) / .58, 0, 1) ** 2.2)
        wl = half * .93 * max(0., 1 - np.clip((t - .30) / .55, 0, 1) ** 1.9)
        keel = -1.5 * max(0., 1 - np.clip((t - .55) / .33, 0, 1) ** 1.6) + 1.05 * np.clip((t - .84) / .16, 0, 1)
        y1, y2 = 1.20 + rise, 1.45 + rise
        low = max(0., keel + .06)
        rows.append((z, [(0, keel), (max(wl * .82, .03), keel + .10 * (low - keel) + .01), (max(wl, dk * .30 * np.clip((t - .80) / .2, 0, 1) + .05), low + .02), (dk - .10, y1), (dk, y1 + .04), (dk, y2), (dk - .06, y2 + .02)]))
    g, P = hull(rows, [('plain_ship_black', 0, 3), ('plain_ship_blue', 3, 6)])
    g.add(deck(P, 5, 'plain_deck_green'))
    for a, b, h in ((Z(1120), Z(845), 1.35), (Z(205), Z(95), 1.2)):            # bulwarks
        g.add(plate([(a, floor - .1), (b, floor - .1), (b, floor + h), (a, floor + h)], half - .02, 'plain_ship_white', .12))
    # casings left and right of the car deck, the saloon deck over them
    g.add(plate([(Z(845), floor - .1), (Z(845), 5.35), (Z(238), 5.35), (Z(205), floor + 1.1), (Z(205), floor - .1)], half - .05, 'plain_ship_white', 1.9))
    f, x = Faces(), half - .05
    xs = np.linspace(285, 693, 8)
    for s in (-1, 1):
        if lv() == 2:
            pane(f, [(Z(290), Y(388)), (Z(690), Y(388)), (Z(690), Y(353)), (Z(290), Y(353))], s * x, s)
        else:
            for i in range(7):
                a, b = xs[i] + 3, xs[i + 1] - 3
                pane(f, [(Z(a), Y(388)), (Z(b - (12 if i == 6 else 0)), Y(388)), (Z(b), Y(350)), (Z(a + (10 if i == 0 else 0)), Y(350))], s * x, s)
            for a, b, c, d in ((246, 273, 375, 352), (730, 772, 390, 368)):
                pane(f, [(Z(a), Y(c)), (Z(b), Y(c)), (Z(b), Y(d)), (Z(a), Y(d))], s * x, s)
            pane(f, [(Z(812), Y(396)), (Z(832), Y(396)), (Z(832), Y(372)), (Z(812), Y(372))], s * x, s, 'plain_orange')
            board(f, 'decal_como_ghisallo', s * (x + .015), s, Z(598), Z(712), 2.05, 2.75)
        f.box('plain_ship_blue', s * x - .03, 5.15, Z(845), s * x + .03, 5.45, Z(235), skip='')
    g.add(f.geo()).add(box('plain_ship_white', -half + .05, 5.35, Z(850), half - .05, 5.6, Z(238)))
    # upper saloon, open deck behind it
    y0, y1, w = 5.6, Y(240), half - .30
    n = Z(490) - Z(850)
    row = panes_row(Z(765) - Z(850), Z(510) - Z(850), Y(293), Y(256), 4, .18, (.3, -.25))
    g.add(tier(box_plan(-w, Z(850), w, Z(490)), y0, y1, 'plain_ship_white', .02, {1: row, 3: flipped(row, n), 2: panes_row(1.2, 2 * w - 1.2, 6.5, 7.9, 4)}))
    g.add(plate([(Z(490), y0), (Z(490), y1 - .02), (Z(442), y1 - .02), (Z(486), y1 - 1.1), (Z(478), y0 + .9), (Z(300), y0 + .75), (Z(238), y0 + .6), (Z(238), y0)], w, 'plain_ship_white', .10))
    g.add(box('plain_ship_white', -w - .1, y1, Z(855), w + .1, y1 + .14, Z(442)))
    top = y1 + .14
    if lv() == 0:
        for z in np.arange(Z(470), Z(262), 1.15):           # benches
            g.add(box('plain_ship_sky', -w + .9, y0 + .42, z, w - .9, y0 + .50, z + .4)).add(box('plain_ship_sky', -w + .9, y0 + .5, z + .36, w - .9, y0 + .95, z + .42))
    if lv() < 2:                                            # sun deck: boxes with life jackets, rails
        for a, b in ((462, 555), (588, 672)):
            for s in (-1, 1):
                g.add(box('plain_jackets', s * (w - .3), top + .05, Z(b), s * (w - 1.3), top + .85, Z(a)))
        g.add(rails(p, [(w, top, Z(735)), (w, top, Z(445)), (-w, top, Z(445)), (-w, top, Z(735))], 1.35, 2.))
        g.add(rails(p, [(w, y0 + .7, Z(300)), (w, y0 + .65, Z(238)), (-w, y0 + .65, Z(238)), (-w, y0 + .7, Z(300))], .45, 2., ()))
        for s in (-1, 1):
            g.add(rails(p, [(s * (half - .1), 1.7, Z(1270)), (s * (half - .1), 1.5, Z(1125))], 1.1))
    # portal that carries the wheelhouse
    leg = plate([(Z(850), floor - .1), (Z(850), Y(232)), (Z(958), Y(232)), (Z(972), Y(395)), (Z(972), floor - .1)], half - .35, 'plain_ship_white', 1.55)
    g.add(leg)
    f = Faces()
    for s in (-1, 1):
        pane(f, [(Z(872), Y(290)), (Z(925), Y(290)), (Z(922), Y(250)), (Z(872), Y(250))], s * (half - .35), s)
    g.add(f.geo()).add(box('plain_ship_white', -half + .5, 5.5, Z(962), half - .5, Y(232), Z(850)))
    g.add(tier(box_plan(-half + 1.95, Z(966), half - 1.95, Z(960)), 5.9, 8.1, 'plain_ship_white', 0, {0: panes_row(.5, 2 * half - 4.4, 6.6, 7.9, 4)}))
    g.add(box('plain_ship_blue', -half + .35, 5.35, Z(971), half - .35, 5.62, Z(960)))
    # wheelhouse: straight sides, faceted front, flat roof with a blue edge
    yb, yr, wh = Y(232), Y(133), 3.6
    front = [(wh * math.cos(t), Z(905) - 1.75 * math.sin(t)) for t in np.radians(np.linspace(0, 180, 8 if lv() < 2 else 4))]
    out, m = [*front, (-wh, Z(748)), (wh, Z(748))], len(front) - 1
    lens = [math.dist(out[i], out[(i + 1) % len(out)]) for i in range(len(out))]
    panes = {i: [(.10, lens[i] - .10, Y(188), Y(150))] for i in range(m)}
    panes[m] = panes_row(.25, lens[m] * .62, Y(188), Y(150), 3, .22) + [(lens[m] * .70, lens[m] * .85, yb + .2, Y(150))]
    panes[m + 2] = flipped(panes[m], lens[m])
    g.add(tier(out, yb, yr, 'plain_ship_white', .03, panes))
    edge = grow(ring(out), .55 if lv() < 2 else .4)
    edge[-1], edge[-2] = edge[-1] + (0, 2.6), edge[-2] + (0, 2.6)
    g.add(moulding(edge, [(0, 0), (0, .20)], 'plain_ship_blue', yr)).add(_lid(edge, yr + .20, 'plain_ship_white')).add(_lid(edge, yr, 'plain_ship_white', -1))
    if lv() < 2:
        for s in (-1, 1):
            g.add(rails(p, [(s * (half - .45), yb, Z(955)), (s * (half - .45), yb, Z(735)), (s * 3., yb, Z(735))], 1.0, 1.6))
            for a, b in ((715, 205), (757, 200), (816, 210)):
                g.add(life_ring((s * (half - .38), Y(b), Z(a))))
            for q in (215, 488, 792, 1032):                 # blue fenders: slim half cones on the rubbing strake
                f, x_ = Faces(), s * (half - .01)
                a, b, c, tip = (x_, .95, Z(q) - .24), (x_, .95, Z(q) + .24), (x_, 2.85, Z(q)), (x_ + s * .24, 1.05, Z(q))
                for T, n in (((a, c, tip), (s, .1, -.8)), ((b, c, tip), (s, .1, .8)), ((a, b, tip), (0, -1, 0))):
                    f.poly('plain_ship_blue', facing(T, n))
                g.add(f.geo())
            n, z0, z1 = (11, 3)[lv()], Z(150), Z(238)       # stairs from the saloon deck down to the stern
            for i in range(n):
                y, z = floor + (5.55 - floor) * (i + .5) / n, z0 + (z1 - z0) * (i + .5) / n
                g.add(box('plain_deck', s * (half - .30), y - .03, z - .15, s * (half - 1.30), y + .03, z + .15))
            for x_ in (half - .28, half - 1.32):
                g.add(plate([(z0 + .15, floor), (z0 - .35, floor), (z1, 5.6), (z1, 5.05)], x_, 'plain_ship_white', .05, both=False) if s > 0 else plate([(z0 + .15, floor), (z0 - .35, floor), (z1, 5.6), (z1, 5.05)], x_, 'plain_ship_white', .05, both=False).mirrored())
                g.add(rails(p, [(s * x_, floor + .2, z0), (s * x_, 5.6, z1)], 1.0, 1.4))
            for t in (.28, .62):
                g.add(life_ring((s * (half - .22), floor + .75 + (5.6 - floor) * t, z0 + (z1 - z0) * t)))
            for a, b, c, d in ((1090, 1112, 2.0, 2.45), (846, 868, 1.9, 2.4), (150, 168, 1.9, 2.4)):         # freeing ports
                f = Faces()
                pane(f, [(Z(a), c), (Z(b), c), (Z(b), d), (Z(a), d)], s * (half - .02), s, 'plain_shadow')
                g.add(f.geo())
            z = s * end                                     # ramp and winches of both ends (s: bow and stern here)
            g.add(box('plain_ship_green', -3.4, 1.55, z, 3.4, 2.05, z + s * .9))
            for q in (-1, 1):
                g.add(box('plain_ship_blue', q * 3.0, 2.1, z - s * 1.8, q * 3.7, 2.8, z - s * .8))
        g.add(tube([(0, yr, Z(772)), (0, Y(45), Z(752)), (0, Y(0), Z(745))], [.12, .07, .03], 'plain_ship_white', 6))
        g.add(box('plain_ship_white', -.9, Y(58), Z(756) - .04, .9, Y(58) + .06, Z(756) + .04)).add(box('plain_ship_white', -1.3, yr + .75, Z(862) - .08, 1.3, yr + .92, Z(862) + .08)).add(rod((0, yr + .2, Z(862)), (0, yr + .8, Z(862)), .12, 'plain_ship_white', 6))
        g.add(flag((0, Y(100), Z(752)), 1.5))
    for i, (x_, px, m) in enumerate(((-1.6, 905, 'plain_car_c'), (1.4, 925, 'plain_car_b'), (-1.5, 1075, 'plain_car_a'), (1.5, 1060, 'plain_car_c'), (-1.6, 760, 'plain_car_b'), (1.6, 745, 'plain_car_a'))):
        if lv() < 2 or i < 4:
            g.add(car(m), move(x_, 1.5, Z(px)))
    return g


# ---- motor vessel ------------------------------------------------------------------------------------

VESSEL = 45.5


@ship('como_vessel', length=VESSEL, beam=8.4, draft=1.5, height=13.7, lamps=[[0, 8., -9.5, '#fff0d0'], [2.6, 4.2, 6, '#ffe2b0'], [-2.6, 4.2, 6, '#ffe2b0']],
      decals={'como_manzoni': dict(text='A. MANZONI', colour='#14161a', back='#e6e8e4', font='sans')})
def _(p):
    """A. Manzoni: straight stem, dark blue hull, long saloon with one window band, wheelhouse on the upper deck, pink rafts."""
    k = VESSEL / 1360.                                      # side view, bow to the left; the crop began at row 579
    Z, Y = (lambda px: (px - 95) * k - VESSEL / 2), (lambda py: (992 - py) * k)
    end, half, rows = VESSEL / 2, 4.1, []
    for u in np.linspace(0, 1, 17):
        aft = np.clip((u - .82) / .18, 0, 1)
        dk = half * (1 - (1 - min(u / .34, 1)) ** 2.1) * (1 - .16 * aft ** 2)
        wl = half * .94 * (1 - (1 - min(max(u - .012, 0) / .40, 1)) ** 1.8) * (1 - .30 * aft ** 2)
        sheer = 1.95 + 1.15 * (1 - min(u / .55, 1)) ** 2 + .12 * aft
        split, keel = 1.18 + .45 * (1 - min(u / .5, 1)) ** 2, -1.4 * (1 - .75 * np.clip((u - .85) / .15, 0, 1))
        rake = max(0., 1 - u / .16)
        rows.append((-end + VESSEL * u, [(0, keel, 1.5 * rake), (wl * .75 + .015, keel + .12, 1.4 * rake), (wl + .02, 0, .8 * rake), (wl + (dk - wl) * .55 + .02, split, .32 * rake), (dk + .03, sheer), (max(dk - .05, 0), sheer + .03)]))
    g, P = hull(rows, [('plain_ship_red', 0, 1), ('plain_ship_blue', 1, 3), ('plain_ship_white', 3, 5)])
    g.add(well(P, 5, 1.7, 'plain_deck', .12))
    # saloon on the main deck
    w, y1 = half - .12, Y(862)
    n = Z(1330) - Z(500)
    row = panes_row(Z(552) - Z(500), Z(1314) - Z(500), Y(933), Y(886), 19, .07, (.55, -.45))
    g.add(tier(box_plan(-w, Z(500), w, Z(1330)), 1.7, y1, 'plain_ship_white', .015, {1: row, 3: flipped(row, n), 0: panes_row(1., 2 * w - 1., 2.6, 4.0, 4), 2: panes_row(1.2, 2 * w - 1.2, 2.5, 3.8, 3)}))
    g.add(plate([(Z(1330), y1), (Z(1330), y1 - .62), (Z(1415), y1 - .45), (Z(1415), y1 - .15)], w, 'plain_ship_white', 2 * w, both=False))
    # upper deck: wheelhouse and saloon in one house, narrower
    y2, u = Y(798), w - .45
    front = [(u * math.cos(t), Z(452) - .95 * math.sin(t)) for t in np.radians(np.linspace(0, 180, 6 if lv() < 2 else 4))]
    out, m = [*front, (-u, Z(1078)), (u, Z(1078))], len(front) - 1
    row = [(Z(a) - Z(452), Z(b) - Z(452), Y(849), Y(822), s0, s1) for a, b, s0, s1 in ((478, 530, 0, 0), (540, 588, 0, 0), (596, 690, 0, -.5), (712, 800, .35, 0), (808, 886, 0, 0), (894, 972, 0, 0), (980, 1062, 0, -.3))]
    panes = {i: [(.08, math.dist(front[i], front[i + 1]) - .08, Y(849), Y(820))] for i in range(m)}
    panes[m], panes[m + 2] = row, flipped(row, Z(1078) - Z(452))
    g.add(tier(out, y1, y2, 'plain_ship_white', .05, panes))
    edge = grow(ring(out), .28)
    g.add(moulding(edge, [(0, 0), (0, .16), (-.2, .24)], 'plain_ship_white', y2 - .05)).add(_lid(grow(edge, -.2), y2 + .19, 'plain_ship_white')).add(_lid(edge, y2 - .05, 'plain_ship_white', -1))
    f, top = Faces(), y2 + .19
    for s in (-1, 1):                                       # blue line under the upper windows
        f.box('plain_ship_blue', s * (u + .005) - .02, Y(861), Z(715), s * (u + .005) + .02, Y(855), Z(1070))
        if lv() < 2:                                        # name on the bow, lies on the skin between two stations
            A, B = (P[1], P[3]) if lv() == 0 else (P[0], P[2])
            c = lambda t, v: ((A[3] * (1 - v) + A[4] * v) * (1 - t) + (B[3] * (1 - v) + B[4] * v) * t) * (s, 1, 1) + (s * .05, 0, 0)
            q = [c(.2, .38), c(.95, .38), c(.95, .80), c(.2, .80)] if s < 0 else [c(.95, .38), c(.2, .38), c(.2, .80), c(.95, .80)]
            f.poly('decal_como_manzoni', q, uv=[(0, 0), (1, 0), (1, 1), (0, 1)])
    g.add(f.geo())
    if lv() == 2:
        return g.add(box('plain_jackets', -1.9, top, Z(690), 1.9, top + .9, Z(1025))).add(box('plain_ship_white', -.1, top, Z(700), .1, Y(650), Z(706)))
    for a, b, count in ((516, 598, 2), (690, 1025, 8)):     # rafts
        count = count if lv() == 0 else 1
        for i in range(count):
            z0, z1 = Z(a + (b - a) * i / count) + .05, Z(a + (b - a) * (i + 1) / count) - .05
            g.add(box('plain_jackets', -1.9, top + .08, z0, 1.9, top + .95, z1))
    g.add(box('plain_ship_white', -1.1, top, Z(600), 1.1, top + .75, Z(688))).add(box('plain_ship_white', -.75, top + .75, Z(620), .75, top + 1.1, Z(660)))
    g.add(tube([(0, top + .7, Z(684)), (0, Y(650), Z(703)), (0, Y(603), Z(712))], [.17, .10, .04], 'plain_ship_white', 6))
    g.add(box('plain_ship_white', -.8, Y(652), Z(703) - .05, .8, Y(652) + .07, Z(703) + .05)).add(box('plain_ship_white', -1.1, top + 1.5, Z(640) - .07, 1.1, top + 1.63, Z(640) + .07))
    g.add(rails(p, [(w - .1, y1, Z(1085)), (w - .1, y1, Z(1325)), (-w + .1, y1, Z(1325)), (-w + .1, y1, Z(1085))], 1.05, 1.6))
    for s in (-1, 1):
        for px in np.linspace(766, 1288, 13):
            g.add(life_ring((s * (w + .05), Y(873), Z(px))))
        g.add(life_ring((s * (w + .02), Y(872), Z(527))))
        g.add(bar((s * (w - .3), 1.7, Z(1400)), (s * (w - .3), y1 - .4, Z(1400)), .09, .09, 'plain_ship_white', caps=False))
        for a, b in (((s * (u - .1), y2 - .1, Z(1080)), (s * (u - .1), y2 - .12, Z(1280))), ((s * (u - .1), y2 - .12, Z(1280)), (s * (u - .1), y1, Z(1296))), ((s * (u - .1), y2 - .1, Z(1155)), (s * (u - .1), y1, Z(1165)))):
            g.add(bar(a, b, .10, .10, 'plain_ship_white'))   # frame of the awning
        i = 2 if lv() == 0 else 1
        g.add(rails(p, [(s * .35, P[0][5][1], Z(110)), (s * (P[i][5][0] - .1), P[i][5][1], P[i][5][2])], .8, 1.2, ()))
    if lv() == 0:                                           # seats on the sun deck and in the bow
        for z in np.arange(Z(1100), Z(1270), 1.1):
            g.add(box('plain_deck_green', -u + .5, y1 + .4, z, u - .5, y1 + .5, z + .4)).add(box('plain_deck_green', -u + .5, y1 + .5, z + .36, u - .5, y1 + .95, z + .42))
        for z in np.linspace(Z(240), Z(470), 5):
            g.add(box('timber_teak', -1.3, 2.1, z, 1.3, 2.16, z + .4)).add(box('timber_teak', -1.3, 2.2, z + .36, 1.3, 2.6, z + .42))
    return g.add(flag((0, 1.9, Z(1448)), 1.9, 1.2))


# ---- hydrofoil ---------------------------------------------------------------------------------------

FOIL = 28.7


def hydrofoil(p, lift):
    """Rodriquez RHS 150: hull with two rows of windows, wheelhouse on top, V foil before the middle, a flatter one aft.
    lift: metres the hull rises when it flies."""
    k = FOIL / 1405.                                        # side view, bow to the right
    Z, Y = (lambda px: FOIL / 2 - (px - 30) * k), (lambda py: (1562 - py) * k)
    end, rows = FOIL / 2, []
    for u in np.linspace(0, 1, 15):
        aft = np.clip((u - .7) / .3, 0, 1)
        dk = 2.9 * (.05 + .95 * (1 - (1 - min(u / .42, 1)) ** 2.0)) * (1 - .10 * aft)
        ch = 2.55 * (1 - (1 - np.clip((u - .08) / .44, 0, 1)) ** 1.8) * (1 - .10 * aft)
        sheer = 2.05 + .75 * (1 - min(u / .5, 1)) ** 1.6
        keel = -1.25 + 1.75 * (1 - np.clip(u / .14, 0, 1)) ** 1.5 + 1.05 * aft
        chy = keel + .05 + max(.35 - keel, .1) * .8
        x = lambda t: ch + (dk - ch) * t ** .8 + .02
        rk = 3.3 * max(0., 1 - u / .22) ** 1.2
        rows.append((-end + FOIL * u, [(0, keel, rk), (ch + .02, chy, rk * .92), (x(.12), chy + .12 * (sheer - chy), rk * .8), (x(.30), chy + .30 * (sheer - chy), rk * .6), (dk + .02, sheer), (max(dk - .12, 0), sheer + .04)]))
    g, P = hull(rows, [('plain_foil', 0, 1), ('plain_ship_white', 1, 2), ('plain_ship_blue', 2, 3), ('plain_ship_white', 3, 5)])
    g.add(deck(P, 5, 'plain_deck'))
    f, n = Faces(), (21, 7, 1)[lv()]                        # low windows in the hull
    zs = np.linspace(Z(1128), Z(170), n + 1)
    gap, y_ = (.11, .0, .0)[lv()], (1.02, 1.62 if lv() == 0 else 1.54)
    for a, b in zip(zs, zs[1:]):
        for s in (-1, 1):
            q = [(s * (_breadth(P, z, y) + .025), y, z) for z, y in ((a + gap, y_[0]), (b - gap, y_[0]), (b - gap, y_[1]), (a + gap, y_[1]))]
            f.poly('glass_ship', facing(q, (s, 0, 0)), uv=[(0, 0), (.8, 0), (.8, .6), (0, .6)])
    # cabin on deck: blue field with the windows, raked front
    y0, y1, w = 2.05, Y(1312), 2.55
    plan_ = [(w * .72, Z(1100)), (-w * .72, Z(1100)), (-w, Z(955)), (-w, Z(140)), (w, Z(140)), (w, Z(955))]
    n, e = Z(140) - Z(955), math.dist(plan_[1], plan_[2])
    side = [*panes_row(.15, Z(660) - Z(955), Y(1395), Y(1352), 6, .12), *panes_row(Z(562) - Z(955), Z(245) - Z(955), Y(1398), Y(1355), 7, .12)]
    g.add(tier(plan_, y0, y1, 'plain_ship_white', [.42, .30, .06, .28, .06, .30], {0: panes_row(.3, 2 * w * .72 - .3, Y(1392), Y(1340), 3), 1: panes_row(.25, e - .3, Y(1392), Y(1340), 2), 5: panes_row(.3, e - .25, Y(1392), Y(1340), 2), 2: side, 4: flipped(side, n)}))
    if lv() < 2:
        for s in (-1, 1):
            x0, x1 = (w - .06 * (Y(y) - y0) + .005 for y in (1404, 1344))
            for a, b in ((Z(962), Z(650)), (Z(562), Z(222))):
                f.poly('plain_ship_blue', facing([(s * x0, Y(1404), a), (s * x0, Y(1404), b), (s * x1, Y(1344), b - .35), (s * x1, Y(1344), a + .1)], (s, 0, 0)))
    g.add(f.geo())
    g.add(tier(box_plan(-1.9, Z(1040), 1.9, Z(590)), y1, y1 + .28, 'plain_ship_white', .3))
    yb, yw = y1 + .28, Y(1236)                              # wheelhouse
    wh = [(1.05, Z(945)), (-1.05, Z(945)), (-1.5, Z(868)), (-1.5, Z(715)), (1.5, Z(715)), (1.5, Z(868))]
    e, n = math.dist(wh[1], wh[2]), Z(715) - Z(868)
    g.add(tier(wh, yb, yw, 'plain_ship_white', [.55, .40, .12, .3, .12, .40], {0: [(.12, 1.98, yb + .28, yw - .14)], 1: [(.10, e - .10, yb + .28, yw - .14)], 5: [(.10, e - .10, yb + .28, yw - .14)], 2: [(.2, 1.35, yb + .25, yw - .14)], 4: [(n - 1.35, n - .2, yb + .25, yw - .14)]}, roof_='plain_ship_sky'))
    if lv() < 2:
        g.add(tier(box_plan(-.9, Z(540), .9, Z(484)), y1, y1 + 1.0, 'plain_ship_white', .1))
        g.add(tube([(0, yw, Z(800)), (0, Y(1175), Z(786)), (0, Y(1060), Z(757))], [.12, .07, .02], 'plain_ship_white', 5))
        g.add(box('plain_ship_white', -.7, yw + .35, Z(860) - .05, .7, yw + .47, Z(860) + .05)).add(rod((0, yw, Z(860)), (0, yw + .4, Z(860)), .08, 'plain_ship_white', 5))
        i = 5 if lv() == 0 else 2
        for s in (-1, 1):                                   # boarding platforms over the foils, rings, rails
            g.add(box('plain_ship_white', s * 2.75, 1.92, Z(940), s * 4.9, 2.0, Z(400)))
            for px in (420, 560, 700, 840, 935) if lv() == 0 else (420, 935):
                g.add(bar((s * 2.6, 1.1, Z(px)), (s * 4.9, 1.92, Z(px)), .07, .07, 'plain_ship_white', caps=False)).add(bar((s * 2.5, 2.95, Z(px)), (s * 4.9, 2.0, Z(px)), .06, .06, 'plain_ship_white', caps=False))
            for px, py in ((155, 1421), (195, 1421), (500, 1376), (807, 1412)):
                g.add(life_ring((s * 2.56, Y(py), Z(px))))
            g.add(rails(p, [(s * .2, 2.85, Z(1420)), (s * (P[i][5][0] - .1), P[i][5][1], P[i][5][2]), (s * 2.6, 2.1, Z(1000))], .85, 1.3)).add(rails(p, [(s * 2.3, 2.1, Z(135)), (s * 2.2, 2.1, Z(45))], .9, 1.2))
        g.add(rails(p, [(2.2, 2.1, Z(45)), (-2.2, 2.1, Z(45))], .9, 1.2)).add(flag((0, 2.0, Z(38)), 1.7))
    for z, span, deep, root, chord in ((Z(985), 5.5, -2.9, .15, 1.15), (Z(165), 3.6, -2.7, -.2, .95)):
        for s in (-1, 1):
            low, tip = np.array([s * .55, deep, z]), np.array([s * span, -.35 + (.3 if span > 5 else 0), z])
            g.add(wing(low, tip, chord)).add(wing(np.array([0, deep, z]), low, chord))
            for t, x in ((.38, 2.0), (.86, 2.45)):
                q = low + (tip - low) * t
                g.add(wing(q, np.array([s * x, root + (.3 if t < .5 else 1.1), z + .1]), chord * (.5 if t < .5 else .3)))
        g.add(wing(np.array([0, deep, z]), np.array([0, root, z + .1]), chord * .6))
    if lift:
        g = g.moved(move(0, lift, 0) @ rot('x', 1.2))
        for w_ in p.wires:                                  # the lines fly with the hull
            q = np.reshape(w_[0], (-1, 3)) @ rot('x', 1.2)[:3, :3].T + (0, lift, 0)
            w_[0] = [round(float(v), 3) for v in q.ravel()]
    return g


def wing(a, b, chord):
    """Lens shaped foil or strut from a to b, chord along z."""
    r = [(-.5, 0), (-.2, .055), (.2, .05), (.5, 0), (.2, -.03), (-.2, -.03)] if lv() == 0 else [(-.5, 0), (0, .05), (.5, 0), (0, -.03)]
    d = unit(b - a)
    up = np.cross((0, 0, 1), d)
    q, f = [np.array([0, 0, z * chord]) + up * t * chord for z, t in r], Faces()
    for A, B in zip(q, q[1:] + q[:1]):
        n = np.cross(B - A, d)
        n = n if n @ (A + B) > 0 else -n
        f.poly('plain_foil', facing([a + A, a + B, b + B, b + A], n))
    return f.geo()


def _breadth(P, z, y):
    """Half breadth of the hull at a place."""
    i = int(np.clip(np.searchsorted(P[:, 0, 2], z) - 1, 0, len(P) - 2))
    t = (z - P[i, 0, 2]) / (P[i + 1, 0, 2] - P[i, 0, 2])
    x = [np.interp(y, q[1:5, 1], q[1:5, 0]) for q in (P[i], P[i + 1])]
    return x[0] * (1 - t) + x[1] * t


@ship('como_hydrofoil_moored', length=FOIL, beam=11., draft=2.9, height=10.2)
def _(p):
    return hydrofoil(p, 0.)


@ship('como_hydrofoil', length=FOIL, beam=11., draft=1.2, height=11.9)
def _(p):
    return hydrofoil(p, 1.75)


# ---- small boats -------------------------------------------------------------------------------------

def small_hull(L, beam, free, mats, transom=.85, n=13):
    """Round bilged hull of a launch or a rowing boat. Row 4 is the gunwale, row 5 its inner edge."""
    rows = []
    for u in np.linspace(0, 1, n):
        dk = beam / 2 * (1 - (1 - min(u / .5, 1)) ** 2.2) * (1 - (1 - transom) * np.clip((u - .55) / .45, 0, 1) ** 2)
        wl = dk * (.55 + .37 * min(u / .5, 1))
        sheer = free * (1 + .32 * (1 - min(u / .7, 1)) ** 2)
        keel = -.42 * (min(1, u / .12) if u < .12 else 1 - .45 * np.clip((u - .6) / .4, 0, 1))
        rows.append((-L / 2 + L * u, [(0, keel), (wl * .8, keel * .55), (wl + .01, .04), (wl + (dk - wl) * .6 + .01, sheer * .5), (dk + .015, sheer), (max(dk - .05, 0), sheer + .025)]))
    return hull(rows, [(mats[0], 0, 2), (mats[1], 2, 5)])


@ship('como_taxi', length=9.4, beam=2.6, draft=.5, height=2.2)
def _(p):
    """Water taxi: varnished launch with a glazed cabin, open cockpit behind, white cushions."""
    g, P = small_hull(9.4, 2.6, .95, ('plain_ship_white', 'plain_mahogany'))
    g.add(deck(P, 5, 'plain_mahogany', z1=-1.5)).add(deck(P, 5, 'plain_mahogany', z0=3.8)).add(well(P, 5, .28, 'timber_teak', .28, 'plain_mahogany', .95, -1.7, 4.))
    w, n = .98, 2.4
    cab = [(w * .74, -1.75), (-w * .74, -1.75), (-w, -1.05), (-w, 1.35), (w, 1.35), (w, -1.05)]
    e, row = math.dist(cab[1], cab[2]), panes_row(.10, n - .1, 1.16, 1.84, 3, .10)
    g.add(tier(cab, .9, 1.95, 'plain_mahogany', [.55, .4, .10, .05, .10, .4], {0: [(.08, 2 * w * .74 - .08, 1.12, 1.86)], 1: [(.05, e - .05, 1.12, 1.86)], 5: [(.05, e - .05, 1.12, 1.86)], 2: row, 4: row}))
    r = grow(ring(cab), -.12)
    g.add(moulding(r, [(0, 0), (.10, .02), (.10, .07), (-.04, .11)], 'plain_ship_white', 1.93)).add(_lid(grow(r, -.04), 2.04, 'plain_ship_white'))
    if lv() < 2:
        for z in (1.75, 3.0):
            g.add(box('plain_seat', -.9, .28, z, .9, .68, z + .5)).add(box('plain_seat', -.9, .68, z + .4, .9, 1.12, z + .56))
        for s in (-1, 1):
            g.add(rails(p, [(s * .2, 1.27, -4.4), (s * .95, 1.10, -2.6)], .28, 1., ()))
        g.add(flag((0, .95, 4.6), .95, .5))
    return g


@ship('como_lucia', length=6.6, beam=1.9, draft=.25, height=1.75, tints=['#7a5a36', '#8a6338', '#5f4a30'])
def _(p):
    """The batell of the lake: flat bottomed rowing boat, three hoops for the canvas, two long oars, upturned ends."""
    L, rows = 6.6, []
    for u in np.linspace(0, 1, 11):
        full = max(.0, 1 - abs(2 * u - 1.0) ** 2.6)
        dk, bt, rise = .95 * full, .62 * full, 1.0 * abs(2 * u - 1) ** 3.2
        rows.append((-L / 2 + L * u, [(0, -.22 + rise * .75), (bt + .01, -.21 + rise * .75), (bt + (dk - bt) * .6 + .012, .12 + rise * .8), (dk + .015, .42 + rise * .62), (max(dk - .03, 0), .44 + rise * .62)]))
    g, P = hull(rows, [('timber_boat', 0, 4)])
    g.add(well(P, 4, -.12, 'timber_boat', .02, 'timber_boat', .68))
    f = Faces()
    for z in (-1.2, .2, 1.5):
        x = np.interp(z, P[:, 0, 2], P[:, 4, 0]) - .02
        f.box('timber_boat', -x, .22, z - .12, x, .26, z + .12)
    g.add(f.geo())
    for z in (-1.35, 0, 1.35):
        x = np.interp(z, P[:, 0, 2], P[:, 4, 0])
        a = np.radians(np.linspace(0, 180, (11, 6, 4)[lv()]))
        g.add(tube([(x * math.cos(t), .42 + 1.3 * math.sin(t) ** .8, z) for t in a], .018, 'timber_boat', 5 if lv() == 0 else 3, up=(0, 0, 1)))
    for s in (-1, 1):
        g.add(tube([(s * .55, .52, .9), (s * 2.35, .02, 2.2)], .022, 'timber_boat', 5 if lv() == 0 else 3)).add(box('timber_boat', s * 2.3 - .02, -.12, 2.1, s * 2.3 + .02, .08, 2.7))
    return g


def rowing(L=4.6, beam=1.55, cover=False, body='plain_boat_tint'):
    """Open boat of the lake with thwarts and a small outboard, or under its cover."""
    g, P = small_hull(L, beam, .55, (body, body), .8, 9)
    f = Faces()
    if cover:
        top = [np.array([0, q[5][1] + .24 * math.sin(math.pi * min(1, i / (len(P) - 1) * 1.1 + .02)) + .03, q[5][2]]) for i, q in enumerate(P)]
        for i in range(len(P) - 1):
            for s in (-1, 1):
                a, b = (P[j][4] * (s, 1, 1) + (s * .03, -.10, 0) for j in (i, i + 1))
                f.poly('fabric_cover_tint', facing([a, b, top[i + 1], top[i]], (s * .4, 1, 0)))
        a = P[-1][4] + (.03, -.1, 0)
        f.poly('fabric_cover_tint', facing([a, a * (-1, 1, 1), top[-1]], (0, 0, 1)), n=(0, 0, 1))
        return g.add(f.geo())
    g.add(well(P, 5, -.05, 'plain_boat_inside', .02, 'plain_boat_inside', .8))
    for z in (-L * .16, L * .08, L * .36):
        x = np.interp(z, P[:, 0, 2], P[:, 5, 0]) - .05
        f.box('timber_boat', -x, .30, z - .12, x, .34, z + .12)
    z = L / 2
    return g.add(f.geo()).add(box('plain_motor', -.13, .55, z - .02, .13, .95, z + .30)).add(box('plain_motor', -.05, -.35, z + .06, .05, .55, z + .16))


@ship('como_boat_row', length=4.6, beam=1.55, draft=.35, height=.95, tints=['#f0efea', '#2f6a8f', '#c9a13a', '#3b6b4a', '#a83a2a', '#d9d4c4'])
def _(p):
    return rowing()


@ship('como_boat_fishing', length=5.6, beam=1.8, draft=.35, height=1.6, tints=['#e9e6da', '#3a6f8a', '#2f5b46'])
def _(p):
    """Net fishing boat: longer, a roller in the bow, crates, a heap of net, a lamp on a stick."""
    g = rowing(5.6, 1.8)
    if lv() < 2:
        g.add(tube([(-.35, .85, -2.0), (.35, .85, -2.0)], .06, 'metal_rail', 6)).add(box('plain_ship_sky', -.35, -.02, .9, .3, .28, 1.5)).add(box('plain_ship_sky', -.6, -.02, -1.1, 0, .24, -.6))
        g.add(turned([(.38, 0), (.34, .16), (.16, .26), (1e-4, .27)], 'fabric_net', 8), move(.2, 0, -.9))
        g.add(rod((-.5, .3, 1.9), (-.5, 1.5, 1.9), .02, 'metal_rail', 5)).add(turned([(.07, 1.4), (.07, 1.55), (1e-4, 1.58)], 'light_nav', 6), move(-.5, 0, 1.9))
    return g


@ship('como_boat_covered', length=5.2, beam=1.9, draft=.4, height=1.1, tints=['#e4e2da', '#3b67a0', '#4f5b60', '#d8cfb4', '#2d5a86'])
def _(p):
    """Small motorboat under its cover, as they lie in every harbour of the lake."""
    g, z = rowing(5.2, 1.9, True, 'plain_ship_white'), 2.6
    return g.add(box('plain_motor', -.17, .45, z, .17, 1.0, z + .42)).add(box('plain_motor', -.07, -.45, z + .12, .07, .45, z + .26))


@ship('como_boat_runabout', length=6.2, beam=2.1, draft=.45, height=1.35, tints=['#f0efea', '#17305a', '#7d1f1c'])
def _(p):
    """Open sports boat with a windscreen and white seats."""
    g, P = small_hull(6.2, 2.1, .72, ('plain_ship_white', 'plain_boat_tint'))
    g.add(deck(P, 5, 'plain_mahogany', z1=-.5)).add(deck(P, 5, 'plain_mahogany', z0=2.05)).add(well(P, 5, .1, 'timber_teak', .16, 'plain_seat', .95, -.6, 2.1))
    f = Faces()
    for a, b in (((.85, -.45), (.0, -.95)), ((.0, -.95), (-.85, -.45))):
        q = facing([(a[0], .74, a[1]), (b[0], .80, b[1]), (b[0] * .95, 1.18, b[1] + .28), (a[0] * .95, 1.12, a[1] + .30)], (0, 0, -1))
        f.poly('glass_ship', q), f.poly('glass_ship', q[::-1])
    g.add(f.geo())
    if lv() < 2:
        for z in (.05, 1.3):
            g.add(box('plain_seat', -.75, .1, z, .75, .48, z + .48)).add(box('plain_seat', -.75, .48, z + .4, .75, .92, z + .54))
        g.add(flag((0, .75, 2.95), .7, .4))
    return g


# ---- pictures and packing ----------------------------------------------------------------------------

LOOKS = {   # name: (parts at places, camera, look, fov)
    'ferry': ([('como_ferry', 0, 0, 0)], (34, 2.4, -46), (0, 5, 0), 40),
    'ferry_side': ([('como_ferry', 0, 0, 0)], (75, 3, -8), (0, 5.2, 0), 28),
    'vessel': ([('como_vessel', 0, 0, 0)], (-30, 3, -40), (0, 4, 0), 40),
    'vessel_side': ([('como_vessel', 0, 0, 0)], (-70, 3, 4), (0, 4.5, 0), 28),
    'hydrofoil': ([('como_hydrofoil', 0, 0, 0)], (18, 1.6, -24), (0, 3, 0), 40),
    'hydrofoil_side': ([('como_hydrofoil_moored', 0, 0, 0)], (44, 2.5, -4), (0, 3.4, 0), 28),
    'small': ([('como_taxi', -9, 0, 20), ('como_lucia', -3, 1, 60), ('como_boat_row', 1.5, 0, 40), ('como_boat_covered', 5, .5, 40), ('como_boat_fishing', 9, 1, 40), ('como_boat_runabout', 14, 0, 40)], (2, 2.6, -15), (2, .3, 0), 58)}


def look(name, n=0):
    rows, pos, target, fov = LOOKS[name]
    items = []
    for kind, x, z, turn in rows:
        p = PARTS[kind]()
        bake_part(p, 24)
        q = part(kind)
        q.chunks, q.wires = (p.levels[n].chunks if n else p.chunks), ([] if n else p.wires)
        print(f'{kind:26} {p.tris():6} {p.levels[1].tris():6} {p.levels[2].tris():5}', flush=True)
        items.append((q, move(x, 0, z) @ rot('y', turn)))
    shot(f'../structures-como/ship-{name}{"-lod%d" % n if n else ""}', items, {'pos': pos, 'look': target, 'fov': fov}, size=(1400, 700), sun=(40 if pos[0] > 0 else -40, 18), samples=48)


if __name__ == '__main__':
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    if args[:1] == ['look']:
        for a in args[1:] or LOOKS:
            name, _, n = a.partition(':')
            look(name, int(n or 0))
    else:
        parts = [build() for build in PARTS.values()]
        for p in parts:
            print(f'{p.name:26} {p.tris():6} {p.levels[1].tris():6} {p.levels[2].tris():5}')
        export('como_ships', parts, max_kb=260)

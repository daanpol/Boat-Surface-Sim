"""Pigeon Key: the wooden houses of the railway camp of 1909 to 1912, the ramp to the bridge, the pavilion.
Plan and roof shapes from NAIP 0.3 m (2023), fronts from refs/structures/pigeon-key, sizes also in NRHP 90000443.
Every house stands on tapered white concrete feet. Origin on the ground in the middle of the plan, front at -z.
"""
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from st import *  # noqa: E402,F403

YELLOW, WHITE = '#e9b75a', '#eceae2'
mat('siding_yellow', YELLOW, .7)
mat('siding_white', WHITE, .7)
mat('batten_white', WHITE, .75)
mat('batten_yellow', YELLOW, .75)
mat('plain_trim', '#f3f1ea', .55)
mat('plain_green', '#27463c', .6)
mat('plain_dark', '#20282a', .7)
mat('shingle_dark', '#5b5d60', .93)
mat('shingle_pale', '#c9cac6', .9)
mat('seam_white', '#e4e6e6', .45, .3)
mat('concrete_foot', '#dcdad0', .88)
mat('planks_porch', '#6d6f6c', .85)
mat('timber_ramp', '#6f675b', .93)
mat('timber_white', '#dedcd2', .85)
mat('concrete_ramp', '#b9b4a6', .9)
mat('brick_stack', '#8c4f3c', .88)
mat('fabric_tent', '#eef0ee', .8)
mat('glass_pane', '#16242c', .05)
mat('plain_solar', '#141a26', .2)
mat('metal_post', '#a9adae', .5)
mat('grid_rail', '#f3f1ea', .55)


LEVEL = [0]                                      # 0 everything, 1 windows as panes and rails as bands, 2 the bare volumes


class Side:
    """An upright plane: u to the right as seen from outside, v up, w out."""

    def __init__(self, g, origin, right):
        r = unit(np.array([right[0], 0, right[1]], float))
        self.g, self.o, self.r, self.n = g, np.array(origin, float), r, np.array([-r[2], 0, r[0]])

    def at(self, u, v, w=0.):
        return self.o + self.r * u + np.array([0, v, 0]) + self.n * w

    def panel(self, u0, v0, u1, v1, m, w=0., n=1):
        a, b, c, d = self.at(u0, v0, w), self.at(u1, v0, w), self.at(u1, v1, w), self.at(u0, v1, w)
        self.g.add(chunk(m, [a, b, c, d], [self.n] * 4, [(u0, v0), (u1, v0), (u1, v1), (u0, v1)], [[0, 1, 2], [0, 2, 3]]))

    def box(self, u0, v0, u1, v1, w0, w1, m, chamfer=0):
        if LEVEL[0] and min(u1 - u0, v1 - v0) < (.13 if LEVEL[0] == 1 else .4):
            return
        c = self.at((u0 + u1) / 2, v0, (w0 + w1) / 2)
        M = np.eye(4)
        M[:3, 0], M[:3, 1], M[:3, 2], M[:3, 3] = self.r, (0, 1, 0), self.n, c
        self.g.add(block(u1 - u0, v1 - v0, abs(w1 - w0), m, chamfer), M)

    def window(self, u, v, w=.85, h=1.4, bars=2):
        """Sash window: casing, sill, meeting rail, dark panes."""
        a, b, t = u - w / 2, u + w / 2, .11
        if LEVEL[0]:
            if LEVEL[0] == 1:
                self.panel(a - t, v - .1, b + t, v + h + .13, 'plain_trim', .02)
            self.panel(a, v, b, v + h, 'glass_pane', .035)
            return
        self.panel(a, v, b, v + h, 'glass_pane', .012)
        for x0, x1, y0, y1 in ((a - t, a, v - .02, v + h), (b, b + t, v - .02, v + h), (a - t - .03, b + t + .03, v + h, v + h + .14)):
            self.box(x0, y0, x1, y1, 0, .045, 'plain_trim')
        self.box(a - t - .04, v - .09, b + t + .04, v, 0, .09, 'plain_trim')
        self.box(a, v + h * .48, b, v + h * .48 + .05, .012, .04, 'plain_trim')
        for k in range(1, bars):
            x = a + w * k / bars
            self.box(x - .015, v, x + .015, v + h, .012, .03, 'plain_trim')

    def door(self, u, v, w=.95, h=2.1, m='plain_green'):
        if LEVEL[0]:
            return self.panel(u - w / 2, v, u + w / 2, v + h, m, .03)
        self.panel(u - w / 2, v, u + w / 2, v + h, m, .01)
        self.panel(u - w * .3, v + h * .5, u + w * .3, v + h * .92, 'glass_pane', .02)
        for x0, x1, y0, y1 in ((u - w / 2 - .12, u - w / 2, v, v + h), (u + w / 2, u + w / 2 + .12, v, v + h), (u - w / 2 - .14, u + w / 2 + .14, v + h, v + h + .14)):
            self.box(x0, y0, x1, y1, 0, .05, 'plain_trim')

    def railing(self, u0, u1, v, w):
        if LEVEL[0]:                                         # half open balusters: a paler band stands for them
            if LEVEL[0] == 1:
                for d in (0, -.02):
                    self.panel(*((u0, v + .1, u1, v + .94) if d == 0 else (u1, v + .1, u0, v + .94)), 'grid_rail', w + d, 1 if d == 0 else -1)
            return
        self.box(u0, v + .86, u1, v + .94, w - .05, w + .05, 'plain_trim')
        self.box(u0, v + .10, u1, v + .16, w - .03, w + .03, 'plain_trim')
        n = max(2, int(round((u1 - u0) / .19)))
        for i in range(n):
            u = u0 + (u1 - u0) * (i + .5) / n
            self.box(u - .035, v + .16, u + .035, v + .86, w - .012, w + .012, 'plain_trim')

    def stairs(self, u, v, w, wide=1.3, m='planks_porch'):
        n = max(2, int(round(v / .19)))
        if LEVEL[0]:
            q = [self.at(u - wide / 2, v, w), self.at(u + wide / 2, v, w), self.at(u + wide / 2, 0, w + .27 * n), self.at(u - wide / 2, 0, w + .27 * n)]
            self.g.add(quad(q[3], q[2], q[1], q[0], m, True))
            return
        for i in range(n):
            y = v * (i + 1) / n
            self.box(u - wide / 2, y - .05, u + wide / 2, y, w + .27 * (n - i - 1), w + .27 * (n - i), m)
        for s in (-1, 1):
            x = u + s * (wide / 2 + .04)
            a, b = self.at(x, v + .9, w), self.at(x, .95, w + .27 * n)
            self.g.add(bar(a, b, .07, .09, 'plain_trim'))
            self.g.add(bar(self.at(x, v - .12, w), self.at(x, .02, w + .27 * n), .05, .24, 'plain_trim'))
            for k in (0, 1):
                q = self.at(x, 0, w + .27 * n * k)
                self.g.add(block(.1, .95 if k else v + .95, .1, 'plain_trim').moved(move(*q)))


def feet(g, w, l, floor, step=2.6):
    """Tapered white feet under the sills."""
    nx, nz = max(1, round(w / step)), max(1, round(l / step))
    for i in range(nx + 1):
        for j in range(nz + 1):
            if 0 < i < nx and 0 < j < nz and (i + j) % 2:
                continue
            if LEVEL[0] == 2 and 0 < i < nx:
                continue
            g.add(block(.72, floor + .5, .72, 'concrete_foot', 0 if LEVEL[0] else .03, taper=.5), move(-w / 2 + .3 + (w - .6) * i / nx, -.5, -l / 2 + .3 + (l - .6) * j / nz))


def slab(g, a, b, c, d, m, thick=.10, trim='plain_trim'):
    """Roof plane a b (eave, left to right as seen from outside) c d (ridge): shingles, underside, fascia."""
    P = np.array([a, b, c, d], float)
    n = unit(np.cross(P[1] - P[0], P[3] - P[0]))
    x = unit(P[1] - P[0])
    y = np.cross(n, x)
    uv = np.stack([(P - P[0]) @ x, (P - P[0]) @ y], 1)
    F = [[0, 1, 2], [0, 2, 3]]
    g.add(chunk(m, P, [n] * 4, uv, F))
    if LEVEL[0] == 2:
        return
    Q = P - n * thick
    g.add(tinted(chunk('plain_trim', Q, [-n] * 4, uv, F), .8))
    for i, j in ((0, 1), (1, 2), (3, 0)):
        if np.linalg.norm(P[i] - P[j]) > .05:
            e = unit(np.cross(P[j] - P[i], n))
            g.add(chunk(trim, [Q[i], Q[j], P[j], P[i]], [e] * 4, [(0, 0), (1, 0), (1, .1), (0, .1)], F))


def gable(g, w, l, y, rise, m, over=.55, gw=None, wall='siding_white', vent=True):
    """Ridge along z. Gable triangles in the wall material."""
    k = rise / (w / 2)
    x, z, yb = w / 2 + over, l / 2 + over, y - over * k
    slab(g, (x, yb, z), (x, yb, -z), (0, y + rise, -z), (0, y + rise, z), m)
    slab(g, (-x, yb, -z), (-x, yb, z), (0, y + rise, z), (0, y + rise, -z), m)
    for s in (-1, 1):
        P = [(-s * w / 2 * -1, y, s * l / 2), (s * w / 2 * -1, y, s * l / 2), (0, y + rise, s * l / 2)]
        P = [(-w / 2, y, s * l / 2), (w / 2, y, s * l / 2), (0, y + rise, s * l / 2)]
        g.add(chunk(wall, P, [(0, 0, s)] * 3, [(-w / 2, y), (w / 2, y), (0, y + rise)], [[0, 1, 2]]))
        if vent and not LEVEL[0]:
            side = Side(g, (0, y + rise * .38, s * l / 2), (s, 0))
            side.box(-.35, 0, .35, .55, 0, .04, 'plain_trim')
            side.panel(-.27, .07, .27, .48, 'plain_dark', .045)


def hip(g, w, l, y, rise, m, over=.6):
    """Hip roof, ridge along the longer side (z)."""
    k = rise / (w / 2)
    x, z, yb, r = w / 2 + over, l / 2 + over, y - over * k, max(0, l / 2 - w / 2)
    t = y + rise
    slab(g, (x, yb, z), (x, yb, -z), (0, t, -r), (0, t, r), m)
    slab(g, (-x, yb, -z), (-x, yb, z), (0, t, r), (0, t, -r), m)
    slab(g, (-x, yb, z), (x, yb, z), (0, t, r), (0, t, r), m)
    slab(g, (x, yb, -z), (-x, yb, -z), (0, t, -r), (0, t, -r), m)


def walls(g, w, l, y0, y1, m):
    """Four walls. Returns the sides: front (-z), right (+x), back, left."""
    s = [Side(g, (w / 2, 0, -l / 2), (-1, 0)), Side(g, (w / 2, 0, l / 2), (0, -1)), Side(g, (-w / 2, 0, l / 2), (1, 0)), Side(g, (-w / 2, 0, -l / 2), (0, 1))]
    for side, L in zip(s, (w, l, w, l)):
        side.panel(0, y0, L, y1, m)
        side.box(-.02, y0 - .22, L + .02, y0, -.02, .03, 'plain_trim')
        for u in (0, L):
            side.box(max(-.01, u - .12), y0, min(L + .01, u + .12), y1, 0, .025, 'plain_trim')
    return s


def dormer(g, x, y, z, w, h, side, m, roof):
    """Shed dormer on the slope that faces +x (side 1) or -x."""
    s = Side(g, (x, y, z + side * w / 2), (0, -side))
    s.panel(0, 0, w, h, m)
    for u in np.linspace(w * .25, w * .75, 2):
        s.window(u, .12, .75, h - .35, 1)
    back = -side * 2.0
    for q in (-1, 1):
        zz = z + q * w / 2
        g.add(chunk(m, [(x, y, zz), (x, y + h, zz), (x + back, y + h + .25, zz)], [(0, 0, q)] * 3, [(0, 0), (0, h), (2, h)], [[0, 1, 2]]))
    a, b = z + side * (w / 2 + .3), z - side * (w / 2 + .3)
    slab(g, (x + side * .35, y + h - .02, a), (x + side * .35, y + h - .02, b), (x + back, y + h + .32, b), (x + back, y + h + .32, a), roof)


def tenders_house():
    """Bridge tender's house (building 918 type): yellow lap siding, porches front and back, dormers on both sides."""
    p, w, l, f, h = part('pk_tender', height=8.2), 7.6, 12.6, 1.35, 2.9
    feet(p, w, l, f)
    y = f + h
    porch = 2.4
    inner = l - 2 * porch
    g = Geo()
    s = walls(g, w, inner, f, y, 'siding_yellow')
    p.add(g)
    p.add(block(w, .14, l, 'planks_porch').moved(move(0, f - .14, 0)))
    for k in (0, 2):
        s[k].door(w * .5, f)
        for u in (w * .2, w * .8):
            s[k].window(u, f + .75)
        s[k].panel(0, y - .02, w, y + .02, 'plain_trim', porch)
        for u in (.08, w * .33, w * .67, w - .08):
            s[k].box(u - .06, f, u + .06, y, porch - .16, porch - .04, 'plain_trim')
        s[k].railing(.1, w * .33, f, porch - .1), s[k].railing(w * .67, w - .1, f, porch - .1)
        s[k].box(0, f - .2, w, f, porch - .06, porch, 'plain_trim'), s[k].box(0, y - .22, w, y, porch - .14, porch - .06, 'plain_trim')
        s[k].stairs(w * .5, f, porch)
    for k in (1, 3):
        for u in (inner * .2, inner * .5, inner * .8):
            s[k].window(u, f + .75)
    rise = 2.55
    gable(p, w, l, y, rise, 'shingle_dark', wall='siding_yellow')
    for side in (1, -1):
        dormer(p, side * w * .25, y + rise * .30, 0, 3.4, 1.15, side, 'siding_yellow', 'shingle_dark')
    for k in (0, 2):                        # attic windows in the gables
        z = -l / 2 if k == 0 else l / 2
        q = Side(p, ((w / 2) * (1 if k == 0 else -1), 0, z), (-1 if k == 0 else 1, 0))
        q.window(w / 2 - .5, y + .5, .7, .95, 1), q.window(w / 2 + .5, y + .5, .7, .95, 1)
    p.add(block(.55, 6.2, .55, 'brick_stack', .01).moved(move(-w / 2 - .32, 0, l * .22)))
    return p


def foremans_house():
    """Section foreman's house: white, two storeys under a steep hip roof, deep porch with a green awning roof."""
    p, w, l, f = part('pk_foreman', height=9.4), 8.2, 10.4, .75
    feet(p, w, l, f)
    y = f + 5.3
    s = walls(p, w, l, f, y, 'siding_white')
    for k, L in enumerate((w, l, w, l)):
        for u in np.linspace(L * .2, L * .8, 2 if k == 0 else 3):
            s[k].window(u, f + .8, .9, 1.45)
            if k:
                s[k].window(u, f + 3.45, .8, 1.2)
    hip(p, w, l, y, 3.1, 'shingle_dark', .7)
    s[0].door(w / 2, f)
    d, t = 2.7, f + 2.75
    p.add(block(w, .16, d, 'planks_porch').moved(move(0, f - .16, -l / 2 - d / 2)))
    for u in (.1, w * .34, w * .66, w - .1):
        s[0].box(u - .07, f, u + .07, t, d - .2, d - .06, 'plain_trim')
        for q in (-1, 1):
            if .2 < u + q * .5 < w - .1:
                p.add(bar(s[0].at(u, t - .75, d - .13), s[0].at(u + q * .7, t - .05, d - .13), .07, .09, 'plain_trim'))
    s[0].railing(.12, w * .34, f, d - .12), s[0].railing(w * .66, w - .12, f, d - .12)
    s[0].stairs(w / 2, f, d, 1.6, 'concrete_foot')
    o = .9
    A, B, C, D = s[0].at(-o, t - .28, d + o), s[0].at(w + o, t - .28, d + o), s[0].at(w - .8, t + 1.0, 0), s[0].at(.8, t + 1.0, 0)
    slab(p, A, B, C, D, 'shingle_dark')
    for a, b in ((B, s[0].at(w + o, t - .28, 0)), (s[0].at(-o, t - .28, 0), A)):
        q = C if a is B else D
        slab(p, a, b, q, q, 'shingle_dark')
    # Small gabled dormer over the front.
    q = Side(p, (.75, 0, -l / 2 + .9), (-1, 0))
    q.panel(0, y + .7, 1.5, y + 1.75, 'siding_white')
    q.window(.75, y + .85, .8, .75, 1)
    for a in (-1, 1):
        slab(p, (a * 1.0, y + 1.62, (-l / 2 + .6) if a < 0 else (-l / 2 + 2.9)), (a * 1.0, y + 1.62, (-l / 2 + 2.9) if a < 0 else (-l / 2 + .6)),
             (0, y + 2.25, (-l / 2 + 2.9) if a < 0 else (-l / 2 + .6)), (0, y + 2.25, (-l / 2 + .6) if a < 0 else (-l / 2 + 2.9)), 'shingle_dark')
    p.add(chunk('siding_white', [(.75, y + 1.7, -l / 2 + .9), (-.75, y + 1.7, -l / 2 + .9), (0, y + 2.2, -l / 2 + .9)], [(0, 0, -1)] * 3, [(0, 0), (1.5, 0), (.75, .5)], [[0, 1, 2]]))
    for a in (-1, 1):
        p.add(chunk('siding_white', [(a * .75, y + .7, -l / 2 + .9), (a * .75, y + 1.7, -l / 2 + .9), (a * .75, y + 1.7, -l / 2 + 2.6)], [(a, 0, 0)] * 3, [(0, 0), (0, 1), (1.7, 1)], [[0, 1, 2]]))
    # Hinged storm shutters on the weather side.
    for u in np.linspace(l * .2, l * .8, 3):
        a = s[1].at(u - .6, f + 2.35, .05), s[1].at(u + .6, f + 2.35, .05), s[1].at(u + .6, f + 1.5, .75), s[1].at(u - .6, f + 1.5, .75)
        p.add(quad(a[3], a[2], a[1], a[0], 'plain_trim', True))
    return p


def long_house(name, w, l, wall, roof, f=.8, h=2.8, rise=1.5, wings=(), door=True, windows=2.3, stack=False):
    """Section gang's quarters, commissary, dining hall: long, low, board and batten."""
    p = part(name, height=f + h + rise)
    feet(p, w, l, f, 2.9)
    s = walls(p, w, l, f, f + h, wall)
    for k, L in enumerate((w, l, w, l)):
        n = max(1, int(L / windows))
        for i in range(n):
            u = L * (i + .5) / n
            if door and k in (0, 3) and i == n // 2:
                s[k].door(u, f)
                s[k].box(u - .9, f - .12, u + .9, f, 0, 1.3, 'planks_porch')
                s[k].stairs(u, f, 1.3)
                for q in (-1, 1):
                    s[k].box(u + q * .85 - .05, f, u + q * .85 + .05, f + 2.25, 1.15, 1.25, 'plain_trim')
                a, b, c, d = s[k].at(u - 1.1, f + 2.2, 1.45), s[k].at(u + 1.1, f + 2.2, 1.45), s[k].at(u + 1.1, f + 2.65, 0), s[k].at(u - 1.1, f + 2.65, 0)
                slab(p, a, b, c, d, roof)
            else:
                s[k].window(u, f + .85, .8, 1.15)
    gable(p, w, l, f + h, rise, roof, wall=wall)
    for x, z, ww, ll in wings:                                  # cross wing: ridge along x
        g = Geo()
        t = walls(g, ll, ww, f, f + h, wall)
        for k, L in enumerate((ll, ww, ll, ww)):
            for i in range(max(1, int(L / windows))):
                t[k].window(L * (i + .5) / max(1, int(L / windows)), f + .85, .8, 1.15)
        gable(g, ll, ww, f + h, rise * ll / w, roof, wall=wall)
        feet(g, ll, ww, f, 2.9)
        p.add(g, move(x, 0, z) @ rot('y', 90))
    if stack:
        p.add(block(.6, f + h + rise + .9, .6, 'brick_stack', .01).moved(move(w * .22, 0, l * .12)))
    return p


def pavilion(name, w, l, roof, h=2.6, rise=1.3):
    p = part(name, height=h + rise)
    for x in np.linspace(-w / 2 + .3, w / 2 - .3, max(2, round(w / 4) + 1)):
        for z in np.linspace(-l / 2 + .3, l / 2 - .3, max(2, round(l / 3.5) + 1)):
            if abs(x) > w / 2 - .4 or abs(z) > l / 2 - .4:
                p.add(block(.16, h, .16, 'plain_trim', .01).moved(move(x, 0, z)))
    hip(p, w, l, h, rise, roof, .4)
    p.add(block(w - .4, .12, l - .4, 'concrete_foot', .01))
    for z in np.linspace(-l * .3, l * .3, max(2, round(l / 3.4))):
        p.add(block(1.8, .06, .75, 'timber_white', .01).moved(move(0, .86, z)))
        for q in (-.65, .65):
            p.add(block(1.8, .05, .26, 'timber_white', .01).moved(move(0, .55, z + q)))
            p.add(bar((-.7, .12, z + q), (-.7, .85, z - q * .4), .06, .09, 'timber_white')), p.add(bar((.7, .12, z + q), (.7, .85, z - q * .4), .06, .09, 'timber_white'))
    return p


def solar_shed():
    p = part('pk_solar', height=3.2)
    for x in np.linspace(-8, 8, 6):
        for z, h in ((-2.4, 2.4), (2.4, 3.0)):
            p.add(block(.14, h, .14, 'metal_post', .01).moved(move(x, 0, z)))
    slab(p, (8.6, 2.38, -2.9), (-8.6, 2.38, -2.9), (-8.6, 3.1, 2.9), (8.6, 3.1, 2.9), 'plain_solar', .06, 'metal_post')
    for k in range(18):
        x = -8.6 + 17.2 * k / 17
        p.add(bar((x, 2.392, -2.9), (x, 3.112, 2.9), .035, .012, 'metal_post'))
    for k in range(1, 4):
        t = k / 4
        p.add(bar((-8.6, 2.392 + .72 * t, -2.9 + 5.8 * t), (8.6, 2.392 + .72 * t, -2.9 + 5.8 * t), .035, .012, 'metal_post', up=(0, 1, 0)))
    return p


# The ramp follows the west shore: x, z in the frame of the Keys, from the photo. Heights: bridge deck to ground.
RAMP = [(-1538.0, 1263.9, 9.1), (-1535.2, 1276.0, 8.3), (-1531.5, 1289.5, 6.9), (-1526.2, 1304.4, 5.2), (-1519.5, 1319.4, 3.4), (-1509.0, 1331.4, 1.5)]
RAMP_AT = (-1525., 1297.)


def ramp():
    """Timber trestle of 1938 with a plank kerb and white rails, creosoted bents every 4.3 m. Origin at RAMP_AT, axes of the world."""
    p = part('pk_ramp', height=10)
    q = spline(np.array([(x - RAMP_AT[0], y, z - RAMP_AT[1]) for x, z, y in RAMP]), step=1.4)
    W = 2.55
    p.add(sweep(outline([(-W, -.22), (W, -.22), (W, 0), (-W, 0)]), q, 'concrete_ramp', caps=True))
    for s in (-1, 1):
        off = lambda a, b: outline([(s * W - a, b), (s * W + a, b), (s * W + a, b + 2 * a), (s * W - a, b + 2 * a)])  # noqa: E731
        p.add(sweep(off(.09, 0), q, 'timber_white')).add(sweep(off(.05, .55), q, 'timber_white')).add(sweep(off(.06, .95), q, 'timber_white'))
    T = unit(np.gradient(q, axis=0) * [1, 0, 1])
    R = np.stack([-T[:, 2], 0 * T[:, 0], T[:, 0]], 1)
    for i in range(0, len(q), 2):
        for s in (-1, 1):
            a = q[i] + R[i] * s * W
            p.add(block(.12, 1.1, .12, 'timber_white').moved(move(a[0], a[1] - .1, a[2])))
    for i in range(1, len(q) - 2, 3):
        top, h = q[i] - [0, .55, 0], q[i][1] - .55 - .4
        if h < .8:
            continue
        p.add(bar(top - R[i] * (W + .2) + [0, .16, 0], top + R[i] * (W + .2) + [0, .16, 0], .3, .3, 'timber_ramp'))
        foot = [top + R[i] * o * (1 + .10 * h * abs(o) / W * .5) - [0, h + .5, 0] for o in (-W, -W * .35, W * .35, W)]
        for o, b in zip((-W, -W * .35, W * .35, W), foot):
            p.add(tube([b, top + R[i] * o * .95], .15, 'timber_ramp', 7))
        for a, b in ((0, 3), (3, 0)):
            p.add(bar(foot[a] + [0, .7, 0], top + R[i] * (W * .95 if b else -W * .95) - [0, .1, 0], .08, .22, 'timber_ramp'))
        if i + 3 < len(q) - 2:                                  # braces to the next bent
            for o in (-W, W):
                p.add(bar(q[i] + R[i] * o - [0, .8 + h * .75, 0], q[i + 3] + R[i + 3] * o - [0, .75, 0], .07, .2, 'timber_ramp'))
    p.floor = .4
    return p


def levels(build):
    """The same house three times, each time with less."""
    p = build()
    for n in (1, 2):
        LEVEL[0] = n
        p.lod(n, build())
    LEVEL[0] = 0
    return p


def parts():
    houses = [levels(f) for f in (tenders_house, foremans_house, *HOUSES)]
    return houses + [pavilion('pk_pavilion', 12.4, 6.6, 'fabric_tent'), pavilion('pk_picnic', 7.4, 13.0, 'seam_white'), solar_shed(), ramp()]


HOUSES = [lambda: long_house('pk_quarters', 8.6, 15.2, 'batten_white', 'shingle_pale', stack=True),
          lambda: long_house('pk_commissary', 9.6, 19.2, 'batten_white', 'seam_white', rise=2.0),
          lambda: long_house('pk_dining', 9.4, 25.5, 'batten_white', 'shingle_dark', wings=((1.2, -7.6, 15.5, 6.4), (-3.4, 5.5, 8.5, 5.6)), rise=1.9),
          lambda: long_house('pk_paint', 6.0, 10.4, 'batten_yellow', 'shingle_dark', rise=1.6),
          lambda: long_house('pk_cottage', 5.6, 7.4, 'siding_white', 'seam_white', rise=1.5),
          lambda: long_house('pk_shed', 4.4, 5.8, 'batten_white', 'shingle_pale', f=.3, h=2.3, rise=1.0, windows=2.6)]


# part, x, z, heading in degrees: read off the aerial photo.
PLACES = [['pk_foreman', -1491.6, 1221.5, 174], ['pk_quarters', -1452.0, 1210.6, 86], ['pk_quarters', -1434.0, 1210.6, 175], ['pk_shed', -1403.5, 1212.6, 90],
          ['pk_tender', -1477.8, 1279.2, 173], ['pk_tender', -1457.7, 1278.2, 173], ['pk_commissary', -1435.9, 1264.7, 174], ['pk_cottage', -1426.4, 1261.2, 84],
          ['pk_pavilion', -1415.2, 1270.7, 86], ['pk_cottage', -1422.2, 1289.1, 175], ['pk_paint', -1430.6, 1298.7, 84], ['pk_dining', -1446.0, 1323.8, 173],
          ['pk_picnic', -1464.7, 1331.7, 173], ['pk_shed', -1511.2, 1315.6, 150], ['pk_solar', -1462.0, 1352.0, 96]]

if __name__ == '__main__':
    if 'look' in sys.argv:
        items = [(p, move(20 * (i % 4), 0, 24 * (i // 4))) for i, p in enumerate(q for q in parts() if q.name != 'pk_ramp')]
        shot('pigeon-parts', items, {'pos': (18, 16, -34), 'look': (30, 1, 16), 'fov': 50}, (1700, 950), on='ground', sun=(-30, 48), bake=True, samples=40)
    else:
        export('pigeon_key', parts(), max_kb=300)
        out = REPO / 'src/world/structures/pigeon-key.js'
        rows = [[n, x, z, round(math.radians(h), 3)] for n, x, z, h in PLACES] + [['pk_ramp', *RAMP_AT, 0]]
        out.write_text('// Houses of Pigeon Key: [part, x, z, heading]. Written by tools/blender/structures/pigeon_key.py.\nexport default ' + json.dumps(rows) + ';\n', encoding='utf8', newline='\n')

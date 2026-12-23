"""carkit - bodies of road vehicles as fair surfaces, about 2,000 triangles each.

A car is a tub (one skin that runs round nose, flanks and tail, from the sill to the shoulder line), decks (bonnet
and boot), and a cabin (another skin round windscreen, side windows and rear window) with a roof. Windows, lamps,
grille and shut lines are patches that follow these skins a few millimetres outside.

    Body(spec, level)     spec: lengths in metres, curves as points over u = distance from the front bumper
    b.on(cs, los, his)    a patch on the tub. c: place on the loop, made with b.nose(t) b.flank(u) b.tail(t)
    b.cabin([(q0, q1, lo, hi)])   panes of glass in the cabin skin. q: 0 middle of the windscreen, 1 pillar, 2 rear
                          pillar, 3 middle of the rear window, heights from 0 (foot) to 1 (roof)

Axes: x right, y up, front at -z, wheels on y = 0, origin in the middle of the length.
"""
from lake import *  # noqa: F401,F403
import st
from st import block, lathe, mat, move, patch, quad, rot, scale

PAINT = mat('plain_car_tint', '#ffffff', .22, 0)
TRIM = mat('plain_trim', '#15171a', .55, 0)
TYRE = mat('plain_tyre', '#1b1c1e', .88, 0)
ALLOY = mat('plain_alloy', '#aeb3b8', .32, 1)
CHROME = mat('plain_chrome', '#d5d8db', .12, 1)
WHITE = mat('plain_white', '#e9ebec', .30, 0)
GLASS = mat('glass_car', '#0d1418', .05, 0)
LAMP = mat('light_head', '#eef2f5', .12, 0)
RED = mat('light_red', '#a3120f', .18, 0)
AMBER = mat('light_amber', '#d9801c', .2, 0)
PLATE = mat('plain_plate', '#e4e8ea', .4, 0)

CARS = ['#e8e9e9', '#e8e9e9', '#e8e9e9', '#111214', '#111214', '#1b1d20', '#5a5e63', '#5a5e63', '#7d8186', '#a9adb1', '#b9bcbf', '#1d3557', '#274b7a', '#8c1c1c', '#a62222',
        '#3b4a3f', '#7a6a55', '#2f4858']


def curve(points):
    """Monotone cubic through (u, value) points: no overshoot between two of them."""
    x, y = np.asarray(points, float).T
    h, d = np.diff(x), np.diff(y) / np.diff(x)
    m = np.concatenate([d[:1], np.where(d[:-1] * d[1:] > 0, 2 * d[:-1] * d[1:] / np.where(d[:-1] + d[1:] == 0, 1, d[:-1] + d[1:]), 0), d[-1:]])

    def f(u):
        u = np.clip(np.asarray(u, float), x[0], x[-1])
        i = np.clip(np.searchsorted(x, u, 'right') - 1, 0, len(h) - 1)
        t = (u - x[i]) / h[i]
        return (1 + 2 * t) * (1 - t) ** 2 * y[i] + t * (1 - t) ** 2 * h[i] * m[i] + t * t * (3 - 2 * t) * y[i + 1] + t * t * (t - 1) * h[i] * m[i + 1]
    return f


def skin(grid, material, middle=(0, .6, 0), **kw):
    """Smooth surface through a grid of points, turned away from `middle`."""
    G = np.asarray(grid, float)
    g = patch(G, material, **kw)
    c = g.chunks[0]
    if np.einsum('ij,ij->', c.N, c.P - np.asarray(middle, float)) < 0:
        g = patch(G, material, flip=True, **kw)
    return g


def cells(grid, material, middle):
    """Smooth surface whose cells may differ: material(i, j) names the one between rows i, i+1 and columns j, j+1."""
    g = skin(grid, PAINT, middle)
    c = g.chunks[0]
    G = np.asarray(grid)
    n = G.shape[1]
    out, by = Geo(), {}
    for f in c.F:                                                   # points lie row by row
        i, j = np.min(f // n), np.min(f % n)
        by.setdefault(material(i, j), []).append(f)
    for m, F in by.items():
        out.chunks.append(Chunk(m, c.P, c.N, c.uv, F))
    return out


# Front and rear in plan: share of the half width, metres behind the foremost point.
FRONT = [(0, 0), (.30, .006), (.55, .022), (.74, .062), (.87, .13), (.95, .22), (1.0, .40)]
REAR = [(0, 0), (.35, .006), (.62, .022), (.80, .060), (.91, .12), (.97, .20), (1.0, .36)]
# Width over the height between sill (0) and shoulder (1).
SIDE = [(0, .945), (.10, .975), (.32, .995), (.55, 1.0), (.72, .998), (.86, .985), (.95, .968), (1.0, .945)]


class Body:
    def __init__(self, s, level=0):
        self.s, self.level, self.out = s, level, Geo()
        L, self.W = s['L'], s['W'] / 2
        self.L, self.z0 = L, -L / 2
        self.sill, self.belt = s.get('sill', .21), curve(s['belt'])
        self.nose_, self.tail_ = curve(s['nose']), curve(s['tail'])
        self.side = curve(s.get('side', SIDE))
        self.plan = curve(s.get('plan', [(0, .965), (.8, .99), (1.4, 1), (L * .62, 1), (L - .7, .985), (L, .955)]))
        self.ax = (s['axle'], s['axle'] + s['wheelbase'])
        self.ra, self.rt = s['arch'], s['tyre']
        self.fu = curve(s.get('front', FRONT))
        self.ru = curve(s.get('rear', REAR))
        self.u0, self.u1 = .40, L - .36                              # where nose and tail go over into the flank
        self.foot = curve(s.get('foot', [(0, self.sill), (L, self.sill)]))

    # ---- the tub -------------------------------------------------------------------------------

    def nose(self, t):
        return t

    def flank(self, u):
        return 1 + (u - self.u0)

    def tail(self, t):
        return 1 + (self.u1 - self.u0) + (1 - t)

    def _u(self, c):
        """Distance from the front of a place on the loop, for the shoulder line."""
        c = abs(c)
        k = 1 + self.u1 - self.u0
        return self.fu(c) * 1. if c < 1 else self.u0 + c - 1 if c <= k else self.L - self.ru(1 + k - c)

    def bottom(self, c):
        u = float(self._u(c))
        y = float(self.foot(u))
        if 1 <= abs(c) <= 1 + self.u1 - self.u0:
            for a in self.ax:
                if abs(u - a) < self.ra:
                    y = max(y, self.rt + math.sqrt(self.ra ** 2 - (u - a) ** 2) * self.s.get('archsquash', 1))
        return y

    def top(self, c):
        return float(self.belt(self._u(c)))

    def at(self, c, y):
        """Point of the skin at height y."""
        a, k = abs(c), 1 + self.u1 - self.u0
        u = float(self._u(c))
        f = (y - self.sill) / max(self.belt(u) - self.sill, .05)
        w = self.W * float(self.side(np.clip(f, 0, 1))) * float(self.plan(u))
        if a < 1:
            x, u = w * a, float(self.nose_(y)) * (1 - a ** 4 * .75) + float(self.fu(a)) * 1.
        elif a <= k:
            x = w
            near, far = (self.u0 + .5 - u) / .5, (u - self.u1 + .5) / .5
            u += .25 * float(self.nose_(y)) * max(0, near) ** 2 - .25 * float(self.tail_(y)) * max(0, far) ** 2
        else:
            t = 1 + k - a
            x, u = w * t, self.L - float(self.tail_(y)) * (1 - t ** 4 * .75) - float(self.ru(t))
        return np.array([math.copysign(x, c) if c else x * 0, y, self.z0 + u])

    def normal(self, c, y, e=.004):
        a = self.at(c + e, y) - self.at(c - e, y)
        b = self.at(c, y + e) - self.at(c, y - e)
        n = unit(np.cross(a, b))
        return n if n @ (self.at(c, y) - np.array([0, .5, np.clip(self.at(c, y)[2], self.z0 + .9, -self.z0 - .9)])) > 0 else -n

    def columns(self):
        """Places round half the car, closer together at the wheel arches and the corners."""
        lv = self.level
        n = {0: (0, .30, .55, .74, .87, .95), 1: (0, .55, .87), 2: (0, .80)}[lv]
        cs = [self.nose(t) for t in n]
        us = [self.u0, self.u1]
        for a in self.ax:
            th = {0: np.linspace(-1, 1, 8), 1: np.linspace(-1, 1, 5), 2: ()}[lv]
            low = self.sill + .001
            half = math.sqrt(max(self.ra ** 2 - max(low - self.rt, 0) ** 2, 0)) if low > self.rt else self.ra
            us += [a + half * math.sin(t * math.pi / 2) for t in th]
            if len(th):                                              # the arch ends on the sill
                us += [a - half - .012, a + half + .012]
        if lv < 2:
            m = self.ax
            us += [m[0] + (m[1] - m[0]) * f for f in ((.36, .64) if lv == 0 else (.5,))]
        cs += [self.flank(u) for u in sorted(us) if self.u0 - .02 <= u <= self.u1 + .02]
        cs += [self.tail(t) for t in n[::-1]]
        return cs

    def tub(self, rows=None):
        rows = rows or {0: (0, .20, .48, .74, .90, 1), 1: (0, .3, .75, 1), 2: (0, .7, 1)}[self.level]
        cs = self.columns()
        cs = [-c for c in cs[:0:-1]] + cs[:-1]
        cs = [c for c in cs]
        G = [[self.at(c, self.bottom(c) + (self.top(c) - self.bottom(c)) * v) for v in rows] for c in [*cs, cs[0]]]
        self.out.add(skin(np.array(G), PAINT, (0, .55, 0)))
        return self

    def on(self, cs, lo, hi, material, off=.007, rows=None, both=True):
        """Patch over the tub between two heights. lo, hi: number or one per place. It is cut fine enough to stay
        outside the skin where that is round."""
        cs = np.asarray(cs, float)
        off *= self.level + 1                                        # far levels need more room between two skins
        order = np.argsort(cs)
        lo, hi, cs = np.broadcast_to(lo, cs.shape)[order], np.broadcast_to(hi, cs.shape)[order], cs[order]
        k = 1 + self.u1 - self.u0
        if self.level == 0:
            fine = [cs[0]]
            for a, b in zip(cs, cs[1:]):
                round_ = a < 1.1 or b > k - .1
                m = max(1, int(math.ceil((b - a) / (.13 if round_ else 1.) - .01)))
                fine += list(np.linspace(a, b, m + 1)[1:])
            lo, hi, cs = np.interp(fine, cs, lo), np.interp(fine, cs, hi), np.array(fine)
        rows = rows or (2 if self.level else max(2, int(math.ceil((hi - lo).max() / .11)) + 1))
        for m in ((1, -1) if both else (1,)):
            G = [[self.at(c * m, y) + self.normal(c * m, y) * off for y in np.linspace(a, b, rows)] for c, a, b in zip(cs, lo, hi)]
            self.out.add(skin(np.array(G), material, (0, .5, float(np.clip(np.mean([p[0][2] for p in G]), self.z0 + 1, -self.z0 - 1)))))
        return self

    def line(self, u, lo, hi, w=.010, material=TRIM, rows=5):
        """Shut line across the flank."""
        us = np.atleast_1d(u)
        for m in (1, -1):
            ys = np.linspace(lo, hi, rows)
            uu = np.interp(np.linspace(0, 1, rows), np.linspace(0, 1, len(us)), us)
            G = [[self.at(m * self.flank(a + d), y) + self.normal(m * self.flank(a), y) * .004 for a, y in zip(uu, ys)] for d in (-w / 2, w / 2)]
            self.out.add(skin(np.array(G), material, (0, .5, float(np.clip(G[0][0][2], self.z0 + 1, -self.z0 - 1)))))
        return self

    def deck(self, a, b, crown, xs=None, rows=4):
        """Bonnet (a = 'nose') or boot lid (b = 'tail'): closes the tub from shoulder to shoulder."""
        lv = self.level
        xs = xs or {0: (1, .94, .75, .45, .15), 1: (1, .8, .3), 2: (1, .3)}[lv]
        xs = np.array([*xs, *[-x for x in xs[::-1]]])
        ts = {0: (.02, .30, .55, .74, .87, .95), 1: (.02, .55, .87), 2: (.02, .8)}[lv]
        cs = [self.nose(t) for t in ts] if a == 'nose' else []
        ua, ub = (self.u0 if a == 'nose' else a), (self.u1 if b == 'tail' else b)
        cs += [self.flank(u) for u in np.linspace(ua, ub, max(2, rows if lv == 0 else 2))]
        cs += [self.tail(t) for t in ts[::-1]] if b == 'tail' else []
        f = curve(crown)
        G = []
        for c in cs:
            p = self.at(c, self.top(c))
            h = float(f(self._u(c)))
            G.append([(p[0] * x, p[1] + h * (1 - abs(x) ** 2.6), p[2]) for x in xs])
        self.out.add(skin(np.array(G), PAINT, (0, -3, 0)))
        return self

    def under(self):
        """Dark floor and wheel houses, so that nothing can be seen through."""
        y, w = self.sill + .03, self.W * .92
        out_ = [(-w * .72, -self.L / 2 + .16), (w * .72, -self.L / 2 + .16), (w, -self.L / 2 + .55), (w, self.L / 2 - .5), (w * .72, self.L / 2 - .14), (-w * .72, self.L / 2 - .14), (-w, self.L / 2 - .5),
                (-w, -self.L / 2 + .55)]
        P = np.array([(x, y, z) for x, z in out_])
        F = np.array([(0, i, i + 1) for i in range(1, 7)])
        for up in (-1, 1):
            self.out.add(st.chunk(TRIM, P, np.tile((0, up, 0), (8, 1)), P[:, [0, 2]], F))
        if self.level < 2:
            for a in self.ax:
                th = np.linspace(-1, 1, 7 if self.level == 0 else 5)
                for m in (1, -1):
                    G = []
                    for t in th:
                        u = a + self.ra * math.sin(t * math.pi / 2)
                        p = self.at(m * self.flank(u), self.bottom(self.flank(u)) + .001)
                        G.append([p - (m * .004, 0, 0), (m * (self.W - .34), p[1], p[2])])
                    g = skin(np.array(G), TRIM, (0, 9, self.z0 + a))
                    for c in g.chunks:                               # the inside of the arch looks down at the wheel
                        c.C = np.tile([.25, .25, .25, 1.], (len(c.P), 1))
                    self.out.add(g)
        return self

    # ---- the cabin -----------------------------------------------------------------------------

    def cabin(self, panes, material=PAINT, bulge=.018):
        """panes: (q0, q1, lo, hi[, material]) windows of one side; the skin is cut along their edges.
        The spec gives cowl (u in the middle, u at the pillar), screen (u of the roof edge: middle, pillar), rear (the
        same for the rear roof edge), back (rear window foot: middle, pillar), roof (height in the middle, at the rail,
        fall towards the ends), foot and rail (half widths)."""
        s, lv = self.s['cabin'], self.level
        self.bulge = bulge
        panes = [(*p, GLASS)[:5] for p in panes]
        if lv == 2:                                                  # one height for all panes, no posts
            panes = [(q0, q1, -1, 2, m) for q0, q1, _, _, m in panes if m == GLASS]
        cuts = {0., 1., 2., 3.}
        for q0, q1, *_ in panes:
            cuts |= {q0, q1}
        step = {0: (.34, .45), 1: (1, 1), 2: (3, 3)}[lv]
        q = []
        cuts = sorted(cuts)
        for a, b in zip(cuts, cuts[1:]):
            n = max(1, int(math.ceil((b - a) / (step[0] if a < 1 or a >= 2 else step[1]) - .01)))
            q += list(np.linspace(a, b, n + 1)[:-1])
        q = [-v for v in (q + [3.])[:0:-1]] + q + [3.]
        q[0] = -3.
        rows = sorted({-.10 if lv == 0 else -.05, .97, *[v for p in panes for v in p[2:4] if 0 < v < 1], *((.5,) if lv == 0 else ())})

        def material_of(i, j):
            m, v = abs((q[i] + q[i + 1]) / 2), (rows[j] + rows[j + 1]) / 2
            return next((p[4] for p in panes if p[0] < m < p[1] and p[2] < v < p[3]), material)
        self.out.add(cells([[self.shell(a, v) for v in rows] for a in q], material_of, (0, 1.0, self.z0 + (s['cowl'][0] + s['back'][0]) / 2)))
        xs = {0: (1.0, .93, .66, .30, 0), 1: (1, .5), 2: (1,)}[lv]
        xs = [*xs, *[-x for x in xs[::-1] if x]]
        G = []
        for t in np.linspace(0, 1, {0: 6, 1: 3, 2: 2}[lv]):
            row_ = []
            for x in xs:
                a, b = self.shell(abs(x), .97), self.shell(3 - abs(x), .97)
                edge = self.shell(1 + t, .97)
                fall = (s['roof'][2] if len(s['roof']) > 2 else 0) * (2 * t - 1) ** 2
                mid = s['roof'][0] - fall if 0 < t < 1 else (a if t == 0 else b)[1]
                y = edge[1] + (mid - edge[1]) * (1 - abs(x) ** 3.2) if 0 < t < 1 else mid
                row_.append((x * edge[0], y + .003, a[2] + (b[2] - a[2]) * t))
            G.append(row_)
        self.out.add(skin(np.array(G), material, (0, -3, 0)))
        return self

    def shell(self, q, v):
        """Point of the cabin skin: q round the car, v from foot (0) to roof (1)."""
        if abs(q) > 3:                                               # past the middle of the rear window
            q = -math.copysign(6 - abs(q), q)
        s, a = self.s['cabin'], abs(q)
        foot, rail = s['foot'], s['rail']
        yb = lambda u: float(self.belt(np.clip(u, 0, self.L))) + s.get('lift', .0)

        def edge(mid, pillar, half, t):
            """Curve of a screen edge from the middle (t 0) to the pillar (t 1)."""
            return half * t, mid + (pillar - mid) * t ** 2.2
        if a <= 1:
            x0, u0 = edge(*s['cowl'], foot, a)
            x1, u1 = edge(*s['screen'], rail, a)
        elif a >= 2:
            x0, u0 = edge(*s['back'], s.get('foot2', foot), 3 - a)
            x1, u1 = edge(*s['rear'], s.get('rail2', rail), 3 - a)
        else:
            t = a - 1
            x0, u0 = foot + (s.get('foot2', foot) - foot) * t, s['cowl'][1] + (s['back'][1] - s['cowl'][1]) * t
            x1, u1 = rail + (s.get('rail2', rail) - rail) * t, s['screen'][1] + (s['rear'][1] - s['screen'][1]) * t
            k = 4 * t * (1 - t)
            x0, x1 = x0 + .012 * k, x1 + .02 * k
        y0 = yb(u0)
        r = s['roof']
        y1 = r[1] + (r[0] - r[1]) * .55 * (1 - min(1, (a if a <= 1 else 3 - a if a >= 2 else 1)) ** 2)
        b = getattr(self, 'bulge', .018) * 4 * v * (1 - v) if 0 < v < 1 else 0
        p = np.array([x0 + (x1 - x0) * v, y0 + (y1 - y0) * v, u0 + (u1 - u0) * v])
        side = 1 if 1 <= a <= 2 else 0
        p[0] += b * (side + (1 - side) * .3)
        p[2] += (-b if a < 1 else b if a > 2 else 0) * .9
        return np.array([math.copysign(p[0], q), p[1], self.z0 + p[2]])

    # ---- parts --------------------------------------------------------------------------------

    def wheels(self, width=.225, rim=.70, spokes=5, track=None, colour=ALLOY, twin=None):
        for a in self.ax:
            for m in (1, -1):
                x = (track or self.W - .025)
                self.out.add(wheel(self.rt, width, rim, spokes, self.level, colour), move(m * x, self.rt, self.z0 + a) @ (rot('y', 90) if m > 0 else rot('y', -90)))
        return self

    def mirrors(self, q=1.06, v=.12, size=(.20, .13, .09), material=PAINT):
        if self.level < 2:
            for m in (1, -1):
                p = self.shell(q * m, v)
                self.out.add(block(*size, material, .025 if self.level == 0 else 0, taper=(.9, .8)), move(p[0] + m * size[0] * .62, p[1] - .02, p[2] - .02))
                self.out.add(quad(*[(p[0] + m * size[0] * .62 + dx * size[0] * .42, p[1] - .005 + dy * size[1] * .78, p[2] - .02 + size[2] / 2 + .002) for dx, dy in ((-1, 0), (1, 0), (1, 1), (-1, 1))], GLASS))
        return self


def wheel(r, width, rim=.70, spokes=5, level=0, colour=ALLOY):
    """Wheel with its face towards +z (outside), centre at the origin of the face."""
    n = {0: 14, 1: 8, 2: 6}[level]
    rr = r * rim
    if level == 2:                                                  # two discs: far away nobody sees the tread
        return lathe([(r, 0), (0, 0)], TYRE, 7).add(lathe([(rr * .9, .004), (0, .004)], colour, 5))
    if level == 1:
        return lathe([(r, -width), (r, -.01), (rr, 0)], TYRE, n).add(lathe([(rr, 0), (0, -.03)], colour, n))
    g = lathe([(r * .97, -width), (r, -width * .88), (r, -width * .10), (r * .95, 0), (rr * 1.01, .002)], TYRE, n)
    g.add(lathe([(rr * 1.01, .002), (rr * .92, -.006)], colour, n))
    g.add(ink(lathe([(rr * .93, -.050), (0, -.050)], TYRE, 10), (.5, .5, .5)))
    for i in range(spokes):                                         # star of wedges with one lit flank each
        a = 2 * math.pi * i / spokes
        d, e = np.array([math.cos(a), math.sin(a), 0]), np.array([-math.sin(a), math.cos(a), 0])
        w0, w1 = rr * .20, rr * (.17 if spokes < 7 else .11)
        z0, z1 = np.array([0, 0, -.022]), np.array([0, 0, -.010])
        o, t = d * rr * .10, d * rr * .95
        top = [o - e * w0 + z0, t - e * w1 + z1, t + e * w1 + z1, o + e * w0 + z0]
        g.add(quad(*top, colour))
        g.add(quad(top[1], top[0], top[0] - (0, 0, .03), top[1] - (0, 0, .03), colour))
        g.add(quad(top[3], top[2], top[2] - (0, 0, .03), top[3] - (0, 0, .03), colour))
    return g.add(lathe([(rr * .20, -.012), (0, -.010)], colour, 7))


# ---- boxes on wheels: buses, trucks, carts ---------------------------------------------------------

def slab(profile, width, material, bevel=.05, bseg=2, r=0., seg=3):
    """Body with one side view and a constant width. profile: (z, y[, corner radius]) round the side, any direction."""
    from st import frame, outline, sheet
    pts = [(-p[0], *p[1:]) for p in profile]
    a = sum(p[0] * q[1] - q[0] * p[1] for p, q in zip(pts, pts[1:] + pts[:1]))
    if bseg == 1 and bevel <= .05:                                   # far levels: sharp edges
        bevel, pts = 0, [p[:2] if seg == 1 else p for p in pts]
    half = sheet(outline(pts if a > 0 else pts[::-1], r, seg), material, width / 2, bevel, bseg).moved(frame((width / 2, 0, 0), (1, 0, 0)))
    return half.add(half.mirrored())


def side_plate(profile, x, material, both=True, r=.04, seg=2):
    """Flat window, door or stripe on a side wall at x. profile: (z, y[, radius])."""
    from st import frame, outline, sheet
    pts = [(-p[0], *p[1:]) for p in profile]
    a = sum(p[0] * q[1] - q[0] * p[1] for p, q in zip(pts, pts[1:] + pts[:1]))
    g = sheet(outline(pts if a > 0 else pts[::-1], r, seg), material, 0, 0).moved(frame((x, 0, 0), (1, 0, 0)))
    return g.add(g.mirrored()) if both else g


def rect_z(z0, z1, y0, y1):
    return [(z0, y0), (z1, y0), (z1, y1), (z0, y1)]


def axle(z, half, r, width, level, rim=.62, spokes=6, colour=ALLOY, twin=False):
    """Two wheels, faces outside at x = +-half. twin: a pair of tyres on each side with the dished face of a truck."""
    g = Geo()
    w = wheel(r, width, rim, spokes, level, colour)
    for m in (1, -1):
        M = move(m * half, r, z) @ (rot('y', 90) if m > 0 else rot('y', -90))
        g.add(w, M)
        if twin and level < 2:
            g.add(lathe([(r * .96, -width * 2.25), (r, -width * 2.15), (r, -width * 1.25), (r * .96, -width * 1.15)], TYRE, 12 if level == 0 else 7), M)
    return g

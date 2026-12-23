"""Windscreens, canopies, frames and wipers.

A `Sheet` is a glass surface between two guide curves (sill and top edge, Blender metres):

    g = Sheet(sill, head, bulge=.01, inside=(0, -1, 1))
    pane(s, d, g, g.outline(radius=.04))                      glass with polished edges
    rim(s, d, g, g.outline(radius=.04), channel(), 'chrome')  frame, gasket or sealant around it
    rail(s, d, g, 1., head_section, 'chrome')                 profile along one height of the sheet
    post(s, d, g, .5, bar_section(.05, .02), 'chrome')        profile across the sheet
    bolts(s, d, g, line, pitch=.1, head='cup')                fastener row on the glass

Pattern coordinates: u metres along the sheet from the start of the guides, v metres up the pane (UV0 of the glass, so
rain runs along V). Glass is one double sided face with real polished edges; the engine mirrors on both sides.
Ready parts: screen(), screen_panel(), facets() for flat panes bolted into a frame (B24), wiper(), brace().
"""
import math

import numpy as np
from mathutils import Matrix

from .base import detail_of, frame, part
from .hardware import move, screw, screws, turn
from .quilt import Skin, normal_of
from .shell import (Curve, Shell, ball, box_outline, cap, circle_outline, ellipse_outline, fillet, inset, lathe, loft, plate, sweep, tube,
                    turned, unit)


class Sheet:
    def __init__(self, sill, head, bulge=0., inside=(0, 0, 0), t0=0., t1=1.):
        """sill, head: points of the lower and upper edge, walked the same way. bulge: swell in the middle of the
        height, away from `inside`. t0, t1: use only a part of the guides (0..1)."""
        self.a = sill if isinstance(sill, Curve) else Curve(sill)
        self.b = head if isinstance(head, Curve) else Curve(head)
        self.t0, self.t1, self.bulge = t0, t1, bulge
        self.length = (self.a.length + self.b.length) / 2 * (t1 - t0)
        t = np.linspace(t0, t1, 41)
        self._t, self._h = t, np.linalg.norm(self.b.at(t * self.b.length) - self.a.at(t * self.a.length), axis=1)
        self.height = float(self._h.mean())
        self.sign = 1.
        m = np.array([self.length / 2]), np.array([self.height / 2])
        p, n = self.surface(*m)[0], normal_of(self.surface, *m)[0]
        self.sign = 1. if (p - np.asarray(inside, float)) @ n > 0 else -1.

    def t(self, u):
        return self.t0 + np.asarray(u, float) / self.length * (self.t1 - self.t0)

    def tall(self, u):
        return np.interp(self.t(u), self._t, self._h)

    def surface(self, u, v):
        u, v = np.asarray(u, float), np.asarray(v, float)
        t = self.t(u)
        w = v / self.tall(u)
        p, q = self.a.at(t * self.a.length), self.b.at(t * self.b.length)
        x = p + (q - p) * w[:, None]
        if self.bulge:
            along = self.a.tangent(t * self.a.length)
            x = x + unit(np.cross(along, q - p)) * (self.sign * self.bulge * 4 * w * (1 - w))[:, None]
        return x

    def normal(self, u, v):
        return self.sign * normal_of(self.surface, np.asarray(u, float), np.asarray(v, float))

    def outline(self, radius=.0, inset=0., u0=0., u1=None, v0=0., v1=None, radii=None, detail='near'):
        """Closed line in the pattern that follows both edges of the sheet, corners rounded. radii: four values from
        the lower start corner, counter-clockwise."""
        u1 = self.length if u1 is None else u1
        u = np.linspace(u0 + inset, u1 - inset, 41)
        top = self.tall(u) - inset if v1 is None else np.minimum(self.tall(u) - inset, v1)
        k = _simple(np.column_stack([u, top]), detail_of(detail).pick(.0004, .0012, .004))
        pts = [(u[0], v0 + inset), (u[-1], v0 + inset)] + [(u[i], top[i]) for i in k[::-1]]
        r = radii or [radius] * 4
        rr = [r[0], r[1], r[2]] + [.02] * (len(k) - 2) + [r[3]]
        return fillet(_open_corners(pts, rr), _open_corners(pts, rr, True), detail, True)


def _simple(p, tol):
    """Indices of the points a line needs to stay within tol of all of them."""
    a, b = p[0], p[-1]
    t = unit(b - a)
    off = np.abs((p[:, 0] - a[0]) * t[1] - (p[:, 1] - a[1]) * t[0])
    i = int(np.argmax(off))
    if off[i] < tol or len(p) < 3:
        return [0, len(p) - 1]
    return _simple(p[:i + 1], tol) + [i + j for j in _simple(p[i:], tol)[1:]]


def _open_corners(pts, r, radii=False):
    """Drop points that lie inside the reach of a corner radius, so the fillet has room."""
    keep = []
    corners = [i for i, x in enumerate(r) if x > .021]
    for i, p in enumerate(pts):
        if i in corners or all(math.dist(p, pts[k]) > r[k] * 1.25 for k in corners):
            keep.append(r[i] if radii else p)
    return keep


# ---- sections: closed outlines in (outward, up) of the glass ---------------------------------------------

def bar_section(width=.040, thick=.014, radius=.004, offset=0., detail='near'):
    """Flat bar across the glass, `width` in the plane of the pane."""
    return box_outline(thick, width, radius, detail, (offset, 0))


def channel(depth=.020, thick=.016, lip=.006, radius=.0035, detail='near'):
    """Extrusion that grips the edge of a pane: `lip` covers the glass, `depth` stands outside it."""
    return box_outline(thick, depth + lip, radius, detail, (0, (depth - lip) / 2))


def tube_section(radius=.012, offset=(0, 0), detail='near'):
    return circle_outline(radius, detail, offset)


def bead(points, radii, detail='near'):
    """Any other section from corner points (outward, up), counter-clockwise."""
    return fillet(points, radii, detail, True)


def extrude(s, section, P, N, E, mat, closed=False, ends=True, occ=1.):
    """Carry a section along points P with outward normals N and in-plane directions E."""
    sec = np.asarray(section)
    X = P[:, None] + N[:, None] * sec[None, :, 0, None] + E[:, None] * sec[None, :, 1, None]
    M = N[:, None] * sec[None, :, 2, None] + E[:, None] * sec[None, :, 3, None]
    along = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]
    uv = np.stack(np.meshgrid(along, sec[:, 4], indexing='ij'), -1)
    s.grid(X, unit(M), uv, mat, occ)
    if ends and not closed:
        for i, j in ((0, 1), (-1, -2)):
            q = Shell()
            cap(q, [sec], 0, mat)
            p = q.P[0]
            face = P[i] + N[i] * p[:, :1] + E[i] * p[:, 1:2]
            s.add(face, np.tile(unit(P[i] - P[j]), (len(p), 1)), p[:, :2], q.faces[3][0], mat)


def follow(sheet, line, d):
    """A pattern line with just enough points: its own corners, and more only where the sheet bends below a segment."""
    q = np.asarray(line, float)[:, :2]
    at = lambda x: sheet.surface(x[:, 0], x[:, 1])
    a, b = q[:-1], q[1:]
    gap = np.linalg.norm(at((a + b) / 2) - (at(a) + at(b)) / 2, axis=1)
    m = np.clip(np.ceil(np.sqrt(gap / d.pick(.00025, .0009, .004))), 1, 60).astype(int)
    out = [a[i] + (b[i] - a[i]) * k / m[i] for i in range(len(a)) for k in range(m[i])]
    return np.array(out + [q[-1]])


def _ends(x):
    return 1e-9 < np.linalg.norm(np.asarray(x[0]) - np.asarray(x[-1]))


def _path(sheet, line):
    """Points, outward normals and in-plane outward direction along a pattern line."""
    q = np.asarray(line, float)[:, :2]
    P, N = sheet.surface(q[:, 0], q[:, 1]), sheet.normal(q[:, 0], q[:, 1])
    if _ends(q):
        T = unit(np.gradient(P, axis=0))
    else:
        T = np.empty_like(P)
        T[1:-1] = P[2:] - P[:-2]
        T[0] = T[-1] = P[1] - P[-2]
        T = unit(T)
    return P, N, unit(np.cross(T, N)) * sheet.sign


# ---- glass and frames ------------------------------------------------------------------------------------

def pane(s, d, sheet, outline=None, glass='glass', thick=.006, edge='glass_edge', bend=.0009):
    """The glass itself: one face in the middle of its thickness and a rounded, polished edge."""
    out = sheet.outline(detail=d) if outline is None else outline
    k = Skin(sheet.surface, out, roll=0., slack=0., flip=sheet.sign < 0)
    Q, T = k.pattern(d, rings=[])
    s.add(sheet.surface(Q[:, 0], Q[:, 1]), sheet.normal(Q[:, 0], Q[:, 1]), Q, T, glass)
    if edge and not d.far:
        P, N, E = _path(sheet, follow(sheet, out, d))
        t = thick / 2
        a = np.linspace(-1, 1, d.pick(4, 3, 2)) * math.radians(80)
        X = P[:, None] + N[:, None] * (t * np.sin(a))[None, :, None] + E[:, None] * (t * .5 * (np.cos(a) - 1))[None, :, None]
        M = N[:, None] * np.sin(a)[None, :, None] + E[:, None] * np.cos(a)[None, :, None]
        c = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]
        s.grid(X, unit(M), np.stack(np.meshgrid(c, a * t, indexing='ij'), -1), edge)


def rim(s, d, sheet, outline, section, mat):
    """Frame, gasket or sealant that follows a closed pattern line. The section's up points away from the pane."""
    P, N, E = _path(sheet, follow(sheet, outline, d))
    extrude(s, section, P, N, E, mat, closed=True)


def rail(s, d, sheet, share, section, mat, u0=0., u1=None, ends=True):
    """Profile along the sheet at a share of its height (0 sill, 1 top). The section's up points up the pane."""
    u = np.linspace(u0, sheet.length if u1 is None else u1, 9)
    u, v = follow(sheet, np.column_stack([u, sheet.tall(u) * share]), d).T
    P, N = sheet.surface(u, v), sheet.normal(u, v)
    e = 2e-3
    E = unit(sheet.surface(u, v + e) - sheet.surface(u, v - e))
    extrude(s, section, P, N, E, mat, ends=ends)
    return P, N, E


def post(s, d, sheet, u, section, mat, v0=0., v1=None, lean=0.):
    """Profile across the sheet at distance u. `lean` moves its top along the sheet (metres)."""
    H = float(sheet.tall(u + lean)) if v1 is None else v1
    v = np.linspace(v0, H, max(2, d.pick(9, 5, 3) if sheet.bulge or lean else d.pick(4, 3, 2)))
    k = u + lean * (v - v0) / max(H - v0, 1e-6)
    P, N = sheet.surface(k, v), sheet.normal(k, v)
    T = unit(np.gradient(P, axis=0))
    extrude(s, section, P, N, unit(np.cross(N, T)), mat)
    return P, N


def bolts(s, d, sheet, line, pitch=.10, size=.012, head='pan', mat='steel', lift=0., inner=False, margin=.0, washer=None):
    """Fasteners on a pattern line. inner=True puts them on the inside of the pane. washer: finish of a wide disc."""
    q = np.asarray(line, float)[:, :2]
    P, N = sheet.surface(q[:, 0], q[:, 1]), sheet.normal(q[:, 0], q[:, 1])
    c = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]
    n = max(1, int(round((c[-1] - 2 * margin) / pitch)))
    x = margin + (c[-1] - 2 * margin) * np.arange(n + (1 if _ends(q) else 0)) / n
    p = np.column_stack([np.interp(x, c, P[:, i]) for i in range(3)])
    m = unit(np.column_stack([np.interp(x, c, N[:, i]) for i in range(3)])) * (-1 if inner else 1)
    if washer:
        one = Shell()
        turned(one, [(size * .95, 0), (size * .95, .0012), (0, .0012)], [0, .0004, 0], washer, 'mid' if d.near else 'far', sides=d.pick(16, 10, 7))
        for a, b in zip(p, m):
            s.join(one, frame(a + b * lift, b))
        lift += .0012
    s.join(screws.shell(points=p + m * lift, normals=m, size=size, head=head, mat=mat, detail=d))


# ---- ready made ------------------------------------------------------------------------------------------

ARC = [(-1.05 * math.sin(a), .55 * math.cos(a) - .1, .0) for a in np.linspace(math.radians(95), math.radians(-95), 13)]


@part
def screen(s, d, sill=None, head=None, bulge=.004, inside=(0, -.5, .1), glass='glass', style='polished', posts=(.5,), radius=.03, thick=.006, screw_pitch=.16):
    """Wraparound windscreen between two guide curves.
    style 'polished' chrome channel with gasket and posts, 'black' anodised extrusion with rubber seal, 'free' tinted
    acrylic without a top frame, screwed to the deck through a flange (Cigarette, MTI)."""
    sill = ARC if sill is None else sill
    head = [(x * .93, y * .93 - .06, z + .30 * (1 - .75 * abs(x) ** 2.5)) for x, y, z in sill] if head is None else head
    g = Sheet(sill, head, bulge, inside)
    if style == 'free':
        pane(s, d, g, g.outline(.02, detail=d), glass, thick)
        rail(s, d, g, 0., bead([(-.008, -.004), (.012, -.004), (.012, .012), (.004, .030), (-.006, .030), (-.008, .012)], [.002, .003, .006, .003, .003, .003], d), 'gloss_black')
        u = np.linspace(.03, g.length - .03, 80)
        bolts(s, d, g, np.column_stack([u, np.full(80, .016)]), screw_pitch, .010, 'pan', lift=.0085)
        return
    metal, seal = {'polished': ('chrome', 'gasket'), 'black': ('black_alloy', 'gasket')}[style]
    edge = [0.] + [p * g.length for p in posts] + [g.length]
    for a, b in zip(edge[:-1], edge[1:]):
        out = g.outline(radius, .006, a, b, detail=d)
        pane(s, d, g, out, glass, thick)
        rim(s, d, g, out, bead([(-.0055, -.007), (.0055, -.007), (.0065, .001), (-.0065, .001)], [.002, .002, .0006, .0006], d), seal)
    rail(s, d, g, 1., bead([(-.010, -.010), (.010, -.010), (.013, .004), (.010, .018), (-.010, .018), (-.013, .004)], [.003, .003, .006, .005, .005, .006], d), metal)
    rail(s, d, g, 0., bead([(-.014, -.010), (.016, -.010), (.010, .012), (-.010, .012)], [.002, .002, .004, .004], d), metal)
    for p in [0., *posts, 1.]:
        post(s, d, g, p * g.length, bar_section(.030 if 0 < p < 1 else .022, .018, .004, detail=d), metal)
    if screw_pitch and d.near:
        u = np.linspace(.03, g.length - .03, 80)
        for share, off in ((1., .006), (0., .003)):
            v = g.tall(u) * share + off * (1 if share else 1)
            bolts(s, d, g, np.column_stack([u, v]), screw_pitch, .0065, 'flat', lift=.0128 if share else .0135)


@part
def screen_panel(s, d, width=.45, height=.42, mat='black_alloy', glass='glass'):
    """Hinged walk-through pane with frame, two hinges and a knob. Stands on z = 0, hinges at -X, faces the bow."""
    g = Sheet([(-width / 2, 0, 0), (0, 0, 0), (width / 2, 0, 0)], [(-width / 2, 0, height), (0, 0, height), (width / 2, 0, height)], inside=(0, -1, height / 2))
    out = g.outline(.022, .016, detail=d)
    pane(s, d, g, out, glass)
    rim(s, d, g, out, bead([(-.0055, -.006), (.0055, -.006), (.0065, .001), (-.0065, .001)], [.002, .002, .0006, .0006], d), 'gasket')
    rim(s, d, g, out, channel(.018, .022, .001, .004, d), mat)
    for z in (.18, .82):
        tube(s, [(-width / 2 - .010, -.004, z * height - .035), (-width / 2 - .010, -.004, z * height + .035)], .0068, 'steel', d, ends='flat')
        for k in (-1, 1):
            q = Shell()
            plate(q, box_outline(.030, .058, .006, d), .003, 'steel', .001, d)
            s.join(q, frame((-width / 2 - .010 + k * .017, -.0125, z * height), (0, -1, 0), (0, 0, 1)))
    lathe(k := Shell(), fillet([(.008, 0), (.008, .008), (.014, .012), (.014, .022), (0, .024)], [0, .002, .003, .004, 0], d), 'black', d)
    s.join(k, frame((width / 2 - .004, -.011, height * .55), (0, -1, 0)))


V24 = {     # flat panes of a faceted canopy, starboard half and the V windscreen, metres
    'front_S': [(.02, .62, 0), (.50, .40, 0), (.40, .10, .40), (.02, .24, .42)],
    'quarter_S': [(.52, .39, 0), (.64, .10, .01), (.50, -.10, .40), (.42, .09, .40)],
    'side_S': [(.65, .08, .01), (.66, -.70, .02), (.50, -.66, .41), (.51, -.12, .40)],
}


@part
def facets(s, d, panes=None, inside=(0, -.2, .1), strip=.048, thick=.005, glass='glass', mat='black_alloy', size=.026, pitch=.10, mirror=True, inner=True, tubes=.0):
    """Flat panes bolted into a frame (B24): every pane gets a strip on both sides with countersunk screws in cup
    washers. panes: lists of corner points. mirror adds the port half."""
    faces = list((panes or V24).values()) if isinstance(panes or V24, dict) else list(panes)
    if mirror:
        faces += [[(-x, y, z) for x, y, z in f][::-1] for f in faces]
    for f in faces:
        P = np.asarray(f, float)
        c = P.mean(0)
        n = unit(np.cross(P[2] - P[0], P[3 % len(P)] - P[1]))
        n = n if n @ (c - np.asarray(inside, float)) > 0 else -n
        x = unit(P[1] - P[0])
        y = np.cross(n, x)
        q = np.column_stack([(P - c) @ x, (P - c) @ y])
        if np.sum(q[:, 0] * np.roll(q[:, 1], -1) - np.roll(q[:, 0], -1) * q[:, 1]) < 0:
            q = q[::-1]
        out, hole = fillet(q, .020, d, True), fillet(inset(q, strip), .022, d, True)
        M = np.eye(4)
        M[:3, 0], M[:3, 1], M[:3, 2], M[:3, 3] = x, y, n, c
        w = Shell()
        cap(w, [out], 0, glass)
        plate(w, out, .0030, mat, .0010, d, holes=[hole], z=thick / 2)
        line = inset(q, strip / 2 - .001)[[*range(len(q)), 0]]
        step = np.r_[0, np.cumsum(np.linalg.norm(np.diff(line, axis=0), axis=1))]
        k = max(4, round(step[-1] / pitch))
        at = np.column_stack([np.interp(np.arange(k) * step[-1] / k, step, line[:, i]) for i in range(2)])
        row = dict(points=np.column_stack([at, np.full(k, thick / 2 + .003)]), size=size, head='cup')
        if not d.far:           # the outside is seen from a few metres, the inside from arm's length
            w.join(screws.shell(**row, detail='mid' if inner else d))
        if inner:
            b = Shell()
            plate(b, out, .0030, mat, .0010, d, holes=[hole], z=thick / 2)
            if not d.far:
                b.join(screws.shell(**row, detail=d))
            w.join(b, Matrix.Scale(-1, 4, (0, 0, 1)))
        s.join(w, M)
        if tubes:       # brace tubes behind the joints
            for a, b in zip(P, np.roll(P, -1, 0)):
                tube(s, [a - n * tubes * 1.2, b - n * tubes * 1.2], tubes / 2, mat, d, ends=None)


@part
def wiper(s, d, arm=.34, blade=.36, mat='chrome', rubber='rubber', kink=.02, turnin=78):
    """Wiper with its spindle at the origin, glass normal +Z, arm along +Y. The blade lies across the arm at
    `turnin` degrees. In the helm GLB hang it under wiper_<n>, which turns about its local Z."""
    lathe(s, fillet([(.0125, -.012), (.0125, .004), (.0085, .010), (.0085, .020), (0, .022)], [0, .002, .002, .002, 0], d), mat, d)
    q = Shell()                       # sprung head
    sec = box_outline(1, 1, .28, 'mid' if d.near else 'far')
    y = np.array([-.012, 0, .02, .045, .068, .080])
    w = np.array([.012, .018, .017, .014, .010, .008])
    h = np.array([.008, .012, .012, .011, .009, .006])
    z = .020
    loft(q, [np.column_stack([sec[:, 0] * a, np.full(len(sec), b), z + sec[:, 1] * c]) for a, b, c in zip(w, y, h)], mat, flip=True)
    P = Curve([(0, .072, z), (kink * .4, arm * .5, z + .003), (kink, arm * .86, z - .001), (kink, arm, .013)]).points(n=d.pick(9, 5, 3))
    sweep(q, ellipse_outline(.0032, .0021, 'mid' if d.near else 'far'), P, mat)
    b = Shell()                       # blade with its yokes, along local Y
    L = blade / 2
    n = d.pick(15, 7, 3)
    t = np.linspace(-1, 1, n)
    sweep(b, box_outline(.0062, .0030, .0010, 'far'), np.column_stack([0 * t, t * L * .72, .0105 - .0035 * t * t]), mat, scale=np.column_stack([1.15 - .4 * np.abs(t), np.ones(n)]))
    sweep(b, box_outline(.0080, .0022, .0006, 'far'), [(0, -L, .0062), (0, L, .0062)], mat, ends=(True, True))
    sweep(b, fillet([(-.0036, .0055), (-.0008, .0006), (.0008, .0006), (.0036, .0055)], 0, 'far', True), [(0, -L, 0), (0, L, 0)], rubber, ends=(True, True))
    for k in (-.72, .72) if not d.far else ():
        plate(e := Shell(), box_outline(.0085, .020, .003, 'far'), .005, mat, .001, 'far', z=.0045)
        b.join(e, move(0, k * L, 0))
    lathe(b, fillet([(.0050, .009), (.0050, .0150), (0, .0155)], [0, .001, 0], 'far'), mat, 'mid' if d.near else 'far')
    q.join(b, move(kink, arm, 0) @ turn(math.radians(turnin)))
    s.join(q)


@part
def brace(s, d, a=(0, 0, 0), b=(0, -.12, .38), style='tube', radius=.009, width=.035, mat='chrome', up=(0, 1, 0)):
    """Stay from the deck to the screen: 'tube' with eyes at both ends or 'blade', a flat black strut with plates."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    T = unit(b - a)
    if style == 'tube':
        tube(s, [a, b], radius, mat, d, ends=None)
        for p, k in ((a, 1), (b, -1)):
            ball(s, p, radius * 1.5, mat, d)
            tube(s, [p + T * k * radius * 1.2, p + T * k * radius * 4], radius * 1.25, mat, d, ends='flat')
        q = Shell()
        turned(q, [(radius * 2.6, 0), (radius * 2.6, .004), (0, .006)], [0, .0015, 0], mat, d)
        s.join(q, frame(a - np.array([0, 0, radius * 1.3])))
        return
    n = d.pick(7, 4, 2)
    t = np.linspace(0, 1, n)
    sec = box_outline(.010, width, .003, d)
    sweep(s, sec, a + (b - a) * t[:, None], mat, up=up, scale=np.column_stack([np.ones(n), 1.25 - .45 * t]), ends=(True, True))
    for p, out in ((a, (0, 0, 1)), (b, -T)):
        q = Shell()
        plate(q, box_outline(.040, width * 1.7, .008, d), .004, 'steel', .0015, d)
        for y in (-.3, .3):
            q.join(screw.shell(.007, 'flat', detail=d), move(0, y * width * 1.7, .004))
        s.join(q, frame(p, out, up))

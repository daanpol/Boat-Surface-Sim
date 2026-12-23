"""Mesh kernel of the helm library. Plain numpy arrays, metres, exact normals.

Axes are the simulator's: x starboard, y up, z aft. A part is drawn as its user sees it: u to the right, v up,
w out of the panel towards him. For an upright panel that faces aft these are x, y and z.

    Geo                         triangles sorted by material: .add(geo, M), .moved(M), .tris()
    at((x,y,z), tilt, yaw, roll)   place a part. tilt: degrees the top leans away from the driver
    outline(points, r)          2D outline with exact fillets. The solid lies to the left of the walk
    lathe(profile, mat)         turned part, profile in (radius, w)
    sheet(outline, mat, ...)    plate with bevelled edge and holes, flat or on a curved Surf
    sweep(profile, path, mat)   bars, rails, welts       tube(path, radius, mat)
    patch(grid, mat)            surface through a grid of points
    stitches(path, ups)         a row of real thread stitches

Edges get a small radius instead of a bevel modifier: the normals of flat faces stay exact, so highlights run clean
and few triangles are needed. `with detail(.35):` builds the cheap version of the same part for the far set.
"""
import math
from contextlib import contextmanager

import numpy as np

# ---- level of detail -----------------------------------------------------------------------------------------

_level = [1.0]


@contextmanager
def detail(k):
    """Everything built inside gets about k times the segments. Screws, stitches and print need near()."""
    _level.append(float(k))
    try:
        yield
    finally:
        _level.pop()


def near():
    return _level[-1] > .75


def segs(n, least=5):
    """Segment count for the current level of detail."""
    return int(n) if near() else max(least, int(round(n * _level[-1])))


# ---- triangles -----------------------------------------------------------------------------------------------

class Chunk:
    """One batch of triangles. uv is in metres, or 0..1 of a label or a screen. C (optional): colour per point, rgb
    tints the material (dirt in a seam), alpha is occlusion (1 = open)."""
    __slots__ = ('mat', 'P', 'N', 'uv', 'F', 'label', 'C')

    def __init__(self, mat, P, N, uv, F, label=None, C=None):
        self.mat, self.label = mat, label
        self.C = None if C is None else np.asarray(C, float).reshape(-1, 4)
        self.P = np.asarray(P, float).reshape(-1, 3)
        self.N = np.asarray(N, float).reshape(-1, 3)
        self.uv = np.asarray(uv, float).reshape(-1, 2)
        self.F = np.asarray(F, int).reshape(-1, 3)


class Geo:
    def __init__(self, chunks=()):
        self.chunks = list(chunks)

    def add(self, other, M=None):
        self.chunks += (other if M is None else other.moved(M)).chunks
        return self

    def moved(self, M):
        """A copy placed by a 4x4 matrix. Mirrored matrices keep their faces outside."""
        M = np.asarray(M, float)
        R = M[:3, :3]
        back = np.linalg.inv(R).T
        turn = np.linalg.det(R) < 0
        out = []
        for c in self.chunks:
            N = c.N @ back.T
            N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-12)
            out.append(Chunk(c.mat, c.P @ R.T + M[:3, 3], N, c.uv, c.F[:, ::-1] if turn else c.F, c.label, c.C))
        return Geo(out)

    def mirrored(self):
        """Port and starboard exchanged. Print stays readable: its area changes sides, its letters do not turn round."""
        g = self.moved(np.diag([-1., 1, 1, 1]))
        for c in g.chunks:
            if c.label:
                c.uv = c.uv * (-1, 1) + (1, 0)
        return g

    def painted(self, mat, only=None):
        """The same shape in another material (only: a material name to replace)."""
        return Geo(Chunk(mat if only in (None, c.mat) else c.mat, c.P, c.N, c.uv, c.F, c.label, c.C) for c in self.chunks)

    def tris(self):
        return sum(len(c.F) for c in self.chunks)

    def bounds(self):
        P = np.concatenate([c.P for c in self.chunks])
        return P.min(0), P.max(0)


def chunk(mat, P, N, uv, F, label=None, C=None):
    """Geo of one batch: drops triangles without area and turns every face to the side of its normals."""
    P, N, F = np.asarray(P, float).reshape(-1, 3), np.asarray(N, float).reshape(-1, 3), np.asarray(F, int).reshape(-1, 3)
    cross = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]])
    keep = np.linalg.norm(cross, axis=1) > 1e-13
    F, cross = F[keep].copy(), cross[keep]
    wrong = np.einsum('ij,ij->i', cross, N[F].sum(1)) < 0
    F[wrong] = F[wrong][:, ::-1]
    return Geo([Chunk(mat, P, N, uv, F, label, C)])


def grid_faces(rows, cols, wrap_rows=False, wrap_cols=False):
    """Triangles of a rows x cols grid of points stored row by row."""
    i, j = np.meshgrid(np.arange(rows if wrap_rows else rows - 1), np.arange(cols if wrap_cols else cols - 1), indexing='ij')
    a = i * cols + j
    b = i * cols + (j + 1) % cols
    c = ((i + 1) % rows) * cols + (j + 1) % cols
    d = ((i + 1) % rows) * cols + j
    return np.concatenate([np.stack([a, b, c], -1).reshape(-1, 3), np.stack([a, c, d], -1).reshape(-1, 3)])


# ---- placing -------------------------------------------------------------------------------------------------

def rot(axis, degrees):
    a = math.radians(degrees)
    c, s = math.cos(a), math.sin(a)
    M = np.eye(4)
    i, j = {'x': (1, 2), 'y': (2, 0), 'z': (0, 1)}[axis]
    M[i, i] = M[j, j] = c
    M[i, j], M[j, i] = -s, s
    return M


def move(x=0., y=0., z=0.):
    M = np.eye(4)
    M[:3, 3] = x, y, z
    return M


def scale(x, y=None, z=None):
    return np.diag([x, x if y is None else y, x if z is None else z, 1.])


def at(pos=(0, 0, 0), tilt=0., yaw=0., roll=0.):
    """tilt: degrees the top leans away from the driver. yaw: positive turns the face to starboard.
    roll: positive turns the part counter-clockwise as the driver sees it."""
    return move(*pos) @ rot('y', yaw) @ rot('x', -tilt) @ rot('z', roll)


def frame(origin, w, v=(0, 1, 0)):
    """Place a part at a point with its w axis along a normal and its v axis as near as possible to `v`."""
    w = np.asarray(w, float) / np.linalg.norm(w)
    u = np.cross(v, w)
    u /= np.linalg.norm(u)
    M = np.eye(4)
    M[:3, 0], M[:3, 1], M[:3, 2], M[:3, 3] = u, np.cross(w, u), w, origin
    return M


# ---- curves and outlines ------------------------------------------------------------------------------------

def unit(v):
    v = np.asarray(v, float)
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


def lengths(p):
    p = np.asarray(p, float)
    return np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])


def resample(p, n=None, step=None):
    """Points at equal distances along a polyline."""
    p = np.asarray(p, float)
    s = lengths(p)
    n = n or max(2, int(round(s[-1] / step)) + 1)
    t = np.linspace(0, s[-1], n)
    return np.stack([np.interp(t, s, p[:, k]) for k in range(p.shape[1])], 1)


def spline(p, n=None, step=None, closed=False):
    """Fair curve through points: cubic, continuous in curvature, evenly spaced."""
    p = np.asarray(p, float)
    if closed:
        p = np.concatenate([p, p[:1]])
    if len(p) < 3:
        return resample(p, n, step)
    s = lengths(p)
    h = np.diff(s)
    m = len(p)
    A, B = np.zeros((m, m)), np.zeros((m, p.shape[1]))
    for i in range(1, m - 1):
        A[i, i - 1:i + 2] = h[i - 1], 2 * (h[i - 1] + h[i]), h[i]
        B[i] = 6 * ((p[i + 1] - p[i]) / h[i] - (p[i] - p[i - 1]) / h[i - 1])
    if closed:
        A[0, 0], A[0, -1] = 1, -1
        A[-1, 0], A[-1, 1], A[-1, -2], A[-1, -1] = 2 * h[0], h[0], h[-1], 2 * h[-1]
        B[-1] = 6 * ((p[1] - p[0]) / h[0] - (p[-1] - p[-2]) / h[-1])
    else:   # the end curvature follows its neighbour: no flat ends
        A[0, 0], A[0, 1], A[-1, -1], A[-1, -2] = 1, -1, 1, -1
    c = np.linalg.solve(A, B)
    t = np.linspace(0, s[-1], 24 * m)
    k = np.clip(np.searchsorted(s, t, 'right') - 1, 0, m - 2)
    a, b, hh = (s[k + 1] - t)[:, None], (t - s[k])[:, None], h[k][:, None]
    q = (c[k] * a ** 3 + c[k + 1] * b ** 3) / (6 * hh) + (p[k] / hh - c[k] * hh / 6) * a + (p[k + 1] / hh - c[k + 1] * hh / 6) * b
    q = resample(q, n + 1 if closed and n else n, step)
    return q[:-1] if closed else q


def bezier(a, b, c, d, n=16):
    t = np.linspace(0, 1, n)[:, None]
    a, b, c, d = (np.asarray(x, float) for x in (a, b, c, d))
    return a * (1 - t) ** 3 + 3 * b * t * (1 - t) ** 2 + 3 * c * t * t * (1 - t) + d * t ** 3


def arc(cx, cy, r, a0, a1, n=12):
    """Points on a circle, degrees, counter-clockwise from +x."""
    t = np.radians(np.linspace(a0, a1, n))
    return np.stack([cx + r * np.cos(t), cy + r * np.sin(t)], 1)


def outline(pts, r=0., seg=4, closed=True, smooth=32.):
    """Polygon with rounded corners -> (points, normals). A point may carry its own radius: (x, y, r).
    The solid lies to the left of the walk (counter-clockwise = outside edge). A corner sharper than `smooth`
    degrees without radius becomes two points with two normals, shallower ones are shaded round."""
    P = [tuple(float(x) for x in q) for q in pts]
    P = [q for i, q in enumerate(P) if math.dist(q[:2], P[i - 1][:2]) > 1e-8 or (i == 0 and not closed)]
    R = [q[2] if len(q) > 2 else r for q in P]
    X = np.array([q[:2] for q in P])
    m = len(X)
    step = np.roll(X, -1, 0) - X
    d, L = unit(step), np.linalg.norm(step, axis=1)
    turn, cut = np.zeros(m), np.zeros(m)
    for i in range(m):
        if closed or 0 < i < m - 1:
            a, b = d[i - 1], d[i]
            turn[i] = math.atan2(a[0] * b[1] - a[1] * b[0], a @ b)
            if abs(turn[i]) < math.pi * .995:
                cut[i] = R[i] * math.tan(abs(turn[i]) / 2)
    for i in range(m):                          # two fillets may not overlap on one side
        j = (i + 1) % m
        if cut[i] + cut[j] > L[i] and (closed or i < m - 1):
            k = L[i] / (cut[i] + cut[j]) * .9999
            cut[i] *= k
            cut[j] *= k
    seg = segs(seg, 1)
    p, n = [], []
    for i in range(m):
        if not closed and i in (0, m - 1):
            e = d[0] if i == 0 else d[m - 2]
            p.append(X[i])
            n.append(np.array([e[1], -e[0]]))
            continue
        a, b = d[i - 1], d[i]
        n0, n1 = np.array([a[1], -a[0]]), np.array([b[1], -b[0]])
        if cut[i] > 1e-7 and abs(turn[i]) > 1e-3:
            s = math.copysign(cut[i] / math.tan(abs(turn[i]) / 2), turn[i])
            c = X[i] - a * cut[i] - n0 * s
            for t in np.linspace(0, turn[i], max(1, math.ceil(seg * abs(turn[i]) / (math.pi / 2) - .01)) + 1):
                q = np.array([n0[0] * math.cos(t) - n0[1] * math.sin(t), n0[0] * math.sin(t) + n0[1] * math.cos(t)])
                p.append(c + q * s)
                n.append(q)
        elif abs(turn[i]) < math.radians(smooth):
            p.append(X[i])
            n.append(unit(n0 + n1))
        else:
            p += [X[i], X[i]]
            n += [n0, n1]
    return np.array(p), np.array(n)


def rect(w, h, r=0., seg=4, cx=0., cy=0.):
    """Rounded rectangle about (cx, cy)."""
    x, y = w / 2, h / 2
    return outline([(cx - x, cy - y), (cx + x, cy - y), (cx + x, cy + y), (cx - x, cy + y)], r, seg)


def circle(r, n=32, cx=0., cy=0.):
    t = np.linspace(0, 2 * math.pi, segs(n, 6), endpoint=False)
    q = np.stack([np.cos(t), np.sin(t)], 1)
    return q * r + (cx, cy), q


def slot(length, width, n=8, cx=0., cy=0., angle=0.):
    """Outline with two round ends, `length` over all."""
    x, r = length / 2 - width / 2, width / 2
    n = segs(n, 3)
    p = np.concatenate([arc(x, 0, r, -90, 90, n + 1), arc(-x, 0, r, 90, 270, n + 1)])
    q = unit(p - np.stack([np.clip(p[:, 0], -x, x), 0 * p[:, 0]], 1))
    c, s = math.cos(math.radians(angle)), math.sin(math.radians(angle))
    T = np.array([[c, s], [-s, c]])
    return p @ T + (cx, cy), q @ T


def loop(o):
    """Accept outline() results and plain point lists. Returns a counter-clockwise loop with outward normals."""
    if not (isinstance(o, tuple) and len(o) == 2 and np.ndim(o[0]) == 2):
        o = outline(o)
    p, n = o
    x, y = p[:, 0], p[:, 1]
    if np.sum(x * np.roll(y, -1) - np.roll(x, -1) * y) < 0:
        p, n = p[::-1], n[::-1]
    d = np.roll(p, -1, 0) - np.roll(p, 1, 0)
    return p, n if np.sum(d[:, 1] * n[:, 0] - d[:, 0] * n[:, 1]) > 0 else -n


def inside(q, loops):
    """Even-odd test of points against closed loops."""
    q = np.asarray(q, float)
    hit = np.zeros(len(q), bool)
    for p in loops:
        a, b = np.asarray(p), np.roll(np.asarray(p), -1, 0)
        for (x0, y0), (x1, y1) in zip(a, b):
            if y0 != y1:
                k = (y0 > q[:, 1]) != (y1 > q[:, 1])
                hit ^= k & (q[:, 0] < (x1 - x0) * (q[:, 1] - y0) / (y1 - y0) + x0)
    return hit


def fill(loops, step=None):
    """Triangulate the area inside the first loop and outside the others. With `step`, inner points on a grid let
    a curved sheet follow its surface. Returns points and triangles."""
    from mathutils import Vector
    from mathutils.geometry import delaunay_2d_cdt
    pts, edges = [], []
    for p in loops:
        p = p[np.linalg.norm(p - np.roll(p, 1, 0), axis=1) > 1e-8]
        k = len(pts)
        pts += list(p)
        edges += [(k + i, k + (i + 1) % len(p)) for i in range(len(p))]
    if step:
        a = np.array(pts)
        lo, hi = a.min(0), a.max(0)
        nx, ny = (max(1, int(round(s))) for s in (hi - lo) / step)
        g = np.stack(np.meshgrid(np.linspace(lo[0], hi[0], nx + 1), np.linspace(lo[1], hi[1], ny + 1)), -1).reshape(-1, 2)
        g = g[inside(g, loops)]
        if len(g):
            pts += list(g[np.min(np.linalg.norm(g[:, None] - a[None], axis=2), axis=1) > .45 * step])
    V, _, F, *_ = delaunay_2d_cdt([Vector((float(x), float(y))) for x, y in pts], edges, [], 0, 1e-8)
    V, F = np.array([tuple(v) for v in V]), np.array([tuple(f) for f in F], int)
    return V, F[inside(V[F].mean(1), loops)]


class Surf:
    """A curved panel: f(u, v) -> points. The parameters should run in metres along the surface."""

    def __init__(self, f):
        self.f = f

    def frame(self, u, v, e=5e-4):
        u, v = np.atleast_1d(u).astype(float), np.atleast_1d(v).astype(float)
        a, b = unit(self.f(u + e, v) - self.f(u - e, v)), unit(self.f(u, v + e) - self.f(u, v - e))
        return self.f(u, v), a, b, unit(np.cross(a, b))

    def at(self, u, v, w=0., roll=0.):
        """Matrix that puts a part on the panel."""
        p, _, b, n = (x[0] for x in self.frame(u, v))
        return frame(p + n * w, n, b) @ rot('z', roll)

    def __call__(self, u, v, h):
        p, _, _, n = self.frame(u, v)
        return p + n * np.asarray(h, float).reshape(-1, 1)


flat = Surf(lambda u, v: np.stack([u, v, 0 * u], 1))


# ---- builders ------------------------------------------------------------------------------------------------

def lathe(profile, mat, seg=40, a0=0., a1=360., r=0., pseg=3, smooth=32.):
    """Turned part about w. profile: (radius, w[, fillet]) points walked with the solid on the left: up the outside,
    then inwards. Faces that look along w get flat metric uv, the others are unrolled."""
    p, n = outline(profile, r, pseg, closed=False, smooth=smooth)
    full = abs(a1 - a0) >= 359.999
    k = segs(seg, 6)
    k = k if full else max(2, int(math.ceil(k * abs(a1 - a0) / 360)))
    t = np.radians(np.linspace(a0, a1, k + 1))
    c, s = np.cos(t), np.sin(t)
    along = lengths(p)
    big = max(p[:, 0].max(), 1e-6)
    g = Geo()
    for i in range(len(p) - 1):
        if math.dist(p[i], p[i + 1]) < 1e-9:
            continue
        P, N, uv = [], [], []
        plane = abs(n[i][1] + n[i + 1][1]) > 1.4
        for j in (i, i + 1):
            P.append(np.stack([p[j, 0] * c, p[j, 0] * s, 0 * c + p[j, 1]], 1))
            N.append(np.stack([n[j, 0] * c, n[j, 0] * s, 0 * c + n[j, 1]], 1))
            uv.append(P[-1][:, :2] if plane else np.stack([t * big, 0 * t + along[j]], 1))
        g.add(chunk(mat, np.concatenate(P), np.concatenate(N), np.concatenate(uv), grid_faces(2, k + 1)))
    return g


def _refine(p, n, step):
    """Cut long straight runs so that they can follow a curved surface."""
    q, m = [], []
    for i in range(len(p)):
        j = (i + 1) % len(p)
        k = max(1, int(math.ceil(math.dist(p[i], p[j]) / step)))
        for t in np.arange(k) / k:
            q.append(p[i] + (p[j] - p[i]) * t)
            m.append(unit(n[i] + (n[j] - n[i]) * t) if t else n[i])
    return np.array(q), np.array(m)


def sheet(shape, mat, depth=.004, bevel=.0015, bseg=3, holes=(), surf=None, step=None, face=None, edge=None, back=False):
    """A plate whose face lies on w = 0 (or on `surf`) and whose edge drops `depth` behind it. The edge is rounded
    with radius `bevel`. holes: outlines cut through, with the same rounded edge. face: another material for the
    front, edge: for the rim. face=False leaves the front open."""
    S = surf or flat
    step = step if near() or step is None else step / _level[-1] ** .5
    bevel = min(bevel, depth)
    k = segs(bseg, 1) if bevel > 1e-6 else 0
    ring = [(0., -depth, 0.)] if depth > bevel + 1e-7 else []
    ring += [(bevel * (1 - math.cos(t)), bevel * (math.sin(t) - 1), t) for t in np.radians(np.linspace(0, 90, k + 1))] if k else [(0., 0., 0.)]
    g, front, rear = Geo(), [], []
    for i, o in enumerate([shape, *holes]):
        p, n = loop(o)
        n = n if i == 0 else -n
        if step:
            p, n = _refine(p, n, step)
        m = len(p)
        s = lengths(np.concatenate([p, p[:1]]))
        P, N, uv = [], [], []
        for inset, h, t in ring:
            q = p - n * inset
            _, A, B, W = S.frame(q[:, 0], q[:, 1])
            P.append(S(q[:, 0], q[:, 1], np.full(m, h)))
            N.append(unit(A * n[:, :1] + B * n[:, 1:]) * math.cos(t) + W * math.sin(t))
            uv.append(np.stack([s, np.full(m + 1, h)], 1))
        c = np.r_[0:m, 0]                                   # the first column twice keeps the uv running
        g.add(chunk(edge or mat, np.stack(P)[:, c], np.stack(N)[:, c], np.stack(uv), grid_faces(len(ring), m + 1)))
        front.append(p - n * ring[-1][0])
        rear.append(p)
    for h, on, loops in ((0., face is not False, front), (-depth, back, rear)):
        if on:
            V, F = fill(loops, step)
            W = S.frame(V[:, 0], V[:, 1])[3]
            g.add(chunk((face or mat) if h == 0 else mat, S(V[:, 0], V[:, 1], np.full(len(V), h)), W if h == 0 else -W, V, F))
    return g


def rbox(w, h, d, mat, r=.003, bevel=None, bseg=3, back=False, seg=4):
    """Box with rounded edges, standing on w = 0, face at w = d."""
    b = r if bevel is None else bevel
    return sheet(rect(w, h, max(r, 1e-5), seg), mat, d, b, bseg, back=back).moved(move(z=d))


def frames(path, up=(0, 1, 0), closed=False, ups=None):
    """Tangent, right and up along a path without twist (or with given ups)."""
    P = np.asarray(path, float)
    m = len(P)
    if closed:
        T = unit(np.roll(P, -1, 0) - np.roll(P, 1, 0))
    else:
        T = np.empty_like(P)
        T[1:-1] = P[2:] - P[:-2]
        T[0], T[-1] = P[1] - P[0], P[-1] - P[-2]
        T = unit(T)
    if ups is not None:
        R = unit(np.cross(T, np.broadcast_to(np.asarray(ups, float), P.shape)))
        return T, R, np.cross(R, T)

    def carry(r, a, b, ta, tb):                             # double reflection: no twist between two frames
        v = b - a
        c = v @ v
        rl, tl = r - 2 / c * (v @ r) * v, ta - 2 / c * (v @ ta) * v
        w = tb - tl
        cc = w @ w
        return unit(rl - 2 / cc * (w @ rl) * w if cc > 1e-20 else rl)
    R = np.empty_like(P)
    r = np.cross(T[0], up)
    if np.linalg.norm(r) < 1e-6:
        r = np.cross(T[0], (1, 0, 0) if abs(T[0][0]) < .9 else (0, 0, 1))
    R[0] = unit(r)
    for i in range(m - 1):
        R[i + 1] = carry(R[i], P[i], P[i + 1], T[i], T[i + 1])
    if closed:
        e = carry(R[-1], P[-1], P[0], T[-1], T[0])
        a = np.linspace(0, math.atan2(R[0] @ np.cross(T[0], e), R[0] @ e), m, endpoint=False)[:, None]
        R = R * np.cos(a) + np.cross(T, R) * np.sin(a)
    return T, R, np.cross(R, T)


def sweep(profile, path, mat, up=(0, 1, 0), ups=None, closed=False, caps=True, size=None):
    """Carry a closed 2D outline (right, up) along a 3D path. size: one factor, or (right, up), per path point."""
    p, n = loop(profile)
    P = np.asarray(path, float)
    T, R, U = frames(P, up, closed, ups)
    m, k = len(P), len(p)
    s = np.ones((m, 2)) if size is None else np.broadcast_to(np.asarray(size, float).reshape(m, -1), (m, 2))
    q = p[None] * s[:, None]
    nn = unit(n[None] / np.maximum(s[:, None], 1e-6))
    V = P[:, None] + R[:, None] * q[..., :1] + U[:, None] * q[..., 1:]
    N = R[:, None] * nn[..., :1] + U[:, None] * nn[..., 1:]
    around = lengths(np.concatenate([p, p[:1]]))
    along = lengths(np.concatenate([P, P[:1]]) if closed else P)
    ci, ri = np.r_[0:k, 0], np.r_[0:m, 0] if closed else np.arange(m)
    v, u = np.meshgrid(along, around, indexing='ij')
    g = chunk(mat, V[ri][:, ci], N[ri][:, ci], np.stack([u, v], -1), grid_faces(len(ri), k + 1))
    if caps and not closed:
        F2, F = fill([p])
        for i, sign in ((0, -1), (m - 1, 1)):
            c = F2 * s[i]
            g.add(chunk(mat, P[i] + R[i] * c[:, :1] + U[i] * c[:, 1:], np.broadcast_to(T[i] * sign, (len(c), 3)), c, F))
    return g


def tube(path, r, mat, seg=12, closed=False, caps='flat', up=(0, 1, 0)):
    """Round bar along a path. r: a radius or one per point. caps: 'flat', 'round' or None."""
    P = np.asarray(path, float)
    rr = np.broadcast_to(np.asarray(r, float), (len(P),)).copy()
    ball = caps == 'round' and not closed
    if ball:
        a = np.radians(np.linspace(0, 90, segs(4, 2) + 1))
        d0, d1 = unit(P[0] - P[1]), unit(P[-1] - P[-2])
        P = np.concatenate([[P[0] + d0 * rr[0] * math.cos(t) for t in a[:-1]], P, [P[-1] + d1 * rr[-1] * math.sin(t) for t in a[1:]]])
        rr = np.concatenate([[rr[0] * math.sin(t) for t in a[:-1]], rr, [rr[-1] * math.cos(t) for t in a[1:]]])
    q = circle(1., seg)
    g = sweep(q, P, mat, up=up, closed=closed, caps=caps == 'flat', size=np.maximum(rr, 1e-7))
    if ball:                                                # turn the normals of the two caps out of the plane
        N, k, m = g.chunks[0].N, len(q[0]) + 1, len(P)
        for i, t in enumerate(a[:-1]):
            N[i * k:(i + 1) * k] = N[i * k:(i + 1) * k] * math.sin(t) + d0 * math.cos(t)
        for i, t in enumerate(a[1:]):
            j = m - len(a) + 1 + i
            N[j * k:(j + 1) * k] = N[j * k:(j + 1) * k] * math.cos(t) + d1 * math.sin(t)
        c = g.chunks[0]
        g = chunk(mat, c.P, c.N, c.uv, c.F)
    return g


def patch(grid, mat, wrap_u=False, wrap_v=False, flip=False, uv=None):
    """Smooth surface through points [i][j] = (x, y, z). Seen from outside i runs to the right and j up, or flip."""
    P = np.asarray(grid, float)

    def slope(axis, wrap):
        return np.roll(P, -1, axis) - np.roll(P, 1, axis) if wrap else np.gradient(P, axis=axis)
    N = np.cross(slope(0, wrap_u), slope(1, wrap_v))
    N = unit(-N if flip else N)
    a, b = P.shape[:2]
    ri, ci = np.r_[0:a, 0] if wrap_u else np.arange(a), np.r_[0:b, 0] if wrap_v else np.arange(b)
    Q, N = P[ri][:, ci], N[ri][:, ci]
    if uv is None:
        du = np.concatenate([np.zeros((1, len(ci))), np.cumsum(np.linalg.norm(np.diff(Q, axis=0), axis=2), 0)])
        dv = np.concatenate([np.zeros((len(ri), 1)), np.cumsum(np.linalg.norm(np.diff(Q, axis=1), axis=2), 1)], 1)
        uv = np.stack([du.mean(1, keepdims=True) + 0 * du, dv.mean(0, keepdims=True) + 0 * dv], -1)
    return chunk(mat, Q, N, uv, grid_faces(len(ri), len(ci)))


def loft(sections, mat, n=None, k=None, closed=False, flip=False):
    """Fair skin through cross sections of equal point count. n: points per section, k: sections after fairing."""
    S = np.asarray(sections, float)
    if n:
        S = np.stack([spline(s, n, closed=closed) for s in S])
    if k:
        S = np.stack([spline(S[:, j], k) for j in range(S.shape[1])], 1)
    return patch(S, mat, wrap_v=closed, flip=flip)


def stitches(path, ups, mat='fabric_thread', pitch=.0078, length=.0060, width=.0013, height=.0008, slant=7., side=0., plain=False):
    """A seam of single thread stitches on a surface. ups: surface normal (one or per point). side: offset to the
    right of the walk, so the two rows of a twin seam can share one path. plain: 4 triangles a stitch instead of 12,
    for seams that nobody sees from closer than about 0.8 m."""
    if not near():
        return Geo()
    P = np.asarray(path, float)
    U = np.broadcast_to(np.asarray(ups, float), P.shape)
    s = lengths(P)
    n = max(1, int(round(s[-1] / pitch)))
    t = (np.arange(n) + .5) * s[-1] / n

    def on(x, A):
        return np.stack([np.interp(x, s, A[:, k]) for k in range(3)], 1)
    c, u = on(t, P), unit(on(t, U))
    d = unit(on(t + pitch * .3, P) - on(t - pitch * .3, P))
    r = np.cross(d, u)
    c = c + r * side
    a = math.radians(slant)
    d, r = d * math.cos(a) + r * math.sin(a), r * math.cos(a) - d * math.sin(a)
    V, N = [], []
    rows = ((-.44, .7, .9, -.4), (.44, .7, .9, .4)) if plain else ((-.5, 0, .55, -.8), (-.28, 1, 1, -.25), (.28, 1, 1, .25), (.5, 0, .55, .8))
    for l, h, w, tip in rows:
        for x, y, nx in ((-1, 0, -.85), (0, 1, 0), (1, 0, .85)):
            V.append(c + d * (l * length) + r * (x * w * width / 2) + u * (h * y * height - .0001))
            N.append(unit(u + r * nx + d * tip))
    k = len(V)
    F = (grid_faces(len(rows), 3)[None] + (np.arange(n) * k)[:, None, None]).reshape(-1, 3)
    return chunk(mat, np.stack(V, 1), np.stack(N, 1), np.zeros((n * k, 2)), F)


def ring_of(part, count, radius, start=90., turn=True):
    """Copies of a part on a circle, each turned so that its v axis points outwards."""
    g = Geo()
    for i in range(count):
        a = start - 360 * i / count
        x, y = radius * math.cos(math.radians(a)), radius * math.sin(math.radians(a))
        g.add(part, move(x, y) @ (rot('z', a - 90) if turn else np.eye(4)))
    return g

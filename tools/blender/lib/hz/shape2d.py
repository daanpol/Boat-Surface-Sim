"""2D outline helpers (pure Python, no bpy): polylines, splines and exactly-filleted outlines.

Points are (x, y) tuples. Used for spoke windows, vents, grilles, sign shapes, road cross-sections, etc.

    arc(center, radius, a0, a1, step=0.002)          points on a circular arc (angles in radians, a0 -> a1)
    circle(radius, n, center=(0,0))                  closed polygon (no repeated end point)
    rounded_rect(w, h, r, step=0.002, center=(0,0))  rectangle with corner radius r
    resample(points, n=None, step=None, closed=False) evenly spaced by arc length
    catmull_rom(points, samples=8, closed=False, alpha=0.5)   centripetal Catmull-Rom through the points
    signed_area(poly)                                > 0 for counter-clockwise
    offset_line(p, d, dist)                          ...
    Line(p, d, inside_point) / Circle(radius, inside, center=(0,0))
    filleted_outline(prims, radii, step=0.002)       closed outline bounded by lines and circles with exact
                                                     tangent fillets of the given radius at every corner.

`filleted_outline` example (a spoke window between two spoke edges, a hub circle and a rim circle):

    A = Line((0.02, 0.0), (0.95, 0.31), inside=(0.15, 0.1))
    B = Line((0.02, 0.0), (0.6, 0.8), inside=(0.15, 0.1))
    outline = filleted_outline([A, Circle(0.22, inside=True), B.reversed(), Circle(0.09, inside=False)],
                               radii=[0.008, 0.008, 0.012, 0.012])

Primitives are listed in traversal order around the region; radii[i] is the fillet between prims[i] and
prims[i+1]. Lines are traversed along their direction d; give B.reversed() for the edge walked back inwards.
"""
import math


def _sub(a, b):
    return (a[0] - b[0], a[1] - b[1])


def _add(a, b):
    return (a[0] + b[0], a[1] + b[1])


def _mul(a, s):
    return (a[0] * s, a[1] * s)


def _dot(a, b):
    return a[0] * b[0] + a[1] * b[1]


def _len(a):
    return math.hypot(a[0], a[1])


def _norm(a):
    l = _len(a)
    return (a[0] / l, a[1] / l) if l > 0 else (0.0, 0.0)


def _cross(a, b):
    return a[0] * b[1] - a[1] * b[0]


def signed_area(poly):
    s = 0.0
    n = len(poly)
    for i in range(n):
        x0, y0 = poly[i]
        x1, y1 = poly[(i + 1) % n]
        s += x0 * y1 - x1 * y0
    return 0.5 * s


def arc(center, radius, a0, a1, step=0.002, include_end=True):
    n = max(1, int(math.ceil(abs(a1 - a0) * radius / step)))
    pts = []
    for i in range(n + (1 if include_end else 0)):
        a = a0 + (a1 - a0) * i / n
        pts.append((center[0] + radius * math.cos(a), center[1] + radius * math.sin(a)))
    return pts


def circle(radius, n=64, center=(0.0, 0.0), start=0.0):
    return [(center[0] + radius * math.cos(start + 2 * math.pi * i / n),
             center[1] + radius * math.sin(start + 2 * math.pi * i / n)) for i in range(n)]


def rounded_rect(w, h, r, step=0.002, center=(0.0, 0.0)):
    r = min(r, w / 2, h / 2)
    cx, cy = center
    hw, hh = w / 2 - r, h / 2 - r
    pts = []
    for (ox, oy, a0) in ((hw, -hh, -math.pi / 2), (hw, hh, 0.0), (-hw, hh, math.pi / 2), (-hw, -hh, math.pi)):
        if r > 0:
            pts += arc((cx + ox, cy + oy), r, a0, a0 + math.pi / 2, step)
        else:
            pts.append((cx + ox, cy + oy))
    return pts


def polyline_length(points, closed=False):
    pts = list(points) + ([points[0]] if closed else [])
    return sum(math.dist(pts[i], pts[i + 1]) for i in range(len(pts) - 1))


def resample(points, n=None, step=None, closed=False):
    """Resample a 2D or 3D polyline evenly by arc length (n points, or spacing ~step)."""
    pts = [tuple(p) for p in points]
    if closed:
        pts = pts + [pts[0]]
    seg = [math.dist(pts[i], pts[i + 1]) for i in range(len(pts) - 1)]
    total = sum(seg)
    if n is None:
        n = max(2, int(round(total / step)) + (0 if closed else 1))
    count = n if closed else n - 1
    out = []
    j = 0
    acc = 0.0
    for k in range(n):
        t = total * k / count
        while j < len(seg) - 1 and acc + seg[j] < t:
            acc += seg[j]
            j += 1
        f = 0.0 if seg[j] == 0 else (t - acc) / seg[j]
        f = min(max(f, 0.0), 1.0)
        a, b = pts[j], pts[j + 1]
        out.append(tuple(a[i] + (b[i] - a[i]) * f for i in range(len(a))))
    return out


def catmull_rom(points, samples=8, closed=False, alpha=0.5):
    """Centripetal Catmull-Rom spline through 2D/3D points; `samples` points per span (end point included once)."""
    P = [tuple(map(float, p)) for p in points]
    n = len(P)
    if n < 2:
        return P
    dim = len(P[0])

    def get(i):
        if closed:
            return P[i % n]
        if i < 0:
            return tuple(2 * P[0][k] - P[1][k] for k in range(dim))
        if i >= n:
            return tuple(2 * P[-1][k] - P[-2][k] for k in range(dim))
        return P[i]

    def tj(ti, a, b):
        d = math.dist(a, b)
        return ti + max(d, 1e-9) ** alpha

    out = []
    spans = n if closed else n - 1
    for i in range(spans):
        p0, p1, p2, p3 = get(i - 1), get(i), get(i + 1), get(i + 2)
        t0 = 0.0
        t1 = tj(t0, p0, p1)
        t2 = tj(t1, p1, p2)
        t3 = tj(t2, p2, p3)
        for s in range(samples):
            t = t1 + (t2 - t1) * s / samples
            pt = []
            for k in range(dim):
                a1 = (t1 - t) / (t1 - t0) * p0[k] + (t - t0) / (t1 - t0) * p1[k]
                a2 = (t2 - t) / (t2 - t1) * p1[k] + (t - t1) / (t2 - t1) * p2[k]
                a3 = (t3 - t) / (t3 - t2) * p2[k] + (t - t2) / (t3 - t2) * p3[k]
                b1 = (t2 - t) / (t2 - t0) * a1 + (t - t0) / (t2 - t0) * a2
                b2 = (t3 - t) / (t3 - t1) * a2 + (t - t1) / (t3 - t1) * a3
                pt.append((t2 - t) / (t2 - t1) * b1 + (t - t1) / (t2 - t1) * b2)
            out.append(tuple(pt))
    if not closed:
        out.append(P[-1])
    return out


# ---- exact fillets between lines and circles ---------------------------------------------------------

class Line:
    """Infinite line through p with direction d (traversal direction); `inside` is any point of the region
    (used to orient the inward normal)."""

    def __init__(self, p, d, inside=None, normal=None):
        self.p = (float(p[0]), float(p[1]))
        self.d = _norm(d)
        n = (-self.d[1], self.d[0])
        if normal is not None:
            n = _norm(normal)
        elif inside is not None and _dot(_sub(inside, self.p), n) < 0:
            n = (-n[0], -n[1])
        self.n = n
        self.inside = inside

    def reversed(self):
        return Line(self.p, (-self.d[0], -self.d[1]), normal=self.n)

    def proj(self, q):
        """Foot of the perpendicular from q."""
        t = _dot(_sub(q, self.p), self.d)
        return _add(self.p, _mul(self.d, t))


class Circle:
    """Circle of `radius` around `center`; inside=True when the region lies inside the circle."""

    def __init__(self, radius, inside=True, center=(0.0, 0.0), ccw=None):
        self.r = float(radius)
        self.inside = inside
        self.c = (float(center[0]), float(center[1]))
        self.ccw = ccw  # traversal sense; None = shortest arc


def _line_line(a, b, k):
    # Offset both lines inward by k and intersect.
    pa = _add(a.p, _mul(a.n, k))
    pb = _add(b.p, _mul(b.n, k))
    den = _cross(a.d, b.d)
    if abs(den) < 1e-12:
        raise ValueError('parallel lines cannot be filleted')
    t = _cross(_sub(pb, pa), b.d) / den
    c = _add(pa, _mul(a.d, t))
    return c, a.proj(c), b.proj(c)


def _line_circle_candidates(line, circ, k):
    # Fillet centres lie on the line offset by k (inside) and at distance r+k (region outside the circle) or r-k
    # (region inside the circle) from the circle centre: up to two candidates.
    R = circ.r - k if circ.inside else circ.r + k
    q = _sub(_add(line.p, _mul(line.n, k)), circ.c)
    b = _dot(q, line.d)
    cc = _dot(q, q) - R * R
    disc = b * b - cc
    if disc < 0:
        raise ValueError('line does not reach the circle for this fillet radius')
    s = math.sqrt(disc)
    out = []
    for t in (-b - s, -b + s):
        c = _add(_add(q, _mul(line.d, t)), circ.c)
        on_line = line.proj(c)
        v = _norm(_sub(c, circ.c))
        out.append((c, on_line, _add(circ.c, _mul(v, circ.r))))
    return out


def _inside_score(c, k, prims):
    """How far the candidate centre violates the region (0 = valid fillet centre)."""
    bad = 0.0
    for p in prims:
        if isinstance(p, Line):
            bad += max(0.0, (k - 1e-7) - _dot(_sub(c, p.p), p.n))
        else:
            d = math.dist(c, p.c)
            bad += max(0.0, d - (p.r - k) - 1e-7) if p.inside else max(0.0, (p.r + k) - d - 1e-7)
    return bad


def _arc_points(center, start, end, step, sense=None, include_end=False):
    r = math.dist(center, start)
    a0 = math.atan2(start[1] - center[1], start[0] - center[0])
    a1 = math.atan2(end[1] - center[1], end[0] - center[0])
    da = a1 - a0
    if sense is None:
        while da > math.pi:
            da -= 2 * math.pi
        while da < -math.pi:
            da += 2 * math.pi
    elif sense:  # counter-clockwise
        while da < 0:
            da += 2 * math.pi
    else:
        while da > 0:
            da -= 2 * math.pi
    n = max(1, int(math.ceil(abs(da) * r / step)))
    pts = [(center[0] + r * math.cos(a0 + da * i / n), center[1] + r * math.sin(a0 + da * i / n)) for i in range(n)]
    if include_end:
        pts.append(end)
    return pts


def filleted_outline(prims, radii, step=0.002):
    """Closed outline of a region bounded by Line/Circle primitives (in traversal order) with an exact
    tangent fillet of radii[i] between prims[i] and prims[i+1]. Where a line meets a circle twice, the fillet
    centre that lies inside the region (w.r.t. all primitives) is used. Radii must be > 0."""
    n = len(prims)
    if isinstance(radii, (int, float)):
        radii = [radii] * n
    corners = []  # (centre, tangent point on prims[i], tangent point on prims[i+1], radius)
    for i in range(n):
        a, b, k = prims[i], prims[(i + 1) % n], max(float(radii[i]), 1e-6)
        if isinstance(a, Line) and isinstance(b, Line):
            c, ta, tb = _line_line(a, b, k)
        elif isinstance(a, Line) and isinstance(b, Circle):
            cands = _line_circle_candidates(a, b, k)
            c, ta, tb = min(cands, key=lambda cand: _inside_score(cand[0], k, prims))
        elif isinstance(a, Circle) and isinstance(b, Line):
            cands = _line_circle_candidates(b, a, k)
            c, tb, ta = min(cands, key=lambda cand: _inside_score(cand[0], k, prims))
        else:
            raise ValueError('circle-circle corners are not supported')
        corners.append((c, ta, tb, k))
    out = []
    for i in range(n):
        prim = prims[i]
        start = corners[i - 1][2]   # tangent point on prims[i] from the previous corner
        end = corners[i][1]         # tangent point on prims[i] for the next corner
        if isinstance(prim, Line):
            out.append(start)
            seg = math.dist(start, end)
            m = int(seg / (step * 4))  # sparse interior points on straight edges
            for j in range(1, m):
                out.append(_add(start, _mul(_sub(end, start), j / m)))
        else:
            out += _arc_points(prim.c, start, end, step, prim.ccw)
        c, ta, tb, k = corners[i]
        if k > 0:
            out += _arc_points(c, ta, tb, step)
    # drop near-duplicates
    clean = []
    for p in out:
        if not clean or math.dist(clean[-1], p) > step * 0.05:
            clean.append(p)
    if len(clean) > 2 and math.dist(clean[0], clean[-1]) < step * 0.05:
        clean.pop()
    return clean


def rotate(points, angle, center=(0.0, 0.0)):
    c, s = math.cos(angle), math.sin(angle)
    cx, cy = center
    return [(cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c) for x, y in points]


def offset_polyline(points, dist, closed=False):
    """Offset an open/closed 2D polyline by dist to its left (simple miter, fine for gentle curves)."""
    n = len(points)
    out = []
    for i in range(n):
        p = points[i]
        prev = points[i - 1] if (i > 0 or closed) else None
        nxt = points[(i + 1) % n] if (i < n - 1 or closed) else None
        normals = []
        if prev is not None:
            d = _norm(_sub(p, prev))
            normals.append((-d[1], d[0]))
        if nxt is not None:
            d = _norm(_sub(nxt, p))
            normals.append((-d[1], d[0]))
        nm = _norm((sum(v[0] for v in normals), sum(v[1] for v in normals)))
        cosh = max(0.2, _dot(nm, normals[0]))
        out.append(_add(p, _mul(nm, dist / cosh)))
    return out

"""Soles, decks and textiles. Everything lies on z = 0 with its top along +Z; outlines are points in X-Y, counter-clockwise.

The pattern itself (non-skid, EVA grain, carpet pile, wood grain) is drawn by the engine from the material name and UV0 in
metres, see design/materials.md. Geometry is only made where an edge catches light or a gap throws a shadow:

    panel(outline, mat)            flat piece with a rounded edge: non-skid, vinyl, gelcoat
    eva(outline, lines)            foam deck with a chamfered edge and routed lines in the second colour
    planks(outline, pitch)         real boards with caulk between them, butt joints and a mitred margin board
    carpet(outline)                bound edge and snap studs
    grating(width, length)         wooden grating with real openings
    moulding(path)                 half round trim strip with screws
"""
import math

import numpy as np

from .base import part
from .hardware import move, screws, snap_stud, spaced
from .quilt import offset_loop
from .shell import Shell, box_outline, cap, circle_outline, fillet, inset, plate, sweep, tube, unit


def rounded(outline, radius, d):
    """Outline rows from plain points; rows pass through."""
    o = np.asarray(outline, float)
    return o if o.shape[1] == 5 else fillet(o, radius, d, True)


def clip(poly, normal, limit):
    """The part of a polygon where point . normal <= limit."""
    out = []
    p = [np.asarray(q, float) for q in poly]
    for a, b in zip(p, p[1:] + p[:1]):
        x, y = a @ normal - limit, b @ normal - limit
        if x <= 0:
            out.append(a)
        if x * y < 0:
            out.append(a + (b - a) * x / (x - y))
    clean = [q for i, q in enumerate(out) if np.linalg.norm(q - out[i - 1]) > 1e-6]
    return clean if len(clean) > 2 else []


@part
def panel(s, d, outline=None, mat='nonskid', thick=.004, radius=.02, edge=.0015, holes=(), angle=0.):
    """Flat sole panel. angle turns the pattern (degrees)."""
    out = rounded(outline if outline is not None else [(-.3, -.4), (.3, -.4), (.3, .4), (-.3, .4)], radius, d)
    plate(s, out, thick, mat, edge, d, holes=[rounded(h, radius, d) for h in holes])
    if angle:
        a = math.radians(angle)
        R = np.array([[math.cos(a), -math.sin(a)], [math.sin(a), math.cos(a)]])
        s.UV[-1] = s.UV[-1] @ R


@part
def eva(s, d, outline=None, lines=(), width=.006, border=.018, twin=.012, mat='foam', line='eva_line', thick=.006, radius=.03, inlays=()):
    """Foam deck pad: chamfered edge, one or two routed lines along the rim (`border`, `twin`), free lines and closed
    inlays (letters, logos) that show the second colour of the foam a little lower."""
    out = rounded(outline if outline is not None else [(-.35, -.45), (.35, -.45), (.35, .30), (.20, .45), (-.35, .45)], radius, d)
    plate(s, out, thick, mat, .0022, 'far')
    groove = []
    for by in [border] + ([border + twin] if twin else []) if border else []:
        q = offset_loop(out, by)
        groove.append((np.concatenate([q, q[:1]]), True))
    groove += [(np.asarray(l, float), False) for l in lines]
    if d.far:
        groove = groove[:1]
    for q, closed in groove:
        ribbon(s, q, width, thick + .00025, line, closed)
    for shape in inlays:
        cap(s, [rounded(shape, 0, 'far')], thick + .00025, line, occ=.8)


def ribbon(s, q, width, z, mat, closed=False, occ=.75):
    """Flat strip along a 2D line."""
    q = np.asarray(q, float)[:, :2]
    if closed:
        t = np.roll(q[:-1], -1, 0) - np.roll(q[:-1], 1, 0)
        t = unit(np.concatenate([t, t[:1]]))
    else:
        t = unit(np.gradient(q, axis=0))
    n = np.column_stack([t[:, 1], -t[:, 0]]) * width / 2
    P = np.stack([np.column_stack([q - n, np.full(len(q), z)]), np.column_stack([q + n, np.full(len(q), z)])], 1)
    c = np.r_[0, np.cumsum(np.linalg.norm(np.diff(q, axis=0), axis=1))]
    uv = np.stack([np.column_stack([0 * c, c]), np.column_stack([0 * c + width, c])], 1)
    s.grid(P, np.tile((0, 0, 1.), (len(q), 2, 1)), uv, mat, occ)


@part
def planks(s, d, outline=None, pitch=.055, gap=.005, angle=0., margin=.055, butt=1.9, thick=.006, mat='teak', caulk='caulk', seed=3):
    """Boards with real gaps. They run along Y (turned by `angle` degrees), a margin board follows the rim, butt joints
    are staggered. Every board has its own piece of the grain."""
    pts = np.asarray(outline if outline is not None else [(-.6, -.8), (.6, -.8), (.6, .8), (-.6, .8)], float)[:, :2]
    if np.allclose(pts[0], pts[-1]):
        pts = pts[:-1]
    a = math.radians(angle)
    across, along = np.array([math.cos(a), math.sin(a)]), np.array([-math.sin(a), math.cos(a)])
    rng = np.random.default_rng(seed)
    cap(s, [fillet(pts, 0, 'far', True)], thick - .0022, caulk, occ=.6)
    edge = .0009 if d.near else 0.

    def board(poly, u0, v0, x, y):
        q = np.array(poly)
        c = q.mean(0)
        q = c + (q - c) * (1 - .2 * gap / max(np.ptp(q @ x), .02))
        b = Shell()
        o = fillet(q, 0, 'far', True)
        if np.sum(q[:, 0] * np.roll(q[:, 1], -1) - np.roll(q[:, 0], -1) * q[:, 1]) < 0:
            o = fillet(q[::-1], 0, 'far', True)
        if edge:
            plate(b, o, .0022, mat, edge, 'far', z=thick - .0022, wall=False)
        else:
            cap(b, [o], thick, mat)
        for i in range(len(b.UV)):
            p = b.P[i][:, :2]
            b.UV[i] = np.column_stack([p @ x + u0, p @ y + v0])
        s.join(b)
    inner = pts
    if margin:
        inner = inset(pts, margin + gap)
        for i in range(len(pts)):
            j = (i + 1) % len(pts)
            lip = inset(pts, margin)
            k = unit(pts[j] - pts[i])
            board([pts[i] + k * gap * .3, pts[j] - k * gap * .3, lip[j] - k * gap * .3, lip[i] + k * gap * .3], rng.random() * 7, rng.random() * 7,
                  np.array([k[1], -k[0]]), k)
    lo, hi = (inner @ across).min(), (inner @ across).max()
    n = max(1, round((hi - lo + gap) / pitch))
    w = (hi - lo + gap) / n
    for i in range(n):
        x0 = lo + i * w
        strip = clip(clip(inner, across, x0 + w - gap), -across, -x0)
        if not strip:
            continue
        y = np.array(strip) @ along
        cuts = [y.min()]
        t = y.min() + butt * (.35 + .65 * rng.random())
        while t < y.max() - .35:
            cuts.append(t)
            t += butt
        cuts.append(y.max())
        for a0, a1 in zip(cuts[:-1], cuts[1:]):
            piece = clip(clip(strip, along, a1 - (gap / 2 if a1 < y.max() else 0)), -along, -(a0 + (gap / 2 if a0 > y.min() else 0)))
            if piece:
                board(piece, rng.random() * 7, rng.random() * 7, across, along)


@part
def carpet(s, d, outline=None, mat='carpet', binding='binding', thick=.008, radius=.05, snaps=.28):
    """Snap-in carpet with a bound edge."""
    out = rounded(outline if outline is not None else [(-.35, -.5), (.35, -.5), (.35, .5), (-.35, .5)], radius, d)
    q = offset_loop(out, .012)
    cap(s, [fillet(q, 0, 'far', True)], thick, mat)
    sec = fillet([(.012, 0), (.012, thick * 1.15), (-.013, thick * 1.15), (-.013, thick * .9)], [0, .004, .003, 0], 'far' if not d.near else 'mid')
    P = np.column_stack([out[:, :2], 0 * out[:, 0]])
    P = P - np.column_stack([out[:, 2:4], 0 * out[:, 0]]) * .012
    X = P[:, None] + np.column_stack([out[:, 2:4], 0 * out[:, 0]])[:, None] * sec[None, :, :1] + np.array([0, 0, 1.])[None, None] * sec[None, :, 1:2]
    N = np.column_stack([out[:, 2:4], 0 * out[:, 0]])[:, None] * sec[None, :, 2:3] + np.array([0, 0, 1.])[None, None] * sec[None, :, 3:4]
    s.grid(X, N, np.stack(np.meshgrid(out[:, 4], sec[:, 4], indexing='ij')[::-1], -1), binding)
    if snaps and not d.far:
        q = offset_loop(out, .030)
        one = snap_stud.shell(detail='mid' if d.near else 'far')
        for p in spaced(np.column_stack([q, np.full(len(q), thick)]), snaps):
            s.join(one, move(*p))


@part
def grating(s, d, width=.46, length=.40, pitch=.030, bar=.013, thick=.016, border=.022, mat='mahogany', under='slot'):
    """Wooden grating: crossed battens with square openings in a frame."""
    nx, ny = max(1, round((width - 2 * border + bar) / pitch)), max(1, round((length - 2 * border + bar) / pitch))
    px, py = (width - 2 * border + bar) / nx, (length - 2 * border + bar) / ny
    cap(s, [box_outline(width - .004, length - .004, .003, 'far')], .0004, under, occ=.15)
    x0, y0 = -width / 2 + border + (px - bar) / 2, -length / 2 + border + (py - bar) / 2
    cells = [(x0 + i * px, y0 + j * py) for i in range(nx) for j in range(ny)]
    w, h = px - bar, py - bar
    if d.far:
        cap(s, [box_outline(width, length, .004, 'far')], thick, mat)
        for x, y in cells:
            cap(s, [box_outline(w, h, 0, 'far', (x, y))], thick + .0004, under, occ=.2)
        return
    # Top of the battens between the openings, as a clean grid instead of a triangulation.
    xs = np.r_[-width / 2, np.ravel([(x0 + i * px - w / 2, x0 + i * px + w / 2) for i in range(nx)]), width / 2]
    ys = np.r_[-length / 2, np.ravel([(y0 + j * py - h / 2, y0 + j * py + h / 2) for j in range(ny)]), length / 2]
    X, Y = np.meshgrid(xs, ys, indexing='ij')
    n = len(ys)
    F = [(i * n + j, (i + 1) * n + j, (i + 1) * n + j + 1, i * n + j + 1) for i in range(len(xs) - 1) for j in range(n - 1) if not (i % 2 and j % 2)]
    P = np.column_stack([X.ravel(), Y.ravel(), np.full(X.size, thick)])
    s.add(P, np.tile((0, 0, 1.), (len(P), 1)), P[:, :2], F, mat)
    for x, y in cells:
        for nx_, ny_ in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            c = np.array([x - nx_ * w / 2, y - ny_ * h / 2])
            t = np.array([-ny_, nx_]) * (h if nx_ else w) / 2
            q = np.array([[*(c - t), thick], [*(c + t), thick], [*(c + t), .0005], [*(c - t), .0005]])
            s.add(q, np.tile((nx_, ny_, 0.), (4, 1)), np.column_stack([q[:, 0] + q[:, 1], q[:, 2]]), [(0, 1, 2, 3)], mat, np.array([.85, .85, .25, .25]))
    q = Shell()
    plate(q, box_outline(width, length, .004, d), thick, mat, .0012, 'far')
    side = q.P[0], q.N[0], q.UV[0], q.faces[4][0]          # only the outer wall of the frame
    s.add(*side, mat)


@part
def moulding(s, d, path=((0, -.4, 0), (0, .4, 0)), width=.016, height=.006, mat='chrome', pitch=.16, up=(0, 0, 1)):
    """Half round trim strip with flush screws along a path on the floor."""
    a = np.linspace(0, math.pi, d.pick(8, 5, 4))
    w = width / 2
    sec = np.column_stack([w * np.cos(a), height * np.sin(a), *unit(np.column_stack([np.cos(a) / w, np.sin(a) / height])).T, w * a])
    P = np.asarray(path, float)
    sweep(s, sec, P, mat, up=up)
    if pitch and not d.far:
        at = spaced(P, pitch, .03)
        s.join(screws.shell(points=at + np.asarray(up, float) * (height - .0002), normals=up, size=.0062, head='flat', mat=mat, detail=d))


@part
def footrest(s, d, width=.32, depth=.16, angle=38, mat='black_alloy', holes=5):
    """Drilled foot plate on two brackets, leaning back by `angle` degrees. Its top looks aft and up (-Y)."""
    q = Shell()
    r = .011
    cut = [circle_outline(r, d, ((i - (holes - 1) / 2) * width / holes, (j - .5) * depth * .42)) for i in range(holes) for j in (0, 1)]
    plate(q, box_outline(width, depth, .014, d), .005, mat, .0018, d, holes=cut if d.near else [], bottom=True)
    from .hardware import turn
    s.join(q, move(0, 0, depth / 2 * math.sin(math.radians(90 - angle)) + .01) @ turn(math.radians(90 - angle), 'X'))
    for x in (-.38, .38):
        tube(s, [(x * width, .055, 0), (x * width, .012, depth * .45)], .007, mat, d, ends='flat')

"""Small hardware, and the sewing tools that vests.py and feet.py share.

    skin = Skin(fig)                      the body to lay cloth on
    sheet = drape(stations, skin, gap)    cloth pulled over it, bridges the hollows; sheet.at(u, v) reads it anywhere
    cloth(name, sheet, u, v, height, ..)  a mesh of that cloth with foam height and bound edges
    ribbon(name, points, normals, width)  webbing
    side_release(width), whistle(), ..    hardware in its own axes: x along the belt, y across it, z outwards
    weigh(obj, rule), assemble(...)       joint weights, UV, one object out of many pieces

Builders: watch(fig), harness_buckle(fig), strap_slide(fig).

Everything is built twice from the same functions: once on a few chosen lines (the game mesh) and once on a fine
grid with stitches and wrinkles (the `_hi` mesh for the normal map).
"""
import math
from functools import lru_cache

import bmesh
import bpy
import numpy as np
from mathutils import Matrix
from mathutils.bvhtree import BVHTree

import figure
import hz
import paint

MM = .001

# Colour (sRGB), metalness, roughness of every surface that several pieces share.
FINISH = {
    'fabric_binding': ('#2c2f33', 0, .68),
    'fabric_webbing': ('#131416', 0, .55),
    'plastic_buckle': ('#1a1b1d', 0, .34),
    'plastic_whistle': ('#e8a413', 0, .35),
    'fabric_neoprene': ('#1b1c1f', 0, .7),
    'alloy_ring': ('#b9bcc0', 1, .28),
    'alloy_steel': ('#c3c5c8', 1, .24),
    'plastic_lume': ('#dfe7da', 0, .5),
    'plastic_orange': ('#e2571a', 0, .4),
    'plastic_red': ('#b3201a', 0, .4),
    'plastic_zip': ('#1a1b1e', 0, .5),
    'paint_bottle': ('#d9b312', 0, .3),
}


def finish(name):
    colour, metal, rough = FINISH[name]
    return bpy.data.materials.get(name) or hz.materials.pbr(name, colour, metal, rough)


def unit(v):
    v = np.asarray(v, float)
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


def ramp(x, a, b):
    """0 before a, 1 after b, smooth in between."""
    t = np.clip((np.asarray(x, float) - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def swell(distance, radius):
    """Foam beside a seam: rises steeply and rounds off, 1 from `radius` metres on."""
    return 1 - (1 - np.clip(distance / radius, 0, 1)) ** 2.3


# ---- cloth on the body ------------------------------------------------------------------------------------------------

class Skin:
    """The surface of the body with quick questions about it."""

    def __init__(self, fig):
        body = figure.surface(fig.body, 2)
        bm = hz.mesh.bm_of(body)
        self.tree = BVHTree.FromBMesh(bm)
        bm.free()
        hz.scene.delete(body)

    def nearest(self, points):
        """Foot point, outward normal and height above the skin (negative inside) of every point."""
        flat = np.asarray(points, float).reshape(-1, 3)
        foot, normal = np.empty_like(flat), np.empty_like(flat)
        for i, p in enumerate(flat):
            foot[i], normal[i] = self.tree.find_nearest(p)[:2]
        way = flat - foot
        height = np.copysign(np.linalg.norm(way, axis=1), (way * normal).sum(1))
        shape = np.shape(points)
        return foot.reshape(shape), normal.reshape(shape), height.reshape(shape[:-1])

    def out(self, points, gap):
        """Lift the points that lie lower than `gap` above the skin."""
        foot, normal, height = self.nearest(points)
        low = height < gap
        return np.where(low[..., None], foot + normal * np.broadcast_to(gap, low.shape)[..., None], points)

    def cast(self, origins, directions):
        """Where rays from inside the body leave it."""
        hits = []
        for o, d in zip(origins.reshape(-1, 3), directions.reshape(-1, 3)):
            hit = self.tree.ray_cast(o, d)[0]
            if hit is None:
                hz.fail(f'no skin in direction {np.round(d, 2)} from {np.round(o, 3)}')
            hits.append(hit)
        return np.array(hits).reshape(origins.shape)


@lru_cache(maxsize=1)
def skin_of(fig):
    return Skin(fig)


def spline(points, count):
    """Points evenly spread over a smooth curve through the given ones."""
    if len(points) == 2:
        points = [points[0], (np.add(points[0], points[1]) / 2).tolist(), points[1]]
    return np.array(hz.shape2d.resample(hz.shape2d.catmull_rom([tuple(map(float, p)) for p in points], 12), n=count))


def hull_loop(points, room, count):
    """Convex outline of flat points, `room(angle)` metres larger, as `count` even points: first the tip (angle 0), then
    clockwise seen from above. Angle 0 is forwards, a quarter turn is outwards."""
    a = np.linspace(0, 2 * np.pi, 361)[:-1]
    way = np.column_stack([np.sin(a), np.cos(a)])
    reach = (points @ way.T).max(0) + room(a)
    for _ in range(30):
        reach = reach + .25 * (np.roll(reach, 1) + np.roll(reach, -1) - 2 * reach)
    slope = (np.roll(reach, -1) - np.roll(reach, 1)) / (2 * a[1])
    along = np.column_stack([np.cos(a), -np.sin(a)])
    loop = reach[:, None] * way + slope[:, None] * along
    halves = [spline(np.concatenate([loop[i:j:6], loop[[j % 360]]]), count // 2 + 1)[:-1] for i, j in ((0, 180), (180, 360))]
    return np.concatenate(halves)


def _basis(f):
    """Weights of four neighbouring nodes for a uniform cubic B-spline, and their slopes."""
    g = 1 - f
    w = np.stack([g ** 3, 3 * f ** 3 - 6 * f ** 2 + 4, -3 * f ** 3 + 3 * f ** 2 + 3 * f + 1, f ** 3], -1) / 6
    s = np.stack([-g ** 2, 3 * f ** 2 - 4 * f, -3 * f ** 2 + 2 * f + 1, f ** 2], -1) / 2
    return w, s


class Sheet:
    """Cloth as a grid of nodes (rows, columns, 3), read as a smooth surface. u counts columns, v counts rows.
    `row[k]` is the v of station k. halved: the first column lies on the middle of the body, the other half mirrors it."""

    def __init__(self, nodes, row=(), closed=False, halved=False):
        self.nodes, self.row, self.closed, self.halved = nodes, list(row), closed, halved
        ends = lambda a: np.concatenate([2 * a[:1] - a[1:2], a, 2 * a[-1:] - a[-2:-1]])
        columns = np.concatenate([nodes[:, -1:], nodes, nodes[:, :2]], 1) if closed else ends(nodes.swapaxes(0, 1)).swapaxes(0, 1)
        if halved:
            columns[:, 0] = nodes[:, 1] * [-1, 1, 1]
        self.padded = ends(columns)
        self.side = 1.0

    @property
    def spacing(self):
        """Mean metres per column and per row, for patterns that run along a seam."""
        return tuple(np.linalg.norm(np.diff(self.nodes, axis=k), axis=-1).mean() for k in (1, 0))

    @property
    def width(self):
        return self.nodes.shape[1] - (0 if self.closed else 1)

    def at(self, u, v):
        """Point, outward normal, and the change of the point per column and per row."""
        u, v = np.broadcast_arrays(np.asarray(u, float), np.asarray(v, float))
        rows, columns = self.nodes.shape[:2]
        u = np.mod(u, columns) if self.closed else np.clip(u, 0, columns - 1)
        v = np.clip(v, 0, rows - 1)
        i = np.minimum(np.floor(u).astype(int), columns - (1 if self.closed else 2))
        j = np.minimum(np.floor(v).astype(int), rows - 2)
        (wu, su), (wv, sv) = _basis(u - i), _basis(v - j)
        near = self.padded[(j[..., None] + np.arange(4))[..., None], (i[..., None] + np.arange(4))[..., None, :]]
        read = lambda a, b: np.einsum('...j,...i,...jik->...k', b, a, near)
        p, pu, pv = read(wu, wv), read(su, wv), read(wu, sv)
        return p, unit(np.cross(pu, pv)) * self.side, pu, pv


def _tension(p, closed, mirrored):
    """How far the neighbours pull every node, across and along. A free edge is only pulled along itself."""
    free = lambda a, b: 2 * a - b
    flip = np.array([-1, 1, 1])
    if closed:
        left, right = np.roll(p, 1, 1), np.roll(p, -1, 1)
    else:
        left = np.concatenate([p[:, 1:2] * flip if mirrored else free(p[:, :1], p[:, 1:2]), p[:, :-1]], 1)
        right = np.concatenate([p[:, 1:], free(p[:, -1:], p[:, -2:-1])], 1)
    low = np.concatenate([free(p[:1], p[1:2]), p[:-1]])
    high = np.concatenate([p[1:], free(p[-1:], p[-2:-1])])
    return (left + right - 2 * p) / 3 + (low + high - 2 * p) / 6


def drape(stations, skin, gap, across=26, step=.012, closed=False, mirrored=False, rounds=140):
    """Cloth over the body. A station is (origin inside the body, [first point, .., last point]): rays from the origin
    towards the points find the skin, so the points need only be roughly right. Then the cloth pulls tight and is kept
    `gap` metres off the skin (a number, or a function of the points). mirrored: the first column meets its mirror image."""
    fine = 4 * across
    aim, origin = [], []
    for o, points in stations:
        way = unit(np.subtract(points, o))
        loop = [*way, way[0]] if closed else way
        aim.append(spline(loop, fine + 1)[:fine + (0 if closed else 1)])
        origin.append(o)
    middle = np.array([np.add(o, .2 * unit(np.mean(a, 0))) for o, a in zip(origin, aim)])
    steps = [max(2, round(max(np.linalg.norm(b - a), .02) / step)) for a, b in zip(middle, middle[1:])]
    aim, origin = np.array(aim), np.array(origin, float)

    def between(values):
        """Smooth rows through the stations, steps[k] of them from station k to k + 1."""
        out = []
        for k, n in enumerate(steps):
            a, b, c, d = (values[min(max(k + i, 0), len(values) - 1)] for i in (-1, 0, 1, 2))
            for t in np.arange(n) / n:
                out.append(b + .5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a))))
        return np.array([*out, values[-1]])

    ways, origins = unit(between(aim)), between(origin)
    hits = skin.cast(np.broadcast_to(origins[:, None], ways.shape), ways)
    nodes = np.array([hz.shape2d.resample([tuple(p) for p in row], n=across + (0 if closed else 1), closed=closed) for row in hits])
    room = gap if callable(gap) else (lambda p: gap)
    nodes = skin.out(nodes, room(nodes))
    row = np.concatenate([[0], np.cumsum(steps)])
    centre = origins[:, None]
    for _ in range(rounds):
        sheet = Sheet(nodes, row, closed, mirrored == 'welded')
        j, i = np.mgrid[0:nodes.shape[0], 0:nodes.shape[1]]
        normal = sheet.at(i, j)[1]
        pull = _tension(nodes, closed, mirrored)
        lift = (pull * normal).sum(-1, keepdims=True) * normal
        slide = .25 * (pull - lift)
        slide[[0, -1]] = 0
        if not closed:
            slide[:, [0, -1]] = 0
        nodes = nodes + lift + slide
        nodes = skin.out(nodes, room(nodes))
        if mirrored == 'welded':
            nodes[:, 0, 0] = 0
    sheet = Sheet(nodes, row, closed, mirrored == 'welded')
    p, normal, *_ = sheet.at(i, j)
    sheet.side = math.copysign(1, ((p - centre) * normal).sum())
    return sheet


# ---- cloth as a mesh --------------------------------------------------------------------------------------------------

def lines(sheet, rows, columns):
    """Crossing points of curved rows and columns. A row is a function u -> v, a column a function v -> u."""
    u, v = np.zeros((len(rows), len(columns))), np.zeros((len(rows), len(columns)))
    for _ in range(6):
        v = np.array([row(u[i]) for i, row in enumerate(rows)])
        u = np.array([column(v[:, j]) for j, column in enumerate(columns)]).T
    return u, v


def beside(sheet, line, offset, along='v'):
    """The line `offset` metres next to another one. along='v': line(u) -> v, along='u': line(v) -> u."""
    def moved(x):
        y = line(x)
        _, _, pu, pv = sheet.at(x, y) if along == 'v' else sheet.at(y, x)
        return y + offset / np.linalg.norm(pv if along == 'v' else pu, axis=-1)
    return moved


def cloth(name, sheet, u, v, height, edges, materials, taped=lambda p: True):
    """Mesh over the grid (u, v): the point on the sheet plus height(u, v) along the normal. `edges` maps 'left right
    bottom top' (first and last column, first and last row) to a function (points, metres along the edge) ->
    [(outwards, height), ...], the cross-section from the cloth to the inside. Faces of an edge get the second
    material where taped(point on the edge)."""
    p, n, pu, pv = sheet.at(u, v)
    core = p + n * height(u, v)[..., None]
    across = lambda a, b: unit(a - (a * unit(b)).sum(-1, keepdims=True) * unit(b))
    border = {'left': (np.s_[:, 0], -across(pu, pv)), 'right': (np.s_[:, -1], across(pu, pv)),
              'bottom': (np.s_[0], -across(pv, pu)), 'top': (np.s_[-1], across(pv, pu))}
    nr, nc = u.shape
    foot = {k: p[cut] for k, (cut, _) in border.items()}
    out_of = {k: way[cut] for k, (cut, way) in border.items()}
    section = {}
    for k, edge in edges.items():
        along = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(foot[k], axis=0), axis=1))])
        section[k] = np.array([[np.broadcast_to(x, along.shape) for x in pair] for pair in edge(foot[k], along)])
    count = {k: len(section.get(k, ())) for k in border}
    I, J = np.arange(-count['bottom'], nr + count['top']), np.arange(-count['left'], nc + count['right'])
    out, tape = np.empty((len(I), len(J), 3)), np.zeros((len(I), len(J)), bool)
    for r, i in enumerate(I):
        a, ends = max(-i, i - nr + 1, 0), 'bottom' if i < 0 else 'top'
        i0 = min(max(i, 0), nr - 1)
        for c in range(len(J)) if a else [*range(count['left']), *range(len(J) - count['right'], len(J))]:
            j = J[c]
            b, side = max(-j, j - nc + 1, 0), 'left' if j < 0 else 'right'
            j0 = min(max(j, 0), nc - 1)
            parts = [(k, w, w0) for k, w, w0 in ((ends, a, j0), (side, b, i0)) if w]
            level = max(a, b) - 1
            far, high = sum(w * section[k][min(level, count[k] - 1), :, w0] for k, w, w0 in parts) / (a + b)
            way = unit(sum(w * out_of[k][w0] for k, w, w0 in parts))
            far = far * (.75 if len(parts) > 1 else 1)                  # round corners
            out[r, c] = p[i0, j0] + way * far + n[i0, j0] * high
            tape[r, c] = taped(p[i0, j0])
    out[count['bottom']:count['bottom'] + nr, count['left']:count['left'] + nc] = core
    corners = lambda a: np.stack([a[:-1, :-1], a[1:, :-1], a[:-1, 1:], a[1:, 1:]])
    obj = grid_mesh(name, out, materials, flip=sheet.side < 0)
    if len(materials) > 1:
        obj.data.polygons.foreach_set('material_index', corners(tape).any(0).ravel().astype(np.int32))
    return obj


def grid_mesh(name, points, materials, flip=False, closed=False):
    """Smooth quads over a (rows, columns, 3) array. closed: the last column joins the first."""
    rows, columns = points.shape[:2]
    index = np.arange(rows * columns).reshape(rows, columns)
    if closed:
        index = np.concatenate([index, index[:, :1]], 1)
    quads = np.stack([index[:-1, :-1], index[:-1, 1:], index[1:, 1:], index[1:, :-1]], -1).reshape(-1, 4)
    if flip:
        quads = quads[:, ::-1]
    me = bpy.data.meshes.new(name)
    me.vertices.add(rows * columns)
    me.vertices.foreach_set('co', points.reshape(-1).astype(np.float32))
    me.loops.add(quads.size)
    me.loops.foreach_set('vertex_index', quads.reshape(-1).astype(np.int32))
    me.polygons.add(len(quads))
    me.polygons.foreach_set('loop_start', np.arange(0, quads.size, 4, dtype=np.int32))
    for m in materials:
        me.materials.append(m)
    me.update(calc_edges=True)
    me.shade_smooth()
    return hz.scene.new_object(name, me)


# ---- webbing ----------------------------------------------------------------------------------------------------------

def ribbon(name, points, normals, width, thick=.0022, material=None, fine=False):
    """Webbing along a path. `normals` point away from the body. The fine one has ribs across and a seam near both edges."""
    points, normals = np.asarray(points, float), unit(normals)
    if fine:
        count = max(4, int(np.linalg.norm(np.diff(points, axis=0), axis=1).sum() / .0008))
        points, normals = spline(points, count), unit(spline(normals, count))
    ahead = unit(np.gradient(points, axis=0))
    side = unit(np.cross(ahead, normals))
    up = np.cross(side, ahead)
    half = width / 2
    if fine:
        x = np.linspace(-half, half, 25)
        edge = np.sqrt(np.clip(1 - (np.clip(np.abs(x) - half + thick * .6, 0, None) / (thick * .6)) ** 2, 0, 1))
        s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(points, axis=0), axis=1))])[:, None]
        rib = .00016 * np.sin(2 * np.pi * s / .0034 + 1.2 * np.sign(x) * np.pi) * (np.abs(x) < half - .0035)
        groove = -.00025 * np.exp(-((np.abs(x) - half + .0032) / .0006) ** 2)
        section = np.stack([np.broadcast_to(x, (len(points), len(x))), thick * edge + rib + groove], -1)
    else:
        lip = min(thick * .5, half * .2)
        section = np.broadcast_to([[-half, -thick], [-half + lip, thick], [half - lip, thick], [half, -thick]], (len(points), 4, 2))
    grid = points[:, None] + section[..., :1] * side[:, None] + section[..., 1:] * up[:, None]
    return grid_mesh(name, grid, [material or finish('fabric_webbing')])


# ---- hardware in its own axes: x along the belt, y across it, z outwards -------------------------------------------------

def plate(name, outline, bottom, top, bevel, material, fine=False):
    """A block with rounded upper edges and no underside: outline (n, 2), walls from `bottom`, top face at `top`."""
    o = np.asarray(outline, float)
    if hz.shape2d.signed_area(o) < 0:
        o = o[::-1]
    if fine:
        o = np.array(_rounded(o, min(bevel, .0022)))
    turns = np.linspace(0, np.pi / 2, 6 if fine else 2)
    rings = [(0, bottom), *[(bevel * (1 - np.cos(a)), top - bevel + bevel * np.sin(a)) for a in turns]]
    n = len(o)
    verts = np.concatenate([np.column_stack([hz.shape2d.offset_polyline([tuple(p) for p in o], d, closed=True) if d else o,
                                             np.full(n, z)]) for d, z in rings])
    faces = [[k * n + i, k * n + (i + 1) % n, (k + 1) * n + (i + 1) % n, (k + 1) * n + i] for k in range(len(rings) - 1) for i in range(n)]
    faces.append([(len(rings) - 1) * n + i for i in range(n)])
    obj = hz.mesh.from_pydata(name, verts, faces, materials=[material], smooth=True)
    obj['hard'] = 1
    return obj


def _rounded(outline, radius, steps=5):
    """The same outline with round corners."""
    out = []
    for a, b, c in zip(np.roll(outline, 1, 0), outline, np.roll(outline, -1, 0)):
        r = min(radius, .45 * np.linalg.norm(a - b), .45 * np.linalg.norm(c - b))
        p, q = b + r * unit(a - b), b + r * unit(c - b)
        out += [(1 - t) ** 2 * p + 2 * t * (1 - t) * b + t * t * q for t in np.linspace(0, 1, steps)]
    return out


def side_release(width, name='buckle', fine=False):
    """Closed side-release buckle for webbing of `width`: the socket on +x, its two buttons, the ladder on -x."""
    w, plastic = width / 2 + .005, finish('plastic_buckle')
    mirror = lambda pts: [*pts, *[(x, -y) for x, y in reversed(pts)]]
    part = lambda outline, *size: plate(name, outline, *size, plastic, fine)
    socket = part(mirror([(-.004, w - .007), (.011, w - .007), (.017, w), (.030, w - .001), (.034, w - .005)]), .001, .0135, .0025)
    button = [(-.006, w - .0065), (.010, w - .0065), (.0085, w + .0005), (-.005, w - .0005)]
    buttons = [part([(x, s * y) for x, y in button], .0025, .0105, .0018) for s in (1, -1)]
    ladder = part(mirror([(-.005, w - .003), (-.022, w), (-.030, w - .001), (-.033, w - .005)]), .001, .0085, .002)
    detail = [part(mirror([(-.0135, w - .006), (-.0215, w - .006)]), .008, .0100, .0012)] if fine else []
    detail += [part([(x, s * (w - .0045)), (x + .0011, s * (w - .0045)), (x + .0011, s * (w - .0005)), (x, s * (w - .0005))], .010, .0112, .0004)
            for x in (-.003, 0, .003, .006) for s in (1, -1)] if fine else []
    return [socket, *buttons, ladder, *detail]


def centre_release(width, name='buckle', fine=False):
    """Heavy steel belt buckle with a red push button, belt slots at both ends."""
    w, steel = width / 2 + .006, finish('alloy_steel')
    body = plate(name, [(-.030, -w + .004), (-.026, -w), (.026, -w), (.030, -w + .004), (.030, w - .004), (.026, w), (-.026, w), (-.030, w - .004)],
                 .001, .0120, .0022, steel, fine)
    button = plate(name + '_b', [(-.010, -w + .012), (.010, -w + .012), (.010, w - .012), (-.010, w - .012)], .011, .0138, .0014, finish('plastic_red'), fine)
    slots = [plate(name + '_s', [(x - .0022, -w + .007), (x + .0022, -w + .007), (x + .0022, w - .007), (x - .0022, w - .007)], .0115, .0136, .001, steel, fine)
             for x in (-.021, .021)] if fine else []
    return [body, button, *slots]


def whistle(name='whistle', fine=False):
    """Flat whistle without a pea, 48 mm long, mouthpiece on -x."""
    body = [(-.024, .0065), (-.006, .0065), (.0, .0105), (.018, .0105), (.024, .006), (.024, -.006), (.018, -.0105),
            (.0, -.0105), (-.006, -.0065), (-.024, -.0065)]
    return [plate(name, body, 0, .0085, .0025, finish('plastic_whistle'), fine)]


def place(objs, origin, x, z):
    """Put hardware with its x axis along the belt and z outwards at `origin`."""
    z = unit(z)
    x = unit(np.asarray(x, float) - np.dot(x, z) * z)
    m = np.eye(4)
    m[:3, 0], m[:3, 1], m[:3, 2], m[:3, 3] = x, np.cross(z, x), z, origin
    for o in objs:
        hz.mesh.transform(o, Matrix(m.tolist()))
    return objs


# ---- weights, UV, assembly ----------------------------------------------------------------------------------------------

def weigh(obj, rule, rigid=False):
    """Vertex groups from rule(points) -> {joint: weights}. rigid: the whole piece follows its middle."""
    co = figure.coordinates(obj.data)
    at = np.broadcast_to(co.mean(0), co.shape) if rigid else co
    shares = {k: np.clip(np.broadcast_to(w, len(co)), 0, 1) for k, w in rule(at).items()}
    total = sum(shares.values())
    for joint, w in shares.items():
        w = w / total
        if w.max() < 1e-3:
            continue
        group = obj.vertex_groups.new(name=joint)
        for i in np.nonzero(w > 1e-3)[0]:
            group.add([int(i)], float(w[i]), 'REPLACE')
    return obj


def unfold(objs, hard=False):
    """UV islands without stretch: cloth by its borders, hardware by its angles."""
    for o in objs:
        hz.uv.ensure_uv(o)
        if hard:
            hz.uv.smart_project([o], angle=60, margin=.01)
        else:
            hz.uv.unwrap([o], method='MINIMUM_STRETCH', margin=.01)


def assemble(name, pieces, **props):
    """One object with one atlas out of finished pieces."""
    obj = hz.scene.join(pieces, name)
    bm = hz.mesh.bm_of(obj)                         # one face with five corners and Blender makes no tangents at all
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    hz.mesh.write(bm, obj)
    figure.limit_weights(obj)
    hz.uv.atlas([obj], margin=.004)
    obj.data.uv_layers.active.name = 'UVMap'
    for k, v in {'bone': '', **props}.items():
        obj[k] = v
    return obj


# ---- diver's watch --------------------------------------------------------------------------------------------------------

# Seat of the watch on the left wrist: middle of the case back, the way to 3 o'clock (towards the hand), out of the dial.
WRIST = dict(at=(-.38545, .05810, .95700), three=(-.36020, .29100, -.88640), out=(-.88150, .19500, .42300))
CASE = .0205                                                    # radius of the case


def _wrist():
    at, three, out = (np.array(WRIST[k]) for k in ('at', 'three', 'out'))
    out = unit(out)
    three = unit(three - (three @ out) * out)
    return at, three, np.cross(out, three), out                 # the last but one points to 12 o'clock


def _seat(skin, at, three, twelve, out):
    """Wrist section in (to 12, out) axes around a point on the axis of the arm, and the height of the case back over it."""
    inside = at - .028 * out
    a = np.linspace(0, 2 * np.pi, 181)[:-1]
    way = np.sin(a)[:, None] * twelve + np.cos(a)[:, None] * out
    rings = [skin.cast(np.broadcast_to(inside + s * three, way.shape), way) - inside for s in (-.012, 0, .012)]
    flat = np.concatenate([np.column_stack([r @ twelve, r @ out]) for r in rings])
    return inside, flat, flat[np.abs(flat[:, 0]) < .012, 1].max() + .0012


def _hand(name, length, width, angle, z, material, fine, tail=.0):
    """A watch hand from the middle outwards, `angle` clockwise from 12."""
    outline = [(-width / 2, -tail), (-width * .62, length * .72), (0, length), (width * .62, length * .72), (width / 2, -tail)]
    c, s = np.cos(angle), np.sin(angle)
    return plate(name, [(x * c + y * s, y * c - x * s) for x, y in outline], z, z + .0006, .0002, finish(material), fine)


def watch(fig, detail='near'):
    """Steel diver's watch on the left wrist, 42 mm, turning bezel, link bracelet, ten past ten. Max 1,600 triangles."""
    at, three, twelve, out = _wrist()
    inside, section, seat = _seat(skin_of(fig), at, three, twelve, out)
    origin = inside + seat * out
    face, steel = hz.materials.pbr('paint_watch_dial', '#0d0e11', 0, .35), finish('alloy_steel')
    glass = hz.materials.pbr('visor_glass', '#dfe8ee', 0, .03, alpha=.10, alpha_mode='BLEND')

    def case(fine):
        n = 240 if fine else 36
        profile = [(.4, 18.6), (2.2, 20.4), (6.3, 20.4), (6.8, 21.0), (9.2, 21.0), (9.9, 20.3), (10.8, 16.5), (10.4, 15.8), (8.4, 15.1), (8.4, 0)]
        mats = [0, 0, 0, 0, 0, 1, 0, 1, 1]
        if fine:
            soft = [np.array(profile[0])]
            for p, q, r in zip(profile, profile[1:], profile[2:]):
                p, q, r = map(np.array, (p, q, r))
                cut = min(.35, .4 * np.linalg.norm(p - q), .4 * np.linalg.norm(r - q))
                soft += [(1 - t) ** 2 * (q + cut * unit(p - q)) + 2 * t * (1 - t) * q + t * t * (q + cut * unit(r - q)) for t in (0, .35, .65, 1)]
            profile, mats = [*soft, np.array(profile[-1])], None
        body = hz.mesh.revolve([(z * MM, r * MM) for z, r in profile], n, axis='Z', name='case', mats=mats, materials=[steel, face], seam=False)
        if fine:                                                # coin edge of the bezel
            co = figure.coordinates(body.data)
            r, a = np.hypot(co[:, 0], co[:, 1]), np.arctan2(co[:, 0], co[:, 1])
            notch = 1 - .45 * MM / .021 * (np.cos(60 * a) < -.2) * (r > .0206) * (co[:, 2] > .0066)
            co[:, :2] *= notch[:, None]
            body.data.vertices.foreach_set('co', co.ravel())
        else:
            hz.mesh.smooth(body, 40)
        return body

    def lugs(fine):
        made = []
        for x in (1, -1):
            for y in (1, -1):
                outline = [(x * a, y * b) for a, b in ((.0108, .0150), (.0108, .0250), (.0118, .0262), (.0142, .0258), (.0162, .0205), (.0172, .0110))]
                lug = plate('lug', outline, .0, .0062, .0012, steel, fine)
                co = figure.coordinates(lug.data)
                co[:, 2] -= np.clip(np.abs(co[:, 1]) - .017, 0, None) * .55
                lug.data.vertices.foreach_set('co', co.ravel())
                made.append(lug)
        return made

    def crown(fine):
        n = 60 if fine else 12
        obj = hz.mesh.revolve([(z * MM, r * MM) for z, r in ((19.8, 2.2), (20.8, 3.2), (23.8, 3.2), (24.4, 2.6), (24.4, 0))], n, axis='X', name='crown', materials=[steel],
                              center=(0, 0, 4.3 * MM), seam=False)
        if fine:
            co = figure.coordinates(obj.data) - [0, 0, 4.3 * MM]
            a = np.arctan2(co[:, 1], co[:, 2])
            rim = (co[:, 0] > .0209) & (co[:, 0] < .0237)
            co[:, 1:] *= (1 - .10 * rim * (np.cos(20 * a) < 0))[:, None]
            obj.data.vertices.foreach_set('co', (co + [0, 0, 4.3 * MM]).ravel())
        return [obj if fine else hz.mesh.smooth(obj, 40)]

    def bracelet(fine):
        loop = hull_loop(section, lambda a: 1.2 * MM + 0 * a, 120)[:, ::1]       # (to 12, out), starts at the case
        angle = np.degrees(np.arctan2(loop[:, 0], loop[:, 1])) % 360
        round_ = loop[(angle > 62) & (angle < 298)]
        ends = lambda s: [(s * .0205, seat + .0030), (s * .0255, seat + .0008)]
        path = spline([*ends(1), *round_[::6], *ends(-1)[::-1]], 400)
        length = np.linalg.norm(np.diff(path, axis=0), axis=1).sum()
        links = int(length / .0085)
        s, step = [], 1 / links
        for k in range(links):
            s += [k * step, (k + .10) * step, (k + .90) * step] if not fine else list(k * step + step * np.linspace(0, .97, 14))
        s = np.array([*s, 1.0])
        high = np.where(np.isin(np.round(np.mod(s / step, 1), 3), (0, 1)), .0012, .0036) if not fine else \
            .0012 + .0024 * np.clip(1 - np.abs(2 * np.mod(s / step, 1) - 1) ** 9, 0, 1)
        at_ = np.linspace(0, 1, 400)
        p = np.column_stack([np.interp(s, at_, path[:, k]) for k in (0, 1)])
        t = unit(np.gradient(p, axis=0))
        away = np.column_stack([-t[:, 1], t[:, 0]])
        half = (10.0 - 1.6 * np.sin(np.pi * s)) * MM
        if fine:
            x = np.linspace(-1, 1, 61)
            shape = np.clip(1 - np.abs(x) ** 14, 0, 1) * (1 - .45 * np.exp(-((np.abs(x) - .36) / .025) ** 2))
        else:
            x, shape = np.array([-1, -.92, .92, 1]), np.array([.15, 1, 1, .15])
        h = high[:, None] * shape
        flat = p[:, None] + away[:, None] * h[..., None]
        grid = np.stack([x * half[:, None], flat[..., 0], flat[..., 1] - seat], -1)
        obj = hz.mesh.recalc_normals(grid_mesh('bracelet', grid, [steel]))
        middle = np.array([q.center[:] for q in obj.data.polygons])
        way = np.array([q.normal[:] for q in obj.data.polygons])
        if ((middle - [0, 0, -seat]) * way)[:, 1:].sum() < 0:
            hz.mesh.flip(obj)
        return obj if fine else hz.mesh.smooth(obj, 35)

    out_ = []
    for fine in (False, True):
        top = 10.6 * MM
        lens = hz.mesh.revolve([(top, .0159), (top + .0005, .010), (top + .0007, 0)], 36, axis='Z', name='lens', materials=[glass], seam=False)
        hands = [_hand('hour', .0078, .0019, np.radians(305), .0088, 'plastic_lume', fine, .0015),
                 _hand('minute', .0122, .0015, np.radians(60), .0092, 'plastic_lume', fine, .0015),
                 _hand('second', .0128, .0005, np.radians(210), .0096, 'plastic_orange', fine, .004)]
        pieces = [case(fine), *lugs(fine), *crown(fine), bracelet(fine), *hands, *([] if fine else [lens])]
        place(pieces, origin, three, out)
        if fine:
            out_.append(hz.scene.join(pieces, 'watch_hi'))
            continue
        _dial_uv(pieces[0])
        unfold(pieces[1:], hard=True)
        out_.append(assemble('watch', pieces, bone='forearmTwist_L', detail=2.0))
        out_[0].vertex_groups.clear()
    return out_


def _dial_uv(case):
    """Dial and bezel are seen from above: one flat island. The steel around them unfolds by its angles."""
    unfold([case], hard=True)
    at, three, twelve, _ = _wrist()
    me, layer = case.data, case.data.uv_layers.active.data
    scale = np.median([np.sqrt(_uv_area(p, layer) / max(p.area, 1e-12)) for p in me.polygons if p.material_index == 0])
    for p in me.polygons:
        if p.material_index == 1:
            for i in p.loop_indices:
                q = np.array(me.vertices[me.loops[i].vertex_index].co) - at
                layer[i].uv = (2 + scale * (q @ three), 2 + scale * (q @ twelve))


def _uv_area(p, layer):
    q = np.array([layer[i].uv[:] for i in p.loop_indices])
    return abs(np.dot(q[:, 0], np.roll(q[:, 1], -1)) - np.dot(q[:, 1], np.roll(q[:, 0], -1))) / 2


def paint_watch(canvas):
    """Black dial with luminous marks, 'KEEL', and the minute scale of the bezel."""
    at, three, twelve, out = _wrist()
    q = canvas.t.p - at
    x, y = q @ three, q @ twelve
    r, a, texel = np.hypot(x, y), np.mod(np.arctan2(x, y), 2 * np.pi), canvas.t.metres
    lume, white = '#dfe8d8', '#e9ebea'
    canvas.fill(np.ones(r.shape), '#0c0d10', rough=.42)
    canvas.fill(paint.band(r, .0163, .0206, texel), '#101216', rough=.22)
    spoke = lambda n, shift=0: (np.mod(a - shift + np.pi / n, 2 * np.pi / n) - np.pi / n) * r       # metres beside the nearest of n rays
    canvas.fill(paint.soft(np.maximum(np.abs(spoke(60)) - .00012, np.abs(r - .0143) - .0005), texel), white)
    canvas.fill(paint.soft(np.maximum(np.abs(spoke(12)) - .00026, np.abs(r - .0142) - .0006), texel), white)
    hour = np.round(a / (np.pi / 6)) % 12
    dots = np.hypot(spoke(12), r - .0117) - .00125
    bars = np.maximum(np.abs(spoke(12)) - .00085, np.abs(r - .0113) - .0020)
    canvas.fill(paint.soft(np.where(np.isin(hour, (3, 6, 9)), bars, np.where(hour == 0, 1, dots)), texel), lume, rough=.5)
    wedge = np.maximum(np.abs(x) - .0021 * np.clip((y - .0088) / .0045, 0, 1), np.abs(y - .0111) - .0023)
    canvas.fill(paint.soft(wedge, texel), lume, rough=.5)
    ticks = np.abs(spoke(60)) - .00016
    canvas.fill(paint.soft(np.maximum(ticks, np.abs(r - .0189) - .0008), texel) * (a < np.pi / 2 + .02), white, rough=.35)
    canvas.fill(paint.soft(np.maximum(np.abs(spoke(12)) - .0004, np.abs(r - .0184) - .0013), texel) * (np.mod(hour, 2) == 1), white, rough=.35)
    pip = np.maximum(np.abs(x) - .0019 * np.clip((y - .0170) / .0028, 0, 1), np.abs(y - .0184) - .0014)
    canvas.fill(paint.soft(pip, texel), lume, rough=.4)
    write = lambda word, c, right, up, width, tone: canvas.decal(paint.text(word), at + c, right, up, width, tone, depth=.02, facing=.3, rough=.35)
    for k in range(1, 6):
        way = np.sin(k * np.pi / 3) * three + np.cos(k * np.pi / 3) * twelve
        write(str(10 * k), .0184 * way + .010 * out, np.cross(way, out), way, .0032, white)
    write('KEEL', .0062 * twelve + .008 * out, three, twelve, .0072, white)
    write('300 m', -.0052 * twelve + .008 * out, three, twelve, .0050, white)
    return canvas


# ---- racing harness ---------------------------------------------------------------------------------------------------------

def _to_front(obj):
    """Hardware modelled at the origin looks ahead: its x to port, its y up, its z to the bow."""
    obj.data.transform(Matrix(((-1, 0, 0, 0), (0, 0, 1, 0), (0, 1, 0, 0), (0, 0, 0, 1))))
    obj.data.update()
    return obj


def harness_buckle(fig=None, detail='near'):
    """Rotary cam buckle of a six-point harness at the origin, 66 mm across, with its six steel tongues. Max 700 triangles."""
    black, steel = hz.materials.pbr('alloy_anodised_buckle', '#1c1d20', 1, .42), finish('alloy_steel')
    knob_top = hz.materials.pbr('paint_buckle', '#2a2c30', 0, .4)
    made = []
    for fine in (False, True):
        n, m = (160, 160) if fine else (28, 24)
        body = hz.mesh.revolve([(z * MM, r * MM) for z, r in ((0, 31), (1.6, 33), (8.6, 33), (10.8, 31), (11.4, 25.4))], n, axis='Z', name='body', materials=[black], seam=False)
        knob = hz.mesh.revolve([(z * MM, r * MM) for z, r in ((10.0, 25), (13.6, 25), (15.4, 23.2), (15.6, 0))], m, axis='Z', name='knob', mats=[0, 0, 1], materials=[black, knob_top], seam=False)
        if fine:
            co = figure.coordinates(knob.data)
            r, a = np.hypot(co[:, 0], co[:, 1]), np.arctan2(co[:, 0], co[:, 1])
            co[:, :2] *= (1 - .04 * (r > .0235) * (np.cos(16 * a) < -.3))[:, None]
            knob.data.vertices.foreach_set('co', co.ravel())
        bar = plate('grip', [(-.021, -.0045), (-.021, .0045), (-.017, .0075), (.017, .0075), (.021, .0045), (.021, -.0045), (.017, -.0075), (-.017, -.0075)],
                    .015, .0235, .0025, black, fine)
        tongues = []
        for turn in (22, 97, 160, 200, 263, 338):
            c, s = np.cos(np.radians(turn)), np.sin(np.radians(turn))
            outline = [(-.012, .026), (-.012, .036), (-.024, .044), (-.024, .058), (.024, .058), (.024, .044), (.012, .036), (.012, .026)]
            turned = lambda pts: [(x * c + y * s, y * c - x * s) for x, y in pts]
            tongues.append(plate('tongue', turned(outline), .0028, .0058, .0009, steel, fine))
        pieces = [body, knob, bar, *tongues]
        if fine:
            made.append(_to_front(hz.scene.join(pieces, 'harness_buckle_hi')))
            continue
        for o in (body, knob):
            hz.mesh.smooth(o, 40)
        unfold(pieces, hard=True)
        made.append(_to_front(assemble('harness_buckle', pieces)))
    return made


def paint_harness_buckle(canvas):
    """Two arrows and TURN on the knob."""
    x, y = -canvas.t.p[..., 0], canvas.t.p[..., 2]
    r, a, texel = np.hypot(x, y), np.arctan2(x, y), canvas.t.metres
    canvas.fill(np.ones(r.shape), '#23252a', rough=.42)
    for s in (0, np.pi):
        b = np.mod(a - s + np.pi, 2 * np.pi) - np.pi
        head = np.maximum(np.abs(r - .0165) - np.clip((.72 - b) * .012, 0, .0030), np.maximum(.42 - b, b - .72) * r)
        canvas.fill(np.maximum(paint.soft(np.maximum(np.abs(r - .0165) - .0011, np.maximum(-.45 - b, b - .43) * r), texel), paint.soft(head, texel)), '#d32a1e', rough=.4)


def strap_slide(fig=None, detail='near'):
    """Three-bar steel slide for 50 mm webbing at the origin. Max 160 triangles."""
    made = []
    for fine in (False, True):
        X, Y = np.array([-31, -26.5, 26.5, 31]) * MM, np.array([-21, -15.5, -4, 4, 15.5, 21]) * MM
        bm = bmesh.new()
        node = {(i, j): bm.verts.new((x, y, .0036)) for i, x in enumerate(X) for j, y in enumerate(Y)}
        for i in range(3):
            for j in range(5):
                if i != 1 or j not in (1, 3):
                    bm.faces.new([node[i, j], node[i + 1, j], node[i + 1, j + 1], node[i, j + 1]])
        open_ = [e for e in bm.edges if len(e.link_faces) == 1]
        walls = bmesh.ops.extrude_edge_only(bm, edges=open_)['geom']
        for v in walls:
            if isinstance(v, bmesh.types.BMVert):
                v.co.z = 0
        rim = [e for e in bm.edges if len(e.link_faces) == 2 and abs(e.link_faces[0].normal.z) != abs(e.link_faces[1].normal.z) and e.verts[0].co.z > .003 and e.verts[1].co.z > .003]
        bm.normal_update()
        rim = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > .8 and min(v.co.z for v in e.verts) > .003]
        bmesh.ops.bevel(bm, geom=rim, offset=.0011, segments=5 if fine else 1, profile=.5, affect='EDGES', clamp_overlap=True)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        obj = hz.mesh.to_object(bm, 'strap_slide' + ('_hi' if fine else ''), materials=[finish('alloy_steel')], smooth=True)
        if sum(p.normal.z * p.area for p in obj.data.polygons) < 0:
            hz.mesh.flip(obj)
        if not fine:
            hz.mesh.smooth(obj, 50)
            unfold([obj], hard=True)
            assemble('strap_slide', [obj])
        made.append(_to_front(obj))
    return made

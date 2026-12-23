"""Parts tree of a helm and its way into Blender and into the GLB.

    near = Node('near')
    near.add(geo, at(...))                  static triangles, one mesh per node with a slot per material
    w = near.child('Steering', at(hub, 20)) a moving node: its origin is the pivot, its axes are u, v, w of the panel
    w.child('needle', min=0, max=8)         keyword arguments become extras
    near.attach(blender_object, at(...))    an object made with other tools (Blender axes)
    build({'near': near, 'far': far}, 'assets/fleet/cat-helm.glb')

Scripts use simulator axes (x starboard, y up, z aft). to_blender() is the only place that turns them into Blender's
(x, -z, y). The exporter turns them back, so the axes of a node in the game are the axes of the script.
"""
import json
import math
import os
import subprocess
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix, Vector

import hz

from . import draw, mats
from .geo import Chunk, Geo

TURN = np.array([[1., 0, 0, 0], [0, 0, -1, 0], [0, 1, 0, 0], [0, 0, 0, 1]])      # simulator -> Blender
REPO = Path(__file__).resolve().parents[5]


class Node:
    def __init__(self, name, M=None, **extras):
        self.name, self.M, self.extras = name, np.eye(4) if M is None else np.asarray(M, float), extras
        self.geo, self.kids, self.objects = Geo(), [], []

    def add(self, what, M=None):
        if isinstance(what, Node):
            what.M = what.M if M is None else M @ what.M
            self.kids.append(what)
            return what
        self.geo.add(what, M)
        return self

    def child(self, name, M=None, **extras):
        return self.add(Node(name, M, **extras))

    def attach(self, obj, M=None):
        """Hang a finished Blender object under this node. M in simulator axes."""
        self.objects.append((obj, np.eye(4) if M is None else np.asarray(M, float)))
        return self

    def walk(self):
        yield self
        for k in self.kids:
            yield from k.walk()

    def find(self, name):
        return next((n for n in self.walk() if n.name == name), None)

    def tris(self):
        return sum(n.geo.tris() + sum(hz.mesh.stats(o)['tris'] for o, _ in n.objects) for n in self.walk())

    def table(self):
        """Triangles per node, for the report."""
        return {n.name: n.geo.tris() for n in self.walk() if n.geo.chunks}


def from_object(obj):
    """Read a Blender mesh object (modifiers applied, its own transform included) into a Geo."""
    dg = bpy.context.evaluated_depsgraph_get()
    ev = obj.evaluated_get(dg)
    me = ev.to_mesh()
    me.calc_loop_triangles()
    n = len(me.loops)
    vi, no, uv = np.empty(n, int), np.empty(n * 3), np.zeros(n * 2)
    me.loops.foreach_get('vertex_index', vi)
    me.corner_normals.foreach_get('vector', no)
    if me.uv_layers:
        me.uv_layers[0].uv.foreach_get('vector', uv)
    co = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get('co', co)
    tri, slot = np.empty(len(me.loop_triangles) * 3, int), np.empty(len(me.loop_triangles), int)
    me.loop_triangles.foreach_get('loops', tri)
    me.loop_triangles.foreach_get('material_index', slot)
    names = [m.name if m else 'plastic_black' for m in me.materials] or ['plastic_black']
    tint = me.color_attributes.get('Color')
    if tint:
        C = np.empty(len(tint.data) * 4)
        tint.data.foreach_get('color', C)
        C = C.reshape(-1, 4) if tint.domain == 'CORNER' else C.reshape(-1, 4)[vi]
    P, N, uv, tri = co.reshape(-1, 3)[vi], no.reshape(-1, 3), uv.reshape(-1, 2), tri.reshape(-1, 3)
    g = Geo()
    for s in np.unique(slot):
        used, F = np.unique(tri[slot == s], return_inverse=True)
        g.chunks.append(Chunk(names[s], P[used], N[used], uv[used], F.reshape(-1, 3), C=C[used] if tint else None))
    ev.to_mesh_clear()
    back = np.linalg.inv(TURN)
    return g.moved(back @ np.array(obj.matrix_world))


# ---- Blender --------------------------------------------------------------------------------------------------

def _mesh(name, geo, boxes, print_image):
    by = {}
    for c in geo.chunks:
        by.setdefault(c.mat, []).append(c)
    P, N, uv, F, slot, C, k = [], [], [], [], [], [], 0
    for i, (mat, chunks) in enumerate(by.items()):
        for c in chunks:
            w = c.uv
            if c.label:
                u0, v0, u1, v1 = boxes[c.label]
                w = np.stack([u0 + (u1 - u0) * c.uv[:, 0], v0 + (v1 - v0) * c.uv[:, 1]], 1)
            P.append(c.P), N.append(c.N), uv.append(w), F.append(c.F + k), slot.append(np.full(len(c.F), i))
            C.append(np.ones((len(c.P), 4)) if c.C is None else c.C)
            k += len(c.P)
    P, N, uv, F, slot, C = (np.concatenate(x) for x in (P, N, uv, F, slot, C))
    # weld equal corners, so that the engine gets no vertex twice
    key = np.round(np.concatenate([P * 2e5, N * 400, uv * 1e5, C * 200], 1)).astype(np.int64)
    _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    P, N, uv, C, F = P[first], N[first], uv[first], C[first], inv.reshape(-1)[F]
    ok = (F[:, 0] != F[:, 1]) & (F[:, 1] != F[:, 2]) & (F[:, 0] != F[:, 2])
    F, slot = F[ok], slot[ok]
    P, N = P @ TURN[:3, :3].T, N @ TURN[:3, :3].T
    me = bpy.data.meshes.new(name)
    me.vertices.add(len(P))
    me.vertices.foreach_set('co', P.astype(np.float32).ravel())
    me.loops.add(len(F) * 3)
    me.loops.foreach_set('vertex_index', F.astype(np.int32).ravel())
    me.polygons.add(len(F))
    me.polygons.foreach_set('loop_start', np.arange(0, len(F) * 3, 3, dtype=np.int32))
    for m in by:
        me.materials.append(mats.blender(m, print_image))
    me.polygons.foreach_set('material_index', slot.astype(np.int32))
    layer = me.uv_layers.new(name='UVMap')
    layer.uv.foreach_set('vector', uv[F.ravel()].astype(np.float32).ravel())
    me.update(calc_edges=True)
    me.shade_smooth()
    me.normals_split_custom_set_from_vertices(N.astype(np.float32))
    if (C < 1).any():
        _tint(me, C)
    return me


def _tint(me, C=None):
    """Write the point colours of a mesh, or read them (white and open when there are none)."""
    c = me.color_attributes.get('Color')
    if C is None:
        if not c:
            return np.ones((len(me.vertices), 4))
        C = np.empty(len(c.data) * 4)
        c.data.foreach_get('color', C)
        C = C.reshape(-1, 4)
        if c.domain == 'CORNER':
            vi, out = np.empty(len(me.loops), int), np.ones((len(me.vertices), 4))
            me.loops.foreach_get('vertex_index', vi)
            out[vi] = C
            C = out
        return C
    if c:
        me.color_attributes.remove(c)
    c = me.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT')
    me.color_attributes.active_color = c
    c.data.foreach_set('color', np.asarray(C, np.float32).ravel())


def to_blender(node, boxes, print_image, parent=None):
    me = _mesh(node.name, node.geo, boxes, print_image) if node.geo.chunks else None
    ob = bpy.data.objects.new(node.name, me)
    bpy.context.scene.collection.objects.link(ob)
    ob.empty_display_size = .03
    ob.parent = parent
    ob.matrix_basis = Matrix(TURN @ node.M @ np.linalg.inv(TURN))
    for k, v in node.extras.items():
        ob[k] = v if isinstance(v, (int, float, str)) else json.loads(json.dumps(v))
    if ob.name != node.name:
        ob['node_name'] = node.name              # tools/pack-glb.mjs gives the final name
    for o, M in node.objects:
        o.parent = ob
        o.matrix_basis = Matrix(TURN @ M @ np.linalg.inv(TURN)) @ o.matrix_basis
    for k in node.kids:
        to_blender(k, boxes, print_image, ob)
    return ob


def merge(roots):
    """Fewer draw calls: finishes that differ only in colour become one material with a tint per point."""
    chunks = [c for r in roots for n in r.walk() for c in n.geo.chunks]
    to = mats.shared({c.mat for c in chunks})
    for c in chunks:
        if c.mat in to:
            c.mat, tint = to[c.mat]
            C = np.ones((len(c.P), 4)) if c.C is None else np.array(c.C, float)
            C[:, :3] *= tint
            c.C = C


def scene(roots):
    """Put parts trees into the scene, with their print. Returns the root objects."""
    names = [c.label for r in roots for n in r.walk() for c in n.geo.chunks if c.label]
    px, boxes = draw.pack(names)
    img = None
    if px is not None:
        h, w = px.shape[:2]
        img = bpy.data.images.new('helm_print', w, h, alpha=True)
        img.pixels.foreach_set((px[::-1].astype(np.float32) / 255).ravel())
        img.file_format = 'PNG'
        img.pack()
        hz.log(f'print {w} x {h}, {len(boxes)} labels')
    out = [to_blender(r, boxes, img) for r in roots]
    bpy.context.view_layer.update()
    return out


# ---- occlusion -------------------------------------------------------------------------------------------------

def occlude(root, reach=.30, rays=40, floor=.08, blockers=None):
    """Baked ambient occlusion in the alpha of COLOR_0 (1 = open), one value per vertex, times the finer shadow a part
    may bring along. Moving parts are darkened by their surroundings in the rest pose. Glass lets light through."""
    from mathutils.bvhtree import BVHTree
    obs = [o for o in [root, *hz.scene.descendants(root)] if o.type == 'MESH']
    V, F = [], []
    for o in obs + list(blockers or []):
        me, m = o.data, np.array(o.matrix_world)
        co = np.empty(len(me.vertices) * 3)
        me.vertices.foreach_get('co', co)
        clear = [i for i, x in enumerate(me.materials) if x.name.startswith(('glass', 'plastic_label_clear'))]
        k = sum(len(v) for v in V)
        V.append(co.reshape(-1, 3) @ m[:3, :3].T + m[:3, 3])
        F += [tuple(k + i for i in p.vertices) for p in me.polygons if p.material_index not in clear]
    tree = BVHTree.FromPolygons([tuple(v) for v in np.concatenate(V)], F)
    i = np.arange(rays) + .5                                  # cosine weighted directions on a spiral
    r, a = np.sqrt(i / rays), i * math.pi * (3 - math.sqrt(5))
    dirs = np.stack([r * np.cos(a), r * np.sin(a), np.sqrt(1 - r * r)], 1)
    cast = tree.ray_cast
    for o in obs:
        me, m = o.data, np.array(o.matrix_world)
        n = len(me.vertices)
        co, no = np.empty(n * 3), np.empty(len(me.loops) * 3)
        me.vertices.foreach_get('co', co)
        me.corner_normals.foreach_get('vector', no)
        vi = np.empty(len(me.loops), int)
        me.loops.foreach_get('vertex_index', vi)
        N = np.zeros((n, 3))
        N[vi] = no.reshape(-1, 3)
        P, N = co.reshape(-1, 3) @ m[:3, :3].T + m[:3, 3], N @ m[:3, :3].T
        S = np.where(np.abs(N[:, :1]) < .8, [[1., 0, 0]], [[0, 1., 0]])
        A = np.cross(N, S)
        A /= np.maximum(np.linalg.norm(A, axis=1, keepdims=True), 1e-9)
        B = np.cross(N, A)
        ao, seen = np.ones(n), {}
        for j in range(n):
            key = (*np.round(P[j] * 400), *np.round(N[j] * 3))      # 2.5 mm apart: the same light
            if key in seen:
                ao[j] = seen[key]
                continue
            D = dirs[:, :1] * A[j] + dirs[:, 1:2] * B[j] + dirs[:, 2:] * N[j]
            start, hit = Vector(P[j] + N[j] * .0012), 0.
            for d in D:
                q = cast(start, Vector(d), reach)
                if q[0] is not None:
                    hit += 1 - (q[3] / reach) ** 1.5
            ao[j] = seen[key] = max(floor, 1 - hit / rays)
        C = _tint(me)
        C[:, 3] *= ao
        _tint(me, C)


# ---- export ----------------------------------------------------------------------------------------------------

def build(roots, out, ao=True, reach=.30, rays=40, limits=(), objects=None):
    """Write near and far into one GLB and pack it. roots: Nodes. Returns the root objects (for a preview)."""
    out = Path(out) if os.path.isabs(out) else REPO / out
    if not objects:
        merge(list(roots.values()) if isinstance(roots, dict) else list(roots))
    tops = objects or scene(list(roots.values()) if isinstance(roots, dict) else list(roots))
    if ao:
        for t in tops:
            with hz.timer(f'occlusion of {t.name}'):
                occlude(t, reach, rays)
    looks = {m.name for t in tops for o in [t, *hz.scene.descendants(t)] if o.type == 'MESH' for m in o.data.materials if m.name in mats.FINISH or m.name.startswith(tuple(mats.FINISH))}
    for name in looks:
        mats.plain(name)
    raw = hz.paths.tmp('raw', out.name)
    hz.export.export_glb(raw, tops, tangents=False, copyright='KEEL', vertex_colors='ACTIVE', check_names=False)
    subprocess.run(['node', str(REPO / 'tools/pack-glb.mjs'), str(raw), str(out), *map(str, limits)], check=True)
    hz.log(f'{out} {out.stat().st_size / 1e6:.2f} MB')
    return tops

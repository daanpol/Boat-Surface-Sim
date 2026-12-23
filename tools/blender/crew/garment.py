"""Clothes and skin cut from the body surface.

A garment starts as a region of the body mesh in the rest pose: the same vertices, so skin weights and UVs come for
free, pushed out by its ease and relaxed until muscles no longer show through. `rest` (a point attribute) keeps the
rest position of every vertex: painting and seams work there, whatever pose the mesh is in.

    piece = garment.cut(fig, level, faces, name)          part of the body surface as its own object
    garment.relax(piece, 12, ease=.008)                   cloth instead of skin
    garment.hem(piece, .004)                              turn open edges inwards, so cloth has thickness
    garment.settle(fig, piece)                            deform it to the current pose of the armature
"""
import bmesh
import bpy
import numpy as np

import figure
import hz

# Face sets of the body mesh by part. `R` is starboard, his right.
PARTS = {'head': (17, 22, 2, 3, 4, 5, 7, 8), 'torso': (1,), 'belly': (19,), 'pelvis': (18,),
         'upper_R': (20,), 'upper_L': (21,), 'lower_R': (11,), 'lower_L': (12,),
         'hand_R': (10, *range(84, 104)), 'hand_L': (9, *range(64, 84)),
         'thigh_R': (23,), 'thigh_L': (24,), 'shin_R': (16,), 'shin_L': (15,)}


def parts(*names):
    return [s for n in names for s in PARTS[n]]


def surface(fig, level):
    """The bound body at a subdivision level as a plain mesh with weights and rest positions (cached)."""
    cache = fig.__dict__.setdefault('surfaces', {})
    if level not in cache:
        o = figure.surface(fig.body, level)
        remember_rest(o)
        o.hide_render = True
        cache[level] = o
    return cache[level]


def largest(obj):
    """Keep the one connected piece with the most faces."""
    bm = hz.mesh.bm_of(obj)
    seen, groups = set(), []
    for f in bm.faces:
        if f in seen:
            continue
        stack, group = [f], []
        seen.add(f)
        while stack:
            g = stack.pop()
            group.append(g)
            for e in g.edges:
                for h in e.link_faces:
                    if h not in seen:
                        seen.add(h)
                        stack.append(h)
        groups.append(group)
    groups.sort(key=len)
    bmesh.ops.delete(bm, geom=[f for g in groups[:-1] for f in g], context='FACES')
    return hz.mesh.write(bm, obj)


def remember_rest(obj):
    me = obj.data
    a = me.attributes.get('rest') or me.attributes.new('rest', 'FLOAT_VECTOR', 'POINT')
    a.data.foreach_set('vector', figure.coordinates(me).ravel())


def rest_of(obj):
    out = np.empty(len(obj.data.vertices) * 3)
    obj.data.attributes['rest'].data.foreach_get('vector', out)
    return out.reshape(-1, 3)


def rest_faces(obj):
    """Face centres in the rest pose."""
    rest, me = rest_of(obj), obj.data
    return np.array([rest[list(p.vertices)].mean(0) for p in me.polygons])


def cut(fig, level, sets, name, keep=None):
    """Copy the faces of some face sets. `keep(centres)` may drop more of them, by their centre in the rest pose."""
    source = surface(fig, level)
    o = hz.scene.duplicate(source, name)
    o.hide_render = False
    ids = figure.face_sets(o.data)
    centre = np.empty(len(o.data.polygons) * 3)
    o.data.polygons.foreach_get('center', centre)
    wanted = np.isin(ids, sets)
    if keep is not None:
        wanted &= keep(centre.reshape(-1, 3))
    return keep_faces(o, wanted)


def keep_faces(obj, wanted):
    bm = hz.mesh.bm_of(obj)
    bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[bm.faces[i] for i in np.nonzero(~wanted)[0]], context='FACES')
    hz.mesh.write(bm, obj)
    obj.data.shade_smooth()
    return obj


def neighbours(obj):
    """Vertex pairs of all edges and a mask of the open border."""
    me = obj.data
    e = np.empty(len(me.edges) * 2, int)
    me.edges.foreach_get('vertices', e)
    e = e.reshape(-1, 2)
    count = {}
    for p in me.polygons:
        for k in p.edge_keys:
            count[k] = count.get(k, 0) + 1
    border = np.zeros(len(me.vertices), bool)
    for k, n in count.items():
        if n == 1:
            border[list(k)] = True
    return e, border


def smooth_values(values, edges, rounds, hold=None, factor=.6):
    """Average every row with its neighbours. `hold` (0..1 per vertex) keeps some where they are."""
    values = np.array(values, float)
    n = np.bincount(edges.ravel(), minlength=len(values)).astype(float)[:, None]
    free = factor * (1 - (0 if hold is None else np.asarray(hold, float)[:, None]))
    for _ in range(rounds):
        total = np.zeros_like(values)
        np.add.at(total, edges[:, 0], values[edges[:, 1]])
        np.add.at(total, edges[:, 1], values[edges[:, 0]])
        values += free * (total / np.maximum(n, 1) - values)
    return values


def normals(co, obj):
    me = obj.data
    me.calc_loop_triangles()
    t = np.array([x.vertices[:] for x in me.loop_triangles])
    n = np.cross(co[t[:, 1]] - co[t[:, 0]], co[t[:, 2]] - co[t[:, 0]])
    out = np.zeros_like(co)
    for k in range(3):
        np.add.at(out, t[:, k], n)
    return out / np.maximum(np.linalg.norm(out, axis=1, keepdims=True), 1e-12)


def relax(obj, rounds, ease, keep_border=.6):
    """Turn skin into cloth: smooth the anatomy away, then stand off by `ease` metres (a number or one per vertex).
    Smoothing shrinks a limb, so the offset is measured from the body and not from the smoothed shape."""
    edges, border = neighbours(obj)
    body = figure.coordinates(obj.data)
    out = normals(body, obj)
    co = smooth_values(body, edges, rounds, hold=border * keep_border)
    n = normals(co, obj)
    ease = np.broadcast_to(ease, len(co)).astype(float)
    short = np.einsum('ij,ij->i', body + out * ease[:, None] - co, n)
    push = smooth_values(np.maximum(short, 0)[:, None], edges, 4)[:, 0]
    put(obj, co + n * np.maximum(push, short * .6)[:, None])
    remember_rest(obj)
    smooth_weights(obj, 3)
    return obj


def evaluated(obj):
    """Vertex positions with all modifiers, in the same order."""
    ev = obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
    return figure.coordinates(ev.data)


def put(obj, co):
    obj.data.vertices.foreach_set('co', np.asarray(co, float).ravel())
    obj.data.update()


def weights(obj):
    """(vertices, joints) matrix in the order of figure.ORDER."""
    where = {obj.vertex_groups[n].index: i for i, n in enumerate(figure.ORDER) if n in obj.vertex_groups}
    out = np.zeros((len(obj.data.vertices), len(figure.ORDER)))
    for v in obj.data.vertices:
        for g in v.groups:
            if g.group in where:
                out[v.index, where[g.group]] = g.weight
    return out


def set_weights(obj, w, most=4):
    """Write a weight matrix back: at most four joints per vertex, adding up to one."""
    order = np.argsort(-w, axis=1)[:, :most]
    kept = np.zeros_like(w)
    np.put_along_axis(kept, order, np.take_along_axis(w, order, 1), 1)
    kept[kept < .004] = 0
    kept /= np.maximum(kept.sum(1, keepdims=True), 1e-9)
    obj.vertex_groups.clear()
    for j, name in enumerate(figure.ORDER):
        rows = np.nonzero(kept[:, j])[0]
        if not len(rows):
            continue
        group = obj.vertex_groups.new(name=name)
        for v in rows:
            group.add([int(v)], float(kept[v, j]), 'REPLACE')


def smooth_weights(obj, rounds):
    edges, _ = neighbours(obj)
    set_weights(obj, smooth_values(weights(obj), edges, rounds))


def carry(obj, joint):
    """Hang a rigid part on one joint."""
    obj.vertex_groups.clear()
    obj.vertex_groups.new(name=joint).add(list(range(len(obj.data.vertices))), 1.0, 'REPLACE')
    if 'rest' not in obj.data.attributes:
        remember_rest(obj)


def hem(obj, depth=.004, inset=.0025):
    """Fold open edges inwards. Cloth seen from the side must not end in a paper edge."""
    bm = hz.mesh.bm_of(obj)
    bm.normal_update()
    rest = bm.verts.layers.float_vector.get('rest')
    border = [e for e in bm.edges if len(e.link_faces) == 1]
    if not border:
        bm.free()
        return obj
    step = {}
    for e in border:
        f = e.link_faces[0]
        a, b = (v.co for v in e.verts)
        out = (b - a).cross(f.normal)
        if out.dot(f.calc_center_median() - (a + b) / 2) > 0:
            out.negate()
        for v in e.verts:
            step.setdefault(v, []).append(out.normalized())
    normal = {v: v.normal.copy() for v in step}
    made = bmesh.ops.extrude_edge_only(bm, edges=border)['geom']
    fresh = [g for g in made if isinstance(g, bmesh.types.BMVert)]
    pair = {}
    for v in fresh:
        for e in v.link_edges:
            o = e.other_vert(v)
            if o in step:
                pair[v] = o
    for v in fresh:
        o = pair[v]
        away = sum(step[o], step[o][0] * 0).normalized()
        v.co = o.co - away * depth - normal[o] * inset
        if rest:
            v[rest] = v.co
    hz.mesh.write(bm, obj)
    obj.data.shade_smooth()
    return obj


def settle(fig, obj, corrective=5):
    """Deform a piece from the rest pose to the pose of the armature and make that its shape."""
    m = obj.modifiers.new('pose', 'ARMATURE')
    m.object = fig.armature
    m.use_deform_preserve_volume = True
    if corrective:
        c = obj.modifiers.new('even', 'CORRECTIVE_SMOOTH')
        c.iterations, c.factor, c.use_pin_boundary = corrective, .5, True
    hz.scene.apply_modifiers(obj)
    obj.data.shade_smooth()
    return obj

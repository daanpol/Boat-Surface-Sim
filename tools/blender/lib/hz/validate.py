"""Pre-export asset checks. Returns a list of problem strings and logs a per-object report.

    problems = check(objs, size=((3.9, 1.7, 1.1), (4.8, 2.1, 1.6)), max_tris=400_000)
    hz.util.fail(...) if problems is not empty and you want the build to stop.

Checks: names ([A-Za-z0-9_-], unique), unapplied/negative scale, empty slots / default material names, missing UVs,
degenerate faces, loose vertices, inward-facing shells (closed meshes with negative volume), triangle budget and
overall world-space size in metres (min, max) per axis in Blender axes (X right, Y forward, Z up).
"""
import re

import bmesh
import bpy
from mathutils import Vector

from . import scene as _scene
from .util import log, warn

NAME_RE = re.compile(r'^[A-Za-z0-9_\-]+$')


def check(objs=None, size=None, max_tris=None, require_uv=True, quiet=False):
    objs = [o for o in (objs if objs is not None else bpy.context.scene.objects)]
    problems = []
    names = [o.name for o in objs]
    for n in sorted({n for n in names if names.count(n) > 1}):
        problems.append(f'duplicate name {n}')
    total = 0
    for o in objs:
        if not NAME_RE.match(o.name):
            problems.append(f'{o.name}: name must match [A-Za-z0-9_-]+ (three.js strips other characters)')
        if any(s < 0 for s in o.scale):
            problems.append(f'{o.name}: negative scale {tuple(o.scale)} (apply it; it flips normals in glTF)')
        if o.type != 'MESH':
            continue
        me = o.data
        dg = bpy.context.evaluated_depsgraph_get()
        ev = o.evaluated_get(dg)
        em = ev.to_mesh()
        em.calc_loop_triangles()
        tris = len(em.loop_triangles)
        total += tris
        bm = bmesh.new()
        bm.from_mesh(em)
        degenerate = sum(1 for f in bm.faces if f.calc_area() < 1e-12)
        loose = sum(1 for v in bm.verts if not v.link_edges)
        boundary = sum(1 for e in bm.edges if len(e.link_faces) == 1)
        nonman = sum(1 for e in bm.edges if len(e.link_faces) > 2)
        closed = boundary == 0 and nonman == 0 and len(bm.faces) > 0
        vol = bm.calc_volume(signed=True) if closed else None
        bm.free()
        ev.to_mesh_clear()
        if require_uv and not me.uv_layers:
            problems.append(f'{o.name}: no UV map')
        if not me.materials or any(m is None for m in me.materials):
            problems.append(f'{o.name}: empty material slot')
        for m in me.materials:
            if m is not None and re.match(r'^Material(\.\d+)?$', m.name):
                problems.append(f'{o.name}: default material name {m.name!r}')
        if degenerate > max(8, 0.005 * len(me.polygons)):
            problems.append(f'{o.name}: {degenerate} zero-area faces')
        elif degenerate and not quiet:
            log(f'check {o.name}: {degenerate} zero-area sliver faces (harmless boolean leftovers)')
        if loose:
            problems.append(f'{o.name}: {loose} loose vertices')
        if vol is not None and vol < 0:
            problems.append(f'{o.name}: closed mesh with inward normals (negative volume)')
        if not quiet:
            log(f'check {o.name}: {tris} tris, {len(me.materials)} materials, uv={len(me.uv_layers)}, '
                f'{"closed" if closed else f"open ({boundary} boundary edges)"}{", non-manifold " + str(nonman) if nonman else ""}')
    if max_tris is not None and total > max_tris:
        problems.append(f'{total} triangles exceed the budget of {max_tris}')
    if size is not None:
        lo, hi = _scene.bounds([o for o in objs if o.type == 'MESH'])
        dims = hi - lo
        smin, smax = Vector(size[0]), Vector(size[1])
        for i, ax in enumerate('XYZ'):
            if not (smin[i] <= dims[i] <= smax[i]):
                problems.append(f'size {ax} = {dims[i]:.3f} m outside [{smin[i]}, {smax[i]}]')
    for p in problems:
        warn(p)
    if not quiet:
        log(f'check: {len(objs)} objects, {total} tris, {len(problems)} problems')
    return problems

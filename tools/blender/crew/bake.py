"""From finished pieces to one light mesh with textures.

A Piece is a detailed object in the bind pose plus what is needed to finish it: how many of its triangles may stay, how
dense its texture is, how it is painted. `finish` packs all pieces of one material into an atlas, paints them, lightens
the meshes and writes base colour, ORM and normal map.

Normals travel through the atlas itself: the detailed and the light mesh share their UVs, so every texel knows both
surfaces. No rays, no cage, nothing to miss.
"""
from dataclasses import dataclass, field
from typing import Callable

import bpy
import numpy as np

import figure
import garment
import hz
import paint


@dataclass
class Piece:
    obj: object
    share: float = 1.0                       # part of the triangles that stays
    density: float = 1.0                     # texels per metre relative to the others
    paint: Callable = None                   # paint(canvas)
    mirror: bool = False                     # port side uses the texture of the starboard side
    colour: str = '#808080'
    rough: float = .75
    data: dict = field(default_factory=dict)  # vertex data: flutter, thin, weave (numbers or arrays 0..1)
    extra: tuple = ()                        # point attributes the paint function wants to read


def _uv(me, name=None):
    layer = me.uv_layers[name] if name else me.uv_layers.active
    out = np.empty(len(me.loops) * 2)
    layer.data.foreach_get('uv', out)
    return out.reshape(-1, 2)


def _set_uv(me, uv, name=None):
    layer = me.uv_layers[name] if name else me.uv_layers.active
    layer.data.foreach_set('uv', uv.ravel())


def _loops_of(me, faces):
    start = np.empty(len(me.polygons), int)
    total = np.empty(len(me.polygons), int)
    me.polygons.foreach_get('loop_start', start)
    me.polygons.foreach_get('loop_total', total)
    owner = np.repeat(np.arange(len(start)), total)
    return faces[owner]


def atlas(pieces, margin=.004):
    """Pack the UV islands of all pieces into one square. Mirrored port faces take over the starboard places."""
    kept = {}
    for p in pieces:
        me = p.obj.data
        uv = _uv(me)
        centre = np.empty(len(me.polygons) * 3)
        me.polygons.foreach_get('center', centre)
        port = np.zeros(len(me.polygons), bool)
        if p.mirror:
            port = garment.rest_faces(p.obj)[:, 0] < 0
        kept[p.obj.name] = (uv.copy(), _loops_of(me, port))
        # Port islands leave the packing: select only the others.
        me.polygons.foreach_set('select', ~port)
        me.vertices.foreach_set('select', np.zeros(len(me.vertices), bool))
        me.edges.foreach_set('select', np.zeros(len(me.edges), bool))
        me.polygons.foreach_set('select', ~port)
        me.update()
    objs = [p.obj for p in pieces]
    with hz.scene.edit_mode(objs, select_all=False):
        bpy.ops.mesh.select_mode(type='FACE')
        bpy.ops.uv.select_all(action='SELECT')
        bpy.ops.uv.average_islands_scale()
    for p in pieces:
        _set_uv(p.obj.data, _uv(p.obj.data) * p.density)
    with hz.scene.edit_mode(objs, select_all=False):
        bpy.ops.uv.select_all(action='SELECT')
        bpy.ops.uv.pack_islands(rotate=True, scale=True, margin=margin, shape_method='CONCAVE')
    for p in pieces:
        old, port = kept[p.obj.name]
        if not p.mirror:
            continue
        uv = _uv(p.obj.data)
        key = lambda v: tuple(np.round(v, 4))
        place = {key(o % 1 + [np.floor(o[0]), 0]): n for o, n, q in zip(old, uv, port) if not q}
        for i in np.nonzero(port)[0]:
            n = place.get(key(old[i] % 1 + [np.floor(old[i][0]), 0]))
            uv[i] = n if n is not None else (0, 0)
        _set_uv(p.obj.data, uv)


def frames(obj, size):
    """Per texel: surface normal and the directions of growing u and v of a mesh, as three.js derives them."""
    me = obj.data
    me.calc_loop_triangles()
    loops = np.array([t.loops[:] for t in me.loop_triangles])
    verts = np.array([t.vertices[:] for t in me.loop_triangles])
    uv, co = _uv(me)[loops], figure.coordinates(me)
    corner = np.empty(len(me.loops) * 3)
    me.corner_normals.foreach_get('vector', corner)
    n = corner.reshape(-1, 3)[loops]
    e1, e2 = co[verts[:, 1]] - co[verts[:, 0]], co[verts[:, 2]] - co[verts[:, 0]]
    d1, d2 = uv[:, 1] - uv[:, 0], uv[:, 2] - uv[:, 0]
    det = d1[:, 0] * d2[:, 1] - d1[:, 1] * d2[:, 0]
    det = np.where(np.abs(det) < 1e-12, 1e-12, det)[:, None]
    tu = (e1 * d2[:, 1:] - e2 * d1[:, 1:]) / det
    tv = (e2 * d1[:, :1] - e1 * d2[:, :1]) / det
    values = np.concatenate([n, np.repeat(tu[:, None], 3, 1), np.repeat(tv[:, None], 3, 1)], 2)
    return paint.rasterise(uv, np.arange(len(loops)), values, size)


def _unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


def tangent_normals(low, high, size):
    """Tangent space normals (x, y, z) of the detailed surface on the light one, and the covered texels."""
    a, face = frames(low, size)
    b, other = frames(high, size)
    n = _unit(a[..., :3])
    # Each axis square to the normal, like getTangentFrame in three.js.
    tu, tv = a[..., 3:6], a[..., 6:9]
    tu, tv = _unit(tu - n * (tu * n).sum(-1, keepdims=True)), _unit(tv - n * (tv * n).sum(-1, keepdims=True))
    m = _unit(b[..., :3])
    out = np.stack([(m * tu).sum(-1), (m * tv).sum(-1), (m * n).sum(-1)], -1)
    ok = (face >= 0) & (other >= 0)
    out[~ok] = (0, 0, 1)
    out[..., 2] = np.maximum(out[..., 2], .25)
    return _unit(out), ok


def add_height(normal, height, metres):
    """Tilt tangent space normals by the slope of a height map in metres."""
    m = np.maximum(metres, 1e-6)
    du = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) / (2 * m)
    dv = (np.roll(height, 1, 0) - np.roll(height, -1, 0)) / (2 * m)
    slope = np.stack([-np.clip(du, -1.2, 1.2), -np.clip(dv, -1.2, 1.2), np.zeros_like(du)], -1)
    return _unit(normal + slope * normal[..., 2:])


def vertex_data(obj, data):
    """The four numbers the shader reads per vertex: occlusion, flutter, thinness, weave."""
    n = len(obj.data.vertices)
    cols = [np.broadcast_to(np.asarray(data.get(k, d), float), n) for k, d in (('open', 1), ('flutter', 0), ('thin', 0), ('weave', 1))]
    a = obj.data.color_attributes.get('crewData') or obj.data.color_attributes.new('crewData', 'FLOAT_COLOR', 'POINT')
    a.data.foreach_set('color', np.stack(cols, -1).ravel())
    obj.data.color_attributes.active_color = a


def lighten(obj, share):
    if share < .999:
        m = obj.modifiers.new('light', 'DECIMATE')
        m.ratio, m.delimit = share, {'UV'}
        hz.scene.apply_modifiers(obj)
        garment.set_weights(obj, garment.weights(obj))
    obj.data.shade_smooth()


def finish(name, pieces, size=2048, folder=None, draft=False, occlusion=True):
    """One object with one material and its textures. `size` is that of the normal map; colour gets the same."""
    folder = folder or hz.paths.tmp('crew', 'textures', 'x').parent
    for p in pieces:
        vertex_data(p.obj, p.data)
    with hz.timer(f'atlas {name}'):
        atlas(pieces)
    rgba = np.zeros((size, size, 4))
    orm, height, metres = np.ones((size, size, 3)), np.zeros((size, size)), np.full((size, size), 1.0)
    covered = np.zeros((size, size), bool)
    with hz.timer(f'paint {name}'):
        for p in pieces:
            t = paint.texels(p.obj, size, position=garment.rest_of(p.obj), extra=p.extra)
            c = paint.Canvas(t, p.colour, p.rough)
            if p.paint:
                p.paint(c)
            full, o, h = c.pictures(8)
            m = paint.grow(t.inside[..., None].astype(float), t.inside, 8)[..., 0] > 0
            m &= ~covered | t.inside
            rgba[m], orm[m], height[m], metres[m] = full[m], o[m], h[m], np.where(t.inside, t.metres, .001)[m]
            covered |= t.inside
    lows, normal, done = [], np.zeros((size, size, 3)) + (0, 0, 1), np.zeros((size, size), bool)
    with hz.timer(f'normals {name}'):
        for p in pieces:
            low = hz.scene.duplicate(p.obj, p.obj.name + '_low')
            lighten(low, p.share)
            n, ok = tangent_normals(low, p.obj, size)
            normal[ok], done = n[ok], done | ok
            lows.append(low)
    normal = add_height(normal, height, metres)
    normal = _unit(paint.grow(normal, covered, 8))
    texel = float(np.median(metres[covered]))
    for p in pieces:
        hz.scene.delete(p.obj)
    out = hz.scene.join(lows, name)
    out.data.shade_smooth()
    if occlusion and not draft:
        ao = hz.bake.bake_ao(out, size=1024, distance=.16, samples=96)
        shade = hz.textures.from_image(ao)[..., 0]
        shade = np.kron(shade, np.ones((size // 1024, size // 1024))) if size > 1024 else shade
        orm[..., 0] *= np.clip(shade, .05, 1)
    # Half the range of alpha: fully transparent pixels would lose their colour in WebP.
    rgba[..., 3] = .5 + .5 * rgba[..., 3]
    rgba[~covered & (rgba[..., 3] < .6)] = (.5, .5, .5, 1)
    base = hz.textures.to_image(rgba, name + '_colour', 'sRGB', folder / f'{name}_colour.png')
    pack = hz.textures.to_image(orm, name + '_orm', 'Non-Color', folder / f'{name}_orm.png')
    bump = hz.textures.to_image(normal * .5 + .5, name + '_normal', 'Non-Color', folder / f'{name}_normal.png')
    out.data.materials.clear()
    out.data.materials.append(hz.materials.pbr(name, base_color=base, orm=pack, normal=bump, props={'metres': texel * size}))
    for poly in out.data.polygons:
        poly.material_index = 0
    hz.log(f'{name}: {hz.mesh.stats(out)["tris"]} triangles, {1000 * texel:.2f} mm per texel, {covered.mean():.0%} of the atlas used')
    return out

"""Level-of-detail generation by decimation, with the naming game code relies on.

    make_lods(obj, ratios=(0.4, 0.15, 0.05)) -> [obj, obj_LOD1, obj_LOD2, obj_LOD3]      decimation
    register([obj, obj_LOD1, ...], distances=None)                                       tag hand-made / rebuilt LODs

Decimation suits scanned, sculpted and organic meshes (animals, rocks, foliage clumps) and chunky hard-surface parts.
For procedural parts with thin walls or fine cut detail (wheel rims, tyres with tread, fences) rebuild the part at
a lower detail setting instead and tag the result with register(): decimation collapses thin walls into holes.

obj stays LOD0 and keeps its name; obj_LOD<n> siblings (same parent, same local transform, same materials) are
created with a Decimate modifier applied. Every level gets glTF extras {"lod": n, "lod_distance": metres}; game code
groups `<name>` + `<name>_LOD<n>` into a THREE.LOD (see docs/blender-pipeline.md). Default switch distances scale
with the object's bounding radius (radius x 12 / 30 / 70 / 150).

mode='COLLAPSE' (default, triangle budget driven) or 'DISSOLVE' (planar: merges coplanar faces, great for
hard-surface props with big flat areas; ratio is then ignored and `angle` degrees is used).
"""
import math

import bpy

from . import mesh as _mesh
from . import scene as _scene
from .util import log, warn

DIST_FACTORS = (0.0, 12.0, 30.0, 70.0, 150.0, 300.0)


def bounding_radius(obj):
    lo, hi = _scene.bounds([obj])
    return max((hi - lo).length / 2, 1e-3)


def register(levels, distances=None):
    """Tag an existing list [LOD0, LOD1, ...] (for example parts rebuilt at lower detail, named <name>_LOD<n>)
    with the lod / lod_distance extras. Distances default to the LOD0 bounding radius x DIST_FACTORS."""
    if distances is None:
        radius = bounding_radius(levels[0])
        distances = [round(radius * DIST_FACTORS[min(i, len(DIST_FACTORS) - 1)], 2) for i in range(len(levels))]
    base = levels[0].name
    for i, o in enumerate(levels):
        if i and o.name != f'{base}_LOD{i}':
            warn(f'LOD naming: expected {base}_LOD{i}, got {o.name}')
        _scene.props(o, lod=i, lod_distance=float(distances[i]))
        if i:
            log(f'LOD{i} {o.name}: {_mesh.stats(o)["tris"]} tris from {distances[i]} m')
    return levels


def make_lods(obj, ratios=(0.4, 0.15, 0.05), distances=None, mode='COLLAPSE', angle=5.0, triangulate=False,
              symmetry=None, smooth_angle=None, weighted_normals=True):
    """Create decimated LOD siblings of obj (see module doc). symmetry='X' keeps left/right identical.
    smooth_angle (degrees) re-marks sharp edges on the decimated meshes (default: 35)."""
    _scene.apply_modifiers(obj)
    radius = bounding_radius(obj)
    if distances is None:
        distances = [round(radius * DIST_FACTORS[min(i, len(DIST_FACTORS) - 1)], 2) for i in range(len(ratios) + 1)]
    _scene.props(obj, lod=0, lod_distance=float(distances[0]))
    out = [obj]
    base_tris = _mesh.stats(obj)['tris']
    for i, r in enumerate(ratios, 1):
        dup = _scene.duplicate(obj, f'{obj.name}_LOD{i}')
        dup.parent = obj.parent
        dup.matrix_parent_inverse = obj.matrix_parent_inverse.copy()
        dup.matrix_basis = obj.matrix_basis.copy()
        d = dup.modifiers.new('HZ_Decimate', 'DECIMATE')
        d.decimate_type = mode
        if mode == 'COLLAPSE':
            d.ratio = r
            d.use_collapse_triangulate = triangulate
            if symmetry:
                d.use_symmetry = True
                d.symmetry_axis = symmetry
        elif mode == 'DISSOLVE':
            d.angle_limit = math.radians(angle)
            d.delimit = {'MATERIAL', 'SEAM', 'UV'}
        _scene.apply_modifiers(dup)
        me = dup.data
        me.validate(clean_customdata=False)
        if me.has_custom_normals:  # decimation scrambles custom normals: reset to automatic, then rebuild
            me.normals_split_custom_set([(0.0, 0.0, 0.0)] * len(me.loops))
        _mesh.smooth(dup, angle=smooth_angle or 35.0, keep_sharp=False)
        if weighted_normals:
            wn = dup.modifiers.new('HZ_WeightedNormal', 'WEIGHTED_NORMAL')
            wn.keep_sharp = True
            wn.weight = 50
            _scene.apply_modifiers(dup)
        _scene.props(dup, lod=i, lod_distance=float(distances[i]))
        out.append(dup)
        log(f'LOD{i} {dup.name}: {_mesh.stats(dup)["tris"]} tris ({_mesh.stats(dup)["tris"] / max(base_tris, 1):.0%}) '
            f'from {distances[i]} m')
    return out

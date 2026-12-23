"""glTF export presets and GLB inspection.

    export_glb(path, objects=None, ...) -> info dict      the Stunts Horizon preset (see below)
    glb_info(path) -> dict                                nodes, meshes, triangles, materials, extensions, textures
    print_info(info)                                      human-readable summary
    check(info, max_tris=None, require_tangents=True)     list of problems (empty = fine)

Preset (all overridable by keyword):
    GLB, +Y up (export_yup), modifiers applied, normals + tangents (MikkTSpace, matches Blender's baked normal maps
    exactly), materials with KHR_materials_clearcoat / transmission / ior / emissive_strength / texture_transform as
    the node trees require, custom properties as extras, no animation, no cameras/lights, images keep their source
    format (PNG stays PNG, JPEG stays JPEG at quality 90).
    Compression is off by default. meshopt=True (EXT_meshopt_compression) is supported by the three.js loader when
    the game registers MeshoptDecoder (verified in the WebGPU probe); Draco is not used.

`objects`: export only these objects and all their descendants (otherwise the whole scene). Object names become
glTF node names: keep them [A-Za-z0-9_-] (three.js strips '.' and other reserved characters from names).
"""
import json
import math
import os
import re
import struct
from pathlib import Path

import bpy

from . import paths
from . import scene as _scene
from .util import fail, log, warn

NAME_RE = re.compile(r'^[A-Za-z0-9_\-]+$')


def export_glb(path, objects=None, apply_modifiers=True, tangents=True, extras=True, yup=True, images='AUTO',
               image_quality=90, draco=False, meshopt=False, animations=False, lights=False, cameras=False,
               copyright='Stunts Horizon (CC0 sources where applicable)', vertex_colors='MATERIAL', check_names=True,
               **extra_kw):
    p = paths.ensure_parent(path)
    if bpy.context.object and bpy.context.object.mode != 'OBJECT':
        bpy.ops.object.mode_set(mode='OBJECT')
    sel = None
    if objects is not None:
        objects = [objects] if isinstance(objects, bpy.types.Object) else list(objects)
        sel = []
        for o in objects:
            sel.append(o)
            sel.extend(_scene.descendants(o))
        sel = list(dict.fromkeys(sel))
        _scene.select(sel, active=sel[0])
    if check_names:
        for o in (sel or bpy.context.scene.objects):
            if not NAME_RE.match(o.name):
                warn(f'object name {o.name!r} is not [A-Za-z0-9_-]: three.js will alter it')
    if draco:
        warn('Draco requested: the game loader is not set up for it (prefer meshopt=True)')
    kw = dict(
        filepath=str(p), export_format='GLB', use_selection=sel is not None, export_apply=apply_modifiers,
        export_tangents=tangents, export_extras=extras, export_yup=yup, export_image_format=images,
        export_image_quality=image_quality, export_jpeg_quality=image_quality,
        export_draco_mesh_compression_enable=draco, export_meshopt_compression_enable=meshopt,
        export_animations=animations, export_lights=lights, export_cameras=cameras, export_materials='EXPORT',
        export_texcoords=True, export_normals=True, export_vertex_color=vertex_colors, export_copyright=copyright,
        will_save_settings=False, check_existing=False,
    )
    kw.update(extra_kw)
    # MikkTSpace tangents need tris/quads: triangulate n-gons non-destructively for the export
    temp_mods = []
    if tangents:
        for o in (sel or bpy.context.scene.objects):
            if o.type == 'MESH' and any(p.loop_total > 4 for p in o.data.polygons):
                m = o.modifiers.new('HZ_ExportTriangulate', 'TRIANGULATE')
                m.min_vertices = 5
                m.quad_method = 'BEAUTY'
                m.ngon_method = 'BEAUTY'
                if hasattr(m, 'keep_custom_normals'):
                    m.keep_custom_normals = True
                temp_mods.append((o, m))
    try:
        bpy.ops.export_scene.gltf(**kw)
    finally:
        for o, m in temp_mods:
            o.modifiers.remove(m)
    info = glb_info(p)
    print_info(info)
    return info


def _read_glb(path):
    data = Path(path).read_bytes()
    magic, version, length = struct.unpack_from('<4sII', data, 0)
    if magic != b'glTF':
        fail(f'{path} is not a GLB')
    off = 12
    js = None
    binc = None
    while off < length:
        clen, ctype = struct.unpack_from('<II', data, off)
        chunk = data[off + 8: off + 8 + clen]
        if ctype == 0x4E4F534A:
            js = json.loads(chunk.decode('utf-8'))
        elif ctype == 0x004E4942:
            binc = chunk
        off += 8 + clen
    return js, binc, len(data)


def _mat_trs(node):
    if 'matrix' in node:
        m = node['matrix']
        return [[m[c * 4 + r] for c in range(4)] for r in range(4)]
    t = node.get('translation', [0, 0, 0])
    q = node.get('rotation', [0, 0, 0, 1])
    s = node.get('scale', [1, 1, 1])
    x, y, z, w = q
    R = [[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
         [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
         [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]]
    return [[R[r][0] * s[0], R[r][1] * s[1], R[r][2] * s[2], t[r]] for r in range(3)] + [[0, 0, 0, 1]]


def _mul(a, b):
    return [[sum(a[r][k] * b[k][c] for k in range(4)) for c in range(4)] for r in range(4)]


def glb_info(path):
    js, binc, size = _read_glb(path)
    nodes = js.get('nodes', [])
    meshes = js.get('meshes', [])
    acc = js.get('accessors', [])
    mats = js.get('materials', [])
    info = {'path': str(path).replace('\\', '/'), 'bytes': size, 'extensionsUsed': js.get('extensionsUsed', []),
            'extensionsRequired': js.get('extensionsRequired', [])}

    def prim_tris(pr):
        mode = pr.get('mode', 4)
        if 'indices' in pr:
            n = acc[pr['indices']]['count']
        else:
            n = acc[pr['attributes']['POSITION']]['count']
        return n // 3 if mode == 4 else 0

    mesh_info = []
    for m in meshes:
        prims = m.get('primitives', [])
        mesh_info.append({'name': m.get('name'), 'primitives': len(prims), 'tris': sum(prim_tris(p) for p in prims),
                          'verts': sum(acc[p['attributes']['POSITION']]['count'] for p in prims),
                          'attributes': sorted({a for p in prims for a in p['attributes']}),
                          'materials': [mats[p['material']].get('name') if 'material' in p else None for p in prims]})
    info['meshes'] = mesh_info
    info['tris'] = 0
    lo = [math.inf] * 3
    hi = [-math.inf] * 3
    out_nodes = []

    def walk(i, parent_m, path_names):
        nonlocal lo, hi
        n = nodes[i]
        M = _mul(parent_m, _mat_trs(n))
        rec = {'name': n.get('name'), 'path': '/'.join(path_names + [n.get('name', '?')])}
        if 'mesh' in n:
            mi = mesh_info[n['mesh']]
            rec['mesh'] = mi['name']
            rec['tris'] = mi['tris']
            info['tris'] += mi['tris']
            for p in meshes[n['mesh']]['primitives']:
                a = acc[p['attributes']['POSITION']]
                if 'min' in a and 'max' in a:
                    for cx in (a['min'][0], a['max'][0]):
                        for cy in (a['min'][1], a['max'][1]):
                            for cz in (a['min'][2], a['max'][2]):
                                w = [M[r][0] * cx + M[r][1] * cy + M[r][2] * cz + M[r][3] for r in range(3)]
                                lo = [min(lo[k], w[k]) for k in range(3)]
                                hi = [max(hi[k], w[k]) for k in range(3)]
        if n.get('extras'):
            rec['extras'] = n['extras']
        out_nodes.append(rec)
        for c in n.get('children', []):
            walk(c, M, path_names + [n.get('name', '?')])

    I4 = [[1 if r == c else 0 for c in range(4)] for r in range(4)]
    for sc in js.get('scenes', [{}])[:1]:
        for r in sc.get('nodes', []):
            walk(r, I4, [])
    info['nodes'] = out_nodes
    info['bounds'] = {'min': [round(v, 4) for v in lo], 'max': [round(v, 4) for v in hi]} if lo[0] != math.inf else None
    tex = js.get('textures', [])
    imgs = js.get('images', [])
    views = js.get('bufferViews', [])
    mat_info = []
    for m in mats:
        pbr = m.get('pbrMetallicRoughness', {})
        maps = [k for k in ('baseColorTexture', 'metallicRoughnessTexture') if k in pbr]
        maps += [k for k in ('normalTexture', 'occlusionTexture', 'emissiveTexture') if k in m]
        mat_info.append({'name': m.get('name'), 'baseColorFactor': [round(v, 4) for v in pbr.get('baseColorFactor', [1, 1, 1, 1])],
                         'metallic': pbr.get('metallicFactor', 1.0), 'roughness': pbr.get('roughnessFactor', 1.0),
                         'maps': maps, 'extensions': sorted(m.get('extensions', {}).keys()),
                         'alphaMode': m.get('alphaMode', 'OPAQUE'), 'doubleSided': m.get('doubleSided', False)})
    info['materials'] = mat_info
    info['images'] = [{'name': im.get('name'), 'mime': im.get('mimeType'),
                       'bytes': views[im['bufferView']]['byteLength'] if 'bufferView' in im else None} for im in imgs]
    info['textures'] = len(tex)
    return info


def print_info(info):
    log(f"GLB {info['path']}  {info['bytes'] / 1e6:.2f} MB  {info['tris']} tris  extensions={info['extensionsUsed']}")
    if info.get('bounds'):
        b = info['bounds']
        size = [round(b['max'][k] - b['min'][k], 3) for k in range(3)]
        log(f"  bounds min={b['min']} max={b['max']} size={size} (glTF: +Y up, -Z forward)")
    for n in info['nodes']:
        extra = f"  extras={n['extras']}" if n.get('extras') else ''
        tris = f"  {n['tris']} tris" if 'tris' in n else ''
        log(f"  node {n['path']}{tris}{extra}")
    for m in info['materials']:
        log(f"  material {m['name']}: base={m['baseColorFactor']} metal={m['metallic']} rough={m['roughness']} "
            f"maps={m['maps']} ext={m['extensions']} alpha={m['alphaMode']} doubleSided={m['doubleSided']}")
    for im in info['images']:
        log(f"  image {im['name']} {im['mime']} {(im['bytes'] or 0) / 1e3:.0f} kB")


def check(info, max_tris=None, require_tangents=True):
    problems = []
    names = [n['name'] for n in info['nodes']]
    dup = {n for n in names if names.count(n) > 1}
    if dup:
        problems.append(f'duplicate node names: {sorted(dup)}')
    for n in names:
        if n and not NAME_RE.match(n):
            problems.append(f'node name {n!r} has characters three.js will strip')
    for m in info['materials']:
        if not m['name'] or re.match(r'^Material(\.\d+)?$', m['name']):
            problems.append(f'unnamed/default material {m["name"]!r}')
    if require_tangents:
        normal_mats = {m['name'] for m in info['materials'] if 'normalTexture' in m['maps']}
        for me in info['meshes']:
            if normal_mats & set(me['materials']) and 'TANGENT' not in me['attributes']:
                problems.append(f'mesh {me["name"]} uses a normal map but has no TANGENT attribute')
    if 'KHR_draco_mesh_compression' in info['extensionsUsed']:
        problems.append('Draco compression is not supported by the game loader')
    if max_tris is not None and info['tris'] > max_tris:
        problems.append(f'{info["tris"]} triangles > budget {max_tris}')
    return problems

"""Render the leaf card atlas of the plant kit.

    node tools/blender/run.mjs tools/blender/plants/atlas.py [-- --only mangrove_twig,maple_bough] [--cell 256]

All tiles of tiles.py lie side by side in one scene and are seen from straight above, once per map:
    atlas-color.png    sRGB albedo with contact shadow between the leaves, alpha = coverage
    atlas-normal.png   normal xy, light passing through (blue), alpha = open sky seen from the leaf
    atlas.json         rectangle in cells, size in metres and mean coverage of every tile
Written to <HZ_TMP>/plants. tools/plants/pack.mjs turns them into the shipped files.
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bpy  # noqa: E402
import numpy as np  # noqa: E402

import hz  # noqa: E402
from hz import bake, paths, scene  # noqa: E402
import tiles  # noqa: E402

COLUMNS = 8
MARGIN = 3          # pixels kept empty around a tile
FIXED = {'coco_side', 'blades', 'lawn'}       # these fill their tile on purpose
LOOSE = {'reeds', 'sawgrass', 'dunegrass', 'moss', 'casuarina', 'willow', 'fern', 'spatterdock', 'pickerel'}      # single blades may leave the tile

ap = hz.parser('plant card atlas')
ap.add_argument('--only', default='')
ap.add_argument('--cell', type=int, default=256)
ap.add_argument('--samples', type=int, default=96)
args = ap.parse()
OUT = paths.TMP / 'plants'
OUT.mkdir(parents=True, exist_ok=True)


def layout(names):
    """Place the tiles in rows of eight cells, big ones first."""
    taken, spots = set(), {}
    for name in sorted(names, key=lambda n: (-tiles.TILES[n].h, -tiles.TILES[n].w)):
        t = tiles.TILES[name]
        y = 0
        while name not in spots:
            for x in range(COLUMNS - t.w + 1):
                need = {(x + i, y + j) for i in range(t.w) for j in range(t.h)}
                if not need & taken:
                    taken |= need
                    spots[name] = (x, y)
                    break
            y += 1
    return spots, max(y for _, y in taken) + 1


def build_mesh(spots, rows, shrink):
    pos, quads, attrs = [], [], {'top': [], 'back': [], 'aux': [], 'reach': []}
    count = 0
    for name, (cx, cy) in spots.items():
        t = tiles.TILES[name]
        p, q, top, back, aux = t.build(np.random.default_rng(sum(map(ord, name)) * 7919)).arrays()
        k = t.w / t.width
        c = p * k
        lim = np.array([t.w, t.h]) / 2 - MARGIN / args.cell
        # A crown card with a straight edge shows. Shrink the few plants that outgrew their tile.
        big = np.percentile(np.abs(c[q.ravel(), :2]) / lim, 96 if name in LOOSE else 99.6) if name not in FIXED else 1
        shrink[name] = max(1.0, float(big))
        c = c / shrink[name]
        out = np.any(np.abs(c[:, :2]) > lim, axis=1)
        bad = out[q].any(axis=1)
        hz.log(f'{name}: {len(q)} quads, {100 * bad.mean():.1f} % cut at the edge')
        c = c + np.array([cx + t.w / 2, rows - cy - t.h / 2, 0])
        pos.append(c)
        quads.append(q[~bad] + count)
        count += len(p)
        for key, v in (('top', top), ('back', back), ('aux', aux)):
            attrs[key].append(v)
        attrs['reach'].append(np.full(len(p), 0.16 * min(t.w, t.h)))
    pos = np.concatenate(pos).astype(np.float32)
    quads = np.concatenate(quads).astype(np.int32)
    me = bpy.data.meshes.new('atlas')
    me.vertices.add(len(pos))
    me.vertices.foreach_set('co', pos.ravel())
    me.loops.add(quads.size)
    me.loops.foreach_set('vertex_index', quads.ravel())
    me.polygons.add(len(quads))
    me.polygons.foreach_set('loop_start', np.arange(0, quads.size, 4, dtype=np.int32))
    me.polygons.foreach_set('loop_total', np.full(len(quads), 4, np.int32))
    me.polygons.foreach_set('use_smooth', np.ones(len(quads), bool))
    for key in ('top', 'back', 'aux'):
        v = np.concatenate(attrs[key]).astype(np.float32)
        a = me.attributes.new(key, 'FLOAT_VECTOR', 'POINT')
        a.data.foreach_set('vector', v.ravel())
    a = me.attributes.new('reach', 'FLOAT', 'POINT')
    a.data.foreach_set('value', np.concatenate(attrs['reach']).astype(np.float32))
    me.update(calc_edges=True)
    me.validate()
    return scene.new_object('atlas', me)


class Nodes:
    """Just enough sugar to wire the three emission shaders."""

    def __init__(self, name):
        self.mat = bpy.data.materials.new(name)
        self.mat.use_nodes = True
        self.tree = self.mat.node_tree
        self.tree.nodes.clear()

    def new(self, kind, **props):
        n = self.tree.nodes.new(kind)
        for k, v in props.items():
            setattr(n, k, v)
        return n

    def link(self, a, b):
        self.tree.links.new(a, b)

    def attr(self, name, out='Vector'):
        return self.new('ShaderNodeAttribute', attribute_name=name).outputs[out]

    def vec(self, op, a, b):
        n = self.new('ShaderNodeVectorMath', operation=op)
        for s, v in zip(n.inputs, (a, b)):
            self.link(v, s) if hasattr(v, 'links') else setattr(s, 'default_value', v)
        return n.outputs[0]

    def emit(self, color):
        e, o = self.new('ShaderNodeEmission'), self.new('ShaderNodeOutputMaterial')
        self.link(color, e.inputs['Color'])
        self.link(e.outputs[0], o.inputs['Surface'])
        return self.mat

    def occlusion(self):
        n = self.new('ShaderNodeAmbientOcclusion', samples=8)
        self.link(self.attr('reach', 'Fac'), n.inputs['Distance'])
        return n.outputs['AO']


def materials():
    n = Nodes('albedo')
    mix = n.new('ShaderNodeMix', data_type='VECTOR')
    socket = {i.identifier: i for i in mix.inputs}
    n.link(n.new('ShaderNodeNewGeometry').outputs['Backfacing'], socket['Factor_Float'])
    n.link(n.attr('top'), socket['A_Vector'])
    n.link(n.attr('back'), socket['B_Vector'])
    color = next(o for o in mix.outputs if o.identifier == 'Result_Vector')
    # Leaves deeper in the twig lie in the shadow of the outer ones, whatever the sun does.
    ao = n.new('ShaderNodeMapRange')
    n.link(n.occlusion(), ao.inputs['Value'])
    ao.inputs['To Min'].default_value = 0.58
    scale = n.new('ShaderNodeVectorMath', operation='SCALE')
    n.link(color, scale.inputs[0])
    n.link(ao.outputs[0], scale.inputs['Scale'])
    albedo = n.emit(scale.outputs[0])
    n = Nodes('normal')
    normal = n.emit(n.vec('MULTIPLY_ADD', n.new('ShaderNodeNewGeometry').outputs['Normal'], (0.5, 0.5, 0.5)))
    for node in normal.node_tree.nodes:
        if node.type == 'VECT_MATH':
            node.inputs[2].default_value = (0.5, 0.5, 0.5)
    n = Nodes('aux')
    split, join = n.new('ShaderNodeSeparateXYZ'), n.new('ShaderNodeCombineXYZ')
    n.link(n.attr('aux'), split.inputs[0])
    n.link(split.outputs[0], join.inputs[0])
    n.link(split.outputs[1], join.inputs[1])
    n.link(n.occlusion(), join.inputs[2])
    return {'albedo': albedo, 'normal': normal, 'aux': n.emit(join.outputs[0])}


def render(obj, mats, rows):
    sc = bpy.context.scene
    bake.cycles(sc, args.samples)
    sc.render.film_transparent = True
    sc.cycles.pixel_filter_type = 'BLACKMAN_HARRIS'
    sc.cycles.filter_width = 1.3
    sc.cycles.max_bounces = 0
    sc.cycles.use_adaptive_sampling = False
    sc.render.resolution_x, sc.render.resolution_y = COLUMNS * args.cell, rows * args.cell
    sc.render.resolution_percentage = 100
    cam = bpy.data.cameras.new('top')
    cam.type = 'ORTHO'
    cam.sensor_fit = 'HORIZONTAL'
    cam.ortho_scale = COLUMNS
    cam.clip_start, cam.clip_end = 0.1, 200
    sc.camera = scene.new_object('top', cam, location=(COLUMNS / 2, rows / 2, 100))
    s = sc.render.image_settings
    s.file_format, s.color_mode, s.color_depth = 'OPEN_EXR', 'RGBA', '32'
    maps = {}
    for name, mat in mats.items():
        obj.data.materials.clear()
        obj.data.materials.append(mat)
        path = str(OUT / f'pass-{name}.exr')
        sc.render.filepath = path
        with hz.gpu_slot(), hz.timer(f'render {name}'):
            bpy.ops.render.render(write_still=True)
        img = bpy.data.images.load(path)
        img.alpha_mode = 'CHANNEL_PACKED'
        w, h = img.size
        a = np.empty(w * h * 4, np.float32)
        img.pixels.foreach_get(a)
        maps[name] = a.reshape(h, w, 4)[::-1]
        bpy.data.images.remove(img)
    return maps


def grow_edges(rgb, solid, spots, cell):
    """Give every empty texel the colour of the nearest leaf in its own tile, so that mip levels stay clean."""
    out, filled = rgb.copy(), solid.copy()
    owner = np.zeros(solid.shape, np.int32)
    for i, (name, (x, y)) in enumerate(spots.items()):
        t = tiles.TILES[name]
        owner[y * cell:(y + t.h) * cell, x * cell:(x + t.w) * cell] = i + 1
    for _ in range(40):
        acc, cnt = np.zeros_like(out), np.zeros(filled.shape, np.float32)
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0), (1, 1), (-1, -1), (1, -1), (-1, 1)):
            ok = np.roll(filled, (dy, dx), (0, 1)) & (np.roll(owner, (dy, dx), (0, 1)) == owner)
            acc += np.roll(out, (dy, dx), (0, 1)) * ok[..., None]
            cnt += ok
        new = ~filled & (cnt > 0)
        if not new.any():
            break
        out[new] = acc[new] / cnt[new][:, None]
        filled |= new
    for i, (name, (x, y)) in enumerate(spots.items()):
        t = tiles.TILES[name]
        box = (slice(y * cell, (y + t.h) * cell), slice(x * cell, (x + t.w) * cell))
        m = solid[box]
        if m.any():
            rest = ~filled[box]
            out[box][rest] = rgb[box][m].mean(axis=0)
    return out


def srgb(x):
    x = np.clip(x, 0, 1)
    return np.where(x <= 0.0031308, x * 12.92, 1.055 * x ** (1 / 2.4) - 0.055)


scene.reset()
names = [n for n in tiles.TILES if not args.only or n in args.only.split(',')]
spots, rows = layout(names)
with hz.timer('model'):
    shrink = {}
    obj = build_mesh(spots, rows, shrink)
maps = render(obj, materials(), rows)
alpha = np.clip(maps['albedo'][..., 3], 0, 1)
solid = alpha > 0.35
straight = {k: v[..., :3] / np.maximum(v[..., 3:4], 1e-4) for k, v in maps.items()}
color = grow_edges(straight['albedo'], solid, spots, args.cell)
normal = grow_edges(np.concatenate([straight['normal'][..., :2], straight['aux'][..., (0, 2)]], axis=-1), solid, spots, args.cell)
info = {}
for name, (x, y) in spots.items():
    t, c = tiles.TILES[name], args.cell
    box = (slice(y * c, (y + t.h) * c), slice(x * c, (x + t.w) * c))
    m = solid[box]
    info[name] = {'cell': [x, y, t.w, t.h], 'size': [round(t.width * shrink[name], 3), round(t.height * shrink[name], 3)], 'cover': round(float(alpha[box].mean()), 4),
                  'rough': round(float(straight['aux'][box][..., 1][m].mean()), 3),
                  'albedo': [round(float(v), 4) for v in straight['albedo'][box][m].mean(axis=0)]}
hz.textures.save_png(np.concatenate([srgb(color), alpha[..., None]], axis=-1), str(OUT / 'atlas-color.png'), colorspace='Non-Color')
hz.textures.save_png(np.clip(normal, 0, 1), str(OUT / 'atlas-normal.png'), colorspace='Non-Color')
(OUT / 'atlas.json').write_text(json.dumps({'cell': args.cell, 'columns': COLUMNS, 'rows': rows, 'tiles': info}, indent=1))
hz.result(out=str(OUT), rows=rows, tiles=len(info))

"""Cowl graphics: vector drawings on flat charts, packed into one image and laid onto the paint through UV1.

    badge(...)       a round emblem with its own chart
    word(...)        lettering with outlines
    chart('side_S', canvas, facing=(1, 0, 0), x=(0, 0, -1), y=(0, 1, 0), at=(x, y, z), where=...)
    apply(top)       writes UV1 for every face with a livery material and hangs the image into the material

A tint of a livery material (unit.tint(PAINT, 'plain', colour)) never takes a chart: use it for faces beside a stripe.
A chart is a Canvas (millimetres, see kf.helm.draw) that lies in space: `at` is the point of its middle, `x` and `y`
are its directions. A face takes the first chart whose `where(centre, normal)` accepts it, else a plain patch.
Every side has its own chart, so lettering reads correctly on both.
"""
import bpy
import numpy as np

import hz
from kf.helm import draw, mats
from kf.helm.geo import frame, lathe
from kf.helm.node import TURN

PAINTED = {}          # material name -> colour of the paint without print
CHARTS = {}           # material name -> list of charts


def paint(name, color, roughness, metalness=0.):
    """Declare a livery material. Its base colour comes from the charts, `color` where there is none."""
    mats.use(name, color, roughness, metalness)
    PAINTED[name], CHARTS[name] = color, []
    return name


def chart(material, name, canvas, at, x, y, where):
    CHARTS[material].append(dict(name=name, canvas=canvas, at=np.array(at, float), x=np.array(x, float), y=np.array(y, float), where=where))


def word(c, text, x, y, size, fill, coats=(), font='sans', skew=0., turn=0., sx=1., track=0.):
    """Lettering with outlines. size: capital height in mm, (x, y): middle. coats: (colour, width of the border in mm)
    from the outermost in."""
    g = draw.glyphs(text, font, track)
    b = np.concatenate(g)
    mid = (b[:, 0].min() + b[:, 0].max()) / 2
    t = np.radians(turn)
    R = np.array([[np.cos(t), np.sin(t)], [-np.sin(t), np.cos(t)]])
    loops = [np.stack([(p[:, 0] - mid) * size * sx + (p[:, 1] - .5) * size * skew, (p[:, 1] - .5) * size], 1) @ R + (x, y) for p in g]
    for color, w in coats:
        for q in loops:
            c.line(q[np.linalg.norm(q - np.roll(q, 1, 0), axis=1) > 1e-6], 2 * w, color, closed=True)
        c.shape(loops, color)
    return c.shape(loops, fill)


def badge(material, name, canvas, p, n, r, up=(0, 1, 0), height=.0035, seg=18):
    """A domed emblem on the paint with its own chart. p, n: point and normal on the body."""
    M = frame(p, n, up)
    axis = M[:3, 2]
    CHARTS[material].insert(0, dict(name=name, canvas=canvas, at=np.array(p, float), x=M[:3, 0], y=M[:3, 1],
                                    where=lambda c, m: (c - p) @ axis > height * .4 and np.linalg.norm(c - p) < r))
    return lathe([(r, -.004), (r, height * .5), (r * .9, height), (0, height * 1.15)], material, seg, smooth=50).moved(M)


def _image(material):
    """All charts of a material in one power-of-two image, with a plain patch for the rest."""
    for c in CHARTS[material]:
        draw.LABELS[c['name']] = c['canvas']
    blank = material + '_blank'
    draw.LABELS[blank] = draw.Canvas(4, 4, PAINTED[material], ppm=4)
    px, boxes = draw.pack([c['name'] for c in CHARTS[material]] + [blank])
    img = bpy.data.images.new(material, px.shape[1], px.shape[0], alpha=False)
    img.pixels.foreach_set((px[::-1].astype(np.float32) / 255).ravel())
    img.file_format = 'PNG'
    img.pack()
    hz.log(f'livery {material}: {px.shape[1]} x {px.shape[0]}, {len(boxes) - 1} charts')
    return img, boxes, blank


def apply(top):
    back = np.linalg.inv(TURN)
    images = {}
    for ob in [top, *hz.scene.descendants(top)]:
        if ob.type != 'MESH':
            continue
        me = ob.data
        slots = {i: m.name for i, m in enumerate(me.materials) if m.name.split('~')[0] in PAINTED}
        if not slots:
            continue
        M = back @ np.array(ob.matrix_world)
        n, k = len(me.loops), len(me.vertices)
        co, vi = np.empty(k * 3), np.empty(n, int)
        me.vertices.foreach_get('co', co)
        me.loops.foreach_get('vertex_index', vi)
        P = co.reshape(-1, 3) @ M[:3, :3].T + M[:3, 3]
        uv = np.zeros((n, 2))
        for name in {s.split('~')[0] for s in slots.values()}:
            if name not in images:
                images[name] = _image(name)
            _, boxes, blank = images[name]
            b = boxes[blank]
            plain_uv = ((b[0] + b[2]) / 2, (b[1] + b[3]) / 2)
            for p in me.polygons:
                if slots.get(p.material_index, '').split('~')[0] != name:
                    continue
                loops = np.arange(p.loop_start, p.loop_start + p.loop_total)
                Q = P[vi[loops]]
                normal = np.cross(Q[1] - Q[0], Q[2] - Q[0])
                normal = normal / max(np.linalg.norm(normal), 1e-12)
                c = next((c for c in CHARTS[name] if c['where'](Q.mean(0), normal)), None) if slots[p.material_index] == name else None
                if c is None:
                    uv[loops] = plain_uv
                    continue
                u0, v0, u1, v1 = boxes[c['name']]
                a = (Q - c['at']) @ c['x'] * 1000 / c['canvas'].w + .5
                d = (Q - c['at']) @ c['y'] * 1000 / c['canvas'].h + .5
                uv[loops] = np.stack([u0 + (u1 - u0) * np.clip(a, 0, 1), v0 + (v1 - v0) * np.clip(d, 0, 1)], 1)
        layer = me.uv_layers.get('UV1') or me.uv_layers.new(name='UV1')
        layer.uv.foreach_set('vector', uv.astype(np.float32).ravel())
        me.uv_layers.active_index = 0
    for name, (img, _, _) in images.items():
        t = bpy.data.materials[name].node_tree
        b = next(n for n in t.nodes if n.type == 'BSDF_PRINCIPLED')
        tex, uvn = t.nodes.new('ShaderNodeTexImage'), t.nodes.new('ShaderNodeUVMap')
        tex.image, uvn.uv_map = img, 'UV1'
        t.links.new(uvn.outputs[0], tex.inputs[0])
        t.links.new(tex.outputs[0], b.inputs['Base Color'])


def plain(name):
    """Before the export: keep the image, drop the preview coat."""
    color, rough, metal, *_ = mats.FINISH[name]
    m = bpy.data.materials[name]
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    for s in b.inputs:
        if s.is_linked and s.name != 'Base Color':
            m.node_tree.links.remove(s.links[0])
    b.inputs['Roughness'].default_value, b.inputs['Metallic'].default_value = rough, float(metal)
    for s in ('Coat Weight', 'Sheen Weight', 'Anisotropic', 'Emission Strength'):
        b.inputs[s].default_value = 0.

"""One drive: its tree of pivots, its way into assets/drives/<model>.glb and its pictures.

    u = Unit('merc-400r', hp=400, rpm_max=6600, ratio=1.6, length=2.0, mass=315)
    trim = u.pivot('trim', u.mount, (0, .37, -.10))       every position is in unit coordinates: origin at the item
    u.mesh(trim, 'swivel', geo)                           geometry too, the pivot is taken off here
    u.ram(1, u.mount, a, trim, b, sleeve=.03, rod=.012)   two halves that aim at each other
    u.build()                                             occlusion, export, pack, report

The node names are a contract with src/hifi, see tools/blender/drives/README.md.
"""
import math
import os
import subprocess
from contextlib import contextmanager
from pathlib import Path

import bmesh
import bpy
import numpy as np

import hz
from kf.helm import draw, mats
from kf.helm.geo import Geo, chunk, detail, lathe, move, tube, unit
from kf.helm.node import REPO, TURN, Node, occlude, scene
from kf.helm.shot import shot

from . import livery

OUT = REPO / 'assets/drives'
SHOTS = Path('C:/Claude Scratch/BoatSim/shots/kit-drives')
LODS = (.7, .15)             # detail of the coarse levels, see geo.detail()

for _name, *_look in (
        ('paint_gloss_black', '#0b0c0e', .10), ('paint_gloss_cowl', '#ffffff', .10), ('paint_satin_graphite', '#3a3d42', .34, .35),
        ('paint_satin_black', '#141517', .38), ('paint_satin_silver', '#a7adb2', .34, .6), ('paint_grey_mercury', '#9aa0a5', .30, .55), ('paint_grey_volvo', '#b3b7b9', .34),
        ('paint_metallic_silver', '#b6bbbf', .16, .55),
        ('alloy_cast', '#a9aeb2', .42, 1), ('alloy_cast_bare', '#b4b7b8', .33, 1), ('alloy_polished', '#d6d8da', .10, 1), ('alloy_bronze', '#a9743c', .30, 1),
        ('alloy_bronze_dark', '#5e4a33', .42, 1), ('alloy_nut', '#8d6b47', .42, 1), ('alloy_blur', '#c9ccd0', .3, 1), ('alloy_steel', '#a7abae', .28, 1),
        ('alloy_anode', '#8f9496', .7, .8), ('alloy_burnt', '#4a3a31', .5, 1), ('alloy_brass_fitting', '#c39a4e', .28, 1),
        ('plastic_satin_black', '#141517', .42), ('plastic_label_badge', '#ffffff', .3), ('rubber', '#141416', .74), ('rubber_ribbed', '#121214', .6),
        ('rubber_hose_blue', '#1f4fb4', .5), ('rubber_hose_yellow', '#b98a2c', .5), ('fabric_duct', '#17181a', .85)):
    mats.use(_name, *_look)

TINTS = {}


def tint(base, label, color, roughness=None, metalness=0.):
    """A second colour of a material that costs no draw call: the export folds it into `base` and multiplies COLOR_0.
    Good for black hardware between bright castings. Roughness and metalness in the game are those of the base."""
    name = f'{base}~{label}'
    mats.use(name, color, mats.FINISH[base][1] if roughness is None else roughness, metalness)
    TINTS[name] = base, np.asarray(draw.linear(color)) / np.maximum(draw.linear(mats.FINISH[base][0]), 1e-3)
    return name


def share(ob, a, b):
    """UV1.x of a hose: 0 at its foot, 1 at its far end, smooth at both. a, b: ends in the axes of its parent."""
    me, d = ob.data, b - a
    co = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get('co', co)
    P = co.reshape(-1, 3) @ TURN[:3, :3]
    t = np.clip((P - a) @ d / (d @ d), 0, 1)
    vi = np.empty(len(me.loops), int)
    me.loops.foreach_get('vertex_index', vi)
    uv = np.zeros((len(vi), 2), np.float32)
    uv[:, 0] = (t * t * (3 - 2 * t))[vi]
    me.uv_layers.new(name='UV1').uv.foreach_set('vector', uv.ravel())
    me.uv_layers.active_index = 0


def melt(ob, share=.36, least=60):
    """Third level: weld the shells and let edges collapse. Welded first, so nothing can tear open."""
    if len(ob.data.polygons) < least:
        return
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=2e-4)
    bm.to_mesh(ob.data)
    bm.free()
    if ob.data.has_custom_normals:
        bpy.context.view_layer.objects.active = ob
        with bpy.context.temp_override(object=ob, active_object=ob):
            bpy.ops.mesh.customdata_custom_splitnormals_clear()
    m = ob.modifiers.new('melt', 'DECIMATE')
    m.ratio, m.use_collapse_triangulate = max(share, least / len(ob.data.polygons)), True
    deps = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(deps))
    ob.modifiers.clear()
    ob.data = me
    me.shade_smooth_by_angle(angle=math.radians(38)) if hasattr(me, 'shade_smooth_by_angle') else None


def carry_light(fine, coarse):
    """Occlusion of a coarse level: the mean of the nearest fine vertices."""
    def read(me):
        co = np.empty(len(me.vertices) * 3)
        me.vertices.foreach_get('co', co)
        return co.reshape(-1, 3)
    P, Q = read(fine.data), read(coarse.data)
    rgba = np.empty(len(P) * 4, np.float32)
    fine.data.color_attributes['Color'].data.foreach_get('color', rgba)
    ao, out = rgba[3::4], np.ones((len(Q), 4), np.float32)
    for i in range(0, len(Q), 512):
        d = np.linalg.norm(Q[i:i + 512, None] - P[None], axis=2)
        near = np.argsort(d, 1)[:, :6]
        w = 1 / (np.take_along_axis(d, near, 1) + .004)
        out[i:i + 512, 3] = np.sum(ao[near] * w, 1) / w.sum(1)
    c = coarse.data.color_attributes.new('Color', 'BYTE_COLOR', 'POINT')
    coarse.data.color_attributes.active_color = c
    c.data.foreach_set('color', out.ravel())


def fold_tints(ob):
    me = ob.data
    names = [m.name for m in me.materials]
    if not any(n in TINTS for n in names):
        return
    slot, start, total = (np.empty(len(me.polygons), int) for _ in range(3))
    me.polygons.foreach_get('material_index', slot)
    me.polygons.foreach_get('loop_start', start)
    vi = np.empty(len(me.loops), int)
    me.loops.foreach_get('vertex_index', vi)
    c = me.color_attributes['Color']
    rgba = np.empty(len(me.vertices) * 4, np.float32)
    c.data.foreach_get('color', rgba)
    rgba = rgba.reshape(-1, 4)
    keep = [n for n in dict.fromkeys(TINTS[n][0] if n in TINTS else n for n in names)]
    for i, n in enumerate(names):
        faces = np.flatnonzero(slot == i)
        if n in TINTS and len(faces):
            v = np.unique(vi[(start[faces][:, None] + np.arange(3)).ravel()])
            rgba[v, :3] = np.minimum(TINTS[n][1], 1)
    c.data.foreach_set('color', rgba.ravel())
    new = np.array([keep.index(TINTS[n][0] if n in TINTS else n) for n in names])[slot]
    me.materials.clear()
    for n in keep:
        me.materials.append(bpy.data.materials.get(n) or mats.blender(n))
    me.polygons.foreach_set('material_index', new.astype(np.int32))
    me.update()


class Unit:
    def __init__(self, model, **extras):
        self.model = model
        self.root, self.rig = Node('drive_' + model, **extras), None
        self.at = {id(self.root): np.zeros(3)}
        self.parent, self.fine, self.bend = {}, {}, {}
        self.mount = self.pivot('mount', self.root)

    def shared(self):
        """Second root for what a boat has once: tie bar, tabs, exhaust tails. In hull coordinates."""
        self.rig = Node('rig_' + self.model)
        self.at[id(self.rig)] = np.zeros(3)
        return self.rig

    def pivot(self, name, parent, pos=(0, 0, 0), M=None, **extras):
        """An empty at `pos`. M: rotation of its axes in the rest pose (rams, outlets), else none."""
        p = np.asarray(pos, float)
        T = np.eye(4) if M is None else np.array(M, float)
        T[:3, 3] = p - self.at[id(parent)]
        n = parent.child(name, T, **extras)
        self.at[id(n)], self.parent[id(n)] = p, parent
        return n

    def hose(self, parent, name, make, to, start, end):
        """A line from `start` on `parent` to `end` on the node `to`. UV1.x tells the runtime how far each point follows
        that other node, so the line bends when the engine moves."""
        n = self.mesh(parent, name, make, flex={'to': to.name})
        self.bend[name] = [np.asarray(p, float) - self.at[id(parent)] for p in (start, end)]
        return n

    def mesh(self, parent, name, make, lods=LODS, M=None, **extras):
        """Triangles in unit coordinates (or moved by M), hung under a pivot. make: a function that builds them. It is
        asked again for every coarse level, so the levels are clean meshes and not torn ones. A Geo stays as it is."""
        T = np.eye(4) if M is None else np.array(M, float)
        T[:3, 3] -= self.at[id(parent)] if M is None else 0
        n = None
        for i, k in enumerate((1., *lods) if callable(make) and lods else (1.,)):
            with detail(k):
                g = make() if callable(make) else make
            if not g.chunks:
                continue
            c = parent.child(name + (f'_LOD{i}' if i else ''), **extras)
            c.add(g, T)
            if i:
                self.fine[c.name] = n.name
            n = n or c
        return n

    def ram(self, i, pa, a, pb, b, sleeve, rod, cover=.62, mats_=('plastic_satin_black', 'chrome'), spread=0., eye=None, gland=True, seg=12):
        """Hydraulic cylinder from eye a (sleeve, on pa) to eye b (rod, on pb). spread: two of them, this far left and
        right of the middle plane, moved by one pair of nodes."""
        a, b = np.asarray(a, float), np.asarray(b, float)
        L = np.linalg.norm(b - a)
        A = self.pivot(f'ram_body_{i}', pa, a, aim(b - a), joins=f'ram_rod_{i}')
        B = self.pivot(f'ram_rod_{i}', pb, b, aim(a - b), joins=f'ram_body_{i}')
        e = eye or sleeve * .62
        up = np.array([[1., 0, 0, 0], [0, 0, 1, 0], [0, -1, 0, 0], [0, 0, 0, 1]])      # lathe axis w -> local y

        head = [(sleeve * 1.09, L * cover - .006), (sleeve * 1.09, L * cover + sleeve * .5), (rod, L * cover + sleeve * .7)] if gland else [(rod, L * cover)]
        outside = [(sleeve * .8, -e * .5), (sleeve, e * .3), (sleeve, L * cover - .006), *head]

        def half(profile, mat, around, eye_r, wide):
            g = Geo()
            for x in ((-spread, spread) if spread else (0,)):
                g.add(lathe(profile, mat, around), move(x) @ up).add(tube([(x - e * wide, 0, 0), (x + e * wide, 0, 0)], eye_r, mat, 8))
            return g
        self.mesh(A, f'sleeve_{i}', lambda: half(outside, mats_[0], seg, e, .9), M=np.eye(4))
        self.mesh(B, f'rod_{i}', lambda: half([(rod, 0), (rod, L * .97)], mats_[1], max(8, seg - 4), e * .82, .8), M=np.eye(4))
        return A, B

    # ---- output ----------------------------------------------------------------------------------------------

    def tree(self):
        """Blender objects of the unit (made once)."""
        if not hasattr(self, 'tops'):
            self.tops = scene([r for r in (self.root, self.rig) if r])
            for o in bpy.data.objects:
                if o.type == 'MESH' and o.name.endswith('_LOD2'):
                    melt(o)
                if o.type == 'MESH' and o.name.split('_LOD')[0] in self.bend:
                    share(o, *self.bend[o.name.split('_LOD')[0]])
            for t in self.tops:
                livery.apply(t)
        return self.tops

    def build(self, reach=.22, blockers=(), limits=('--colour', 84)):
        tops = self.tree()
        meshes = [o for t in tops for o in hz.scene.descendants(t) if o.type == 'MESH']
        with hz.timer('occlusion'):
            coarse = {o: o.parent for o in meshes if o.name in self.fine}
            for o in coarse:                                        # they lie on their fine twins and would shade them
                o.parent = None
            for t in tops:
                occlude(t, reach, rays=36, floor=.1, blockers=list(blockers))
            for o, parent in coarse.items():
                o.parent = parent
                carry_light(bpy.data.objects[self.fine[o.name]], o)
        for o in meshes:
            fold_tints(o)
        names = {m.name for o in meshes for m in o.data.materials}
        for n in names:
            if n not in livery.PAINTED:
                mats.plain(n)
            else:
                livery.plain(n)
        raw, out = hz.paths.tmp('raw', self.model + '.glb'), OUT / (self.model + '.glb')
        hz.export.export_glb(raw, tops, tangents=False, copyright='KEEL', vertex_colors='ACTIVE', check_names=False)
        run = subprocess.run(['node', str(REPO / 'tools/pack-glb.mjs'), str(raw), str(out), *map(str, limits)], check=True, capture_output=True, text=True)
        print(run.stdout)
        hz.result(model=self.model, bytes=out.stat().st_size, triangles=self.count())
        return out

    def count(self):
        """Triangles per level for one unit: without the port parts, the discs and the shared root."""
        n = [0, 0, 0]
        self.tree()
        for name, k in ((o.name, sum(len(p.vertices) - 2 for p in o.data.polygons)) for o in hz.scene.descendants(self.tops[0]) if o.type == 'MESH'):
            base, _, level = name.partition('_LOD')
            if base.endswith('_P') or base.startswith('disc'):
                continue
            for i in range(3):
                if int(level or 0) == i or (not level and f'{base}_LOD{i}' not in self.fine):
                    n[i] += k
        return n

    def picture(self, name, eye, look, fov=30, size=(1400, 1000), samples=64, **kw):
        self.tree()
        out = SHOTS / self.model / (name + '.jpg')
        return shot(out, eye, look, fov, size, samples, **kw) if os.environ.get('DRIVES_GPU') else on_cpu(shot, out, eye, look, fov, size, min(samples, 24), **kw)

    def gallery(self, views, a, floor=-.8, hide=(), size=(900, 1000), zebra=()):
        """Pictures of all views (or of --only). Port propellers and blur discs stay out. zebra: views that also get a
        stripe test of the paint: even bands mean a fair surface."""
        self.tree()
        for o in bpy.data.objects:
            level = int(o.name[-1]) if '_LOD' in o.name else 0
            base = o.name.split('_LOD')[0]
            if level != a.lod and (level or base + f'_LOD{a.lod}' in self.fine) or base in {'disc', 'disc_2', *hide} or base.endswith('_P') or any(p.name.startswith('rig_') for p in _parents(o)):
                o.hide_render = True
        if floor is not None:
            ground(floor)
        for name, (eye, look, fov) in views.items():
            if a.only and name not in a.only.split(','):
                continue
            self.picture(name, eye, look, fov, samples=a.samples, size=size)
            if name in zebra and a.zebra:
                on_cpu(stripes, SHOTS / self.model / (name + '-zebra.jpg'), eye, look, fov, size)


@contextmanager
def _no_slot():
    yield 0


def on_cpu(render, *a, **kw):
    """Form checks do not queue for the graphics card (that takes minutes when all builders work): Cycles on the CPU."""
    sc, slot, setup = bpy.context.scene, hz.gpu_slot, hz.bake.cycles

    def cycles(*b, **k):
        setup(*b, **k)
        sc.cycles.device = 'CPU'
        sc.render.threads_mode, sc.render.threads = 'FIXED', 4                      # the PC is shared
    hz.gpu_slot, hz.bake.cycles = _no_slot, cycles
    try:
        return render(*a, **kw)
    finally:
        hz.gpu_slot, hz.bake.cycles = slot, setup


def _parents(o):
    while o.parent:
        o = o.parent
        yield o


def stripes(out, eye, look, fov, size):
    """The same view as a black mirror under a striped sky."""
    sc = bpy.context.scene
    m = bpy.data.materials.get('_mirror') or bpy.data.materials.new('_mirror')
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value, b.inputs['Metallic'].default_value, b.inputs['Roughness'].default_value = (.9, .9, .9, 1), 1., 0.
    shot(out, eye, look, fov, size, 1)                                                # sets camera and output up
    t = sc.world.node_tree
    t.nodes.clear()
    c, x, w, bg, o = (t.nodes.new('ShaderNode' + k) for k in ('TexCoord', 'SeparateXYZ', 'Math', 'Background', 'OutputWorld'))
    arc, k = t.nodes.new('ShaderNodeMath'), t.nodes.new('ShaderNodeMath')
    arc.operation, k.operation, k.inputs[1].default_value, w.operation = 'ARCSINE', 'MULTIPLY', 40., 'SINE'
    step = t.nodes.new('ShaderNodeMath')
    step.operation, step.inputs[1].default_value = 'GREATER_THAN', 0.
    for a, b in ((c.outputs['Generated'], x.inputs[0]), (x.outputs[2], arc.inputs[0]), (arc.outputs[0], k.inputs[0]), (k.outputs[0], w.inputs[0]), (w.outputs[0], step.inputs[0]), (step.outputs[0], bg.inputs[0]), (bg.outputs[0], o.inputs[0])):
        t.links.new(a, b)
    layer = bpy.context.view_layer
    layer.material_override = m
    sc.cycles.samples = 16
    sc.render.filepath = str(out)
    with hz.gpu_slot():
        bpy.ops.render.render(write_still=True)
    layer.material_override = None


def offset(real, physics):
    """Real propeller centre minus the outlet of the physics item, both in hull coordinates, in millimetre steps."""
    return [round(float(a - b), 3) for a, b in zip(real, physics)]


def aim(d):
    """Rotation whose +y runs along d, x kept as level as possible."""
    y = unit(d)
    z = np.cross((1, 0, 0), y) if abs(y[0]) < .9 else np.cross((0, 1, 0), y)
    z = unit(z)
    M = np.eye(4)
    M[:3, 0], M[:3, 1], M[:3, 2] = np.cross(y, z), y, z
    return M


def ground(y, color='#8a8d90', size=8., rough=.6):
    """A plain floor for the pictures."""
    mats.use('plastic_floor', color, rough)
    g = chunk('plastic_floor', [[-size, y, -size], [size, y, -size], [size, y, size], [-size, y, size]], [[0, 1, 0]] * 4, [[0, 0], [8, 0], [8, 8], [0, 8]], [[0, 1, 2], [0, 2, 3]])
    n = Node('floor')
    n.add(g)
    return scene([n])[0]


def args():
    """--shots only pictures, --no-pack no export, --samples n"""
    ap = hz.parser('build a drive')
    ap.add_argument('--shots', action='store_true')
    ap.add_argument('--no-shots', action='store_true')
    ap.add_argument('--only', default='')
    ap.add_argument('--samples', type=int, default=48)
    ap.add_argument('--zebra', action='store_true', help='stripe test of the paint as well')
    ap.add_argument('--lod', type=int, default=0, help='level of detail in the pictures')
    return ap.parse()


__all__ = ['Unit', 'aim', 'ground', 'offset', 'tint', 'args', 'LODS']

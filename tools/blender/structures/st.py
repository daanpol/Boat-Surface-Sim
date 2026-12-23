"""st - parts of the structures kit (design/structures.md). Geometry comes from the kernel of the helm library.

    from st import *
    mat('steel_blue', '#2f7fa6', .5)                  a material: surface word + free label
    p = part('pier_old', height=5.7)                   extras for the engine
    p.add(block(3.8, 5, 1.5, 'boardcon', .04))         any Geo: block bar rod lathe sheet sweep tube patch loft ...
    p.wire([(0, 2, 0), (0, 6, 0)], .012, '#222222')    a thin line the engine keeps from flickering
    p.lod(1, simpler)                                  hand made level (else the packer simplifies)
    export('keys', [p], max_kb=600)                    -> assets/structures/keys.bin
    shot('pier', p, view={'pos': .., 'look': .., 'fov': 40})

Axes of every script: x right, y up, front at -z, metres.
"""
import json
import math
import subprocess
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

import hz
from kf import view
from kf.helm.geo import *  # noqa: F401,F403
from kf.helm.geo import Chunk, Geo, chunk, unit
from kf.helm.node import TURN

REPO = Path(__file__).resolve().parents[3]
LODS = (.30, .06)

# Surface: default colour, roughness, metalness. The engine draws the structure (src/world/structures/surfaces.js).
SURFACES = {
    'plain': ('#e8eaeb', .25, 0), 'concrete': ('#b3afa4', .85, 0), 'boardcon': ('#a39c8c', .9, 0),
    'asphalt': ('#55565a', .92, 0), 'steel': ('#5f7682', .5, 0), 'rust': ('#6b3a22', .9, 0),
    'metal': ('#a9adb0', .45, 1), 'planks': ('#978d80', .88, 0), 'timber': ('#7a6753', .9, 0),
    'siding': ('#e9e6da', .7, 0), 'batten': ('#e2ddc9', .75, 0), 'stucco': ('#e6dcc6', .9, 0),
    'stone': ('#8d867a', .92, 0), 'ashlar': ('#b9b2a4', .85, 0), 'brick': ('#8c4f3c', .88, 0),
    'rock': ('#9a9488', .93, 0), 'shingle': ('#6f6d6a', .93, 0), 'tile': ('#b0623f', .82, 0),
    'seam': ('#c9ced1', .38, 1), 'gravel': ('#b8b4aa', .95, 0), 'fabric': ('#eef0f0', .85, 0),
    'skin': ('#c08a6b', .7, 0), 'glass': ('#16242c', .06, 0), 'light': ('#fff1d6', .3, 0),
    'grid': ('#b9bdbf', .5, 1), 'decal': ('#ffffff', .5, 0),
}
_known = {}


def mat(name, colour=None, rough=None, metal=None):
    """Define a material once and get its name back. The surface word must be known to the engine."""
    surface = name.split('_')[0]
    if surface not in SURFACES:
        hz.fail(f'material {name!r}: surface {surface!r} is not one of {sorted(SURFACES)}')
    c, r, m = _known.get(name, SURFACES[surface])
    _known[name] = (colour or c, r if rough is None else rough, m if metal is None else metal)
    return name


# ---- more builders --------------------------------------------------------------------------------

def block(w, h, d, material, chamfer=.015, seg=1, taper=1.0, bottom=True):
    """Box standing on y = 0, middle at x = z = 0: width along x, height y, depth z. UV in metres, V up on the sides.
    chamfer: width of the bevelled edges (0: sharp). taper: size of the top against the foot (or (x, z))."""
    tx, tz = (taper, taper) if np.isscalar(taper) else taper
    b = min(chamfer, .45 * min(w, h, d)) if chamfer else 0
    x, z = w / 2, d / 2
    g = Geo()
    t = np.radians(np.linspace(0, 90, seg + 1)) if b else np.zeros(1)
    # Rings from the foot to the top. Each ring is a rounded rectangle, inset near both ends.
    ring = [(b * (1 - math.sin(a)), b * (1 - math.cos(a)), a - math.pi / 2) for a in t] if b else [(0, 0, 0)]
    rings = [(inset, y, tilt) for inset, y, tilt in ring] + [(inset, h - y, -tilt) for inset, y, tilt in ring[::-1]]
    corners = []
    for sx, sz, a0 in ((1, -1, -90), (1, 1, 0), (-1, 1, 90), (-1, -1, 180)):
        for a in (np.linspace(a0, a0 + 90, seg + 1) if b else (a0, a0 + 90)):
            corners.append((sx, sz, math.cos(math.radians(a)), math.sin(math.radians(a))))
    P, N, uv = [], [], []
    around = None
    for inset, y, tilt in rings:
        k = y / h
        fx, fz = 1 + (tx - 1) * k, 1 + (tz - 1) * k
        q = np.array([[sx * (x * fx - b) + c * (b - inset), y, sz * (z * fz - b) + s * (b - inset)] for sx, sz, c, s in corners])
        n = np.array([[c * math.cos(tilt), math.sin(tilt), s * math.cos(tilt)] for _, _, c, s in corners])
        if around is None:
            flat_ = np.array([[sx * (x - b) + c * b, sz * (z - b) + s * b] for sx, sz, c, s in corners])
            around = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(np.concatenate([flat_, flat_[:1]]), axis=0), axis=1))])
        i = np.r_[0:len(q), 0]
        P.append(q[i]), N.append(n[i]), uv.append(np.stack([around, np.full(len(i), y)], 1))
    if not b:                                   # two sharp corners share a place but not a normal
        pass
    g.add(chunk(material, np.concatenate(P), np.concatenate(N), np.concatenate(uv), grid_faces(len(rings), len(P[0]))))
    for k, (i, up) in enumerate(((0, -1), (-1, 1))):
        if k == 0 and not bottom:
            continue
        q = P[i][:-1]
        c = q.mean(0)
        f = np.array([[len(q), j, (j + 1) % len(q)] for j in range(len(q))])
        V = np.concatenate([q, [c]])
        g.add(chunk(material, V, np.tile([0, up, 0], (len(V), 1)), V[:, [0, 2]] * [1, -1], f))
    return g


def bar(a, b, w, h, material, up=(0, 1, 0), chamfer=0., caps=True):
    """Rectangular beam from a to b, w across and h along `up`. V runs along the beam."""
    r = rect(w, h, chamfer, 1) if chamfer else outline([(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)])
    return sweep(r, [a, b], material, up=up, caps=caps)


def rod(a, b, r, material, seg=8, caps=True):
    """Round bar from a to b."""
    return tube([a, b], r, material, seg, caps='flat' if caps else None, up=(0, 1, 0) if abs(unit(np.subtract(b, a))[1]) < .99 else (1, 0, 0))


def shape_beam(a, b, points, material, up=(0, 1, 0), caps=True):
    """Rolled section (list of (right, up) points, counter-clockwise) from a to b."""
    return sweep(outline(points), [a, b], material, up=up, caps=caps)


def i_section(w, h, tf, tw):
    x, y, t = w / 2, h / 2, tw / 2
    return [(-x, -y), (x, -y), (x, -y + tf), (t, -y + tf), (t, y - tf), (x, y - tf), (x, y), (-x, y), (-x, y - tf), (-t, y - tf), (-t, -y + tf), (-x, -y + tf)]


def l_section(a, b, t):
    return [(0, 0), (a, 0), (a, t), (t, t), (t, b), (0, b)]


def quad(a, b, c, d, material, two=False):
    """One flat rectangle a b c d (counter-clockwise seen from outside). U along ab, V along bc, in metres."""
    P = np.array([a, b, c, d], float)
    n = unit(np.cross(P[1] - P[0], P[2] - P[0]))
    w, h = np.linalg.norm(P[1] - P[0]), np.linalg.norm(P[2] - P[1])
    uv = [(0, 0), (w, 0), (w, h), (0, h)]
    g = chunk(material, P, np.tile(n, (4, 1)), uv, [[0, 1, 2], [0, 2, 3]])
    if two:
        g.add(chunk(material, P, np.tile(-n, (4, 1)), uv, [[0, 1, 2], [0, 2, 3]]))
    return g


def row(geo, count, step, start=(0, 0, 0)):
    """Copies in a line: step is the vector from one to the next."""
    g = Geo()
    for i in range(count):
        g.add(geo, move(*(np.asarray(start, float) + np.asarray(step, float) * i)))
    return g


def tinted(geo, rgb):
    """Multiply the colour of a piece (rgb linear factors, may be above 0.. up to 1)."""
    for c in geo.chunks:
        c.C = np.ones((len(c.P), 4)) if c.C is None else c.C
        c.C[:, :3] *= rgb
    return geo


# ---- parts ----------------------------------------------------------------------------------------

class Part(Geo):
    """A named piece of the kit with its levels, thin lines and extras."""

    def __init__(self, name, **extras):
        super().__init__()
        self.name, self.extras, self.levels, self.wires, self.shares = name, extras, {}, [], LODS
        self.reach, self.floor = None, None

    def wire(self, points, radius, colour='#2b2f33'):
        self.wires.append([[round(float(v), 3) for p in points for v in p], round(float(radius), 4), colour])
        return self

    def lod(self, n, geo):
        self.levels[n] = geo
        return self


def part(name, **extras):
    return Part(name, **extras)


# ---- occlusion ------------------------------------------------------------------------------------

def occlude(geos, reach, rays=48, floor=None, least=.06, blockers=()):
    """Sky visibility per vertex into the alpha of the colours. floor: height of a ground plane that also shades."""
    P = [c.P for g in [*geos, *blockers] for c in g.chunks if not c.mat.startswith(('grid', 'glass'))]
    F, k = [], 0
    for c in (c for g in [*geos, *blockers] for c in g.chunks if not c.mat.startswith(('grid', 'glass'))):
        F += (c.F + k).tolist()
        k += len(c.P)
    V = np.concatenate(P) if P else np.zeros((0, 3))
    if floor is not None:
        s = 400
        F += [(k, k + 1, k + 2), (k, k + 2, k + 3)]
        V = np.concatenate([V, [(-s, floor, -s), (-s, floor, s), (s, floor, s), (s, floor, -s)]])
    tree = BVHTree.FromPolygons(V.tolist(), F)
    i = np.arange(rays) + .5
    r, a = np.sqrt(i / rays), i * math.pi * (3 - math.sqrt(5))
    dirs = np.stack([r * np.cos(a), r * np.sin(a), np.sqrt(1 - r * r)], 1)
    seen = {}

    def openness(p, n):
        key = (*np.round(p * 100), *np.round(n * 3))
        if key not in seen:
            s = (1., 0, 0) if abs(n[0]) < .8 else (0, 1., 0)
            a = unit(np.cross(n, s))
            D = dirs[:, :1] * a + dirs[:, 1:2] * np.cross(n, a) + dirs[:, 2:] * n
            start, hit = Vector(p + n * .004), 0.
            for d in D:
                q = tree.ray_cast(start, Vector(d), reach)
                if q[0] is not None:
                    hit += 1 - (q[3] / reach) ** 1.5
            seen[key] = max(least, 1 - hit / rays)
        return seen[key]
    for g in geos:
        for c in g.chunks:
            # A corner often sits inside a post or behind a trim board. What counts is the face next to it:
            # measure a little way into every triangle and take the mean.
            total, weight = np.zeros(len(c.P)), np.zeros(len(c.P))
            for f in c.F:
                P, mid = c.P[f], c.P[f].mean(0)
                w = np.linalg.norm(np.cross(P[1] - P[0], P[2] - P[0])) ** .5
                for i, q in zip(f, P):
                    step = mid - q
                    d = np.linalg.norm(step)
                    if d > 0:
                        total[i] += w * openness(q + step * min(.3, .5 / d), c.N[i])
                        weight[i] += w
            c.C = np.ones((len(c.P), 4)) if c.C is None else c.C.copy()
            c.C[:, 3] *= np.where(weight > 0, total / np.maximum(weight, 1e-9), 1)


# ---- Blender --------------------------------------------------------------------------------------

def _bump(nt, bsdf, height, distance):
    bump = nt.nodes.new('ShaderNodeBump')
    bump.inputs['Distance'].default_value = distance
    nt.links.new(height, bump.inputs['Height'])
    nt.links.new(bump.outputs['Normal'], bsdf.inputs['Normal'])


def surface_maps(surface):
    """Pictures of the engine's own synthesised surface (node tools/structures-surfaces.mjs), when they were dumped."""
    folder = hz.paths.TMP / 'surfaces'
    files = {k: folder / f'{surface}-{k}.png' for k in ('albedo', 'normal', 'rough')}
    size = folder / 'sizes.json'
    if not size.exists() or not all(f.exists() for f in files.values()):
        return None, None
    return files, json.loads(size.read_text())[surface]


def blender_material(name):
    """Preview material for Cycles. glTF only takes the plain factors from it."""
    known = bpy.data.materials.get(name)
    if known:
        return known
    surface = name.split('_')[0]
    colour, rough, metal = _known.get(name, SURFACES[surface])
    m = hz.materials.pbr(name, colour, metal, rough)
    m['structure'] = name
    m.use_backface_culling = False
    nt = m.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    tint = nt.nodes.new('ShaderNodeVertexColor')
    tint.layer_name = 'Color'
    base = nt.nodes.new('ShaderNodeRGB')
    base.outputs[0].default_value = (*hz.util.color(colour)[:3], 1)

    def times(a, b, factor=1.):
        x = nt.nodes.new('ShaderNodeMix')
        x.data_type, x.blend_type = 'RGBA', 'MULTIPLY'
        x.inputs['Factor'].default_value = factor
        nt.links.new(a, x.inputs['A'])
        nt.links.new(b, x.inputs['B'])
        return x.outputs['Result']
    colour_out = times(base.outputs[0], tint.outputs['Color'])
    maps, size = surface_maps(surface)
    if maps:
        uv, scale = nt.nodes.new('ShaderNodeUVMap'), nt.nodes.new('ShaderNodeMapping')
        uv.uv_map = 'UVMap'
        scale.inputs['Scale'].default_value = (1 / size, 1 / size, 1)
        nt.links.new(uv.outputs['UV'], scale.inputs['Vector'])

        def picture(kind, space):
            t = nt.nodes.new('ShaderNodeTexImage')
            t.image = bpy.data.images.load(str(maps[kind]), check_existing=True)
            t.image.colorspace_settings.name = space
            nt.links.new(scale.outputs['Vector'], t.inputs['Vector'])
            return t.outputs['Color']
        colour_out = times(colour_out, picture('albedo', 'sRGB'))
        nt.links.new(picture('rough', 'Non-Color'), bsdf.inputs['Roughness'])
        nm = nt.nodes.new('ShaderNodeNormalMap')
        nm.uv_map = 'UVMap'
        nt.links.new(picture('normal', 'Non-Color'), nm.inputs['Color'])
        nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
    nt.links.new(colour_out, bsdf.inputs['Base Color'])
    if surface == 'light':
        bsdf.inputs['Emission Color'].default_value = (*hz.util.color(colour)[:3], 1)
        bsdf.inputs['Emission Strength'].default_value = .4
    return m


def _plain_materials():
    """The exporter must see factors only: cut the preview wiring."""
    for m in bpy.data.materials:
        if 'structure' in m:
            colour, rough, metal = _known.get(m.name, SURFACES[m.name.split('_')[0]])
            hz.materials.pbr(m.name, colour, metal, rough)
            del m['structure']


def to_object(name, geo, **extras):
    """Blender object of a Geo: one slot per material, equal corners welded, exact normals."""
    by = {}
    for c in geo.chunks:
        by.setdefault(c.mat, []).append(c)
    P, N, uv, C, F, slot, k = [], [], [], [], [], [], 0
    for i, chunks in enumerate(by.values()):
        for c in chunks:
            P.append(c.P), N.append(c.N), uv.append(c.uv), F.append(c.F + k), slot.append(np.full(len(c.F), i))
            C.append(np.ones((len(c.P), 4)) if c.C is None else c.C)
            k += len(c.P)
    P, N, uv, C, F, slot = (np.concatenate(x) for x in (P, N, uv, C, F, slot))
    key = np.round(np.concatenate([P * 5e3, N * 200, uv * 2e3, C * 255], 1)).astype(np.int64)
    _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    P, N, uv, C, F = P[first], N[first], uv[first], C[first], inv.reshape(-1)[F]
    ok = (F[:, 0] != F[:, 1]) & (F[:, 1] != F[:, 2]) & (F[:, 0] != F[:, 2])
    F, slot = F[ok], slot[ok]
    me = bpy.data.meshes.new(name)
    me.vertices.add(len(P))
    me.vertices.foreach_set('co', (P @ TURN[:3, :3].T).astype(np.float32).ravel())
    me.loops.add(len(F) * 3)
    me.loops.foreach_set('vertex_index', F.astype(np.int32).ravel())
    me.polygons.add(len(F))
    me.polygons.foreach_set('loop_start', np.arange(0, len(F) * 3, 3, dtype=np.int32))
    for m in by:
        me.materials.append(blender_material(m))
    me.polygons.foreach_set('material_index', slot.astype(np.int32))
    me.uv_layers.new(name='UVMap').uv.foreach_set('vector', uv[F.ravel()].astype(np.float32).ravel())
    col = me.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT')
    col.data.foreach_set('color', C.astype(np.float32).ravel())
    me.color_attributes.active_color = col
    me.update(calc_edges=True)
    me.shade_smooth()
    me.normals_split_custom_set_from_vertices((N @ TURN[:3, :3].T).astype(np.float32))
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    for key, v in extras.items():
        ob[key] = v if isinstance(v, (int, float, str)) else json.dumps(v)
    return ob


def bake_part(p, rays=48):
    """Occlusion of every level. Reach follows the size of the part unless p.reach says otherwise."""
    lo, hi = p.bounds()
    reach = p.reach or float(np.clip(.35 * np.linalg.norm(hi - lo), .3, 6))
    for g in [p, *p.levels.values()]:
        occlude([g], reach, rays, p.floor)
    return p


def objects(p):
    """The Blender objects of a part: itself and its hand made levels."""
    extras = {**p.extras, **({'wires': p.wires} if p.wires else {})}
    top = to_object(p.name, p, **extras)
    out = [top]
    missing = [s for i, s in enumerate(p.shares or (), 1) if i not in p.levels]
    if missing and p.levels:
        hz.fail(f'{p.name}: make both levels by hand or none')
    if missing:
        top['lods'] = list(p.shares)
    for n, g in sorted(p.levels.items()):
        out.append(to_object(f'{p.name}_LOD{n}', g))
    return out


def export(package, parts, max_kb=None, rays=48, bake=True):
    """Occlusion, raw GLB, packing into assets/structures/<package>.bin. Returns the packer's result."""
    hz.scene.reset()
    obs = []
    for p in parts:
        if bake:
            with hz.timer(f'occlusion of {p.name}'):
                bake_part(p, rays)
        obs += objects(p)
    _plain_materials()
    out = REPO / 'assets/structures' / f'{package}.bin'
    raw = hz.paths.tmp('structures', f'{package}-raw.glb')
    hz.export.export_glb(raw, obs, tangents=False, copyright='KEEL', vertex_colors='ACTIVE')
    args = ['node', str(REPO / 'tools/pack-structures.mjs'), str(raw), str(out)]
    run = subprocess.run(args + (['--max-kb', str(max_kb)] if max_kb else []), capture_output=True, text=True, encoding='utf8', cwd=REPO)
    print(run.stdout, flush=True)
    if run.returncode:
        hz.fail(f'pack-structures.mjs: {run.stderr.strip() or run.returncode}')
    return json.loads(next(l for l in run.stdout.splitlines() if l.startswith('PACK_RESULT '))[12:])


# ---- pictures -------------------------------------------------------------------------------------

def _ground(height, colour='#a79a82'):
    m = hz.materials.pbr('st_ground', colour, 0, .95)
    s = 600
    plane = hz.mesh.from_pydata('st_ground', [(-s, -s, height), (s, -s, height), (s, s, height), (-s, s, height)], [(0, 1, 2, 3)], materials=[m])
    plane[view.TAG] = True


def scenery(on='water', sun=(215, 48), sea='#0a2f3a', strength=1.0):
    """Sun and sky as in kf.view, standing on water, on ground or on nothing (None). y = 0 is the surface."""
    view.outdoors(water=0 if on == 'water' else None, sun=sun, sea=sea, strength=strength)
    if on == 'ground':
        _ground(0)


def place(items):
    """Put parts into the scene for a picture. items: Part or (Part, matrix). Returns the objects."""
    out = []
    for i, it in enumerate(items):
        p, M = it if isinstance(it, tuple) else (it, np.eye(4))
        ob = to_object(f'{p.name}_{i}', p)
        ob.matrix_world = Matrix(TURN @ np.asarray(M, float) @ np.linalg.inv(TURN))
        for pts, r, colour in getattr(p, 'wires', []):
            w = to_object(f'{p.name}_{i}_w', tube(np.reshape(pts, (-1, 3)), max(r, .008), mat('plain_wire' + colour.strip('#'), colour, .6), 5))
            w.matrix_world = ob.matrix_world
            out.append(w)
        out.append(ob)
    bpy.context.view_layer.update()
    return out


def shot(name, items, view_=None, size=(1600, 900), on='water', sun=(215, 48), samples=64, bake=False, fresh=True, **kw):
    """A Cycles picture of parts at real places. name: file in shots/structures/. view_: kf.view name or
    {'pos','look','fov'} in script axes."""
    if fresh:
        hz.scene.reset()
    items = [items] if isinstance(items, Part) else list(items)
    if bake:
        for it in items:
            bake_part(it[0] if isinstance(it, tuple) else it, 24)
    obs = place(items)
    out = Path(name) if Path(name).is_absolute() else Path('C:/Claude Scratch/BoatSim/shots/structures') / f'{name}.png'
    return view.shot(out, obs, view_ or 'bow_quarter', size, samples=samples, light=scenery, on=on, sun=sun, **kw)

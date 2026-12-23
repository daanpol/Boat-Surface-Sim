"""Axes, materials, detail levels and the plain mesh container that every KEEL builder shares.

Axes. Everything in station.json, the dossiers and the simulator is hull-local: x starboard, y up from the keel
datum, z aft. Blender is x starboard, y to the bow, z up. All kf functions take and return HULL-LOCAL metres unless
they say otherwise. The step to Blender happens in one place, when an object is made:

    hull(x, y, z) -> Vector(x, -z, y)      hull-local point to Blender
    to_hull(v)    -> (x, y, z)             and back
    to_blender(P), from_blender(P)         the same for numpy arrays (n, 3)

Materials. `material(name, ...)` is the only registry. Names follow design/materials.md: <surface>[_<variant>].

Mesh. `Mesh` is a numpy container with one normal and UV set per vertex. Hard edges are doubled vertices. Surfaces
of kf.skin fill it with exact normals, `Mesh.object()` turns it into a Blender object without losing them.
"""
import math

import bpy
import numpy as np
from mathutils import Vector

import hz

SURFACES = {  # default colour, roughness, metalness
    'paint': ('#c4cad1', .22, 0), 'gelcoat': ('#e9ebec', .16, 0), 'carbon': ('#15181c', .22, 0),
    'teak': ('#a9794a', .62, 0), 'mahogany': ('#5b2412', .14, 0), 'leather': ('#3a3d47', .55, 0),
    'rubber': ('#17191c', .78, 0), 'chrome': ('#dcdfe2', .07, 1), 'alloy': ('#b9bdc1', .3, 1),
    'glass': ('#20303c', .04, 0), 'nonskid': ('#c9ccce', .85, 0), 'fabric': ('#23262b', .9, 0),
    'plastic': ('#1b1d20', .45, 0), 'screen': ('#05070a', .12, 0), 'light': ('#ffffff', .25, 0),
    'skin': ('#c08a6b', .5, 0), 'suit': ('#20242b', .8, 0), 'proxy': ('#b9c0c8', .5, 0),
}


def hull(x, y, z):
    """Hull-local metres to a Blender vector."""
    return Vector((x, -z, y))


def to_hull(v):
    """Blender vector to hull-local (x, y, z)."""
    return (v[0], v[2], -v[1])


def to_blender(points):
    p = np.asarray(points, float)
    return np.stack([p[..., 0], -p[..., 2], p[..., 1]], -1)


def from_blender(points):
    p = np.asarray(points, float)
    return np.stack([p[..., 0], p[..., 2], -p[..., 1]], -1)


def material(name, color=None, roughness=None, metallic=None, **extra):
    """The material `name`, made on first use. The surface part of the name must be known to the engine.
    Later calls return the same material, so shared parts may leave the colour out."""
    known = bpy.data.materials.get(name)
    if known is not None:
        return known
    surface = name.split('_')[0]
    if surface not in SURFACES:
        hz.fail(f'material {name!r}: surface {surface!r} is not one of {sorted(SURFACES)}')
    c, r, m = SURFACES[surface]
    if surface == 'glass':
        extra = {'alpha': .3, 'alpha_mode': 'BLEND', **extra}
    return hz.materials.pbr(name, color or c, m if metallic is None else metallic,
                            r if roughness is None else roughness, **extra)


class quality:
    """Segment counts for round parts, so all kits facet at the same distance.

        q = quality('near'); q.circle(.045) -> 40; q.bevel(.002) -> 2
    """
    ERROR = {'near': .00012, 'far': .0012}

    def __init__(self, detail='near'):
        if detail not in self.ERROR:
            hz.fail(f'detail is near or far, not {detail!r}')
        self.detail = detail
        self.error = self.ERROR[detail]

    def circle(self, radius, low=6, high=96):
        """Steps around a full circle so the chord stays within the error."""
        if radius <= self.error:
            return low
        n = math.pi / math.acos(1 - self.error / radius)
        return int(min(high, max(low, 4 * math.ceil(n / 4))))

    def bevel(self, width):
        """Segments of a rounded edge of this width."""
        return 1 if self.detail == 'far' else min(4, max(1, self.circle(width) // 4))


class Mesh:
    """Triangles and quads with one normal, two UV sets and a colour per vertex. Hull-local metres."""
    EXTRA = {'uv0': 2, 'uv1': 2, 'color': 4}

    def __init__(self, P, N, faces, slots=None, materials=('paint',), **extra):
        self.P = np.asarray(P, float).reshape(-1, 3)
        self.N = np.asarray(N, float).reshape(-1, 3)
        # Corners used twice crash Blender. A quad with one doubled corner is a triangle, less is nothing.
        faces = [tuple(dict.fromkeys(int(i) for i in f)) for f in faces]
        slots = list(slots) if slots is not None else [0] * len(faces)
        self.faces = [f for f in faces if len(f) > 2]
        self.slots = [s for f, s in zip(faces, slots, strict=True) if len(f) > 2]
        self.materials = list(materials)
        for key, width in self.EXTRA.items():
            value = extra.pop(key, None)
            setattr(self, key, None if value is None else np.asarray(value, float).reshape(-1, width))
        if extra:
            hz.fail(f'Mesh: unknown channels {sorted(extra)}')
        if len(self.N) != len(self.P):
            hz.fail(f'Mesh: {len(self.P)} points but {len(self.N)} normals')

    @property
    def triangles(self):
        return sum(len(f) - 2 for f in self.faces)

    def channels(self):
        return {k: getattr(self, k) for k in self.EXTRA if getattr(self, k) is not None}

    def moved(self, P=None, N=None, faces=None):
        """A copy with other points, normals or faces."""
        return Mesh(self.P if P is None else P, self.N if N is None else N, self.faces if faces is None else faces,
                    self.slots, self.materials, **self.channels())

    def flipped(self):
        return self.moved(N=-self.N, faces=[f[::-1] for f in self.faces])

    def mirrored(self):
        """The other side of the boat (x to -x), with outward faces again."""
        s = np.array([-1., 1, 1])
        return self.moved(P=self.P * s, N=self.N * s, faces=[f[::-1] for f in self.faces])

    def painted(self, *materials):
        out = self.moved()
        out.materials = list(materials)
        return out

    def pick(self, where):
        """The part whose face centres pass where(points) -> mask, with its own vertices."""
        keep = where(np.array([self.P[list(f)].mean(0) for f in self.faces]))
        return Mesh(self.P, self.N, [f for f, k in zip(self.faces, keep) if k], [s for s, k in zip(self.slots, keep) if k],
                    self.materials, **self.channels()).compact()

    def oriented(self):
        """Turn faces whose winding disagrees with their vertex normals."""
        out = []
        for f in self.faces:
            a, b, c = self.P[f[0]], self.P[f[1]], self.P[f[2]]
            d = self.P[f[3]] if len(f) > 3 else c
            n = np.cross(c - a, d - b) if len(f) > 3 else np.cross(b - a, c - a)
            out.append(f if n @ self.N[list(f)].sum(0) >= 0 else f[::-1])
        return self.moved(faces=out)

    def compact(self):
        """Without vertices that no face uses."""
        used = np.unique(np.fromiter((i for f in self.faces for i in f), int))
        if len(used) == len(self.P):
            return self
        index = np.zeros(len(self.P), int)
        index[used] = np.arange(len(used))
        return Mesh(self.P[used], self.N[used], [tuple(index[list(f)]) for f in self.faces], self.slots, self.materials,
                    **{k: v[used] for k, v in self.channels().items()})

    @staticmethod
    def join(meshes):
        """One mesh from many. Channels that only some of them have are filled with zeros (colour with ones)."""
        meshes = [m for m in meshes if m is not None and len(m.faces)]
        if not meshes:
            hz.fail('Mesh.join: nothing to join')
        names, faces, slots, at = [], [], [], 0
        for m in meshes:
            index = []
            for name in m.materials:
                if name not in names:
                    names.append(name)
                index.append(names.index(name))
            faces += [tuple(i + at for i in f) for f in m.faces]
            slots += [index[s] for s in m.slots]
            at += len(m.P)
        extra = {}
        for key, width in Mesh.EXTRA.items():
            if any(getattr(m, key) is not None for m in meshes):
                fill = 1. if key == 'color' else 0.
                extra[key] = np.concatenate([getattr(m, key) if getattr(m, key) is not None
                                             else np.full((len(m.P), width), fill) for m in meshes])
        return Mesh(np.concatenate([m.P for m in meshes]), np.concatenate([m.N for m in meshes]), faces, slots, names, **extra)

    def object(self, name, origin=(0, 0, 0), parent=None, collection=None, **props):
        """A Blender object with exactly these normals. `origin` (hull-local) becomes the pivot."""
        self = self.compact()
        me = bpy.data.meshes.new(name)
        me.from_pydata(to_blender(self.P - np.asarray(origin, float)).tolist(), [], self.faces)
        corners = np.fromiter((i for f in self.faces for i in f), int)
        me.shade_smooth()
        me.normals_split_custom_set(to_blender(self.N)[corners].tolist())
        for key, layer in (('uv0', 'UVMap'), ('uv1', 'UV1')):
            value = getattr(self, key)
            if value is not None:
                me.uv_layers.new(name=layer).data.foreach_set('uv', value[corners].ravel())
        if self.color is not None:
            me.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT').data.foreach_set('color', self.color.ravel())
        for m in self.materials:
            me.materials.append(m if isinstance(m, bpy.types.Material) else material(m))
        me.polygons.foreach_set('material_index', np.asarray(self.slots, np.int32))
        me.update()
        obj = hz.scene.new_object(name, me, collection=collection, parent=parent, location=hull(*origin))
        return hz.scene.props(obj, **props)

    @staticmethod
    def of(obj):
        """The evaluated mesh of a Blender object in world space, one vertex per distinct corner."""
        dg = bpy.context.evaluated_depsgraph_get()
        ev = obj.evaluated_get(dg)
        me = ev.to_mesh()
        n = len(me.loops)
        index, normal = np.empty(n, np.int32), np.empty(n * 3, np.float32)
        me.loops.foreach_get('vertex_index', index)
        me.corner_normals.foreach_get('vector', normal)
        co = np.empty(len(me.vertices) * 3, np.float32)
        me.vertices.foreach_get('co', co)
        world = np.array(obj.matrix_world)
        P = (co.reshape(-1, 3) @ world[:3, :3].T + world[:3, 3])[index]
        N = normal.reshape(-1, 3) @ np.linalg.inv(world[:3, :3])
        N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-12)
        extra = {}
        for key, layer in (('uv0', 'UVMap'), ('uv1', 'UV1')):
            if layer in me.uv_layers:
                uv = np.empty(n * 2, np.float32)
                me.uv_layers[layer].data.foreach_get('uv', uv)
                extra[key] = uv.reshape(-1, 2)
        colour = me.color_attributes.get('Color')
        if colour is not None:
            c = np.empty(len(colour.data) * 4, np.float32)
            colour.data.foreach_get('color', c)
            extra['color'] = c.reshape(-1, 4)[index if colour.domain == 'POINT' else slice(None)]
        faces = [tuple(range(p.loop_start, p.loop_start + p.loop_total)) for p in me.polygons]
        slots = [p.material_index for p in me.polygons]
        materials = [m.name if m else 'paint' for m in me.materials] or ['paint']     # names outlive the material
        ev.to_mesh_clear()
        return Mesh(from_blender(P), from_blender(N), faces, slots, materials, **extra)


def tris(mesh):
    """(m, 3) vertex indices, quads and polygons split into fans."""
    return np.array([(f[0], f[i], f[i + 1]) for f in mesh.faces for i in range(1, len(f) - 1)], int)


def unit(v):
    v = np.asarray(v, float)
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)

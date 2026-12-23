"""Hardware on a surface: cleats, latches, hinges, lamps of kf.soft.hardware, joined into one mesh.

    from kf.soft import hardware as W
    f = Fittings(S.deck_surface, unit_uz)            unit_uz(x, z) -> (u, z) turns a plan position into the surface's own
    f.put(W.cleat_flush.shell(length=.215, detail='mid'), x, z, forward=(0, 0, -1))
    f.at(W.nav_side.shell('red'), point, normal, forward=(0, 0, -1))         any point and normal, hull-local
    mesh = f.mesh()                                                           a kf Mesh, starboard half: use skin.both()

Kit parts look along +Z with +Y as their forward side. `forward` is the hull-local direction their +Y should take.
"""
import numpy as np

import bpy

from . import fair
from .core import Mesh, to_blender
from .soft.base import frame
from .soft.shell import Shell


class Fittings:
    def __init__(self, S=None, to_uz=None, flip=False):
        self.S, self.to_uz, self.flip = S, to_uz, flip
        self.shell = Shell()

    def spot(self, x, z, lift=0.):
        """Point and normal of the surface at a plan position."""
        u, w = np.asarray(self.to_uz(x, z), float).ravel()[:2]
        n = fair.normal(self.S, np.array([u]), np.array([w]), flip=self.flip)[0]
        return self.S(np.array([u]), np.array([w]))[0] + n * lift, n

    def put(self, part, x, z, forward=(0, 0, -1), lift=0.):
        return self.at(part, *self.spot(x, z, lift), forward)

    def at(self, part, point, normal, forward=(0, 0, -1)):
        self.shell.join(part, frame(to_blender(np.asarray(point, float)), to_blender(np.asarray(normal, float)), to_blender(np.asarray(forward, float))))
        return self

    def mesh(self):
        ob = self.shell.object('_kf_fittings')
        m = Mesh.of(ob)
        me = ob.data
        bpy.data.objects.remove(ob, do_unlink=True)
        bpy.data.meshes.remove(me)
        return m.oriented()         # some kit parts are wound the wrong way, the engine would not draw them

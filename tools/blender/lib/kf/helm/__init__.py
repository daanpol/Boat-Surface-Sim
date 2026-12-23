"""Real marine helm hardware for the KEEL fleet. See README.md for the catalogue.

    from kf import helm as H
    near = H.Node('near')
    H.gauge(near, 'livorsi', 'rpm', .098, H.at((.51, 1.38, 1.85), tilt=10), side='P')
    H.build([near, far], 'assets/fleet/offshore-helm.glb')
"""
from .geo import *            # noqa: F401,F403
from .geo import Chunk, Geo, Surf  # noqa: F401
from . import draw, mats  # noqa: F401
from .draw import Canvas, label  # noqa: F401
from .node import Node, build, from_object, occlude, scene  # noqa: F401
from .shot import camera, shot, sky  # noqa: F401
from .gauges import compass, gauge, hole, lens  # noqa: F401
from .share import share  # noqa: F401
from .switches import *      # noqa: F401,F403
from .fittings import *      # noqa: F401,F403
from . import controls, displays, wheels  # noqa: F401

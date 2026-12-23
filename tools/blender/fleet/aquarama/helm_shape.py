"""Shape of the Riva cockpit: measured lines as functions. Simulator axes, metres (x starboard, y up, z aft).

measured.json holds the points of the dossier (design/boats/aquarama.md), solved from photos of hull 616 and the Riva
drawing. Points marked "photos" below were triangulated from two or three calibrated photos (photos.py, about 1 cm).
Dash coordinates: a = metres to starboard from the steering axis along the face, b = metres up the leaning face.
"""
import json
import math
from pathlib import Path

import numpy as np

from kf import helm as H
from kf.soft.shell import Curve, unit

M = json.loads((Path(__file__).parent / 'measured.json').read_text(encoding='utf8'))
POINT = {k: np.array(v, float) for k, v in M['points'].items()}

# ---- colours: key -> (material, colour, roughness, metalness) ----------------------------------------------
FINISH = {
    'cream': ('leather_vinyl_cream', '#e6e0ce', .45, 0.), 'turq': ('leather_vinyl_turquoise', '#4db2bc', .42, 0.),
    'cloth': ('fabric_weave_cream', '#d9d4c6', .62, 0.), 'piping': ('leather_vinyl_piping', '#3f9ea9', .42, 0.),
    'face': ('mahogany_face', '#96562c', .2, 0.), 'nose': ('mahogany_nosing', '#a85a26', .2, 0.), 'shelf': ('mahogany_shelf', '#a8743f', .2, 0.),
    'wall': ('mahogany_wall', '#7a2a0c', .2, 0.), 'dark': ('mahogany_dark', '#4a1b0b', .22, 0.), 'cane_frame': ('mahogany_frame', '#7d3517', .2, 0.),
    'ivory': ('plastic_gloss_ivory', '#f0ecdf', .12, 0.), 'turq_gloss': ('plastic_gloss_turquoise', '#4fb3cc', .1, 0.), 'knob_black': ('plastic_gloss_black', '#101113', .12, 0.),
    'skirt': ('rubber_cream', '#e4dcc8', .55, 0.), 'boot': ('rubber_boot', '#141415', .62, 0.), 'cone': ('plastic_satin_cone', '#0b0c0d', .42, 0.),
    'brass': ('alloy_brass', '#c9a24e', .2, 1.), 'float': ('plastic_satin_float', '#1746a8', .4, 0.), 'needle_ivory': ('plastic_satin_needle', '#e8e2cc', .4, 0.),
    'acrylic': ('glass_frost', '#dfe6e8', .22, 0.), 'void': ('rubber_void', '#0a0605', .9, 0.),
}


def register():
    """Give both kits the finishes of this boat."""
    from kf.soft import base
    base.FINISHES.update(FINISH)
    for name, color, rough, metal in base.FINISHES.values():
        if name not in H.mats.FINISH:
            H.mats.use(name, color, rough, metal)
    for name, color, rough, metal in FINISH.values():
        H.mats.use(name, color, rough, metal, *((.35,) if name == 'glass_frost' else ()))


# ---- dash ---------------------------------------------------------------------------------------------------
FOOT = np.array(M['dash_panel']['steering_axis_foot'])
LEAN = math.radians(17.4)
_a = np.linspace(-.62, 1.80, 1211)
_heading = np.interp(_a, [-.345, -.285, 1.14, 1.46], np.radians([-55, -.9, -.9, 35]))      # the ends sweep aft
_x = np.r_[0, np.cumsum((np.cos(_heading)[1:] + np.cos(_heading)[:-1]) / 2 * np.diff(_a))]
_z = np.r_[0, np.cumsum((np.sin(_heading)[1:] + np.sin(_heading)[:-1]) / 2 * np.diff(_a))]
_x += FOOT[0] - np.interp(0, _a, _x)
_z += FOOT[2] - np.interp(0, _a, _z)


def plan(a):
    """x, z of the face at the height of the steering axis, and the level normal that points aft."""
    h = np.interp(a, _a, _heading)
    return np.interp(a, _a, _x), np.interp(a, _a, _z), np.stack([-np.sin(h), 0 * h, np.cos(h)], -1)


def face(a, b):
    """Point on the leaning dash face."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    x, z, n = plan(a)
    return np.stack([x, FOOT[1] + b * math.cos(LEAN), z], -1) - n * (b * math.sin(LEAN))[..., None]


DASH = H.Surf(face)


def across(x):
    """a of a place on the dash by its x."""
    return np.interp(x, _x, _a)


def level(y):
    return (np.asarray(y, float) - FOOT[1]) / math.cos(LEAN)


# Lower edge of the face from port to starboard: arch at the pad, belly round the wheel, S-curve, shallow band.
LOWER = Curve([(-.475, level(1.350)), (-.415, level(1.372)), (-.355, level(1.386)), (-.318, level(1.378)), (-.288, level(1.350)), (-.262, level(1.318)),
               (-.225, level(1.298)), (-.17, level(1.2925)), (-.09, level(1.292)), (.0, level(1.292)), (.12, level(1.294)), (.185, level(1.300)), (.226, level(1.320)),
               (.279, level(1.372)), (.34, level(1.422)), (.402, level(1.453)), (.495, level(1.466)), (.651, level(1.468)), (.87, level(1.463)), (1.042, level(1.450)),
               (1.20, level(1.429)), (1.357, level(1.404)), (1.474, level(1.382)), (1.60, level(1.356)), (1.70, level(1.336))])
_top = np.array([(POINT_[0], POINT_[1]) for POINT_ in M['curves']['dash_top_edge']])
_ta = across(_top[:, 0])


def brow(a):
    """Height of the top of the wood nosing, without its step."""
    a = np.asarray(a, float)
    rows = [(x, y) for x, y in zip(_ta, _top[:, 1]) if not -.05 < x - .25 < .03]
    left, right = [r for r in rows if r[0] < .25], [r for r in rows if r[0] >= .25]
    lo = np.interp(a, *zip(*(left + [(.30, 1.632), (.6, 1.64)])))
    hi = np.interp(a, *zip(*([(0, 1.600), (.262, 1.617)] + right + [(1.75, 1.468)])))
    return lo, hi


def step(a, at=.262, soft=.020):
    """0 over the instruments, 1 to starboard of the step in the nosing."""
    return .5 + .5 * np.tanh((np.asarray(a, float) - at) / soft)


# ---- windscreen ---------------------------------------------------------------------------------------------
def both(rows):
    """Starboard half (from the centre line outwards) -> port to starboard."""
    r = np.asarray(rows, float)
    return np.concatenate([r[:0:-1] * (-1, 1, 1), r])


GLASS_FOOT = both([(0, 1.655, -1.910), (.24, 1.650, -1.888), (.46, 1.634, -1.830), (.65, 1.608, -1.748), (.80, 1.578, -1.660), (.92, 1.553, -1.595), (1.030, 1.523, -1.541)])
_ft = M['curves']['windscreen_frame_top']
FRAME_TOP = both([(0, 2.040, -1.555), (.116, 2.0375, -1.552), (.287, 2.029, -1.536), (.480, 2.013, -1.502), (.649, 1.982, -1.456), (.745, 1.958, -1.425),
                  (.841, 1.922, -1.390), (.937, 1.884, -1.350), (.996, 1.853, -1.325)])
# Frame from the side post to its aft end, starboard: straight in profile (photo 13), bowed out in plan (10 and 11).
TAIL_LINE = np.array([(1.042, 1.800, -1.24), (1.060, 1.752, -1.15), (1.072, 1.700, -1.05), (1.080, 1.606, -.87), (1.084, 1.507, -.68), (1.086, 1.404, -.480)])
TAIL = TAIL_LINE[-1]
POST_FOOT = np.array([1.030, 1.523, -1.541])
CORNER = np.array([1.018, 1.812, -1.312])


# ---- coaming ------------------------------------------------------------------------------------------------
# Top edge of the turquoise pads, starboard half from the dash round to the middle of the rear bench ("photos").
PAD_TOP = Curve([(1.043, 1.478, -1.254), (1.047, 1.452, -1.05), (1.048, 1.424, -.80), (1.043, 1.393, -.50), (1.026, 1.362, -.18), (.992, 1.340, .08), (.936, 1.330, .28),
                 (.840, 1.336, .455), (.700, 1.360, .580), (.50, 1.388, .640), (.25, 1.402, .662), (0, 1.406, .668)])
PAD_HEIGHT = .138


def pad_top(side):
    """Points from the dash to the middle of the stern of the cockpit."""
    p = PAD_TOP.points(step=.06)
    return p * (side, 1, 1)


FLOOR = .62
WALL_TOP, WALL_FOOT = 1.044, .978            # half width of the side walls under the pad and at the floor


def wall_x(y, z):
    """Half width of the mahogany side walls."""
    y, z = np.asarray(y, float), np.asarray(z, float)
    w = WALL_FOOT + (WALL_TOP - WALL_FOOT) * (y - FLOOR) / (1.34 - FLOOR)
    return w + np.interp(z, [-1.5, -1.26, -.8, -.4, .1, .35, .6], [.0, .0, .004, -.004, -.036, -.075, -.17])


# ---- instruments: a, b in mm from the steering axis (dossier C3) ----------------------------------------------
GAUGES = {('rpm', 'P'): (-104, 63, .121), ('rpm', 'S'): (110, 69, .121), ('temp', 'P'): (-244, 51, .092), ('temp', 'S'): (246, 58, .092),
          ('amps', 'P'): (-188, -63, .092), ('amps', 'S'): (199, -57, .092), ('hours', 'P'): (498, 116, .092), ('hours', 'S'): (618, 122, .092)}

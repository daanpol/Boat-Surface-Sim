"""Names of the finishes of the Cigarette 42X and the few mesh helpers that skin and stern share."""
import numpy as np

import kf
from kf import skin
from kf.core import unit

import art

SKIN, PADDED, PLATE = 'paint_pearl_livery', 'leather_vinyl_livery', 'alloy_brushed_livery'      # these three share the livery
WHITE, SILVER, BOTTOM, BLACK, SEAL = 'paint_pearl_white', 'paint_metallic_silver', 'gelcoat_white', 'gelcoat_black', 'rubber_seal'
VINYL, PIPING, STEEL, BILLET = 'leather_vinyl_pad', 'leather_vinyl_red', 'alloy_polished', 'alloy_brushed'


def materials():
    for name, colour, rough, metal in (
            (SKIN, art.WHITE, .2, .1), (PADDED, art.PAD, .55, 0), (PLATE, art.BILLET, .34, 1), (WHITE, art.WHITE, .2, .1),
            (SILVER, art.SILVER, .27, .55), (BOTTOM, '#d3d6d8', .24, 0), (BLACK, '#0a0b0d', .12, 0), (SEAL, '#0b0c0d', .8, 0),
            (VINYL, art.PAD, .55, 0), (PIPING, '#a8121b', .45, 0), (STEEL, '#cfd0d0', .14, 1), (BILLET, art.BILLET, .34, 1)):
        kf.material(name, colour, rough, metal)


def full(half):
    """Closed plan outline over both sides from its starboard half. Ends on the centreline are not doubled."""
    h = np.asarray(half, float)
    keep = np.abs(h[:, 0]) > 1e-9
    return np.vstack([h, (h[keep] * [-1, 1])[::-1]])


def half_of(mesh):
    """The starboard half of a mesh that has an edge along the centreline."""
    return mesh.pick(lambda P: P[:, 0] > 0)


def wall(top, low, inward, material, closed=False):
    """Upright faces between two lines of points, looking to `inward` (one point, or one direction per point)."""
    top, low = np.asarray(top, float), np.asarray(low, float)
    t = unit(np.roll(top, -1, 0) - np.roll(top, 1, 0) if closed else np.gradient(top, axis=0))
    n = unit(np.cross(t, top - low))
    look = np.asarray(inward, float)
    look = look - top if look.ndim == 1 else look
    n = np.where(((n * look).sum(1) < 0)[:, None], -n, n)
    return skin.strip([top, low], [n, n], closed, material)

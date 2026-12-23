"""What lies under the trees, roofs and shadows of an aerial photo, as albedo.

The engine draws trees and houses itself and adds sun and shade, so the ground picture must not hold them.
"""
import numpy as np
from . import raster as R


def match(photo, truth, land):
    """Gain and offset per band that bring a photo (linear) to measured reflectance. Both on the same coarse grid."""
    fit = []
    for k in range(3):
        a, b = photo[land][:, k], truth[land][:, k]
        keep = np.ones(len(a), bool)
        for _ in range(6):
            gain, offset = np.polyfit(a[keep], b[keep], 1)
            rest = b - gain * a - offset
            keep = np.abs(rest) < 2 * rest[keep].std()
        fit.append((gain, offset))
    return np.array(fit)


def fill(colour, good, sigmas=(2.5, 7, 20, 60)):
    """Replace the cells that are not good by the mean of good ones around them, near ones first."""
    out, open_ = np.where(good[..., None], colour, 0), ~good
    for s in sigmas:
        if not open_.any():
            break
        mean, near = R.blur_masked(colour, good, s)
        take = open_ & (near > .06)
        out[take] = mean[take]
        open_ &= ~take
    out[open_] = colour[good].mean(0) if good.any() else .08
    return out


def grain(colour, amount, seed, sigma=(.7, 3.)):
    """Unevenness for areas that were filled in and would look airbrushed."""
    rng = np.random.default_rng(seed)
    n = sum(w / R.blur(q := rng.standard_normal(colour.shape[:2]), s).std() * R.blur(q, s) for s, w in zip(sigma, (.6, .8)))
    return colour * np.exp(amount[..., None] * n[..., None])

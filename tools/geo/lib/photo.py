"""From aerial photos to albedo: colour calibration, shadows, brightness of the sea bed.

All colours are linear. A photo that was stretched for the eye is brought to surface reflectance with a calibrated satellite
scene (Sentinel-2 level 2A) of the same ground.
"""
import numpy as np
from . import raster as R


def fit_colour(photo, truth, weight, rounds=6):
    """Affine colour transform (3 x 4) from linear photo colours to reflectance, robust against change on the ground.
    Returns the matrix and the median relative error."""
    keep = (weight > 0) & np.isfinite(photo).all(-1) & np.isfinite(truth).all(-1)
    a = np.concatenate([photo[keep], np.ones((keep.sum(), 1), np.float32)], 1).astype(np.float64)
    b, w = truth[keep].astype(np.float64), weight[keep].astype(np.float64)
    # Relative error counts, otherwise the few white roofs decide everything.
    scale = 1 / (.02 + b.mean(1))
    trust = np.ones(len(w))
    for _ in range(rounds):
        k = np.sqrt(w * trust) * scale
        m, *_ = np.linalg.lstsq(a * k[:, None], b * k[:, None], rcond=None)
        miss = np.abs(a @ m - b).mean(1) * scale
        trust = 1 / (1 + (miss / (1.5 * np.median(miss) + 1e-6)) ** 2)
    return m.T.astype(np.float32), float(np.median(miss))


def apply_colour(m, photo):
    return np.maximum(photo @ m[:, :3].T + m[:, 3], 0)


def lift_shadows(colour, shade, reach):
    """Bring shaded ground to the level of the lit ground around it, `reach` cells away. shade: 0..1 weight of shadow.
    The gain follows the lit neighbours, so grass stays grass and sand stays sand."""
    around, near = R.blur_masked(colour, np.clip(1 - 1.6 * shade, 0, 1), reach)
    own, _ = R.blur_masked(colour, np.clip(shade, .001, 1), max(1.0, reach / 6))
    gain = np.clip((around + .004) / (own + .004), 1, 8)
    return colour * (1 + (gain - 1) * (np.clip(near * 6, 0, 1) * shade)[..., None])


def bed_brightness(reflectance, depth, side, bins=(0, .3, .6, 1, 1.5, 2, 2.5, 3, 3.5, 4, 5, 6, 7, 8, 10, 14), low=4, high=97):
    """0 = the darkest bottom at this depth (weed), 1 = the brightest (sand).

    The water column hides the bottom more with every metre, but it does the same to all bottoms of one depth and one body of
    water. So compare every cell with the darkest and the brightest cells of its own depth. side: smooth 0..1 map between two
    bodies of water that are judged apart and blended.
    """
    out = np.zeros(depth.shape, np.float32)
    middles = np.array([(a + b) / 2 for a, b in zip(bins, bins[1:])])
    for near in (0, 1):
        here = (side > .5) == bool(near)
        lo, hi = np.full(len(middles), np.nan), np.full(len(middles), np.nan)
        for i, (a, b) in enumerate(zip(bins, bins[1:])):
            v = reflectance[here & (depth >= a) & (depth < b)]
            if v.size > 400:
                lo[i], hi[i] = np.percentile(v, (low, high))
        ok = np.isfinite(lo)
        l, h = (np.interp(depth, middles[ok], v[ok]) for v in (lo, hi))
        out += (side if near else 1 - side) * np.clip((reflectance - l) / np.maximum(h - l, .004), 0, 1)
    return out

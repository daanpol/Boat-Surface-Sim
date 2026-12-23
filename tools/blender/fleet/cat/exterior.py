"""Builds assets/fleet/cat.glb: everything of the MTI 340X outside the cockpit opening.

    nice -n ... node tools/blender/run.mjs tools/blender/fleet/cat/exterior.py -- [--draft] [--shots] [--no-export]

shape.py holds the lines. This file makes meshes from them: skin with hatches and exact openings, black coaming, sun
deck with EVA pads, transom, hardware (kf.soft.hardware), livery, occlusion, proxy, export.
"""
import sys

import numpy as np

import hz
import kf
from kf import fair, skin
from kf.core import Mesh, unit
from kf.skin import Gap, both

sys.path.insert(0, str(hz.paths.TOOLS / 'fleet' / 'cat'))
import shape as S  # noqa: E402

BOW, STERN = S.TIP[2], 5.236


# ---- surfaces as functions (u, z) -----------------------------------------------------------------

def topside(u, z):
    """Slab between chine (u = 0) and joint (u = 1), a little convex."""
    c, j = S.chine(z), S.joint(z)
    p = c + (j - c) * u[..., None]
    p[..., 0] += .010 * 4 * u * (1 - u)
    return np.stack([p[..., 0], p[..., 1], z], -1)


# Share of the way from the tunnel wall to the chine, and height as a share of the chine height.
BOTTOM = np.array([(.10, 0), (.33, .012), (.58, .345), (.625, .345), (.93, .955), (1., 1.)])


def bottom_lines(z):
    """x, y of the six lines of the running surface: pad, pad, strake, strake, chine flat, chine."""
    w, c, k = S.wall_x(z), S.chine(z), S.keel_y(z)
    n = np.clip((z - S.TIP[2]) / .9, 0, 1)                         # everything meets in the lower edge of the nose
    share = BOTTOM[:, 0]
    x = w[..., None] + (c[..., 0] - w)[..., None] * share
    y = k[..., None] + (c[..., 1] - k)[..., None] * BOTTOM[:, 1]
    y = y + S.step_lift(z)[..., None] * np.array([1, 1, .9, .9, .15, 0])
    return x, y, n


def bottom(u, z):
    """Running surface, u = 0 at the inner edge of the pad .. 5 at the chine."""
    x, y, _ = bottom_lines(z)
    i = np.clip(u.astype(int), 0, 4)
    f = u - i
    take = lambda a, k: np.take_along_axis(a, k[..., None], -1)[..., 0]
    return np.stack([take(x, i) * (1 - f) + take(x, i + 1) * f, take(y, i) * (1 - f) + take(y, i + 1) * f, z], -1)


def tunnel(u, z):
    """Tunnel: 0 at the centreline of the roof, 1 at its corner, 2 at the inner edge of the pad."""
    w, r = S.wall_x(z), S.roof_y(z)
    x, y, _ = bottom_lines(z)
    a = np.stack([np.zeros_like(z), r], -1)
    b = np.stack([w, r + .012], -1)
    c = np.stack([x[..., 0], y[..., 0]], -1)
    p = np.where((u < 1)[..., None], a + (b - a) * u[..., None], b + (c - b) * (u - 1)[..., None])
    return np.stack([p[..., 0], p[..., 1], z], -1)

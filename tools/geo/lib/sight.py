"""Which ground can be seen from the race: a rising horizon along rays around a few eyes.

Hills behind hills cost bytes and never reach the screen. `Sight` answers for any square whether one of the
eyes sees a part of it, with the curvature of the earth and the usual refraction.
"""
import numpy as np

BEND = 2 * 6371000 * 1.17        # twice the radius of the earth, stretched by refraction


class Sight:
    def __init__(self, ground, eyes, reach, rays=1800, near=30., growth=1.012):
        """ground(x, z) -> metres including woods. eyes: (x, z, y). reach: metres of the farthest ray."""
        self.eyes, self.rays = np.asarray(eyes, float), rays
        steps = int(np.ceil(np.log(reach / near) / np.log(growth))) + 1
        self.near, self.growth = near, np.log(growth)
        d = near * np.exp(self.growth * np.arange(steps))
        turn = np.arange(rays) * 2 * np.pi / rays
        self.crest = []
        for ex, ez, ey in self.eyes:
            y = ground(ex + np.outer(np.sin(turn), d), ez - np.outer(np.cos(turn), d))
            rise = (y - ey - d * d / BEND) / d
            rise = np.maximum.accumulate(np.where(np.isfinite(rise), rise, -9), 1)
            # The horizon in front of a point is the highest ground on the steps before it.
            self.crest.append(np.concatenate([np.full((rays, 1), -9.), rise[:, :-1]], 1))

    def clearance(self, x, z, y):
        """Degrees by which a point stands above everything in front of it, for the eye that sees it best."""
        best = np.full(np.shape(x), -90.)
        for (ex, ez, ey), crest in zip(self.eyes, self.crest):
            dx, dz = x - ex, ez - z
            d = np.maximum(np.hypot(dx, dz), self.near)
            ray = np.round(np.arctan2(dx, dz) / (2 * np.pi) * self.rays).astype(int) % self.rays
            step = np.clip((np.log(d / self.near) / self.growth).astype(int), 0, crest.shape[1] - 1)
            best = np.maximum(best, np.degrees(np.arctan((y - ey - d * d / BEND) / d) - np.arctan(crest[ray, step])))
        return best

    def seen(self, ground, x, z, size, margin=.05, samples=65):
        """True when some of the samples of a square stand free, or nearly so."""
        at = (np.arange(samples) + .5) * size / samples
        px, pz = np.meshgrid(x + at, z + at)
        y = ground(px, pz)
        return bool((self.clearance(px, pz, y)[np.isfinite(y)] > -margin).any())

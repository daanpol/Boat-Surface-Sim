"""The evening cruise on Lake Como: one way, no gates. World metres (x east, z south).

It opens 750 m off Varenna with the low sun behind the boat and the town in full light, then follows the
villas into the shade of the western mountains: Varenna, Villa Monastero, the point of Bellagio, its waterfront,
Villa Melzi, across to Villa Carlotta, Tremezzo, the bay of Lenno, Villa del Balbianello, Isola Comacina.
"""
import math
import numpy as np

WAY = [('Varenna ahead', 1500, -3290), ('', 1800, -3130), ('Varenna', 1985, -2850), ('Villa Monastero', 2300, -2500),
       ('', 2230, -2080), ('', 1690, -1590), ('Punta Spartivento', 1010, -1190), ('', 560, -990), ('Bellagio', 322, -650),
       ('', 262, -330), ('', 30, 60), ('Villa Melzi', -255, 420), ('', -600, 610), ('', -1080, 410), ('Villa Carlotta', -1560, -70),
       ('Grand Hotel Tremezzo', -1860, 70), ('Tremezzo', -2420, 400), ('', -3000, 600), ('Lenno', -3560, 850),
       ('', -3830, 1270), ('Dosso di Lavedo', -3790, 1720), ('Villa del Balbianello', -3800, 2070), ('', -4060, 2330),
       ('', -4640, 2390), ('Isola Comacina', -5400, 2310), ('', -5900, 2360)]


def spline(points, step=10., alpha=.5):
    """Open centripetal Catmull-Rom curve through the points, resampled to equal steps."""
    p = np.asarray(points, float)
    p = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]])
    out = []
    for a, b, c, d in zip(p, p[1:], p[2:], p[3:]):
        t = np.cumsum([0, *(np.linalg.norm(v) ** alpha for v in (b - a, c - b, d - c))])
        u = np.linspace(t[1], t[2], 80, endpoint=False)[:, None]
        mix = lambda i, j, f, g: ((t[j] - u) * f + (u - t[i]) * g) / (t[j] - t[i])
        q, r, s = mix(0, 1, a, b), mix(1, 2, b, c), mix(2, 3, c, d)
        out.append(mix(1, 2, mix(0, 2, q, r), mix(1, 3, r, s)))
    fine = np.vstack([*out, p[-2:-1]])
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(fine, axis=0), axis=1))])
    at = np.linspace(0, s[-1], round(s[-1] / step) + 1)
    return np.stack([np.interp(at, s, fine[:, k]) for k in (0, 1)], 1)


LINE = spline([(x, z) for _, x, z in WAY])


def bearing(a, b):
    return math.atan2(b[0] - a[0], a[1] - b[1]) % (2 * math.pi)


START = dict(x=float(LINE[0][0]), z=float(LINE[0][1]), heading=bearing(LINE[0], LINE[6]))


def distance(x, z):
    """Metres from points to the cruise line."""
    from scipy.spatial import cKDTree
    return cKDTree(LINE).query(np.stack(np.broadcast_arrays(x, z), -1))[0]

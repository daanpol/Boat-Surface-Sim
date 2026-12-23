"""Single plants near the cruise line: surveyed trees with a likely species, filled woods, hedges, the famous cypresses."""
import numpy as np
import shapely
from scipy.spatial import cKDTree
from lib import plants as P, raster as R
from . import cover
from .cover import K, SINGLE

HEIGHT = {'olive': (4.5, 6.5), 'italian_cypress': (11, 21), 'stone_pine': (11, 17), 'plane_tree': (15, 22), 'plane_pollard': (5.5, 7.5), 'holm_oak': (9, 14),
          'oak': (12, 19), 'chestnut': (12, 20), 'beech': (15, 23), 'magnolia': (8, 14), 'lebanon_cedar': (15, 24), 'laurel_hedge': (1.6, 2.4), 'oleander': (2, 3.4),
          'sabal_palm': (5, 9), 'garden_shrub': (1.6, 3.2), 'bank_shrub': (2, 4.5), 'lombardy_poplar': (15, 24), 'weeping_willow': (9, 13), 'bougainvillea': (2, 4)}
# What grows in the gardens of the villas, below 80 m above the lake, and on the slopes above.
GARDEN = {'italian_cypress': .15, 'olive': .09, 'magnolia': .13, 'lebanon_cedar': .07, 'stone_pine': .05, 'holm_oak': .13, 'sabal_palm': .07, 'chestnut': .06, 'oak': .09,
          'garden_shrub': .10, 'oleander': .06}
SLOPE = {'olive': .20, 'italian_cypress': .11, 'chestnut': .24, 'oak': .22, 'garden_shrub': .15, 'holm_oak': .08}
LATIN = {'cupressus': 'italian_cypress', 'pinus': 'stone_pine', 'cedrus': 'lebanon_cedar', 'magnolia': 'magnolia', 'platanus': 'plane_tree', 'olea': 'olive', 'quercus ilex': 'holm_oak',
         'quercus': 'oak', 'castanea': 'chestnut', 'fagus': 'beech', 'trachycarpus': 'sabal_palm', 'phoenix': 'sabal_palm', 'salix': 'weeping_willow', 'populus': 'lombardy_poplar', 'nerium': 'oleander'}
# Rows and groups that every photograph shows: x, z of the ends, number, species, height.
FAMOUS = [((2226, -2912), (2236, -2894), 3, 'italian_cypress', 22), ((2208, -2930), (2214, -2938), 2, 'italian_cypress', 19), ((2196, -2908), (2190, -2902), 2, 'stone_pine', 12),
          ((2350, -2846), (2392, -2822), 6, 'italian_cypress', 19), ((2420, -2800), (2600, -2660), 16, 'italian_cypress', 18), ((2385, -2990), (2480, -2960), 12, 'italian_cypress', 17),
          ((2440, -3050), (2520, -2990), 9, 'italian_cypress', 15), ((-4030, 2010), (-3985, 2035), 4, 'italian_cypress', 17), ((-4052, 2098), (-4042, 2084), 2, 'italian_cypress', 16),
          ((-2700, 130), (-2640, 185), 6, 'italian_cypress', 21), ((-2720, 180), (-2690, 200), 3, 'lebanon_cedar', 20), ((-60, 350), (-150, 470), 14, 'plane_pollard', 7),
          ((455, -390), (462, -560), 22, 'plane_pollard', 6.5), ((620, -430), (760, -330), 14, 'italian_cypress', 17)]


def _thin(points, gap, rng):
    """Drop points that stand closer than gap to an earlier one."""
    order = rng.permutation(len(points))
    near = cKDTree(points)
    dead = np.zeros(len(points), bool)
    for i in order:
        if not dead[i]:
            for j in near.query_ball_point(points[i], gap):
                if j != i:
                    dead[j] = True
    return ~dead


def plants(survey, terrain, paint, line, area=(-6912., -5376., 3584., 3840.)):
    rng = np.random.default_rng(20261223)
    x0, z0, x1, z1 = area
    groups = []
    keep_out = shapely.STRtree([g for g, _ in survey.things['house']])
    crowded = lambda xy: np.isin(np.arange(len(xy)), keep_out.query(shapely.points(xy), predicate='dwithin', distance=1.2)[0])
    to_line = cKDTree(line)
    d_line = lambda xy: to_line.query(xy, workers=2)[0]

    # Classes, heights and slopes on a 4 m lattice.
    kind = R.Grid(x0, z0, 4., np.zeros((round((z1 - z0) / 4), round((x1 - x0) / 4)), np.uint8))
    canopy, ground = kind.like(np.zeros(kind.shape, np.float32)), None
    for r in range(0, kind.shape[0], 512):
        for c in range(0, kind.shape[1], 512):
            rect = x0 + c * 4, z0 + r * 4, min(x1, x0 + (c + 512) * 4), min(z1, z0 + (r + 512) * 4)
            kind.data[r:r + 512, c:c + 512] = survey.classes(rect, 4.)
            canopy.data[r:r + 512, c:c + 512] = paint.ground(rect, 4.)[1].data[..., 0]
    bare = terrain.bare((x0, z0, x1, z1), 8.)
    at = lambda g, xy, order=0: g.sample(xy[:, 0], xy[:, 1], order)
    off = lambda xy: shapely.contains(survey.lake, shapely.points(xy))

    def add(xy, species, height=None, yaw=None):
        lo, hi = np.array([HEIGHT[s] for s in np.broadcast_to(species, len(xy))]).reshape(-1, 2).T
        h = lo + (hi - lo) * np.clip(.5 + .24 * rng.standard_normal(len(xy)), 0, 1.2) if height is None else height * (1 + .09 * rng.standard_normal(len(xy)))
        groups.append(P.columns(xy[:, 0], xy[:, 1], h, species, rng, yaw))

    for a, b, n, species, height in FAMOUS:
        t = (np.arange(n) + .5 + .25 * (rng.random(n) - .5))[:, None] / n
        xy = np.array(a) * (1 - t) + np.array(b) * t + rng.normal(0, .35, (n, 2))
        add(xy, species, height)
    famous = np.vstack([np.stack([g['x'], g['z']], 1) for g in groups])

    # Hedges and tree rows of the survey, one plant every step.
    for g, facts in survey.things['row']:
        g = shapely.force_2d(g)
        hedge = facts['t'] == '02'
        n = int(g.length // (1.5 if hedge else 7))
        if n < 1 or to_line.query(g.centroid.coords[0])[0] > SINGLE[1]:
            continue
        part = max(shapely.get_parts(g), key=lambda q: q.length)
        s = np.linspace(0, part.length, n + 1)
        p, q = shapely.get_coordinates(shapely.line_interpolate_point(part, s)), shapely.get_coordinates(shapely.line_interpolate_point(part, s + .5))
        yaw = np.arctan2(q[:, 0] - p[:, 0], -(q[:, 1] - p[:, 1]))
        yaw[-1] = yaw[max(0, len(yaw) - 2)]
        if hedge:
            add(p, 'laurel_hedge', 2.0, yaw)
        else:
            add(p, rng.choice(['plane_pollard', 'oleander', 'plane_tree', 'magnolia'], p=[.5, .2, .1, .2]))

    # Surveyed trees. The survey has positions only, OpenStreetMap a few names.
    known = [(g.x, g.y, next((v for k, v in LATIN.items() if k in (t.get('species', '') + ' ' + t.get('genus', '')).lower()), None)) for g, t in survey.osm_things['osm_natural']
             if t.get('natural') == 'tree']
    single = np.vstack([paint.crowns, np.array([(a, b) for a, b, _ in known])])
    single = single[(single[:, 0] > x0) & (single[:, 0] < x1) & (single[:, 1] > z0) & (single[:, 1] < z1)]
    single = single[d_line(single) < SINGLE[1] + 90]
    single = single[_thin(single, 2.6, rng)]
    single = single[~crowded(single) & ~off(single) & (cKDTree(famous).query(single)[0] > 3)]
    k, high = at(kind, single), at(bare, single, 1)
    names = np.where(high < 80, rng.choice(list(GARDEN), len(single), p=np.array(list(GARDEN.values())) / sum(GARDEN.values())),
                     rng.choice(list(SLOPE), len(single), p=np.array(list(SLOPE.values())) / sum(SLOPE.values()))).astype('U24')
    street = np.isin(k, [K['road'], K['paving'], K['yard']]) & (high < 25)
    names[street] = rng.choice(['plane_pollard', 'magnolia', 'oleander', 'holm_oak', 'sabal_palm'], street.sum(), p=[.46, .16, .16, .14, .08])
    names[k == K['olive']] = 'olive'
    meadow = np.isin(k, [K['meadow'], K['pasture'], K['orchard']])
    names[meadow] = rng.choice(['olive', 'chestnut', 'oak', 'bank_shrub'], meadow.sum(), p=[.42, .24, .20, .14])
    named = [(a, b, s) for a, b, s in known if s]
    if named:
        d, i = cKDTree([(a, b) for a, b, _ in named]).query(single)
        names[d < 3] = [named[j][2] for j in i[d < 3]]
    # Cypresses come in groups: a neighbour of a cypress is often one too.
    cypress = single[names == 'italian_cypress']
    near = cKDTree(cypress).query(single)[0]
    names[(near > 0) & (near < 9) & (rng.random(len(single)) < .35) & (names != 'plane_pollard')] = 'italian_cypress'
    add(single, names)

    # Closed woods: a jittered lattice, denser and smaller at the edges.
    gap = 7.6
    gx, gz = np.meshgrid(np.arange(x0, x1, gap), np.arange(z0, z1, gap))
    xy = np.stack([gx.ravel(), gz.ravel()], 1) + rng.uniform(-.42 * gap, .42 * gap, (gx.size, 2))
    d = d_line(xy)
    xy, d = xy[d < SINGLE[1]], d[d < SINGLE[1]]
    share = at(canopy, xy, 1)
    wood = (at(kind, xy) == K['wood']) | (share > .8)
    ok = wood & (share > .25 + .5 * rng.random(len(xy))) & (rng.random(len(xy)) > R.smoothstep(d, *SINGLE))
    xy = xy[ok]
    xy = xy[~crowded(xy) & ~off(xy) & (cKDTree(np.vstack([famous, single])).query(xy)[0] > 4)]
    high = at(bare, xy, 1)
    mix = cover.noise(xy[:, 0], xy[:, 1], 260, 22) * .7 + cover.noise(xy[:, 0], xy[:, 1], 60, 23) * .3 + .22 * (rng.random(len(xy)) - .5)
    names = np.where(mix > .5, 'chestnut', 'oak').astype('U24')
    names[(high < 60) & (rng.random(len(xy)) < .24)] = 'holm_oak'
    names[(high < 120) & (rng.random(len(xy)) < .05)] = 'italian_cypress'
    names[rng.random(len(xy)) < .07] = 'bank_shrub'
    add(xy, names)

    # Bushes that hang over the banks and walls.
    shore = survey.lake.exterior
    s = np.arange(0, shore.length, 3.2)
    s = s[rng.random(len(s)) < .5]
    p = shapely.get_coordinates(shapely.line_interpolate_point(shore, s))
    p = p[(p[:, 0] > x0) & (p[:, 0] < x1) & (p[:, 1] > z0) & (p[:, 1] < z1)]
    p = p[d_line(p) < 700] + rng.normal(0, .8, (np.sum(d_line(p) < 700), 2))
    green = np.isin(at(kind, p + 0), [K[n] for n in ('wood', 'garden', 'meadow', 'scrub', 'pasture')])
    p = p[green & ~off(p)]
    p = p[~crowded(p)]
    add(p, rng.choice(['bank_shrub', 'garden_shrub', 'oleander'], len(p), p=[.62, .28, .10]))
    out = P.join(groups)
    print('plants', {str(n): int(c) for n, c in zip(*np.unique(out['species'], return_counts=True))})
    return out

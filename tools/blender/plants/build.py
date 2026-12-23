"""Grow all plants of the kit and write them as compact elements.

    python tools/blender/plants/build.py [--grow red_mangrove,oak] [--out assets/plants]

--grow regrows these species and takes the others from the last run, which is kept in <HZ_TMP>/plants/grown.
Needs numpy only, no Blender. Writes plants.json (names, sizes, counts) and plants.bin (deflated columns of small
integers). src/world/plant-mesh.js reads both. The order of the columns below is the file format.
"""
import argparse
import json
import math
import os
import pickle
import sys
import time
import zlib

# The arrays are small. More threads only wait for each other.
os.environ.setdefault('OPENBLAS_NUM_THREADS', '1')
import numpy as np  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import grow  # noqa: E402
import species as S  # noqa: E402
import tiles  # noqa: E402

TILE_NAMES = list(tiles.TILES)


def size_of(card):
    t = tiles.TILES[card['tile']]
    return card['size'] * t.w / t.h, card['size']


def octahedron(v):
    v = v / np.maximum(np.abs(v).sum(axis=1, keepdims=True), 1e-9)
    x, y, z = v.T
    sx, sz = np.where(x >= 0, 1, -1), np.where(z >= 0, 1, -1)
    low = y < 0
    return np.stack([np.where(low, (1 - np.abs(z)) * sx, x), np.where(low, (1 - np.abs(x)) * sz, z)], axis=1)


def quaternion(axis, front):
    """Rotation that takes card x, y, z to right, axis, front."""
    right = np.cross(axis, front)
    m = np.stack([right, axis, front], axis=2)
    t = m[:, 0, 0] + m[:, 1, 1] + m[:, 2, 2]
    q = np.zeros((len(m), 4))
    for i, a in enumerate(m):
        if t[i] > 0:
            s = 0.5 / math.sqrt(t[i] + 1)
            q[i] = [(a[2, 1] - a[1, 2]) * s, (a[0, 2] - a[2, 0]) * s, (a[1, 0] - a[0, 1]) * s, 0.25 / s]
        else:
            j = int(np.argmax([a[0, 0], a[1, 1], a[2, 2]]))
            k, n = (j + 1) % 3, (j + 2) % 3
            s = 2 * math.sqrt(max(1e-12, 1 + a[j, j] - a[k, k] - a[n, n]))
            q[i, j] = 0.25 * s
            q[i, k] = (a[k, j] + a[j, k]) / s
            q[i, n] = (a[n, j] + a[j, n]) / s
            q[i, 3] = (a[n, k] - a[k, n]) / s
    return q


class Columns:
    def __init__(self):
        self.data = bytearray()

    def put(self, values, dtype, scale=1.0):
        info = np.iinfo(dtype)
        a = np.clip(np.round(np.asarray(values, np.float64) * scale), info.min, info.max).astype(dtype)
        # Column by column: neighbours are alike, that is what deflate needs.
        a = a.T if a.ndim == 2 else a
        self.data += a.astype(np.dtype(dtype).newbyteorder('<')).tobytes()
        while len(self.data) % 2:
            self.data += b'\0'


def write_open(cols, o):
    cols.put(o[:, 0], np.uint8, 255)
    cols.put(o[:, 1:], np.int8, 100)


def encode(plant, cols):
    """Append one plant. Returns its entry for plants.json."""
    pts = [t['pts'] for t in plant.tubes] + [np.array([c['p'] for c in v]) for v in plant.cards.values() if v]
    pts += [np.array([f['p'] + f['d'] * f['length'] for f in plant.fronds])] if plant.fronds else []
    everything = np.concatenate(pts)
    unit = float(np.abs(everything).max()) * 1.02 / 32767
    start = len(cols.data)
    tubes = plant.tubes
    if tubes:
        cols.put([len(t['pts']) for t in tubes], np.uint8)
        cols.put([S.BARKS.index(t['bark']) for t in tubes], np.uint8)
        cols.put([t['level'] + 4 * t['last'] for t in tubes], np.uint8)
        cols.put([t['phase'] for t in tubes], np.uint8, 255)
        cols.put([t['flutes'][0] for t in tubes], np.uint8)
        cols.put([t['flutes'][1] for t in tubes], np.uint8, 255)
        cols.put(np.concatenate([t['pts'] for t in tubes]), np.int16, 1 / unit)
        cols.put(np.concatenate([t['radii'] for t in tubes]), np.uint16, 10000)
        cols.put(np.concatenate([t['sway'] for t in tubes]), np.uint8, 255)
        write_open(cols, np.concatenate([t['open'] for t in tubes]))
    for lod in (0, 1, 2):
        c = plant.cards[lod]
        if not c:
            continue
        # Same tile next to each other, then from the foot up.
        c.sort(key=lambda x: (TILE_NAMES.index(x['tile']), x['p'][1]))
        cols.put(np.array([x['p'] for x in c]), np.int16, 1 / unit)
        cols.put(quaternion(np.array([x['axis'] for x in c]), np.array([x['front'] for x in c])), np.int8, 127)
        cols.put(octahedron(np.array([x['out'] for x in c])), np.int8, 127)
        cols.put([x['size'] for x in c], np.uint16, 1000)
        cols.put([TILE_NAMES.index(x['tile']) for x in c], np.uint8)
        cols.put([x['sway'] for x in c], np.uint8, 255)
        cols.put([x['phase'] for x in c], np.uint8, 255)
        cols.put([x['tone'] for x in c], np.int8, 40)
        cols.put([x['bent'] for x in c], np.uint8, 255)
        write_open(cols, np.array([x['open'] for x in c]))
    f = plant.fronds
    if f:
        cols.put(np.array([x['p'] for x in f]), np.int16, 1 / unit)
        cols.put(np.array([x['d'] for x in f]), np.int8, 127)
        cols.put([x['length'] for x in f], np.uint16, 1000)
        cols.put([x['droop'] for x in f], np.uint8, 100)
        cols.put([x['phase'] for x in f], np.uint8, 255)
        cols.put([x['age'] for x in f], np.uint8, 255)
        cols.put([x['width'] for x in f], np.uint8, 100)
        cols.put([x['kind'] for x in f], np.uint8)
        cols.put([x['roll'] for x in f], np.int8, 40)
        write_open(cols, np.array([x['open'] for x in f]))
    r = float(np.hypot(everything[:, 0], everything[:, 2]).max())
    cards = [c for c in plant.cards[2] or plant.cards[1]]
    reach = max((float(np.hypot(c['p'][0], c['p'][2])) + 0.42 * size_of(c)[1] for c in cards), default=r)
    dry = [np.hypot(t['pts'][:, 0], t['pts'][:, 2])[t['pts'][:, 1] >= 0] + t['radii'][t['pts'][:, 1] >= 0] for t in tubes]
    reach = max([reach] + [float(d.max()) for d in dry if len(d)])
    top = max([float(t['pts'][:, 1].max()) for t in tubes] + [float(c['p'][1] + c['axis'][1] * c['size'] * 0.45) for c in cards] +
              [float((x['p'] + x['d'] * x['length'] * 0.8)[1]) for x in f])
    return dict(offset=start, unit=unit, tubes=len(tubes), points=int(sum(len(t['pts']) for t in tubes)),
                cards=[len(plant.cards[k]) for k in (0, 1, 2)], fronds=len(f), height=round(top, 2), radius=round(max(reach, 0.2), 2))


TEMP = os.path.join(os.environ.get('HZ_TMP', 'C:/Claude Scratch/BoatSim/hz/tmp'), 'plants')


def tile_table():
    """Measured colour and cover of the rendered tiles. Empty before the first run of atlas.py."""
    try:
        with open(os.path.join(TEMP, 'atlas.json')) as f:
            return json.load(f)['tiles']
    except OSError:
        return {}


def crown_colour(plant, tint, table):
    """Mean leaf colour (linear) with the contact shadow of the twigs, for ground shaders that draw far woods."""
    if not plant.fronds and not plant.cards[1]:
        return [0.24, 0.23, 0.21]            # dead wood
    names = [c['tile'] for c in plant.cards[2] or plant.cards[1]] or ['fan_leaf' if plant.fronds and plant.fronds[0]['kind'] else 'coco_side']
    c = np.mean([table.get(n, {}).get('albedo', (0.04, 0.08, 0.02)) for n in names], axis=0) * np.array(tint)
    return [round(float(v), 4) for v in c]


def leaf_area(plant, table):
    """Square metres of leaf in the cards of every level. The levels should agree, or crowns get thinner with distance."""
    return [round(sum(np.prod(size_of(c)) * table.get(c['tile'], {}).get('cover', 0.4) for c in plant.cards[k])) for k in (0, 1, 2)]


def trunk_radius(plant, spec):
    """Radius of the wood at the ground or the waterline, for solid obstacles."""
    t = plant.tubes[0] if plant.tubes and spec['grow'] is not grow.shingled else None
    if t is None or t['pts'][0, 1] >= 0 or t['pts'][-1, 1] <= 0:
        return round(float(t['radii'].max()), 2) if t is not None and 'length' in spec else 0
    return round(float(np.interp(0, t['pts'][:, 1], t['radii'])) + (spec.get('stem_gap', 0) if spec.get('stems', 1) > 1 else 0), 2)


def scaled(spec, k):
    """A smaller or bigger plant of the same species has fewer or more leaves, not smaller ones."""
    s = dict(spec)
    for key in ('height', 'radius', 'trunk'):
        if key in s:
            s[key] = s[key] * (k if key == 'height' else k ** 0.8)
    if 'clumps' in s:
        s['clumps'] = max(8, int(round(s['clumps'] * k ** 1.5)))
        s['clump_size'] = s['clump_size'] * k ** 0.25
    elif s['grow'] is grow.shingled:
        s['cards'] = tuple(int(round(n * k ** 1.4)) for n in s['cards'])
    if 'fronds' in s and k < 0.8:
        s['fronds'] = int(s['fronds'] * 0.85)
    return s


def produce(name, spec, table):
    """Grow all variants of one species. Returns its column data and its entry for plants.json."""
    cols, variants = Columns(), []
    for seed, k, *own in spec['variants']:
        s = scaled({**spec, **(own[0] if own else {})}, k)
        plant = s['grow'](np.random.default_rng(seed), s)
        grow.openness(plant, s['lai'], size_of)
        if not s.get('cards', (0,))[0]:
            plant.cards[0] = []          # only needed for the light, see leaf_clump
        entry = encode(plant, cols)
        entry['trunk'] = trunk_radius(plant, s)
        if 'length' in s:
            entry['length'] = s['length']  # the height in a planting list means this for logs
        variants.append(entry)
    how = spec['grow']
    tint = [round(a * b, 3) for a, b in zip(spec.get('tint', (1, 1, 1)), S.SUNLIT.get(how, S.SUNLIT_LEAVES))]
    # base: where the crown begins, as a share of the height. fine: leaf tile for the detail of far pictures.
    base = 0.86 if how is grow.palm else 0 if how in (grow.tufts, grow.pads) else spec.get('base', 0.5)
    v = variants[0]
    print(f"{name:18s} {len(variants)} x  h {v['height']:5.1f}  r {v['radius']:4.1f}  trunk {v['trunk']:4.2f}  tubes {v['tubes']:4d}  cards {v['cards']}  "
          f"leaf area {leaf_area(plant, table)}  fronds {v['fronds']}", flush=True)
    return bytes(cols.data), dict(
        regions=spec['regions'], crown=crown_colour(plant, tint, table), tint=tint, base=base, fine=spec['tiles'][1] if how in (grow.broadleaf, grow.shingled, grow.conifer) else '',
        vary=spec['vary'], gloss=spec.get('gloss', 1.0), wet=spec.get('wet', False), solid=spec.get('solid', False),
        low=2 if how is grow.pads else 1 if how is grow.tufts else 0, variants=variants)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--grow', default='')
    ap.add_argument('--out', default=os.path.join(HERE, '..', '..', '..', 'assets', 'plants'))
    args = ap.parse_args()
    fresh, store = set(filter(None, args.grow.split(','))), os.path.join(TEMP, 'grown')
    os.makedirs(store, exist_ok=True)
    data, kit, table, t0 = bytearray(), {}, tile_table(), time.time()
    for name, spec in S.SPECIES.items():
        kept = os.path.join(store, name + '.pickle')
        # The numbers of the tiles are part of the data.
        if fresh and name not in fresh and os.path.exists(kept):
            with open(kept, 'rb') as f:
                names, blob, info = pickle.load(f)
            if names != TILE_NAMES[:len(names)]:
                sys.exit(f'The tiles of {name} have moved. Build everything once without --grow.')
        else:
            blob, info = produce(name, spec, table)
            with open(kept, 'wb') as f:
                pickle.dump((TILE_NAMES, blob, info), f)
        kit[name] = {**info, 'variants': [{**v, 'offset': v['offset'] + len(data)} for v in info['variants']]}
        data += blob
    os.makedirs(args.out, exist_ok=True)
    packed = zlib.compress(bytes(data), 9)
    with open(os.path.join(args.out, 'plants.bin'), 'wb') as f:
        f.write(packed)
    head = dict(version=1, barks=S.BARKS, tiles={n: [t.w, t.h, t.width] for n, t in tiles.TILES.items()}, blades=tiles.BLADES, species=kit)
    with open(os.path.join(args.out, 'plants.json'), 'w', newline='\n') as f:
        json.dump(head, f, separators=(',', ':'))
    print(f'{len(kit)} species, {len(data) / 1024:.0f} KiB raw, {len(packed) / 1024:.0f} KiB packed, {time.time() - t0:.0f} s')


if __name__ == '__main__':
    main()

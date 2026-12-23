"""Lidar point clouds from public buckets, cut to a UTM box and thinned to a point spacing.

Copc  a list of cloud optimised LAZ tiles, read with range requests (NOAA Digital Coast)
Ept   an Entwine Point Tile octree (USGS 3DEP, other NOAA surveys), tiles kept in a cache folder

Both have fetch(box, spacing, classes) -> dict of columns x y z classification intensity
return_number number_of_returns. A box is (west, south, east, north).
"""
import concurrent.futures as cf, io, json, pathlib, time
import laspy, numpy as np, requests

FIELDS = ('classification', 'intensity', 'return_number', 'number_of_returns')
# LAS classes, with the bathymetric ones of the NOAA surveys.
UNCLASSIFIED, GROUND, NOISE, SEA_BED, WATER_SURFACE, SUBMERGED_OBJECT, WATER_COLUMN = 1, 2, 7, 40, 41, 43, 45


def columns(las, box, classes):
    west, south, east, north = box
    x, y, kind = np.asarray(las.x), np.asarray(las.y), np.asarray(las.classification)
    keep = (x >= west) & (x < east) & (y >= south) & (y < north) & (kind != NOISE)
    if classes:
        keep &= np.isin(kind, classes)
    return [x[keep], y[keep], np.asarray(las.z)[keep].astype(np.float32)] + [np.asarray(getattr(las, f))[keep] for f in FIELDS]


def join(parts):
    return dict(zip(('x', 'y', 'z') + FIELDS, (np.concatenate(c) for c in zip(*parts))))


class Copc:
    """tiles: list of (url, (west, south, east, north))."""

    def __init__(self, tiles):
        self.tiles = tiles

    def fetch(self, box, spacing, classes=None, workers=8):
        from laspy.copc import Bounds, CopcReader
        west, south, east, north = box
        near = [t for t in self.tiles if t[1][0] < east and t[1][2] > west and t[1][1] < north and t[1][3] > south]

        def one(tile):
            for attempt in range(4):
                try:
                    with CopcReader.open(tile[0]) as source:
                        las = source.query(Bounds(mins=np.array([west, south]), maxs=np.array([east, north])), resolution=spacing)
                        return columns(las, box, classes)
                except (requests.RequestException, OSError) as error:
                    print(f'retry {tile[0]}: {error}', flush=True)
                    time.sleep(2 + 4 * attempt)
            raise RuntimeError(tile[0])

        with cf.ThreadPoolExecutor(workers) as pool:
            return join(list(pool.map(one, near)))


class Ept:
    def __init__(self, url, cache):
        self.url = url.rstrip('/') + '/'
        self.cache = pathlib.Path(cache)
        self.cache.mkdir(parents=True, exist_ok=True)
        self.http = requests.Session()
        self.http.mount('https://', requests.adapters.HTTPAdapter(pool_maxsize=24, max_retries=4))
        self.meta = json.loads(self._get('ept.json'))
        b = self.meta['bounds']
        self.low, self.span = np.array(b[:3]), b[3] - b[0]
        self.pages = {}

    def _get(self, name):
        file = self.cache / name.replace('/', '_')
        if not file.exists():
            r = self.http.get(self.url + name, timeout=90)
            r.raise_for_status()
            part = file.with_suffix('.part')
            part.write_bytes(r.content)
            part.replace(file)
        return file.read_bytes()

    def _page(self, name):
        if name not in self.pages:
            self.pages[name] = json.loads(self._get(f'ept-hierarchy/{name}.json'))
        return self.pages[name]

    def nodes(self, box, spacing):
        """Octree tiles that touch the box, coarse to fine."""
        west, south, east, north = box
        deepest = max(0, int(np.ceil(np.log2(self.span / self.meta['span'] / spacing))))
        found, stack = [], [((0, 0, 0, 0), self._page('0-0-0-0'))]
        while stack:
            key, page = stack.pop()
            name = '-'.join(map(str, key))
            if key[0] > deepest or name not in page:
                continue
            d, x, y, z = key
            size = self.span / 2 ** d
            low = self.low + size * np.array((x, y, z))
            if low[0] >= east or low[0] + size <= west or low[1] >= north or low[1] + size <= south:
                continue
            if page[name] == -1:              # the subtree has a page of its own
                page = self._page(name)
            if page[name] > 0:
                found.append(name)
            stack += [((d + 1, 2 * x + i, 2 * y + j, 2 * z + k), page) for i in (0, 1) for j in (0, 1) for k in (0, 1)]
        return found

    def fetch(self, box, spacing, classes=None, workers=16):
        def one(name):
            return columns(laspy.read(io.BytesIO(self._get(f'ept-data/{name}.laz'))), box, classes)
        with cf.ThreadPoolExecutor(workers) as pool:
            return join(list(pool.map(one, self.nodes(box, spacing))))

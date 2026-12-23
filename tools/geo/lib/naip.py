"""NAIP aerial photos (USDA, public domain): red, green, blue, near infrared.

The files are cloud optimised GeoTIFFs in the open archive of the Microsoft
Planetary Computer. Only the wanted window is read, at the wanted pixel size.

    python tools/geo/lib/naip.py list 27.72,-80.78 [km]                 what exists around a point
    python tools/geo/lib/naip.py OUT.tif EPSG:26917 x0 y0 x1 y1 pixel year
"""
import datetime, hashlib, json, pathlib, sys, time
import numpy as np, rasterio, requests
from pyproj import Transformer
from rasterio.enums import Resampling
from rasterio.transform import from_origin
from rasterio.vrt import WarpedVRT
from rasterio.windows import Window

STAC = 'https://planetarycomputer.microsoft.com/api/stac/v1/search'
TOKEN = 'https://planetarycomputer.microsoft.com/api/sas/v1/token/naip'
CREDIT = 'USDA NAIP, public domain; credit USDA Farm Production and Conservation Business Center'
PATIENT = dict(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR', GDAL_HTTP_MAX_RETRY=6, GDAL_HTTP_RETRY_DELAY=3,
               GDAL_HTTP_MERGE_CONSECUTIVE_RANGES='YES', VSI_CACHE=True)


def ask(url, **more):
    """JSON answer of the catalogue. The service drops connections when it is busy."""
    for attempt in range(8):
        try:
            r = requests.get(url, timeout=60, **more)
            r.raise_for_status()
            return r.json()
        except requests.RequestException as error:
            print('retry', type(error).__name__, flush=True)
            time.sleep(4 + 6 * attempt)
    raise RuntimeError(url)


def scenes(west, south, east, north):
    """All scenes that touch a box in degrees."""
    return ask(STAC, params={'collections': 'naip', 'bbox': f'{west:.5f},{south:.5f},{east:.5f},{north:.5f}', 'limit': 250})['features']


def degrees(crs, x0, y0, x1, y1):
    lon, lat = Transformer.from_crs(crs, 4326, always_xy=True).transform([x0, x1, x0, x1], [y0, y0, y1, y1])
    return min(lon), min(lat), max(lon), max(lat)


def fetch(out, crs, x0, y0, x1, y1, pixel, year, quality=93):
    out = pathlib.Path(out)
    out.parent.mkdir(parents=True, exist_ok=True)
    items = [i for i in scenes(*degrees(crs, x0, y0, x1, y1)) if i['properties']['datetime'].startswith(str(year))]
    token = ask(TOKEN)['token']
    w, h = round((x1 - x0) / pixel), round((y1 - y0) / pixel)
    where, full, used = from_origin(x0, y1, pixel, pixel), np.zeros((4, h, w), np.uint8), []
    for item in items:
        href, got = item['assets']['image']['href'], False
        for attempt in range(5):
            try:
                with rasterio.Env(**PATIENT), rasterio.open(f'/vsicurl/{href}?{token}') as src:
                    how = Resampling.average if pixel > 1.4 * src.res[0] else Resampling.bilinear
                    with WarpedVRT(src, crs=crs, transform=where, width=w, height=h, resampling=how, src_nodata=0, nodata=0) as v:
                        for r in range(0, h, 1024):
                            for c in range(0, w, 1024):
                                win = Window(c, r, min(1024, w - c), min(1024, h - r))
                                part = full[:, r:r + int(win.height), c:c + int(win.width)]
                                gap = part.max(0) == 0
                                if gap.any():
                                    a = v.read(window=win)
                                    part[:, gap] = a[:, gap]
                                    got |= bool(a.any())
                break
            except rasterio.errors.RasterioError as error:
                print('retry', item['id'], error, flush=True)
                time.sleep(5 + 10 * attempt)
        if got:
            used.append({'id': item['id'], 'date': item['properties']['datetime'][:10], 'gsd': item['properties'].get('gsd'), 'href': href})
            print(item['id'], flush=True)
    with rasterio.open(out, 'w', driver='GTiff', width=w, height=h, count=4, dtype='uint8', crs=crs, transform=where,
                       compress='jpeg', jpeg_quality=quality, tiled=True, photometric='minisblack', interleave='band') as d:
        d.write(full)
        d.update_tags(bands='1=red 2=green 3=blue 4=near-infrared')
    note(out, {'url': STAC + '?collections=naip', 'sources': used, 'crs': str(crs), 'pixel_m': pixel, 'bounds': [x0, y0, x1, y1],
               'note': 'hrefs need a free anonymous token from ' + TOKEN, 'licence': CREDIT})
    look(full, out.with_name(out.stem + '_preview.jpg'))
    print('filled', round(float((full.max(0) > 0).mean()), 4), full.shape, out.stat().st_size, flush=True)
    return full


def note(file, facts):
    """One line in the manifest of the folder: where a file came from."""
    row = {'file': file.name, 'date': datetime.date.today().isoformat(), 'bytes': file.stat().st_size,
           'sha256': hashlib.sha256(file.read_bytes()).hexdigest(), **facts}
    with (file.parent / 'manifest.jsonl').open('a', encoding='utf8') as f:
        f.write(json.dumps(row) + '\n')


def look(bands, file, side=2000):
    from PIL import Image
    im = Image.fromarray(np.moveaxis(bands[:3], 0, 2))
    k = min(1, side / max(im.size))
    im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS).save(file, quality=90)


if __name__ == '__main__':
    if sys.argv[1] == 'list':
        lat, lon = map(float, sys.argv[2].split(','))
        d = float(sys.argv[3]) / 111 if len(sys.argv) > 3 else .01
        for s in sorted({(i['properties']['datetime'][:10], i['properties'].get('gsd'), i['properties'].get('proj:epsg') or i['properties'].get('proj:code')) for i in scenes(lon - d, lat - d, lon + d, lat + d)}):
            print(*s)
    else:
        file, crs, *box, pixel, year = sys.argv[1:9]
        fetch(file, crs, *map(float, box), float(pixel), year)

"""Look for free photographs of foam and wakes and lay the hits out as sheets.

    python tools/foam/find.py <folder> commons "boat wake aerial" "sea foam texture"
    python tools/foam/find.py <folder> openverse "boat wake" ...

Asks only for public domain and CC0. Writes hits.json (title, page, file, size,
licence text as the site gives it) and numbered sheets of small previews. The
licence is checked again by hand on the page of every file that is used.
"""
import io, json, re, sys, time, urllib.parse, urllib.request
from pathlib import Path
from PIL import Image, ImageDraw

AGENT = {'User-Agent': 'foam-texture-research/1.0 (generic script)'}


def get(url, tries=4):
    for k in range(tries):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers=AGENT), timeout=60).read()
        except Exception as error:
            last = error
            time.sleep(3 + 12 * k)
    print('  failed', url[:110], last)


def commons(words, limit=50):
    """Words, or a category when they start with 'Category:'."""
    source = ({'generator': 'categorymembers', 'gcmtitle': words, 'gcmtype': 'file', 'gcmlimit': 200} if words.startswith('Category:')
              else {'generator': 'search', 'gsrnamespace': 6, 'gsrsearch': words + ' filetype:bitmap', 'gsrlimit': limit})
    q = urllib.parse.urlencode({'action': 'query', 'format': 'json', **source, 'prop': 'imageinfo',
        'iiprop': 'url|size|extmetadata', 'iiurlwidth': 400,
        'iiextmetadatafilter': 'LicenseShortName|Artist|License|Credit|UsageTerms'})
    for wait in (3, 10, 25, 60):
        data = json.loads(get('https://commons.wikimedia.org/w/api.php?' + q) or b'{"error":1}')
        if 'error' not in data:
            break
        time.sleep(wait)
    for p in data.get('query', {}).get('pages', {}).values():
        i = p.get('imageinfo', [{}])[0]
        m = {k: re.sub('<[^>]+>', '', str(v.get('value', ''))).strip() for k, v in i.get('extmetadata', {}).items()}
        short = m.get('LicenseShortName', '')
        if not re.search(r'public domain|cc0|^pd', short, re.I):
            continue
        yield {'title': p['title'], 'page': i['descriptionurl'], 'file': i['url'], 'thumb': i.get('thumburl'),
               'w': i['width'], 'h': i['height'], 'licence': short, 'author': m.get('Artist', '')[:120]}


def openverse(words, limit=20):
    for page in (1, 2, 3):
        q = urllib.parse.urlencode({'q': words, 'license': 'cc0,pdm', 'page_size': limit, 'page': page})
        data = json.loads(get('https://api.openverse.org/v1/images/?' + q) or b'{}')
        for r in data.get('results', []):
            yield {'title': r['title'], 'page': r['foreign_landing_url'], 'file': r['url'], 'thumb': r['thumbnail'],
                   'w': r.get('width') or 0, 'h': r.get('height') or 0, 'licence': r['license'], 'author': r.get('creator') or ''}
        if page >= data.get('page_count', 0):
            break
        time.sleep(1)


def sheets(out, hits, columns=7, cell=270):
    rows = 5
    for s in range(0, len(hits), columns * rows):
        part = hits[s:s + columns * rows]
        img = Image.new('RGB', (columns * cell, ((len(part) + columns - 1) // columns) * cell), 'black')
        d = ImageDraw.Draw(img)
        for k, h in enumerate(part):
            raw = get(h['thumb'], 2) if h['thumb'] else None
            x, y = k % columns * cell, k // columns * cell
            if raw:
                try:
                    t = Image.open(io.BytesIO(raw)).convert('RGB')
                    t.thumbnail((cell - 4, cell - 18))
                    img.paste(t, (x, y + 14))
                except Exception:
                    pass
            d.text((x + 2, y + 1), f"{s + k} {h['w']}x{h['h']} {h['title'][:30]}", fill='yellow')
        img.save(out / f'sheet{s // (columns * rows):02d}.jpg', quality=82)
        print('sheet', s // (columns * rows), len(part))


if __name__ == '__main__':
    out = Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    seen, hits = set(), []
    for words in sys.argv[3:]:
        n = 0
        for h in {'commons': commons, 'openverse': openverse}[sys.argv[2]](words):
            if h['file'] in seen or max(h['w'], h['h']) < 1500 and h['w']:
                continue
            seen.add(h['file'])
            hits.append(h)
            n += 1
        print(words, n)
        time.sleep(1)
    (out / 'hits.json').write_text(json.dumps(hits, indent=1), 'utf8')
    sheets(out, hits)

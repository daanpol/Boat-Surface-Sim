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


def commons(words, limit=50, depth=6, more={}):
    """Words, a category ('Category:') or the start of a file name ('Prefix:')."""
    source = ({'generator': 'categorymembers', 'gcmtitle': words, 'gcmtype': 'file', 'gcmlimit': limit} if words.startswith('Category:')
              else {'generator': 'allimages', 'gaiprefix': words[7:], 'gailimit': limit} if words.startswith('Prefix:')
              else {'generator': 'search', 'gsrnamespace': 6, 'gsrsearch': words + ' filetype:bitmap', 'gsrlimit': limit})
    q = urllib.parse.urlencode({'action': 'query', 'format': 'json', **source, **more, 'prop': 'imageinfo',
        'iiprop': 'url|size|extmetadata', 'iiurlwidth': 330,
        'iiextmetadatafilter': 'LicenseShortName|Artist|License|Credit|UsageTerms'})
    for wait in (20, 40, 80, 120):
        data = json.loads(get('https://commons.wikimedia.org/w/api.php?' + q) or b'{"error":1}')
        time.sleep(12)
        if 'error' not in data:
            break
        time.sleep(wait)
    if 'continue' in data and depth and not words.startswith('Prefix:'):
        yield from commons(words, limit, depth - 1, data['continue'])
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


def nasa(words):
    """NASA pictures are public domain unless their page says otherwise."""
    q = urllib.parse.urlencode({'q': words, 'media_type': 'image', 'page_size': 60})
    data = json.loads(get('https://images-api.nasa.gov/search?' + q) or b'{}')
    for r in data.get('collection', {}).get('items', []):
        d, links = r['data'][0], {k['href'].rsplit('~', 1)[-1]: k for k in r.get('links', [])}
        big = links.get('orig.jpg') or links.get('large.jpg')
        if big:
            yield {'title': d['title'], 'page': 'https://images.nasa.gov/details/' + d['nasa_id'], 'file': big['href'],
                   'thumb': (links.get('small.jpg') or links.get('thumb.jpg') or big)['href'], 'w': big.get('width', 0),
                   'h': big.get('height', 0), 'licence': 'NASA media, public domain', 'author': d.get('photographer', d.get('center', ''))}


def wordpress(words):
    """The WordPress photo directory takes CC0 pictures only."""
    for page in (1, 2):
        q = urllib.parse.urlencode({'search': words, 'per_page': 100, 'page': page})
        raw = get('https://wordpress.org/photos/wp-json/wp/v2/photos?' + q, 1 if page > 1 else 3)
        data = json.loads(raw or b'[]')
        for r in data:
            thumb = r.get('photo-thumbnail-url') or ''
            if thumb:
                text = re.sub('<[^>]+>', '', r['content']['rendered'])
                yield {'title': text.strip()[:140], 'page': r['link'], 'file': re.sub(r'-\d+x\d+(?=\.\w+$)', '', thumb),
                       'thumb': thumb, 'w': 0, 'h': 0, 'licence': 'CC0', 'author': str(r['author'])}
        if len(data) < 100:
            break


def sheets(out, hits, columns=7, cell=270):
    rows = 5
    for s in range(0, len(hits), columns * rows):
        part = hits[s:s + columns * rows]
        img = Image.new('RGB', (columns * cell, ((len(part) + columns - 1) // columns) * cell), 'black')
        d = ImageDraw.Draw(img)
        for k, h in enumerate(part):
            raw = get(h['thumb'], 2) if h['thumb'] else None
            time.sleep(1 if 'wikimedia' in (h['thumb'] or '') else 0)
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
        for h in {'commons': commons, 'openverse': openverse, 'nasa': nasa, 'wordpress': wordpress}[sys.argv[2]](words):
            if h['file'] in seen or max(h['w'], h['h']) < 1500 and h['w']:
                continue
            seen.add(h['file'])
            hits.append(h)
            n += 1
        print(words, n, flush=True)
        time.sleep(15 if sys.argv[2] == 'commons' else 1)
    (out / 'hits.json').write_text(json.dumps(hits, indent=1), 'utf8')
    sheets(out, hits)

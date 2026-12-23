"""Build the world files of one place: python tools/geo/build.py keys [--only tiles,bed,trees,lists,chart,world] [--look]"""
import argparse, importlib, json, os, pathlib, sys, time
import numpy as np

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from lib import chart, pack, plants, tiles

REPO = HERE.parent.parent
GEO = pathlib.Path(os.environ.get('KEEL_GEO', 'C:/Claude Scratch/BoatSim/geo'))
PARTS = ('tiles', 'bed', 'trees', 'lists', 'chart', 'world')


def main():
    ask = argparse.ArgumentParser()
    ask.add_argument('place')
    ask.add_argument('--only', default=','.join(PARTS))
    ask.add_argument('--look', action='store_true')
    args = ask.parse_args()
    parts = set(args.only.split(','))
    assert parts <= set(PARTS), f'parts are {PARTS}'

    place = importlib.import_module('places.' + args.place)
    raw, work, look = (GEO / args.place / d for d in ('raw', 'work', 'look'))
    out = REPO / 'assets' / 'world' / args.place
    for folder in (work, look, out):
        folder.mkdir(parents=True, exist_ok=True)
    clock = time.time()

    def say(text):
        print(f'{time.time() - clock:6.0f} s  {text}', flush=True)

    place.prepare(raw, work)
    say('masters ready')
    # Each part leaves its share of world.json and height.bin in the work folder, so one part can be rebuilt alone.
    facts = work / 'facts'
    facts.mkdir(exist_ok=True)

    if 'tiles' in parts:
        chosen = tiles.plan(place)
        say(f'{len(chosen)} tiles, sizes {sorted({int(t[2]) for t in chosen})}')
        listed, sections, atlas, cover = tiles.build(place, chosen)
        np.save(facts / 'tile-heights.npy', np.stack(sections))
        (facts / 'tiles.json').write_text(json.dumps(listed))
        tiles.save_webp(out / 'ortho.webp', atlas, getattr(place, 'ORTHO_QUALITY', 80))
        tiles.save_webp(out / 'cover.webp', cover, 80, alpha_quality=80, exact=True)
        say('tiles written')

    if 'bed' in parts:
        bed = place.bed()
        planes, codec, seen = pack.encode_heights(bed['heights'], *getattr(place, 'BED_STEP', (6, 16)))
        np.save(facts / 'bed-heights.npy', planes)
        np.save(facts / 'bed-shelter.npy', np.clip(bed['shelter'] * 255 + .5, 0, 255).astype(np.uint8))
        (facts / 'bed.json').write_text(json.dumps({**codec, 'shelter': len(bed['shelter']), **{k: bed[k] for k in ('x', 'z', 'span', 'mud') if k in bed}}))
        weed = facts / 'bed-weed.npy'              # floating leaves, 0 to 1 on the cells of the bed
        weed.unlink(missing_ok=True)
        if 'weed' in bed:
            np.save(weed, np.clip(bed['weed'] * 255 + .5, 0, 255).astype(np.uint8))
        tiles.save_webp(out / 'bed.webp', np.clip(bed['kind'][..., :3] * 255 + .5, 0, 255).astype(np.uint8), 80)
        say(f'bed written, largest height error {np.abs(seen - bed["heights"]).max():.3f} m')

    if 'trees' in parts:
        surface = tiles.Surface(json.loads((facts / 'tiles.json').read_text()), np.load(facts / 'tile-heights.npy'))
        say('trees: ' + plants.write(out / 'trees.bin', place.plants(), surface, getattr(place, 'PLANT_Y_STEP', 1),
                                   place.woods() if hasattr(place, 'woods') else None))

    if 'lists' in parts:
        lists = place.lists()
        pack.write_pack(out / 'lists.bin', {'lists': (json.dumps(lists, separators=(',', ':')).encode(), {})})
        say('lists: ' + ', '.join(f'{len(v)} {k}' for k, v in lists.items()))

    if 'chart' in parts:
        chart.write(REPO / 'src' / 'world' / f'{args.place}-chart.js', place)
        say('chart written')

    if parts & {'tiles', 'bed', 'world'}:
        listed = json.loads((facts / 'tiles.json').read_text())
        sections = {f't{i}': (planes, {}) for i, planes in enumerate(np.load(facts / 'tile-heights.npy'))}
        world = {'version': 1, 'id': place.ID, 'title': place.TITLE,
                 'frame': {'crs': place.FRAME.crs, 'origin': list(place.FRAME.origin), 'level': place.LEVEL},
                 'tiles': {'n': tiles.N, 'page': tiles.PAGE, 'margin': tiles.MARGIN, 'cover': tiles.COVER,
                           'across': tiles.ACROSS, 'list': listed},
                 'ground': place.GROUND, 'credits': place.CREDITS, **getattr(place, 'EXTRA', {})}
        if (facts / 'bed.json').exists():
            world['bed'] = json.loads((facts / 'bed.json').read_text())
            sections['bed'] = (np.load(facts / 'bed-heights.npy'), {})
            sections['shelter'] = (np.load(facts / 'bed-shelter.npy'), {})
            if (facts / 'bed-weed.npy').exists():
                sections['weed'] = (np.load(facts / 'bed-weed.npy'), {})
        pack.write_pack(out / 'height.bin', sections)
        (out / 'world.json').write_text(json.dumps(world, separators=(',', ':')), encoding='utf-8')
        say('world.json and height.bin written')

    for f in sorted(out.iterdir()):
        print(f'{f.name:14}{f.stat().st_size / 1024:9.0f} kB')
    print(f'total         {sum(f.stat().st_size for f in out.iterdir()) / 1048576:9.2f} MB')
    if args.look and hasattr(place, 'look'):
        place.look(look, out)


if __name__ == '__main__':
    main()

"""Enlarged crop of a reference photo with pixel rulers, to read marks from. Needs Pillow, runs without Blender.

    python tools/blender/crop.py cat cat2-030 90 640 690 1000 [--scale 3] [--step 50] [--out file.png]

The numbers are pixels of the original file. Aim for crops of 600 to 900 pixels and read to about 2 pixels.
"""
import argparse
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

PHOTOS = Path('C:/ChatGPT/Boat Sim/References/KEEL35')
a = argparse.ArgumentParser(description=__doc__)
a.add_argument('boat')
a.add_argument('key')
a.add_argument('box', type=int, nargs=4)
a.add_argument('--scale', type=float)
a.add_argument('--step', type=int, default=50)
a.add_argument('--out')
args = a.parse_args()
file = next((PHOTOS / args.boat).rglob(args.key + '.*'), None) or next(Path('C:/Claude Scratch/BoatSim/refs', args.boat).rglob(args.key + '.*'), None)
if file is None:
    raise SystemExit(f'no photo {args.key} for {args.boat}')
x0, y0, x1, y1 = args.box
k = args.scale or 1900 / (x1 - x0)
im = Image.open(file).convert('RGB').crop((x0, y0, x1, y1)).resize((round((x1 - x0) * k), round((y1 - y0) * k)), Image.LANCZOS)
d, font = ImageDraw.Draw(im, 'RGBA'), ImageFont.truetype('C:/Windows/Fonts/arialbd.ttf', 17)
style = dict(fill=(255, 40, 0, 255), font=font, stroke_width=2, stroke_fill=(255, 255, 255, 255))
for x in range((x0 // args.step + 1) * args.step, x1, args.step):
    d.line([(x - x0) * k, 0, (x - x0) * k, im.height], fill=(255, 60, 0, 70))
    d.text(((x - x0) * k + 2, 2), str(x), **style)
for y in range((y0 // args.step + 1) * args.step, y1, args.step):
    d.line([0, (y - y0) * k, im.width, (y - y0) * k], fill=(255, 60, 0, 70))
    d.text((2, (y - y0) * k + 1), str(y), **style)
out = Path(args.out or Path(tempfile.gettempdir()) / f'{args.key}-{x0}-{y0}.png')
im.save(out)
print(out, im.size)

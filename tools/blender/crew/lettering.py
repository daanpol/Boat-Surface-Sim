"""Draws lettering and signs as coverage pictures (plain Python with PIL, called by paint.py).

    python lettering.py out.npy '{"kind": "text", "word": "KEEL 42", "font": "bahnschrift"}'
"""
import json
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont

FONTS = {'bahnschrift': 'bahnschrift.ttf', 'arial': 'arialbd.ttf', 'black': 'ariblk.ttf', 'impact': 'impact.ttf',
         'segoe': 'seguibl.ttf', 'mono': 'consolab.ttf'}
HEIGHT, OVER = 192, 3     # Height of capitals in the picture, oversampling


def word(spec):
    font = ImageFont.truetype('C:/Windows/Fonts/' + FONTS[spec.get('font', 'bahnschrift')], int(HEIGHT * OVER * 1.35))
    if spec.get('weight'):
        font.set_variation_by_axes([spec['weight'], 100])
    gap = (spec.get('spacing') or 0) * HEIGHT * OVER
    x, boxes = 0.0, []
    for ch in spec['word']:
        boxes.append((ch, x))
        x += font.getlength(ch) + gap
    im = Image.new('L', (int(x) + 4 * OVER * 20, int(HEIGHT * OVER * 2.2)), 0)
    draw = ImageDraw.Draw(im)
    for ch, at in boxes:
        draw.text((at + 40 * OVER, .3 * HEIGHT * OVER), ch, 255, font)
    if spec.get('slant'):
        k = spec['slant']
        im = im.transform((im.width + int(k * im.height), im.height), Image.AFFINE, (1, k, -k * im.height, 0, 1, 0), Image.BICUBIC)
    return im.crop(im.getbbox())


def main(out, spec):
    im = word(spec)
    im = im.resize((max(1, im.width // OVER), max(1, im.height // OVER)), Image.LANCZOS)
    np.save(out, np.pad(np.asarray(im, np.float32) / 255, 3))


main(sys.argv[1], json.loads(sys.argv[2]))

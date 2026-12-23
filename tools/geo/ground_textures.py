"""The shared close-up maps of the ground: assets/world/ground/detail.webp, 512 px per layer in one row of eight.

Red and green hold the slope of the surface (OpenGL normal x and y), blue the brightness relative to the mean of the layer.
The large colour always comes from the place itself. Sources are CC0 maps of Poly Haven and ambientCG.

    geo/venv/Scripts/python tools/geo/ground_textures.py "G:/My Drive/.../horizon/assets/textures"
"""
import pathlib, sys
import numpy as np
from PIL import Image

SIDE = 512
# name, source folder, metres across the picture (used by src/world/ground-shader.js), contrast of the brightness
LAYERS = [('grass', 'leafy_grass', 1.0), ('litter', 'forest_leaves_04', 1.0), ('asphalt', 'asphalt_02', .8), ('sand', 'ground080', 1.0),
          ('mud', 'brown_mud_02', 1.0), ('limestone', 'rock_face_03', 1.0), ('coral', 'rock051', 1.0), ('gravel', 'gravel033', 1.0)]


def find(folder, *words):
    for f in sorted(folder.iterdir()):
        if f.suffix.lower() in ('.jpg', '.png', '.webp') and any(w in f.stem.lower() for w in words):
            return f
    raise FileNotFoundError(f'{folder}: {words}, has {[f.name for f in folder.iterdir()]}')


def main(root):
    row = np.zeros((SIDE, SIDE * len(LAYERS), 3), np.uint8)
    for i, (name, source, gain) in enumerate(LAYERS):
        folder = pathlib.Path(root) / source
        colour = Image.open(find(folder, 'color', 'diff', 'albedo', 'col')).convert('RGB').resize((SIDE, SIDE), Image.LANCZOS)
        normal = Image.open(find(folder, 'normalgl', 'nor_gl', 'normal', 'nor')).convert('RGB').resize((SIDE, SIDE), Image.LANCZOS)
        c = (np.asarray(colour, np.float32) / 255) ** 2.2 @ np.array([.2126, .7152, .0722], np.float32)
        ratio = np.clip((c / c.mean()) ** gain, 0, 2.4)
        tile = np.asarray(normal).copy()
        tile[..., 2] = np.clip(ratio / 2.4 * 255 + .5, 0, 255)
        row[:, i * SIDE:(i + 1) * SIDE] = tile
        print(name, source, 'mean', c.mean().round(3))
    out = pathlib.Path(__file__).resolve().parents[2] / 'assets/world/ground/detail.webp'
    out.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(row).save(out, 'WEBP', quality=84, method=6)
    print(out, out.stat().st_size // 1024, 'kB')


if __name__ == '__main__':
    main(sys.argv[1])

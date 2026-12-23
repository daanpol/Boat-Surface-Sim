"""The photographs behind the foam and how to look at them straight from above.

Every source is CC0, see downloads/LOG.md and NOTICES. A picture is described by
its lens (35 mm equivalent), the row of the horizon and the height of the camera
above the water. That is enough to map its pixels onto the water plane.
"""
from dataclasses import dataclass
from pathlib import Path
import cv2
import numpy as np
from PIL import Image, ImageOps

Image.MAX_IMAGE_PIXELS = None
SOURCES = Path('C:/Claude Scratch/BoatSim/downloads/foam')


@dataclass(frozen=True)
class Photo:
    file: str
    lens: float            # 35 mm equivalent focal length, by the diagonal
    height: float          # metres above the water
    horizon: float = None  # row of the horizon, share of the picture height
    pitch: float = None    # degrees below the horizon, where no horizon is seen
    author: str = ''


PHOTOS = {
    'zurich': Photo('wporg/2516a55efb.jpg', 23, 5.0, horizon=.352, author='Bigul Malayi'),
    'cliff': Photo('wporg/2446b145bd.jpg', 27, 13., horizon=.365, author='andresper07'),
    'diamond': Photo('wporg/38467d171c.jpg', 24, 88., pitch=90, author='Hardeep Asrani'),
    'rags': Photo('wporg/35268f4bba.jpg', 77, 30., pitch=38, author='Olesja Debrova'),
    'island': Photo('wporg/5286a260cd.jpg', 24, 251., pitch=90, author='Pablo Jimenez'),
    'coast': Photo('wporg/116a26106e.jpg', 24, 121., pitch=90, author='Pablo Jimenez'),
    'raft': Photo('carter/Sea_foam_among_rocks_in_Loddebo_3.jpg', 52, 1.6, pitch=48, author='W.carter'),
    'raft1': Photo('carter/Sea_foam_among_rocks_in_Loddebo_1.jpg', 35, 1.6, pitch=42, author='W.carter'),
    'twins': Photo('wporg/42261fd411.jpg', 27, 2.6, horizon=.425, author='mdburnette'),
    'jetski': Photo('wporg/37623791df.jpg', 22, 25., horizon=.165, author='mdburnette'),
    'beach': Photo('wporg/2696b0e452.jpg', 35, 1.7, horizon=.48, author='Julian Andres Alvarado Alfaro'),
}


def linear(v):
    return np.where(v <= .04045, v / 12.92, ((v + .055) / 1.055) ** 2.4).astype(np.float32)


def upright(photo):
    img = ImageOps.exif_transpose(Image.open(SOURCES / photo.file)).convert('RGB')
    return np.asarray(img)


def from_above(name, x, z, side, pixels, turn=0., rows=None):
    """Square of water with its middle x metres to the right and z metres ahead of
    the camera's foot, linear RGB. For a camera that looks straight down x and z
    count from the middle of the picture. Pixels finer than the photo are not made
    up: 'grain' tells how many of its pixels lie across one of ours."""
    photo = PHOTOS[name]
    img = upright(photo)
    h, w = img.shape[:2]
    f = photo.lens / 43.267 * np.hypot(w, h)
    pitch = np.arctan((h / 2 - photo.horizon * h) / f) if photo.pitch is None else np.radians(photo.pitch)
    rows = rows or pixels
    v, u = np.mgrid[0:rows, 0:pixels].astype(np.float32)
    cell = side / pixels
    a = (u + .5 - pixels / 2) * cell
    b = (rows / 2 - v - .5) * cell
    c, s = np.cos(np.radians(turn)), np.sin(np.radians(turn))
    gx, gz = x + c * a - s * b, z + s * a + c * b
    zc = photo.height * np.sin(pitch) + gz * np.cos(pitch)
    yc = photo.height * np.cos(pitch) - gz * np.sin(pitch)
    px = (w / 2 + f * gx / zc).astype(np.float32)
    py = (h / 2 + f * yc / zc).astype(np.float32)
    grain = np.sqrt(np.abs(np.gradient(px, axis=1) * np.gradient(py, axis=0) - np.gradient(px, axis=0) * np.gradient(py, axis=1)))
    # Average before shrinking, else single drops turn into noise.
    shrink = float(np.median(grain))
    if shrink > 1.4:
        k = 1 / shrink * 1.2
        img = cv2.resize(img, None, fx=k, fy=k, interpolation=cv2.INTER_AREA)
        px, py = (px + .5) * k - .5, (py + .5) * k - .5
    out = cv2.remap(img, px, py, cv2.INTER_CUBIC, borderMode=cv2.BORDER_CONSTANT, borderValue=(255, 0, 255))
    return linear(out.astype(np.float32) / 255), grain


def show(rgb):
    v = np.clip(rgb, 0, 1)
    v = np.where(v <= .0031308, v * 12.92, 1.055 * v ** (1 / 2.4) - .055)
    return Image.fromarray((v * 255 + .5).astype(np.uint8))

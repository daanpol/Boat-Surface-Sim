"""Calibrates the reference photos of the Cigarette 42X: marks.json -> cameras.json.

    node tools/blender/run.mjs tools/blender/fleet/offshore/measure.py

Two things kf.photos does not know: three profile photos of the maker lie in refs/, and in c42-057 (plan) the bow points
right with starboard down.
"""
from pathlib import Path

import numpy as np

import hz
from kf import photos, view

REFS = Path('C:/Claude Scratch/BoatSim/refs/offshore')
_find, _look = view.find_photo, photos._look


def find_photo(boat, key):
    own = REFS / f'{key}.jpg'
    return own if own.exists() else _find(boat, key)


def look(eye, target):
    f = np.asarray(target, float) - eye
    f /= np.linalg.norm(f)
    if abs(f[1]) < .95:
        return _look(eye, target)
    right = np.cross(f, [-1., 0, 0])
    right /= np.linalg.norm(right)
    return np.stack([right, np.cross(f, right), f])


view.find_photo, photos._look = find_photo, look

if __name__ == '__main__':
    hz.scene.reset()
    photos.calibrate('offshore')

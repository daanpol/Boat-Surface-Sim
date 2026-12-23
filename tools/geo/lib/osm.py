"""OpenStreetMap extracts (Overpass JSON with geometry) in the local frame of a place."""
import json
import cv2
import numpy as np
from pyproj import Transformer
from . import raster as R


class Map:
    def __init__(self, file, frame):
        self.frame = frame
        self.turn = Transformer.from_crs(4326, frame.crs, always_xy=True)
        with open(file, encoding='utf-8') as f:
            self.elements = json.load(f)['elements']

    def points(self, geometry):
        x, z = self.frame.local(*self.turn.transform([p['lon'] for p in geometry], [p['lat'] for p in geometry]))
        return np.stack([x, z], 1)

    def shapes(self, want):
        """(tags, points, closed) of every way, and of the outer rings of every relation, whose tags `want` accepts."""
        for e in self.elements:
            tags = e.get('tags', {})
            if not want(tags):
                continue
            if e['type'] == 'node':
                yield tags, self.points([e]), False
            for part in ([e] if e['type'] == 'way' else [m for m in e.get('members', []) if m.get('role') == 'outer']):
                if 'geometry' in part:
                    p = self.points([q for q in part['geometry'] if q])
                    closed = len(p) > 3 and np.allclose(p[0], p[-1])
                    yield tags, p[:-1] if closed else p, closed


def fill(grid, polygons, value=1):
    """Paint polygons into a grid with sub-pixel corners."""
    for p in polygons:
        r, c = grid.index(p[:, 0], p[:, 1])
        cv2.fillPoly(grid.data, [np.round(np.stack([c, r], 1) * 16).astype(np.int32)], value, shift=4)
    return grid


def stroke(grid, lines, value=1):
    """Paint (points, width in metres) into a grid."""
    for p, width in lines:
        r, c = grid.index(p[:, 0], p[:, 1])
        cv2.polylines(grid.data, [np.round(np.stack([c, r], 1) * 16).astype(np.int32)], False, value,
                      max(1, int(round(width / grid.cell))), cv2.LINE_8, 4)
    return grid


def mask(rect, cell):
    return R.empty(rect, cell, np.uint8)

"""Raster files that share the grid of the place, held in memory as halving pyramids.

Tiles ask for the same few files hundreds of times at very different cell sizes. Reading the matching level of a
pyramid takes milliseconds, a fresh resampling of a 100 MB file takes seconds.
"""
import threading
import cv2
import numpy as np
import rasterio

cv2.setNumThreads(2)


class Layer:
    """rect of the file in the local frame, levels[k] = (values float32 [h,w,b], share of valid cells [h,w])"""

    def __init__(self, file, frame, bands=(1,), valid=np.isfinite, scale=1.):
        self.file, self.bands, self.valid, self.scale, self.lock, self.levels = file, bands, valid, scale, threading.Lock(), None
        with rasterio.open(file) as src:
            b = src.bounds
            self.res = src.res[0]
            self.rect = b.left - frame.origin[0], frame.origin[1] - b.top, b.right - frame.origin[0], frame.origin[1] - b.bottom

    def load(self):
        with self.lock:
            if self.levels is None:
                with rasterio.open(self.file) as src:
                    v = np.moveaxis(src.read(self.bands), 0, 2)
                ok = self.valid(v).all(2)
                v = np.where(ok[..., None], v, 0).astype(np.float32) * self.scale
                levels = [(v, ok.astype(np.float32))]
                while min(levels[-1][1].shape) > 64:
                    v, w = levels[-1]
                    h2, w2 = v.shape[0] // 2 * 2, v.shape[1] // 2 * 2
                    size = (w2 // 2, h2 // 2)
                    share = cv2.resize(w[:h2, :w2], size, interpolation=cv2.INTER_AREA)
                    total = cv2.resize(v[:h2, :w2] * w[:h2, :w2, None], size, interpolation=cv2.INTER_AREA)
                    levels.append(((total if total.ndim == 3 else total[..., None]) / np.maximum(share, 1e-6)[..., None], share))
                self.levels = levels
        return self.levels

    def touches(self, rect):
        a, b = self.rect, rect
        return a[0] < b[2] and b[0] < a[2] and a[1] < b[3] and b[1] < a[3]

    def read(self, rect, cell):
        """(values [h, w, bands], valid [h, w]) on the cells of a rectangle."""
        h, w = round((rect[3] - rect[1]) / cell), round((rect[2] - rect[0]) / cell)
        if not self.touches(rect):
            return np.zeros((h, w, len(self.bands)), np.float32), np.zeros((h, w), bool)
        levels = self.load()
        k = int(np.clip(np.floor(np.log2(max(cell / self.res, 1)) + .3), 0, len(levels) - 1))
        v, share = levels[k]
        res = self.res * 2 ** k
        x = ((rect[0] + (np.arange(w) + .5) * cell - self.rect[0]) / res - .5).astype(np.float32)
        z = ((rect[1] + (np.arange(h) + .5) * cell - self.rect[1]) / res - .5).astype(np.float32)
        mx, mz = np.meshgrid(x, z)
        ask = dict(interpolation=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=0)
        weight = cv2.remap(share, mx, mz, **ask)
        out = cv2.remap(v * share[..., None], mx, mz, **ask).reshape(h, w, -1)
        return out / np.maximum(weight, 1e-6)[..., None], weight > .5


def stack(layers, rect, cell, fill=0.):
    """The first valid value of several layers, in their order."""
    out, seen = None, None
    for layer in layers:
        if seen is not None and seen.all():
            break
        if not layer.touches(rect):
            continue
        v, ok = layer.read(rect, cell)
        if out is None:
            out, seen = np.where(ok[..., None], v, fill), ok
        else:
            new = ok & ~seen
            out[new] = v[new]
            seen |= new
    if out is None:
        h, w = round((rect[3] - rect[1]) / cell), round((rect[2] - rect[0]) / cell)
        return np.full((h, w, len(layers[0].bands)), fill, np.float32), np.zeros((h, w), bool)
    return out.astype(np.float32), seen

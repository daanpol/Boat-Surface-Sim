"""Rasters in the local frame of a place.

Local frame: x east, z south, metres, origin = `origin` in the projected grid of the sources.
A Grid keeps its samples on cell centres, row 0 in the north, like every image.
"""
from dataclasses import dataclass, replace
import numpy as np
import rasterio
from rasterio.enums import Resampling
from rasterio.transform import from_origin
from rasterio.warp import reproject
from scipy import ndimage as nd


@dataclass
class Frame:
    crs: str
    origin: tuple          # easting, northing of the local 0, 0

    def local(self, e, n):
        return np.asarray(e) - self.origin[0], self.origin[1] - np.asarray(n)

    def box(self, x0, z0, x1, z1):
        """west, south, east, north of a local rectangle"""
        e, n = self.origin
        return e + x0, n - z1, e + x1, n - z0


@dataclass
class Grid:
    x: float               # west edge
    z: float               # north edge
    cell: float
    data: np.ndarray       # [row, column] or [row, column, band]

    @property
    def shape(self):
        return self.data.shape[:2]

    @property
    def rect(self):
        h, w = self.shape
        return self.x, self.z, self.x + w * self.cell, self.z + h * self.cell

    def like(self, data):
        return replace(self, data=data)

    def index(self, x, z):
        """Fractional row and column of local points."""
        return (np.asarray(z) - self.z) / self.cell - .5, (np.asarray(x) - self.x) / self.cell - .5

    def sample(self, x, z, order=1):
        r, c = self.index(x, z)
        r, c = np.broadcast_arrays(r, c)
        at = np.stack([r.ravel(), c.ravel()])
        d = self.data
        if d.ndim == 2:
            return nd.map_coordinates(d, at, order=order, mode='nearest', prefilter=order > 1).reshape(r.shape)
        return np.stack([nd.map_coordinates(d[..., k], at, order=order, mode='nearest', prefilter=order > 1)
                         for k in range(d.shape[2])], -1).reshape(r.shape + (d.shape[2],))

    def centres(self):
        h, w = self.shape
        return self.x + (np.arange(w) + .5) * self.cell, self.z + (np.arange(h) + .5) * self.cell

    def window(self, x0, z0, x1, z1):
        """The cells of a rectangle, clipped to the grid."""
        c0, r0 = max(0, int(np.floor((x0 - self.x) / self.cell))), max(0, int(np.floor((z0 - self.z) / self.cell)))
        c1, r1 = int(np.ceil((x1 - self.x) / self.cell)), int(np.ceil((z1 - self.z) / self.cell))
        return Grid(self.x + c0 * self.cell, self.z + r0 * self.cell, self.cell, self.data[r0:max(r0, r1), c0:max(c0, c1)])


def empty(rect, cell, dtype=np.float32, bands=0, fill=0):
    x0, z0, x1, z1 = rect
    h, w = round((z1 - z0) / cell), round((x1 - x0) / cell)
    return Grid(x0, z0, cell, np.full((h, w, bands) if bands else (h, w), fill, dtype))


def read(file, frame, rect, cell, bands=(1,), crs=None, how=Resampling.average, nodata=None, fill=np.nan):
    """Resample a raster file into the local frame. NAD83 and WGS84 grids count as the same grid."""
    out = empty(rect, cell, np.float32, len(bands), fill)
    west, south, east, north = frame.box(*rect)
    with rasterio.open(file) as src:
        nodata = src.nodata if nodata is None else nodata
        if cell < src.res[0] and how is Resampling.average and src.crs.is_projected:
            how = Resampling.bilinear
        for k, band in enumerate(bands):
            layer = np.full(out.shape, fill, np.float32)
            reproject(rasterio.band(src, band), layer, src_crs=crs or src.crs, dst_crs=frame.crs,
                      dst_transform=from_origin(west, north, cell, cell), resampling=how,
                      src_nodata=nodata, dst_nodata=fill, num_threads=4)
            out.data[..., k] = layer
    if len(bands) == 1:
        out.data = out.data[..., 0]
    return out


def fill_nearest(a, valid):
    """Give every invalid cell the value of the nearest valid one."""
    where = nd.distance_transform_edt(~valid, return_distances=False, return_indices=True)
    return a[tuple(where)]


def blur(a, sigma):
    """Gaussian blur of one or more bands, on float32."""
    a = a.astype(np.float32, copy=False)
    return nd.gaussian_filter(a, (sigma, sigma) + (0,) * (a.ndim - 2), truncate=3)


def blur_masked(a, weight, sigma):
    """Mean of the weighted cells around each cell; falls back to wide means where there are none."""
    w = weight.astype(np.float32)
    ww = w[..., None] if a.ndim == 3 else w
    top, bottom = blur(a * ww, sigma), blur(w, sigma)
    return top / np.maximum(bottom[..., None] if a.ndim == 3 else bottom, 1e-6), bottom


def smoothstep(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def shrink(a, k):
    """Mean over k x k blocks."""
    h, w = a.shape[0] // k * k, a.shape[1] // k * k
    a = a[:h, :w]
    return a.reshape((h // k, k, w // k, k) + a.shape[2:]).mean((1, 3))


def to_linear(srgb8):
    c = np.asarray(srgb8, np.float32) / 255
    return np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4).astype(np.float32)


def to_srgb8(linear):
    c = np.clip(linear, 0, 1)
    return np.clip(np.where(c <= .0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - .055) * 255 + .5, 0, 255).astype(np.uint8)

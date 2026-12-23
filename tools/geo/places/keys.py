"""Florida Keys: Marathon, Pigeon Key and the Seven Mile Bridge."""
import numpy as np
from rasterio.enums import Resampling
from lib import raster as R

ID = 'keys'
# UTM 17N on NAD83, the grid of the lidar and of the aerial photos. The origin
# is the middle of the start line, just past the official turn mark 5.
FRAME = R.Frame('EPSG:26917', (485760.0, 2733470.0))
SEA_LEVEL = -.251            # NAVD88 height of mean sea level, NOAA station 8723970 Vaca Key
BED = (-4608.0, -2880.0, 3584.0, 5312.0)          # the square of the sea bed, 8192 m


def heights(rect, cell, raw):
    """Ground and sea bed above mean sea level: 1 m lidar, NOAA CUDEM where the laser saw no bottom."""
    lidar = R.read(raw / 'ngs2019_topobathy_1m_navd88.tif', FRAME, rect, cell, crs=FRAME.crs)
    model = R.read(raw / 'cudem_ncei19_navd88.tif', FRAME, rect, cell, crs='EPSG:4269', how=Resampling.bilinear)
    seen = np.isfinite(lidar.data)
    gap = np.where(seen, lidar.data - model.data, 0)
    # Carry the small difference at the rim of a gap into it, then let it fade.
    shift, near = R.blur_masked(gap, seen & np.isfinite(model.data), 12 / cell)
    fill = model.data + shift * np.clip(near * 4, 0, 1)
    z = np.where(seen, lidar.data, fill)
    ok = np.isfinite(z)
    if not ok.all():
        z = R.fill_nearest(np.where(ok, z, 0), ok)
    return lidar.like((z - SEA_LEVEL).astype(np.float32))

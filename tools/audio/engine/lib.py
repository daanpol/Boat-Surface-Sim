"""Measuring tools for engine sounds: loading, spectrograms, speed tracking, order maps.

Used by the scripts beside it to compare KEEL's engine voices with recordings.
Needs numpy, scipy, soundfile, Pillow and, for the sound track of a video, av.
"""
from pathlib import Path
import numpy as np
from scipy import signal
import soundfile as sf
from PIL import Image, ImageDraw, ImageFont

DOWNLOADS = Path('C:/Claude Scratch/BoatSim/downloads/sound')
SHOTS = Path('C:/Claude Scratch/BoatSim/shots/sound-engine')
RATE = 48000


def recording(number, start=0.0, seconds=None):
    """One of the numbered field recordings (design/sound.md, section 1), mono at 48 kHz.

    Decoded once and kept, because seeking in an Ogg file is very slow."""
    kept = SHOTS/'cache'/f'{number:02d}.npy'
    if not kept.exists():
        file = next(f for f in (DOWNLOADS/f'{number:02d}').iterdir() if f.is_file())
        x, sr = video_sound(file) if file.suffix == '.mp4' else sf.read(str(file), always_2d=True)
        x = x.mean(axis=1)
        if sr != RATE:
            g = np.gcd(sr, RATE)
            x = signal.resample_poly(x, RATE//g, sr//g)
        kept.parent.mkdir(parents=True, exist_ok=True)
        np.save(kept, x.astype(np.float32))
    x = np.load(kept, mmap_mode='r')
    return np.array(x[int(start*RATE):None if seconds is None else int((start+seconds)*RATE)], dtype=np.float64)


def video_sound(file):
    import av
    with av.open(str(file)) as c:
        frames = [f.to_ndarray() for f in c.decode(audio=0)]
        sr = c.streams.audio[0].rate
    return np.concatenate(frames, axis=1).T.astype(np.float64), sr


def load(path, mono=True):
    x, sr = sf.read(str(path), always_2d=True)
    return (x.mean(axis=1) if mono else x), sr


# ---------------------------------------------------------------- pictures

def _palette():
    stops = [(0, (6, 6, 18)), (.18, (43, 15, 84)), (.38, (124, 29, 109)), (.58, (212, 72, 66)),
             (.78, (251, 157, 40)), (1, (252, 253, 200))]
    t = np.linspace(0, 1, 256)
    return np.stack([np.interp(t, [s[0] for s in stops], [s[1][c] for s in stops]) for c in range(3)], 1).astype(np.uint8)


PALETTE = _palette()
try:
    FONT = ImageFont.truetype('arial.ttf', 13)
    BOLD = ImageFont.truetype('arialbd.ttf', 14)
except OSError:
    FONT = BOLD = ImageFont.load_default()


def heat(z, lo, hi):
    return PALETTE[np.clip((z-lo)/(hi-lo)*255, 0, 255).astype(np.uint8)]


def spectrum_image(x, sr, width=1200, height=360, fmin=20, fmax=20000, span=80, win=4096, log=True, top=None):
    """Spectrogram as an RGB array, frequency upwards. dB relative to `top` (default: the 99.9 percentile)."""
    hop = max(1, len(x)//width)
    f, _, s = signal.stft(x, sr, nperseg=win, noverlap=win-min(hop, win//2) if hop < win else 0, padded=True, boundary='zeros')
    db = 20*np.log10(np.abs(s)+1e-9)
    # A tilt of 3 dB per octave keeps the top end visible, as on a pink-noise scale.
    if log:
        db += 10*np.log10(np.maximum(f, fmin)/1000)[:, None]
    grid = np.geomspace(fmin, min(fmax, sr/2*.999), height) if log else np.linspace(fmin, min(fmax, sr/2*.999), height)
    row = np.interp(grid, f, np.arange(len(f)))
    i = np.floor(row).astype(int)
    a = (row-i)[:, None]
    # Take the maximum over the bins that fall into one picture row, so narrow lines stay visible.
    edges = np.interp(np.append(grid, grid[-1]*(grid[-1]/grid[-2] if log else 1)), f, np.arange(len(f)))
    out = np.empty((height, db.shape[1]))
    for r in range(height):
        lo, hi = int(edges[r]), int(np.ceil(edges[r+1]))+1
        out[r] = db[lo:hi].max(axis=0) if hi-lo > 2 else (db[i[r]]*(1-a[r])+db[min(i[r]+1, len(f)-1)]*a[r])
    col = np.linspace(0, db.shape[1]-1, width).astype(int)
    out = out[::-1][:, col]
    top = np.percentile(out, 99.9) if top is None else top
    return heat(out, top-span, top), top


def panel(x, sr, title, width=1200, height=340, fmin=20, fmax=20000, log=True, win=4096, span=80, t0=0.0, marks=(), top=None):
    pic, _ = spectrum_image(x, sr, width, height, fmin, fmax, span, win, log, top)
    im = Image.new('RGB', (width+64, height+46), (18, 20, 24))
    im.paste(Image.fromarray(pic), (56, 22))
    d = ImageDraw.Draw(im)
    d.text((56, 3), title, font=BOLD, fill=(240, 240, 240))
    hi = min(fmax, sr/2*.999)
    ticks = [30, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000] if log else np.arange(0, hi, 10**np.floor(np.log10(hi))/2)
    for v in ticks:
        if not fmin <= v <= hi:
            continue
        y = (1-np.log(v/fmin)/np.log(hi/fmin) if log else 1-(v-fmin)/(hi-fmin))*height+22
        d.line([(50, y), (56, y)], fill=(180, 180, 180))
        d.text((4, y-8), f'{v/1000:g}k' if v >= 1000 else f'{v:g}', font=FONT, fill=(190, 190, 190))
    length = len(x)/sr
    step = next(s for s in (.05, .1, .2, .5, 1, 2, 5, 10, 20, 30, 60, 120) if length/s <= 16)
    for k in range(int(length/step)+1):
        u = 56+k*step/length*width
        d.line([(u, height+22), (u, height+27)], fill=(180, 180, 180))
        d.text((u-8, height+28), f'{t0+k*step:g}', font=FONT, fill=(190, 190, 190))
    for t, text in marks:
        u = 56+(t-t0)/length*width
        d.line([(u, 22), (u, height+22)], fill=(90, 220, 220))
        d.text((u+3, 24), text, font=FONT, fill=(120, 240, 240))
    return im


def curves(series, title, width=1200, height=340, xlog=True, xlim=(20, 20000), ylim=(-90, 0), ylabel='dB', names=()):
    """Line plot: series is a list of (x, y, colour)."""
    im = Image.new('RGB', (width+64, height+46), (18, 20, 24))
    d = ImageDraw.Draw(im)
    d.text((56, 3), title, font=BOLD, fill=(240, 240, 240))
    px = lambda v: 56+(np.log(v/xlim[0])/np.log(xlim[1]/xlim[0]) if xlog else (v-xlim[0])/(xlim[1]-xlim[0]))*width
    py = lambda v: 22+(1-(v-ylim[0])/(ylim[1]-ylim[0]))*height
    ticks = [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000] if xlog else np.linspace(*xlim, 13)
    for v in ticks:
        if xlim[0] <= v <= xlim[1]:
            d.line([(px(v), 22), (px(v), height+22)], fill=(48, 52, 60))
            d.text((px(v)-10, height+28), f'{v/1000:g}k' if v >= 1000 else f'{v:.3g}', font=FONT, fill=(190, 190, 190))
    step = next(s for s in (.05, .1, .2, .5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000) if (ylim[1]-ylim[0])/s <= 12)
    for v in np.arange(np.ceil(ylim[0]/step)*step, ylim[1]+1e-9, step):
        d.line([(56, py(v)), (width+56, py(v))], fill=(48, 52, 60))
        d.text((4, py(v)-8), f'{v:g}', font=FONT, fill=(190, 190, 190))
    for k, (x, y, colour) in enumerate(series):
        x, y = np.asarray(x, float), np.asarray(y, float)
        ok = (x >= xlim[0]) & (x <= xlim[1]) & np.isfinite(y)
        points = [(float(px(a)), float(np.clip(py(b), 22, height+22))) for a, b in zip(x[ok], y[ok])]
        if len(points) > 1:
            d.line(points, fill=colour, width=2)
        if k < len(names):
            d.text((66+(k % 6)*195, 26+16*(k//6)), names[k], font=FONT, fill=colour)
    return im


def stack(images, path):
    w, h = max(i.width for i in images), sum(i.height for i in images)
    out = Image.new('RGB', (w, h), (18, 20, 24))
    y = 0
    for i in images:
        out.paste(i, (0, y))
        y += i.height
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    out.save(path)
    return path


# ---------------------------------------------------------------- measures

def octave_bands(x, sr, per=3, fmin=25, fmax=20000):
    """Energy per third-octave band in dB (0 dB = rms 1)."""
    f, p = signal.welch(x, sr, nperseg=min(len(x), 16384), noverlap=None)
    df = f[1]-f[0]
    centres = 1000*2**(np.arange(np.ceil(per*np.log2(fmin/1000)), np.floor(per*np.log2(min(fmax, sr/2.3)/1000))+1)/per)
    out = []
    for c in centres:
        lo, hi = c*2**(-.5/per), c*2**(.5/per)
        k = (f >= lo) & (f < hi)
        out.append(p[k].sum()*df if k.any() else np.interp(c, f, p)*(hi-lo))
    return centres, 10*np.log10(np.array(out)+1e-20)


def floor_of(db, width):
    """Slowly varying background of each row: medians of blocks, joined by straight lines."""
    width = min(width, db.shape[1]//2)
    n = db.shape[1]//width
    m = np.median(db[:, :n*width].reshape(len(db), n, width), axis=2)
    at = (np.arange(n)+.5)*width
    x = np.arange(db.shape[1])
    return np.array([np.interp(x, at, row) for row in m])


def track(x, sr, lo, hi, orders, hop=.02, win=.12, smooth=8.0, weights=None, fmax=6000):
    """Follow the shaft speed (Hz) of an engine through a recording.

    A comb of the given orders is laid over the whitened spectrum of each
    frame. The best path through the frames may move by `smooth` percent per
    frame at most. Returns times, frequency in Hz and the comb strength."""
    n, h = int(win*sr), int(hop*sr)
    size = int(2**np.ceil(np.log2(n))*4)
    w = signal.windows.hann(n)
    frames = np.lib.stride_tricks.sliding_window_view(np.pad(x, (n//2, n//2)), n)[::h]*w
    spec = np.abs(np.fft.rfft(frames, size, axis=1))
    f = np.fft.rfftfreq(size, 1/sr)
    spec = spec[:, f < fmax]
    f = f[f < fmax]
    # Whiten with a coarse running median, so that a resonance does not outvote the comb.
    db = np.log(spec+1e-9)
    db -= floor_of(db, max(3, int(6*lo/f[1])))
    db = np.clip(db, -.5, 2.5)
    grid = np.geomspace(lo, hi, int(np.log(hi/lo)/np.log(1.004))+1)
    score = np.zeros((len(db), len(grid)))
    weights = np.ones(len(orders)) if weights is None else np.asarray(weights, float)
    for o, g in zip(orders, weights):
        idx = grid*o/f[1]
        ok = idx < len(f)-1
        i = idx[ok].astype(int)
        a = idx[ok]-i
        score[:, ok] += g*(db[:, i]*(1-a)+db[:, i+1]*a)
    reach = max(1, int(smooth/100/np.log(1.004)))
    cost = np.full_like(score, -1e9)
    back = np.zeros(score.shape, int)
    cost[0] = score[0]
    offsets = np.arange(-reach, reach+1)
    penalty = .15*weights.sum()*(offsets/reach)**2
    for t in range(1, len(score)):
        best = np.full(len(grid), -1e9)
        arg = np.zeros(len(grid), int)
        for o, p in zip(offsets, penalty):
            prev = np.full(len(grid), -1e9)
            if o >= 0:
                prev[o:] = cost[t-1][:len(grid)-o]
            else:
                prev[:o] = cost[t-1][-o:]
            better = prev-p > best
            best[better] = (prev-p)[better]
            arg[better] = o
        cost[t] = best+score[t]
        back[t] = arg
    path = np.zeros(len(score), int)
    path[-1] = cost[-1].argmax()
    for t in range(len(score)-1, 0, -1):
        path[t-1] = path[t]-back[t][path[t]]
    return np.arange(len(score))*hop, grid[path], score[np.arange(len(score)), path]/weights.sum()


def order_map(x, sr, times, hz, max_order=24, per=16, revs=16, hop=.05):
    """Amplitude (dB) against engine order over time. Resamples the sound to a constant angle step."""
    t = np.arange(len(x))/sr
    phase = np.cumsum(np.interp(t, times, hz))/sr
    steps = max(4*max_order, 256)
    grid = np.arange(0, phase[-1], 1/steps)
    y = np.interp(np.interp(grid, phase, t), t, x)
    n = revs*steps
    starts = np.clip((np.interp(np.arange(0, t[-1], hop), t, phase)*steps).astype(int)-n//2, 0, max(0, len(y)-n))
    w = signal.windows.hann(n)
    pad = n*max(1, per//revs)
    out = np.array([np.abs(np.fft.rfft(y[s:s+n]*w, pad)) if s+n <= len(y) else np.zeros(pad//2+1) for s in starts])
    o = np.fft.rfftfreq(pad, 1/steps)
    k = o <= max_order
    return o[k], 20*np.log10(out[:, k]*2/w.sum()+1e-9), starts/steps


def harmonic_noise(x, sr, times, hz, step=.5, bands=((40, 200), (200, 800), (800, 2500), (2500, 8000), (8000, 18000)), revs=24):
    """Tonal to noise ratio in dB per band.

    The sound is resampled to constant angle and cut into blocks of `revs`
    turns. The noise is the level midway between the lines at multiples of
    `step` orders, spread over the whole band; what is left is tonal."""
    t = np.arange(len(x))/sr
    phase = np.cumsum(np.interp(t, times, hz))/sr
    mean = np.mean(np.interp(t, times, hz))
    steps = int(2.2*sr/2/mean)
    grid = np.arange(0, phase[-1], 1/steps)
    y = np.interp(np.interp(grid, phase, t), t, x)
    n = revs*steps
    if len(y) < n:
        return [np.nan]*len(bands)
    w = signal.windows.hann(n)
    p = np.mean([np.abs(np.fft.rfft(y[s:s+n]*w))**2 for s in range(0, len(y)-n+1, n//2)], axis=0)
    per = int(step*revs)
    out = []
    for lo, hi in bands:
        first, last = int(np.ceil(lo/mean/step)), int(np.floor(hi/mean/step))
        if last <= first:
            out.append(np.nan)
            continue
        lines = np.arange(max(1, first), last)*per
        tone = sum(p[lines+d] for d in (-1, 0, 1)).sum()
        gap = np.concatenate([p[lines+d] for d in range(per//2-1, per//2+2)]).mean()
        noise = gap*per*len(lines)
        out.append(10*np.log10(max(tone-3*gap*len(lines), noise*1e-3)/noise))
    return out


def crest(x, block):
    n = len(x)//block
    y = x[:n*block].reshape(n, block)
    return 20*np.log10(np.median(np.abs(y).max(axis=1)/(np.sqrt((y**2).mean(axis=1))+1e-12)))


def centroid(x, sr, fmin=40):
    f, p = signal.welch(x, sr, nperseg=8192)
    k = f > fmin
    a = np.sqrt(p[k])
    return (f[k]*a).sum()/a.sum()


def modulation(x, sr, band=(500, 6000), rate=2000):
    """Spectrum of the envelope of a band: how strongly the noise breathes with the engine."""
    y = signal.sosfiltfilt(signal.butter(4, band, 'bandpass', fs=sr, output='sos'), x)
    e = np.abs(signal.hilbert(y))
    e = signal.resample_poly(e, rate, sr)
    e /= e.mean()
    f, p = signal.welch(e-1, rate, nperseg=min(len(e), 4096))
    return f, np.sqrt(p*(f[1]-f[0])*2)

"""Measure and draw sound files. The builders of the KEEL sound cannot listen,
so every render is judged with these numbers and pictures.

  python tools/audio/meter.py table a.wav b.ogg@12-20 ...
  python tools/audio/meter.py draw out.png a.wav b.ogg@12-20 ...
  python tools/audio/meter.py bands a.wav b.wav ...

name@from-to picks a time range in seconds. Needs numpy, scipy, soundfile, PIL.
"""
import sys
from pathlib import Path
import numpy as np
from scipy import fft, signal
import soundfile as sf

EPS = 1e-12
db = lambda x: 20*np.log10(np.maximum(np.abs(x), EPS))
db10 = lambda x: 10*np.log10(np.maximum(x, EPS))


def load(spec):
    name, _, span = str(spec).partition('@')
    with sf.SoundFile(name) as f:
        rate = f.samplerate
        a, b = (float(v) if v else None for v in (span.split('-')+[''])[:2]) if span else (None, None)
        start = round((a or 0)*rate)
        f.seek(start)
        x = f.read(-1 if b is None else round(b*rate)-start, always_2d=True)
    return x, rate


def k_weight(x, rate):
    """ITU-R BS.1770-4 pre-filter for any sample rate."""
    def shelf(f0, gain, q):
        k = np.tan(np.pi*f0/rate); vh = 10**(gain/20); vb = vh**.4996667741545416
        a0 = 1+k/q+k*k
        return [(vh+vb*k/q+k*k)/a0, 2*(k*k-vh)/a0, (vh-vb*k/q+k*k)/a0], [1, 2*(k*k-1)/a0, (1-k/q+k*k)/a0]
    def high(f0, q):
        k = np.tan(np.pi*f0/rate); a0 = 1+k/q+k*k
        return [1, -2, 1], [1, 2*(k*k-1)/a0, (1-k/q+k*k)/a0]
    y = signal.lfilter(*shelf(1681.974450955533, 3.999843853973347, .7071752369554196), x, axis=0)
    return signal.lfilter(*high(38.13547087602444, .5003270373238773), y, axis=0)


def block_loudness(x, rate, window=.4, hop=.1):
    y = k_weight(x, rate)**2
    n, h = round(window*rate), round(hop*rate)
    total = np.concatenate([[0], np.cumsum(y.sum(axis=1))])
    starts = np.arange(0, max(1, len(y)-n+1), h)
    ends = np.minimum(starts+n, len(y))
    power = (total[ends]-total[starts])/n
    # A mono file plays on both speakers.
    if x.shape[1] == 1:
        power = power*2
    return starts/rate+window/2, -.691+db10(power)


def loudness(x, rate):
    _, blocks = block_loudness(x, rate)
    keep = blocks[blocks > -70]
    if not len(keep):
        return -np.inf
    gate = db10(np.mean(10**(keep/10)))-10
    return db10(np.mean(10**(keep[keep > gate]/10)))


def loudness_range(x, rate):
    _, blocks = block_loudness(x, rate, 3, 1)
    keep = blocks[blocks > -70]
    if len(keep) < 2:
        return 0
    keep = keep[keep > db10(np.mean(10**(keep/10)))-20]
    return np.percentile(keep, 95)-np.percentile(keep, 10)


def true_peak(x, rate):
    up = signal.resample_poly(x, 4, 1, axis=0)
    return db(np.max(np.abs(up)))


THIRDS = np.array([25*2**(i/3) for i in range(30)])


def thirds(x, rate):
    """Mean power per third-octave band, dB."""
    n = 1 << 14
    f, p = signal.welch(x.mean(axis=1) if x.ndim > 1 else x, rate, nperseg=min(n, len(x)), noverlap=min(n, len(x))//2)
    out = []
    for c in THIRDS:
        m = (f >= c*2**(-1/6)) & (f < c*2**(1/6))
        out.append(db10(np.sum(p[m])*(f[1]-f[0])) if m.any() else -120)
    return np.array(out)


def width(x):
    if x.shape[1] < 2:
        return 0
    mid, side = x[:, 0]+x[:, 1], x[:, 0]-x[:, 1]
    return np.sqrt(np.mean(side**2)/max(EPS, np.mean(mid**2)))


def centroid(x, rate):
    b = 10**(thirds(x, rate)/10)
    return 2**(np.sum(np.log2(THIRDS)*b)/np.sum(b))


def modulation(x, rate):
    """Share of envelope movement at 0.5 to 4, 4 to 16 and 16 to 60 Hz, relative to the mean level."""
    m = x.mean(axis=1)
    step = max(1, round(rate/400))
    env = np.sqrt(np.convolve(m*m, np.ones(step)/step, 'same')[::step]+EPS)
    fs = rate/step
    e = env/np.mean(env)-1
    f, p = signal.welch(e, fs, nperseg=min(len(e), 2048))
    df = f[1]-f[0]
    return [float(np.sqrt(np.sum(p[(f >= a) & (f < b)])*df)) for a, b in ((.5, 4), (4, 16), (16, 60))]


def row(spec):
    x, rate = load(spec)
    rms = np.sqrt(np.mean(x**2))
    peak = np.max(np.abs(x))
    a, b, c = modulation(x, rate)
    return dict(name=Path(str(spec)).name, s=len(x)/rate, rate=rate, lufs=loudness(x, rate), lra=loudness_range(x, rate),
                peak=true_peak(x, rate), crest=db(peak)-db(rms), width=width(x), centre=centroid(x, rate), mod=(a, b, c))


def table(specs):
    print(f"{'file':44} {'s':>6} {'LUFS':>6} {'LRA':>5} {'dBTP':>6} {'crest':>5} {'width':>5} {'Hz':>6}  modulation .5-4 4-16 16-60")
    for s in specs:
        r = row(s)
        print(f"{r['name'][-44:]:44} {r['s']:6.1f} {r['lufs']:6.1f} {r['lra']:5.1f} {r['peak']:6.1f} {r['crest']:5.1f} "
              f"{r['width']:5.2f} {r['centre']:6.0f}  {r['mod'][0]:.2f} {r['mod'][1]:.2f} {r['mod'][2]:.2f}")


def bands(specs):
    rows = []
    for s in specs:
        x, rate = load(s)
        b = thirds(x, rate)
        rows.append(b-db10(np.sum(10**(b/10))))
    print('Hz    '+' '.join(Path(str(s)).name[-12:].rjust(12) for s in specs))
    for i, f in enumerate(THIRDS):
        print(f'{f:6.0f}'+' '.join(f'{r[i]:12.1f}' for r in rows))


# Pictures

def palette():
    stops = [(0, (4, 4, 12)), (.25, (38, 15, 90)), (.5, (150, 35, 105)), (.72, (235, 95, 50)), (.88, (252, 190, 70)), (1, (255, 255, 235))]
    t = np.linspace(0, 1, 256)
    return np.stack([np.interp(t, [s[0] for s in stops], [s[1][c] for s in stops]) for c in range(3)], axis=1).astype(np.uint8)


def spectrogram(x, rate, columns, rows, lo=20, hi=20000, floor=-75):
    """Log-frequency picture, long windows below 300 Hz and short ones above 2 kHz."""
    x = x.mean(axis=1)
    edges = np.geomspace(lo, hi, rows)
    out = np.full((rows, columns), -200.)
    centres = (np.arange(columns)+.5)*len(x)/columns
    x = x.astype(np.float32)
    for n, a, b in ((8192, 0, 300), (2048, 300, 2500), (512, 2500, 1e9)):
        w = np.hanning(n).astype(np.float32)
        w /= w.sum()/2
        pad = np.concatenate([np.zeros(n, np.float32), x, np.zeros(n, np.float32)])
        sel = np.where((edges >= a) & (edges < b))[0]
        # Keep the loudest of a few frames per column so that short events are not missed.
        many = int(np.clip(len(x)/columns/(n/2), 1, 5))
        acc = np.zeros((n//2+1, columns), np.float32)
        for k in range(many):
            pos = (centres+(k-(many-1)/2)*len(x)/columns/many).astype(int)+n//2
            frames = pad[pos[:, None]+np.arange(n)[None]]*w
            acc = np.maximum(acc, np.abs(fft.rfft(frames, axis=1)).T**2)
        f = np.arange(n//2+1)*rate/n
        ratio = edges[1]/edges[0]
        for r in sel:
            i0, i1 = np.searchsorted(f, edges[r]/ratio**.5), np.searchsorted(f, edges[r]*ratio**.5)
            if edges[r] > rate/2:
                continue
            band = acc[i0:max(i0+1, i1)].max(axis=0) if i1 > i0 else acc[min(i0, len(f)-1)]
            out[r] = db10(band)
    return edges, out


def draw(path, specs, columns=1500, height=250, span=75, same=False):
    from PIL import Image, ImageDraw, ImageFont
    try:
        font = ImageFont.truetype('arial.ttf', 13)
    except OSError:
        font = ImageFont.load_default()
    lut = palette()
    left, right, strip = 58, 14, 92
    img = Image.new('RGB', (left+columns+right, len(specs)*(height+strip+30)), (18, 19, 24))
    d = ImageDraw.Draw(img)
    data = [load(s) for s in specs]
    pictures = [spectrogram(x, rate, columns, height) for x, rate in data]
    top_all = max(np.percentile(p[1], 99.8) for p in pictures)
    for i, (s, (x, rate), (edges, p)) in enumerate(zip(specs, data, pictures)):
        y = i*(height+strip+30)+22
        top = top_all if same else np.percentile(p, 99.8)
        z = np.clip((p-(top-span))/span, 0, 1)
        img.paste(Image.fromarray(lut[(z[::-1]*255).astype(np.uint8)]), (left, y))
        r = row(s)
        d.text((left, y-18), f"{Path(str(s)).name}   {r['lufs']:.1f} LUFS  LRA {r['lra']:.1f}  peak {r['peak']:.1f} dBTP  crest {r['crest']:.1f} dB  width {r['width']:.2f}  centre {r['centre']:.0f} Hz", fill=(235, 235, 240), font=font)
        for f in (50, 100, 200, 500, 1000, 2000, 5000, 10000):
            yy = y+height-1-int(np.log(f/edges[0])/np.log(edges[-1]/edges[0])*height)
            d.line((left-4, yy, left, yy), fill=(170, 170, 180))
            d.text((8, yy-8), f'{f/1000:g}k' if f >= 1000 else str(f), fill=(170, 170, 180), font=font)
        start = float(str(s).partition('@')[2].split('-')[0] or 0) if '@' in str(s) else 0
        seconds = len(x)/rate
        step = min((v for v in (.05, .1, .2, .5, 1, 2, 5, 10, 20, 30, 60, 120) if seconds/v <= 16), default=300)
        t = np.ceil(start/step)*step
        while t <= start+seconds:
            xx = left+int((t-start)/seconds*columns)
            d.line((xx, y+height, xx, y+height+4), fill=(170, 170, 180))
            d.text((xx+3, y+height+strip-12), f'{t:g}', fill=(170, 170, 180), font=font)
            d.line((xx, y+height+6, xx, y+height+strip-14), fill=(40, 42, 50))
            t += step
        # Peak envelope and momentary loudness from 0 to -60.
        base, tall = y+height+6, strip-22
        bins = np.array_split(np.max(np.abs(x), axis=1), columns)
        env = np.array([b.max() if len(b) else 0 for b in bins])
        for c, e in enumerate(env):
            h = int(np.clip(1+db(e)/60, 0, 1)*tall)
            d.line((left+c, base+tall-h, left+c, base+tall), fill=(48, 84, 130))
        tt, l = block_loudness(x, rate, min(.4, seconds/3), min(.1, seconds/12))
        pts = [(left+int(a/seconds*columns), base+tall-int(np.clip(1+b/60, 0, 1)*tall)) for a, b in zip(tt, l)]
        if len(pts) > 1:
            d.line(pts, fill=(255, 196, 80), width=2)
        for v in (-12, -24, -36, -48):
            yy = base+tall-int((1+v/60)*tall)
            d.line((left-4, yy, left, yy), fill=(120, 120, 130))
            d.text((22, yy-8), str(v), fill=(120, 120, 130), font=font)
    img.save(path)
    print(path, img.size)


if __name__ == '__main__':
    kind, *rest = sys.argv[1:]
    if kind == 'table':
        table(rest)
    elif kind == 'bands':
        bands(rest)
    elif kind == 'draw':
        same = '--same' in rest
        rest = [r for r in rest if r != '--same']
        draw(rest[0], rest[1:], same=same)
    else:
        sys.exit(__doc__)

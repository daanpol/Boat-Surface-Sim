"""Measure the reference recordings: speed, orders, tonal share, envelope, liveliness.

    python tools/audio/engine/reference.py [name ...]     writes reference.json beside this script

Each entry names a recording (design/sound.md, section 1), a piece of it, the
range of crank speeds in Hz and the orders that carry its tone."""
import json
import sys
from pathlib import Path
import numpy as np
from lib import recording, track, order_map, harmonic_noise, octave_bands, crest, centroid, stack, panel, SHOTS

HALF = [.5*k for k in range(1, 25)]
PIECES = {
    # name: (recording, start, seconds, lowest, highest crank frequency, orders)
    'v8_dyno_1': (2, 3.2, 10.0, 66, 124, [1.5, 2, 2.5, 3, 4, 8, 12]),
    'v8_dyno_2': (2, 63.2, 4.3, 90, 124, [1.5, 2, 2.5, 3, 4, 8, 12]),
    'v8_drag_full': (4, 35.0, 2.4, 100, 116, [1, 1.5, 2, 2.5, 3.5, 4, 4.5, 5]),
    'v8_drag_hold': (4, 42.2, 3.6, 104, 113, [1, 1.5, 2, 2.5, 3.5, 4, 4.5, 5]),
    'v8_drag_coast': (4, 60.0, 20.0, 80, 125, [1, 1.5, 2, 2.5, 4, 5]),
    'v8_race_idle': (4, 9.6, 9.0, 18.6, 21.6, [4, 8, 12]),
    'outboard_slow': (14, 240.0, 20.0, 45, 60, [1, 2, 3, 4, 5, 6]),
    'outboard_mid': (14, 290.0, 20.0, 62, 70, [1, 2, 3, 4, 5, 6]),
    'outboard_fast': (14, 395.0, 30.0, 70, 80, [1, 2, 3, 4, 5, 6]),
    'outboard_full': (5, 50.0, 24.0, 68, 80, [1, 2, 3, 4, 5, 6]),
    'twin_300': (1, 40.0, 40.0, 76, 82, [2, 3, 6, 8]),
    'diesel_idle': (21, 5.0, 40.0, 14.6, 15.8, [2, 4, 6, 8]),
    'two_stroke_revs': (9, 26.5, 4.5, 105, 145, [2, 4, 6]),
    'two_stroke_hold': (9, 44.5, 8.0, 95, 110, [2, 4, 6]),
    'two_stroke_twin': (22, 34.0, 4.0, 80, 90, [1, 2, 3, 4, 5, 6]),
}


def cycle_likeness(x, sr, times, hz, turns=2, bands=((60, 400), (400, 1500), (1500, 6000))):
    """Mean correlation of neighbouring engine cycles, per band. 1 = a loop, 0 = noise."""
    from scipy import signal
    t = np.arange(len(x))/sr
    phase = np.cumsum(np.interp(t, times, hz))/sr/turns
    steps = 4096
    grid = np.arange(0, phase[-1], 1/steps)
    at = np.interp(grid, phase, t)
    out = []
    for lo, hi in bands:
        y = signal.sosfiltfilt(signal.butter(3, [lo, hi], 'bandpass', fs=sr, output='sos'), x)
        c = np.interp(at, t, y)
        c = c[:len(c)//steps*steps].reshape(-1, steps)
        c = c-c.mean(axis=1, keepdims=True)
        n = np.sqrt((c**2).sum(axis=1))
        out.append(float(np.median((c[1:]*c[:-1]).sum(axis=1)/(n[1:]*n[:-1]+1e-20))))
    return out


def measure(x, sr, times, hz, max_order=24):
    """Everything we compare, for a piece with known speed."""
    o, db, _ = order_map(x, sr, times, hz, max_order=max_order)
    level = 10*np.log10(np.mean(10**(db/10), axis=0))
    half = {}
    for k in np.arange(.5, max_order+.01, .5):
        near = np.abs(o-k) < .13
        half[f'{k:g}'] = float(level[near].max())
    top = max(half.values())
    f, bands = octave_bands(x, sr)
    total = 10*np.log10((x**2).mean()+1e-20)
    return {
        'rpm': [float(np.min(hz)*60), float(np.median(hz)*60), float(np.max(hz)*60)],
        'orders': {k: round(v-top, 1) for k, v in half.items()},
        'hnr': [round(float(v), 1) for v in harmonic_noise(x, sr, times, hz)],
        'bands': {f'{c:.0f}': round(float(v-total), 1) for c, v in zip(f, bands)},
        'crest': round(float(crest(x, int(sr*.1))), 1),
        'centroid': round(float(centroid(x, sr))),
        'likeness': [round(v, 2) for v in cycle_likeness(x, sr, times, hz)],
    }


def piece(name):
    n, start, seconds, lo, hi, orders = PIECES[name]
    x = recording(n, start=start, seconds=seconds)
    times, hz, strength = track(x, 48000, lo, hi, orders, hop=.04, win=.3 if lo > 30 else .6, smooth=2.5, fmax=1600)
    return x, times, hz, strength


if __name__ == '__main__':
    file = Path(__file__).with_name('reference.json')
    known = json.loads(file.read_text()) if file.exists() else {}
    for name in sys.argv[1:] or PIECES:
        x, times, hz, strength = piece(name)
        known[name] = measure(x, 48000, times, hz)
        known[name]['confidence'] = round(float(np.median(strength)), 2)
        print(name, json.dumps(known[name]), flush=True)
        file.write_text(json.dumps(known, indent=1))

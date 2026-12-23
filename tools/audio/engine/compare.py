"""Put a rendered voice beside a recording: numbers and one picture.

    python tools/audio/engine/compare.py out.png voice.wav@start+seconds:rpm piece [voice2 piece2 ...]

`piece` is a name from reference.py. A voice may also name a render with a
speed track beside it (voice.json with "times" and "rpm")."""
import json
import re
import sys
from pathlib import Path
import numpy as np
from lib import load, panel, curves, stack, octave_bands, order_map, SHOTS
from reference import PIECES, piece, measure

SHOW = [63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]


def voice(text):
    file, start, seconds, rpm = re.fullmatch(r'(.+?)@([\d.]+)\+([\d.]+)(?::([\d.]+))?', text).groups()
    x, sr = load(file)
    a, b = int(float(start)*sr), int((float(start)+float(seconds))*sr)
    x = x[a:b]
    times = np.arange(0, len(x)/sr+.05, .05)
    if rpm:
        hz = np.full(len(times), float(rpm)/60)
    else:
        track = json.loads(Path(file).with_suffix('.json').read_text())
        hz = np.interp(times+float(start), track['times'], track['rpm'])/60
    return x, sr, times, hz


def row(name, m):
    near = lambda c: m['bands'][min(m['bands'], key=lambda q: abs(float(q)-c))]
    o = m['orders']
    return (f"{name[:26]:26s} rpm {m['rpm'][1]:6.0f}  crest {m['crest']:5.1f}  centroid {m['centroid']:5d}  likeness "
            + ' '.join(f'{v:5.2f}' for v in m['likeness'])+'  hnr '+' '.join(f'{v:5.1f}' for v in m['hnr'])
            + '\n    thirds '+' '.join(f'{c}:{near(c):.0f}' for c in SHOW)
            + '\n    orders '+' '.join(f'{k}:{o[k]:.0f}' for k in ('0.5', '1', '1.5', '2', '2.5', '3', '3.5', '4', '4.5', '5', '6', '7', '8', '10', '12', '16', '20', '24') if k in o))


def compare(pairs, out):
    pictures = []
    for text, name in pairs:
        x, sr, times, hz = voice(text)
        y, rt, rhz, _ = piece(name)
        a, b = measure(x, sr, times, hz), measure(y, 48000, rt, rhz)
        print(row('voice '+Path(text.split('@')[0]).stem, a))
        print(row('  recording '+name, b))
        n = min(len(x), len(y), 6*48000)
        for z, zs, label in ((x, sr, 'voice '+Path(text.split('@')[0]).stem), (y, 48000, 'recording '+name)):
            pictures.append(panel(z[:n], zs, label, width=1300, height=300, span=75))
        fx, bx = octave_bands(x, sr)
        fy, by = octave_bands(y, 48000)
        ref = lambda v: v-10*np.log10(np.sum(10**(v/10)))
        ox, dx, _ = order_map(x, sr, times, hz)
        oy, dy, _ = order_map(y, 48000, rt, rhz)
        level = lambda d: 10*np.log10(np.mean(10**(d/10), axis=0))
        lx, ly = level(dx), level(dy)
        pictures.append(curves([(fx, ref(bx), (255, 170, 60)), (fy, ref(by), (90, 200, 255))], 'third octaves, dB of the total', width=1300, height=230,
                               ylim=(-70, 0), names=('voice', 'recording')))
        pictures.append(curves([(ox, lx-lx.max(), (255, 170, 60)), (oy, ly-ly.max(), (90, 200, 255))], 'orders of the crankshaft, dB', width=1300, height=230,
                               xlog=False, xlim=(0, 24), ylim=(-60, 0), names=('voice', 'recording')))
    stack(pictures, out)


if __name__ == '__main__':
    args = sys.argv[1:]
    out = args[0] if ':' in args[0][:3] else SHOTS/args[0]
    compare(list(zip(args[1::2], args[2::2])), out)

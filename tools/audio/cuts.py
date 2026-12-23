"""Cut the short recordings that ship in the build from the CC0 downloads.

  python -I tools/audio/cuts.py "C:/Claude Scratch/BoatSim/downloads/sound" [group ...]

Writes assets/audio/world-<group>.opus and assets/audio/world.json. The table
gives start and length in seconds and the level that turns a cut into a signal
of rms 1 (textures) or of a loudest 10 ms of rms 1 (hits). Needs numpy, scipy
and soundfile with libsndfile 1.1 or later (Opus).
"""
import json
import sys
from pathlib import Path
import numpy as np
from scipy import signal
import soundfile as sf

RATE = 48000
OUT = Path(__file__).resolve().parents[2]/'assets'/'audio'

# name: (source, start, length, options). Options: ch channel, hp and lp corner
# in Hz, notch list of Hz, clean noise reference range for spectral gating,
# hit one-shot, fade seconds in and out.
GROUPS = {
    # Water at speed, at the bow, against a hull at rest and heard through it.
    'water': (64, {
        'rush': ('10', 330.0, 15.0, dict(hp=190, notch=[75.4, 150.8, 226])),
        'bow-a': ('20', 9.6, 13.0, dict(ch=0, hp=60)),
        'bow-b': ('20', 27.0, 13.0, dict(ch=1, hp=60)),
        'lap': ('637206', 4.3, 27.0, dict(hp=45)),
    }),
    'deep': (30, {
        'skin': ('760338', 12.0, 14.0, dict(ch=0, hp=50, lp=4200)),
        'ear': ('611197', 8.0, 14.0, dict(ch=0, lp=2400)),
        'sub': ('25', 14.0, 12.0, dict(ch=0, hp=60, lp=9000)),
    }),
    'hit': (76, {
        **{f'slap-{i}': ('13', t, .62, dict(hit=1, hp=70, fade=(.001, .2))) for i, t in enumerate((.485, 3.655, 5.765, 8.085))},
        **{f'fall-{i}': ('13', t, 1.25, dict(hp=300, fade=(.12, .5))) for i, t in enumerate((.80, 3.95, 6.05, 11.42))},
        **{f'knock-{i}': ('12', t, .34, dict(hit=1, hp=45, fade=(.002, .12))) for i, t in enumerate((14.74, 15.02, 17.42, 18.72, 20.34, 24.0))},
        'plunge-0': ('585744', .02, 3.4, dict(hit=1, hp=26, fade=(.001, 1.2))),
        'plunge-1': ('585744', 5.17, 2.6, dict(hit=1, hp=26, fade=(.001, 1.0))),
        'plunge-2': ('585744', 9.58, 3.2, dict(hit=1, hp=26, fade=(.001, 1.2))),
        'plunge-3': ('24', .13, 2.3, dict(hit=1, hp=30, fade=(.001, .9))),
        'tools-0': ('860292', 1.55, .75, dict(hit=1, ch=0, hp=180, fade=(.002, .2))),
        'tools-1': ('860292', 17.35, .62, dict(hit=1, ch=0, hp=180, fade=(.002, .2))),
        'tools-2': ('860292', 22.45, .6, dict(hit=1, ch=1, hp=180, fade=(.002, .2))),
        'tools-3': ('860292', 41.75, .5, dict(hit=1, ch=0, hp=180, fade=(.002, .15))),
        'cups': ('232244', 18.2, 7.5, dict(ch=0, hp=240)),
        'jingle': ('421154', 3.0, 6.0, dict(hp=500)),
    }),
    'air': (60, {
        'wind': ('11', 23.0, 17.0, dict(ch=0, hp=35)),
        'cloth': ('701647', .5, 11.6, dict(ch=0, hp=80)),
        'breath-0': ('435825', 1.0, 3.7, dict(hit=1, hp=110, fade=(.1, .4))),
        'breath-1': ('435825', 14.4, 3.4, dict(hit=1, hp=110, fade=(.1, .4))),
        'breath-2': ('435825', 26.5, 3.4, dict(hit=1, hp=110, fade=(.1, .4))),
        'breath-3': ('435825', 34.4, 3.5, dict(hit=1, hp=110, fade=(.1, .4))),
    }),
    'heli': (52, {
        'turbine-a': ('07', 20.0, 9.0, dict(ch=0, hp=40)),
        'turbine-b': ('07', 40.0, 9.0, dict(ch=1, hp=40)),
        'cabin': ('15', 200.0, 13.0, dict(ch=0, hp=26)),
        'overhead': ('17', 200.0, 11.0, dict(ch=0, hp=24)),
    }),
    'rain': (56, {
        'canopy': ('592996', 8.0, 12.0, dict(ch=0, hp=90)),
        'surface': ('572429', 76.0, 12.0, dict(ch=0, hp=250)),
    }),
    'storm': (48, {
        'bolt-0': ('835232', 126.05, 9.0, dict(hit=1, ch=0, hp=24, fade=(.002, 3.5))),
        'bolt-1': ('835232', 22.6, 9.5, dict(hit=1, ch=0, hp=24, fade=(.05, 3.5))),
        'roll-0': ('796529', 32.5, 7.5, dict(hit=1, ch=0, hp=24, lp=2500, fade=(.4, 3))),
        'roll-1': ('796529', 48.5, 6.5, dict(hit=1, ch=1, hp=24, lp=2500, fade=(.4, 3))),
        'roll-2': ('796529', 111.0, 9.0, dict(hit=1, ch=0, hp=24, lp=2500, fade=(.4, 3))),
    }),
    'sea-birds': (56, {
        'gull-0': ('524269', 1.32, 1.08, dict(hit=1, hp=700, clean=(5.6, 6.6), fade=(.02, .08))),
        'gull-1': ('524269', 2.53, .72, dict(hit=1, hp=700, clean=(5.6, 6.6), fade=(.01, .06))),
        'gull-2': ('524269', 3.30, .75, dict(hit=1, hp=700, clean=(5.6, 6.6), fade=(.01, .06))),
        'gull-3': ('524269', 4.13, 1.1, dict(hit=1, hp=700, clean=(5.6, 6.6), fade=(.02, .08))),
        'gull-4': ('829207', 34.6, 6.3, dict(hit=1, ch=0, hp=900, clean=(53.5, 57.5), fade=(.05, .5))),
        'gull-5': ('829207', 11.6, 3.6, dict(hit=1, ch=0, hp=900, clean=(53.5, 57.5), fade=(.05, .3))),
        'gull-6': ('861350', .04, .62, dict(hit=1, hp=900, fade=(.01, .1))),
        'osprey-0': ('583857', 18.5, 5.4, dict(hit=1, hp=1300, clean=(12.0, 13.4), fade=(.03, .3))),
        'osprey-1': ('583857', 4.5, 3.6, dict(hit=1, hp=1300, clean=(12.0, 13.4), fade=(.03, .3))),
    }),
    'swamp': (60, {
        'frogs': ('35245', 28.0, 16.0, dict(ch=0, hp=220)),
        'peepers': ('826445', 38.0, 14.0, dict(ch=0, hp=500)),
        'cicada': ('554120', 1.0, 8.0, dict(ch=0, hp=1200)),
        'redwing-0': ('421093', 3.25, 2.45, dict(hit=1, hp=700, clean=(1.4, 2.2), fade=(.03, .1))),
        'redwing-1': ('421093', 21.1, 2.6, dict(hit=1, hp=700, clean=(1.4, 2.2), fade=(.03, .1))),
        'marsh-0': ('684147', 48.4, 4.0, dict(hit=1, hp=2000, clean=(27.0, 28.2), fade=(.1, .4))),
        'marsh-1': ('684147', 1.4, 2.0, dict(hit=1, hp=2000, clean=(27.0, 28.2), fade=(.05, .2))),
    }),
    'stands': (52, {
        'crowd': ('829456', 24.0, 24.0, dict(ch=0, hp=180)),
        'speaker-0': ('646304', 74.5, 6.5, dict(ch=0, hp=300, lp=2600, clean=(20.0, 21.2), fade=(.1, .4))),
        'speaker-1': ('646304', 96.2, 5.6, dict(ch=0, hp=300, lp=2600, clean=(20.0, 21.2), fade=(.1, .4))),
    }),
    'bell': (56, {
        'bell': ('645850', 12.35, 8.0, dict(hit=1, ch=0, hp=140, fade=(.002, 3.5))),
    }),
}


def source(root, key, start, length, ch=None):
    file = next(p for p in sorted((root/key).iterdir()) if p.suffix in ('.ogg', '.flac', '.wav'))
    with sf.SoundFile(file) as f:
        rate = f.samplerate
        f.seek(round(start*rate))
        x = f.read(round(length*rate), always_2d=True)
    x = x[:, min(ch or 0, x.shape[1]-1)]
    if rate != RATE:
        x = signal.resample_poly(x, RATE, rate) if rate != 96000 else signal.resample_poly(x, 1, 2)
    return x


def gate(x, noise, floor=.05):
    """Spectral gating against a stretch that holds only the background."""
    n, hop = 1024, 256
    f, t, z = signal.stft(x, RATE, nperseg=n, noverlap=n-hop)
    _, _, q = signal.stft(noise, RATE, nperseg=n, noverlap=n-hop)
    limit = np.sqrt(np.mean(np.abs(q)**2, axis=1))[:, None]*2.2
    power = signal.convolve2d(np.abs(z)**2, np.ones((3, 5))/15, mode='same', boundary='symm')
    mask = np.clip((np.sqrt(power)/np.maximum(limit, 1e-9)-1)/1.2, floor, 1)
    _, y = signal.istft(z*mask, RATE, nperseg=n, noverlap=n-hop)
    return y[:len(x)]


def cut(root, key, start, length, opt):
    x = source(root, key, start, length, opt.get('ch'))
    if 'clean' in opt:
        a, b = opt['clean']
        x = gate(x, source(root, key, a, b-a, opt.get('ch')))
    for hz in opt.get('notch', []):
        x = signal.sosfiltfilt(signal.butter(2, [hz*.94, hz*1.06], 'bandstop', fs=RATE, output='sos'), x)
    if 'hp' in opt:
        x = signal.sosfilt(signal.butter(3, opt['hp'], 'highpass', fs=RATE, output='sos'), x)
    if 'lp' in opt:
        x = signal.sosfilt(signal.butter(4, opt['lp'], 'lowpass', fs=RATE, output='sos'), x)
    if 'fade' in opt:
        a, b = (round(v*RATE) for v in opt['fade'])
        x[:a] *= np.sin(np.linspace(0, np.pi/2, a))**2
        x[-b:] *= np.cos(np.linspace(0, np.pi/2, b))**2
    if opt.get('hit'):
        w = round(.01*RATE)
        level = np.sqrt(np.max(np.convolve(x*x, np.ones(w)/w, 'valid')))
    else:
        level = np.sqrt(np.mean(x*x))
    gain = .89/np.max(np.abs(x))
    return x*gain, level*gain


def main(root, only):
    OUT.mkdir(parents=True, exist_ok=True)
    path = OUT/'world.json'
    table = json.loads(path.read_text()) if path.exists() else {}
    gap = np.zeros(round(.06*RATE))
    for group, (kbit, cuts) in GROUPS.items():
        if only and group not in only:
            continue
        parts, at, rows = [gap], len(gap), {}
        for name, (key, start, length, opt) in cuts.items():
            x, level = cut(root, key, start, length, opt)
            rows[name] = [round(at/RATE, 5), round(len(x)/RATE, 5), round(float(level), 5)]
            parts += [x, gap]
            at += len(x)+len(gap)
        file = OUT/f'world-{group}.opus'
        # libsndfile maps 0..1 to 256..6 kbit/s for one channel.
        sf.write(file, np.concatenate(parts), RATE, format='OGG', subtype='OPUS', compression_level=1-(kbit*1000-6000)/250000)
        table[group] = rows
        print(f'{file.name:26} {at/RATE:6.1f} s {file.stat().st_size:8,} bytes  {file.stat().st_size*8/(at/RATE)/1000:.0f} kbit/s')
    path.write_text(json.dumps(table, separators=(',', ':')).replace('},"', '},\n"')+'\n', newline='\n')
    print('total', f'{sum(p.stat().st_size for p in OUT.glob("world*")):,}')


if __name__ == '__main__':
    main(Path(sys.argv[1]), sys.argv[2:])

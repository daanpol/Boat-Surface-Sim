"""Contact sheets of every part with its name and triangle counts, near / far.

    node tools/blender/run.mjs tools/blender/lib/kf/helm/catalogue.py [-- --sheets switches,gauges --samples 48]

Pictures: C:/Claude Scratch/BoatSim/shots/kit-helm/parts/<sheet>.jpg, counts: counts.md beside them.
A part that fails to build in either set is named at the end: this is also the smoke test of the library.
"""
import argparse
import sys
import traceback
from pathlib import Path

import bpy
import numpy as np

import hz
from kf import helm as H
from kf.helm import controls, displays, gauges, wheels

OUT = Path('C:/Claude Scratch/BoatSim/shots/kit-helm/parts')


def geo(f):
    """A maker of a Geo as a builder (node, at)."""
    return lambda n, at: n.add(f(), at)


def dial(family, signal, d, **k):
    return lambda n, at: H.gauge(n, family, signal, d, at, **k)


def lying(f, tilt=55):
    """Parts that stand on a deck are shown on a slope."""
    return lambda n, at: f(n, at @ H.rot('x', tilt))


# sheet: (cell width, cell height, columns, {label: builder})
SHEETS = {
    'gauges': (.15, .17, 6, {
        'gaffrig rpm': dial('gaffrig', 'rpm', .098), 'gaffrig oil temp': dial('gaffrig', 'oil_temp', .067), 'gaffrig water': dial('gaffrig', 'water', .067), 'gaffrig volts': dial('gaffrig', 'volts', .067),
        'gaffrig oil': dial('gaffrig', 'oil', .067), 'gaffrig_pitot speed': dial('gaffrig_pitot', 'speed_mph', .120), 'livorsi rpm': dial('livorsi', 'rpm', .098), 'livorsi speed': dial('livorsi', 'speed_mph', .098, hi=160),
        'livorsi water': dial('livorsi', 'water', .067), 'livorsi fuel': dial('livorsi', 'fuel', .067), 'livorsi trim': dial('livorsi', 'trim', .067), 'vdo_riva rpm': dial('vdo_riva', 'rpm', .100),
        'vdo_riva speed': dial('vdo_riva', 'speed_kn', .100), 'vdo_riva oil': dial('vdo_riva', 'oil', .060), 'vdo_riva water': dial('vdo_riva', 'water', .060), 'vdo_riva fuel': dial('vdo_riva', 'fuel', .060),
        'searay rpm': dial('searay', 'rpm', .100), 'searay fuel': dial('searay', 'fuel', .055), 'race rpm': dial('race', 'rpm', .085, hi=10000), 'race boost': dial('race', 'boost', .067),
        'classic speed': dial('classic', 'speed_mph', .098), 'compass constellation': lying(lambda n, at: H.compass(n, 'constellation', at)), 'compass dash': lying(lambda n, at: H.compass(n, 'dash', at)), 'compass small': lying(lambda n, at: H.compass(n, 'small', at)),
    }),
    'switches': (.075, .085, 8, {
        'toggle bullet': geo(lambda: H.toggle('bullet')), 'toggle boot': geo(lambda: H.toggle('boot')), 'missile': geo(H.missile), 'missile raised': geo(lambda: H.missile(True)),
        **{f'rocker {m}': geo(lambda m=m: H.rocker(mark=m, lit=m == 'light')) for m in ('light', 'horn', 'pump', 'blower', 'anchor', 'nav', 'wiper', 'fridge', 'usb', 'up', 'down', 'tabs')},
        'rocker concave': geo(lambda: H.rocker(kind='concave')), 'push flat': geo(H.push), 'push mushroom': geo(lambda: H.push(.032, 'mushroom')), 'push steel': geo(lambda: H.push(.022, 'steel')),
        'lamp red': geo(H.lamp), 'lamp green': geo(lambda: H.lamp(.012, 'green')), 'key mercury': geo(lambda: H.key('mercury', 20)), 'key barrel lanyard': geo(lambda: H.key('barrel', 0, True)),
        'breaker': geo(H.breaker), 'knob knurled': geo(H.knob), 'knob wing': geo(lambda: H.knob(kind='wing')), 'screw pan': geo(H.screw), 'screw socket': geo(lambda: H.screw(kind='socket')), 'screw dome': geo(lambda: H.screw(kind='dome')),
        'nut': geo(lambda: H.nut(.018, .006)), 'socket 12v': geo(H.socket),
    }),
    'fittings': (.26, .26, 6, {
        'vent': geo(H.vent), 'speaker': geo(H.speaker), 'cup_holder': geo(H.cup_holder), 'pull_handle': geo(H.pull_handle), 'grab_handle': geo(H.grab_handle),
        'grab_rail': geo(lambda: H.grab_rail([(-.10, 0, 0), (-.10, 0, .06), (.10, 0, .06), (.10, 0, 0)])), 'stereo_remote': geo(H.stereo_remote), 'stereo_head': geo(H.stereo_head), 'stereo_head cover': geo(lambda: H.stereo_head(cover=True)),
        'vhf': geo(H.vhf), 'fuel_selector': geo(lambda: H.fuel_selector(w=.24)), 'fire_handle': geo(H.fire_handle), 'coil_cord': geo(lambda: H.coil_cord((-.10, .05, .01), (.10, .05, .01))), 'plate': geo(lambda: H.plate(.16, .09)),
        'strap': geo(lambda: H.strap([(-.10, .02, .002), (0, 0, .004), (.10, .02, .002)], (0, 0, 1))),
    }),
    'displays': (.44, .34, 4, {
        'garmin 8612': lambda n, at: displays.garmin(n, at, '8612'), 'garmin 7612': lambda n, at: displays.garmin(n, at, '7612'), 'garmin 7': lambda n, at: displays.garmin(n, at, '7'), 'garmin 7612 cover': lambda n, at: displays.garmin(n, at, '7612', cover=True),
        'vesselview 903': lambda n, at: displays.vesselview(n, at), 'vesselview 4': lambda n, at: displays.vesselview(n, at, '4'), 'livorsi_indicator': lambda n, at: displays.livorsi_indicator(n, at), 'raymarine 12': lambda n, at: displays.raymarine(n, at, 12),
        'raymarine 9': lambda n, at: displays.raymarine(n, at, 9), 'p70': lambda n, at: displays.p70(n, at), 'volvo_evc': lambda n, at: displays.volvo_evc(n, at), 'keypad_remote': geo(displays.keypad_remote),
        'seadoo_screen': lambda n, at: displays.seadoo_screen(n, at), 'aim_mxs': lambda n, at: displays.aim_mxs(n, at), 'aim_mxp': lambda n, at: displays.aim_mxp(n, at), 'motec': lambda n, at: displays.motec(n, at),
        'garmin_mono': lambda n, at: displays.garmin_mono(n, at), 'simrad': lambda n, at: displays.simrad(n, at),
    }),
    'wheels': (.50, .48, 4, {
        **{k: (lambda n, at, k=k: wheels.helm(n, at, k)) for k in wheels.WHEELS}, 'stopwatch': lambda n, at: wheels.stopwatch(n, at),
        'throttle_pedal': lying(lambda n, at: wheels.throttle_pedal(n, at)), 'canard_pedals': lying(lambda n, at: wheels.canard_pedals(n, at)), 'foot_rest': geo(wheels.foot_rest),
    }),
}


def _control(name, node, at):
    """Fixed plates return their Geo, levers hang themselves on the node."""
    if name == 'plate_slotted':
        node.add(controls.plate_slotted(), at)
    else:
        getattr(controls, name)(node, at)


SHEETS['wheels'][3]['handlebar'] = lambda n, at: wheels.handlebar(n, at @ H.scale(.6))
SHEETS['controls'] = (.40, .42, 4, {
    k: lying(lambda n, at, k=k: _control(k, n, at @ H.move(y=-.10)), 62) for k in ('quadrant_mercury', 'twin_livorsi', 'twin_volvo', 'side_mount', 'tunnel_lever', 'fuel_levers', 'joystick_volvo', 'joystick_thruster', 'trim_tab_rockers', 'plate_slotted') if hasattr(controls, k)
})


def count(build):
    n = H.Node('x')
    build(n, np.eye(4))
    return n.tris()


def sheet(name, samples):
    w, h, cols, parts = SHEETS[name]
    rows = -(-len(parts) // cols)
    W, H_ = cols * w, rows * h
    root, table, failed = H.Node(name), [], []
    root.add(H.sheet(H.rect(W, H_, .01), 'plastic_grey', .01, .002, holes=[]), H.move(z=-.0002))
    for i, (label, build) in enumerate(parts.items()):
        x, y = -W / 2 + (i % cols + .5) * w, H_ / 2 - (i // cols + .5) * h
        cell = root.child(f'cell{i}', H.move(x, y + h * .05))
        try:
            build(cell, np.eye(4))
            near = cell.tris()
            with H.detail(.35):
                far = count(build)
            table.append((label, near, far))
            size = min(4.5, w * 1000 / 26)
            root.add(H.words(f'cat_{name}_{i}', [label, f'{near} / {far}'], size, 'sans', '#101214'), H.move(x, y - h * .41))
        except Exception:
            failed.append(label)
            cell.geo, cell.kids = H.Geo(), []
            print(traceback.format_exc())
    hz.scene.reset()
    H.scene([root])
    fov = 24.
    d = max(H_ / 2 / np.tan(np.radians(fov / 2)), W / 2 / np.tan(np.radians(fov / 2)) * .625) * 1.04
    H.shot(OUT / f'{name}.jpg', (W * .10, H_ * .22, d), (0, 0, 0), fov, (2000, 1250), samples, exposure=.3, light=dict(turn=140))
    return table, failed


def main():
    p = argparse.ArgumentParser()
    p.add_argument('--sheets', default=','.join(SHEETS))
    p.add_argument('--samples', type=int, default=40)
    a = p.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [])
    lines, bad = [], []
    for name in a.sheets.split(','):
        table, failed = sheet(name, a.samples)
        bad += [f'{name}: {f}' for f in failed]
        lines += [f'\n### {name}\n', '| Part | Near | Far |', '| --- | --- | --- |', *(f'| {l} | {n} | {f} |' for l, n, f in table)]
    (OUT / 'counts.md').write_text('\n'.join(lines) + '\n', encoding='utf8')
    hz.log('failed:', bad or 'none')


if __name__ == '__main__':
    main()

# kf.helm: real helm hardware for every cockpit

For everyone who builds the inside of a boat. The MTI 340X is the worked example: `tools/blender/fleet/cat/helm.py` (whole cockpit, one file) and `fleet/cat/station.json`. Copy its structure. The seats, soles, belts, upholstery and wipers come from `kf.soft`, the coaming edge from the exterior (`fleet/<id>/shape.py`), everything you hold, read or switch from here.

```
export HZ_TMP="C:/Claude Scratch/BoatSim/hz/tmp" OPENBLAS_NUM_THREADS=1
nice -n $((10-$(nice))) node tools/blender/run.mjs tools/blender/fleet/<id>/helm.py                         builds assets/fleet/<id>-helm.glb
nice -n $((10-$(nice))) node tools/blender/run.mjs tools/blender/lib/kf/helm/look.py -- <id> --views eye,<photo key> --tag a      pictures
```

`look.py` renders from the driver's eye (`eye`, `left`, `right`, `down`, `back`), from free points, and from the camera of a reference photo with the photo above the render. Your `helm.py` needs one function for it: `cockpit(name) -> Node`.

**Two places to look, two questions.** Cycles (`look.py`) answers "is the shape right", with the photo beside it. The showroom answers "is this what the player sees": the real renderer with glass, leather, print and live screens, without a build. Judge finishes there, not in Cycles. It loads the packed GLB, so build first. Run it in a worktree that has `tools/showroom.mjs` (`wt/fleet-runtime` until it is merged):

```
node tools/showroom.mjs --boat <id> --cam helm --light sun --name <id>-helm --out "C:/Claude Scratch/BoatSim/shots/<name>" --assets "<your worktree>/assets,C:/Claude Scratch/BoatSim/wt/kit-drives/assets"
```

`--cam helm` is the driver's eye from `station.json`; `--yaw` and `--pitch` turn the head, `--light sun|dusk|overcast|night|studio`, `--control '{"throttle":1,"steer":-0.6}'` moves the parts. One graphics card slot per picture.

## The smallest cockpit

```python
import hz
from kf import helm as H
from kf.helm import controls, displays, wheels

def cockpit(name):                                            # called twice: 'near' and, inside H.detail(.35), 'far'
    n = H.Node(name)
    dash = H.at((0, 1.10, .40), tilt=12)                      # a panel frame: middle, leaning 12 degrees away from the driver
    n.add(H.sheet(H.rect(.90, .30, .03), 'plastic_satin_black', .012, .004), dash)
    H.gauge(n, 'livorsi', 'rpm', .098, dash @ H.move(-.10, .04), side='P', hi=8000)
    H.gauge(n, 'livorsi', 'rpm', .098, dash @ H.move(.02, .04), side='S', hi=8000)
    displays.garmin(n, dash @ H.move(.27, 0), '8612', page='garmin_nav')
    n.add(H.toggle('boot'), dash @ H.move(-.10, -.08))
    n.add(H.words('engines', ['PORT', 'STBD'], 2.6), dash @ H.move(-.10, -.11))
    wheels.helm(n, dash @ H.move(-.32, 0), 'cigarette')       # column and wheel, node Steering
    controls.twin_livorsi(n, H.at((.30, .95, .62), tilt=90))  # tilt 90: standing on a console, w is up, v to the bow
    return n

def make():
    hz.scene.reset()
    near = cockpit('near')
    with H.detail(.35):
        far = cockpit('far')
    return near, far

if __name__ == '__main__':
    H.build(make(), 'assets/fleet/<id>-helm.glb')
```

## Order of work (times of the MTI)

| Step | What | Time |
| --- | --- | --- |
| 1 | **Measure.** Calibrate the cockpit photos (`kf.photos.calibrate`, see `README-kf.md`), then triangulate the edges of the dash, screens, wheel, levers and seats | 90 min |
| 2 | Write the curves into `helm.py`, simple surfaces first, library parts at their measured places | 60 min |
| 3 | `look.py` with two photo cameras: every part must land on its picture. Fix positions before details | 30 min |
| 4 | Upholstery, seams, prints, the parts only your boat has | the main part |
| 5 | Occlusion, far set, budgets, `station.json`, look in the simulator | 45 min |
| 6 | Three rounds of "the worst things next to the photo" | the rest |

Step 1 pays for itself. On the MTI every library part fell on its photo at the first render, because its place was measured and not guessed. The dossier's heights were off by up to 0.24 m.

## Frames and units

* Everything is in **simulator axes and metres**: x starboard, y up, z aft. The step to Blender happens once, in `node.py`. A node of the GLB has the axes you gave it.
* **Every part stands on w = 0** with u to the right, v up and w out to the driver. `H.at(pos, tilt, yaw, roll)` makes such a frame: tilt 0 is an upright panel facing aft, `tilt` leans its top away from the driver, `tilt=90` is a console top (v points to the bow), positive `yaw` turns the face to starboard. `H.frame(point, normal)` places a part on a normal, `Surf.at(u, v)` on a curved panel.
* Matrices: `dash @ H.move(u, v, w) @ H.rot('z', degrees)`. A part goes in with `node.add(part, matrix)`.
* Static parts are functions that return a `Geo`. Parts that move or show something take `(node, at, ...)`, add their fixed geometry to `node` and hang the moving nodes under it.
* Port and starboard: build the starboard half, `geo.mirrored()` gives the other one. Lettering stays readable. Nodes are not mirrored: place moving parts twice, with `side='P'` and `'S'`.

## Making surfaces (`geo.py`)

| You need | Use |
| --- | --- |
| Flat or curved plate with rounded edge and holes | `sheet(outline, mat, depth, bevel, holes=[...], surf=Surf, step=.03)` |
| Outline with rounded corners | `outline([(x, y), (x, y, radius), ...], r)`, `rect`, `circle`, `slot` |
| Curved panel | `Surf(lambda u, v: points)`; keep the parameters in metres |
| Turned part | `lathe([(radius, w, fillet), ...], mat)`, solid on the left: up the outside, then inwards |
| Upholstery, any free skin | sections of control points -> `spline` along and across -> `patch(grid, mat, flip=)` (see `skin()` in the MTI) |
| Piping, rails, trim, rolled edges | `sweep(profile, path, mat, ups=normals)`, `tube(path, r, mat)` |
| Seams | `stitches(path, normals)`; real thread, 12 triangles each. `plain=True` (4 triangles) for seams farther than 0.8 m |
| Box | `rbox(w, h, d, mat, r)`. Never a raw box |
| Quality | `segs(n)` for segment counts, `near()` for stitches, screws and print |

Normals are exact, edges are real fillets, so there is no bevel modifier and no auto smooth. If light flickers, the points are wrong, not the normals.

**A stitched pocket** (hollow behind a seam with a hard panel in it) is `side_pocket()` in the MTI. **A rolled edge with twin stitching** is `rail()`.

## Catalogue

Triangle counts are near / far. Boats: `cat` MTI 340X, `offshore` Cigarette 42, `warpath` Apache 47, `aquarama` Riva, `aster` Windy, `sport` Sea Ray, `b24` Batboat, `f1` tunnel boat, `unlimited` hydroplane, `pwc` Sea-Doo.

### Instruments (`gauges.py`)

`gauge(node, family, signal, d, at, side='', name=None, **scale)` adds bezel, face and lens and hangs `gauge_<signal>[_P|_S]` with its `needle`. Extras `min max start sweep unit marks` drive the needle. d is the outer diameter. Change the scale by keyword: `lo hi major minor start sweep title red marks show`.

| Family | Look | Boats |
| --- | --- | --- |
| `gaffrig` | red anodised ring, rubber lip, black face, white needle | warpath |
| `gaffrig_pitot` | knurled black rim, uneven pitot scale | warpath |
| `livorsi` | red stepped ring, white face with fine print | offshore |
| `vdo_riva` | chrome cone sunk 15 mm into the dash, cream numerals. Cut `hole('vdo_riva', d)` | aquarama |
| `searay` | domed glass, thin chrome, black face | sport |
| `race` | plain black ring, white face | f1, unlimited |
| `classic` | flat chrome ring | b24 |

Signals with a ready scale: `rpm speed_mph speed_kn oil oil_temp water fuel fuel_press volts trim boost hours`. Near about 1,600 to 3,000 triangles, far about 150 to 300.

`compass(node, kind, at)`: `constellation` (175 mm flange), `dash`, `small`. `at` has w up. The `card` turns about its y.

### Displays (`displays.py`)

Every unit hangs `screen_<page>` with the proportions of the live page. With its sun cover on it has none.

| Call | What | Boats |
| --- | --- | --- |
| `garmin(node, at, model, page, cover)` | `8622` 22 inch 528 x 351 mm, `8612` and `7612` 12 inch, `7` 7 inch | cat, offshore, sport |
| `vesselview(node, at, model, page, cover)` | `903` 9 inch violet glass, `4` small mono display | cat, offshore |
| `livorsi_indicator(node, at)` | drives and tabs, page `livorsi_trim` | offshore |
| `raymarine(node, at, inches)` | 12: `raymarine_chart`, 9: `raymarine_sonar` | aster |
| `p70(node, at)`, `volvo_evc(node, at)`, `keypad_remote()` | autopilot head, engine display, shelf keypad | aster |
| `seadoo_screen(node, at)` | 10.25 inch touch display | pwc |
| `aim_mxs`, `aim_mxp`, `motec`, all `logger(...)` | race loggers with shift lamps `lamp_shift1..10` | f1, unlimited |
| `garmin_mono(node, at)`, `simrad(node, at)` | old mono plotter, black glass plotter with keys | b24, spare |

### Wheels, bars and pedals (`wheels.py`)

`wheel(node, at, kind)` alone, `column(kind, length, lean)` alone, `helm(node, dash, kind, length, lean)` both. `grips(kind)` and `bar_grips()` give the hands for `station.json`.

| Kind | What | Boats |
| --- | --- | --- |
| `mti` | 340 mm oval rim, three split billet spokes, black cap | cat |
| `cigarette` `windy` `searay` `apache` `batboat` | after the photos of each boat | offshore, aster, sport, warpath, b24 |
| `u11`, `dac` | race wheels with buttons, quick release, stopwatch | unlimited, f1 |
| `handlebar(node, at)` | with throttle finger lever and damper | pwc |
| `throttle_pedal`, `canard_pedals`, `foot_rest` | nodes `Pedal_throttle`, `Pedal_down`, `Pedal_up` | unlimited, offshore, f1 |

### Throttles and shifters (`controls.py`)

Every lever is a node with hull axes whose origin is the pivot, with an empty `knob` (extras `radius`). The game turns it about its x, forward negative.

| Call | What | Boats |
| --- | --- | --- |
| `quadrant_mercury(node, at)` | two throttles, two shifters, arched mirror plate | cat |
| `twin_livorsi(node, at, lean)`, `plate_slotted(...)` | chrome hump, two flat bars with fat black knobs | offshore |
| `levers_apache(node, at_port, at_starboard)` | perforated levers with hammered red discs | warpath |
| in work | Volvo twin lever with joysticks and tab rockers (aster), side mount with trim rocker (sport), tunnel lever (b24), chrome fuel levers | |

### Switches and small parts (`switches.py`)

| Call | What |
| --- | --- |
| `toggle('bullet' or 'boot', throw)`, `missile(raised, cap)` | toggles, guarded switch |
| `rocker(mark='pump', kind='sealed' or 'concave', state, lit)` | marine rockers with a pictogram: `light horn pump blower anchor nav wiper fridge usb up down tabs`; `@icon('name')` adds one |
| `push(d, 'flat' or 'mushroom' or 'steel')`, `key('mercury' or 'barrel', turn, lanyard)`, `breaker(amps)`, `knob(d, kind)` | |
| `lamp(d, colour)`, `lamp_node(node, signal, at)` | fixed lamp, and one the game switches: `lamp_<signal>` |
| `plate(w, h, mat, screws)`, `screw(d, kind)`, `nut(d, h)` | switch plates and fasteners |
| `words(name, rows, size)`, `printed(name, w, h, paint, clear)` | lettering in mm capital height; any drawing on a panel |

### Fittings (`fittings.py`)

`vent speaker cup_holder pull_handle grab_handle grab_rail stereo_remote stereo_head coil_cord vhf socket fuel_selector trim_box fire_handle strap`. Each has its dimensions in the signature and its boat in the docstring. `vent_hole(d)` gives the cut-out. `trim_box` hangs `TrimIndicator_P/_S`.

Pictures of all parts: `C:/Claude Scratch/BoatSim/shots/kit-helm/parts/`.

## Print and labels

All lettering of one helm goes into one image (6 pixels per mm), packed by itself. Draw in millimetres on a `Canvas`: `text shape rect band ring disc line tick lines curved`. Capital height 2.5 mm is the usual switch label. A name stands for one drawing: the same name twice is stored once, two drawings must have two names (start with your boat id).

`clear=True` is ink only (letters straight on the panel), `clear=False` a covered area (dial, plate). Draw every mark yourself. No logo files, no photos, no font files.

## Materials

Names and looks are in `design/materials.md`. The first word is the surface (`carbon leather alloy chrome plastic rubber fabric wood gelcoat paint glass light screen nonskid`), later words are variants. UV0 is in metres, V along the grain. A colour that is not in `mats.FINISH`: `H.mats.use('leather_vinyl_red', '#8f1a20', .5)` at the top of your file. The preview draws weave, grain and gloss about like the game does.

## Moving parts and the driver

* Rest pose is neutral: wheel straight, levers at idle, needles at `start`.
* Needed names (contract 6.4): `Steering`, `Throttle_P/_S`, `Shift_P/_S`, `gauge_*`/`needle`, `screen_*`, `lamp_*`, `compass`/`card`, `glass`, `Pedal_*`, `foot_L/R`, `grip_L/R`.
* Put the windscreen in a child node: `node.child('glass').add(pane)`. On glass V runs up the pane.
* `station.json` belongs to the helm builder: `hub tilt radius tube turns` of the wheel (tilt negative = top leans forward, radians), `grips` for yokes, race wheels and the handlebar, `pivot knob travel radius` of the levers, `opening` from the coaming edge, `eye`, crew. Check with `kf.station.check(kf.station.load(id))`.

## Budgets

Near at most 120,000 triangles and 50 draw calls, far 20,000 and 15. One mesh per material and moving node, so few materials means few draw calls. Print the count: `node.tris()`, `node.table()`.

* Stitches eat most: `plain=True` beyond 0.8 m, none in the far set (automatic).
* Seats: `near` 25,000, `mid` 8,000, `far` 1,700. One `mid` seat in view of the driver, the rest `far`. The driver's own seat is under the driver: `far` is enough. For the far set halve `far` once more (Decimate, see `seats()` in the MTI).
* A part that is far from the eye gets `with H.detail(.55 if H.near() else .22):`. Below .75 a part loses stitches, screws and print.
* Occlusion is baked per vertex. A big flat sheet needs `step=.05` or it cannot show the shadow of a part standing on it.

## What cost time, so that you skip it

* **A gap that shows the sky.** Neighbouring skins must overlap: let one run 3 to 20 mm under the other. Look from outside as well.
* **A skin inside out** looks normal in Cycles and is missing in the game: you see water through the boat. Turn it with `flip`, and check in the showroom. The MTI lost its side panels this way.
* **`spline` needs different points.** Two equal control points give "Singular matrix".
* **Do not judge from pictures without a photo beside them.** The first MTI seats looked fine and were 0.1 m too high.
* **Test the far set too.** An `outline` has fewer points there: pair two outlines with `resample(o, n)`, not point by point.
* A GPU slot can take minutes. Render two or three views in one run.

## Not there yet

Contact sheet with all parts and exact counts; the controls marked "in work". Until then, tell kit-helm (id in `design/AGENTS.md`) what your boat needs first, or build it in your `helm.py` in the same style: a function that returns a `Geo` can move into the library later.

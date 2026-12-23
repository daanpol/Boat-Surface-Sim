# Drives: outboards, sterndrives, shafts and propellers of the fleet

One script per drive, one file out: `tools/blender/drives/<model>.py` builds `assets/drives/<model>.glb`.

```
export HZ_TMP="C:/Claude Scratch/BoatSim/hz/tmp"
node tools/blender/run.mjs --timeout 580 tools/blender/drives/merc-400r.py                          pictures and GLB
node tools/blender/run.mjs --timeout 580 tools/blender/drives/merc-400r.py -- --shots --only side   one picture, no GLB
node tools/blender/run.mjs --timeout 580 tools/blender/drives/merc-400r.py -- --no-shots            GLB only
      --lod 1 pictures of a coarse level, --samples 16 quicker pictures
```

Pictures go to `C:/Claude Scratch/BoatSim/shots/kit-drives/<model>/`. The real renderer shows a drive on its boat with
`node tools/showroom.mjs --boat cat --pos "[3.2,2.3,9]" --look "[.4,.95,5.4]" --fov 32 --light sun --assets <this worktree>/assets --out <dir> --name x`.

## Which boat carries what

| Boat | File | Units | `place` of the root (starboard), hull metres | Physics item |
| --- | --- | ---: | --- | --- |
| cat (MTI) | merc-400r | 2 | .985, .534, 5.342 | 1.01, .534, 5.182 |
| offshore catamaran racer | merc-500r | 2 | set by its hull builder | |
| f1 | merc-f1 | 1 | 0, .332, 2.6 | same |
| sport (Sea Ray) | merc-115 | 1 | in the file | 0, .39, 2.972 |
| offshore (Cigarette) | merc-m6 | 2 | in the file | .49, .411, 6.325 |
| warpath (Apache) | speedmaster-6 | 2 | in the file | .55, .42, 6.25 |
| aster (Windy) | volvo-dph | 2 | in the file | .61, .59, 6.0 |
| b24 | volvo-dpx | 1 | in the file | 0, .428, 3.65 |
| aquarama (Riva) | riva-shafts | 2 | in the file | .54, .135, 3.573 |
| pwc (Sea-Doo) | seadoo-jet | 1 | in the file | 0, .10, 1.659 |
| unlimited (U-11) | h1-drive | 1 | in the file | 0, .11, 4.6 |

The physics items are not always where the real drive sits. `place` is where it sits, measured on photos.
`outlet_offset` is the real propeller centre minus the physics outlet: spray may start at either.

## Nodes

Simulator axes in metres: x starboard, y up, z aft. Every pivot is a pure translation with its axes along the hull
(rams excepted), the rest pose is straight ahead, no trim.

```
drive_<model>            root. extras: hp rpm_max ratio length mass order place outlet_offset, outboards also cog mounts
  mount                  bolted to the transom
    lift                 vertical travel of a jack plate, extras travel (metres)
      trim               tilt tube, rotation.x = -trim
        steer            steering axis, rotation.y = yaw       (sterndrives: steer above trim, see extras order)
          power          the engine on its rubber mounts, origin = mount centre: a few degrees and millimetres
            prop         spins about z. extras blades, diameter, hand
            prop_blur    disc for the spinning state, material alloy_blur, uv.x once around, uv.y hub to tip
            outlet       empty in the propeller disc (jet: nozzle exit)
            exhaust_<n>  empty at an outlet, +z out
            tie_eye      where the tie bar is pinned
    ram_body_<n>         half of a hydraulic cylinder, origin = its eye, local +y at the partner. extras joins
    rudder, tabs, nozzle, gate
rig_<model>              second root, once per boat, hull coordinates: tie_bar, tabs_P/_S, exhaust tails
```

Rules for the reader:
- `hand` = +1: seen from astern the wheel turns clockwise when the boat runs ahead, so rotation.z **decreases**.
- A node ending in `_P` is for the port unit only (x < 0), `_S` for the starboard unit only. A plain node with a `_P` twin is its starboard twin.
- `ram_rod_<n>` hangs on the moving part, `ram_body_<n>` on the fixed one. Turn both so that their +y aims at the other origin.
- `flex: {to: "power"}` on a mesh: a hose with one end here and the other on that node. UV1.x is the share (0 here, 1 there): position = mix(position by this parent, position by the other node, UV1.x).
- Levels of detail are siblings `<mesh>_LOD1`, `<mesh>_LOD2`.
- COLOR_0 rgb multiplies the base colour (black hardware lives in the material of the castings), alpha is baked occlusion.

## How a drive is made

1. **Look first.** Collect true side views, stern, plan and close-ups into `refs/drives/` with `shots/kit-drives/fetch.sh <file> <url>` (reference only, never committed). `shots/kit-drives/grid.py` prints a pixel ruler over an enlarged crop, `crop.py` puts pictures next to each other.
2. **Fix the scale.** `Trace(metres per pixel, column of z = 0, row of y = 0, bow='left'|'right')` turns pixels of a side view into coordinates. Check the scale with a published size.
3. **Trace, do not guess.** Cowls and housings: `body()` with rows from bottom to top and columns from the bow round starboard to the stern. `hard_u`, `hard_v` keep creases, `grooves` cut panel gaps, `.pocket()` presses intakes, `fair()` smooths widths that were read by eye. Gearcases: `leg()`. Plates: `plan()` (from above), `side()` (from starboard). Hoses, bolts, bars: `parts.py`. Propellers: `prop.Wheel`.
4. **Pass functions, not meshes** to `u.mesh(pivot, name, function)`. It is called again for the coarse levels inside `geo.detail()`. Leave bolts, badges and slots out there with `if near():`.
5. **Few materials.** Castings in one base, dark or coloured hardware as `tint(base, label, colour)`: no extra draw call. At most 8 draw calls per unit in view.
6. **Graphics are paint.** `livery.paint()` declares the material, `livery.chart()` lays a vector drawing on it, `livery.word()` sets outlined lettering, `livery.badge()` a raised emblem. Port and starboard get their own chart so that text reads correctly.
7. **Compare.** Same angle as the photo, side by side. Name the three worst things, fix them, look again. At least three rounds for the big ones, two for the rest. Then look in the showroom, at LOD1 too.

Budget: 9,000 triangles for a single outboard, about 7,000 for one of a pair, less for hidden gear; all files together under 2 MB.

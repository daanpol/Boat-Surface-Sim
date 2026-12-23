# kf: the KEEL fleet library

For everyone who builds the outside of a boat. The MTI 340X (`fleet/cat/`) is the finished example: `marks.json` and `cameras.json` (measured), `shape.py` (lines as functions), `exterior.py` (meshes). Copy that structure.

Why the new skins look right: **vertices lie on a smooth function and normals are the normals of that function.** Triangles only carry the shape between them. So there is no ribbing, no averaged normal, no boolean, no saw-tooth at an opening. If something looks wrong, change the function, never the mesh.

```
export HZ_TMP="C:/Claude Scratch/BoatSim/hz/tmp" OPENBLAS_NUM_THREADS=1
nice -n $((10-$(nice))) node tools/blender/run.mjs tools/blender/fleet/<id>/exterior.py -- --shots zebra_side,cat2-021
```

`OPENBLAS_NUM_THREADS=1` matters: with 20 jobs on this PC small matrix work is 100 times slower without it.

All kf functions take and return **hull-local metres**: x starboard, y up from the keel datum, z aft. `Mesh.object()` makes the step to Blender axes. Build the starboard half (x > 0), `skin.both(...)` adds the port side.

## Order of work

| Step | What | Time on the MTI |
| --- | --- | --- |
| 1 | Measure: 15 to 25 marks in 5 or more photos, `kf.photos.calibrate` | 60 min |
| 2 | `shape.py`: lines as fair curves, deck as a field, check with a section plot | 60 min |
| 3 | Skin meshes, zebra, compare with two or three photos | 60 min |
| 4 | Openings, hatches, pads, rims, hardware from `kf.soft.hardware` | 60 min |
| 5 | Livery | 45 min |
| 6 | Occlusion, proxy, levels of detail, pack, look in the simulator | 30 min |
| 7 | Three rounds of "three worst things next to the photo" | the rest |

A build without pictures takes 5 to 15 s, a Cycles picture of 1600 x 900 takes 2 to 6 s (30 s when the PC is full).

## 1. Measure first

Do not trust heights from the dossier. On the MTI they were up to 0.24 m too high, because they came from one photo without perspective. Plan positions were good.

1. Read marks with `python tools/blender/crop.py cat cat2-030 90 640 690 1000` (enlarged crop with pixel rulers). Good marks: tips, corners of the transom, centres of round fittings, hinges, corners of lettering. Mark the starboard and the port one: they are one mirrored point.
2. Write `fleet/<id>/marks.json` (format in `lib/kf/photos.py`, example in `fleet/cat/`). EXIF tells the lens: `python -c "from PIL import Image; print(Image.open('x.jpg').getexif().get_ifd(0x8769))"`. DJI drones have 28, 70 and 168 mm. Give `"about": true` when you guess. One photo with the boat out of the water gives the keel line: add free points with y fixed to 0.
3. `kf.photos.calibrate('<id>')` writes `cameras.json`. Median error of 1 to 2 px is good. A mark far above the others is misread: fix it.
4. Then measure everything else: `kf.view.triangulate(boat, {photo: (u, v), ...}, port)` for points, `kf.photos.height(...)` for curves (plan photo gives x and z, the same curve in an oblique photo gives y), `kf.photos.on_plane(...)` for silhouettes.

No plan photo or too few photos: use the dossier and the old mesh (`kf.legacy.load(id)`), and check heights with the length of a known part (engine, person, wheel).

## 2. Lines: `kf.fair`

```python
from kf import fair
joint = fair.batten(z, xy, .004)          # stiffest curve within 4 mm of the points; joint(z) -> (n, 2), joint(z, 1) slope
width = fair.pchip(z, w)                  # through the points, never overshoots: widths, fades
deck  = fair.Field([lambda t: t**0., lambda t: t**2, lambda t: t**6], marks, stiffness)   # height field through scattered marks
```

* A point table read from photos scatters by a centimetre. A glossy deck shows a tenth of a millimetre. Raise the tolerance or the stiffness until the zebra is calm. For a long foredeck use `Field` with 0.1, for a sheer with a real wave 0.0002 (it can be a function of z).
* The old boat: `old = kf.legacy.load('sport')`, then `old.sheer()`, `old.chine()`, `old.keel()`, `old.section(z).bottom(x)`, `.outer(y)`, `.corners()`. The physics shell: `kf.legacy.pressure('sport')`. **Under water follow these within 15 mm** (contract 6.3): `kf.view.deviation(mesh, old.skin_mesh(), where)`.

A hull from lines:

```python
from kf.fair import Knot, Section
HULL = Section([Knot(keel, round=.02), Knot(strake_in, round=.004), Knot(strake_out, round=.006),
                Knot(chine_in, round=.008), Knot(chine, round=.005, name='chine'),
                Knot(side_mid, smooth=True), Knot(sheer, round=.03, name='sheer'),
                Knot(deck_mid, smooth=True), Knot(centre)], z0, z1)
```

Each line is a function `z -> (x, y)`. A plain `Knot` is a hard corner that gets a real rounding of `round` metres, `smooth=True` lets the section pass without a corner. `HULL(u, z)` gives points, `HULL.lines(.1, bend=2)` the u values a mesh needs. A free surface is just a function `f(u, z) -> (n, 3)`; the MTI deck is one (`shape.deck_surface`), with creases added as `_bend(x - line, radius)`.

## 3. Meshes: `kf.skin`

```python
sh = skin.sheet(S, us, zs, holes=[opening], gaps=[Gap(hatch, 'hatch')], lines=[crease], splits={'name': loop})
m  = sh.part('', 'paint_metallic_livery', girth)      # the skin, and sh.part('hatch', ...) the lid
```

* Curves are closed loops in **(u, z)**. Bring plan or side view curves there with `skin.on_surface(S, curve, axis, u0, u1)`. Give them a point every 10 to 60 mm: `fair.densify(fair.rounded(corners, radius), .05, closed=True)`.
* A hole that crosses the centreline runs a little beyond it (see `opening()` in the MTI).
* `Gap(curve, name, width, round, depth)` cuts a shut line, `skin.gap_walls(S, gap, material)` makes its rolled edges, walls and dark floor. 6 mm wide, 2.5 mm round, 16 mm deep looks right.
* `lines` are open curves the mesh must have edges along. **Every crease needs one**, else light flickers across it.
* `skin.pad(S, us, zs, border, channels)` is SeaDek foam or non-skid with crossing channels, `skin.panel(S, curve, lift)` a raised or sunk plate, `skin.rim(S, curve, profile)` a coaming or rolled edge, `skin.roll(radius, depth)` its profile, `skin.sweep` and `skin.tube` rails.
* `skin.offset(S, curve, d)` is metric on the surface, whatever u means.
* `skin.Girth(S, u0, u1, z0, z1, zero=u)` gives texture coordinates in metres. Always pass it for painted skin.
* Wrong side out: `flip=True`. Faces follow the normals, so a surface with u from port to starboard and z aft needs it.
* `skin.closed(sections)` makes the proxy.

Guide for triangles at the nearest level: skin 20,000 to 26,000 (cells of 0.1 m), deck details 8,000, hardware 10,000. All in all at most 55,000, because cockpit and engines share the 100,000.

## 4. Look at it: `kf.view`

* `kf.view.zebra(out, objs, view)`: stripes must run as calm lines. A kink is a kink in the surface, a wave is noise in your points, a jagged spot is a crease without a `lines` entry. Do this before anything else.
* `kf.view.compare(out, kf.view.find_photo(id, key), kf.view.photo(id, key), objs)`: photo above, render from the same camera below. With calibrated cameras they must lie on each other.
* `kf.view.shot(out, objs, view)`, `sheet`, `helm(out, station)`; `water=None` in a shot shows the bottom.

## 5. Livery: `kf.livery`

One texture of 4096 px. The skin is laid flat in charts: metres along the section and station z, exactly what `Girth` wrote into uv0. You paint in metres, on the flat pattern, so nothing smears. `Skin` keeps the charts of both sides, you give it starboard halves:

```python
paint = kf.livery.Skin(4096)
paint.add('deck', deck, cut=(.35,))                  # a long part in two charts, more pixels per metre
paint.add('side', side, cut=(.35,))
paint.add('letters', letters, 1.6, across=True)      # one chart across the centreline, port has negative g
paint.add('name', name_field, 2.5)                   # lettering: a part of its own (splits=...) with 2.5 times the pixels
paint.edge('deck', walls, plan_uv(walls.P))          # gap walls and rims take their colour from the chart beside them
paint.place()

art = kf.livery.Art(paint.atlas)
art.fill('*', '#b4bcc4', rough=.3, metal=.65)
art.stripe('deck', line, width, '#0d1219', rough=.26, metal=0)         # 'deck' reaches all charts of the deck; width 0 = needle point
art.polygon(['side', 'name'], corners, '#e9ecee')                      # paint a stripe on every part it crosses, also the lettering field
art.text(['name_s', 'side_s'], 'VA 1128 D', (.16, -2.6), .074, along=(0, -1), up=(-1, 0), colour='#dfe5ea', edge='#141b24', edge_width=.004)
```

* **Read the art from the photos**: `t = kf.livery.Trace(camera, mesh_on_that_side, stretch)`, then `t([(1518, 948), ...])` turns pixels into (g, z). Make lines fair again: `Marks.fair` in `fleet/cat/art.py`. Marks of one photo pixel become kinks otherwise.
* `kf.livery.fit(clean_letter, traced_corners)` puts straight, clean letters on hand-read corners and tells the largest error.
* Lettering reads the right way round when `along` follows the reading direction seen from outside: on starboard towards the bow (z falls), on port towards the stern (z rises). On a side chart with g counted downwards, `up` is (-1, 0).
* `metal` is where the engine lets paint sparkle: .65 for metallic paint, 0 for plain colours, film and lettering.
* `art.shade(...)` with `livery.noise(seed, metres)` gives wear. Keep the roughness change on a big deck below .02, more looks like clouds.
* Use neutral colours: photos in the shade are blue from the sky. Take them from a photo in the sun.

## 6. Hardware, occlusion, export

* Cleats, latches, hinges, lights, hoses, screws, rails: `from kf.soft import hardware as W`, picture `C:/Claude Scratch/BoatSim/shots/kit-soft/sheet/hardware.jpg`. Seats, glass, belts: `kf.soft`. Do not model them again.

```python
f = kf.fittings.Fittings(S.deck_surface, lambda x, z: deck_uz([(x, z)]))
f.put(W.cleat_flush.shell(length=.215, detail='mid'), x, z)            # 'mid' for everything outside
f.put(W.hinge_flush.shell((.055, .05), detail='mid'), x, z, forward=(1, 0, 0))
ware = skin.both(f.mesh())
```

* Materials only through `kf.material(name)`; names in `design/materials.md`. No clear coat, sheen or transmission, the engine adds them.
* Occlusion: `ao = kf.bake.occlusion(paint.painted, [*paint.edges, under, ware])`. Painted parts get it in the texture, all others in the alpha of the vertex colour. One call, two GPU jobs, about 20 s.
* `rough, metal` and the picture come from `art.save(folder, id)`, then `kf.bake.textured(name, picture, kf.bake.orm(folder, id, ao, rough, metal))` makes the material.
* Nodes: `hull`, `deckware`, `lamp_port`, `lamp_starboard`, `lamp_white`, `proxy` under `kf.pack.root(id, id=..., length=..., beam=...)`. Join everything of one node into one Mesh: one draw call per material.
* `kf.pack.lods(hull, deckware)`, `kf.pack.export([root, *objs, proxy], 'assets/fleet/<id>.glb', max_kb=1600, max_tris=60000)`.
* See it in the engine in seconds: `cd "C:/Claude Scratch/BoatSim/wt/fleet-runtime" && node tools/showroom.mjs --boat <id> --light sun --cam bow --assets "<your worktree>/assets" --out <dir> --name x`.

The GPU is shared. Wrap a series of pictures in `with hz.gpu_slot():` so you queue once.

## Typical mistakes

| You see | Cause |
| --- | --- |
| Waves in the zebra | tolerance too small, too many points in a line, `pchip` where a `batten` belongs |
| Broken stripes along a crease | crease missing in `lines`, or its rounding is wider than the spacing of the lines |
| Hole not cut, or everything gone | loop not closed beyond the edge of the surface, or drawn in (x, z) instead of (u, z) |
| Lid or pad inside out | `flip` missing |
| `no part ''` | the holes cover all of the sheet |
| Line down the centre | the surface is not level at x = 0: use even powers or mirror the control points |
| Texture stretched at the bow | uv0 without `Girth` |
| Boat too tall next to the photo | heights not measured, see step 1 |
| Crash in Blender (`EXCEPTION_ACCESS_VIOLATION`) | a face with a doubled corner made without `Mesh` |

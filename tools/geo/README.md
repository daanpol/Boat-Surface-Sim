# Real places: from public map data to `assets/world/<id>`

Format version 1, 23 December 2026. Owner: world-core. The readers are `src/world/pack.js` (files), `src/world/chart.js`
(race table) and `src/world/world.js` (scene). Change a format only together with its reader and this page.

```
geo/venv/Scripts/python tools/geo/build.py keys                 # everything, about 10 minutes
geo/venv/Scripts/python tools/geo/build.py keys --only bed,chart # single parts: tiles bed trees lists chart world
geo/venv/Scripts/python tools/geo/build.py keys --look           # writes check pictures to geo/<id>/look/
```

Inputs stay outside the repository in `C:/Claude Scratch/BoatSim/geo/<id>/raw` (set `KEEL_GEO` for another root).
Intermediate rasters go to `geo/<id>/work` and can be deleted. Outputs are reproducible: same inputs, same bytes.

## 1. Frame

| | |
| --- | --- |
| axes | x east, z south, y up, metres. Row 0 of every raster is the north edge |
| origin | the middle of the start line, `x = E - E0`, `z = N0 - N` in the projected grid of the sources (UTM). No rotation |
| y = 0 | mean water level. Lakes: the usual summer level. Say in `world.json` which height that is |
| heading | radians, 0 = north, clockwise |
| curvature | far tiles (more than 6 km from the course) are lowered by `d²/(2·6371000·1.17)`, d from the middle of the course. The builder does it |

## 2. Files of a place

| File | Content | Typical size |
| --- | --- | ---: |
| `world.json` | frame, tile list, ground materials, credits | 6 kB |
| `height.bin` | pack: section `t<i>` = heights of tile i, `bed` = sea bed square, `shelter` = wave shelter | 1.2 MB |
| `ortho.webp` | colour pages, 512 px each, 8 per row, page i belongs to tile i | 3 MB |
| `cover.webp` | land cover pages, 256 px each, 8 per row | 0.4 MB |
| `bed.webp` | kind of the sea bed over the bed square: R sand, G seagrass or weed, B rock, rest mud | 0.5 MB |
| `trees.bin` | pack: section `trees` | 0.4 MB |
| `lists.bin` | pack: section `lists` = JSON for `src/world/structures.js` | 0.1 MB |
| `../../src/world/<id>-chart.js` | gates, start pose, depth classes. Pure text for Node tests, race logic, minimap, chart plotters | 30 kB |

A pack is `'KWP1'`, `uint32` length of the header, JSON header, gzip'd sections (`lib/pack.py`, `src/world/pack.js`).

### 2.1 Tiles: one quadtree for ground, height queries and colour

`world.json.tiles = {n:257, page:512, margin:8, list:[[x, z, size, error, step, flags], ...]}`

- A tile is a square with its north-west corner at `x, z`. `size` is a power of two times 128 m (64 m is allowed for a jewel
  like a harbour). Tiles never overlap. Nothing is drawn where there is no tile, so leave open water out.
- Heights: 257 x 257 samples on the corners and edges, `x + c·size/256`, whole centimetres, stored with `step` cm.
  Land and bed are ONE surface: continue it under water to at least -2.5 m near the course.
- The page turns the heights into triangles when it loads: right-angled triangles, refined until the surface is within `error`
  metres (four times finer around y = 0, so the waterline is crisp). Triangles that lie completely below -3 m are dropped.
  So a fine tile costs bytes, not triangles.
- Colour page: 512 x 512 with a margin of 8 texels that shows the neighbourhood, `ground = x + ((i+.5-8)/496)·size`.
  Texel size = size / 496: 128 m tile 0.26 m, 256 m 0.5 m, 512 m 1 m, 2 km 4 m.
- Cover page: the same area with 256 texels and margin 4, so both use the same uv.
- `flags`: 1 = the heights include the tree crowns (far tiles where no single plants stand), 2 = never seen in the mirror,
  4 = casts no shadow (far tiles).

Rule for the tile size: the texel should be about 1/2000 of the distance from the racing line, never finer than the photo.
Everything a boat can reach and that carries houses or a beach gets 256 m or 128 m tiles. 60 to 100 tiles is a good place.

### 2.2 Colour = albedo, not a photo of light

`ortho.webp` holds sRGB coded **albedo** under neutral light. The engine adds sun, sky, shadow and haze. So remove:
sun shadows, glare on water, boats and wakes, haze, trees (3D plants stand there: write the soil or lawn below them) and roofs
of houses that exist as models (write the yard). Check values (linear): white coral sand .45 to .60, concrete .30 to .40,
bright gravel .35, asphalt .06 to .12, dry grass .14 .13 .07, lawn .06 .09 .03, leaf litter .06 .05 .03, conifer forest from
above .03 .045 .02, granite .20, limestone .35, fresh snow .85. Under water: the albedo of the bottom with the water removed.

### 2.3 Cover

RGBA weights 0..1, the rest up to 1 is the base material: R soil under trees, G paved or built, B sand or gravel, A mud, marsh
or reed bed. `world.json.ground = {base:'grass', cover:['litter','asphalt','sand','mud'], steep:'limestone', shore:'coral'}` names
the close-up material of each channel, files `assets/world/ground/<name>.webp` (shared by all places).
The channel R also darkens the ground under crowns (soft sky shade), so write crowns with a soft edge about as wide as the crown.

### 2.4 Sea or lake bed

`world.json.bed = {n:2048, x, z, span}`: `x, z` is the MIDDLE of the square, samples on cell centres, outside the square the edge
continues. `height.bin` section `bed` (n x n heights) and `shelter` (256 x 256 values, 0 = flat water, 1 = open sea, very smooth).
`bed.webp` 2048 to 4096 px over the same square, linear data.

### 2.5 Trees

Section `trees` of `trees.bin`, columns one after the other (all x, then all z ...), little endian: `uint16 x, uint16 z`
(1/65535 of its cell), `int16 y` (ground, cm), `uint16 height` (cm), `uint8 yaw` (256 = full turn), `uint8 tint`, `uint8 species`.
Header facts: `species` (names of the plants kit, see design/log/plants.md), `cell` (128 m), `cells` = `[[x, z, first, count], ...]`.
Order: by cell, inside a cell by species, then random, so the first part of a run is a valid thinner wood.

**Woods.** A list costs 8 bytes per plant, so list only surveyed single trees, hedges, gardens and the first row at the shore.
Closed woods go into section `woods` as a raster of 8 m cells (three bytes per cell: species + 1, height in quarter metres, cover)
and the page grows the same single plants from it every time (`src/world/woods.js`). 300,000 trees cost about 100 kB.

### 2.6 Lists for the structures builder

JSON object, every key optional, fields as agreed with structures (metres, world frame, headings in radians):
`bridges, buildings, docks, walls, roads, poles, marks, floats`. See `design/structures.md` and `src/world/structures.js`.

### 2.7 Chart

`export default {id, origin, crs, start:{x,z,heading}, laps, gates:[[x,z,heading,half],...], line:[[x,z],...], grid:{x,z,cell,cols,rows}, depth:'...',
marks:[{x,z,name,number,colour,shape,kind:'race'|'channel'}], names:[[x,z,'Pigeon Key','island'|'channel'|'bridge'|'town']],
lines:[{kind:'bridge'|'road',points}], solids:[{x,z,r}|{x,z,w,l,heading,y0?,y1?,deck?}], cameras:[{name,x,z,y,fov?,kind}], credit}`.
A gate is `[x, z, heading, half, clear?]`: `half` counts, `clear` is the free half width of a bridge opening. `solids` end a race on
contact unless they start (`y0`) more than 2.5 m above the water, decks steer the helicopter. `depth` is run length text over the classes land, 0, .5, 1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 15,
25 m. `src/world/chart.js` opens it: `openChart(table).depth(x,z)`.

## 3. A new place

Write `tools/geo/places/<id>.py` with the names below. `places/keys.py` is the worked example. `lib/` has the tools.

| Name | What |
| --- | --- |
| `ID, TITLE, FRAME, CREDITS, GROUND` | constants |
| `prepare(work, raw)` | build and cache your master rasters |
| `roots()` | list of `(x, z, size)` of the top squares, near and far |
| `split(x, z, size)` | 'skip' (no tile), 'keep' or 'split' into four |
| `heights(rect, cell)` | Grid of metres, any rectangle and cell size |
| `ground(rect, cell)` | `(albedo Grid [h,w,3] linear, cover Grid [h,w,4])` |
| `error(x, z, size)` | tolerance of the triangles in metres |
| `bed()` | `{x, z, span, heights, kind, shelter}` or None |
| `plants()` | columns `x z height yaw tint species` (y is taken from `heights`) |
| `woods()` | optional: `{grid: Grid of species + 1, height, cover, kinds: [{name, spacing}]}` |
| `lists()` | dict for structures |
| `chart()` | dict with start, gates, line, marks, names |

`lib/raster.py` frames, grids, reading and filtering; `lib/points.py` lidar point clouds (COPC, EPT); `lib/photo.py` colour, shadows,
water removal; `lib/plants.py` tree tops from a canopy model, filling of woods, hedges and shrubs; `lib/built.py` houses from
footprints and a surface model; `lib/shelter.py` wave shelter; `lib/tiles.py` quadtree and pages; `lib/pack.py` files.

Then: `src/world/<id>-chart.js` is imported in `src/courses.js`. The scene needs no new code. Race day gear that only your place
has goes into `src/world/dressing-<id>.js`.

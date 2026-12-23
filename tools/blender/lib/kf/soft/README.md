# Soft goods, screens and deck hardware (`kf.soft`)

Seats, pads, belts, soles, windscreens and 46 deck fittings for all ten boats, in real dimensions and with contract
material names. Everything is made from code; no downloaded models or textures are used.

![every part](sheet.jpg)

## Using a part

```python
from kf.soft import hardware as W, seats as S, glazing as G
from kf.soft.base import frame

cleat = W.cleat_riva(detail='near')                       # one Blender object
hull.join(W.cleat_riva.shell(detail='mid'), frame(point, normal, forward))   # many parts in one mesh
near.add(shell.geo())                                     # into a parts tree of kf.helm
```

- **Anchor**: the origin is the mount, +Z points out of the surface, +Y to the bow. Seats stand on the floor and look
  along +Y. `frame(origin, out, forward)` gives the placement matrix. In simulator axes use `shell.join(part, TO_SIM)`
  or draw the shell in simulator axes and call `.geo()`.
- **Detail**: `near` for a helm at arm's length, `mid` for the outside of a hull, `far` for the distant cockpit.
- **Finishes**: short keys (`chrome`, `vinyl_white` ...) in `base.FINISHES`. A boat adds its own with
  `base.FINISHES.update({'cream': ('leather_vinyl_cream', '#e6e0ce', .45, 0.)})`.
- UV0 is in metres with V along grain, warp, belt or up the pane. Point colour `Color`: rgb is a tint (dirt in seams),
  alpha is occlusion. Grain, weave and varnish are drawn by the engine.

## Sewing something new

```python
from kf.soft import quilt as Q
s = Shell()
skin = Q.Skin(Q.swelled(Q.plane(), Q.crown(.5, .5, .012)), box_outline(.5, .5, .05), seams=Q.pleats(.5, .5, 6),
              cover='vinyl_white', roll=.03)
skin.sew(s, 'near')                  # the cover; skin.wall(...) the side band; skin.back(...) a hard shell behind it
```

A `Skin` lays a flat pattern (u, v in metres) on any surface function and sews it: `Seam` has depth, reach, fold,
pucker, welt (piping) and thread. Patterns: `pleats`, `channel`, `rows`, `diamonds`, `ogee` (opposed waves), `border`.
The cloth is triangulated along the seams, so valleys stay sharp while plain cloth costs almost nothing.
Seats are tables: `seats.STYLES` lists height, reach, half width, bolster and centre panel per station.

Glass works the same way: `glazing.Sheet(sill, head)` is the surface between two guide curves; `pane`, `rim`, `rail`,
`post`, `bolts` put glass, gasket, frame, posts and fasteners on it. The complete example is
`tools/blender/fleet/aquarama/helm_screen.py`.

## Checks and this table

    node tools/blender/run.mjs tools/blender/lib/kf/soft/sheet.py -- --out <folder> --module hardware,seats,belts,glazing,floors --readme

builds every part at three levels, checks for broken numbers, normals and covered holes, renders the sheet and
rewrites the table. Seen from the front: `--turn 208`.

## Known limits

- The wavy quilting (`ogee`) of the MTI seat is the slowest part (about 8 s) and the heaviest (25,000 triangles near).
- Belts lie on an empty seat. A seated driver gets the straps of the crew kit; `belts.points(seat)` gives the anchors.
- `shell.py` overlaps with `kf/helm/geo.py`; both kernels grew at the same time. `Shell.geo()` is the bridge.

## Parts

<!-- parts -->
<!-- /parts -->

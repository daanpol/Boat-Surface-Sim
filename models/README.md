# KEEL 36 fleet studies

The ten visible models are built from new Blender geometry in [fleet.py](../tools/fleet.py). No simulator display mesh is imported into Blender. Hydrodynamic calculations use separate pressure surfaces. The B24 uses an additional pressure shell generated from its Blender stations. The real boats supply visual references. Cockpit layouts, colours and small graphics are interpretations, and KEEL’s equipment can differ from the photographed equipment.

## Review and rebuild

Open [KEEL-Fleet.blend](KEEL-Fleet.blend) in Blender 4.4.3. Each collection has one boat, with the bow facing +Y. Isolate a collection and use Material Preview to see the packed instrument cards. Card readings are illustrations. In WebGL 2 the dials update from the trial, with engine speed estimated from the audio engine model. The driver can look around with the mouse and zoom with the wheel. Steering and throttle controls animate. Physical switches shown on the console are decorative.

The builder runs in an empty background scene. It overwrites the generated models, so keep manual edits to the blend file in a separate copy. Use the repository root and set CHROME to your local Chrome executable. The font outlines use Windows Arial and Georgia where available.

```powershell
node tools/studio-dials.mjs
blender -b --factory-startup --python-exit-code 1 --python tools/fleet.py
node tools/studio-gear.mjs
node tools/bake-ao.mjs
npm.cmd run build
node --test tests/blender-fleet.test.js tests/bow-lofts.test.js tests/pbr-film.test.js
```

[Triangle budgets](triangles.json) include standard running gear and movable appendages. The simulator loads only the active design and the selected preview. The engine converts Blender coordinates to Y up and negative Z forward and keeps the original steering and throttle pivots.

## Contact shading in 36

After changing a mesh, run `node tools/bake-ao.mjs`. It builds a triangle hierarchy from the exported Blender geometry, traces short cosine-weighted rays and saves one normalized byte per vertex in [contact-ao.gz](contact-ao.gz). The archive includes the mesh digests checked by the regression suite. Moving controls only cast baked shadows within their own pivot group. The baker skips glazing and instrument faces, and reduces the influence on long edges to limit interpolation across entire panels. Broad ambient occlusion still runs on the live hull volume. The additional data leaves triangle counts, pressure surfaces and physical motion unchanged.

## Bow lofts in 35.3

The forward lines use [cubic B-splines](../tools/loft_lines.py) with shared longitudinal stations for breadth, height and section shape. This keeps the sheer, deck and bottom flowing through the same stations, even where they are closely spaced at the stem. The U-11 retains its intentional pad break. The B24 uses its previous pressure shell independently of the visible bow.

[The export checks](../tests/bow-lofts.test.js) compare [sampled bow lines](bow-lines.json) to both sides of the actual simulator meshes. They also check for unwanted peaks, troughs and alternating curvature in profile and plan.

The offline viewer at `References/KEEL35/bows.html` compares matching side and overhead Cycles renders and shows the new three-quarter view. To recreate it, render `fore,fore-plan` into BEFORE with the archived models and `fore,fore-plan,fore-quarter` into AFTER with the current ones. The optional last argument after the angle list in `studio.py` selects the model directory. Run `node tools/bow-review.mjs BEFORE AFTER References/KEEL35/bows.html` to embed all 50 images.

## KEEL 35 reference library

The [photo manifest](reference-photos.json) lists 379 files by boat and view, with the original page and image URLs. Photographs stay local and out of the simulator. The individual listings identify the target boats. The race sets use the photographed race number, team, livery and season. These identifiers do not verify a hull serial number or rule out replacement parts between events.

| Model | Photos | Stock triangles | Primary source |
| --- | ---: | ---: | --- |
| Riva Aquarama Special | 50 | 84,964 | [1974 listing](https://bringatrailer.com/listing/1972-riva-aquarama-special/) |
| MTI 340X | 45 | 95,091 | [2027 factory listing](https://marinetechnologyinc.com/used-boats/2027-mti-340x/) |
| Mannerfelt B24 V-13 | 22 | 83,184 | [Guernsey race one](https://www.guernseymotorsport.com/rya-national-powerboatsguernsey-race-1) |
| Sea-Doo RXP-X 325 RS | 23 | 47,746 | [Blue test craft](https://watercraftzone.com.au/sea-doo-rxp-x-325-review-speed-tests-prices-and-specifications/) |
| DAC Team Vietnam No. 1 | 25 | 45,443 | [2024 driver gallery](https://www.f1h2o.com/drivers/2024/jonas-andersson) |
| U-11 Miss FLAV-R-PAC | 37 | 62,766 | [2025 team gallery](https://u11racing.com/gallery-2025) |
| Apache 41 Warpath | 80 | 89,741 | [1984 No. 69](https://bringatrailer.com/listing/1984-apache-41-offshore-racing-boat-warpath/) |
| Cigarette 42X | 25 | 90,862 | [2018 listing](https://boatzon.com/boat-detail/used-cigarette-42x-2018-1515-se-17th-street-fort-lauderdale-fl-33316-fort-lauderdale-fl-us-1792084668802) |
| Sea Ray SPX 190 OB | 29 | 56,707 | [2019 listing](https://boatzon.com/boat-detail/used-sea-ray-spx-190-ob-2019-13825-old-dixie-hwy-hudson-34667-fl-hudson-fl-us-1771468846910) |
| Windy 39 Camira | 43 | 61,501 | [Levanter listing](https://www.berthoninternational.com/yacht-sales-brokerage/yachts-for-sale/windy-39-camira-levanter/) |

The Aquarama uses the Special's raised forward sheer, turned-in stern, cream and turquoise upholstery, varnished planking, chrome screen and port helm. The 8.78 m by 2.60 m nominal dimensions follow the [Aquarama Special specifications](https://www.rivaclubsweden.se/en/start-aquarama-sp/). KEEL keeps Aster 12 as the simulator name for the Windy model to preserve the existing projects and controls.

V-13 is the white B24 with red wingtips in Guernsey. [Race two](https://www.guernseymotorsport.com/rya-national-powerboatsguernsey-race-2) adds the moving side views. The modern U-11 uses the [team's plan and profile drawings](https://u11racing.com/boat) as supporting geometry, outside the count of photographs. The MTI's nominal length and beam use the [340X specification](https://marinetechnologyinc.com/boat/). Its centre step extends aft of the engine brackets.

## Multi-view results

The 35.2 revision adds a sculpted nose and vents, angled speaker housings, seat and boarding platform fittings to the Sea-Doo. The B24 gains mirrors, a dark canopy roof, escape hatch details and revised wingtips. On the Apache, the fixed dashboard now follows the surrounding deck. Longitudinal smoothing reduces ripples along the F1 sponsons, MTI, Cigarette and Windy hulls.

Select **35.2 outline** to compare the prior mesh in dashed gold with the current one in cyan. Each version has a separate camera fit to the same points. Select **Changed result** to see the angles that crossed the threshold.

The [measurement file](photo-checks.json) contains target points, fitted camera, projected positions, before and after peaks, and SHA-256 digests of the exported meshes. Open `References/KEEL35/multi.html` for the interactive review. Select a boat and use the arrow keys to step through the source frames. The first entry for a boat is its largest measured miss. Orange points are over tolerance. Use **Full photo** for context and **Blender** in the display menu for studio angles.

Each boat has one static mesh across all camera angles. [Section adjustments](../tools/sections.json) move the same port and starboard sections together. [The bake](../tools/fairing.py) excludes the forward half of the stored longitudinal extent from photo adjustments. It blends them in over the next 29% with a quintic curve, moving the fixed trim, rails and deck with the aft hull. The steering and throttle pivots follow the geometry as rigid assemblies. The Sea Ray also gained console switches, bow speakers and grab rails, locker and cup details, screen supports and a folding ladder assembly.

The photo set includes 194 traced exteriors and partial views, 12 control views and 13 Sea Ray component views. Windy uses 14 preview frames from the [Levanter walkthrough](https://www.youtube.com/watch?v=_bDnXGdd_Fg) and Sea-Doo uses 11 from the [Watercraft Zone test](https://www.youtube.com/watch?v=XbNO5u8dvRc). They supplement the photographs. [Frame metadata](../tools/frames.json) records the source times and the 320 × 180 regions within the preview sheets. Frames in the same sequence can be very similar. Some race shots have spray, people or equipment crossing the measured edge.

| Boat | Exterior or partial views | 35.2 ≤1% | 35.3 ≤1% | Largest miss | View |
| --- | ---: | ---: | ---: | ---: | --- |
| Riva Aquarama Special | 24 | 21 | 6 | 3.545% | riva-256 |
| U-11 Miss FLAV-R-PAC | 22 | 22 | 14 | 1.422% | urg25-130 |
| Apache 41 Warpath | 23 | 23 | 18 | 2.800% | apache-243 |
| DAC F1 | 22 | 20 | 12 | 3.184% | f1-025 |
| MTI 340X | 23 | 19 | 9 | 2.292% | cat2-005 |
| Mannerfelt B24 V-13 | 20 | 8 | 3 | 4.700% | bguernC-055 |
| Windy 39 Camira | 24 | 16 | 7 | 3.763% | lv-013 |
| Cigarette 42X | 20 | 14 | 7 | 1.701% | c42-059 |
| Sea-Doo RXP-X 325 RS | 21 | 11 | 4 | 4.035% | pwc-104 |
| Sea Ray SPX 190 OB | 7 | 5 | 2 | 3.655% | spC-001 |

Across all ten boats, 82 of 206 exterior or partial checks pass, down from 159 in 35.2. Protecting the forward loft moved 77 previously passing views outside tolerance. Of 3,348 sampled points, 2,232 meet the threshold. All 124 misses are available under **Over 1%**.

The Sea Ray has seven usable exterior views of the selected boat. Its other 13 checks compare [component landmarks](../tools/detail.py) on the ladder, windshield, bow seats, dashboard, stereo and aft bench. These use feature span as their denominator. 0 of 13 component views pass. Their maximum errors range from 3.77% to 20.13%. Hardware can be open or folded in the photos. They are reported separately and excluded from the exterior totals.

### What the numbers measure

For a traced view, restore the original aspect ratio of the [hand-picked samples](../tools/traces.json) and use the larger of their horizontal and vertical spans. Project the exported geometry through the fitted camera, scan for extremal edges along both axes and measure each sample's distance to the nearest such edge. Divide by the span and take the largest percentage. All samples in a view must be at or below 1% for the view to pass. The original 12 control views use their recorded crop spans and include named 3D landmarks. The table counts a control photo only once.

These are one-way fitting errors at marked points. Other parts of the silhouette can disagree even when all marked points pass. The same observations were used to fit and score the model. The input photos lack calibrated cameras. Water, spray, nearby objects, lens distortion and manual tracing affect the result. In some distant shots, 1% is only one or two source pixels. The B24's bguernC-055 has an ambiguous deck seam and a partially submerged keel. The Sea-Doo's pwc-094 is hidden in spray below the rub rail. Keep these cases visible when assessing the fit. The numbers cannot establish whole-image accuracy or 3D dimensional accuracy.

### Recheck the exported meshes

Install NumPy, SciPy, Numba and OpenCV for Python. Run the following from the repository root. Verification reprojects the exported meshes, checks both coordinates and distances, recomputes component fits and writes the local interactive review. The original photos stay outside Git and are needed to see the backgrounds. The camera and error checks can run without them. The digest check rejects a stale measurement file after a geometry change. The gold outlines in the saved ledger are display data from the earlier meshes. Recreating them requires the 35.2 exports and their ledger.

```powershell
python -B tools/audit.py
node --test tests/photo-fit.test.js
```

The 35.2 fitting tool [local_fit.py](../tools/local_fit.py) uses Clarabel to refine one symmetric surface and a separate camera for each photograph. Local fields have limited travel and taper at maximum beam and the hull ends. The fairing penalty samples second differences along 24 lines running from bow to stern. It can give more weight to the bottom than the cabin. The 35.3 bake limits those offsets to the aft region described above. The solver works on temporary copies in `node_modules/keel36`. Rebuilding the shipped meshes uses the saved sections directly.

For a new comparison, first preserve the previous model directory with its ledger and ten gzip files. After rebuilding, run the commands below from the repository root with the archived path in place of PREVIOUS. Only the collection step writes the new ledger. The contour and control measurements must use the same source points and spans as the archived version.

~~~powershell
python -B tools/compare.py --report
python -B tools/reproject.py --out node_modules/keel-check --restart 5
python -B tools/audit.py --collect --observations node_modules/keel-check --previous PREVIOUS/photo-checks.json
~~~

## Original control views and Blender review

The local comparison page at `References/KEEL35/compare.html` opens with the Riva. Use the view menu and the opacity control to compare the original photo with a Cycles render. The photo library at `References/KEEL35/index.html` shows the other angles and links to the sources.

[Camera annotations](../tools/views.json) contain the boat ID, source image key, crop [width, top, height], visible hull span, initial camera, bounds, 3D feature correspondences and sampled photo outline points. Crop coordinates are in pixels after scaling each photograph uniformly to the working width. Landmarks use KEEL metres, with positive X to starboard, Y up, Z aft. Each landmark row gives the feature name, its estimated x, y, z and the matching image x, y. Features include centres of curved fittings, panel edges and other locations between vertices.

[compare.py](../tools/compare.py) reads the exported indexed triangles and neutral pivots, projects them through a perspective camera and searches horizontal and vertical scan lines every half pixel for the exterior. It iteratively fits camera azimuth, elevation, roll, magnification, inverse distance and image centre. The camera fit uses both the landmarks and the nearest outline correspondences. The reported distances are Euclidean distances in the working crop divided by that view's visible hull span. This measures a sampled fit to the selected photos. Camera intrinsics and lens distortion are unknown. Fitting and scoring use the same points. A low residual does not guarantee independent accuracy, hidden or submerged shapes, colour, hardware, a match to every photo or centimetre accuracy in 3D.

| View | Points within 1% | Largest error |
| --- | ---: | ---: |
| Riva Aquarama Special · riva-084 | 43/43 | 0.941% |
| Riva Aquarama Special · riva-005 | 22/40 | 1.852% |
| Riva Aquarama Special · riva-116 | 27/38 | 1.304% |
| MTI 340X · cat2-030 | 48/48 | 0.907% |
| Mannerfelt B24 V-13 · bguern-028 | 40/40 | 0.968% |
| Sea-Doo RXP-X 325 RS · pwc-014 | 46/46 | 0.985% |
| DAC Team Vietnam No. 1 · f1it-087 | 34/34 | 0.930% |
| U-11 Miss FLAV-R-PAC · urg25-186 | 43/43 | 0.945% |
| Apache 41 Warpath · apache-035 | 35/35 | 0.926% |
| Cigarette 42X · c42-057 | 33/33 | 0.770% |
| Sea Ray SPX 190 OB · spC-003 | 28/37 | 1.011% |
| Windy 39 Camira · lev-010 | 19/35 | 1.794% |

To reproduce the camera fit, use Python with NumPy and SciPy. For the offline review, put the original photos under `References/KEEL35` using the manifest's relative paths and use the repository root as the working directory. `studio-gear.mjs` adds the neutral drive hardware to the renders. Drives and moving foils are excluded from outline measurements and are installed separately by the simulator.

```powershell
python -B tools/compare.py --report
node tools/studio-gear.mjs
blender -b --factory-startup --disable-autoexec --python-exit-code 1 --python tools/studio.py -- References/KEEL35 16 1320 aquarama,pwc,b24,unlimited,f1,warpath,sport,aster,cat,offshore fit,fit1,fit2,bow,aft,side,above,helm,fore,fore-plan,fore-quarter
node tools/review.mjs
```

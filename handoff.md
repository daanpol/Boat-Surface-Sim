# KEEL developer handoff

KEEL is a desktop WebGL 2 boat simulator distributed as one offline [Keel.html](Keel.html). This file has two parts: the state of **KEEL 42**, a complete overhaul that is paused halfway, and the guide to the **KEEL 41** code base it grows from.

# Part 1: KEEL 42, paused on 23 December 2026

Work continues on Saturday 26 December 2026. All builders and programs are stopped, and every unfinished file is committed on its own branch.

## Where everything is

| What | Where |
| --- | --- |
| Released KEEL 41 | branch `main`, unchanged |
| Tested state of 42 | branch `keel-42`, with its built [Keel.html](Keel.html) |
| Preview with the new MTI and the new spray | branch `wip/preview`, only to look at, never to merge |
| Unfinished work, one branch per subject | `wip/<name>`, listed below |
| Working copies on the build PC | `C:/Claude Scratch/BoatSim/repo` and `wt/<name>`. Create with `worktree.sh <name>`, remove only with `worktree-rm.sh <name>`, because `node_modules` is a junction |
| Rules, budgets, names, briefs, boat dossiers | `C:/Claude Scratch/BoatSim/design/`: start with `CONTRACT.md` and `AGENTS.md` |
| Handover note of every branch | `design/log/<name>.handover.md`: done, half done, next steps, numbers, traps |
| Map data, reference photos, recordings, captures | `geo/`, `refs/`, `downloads/`, `shots/` in the same folder. Reference photos never ship |

## What the owner wants

Everything at the level of a big studio game: all boats far more precise, cockpits after real cockpits, raw and real sound, photoreal water and surroundings, real map data for the Florida Keys and the hydroplane course, crews who hold the wheel and move with the physics, and a higher frame rate. Added on the way:

- Mercury Racing 500R outboards, modelled precisely, moving as they do in helicopter footage of Florida races.
- A foam trail on the water from photographic textures.
- Three new race boats from scratch: a Vector offshore racer, a race catamaran with twin 500Rs, and Miss GEICO with its two inboard engines, exactly.
- The helicopter view as a simulated helicopter (the XINSURANCE machine of the offshore races) with a stabilised camera ball under it.
- The Riva Aquarama exactly, with its flowing lines and V8 sound. This is a top priority.

Fixed limits from earlier work still hold (see Part 2): WebGL 2 only, one offline file, fair continuous bows, at most 100,000 triangles per boat with stock gear (crew and close cockpit counted separately), no sailboat, spray that lingers, old projects keep loading.

## Already in `keel-42`

- **Light** (`src/scene-depth.js`, `surface-tag.js`, `sky-probe.js`, `daylight.js`, `sun-field.js`, `sun-shadow.js`, `solid-light.js`, `picture.js`, `lens.js`): one scene pass, reversed depth to 200 km, the real sky as light source, sun shadows at three scales with a 1.5 mm window around the driver, ambient occlusion, automatic exposure. 431 tests, 419 passed, 12 skipped.
- **Speed** (`src/wasm.js`, `wave-query.js`, `wake-kernel.js`, `wake-worker.js`): waves and wake in WebAssembly without a compiler, `Ocean.sampleMany`, the next wake step in a worker. The physics part of a Keys frame fell from 5.5 to 1.9 ms on a busy PC. 446 tests, 434 passed, 12 skipped.
- **Open question about speed:** the same shot before and after the merge differs in 1.4 % of the pixels, in droplets and one foam patch. Sea, boat and horizon are equal. The cause is not known. It is step 1 of `speed.handover.md`.
- **Tools:** asset embedding and `--dev` builds in `build.mjs`, `tools/shoot.mjs` (repeatable captures), `tools/gpu-profile.mjs`, `tools/profile.mjs`, `tools/gpu-slots.mjs` (five graphics and twelve processor slots for the whole PC), the Blender library in `tools/blender/lib`.
- Independent reviews of the light and speed code were started and stopped by the pause. Run them again.

## Branches, state and first step

"Unseen" means that nobody has looked at the newest commit in the running simulator.

| Branch | State | First step |
| --- | --- | --- |
| `fleet-runtime` | New MTI with live screens, glass, wetness runs in the simulator. Last fixes unseen | Merge `keel-42` (one import conflict in `aero.js`, keep both lines), test switching boats |
| `kit-core` | Fleet library and MTI exterior (56,663 triangles). Newest commit never run, its parent is proven | Build the MTI again, black inner shell, sharp livery |
| `kit-helm` | Cockpit library with README, MTI cockpit at 115,185 triangles. Some skins face the wrong way, so water shows through | Turn the skins (list in the handover), rebuild the file |
| `kit-soft` | Seats, seams, hardware; complete Riva cockpit, slightly over budget | Look at the newest pictures, fit the new Riva hull |
| `boat-aquarama` | Riva lines lofted from the original drawing and 14 photos, bare skin builds | Look at it in the showroom, smooth the rail, show the owner the bare hull |
| `kit-drives` | Mercury 400R and F1 outboard done. Three small drives unreviewed. **500R not started** | Pack the two again, then the 500R |
| `spray` | Spray on the graphics card, all parts run | Prove repeatability (`tools/spray/replay.mjs`, `tests/spray-gpu.mjs`), then the shape of the plume |
| `light` | Second round: faster shutter, cooler shade, haze per place. Unseen | Capture plan `look2`, then compare |
| `water` | New sea shading, whitecaps, sea bed. Last two commits never compiled | Start the lab, fix shaders, merge `keel-42` |
| `foam` | 22 CC0 photos and the tool that maps them onto the water. No foam in the game yet | Finish the tile builder |
| `crew` | People in all ten boats with hands on the controls. Crashes in the browser after the last merge | One line in `src/crew/motion.js`: give the copied mesh its bounding sphere |
| `world-core` | Real Florida Keys near Marathon with both Seven Mile bridges and a 10.8 km course | Draw or remove the 75 anchored boats: they are solid but invisible |
| `world-washington` | Real course and Mount Rainier run. Trees, houses, bridges unseen | Merge `world-core`, build, look |
| `world-como` | Real terrain runs. Houses, ferries, haze unseen | Merge `world-core` (conflicts in `scene.js`, `world.js`) |
| `world-florida` | Swamp course ran once, F1 lake never built. **This branch does not build** | Run `tools/geo/build.py f1` once |
| `plants` | 46 species. Palms far too tall, two tests fail | Fix the length in `build.py`, build again |
| `structures`, `structures-seattle`, `structures-como`, `structures-boats` | Bridges and Pigeon Key run. Some walls are black. Many models are not exported | Run the corrected occlusion, export all packages |
| `ui` | New title, events, garage, HUD and workshop written. Never seen in the simulator | Look at the 25 lab pictures, then build |
| `cameras` | Chase, television, replay, stage. Tests not rerun after the last change | Run the four camera tests |
| `sound-engine` | Engine synthesis and powertrain. **Only `b9c16c6` may be merged**, the commit above it is uncalibrated | Calibrate, then finish the five Riva clips |
| `sound-world` | Water, wind, blows, rain, places. Last commit untested | Run its two test files, balance the levels |
| `outboard-motion` | Engine movement measured from six clips. No game code yet | Write `src/outboard-motion.js` from the numbers |
| `helicopter` | Research only: the machine is an AS350 B3, N773X. No photo shows a camera dome on it, so a real AS350 nose mount is planned | Photos, then flight model |
| `boat-offshore` | Cigarette 42X measured, unpainted geometry builds | Fix four faults, run the livery |
| `boat-warpath` | Apache measured. The drives sit at +/-0.23 m, the physics has +/-0.55 m | Make the draft skin run, then the new pressure shell |
| `boat-unlimited` | U-11 lines and photo fit. The builder script stops with an error | Find the infinite point in `deck_outline()` |
| `boat-f1` | F1 surfaces measured to about 3 mm. No mesh | Write `exterior.py` |
| `boat-geico` | Miss GEICO #113, 44 ft Victory, 2016 livery, twin Mercury 1650. Measured | Dossier, then the shape |
| `boat-cat500` | Jackhammer #42, 38 ft Valor, proven twin 500R. Measured | Dossier, then the shape |
| `boat-vector` | Vector V40, Martini livery. Photos and first cameras | Finish the calibration |
| `helm-warpath`, `helm-offshore`, `helm-f1`, `helm-unlimited` | Cockpits measured from photos, no pictures yet | See each handover |

Not started: exterior and cockpit of the Mannerfelt B24, Sea-Doo, Sea Ray and Windy (Aster).

## Order for Saturday

1. Settle the open question about speed and repeat the two code reviews.
2. MTI: `kit-helm`, `kit-core`, `fleet-runtime`, then merge. It is the model for every other boat.
3. `spray`, `crew`, second round of `light`.
4. Riva: hull, cockpit, own physics (2 x 350 hp, about 3,000 kg, 40 to 44 knots) and V8 sound.
5. `world-core` with the map colours of `geo/keys`, `plants`, `structures`, then `water` and `foam`, then the other places.
6. `sound-engine`, `sound-world`, `cameras`, `ui`.
7. 500R, engine movement, then Miss GEICO, Jackhammer and Vector, the other boats and their cockpits, and the helicopter.
8. Finish: frame rate on a quiet PC, file size, licences, documents, version numbers, full checks.

**Way of working.** Helpers run on Sonnet 5.6 and get the contract, the brief and the handover note of their branch. Start about a dozen at a time: with fifty, a test run of half a minute took twelve. Merge a branch into `keel-42` only after its builder says "ready to merge", its diff has been read, the tests pass and captures show no console errors.

## Open risks

- **File size.** GitHub refuses files over 100 MB. The sum of all budgets is larger. Options: drop the old `.gz` models, a denser encoding than base64, or publishing the file as a release.
- **Frame rate.** No gain is proven in the whole frame yet. The aim is 60 frames per second at 2560 x 1440 in every scene.
- **Licences.** New map data and recordings carry their credits in `tools/geo/places/*.py` and in `NOTICES.txt` of `sound-world`. Before release they all belong in [NOTICES](NOTICES.txt): Regione Lombardia (CC BY 4.0), OpenStreetMap (ODbL), NOAA, USGS, USDA NAIP, King County, CC0 authors.
- **Physics shells.** The real Riva, Apache, F1 boat and MTI differ from the old pressure shells by up to 20 cm. Each new hull needs a shell from the same lines.

# Part 2: guide to the code base (KEEL 41)

KEEL is a desktop WebGL 2 boat simulator distributed as one offline [Keel.html](Keel.html). Its two main uses are driving convincing boats in cinematic water and running repeatable experiments with hulls, propulsion, loading and sea states. A prettier render should preserve the forces, observations and saved trials that people use to compare designs.

**Start here.** Run the build, open the file in a hardware-accelerated browser and try `#pilot`, `#spray` and `#como`. Look from inside and outside. Press **1** for the helm, **2** for an eye-level pass, **3** for helicopter, **Space** to pause, **R** to reset and **F1** to mark up the current frame. The first demo frame can already have speed and a wake. Reset before measuring a standing start.

| When you need | Read |
| --- | --- |
| Operating instructions, settings, direct starts and trial conditions | [README](README.md) and [example projects](examples) |
| Why a force exists, units, estimates and calibration | [ESTIMATES](ESTIMATES.md) and the corresponding tests |
| Mesh sources, references, review and export | [Fleet notes](models/README.md), [reference index](models/reference-photos.json), [measurements](models/photo-checks.json) |
| Listening comparisons and audio provenance | [SOUND](SOUND.md), [credits](src/engine-credits.txt) and [third-party notices](NOTICES.txt) |
| Evidence by release, commands and publication rules | [TESTS](TESTS.txt), [package scripts](package.json), [AGENTS](AGENTS.md) |

## What should survive the next change

- **Stay on WebGL 2.** The owner preferred its actual performance. WebGPU, a Vulkan port and the separate WaveWorks 2.2 experiment were set aside. The supported build is `npm run build`. Some source hooks and older documentation refer to experiments. The standard file has no dependency on those experiments, an online service or a separate asset folder.
- **Preserve image quality when optimizing.** Compare identical cameras, weather, seeds, simulation times and frame sizes. Keep expensive effects adjustable. A lower default resolution or shorter spray lifetime changes the intended appearance.
- **Give the operator control.** The default visible wave rate is 30 FPS. The whole-frame cap is separate. Controls should be searchable and grouped. Preserve old projects, wave presets, the paused inspection view, hardware overrides and the one-file workflow.
- **Keep the fleet recognisable.** Use individual real-world references and original Blender geometry. Modern powerboats are the direction, with the classic Aquarama an explicit exception. Keep the Apache and F1 character, fair continuous bows, working helms and a ceiling of 100,000 triangles per boat including stock gear. A sailboat is outside the chosen fleet.
- **Let the hull and sea drive the picture.** A planing boat clears the resistance hump, carries less wetted length and throws spray farther aft. It should bank under steering loads. Offshore spray has a dense wet base, discrete sunlit drops, an aerodynamic mist tail and returning foam. Keep the pilot dry inside the cockpit while leaving water visible through glass and in tunnels.
- **Be precise about fidelity.** The simulator uses empirical loads, approximate optics and reconstructed models. Do not present an estimate as a measurement. The owner wants every view within 1% of its reference. The current checks fall well short of that goal.

### How the current design evolved

| Milestone | What it explains today |
| --- | --- |
| 19–23 | Fleet selection, drives rated in horsepower, water optics, hydroplane aerodynamics, pilot head dynamics and a 60 Hz pilot log established most of the simulation conventions. |
| 24–26 | Adventures, length-dependent planing, steering heel, GPU water work and drive spray made the same underlying trial useful for driving and inspection. |
| 31–32 | The WebGL 2 path gained three independently controlled seas, offshore cameras, longer-lived airborne spray and performance work on wake, spray and foam. |
| 33–35.3 | The fleet moved to original Blender meshes. Multi-view fitting improved landmarks but introduced wavy bows. Shared lofts restored fair lines at a measurable cost in point agreement. |
| 36–37 | Physical material controls, baked contact shadows, display transforms, film and a rebuilt marine atmosphere made lighting consistent across boat, water and sky. |
| 38–40 | Detailed droplets, camera-relative sound, denser planing spray and air-relative drag replaced several uniform-looking or uniform-sounding effects. |
| 41 | Hull-local dry volumes protect passenger spaces in the water, spray and weather passes. This release also brings the work since 35.3 into the main GitHub tree. |

## Development loop

Use Node.js 24 and the lockfile. A local Chrome or Chromium executable is needed for browser checks. Set `CHROME` to its absolute path on your machine. The Windows release checks also set `KEEL_LARGE_GRID=1`. Run from the repository root.

```sh
npm ci
npm run build
npm test
node tests/dry-interior.mjs
node tests/bow-render.mjs
node tests/volumetric-spray.mjs
node tests/race-cameras.mjs
node tests/fleet.mjs
```

[build.mjs](build.mjs) bundles the application and workers with esbuild, embeds fonts, CAD WebAssembly, models, audio, shader code, noise data and notices, and fills [the shell](src/shell.html). Edit the source and rebuild. Hand edits to the generated HTML disappear. An offline double-click of the built file is an important acceptance test. Browser previews can block file access, graphics or sound. The optional [native adapter](native/README.md) supplies a height patch for experiments. It is independent of normal offline operation.

`npm test` runs the Node `*.test.js` files. Many standalone `.mjs` browser trials are separate. A test that instantiates a boat directly can exercise fallback geometry. Always use a built-file check for final mesh appearance, shader linkage, user interaction and save/load. Some browser tests explicitly use software WebGL for reproducibility. Use the actual target GPU for performance.

### Useful starts

| Append to Keel.html | Look for |
| --- | --- |
| `#islands`, `#windsea`, `#atlantic`, `#classic` | Aster in the channel, Gerstner wind sea, open water and a compatibility baseline. |
| `#spray`, `#vortex` | MTI overhead and a low offshore pass. Inspect chines, stern plumes, glints, reflections and the wake. |
| `#pilot`, `#hydroplane`, `#blowover` | Unlimited at the helm, exterior running attitude and a free-flight trial. |
| `#keys`, `#f1`, `#hydro`, `#jam`, `#como` | Offshore course, tunnel race, Unlimited oval, watercraft slalom and Aquarama cruise. |
| [Aster-Thunderstorm](examples/Aster-Thunderstorm.keel) and [Aster-Storm](examples/Aster-Storm.keel) | Rain, lightning, wave-top spray, mist, wind direction, camera wetting and audio. |

## Application boundaries and time

[src/app.js](src/app.js) owns setup, project replacement, view changes, the trial loop and synchronization with the display group. Trace a value from the editor to the environment, the simulation step or draw call, then its saved representation. [storage.js](src/storage.js) assembles defaults from subsystem modules. [settings-dock.js](src/settings-dock.js), [editors.js](src/editors.js) and [wave-editor.js](src/wave-editor.js) are the entry points for the grouped panels and search. Use **Ctrl+K** to check discoverability.

1. Input comes from keyboard, pointer, touch or gamepad via [pilot.js](src/pilot.js). Adventure rules and gate timing live in [courses.js](src/courses.js), with scenery and UI kept separate. The opening selection pauses the simulation. Starting another trial replaces unsaved state.
2. Integrate the rigid body at 1/60 s, with extra internal work for light boats. Distinguish simulation seconds, wall time and rendered frames. Pausing, stepping, slow motion and a slow FFT must preserve event order. Large wake jobs can be submitted and collected across callbacks even when a display frame is skipped. KEEL limits backlog and can slow simulated time under load.
3. `syncHull()` puts the visible model at `body.pos − rotate(body.cg, body.q)` with orientation `body.q`. The body position is the world CG. The local model origin is the keel datum. Apply that offset once. The cockpit, instruments, drives, dry space and cameras must agree after editing the load.
4. [wave-clock.js](src/wave-clock.js) samples the visible sea at 24–240 updates per simulated second, with discrete options and a 30 FPS default. It includes a fractional step for fast displays. The solver continues at its own rate. [frame-limiter.js](src/frame-limiter.js) gates drawing by wall time with a precise 24–240 Hz cap stored locally. Browser presentation and monitor/driver settings determine actual refresh and variable refresh operation. There is no direct G-Sync or FreeSync switch.
5. The scene and effects are composed in [cinema.js](src/cinema.js). Camera cuts, reset, resize, context-dependent targets, X-ray inspection and pauses need special care. Audio uses the final listener pose and submersion state. Trial data and pilot samples should remain independent of displayed FPS.

### Units, axes and data

Local **+X** is starboard, **+Y** is up from the keel and **+Z** is aft from midships. World **+X** is east and **−Z** north. Bearings increase clockwise from north. Blender bows face **+Y** before export. Use metres, seconds, kilograms, radians where appropriate, newtons and N·m internally. Water density defaults to 1,025 kg/m³. The UI also uses degrees, knots, kN and shaft horsepower. Speed over ground and speed through water can differ.

A `.keel` file is a ZIP containing version 1 `keel.json` plus optional model and engine payloads. Stock designs are reconstructed by stable `fleetId`. Aster has its own default path. Save model and environment settings, including mass, inertia, loads, drives and helm overrides. Reload starts paused at rest. This format does not capture an in-flight replay. Preserve archive validation, extraction limits, allowed paths and older missing-field defaults. Keep the separate wave preset library and its file interchange usable when browser storage is unavailable.

[annotations.js](src/annotations.js) freezes and captures the current frame for F1 drawing, numbers and comments. The [optional extension](keel-to-chat/README.md) can transfer a draft to a selected chat. Keep transfer and sending under user control. A useful bug report includes the marked frame, boat, camera, time, sea settings, GPU and project file.

## Physics and water

### Loads and control

- [hydro.js](src/hydro.js) integrates a six-degree-of-freedom body. The low-detail, closed pressure shell keeps fittings, upholstery, vents and invisible internal surfaces out of pressure integration. Sample displaced water at unique vertices, invert horizontal Gerstner displacement, clip faces at the waterline and apply pressure at depth-weighted centres. Include skin friction, empirical pressure/suction and changing normal flux on entry. Stability limits are part of the numeric model.
- Planing hulls use forward water-relative speed divided by `sqrt(g × loaded waterline length)`. Measure that reference at rest when loading changes. Recomputing it from the shrinking running patch creates feedback. Blend running coefficients over length Froude 0.4–1.0, reduce forward contact and move the entry aft. The gauge also checks contact and dynamic support. Inspect wet entry, lift, resistance, pitch and speed on acceleration **and** coast-down. The Riva is a useful check against a permanently bow-heavy hull.
- [drives.js](src/drives.js) applies each force at the actual unit below the CG. Propeller wash, immersion, steering, trim, rudders, jet buckets, thrusters and thrust limits matter. A submerged rudder sees a different flow from an exposed one. Preserve the separate thrust and visual spray paths. The horsepower rating is power at the shaft. Never simply scale top speed with the horsepower slider.
- Heel comes from moments. The chine response couples lateral velocity to roll rate and redistributes pressure without adding net heave. Prescribing a steering angle to roll animation would erase loading and wave effects. Test both turn directions, spin-down and unequal thrust. [aero.js](src/aero.js), [ground-effect.js](src/ground-effect.js), [foils.js](src/foils.js) and [flight.js](src/flight.js) cover wind, tunnel pressure, the canard, skid fin and free flight. Preserve the asymmetry of the Unlimited oval setup.
- [grounding.js](src/grounding.js) and [sandbanks.js](src/sandbanks.js) evaluate depth, shallow-water resistance, squat and rigid bed contacts. Depth at the CG differs from minimum clearance under hull or gear. Use an approach, grounding and refloat test. Damage, sediment transport, full CFD and measured race telemetry are outside the current model.

### There are several water representations

| Representation | Role and boundary |
| --- | --- |
| [Ocean](src/ocean.js), [layer settings](src/wave-settings.js) | Three independently enabled directional Gerstner spectra control the incident sea. Layer 1 keeps the original unsuffixed keys. Layers 2 and 3 use suffixes. Amplitude, period, spread, phase, speed, depth, choppiness, seed and component count shape the field. The controls were inspired by HOT4D. Presets are KEEL-specific. |
| [Interaction](src/interaction.js), [FFT](src/fft.js), [wake worker](src/wake-worker.js) | The moving local field evolves elevation and velocity potential from panel flux and pressure, with depth-dependent dispersion. The water feeds back into the hull and drives. A visible wake ridge can change loading. Keep the coordinate origin, spacing and step consistent across field moves, resize, reset and X-ray. |
| [Wake](src/wake.js), [foam](src/foam.js), [crest history](src/crest-trails.js) | Surface marks and persistent foam have their own storage and clocks. Returning drops add marks at their impact positions. Distinguish dynamic height, wake streaks, crest foam and suspended mist when diagnosing unwanted white water. |
| [Water geometry](src/water-mesh.js), [visual spectra](src/spectral.js), [GPU maps](src/gpu-water.js), [detail](src/surface-detail.js) | A dense patch near the hull grades to the horizon. GPU-produced maps and distant slope corrections recover detail without applying each tiny ripple to the rigid body. Flat can still show animated normal-map ripples. Keep CPU/worker fallbacks where available. |
| [Resolution controls](src/water-resolution.js), [water lighting](src/water-light.js) | Triangle count, visual spectra, hull grid, wake spacing, foam, masks, reflection targets and output pixels have different costs. An inherited setting follows its parent. The largest exposed values can exceed a particular GPU's useful memory or time budget. |

For a strange crest, first isolate the three layers. The lighter wave-top colour and threshold are independent of the minimum height for breaking foam. Foam age, blur and wind-blown particles are additional controls. Preserve smooth wave profiles and the ability to suppress widespread cresting. A looped sea repeats phase at the chosen depth. It does not rewind the boat or foam history.

### Cockpit and cabin exclusion in 41

**Symptom.** The sea and translucent particles could appear between the driver and the instruments. The pressure waterline and the displaced display wave can disagree, particularly under roll and at different wave and display rates. A depth buffer cannot reject spray that has already entered the passenger space. Large streaks can cross an opening even with their centres outside.

**Implementation.** Keep [cutout.js](src/cutout.js) for the actual hull waterline. [dry-interior.js](src/dry-interior.js) adds a separate solid defined by ordered local stations `[z, halfWidth, soleY, topY]`. Linear interpolation between stations narrows the volume toward the ends. `syncHull()` shares one inverse rigid transform with every pass. The small uniform array uses no additional texture unit. The profiles are hand-fitted approximations. They are independent of mass, hull names and the user's chosen camera position.

- Test the final displaced water point after normal derivatives. Preserve the inspection path. [Ocean.draw](src/ocean.js) checks the camera against the same sections before enabling underwater optics and the submerged sound state. If wetness appears to flash, check this flag as well as the water shader.
- [spray-air.js](src/spray-air.js) reconstructs world coordinates from the final view-space corners. [spray-render.js](src/spray-render.js) tests interpolated fragments for liquid, sheets, beads, aerosol cards and spindrift. This includes the particle-only path and reflection proxies. Fan materials have their own copied uniforms. Bind child materials when creating the pools.
- [spray-volume.glsl](src/spray-volume.glsl) excludes samples in the cabin during ray integration. Exterior portions of the same ray remain visible. [rain.js](src/rain.js) uses covered portions only. Open seats can receive rain. The F1, B24 and Unlimited have enclosed canopies. The Sea-Doo rider remains exposed and water still passes below the tunnel decks.
- For a geometry change, recheck all stations against the exported model with the driver's head moved to both limits. Leave a small overlap with the liner. Keep both the tunnel floor and the view through the windscreen. The render mask does not transfer water mass, stop a simulated parcel permanently, create splashes on glass or model flooding. Arbitrary imports use the original waterline and depth paths because their openings are unknown.

**Regression checks.** [The Node test](tests/dry-interior.test.js) reads the real mesh eye locations, exercises translation and rotation, tests side and overhead clearance and switches to an import. [The browser test](tests/dry-interior.mjs) forces production sea and spray draws to the inside and outside of a section using the WebGL transform and compares occlusion queries. It also checks volume binding. This proves fragment rejection. Check the fit of each station separately in rough seas. For a visual check, try a steep head sea from the B24, roll the MTI across it, then pause and orbit around the windscreen. Look for an empty rectangle cut out of the exterior water, disappearing airborne spray, camera fog or dark flashes under the roof.

## Rendering and art direction

### Spray is a sequence of effects

1. [Bow spray](src/spray.js) follows wet contacts, including the remaining aft patch when planing. [Drive spray](src/drive-spray.js) distinguishes a continuous directed jet from chopped, partially exposed propeller water. Relative air velocity, impact strength, speed, drive orientation and thrust should change the shape. Keep bow and drive intensity independently adjustable.
2. [Fans](src/spray-fans.js) form breaking sheets with irregular edges. [Droplets](src/spray-droplets.js) add small resolved beads, shutter streaks and directional glints. [Motion](src/spray-motion.js) evolves water relative to moving air. Heavy water falls earlier. Fine spray slows and drifts downwind. Well-lit racing spray should have a white, almost opaque core and a detailed edge. Large uniform translucent blobs read as smoke.
3. [Settling](src/spray-settling.js) returns impacts to the moving surface. [Mist](src/spray-mist.js) can live for 26–31 simulated seconds. Wind, optical depth, viewpoint and the particle budget determine how long a tail remains detectable. Wake foam fades on a separate, shorter control. [Spindrift](src/spindrift.js) creates wind-driven spray from breaking wave tops in sea coordinates.
4. [Mist fields](src/mist-field.js) store extinction in three separate 3D grids for bow, drive and nearby crests. [Spray volume](src/spray-volume.js) integrates scattered light at a quality-dependent cost. Full-resolution droplet and film passes use scene depth. Check both Volumetric spray Off and High. Hiding a spray family, losing contact, pausing and restoring should give repeatable results without a stale volume.

### Sky, water and materials

Marine clouds use the vendored cdmx-eagle condensate and turbulence data in [eagle-sky.js](src/eagle-sky.js) and [its shader](src/eagle-sky.glsl). A cached sky with reprojection amortizes the cost. The three formations, upper cirrus, changing sunlight, rain and distant visibility should share colour and illumination. [Atmosphere](src/atmosphere.js), [air volume](src/air-volume.js), [cloud lighting](src/cloud-light.js), [sun mask](src/sun-mask.js) and [weather](src/weather.js) also affect reflections, shafts, wet conditions and lightning. Cloud Lab code remains in the build, including the vessel mist shader. Check its extracted GLSL snippets and license before changing the vendor version.

Water uses local normals, Fresnel weighting, absorption, refraction and sky/scene capture. A wider reflection capture reduces edge loss. [Ray reflections](src/ray-reflections.js) and [ray shadows](src/ray-shadows.js) share an acceleration structure for eligible rigid triangles. Hull-local traversal sees off-screen faces. Roughness opens a cone of reflected rays at extra cost. This is a single bounce with simplified hit shading. Glazing, animated drives and scenery rely on other passes. At more than 160,000 eligible triangles reflections revert to planar rendering. Test edges, off-screen hull parts and submerged views. [Submerged](src/submerged.js) has a separate depth and lighting path.

[Marine finishes](src/marine-finish.js) use physical materials and object-space detail for clear coat, metal, upholstery, timber and carbon. [Finish settings](src/finish-settings.js) should preserve original roughness and material identity. Short-range contact AO is baked by vertex. Broad occlusion and changing sun shadows still respond to the live vessel. Test the same shot at noon, sunset and overcast before changing exposure to fix one material.

Keep intermediate lighting linear and apply the chosen display transform once. ACES Filmic, AgX, Neutral and Off have different highlight behaviour. [Film](src/film.js) adds optional stock response, halation, grain and vignette. Zero strength should match the base frame. Grain uses a 24 FPS simulation clock. Halation samples the resolved scene before foreground spray. Inspection and UI bypass film. Avoid baking a display curve into a sky or spray map.

[Temporal AA](src/temporal-aa.js) reprojects history with motion and depth rejection. Rapid spray receives less history. [Spatial AA](src/spatial-aa.js) and the other display options provide alternatives when the device or paused inspection needs them. Motion blur uses camera and hull transforms plus wave motion. Foam needs relative movement even when a follow camera holds the hull still. Avoid smearing the dashboard into the water after a camera cut. See [graphics.js](src/graphics.js) for defaults, legacy fallbacks, MSAA levels and optional FSR 1 scaling.

## Fleet and asset pipeline

The active stock mesh is installed through [shipyard.js](src/shipyard.js) and [fleet-models.js](src/fleet-models.js). [fleet-geometry.js](src/fleet-geometry.js) reads compressed parts with positions, split normals, indices, material keys and pivot data. [cockpit.js](src/cockpit.js) animates controls and instruments. Steering, throttle and gauges respond to the trial. RPM is inferred. Small accessory switches are decorative. Preserve the Apache's two engine readouts. Keep the driver's view through the glass clear when changing normals, transparency or head travel.

| Stable ID | Visual subject | Check particularly | Stock triangles |
| --- | --- | --- | ---: |
| `aster` | Aster 12, Windy 39 Camira study | Baseline loaded displacement, forecabin, wraparound screen, jet variant | 61,501 |
| `warpath` | Apache 41 Warpath | Fair long foredeck, aft cockpit and twin dashboard | 89,741 |
| `b24` | Ocke Mannerfelt B24 V-13 | Flat window facets, round arrow nose and swept wings | 83,184 |
| `aquarama` | Riva Aquarama Special | Varnished sheer, tumblehome, screen, shaft steering and planing | 84,964 |
| `sport` | Sea Ray SPX 190 OB | Open bow seating and outboard | 56,707 |
| `pwc` | Sea-Doo RXP-X 325 | Exposed rider, small hull response and jet | 47,746 |
| `offshore` | Cigarette 42X | Twin sterndrives, side spray and low deck | 90,862 |
| `cat` | MTI 340X | Open tunnel, two outboards, stern and helicopter framing | 95,091 |
| `unlimited` | U-11 Miss FLAV-R-PAC | Modern H1 layout, canopy, pad break, fin and turbine approximation | 62,766 |
| `f1` | DAC F1 Team Vietnam 1 | Narrow forward canopy, skegs, tunnel and launch | 45,443 |

The counts come from [triangles.json](models/triangles.json). Use [fleet.js](src/fleet.js), [fleet-classic.js](src/fleet-classic.js), [fleet-race.js](src/fleet-race.js), [batboat.js](src/batboat.js) and [vessel.js](src/vessel.js) to check live configuration. Older scenario labels such as Vortex and historical reports can refer to an earlier design under the same ID. Changing a stock design can change the behaviour of an old project that references it.

### When changing a boat

1. Locate the exact subject in the reference index. Sort port, starboard, front, stern, plan, quarter and detail views. Separate years and hull variants. Keep the target of 20 or more varied photos per specific boat. Calibrate cameras using reliable common dimensions and hold out some views. Flag lens distortion, cropping, hidden waterlines and unverified dimensions.
2. Keep the parametric source in [tools/fleet.py](tools/fleet.py) and the associated hull scripts reproducible. [loft_lines.py](tools/loft_lines.py) uses shared cubic B-spline stations. Inspect silhouette, curvature, sheer, chine and deck together in side, plan and quarter views. Do not recover a few residuals with local waves in the bow. Preserve intentional breaks on race hulls.
3. Render a first pass for review before fine detailing. Follow [the Blender export sequence](models/README.md) with Blender 4.4.3. The generator overwrites generated files. Keep manual studies in a separate copy. Rebuild dials, export meshes, rebuild gear and then run `node tools/bake-ao.mjs` before bundling. Keep source, `.blend`, compressed models, counts, AO and checks coherent. Changing vertex order invalidates contact AO. Review pressure geometry separately, including the B24's saved shell.
4. Run the Blender fleet, photo, bow loft, helm, dry-interior and PBR tests plus `node tests/fleet.mjs`. Compare paused low and high views, dashboard motion and mirrors. The MTI has less than 5,000 triangles to spare.

**Measured status.** After fairing, 82 of 206 exterior and partial views met the 1% criterion at every marked point, down from 159 before the loft revision. There are also 13 component checks. These are sparse marked points with uncertain camera poses. Even a passing view cannot establish centimetre accuracy for an entire boat. Publish residuals with the camera, scale convention, features and worst misses. Preserve the previous measurements when revising a fit.

### User imports

[import.js](src/import.js) and [import-ui.js](src/import-ui.js) handle orientation, units, companion files and pressure geometry. CAD is tessellated by embedded Open CASCADE. Auto can retain an orientable closed shell up to 4,000 faces. Exact shell allows up to 100,000. The capped transverse envelope can bridge tunnels. For multihulls prefer clean, non-overlapping closed shells. Exclude furniture from displacement. Check scale, CG, loaded mass, gear and helm after import. Generated guesses are placeholders. Imported boats start paused with no installed drives.

## Cameras and audio

- [pilot.js](src/pilot.js) maps camera modes and controls. [neck.js](src/neck.js) models a damped pilot relative to the helm. Driver acceleration, camera comfort and the measured pilot log have different purposes. Keep free look after physical head rotation. Check the editable eye when changing the model.
- [race-cameras.js](src/race-cameras.js) gives flybys eye-height stations and alternating sides. The helicopter approaches from far away, settles close, moves out and crosses to other angles. Wide establishing shots, zoom punches, bank, wobble and lag are intentional. Freeze all of them on pause. A stable chase camera remains useful for measurement.
- [sound.js](src/sound.js) mixes engines, water/weather, wind and helicopter. Audio unlock needs a real user action. [listener.js](src/listener.js) computes relative wind and radial motion and distinguishes open, closed and exposed helms. Physical tracking can affect pitch. An orbit drag or camera cut must not produce an artificial wind burst or Doppler spike.
- [Engine voices](src/engine-voices.js), [timbres](src/engine-timbres.js), [field recordings](src/field-recordings.js) and [imported samples](src/engine-samples.js) combine recordings, synthesis, twin-engine variation and drive load. The bundled eleven loops come from ten CC0 recordings. The per-boat videos in SOUND are leads. Their audio was unavailable for audition during the sound pass. Avoid claiming exact recordings of the named boats. Keep credits with new media and compare matching RPM, listener distance and microphone perspective.

## What to improve next

These are proposed priorities. Confirm the user's current concern before starting a large redesign.

| Priority | Work | Evidence of improvement |
| --- | --- | --- |
| 1 | Exercise actual interior fit in breaking seas, especially the B24 corners, Apache aft coaming and low Unlimited roof. Add a debug overlay of station sections and a paused, reproducible high-water fixture for each helm. | Exterior and interior captures at the same simulated instant, including a rolled boat, a camera just above the sill and an exposed rider. No spray at the instruments, false submersion or missing tunnel water. |
| 2 | Generate watertight cabin proxies from tagged Blender objects. Allow optional imported dry volumes with preview and validation. Separate open wells from covered cabins and define overtopping behaviour before adding flooding. | Measure clip error against the liner. Confirm old projects, hull pressure and external waves are unchanged. Test a new import and an edited helm outside its original cabin. |
| 3 | Resume multi-view reconstruction on the worst measured residuals. Start with one boat, review a first render and work outward from fair global stations. Add silhouette and held-out comparisons. | Report per-view and maximum errors before and after, rejected photos with reasons, triangle budget and curvature regressions. Keep the 1% goal explicitly open until demonstrated. |
| 4 | Improve spray contact with glazing, secondary splash, thin-sheet breakup and foam advection. Explore terminating trajectories at a real impact surface so a parcel cannot reappear on the other side. | Compare head-on, overhead, low side and chase views through a turn. Clear windows from inside, visible exterior spray, no popping at volume edges, persistent windborne mist and foam moving with the sea. |
| 5 | Calibrate planing, bank, propeller slip, free flight and helm loads with credible data for one known loading at a time. | Publish speed versus RPM, draft, trim, wet entry, turn radius, roll and transient logs with uncertainty. Repeat port and starboard trials. Keep Aster hydrostatic references stable. |
| 6 | Measure target GPU costs before tuning sky refresh, reflection rays, overdraw, temporal history and high-resolution wake steps. Check around the moving horizon and glass. | Match seeds and output size. Report frame-time distribution and image changes on integrated and discrete GPUs. Preserve default quality. Test low-memory fallback and pause. |
| 7 | Audition licensed per-engine recordings, especially the turbine, two-stroke outboard and twin V8s. Review cabin low-pass and blade noise in context. | Level-matched idle, acceleration, steady pass, coast and flyby comparisons. No clicks on cut, unlock, mute, pause or reload. Document sources and usage rights. |

## Validation and release checklist

- For physics use the reproducible trials in ESTIMATES. For rendering use the actual standalone build. Additional focused commands include `node tests/pilot.mjs`, `node tests/pbr-film.mjs`, `node tests/sky.mjs`, `node tests/weather.mjs`, `node tests/engine-samples.mjs` and `node tests/sound.mjs`. See TESTS for which checks were run on each version.
- For optimization, preserve the previous HTML separately and run `node tests/performance.mjs baseline.html Keel.html`. Use the same device, viewport and clock. The benchmark compares full frames. Intentional visual changes need a targeted comparison and an explanation of the differing regions.
- For a new setting, cover defaults, editor/search, validation, legacy load, project round-trip, reset and any relevant wave preset. For a new render pass, cover resources on resize and disposal, depth/alpha conventions, mirror cameras, temporal history, paused frames, X-ray, submerged views and F1 capture.
- Update version strings in the package files, shell, build substitutions, any versioned browser assertions, README and TESTS. Rebuild and include **Keel.html**. Check new binary data, attribution and generated dependencies. Keep private conversations, credentials, temporary outputs and unrelated experimental builds out of the release.
- Follow [AGENTS.md](AGENTS.md) when publishing from ChatGPT. Check the installed GitHub app identity, repository and observed branch head. Fetch with TLS verification enabled. Review changes, test locally and compare the candidate Git tree with the local commit. Upload the HTML and binary files as verified blobs, using chunks for reads. Base the tree on the remote tree, include deletions, and require an exact tree match before advancing the ref with the expected parent and force disabled. Fetch again and verify both commit and tree. Preserve a local commit on a branch if GitHub assigned a different ID. Only align a clean checkout with identical content.

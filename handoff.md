# KEEL 41 developer handoff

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
node tests/spray-gpu.mjs Keel.html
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
- [The parcel step](src/spray/kernel.js) ends liquid water that enters the cabin. [The spray layers](src/spray/layers.js) also reject every fragment inside it, because a large sprite can cross an opening while its centre stays outside. Both use the same uniforms, shared by reference.
- [rain.js](src/rain.js) uses covered portions only. Open seats can receive rain. The F1, B24 and Unlimited have enclosed canopies. The Sea-Doo rider remains exposed and water still passes below the tunnel decks.
- For a geometry change, recheck all stations against the exported model with the driver's head moved to both limits. Leave a small overlap with the liner. Keep both the tunnel floor and the view through the windscreen. The render mask does not transfer water mass, stop a simulated parcel permanently, create splashes on glass or model flooding. Arbitrary imports use the original waterline and depth paths because their openings are unknown.

**Regression checks.** [The Node test](tests/dry-interior.test.js) reads the real mesh eye locations, exercises translation and rotation, tests side and overhead clearance and switches to an import. [The browser test](tests/dry-interior.mjs) forces production sea and spray draws to the inside and outside of a section using the WebGL transform and compares occlusion queries. [The spray test](tests/spray-gpu.mjs) reads the parcels back from the card and expects none of them in the cabin. This proves fragment rejection. Check the fit of each station separately in rough seas. For a visual check, try a steep head sea from the B24, roll the MTI across it, then pause and orbit around the windscreen. Look for an empty rectangle cut out of the exterior water, disappearing airborne spray, camera fog or dark flashes under the roof.

## Rendering and art direction

### Spray runs on the graphics card

One object, [SprayField](src/spray/index.js), owns all spray of the boat and of the wave tops. Four stages follow each other.

1. **Sources, once per physics step, on the processor.** [Bow spray](src/spray.js) follows wet contacts, the aft pads when planing, slams and the skid fin. [Drive spray](src/drive-spray.js) distinguishes a directed jet, the wash of a buried propeller and the fan of blades that break the surface. A source is one row of [the emitter table](src/spray/emitters.js): place, wet edge, velocities, spread, parcel size and amount of water. A new kind of spray needs a new row and nothing else.
2. **Parcels, once per picture, on the card.** [The step shader](src/spray/kernel.js) runs every queued physics step in order. It draws new parcels from smooth noise over place along the edge and time, so neighbours fly together and form sheets, strands and folds. Then it applies gravity, drag by drop size, wind, the air dragged along by the boat, mist torn from fast drops, and contact with [a height map of the visible sea](src/spray/sea-map.js). [Rings](src/spray/parcels.js) give every birth a fixed place, so no list has to be sorted or compacted.
3. **Light.** [Two maps](src/spray/shading.js) hold how much water lies towards the sun and towards the eye. The sun map keeps amount, mean depth and spread per ray. The slope of its sunny side lights folds even with the sun behind the camera.
4. **Picture.** [The layers](src/spray/layers.js) add clusters and mist without an order, then draw single drops at full size. [Landing water](src/spray/foam-map.js) becomes foam in a map around the boat.

Amount of water is an optical area in square metres. Quality changes how many parcels share it, never the amount. Fast water alone is torn into mist that hangs for 26 to 31 simulated seconds. A pause freezes everything, one step moves once.

When spray looks wrong, find the stage first. `node tools/spray/live.mjs` keeps a browser open and swaps edited modules into the running game. `node tools/spray/replay.mjs` shows whether two equal trials part in the hull, the sources or the parcels. Large uniform translucent blobs read as smoke: use more and smaller clusters, and check that neighbours share a velocity.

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

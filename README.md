# Keel 11 · Boat simulator

[Download the standalone simulator](https://github.com/daanpol/Boat-Surface-Sim/raw/refs/heads/main/Keel.html) · [Example projects](examples) · [Test results](TESTS.txt) · [Force estimates](ESTIMATES.md)

Keel runs a six-axis boat simulation with editable mass properties and drive hardware, Gerstner waves, a hull-generated free surface, keyboard and gamepad controls, and CSV export.

**Lighting → Atmosphere → Sun shafts** moves the sun to 17:30, selects broken cumulus and sets a light layer of sea fog. Look toward the setting sun in Orbit. For a comparison at the same instant, pause with Space and change **God rays** from 160% to 0%. The [sun shafts trial](examples/Aster-Sunshafts.keel) starts with these atmospheric conditions.

![Sun shafts through the clouds above Aster 12](examples/Sunshafts.png)

**Lighting → Weather** offers Dry, Drizzle, Rain and Thunderstorm. The [thunderstorm trial](examples/Aster-Thunderstorm.keel) includes 48 mm/h rain and 17 m/s wind across the swell. It opens paused. **Thunderstorm includes intermittent flashes.** Lightning starts off in the default scene. Set Lightning to 0% to retain rain without flashes or thunder.

![A lightning strike over the water](examples/Thunderstorm.png)

**Waves → Storm** sets a 4.5 m significant wave height, a 9 s peak period and 23 m/s wind. Look across the wave tops in Stern view. **Wind-blown crest spray** controls the airborne streaks and mist from 0% to 200% independently of the bow and drive spray. The [crosswind trial](examples/Aster-Storm.keel) includes these sea conditions with wind blowing across the waves.

![Aster 12 climbing a wave with wind blowing spray from nearby crests](examples/Storm.png)

**Lighting** controls the cloud formation, detail, coverage, exposure and tone mapping. The default is High detail with AgX filmic at 0 EV. The weather presets preserve the wave height, period and wind settings.

**Waterjet demo** opens from the vessel name in the top bar. Save your design first. The demo loads Aster 12 with twin jets at 90% throttle in **Stern view**. Press B on the keyboard or Xbox controller to deploy the reverse buckets. Press B again to restore the rooster tails. Press N to coast.

![Aster 12 with both waterjets running in Stern view](examples/Waterjet-demo.png)

**Enable sound** with a click, tap or control key. A gamepad alone may leave audio locked until the browser receives that first interaction. Open **Options** for mute, master volume, engines, and water and weather. **Waves → Stern spray & rooster tail** changes drive spray from 0% to 200% independently of **Bow spray**.

**Options → Motion blur strength** runs from 0% to 200% in steps of 5%. The gear in the top bar opens Options. Choose Off (0%), Default (75%) or Strong (150%). The slider takes effect immediately. Save the project to keep the value. Older projects start at 75%. The same panel shows the active colour precision.

**To see the ocean and hull lighting**, choose **Waves → Water appearance → Clear lagoon** and set **Distant waves** to 135%. Toggle **Wake** to hide the contour overlay. Press **G** for a long flyby. **Lighting → Hull lighting** controls the shadowing in recesses and the light reflected from the water and nearby parts of the boat. The [lagoon project](examples/Aster-Lagoon.keel) includes these water settings.

## Start a sea trial

Open **Keel.html** in a desktop browser with WebGL 2 and hardware acceleration. The standalone file contains the program, fonts, CAD engine, cloud renderer and demonstration boat. It runs locally without a web server or installation. An attachment preview may block graphics, gamepads and downloads. Open the downloaded file in a normal browser window.

**To check coasting steering**, press N while underway and hold D. Watch heading increase as the stern moves to port. In **Drives**, the submerged leg can generate side force even when thrust reads zero. In **Waves → Water appearance**, vary **Animated wave detail** while paused to compare reflections at the same instant.

**To see an impact**, tap **Bow wave**, then choose **Waves → Head seas · Spray test** and close the editor. Watch the one-second peak next to the wake graph. Toggle **Wake** to remove the overlay. Change **Bow spray** from 0% to 200% to compare the same paused view. The default is 100%.

**Aster 12 starts underway.** The opening demo has twin sterndrives at 53% throttle. It starts at 8 m/s and advances two seconds before the first rendered frame so the bow wave and stern depression are visible immediately. Use **Reset** or R to start at rest. W, S, either controller trigger or the touch throttle takes over from the demo. N selects neutral. Imports and saved projects still load paused at rest.

**Flyby** and **Wake** have dedicated buttons at the top. Tap **Flyby** or press G to watch the pass and repeat to return. **Wake** shows signed 0.10 m contours on the moving surface. Blue marks the depression and orange marks raised water. Toggle Wake off for plain water with the same physical movement. **Depression** gives the deepest drop in the grid. **Bow wave** gives the local rise near the forward waterline. Select the Bow wave reading to switch to a close view of the bow. The small graph follows the centreline from the bow to one hull length aft of the stern. It scales automatically and can miss peaks away from the centreline. The live readout is hidden while editing.

Hold W for forward power and A or D to steer. Release W to coast. Drag to orbit and scroll to zoom. Use the camera menu or press C to switch views, including Bow view, Stern view, Underwater and Flyby. V opens the X-ray waterline view, Space pauses, and R restarts the trial. The left toolbar opens the design editors.

The vessel name in the top bar opens the project menu. **Save project** downloads a .keel file containing the source model, companion files, import settings, mass properties, equipment and environment. **Open project** restores those settings at rest. The trial history is separate. Export the CSV before resetting the trial or changing the vessel. The program does not autosave.

## Example projects

Use **Open project** for the eleven .keel files in the examples folder. Each loads paused.

| Project | Configuration | First check |
| --- | --- | --- |
| [Aster-Sunshafts](examples/Aster-Sunshafts.keel) | Sunset, 0.82 m swell, cloud coverage 120%, god rays 160% | Hold Page Down briefly to bring more sky into view. Compare Mist and Fog without moving the boat. |
| [Aster-Thunderstorm](examples/Aster-Thunderstorm.keel) | Crosswind, rain, lightning and 2.65 m significant wave height | Press Space to start. The first strike occurs after 1.25 simulated seconds. Thunder arrives several seconds later. |
| [Aster-Storm](examples/Aster-Storm.keel) | Wind blowing toward 130°, waves travelling toward 32°, 135% crest spray, Ultra clouds and AgX at −0.3 EV | Press Space with the drives idle. Pause on a crest and compare Wind-blown crest spray at 0% and 135%. |
| Aster-Lagoon | Twin sterndrives, 0.46 m significant wave height, clear lagoon, distant waves at 135% | Press Space, hold W and press G. Hold the throttle with T. Compare the approaching and departing views. |
| Aster-Turn | Twin sterndrives, calm water, no air load, baseline lateral grip | Press Space, hold W for ten seconds, then add D. Compare yaw rate and estimated radius in Data. Release W to coast under helm. |
| Aster-Ripples | Still hull, 7 m/s wind, clear sky, wind loading off, no incoming swell or additional spectral textures | Press Space. Change Animated wave detail from 160% to 0%. The reflections smooth out while the hull stays level. |
| Aster-Wake | Twin sterndrives on calm water with hull interaction enabled | Press Space and hold W for six seconds. Pause and open **Data → Wake map**. |
| Aster-Chop | Twin sterndrives, 1.15 m significant wave height, 92% choppiness, Coastal jade and 128% whitecaps | Press Space, then hold W. Watch the bow spray in Starboard view. Lower Choppiness to compare at the same target height and period. |
| Aster-Static | Bare hull, flat water, X-ray | Compare the waterline and displacement with the reference values below. |
| Aster-Jets | Twin waterjets and a transverse bow thruster at sunset in Tropical turquoise water | Q and E move the bow sideways. W with B redirects thrust through both buckets. |
| Aster-Trim | Twin sterndrives with two adjustable stern plates | Run at steady throttle and vary plate angle or drive trim. Observe pitch and draft. |

**Aster-Hull.obj** is the closed outer shell without the deck fittings. Use **Import model** for this file. It is in metres with +Y up and −Z forward. Set its mass to 8500 kg and its CG to [0, 0.86, 1.425] m to reproduce the demo hydrostatics.

## Import a design

1. Select the model and all local companion files together, or drop them into the viewport. The importer supports STEP, STP, IGES, IGS, BREP, STL, OBJ, GLB, glTF, FBX, PLY, DAE, 3MF, 3DS, AMF, VTK and VTP. CAD surfaces are tessellated by Open CASCADE. Point clouds, native proprietary CAD projects, animation rigs, external URLs and Draco-compressed geometry are outside the importer’s scope. File extensions alone cannot guarantee successful import.
2. Check the dimensions, scale, up axis and bow direction in the preview. Orientation and units are initial guesses. On a multipart assembly, choose the outer displacement shell. Keep furniture, internals and equipment out of the selected pressure geometry. The complete visible model remains on screen.
3. Choose a pressure mesh. **Auto** uses the actual triangles for a closed, orientable mesh of up to 4,000 faces. A dense or open surface receives a capped envelope through convex transverse sections. **Exact shell** permits up to 100,000 faces and rejects open surfaces. **Section envelope** forces the approximation. Envelopes can bridge recesses and tunnels. For catamarans, use closed non-overlapping hulls in exact mode. A mesh can be closed and still contain overlaps or internal walls.
4. Check the amber CG marker. The import estimate uses 20% of the enclosed volume at 1,025 kg/m³ and a centred CG at 40% of hull height. These are placeholders. Enter real mass and CG before interpreting performance. Newly imported models start paused and have no installed hardware.
5. Check the hull in **X-ray**. Use **Waves → Flat** for still-water checks. Add propulsion using **Drives**. Press Space to run.

### Coordinates and mass

Local origin is on the centreline at mid-length and the lowest point of the selected shell. The dimensions come from the aligned bounds.

| Axis | Positive direction | Reference |
| --- | --- | --- |
| X | Starboard | Centreline |
| Y | Up | Keel baseline |
| Z | Aft | Midships |

In world coordinates, X points east, Y is elevation above mean water and −Z points north. A compass bearing increases clockwise from north. The trial starts heading north. Mass is in kilograms. Weight is mass multiplied by 9.80665 m/s². Forces are in newtons or displayed in kN. Speed is in knots.

- **Vessel** accepts mass, three CG coordinates and fluid density. Optional principal moments of inertia use kg·m² about the CG, in pitch, yaw and roll axis order. The default inertia is a uniform rectangular box estimate.
- **Weight list** adds the item masses and divides the total first moment about each axis by total mass. Include hardware, batteries, fuel and payload exactly once. Installing hardware does not change the mass or hull volume automatically.
- **From draft** integrates the submerged volume at a specified level and multiplies by fluid density to infer mass. Horizontal CG is placed over the level centre of buoyancy. Vertical CG is a separate input. The transverse metacentric height estimate uses the waterplane second moment about its centre of flotation. It assumes small heel, level trim and rigid loads.
- Applying mass changes starts a new trial at the level equilibrium draft. Pitch and heel then respond to the CG and applied loads.

## Propulsion and control

Drive positions are the local mount points. The resulting moments use the offset from the specified CG. The selected unit is marked in the viewport. Each unit can be disabled, duplicated, mirrored or removed. Each thrust setting is a per-unit maximum. The simulator does not check physical clearance or cut apertures in the model.

| Equipment | Response |
| --- | --- |
| Sterndrive | Steering and trim rotate both the thrust axis and the lower unit. The submerged leg redirects flow even in neutral. Positive trim raises the bow. Runtime trim adds to each unit’s configured trim. |
| Waterjet | Steerable nozzle with animated reverse bucket. Full deployment redirects thrust astern at 58% effectiveness in the model. About 63.3% deployment is neutral. Negative throttle automatically commands full deployment. |
| Electric thruster | Enter the direction of positive force clockwise from the bow. Headings within 45° of either side use lateral controls. Other headings use forward and reverse controls. |
| Ducktail plate | Adjustable stern extension, interpreted from “DuckTales”. Positive angle lowers the trailing edge. Local flow and wetting determine the normal load over four patches. |

In **Drives**, each sterndrive has a **Leg side area** and **Leg span**. Use the projected area of one complete lower unit in side view, including the strut, gearcase and skeg, and the vertical extent of that profile. Aster starts with 0.15 m² and 0.64 m per drive. The solver computes wetting separately for five bands, so enter full dimensions even when part of the leg is dry. These parameters change the forces. The visible drive keeps its standard shape. An area of zero isolates propeller thrust. Disabling the unit removes both contributions.

**Data** gives the summed leg side force and total moment from all drive hardware about the CG. Positive side force points to starboard. Positive yaw turns the bow to starboard. The estimated radius is horizontal speed divided by the absolute vertical angular velocity. It is most useful after a steady turn develops. Rates below 0.2°/s show a dash and export as zero radius. Trial CSV includes `leg_side_N`, `drive_yaw_Nm`, `yaw_rate_dps` and `turn_rate_radius_m`.

The default drive coefficients approximate useful power, steering, immersion and passive lateral loads. Each setup requires calibration to the intended propulsion system. The model omits detailed propeller, pump, gearbox and cavitation calculations.

| Action | Keyboard / mouse | Xbox standard mapping |
| --- | --- | --- |
| Forward / reverse | W / S or ↑ / ↓ | RT / LT |
| Port / starboard | A / D or ← / → | Left stick |
| Lateral thrust | Q / E | LB / RB |
| Trim down / up | Z / X | D-pad down / up |
| Toggle reverse bucket | B | B |
| Hold or release throttle | T | A |
| Neutral | N | Left stick click |
| Change camera | C | Y |
| Toggle Flyby | G | Cycle with Y |
| Orbit or look around | Drag | Right stick |
| Raise or lower the eye in Orbit and Underwater | Page Up / Page Down or vertical drag | Right stick up or down |
| Pan the underwater view | Right-drag or slide two fingers | — |
| Move the underwater focus toward bow / stern | I / K | — |
| Move the underwater focus toward port / starboard | J / L | — |
| Zoom out / in | Wheel or − / + | D-pad left / right |
| Look back | Hold Shift | — |
| X-ray | V | X |
| Pause or resume | Space | Menu |
| Single step | Period | — |
| Reset | R | View |
| Hide instruments / fullscreen | H / F | — |

Press a controller button with the simulator focused. The Controls panel reports standard-mapped gamepad detection. Browser or operating system restrictions may require running the included local server. On a touch device, drag and pinch control the camera and the arrows provide basic steering and thrust.

**Orbit** allows manual rotation. **Chase** follows with heading smoothing and automatically recentres after looking around. **Fixed follow** locks the offset astern without chase lag. **Helm** uses a position scaled to the vessel bounds, which can fall inside an imported superstructure. **Starboard** and **Overhead** are inspection views. Double-click resets the current view.

### Underwater inspection

Choose **Underwater** in the top-right camera menu. The camera looks toward the underside of the hull and stays below the local moving surface. The number beside the camera name is the camera depth in metres. **Orbit** can travel freely through the waterline in either direction. Left-drag or use the right stick to circle the boat and change depth. The scroll wheel, pinch gesture and D-pad zoom work in both modes.

For a close look at the stern, press Space to pause, hold K to move the focus aft, and zoom in. Right-drag to reposition the view. Pan follows the boat when the trial resumes. V opens the waterline inspection and V again restores the previous underwater angle, zoom and pan. Double-click to recentre. The camera can pass into an imported mesh at close range.

The submerged view uses depth-dependent colour absorption, water-column scattering, moving caustic patterns and reflections from the underside of the surface. The sky can be seen through the refracted cone of light overhead. These effects approximate visibility in deep water. They do not change the hull loads.

![Underwater view of the Aster hull, keel and sterndrives](examples/Underwater.png)

### Bow view

Select **Bow wave** in the live readout or **Bow view** in the camera menu. Drag to orbit and zoom to inspect the shoulder crest, breaking foam and spray. The camera follows the first wet section as the hull trims and moves. It uses a forward reference point while the bow is clear of the water. Use **Wake** to remove the contour overlay while keeping the camera on the bow. Select the reading again to return to the previous view.

### Stern view and drive spray

Select **Stern view** in the camera menu on any vessel. Drag to orbit around the transom and the wake. Use the wheel or D-pad to zoom. The camera tracks the hull heading and stays above the local water.

Each enabled sterndrive emits a low fan that responds to propeller immersion, trim and steering. A running waterjet throws an arcing stream with a thinner mist layer. The reverse bucket splits the intercepted fraction out to the sides. A working pump can still produce spray at the bucket position for zero net thrust. A dry intake, a disabled drive or zero power stops new emissions. Wind carries the lighter droplets farther off course. Falling water adds patches of foam to the wake.

### Wind-blown crest spray

Wind strips fine water off steep, converging wave tops even with the engines stopped. The moving surface gives each plume its launch position and velocity. Fine droplets accelerate downwind faster than heavy ones, which fall back sooner. To blow the spray across the swell, clear **Wind follows wave direction** in Waves and adjust **Wind travel bearing**. The bearing is the direction the spray travels toward.

![Wind carrying spray off the tops of steep waves in Stern view](examples/Spindrift.png)

All three spray controls work while paused. They change the visibility of airborne water. The hull loads, surface foam and sound are independent of these controls. X-ray and the submerged view hide airborne spray.

### Sound

The standalone file synthesises stereo sound locally. Sterndrives have a pulsed exhaust, waterjets add impeller whine, and electric thrusters respond to their assigned control axis. Engine pitch and level vary with command and estimated load. Water noise follows wave height, speed, prop wash, spray and the strength of hull impacts. The listening position follows the camera. Flybys change pitch with relative speed, and the underwater view attenuates high frequencies.

Pause, opening a dialog or switching to a hidden tab fades the output to silence. Save the project to keep the mix and spray levels. Earlier files start at 55% master, 80% engines, 75% water and weather, and 100% stern spray. Engine speed and acoustic levels are illustrative. The simulator has no measured engine map or calibrated sound-pressure data.

### Motion blur and colour precision

KEEL derives motion from the previous camera and hull transforms, the current depth buffer and the vertical velocity of the Gerstner surface. A follow camera can keep a moving hull sharp while water streaks past. Flyby applies motion according to the pan. A depth check and a hull mask limit colour bleeding across the silhouette. At 100% the nominal exposure is 10 ms. Very fast motion is limited to 42 pixels or 3.8% of the frame height, whichever is smaller.

Only the current 3D image is sampled. The instruments, editor and controls stay sharp. The effect turns off for pause, single stepping and X-ray. A new camera, flyby cut, water crossing, reset or window resize starts with a sharp frame. The method approximates motion in screen space, so newly revealed surfaces, transparent objects and moving drive parts can have less accurate blur.

### Atmosphere and visibility

The **Lighting** panel saves these settings with the project. Older projects start dry, with no lightning.

| Control | Range | What changes |
| --- | --- | --- |
| Aerosol haze | 0–300% | Scattering and absorption by suspended particles. Molecular scattering remains at 0%. |
| Sea fog density | 0–100% | Extinction in the marine fog layer. The control is cubic to allow fine changes at the clear end. |
| Fog scale height | 5–250 m | The mean fog density falls to about 37% of the sea-level value at this height. Wind carries denser patches across the sea. |
| God rays | 0–200% | Contrast of sunlight passing through openings between clouds. Clear sky and night disable the effect. |
| Rain rate | 0–100 mm/h | Wind-driven drops, small rings, short-wave roughness, low cloud, visibility and rain sound. |
| Lightning | 0–100% | Flash strength and frequency. At zero, the thunder also stops. |

The sky model integrates RGB Rayleigh and Mie scattering, ozone absorption and extinction on a spherical Earth. A small sky texture stores the separate scattering terms for the selected sun elevation and haze. The shader evaluates the angular scattering functions for each camera and reflected ray. Higher-order scattering uses a diffuse approximation. The model uses the atmospheric profiles in [Hillaire, 2020](https://doi.org/10.1111/cgf.14050) and the [spherical ray geometry described by Bruneton](https://ebruneton.github.io/precomputed_atmospheric_scattering/atmosphere/functions.glsl.html).

Above the water the renderer integrates a wind-advected 3D density field along each viewing ray up to the water or hull. It projects the visible Cloud Lab formations onto an assumed 550 m cloud base to estimate sunlight along the path and on the water. Integration runs at reduced resolution with depth-aware upsampling before tone mapping. X-ray bypasses this pass and the underwater camera uses separate water optics.

Lightning generates a branching channel and lights the sky, fog, vessel, rain and water. Thunder follows at the simulated strike distance divided by 343 m/s. **Options → Water & weather** adjusts the rain and thunder mix. The rainfall rates, strike distances and optical effects are illustrative. No weather observation, certified visibility estimate or additional structural load is implied.

### Exposure and tone mapping

In **Lighting**, **AgX filmic** rolls bright highlights toward white. **Neutral** uses Khronos PBR Neutral and **Off** disables highlight compression. Exposure runs from −3 to +3 EV. Each additional stop doubles the light entering the display transform. Reset returns to 0 EV. The renderer applies exposure and the selected curve once, after the motion blur and edge filter, before converting to sRGB. X-ray colours and the interface bypass these controls. Projects save these settings and the crest spray level.

The main scene, planar reflection, refraction and underwater colour buffers use linear light. The engine tests a colour and depth framebuffer at startup, starting with **RGBA32F**. This stores 32 floating-point bits for each of red, green, blue and alpha. When a GPU lacks full-float rendering or blending, the engine tries RGBA16F and then RGBA8. The active precision is shown under Options. A short edge filter smooths high-contrast silhouettes before the image reaches the browser. Output precision is limited by the browser and display. The source textures and physics calculations keep their existing formats.

The implementation uses depth reprojection as described in [GPU Gems 3, chapter 27](https://developer.nvidia.com/gpugems/gpugems3/part-iv-image-effects/chapter-27-motion-blur-post-processing-effect), with separate vessel and wave motion. WebGL checks include [EXT_color_buffer_float](https://developer.mozilla.org/en-US/docs/Web/API/EXT_color_buffer_float) and [EXT_float_blend](https://developer.mozilla.org/en-US/docs/Web/API/EXT_float_blend).

### Flyby

Use the **Flyby** button at the top or press G. The camera follows the boat as it approaches, passes and recedes. On small screens the adjacent **Views** button also opens the full camera list. At speed the camera looks back from ahead and to one side of the current course. It pans as the boat passes, lets the wake recede and then moves to the opposite side. A typical pass at 7–12 m/s lasts about 13 s. The camera holds each view for 12–28 s unless the boat gets too close. It eases sideways if a turn brings the hull toward the camera. The unzoomed vertical field of view opens to 54° at the beam and narrows toward 30° at long range. Zoom changes the lens while keeping the observation point in place. If the vessel reverses, the next shot follows its actual travel direction. The camera rises for waves. At rest or very low speed, the camera moves past the boat. The pass follows simulation time, freezes on pause and restarts on double-click.

![Aster 12 passing a flyby camera](examples/Flyby.png)

## Water, sky and instruments

The built-in surface uses 16 directional Gerstner components with deep-water dispersion. Significant height sets the target variance. Peak period sets the dominant wavelength. The steepness limit keeps horizontal displacement invertible. Bearings are clockwise from north and describe where waves and air travel. Wind speed affects higher harmonic weights and surface roughness. Clear **Wind follows wave direction** to set a separate wind bearing. A northbound boat experiences a headwind at 180°. Zero ambient wind still leaves aerodynamic drag on a moving vessel. Switch off **Air resistance & wind loads** to disable those forces. Significant wave height and period can be selected independently of wind.

**Waves → Choppiness** varies from 0% to 100%. Low values favour long swell. Higher values move more energy into short crossing waves and add fine surface ripples. The target significant height and peak period stay fixed. **Steepness** separately controls crest shape. Set wave height to zero to remove the Gerstner displacement. Older projects open at 50% choppiness, preserving their original spectrum. An external provider controls its own wave field within its local grid.

### Air resistance and lateral grip

**Waves → Wind & direction** includes head, tail and side drag coefficients. The speedboat starting estimates are 0.55, 0.60 and 0.90. The model clips frontal and side silhouettes against moving water and evaluates local apparent wind as the hull translates and rotates. A crosswind can cause drift, heel and yaw.

**Waves → Lateral grip** scales the additional water-relative side force from 0% to 200%. It accounts for yaw and the shape and area of the immersed hull. At 0% normal pressure and skin friction still act. At 100% the extra force uses the baseline estimate. Very low grip can cause a spin in a hard turn. Steering response and sideways resistance are separate settings. **Data** reports leeway and additional side force separately. Positive sideways motion is to starboard.

[Estimation methods](ESTIMATES.md) describes the published data, equations, reference tests, conventions and limits. It compares the KEEL 5 and KEEL 6 steering models. KEEL 8 retains the KEEL 6 force equations.

### Hull-generated waves

**Waves → Hull interaction** is enabled by default, including in older projects. A moving or rotating hull produces a raised shoulder wave, a depression and a spreading wake. The resulting water height changes immersion and the waterline. The local fluid velocity changes the flow experienced by each wetted hull panel. These changes affect buoyancy, drag, slamming, running trim and the immersion of the drives. At rest in still water, the hull displaces its own weight of water and the surrounding surface stays level.

**To isolate the effect**, select **Waves → Flat**, reset with R, hold W and pause with Space. Open **Data → Wake map**. Coral marks water raised by the hull and blue marks depressed water. Contours are 0.10 m apart vertically. The square grid has 1 m spacing near the hull. The mint outline is the waterline against the combined surface. **Side view** returns to the starboard profile. V exits X-ray.

**Orbit, Chase and Fixed follow** pull back and aim farther aft automatically at forward speed. The propeller wash becomes less opaque inside the depression. These are viewing changes. Hull shape, mass and speed still determine the water response.

The **Bow wave** gauge samples the generated rise along the first 12% of the hull length measured aft from the first wet point. It reports the largest positive sample one quarter of a grid cell outboard of the contact edges. The gauge reads zero without a wet bow or a positive local rise. A large crest elsewhere in the wake cannot dominate this reading.

The **Generated crest** and **Generated trough** readings are the signed maximum and minimum of the hull contribution across the current grid. They are relative to the incident sea. They can occur some distance astern. The hull cutout suppresses water inside the clipped pressure shell during normal rendering. X-ray retains the underlying calculation surface so it can be inspected through the shell. Values inside this footprint are a mathematical continuation of the free surface.

Switching off hull interaction clears the local wave field. The boat still responds to the incoming sea. Spray, foam and propeller wash can remain visible. For a comparison of vessel motion, run each case from reset with identical inputs. Pausing and switching the feature off isolates the change in water height at a fixed boat position. Re-enabling it starts a fresh wave field.

### Water appearance

**Waves → Water appearance** is below the wind settings. All five controls are saved with the project. Missing settings default to Atlantic blue and 100% on each slider.

| Control | Effect |
| --- | --- |
| Water colour | Atlantic blue, Coastal jade, Tropical turquoise, Clear lagoon and Nordic slate change the light returned by the water, the tint of the crests and the visibility of submerged surfaces. |
| Distant waves | From 0% to 200%. Recovers swell between coarse mesh vertices and shows distant wind waves. Atmospheric haze is controlled separately in Lighting. Zero keeps the base swell and the normal distance filtering. |
| Animated wave detail | From 0% to 200%. Wind and swell excite small moving facets. Zoom in to see reflections move in real time. At zero wind and zero wave height this layer is still. |
| Wind ripples | From 0% to 150%. Controls the separate spectral detail layers. Zero leaves the Gerstner waves and the independently adjustable animated detail. |
| Whitecaps | From 0% to 200%. Changes the amount of foam on compressed crests. The boat can still produce wake foam and spray with whitecaps disabled. |

At a distance, the shader evaluates the 16 incident Gerstner phases again at the visible water point, subtracts the part already present in the mesh and restores the missing slope, compression and shading height. The correction fades in from 23 to 119 m and stays off with an external height grid. Twelve additional directional wind components with wavelengths from 7.6 to 109 m supply small visual variations in the wave groups. Filtering accounts for how much each phase changes over one pixel. Haze eventually blends the sea into the horizon. The shader does not change buoyancy, waterline measurements or mesh size.

The wind waves use filtered second harmonics to sharpen crests and broaden troughs. Large sets vary across the ocean. The lee of a steep wave shelters fine ripples. Grazing light passes through thin crests and troughs reflect less of the sky. Fresh foam builds on the advancing face, breaks into open patches and stretches downwind. The independent wake mask retains the propeller wash and turn history.

The tropical colours simulate light returned from shallow patches. Clear lagoon has the strongest effect. The simulated water depth, underwater view and collision model contain no seabed. The colour is purely visual.

The pixel shader combines up to 16 gravity–capillary components with wavelengths from 2.9 cm to 1.32 m. They evolve with simulation time in the surface coordinates of the water and rotate with wind direction. Screen-space filtering fades unresolved slopes and broadens highlights. The normal changes reflection and refraction above and below water. No vertices are added or moved by this layer. In the browser test the ocean stays at 165,888 triangles and all 16,384 exported wake samples are unchanged. See [GPU Gems, chapter 1](https://developer.nvidia.com/gpugems/gpugems/part-i-natural-effects/chapter-1-effective-water-simulation-physical-models) for the separation of geometric and fine-scale surface waves.

The rendering uses an original browser implementation of the spectral approach used in [aaOcean](https://github.com/oyaGG/aaOcean). No aaOcean executable or source code is bundled. Three independent 128 × 128 inverse fast Fourier transforms evolve wind-aligned waves over patches 41 m, 8.3 m and 1.57 m wide. Each band has a seeded directional spectrum and gravity–capillary dispersion. Fine waves change the normals used for reflection and lighting. The two longer bands also displace the visible surface away from the hull. A compression estimate combined with the Gerstner horizontal Jacobian drives whitecaps. Residual foam decays in simulation time. This is a visual approximation of breaking crests.

The renderer combines Cloud Lab reflections with a local mirror of the boat, sun or moon glitter, light scattered through crests and a depth-based estimate of how the submerged hull looks through the water. Reflections and refraction are approximations, especially on steep waves. Foam follows the turn history. Its spread and spacing depend on beam, speed and length. The propeller wash is an illustration of disturbed water and cannot predict individual propulsor performance.

**Design measurements** use the incoming Gerstner waves or active external grid plus the hull-generated surface. The extra spectral displacement fades out around the hull. X-ray retains hull-generated displacement and hides the fine spectral detail, foam, spray and reflections. Water appearance settings leave the pressure calculation, mass, CG, measured draft and CSV waterline coordinates unchanged. Changing **Choppiness**, significant height, period, steepness or wind in the sea-state controls can change the trial.

**Bow spray** uses three visible components, fast droplets, breaking sheets and fine mist. Entry speed and local deadrise set the initial ejection estimate. The impulse, peak load and impact power control each burst. Spray starts where the forward part of the simulated hull intersects the moving water. The flow into each hull panel and the vertical entry speed control the bursts. A wave can throw spray even at zero throttle. Wind and gravity carry the mist and droplets. The spray pauses with the trial, clears on reset and disappears in X-ray. It is a visual effect and applies no additional force to the hull.

### Lighting and the hull

**Lighting → Hull lighting** has two independent sliders. Both default to 100%, accept 0–200% and are included in saved projects. At 0% each added effect is disabled. Normal direct lights and environment reflections remain.

- **Ambient occlusion** reduces indirect light in recesses, under rails and between nearby surfaces. The simulator samples the displayed vessel in a local 3D grid using seven expanding cones. The grid moves with the vessel and works even when an occluder is off screen.
- **Global illumination** estimates one diffuse bounce from the colours of surrounding surfaces, plus light returned from the sea. The water tint, sunlight direction, hull attitude and time of day affect the result. Glossy surfaces also sample the ocean spectrum for reflections.

The lighting volume uses static opaque geometry. It captures material and vertex colours, excludes clear glass and moving drive units, and omits texture image detail. The effect applies to opaque lit materials including standard PBR, Lambert and Phong meshes. Very thin fittings and large imported assemblies can lose detail when voxelised. The Aster volume has 64 × 56 × 192 cells. The calculation is a real-time approximation with limited spatial resolution and a single bounce. X-ray bypasses the display hull.

Lighting includes manual time, sunset, night and a continuous day cycle. Change **Cloud detail** between Performance, High and Ultra. **Cloud coverage** runs from clear at 0% through the default at 100% to denser banks at 150%. These are relative appearance settings.

Cloud Lab integrates direct light, multiple scattering, diffuse fill and opacity. The default cumulus formation uses three views stored in a 3072 × 672 texture. Overcast formations use a hemisphere. Sky, reflections and the view through the surface share the same changing light and wind. Other formations and seeds are rendered locally. Hardware graphics periodically refresh moving volumes. Software graphics trace each selected formation once and continue to animate it in the sky shader.

**Data** includes a one-second bow slam peak, step impulse, impact power, leeway, sideways speed, added grip, air forces, moments and projected areas. It also displays instantaneous waterline extents, deepest sampled immersion, wetted area, pressure-derived displacement, forces, and a 30-second pitch and roll plot. **X-ray** isolates the pressure mesh, the mint waterline and amber CG marker. Two lines in a side view can be the port and starboard intersections at different heights.

- **Export trial CSV** contains up to one hour at 10 samples per simulated second. The bow_slam_N, bow_peak_N, bow_impulse_Ns and bow_power_W columns record the current step, one-second peak, step impulse and power. The 10 Hz samples may miss a short hit. Use bow_peak_N to track peaks. The choppiness_pct column records the slider value at each sample. The hull_interaction column is 1 when enabled and 0 when disabled. The bow_wave_m column records the local bow gauge in metres. The wake_crest_m and wake_trough_m columns record the largest rise and drop across the grid. Pitch is positive bow-up and roll positive starboard-down. Drag, friction and slamming columns sum panel magnitudes. Thrust is the algebraic sum of device thrusts, excluding plate loads. None of those columns is the net longitudinal hull force.
- **Wake grid CSV** exports a snapshot of all 16,384 points during an active disturbance. It records simulation time, east and north coordinates, incident height, signed hull change, combined surface height and three hull-induced water velocity components. Positions and heights are in metres, velocities in m/s. Positive vertical velocity points up. Heights are relative to mean water level. The incident column excludes the hull contribution and the appearance-only detail.
- **Waterline CSV** exports both endpoints of each clipped segment in local and world coordinates at the current simulation time. Pair A and B by segment index. The segments are independent and can form multiple contours. Pause or single-step for repeatable snapshots.

## Physics and checks

The pressure shell is integrated as a rigid body with six degrees of freedom. Each step samples the displaced water surface at unique hull vertices using an inverse horizontal Gerstner mapping. The shell is clipped against the signed depths. Each original face generates zero, one or two immersed triangles. Linear pressure is integrated over each patch and applied at its depth-weighted centre of pressure. ITTC-1957 tangential friction, empirical pressure and suction, and an entry impulse based on changing normal flux act on the submerged panels. The nominal step is 1/60 s, with extra internal substeps for light hulls. A dissipative impulse limiter reduces numerical overshoot.

The surface-intersection and force models follow Jacques Kerner’s [first article](https://www.gamedeveloper.com/programming/water-interaction-model-for-boats-in-video-games) and [second article](https://www.gamedeveloper.com/programming/water-interaction-model-for-boats-in-video-games-part-2). Coefficients and stabilization are implementation choices. [Cloud Lab](https://github.com/lovisdotio/cloud-lab) by Lovis Odin is integrated from commit f248776f42401642afb877dee238faee870b957b. The build embeds its shaders and noise volume, adapts the volume projection to each formation and passes linear lighting coefficients and opacity to the scene.

### How the boat generates waves

The simulator uses a local linear deep-water model with empirical hull forcing. Each wetted triangle deposits normal volume flux and a speed-dependent pressure head. The flux includes rotation about the CG and motion relative to the water. A submerged panel contributes less as its depth increases. The source is spread over long facets and filtered over adjacent grid cells. For each nonzero Fourier mode with wavenumber magnitude k, the solver evolves surface height η and surface velocity potential φ according to

```text
dη/dt = k φ + q
dφ/dt = −g η − p/ρ
ω² = g k
```

Here q is the distributed volume flux per unit surface area and p is the running pressure estimate. At each 1/60 s step, the solver advances the previous panel sources and the wave modes, then samples the resulting field for drive loads and the next hull calculation. The surface gradient of φ gives horizontal velocity. The vertical velocity excludes the direct contribution of q. The normal view and X-ray use the same height array as the force calculation. The pressure mesh interpolates the waterline between vertices, so coarse meshes can miss local peaks.

Bow run-up adds an empirical contribution to q from the advancing waterline edges. Each edge contributes according to its transverse span, the incident speed, the velocity head normal to the waterline and a draft-based limit. The solver moves water ahead of the contact and out toward both shoulders. Each deposit has an equal withdrawal slightly aft before numerical limits are applied. The resulting waves propagate on the same grid and feed back into hull loads. Foam follows the raised shoulders and spray comes from the wet edges. Neither effect adds another force.

The 128 × 128 grid uses a cell size of max(length / 30, beam / 11, 0.015 m). Aster 12 has 0.40 m cells and a 51.2 m patch. The patch follows the boat in whole-cell increments. Waves remain in world coordinates during turns and can affect the vessel again while in range. Damping and an absorbing edge remove energy. The model discards waves outside the patch. It limits source impulses, height and water velocity for stability. Pressure coefficients, damping and limits are estimates. This model does not resolve overturning waves, propeller jets, seabed or bank effects, or long-range wake wash.

### Controlled Aster 12 trial

The repeatable test in `tests/interaction.test.js` starts a level Aster 12 in still water with the twin sterndrives 0.61 m to either side. It applies full forward command for 600 steps with no steering or trim input. The table shows simulated values at 10.0 s. The keyboard has a short input ramp, so hand-driven trials can differ.

| Hull interaction | Speed (kn) | Bow-up pitch | Bow wave (m) | Generated crest (m) | Generated trough (m) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Off | 24.038 | 1.532° | 0.000 | 0.000 | 0.000 |
| On | 21.394 | 3.604° | +0.382 | +0.387 | −0.411 |

The run demonstrates feedback into hull motion. These figures are internal checks and have no experimental calibration.

### Aster 12 still-water reference

| Quantity | Value |
| --- | ---: |
| Length × beam | 12.0 × 3.5 m |
| Pressure triangles | 1,212 |
| Fully enclosed volume | 45.72293 m³ |
| Mass | 8,500 kg |
| Density | 1,025 kg/m³ |
| Level displacement | 8.29268 m³ |
| Calculated vertical buoyancy | 83,356.53 N |
| Level draft | 0.53540 m |
| Waterplane area | 30.4201 m² |
| Transverse KM | 3.1059 m |
| Transverse GM at KG 0.86 m | 2.2459 m |

The tests check analytical rectangular-hull results, displaced volume, restoring moments, the CG worksheet, dry momentum, water entry, water-relative resistance, Gerstner inversion and velocity, choppiness, spectral dispersion, crest compression, foam decay, hull cutouts, wave radiation, bow-wave generation, wake history, bow camera tracking, bow spray, propulsion, import and a combined sea trial. They verify the implementation against its equations. No measured model-basin or full-scale trial data were supplied. This is a preliminary design simulator. Flooding, free-surface tank effects, structural loads, lifting appendage interactions and breaking-wave dynamics are outside its scope. It cannot certify stability, seaworthiness, installed performance or safety.

### Rebuild and test

The finished HTML file runs independently. For development, the source build was tested with Node.js 24.

```sh
npm ci
npm run build
npm test
```

The optional browser tests use a locally installed Chromium executable and a simulated gamepad. Set CHROME to the executable path before running these commands.

```sh
npm run browser
node tests/atmosphere.mjs
node tests/weather.mjs
node tests/sky.mjs
node tests/spindrift.mjs
node tests/sound.mjs
node tests/sea-controls.mjs
node tests/loads.mjs
node tests/steer-editor.mjs
node tests/ripples.mjs
node tests/horizon.mjs
node tests/illumination.mjs
node tests/motion.mjs
node tests/precision.mjs
node tests/estimates.mjs
node tests/bow-render.mjs
node tests/interaction.mjs
node tests/cameras.mjs
node tests/visibility.mjs
node tests/live.mjs
npm run clouds
npm run build
```

The clouds command regenerates the default cloud texture. It is optional. Running node examples.mjs regenerates the demonstration files. The standalone HTML can also be served by running node native/serve.mjs and opening [the loopback address](http://127.0.0.1:8765/).

The optional [native adapter guide](native/README.md) covers the separate C++17 Gerstner grid example. The local adapter switch appears under Waves when the server has an active provider. NVIDIA WaveWorks 2 is not included or connected. A licensed SDK-specific provider would need to be written and verified for that option. Third-party notices and Open CASCADE licensing details are in NOTICES.txt. The source project can be rebuilt with a replacement occt-import-js package.

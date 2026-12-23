# Keel 41 · Boat simulator

[Download the standalone simulator](https://github.com/daanpol/Boat-Surface-Sim/raw/refs/heads/main/Keel.html) · [Example projects](examples) · [Test results](TESTS.txt) · [Force estimates](ESTIMATES.md) · [Sound and video references](SOUND.md) · [Developer handoff](handoff.md)

Keel runs a six-axis boat simulation with editable mass properties and drive hardware, Gerstner waves, a hull-generated free surface, keyboard and gamepad controls, and CSV export.

Open **Keel.html** in a desktop browser with WebGL 2 and hardware acceleration. KEEL runs offline. **Settings → Water & wake** shows the WebGL 2 device and whether the wave maps run on the GPU.

**Ctrl+K** searches all six settings panels. Choose a result to jump to its control. Use **Settings** for display, graphics, grid sizes, camera and audio. **Waves** groups sea, wind, water, foam and spray.

**F1** captures the last presented simulator view without the controls. Click the camera icon if your browser reserves F1. The boat, sound and camera pause while the editor is open. Draw, add arrows or place numbered pins, then type a note for each pin. Use Ctrl+Z and Ctrl+Y to undo and redo. **Copy for ChatGPT** or Ctrl+Enter copies one PNG containing the scene, marks and notes. Paste it in your chat with Ctrl+V or ⌘V. The download button saves the same PNG if clipboard access is unavailable. Esc or Close discards the draft and returns to the previous running or paused state.

For direct draft attachment in a selected ChatGPT browser tab, see the optional [KEEL to ChatGPT extension](keel-to-chat/README.md). You choose when to transfer an image and when to send the draft.

**Settings → Frame limit** sets the frame rate cap for the entire view. Drag the slider or type a value from **24 to 240 Hz**, including fractions such as **59.94**. The counter shows the achieved frame rate. The default cap is 240 Hz. The browser remembers the setting for this build when local storage is available. The display refresh rate and hardware may limit the actual rate. The hull still advances in 1/60 s steps.

Open `Keel.html#windsea` to start the Aster 12 in the Wind sea preset with Gerstner waves.

**Waves → Wave FPS** sets the target number of visible wave updates per second of simulation time. The default is **30 FPS**. The live counter beside it reports how many distinct wave times KEEL renders per second of real time.

## Adventures

Choose a destination or use **Open simulator** for the Aster island demo. The **Adventures** button in the header and the vessel menu reopen the selection screen. Closing the menu returns to the current run. Starting another event replaces the vessel and unsaved edits.

![Keel 24 adventure selection with the Unlimited hydroplane and five destinations](examples/Adventures.jpg)

| Adventure | Boat and course | Direct start |
|---|---|---|
| Hydroplane race | Unlimited, three laps of a two-mile left oval on Lake Washington | `#hydro` |
| Offshore race | Cigarette 42X, Apache 41 or MTI 340X, two laps through the Florida Keys in 2.35 m swell | `#keys` |
| F1 tunnel race | Three laps around the cypress stands in the Florida backwaters | `#f1` |
| Waterscooter jam | Three laps on a short swamp slalom | `#jam` |
| Pleasure cruise | Riva Aquarama on Lake Como in evening light, no timer | `#como` |

Append a fragment to the file URL before opening it. The lake oval uses the [two-mile Seafair lap length](https://missmadisonhydro.com/2021-schedule/seattle-seafair/). The courses and scenery are original approximations. The shore and tree boundaries end the run on contact. The race courses use deep water with visible shoreline geometry.

Hold **W** to start the clock, steer with **A/D**, and pass between the green buoys in order. A missed gate must be crossed again in the direction of travel. The map shows your heading, the next gate, tree hazards and the optional purple ghost. The ghost runs a fixed reference line, slows for corners and has no collision or wake. Your split appears after each gate. Untick **Race a ghost boat** for a solo time trial. Press **R** to restart. Project saves keep the vessel and settings. Race progress is session-only.

## Getting onto plane

Open **Pleasure cruise** on Lake Como and hold **W**. Watch the label under the speedometer change from **Displacement** through **Pre-planing** to **Planing**. The first crest moves aft as the bow lifts clear. Ease off the throttle to watch the waterline lengthen again.

The transition uses speed through the water and the hull's level waterline under its current load. **Data → Planing** and the trial CSV show the reference speed, length Froude number, wet entry measured aft from the bow, lift and hump resistance. The gauge waits for dynamic lift to carry more load than buoyancy. The speedometer itself shows speed over ground.

| Hull | Level waterline | Reference speed |
|---|---:|---:|
| Sea-Doo RXP-X 325 | 3.06 m | 10.6 kn |
| Sea Ray SPX 190 OB | 5.42 m | 14.2 kn |
| Mannerfelt B24 | 6.61 m | 15.6 kn |
| Riva Aquarama Special | 8.26 m | 17.5 kn |
| Apache 41 Warpath | 11.73 m | 20.9 kn |
| Cigarette 42X | 11.88 m | 21.0 kn |

These are simulator estimates at the default load. See the [planing model and limits](ESTIMATES.md#planing-monohulls). Aster 12, imported hulls, tunnel boats and the Unlimited keep their previous longitudinal pressure models.

## Banking into turns

On Lake Como, accelerate the Aquarama onto plane with **W**. Hold **D** to lower the starboard rail in a right turn. Centre the helm, let the boat settle, then try **A** to port. The tunnel boats bank less than the single-hull boats. The Unlimited has a single canted port fin and handles differently on left and right turns.

**Data → Bow impact & drift** shows the drive and grip heel moments in kN·m. The trial CSV records them in N·m as `drive_heel_Nm` and `grip_heel_Nm`. Positive roll and heel moments lower the starboard side. Drive moments include all installed hardware. Grip shows the added lateral hull response. The remaining forces, including buoyancy, bottom pressure and air loads, also affect roll.

## Hydroplane blowover trial

Select **Hydroplane race → Blowover trial** or append `#blowover`. Press **Space** to launch the paused, half-speed pass. The Unlimited starts at 62 m/s with a 5 m/s headwind, full throttle and +15° flap. To compare, pause, press **R**, centre the flap with **P** and resume. **Y/U** lower and raise the flap during the run. The trial uses a 256² wake grid.

**Data → Flight surfaces & port fin** and the trial CSV report deck incidence, deck and rear-wing lift, pitching moments and pitch rate. The model calculates rotation from the applied loads. The [flight model notes](ESTIMATES.md#unlimited-free-flight) explain the assumptions.

## Pilot motion and G-forces

Press **1** or select **Helm view** on any vessel. The pilot demo opens at the wheel of the Unlimited in 0.12 m waves with throttle held at 54%. Append `#pilot` to the file URL to load the pilot demo.

The eyes shift back under acceleration, lean outward as the boat turns and drop when it lands. Gaze follows the direction of travel and turns gently into a corner. Drag or use the right stick to look around independently. The motion follows physics time, including pause, slow motion and single-step. It stays out of external cameras.

| Setting in Settings → Pilot & neck | Effect |
| --- | --- |
| Head motion | Off restores the rigid helm camera. Loads continue in all views. |
| Head motion strength | 0–200% visual gain. Zero locks the camera to the hull. |
| Roll and pitch levelling | Independent horizon correction. Zero follows the hull. At 100% the view compensates for that axis while upright. |
| Look into turns | Blends the view toward the course and upcoming turn. |
| Neck stiffness | 50–200% of the reference spring rates. This changes head movement and loads. |
| G-meter | Shows the pilot acceleration plot and moving head loads in Helm view. |

Each ring represents 1 g of horizontal acceleration. The dot shows forward at the top and starboard on the right. The eye motion lags opposite the acceleration. **Head** shows the resultant acceleration at the moving head, including gravity at rest. **1 s peak** retains a short hit. The three axis readings come from the pilot mount at the base of the neck. The meter hides during X-ray or editing. Data remains available.

**Vessel → Pilot eye position** sets the reference X, Y and Z in metres. Use **Apply & reset** to move the station and restart the trial. **Restore** fills in the original coordinates. Eye location changes the local acceleration from pitch, roll and yaw. It adds no mass. Include the pilot in the displacement or weight list as appropriate.

**Data → Pilot loads → 60 Hz CSV** exports every simulation step for up to the last hour, with separate mount and head accelerations, neck force and moments, eye station, head displacement and stiffness. The normal 10 Hz trial CSV includes the principal load channels. Both histories clear on trial reset. Saving a project retains the settings and eye station.

The [pilot model](ESTIMATES.md#pilot-loads-and-helm-motion) is a simulator approximation with an assumed 5 kg head. The results are unsuitable for injury assessment, safety limits or certification.

## Unlimited hydroplane

Open **Keel-29-Hydroplane.html** for a rolling start at 54% throttle in 0.08 m waves. Append `#hydroplane` to the standard file URL for the same rolling start or select **Vessel → Choose boat → Unlimited hydroplane** to start at rest. Press **R** to return to rest in this demo.

| Control | Keyboard | Xbox | Touch and mouse |
| --- | --- | --- | --- |
| Raise the nose | U | Pull left stick back | Move Front flap right |
| Lower the nose | Y | Push left stick forward | Move Front flap left |
| Return to neutral | P | Release to the held trim | Tap the angle to set zero |

The front canard moves through ±15°. A positive command lowers the trailing edge. The displayed force in newtons is the vertical force on the canard. The angle stays set when a key is released. The stick adds temporary deflection around that setting. Steering still uses left/right on the same stick. **Z / X** adjust drive trim independently.

The port sponson carries a canted skid fin. It adds grip during left turns, throws spray under load and can touch bottom before the hull does. In **Drives**, the stock surface drive has 12° maximum steering and up to 0.92° of starboard compensation for fin drag. Set **Fin compensation** to zero for a direct steering comparison.

**Waves → Ground effect over water** enables pressure under the Unlimited, F1 tunnel racer and offshore tunnel cat. The model samples local clearance under each side of the tunnel. A passing wave can change lift, roll and pitch even at constant speed. Disabling ground effect also removes the low-height correction on the canard. Disabling **Air resistance & wind loads** removes all air loads. The fin still acts in water.

**Data** and **Export trial CSV** report area-weighted tunnel clearance, lift, drag and moments. The Unlimited also reports incidence, flap forces, pitching moment, wet fin area, side force, vertical force, drag and yaw. [Load model and comparison runs](ESTIMATES.md#hydroplane-and-tunnel-aerodynamics) describe the assumptions and uncertainties.

## Fleet and water

**Cockpits in 41.** Water and spray are clipped to the stock boats’ passenger spaces as the hull pitches and rolls. Rain still reaches open seats, and the Sea-Doo rider remains exposed. The helm stays in air while inside a dry space even if a wave passes above eye level. Imported models still use the pressure waterline and scene depth. These are visual boundaries. KEEL does not simulate flooding.

The ten WebGL 2 boats use original Blender meshes. Version 35.3 rebuilds the bows as smooth lofts and keeps local photo adjustments behind midships. This leaves 82 of 206 exterior and partial views within 1% at every marked point, down from 159. The measured points alone cannot establish the accuracy of the entire shape. The photo review covers 206 exterior and partial views and 13 component checks, with point-by-point results in [the measurement file](models/photo-checks.json). Open the [fleet notes and references](models/README.md) for the modelling sources and export steps. The [triangle budget](models/triangles.json) includes the stock running gear. Details include sculpted decks and seats, helm instruments, race paint, swept propellers and hydraulic cylinders. Press **1** or click **Helm** to see live instruments, steering and throttle motion. The Apache adds independent port and starboard readouts. Drag to look around and scroll to inspect individual instruments. RPM is estimated and accessory switches are decorative. The finish library includes carbon weave, varnished timber, upholstery, alloy and clear-coated paint. The pressure hulls remain separate from this detail. These are original interpretations of each design.

**Settings → Water & wake** defaults to **128 × 128** samples on each spectral band. The physical hull wave grid remains **256 × 256**. Projects keep their saved choices, including Auto.

**Inspect the crests.** Select **Waves → Wind sea** for 1.65 m significant height, a 5.2 s peak period, 12 m/s wind and 67% choppiness. The preset leaves the bearing, long swell and crest sharpness controls in your hands. The standalone Wind Sea demo opens in deep water on a 146° wave bearing. Use **Islands → Start in island channel** to return to the lagoon.

**Build a crossing sea.** In **Waves**, choose **Example · Crossing swell** and press **Load preset** to try all three layers. To build your own sea from a single layer, select **Gerstner 2**. Enable it and set its travel bearing across the first swell. Enable **Gerstner 3** for shorter chop. Each tab shows the layer height or Off. **Save preset** keeps this sea in the current browser. **Export file** creates a portable snapshot. All five sea-state buttons, Head seas and Tropical sandbanks return to one active layer.

**Water reflections** start at Ray traced · Medium for new trials. **Settings → Rendering → Water reflections** also offers High and Planar. The ray modes follow the opaque hull above and below the waterline, even when it leaves the camera view.

**Water shadows** start off for new trials. **Settings → Rendering → Shadows on water** turns them back on independently of the shadows on the hull and islands. Changes to lighting and reflections leave forces unchanged.

**Choose a boat.** Open the boat name menu or **Vessel → Choose boat**. Drag the model to inspect the hull and drives. **Start trial** replaces the boat and unsaved edits. The new trial starts at rest with the current sea and weather. **Drives** sets shaft horsepower per unit. **Data → Propulsion** shows the enabled rating, commanded shaft power and estimated static and running thrust in newtons.

**Offshore racing cameras.** Start the **Offshore spray demo** from the project menu or open **Keel.html#spray**. Select either view in the camera menu or use the keyboard.

- **2 · Eye-level flyby** holds a station ahead of the boat at the driver’s eye height. Each new pass switches sides. Scroll to adjust the lens.
- **3 · Helicopter** flies in from the aft quarter over 5.5 seconds. After a close pass, it pulls away to show the wake, crosses ahead of the bow and settles alongside on the other side. The operator punches in for a close-up and eases back to a wide lens. The horizon tilts as the helicopter banks. Vibration and small tracking errors move the boat around the frame before the operator corrects. Pausing freezes the zoom and shake. Drag and scroll to adjust the angle and distance throughout. Double-click or press **3** to replay the flight.

**Spray detail.** Look along the waterline in Bow view or switch to Stern view to see droplets peel off the hull and drive spray. At planing speed the spray follows the water contact back along each side. Pause and orbit to inspect a burst. Sun glints change with your viewing angle while the droplets stay in place.

**Returning spray.** Water from the chines, propellers and jets falls back onto the moving sea. The foam spreads at the landing site and fades after you pass. **Waves → Foam → Wake lifetime** controls how long it lasts, from 0.5 to 9 seconds. New trials use 5 seconds.

**Watch a pass.** Press G underway. Two fixed camera positions alternate with tracking shots. Press V to inspect the waterline in the same shot. **Waves → Foam** adjusts the wake independently of the airborne spray. New trials start with lighter foam.

**Inspect the hull wake.** The launch runs with hull interaction enabled. Select **Wake → Depression** for a close view of the trough astern. Toggle **Wake** off to keep that camera and hide the measurement overlay. The moving surface, forces and wake remain active. To switch back, turn on **Wake** and select **Depression** again.

**Change the ocean.** Use **Waves → Directional spread** to line up the swell or make waves cross. Use **Surface detail** for reflections and sunlight on the sand. **Foam** controls whitecaps, shore foam and froth around the hull. For the impact view, select **Wake → Bow wave** and then **Waves → Head seas · Spray test**. For a jet plume use **Aster 12 → Waterjet demo**. Both views combine droplets, sheets and volumetric mist.

**The standard demo starts in the island channel.** Seven palm-covered islands share the sandbank map. Use **Islands → View nearest island** to turn the camera toward land from anywhere, including open water. This enables the lagoon seabed if needed and keeps the boat in place. **Start in island channel** resets the trial and its data, keeping your vessel edits. **Open ocean** removes the islands and seabed.

**Waves → Crest sharpness** narrows the wave tops and changes how the boat rides them. **Long swell** shifts energy toward slower waves. For a clear view of the horizon, select **Islands → Open ocean** and **Waves → Swell**. **Waves → Surface detail → Distant waves** controls the strength of the offshore visual effect.

**Settings → Rendering → Water mipmaps** offers up to 16× anisotropic filtering for ripples and foam. New trials request 16×, TAA, medium ray-traced shadows and native resolution, with 100% crest sharpness and 100% long swell. Projects saved before Keel 18 retain their original crest shape and 1× filtering until you change them.

**Waterjet roll.** Open the boat name menu, choose **Waterjet demo**, tick **Roll jets outward 15° on each side** and start the demo. In **Drives**, select either waterjet and change **Installation roll (°)**. The setting is independent for each pump. [Aster-Rolled-Jets](examples/Aster-Rolled-Jets.keel) provides the same angles in a paused project.

**Settings → Water & wake** now lets you set up to **2,000,000 triangles**, **4096 × 4096 samples per spectral band** and a **4096 × 4096 hull wave grid**. On Aster 12, select **2048 × 2048** or **4096 × 4096** and **2 cm** spacing. [Resolution defaults](#water-and-wake-resolution) use 128² spectra. Large grids can take several seconds per simulation step.

**Waves → Tropical sandbanks** sets a gentle 0.16 m sea, 2 m/s wind and clear lagoon water. Seven palm-covered islands, channels and submerged sandbanks share a repeating 512 m map. The preset keeps your vessel and hides the wake contours. In **Water & seabed**, turn off **Tropical islands** to remove the beaches and retain the offshore banks.

![Aster 12 underway between tropical islands with depth and clearance on the right](examples/Islands.png)

**Waves → Water & seabed → Grounding trial** starts Aster 12 at 6 m/s on a course toward the beach. The trial replaces the current vessel after confirmation. Watch the depth, minimum clearance and bottom reaction. Use **S** to reverse off the shelf or **R** to return to the start at rest. The [shallow-water notes](#shallow-water-and-grounding) explain the assumptions.

![Aster 12 making contact with the shore at zero clearance](examples/Grounding.png)

**Settings → Volumetric spray** controls the 3D mist from bow impacts, sterndrives, waterjet rooster tails and nearby wave crests. High is the default. Performance reduces rendering work and Ultra resolves finer structure. Off keeps the original particle rendering. The two vessel spray intensity sliders are in **Waves**.

**Lighting → Atmosphere → Sun shafts** moves the sun to 17:30, selects broken cumulus and sets a light layer of sea fog. Look toward the setting sun in Orbit. For a comparison at the same instant, pause with Space and change **God rays** from 160% to 0%. The [sun shafts trial](examples/Aster-Sunshafts.keel) starts with these atmospheric conditions.

![Sun shafts through the clouds above Aster 12](examples/Sunshafts.png)

**Lighting → Weather** offers Dry, Drizzle, Rain and Thunderstorm. The [thunderstorm trial](examples/Aster-Thunderstorm.keel) includes 48 mm/h rain and 17 m/s wind across the swell. It opens paused. **Thunderstorm includes intermittent flashes.** Lightning starts off in the default scene. Set Lightning to 0% to retain rain without flashes or thunder.

![A lightning strike over the water](examples/Thunderstorm.png)

**Waves → Storm** sets a 4.5 m significant wave height, a 9 s peak period and 23 m/s wind. Look across the wave tops in Stern view. **Wind-blown crest spray** controls the airborne streaks and mist from 0% to 200% independently of the bow and drive spray. The [crosswind trial](examples/Aster-Storm.keel) includes these sea conditions with wind blowing across the waves.

![Aster 12 climbing a wave with wind blowing spray from nearby crests](examples/Storm.png)

**Lighting** controls the cloud formation, detail, coverage, exposure and tone mapping. New trials use High detail with ACES Filmic at 0 EV. Saved tone curves remain selectable. The weather presets preserve the wave height, period and wind settings.

**Waterjet demo** opens from the vessel name in the top bar. Save your design first. The demo loads Aster 12 with twin jets at 90% throttle in **Stern view**. With tropical islands active it starts on the lagoon course. Press B on the keyboard or Xbox controller to deploy the reverse buckets. Press B again to restore the rooster tails. Press N to coast.

![Aster 12 with both waterjets running in Stern view](examples/Waterjet-demo.png)

**Enable sound** with a click, tap or control key. A gamepad alone may leave audio locked until the browser receives that first interaction. Open **Settings → Sound** for mute, master volume, engines, water and weather, wind and helicopter levels. **Waves → Stern spray & rooster tail** changes drive spray from 0% to 200% independently of **Bow spray**.

**Settings → Motion blur strength** runs from 0% to 200% in steps of 5%. The gear in the top bar opens Options. Choose Off (0%), Default (75%) or Strong (150%). The slider takes effect immediately. Save the project to keep the value. Older projects start at 75%. The same panel shows the active colour precision.

**To see the ocean and hull lighting**, choose **Waves → Water & seabed → Clear lagoon** and set **Distant waves** to 135%. Toggle **Wake** to hide the contour overlay. Press **G** for a long flyby. **Lighting → Hull lighting** controls the shadowing in recesses and the light reflected from the water and nearby parts of the boat. The [lagoon project](examples/Aster-Lagoon.keel) includes these water settings.

## Start a sea trial

Open **Keel.html** in a desktop browser with WebGL 2 and hardware acceleration. The standalone file contains the program, fonts, CAD engine, cloud renderer and demonstration boat. It runs locally without a web server or installation. An attachment preview may block graphics, gamepads and downloads. Open the downloaded file in a normal browser window.

**To check coasting steering**, press N while underway and hold D. Watch heading increase as the stern moves to port. In **Drives**, the submerged leg can generate side force even when thrust reads zero. In **Waves → Surface detail**, vary **Animated wave detail** while paused to compare reflections at the same instant.

**To see an impact**, select **Bow view** in the camera menu, then choose **Waves → Head seas · Spray test** and close the editor. Watch the one-second peak next to the wake graph. Toggle **Wake** to remove the overlay. Change **Bow spray** from 0% to 200% to compare the same paused view. The default is 100%.

**Aster 12 starts underway.** The opening demo has twin 260 hp sterndrives at 53% throttle. The waterjet demo uses two 320 hp units. It starts at 8 m/s and advances two seconds before the first rendered frame so the bow wave and stern depression are visible immediately. Use **Reset** or R to start at rest. W, S, either controller trigger or the touch throttle takes over from the demo. N selects neutral. Imports and saved projects still load paused at rest.

**Flyby** and **Wake** have dedicated buttons at the top. Tap **Flyby** or press G to watch the pass and repeat to return. **Wake** shows signed 0.10 m contours on the moving surface. Blue marks the depression and orange marks raised water. Toggle Wake off for plain water with the same physical movement. **Depression** gives the deepest drop anywhere in the grid. The shortcut frames the transom and the wake behind it, so a detached trough can be outside the close-up. **Bow wave** gives the local rise near the forward waterline. Select the Bow wave reading to switch to a close view of the bow. The small graph follows the centreline from the bow to one hull length aft of the stern. It scales automatically and can miss peaks away from the centreline. The live readout is hidden while editing.

Hold W for forward power and A or D to steer. Release W to coast. Drag to orbit and scroll to zoom. Use the camera menu or press C to switch views, including Bow view, Stern view, Underwater and Flyby. V toggles X-ray without switching cameras, Space pauses, and R restarts the trial. The left toolbar opens the design editors.

The vessel name in the top bar opens the project menu. **Save project** downloads a .keel file containing the source model, companion files, import settings, mass properties, equipment and environment. **Open project** restores those settings at rest. The trial history is separate. Export the CSV before resetting the trial or changing the vessel. The program does not autosave.

## Built-in boat designs

| Boat | Length × beam | Trial mass | Installed propulsion |
| --- | --- | ---: | --- |
| Apache 41 Warpath | 12.50 × 2.49 m | 5,216 kg | 2 × 1,000 hp sterndrives |
| Ocke Mannerfelt B24 | 7.30 × 2.54 m | 1,475 kg | 350 hp sterndrive |
| Riva Aquarama Special | 8.78 × 2.60 m | 2,600 kg | 2 × 220 hp inboard shafts with rudders |
| Sea Ray SPX 190 OB | 5.94 × 2.54 m | 1,180 kg | 115 hp Mercury outboard |
| Sea-Doo RXP-X 325 | 3.32 × 1.25 m | 475 kg | 325 hp waterjet |
| Cigarette 42X | 12.65 × 2.44 m | 4,680 kg | 2 × 860 hp sterndrives |
| MTI 340X | 10.36 × 3.05 m | 3,550 kg | 2 × 400 hp Mercury outboards |
| U-11 Miss FLAV-R-PAC | 9.20 × 4.35 m | 3,050 kg | 2,700 hp turbine with a surface drive approximation |
| DAC F1 · Team Vietnam 1 | 5.20 × 2.20 m | 550 kg | 360 hp Mercury outboard |

These are original study models. The hull lines, CGs, running gear, power ratings and handling are estimates. The named boats draw on the [Warpath listing](https://bringatrailer.com/listing/1984-apache-41-offshore-racing-boat-warpath/), [Riva Aquarama reference](https://www.rivarevival.co.uk/riva-boats/aquarama/) and [F1H2O class overview](https://f1h2o.net/insidef1h2o). Each design has a dedicated pressure shell and cockpit viewpoint. The tunnel hulls admit water between the sponsons. The simulator does not solve trapped air cushions or full racing aerodynamics. The Warpath preset uses 7° maximum helm to limit roll during fast turns.

Selecting a different design leaves the current sea state active. Flat water is useful for comparing acceleration and turn response. Save each design as its own project to retain its edits, hardware and any imported engine recordings. Use Keel 19 or later to reopen the new designs.

## Example projects

Use **Open project** for the thirteen .keel files in the examples folder. Each loads paused.

| Project | Configuration | First check |
| --- | --- | --- |
| [Aster-Rolled-Jets](examples/Aster-Rolled-Jets.keel) | Port +15°, starboard −15°, 256 × 256 wave grid | In Drives, inspect the two angles. Press Space, hold W and steer with A or D. B deploys both buckets. |
| [Aster-Sandbanks](examples/Aster-Sandbanks.keel) | Twin sterndrives, 2.2 m bank depth, 0.16 m significant height, 2 m/s wind | In Overhead, zoom out and change Seabed from Sandbanks to Deep water at the same instant. |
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

Drive positions are the local mount points. The resulting moments use the offset from the specified CG. The selected unit is marked in the viewport. Each unit can be disabled, duplicated, mirrored or removed. Each rating applies to one unit. The simulator does not check physical clearance or cut apertures in the model.

| Equipment | Response |
| --- | --- |
| Sterndrive | Steering and trim rotate both the thrust axis and the lower unit. The submerged leg redirects flow even in neutral. Positive trim raises the bow. Runtime trim adds to each unit’s configured trim. |
| Arneson surface drive | Steering, trim, exposed shaft and rams. The surface propeller uses a half-disc working area with its design immersion at the shaft centreline. |
| Mercury outboard | Steerable and trimmable lower unit. Choose a preset rating or enter custom horsepower. The geometry and performance are generic estimates. |
| Inboard shaft + rudder | Fixed propeller axis and a separate rudder deflecting the passing water and propeller wash. |
| Waterjet | Steerable nozzle with animated reverse bucket. Full deployment redirects thrust astern at 58% effectiveness in the model. About 63.3% deployment is neutral. Negative throttle automatically commands full deployment. |
| Electric thruster | Enter the direction of positive force clockwise from the bow. Headings within 45° of either side use lateral controls. Other headings use forward and reverse controls. |
| Ducktail plate | Adjustable stern extension, interpreted from “DuckTales”. Positive angle lowers the trailing edge. Local flow and wetting determine the normal load over four patches. |

### Horsepower and thrust

Enter **Shaft power (hp)** in **Drives** to use the power model. One mechanical horsepower represents 745.7 W. At partial throttle, the commanded shaft power is the installed rating multiplied by the absolute throttle fraction. The engine model applies an estimated loss factor. The solver then uses relative water speed, density, propeller or nozzle area and immersion to estimate thrust. Static thrust is the full-power, fully wetted estimate at zero advance. A given horsepower can produce different thrust on different drives.

Entering **Bollard pull (N)** switches that unit to the older direct-force curve. Its displayed horsepower is an equivalent estimate. Existing direct-force projects keep this mode. A mixed installation shows an approximation sign on the dashboard. The displayed live thrust is a signed sum along the respective drive axes. Net acceleration also depends on steering, drag and other hull loads. The [calculation notes](ESTIMATES.md#shaft-power-and-running-thrust) give the equations and assumed losses.

### Waterjet installation roll

In **Drives**, select a waterjet and adjust the slider or type an angle from −180° to +180° in 0.1° steps. Viewed from astern looking forward, positive roll tilts the top toward port. **Mirror** reverses both the X offset and roll angle. **Duplicate** on the centreline retains the angle. A project with no roll value opens at 0°.

Roll sets a fixed mounting angle about the fore–aft pump shaft. It turns the steering plane, reverse bucket and intake with the casing. A straight, fully immersed jet still pushes forward. At nonzero helm the transverse reaction splits into sideways and vertical components in proportion to the cosine and sine of the installation angle. Their moments use the offset from the specified CG. Opposite angles can create a roll moment even when the vertical forces cancel. This model has no active roll stabilizer.

![Port jet set to 15 degrees in the installed hardware editor with twin rooster tails in Stern view](examples/Jet-roll.png)

The nozzle outlet, force arrow, intake immersion, intake side force, bucket and nozzle clearance samples and spray emitter follow the mounted frame. Once droplets leave the nozzle, wind and gravity act in world coordinates. Reverse uses the existing empirical thrust factor. The model omits detailed duct flow, bucket efficiency curves, cavitation and interactions between separate jets.

### Sterndrive side forces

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
| Helm view | 1 | Cycle with Y |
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
| Capture and annotate the current view | F1 | — |
| Hide instruments / fullscreen | H / F | — |

Press a controller button with the simulator focused. The Controls panel reports standard-mapped gamepad detection. Browser or operating system restrictions may require running the included local server. On a touch device, drag and pinch control the camera and the arrows provide basic steering and thrust.

**Orbit** allows manual rotation. **Chase** follows with heading smoothing and automatically recentres after looking around. **Fixed follow** locks the offset astern without chase lag. **Helm** uses the editable pilot station. Imported hulls start with a position scaled to their bounds, which can fall inside a superstructure. **Starboard** and **Overhead** are inspection views. Double-click resets the current view.

### Underwater inspection

Choose **Underwater** in the top-right camera menu. The camera looks toward the underside of the hull and stays below the local moving surface. The number beside the camera name is the camera depth in metres. **Orbit** can travel freely through the waterline in either direction. Left-drag or use the right stick to circle the boat and change depth. The scroll wheel, pinch gesture and D-pad zoom work in both modes.

For a close look at the stern, press Space to pause, hold K to move the focus aft, and zoom in. Right-drag to reposition the view. Pan follows the boat when the trial resumes. V toggles the waterline overlay while retaining the current lens, pan, angle and camera mode. Open Data separately for measurements. Double-click to recentre. The camera can pass into an imported mesh at close range.

The submerged view uses depth-dependent colour absorption, water-column scattering, moving caustic patterns and reflections from the underside of the surface. The sky can be seen through the refracted cone of light overhead. On a bank the underwater camera follows the bottom relief to keep the lens clear of the sand. The optics do not change the hull loads.

![Underwater view of the Aster hull, keel and sterndrives](examples/Underwater.png)

### Bow view

Select **Bow wave** in the live readout or **Bow view** in the camera menu. Drag to orbit and zoom to inspect the shoulder crest, breaking foam and spray. The camera follows the first wet section as the hull trims and moves. It uses a forward reference point while the bow is clear of the water. Use **Wake** to remove the contour overlay while keeping the camera on the bow. Select the reading again to return to the previous view.

### Offshore spray demo

Open the boat name menu and choose **Offshore spray demo**. Pick the MTI 340X with twin outboards or the Cigarette 42X with twin sterndrives. **Start overhead** shows the two fans leaving the chines. **Start low** shows the rising propeller plume above the wash. Both trials start under way at full throttle. Drag to orbit, use **H** to hide the instruments and press **Space** to pause. Direct launch links use `#spray` for the cat and `#vortex` for the Cigarette.

At planing speed the fans follow the outside of each wet sponson as contact moves aft. The 3D mist field now follows these fans even when the bow lifts clear. It fills the space between the dense sheet and the fine droplets that peel away from it. **Settings → Volumetric spray** controls the mist detail. Air resistance also applies in Off mode.

Each parcel moves relative to the surrounding air. The bow model combines linear drag with a term proportional to the square of that relative speed. Fine spray slows sooner than the denser water, so it trails the hull even in still air. The coefficients approximate groups of droplets. They have no effect on hull resistance or top speed. To compare headwind and crosswind, clear **Wind follows Gerstner 1** and change **Wind travel bearing** from 180° to 90° on a northbound run.

Blade exposure, drive orientation and thrust shape the rooster tail. Each fan pool supports up to 4096 parcels. Use **Waves → Bow spray** and **Stern spray & rooster tail** to adjust them separately.

### Stern view and drive spray

Select **Stern view** in the camera menu on any vessel. Drag to orbit around the transom and the wake. Use the wheel or D-pad to zoom. The camera tracks the hull heading and stays above the local water.

Hold **W** in the Waterjet demo to see the narrow stream follow the nozzle. Vary thrust to change its speed and volume. A lowering bucket splits that stream into forward fans. In the Unlimited and Vortex, a second emitter throws spray upward as each propeller blade leaves the water. A continuous core breaks into streaks and wind-blown mist. Submerged shafts leave a low wash. Use **Waves → Stern spray & rooster tail** to adjust visibility.

Each enabled sterndrive emits a low fan that responds to propeller immersion, trim and steering. A running waterjet throws an arcing stream with a thinner mist layer. The reverse bucket splits the intercepted fraction out to the sides. A working pump can still produce spray at the bucket position for zero net thrust. A dry intake, a disabled drive or zero power stops new emissions. Wind carries the lighter droplets farther off course. Falling water adds patches of foam to the wake.

The scene depth clips the spray against the hull. The renderer composites mist and full-resolution droplets over the atmosphere using the distance to the spray. This keeps nearby spray visible even against a fogged sky. X-ray and underwater views hide airborne spray.

### Spray sheets and particles

At fresh impacts, nine positions on each side of the wetted bow feed short-lived sheets. Adjacent rows form a surface only while they stay close and retain water contact at emission. Gaps open as the water tears apart. The first eight drive positions can also emit a connected fan. All drives retain their particle and mist effects where applicable. Individual drops and the connected surface move through the air under wind, drag and gravity. The mist field fills the spray plume between the visible drops. These visual layers do not add another force to the vessel.

### Volumetric vessel spray

The GPU draws 16 fine droplets per simulated bow or drive parcel. Each active spray sheet in the fan pass sheds six groups of four beads. Droplets within a group share an initial direction and separate at different rates. They reuse the simulation buffers and share their parent’s lifetime and water contact. Settling streaks release no new beads.

Close droplets have a shaded rim, a refracted sky gradient and a sun reflection. At a distance the renderer blends those features into a small highlight. With volumetric spray enabled, the surrounding mist attenuates sunlight on individual drops and sheets. The final image blends two possible layer orders to approximate droplets lying in front of and behind the mist. These are visual approximations.

The particle simulation supplies positions, velocity, age and optical weights to separate 3D fields for the bow, drives and near-camera wave crests. Each field follows the live spray in world space. A second trajectory for finer droplets responds more quickly to wind. The mist consumes no additional random numbers, so changing quality leaves the underlying trial reproducible. Heavy droplets and tearing ribbons stay visible within the volume.

The build uses Cloud Lab's 96³ cellular texture, three-scale erosion, scattering phase function and multiple-scattering terms. The renderer follows each camera ray through the occupied parts of all three fields, adds optical density where the plumes overlap and stops at the water, terrain or hull. Each sample attenuates the remaining light exponentially. Short secondary rays estimate self-shadowing toward the sun or moon. The result is composited in linear light before the exposure and tone curve.

| Volumetric spray | Grid per source | Vessel steps per view ray |
| --- | --- | --- |
| Performance | 40 × 18 × 40 | 28 |
| High | 56 × 26 × 56 | 53 |
| Ultra | 72 × 30 × 72 | 86 |

Rays that also pass through a crest field can take 12, 25 or 38 extra steps respectively. The quality setting also changes the screen resolution of the ray pass. The field stores up to 8 m⁻¹ of estimated extinction. Opacity, atomisation, optical weights and turbulence are visual estimates. The fine trajectory shares its parent parcel's lifetime and water contact. The main view fades from volumetric crest spray to particles over 20–36 m from the camera. Reflections use lower-cost particles. X-ray and underwater views skip the airborne volume.

### Wave tops

Under **Waves → Wave tops**, choose the colour of the light passing through the tops of waves. Increase **Colour threshold** to confine it to higher crests. **Crest brightness** scales that colour. **Match water** returns to the current water palette. These controls are independent of the white foam threshold. Wave presets include them.

### Crest foam trails

**Waves → Foam → Minimum crest height** is measured in metres above mean water. The default is **0.35 m**. Try **1.25 m** in Storm to leave more faces clear, or **0** for the previous unrestricted behaviour. This gate acts on fresh whitecaps, short-wave foam and the birth of Gerstner trails. Existing trails can drift into troughs as they decay. Changing the cutoff clears the old histories. Hull foam, prop wash, shoreline foam and the wave-top colour control remain independent. Wave presets and project files store the cutoff.

Watch a steep wave pass a fixed point in **Wind sea** or **Storm**. The water surface keeps a single height at each horizontal location. The separate curling sheets and their impact plumes have been removed. Whitecaps still form where water converges, and strong winds can strip spray from the wave tops.

**Waves → Crest foam trails** controls the film left behind after the crest moves on. Two spectral maps retain foam in the wind sea. A 128 m window around the boat tracks compression of the combined Gerstner surface, carries older foam downwind and fades at the edges.

- **Trail density** scales the remnants. Set it to zero to keep only fresh whitecaps.
- **Decay time** is the number of simulation seconds for the main film to fall to about 37% of its original density. The shorter spectral band drains twice as fast.
- **Compression threshold** controls where trails begin. A lower value creates them on gentler waves.
- **Wind drift** changes downwind transport. **Foam breakup** changes the gaps and streaks within each patch.
- **Wake lifetime** controls froth from the hull and drives separately.

### Wind-blown crest spray

A gust now carries fine mist for up to 2.55 seconds with a fading updraft. Heavier droplets fall back sooner. The chine and stern share the same dense spray core, with thinner fingers at the outer edges of the hull splash.

Wind strips fine water off steep, converging wave tops even with the engines stopped. The moving surface gives each plume its launch position and velocity. Fine droplets accelerate downwind faster than heavy ones, which fall back sooner. To blow the spray across the swell, clear **Wind follows Gerstner 1** in Waves and adjust **Wind travel bearing**. The bearing is the direction the spray travels toward.

![Wind carrying spray off the tops of steep waves in Stern view](examples/Spindrift.png)

All three spray controls work while paused. They change the visibility of airborne water. The hull loads, surface foam and sound are independent of these controls. X-ray and the submerged view hide airborne spray.

### Sound

The standalone file includes eleven loops from ten CC0 recordings. [Audio credits](src/engine-credits.txt) list the sources. The [listening guide](SOUND.md) covers the ten engine profiles, estimated RPM ranges and reference videos. KEEL combines recordings with synthesized firing, impeller, induction and turbine sounds. Twin engines have slightly different pitch and timing.

**1** selects the helm, with hull vibration, short reflections and wind protection that varies by boat. **2** selects the eye-level pass. Both flyby cameras model approach and recession. **3** selects the helicopter. Cabin noise, rotor slap and airflow follow the aircraft as it moves relative to the boat. Adjust them with **Helicopter** and **Wind**. **Chase camera** keeps the exhaust and stern spray in the foreground.

**Settings → Sound → Engine recordings** accepts one to three steady recordings for the active boat. Choose Idle, Cruise or Full power and enter the source RPM. Each clip must be 0.5–20 seconds and at most 4 MB, in an audio format the browser can decode. Enter increasing RPM values. The engine crossfades the loops as RPM changes. Saving a project embeds the processed clips locally. Remove all clips to restore the stock engine sound.

Pause, opening a dialog or switching to a hidden tab fades the output to silence. Save the project to keep the mix and spray levels. Earlier files start at 55% master, 80% engines, 75% water and weather, 65% wind, 75% helicopter and 100% stern spray. An older project saved with water muted also starts with wind and helicopter muted. Engine speed and acoustic levels are illustrative. The simulator has no measured engine map or calibrated sound-pressure data.

### Rendering

The **Settings → Rendering** controls are saved with the boat. Reset in this section restores the rendering defaults and leaves the water and wake grids alone.

| Setting | Behaviour |
| --- | --- |
| Anti-aliasing | Off, the previous edge filter, FXAA, SMAA, TAA or MSAA. The available MSAA levels (2×, 4× or 8×) depend on support for both the current colour and depth formats. A saved level that is unavailable on another device falls back to FXAA with a warning. |
| Water mipmaps | 1×, 2×, 4×, 8× or 16×. The renderer uses the highest supported level up to the saved preference. Lower hardware limits leave that preference intact. |
| Water reflections | Planar, Ray traced · Medium or Ray traced · High. Sharp reflections use one ray on Medium and three on High. Older projects without this setting use Planar. |
| Reflection roughness | Available with ray tracing. The default is 0%. Raise it to sample the reflected hull across a wider cone with five rays on Medium or thirteen on High. Higher sample counts cost GPU time. Small ripples, foreground geometry and planar scenery keep their own sharpness. |
| Sun shadows | Shadow maps, Ray traced · Medium or Ray traced · High. Medium tests one direction toward the sun. High tests three across the solar disc. |
| Shadows on water | Off skips the ocean’s shadow map and cloud mask lookups and skips contact and triangle shadow rays at water pixels. The atmospheric pass, overall cloud cover, hull reflections and water inside the wake still contribute to lighting. Older projects without this key retain the previous on setting. |
| AMD FidelityFX | Native or [FSR 1](https://github.com/GPUOpen-Effects/FidelityFX-FSR). Ultra Quality, Quality, Balanced and Performance divide the working width and height by 1.3, 1.5, 1.7 and 2.0 respectively. The EASU upsampling and RCAS sharpening passes work with the selected anti-aliasing. Sharpness starts at 60%. The readout shows the working and output sizes. The controls and instruments stay at display resolution. |

**Water mipmaps** controls anisotropy on the three spectral textures, foam history and foam detail. At shallow viewing angles a pixel may cover a long, narrow strip of water. At 2× and above the renderer passes both directions of that footprint to the GPU so it can sample more finely across the strip. 1× keeps the earlier filtering. The setting leaves the geometry, hull grid, external height data and measurable waterline unchanged.

**TAA** uses eight subpixel offsets. The renderer reprojects earlier samples using camera motion, the rigid hull pose and water velocity. It rejects inconsistent depths, limits history to nearby colours and reduces the contribution of older spray samples. Camera cuts, reset and resize discard history. The paused view uses a stable spatial filter so a paused inspection does not move. This WebGL build has no NVIDIA DLSS integration.

**Ray-traced water reflections** run in a WebGL 2 shader. The water surface uses the local water normal to aim rays at the rigid hull. The shader finds the closest eligible triangle in the boat’s own coordinate system, including off-screen surfaces. Moving the hull therefore changes the reflection without rebuilding the tree. The water’s index of refraction controls the reflected fraction. A submerged camera also sees the hull reflected in the underside of the surface, with colour loss along the water path.

Reflections share the triangle tree with sun shadows and work with both sun rays and shadows on water disabled. This is a single bounce. Hit shading uses the triangle normal, material, instance and averaged vertex colours, without texture maps. Transparent parts, animated drives and scenery retain the planar capture. Assemblies above 160,000 eligible triangles use the planar path for the whole vessel. Rays that exceed the traversal budget fall back to background lighting. Planar avoids the ray cost entirely.

**Ray-traced sun shadows** use a triangle acceleration structure for opaque rigid vessel geometry, including off-camera occluders. On WebGL 2, nearby scenery and moving parts use the visible depth buffer for short contact shadows, so off-screen scenery can be missed. Transparent parts do not cast triangle shadows. For assemblies over 160,000 eligible faces the renderer retains depth rays and shadow maps and shows a warning. The additional sun pass is disabled at night, underwater and in X-ray.

**Lighting → Clouds** offers three marine formations. **Trade cumulus** is the default, with broken banks of fair-weather cloud. **Cumulus towers** increases the depth of the convection layer. **Storm shelf** puts a low grey ceiling over the water without starting rain. The Weather controls let you bring in rain and lightning separately. **High cirrus** controls the streaks at about 8 km above all three formations. Set it to zero to leave only the lower clouds.

The marine sky uses the condensate and turbulent eddy volumes from [nim442’s cdmx-eagle](https://github.com/nim442/cdmx-eagle/tree/94d5096d864e3847968b1efdf0bc9f74d928d27a). KEEL traces sunlight through the cloud mass, estimates diffuse fill and fades distant banks into the air. The visible sky, reflections and underwater view use the same light and opacity data. The direct view adds finer edge turbulence. Older projects using the `eagle` identifier open with Trade cumulus. The old photographic sky is no longer bundled. [Licences and credits](vendor/cdmx-eagle/CREDITS.txt) are embedded in the simulator.

WebGL 2 caches two hemispheres in one texture. The renderer reprojects them for camera travel and wind and blends between updates over 0.42 s of simulation time. This approximates parallax at representative cloud heights. Performance, High and Ultra use widths of 1536, 3072 and 4096 pixels on hardware. Software rendering uses smaller maps. Higher detail increases GPU memory and the cost of refreshing the cloud volume.

### Motion blur and colour precision

KEEL derives motion from the previous camera and hull transforms, the current depth buffer and the vertical velocity of the Gerstner surface. A follow camera can keep a moving hull sharp while water streaks past. Flyby applies motion according to the pan. A depth check and a hull mask limit colour bleeding across the silhouette. At 100% the nominal exposure is 10 ms. Very fast motion is limited to 42 pixels or 3.8% of the frame height, whichever is smaller.

Motion blur samples only the current resolved 3D image. The instruments, editor and controls stay sharp. The effect turns off for pause, single stepping and X-ray. A new camera, flyby cut, water crossing, reset or window resize starts with a sharp frame. The method approximates motion in screen space, so newly revealed surfaces, transparent objects and moving drive parts can have less accurate blur.

### Atmosphere and visibility

The **Lighting** panel saves these settings with the project. Older projects start dry, with no lightning.

| Control | Range | What changes |
| --- | --- | --- |
| Aerosol haze | 0–300% | Scattering and absorption by suspended particles. Molecular scattering remains at 0%. |
| Sea fog density | 0–100% | Extinction in the marine fog layer. The control is cubic to allow fine changes at the clear end. |
| Fog scale height | 5–250 m | The mean fog density falls to about 37% of the sea-level value at this height. Wind carries denser patches across the sea. |
| God rays | 0–200% | Contrast of sunlight passing through openings between clouds. Clear sky and night disable the effect. |
| High cirrus | 0–200% | Strength of the ice-cloud layer above the three marine formations. |
| Rain rate | 0–100 mm/h | Wind-driven drops, small rings, short-wave roughness, low cloud, visibility and rain sound. |
| Lightning | 0–100% | Flash strength and frequency. At zero, the thunder also stops. |

The sky model integrates RGB Rayleigh and Mie scattering, ozone absorption and extinction on a spherical Earth. A small sky texture stores the separate scattering terms for the selected sun elevation and haze. The shader evaluates the angular scattering functions for each camera and reflected ray. Higher-order scattering uses a diffuse approximation. The model uses the atmospheric profiles in [Hillaire, 2020](https://doi.org/10.1111/cgf.14050) and the [spherical ray geometry described by Bruneton](https://ebruneton.github.io/precomputed_atmospheric_scattering/atmosphere/functions.glsl.html).

Above the water the renderer integrates a wind-advected 3D density field along each viewing ray up to the water or hull. It projects the visible clouds onto an assumed 550 m cloud base to estimate sunlight along the path and on the water. Integration runs at reduced resolution with depth-aware upsampling before tone mapping. X-ray bypasses this pass and the underwater camera uses separate water optics.

Lightning generates a branching channel and lights the sky, fog, vessel, rain and water. Thunder follows at the simulated strike distance divided by 343 m/s. **Settings → Water & weather** adjusts the rain and thunder mix. The rainfall rates, strike distances and optical effects are illustrative. No weather observation, certified visibility estimate or additional structural load is implied.

### Exposure and tone mapping

In **Lighting → Sun**, **ACES Filmic** uses the Three.js fitted ACES transform. **AgX filmic** offers softer contrast and rolls bright highlights toward white. **Neutral** uses Khronos PBR Neutral and **Off** disables highlight compression. Exposure runs from −3 to +3 EV. Each additional stop doubles the light entering the display transform. Reset returns to 0 EV. The renderer applies exposure and the selected curve once, after the motion blur and edge filter, before converting to sRGB. X-ray colours and the interface bypass these controls. Projects save these settings and the crest spray level.

**Lighting → Film** selects one of four optional creative film simulations. Start with **Off** to see just the selected tone curve. The profiles are artistic interpretations.

| Film stock | Look |
| --- | --- |
| Warm negative 200 | Soft shadows and warm highlights |
| Coastal slide 50 | Stronger contrast, saturated colours and fine grain |
| Cinema tungsten 500 | Cool shadows, amber highlights and heavier grain |
| Silver B&W 400 | Monochrome response and pronounced grain |

**Film strength** blends with the unmodified frame. Zero restores the tone-mapped image exactly. **Grain** follows the simulation clock at 24 frames per second, so it freezes on pause. **Vignette** controls corner light falloff. **Halation** scatters bright scene highlights into their surroundings using a quarter-resolution blur. Turning it down to zero skips those passes. Halation samples the resolved scene before foreground spray and mist. Film colour and grain apply to the composite. X-ray and the interface bypass all film processing.

The main scene, planar reflection, refraction and underwater colour buffers use linear light. The engine tests a colour and depth framebuffer at startup, starting with **RGBA32F**. This stores 32 floating-point bits for each of red, green, blue and alpha. When a GPU lacks full-float rendering or blending, the engine tries RGBA16F and then RGBA8. The active precision is shown under Options. Output precision is limited by the browser and display. The source textures and physics calculations keep their existing formats.

The implementation uses depth reprojection as described in [GPU Gems 3, chapter 27](https://developer.nvidia.com/gpugems/gpugems3/part-iv-image-effects/chapter-27-motion-blur-post-processing-effect), with separate vessel and wave motion. WebGL checks include [EXT_color_buffer_float](https://developer.mozilla.org/en-US/docs/Web/API/EXT_color_buffer_float) and [EXT_float_blend](https://developer.mozilla.org/en-US/docs/Web/API/EXT_float_blend).

### Flyby

Press **G** or tap **Flyby** to start a sequence. Underway, the first shot pans from a low fixed tripod. A tracking shot follows, then an elevated tripod on the opposite side and a low travelling pass. The tripod position stays fixed in world coordinates throughout its shot. The lens pans and zooms to follow the boat. A shot normally lasts 12–28 simulation seconds. A direct approach to the lens can trigger an earlier cut. At rest an establishing shot moves slowly until the boat gets underway. Press G again to return to the previous view.

**V**, **Xbox X** or **X-ray** toggles the inspection material in any camera. It preserves Flyby timing, pan and zoom. **Data → Wake map** and **Side view** explicitly switch the view.

![Aster 12 passing a flyby camera](examples/Flyby.png)

## Water, sky and instruments

The design draws on Jamie Marland’s [ocean overview](https://jamesmarland.co.uk/portfolio/stylised-ocean-shader/), [Gerstner wave loop](https://jamesmarland.co.uk/portfolio/stylised-ocean-shader/gerstner-waves/), [camera-dependent level of detail](https://jamesmarland.co.uk/portfolio/stylised-ocean-shader/realtime/) and [water details](https://jamesmarland.co.uk/portfolio/stylised-ocean-shader/water-details/). KEEL implements these ideas in WebGL 2 alongside its own spectral waves, pressure hull and local wave solver.

### Three Gerstner layers

**Wave FPS** offers 24, 25, 30, 48, 50, 60, 72, 75, 90, 100, 120, 144, 165, 180, 200 and 240. The setting controls the visible phase of all three Gerstner layers, the fine normals, spectral maps and crest foam. Each displayed frame samples the most recent scheduled phase, including fractions of a physics step. The renderer reuses unchanged maps and skips missed phases. For example, a 60 Hz display at normal simulation speed can show at most 60 of the 240 requested updates each second. Pausing holds the current phase.

Hull motion, buoyancy and the pressure grid still use the 60 Hz simulation. External height fields use their provider’s timing. Wave presets and project files store Wave FPS. Files without a saved rate use 30 FPS. Files that specify a rate retain it.

**Waves → Gerstner 1, 2 and 3** are independently enabled spectra. The arrangement takes inspiration from [HOT4D](https://plugins4d.com/Product/Hot4D/). KEEL evaluates Gerstner waves directly at the hull. HOT4D uses a Tessendorf ocean. The two preset formats are independent.

Each layer has 4, 8, 12, 16 or 24 directional components plus four optional long swell components. Resolution changes how many frequencies are sampled. The mesh triangle count and the FFT resolution of the fine water maps remain separate settings under Options. At full resolution all three layers together use up to 84 waves.

**Directional spread** changes bearings around the chosen travel direction. **Opposing waves** reverses a fraction of those components. **Wave travel bearing** points clockwise from north. **Spectrum wind** on layers 2 and 3 shapes only those spectra. The first layer’s wind drives air loads, spray and the fine surface even if that layer is off.

**Scale, depth & animation** exposes wavelength scale, short-wave filtering, water depth, time scale, offset, loop duration and random seed. The depth override caps the local depth used for dispersion. Zero follows the seabed. A loop quantizes the angular rates so phases repeat at a fixed depth. Match the loop lengths across layers to repeat the whole incident sea. Boat motion, the wake and foam history evolve separately.

**Save preset** writes a named snapshot to browser storage. Saving the same name replaces that snapshot. Select a name, then **Load preset** to apply it. **Export file** and **Import file** exchange `.keelwaves.json` files across browsers and machines. They contain all three layers, wind, normal detail, crest spray and foam. Loading keeps the current boat, camera, sky and seabed. Full project files also retain the layers. Older projects start with only the first layer enabled.

Each layer is normalized to its requested deep-water significant height. KEEL reports the square root of the sum of the three squared heights and the peak period and bearing of the strongest layer. This estimate assumes independent phases. Use different seeds when combining similar spectra. Horizontal orbit steepness is limited across all active layers to keep displacement invertible.

Bearings are clockwise from north and describe where waves and air travel. Wind speed affects higher harmonic weights and surface roughness. Clear **Wind follows Gerstner 1** to set a separate wind bearing. A northbound boat experiences a headwind at 180°. Zero ambient wind still leaves aerodynamic drag on a moving vessel. Switch off **Air resistance & wind loads** to disable those forces. Significant wave height and period can be selected independently of wind.

**Waves → Long swell** ranges from 0% to 200%. At 100%, about 30% of the deep-water variance goes into four longer waves with different bearings and phases. At 0% only the selected base components remain. The combined spectrum is normalised to the requested significant height. The long waves affect displacement, water velocity and hull forces. The surface remains flat when significant height is zero. External height grids supply their own local surface.

The fine wind-wave textures use two smooth changes of sampling coordinates to reduce visible repetition. These affect the surface detail and the small visual displacements away from the hull. The finite spectral textures and the separate 512 m seabed map still repeat.

**Waves → Choppiness** varies from 0% to 100%. Low values favour long swell. Higher values move more energy into short crossing waves and add fine surface ripples. The target significant height and peak period stay fixed. **Steepness** controls horizontal convergence under a crest. Set wave height to zero to remove the Gerstner displacement. Older projects open at 50% choppiness, preserving their original spectrum. An external provider controls its own wave field within its local grid.

**Waves → Crest sharpness** ranges from 0% to 200%. At 0% each component has its original cosine height. Higher settings add harmonics that travel with the parent wave. The resulting profile has a narrower crest and a broader trough. For phase θ and shape coefficient b the height multiplier is

```
sqrt(1 − b²) (cos θ − b) / (1 + b² − 2 b cos θ)
```

The local coefficient rises from zero to 0.555. At 100% its value is 0.394 + 0.078 times the choppiness setting. The horizontal orbit blends the original sine with its matching series of sine harmonics. That draws water toward the top of a crest, concentrating sampling where the profile turns sharply. The displacement derivative is limited so the worst aligned compression stays at or below 0.89. This keeps the inverse query single-valued.

Keel then couples coincident waves. If H is the sum of the component heights hᵢ, the added term is proportional to H² − Σhᵢ². Only pairs of different components contribute, so an isolated crest keeps its profile. A scale factor restores the target variance for independent phases in material coordinates. The interaction strength is bounded to avoid creating an extra peak in the trough. This is a real-time approximation. It does not resolve overturning breakers or reproduce the full hydrodynamic interactions of a measured spectrum.

The hull, spray, X-ray and close mesh share the same height and velocities. The shader derives the slope from the horizontal deformation. Spray also uses the curvature. Waves loaded through an external height grid keep their own surface. The two longer FFT detail bands use a separate, bounded sharpening function with a matching slope, which fades around the pressure hull. Between 48 and 160 m from the nearer of the vessel or lens, the display blends to the previous offshore wave profile. The camera has no effect on the measured incident sea. Older projects keep their sharpness setting. At nonzero sharpness the revised motion can change a recorded trial, so compare designs with the same version and settings.

The model draws on [Finch on Gerstner steepness](https://developer.nvidia.com/gpugems/gpugems/part-i-natural-effects/chapter-1-effective-water-simulation-physical-models), [Tessendorf on displacement and the Jacobian](https://jtessen.people.clemson.edu/reports/papers_files/waterslides2001.pdf), [Marland’s real-time wave study](https://jamesmarland.co.uk/portfolio/stylised-ocean-shader/gerstner-waves/) and [research on nonlinear crest statistics](https://doi.org/10.3389/fmars.2022.1002806). The profile, interaction weights and limits above are Keel implementation choices.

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

**Waves → Water & seabed** and **Surface detail** are below the wind settings. Projects save all of these controls. Older projects use Automatic, 2.2 m, 100% clarity and a refractive index of 1.339.

| Control | Effect |
| --- | --- |
| Water colour | Atlantic blue, Coastal jade, Tropical turquoise, Clear lagoon and Nordic slate change the light returned by the water, the tint of the crests and the visibility of submerged surfaces. |
| Seabed | Automatic shows banks in Tropical turquoise and Clear lagoon. Sandbanks and Deep water override the choice in every palette. |
| Tropical islands | Adds dry land and sloping shelves to the physical bed. Checking this box enables sandbanks when needed. |
| Offshore bank depth | 0.1–12 m below still water. Offsets the sand field. The beaches stay in place and may be shallower. Inactive in deep water. |
| Water clarity | 25–200%. Higher clarity lowers attenuation, revealing more of the bottom and the submerged hull. |
| Index of refraction (IOR) | 1.300–1.400. Changes reflection strength, refraction through wave faces and the underwater viewing cone. |
| Distant waves | From 0% to 200%. Amplifies the moving silhouette and wind waves at a distance. Zero shows the underlying sea alone. Flat water stays flat. Atmospheric haze is controlled separately in Lighting. |
| Normal map intensity | From 0% to 200%, with 100% as the default. Flat has fine moving ripples. Choose 0% for mirror-flat reflections on undisturbed water. This control also scales fine surface normals on other presets. Measured elevations, wake, rain and hull loads stay independent. |
| Animated wave detail | From 0% to 200%. Wind and swell excite small moving facets. Zoom in to see reflections move in real time. At zero wind and zero wave height this layer is still. |
| Surface normal map | Intensity, animation speed, ripple size, rotation relative to wind and strength of the crossing normal layer. These also work on Flat. Zero speed freezes the fine map. The larger wind bands and physical sea can still move. |
| Wind ripples | From 0% to 150%. Controls the separate spectral detail layers. Zero leaves the Gerstner waves and the independently adjustable animated detail. |
| Cross ripples | From 0% to 200%. Blends additional directions and drift rates into the spectral normals. At zero the original wind ripples remain. |
| Shore foam | From 0% to 200%. Controls the coverage of breaking water where a wave meets the sloping beach. |
| Seabed caustics | From 0% to 200%. Changes the sunlight focused on the sand. Requires a visible seabed, moving water and daylight. |
| Whitecaps | From 0% to 200%. Changes the amount of foam on compressed crests. The boat can still produce wake foam and spray with whitecaps disabled. |

The dense centre of the water mesh stays around the vessel so camera movement leaves the indentation intact. Outside it, the renderer moves extra samples toward low cameras and flyby viewpoints within the same triangle budget. When the mesh resolves the waves, the renderer reuses interpolated height, compression and slope. The wave loop skips components too small for the current sample without renumbering the rest. The surviving waves keep their phase.

The outer mesh uses progressively coarser rings reaching 8 km in each direction. On High, the spacing grows from 8 cm at the hull to about 21 m at 1 km. The rings share edges with the central patch and keep the selected triangle count. Thirteen directional waves with wavelengths of 43–941 m animate the offshore silhouette. Each phase follows the simulation clock and stays anchored to world coordinates. Shorter bands fade before the grid can no longer resolve them.

**Distant waves** exaggerates the apparent height of offshore waves so that peaks can remain visible from a low camera. This display layer starts more than 42 m from both the camera and hull, fades over the banks and blends into open water beyond the visible islands. It is absent from X-ray, external grid mode, hull forces, waterline measurements and exported water heights. Use the measured heights for design work.

At a distance, the shader evaluates up to 84 incident Gerstner phases again at the visible water point, subtracts the part already present in the mesh and restores the missing slope, compression and shading height. The correction fades in from 23 to 119 m and stays off with an external height grid. Twelve additional directional wind components with wavelengths from 7.6 to 109 m supply small visual variations in the wave groups. Filtering accounts for how much each phase changes over one pixel. Haze eventually blends the sea into the horizon. The shader does not change buoyancy, waterline measurements or mesh size.

The 8.3 m and 41 m spectral bands each supply four directions of surface detail. A gradual overlap shifts emphasis from one band to the other. The shader rotates each slope back into a common frame and normalises the combined energy. It then tilts the fine detail onto the large wave face. These extra samples affect reflection, refraction and highlight width.

An exterior distance field follows the clipped waterline, including the space between pontoons. Foam forms where the hull produces an active shoulder. In the trough, the renderer reduces foam and direct reflection to reveal the depression. Offshore whitecaps follow crest compression. Near shore, actual water depth and bottom slope control the width of the moving foam band.

The wind waves use filtered second harmonics to sharpen crests and broaden troughs. Large sets vary across the ocean. The lee of a steep wave shelters fine ripples. Grazing light passes through thin crests and troughs reflect less of the sky. Fresh foam builds on the advancing face, breaks into open patches and stretches downwind. The independent wake mask retains the propeller wash and turn history.

![Overhead view of sand ridges, deep channels and Aster’s wake](examples/Sandbanks-Overhead.png)

The renderer uses [Snell’s law and the two dielectric Fresnel equations](https://www.pbr-book.org/3ed-2018/Reflection_Models/Specular_Reflection_and_Transmission) on the local wave normal. At IOR 1.339 the interface reflects about 2.1% of unpolarised light at normal incidence. Reflection grows toward grazing angles. Below water the same calculation with the indices reversed gives total internal reflection outside the viewing cone. The default is a single representative value. Keel does not vary it with wavelength, temperature or salinity. See [Quan and Fry, 1995](https://doi.org/10.1364/AO.34.003477).

A repeating 512 m square height field combines 13 m of offshore relief with a separate elevation channel for the islands. Above water, each visible wave point launches a refracted ray toward the bed. The underwater camera tests the same relief against the actual scene depth. A submerged ray can intersect the side of a bank before reaching the hull. The renderer projects the waterline shadow in the refracted sun direction and animates the caustic patterns over stationary sand ripples and darker patches.

Caustics come from a precomputed texture of refracted rays. Two moving projections at different scales follow the seabed in world coordinates. Sun angle, depth, bottom slope, cloud cover and the hull shadow affect their visibility. Sand near the waterline darkens and gains a reflective film as the incoming wave phases change. This swash approximation does not erode the bed or add a new grounding force.

Light loses red, green and blue at different rates on the path from the surface to the sand and again on the return to the viewer. Keel uses illustrative RGB coefficients and approximates the caustics and light scattered in the water. For the distinction between bottom and water-column contributions see [Lee et al., 1998](https://www.faculty.umb.edu/zhongping.lee/Files/Lee_1998_sh1.pdf). The bathymetry is synthetic. X-ray hides the islands and seabed while retaining the depth-dependent physics.

The pixel shader combines up to 16 gravity–capillary components with wavelengths from 2.9 cm to 1.32 m. They evolve with simulation time in the surface coordinates of the water and rotate with wind direction. Screen-space filtering fades unresolved slopes and broadens highlights. The normal changes reflection and refraction above and below water. No vertices are added or moved by this layer. In the browser test the ocean stays at 165,888 triangles and all 16,384 exported wake samples are unchanged. See [GPU Gems, chapter 1](https://developer.nvidia.com/gpugems/gpugems/part-i-natural-effects/chapter-1-effective-water-simulation-physical-models) for the separation of geometric and fine-scale surface waves.

### Foam controls

Fine spray separates near the top of each plume. It drifts downwind and spreads as it descends for 26–31 simulation seconds. The heavier water still falls quickly and leaves foam on the moving surface. Wind, lighting and distance affect how long the mist remains visible.

**Waves → Foam → Foam motion blur** adjusts motion streaks on the crest film, wake, sheets of spray and individual droplets. It ranges from 0% to 200% of the shutter set by **Settings → Motion blur strength**. At 0% the camera can still blur the whole scene. Pause for a sharp frame. The foam setting travels with wave presets.

**Waves → Foam** provides two presets. Light starts new trials at 80% overall opacity, 75% wake and prop wash, 70% hull waterline foam and a five-second wake foam lifetime. Original restores the earlier 100% levels and nine seconds. Each preset restores whitecaps and shore foam to 100%. Older projects retain their saved whitecap and shore settings.

The overall slider fades surface foam and entrained bubbles. **Wake & prop wash** and **Hull waterline** adjust their respective densities from 0% to 200%. **Wake lifetime** selects 0.5–9 seconds for the trailing froth. These controls affect rendering only. Turning off foam leaves the wake displacement, spray and measured loads intact.

### Water and wake resolution

**Water resolution** sets reflection, refraction and rendering quality. **Auto** for triangles or spectra follows this preset. Manual selections override those two values independently. Near the boat the mesh is uniform. Farther away the rings use progressively wider spacing. Target widths below are for a hardware GPU. Software rendering uses smaller targets.

| Water resolution | Near spacing | Triangles | Spectral band when set to Auto | Reflection width | Refraction width |
| --- | ---: | ---: | ---: | ---: | ---: |
| Standard | 16 cm | 165,888 | 128 × 128 | 896 px | 640 px |
| High (default) | 8 cm | 401,408 | 256 × 256 | 1,344 px | 1,024 px |
| Ultra | 5 cm | 663,552 | 256 × 256 | 1,920 px | 1,536 px |

With Auto selected, High and Ultra resolve shorter wind waves. Both filter elongated pixel footprints along the viewing direction and recover fine contrast within the water surface. The filter excludes the sky, hull silhouettes and X-ray. The renderer raises the pixel budget from 3.3 to 5.2 or 8.4 megapixels on hardware. Screen size and device pixel ratio can limit the output.

| Control | Default on Aster 12 | Manual choices |
| --- | --- | --- |
| Water triangles | Auto, 401,408 | 165,888 · 401,408 · 663,552 · 1,000,000 · 1,500,000 · 2,000,000 |
| Spectral resolution | 128² per band | 128² · 256² · 512² · 1024² · 2048² · 4096² |
| Hull wave grid | 256² | 128² · 256² · 512² · 1024² · 2048² · 4096² |
| Grid spacing | Auto, 20 cm | 2 · 4 · 5 · 8 · 10 · 20 · 40 cm |

Expand **Settings → Water & wake → Internal wave resolutions** for twelve independent overrides. Auto shows the inherited size. Each Gerstner layer also has its own component count in **Waves**.

| Map | What you can tune |
| --- | --- |
| Swell, wind and ripple FFT | Set the 41 m, 8.3 m and 1.57 m tiles independently. Auto follows Spectral resolution. |
| Flat water normals and foam texture | Set the fine shading detail and bubble texture separately. |
| FFT and Gerstner foam history | Set how much detail remains in each type of crest trail. |
| Hull cutout, wake foam and settled spray | Set the waterline mask, wake tile and number of rows for the wider spray footprint. Spray and wake share a width. |
| Reflection and refraction | Choose each view width in pixels. Reflection adds 10% for off-screen coverage. |

Save the project to retain map sizes. **Reset defaults** in Water & wake clears the overrides and resets the physical grid. Increasing a tile from 512² to 1024² quadruples its texel count.

**Hull wave grid** and **Grid spacing** control the simulated indentation, water velocity and hull forces. The panel reports actual spacing and coverage. On Aster 12, 2 cm cells cover 40.96 × 40.96 m at 2048² or 81.92 × 81.92 m at 4096². A smaller grid automatically widens the cells if the patch would clip the hull. The requested value stays selected and the panel shows a warning.

Changing the mesh or spectrum alone preserves the physical wake. Changing the hull grid resamples it. Coarsening can remove short waves. For measurements of trim, speed, impact loads or turning, start a fresh run on the chosen grid. Project files retain these settings, including the original 128² grid in projects without a grid setting. **Reset defaults** restores High, Auto, 128², 256² and Auto.

![Aster 12 with the maximum water and hull grid settings in the Options panel](examples/Water-settings.png)

**GPU wave maps.** Hardware WebGL 2 with floating-point render targets runs wave evolution, inverse transforms, slope generation and crest foam history on the GPU. The CPU seeds the frequency bins once per resolution. The generated maps stay on the GPU. Flat skips the transforms and animates a fine slope texture in the water shader. Software WebGL and unsupported devices use CPU wave maps, with a background worker from 1024².

**Performance.** A 4096² grid contains 16,777,216 samples. The largest settings together can require several gigabytes of memory. The physical hull grid stays on the CPU and uses a worker from 1024². The amber indicator marks a pending hull calculation. Physics waits for each 1/60 s step and can run far below real time. At 1024² or above the two-second demo lead-in uses 256² before resampling the wake to the selected grid. Reset the trial to start from rest on the selected grid.

**Reflection edges.** The mirror camera renders 110% of the viewport width and height at the original pixel density. The extra 5% along each edge gives ripples room to bend reflections before the image fades out. This also applies below water. The regular camera, refraction view and hull ray tracing keep their original coverage.

The rendering uses an original browser implementation of the spectral approach used in [aaOcean](https://github.com/oyaGG/aaOcean). No aaOcean executable or source code is bundled. Three independent inverse fast Fourier transforms evolve wind-aligned waves over patches 41 m, 8.3 m and 1.57 m wide. Each band has a seeded directional spectrum and gravity–capillary dispersion. Fine waves change the normals used for reflection and lighting. The two longer bands also displace the visible surface away from the hull. A compression estimate combined with the Gerstner horizontal Jacobian drives whitecaps. Residual foam decays in simulation time. This is a visual approximation of breaking crests.

**Internal reflection.** A refracted ray can meet the other side of a steep crest. The shader estimates that face as a second plane, tests the crossing and uses the configured index of refraction to split the light between transmission and reflection. Light travelling through the water loses energy according to the colour-dependent extinction and the estimated path length. A diffuse term accounts for light trapped under the surface. Above the water, a sky ray blocked by a neighbouring face gets a second reflection plus light from that face. This replaces the earlier darkening applied across distant troughs. Both paths use local estimates of the second surface. See [Mobley on rough sea surfaces, chapter 13](https://ioccg.org/wp-content/uploads/2022/01/mobley-oceanicopticsbook.pdf#page=535) and [Walter et al. on masking and refraction](https://www.cs.cornell.edu/~srm/publications/EGSR07-btdf.html).

The renderer combines sky reflections with a local mirror of the boat, sun or moon glitter, light scattered through crests and a depth-based estimate of how the submerged hull looks through the water. Reflections and refraction are approximations, especially on steep waves. Foam follows the turn history. Its spread and spacing depend on beam, speed and length. The propeller wash is an illustration of disturbed water and cannot predict individual propulsor performance.

**Design measurements** use the incoming Gerstner waves or active external grid plus the hull-generated surface. The extra spectral displacement fades out around the hull. X-ray retains hull-generated displacement and hides the fine spectral detail, foam, spray and reflections. Clarity, IOR and spray controls leave the simulation unchanged. With Automatic selected, choosing a tropical palette also enables the physical seabed. Select Deep water explicitly for colour comparisons under identical dynamics. Changing **Crest sharpness**, **Choppiness**, significant height, period, steepness or wind in the sea-state controls can change the trial.

**Bow spray** uses three visible components, fast droplets, breaking sheets and fine mist. Entry speed and local deadrise set the initial ejection estimate. The impulse, peak load and impact power control each burst. Spray starts where the forward part of the simulated hull intersects the moving water. The flow into each hull panel and the vertical entry speed control the bursts. A wave can throw spray even at zero throttle. Wind and gravity carry the mist and droplets. The spray pauses with the trial, clears on reset and disappears in X-ray. It is a visual effect and applies no additional force to the hull.

### Lighting and the hull

**Lighting → Materials** adjusts matching PBR finishes throughout the built-in fleet and its drives. Choose paint, carbon, teak, varnished mahogany, upholstery, chrome, brushed metal, rubber or glazing. Roughness offset retains differences between parts. Metalness changes the balance between diffuse colour and tinted reflections. Surface detail controls the strength of the procedural texture and relief. Coated finishes also have clearcoat amount and roughness. Upholstery has a separate sheen control. **Reset this finish** restores just the selected family. Imported materials keep their own properties.

**Lighting → Hull** has three sliders, each ranging from 0 to 200% and starting at 100%. The project file stores these settings and the per-finish edits.

- **Ambient occlusion** reduces indirect light in recesses, under rails and between nearby surfaces. The simulator samples the displayed vessel in a local 3D grid using seven expanding cones. The grid moves with the vessel and works even when an occluder is off screen.
- **Contact detail** scales the fine component of ambient occlusion on the ten built-in boats. The offline bake traces 64 directions at eligible vertices, with a 19 cm falloff. At zero, the broad volume shading remains. Setting **Ambient occlusion** to zero removes both layers. These controls affect indirect lighting. Instrument displays, navigation light emission and direct sunlight keep their separate lighting.
- **Global illumination** estimates one diffuse bounce from the colours of surrounding surfaces, plus light returned from the sea. The water tint, sunlight direction, hull attitude and time of day affect the result. Glossy surfaces also sample the ocean spectrum for reflections.

The lighting volume uses static opaque geometry. It captures material and vertex colours, excludes clear glass and moving drive units, and omits texture image detail. The effect applies to opaque lit materials including standard PBR, Lambert and Phong meshes. Very thin fittings and large imported assemblies can lose detail when voxelised. The Aster volume has 64 × 56 × 192 cells. The calculation is a real-time approximation with limited spatial resolution and a single bounce. X-ray bypasses the display hull.

Lighting includes manual time, sunset, night and a continuous day cycle. Change **Cloud detail** between Performance, High and Ultra. **Cloud coverage** runs from clear at 0% through the default at 100% to denser banks at 150%. These are relative appearance settings.

The other formations use Cloud Lab, which integrates direct light, multiple scattering, diffuse fill and opacity. The original cumulus formation uses three views stored in a 3072 × 672 texture. Overcast formations use a hemisphere. Sky, reflections and the view through the surface share the same changing light and wind. Other formations and seeds are rendered locally. Hardware graphics periodically refresh moving volumes. Software graphics trace each selected formation once and continue to animate it in the sky shader.

**Data** includes a one-second bow slam peak, step impulse, impact power, leeway, sideways speed, added grip, air forces, moments and projected areas. It also displays instantaneous waterline extents, deepest sampled immersion, wetted area, pressure-derived displacement, forces, and a 30-second pitch and roll plot. **X-ray** isolates the pressure mesh, the mint waterline and amber CG marker. Two lines in a side view can be the port and starboard intersections at different heights.

- **Export trial CSV** holds up to 36,000 samples at 10 Hz with extra samples for grounding and release between regular intervals. The bow_slam_N, bow_peak_N, bow_impulse_Ns and bow_power_W columns record the current step, one-second peak, step impulse and power. The 10 Hz samples may miss a short hit. Use bow_peak_N to track peaks. The choppiness_pct column records the slider value at each sample. The hull_interaction column is 1 when enabled and 0 when disabled. The bow_wave_m column records the local bow gauge in metres. The wake_crest_m and wake_trough_m columns record the largest rise and drop across the grid. Pitch is positive bow-up and roll positive starboard-down. Drag, friction and slamming columns sum panel magnitudes. Thrust is the algebraic sum of device thrusts, excluding plate loads. None of those columns is the net longitudinal hull force.
- **Wake grid CSV** exports the complete active field, from 16,384 points at 128² to 16,777,216 at 4096². A 4096² snapshot can occupy about 1.6 GB. Above 1024² the browser streams the CSV to disk when supported or offers separate downloads of up to 1,048,576 points each. It records simulation time, east and north coordinates, incident height, signed hull change, combined surface height and three hull-induced water velocity components. Positions and heights are in metres, velocities in m/s. Positive vertical velocity points up. Heights are relative to mean water level. The incident column excludes the hull contribution and the appearance-only detail.
- **Waterline CSV** exports both endpoints of each clipped segment in local and world coordinates at the current simulation time. Pair A and B by segment index. The segments are independent and can form multiple contours. Pause or single-step for repeatable snapshots.

## Physics and checks

The pressure shell is integrated as a rigid body with six degrees of freedom. Each step samples the displaced water surface at unique hull vertices using an inverse horizontal Gerstner mapping. The shell is clipped against the signed depths. Each original face generates zero, one or two immersed triangles. Linear pressure is integrated over each patch and applied at its depth-weighted centre of pressure. ITTC-1957 tangential friction, empirical pressure and suction, and an entry impulse based on changing normal flux act on the submerged panels. The nominal step is 1/60 s, with extra internal substeps for light hulls. A dissipative impulse limiter reduces numerical overshoot.

The surface-intersection and force models follow Jacques Kerner’s [first article](https://www.gamedeveloper.com/programming/water-interaction-model-for-boats-in-video-games) and [second article](https://www.gamedeveloper.com/programming/water-interaction-model-for-boats-in-video-games-part-2). Coefficients and stabilization are implementation choices. [Cloud Lab](https://github.com/lovisdotio/cloud-lab) by Lovis Odin is integrated from commit f248776f42401642afb877dee238faee870b957b. The build embeds its shaders and noise volume, adapts the volume projection to each formation and passes linear lighting coefficients and opacity to the scene.

### Shallow water and grounding

**Depth** measures the instantaneous water column at the horizontal position of the CG. **Clearance** is the smallest vertical gap over the sampled pressure shell and enabled drive tips, including the sterndrive skeg and propeller rim, trim plates, jet nozzles, buckets and electric thruster housings. Trim and steering move the contact points. The two readouts can differ substantially on a slope. **Data** and trial CSV include depth, clearance, contact state, normal load, additional resistance and downward squat force. The force columns are in newtons. Depth and clearance are blank in deep water.

- **Wave propagation.** Up to 84 incident components conserve approximate energy flux as group speed changes. The model solves ω² = g k tanh(kh) at a smoothed representative depth near the hull. The significant height is limited to 0.60 times depth. Local wetting, breaking limits and hull wake damping use the underlying bed. The surface and the solver sample the same map. An external height grid supplies its own incident waves.
- **Shallow resistance.** The depth Froude number is the horizontal water-relative speed divided by √(g h). A regularised Tuck-number curve estimates squat. The downward load is limited to the hydrostatic equivalent of 30% of design draft, applied at the submerged horizontal projection centroid. Additional resistance peaks near critical speed. Both estimates fade in deep water. The force coefficients, high-speed reduction and caps are empirical choices.
- **Ground contact.** The solver samples hull vertices and subdivides large panels to detect local ridges. Up to 28 separated contacts apply unilateral linear and angular impulses at the bed normal, with zero restitution and a friction disk. The assumed friction coefficients range from 0.56 at rest to 0.37 in sliding. The reported normal load sums the impulses over the 1/60 s step. A blocked intake loses thrust. A hull can rotate, slide, settle and refloat.
- **Scope.** These approximations support comparative trials. The bottom is rigid. Soil penetration, equipment damage, sediment transport, full refraction and diffraction around the islands, and coupled breaking-wave flow are outside the model. The shoreline repeats and is unrelated to real navigation charts. Contact peaks depend on the time step and pressure-shell resolution. Validate squat, trim, resistance and grounding loads with measured data before using them for engineering decisions.

Background on the assumptions is available in [Gourlay on varying depth](https://www.perthhydro.com/pdf/Gourlay2003VaryingDepth.pdf), [maximum sinkage](https://www.perthhydro.com/pdf/Gourlay2001MaxSinkage.pdf), the [ECMWF wave model](https://www.ecmwf.int/sites/default/files/elibrary/2017/17739-part-vii-ecmwf-wave-model.pdf) and the [Illinois Beach design report, section 4.2.4.2](https://cdb.illinois.gov/content/dam/soi/en/web/cdb/procurement/illinois-state-beach/bd00-rpt-2021-0429-ibsp-basis-of-design.pdf). The specific simulator coefficients have not been calibrated for Aster or imported vessels.

### How the boat generates waves

The simulator uses a local linear wave model with empirical hull forcing. Each wetted triangle deposits normal volume flux and a speed-dependent pressure head. The flux includes rotation about the CG and motion relative to the water. A submerged panel contributes less as its depth increases. The source is spread over long facets and filtered over adjacent grid cells. For each nonzero Fourier mode with wavenumber magnitude k, the solver evolves surface height η and surface velocity potential φ according to

```text
D = k tanh(k h) for a finite depth h, or k in deep water
dη/dt = D φ + q
dφ/dt = −g η − p/ρ
ω² = g D
```

Here q is the distributed volume flux per unit surface area and p is the running pressure estimate. At each 1/60 s step, the solver advances the previous panel sources and the wave modes, then samples the resulting field for drive loads and the next hull calculation. The surface gradient of φ gives horizontal velocity. The vertical velocity excludes the direct contribution of q. The normal view and X-ray use the same height array as the force calculation. The pressure mesh interpolates the waterline between vertices, so coarse meshes can miss local peaks.

Bow run-up adds an empirical contribution to q from the advancing waterline edges. Each edge contributes according to its transverse span, the incident speed, the velocity head normal to the waterline and a draft-based limit. The solver moves water ahead of the contact and out toward both shoulders. Each deposit has an equal withdrawal slightly aft before numerical limits are applied. The resulting waves propagate on the same grid and feed back into hull loads. Foam follows the raised shoulders and spray comes from the wet edges. Neither effect adds another force.

For a grid of N × N cells, automatic spacing is max(length / 30, beam / 11, 0.015 m) × 128 / N, with a minimum of 2 cm for N above 256. Manual spacing is at least 2.4 × max(length, beam) / N so the boat fits within the absorbing boundary. Aster 12 uses 0.20 m cells at N = 256 and 0.40 m cells at N = 128. Both grids cover a 51.2 m square. The patch follows the boat in whole-cell increments. Waves remain in world coordinates during turns and can affect the vessel again while in range. Damping and an absorbing edge remove energy. The model discards waves outside the patch. It limits source impulses, height and water velocity for stability. Pressure coefficients, damping and limits are estimates. With sandbanks enabled the solver uses one depth for the spectral patch, damps the wake toward shore, limits wave elevation to 35% of local depth and excludes dry cells and disconnected pools. It omits overturning waves, resolved propeller flows and long-range wake wash.

### Controlled Aster 12 trial

The repeatable test in `tests/interaction.test.js` starts a level Aster 12 in still water with the twin sterndrives 0.61 m to either side. It applies full forward command for 600 steps with no steering or trim input. The table shows simulated values at 10.0 s. The keyboard has a short input ramp, so hand-driven trials can differ.

| Hull interaction | Speed (kn) | Bow-up pitch | Bow wave (m) | Generated crest (m) | Generated trough (m) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Off | 24.038 | 1.532° | 0.000 | 0.000 | 0.000 |
| On (256 × 256) | 21.180 | 3.688° | +0.423 | +0.426 | −0.426 |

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

To compare two standalone builds, set `CHROME` to a local Chromium executable and run `node tests/performance.mjs baseline.html Keel.html`. The benchmark replays identical inputs in the helicopter spray, wind sea and island scenes. It warms up each build for 60 frames, alternates run order, waits for the GPU at each batch boundary and compares the full WebGL frame byte for byte with the HUD hidden. Use `WIDTH`, `HEIGHT`, `HZ`, `ROUNDS` and `FRAMES` to change the viewport, simulated display clock and sample sizes. Timings exclude the image comparison. Real playback also depends on display sync and the frame cap.

Build the cockpit demo with `npm run build -- --pilot` (Keel-29-Pilot.html). Build the hydroplane start with `npm run build -- --hydroplane`. Use `#islands` or the named **Keel-29-Islands.html** build (`npm run build -- --sandbanks`) to open in the lagoon. Build **Keel-29-Wind-Sea.html** with `npm run build -- --windsea` or append `#windsea` to the standard file for the wind sea trial. Use `#atlantic` for the open-water start. The `#classic` URL fragment adds the earlier edge filter, shadow maps, 1× filtering, 0% crest sharpness, 0% long swell, original foam and the direct-force drives for reference trials.

Run `KEEL_LARGE_GRID=1 npm test` to include the full 4096² numerical checks. After building, `KEEL_TEST_4096=1 node tests/resolution-large.mjs` also exercises both 4096² grids together at the maximum mesh setting in Chromium. Set CHROME as described below.

The optional browser tests use a locally installed Chromium executable and a simulated gamepad. Set CHROME to the executable path before running these commands.

```sh
npm run browser
node tests/wave-layers.mjs
node tests/sea-controls.mjs
node tests/sea-appearance.mjs
node tests/pilot.mjs
node tests/dry-interior.mjs
node tests/hydroplane.mjs
node tests/fleet.mjs
node tests/power-drives.mjs
node tests/foam.mjs
node tests/spray-sky.mjs
node tests/engine-samples.mjs
node tests/graphics.mjs
node tests/island-demo.mjs
node tests/coastal.mjs
node tests/resolution.mjs
node tests/resolution-large.mjs
node tests/jet-roll.mjs
node tests/optics.mjs
node tests/sandbanks.mjs
node tests/grounding.mjs
node tests/volumetric-spray.mjs
node tests/annotations.mjs
node tests/crest-reflections.mjs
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
node tests/offshore.mjs
node tests/water-filter.mjs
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

The optional [native adapter guide](native/README.md) covers the separate C++17 Gerstner grid example. The local adapter switch appears under Waves when the server has an active provider. Third-party notices and Open CASCADE licensing details are in NOTICES.txt. The source project can be rebuilt with a replacement occt-import-js package.

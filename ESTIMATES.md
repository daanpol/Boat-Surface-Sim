# KEEL · Methods behind the estimates

## Steering and heel

The simulator applies each drive force at its hardware location relative to the centre of gravity. Deflecting the stern to port below the CG rolls the starboard rail down as the bow turns right. The opposite command reverses both moments. The fixed-shaft rudder samples incoming flow in five blade bands. The propeller wash acts at the area-weighted centre of the immersed bands, so the lever changes with stern immersion.

The earlier lateral model treated chine resistance as a horizontal force below the CG. That reaction could overwhelm the steering moment and tip the hull out of the turn. Keel 26 also accounts for the shift of bottom pressure between the outside and inside of a turn. The added force couple changes roll without adding net vertical lift.

* Each wet panel uses a lever `a` estimated from its transverse station times the ratio of vertical to lateral normal components. The model limits the lever to one quarter of overall beam. Vertical walls and inward-facing slopes contribute no additional lever.
* With lateral flow `v` and roll rate `r` about the local aft axis, the chine force `F` opposes `v − a r`. The accompanying roll moment is `−a F`. Their combined power in the local water frame is `F (v − a r) ≤ 0`. The ordinary lever from the CG to the wet patch is included in `v` and the panel torque. The separate roll damping coefficient falls from 1.1 to 0.55 because the coupled force also resists roll rate.
* The added response grows with forward water speed. The empirical grip factors are 0.3 for Aster, 1 for the planing monohulls and Unlimited, and 2.6 for the F1 and offshore tunnel cat. The Unlimited also has a port fin. Its 22° cant brings the reaction closer to the roll axis. Geometry, grounding and water pressure use the same blade profile. Imported hulls keep their general panel model.

The simulator never prescribes a bank angle from steering input. Speed, CG, load, immersion and waves determine how the boat responds. The coefficients and fin geometry are simulation estimates, without measured turning trials for these specific boats.

## Planing monohulls

The Sport 19, Aquarama, Vortex 38, Apache 41 and water scooter use the length Froude number `Fn = U / √(g Lwl)`. U is forward speed relative to incident water at the centre of gravity. The simulator measures Lwl once from the level hull at its loaded displacement. Changing the load rebuilds this reference. Using a fixed length during the run avoids feeding a shorter wetted patch straight back into the speed calculation.

[Tavakoli et al., A review on the hydrodynamics of planing hulls (2024)](https://doi.org/10.1016/j.oceaneng.2024.117046) discuss several criteria for planing, including length Froude numbers around 0.89–1.0. Keel blends the panel coefficients smoothly over Fn 0.4–1.0. The gauge requires Fn ≥ 1, water contact and at least 50% dynamic support relative to the sum of planing lift and positive buoyancy. Only the displayed support fraction uses a 0.35 s filter.

* Each wet triangle keeps its hydrostatic load. A running pressure profile replaces part of the closing normal pressure on bottom faces. It rises from the transom towards the wet entry and falls away as panels leave the water. Separating faces shed some suction. The pressure force acts at each patch, allowing trim and lift to follow the changing contact geometry.
* The added hump resistance is 0.0105 times local dynamic pressure times horizontal wet area, multiplied by a smooth weight that fades to zero by Fn 1.4. The trial CSV reports this contribution separately from ordinary pressure drag. The field labelled planing lift is the vertical component of the running pressure already included in the panel forces.
* The forward run-up source starts ahead of the wet entry and transfers water outboard as the hull climbs onto plane. Each source and return pair has zero net flux. Foam, spray and the bow camera can follow the entry aft of midships. At high speed the pressure panels sample as little as 8% of the hull-generated field, while the rendered wake and the incoming waves retain their full amplitudes. This approximation also reduces the response when crossing a previous wake from the same boat.
* Chine side force tapers toward the stern. Additional roll damping scales with forward speed and the transverse second moment of the wetted bottom. It resists roll rate, disappears out of water and leaves steady heel unconstrained. All these forces share the existing dissipative impulse limit.

The coefficients are empirical game-model estimates. The named boats use approximate hull shapes. No measured sea trials were available to validate their planing thresholds or capsize behaviour.

## Unlimited free flight

The Unlimited carries a lifting hull, fixed tail and movable front canard. The original wind silhouettes supply the baseline horizontal resistance. The tunnel model supplies the extra pressure trapped close to the water. Disabling ground effect vents that pressure and removes the canard's low-height correction. Disabling wind loads removes all four aerodynamic contributions.

The lifting hull has six strips spanning the bridge and four spanning the longer outer sponsons. The forward opening is excluded. The tail has six tapered strips and shares the visible wing's dimensions, position and trailing-edge rise. At each strip KEEL estimates a pressure centre from the direction of local flow, then evaluates the air velocity there as wind minus the sum of CG velocity and angular velocity crossed with the lever arm. A strip fades out as its pressure centre enters the water.

The section pressure is ½ρV² with air density 1.225 kg/m³. The speed V includes normal and chordwise flow. At small incidence the effective slope is 0.86 per radian for the low-aspect-ratio hull and 4.05 for the tail. The hull has an estimated 0.026 camber contribution in forward flow. Its slope grows with incidence, and the pressure centre shifts from 41.5% toward 25% of the chord. Lift acts perpendicular to the local flow. An induced drag term proportional to lift coefficient squared acts along the flow.

From 19° on the deck and 14° on the tail, the model blends toward separated pressure, reaching full separation at 42°. The limiting normal coefficient is 1.22 times the signed normal speed fraction. Pressure moves to mid-chord by 65°. Reverse flow swaps the leading and trailing edges. Each resultant contributes its own force and moment about the editable CG. There is no prescribed rotation, launch impulse or speed trigger.

The separated-flow approximation draws on the inclined-plate force and moment curves in [Holmes, English and Letchford, figures 2–3](https://www.jdhconsult.com/index_htm_files/BBAA5%20Aerodynamic%20forces%20and%20moments%20on%20cubes%20and%20flat%20plates%2C%20with%20applications%20to%20windborne%20debris.pdf). Hull coefficients, pressure-centre travel and transition angles are simulation estimates. No full-scale pressure measurements or wind-tunnel validation are available for this design. The solver omits structural damage, flooding, detailed aerodynamic interference and unsteady separation.

The repeatable comparison uses identical water, speed, power and headwind. At +15° the bow rises, the forward pads unload and the hull rotates through inversion. The final part of the rotation includes water re-entry. At 0° the hull stays on the water. The trial CSV reports signed vertical forces, moments around the local starboard axis, and angular rate around that axis. Integrating pitch rate measures rotation about the moving axis, which differs from the Euler pitch readout during inversion.

## Pilot loads and helm motion

The pilot is a one-way observer of the hull. The rigid-body solver supplies world linear and angular velocities immediately before and after each 1/60 s step, including bottom contact. KEEL differences these velocities and resolves the results in the mid-step boat axes. It never differentiates camera positions. Datum axes are starboard X, up Y and aft Z. The pilot mount is 208 mm below and 85 mm aft of the nominal eye. Its position relative to the vessel CG determines the rotation-induced loads.

For a point fixed at **r** relative to the CG, the accelerometer reading in m/s² is

    f(r) = a_CG − gravity + α × r + ω × (ω × r)

Forward g equals −f_z / 9.80665. Right and up g equal f_x and f_y divided by the same constant. A stationary level pilot reads +1 g up. An ideal nonrotating free-fall mount reads zero. The head can still carry a transient spring load in free fall.

### Moving head and equivalent support

The effective head mass is 5 kg with a nominal centre 180 mm above the mount. The head translates in three damped modes. Reference frequencies are 2.45 Hz laterally, 3.85 Hz vertically and 2.70 Hz fore and aft. Damping ratio is 0.77. A one-g preload supports an upright head. The spring rate grows near the travel limits of 78, 55 and 72 mm respectively. The stiffness control scales spring rates, with damping scaled to preserve the nominal damping ratio.

Each main step contains four head integration steps. KEEL evaluates f at the moving head centre, adds the Coriolis term 2ω × u for local head velocity u, and integrates relative motion with the spring and damper reactions. The hard stops include transmitted impulse in the step-averaged support. The resultant head g is the magnitude of the averaged support acceleration divided by standard gravity. The 1 s peak is the maximum of the most recent 60 samples.

The equivalent support force is the effective mass times that averaged acceleration. The lever from mount to displaced centre crossed with the support force gives the estimated pitch (+X) and roll (+Z) moments in N·m. The vertical support at rest is about 49 N. The exported head offsets are centre displacements along hull X, Y and Z in metres. They exclude camera gain, free look and horizon correction.

### What the camera shows

The view combines bounded eye travel, inertial lean, a small pitch response to vertical motion, independent horizon correction and a short look into the direction of travel. Gaze smoothing runs in simulation time. The camera caps lateral travel at 43 mm on the F1 and Unlimited to keep the centre sightline clear of the canopy frame. The visual limits do not clip the acceleration records. Manual look is applied last.

The public [iRacing 2019 Season 3 camera notes](https://s100.iracing.com/wp-content/uploads/2019/06/2019-Season-3-Build.pdf#page=8) informed the independent horizon, neck and velocity controls. KEEL uses its own equations and tuning. The [review of head mass and inertia data](https://doi.org/10.1016/j.jbiomech.2009.03.029) and [full-scale high-speed craft measurements](https://eprints.soton.ac.uk/420557/1/YJFLS_2017_664_R1.pdf) give background on head properties and impact measurement.

All mass, geometry, travel, spring and gaze parameters are modelling choices. This reduced model omits detailed seat isolation, torso articulation, head rotary inertia, restraints and active muscle response. Loads are estimates from the simulated boat. A 60 Hz sample averages a short impulse and can miss sub-step peaks. Use these channels to compare simulator runs with consistent time steps and settings. They have no clinical or certification validation.

## Hydroplane and tunnel aerodynamics

The design references are [H1 Unlimited’s overview](https://h1unlimited.com/hydro-101/), [H1 terminology](https://h1unlimited.com/glossary/), the Hydroplane and Raceboat Museum articles on [skid fin loads](https://thunderboats.ning.com/profiles/blogs/skid-fins-the-loads-they-carry) and [Unlimited aerodynamics](https://thunderboats.ning.com/profiles/blogs/the-aerodynamics-of-unlimited), and [SAE 901869](https://doi.org/10.4271/901869). The shapes, effective areas, venting factors and coefficients below are model choices. There is no full-scale calibration for a particular boat.

### Air trapped under the tunnel

The Unlimited, F1 racer and offshore cat use four longitudinal strips, each divided at the hull stations. Every cell samples the moving water under its roof and at its outer seal. Inlet area, exit area, side leakage and channel contraction set an estimated pressure coefficient. Air density is 1.225 kg/m³. The local longitudinal speed u comes from wind minus the velocity at the cell, including angular motion. Only forward inflow contributes.

The model multiplies ½ρu² by cell area, the pressure coefficient, a longitudinal pressure profile, flow alignment and a clearance factor. The pressure falls away when a panel floods, the entrance closes or the boat rises enough to vent the tunnel. Forces act at the cell centres, so the lever arms follow the current CG. The integrated load feeds the same rigid body as the water and drive forces. A cross-wave can produce unequal pressure and a rolling moment. This quasi-steady approximation omits time-dependent compression, separated vortices, detailed spray blockage and structural deflection. The wake solver provides water height and velocity. Air pressure under the tunnel does not drive a second free-surface solve.

These are isolated **tunnel** loads from the Unlimited held level in still air at 32 m/s, neutral flap and zero angular rate over flat water. Clearance is an area-weighted mean over the roof. The first row places the pad datum at the water surface. The other rows raise the entire rigid body by a prescribed amount. The boat is constrained for this comparison.

| Mean clearance (m) | Lift (N) | Drag (N) | Pitch (N·m) |
| ---: | ---: | ---: | ---: |
| 0.307 | 1,053.6 | 78.0 | −196.0 |
| 0.407 | 612.0 | 44.5 | −187.9 |
| 0.557 | 329.8 | 23.7 | −126.4 |
| 0.807 | 144.0 | 10.3 | −80.1 |
| 1.307 | 12.4 | 0.8 | −17.1 |
| 1.807 | 0 | 0 | 0 |

Positive pitch moment raises the bow. At the first height, halving the airspeed reduces lift to 263.4 N. A matching tailwind removes it. No tunnel is inferred for an arbitrary imported model.

### Front canard

The moving 2.56 m × 0.644 m wing pivots at quarter chord. Seven strips use relative airflow, local water height and incidence including rotation. The finite-span lift slope uses aspect ratio and an estimated efficiency of 0.83. A downwash factor (16h/b)² / (1 + (16h/b)²) reduces induced drag near water. A smooth stall approximation and immersion fade limit the force. The foil is excluded from static wind silhouette integration. In the first row above, +8° produces about 538 N of canard lift and +2.38 kN·m of pitch moment. The hull's restoring loads determine the resulting trim.

### Port skid fin

A flat blade angles inward by 22° and ends 0.592 m below the pad datum. At 0.32 m above the datum the mounting line is 2.30 m to port. Narrow strips integrate the submerged chord and relative velocity, including the water motion. The model resolves normal and axial pressure loads, reduces back-face loading by up to 80% to approximate ventilation on right turns and limits drag work with the hull's energy check. The blade contributes no displacement volume. Its lower edges participate in bottom contact. The visible spray fan follows fin loading but adds no separate force.

The stock Unlimited surface drive uses a 12° steering limit. A maximum 0.92° starboard bias counters yaw from the offset axial drag. It increases with speed and immersion, then fades as the helm approaches its limit. **Drives → Fin compensation** adjusts this maximum from 0 to 3°. Saved drive configurations without this field use zero. Test the assumption at fixed conditions with `node --test tests/hydroplane.test.js tests/ground-effect.test.js`.

## Historical Aster trials

KEEL 14 uses a 256 × 256 hull wave grid for the Aster runs below. The moving pressure footprint changes the water sampled by the hull, so changing grid spacing can alter a trial. The controls for visual water resolution, spray, atmosphere and weather rendering leave physical loads unchanged. Wind and incident waves act on the boat.

Wind-blown crest spray is a visual approximation. The emitter samples the height, curvature and horizontal compression of the incoming Gerstner surface at the droplet release time. For an external grid it estimates curvature from neighbouring heights in the latest frame. The particles inherit the local water velocity and move under gravity and linear drag toward the wind velocity. The threshold for spray, launch speeds, drag, sizes and lifetimes are visual parameters. Spray does not remove mass or momentum from the wave field or contribute to hull loads.

The Aster 12 examples are engineering estimates for comparing settings. No model-basin trials, hull pressure sensors or measured turn records were supplied for Aster. The program does not establish structural design loads, local pressures or safe operating limits.

## Reproduce the numbers

After installing dependencies, run the following from the source directory.

```sh
node tests/estimates.mjs --csv
node --test tests/lateral.test.js tests/aero.test.js tests/spray.test.js tests/drive-spray.test.js
```

The first command recreates `examples/Aster-estimates.csv` with 4,800 samples. The second runs the turn, checks the wind polar and exercises the spray model. Each unsteered wave run starts at rest on the north heading. After 10 seconds of acceleration, the program records 20 seconds at 60 Hz. The twin sterndrives sit at ±0.61 m with 82% power command, no drive trim input and hull interaction enabled. Air at 8 m/s travels south. The wave runs use significant height 1.25 m, peak period 4.7 s, choppiness 90% and steepness 0.72. The calm run retains the wind. These are short, deterministic histories. No statistical return period or safety margin can be inferred from them.

The **Head seas** button runs the same wave preset toward the current bow without resetting the boat. It uses the active throttle, time and heading, so manual results differ. With wind direction unlinked the button preserves the independent wind bearing.

## Spray and impact

[Vincent et al., Fluid dynamics of diving wedges](https://arxiv.org/html/1707.09420v2), sections 2 and 4.1, Figure 8 and Equation 6, report splash-tip kinematics for vertical wedge entry. W is downward entry speed relative to water and β is transverse deadrise. KEEL uses the following local approximation.

```text
jet-root speed    = π W / (2 tan β)
splash-tip speed  = 1.55 × jet-root speed
angle above water = β − asin(W cos β / splash-tip speed)    for W > 0
```

The last relation follows from the geometry of the descending face. The tip speed is a magnitude. At W = 1.6 m/s and β = 39°, the root travels at 3.10 m/s and the tip at 4.81 m/s. The lateral and vertical components are 4.39 and 1.96 m/s. The original wedge tests used openings from 60° to 120° and entry speeds up to 3.5 m/s. KEEL bounds deadrise at 30° and 60° for this calculation, suppresses the plunge component near vertical surfaces, and limits extreme spray velocities. Higher speeds, a curved bow, forward motion and droplet breakup require extrapolation.

The force model still uses the clipped-panel normal entry impulse described in the README. A panel contributes only during positive, increasing water-entry flux. The solver limits the dissipative force and moment before it reports impact. Bow slam sums magnitudes on panels with their centroid forward of the model midplane. It reports the largest summed value during a simulation step. Impulse integrates the limited force over that step. Impact power averages work rate from the water-relative normal approach speed. A running start seeds panel history to avoid an artificial first hit.

Spray generation uses impulse, peak load and power relative to the vessel weight. Pressure and the newly wetted area guide where the water leaves the hull. The running spray, number of visible parcels, air entrainment and breakup are empirical. The spray does not apply the slamming impulse a second time. The 3,072-parcel rendering limit can be reached in breaking seas. Spray counts are graphical quantities, not water mass.

### Aster 12 runs

| Significant wave height | Travel bearing | Median speed (kn) | 95th percentile bow load (kN) | Peak bow load (kN) | Time of peak (s) | Impulse at peak (N·s) |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 0 m | — | 17.66 | 0.03 | 0.08 | 11.63 | 1.25 |
| 1.25 m | 180° | 17.93 | 23.56 | 224.60 | 27.67 | 3,743 |
| 1.25 m | 165° | 18.35 | 20.38 | 94.32 | 26.65 | 1,572 |
| 1.25 m | 195° | 18.54 | 16.80 | 142.93 | 19.70 | 2,382 |

Individual peak loads are sensitive to wave encounter timing, hull discretization and the water grid. These are one-step force estimates. A higher resolution does not establish convergence of a slamming load.

In the separate synthetic test in `tests/wake-resolution.test.js`, a 2.48 m oblique sinusoid evolves one step on each grid. At 4,096 positions between grid points, RMS elevation error against the analytical solution falls from 4.56 mm to 1.18 mm. That comparison measures spatial sampling of one mode. It gives no accuracy bound for a moving hull.

## Air resistance

[Heins, Jones and Taunton, 2017](https://eprints.whiterose.ac.uk/id/eprint/112449/1/AMM_2016.pdf), Tables 1–2 and Equations 18 and 21a–b, use speedboat coefficients from [Blendermann, 1994](https://doi.org/10.1016/0167-6105(94)90067-1) for the 11.2 m Halcyon. KEEL uses these estimates for its initial settings. Imported hulls keep the active settings. Coefficients and areas for a specific vessel should be checked independently.

The code projects fixed visible hull meshes into frontal and lateral silhouettes once, counting overlaps once. When geometry is unavailable it uses the pressure shell. It clips strips against the current water surface, adds the rotational velocity at each exposed strip and resolves the local airflow along the heading and across the boat. Profiles follow pitch and roll for immersion and lever arms but retain their upright projections. Large angles, sheltered recesses, new appendages and aerodynamic lift can introduce error.

Let u be airflow toward the stern, v toward starboard and V their resultant speed. The air density is 1.225 kg/m³. A_F and A_L denote exposed front and side areas. C is 0.55 in a headwind and 0.60 in a tailwind. The side coefficient D is 0.90. The oblique correction uses δ = 0.60.

```text
K = 1 − (δ/2) (1 − C A_F / (D A_L)) (2 u v / V²)²
aft force on frontal strip = 0.5 ρ C dA_F V u / K
side force on lateral strip = 0.5 ρ D dA_L V v / K
```

At zero airflow the force is zero. With no side resistance or a missing projected area, K defaults to one. Each strip supplies its actual moment arm about the selected CG. The model uses geometry for the moments instead of applying a second empirical yaw or heel moment. For a level, stationary Aster, a 10 m/s headwind produces 227 N aft. A 10 m/s beam wind toward starboard produces 953 N of side force and 1,551 N·m of yaw moment. At identical area and direction, doubling apparent wind quadruples force.

## Lateral grip and calibration

The existing skin friction and normal pressure already oppose drift. KEEL adds a dissipative side force at each submerged patch. For context on cross-flow resistance see [The cross-flow drag on a manoeuvring ship](https://www.sciencedirect.com/science/article/pii/0029801894900043). The following additional law and constants are KEEL modelling choices.

Let p be the absolute horizontal starboard component of a unit face normal. The effective side area dA is half the wet patch area times p, counting both sides once. U and v are forward and sideways speeds at the patch after including hull rotation and subtracting the water velocity. B is beam, g is gravity and G is the user grip setting as a fraction.

```text
cross flow = 1.28 (1 − p²) |v|
lift term  = 0.86 U² / sqrt(U² + 8 v² + 10⁻⁹)
support    = 1 / (1 + 0.70 U² / (g B))
dF_side    = −0.5 ρ_water dA G support (cross flow + lift term) v
```

Vertical walls already feel normal panel pressure. That is why the extra cross-flow term reduces toward zero as p approaches one. The lift term subsides at large slip. The yaw and roll torques follow the application point. A long imported panel is integrated along its length so flow can change sign during a turn. In still water the work from this term is nonpositive. Motion is never forced to align with heading.

[Marleaux, Simonis and Abdel-Maksoud, 2024](https://d-nb.info/1348087765/34), Figure 11 and Tables 1–2, compare computations with Brown and Klosinski's oblique towing data on a different hull. The table below uses approximate readings of the experimental points at zero heel and 5° drift. The reference hull had 20° aft deadrise and was free in heave. Each reference value is side-force magnitude divided by weight.

| Beam Froude number | Trim | Reference, approximate | Aster panels only | Aster with grip |
| ---: | ---: | ---: | ---: | ---: |
| 3 | 3° | 0.18 | 0.136 | 0.189 |
| 3 | 6° | 0.12 | 0.094 | 0.124 |
| 4 | 3° | 0.21 | 0.167 | 0.208 |
| 4 | 6° | 0.15 | 0.105 | 0.125 |

For Aster the benchmark fixes the trim and balances vertical force in straight motion on a flat surface. It then imposes 5° drift at the same height and speed. A coarse least-squares sweep from 0 to 2 in 0.01 increments gave 0.70 for the support coefficient. The remaining factors were held fixed. This is a scale estimate from a different hull, using four approximate points. It does not validate the independent turn simulation. In particular, the reference beam Froude numbers of 3 and 4 exceed Aster's normal operating range.

The half-helm comparison in `tests/lateral.test.js` starts with 10 s straight under 82% power and continues for 15 s with 14° of starboard helm. There are no air loads or incoming waves. Hull interaction remains active. With extra grip off and at baseline respectively, the angle between heading and ground track ends at 6.68° and 4.37°. Water-relative leeway ends at −6.15° and −4.35°. The negative sign indicates motion toward port. Yaw rates are 4.09 and 4.84°/s. A separate full-helm test uses baseline grip because disabling grip can cause the boat to spin out.

## Steerable lower units

The earlier model rotated propeller thrust while keeping the passive side force aligned with the hull. The new calculation turns the submerged strut, gearcase and skeg with the steering joint. Their response depends on local water velocity, boat velocity, angular velocity, trim and wetting. Propeller immersion is computed independently. In neutral a wet leg can still turn a moving boat. With no relative flow the passive leg force vanishes.

The starting point is the finite-aspect-ratio rudder relation in [Equations 5.19–5.20, TU Delft repository](https://repository.tudelft.nl/file/File_8c7433fb-cd67-43ef-bff8-49265d1c0006#page=64). Applying it to a sterndrive is an approximation. For one leg with projected side area A, span b and rudder slope a, the calculation uses five bands. U is water-relative speed in the two in-plane directions along and across the drive axis. Vn is the signed component perpendicular to the leg's side profile.

```text
AR = b² / A
a  = 6.13 AR / (2.25 + AR)
Cn = 1.2 tanh(a Vn / (1.2 U))
Fn = −0.5 ρ U² A × band area share × wet fraction × effectiveness × Cn
```

The sign opposes motion normal to the band. Each moment uses the band position relative to the selected CG. Area shares from top to bottom are 22.5%, 22.5%, 35%, 10% and 10%. Estimated effectiveness factors are 0.21, 0.21, 0.08, 0.65 and 0.65. The rounded housing has less effective lifting area than the skeg. The coefficients, saturation at 1.2, dimensions and band distribution are modelling choices. The impulse is bounded using mass and inertia for light hulls or oversized hardware. This calculation omits detailed propeller slipstream, ventilation of the leg and interference between drives.

### Turning trials

The trials start from rest with the 8,500 kg Aster, twin sterndrives at ±0.61 m, 100% grip, calm water, hull interaction on, air loads off and zero trim offset. Each run begins with 10 seconds straight ahead. The helm then moves directly to 28° starboard. In the coasting trial, throttle drops from 82% to zero at that instant. Versions 6 and 14 use 0.15 m² and 0.64 m per leg.

| Throttle after helm input | Version | Heading change after 2 s | Speed after 15 s (kn) | Yaw after 15 s (°/s) | Approx. radius after 15 s (m) |
| --- | --- | ---: | ---: | ---: | ---: |
| 100% | 5 | 10.66° | 22.25 | 3.24 | 202.5 |
| 100% | 6 | 22.99° | 18.19 | 11.90 | 45.1 |
| 100% | 14 | 23.54° | 18.29 | 11.83 | 45.6 |
| 82% | 5 | 11.21° | 17.51 | 5.30 | 97.3 |
| 82% | 6 | 20.44° | 15.36 | 12.19 | 37.1 |
| 82% | 14 | 18.96° | 15.24 | 12.12 | 37.1 |
| Neutral from 18.5 kn | 5 | 0.13° | — | — | — |
| Neutral from 18.5 kn | 6 | 5.59° | — | — | — |
| Neutral from 17.64 kn | 14 | 4.21° | 11.43 | 3.27 | 103.1 |

The radius estimate divides horizontal speed by the magnitude of angular velocity about the vertical in radians per second. It assumes a steady turn with constant sideslip. It does not measure tactical diameter. At 100% throttle the largest simulated ground-track slip during the 15 s turn in version 14 is 13.11° and peak heel is 11.48°. The tests reproduce version 14. Versions 5 and 6 are historical comparisons.

Calibration requires measured leg geometry, thrust and angle settings, heading, speed through water, heading rate, course over ground and current for turns in both directions. The results describe this simulation only.

## Waterjet installation roll

For a straight hull with no inflow, position each nozzle at a lateral offset of 0.59 m. The port installation rolls +15° about the fore–aft axis and the starboard installation −15°. Use the same 30° starboard steering angle, retracted buckets and a fully immersed 15.5 kN jet on each side.

Each nozzle generates a vertical force of 15,500 × sin(30°) × sin(15°) = 2,006 N in opposite directions. The vertical forces cancel, but their 1.18 m separation produces a roll moment of 2.37 kN·m. The full moment about the CG also includes the height of the lateral thrust line relative to the CG. At zero steering those vertical components vanish. The test in `tests/jet-roll.test.js` isolates the couple at pump height. This calculation omits any hull restoring action.

## Shaft power and running thrust

The new drive model starts from installed shaft horsepower. The old direct-thrust examples above retain their original curve. Set p to the mechanical horsepower of one drive, c to its absolute command fraction and η to an illustrative power transfer factor. Let ρ be water density, A the model working area and U the nonnegative advance speed through the local water. An idealised momentum balance gives the following model.

```
Pshaft = 745.6998716 p c
P = η Pshaft
2 ρ A v (U + r v) (U + v) = P
T = P / (U + v)                       for P > 0
Tstatic = (2 ρ A P² / r)^(1/3)         for U = 0
```

The induced speed v is the nonnegative solution of the cubic. It has a finite value at rest, so zero boat speed does not require division by zero. At zero power the gross thrust is zero. Propellers use r = 1 for the flow at the disc. Waterjets use r = 2 for the nozzle flow. The code applies immersion, cross-flow, reverse and bucket corrections separately. The jet plume follows gross pump flow even when opposing bucket forces nearly cancel.

| Unit | η | Nominal radius before hardware scaling |
| --- | ---: | ---: |
| Sterndrive | 0.69 | 0.194 m |
| Mercury outboard | 0.70 | 0.194 m |
| Arneson surface drive | 0.73 | 0.225 m, half-disc working area |
| Inboard shaft | 0.68 | 0.194 m |
| Waterjet | 0.72 | 0.153 m |
| Electric thruster | 0.59 | 0.168 m |

The factors and effective areas are simulator assumptions. They lack manufacturer calibration. Measured shaft power, RPM, advance, propeller curves, waterjet pump curves and cavitation data would be needed for a specific installation. Background sources include [power and propeller thrust](https://archive.aoe.vt.edu/lutze/AOE3104/thrustmodels.pdf) and [waterjet thrust allocation](https://www.mdpi.com/2077-1312/10/12/1983).

## Drive discharge estimates

The renderer samples water elevation and velocity at each moving outlet. The inlet immersion and thrust come from the drive calculation. The projected forward speed through that water is U, limited to non-negative values. The effective outlet area A uses the model's nozzle radius of 0.153 m or propeller radius of 0.194 m, scaled with the drive hardware. Water density ρ is the project setting.

- For the jet, a uniform axial outlet velocity V gives a mass flow of ρ A V. Solving T = ρ A V (V − U) for the positive root gives V = U/2 + √(U²/4 + T/(ρ A)). The estimate uses the pump thrust before bucket deflection. The bucket redirects a fraction of this stream.
- For the sterndrive, the ideal actuator disk velocity is (V + U)/2. Substitution gives a far wake velocity V = √(U² + 2T/(ρ A)). Here T is the magnitude of the propeller thrust.

These speeds set the scale for two emitters. The aft stream follows the outlet, with nozzle shear proportional to the square root of thrust per unit area divided by density. Each exposed forward-running propeller also emits from the rising tip at the local waterline. The renderer estimates this crossing with a horizontal plane through the sampled surface. It resolves multiple blade passages within one tick using the displayed propeller's blade count, shaft phase and tip sweep. The displayed rotation is a throttle-based animation, so blade frequency is approximate.

The connected centre of the spray breaks into liquid streaks, droplets and fine mist. The 3,072 particle budget is shared among all drives. World-space droplets inherit the outlet motion, then follow gravity and linear drag toward the wind. A sample of re-entry events seeds short-lived foam. The spray adds no second thrust or pressure load to the hull. Plume dimensions and density are visual estimates. The scale of the Unlimited plume draws on [H1 Unlimited's description of its rooster tail](https://h1unlimited.com/about-h1/). No individual drive has been calibrated against measured spray.

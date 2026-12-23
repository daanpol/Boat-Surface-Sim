# KEEL 39 · Listening guide

Click **Enable sound**, then open **Settings → Sound**. Each project saves master, engines, water and weather, wind and helicopter levels. Set the master low before comparing loud boats on headphones. **1** selects the helm, **2** an eye-level pass and **3** the helicopter. Use the camera menu for chase and stern views.

## What to listen for

- Run the MTI with the same throttle in chase, helm and helicopter. At the helm, airborne exhaust loses some top end. Low-frequency vibration through the hull and a short reflection off nearby surfaces become more prominent. The helicopter adds a close interior loop, external blade slap and rotor wash. The governor holds the blade rate nearly steady as the aircraft banks.
- Compare the enclosed B24 canopy with the Riva windshield and the exposed Sea-Doo rider. Wind has three bands for buffeting, the main rush and high-frequency hiss. Its direction follows the wind relative to the camera. Orbit dragging has no effect on airspeed.
- At a flyby station, the pitch rises on approach and falls as the boat recedes. Both pass cameras and the helicopter use relative radial velocity. A camera cut resets velocity history. Wind at a stationary position is independent of the boat's speed.
- Reduce **Water & weather** and **Wind** to hear changes in cylinder order, induction and exhaust. Engine RPM depends on throttle, shaft load and immersion. The waterjet pump stays loaded when the reversing bucket redirects thrust. Twin motors use separate, slightly detuned read heads. Imported recordings replace the built-in engine voice, with the same camera processing.

## Fleet references

These videos were located through their public titles and descriptions. YouTube playback was unavailable during this pass. The model uses engine information, original synthesis and auditioned [CC0 field recordings](src/engine-credits.txt). The links are listening references for future A/B comparisons. No soundtrack was extracted from them. The ranges below are sound design settings, in crank or indicated shaft RPM. They do not change propulsion power or top speed.

| Boat and video | RPM | Design choice |
| --- | ---: | --- |
| [Aster 12 · Windy 39 Camira sea trial](https://www.youtube.com/watch?v=JxjpyjRwXoE) | 600–3,500 | Slow twin six-cylinder diesel knock, broad motor rumble and delayed turbo whine. The [Camira reference](https://www.berthoninternational.com/yacht-sales-brokerage/yachts-for-sale/windy-39-camira-levanter/) has a different power rating from the Aster demo. The jet conversion retains the generic waterjet voice. |
| [Apache 41 Warpath](https://www.youtube.com/watch?v=MBnzTFNKARk) · [Allez Vite](https://www.youtube.com/watch?v=0avKORHKFJU) | 920–5,950 | Twin V8s with prominent irregular collector pulses. The second boat is a related offshore reference. |
| [Ocke Mannerfelt B24](https://www.youtube.com/watch?v=lbEeDwujnhI) | 790–5,450 | Single [V24-class V8](https://www.svemo.se/vara-sportgrenar/start-offshore/vad-ar-offshore), sharper exhaust and a closed canopy. |
| [Riva Aquarama Special](https://www.youtube.com/watch?v=LIkg2f7Sq4g) · [Super startup](https://www.youtube.com/watch?v=3QdsAwUqrDI) | 665–4,450 | Twin shaft V8s with softened upper harmonics and a lower idle. The startup video is another variant. |
| [Sea Ray SPX 190 OB](https://www.youtube.com/watch?v=7egLqLDf1ak) · [Mercury 115](https://www.youtube.com/watch?v=CaVs6CzGRWo) | 720–5,800 | Four-stroke inline four, quieter mechanical pulses and a high-speed outboard recording. |
| [Sea-Doo RXP-X 325](https://www.youtube.com/watch?v=7T84JSdWbds) | 1,300–8,100 | Three-cylinder four-stroke, rising supercharger whine and a separate impeller. An older two-stroke Sea-Doo recording supplies background texture. |
| [Cigarette 42X](https://www.youtube.com/watch?v=tKGUagBhgm8) | 760–6,800 | Tuned for the simulator’s [naturally aspirated Mercury Racing 860 pair](https://www.mercuryracing.com/content/dam/mercury-racing/engines/sterndrive/MR-Sterndrive-Brochure.pdf#page=13). The video features a different engine package. |
| [MTI 340X](https://www.youtube.com/watch?v=tgcvVYEREJ8) · [V10 outboard](https://www.youtube.com/watch?v=PoQUcSkhNhs) | 690–6,400 | Five firing events per revolution per engine. The model uses the [modern 400R](https://www.mercuryracing.com/engines/r-series/400.html), a later generation than the 2018 boat video. |
| [U-11 Miss FLAV-R-PAC](https://www.youtube.com/watch?v=OUXCwgfAjRQ) · [onboard](https://www.youtube.com/watch?v=ydOaDiAaOvI) | 7,300–15,700 | Synthesized [H1 turbine](https://h1unlimited.com/hydro-101/) with slower spool, compressor harmonics and broadband inlet noise. KEEL approximates the drive with a surface propeller. |
| [DAC F1](https://www.youtube.com/watch?v=IYPOBZD4KUE) · [onboard racing](https://www.youtube.com/watch?v=JebGcyNdQRA) | 1,150–9,800 | High-revving [two-stroke racing V6](https://www.f1h2o.com/insidef1h2o) with six firing events per revolution and a pronounced pipe resonance. |

An [AS350 flyout](https://www.youtube.com/watch?v=bVGkcehv6dw) provides aircraft context. The supplied helicopter recordings are generic. No engine or aircraft recording is represented as an exact capture of a particular hull, engine installation or airframe.

## Rebuilding and checking

The offline build embeds all eleven loops. To regenerate the five additional loops, place the source files named in [tools/audio-loops.py](tools/audio-loops.py) in a local directory, install NumPy, SciPy and SoundFile, then run `python tools/audio-loops.py <directory>`. The original files are listed in the [credits](src/engine-credits.txt). Existing builds need no Python or network access.

Run `npm run build` and set `CHROME` to a Chromium executable. Run `node --test tests/engine-samples.test.js tests/listener.test.js tests/sound.test.js tests/weather-audio.test.js`, then `node tests/sound.mjs` and `node tests/engine-samples.mjs`. These check rendered stereo samples, loop boundaries, mute and pause, camera response, controls and saved projects. Sound pressure, acoustics and RPM are approximate.

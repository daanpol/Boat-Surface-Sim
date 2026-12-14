# Optional local wave adapter

Keel runs its own Gerstner ocean without a server. This directory lets a native program supply an alternative square patch of heights. The included reference executable generates one travelling Gerstner wave. Its height and period are set independently of wind, which makes the result repeatable.

## Run the reference implementation

Run from the root of the unpacked project with Keel.html present. The relay uses only Node.js built-in modules. The example requires a C++17 compiler.

### Windows with Visual Studio Developer PowerShell

```powershell
cl /std:c++17 /EHsc /O2 native\reference.cpp /Fe:native\reference.exe
$env:KEEL_REFERENCE = (Resolve-Path native\reference.exe).Path
node --test native/relay.test.mjs
node native/serve.mjs native/reference.exe
```

### Linux or macOS

```sh
c++ -std=c++17 -O2 native/reference.cpp -o native/reference
KEEL_REFERENCE=./native/reference node --test native/relay.test.mjs
node native/serve.mjs ./native/reference
```

Open [the local simulator](http://127.0.0.1:8765/). The relay serves the app and the grid from the same origin. Opening the HTML directly bypasses the relay. Stop the process with Ctrl+C.

The tests compare each sample of several patches with an independent bisection solution for the wave phase. They also check grid orientation, backward time jumps, zero wave height and a 256 × 256 response. The executable test is skipped when KEEL_REFERENCE is unset.

## Provider contract

The browser makes one POST to `/grid` at a time with an application/json body. The relay starts one provider executable in its own directory. Each line of its standard input is a validated request with these fields in this order.

```json
{"x":4,"z":2,"span":36,"size":65,"time":0.75,"wind":5,"direction":32,"wave":1.4,"period":3.2}
```

| Field | Meaning |
| --- | --- |
| x, z | Center of the requested patch in world metres. +X is east and −Z is north. |
| span | Side length of the patch in metres, including both endpoints. |
| size | Number of samples per side, an integer from 2 through 256. |
| time | Absolute simulation time in seconds. A decrease signals a reset. |
| wind | Wind speed in m/s. |
| direction | Direction of travel in degrees clockwise from north. |
| wave | Significant wave height in metres. The regular wave example uses this directly as crest-to-trough height. |
| period | Peak period in seconds. |

For each request, write exactly size × size little-endian 32-bit floating-point values to standard output and flush. Each float is a finite water elevation in metres with +Y up, relative to mean water level. Index row × size + column refers to the point

```text
X = x - span / 2 + column * span / (size - 1)
Z = z - span / 2 + row    * span / (size - 1)
```

Send logs only to standard error. The relay returns the bytes as application/octet-stream. Concurrent requests return HTTP 409. A failed or late response ends the provider process to prevent stale heights reaching the simulator. The default timeout is 10 seconds. GET `/status` reports process availability only.

## Implement a different wave source

Use `reference.cpp` as a working example. The `keel::serve` callback receives all sample positions and a vector to fill with heights. Create the simulation once, update its wind and sea state on changes, advance to the requested time and read the complete patch using a single surface state. If the provider returns displacement at undeformed coordinates, `keel::fromOffsets` solves for the displaced horizontal positions before reading heights. The fixed-point solver rejects nonconvergent results. A provider returning elevations directly at world positions can fill the vector immediately.

For [NVIDIA WaveWorks 2](https://developer.nvidia.com/waveworks), a developer with the SDK would still need to implement the callback using the SDK's simulation and host readback API, convert the coordinate axes and units, link the associated runtime, and validate the resulting elevations. No NVIDIA binaries, headers or SDK-specific calls are included. NVIDIA staff describe the packaged SDK as [deprecated and Win64-only](https://forums.developer.nvidia.com/t/waveworks-2-0-for-linux/274190/8).

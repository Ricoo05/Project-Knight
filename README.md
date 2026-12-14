# Project Knight

Control Windows with a webcam, mirror both hands as articulated 3D gauntlets, and explore a periodic table in which every element opens into a model you can turn and magnify. Tracking and rendering run locally.

![Motion studio with two red and gold gauntlets](docs/studio.png)

## Run on Windows

Use 64-bit Windows 11, **x64 [Python 3.13](https://www.python.org/downloads/windows/)** with the Python launcher, the [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/), a webcam and a WebGL 2 capable GPU. The repository includes the x64 Python bindings, WebView2 loader, MediaPipe models, renderer and artwork. No package installation or API key is needed after cloning.

```powershell
git clone https://github.com/Ricoo05/Project-Knight.git
Set-Location Project-Knight
py -3.13 -I -B knight.pyw
```

To create a desktop shortcut, run `.\tools\shortcut.ps1` from the checkout. If the camera is unavailable, close competing camera apps and check Windows camera access for desktop apps. The lab can also be explored without a camera using clicks, dragging and the wheel.

## Motion studio

The camera starts when Knight opens. Windows input starts **off**. Show one hand to mirror it and two to animate both. With a single hand in standby, hold an index pinch to cycle the four finishes. If the elbow is outside the image, Knight estimates the forearm direction.

| Intent | Gesture |
|---|---|
| Enable desktop control | Hold a V sign with one hand for 1.5 seconds |
| Move | Point with only the index finger extended and thumb away |
| Click or drag | Point first, then tap or hold thumb to index |
| Right-click | While pointing, touch thumb to middle fingertip |
| Scroll | Move two extended fingers up or down |
| Zoom in compatible apps | Pinch thumb to index on both hands and change the gap between them |
| Toggle keyboard | Hold index, middle and ring fingers up for a second |
| Pause | Show one open palm |
| Stop | Hold a fist, remove your hands for two seconds, or press **Esc** |

The amber rectangle maps to the entire primary monitor. **Reach 1.75×** is the default. Select Reach to cycle through 1×, 1.4×, 1.75× and 2.25×. Larger values need less finger travel. Start with a blank document. Gesture recognition can make mistakes. Secure desktops, sign-in and elevated applications may require physical input.

The renderer follows the display refresh rate. Camera frames are processed separately with a one-frame queue. The FPS readout measures rendering and the Hz readout measures completed tracking updates. On a 60 Hz display the cursor can update between camera samples. Capture rate, tracking rate and latency depend on hardware, lighting and scene complexity.

## Element lab

![All 118 elements in the interactive periodic table](docs/table.png)

Hold **both palms open for 1.4 seconds** or select **Element lab**. This stops desktop input. Point at an element, then hold for 1.1 seconds or spread two index fingers. Move your hands apart to enlarge the model, tilt them to turn it, or rotate with one extended index. Hold one palm open to swap the atom and molecule where an example is available. Hold a fist to go back.

![Iron-56 shell model with an iron pentacarbonyl example](docs/iron.png)

Each of the 118 elements has a neutral atom model. The nucleus uses a representative isotope and the shells follow the [PubChem periodic table](https://pubchem.ncbi.nlm.nih.gov/periodic-table/). Orbit lines, particle sizes and distances are schematic. Some electron configurations are predictions. Fourteen elements have a related ball-and-stick molecule example. Bond order and scale are simplified. Desktop zoom uses Ctrl + wheel. Other programs do not acquire the lab's 3D models.

## Development

- `knight.pyw` hosts the local WebView and handles Windows input, timeouts and emergency release. `keypanel.py` provides the on-screen keyboard.
- `site/camera.js` and `site/sensor.js` handle capture and inference. `site/gestures.js`, `site/pointer.js` and `site/duet.js` handle input.
- `site/scene.js`, `site/metal.js`, `site/finish.js` and `site/instrument.js` draw the gauntlets and instruments.
- `site/lab.js` handles lab interaction. `site/atoms.js` generates models. `tools/elements.mjs` rebuilds `site/elements.js` from the [PubChem data endpoint](https://pubchem.ncbi.nlm.nih.gov/rest/pug/periodictable/JSON).
- `tests/` contains offline JavaScript checks. Node.js 24 or newer is only needed for development.

```powershell
node tests/motion.mjs
node tests/interaction.mjs
```

## Local data and credits

Normal operation keeps camera frames and joint coordinates in memory. The app uses the local WebView profile under `%LOCALAPPDATA%\Project Knight` for preferences and cache. It has no cloud inference, telemetry endpoint or sign-in. Test captures in `qa/` are excluded from Git.

See the [complete controls](Guide.txt) and [third-party credits](licenses/Credits.txt). The studio uses a [Poly Haven HDR environment](https://polyhaven.com/a/studio_small_08), Three.js, MediaPipe and WebView2.

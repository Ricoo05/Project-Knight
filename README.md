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

**Fit glove** calibrates both hands together and saves a separate profile for each. Click the button or launch directly with `py -3.13 -I -B knight.pyw --fit`.

1. Show both palms at mid-height, spaced apart. Keep wrists and fingertips visible. For one-handed setup, center a single palm.
2. Raise both index fingers. Touch each thumb to its index fingertip, hold briefly, then return to pointing. Repeat when prompted. Left and right progress independently.
3. Point at **Test pinch** and tap with one hand. **Refit** replaces the measurements. **Clear fit** deletes profiles for the current fitting session. A saved hand only needs the open-palm step next time.
4. Show only one hand and hold a V for 1.5 seconds to enable Windows input. The gloves stay in the floating view.

Both gloves can touch, overlap and cross. During a brief dropout the renderer estimates the missing glove’s position for up to 195 ms. Gesture input pauses during that interval. A single webcam cannot see fully hidden fingers. Separate your hands if tracking needs to recover.

The camera starts when Knight opens. Windows input starts **off**. Show one hand to mirror it and two to animate both. With a single hand in standby, hold an index pinch to cycle the four finishes. If the elbow is outside the image, Knight estimates the forearm direction.

| Intent | Gesture |
|---|---|
| Enable desktop control | Hold a V sign with one hand for 1.5 seconds |
| Move | Point with only the index finger extended and thumb away |
| Click or drag | Point first, pinch and release to click. Hold for half a second and move while pinched to drag |
| Right-click | While pointing, touch thumb to middle fingertip |
| Scroll | Move two extended fingers up or down |
| Zoom in compatible apps | Raise both index fingers. Spread horizontally to zoom in or move together to zoom out. With one hand, keep the last three fingers extended and vary the thumb–index gap |
| Toggle keyboard | Hold index, middle and ring fingers up for a second |
| Pause | Show one open palm |
| Stop | Hold a fist, remove your hands for two seconds, or press **Esc** |

The amber rectangle maps to the entire primary monitor. **Reach 3.5×** starts with a region about 19% of the camera width and 17% of its height. Select Reach to cycle through eight settings up to **5×**. Larger values need less finger travel. Start with a blank document. Gesture recognition can make mistakes. Secure desktops, sign-in and elevated applications may require physical input.

The renderer follows the display refresh rate. Camera frames are processed separately with a one-frame queue. The FPS readout measures rendering and the Hz readout measures completed tracking updates. On a 60 Hz display the cursor can update between camera samples. Capture rate, tracking rate and latency depend on hardware, lighting and scene complexity.

## Element lab

![All 118 elements in the interactive periodic table](docs/table.png)

Click **Periodic table** in the top bar with your mouse. The lab stops desktop input. Point at a tile or button and pinch, then release. Holding still for about a second also selects it.

- Pinch a sphere in the model or select **Nucleus**. Pick a proton or neutron, then a valence quark or gluon. The inset highlights the selected nucleon. Arrows cycle through all of them, including hidden ones. Positions and identifiers belong to the model.
- **Electron orbitals** shows a sampled probability cloud for each occupied subshell. Arrows change subshells. The two colors represent signs of the wavefunction. Select **Electron** for properties. **Element properties** shows the available physical and chemical data.
- Move two extended fingers on one hand to rotate. Spread two index fingers horizontally to zoom in and bring them together to zoom out. For one-handed zoom, raise the last three fingers and change the horizontal gap between thumb and index. Show a V to end zoom. **Full view** fills the screen and hides panels.
- Select **Freeze** to stop motion. Hold a fist for 0.8 seconds to go back. Release between steps. With a molecule open, pinch any constituent atom to inspect its element.

![Iron-56 shell model](docs/iron.png)

![Inside an illustrative proton in iron-56](docs/proton.png)

![Oxygen 2p reference orbital](docs/orbital.png)

Each of the 118 elements has a neutral atom model. The nucleus uses a representative isotope and the shells follow the [PubChem periodic table](https://pubchem.ncbi.nlm.nih.gov/periodic-table/). Orbit lines, particle sizes and distances are schematic. Some electron configurations are predictions. Fourteen elements have a related ball-and-stick molecule example. Bond order and scale are simplified. Desktop zoom uses Ctrl + wheel. Other programs do not acquire the lab's 3D models.

## Development

The hydrogenic reference uses the [radial wavefunction](https://qm.qft.org/wave-mechanics/radial-wavefunctions/) and one angular state (m = 0) at a normalized scale. It omits many-electron interactions. Particle properties use [NIST CODATA](https://physics.nist.gov/cuu/pdf/RevModPhys.97.025002.pdf), [CERN’s Standard Model overview](https://home.cern/science/physics/standard-model/) and [DOE’s quark and gluon overview](https://www.energy.gov/science/doe-explainsquarks-and-gluons). The particle interiors and color conventions are conceptual.

- `knight.pyw` hosts the local WebView and handles Windows input, timeouts and emergency release. `keypanel.py` provides the on-screen keyboard.
- `site/camera.js` and `site/sensor.js` handle capture and inference. `site/gestures.js`, `site/pointer.js` and `site/duet.js` handle input.
- `site/scene.js`, `site/metal.js`, `site/finish.js` and `site/instrument.js` draw the gauntlets and instruments.
- `site/lab.js` handles lab interaction. `site/atoms.js` generates models. `tools/elements.mjs` rebuilds `site/elements.js` from the [PubChem data endpoint](https://pubchem.ncbi.nlm.nih.gov/rest/pug/periodictable/JSON).
- `tests/` contains offline JavaScript checks. Node.js 24 or newer is only needed for development.

```powershell
node tests/motion.mjs
node tests/interaction.mjs
node tests/fit.mjs
node tests/calibration.mjs
node tests/crossing.mjs
node tests/matter.mjs
New-Item -ItemType Directory -Force qa
py -3.13 -I -B knight.pyw gesture
Get-Content qa/gesture.log -Tail 14
py -3.13 -I -B knight.pyw fit
Get-Content qa/fit.log -Tail 2
py -3.13 -I -B knight.pyw two
Get-Content qa/two.log -Tail 2
```

## Local data and credits

Calibration stores the relative palm width, 15 finger segment ratios and pinch thresholds per hand in the local WebView profile. These values stay on the device. The automated fitting example uses synthetic poses.

Normal operation keeps camera frames and joint coordinates in memory. The app uses the local WebView profile under `%LOCALAPPDATA%\Project Knight` for preferences and cache. It has no cloud inference, telemetry endpoint or sign-in. Test captures in `qa/` are excluded from Git.

See the [complete controls](Guide.txt) and [third-party credits](licenses/Credits.txt). The studio uses a [Poly Haven HDR environment](https://polyhaven.com/a/studio_small_08), Three.js, MediaPipe and WebView2.

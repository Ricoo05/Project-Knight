# How Knight works

Knight consists of three programs on one computer. They are separated so that a slow or broken one cannot hold up the others.

```mermaid
flowchart LR
  camera([Webcam]) --> hands
  mic([Microphone]) --> loop

  subgraph page ["Page: TypeScript in WebView2, no internet"]
    hands["Hands worker<br>graphics card"]
    face["Face worker"]
    context["Context worker<br>arms, objects, light"]
    loop["Main loop<br>60 times a second"]
    hands --> face & context
    hands & face & context --> loop
    loop --> picture["Armour, helmet, element lab"]
  end

  subgraph window ["Window: Python and .NET"]
    guard["Guard"] --> input["Mouse and keyboard"]
    assistant["Assistant"] --> desk["Programs, search, sound"]
  end

  subgraph voice ["Voice: Python, a process of its own"]
    ears["Silero and Parakeet"]
    speaker["Kokoro"]
  end

  loop -- hand movement --> guard
  loop -- sound --> ears -- text --> assistant
  assistant -- answers --> speaker -- speech --> loop
  assistant -- commands --> loop
```

The page sees and draws. The window decides what may happen on the computer. They exchange small messages, all listed in [`bridge.ts`](../web/src/host/bridge.ts). The window acts on those messages only and ignores everything else.

## From camera to armour

A webcam delivers 30 uneven, noisy pictures a second, and every one is already old when it arrives. The screen wants 60 even ones that show the present. Six steps close that gap.

| Step | What it does | Where | Time |
|---|---|---|---|
| Capture | Recovers the camera's even beat from uneven arrival times | [`clock.ts`](../web/src/core/clock.ts) | |
| Detect | Finds up to two hands, with 21 points on each, both in the image and roughly in space. In a dark room it gets a brighter copy of the picture. | [`hands.worker.ts`](../web/src/workers/hands.worker.ts), MediaPipe | 21 ms |
| Track | Decides which hand is which. Movement counts first, the network's left and right label second. A new hand has to prove itself for three pictures, so a phantom never gets a glove. A familiar one is remembered for 0.9 seconds, so it keeps its armour when the network loses it. | [`tracker.ts`](../web/src/core/tracker.ts) | |
| Reconstruct | Fits a hand with fixed bone lengths and human joint limits to the points: 21 joint angles and the position and direction of the palm | [`hand-solver.ts`](../web/src/core/hand-solver.ts) | 0.3 ms |
| Smooth and predict | Removes the tremble of a still hand, lets fast movement through, and says where the hand is at the moment the picture appears | [`filter.ts`](../web/src/core/filter.ts) | |
| Draw | Puts 246 plates on the bones, lit by the light of your room, and mixes them with the camera picture | [`render/`](../web/src/render) | 1.5 ms |

**Why fit a hand at all?** The network's points are independent guesses. Drawing a glove straight from them makes bones stretch and fingers wobble, because its depth is noisy. The solver looks for the one possible hand that explains all 21 points best (damped least squares with analytic derivatives). Its joint angles are what the armour follows.

**Why this filter?** A smoother that removes trembling usually adds delay. This one treats every quantity as a position, a speed and an acceleration that fades out by itself. A new sample that disagrees with the forecast by more than noise can explain opens the filter at once. [`npm run bench`](../web/bench/tracking.ts) compares it with the raw signal, the popular one euro filter and the first version of Knight.

The times were measured on the laptop that the README describes. The one for drawing is what a picture costs the processor.

The Vision view shows the measured points on the picture in which they were measured, without any prediction.

## Sixty pictures a second

- There is one loop. React only draws buttons and panels, never something that moves.
- Hands run on the graphics card in their own worker. The face, arms, objects and light run on the processor and rest between jobs, so they cannot take a picture's time away.
- All shaders are compiled behind the loading screen. The first use of a view is as smooth as the hundredth.
- The helmet is drawn in about five calls. Every line, arc, pane and letter is an instance in one buffer ([`pen.ts`](../web/src/visor/pen.ts)).
- If pictures still come late, [`pace.ts`](../web/src/app/pace.ts) lowers the resolution of the 3D part in small steps and raises it again later.
- What draws, sees, listens and moves the pointer runs one step above the priority of other programs. With other programs keeping the processor busy, 11 of 1,790 pictures came late at normal priority and none of 1,800 this way.
- The voice runs in a process of its own, and its threads sleep while they wait.
- The microphone opens behind the loading screen as well. To cancel the echo, Windows connects the loudspeaker anew, and that stops the picture for 0.1 to 0.2 s. Only switching the microphone back on by hand still costs this one picture.

**The window has a see-through background on purpose.** Nothing shines through, the page covers all of it. But Windows sends a solid browser view straight to the display, and then every reading from the graphics card has to wait for the display. Finding a hand takes 166 ms that way instead of 21. The picture still runs at 60, so this is easy to miss. Measure on the real display after changing anything about the window.

## Control over the mouse

The page only proposes. [`guard.py`](../knight/guard.py) decides, and every rule errs on the side of letting go.

- Control starts with a V sign held for one and a half seconds, or by voice, and only while a hand is in view.
- It ends with a fist, with Esc on the real keyboard, when no hand was seen for 2 seconds, when Windows refuses an input, and when the page has been silent for 0.62 seconds.
- A dragged thing is dropped when the hand was not seen for 0.23 seconds.
- The pointer freezes while fingers close, so a click lands where you aimed.

## Hearing and speaking

1. The page records the microphone and passes the sound on in small blocks.
2. Silero decides 31 times a second whether somebody is speaking. Parakeet writes down what was said, first at a short pause of 0.26 seconds, then at the end. In a room with a fan or a television there is no silence. So a sentence is also over when the sound falls far below the voice, or when no more words come.
3. Nothing is acted on, shown or kept unless it began with "Knight", you pressed Space, Knight just answered, or it is taking dictation. The exception is an exact command that only changes Knight's own picture, such as "suit up". Knight also recognises its own voice in the microphone and ignores it.
4. A fixed grammar turns the sentence into commands ([`commands.py`](../knight/commands.py)). It answers in less than a millisecond and does the same thing every time. If the words at a short pause are already a complete command, Knight does not wait for the end. If the words make no sense, the recogniser says how well each known command would fit the sound, and Knight takes the best if it fits nearly as well ([`bias.py`](../knight/voice/bias.py)). What reaches into Windows, and what comes without the name, has to fit better.
5. Kokoro speaks the answer. The fixed answers were recorded during the setup and start at once.

**OpenAI** comes in only with a key, and only for dictation in Hindi or Gujarati and for sentences that began with "Knight" and that the grammar does not know. What comes back is checked against the same list of commands that can be spoken ([`cloud.py`](../knight/cloud.py)). The key goes from its own window into the Windows Credential Manager and never reaches the page.

## The element lab

The facts come from PubChem ([`elements.ts`](../web/tools/elements.ts) builds the file). The pictures are models:

- Atoms are neutral, with one representative isotope of each element. Rings show how many electrons a shell holds, not where they fly. Sizes and distances are not to scale.
- Orbitals are the exact solutions for hydrogen with m = 0, filled with random points where an electron would likely be found. They leave out how electrons influence each other. [Formulas](https://qm.qft.org/wave-mechanics/radial-wavefunctions/)
- Quarks and gluons are shown the way physicists sketch them. Nobody can see them, and their colours stand for a kind of charge. Values: [CODATA](https://physics.nist.gov/cuu/pdf/RevModPhys.97.025002.pdf), [CERN](https://home.cern/science/physics/standard-model/), [US Department of Energy](https://www.energy.gov/science/doe-explainsquarks-and-gluons)
- The configurations of some very heavy elements are predictions, and Knight says "probably" where nobody has seen enough of an element to know its state.

## Trying things out

The interface runs in Chrome or Edge with `npm run dev`. Everything that needs Windows switches itself off there.

The whole program runs from recordings, without touching anything on the computer:

```powershell
python -m knight --dry --camera hands.mjpeg --microphone talk.wav --debug 9333
```

`--debug` lets Chrome DevTools connect. In its console, `knight.vision.meters` holds the time of every step and `knight.pace` counts late pictures. The log is `%LOCALAPPDATA%\Project Knight\knight.log`.

| Command | What it makes or checks |
|---|---|
| `npm run bench` | Pointer smoothing on movements with a known answer |
| `python -m tools.voice_check` | Speaks 40 commands with a synthetic voice, listens, and checks what Knight understood |
| `node tools/pictures.ts` | The pictures of the README, without the camera image |
| `node tools/elements.ts` | The element data |
| `node tools/signs.ts` | The gesture pictures of the guide |

The gauntlets and the suit are generated by scripts in Blender and exported to `app/static/gauntlet` and `app/static/suit`.

## The suit on the body

`render/body-rig.ts` places 22 rigid parts. One camera knows the direction to a joint but not its distance, so the face gives the distance of the head, known bone lengths say how far an arm leans towards the camera, and everything else follows from the picture. An elbow below the picture is worked out from the shoulder and the tracked hand. Arms in front of the chest make the network guess wrong shoulders and hips, so both must be where a body can have them; if not, the chest eases to its place below the head. A hand the camera sees has nothing in front of it, so it is always drawn on top of the suit, and one measured inside the armour is moved closer along the line of sight, which changes nothing on screen. The suit is drawn for the moment the camera picture shows, so the two never drift apart. `test/body.test.ts` checks it with a simulated person. While the suit is on, Knight looks at the body about twice as often.

`BodySuit` in `render/suit.ts` is the timeline: arms, shoulders, chest, legs, helm, then the light of the visor.

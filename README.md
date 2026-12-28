# Project Knight

Knight puts you inside a helmet. Your webcam finds your hands, and every movement of your fingers drives a pair of armoured gauntlets on the screen. Say "suit up", and a whole suit of armour closes around you. The same hands can move the mouse of your computer, and you can simply talk to Knight. It answers.

Everything runs on your own computer. No account, no key, no cloud.

![The view from inside the helmet, with both hands in crimson armour](docs/suit.jpg)

![The whole suit: helm, shoulders, chest and gauntlets](docs/armour.jpg)

The suit follows your head, shoulders, arms and, if you stand far enough away, your legs. It assembles piece by piece, and the visor shuts last. "Suit down" takes it off.

| | |
|---|---|
| ![Hologram view](docs/hologram.jpg) **Hologram.** The armour alone, in a room with depth. Move your head and you look around it. | ![Vision view](docs/vision.jpg) **Vision.** What the computer sees, step by step, with the time every step takes. |
| ![An atom of iron between two gauntlets](docs/atom.jpg) **Elements.** All 118 elements as models you can grab, turn and open, down to the quarks. | ![Periodic table](docs/elements.jpg) **The table.** Point at an element and pinch, or say its name. |

## Start

You need Windows 11 (64-bit), [Python 3.12 or newer](https://www.python.org/downloads/windows/) (64-bit), a webcam and a graphics card. Add a microphone if you want to talk.

```powershell
git clone https://github.com/Ricoo05/Project-Knight.git
cd Project-Knight
py knight.pyw
```

The first start opens a small setup. It installs 30 MB of packages into Knight's own folder and, if you want the voice, downloads 741 MB of speech networks. Every download is compared with a checksum before it is used. From then on Knight starts right away. You can add the voice later in the settings.

## Hands

| Show | What happens |
|---|---|
| Point with one finger | Moves the pointer. Inside Knight it reaches every button. |
| Pinch and let go | Click. Twice is a double click. Keep pinching to drag. |
| Thumb to middle finger | Right click |
| Two fingers up | Move them up or down to scroll. |
| Both index fingers up | Pull them apart or together to zoom. |
| Three fingers, one second | On-screen keyboard. Change the gap between thumb and index finger to zoom. |
| Open palm | Pauses the pointer. Facing the camera, it charges the light in your palm. Push forward to fire. |
| **V sign, one and a half seconds** | **Takes control of Windows.** Knight shrinks to a small window. |
| **Fist** | **Gives control back.** So do Esc, or no hand in view for two seconds. |

Knight never touches your mouse before you hold the V sign or say "take control".

<img src="docs/control.jpg" width="292" alt="The small window while a hand is in control of Windows">

## Voice

Say "Knight", then what you want. After an answer you can go on for a few seconds without the name. Press Space to skip the name altogether.

What only changes Knight's own picture works without the name: the armour, its finish, the views and the lab. Everything that touches Windows needs it, so that a film in the background cannot open programs.

| Say | What happens |
|---|---|
| "Suit up", "Stealth finish", "Fire" | The armour |
| "Take control", "Scroll down", "Undo", "Next tab" | Windows, without touching anything |
| "Open Spotify", "Search for tomorrow's weather" | Programs and the web |
| "Type hello", "Take dictation" | Writes where the cursor is, until "stop dictation". "Scratch that" removes the last sentence. |
| "Volume up", "Pause", "What time is it?" | Sound, music and small questions |
| "Show me gold" | Opens an element |
| "What do you see?", "How many fingers?" | Knight looks through the camera and tells you |

Knight speaks with a synthetic British voice. It is not a copy of a real person's voice.

**Hindi, Gujarati and requests in your own words** need an OpenAI key, which you can add in the settings. Windows keeps it in its Credential Manager.

## How well it works

Measured on a laptop (i7-10750H, RTX 2060, 60 Hz display) with a recorded 30 fps webcam picture. Knight was allowed 4 of the 12 processor threads.

- **60 pictures a second.** In 50 seconds of conversation, with speech being understood and spoken at the same time, one of 2,999 pictures came late, by 5 ms.
- **21 ms to find both hands** in a camera picture, 95 % of the time within 31 ms. By the time you see it, a camera picture is about 40 ms old. Knight predicts where your hands are now and draws them there.
- **A steadier pointer.** The same synthetic movements, followed by the first version of Knight and by this one. Distance from the true position in pixels, on a screen 1,920 pixels wide:

| Movement | First version, typical / worst | Now, typical / worst |
|---|---|---|
| Holding still | 4.5 / 16 | **1.9 / 6** |
| Aiming slowly | 4.7 / 17 | **2.6 / 7** |
| Reaching for something | 36.8 / 258 | **17.2 / 96** |
| Waving | 86.8 / 218 | **36.3 / 98** |

Typical is the root mean square. `npm run bench` in `web/` repeats the comparison.

- **Armour that stays on in the evening.** In a dark, blurred test picture with 15 frames a second and two fast hands, the gauntlets used to be on the screen 40 % and 23 % of the time. Now it is 100 % and 63 %. Knight brightens what the hand network sees, and remembers a hand for a moment when the network loses it. By day both stay on.
- **Commands in a noisy room.** With a fan running, Knight has understood a command 0.3 to 0.6 seconds after you stop speaking. With other people talking close by it can take several seconds, and some commands are missed.
- **"Suit up" in a noisy room.** Two short words are easily misheard, as "Sudan" for example. When the words make no sense, Knight compares the sound itself with the commands it knows. In 14 noisy recordings by seven synthetic voices, "suit up" used to work once. Now it is certain 11 times. The other three are likely ones: while the suit is off, that is enough and it goes on. Of all 350 recorded commands it understands 314 instead of 250, and mistakes 6 for another command.

## Privacy

- Camera pictures and sound are processed in memory. They are never saved.
- Without an OpenAI key, Knight sends nothing you say anywhere. If you ask it to search for something, your browser does that.
- The page that sees the camera cannot reach the internet. That also stops the usage statistics that MediaPipe, the hand tracking library, would otherwise send to Google.
- With an OpenAI key, sound and text go to OpenAI in two cases: while you dictate in Hindi or Gujarati, and when you called Knight and it did not understand. Camera pictures never do.
- Settings, Knight's recorded answers and a log are in `%LOCALAPPDATA%\Project Knight`. The log holds measurements, such as pictures per second and how long a command took. What you say or type is not written to it.

## Limits

- Windows does not let programs like this one control its sign-in screen, its permission prompts, or programs that run as administrator. Use the real mouse there.
- Tracking gets worse in the dark, with gloves, and when your hands cover each other. In the dark many webcams also halve their frame rate, and then the hands move less smoothly. Knight tells you when that happens. A lamp in front of you helps most.
- Without a key, Knight understands English only. Other people talking and strong accents still lead to mistakes.
- Another program that keeps the graphics card busy costs pictures. Next to a Blender render, Knight dropped to 47 a second.
- Atoms are drawn to be understood, not to scale. The lab says where a model simplifies.

## Develop

| Where | What |
|---|---|
| `knight/` | The Windows program in Python: window, mouse and keyboard, conversation, setup |
| `knight/voice/` | A process of its own that listens and speaks |
| `web/src/` | Everything you see, in TypeScript: tracking, armour, helmet, element lab |
| `app/` | The finished page. `web/` builds it and the program shows it. |
| `vendor/` | Microsoft's signed libraries for the browser view |

How it fits together, and why: **[docs/architecture.md](docs/architecture.md)**

The page, with [Node.js 24 or newer](https://nodejs.org/):

```powershell
cd web
npm ci
npm run dev        # the interface in a browser, http://localhost:5317
npm test           # hand model, gestures, pointer, layout of the helmet
npm run build      # writes app/
```

The program:

```powershell
pip install --require-hashes -r requirements.txt
pip install pytest ruff
pytest
python -m knight --dry --camera hands.mjpeg --microphone talk.wav
```

`--dry` runs the whole program silently and without touching the mouse, the keyboard or other programs. It writes down what it would have done. `--camera` and `--microphone` replace the devices with recordings.

## Credits

The gauntlets were modelled for Knight in Blender. Hand tracking builds on MediaPipe, hearing on Parakeet and Silero, speaking on Kokoro, and drawing on Three.js. Everything Knight uses, with sources and licences, is listed in **[CREDITS.md](CREDITS.md)**.

This is a personal project. It is not connected to any film or its makers.

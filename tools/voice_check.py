"""Speaks every kind of command with a synthetic voice, listens to it, and checks that Knight understands.

    python -m tools.voice_check [VOICE.bin]

Needs the voice models (see README). The spoken sentences are kept for the next run. A synthetic speaker is easier to
understand than a person across a room, so this finds mistakes in the chain. It does not measure how well Knight
understands you.
"""

from __future__ import annotations

import sys
import time
from pathlib import Path

import numpy as np

from knight.commands import Command, called, parse
from knight.paths import DATA, MODELS
from knight.voice.hearing import RATE, Ears
from knight.voice.speaking import RATE as SPOKEN
from knight.voice.speaking import Mouth

PHRASES: list[tuple[str, Command]] = [
    ("suit up", Command("suit", "on")), ("take off the armour", Command("suit", "off")), ("stealth finish", Command("finish", "stealth")),
    ("make it red and gold", Command("finish", "crimson")), ("hologram view", Command("view", "hologram")),
    ("vision mode", Command("view", "vision")), ("take control", Command("control", "on")), ("release control", Command("control", "off")),
    ("fire", Command("fire")), ("show me gold", Command("element", "gold")), ("show me uranium", Command("element", "uranium")),
    ("open the periodic table", Command("view", "elements")), ("what is oxygen", Command("element", "oxygen")),
    ("open Spotify", Command("open", "spotify")), ("open Notepad", Command("open", "notepad")), ("launch Chrome", Command("open", "chrome")),
    ("search for the weather in Surat", Command("search", "web:the weather in Surat")),
    ("search YouTube for piano music", Command("search", "youtube:piano music")), ("scroll down", Command("scroll", "down")),
    ("scroll up three times", Command("scroll", "up", 3)), ("double click", Command("click", "double")), ("undo that", Command("keys", "ctrl+z")),
    ("press control shift T", Command("keys", "ctrl+shift+t")), ("next tab", Command("keys", "ctrl+tab")),
    ("close this window", Command("front", "close")), ("minimize the window", Command("front", "minimize")),
    ("volume up", Command("volume", "up", 10)), ("set the volume to thirty percent", Command("volume", "to", 30)),
    ("pause the music", Command("keys", "play")), ("take a screenshot", Command("keys", "win+print screen")),
    ("what time is it?", Command("time")), ("what do you see?", Command("see")), ("how many fingers am I holding up?", Command("fingers")),
    ("status report", Command("status")), ("what can you do?", Command("help")), ("take dictation", Command("dictation", "on")),
    ("type hello world", Command("type", "Hello world.")), ("go to sleep", Command("sleep")), ("camera off", Command("camera", "off")),
    ("goodbye", Command("quit")),
]  # fmt: skip


def person(sound: np.ndarray, noise: float = 0.002) -> np.ndarray:
    """The voice at the rate of the microphone, with a little noise and silence around it."""
    n = int(len(sound) * RATE / SPOKEN)
    low = np.convolve(sound, np.ones(2) / 2, "same")
    heard = np.interp(np.arange(n) * SPOKEN / RATE, np.arange(len(low)), low)
    heard = np.concatenate([np.zeros(RATE // 2), heard, np.zeros(RATE)])
    return (heard + np.random.default_rng(n).normal(0, noise, len(heard))).astype(np.float32)


def same(a: Command, b: Command) -> bool:
    plain = lambda v: "".join(c for c in v.lower() if c.isalnum())  # noqa: E731
    return a.name == b.name and a.count == b.count and plain(a.value) == plain(b.value)


def main() -> int:
    sys.stdout.reconfigure(encoding="utf8")  # type: ignore[union-attr]
    voice = Path(sys.argv[1]) if len(sys.argv) > 1 else MODELS / "speaking" / "bm_george.bin"
    ears = Ears(MODELS / "hearing")
    mouth = Mouth(MODELS / "speaking", DATA / "check" / voice.stem)
    mouth.style = np.fromfile(voice, np.float32).reshape(-1, 1, 256)
    mouth.fixed = {f"Knight, {said}" for said, _ in PHRASES}
    wrong, spent, length = 0, 0.0, 0.0
    for said, wanted in PHRASES:
        spoken = np.frombuffer(mouth.sentence(f"Knight, {said}"), "<i2").astype(np.float32) / 32768
        sound = person(spoken)
        started = time.perf_counter()
        heard = [h for h in ears.feed(sound) if h.stage in ("pause", "final")]
        spent, length = spent + time.perf_counter() - started, length + len(sound) / RATE
        understood = [parse(rest) for h in heard if (rest := called(h.text)) is not None]
        if not any(len(u) == 1 and same(u[0], wanted) for u in understood):
            wrong += 1
            print(f"  {said!r} was heard as {[h.text for h in heard]}")
    print(f"{len(PHRASES) - wrong} of {len(PHRASES)} understood, {spent / length:.2f} s of work per second of sound")
    return 1 if wrong else 0


if __name__ == "__main__":
    sys.exit(main())

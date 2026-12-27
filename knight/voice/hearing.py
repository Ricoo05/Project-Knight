"""Finds speech in the sound of the microphone and writes it down. Everything happens on this computer."""

from __future__ import annotations

import collections
import time
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np
import numpy.typing as npt
import onnx_asr
import onnxruntime as ort

from ..commands import BY_SOUND, NAMED, understood
from .bias import Commands

RATE = 16000
BLOCK = 512
_SECOND = RATE / BLOCK

Sound = npt.NDArray[np.float32]


@dataclass(frozen=True)
class Heard:
    text: str
    #: `running` while somebody talks, `pause` at a short silence, `final` at a long one.
    stage: str
    sound: Sound
    #: Which utterance this is about.
    number: int
    #: Seconds it took to write down, and seconds of sound that were waiting to be heard.
    took: float = 0.0
    waiting: float = 0.0
    #: The command that was probably meant, when the text makes no sense.
    guess: str = ""


def options(threads: int) -> ort.SessionOptions:
    o = ort.SessionOptions()
    o.intra_op_num_threads = threads
    o.inter_op_num_threads = 1
    # Waiting threads would otherwise burn a processor core that the picture needs.
    o.add_session_config_entry("session.intra_op.allow_spinning", "0")
    return o


class Detector:
    """Silero: how likely is it that somebody is speaking in this 32 ms block?"""

    def __init__(self, path: Path) -> None:
        self.session = ort.InferenceSession(str(path), options(1), providers=["CPUExecutionProvider"])
        self.rate = np.array(RATE, np.int64)
        self.reset()

    def reset(self) -> None:
        self.state = np.zeros((2, 1, 128), np.float32)
        self.before = np.zeros(64, np.float32)

    def __call__(self, block: Sound) -> float:
        sound = np.concatenate([self.before, block])[None]
        self.before = block[-64:]
        chance, self.state = self.session.run(None, {"input": sound, "state": self.state, "sr": self.rate})
        return float(np.asarray(chance)[0, 0])


def level(block: Sound) -> float:
    """Loudness in decibels. Full scale is about 0."""
    return float(10 * np.log10(np.mean(np.square(block)) + 1e-9))


class Segments:
    """Cuts the stream into utterances. Knows nothing about words.

    In a real room it is never quiet: there is a fan, a television, somebody else. So the end of a sentence is not the
    moment when nobody speaks any more, but the moment when the voice that was heard is gone. Whoever talks to the
    computer is clearly louder than the rest.
    """

    START, END = 0.5, 0.32
    #: Decibels below the loudest part of the utterance that are not this voice any more.
    BELOW = 13.0
    #: Decibels above the usual noise of the room where a voice begins.
    ABOVE = 5.0
    PAUSE, FINAL = round(0.26 * _SECOND), round(0.7 * _SECOND)
    BEFORE = round(0.35 * _SECOND)
    RUNNING = round(0.55 * _SECOND)
    LONGEST = round(16 * _SECOND)

    def __init__(self) -> None:
        self.early: collections.deque[Sound] = collections.deque(maxlen=self.BEFORE)
        self.number = 0
        #: Noise of the room.
        self.floor = -90.0
        self.reset()

    def reset(self) -> None:
        self._begin([])
        self.loud = 0
        self.early.clear()

    def _begin(self, blocks: list[Sound]) -> None:
        self.blocks = blocks
        self.number += 1
        self.quiet = self.since = self.cut = 0
        self.paused = False
        self.peak = -90.0
        self.now = max(map(level, blocks), default=-90.0)

    def drop(self, number: int) -> None:
        """This utterance was understood at its last pause. What was said after the pause begins a new one."""
        if number != self.number or not self.blocks:
            return
        after = self.blocks[self.cut :]
        if self.quiet < len(after):
            quiet, peak = self.quiet, self.peak
            self._begin(after)
            self.quiet, self.peak = quiet, peak
        else:
            self.reset()

    @property
    def speaking(self) -> bool:
        return bool(self.blocks)

    def feed(self, block: Sound, chance: float) -> str:
        """Returns `running`, `pause`, `final`, or nothing."""
        now = level(block)
        # Syllables come and go. What counts is the loudest moment of the last tenth of a second.
        self.now = max(now, self.now - 3.0)
        if not self.blocks:
            self.early.append(block)
            self.floor += (now - self.floor) * (0.2 if now < self.floor else 0.01)
            self.loud = self.loud + 1 if chance >= self.START and self.now > self.floor + self.ABOVE else 0
            if self.loud < 3:
                return ""
            self._begin(list(self.early))
            return ""
        self.blocks.append(block)
        self.since += 1
        self.peak = max(self.now, self.peak - 0.06)
        if chance >= self.END and self.now > self.peak - self.BELOW:
            self.quiet = 0
            self.paused = False
        else:
            self.quiet += 1
        if self.quiet >= self.FINAL or len(self.blocks) >= self.LONGEST:
            return "final"
        if self.quiet >= self.PAUSE and not self.paused:
            self.settle()
            return "pause"
        if self.since >= self.RUNNING and self.quiet < 3:
            self.since = 0
            return "running"
        return ""

    def settle(self) -> None:
        """Everything so far belongs together. If it is understood, only what follows begins something new."""
        self.paused = True
        self.since = 0
        self.cut = len(self.blocks)

    def sound(self) -> Sound:
        return np.concatenate(self.blocks)


class Ears:
    def __init__(self, folder: Path) -> None:
        self.detector = Detector(folder / "silero_vad.onnx")
        self.recogniser = onnx_asr.load_model(
            "nemo-parakeet-tdt-0.6b-v2",
            folder,
            quantization="int8",
            sess_options=options(4),
            providers=["CPUExecutionProvider"],
        )
        #: The networks themselves. The version of the package is fixed, so its inner names stay what they are.
        self.model: Any = self.recogniser.asr
        self.commands = Commands(self.model, BY_SOUND)
        self.segments = Segments()
        #: What the utterance said when it was last looked at, and how often it said that.
        self.said = (0, "", 0)
        self.rest: Sound = np.zeros(0, np.float32)
        # The first run plans the memory and is slow.
        self.write_down(np.zeros(RATE, np.float32))
        self.commands.nearest(np.zeros((25, 1024), np.float32), [0], 0)

    def write_down(self, sound: Sound, whole: bool = True) -> tuple[str, str]:
        """The words, and the command they were probably meant to be if they make no sense."""
        model = self.model
        encoded, frames = model._encode(*model._preprocessor(sound[None], np.array([len(sound)], np.int64)))
        encoded = encoded[:, : frames[0]]
        pieces = list(next(iter(model._decoding(encoded, frames)))[0])
        text = "".join(model._vocab[p] for p in pieces).strip()
        if not whole or not text or understood(text):
            return text, ""
        name = self.commands.name(pieces, NAMED)
        guess = self.commands.nearest(encoded[0], pieces, name)
        return text, f"Knight, {guess}" if guess and name else guess

    def feed(self, sound: Sound) -> Iterator[Heard]:
        """Nothing is ever skipped, except the words while somebody still talks when this computer falls behind."""
        sound = np.concatenate([self.rest, sound])
        whole = len(sound) // BLOCK * BLOCK
        self.rest = sound[whole:]
        for i in range(0, whole, BLOCK):
            block = sound[i : i + BLOCK]
            event = self.segments.feed(block, self.detector(block))
            behind = whole - i > 8 * BLOCK
            if event in ("pause", "final") or (event == "running" and not behind):
                clip, number = self.segments.sound(), self.segments.number
                begun = time.perf_counter()
                text, guess = self.write_down(clip, event != "running")
                if event == "running" and (event := self.settled(number, text)) != "running":
                    text, guess = self.write_down(clip)
                took = time.perf_counter() - begun
                if event == "final":
                    self.segments.reset()
                    self.detector.reset()
                yield Heard(text, event, clip, number, took, (whole - i) / RATE, guess)

    def settled(self, number: int, text: str) -> str:
        """Whatever goes on in the room: when no more words come, the sentence is over."""
        before, words, times = self.said
        plain = "".join(c for c in text.lower() if c.isalnum())
        times = times + 1 if plain and (number, plain) == (before, words) else 0
        self.said = (number, plain, times)
        if times == 1:
            self.segments.settle()
        return ("running", "pause", "running", "final")[min(times, 3)]

"""Finds speech in the sound of the microphone and writes it down. Everything happens on this computer."""

from __future__ import annotations

import collections
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import numpy.typing as npt
import onnx_asr
import onnxruntime as ort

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


class Segments:
    """Cuts the stream into utterances. Knows nothing about words."""

    START, END = 0.5, 0.32
    PAUSE, FINAL = round(0.26 * _SECOND), round(0.7 * _SECOND)
    BEFORE = round(0.35 * _SECOND)
    RUNNING = round(0.55 * _SECOND)
    LONGEST = round(22 * _SECOND)

    def __init__(self) -> None:
        self.early: collections.deque[Sound] = collections.deque(maxlen=self.BEFORE)
        self.number = 0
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

    def drop(self, number: int) -> None:
        """This utterance was understood at its last pause. What was said after the pause begins a new one."""
        if number != self.number or not self.blocks:
            return
        after = self.blocks[self.cut :]
        if self.quiet < len(after):
            quiet = self.quiet
            self._begin(after)
            self.quiet = quiet
        else:
            self.reset()

    @property
    def speaking(self) -> bool:
        return bool(self.blocks)

    def feed(self, block: Sound, chance: float) -> str:
        """Returns `running`, `pause`, `final`, or nothing."""
        if not self.blocks:
            self.early.append(block)
            self.loud = self.loud + 1 if chance >= self.START else 0
            if self.loud < 3:
                return ""
            self._begin(list(self.early))
            return ""
        self.blocks.append(block)
        self.since += 1
        if chance >= self.END:
            self.quiet = 0
            self.paused = False
        else:
            self.quiet += 1
        if self.quiet >= self.FINAL or len(self.blocks) >= self.LONGEST:
            return "final"
        if self.quiet >= self.PAUSE and not self.paused:
            self.paused = True
            self.since = 0
            self.cut = len(self.blocks)
            return "pause"
        if self.since >= self.RUNNING and self.quiet < 3:
            self.since = 0
            return "running"
        return ""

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
        self.segments = Segments()
        self.rest: Sound = np.zeros(0, np.float32)
        # The first run plans the memory and is slow.
        self.write_down(np.zeros(RATE, np.float32))

    def write_down(self, sound: Sound) -> str:
        return str(self.recogniser.recognize(sound, sample_rate=RATE)).strip()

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
                if event == "final":
                    self.segments.reset()
                    self.detector.reset()
                yield Heard(self.write_down(clip), event, clip, number)

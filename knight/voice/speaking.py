"""Knight's voice: Kokoro, with a British speaker."""

from __future__ import annotations

import hashlib
import json
import re
import threading
from collections.abc import Iterable, Iterator
from pathlib import Path

import numpy as np
import numpy.typing as npt
import onnxruntime as ort

from .hearing import options
from .phonemes import phonemes

RATE = 24000
SPEED = 1.06
#: Part of the names of stored lines. A change in the voice makes new files.
VERSION = "george-1"

Sound = npt.NDArray[np.float32]


def sentences(text: str) -> list[str]:
    """Short pieces, so that a long answer starts quickly. Very short ones stay with their neighbour."""
    parts: list[str] = []
    for s in re.findall(r"[^.!?]+(?:[.!?](?=\d)[^.!?]*)*[.!?]*\s*", text):
        if parts and (len(parts[-1]) < 14 or len(s.strip()) < 5):
            parts[-1] += s
        else:
            parts.append(s)
    return [p.strip() for p in parts if p.strip()]


def trim(sound: Sound, before: float = 0.02, after: float = 0.09) -> Sound:
    """Removes the silence around a sentence and evens out the loudness."""
    loud = np.flatnonzero(np.abs(sound) > 0.008)
    if not len(loud):
        return sound[:0]
    sound = sound[max(0, loud[0] - int(before * RATE)) : loud[-1] + int(after * RATE)].copy()
    edge = min(len(sound) // 2, int(0.012 * RATE))
    ramp = np.linspace(0, 1, edge, dtype=np.float32)
    sound[:edge] *= ramp
    sound[len(sound) - edge :] *= ramp[::-1]
    level = float(np.sqrt(np.mean(sound[np.abs(sound) > 0.01] ** 2))) if np.any(np.abs(sound) > 0.01) else 0.1
    gain = min(0.13 / level, 0.95 / float(np.abs(sound).max()))
    return np.asarray(sound * gain, np.float32)


class Mouth:
    def __init__(self, folder: Path, store: Path) -> None:
        self.session = ort.InferenceSession(str(folder / "kokoro.onnx"), options(3), providers=["CPUExecutionProvider"])
        self.style = np.fromfile(folder / "bm_george.bin", np.float32).reshape(-1, 1, 256)
        self.ids: dict[str, int] = json.loads((folder / "tokenizer.json").read_text("utf8"))["model"]["vocab"]
        self.store = store
        self.store.mkdir(parents=True, exist_ok=True)
        self.lock = threading.Lock()
        self.fixed: set[str] = set()

    def _file(self, sentence: str) -> Path:
        name = hashlib.sha1(f"{VERSION} {SPEED} {phonemes(sentence)}".encode()).hexdigest()[:20]
        return self.store / f"{name}.pcm"

    def has(self, sentence: str) -> bool:
        return self._file(sentence).is_file()

    def synthesise(self, sentence: str) -> Sound:
        ids = [self.ids[c] for c in phonemes(sentence) if c in self.ids][:500]
        if not ids:
            return np.zeros(0, np.float32)
        with self.lock:
            sound = self.session.run(
                None,
                {
                    "input_ids": np.array([[0, *ids, 0]], np.int64),
                    "style": self.style[min(len(ids), len(self.style) - 1)],
                    "speed": np.array([SPEED], np.float32),
                },
            )[0]
        return trim(np.asarray(sound, np.float32).reshape(-1))

    def sentence(self, sentence: str) -> bytes:
        """16 bit sound of one sentence. Only the fixed lines are kept on disk, never what somebody asked for."""
        file = self._file(sentence)
        if file.is_file():
            return file.read_bytes()
        sound = (self.synthesise(sentence) * 32767).astype("<i2").tobytes()
        if sentence in self.fixed:
            file.write_bytes(sound)
        return sound

    def prepare(self, lines: Iterable[str]) -> Iterator[None]:
        """Records the fixed lines ahead of time, one per step."""
        todo = [s for line in lines for s in sentences(line)]
        self.fixed.update(todo)
        wanted = {self._file(s).name for s in todo}
        for old in self.store.glob("*.pcm"):
            if old.name not in wanted:
                old.unlink()
        for s in todo:
            if not self.has(s):
                self.sentence(s)
                yield

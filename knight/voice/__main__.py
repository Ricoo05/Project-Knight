"""The voice process: `python -m knight.voice MODELS STORE`. Talks to the window over its standard input and output.

With `--prepare` it records the fixed lines instead, prints its progress, and ends. The setup does this once.
"""

from __future__ import annotations

import queue
import sys
import threading
from collections.abc import Callable
from pathlib import Path

import numpy as np

from .hearing import BLOCK, Ears
from .hearing import RATE as HEARD
from .speaking import RATE, Mouth, sentences
from .wire import Message, read, write


class Process:
    def __init__(self, models: Path, store: Path) -> None:
        self.models = models
        self.store = store
        self.out = sys.stdout.buffer
        self.sending = threading.Lock()
        self.sound: queue.SimpleQueue[bytes] = queue.SimpleQueue()
        #: The newest utterance that needs no more attention.
        self.dropped = 0
        self.lines: queue.SimpleQueue[tuple[int, str]] = queue.SimpleQueue()
        self.newest = 0
        self.fixed: list[str] = []
        self.clips = False
        self.busy = False

    def send(self, message: Message, payload: bytes = b"") -> None:
        with self.sending:
            write(self.out, message, payload)

    def run(self) -> None:
        threading.Thread(target=self.guarded(self.hear), daemon=True).start()
        threading.Thread(target=self.guarded(self.speak), daemon=True).start()
        while (received := read(sys.stdin.buffer)) is not None:
            message, payload = received
            kind = message["type"]
            if kind == "sound":
                self.sound.put(payload)
            elif kind == "drop":
                self.dropped = message["number"]
            elif kind == "say":
                self.newest = message["id"]
                self.lines.put((message["id"], message["text"]))
            elif kind == "hush":
                self.newest = message["id"]
            elif kind == "lines":
                self.fixed = message["lines"]
            elif kind == "clips":
                self.clips = message["on"]

    def guarded(self, work: Callable[[], None]) -> Callable[[], None]:
        def run() -> None:
            try:
                work()
            except BrokenPipeError:
                pass
            except Exception as e:
                self.send({"type": "failed", "detail": f"{type(e).__name__}: {e}"})
                raise

        return run

    def hear(self) -> None:
        ears = Ears(self.models / "hearing")
        self.send({"type": "ready", "part": "hearing"})
        while True:
            # Everything that arrived while the last sentence was written down is dealt with at once.
            parts = [self.sound.get()]
            while not self.sound.empty():
                parts.append(self.sound.get())
            ears.segments.drop(self.dropped)
            sound = np.frombuffer(b"".join(parts), "<i2").astype(np.float32) / np.float32(32768)
            for heard in ears.feed(sound):
                ears.segments.drop(self.dropped)
                if heard.number <= self.dropped:
                    continue
                clip = (heard.sound * 32767).astype("<i2").tobytes() if self.clips and heard.stage == "final" else b""
                self.send(
                    {
                        "type": "heard",
                        "stage": heard.stage,
                        "text": heard.text,
                        "guess": heard.guess,
                        "number": heard.number,
                        "took": round(heard.took, 3),
                        "waiting": round(heard.waiting + self.sound.qsize() * BLOCK / HEARD, 3),
                        "length": round(len(heard.sound) / HEARD, 2),
                    },
                    clip,
                )
            self.busy = ears.segments.speaking

    def speak(self) -> None:
        mouth = Mouth(self.models / "speaking", self.store)
        self.send({"type": "ready", "part": "speaking"})
        practice = None
        while True:
            try:
                number, text = self.lines.get(timeout=0.4)
            except queue.Empty:
                if practice is None and self.fixed:
                    practice = mouth.prepare(self.fixed)
                if practice is not None and not self.busy:
                    next(practice, None)
                continue
            if self.fixed:
                mouth.fixed.update(s for line in self.fixed for s in sentences(line))
            parts = sentences(text)
            for i, part in enumerate(parts):
                if number != self.newest:
                    break
                sound = mouth.sentence(part)
                if number == self.newest:
                    self.send({"type": "speech", "id": number, "rate": RATE, "last": i == len(parts) - 1}, sound)


def prepare(models: Path, store: Path) -> None:
    from ..replies import Lines

    mouth, lines = Mouth(models / "speaking", store), Lines().all()
    todo = sum(not mouth.has(s) for line in lines for s in sentences(line))
    for i, _ in enumerate(mouth.prepare(lines)):
        print(f"{i + 1}/{todo}", flush=True)


def main() -> None:
    models, store = Path(sys.argv[1]), Path(sys.argv[2])
    if "--prepare" in sys.argv:
        prepare(models, store)
        return
    Process(models, store).run()


if __name__ == "__main__":
    main()

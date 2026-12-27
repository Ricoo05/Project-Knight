"""The window's side of the voice process: starts it, feeds it, and survives its end."""

from __future__ import annotations

import logging
import subprocess
import sys
import threading
import time
from collections.abc import Callable
from pathlib import Path

from ..paths import DATA, MODELS, ROOT
from .models import missing
from .wire import Message, read, write

log = logging.getLogger("knight.voice")

Receiver = Callable[[Message, bytes], None]


class Voice:
    """`receive` is called from another thread."""

    TRIES = 3

    def __init__(self, receive: Receiver, enabled: bool = True, models: Path = MODELS) -> None:
        self.receive = receive
        self.models = models
        self.available = enabled and not missing(models)
        self.process: subprocess.Popen[bytes] | None = None
        self.lines: list[str] = []
        self.clips = False
        self._number = 0
        self._failures = 0
        self._closing = False
        self._sending = threading.Lock()

    def start(self, lines: list[str]) -> None:
        if not self.available or self.process:
            return
        self.lines = lines
        self._launch()

    def _launch(self) -> None:
        store = DATA / "speech"
        self.process = p = subprocess.Popen(
            [sys.executable, "-m", "knight.voice", str(self.models), str(store)],
            cwd=ROOT,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            # Somebody is waiting for the answer, whatever else this computer is doing.
            creationflags=subprocess.CREATE_NO_WINDOW | subprocess.ABOVE_NORMAL_PRIORITY_CLASS,
        )
        threading.Thread(target=self._listen, args=(p,), daemon=True).start()
        threading.Thread(target=self._complain, args=(p,), daemon=True).start()
        self._send({"type": "lines", "lines": self.lines})
        self._send({"type": "clips", "on": self.clips})

    def _listen(self, p: subprocess.Popen[bytes]) -> None:
        assert p.stdout
        while (received := read(p.stdout)) is not None:
            self.receive(*received)
        if self._closing:
            return
        self._failures += 1
        log.error("the voice process ended (%s)", p.wait())
        if self._failures < self.TRIES:
            time.sleep(self._failures)
            self._launch()
        else:
            self.available = False
            self.receive({"type": "gone"}, b"")

    def _complain(self, p: subprocess.Popen[bytes]) -> None:
        assert p.stderr
        for line in p.stderr:
            log.warning("%s", line.decode(errors="replace").rstrip())

    def _send(self, message: Message, payload: bytes = b"") -> None:
        p = self.process
        if p and p.stdin:
            try:
                with self._sending:
                    write(p.stdin, message, payload)
            except OSError:
                pass  # It just ended. `_listen` starts it again.

    def hear(self, sound: bytes) -> None:
        self._send({"type": "sound"}, sound)

    def drop(self, number: int) -> None:
        """This utterance has been dealt with. Nothing more about it is needed."""
        self._send({"type": "drop", "number": number})

    def say(self, text: str) -> int:
        self._number += 1
        self._send({"type": "say", "id": self._number, "text": text})
        return self._number

    def hush(self) -> None:
        self._number += 1
        self._send({"type": "hush", "id": self._number})

    def keep_clips(self, on: bool) -> None:
        """Asks for the sound of finished sentences, for dictation in other languages."""
        if on != self.clips:
            self.clips = on
            self._send({"type": "clips", "on": on})

    def close(self) -> None:
        self._closing = True
        if self.process:
            if self.process.stdin:
                self.process.stdin.close()
            try:
                self.process.wait(1.5)
            except subprocess.TimeoutExpired:
                self.process.kill()

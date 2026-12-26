"""Decides when a hand may move the mouse. Every rule errs on the side of letting go.

This module knows nothing about cameras or windows. It only sees heartbeats from the page and a clock, so the
tests can walk through every way in which things go wrong.
"""

from __future__ import annotations

import math
import time
from collections.abc import Callable

from .keys import VK, Hands

#: The page reports about seven times a second. Silence for this long means it hangs or is gone.
SILENCE = 0.62
#: No hand in view for this long ends control.
AWAY = 2.0
#: A dragged thing is dropped when the hand was not seen for this long.
DRAG = 0.23
#: Movement only counts while a hand was just seen.
FRESH = 0.35
#: Two clicks closer together than this are one that trembled.
DEBOUNCE = 0.115


class Guard:
    def __init__(self, hands: Hands, stopped: Callable[[str], None], clock: Callable[[], float] = time.monotonic) -> None:
        self.hands = hands
        self.stopped = stopped
        self.clock = clock
        self.armed = False
        self.dragging = False
        self._beat = self._seen = self._clicked = -math.inf

    def beat(self, hands: int) -> None:
        now = self.clock()
        self._beat = now
        if hands > 0:
            self._seen = now

    @property
    def sees(self) -> bool:
        """A hand is in view right now, and the page is alive."""
        now = self.clock()
        return now - self._beat <= SILENCE and now - self._seen <= FRESH

    @property
    def away(self) -> float:
        """Seconds since a hand was in view."""
        return self.clock() - self._seen

    def arm(self) -> bool:
        """Starts control, if a hand is in view right now."""
        self.armed = self.sees
        return self.armed

    def stop(self, why: str) -> None:
        self.release()
        if self.armed:
            self.armed = False
            self.stopped(why)

    def release(self) -> None:
        if self.dragging:
            self.dragging = False
            self.hands.release()

    def watch(self) -> None:
        """Called many times a second, no matter what the page does."""
        now = self.clock()
        if self.armed:
            if self.hands.output.held(VK["escape"]):
                self.stop("escape")
            elif now - self._beat > SILENCE:
                self.stop("silence")
            elif now - self._seen > AWAY:
                self.stop("away")
        if self.dragging and now - self._seen > DRAG:
            self.release()

    @property
    def ready(self) -> bool:
        return self.armed and self.clock() - self._seen < FRESH

    def _done(self, worked: bool) -> None:
        # Sign-in screens and programs that run as administrator refuse input.
        if not worked:
            self.stop("refused")

    def move(self, x: float, y: float) -> None:
        if self.ready and math.isfinite(x) and math.isfinite(y):
            self._done(self.hands.move(x, y))

    def click(self, right: bool = False) -> None:
        now = self.clock()
        if self.ready and not self.dragging and now - self._clicked > DEBOUNCE:
            self._clicked = now
            self._done(self.hands.click(right))

    def drag(self) -> None:
        if self.ready and not self.dragging:
            self.dragging = True
            self._done(self.hands.press())

    def scroll(self, step: int) -> None:
        if self.ready and not self.dragging:
            self._done(self.hands.scroll(1 if step > 0 else -1))

    def zoom(self, step: int) -> None:
        if self.ready and not self.dragging:
            self._done(self.hands.zoom(1 if step > 0 else -1))

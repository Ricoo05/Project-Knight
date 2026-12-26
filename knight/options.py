"""Command line switches. Nobody needs them to use Knight; tests and developers do."""

from __future__ import annotations

import argparse
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class Options:
    camera: Path | None = None
    microphone: Path | None = None
    dry: bool = False
    debug: int = 0
    size: tuple[int, int] | None = None
    hidden: bool = False
    voice: bool = True


def _size(text: str) -> tuple[int, int]:
    w, h = text.lower().split("x")
    return int(w), int(h)


def parse(arguments: Sequence[str]) -> Options:
    p = argparse.ArgumentParser(prog="knight", description="Project Knight")
    p.add_argument("--camera", type=Path, metavar="FILE", help="use a recording (.mjpeg or .y4m) instead of the webcam")
    p.add_argument("--microphone", type=Path, metavar="FILE", help="use a recording (.wav) instead of the microphone")
    p.add_argument(
        "--dry", action="store_true", help="stay silent and do not touch the mouse, the keyboard or other programs"
    )
    p.add_argument("--debug", type=int, default=0, metavar="PORT", help="allow Chrome DevTools to connect on this port")
    p.add_argument("--size", type=_size, metavar="WxH", help="open a window of this size instead of a full one")
    p.add_argument("--hidden", action="store_true", help="keep the window off the screen")
    p.add_argument("--no-voice", dest="voice", action="store_false", help="start without the voice")
    return Options(**vars(p.parse_args(arguments)))

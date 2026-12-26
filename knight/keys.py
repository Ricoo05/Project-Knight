"""Mouse and keyboard events for Windows, sent with SendInput."""

from __future__ import annotations

import ctypes as C
import logging
from collections.abc import Iterable, Sequence
from typing import Any, Protocol

log = logging.getLogger("knight.keys")

MOUSE_MOVE = 0x0001
MOUSE_ABSOLUTE = 0x8000
LEFT = (0x0002, 0x0004)
RIGHT = (0x0008, 0x0010)
WHEEL = 0x0800
KEY_EXTENDED = 0x0001
KEY_UP = 0x0002
KEY_UNICODE = 0x0004

VK = {
    "backspace": 0x08, "tab": 0x09, "enter": 0x0D, "shift": 0x10, "ctrl": 0x11, "alt": 0x12, "escape": 0x1B,
    "space": 0x20, "page up": 0x21, "page down": 0x22, "end": 0x23, "home": 0x24, "left": 0x25, "up": 0x26,
    "right": 0x27, "down": 0x28, "print screen": 0x2C, "insert": 0x2D, "delete": 0x2E, "win": 0x5B,
    "mute": 0xAD, "volume down": 0xAE, "volume up": 0xAF, "next track": 0xB0, "previous track": 0xB1,
    "play": 0xB3, ";": 0xBA, "=": 0xBB, ",": 0xBC, "-": 0xBD, ".": 0xBE, "/": 0xBF, "`": 0xC0, "[": 0xDB,
    "\\": 0xDC, "]": 0xDD, "'": 0xDE,
}  # fmt: skip
VK.update({f"f{n}": 0x6F + n for n in range(1, 13)})
EXTENDED = {VK[k] for k in ("page up", "page down", "end", "home", "left", "up", "right", "down", "insert", "delete", "win", "print screen", "mute", "volume down", "volume up", "next track", "previous track", "play")}  # fmt: skip


def code(name: str) -> int:
    """The virtual key code of a named key, a letter or a digit."""
    if name in VK:
        return VK[name]
    if len(name) == 1 and (name.isascii() and name.isalnum()):
        return ord(name.upper())
    raise KeyError(name)


class _Mouse(C.Structure):
    _fields_ = [("dx", C.c_long), ("dy", C.c_long), ("data", C.c_ulong), ("flags", C.c_ulong), ("time", C.c_ulong), ("extra", C.c_size_t)]  # fmt: skip


class _Key(C.Structure):
    _fields_ = [("vk", C.c_ushort), ("scan", C.c_ushort), ("flags", C.c_ulong), ("time", C.c_ulong), ("extra", C.c_size_t)]  # fmt: skip


class _Body(C.Union):
    _fields_ = [("mouse", _Mouse), ("key", _Key)]


class Event(C.Structure):
    _fields_ = [("type", C.c_ulong), ("body", _Body)]


def mouse_event(flags: int, x: int = 0, y: int = 0, data: int = 0) -> Event:
    return Event(0, _Body(mouse=_Mouse(x, y, data & 0xFFFFFFFF, flags, 0, 0)))


def key_event(vk: int, up: bool = False, scan: int = 0, unicode: bool = False) -> Event:
    flags = (KEY_UP if up else 0) | (KEY_UNICODE if unicode else 0) | (KEY_EXTENDED if vk in EXTENDED else 0)
    return Event(1, _Body(key=_Key(vk, scan, flags, 0, 0)))


def combination(names: Sequence[str]) -> list[Event]:
    """Presses keys in order and releases them in reverse."""
    codes = [code(n) for n in names]
    return [key_event(c) for c in codes] + [key_event(c, up=True) for c in reversed(codes)]


def typed(text: str) -> list[Event]:
    """Events that type any text, in any script, without the clipboard."""
    events: list[Event] = []
    for char in text.replace("\r\n", "\n"):
        if char in "\n\t":
            vk = VK["enter"] if char == "\n" else VK["tab"]
            events += [key_event(vk), key_event(vk, up=True)]
            continue
        units = char.encode("utf-16-le")
        for i in range(0, len(units), 2):
            unit = int.from_bytes(units[i : i + 2], "little")
            events += [key_event(0, scan=unit, unicode=True), key_event(0, up=True, scan=unit, unicode=True)]
    return events


class Output(Protocol):
    def send(self, events: Sequence[Event]) -> bool: ...
    def held(self, vk: int) -> bool: ...


class Windows:
    """The real thing."""

    def __init__(self) -> None:
        self.user: Any = C.WinDLL("user32", use_last_error=True)
        self.user.GetAsyncKeyState.restype = C.c_short

    def send(self, events: Sequence[Event]) -> bool:
        if not events:
            return True
        for vk_event in events:
            if vk_event.type == 1 and vk_event.body.key.vk and not vk_event.body.key.scan:
                vk_event.body.key.scan = self.user.MapVirtualKeyW(vk_event.body.key.vk, 0)
        # Long texts go in pieces, so that slow programs keep up.
        for i in range(0, len(events), 48):
            part = events[i : i + 48]
            batch = (Event * len(part))(*part)
            if self.user.SendInput(len(part), C.byref(batch), C.sizeof(Event)) != len(part):
                return False
        return True

    def held(self, vk: int) -> bool:
        return bool(self.user.GetAsyncKeyState(vk) < 0)


class Recorder:
    """Stands in for Windows in tests: remembers everything, touches nothing."""

    def __init__(self) -> None:
        self.events: list[tuple[Any, ...]] = []
        self.down: set[int] = set()
        self.works = True

    def send(self, events: Iterable[Event]) -> bool:
        if not self.works:
            return False
        for e in events:
            if e.type == 0:
                m = e.body.mouse
                self.events.append(("mouse", m.flags, m.dx, m.dy, C.c_long(m.data).value))
            else:
                k = e.body.key
                self.events.append(("key", k.vk, k.scan, k.flags))
            if e.type or not e.body.mouse.flags & MOUSE_MOVE:
                log.debug("input %s", self.events[-1])
        return True

    def held(self, vk: int) -> bool:
        return vk in self.down


class Hands:
    """What Knight can do to the mouse and keyboard."""

    def __init__(self, output: Output) -> None:
        self.output = output

    def move(self, x: float, y: float) -> bool:
        """To a place on the main screen, both 0 to 1."""
        at = [round(min(1.0, max(0.0, v)) * 65535) for v in (x, y)]
        return self.output.send([mouse_event(MOUSE_MOVE | MOUSE_ABSOLUTE, *at)])

    def click(self, right: bool = False, times: int = 1) -> bool:
        down, up = RIGHT if right else LEFT
        return self.output.send([mouse_event(f) for _ in range(times) for f in (down, up)])

    def press(self) -> bool:
        return self.output.send([mouse_event(LEFT[0])])

    def release(self) -> bool:
        return self.output.send([mouse_event(LEFT[1])])

    def scroll(self, steps: int) -> bool:
        return self.output.send([mouse_event(WHEEL, data=120 if steps > 0 else -120) for _ in range(abs(steps))])

    def zoom(self, steps: int) -> bool:
        # Somebody who holds Ctrl right now would have it released underneath them.
        if self.output.held(VK["ctrl"]):
            return True
        wheel = [mouse_event(WHEEL, data=120 if steps > 0 else -120) for _ in range(abs(steps))]
        return self.output.send([key_event(VK["ctrl"]), *wheel, key_event(VK["ctrl"], up=True)])

    def keys(self, *names: str) -> bool:
        return self.output.send(combination(names))

    def type(self, text: str) -> bool:
        return self.output.send(typed(text))

    def erase(self, characters: int) -> bool:
        return self.output.send([e for _ in range(characters) for e in combination(["backspace"])])

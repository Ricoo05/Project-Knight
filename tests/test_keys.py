from __future__ import annotations

import ctypes

import pytest

from knight.keys import KEY_UNICODE, KEY_UP, VK, Event, Hands, Recorder, code, combination


def test_layout_matches_windows() -> None:
    assert ctypes.sizeof(Event) == 40


def test_combination_releases_in_reverse() -> None:
    out = [(e.body.key.vk, bool(e.body.key.flags & KEY_UP)) for e in combination(["ctrl", "shift", "t"])]
    ctrl, shift, t = VK["ctrl"], VK["shift"], ord("T")
    assert out == [(ctrl, False), (shift, False), (t, False), (t, True), (shift, True), (ctrl, True)]


def test_unknown_keys_are_refused() -> None:
    with pytest.raises(KeyError):
        code("any key")


@pytest.mark.parametrize("text", ["Hello, world.", "नमस्ते", "કેમ છો", "5 € 🙂"])
def test_types_every_script(text: str) -> None:
    out = Recorder()
    Hands(out).type(text)
    units = [scan for kind, _, scan, flags in out.events if kind == "key" and flags == KEY_UNICODE]
    assert b"".join(u.to_bytes(2, "little") for u in units).decode("utf-16-le") == text


def test_line_breaks_are_real_keys() -> None:
    out = Recorder()
    Hands(out).type("a\r\nb")
    assert ("key", VK["enter"], 0, 0) in out.events

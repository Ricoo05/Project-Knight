from __future__ import annotations

import datetime as dt
import uuid

import pytest

from knight import replies, vault
from knight.desk import Desk, best
from knight.keys import VK, Hands, Recorder

APPS = ["Google Chrome", "Notepad", "Notepad++", "Visual Studio Code", "Visual Studio Installer", "Spotify", "Steam", "Steam Uninstaller",
        "Word", "WordPad", "Blender 4.4", "Blender 5.3", "Calculator", "Command Prompt", "Paint", "OBS Studio", "Epic Games Launcher"]  # fmt: skip


@pytest.mark.parametrize(
    ("said", "name"),
    [("chrome", "Google Chrome"), ("notepad", "Notepad"), ("vs code", "Visual Studio Code"), ("spotify", "Spotify"), ("spotifi", "Spotify"), ("steam", "Steam"), ("word", "Word"), ("blender", "Blender 4.4"), ("obs", "OBS Studio"), ("epic games", "Epic Games Launcher"), ("calculater", "Calculator"), ("photoshop", None), ("x", None)],
)  # fmt: skip
def test_finds_programs(said: str, name: str | None) -> None:
    assert best(said, APPS) == name


@pytest.fixture
def desk() -> Desk:
    return Desk(Hands(Recorder()), pid=0, dry=True, apps={a: a.replace(" ", "") for a in APPS})


def test_opens(desk: Desk) -> None:
    assert desk.open("spotify") == "Spotify"
    assert desk.open("my downloads") == "Downloads"
    assert desk.open("youtube") == "Youtube"
    assert desk.open("a unicorn") is None
    assert desk.started == ["shell:AppsFolder\\Spotify", "shell:Downloads", "https://youtube.com"]


def test_search_is_escaped(desk: Desk) -> None:
    desk.search("web", "salt & pepper? 100%")
    assert desk.started == ["https://www.google.com/search?q=salt+%26+pepper%3F+100%25"]


@pytest.mark.parametrize("address", ["file:///c:/", "javascript:alert(1)", "cmd.exe /c", "a b.com", "\\\\server\\share"])
def test_only_opens_addresses(desk: Desk, address: str) -> None:
    assert not desk.site(address) and desk.started == []


def test_volume(desk: Desk) -> None:
    desk.volume("to", 30)
    pressed = [e[1] for e in desk.hands.output.events if not e[3] & 2]  # type: ignore[attr-defined]
    assert pressed == [VK["volume down"]] * 50 + [VK["volume up"]] * 15


def test_what_knight_says() -> None:
    lines = replies.Lines()
    now = dt.datetime(2026, 12, 27, 21, 5)
    assert replies.clock(now) == "It is 9:05."
    assert replies.date(now) == "It is Sunday, the 27th of December."
    assert replies.power(12, False) == "Battery at 12%. You may want to plug it in."
    assert replies.power(None, False) == "This computer has no battery."
    scene = {"live": True, "face": True, "hands": [{"side": "right", "sign": "Open palm", "fingers": 5, "distance": 0.54}], "objects": ["cup", "person", "book", "book"], "fps": 59.8, "inference": 21.3}  # fmt: skip
    assert replies.see(scene, lines) == "I see you, an open palm on your right hand, a cup and 2 books."
    assert replies.fingers(scene, lines) == "5."
    assert replies.distance(scene, lines) == "Your hand is 54 centimetres from the camera."
    assert (
        replies.status(scene, 80)
        == "All systems are running. 60 pictures a second, 21 milliseconds to read a hand. Battery at 80%."
    )
    empty = {"live": True, "face": False, "hands": [], "objects": []}
    assert replies.see(empty, lines) == "Nothing I recognise, I'm afraid."
    assert replies.fingers(empty, lines) == "I can't see a hand at the moment."


def test_the_key_stays_in_windows() -> None:
    target = f"Project Knight/test {uuid.uuid4()}"
    assert vault.load(target) is None
    try:
        vault.store("not a real key", target)
        assert vault.load(target) == "not a real key"
    finally:
        vault.clear(target)
    assert vault.load(target) is None

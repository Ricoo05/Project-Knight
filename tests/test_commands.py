"""How people really say things."""

from __future__ import annotations

import pytest

from knight.commands import ELEMENTS, KNOWN, Command, Context, called, normal, parse, unaddressed


@pytest.mark.parametrize(
    ("said", "command"),
    [
        ("Suit up.", Command("suit", "on")),
        ("Put the suit on, please", Command("suit", "on")),
        ("take off the armour", Command("suit", "off")),
        ("Stealth finish.", Command("finish", "stealth")),
        ("Make it red and gold", Command("finish", "crimson")),
        ("Midnight blue finish", Command("finish", "midnight")),
        ("change the colour", Command("finish", "next")),
        ("Take control.", Command("control", "on")),
        ("can you take control of the mouse", None),
        ("Release the mouse", Command("control", "off")),
        ("Hologram", Command("view", "hologram")),
        ("show me the vision view", Command("view", "vision")),
        ("Show me how you see.", Command("view", "vision")),
        ("how can you see that", Command("view", "vision")),
        ("what can you see", Command("see")),
        ("open the periodic table", Command("view", "elements")),
        ("Show me gold.", Command("element", "gold")),
        ("What is aluminum?", Command("element", "aluminium")),
        ("Uranium", Command("element", "uranium")),
        ("Fire!", Command("fire")),
        ("Fire the repulsors", Command("fire")),
        ("Open Spotify.", Command("open", "spotify")),
        ("launch visual studio code", Command("open", "visual studio code")),
        ("Go to example dot com", Command("site", "example.com")),
        ("open github.com", Command("site", "github.com")),
        ("Search for salt and pepper.", Command("search", "web:salt and pepper")),
        ("Google the weather in Surat", Command("search", "web:the weather in Surat")),
        ("Search YouTube for Iron Man", Command("search", "youtube:Iron Man")),
        ("Type Hello, world!", Command("type", "Hello, world!")),
        ("Please write: Dear Anna, thank you.", Command("type", "Dear Anna, thank you.")),
        ("Take dictation", Command("dictation", "on")),
        ("dictate in Gujarati", Command("dictation", "gujarati")),
        ("Scratch that.", Command("scratch")),
        ("Scroll down", Command("scroll", "down")),
        ("scroll up three times", Command("scroll", "up", 3)),
        ("Scroll down a lot", Command("scroll", "down", 4)),
        ("double click", Command("click", "double")),
        ("Press control shift T", Command("keys", "ctrl+shift+t")),
        ("press the down arrow key five times", Command("keys", "down", 5)),
        ("press F5", Command("keys", "f5")),
        ("press Ctrl-Shift-T.", Command("keys", "ctrl+shift+t")),
        ("Undo that", Command("keys", "ctrl+z")),
        ("Next tab", Command("keys", "ctrl+tab")),
        ("Close this window", Command("front", "close")),
        ("Volume up", Command("volume", "up", 10)),
        ("turn it down by twenty percent", Command("volume", "down", 20)),
        ("Set the volume to 35%.", Command("volume", "to", 35)),
        ("Pause the music", Command("keys", "play")),
        ("What time is it?", Command("time")),
        ("What do you see?", Command("see")),
        ("How many fingers am I holding up?", Command("fingers")),
        ("Status report", Command("status")),
        ("What can you do?", Command("help")),
        ("Go to sleep", Command("sleep")),
        ("Turn off the camera", Command("camera", "off")),
        ("Call me Boss.", Command("address", "boss")),
        ("Goodbye", Command("quit")),
        ("snap this window to the left", Command("keys", "win+left")),
    ],
)
def test_understands(said: str, command: Command | None) -> None:
    if command is None:
        command = Command("control", "on")
    assert parse(said) == [command]


def test_two_at_once() -> None:
    assert parse("Open Notepad and type salt and pepper") == [Command("open", "notepad"), Command("type", "salt and pepper")]
    assert parse("Suit up, then fire") == [Command("suit", "on"), Command("fire")]
    assert parse("Stealth finish and take control") == [Command("finish", "stealth"), Command("control", "on")]


def test_names_with_and_stay_whole() -> None:
    assert parse("Open Paint and Brush") == [Command("open", "paint and brush")]


def test_the_lab_changes_the_meaning() -> None:
    lab = Context(lab=True)
    assert parse("next", lab) == [Command("lab", "next")]
    assert parse("Go back.", lab) == [Command("lab", "back")]
    assert parse("Go back.") == [Command("back")]
    assert parse("zoom in", lab) == [Command("lab", "larger")]
    assert parse("zoom in") == [Command("zoom", "in")]


@pytest.mark.parametrize("said", ["Sute up", "scrol down", "what do you sea", "stealth finnish", "periodic tables"])
def test_forgives_small_mistakes(said: str) -> None:
    assert parse(said)


@pytest.mark.parametrize(
    ("heard", "command"),
    [
        ("Night Sudab.", Command("suit", "on")),
        ("Night Stealth Fineschi.", Command("finish", "stealth")),
        ("Knight, press Ctrl Shift at E.", Command("keys", "ctrl+shift+t")),
        ("9 Search for jet engines.", Command("search", "web:jet engines")),
        ("9th, how many fingers am I holding up?", Command("fingers")),
        ("Knight, next table.", Command("keys", "ctrl+tab")),
        ("Knight, next taboo", Command("keys", "ctrl+tab")),
    ],
)
def test_understands_what_accents_do_to_it(heard: str, command: Command) -> None:
    rest = called(heard)
    assert rest is not None
    assert parse(rest) == [command]


@pytest.mark.parametrize(
    "said",
    ["", "...", "I think we should leave at six", "The meeting went well today", "my cat is on the table again", "yes"],
)
def test_leaves_ordinary_talk_alone(said: str) -> None:
    assert parse(said) == []


@pytest.mark.parametrize(
    ("said", "rest"),
    [
        ("Knight, suit up.", "suit up."),
        ("Night suit up", "suit up"),
        ("Hey Knight! What time is it?", "What time is it?"),
        ("Take control, Knight.", "Take control"),
        ("Knight.", ""),
        ("okay night, open Chrome", "open Chrome"),
        ("Night opens Spotify.", "open Spotify."),
        ("Night opened the periodic table.", "open the periodic table."),
        ("Night paused the music", "pause the music"),
        ("Knight takes control", "take control"),
        ("Knight types Hello there", "type Hello there"),
        ("Light stealth finish", "stealth finish"),
        ("Might show me gold.", "show me gold."),
    ],
)
def test_hears_its_name(said: str, rest: str) -> None:
    assert called(said) == rest


@pytest.mark.parametrize(
    "said",
    ["Good night.", "See you tomorrow night", "I slept badly last night", "The dark knight", "Night mode is on", "suit up", "Nightly builds are broken", "Nice work", "Light it up", "It might stop", "Nine apples a day", "9 of them stayed", "9 to 5", "Might open tomorrow", "We talked all night"],
)  # fmt: skip
def test_is_not_called(said: str) -> None:
    assert called(said) is None


def test_every_element_is_known() -> None:
    assert len(ELEMENTS) == 118
    for e in ELEMENTS:
        assert parse(f"Show me {e}") == [Command("element", e)], e


def test_known_phrases_parse_directly() -> None:
    for phrase, command in KNOWN.items():
        assert parse(phrase) == [command], phrase


def test_numbers() -> None:
    assert normal("Set it to twenty five percent, please.") == "set it to 25 percent"
    assert normal("one hundred") == "100"


@pytest.mark.parametrize(
    ("text", "order"),
    [
        ("The meeting is at ten tomorrow. Knight, suit up.", "suit up."),
        ("Please bring the drawings. Night, show me how you see. What time", "show me how you see"),
        ("Knight, what can you see? Knight, take the armour off. Please", "take the armour off"),
        ("Mike, show me how you see.", "show me how you see."),
        ("No, take the armour off.", "take the armour off."),
        ("It was a long night. Night time is over.", None),
        ("Good night. See you tomorrow.", None),
    ],
)
def test_the_name_in_the_middle_of_other_talk(text: str, order: str | None) -> None:
    assert called(text) == order


@pytest.mark.parametrize(
    ("text", "name"),
    [
        ("Suit up.", "suit"),
        ("Take the armour off", "suit"),
        ("Open Spotify", "open"),
        ("Fire", None),
        ("We should open the talks", None),
    ],
)
def test_a_command_without_the_name(text: str, name: str | None) -> None:
    command = unaddressed(text)
    assert (command.name if command else None) == name

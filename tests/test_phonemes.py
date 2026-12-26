from __future__ import annotations

import json
from pathlib import Path

import pytest

from knight.commands import ELEMENTS
from knight.voice.phonemes import number, ordinal, phonemes, speakable, year


@pytest.mark.parametrize(
    ("n", "said"),
    [(0, "zero"), (21, "twenty one"), (100, "one hundred"), (118, "one hundred and eighteen"), (1064, "one thousand and sixty four"), (2500000, "two million five hundred thousand"), (-39, "minus thirty nine")],
)  # fmt: skip
def test_numbers(n: int, said: str) -> None:
    assert number(n) == said


def test_years_and_ordinals() -> None:
    assert [year(n) for n in (1898, 1900, 1906, 2003, 2026)] == [
        "eighteen ninety eight",
        "nineteen hundred",
        "nineteen oh six",
        "two thousand and three",
        "twenty twenty six",
    ]
    assert [ordinal(n) for n in (1, 2, 3, 12, 20, 22, 27, 31)] == [
        "first",
        "second",
        "third",
        "twelfth",
        "twentieth",
        "twenty second",
        "twenty seventh",
        "thirty first",
    ]


@pytest.mark.parametrize(
    ("text", "said"),
    [
        ("Battery at 80%.", "Battery at eighty percent."),
        ("It is 9:05.", "It is nine oh five."),
        ("It is 12:00.", "It is twelve o'clock."),
        ("Melts at 1,064 °C.", "Melts at one thousand and sixty four degrees."),
        ("Found in 1898.", "Found in eighteen ninety eight."),
        ("-38.8 °C", "minus thirty eight point eight degrees"),
        ("3.5 times", "three point five times"),
    ],
)
def test_writes_out(text: str, said: str) -> None:
    assert speakable(text) == said


def test_words_change_with_what_follows() -> None:
    assert phonemes("the apple").startswith("ði ")
    assert phonemes("the desk").startswith("ðə ")
    assert phonemes("a desk").startswith("ɐ ")


@pytest.mark.parametrize("text", ["screenshots", "USB", "Spotify", "YouTube", "Zorblax", "Visual Studio Code", "OBS", "qwx"])
def test_says_every_name(text: str) -> None:
    assert len(phonemes(text)) >= 2


def test_only_uses_sounds_the_voice_knows() -> None:
    allowed = set(json.loads((Path(__file__).parent / "kokoro-sounds.json").read_text(encoding="utf8")))
    text = " ".join([*ELEMENTS, "Knight, thirteen zorblax churches! Quick: jumping; vexed?"])
    assert set(phonemes(text)) <= allowed


def test_every_element_is_in_the_dictionary() -> None:
    from knight.voice.phonemes import _known

    assert [e for e in ELEMENTS if not _known(e)] == []

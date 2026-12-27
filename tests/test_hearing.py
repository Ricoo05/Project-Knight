"""Where one utterance ends and the next begins."""

from __future__ import annotations

import numpy as np

from knight.voice.hearing import BLOCK, Ears, Segments

#: How likely speech is, and how loud.
BLOCKS = {
    " ": (0.02, 0.001),  # silence
    "a": (0.95, 0.2),  # somebody talks to the computer
    "t": (0.95, 0.02),  # the television
}


def listen(segments: Segments, sounds: str) -> list[tuple[str, int]]:
    """Each letter is a block of 32 ms. Its position is written into the first number of the sound."""
    events = []
    for i, letter in enumerate(sounds):
        chance, loud = BLOCKS[letter]
        block = np.full(BLOCK, loud, np.float32)
        block[0] = i / 1000
        if event := segments.feed(block, chance):
            events.append((event, segments.number))
            if event == "final":
                segments.reset()
    return events


def test_an_utterance() -> None:
    s = Segments()
    events = listen(s, " " * 20 + "a" * 40 + " " * 30)
    number = events[0][1]
    assert events == [("running", number), ("running", number), ("pause", number), ("final", number)]
    assert not s.speaking


def test_a_click_is_not_speech() -> None:
    assert listen(Segments(), " " * 10 + "aa" + " " * 10 + "a" + " " * 40) == []


def test_keeps_the_beginning() -> None:
    s = Segments()
    listen(s, " " * 20 + "aaaa")
    assert s.sound()[0] < 0.02 and s.sound()[-BLOCK] == np.float32(0.023)


def test_dropped_after_a_pause() -> None:
    s = Segments()
    [*_, (event, number)] = listen(s, " " * 20 + "a" * 20 + " " * 10)
    assert event == "pause"
    s.drop(number)
    assert not s.speaking
    assert listen(s, " " * 40) == []


def test_words_after_the_pause_survive_a_late_drop() -> None:
    s = Segments()
    [*_, (event, number)] = listen(s, " " * 20 + "a" * 15 + " " * 10)
    assert event == "pause"
    listen(s, "a" * 5)
    s.drop(number)
    assert s.speaking and s.number == number + 1 and len(s.blocks) == 7
    assert [e for e, _ in listen(s, "a" * 5 + " " * 30)] == ["pause", "final"]


def test_a_drop_for_an_older_utterance_does_nothing() -> None:
    s = Segments()
    listen(s, " " * 20 + "a" * 15)
    s.drop(s.number - 1)
    assert s.speaking


def test_the_television_does_not_hold_a_sentence_open() -> None:
    s = Segments()
    listen(s, "t" * 200)
    s.reset()
    events = [e for e, _ in listen(s, "t" * 5 + "a" * 40 + "t" * 40)]
    assert events[-2:] == ["pause", "final"]


def test_a_sentence_ends_when_no_more_words_come() -> None:
    """Whatever the detector thinks of the noise in the room."""
    ears = Ears.__new__(Ears)
    ears.segments, ears.said = Segments(), (0, "", 0)
    listen(ears.segments, "a" * 20)
    stages = [
        ears.settled(7, text)
        for text in ("Night", "Knight, suit up", "Knight suit up.", "Knight, suit up", "Knight, suit up")
    ]
    assert stages == ["running", "running", "pause", "running", "final"]
    assert ears.settled(8, "Knight, suit up") == "running"
    assert [ears.settled(9, "") for _ in range(5)] == ["running"] * 5

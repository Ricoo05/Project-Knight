"""Where one utterance ends and the next begins."""

from __future__ import annotations

import numpy as np

from knight.voice.hearing import BLOCK, Segments

BLOCKS = {
    " ": 0.02,  # silence
    "a": 0.95,  # speech
}


def listen(segments: Segments, sounds: str) -> list[tuple[str, int]]:
    """Each letter is a block of 32 ms. Its position is written into the sound."""
    events = []
    for i, letter in enumerate(sounds):
        if event := segments.feed(np.full(BLOCK, i, np.float32), BLOCKS[letter]):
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
    assert s.sound()[0] < 20 and s.sound()[-1] == 23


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

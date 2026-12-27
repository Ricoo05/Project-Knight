"""Comparing a sound with known commands, on a network made of plain numbers."""

from __future__ import annotations

import re
from typing import Any

import numpy as np

from knight.commands import BY_SOUND, NAMED, understood
from knight.voice.bias import JUMPS, Commands, Pieces, fit

VOCABULARY = dict(enumerate([" su", "it", " up", " down", " ", "s", "u", "i", "t", "p", " Su", ".", " Night", ","]))
BLANK = len(VOCABULARY)


def grid(sound: list[int], tokens: np.ndarray[Any, Any]) -> np.ndarray[Any, Any]:
    """A network that hears exactly these pieces, one in each step, and moves on by one."""
    n, width = tokens.shape
    out = np.zeros((n, len(sound), width, BLANK + 1 + JUMPS), np.float32)
    for t, piece in enumerate(sound):
        out[:, t, :, piece] = 6
    out[..., BLANK + 2] = 6
    return out


def test_cuts_words_into_the_fewest_pieces() -> None:
    pieces = Pieces(VOCABULARY)
    assert [VOCABULARY[i] for i in pieces("suit up")] == [" su", "it", " up"]
    assert [VOCABULARY[i] for i in pieces("Suit up")] == [" Su", "it", " up"]


def test_what_was_said_fits_best() -> None:
    sound = [0, 1, 2]
    tokens = np.array([[0, 1, 2], [0, 1, 3], [0, 1, 0]])
    lengths = np.array([3, 3, 2])
    scores = fit(grid(sound, np.zeros((3, 4))), tokens, lengths, BLANK)
    assert scores.argmax() == 0
    assert scores[0] > -0.6 and scores[1] < scores[0] - 5


class Network:
    """Enough of the recogniser for `Commands`."""

    _blank_idx = BLANK
    _vocab = VOCABULARY

    def __init__(self, sound: list[int]) -> None:
        self.sound = sound
        self._decoder_joint = self

    def _create_state(self) -> tuple[Any, Any]:
        return np.zeros((2, 1, 4)), np.zeros((2, 1, 4))

    def run(self, _: list[str], given: dict[str, Any]) -> list[Any]:
        return [grid(self.sound, given["targets"])]


def test_finds_the_command_behind_nonsense() -> None:
    encoded = np.zeros((4, 8), np.float32)
    commands = Commands(Network([12, 0, 1, 2]), {"suit up": -11.5, "suit down": -11.5})
    # Written down as "Night, suit i".
    assert commands.name([12, 0, 1, 7], NAMED) == 1
    assert commands.nearest(encoded, [12, 0, 1, 7], 1) == "suit up"
    assert commands.name([0, 1, 2], NAMED) == 0


def test_leaves_other_talk_alone() -> None:
    commands = Commands(Network([5, 6, 5, 6, 5]), {"suit up": -11.5, "suit down": -11.5})
    assert commands.nearest(np.zeros((5, 8), np.float32), [5, 6, 5, 6, 5], 0) == ""
    # Far too long for a command.
    assert commands.nearest(np.zeros((90, 8), np.float32), [5, 6], 0) == ""


def test_every_command_it_looks_for_is_one() -> None:
    assert all(understood(text) for text in BY_SOUND)
    assert re.match(NAMED, "Night, see Dan")


def test_what_reaches_into_windows_must_fit_better() -> None:
    assert BY_SOUND["take control"] > BY_SOUND["suit up"]
    # Heard was "Night suit down". "Suit up" would be six worse.
    network, encoded, written = Network([12, 0, 1, 3]), np.zeros((4, 8), np.float32), [12, 0, 1, 3]
    assert Commands(network, {"suit up": -7.0}).nearest(encoded, written, 1) == "suit up"
    assert Commands(network, {"suit up": -1.0}).nearest(encoded, written, 1) == ""


def test_without_the_name_it_asks_first() -> None:
    # Two pieces differ, so it fits twelve worse than what was heard.
    network, encoded, written = Network([10, 7, 3]), np.zeros((3, 8), np.float32), [10, 7, 3]
    assert Commands(network, {"suit up": -11.5}).nearest(encoded, written, 0) == "suit up?"
    assert Commands(network, {"suit down": -11.5}).nearest(encoded, written, 0) == "suit down"
    assert Commands(network, {"suit up": -7.0}).nearest(encoded, written, 0) == ""

"""Compares a sound with the commands Knight knows, instead of with all words there are.

The recogniser writes down whatever sounds most likely in general. Two short words in a noisy room, "suit up", become
"Sudan" or "Zoo Dong" that way. But the same network can also say how well a given sentence fits the sound. If a known
command fits nearly as well as what was written down, the command was meant.

Measured with seven synthetic voices, three of them Indian, in a room with a fan: "suit up" was written down correctly in
1 of 14 recordings. With this comparison it is found in 11, and in the other 3 Knight asks. Of 99 commands that made no
sense, 64 are found and 5 become a different one. None of 44 everyday sentences becomes a command.
"""

from __future__ import annotations

import re
from collections.abc import Mapping
from typing import Any

import numpy as np
import numpy.typing as npt

Array = npt.NDArray[np.float32]

#: Steps in time that the network can take at once.
JUMPS = 5
#: More sound than this is no short command. In frames of 80 ms.
LONGEST = 44
SPACE = "\u2581"
#: The same without the name in front. "Stand up" on television must not put the armour on.
ALONE = -9.0
#: What people say to Knight all day long gets an advantage over what sounds like it.
FAVOURITE = {"suit up": 5.5}


class Pieces:
    """Cuts text into the pieces of words that the network knows: the fewest that will do."""

    def __init__(self, vocabulary: dict[int, str]) -> None:
        self.number = {piece.replace(" ", SPACE): i for i, piece in vocabulary.items()}
        self.longest = max(map(len, self.number))

    def __call__(self, text: str) -> list[int]:
        text = SPACE + text.replace(" ", SPACE)
        best: list[tuple[int, list[int]] | None] = [(0, [])] + [None] * len(text)
        for end in range(1, len(text) + 1):
            # Longer pieces first, as in the training of the network.
            for start in range(max(0, end - self.longest), end):
                before, piece = best[start], self.number.get(text[start:end])
                if before and piece is not None and (best[end] is None or before[0] + 1 < best[end][0]):  # type: ignore[index]
                    best[end] = (before[0] + 1, [*before[1], piece])
        found = best[-1]
        if found is None:
            raise ValueError(f"{text!r} contains something the recogniser cannot write")
        return found[1]


def _sum(x: Array) -> Array:
    """Logarithm of the sum of what `x` holds the logarithms of, over the last axis."""
    top = x.max(axis=-1, keepdims=True)
    return np.asarray(top + np.log(np.exp(x - top).sum(axis=-1, keepdims=True)))


def fit(outputs: Array, tokens: npt.NDArray[np.int64], lengths: npt.NDArray[np.int64], blank: int) -> Array:
    """How well each sentence fits, as a logarithm: its likeliest path through the sound.

    `outputs` is sentences x time x (tokens + 1) x (vocabulary + jumps), before any softmax.
    """
    n, time, width, _ = outputs.shape
    total = _sum(outputs[..., : blank + 1])
    nothing = outputs[..., blank] - total[..., 0]
    jumps = outputs[..., blank + 1 :] - _sum(outputs[..., blank + 1 :])
    write = np.full((n, time, width), -np.inf, np.float32)
    chosen = np.take_along_axis(outputs[:, :, :-1], tokens[:, None, :, None], axis=3)
    write[:, :, :-1] = (chosen - total[:, :, :-1])[..., 0]
    score = np.full((n, time + JUMPS, width), -np.inf, np.float32)
    score[:, 0, 0] = 0
    for t in range(time):
        # Several pieces may be written without moving on.
        for u in range(1, width):
            score[:, t, u] = np.maximum(score[:, t, u], score[:, t, u - 1] + write[:, t, u - 1] + jumps[:, t, u - 1, 0])
        for j in range(1, JUMPS):
            stay = score[:, t] + nothing[:, t] + jumps[:, t, :, j]
            score[:, t + j] = np.maximum(score[:, t + j], stay)
            moved = score[:, t, :-1] + write[:, t, :-1] + jumps[:, t, :-1, j]
            score[:, t + j, 1:] = np.maximum(score[:, t + j, 1:], moved)
    return np.asarray(score[np.arange(n), time:, lengths].max(axis=1))


class Commands:
    def __init__(self, model: Any, sentences: Mapping[str, float]) -> None:
        """`sentences` with how much worse than the written words each of them may fit."""
        self.model = model
        self.limits = list(sentences.values())
        self.blank: int = model._blank_idx
        self.sentences = list(sentences)
        pieces = Pieces(model._vocab)
        self.stop = pieces.number["."]
        self.favour = np.array([FAVOURITE.get(s, 0.0) for s in self.sentences], np.float32)
        #: As the beginning of a sentence, and after the name.
        self.first = [pieces(s[0].upper() + s[1:]) for s in self.sentences]
        self.after = [pieces(s) for s in self.sentences]

    def _fit(self, encoded: Array, known: list[list[int]]) -> Array:
        n = len(known)
        lengths = np.array([len(k) for k in known])
        tokens = np.zeros((n, max(lengths)), np.int64)
        for row, k in zip(tokens, known, strict=True):
            row[: len(k)] = k
        one, two = self.model._create_state()
        [outputs] = self.model._decoder_joint.run(
            ["outputs"],
            {
                "encoder_outputs": np.repeat(encoded.T[None], n, axis=0),
                "targets": np.concatenate([np.full((n, 1), self.blank), tokens], axis=1).astype(np.int32),
                "target_length": np.full(n, tokens.shape[1] + 1, np.int32),
                "input_states_1": np.repeat(one, n, axis=1),
                "input_states_2": np.repeat(two, n, axis=1),
            },
        )
        return fit(np.asarray(outputs), tokens, lengths, self.blank)

    def name(self, written: list[int], name: re.Pattern[str]) -> int:
        """How many pieces at the beginning are the name."""
        text = ""
        for i, piece in enumerate(written):
            text += self.model._vocab[piece]
            # The name is complete when the next word begins.
            following = self.model._vocab[written[i + 1]] if i + 1 < len(written) else " "
            if following.startswith((" ", SPACE)):
                return i + 1 if name.match(text.strip()) else 0
        return 0

    def nearest(self, encoded: Array, written: list[int], name: int) -> str:
        """The command that was meant, or nothing. With a question mark when it is better to ask.

        `written` is what was written down, of which the first `name` pieces are the name.
        """
        if not 3 <= len(encoded) <= LONGEST or not written:
            return ""
        end = [self.stop] if written[-1] == self.stop else []
        known = [[*written[:name], *k, *end] for k in (self.after if name else self.first)]
        scores = self._fit(encoded, [*known, written])
        fits = scores[:-1] - scores[-1]
        best = int((fits + self.favour).argmax())
        near = fits[best] + self.favour[best] / 2 > self.limits[best]
        if name:
            return self.sentences[best] if near else ""
        if fits[best] > max(self.limits[best], ALONE):
            return self.sentences[best]
        return self.sentences[best] + "?" if near and self.favour[best] else ""

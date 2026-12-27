"""What Knight says. Short, dry, British. Quick actions get no words at all."""

from __future__ import annotations

import datetime as dt
from typing import Any

LINES: dict[str, tuple[str, ...]] = {
    "called": ("Yes{you}?", "I'm listening.", "Go ahead{you}."),
    "unknown": ("I didn't catch that.", "That one is beyond me, I'm afraid.", "Say that again?"),
    "armed": ("Desktop control engaged.", "The desktop is yours."),
    "released": ("Control released.",),
    "away": ("I've lost sight of your hand. Control released.",),
    "refused": ("Windows won't let me touch that one. Control released.",),
    "no hand": ("I need to see a hand first.",),
    "suit on": ("Suiting up.", "Armour on its way."),
    "suit waiting": ("Ready. Show me your hands.",),
    "suit off": ("Armour off.",),
    "suit mode": ("The armour is only worn in the suit and hologram views.",),
    "crimson": ("Crimson and gold. A classic.",),
    "steel": ("Brushed steel.",),
    "stealth": ("Stealth finish applied.",),
    "hologram": ("Hologram finish.",),
    "vision": ("This is what I see, and how.",),
    "help": ("Here is everything I respond to.",),
    "who": ("I'm Knight. I watch your hands, I listen, and I try not to break anything.",),
    "thanks": ("Any time{you}.", "My pleasure.", "Of course{you}."),
    "address": ("Very well{you}.",),
    "camera off": ("Camera off.",),
    "camera on": ("Camera on.",),
    "sleep": ("I'll be quiet. Press the microphone when you need me.",),
    "quit": ("Goodbye{you}.",),
    "dictation": ("Go ahead. I'm writing.",),
    "dictation where": ("Click where I should write, then speak.",),
    "dictation off": ("Dictation finished.",),
    "own window": ("Click where I should write, then try again.",),
    "no window": ("There is no window in front to do that with.",),
    "needs key": ("That language needs an OpenAI key. You can add one in the settings.",),
    "no answer": ("I can't reach OpenAI just now.",),
    "no hands": ("I can't see a hand at the moment.",),
    "nothing": ("Nothing I recognise, I'm afraid.",),
    "camera is off": ("The camera is off, so not much.",),
    "ready morning": ("Good morning{you}. All systems are ready.",),
    "ready afternoon": ("Good afternoon{you}. All systems are ready.",),
    "ready evening": ("Good evening{you}. All systems are ready.",),
    "hello morning": ("Good morning{you}.",),
    "hello afternoon": ("Good afternoon{you}.",),
    "hello evening": ("Good evening{you}.",),
}


class Lines:
    """Goes through the variants in turn, so that nothing is heard twice in a row."""

    def __init__(self) -> None:
        #: What somebody wants to be called, if they said so.
        self.address = ""
        self._turn: dict[str, int] = {}

    def _with_name(self, line: str) -> str:
        return line.replace("{you}", f", {self.address}" if self.address else "")

    def __call__(self, name: str) -> str:
        options = LINES[name]
        turn = self._turn.get(name, 0)
        self._turn[name] = turn + 1
        return self._with_name(options[turn % len(options)])

    def all(self) -> list[str]:
        return [self._with_name(line) for lines in LINES.values() for line in lines]


def part_of_day(now: dt.datetime) -> str:
    return "morning" if 4 <= now.hour < 12 else "afternoon" if 12 <= now.hour < 18 else "evening"


def clock(now: dt.datetime) -> str:
    return f"It is {now.hour % 12 or 12}:{now.minute:02}."


def date(now: dt.datetime) -> str:
    n = now.day
    ending = "th" if 10 <= n % 100 <= 20 else {1: "st", 2: "nd", 3: "rd"}.get(n % 10, "th")
    return f"It is {now:%A}, the {n}{ending} of {now:%B}."


def power(percent: int | None, charging: bool) -> str:
    if percent is None:
        return "This computer has no battery."
    if percent == 100 and charging:
        return "Fully charged."
    low = " You may want to plug it in." if percent <= 20 and not charging else ""
    return f"Battery at {percent}%{', charging' if charging else ''}.{low}"


def _list(things: list[str]) -> str:
    return things[0] if len(things) == 1 else f"{', '.join(things[:-1])} and {things[-1]}"


def _article(noun: str) -> str:
    return f"{'an' if noun[0] in 'aeiou' else 'a'} {noun}"


_SIGNS = {
    "Fist": "a fist",
    "Open palm": "an open palm",
    "Point": "a pointing finger",
    "Pinch": "a pinch",
    "V sign": "a V sign",
    "Two fingers": "two raised fingers",
    "Three fingers": "three raised fingers",
    "Thumb up": "a thumbs up",
}


def _distance(metres: float) -> str:
    return f"{round(metres * 100)} centimetres" if metres < 0.995 else f"{metres:.1f} metres"


def see(scene: dict[str, Any], lines: Lines) -> str:
    """Describes what the camera shows, from measurements only."""
    if not scene["live"]:
        return lines("camera is off")
    hands, parts = scene["hands"], []
    if scene.get("face"):
        parts.append("you")
    shown = [(h["side"], _SIGNS[h["sign"]]) for h in hands if h.get("sign") in _SIGNS]
    for side, sign in shown:
        parts.append(f"{sign} on your {side} hand")
    if rest := len(hands) - len(shown):
        parts.append(f"{'both hands' if rest == 2 else 'a hand'}")
    counts: dict[str, int] = {}
    for name in scene.get("objects", []):
        counts[name] = counts.get(name, 0) + 1
    for name, n in list(counts.items())[:3]:
        if name != "person":
            parts.append(_article(name) if n == 1 else f"{n} {name}s")
        elif n > 1 or not scene.get("face"):
            parts.append("somebody" if n == 1 else f"{n} people")
    if not parts:
        return lines("nothing")
    return f"I see {_list(parts)}."


def fingers(scene: dict[str, Any], lines: Lines) -> str:
    hands = scene["hands"]
    if not hands:
        return lines("no hands")
    n = sum(h["fingers"] for h in hands)
    return "None. That is a fist." if n == 0 else "One." if n == 1 else f"{'Ten' if n == 10 else n}."


def distance(scene: dict[str, Any], lines: Lines) -> str:
    hands = scene["hands"]
    if not hands:
        return lines("no hands")
    if len(hands) == 1:
        return f"Your hand is {_distance(hands[0]['distance'])} from the camera."
    return " ".join(f"The {h['side']} hand is {_distance(h['distance'])} away." for h in hands)


def status(scene: dict[str, Any], percent: int | None) -> str:
    power_line = f" Battery at {percent}%." if percent is not None else ""
    if not scene["live"]:
        return f"The camera is off. Everything else is running.{power_line}"
    return (
        f"All systems are running. {round(scene['fps'])} pictures a second, "
        f"{round(scene['inference'])} milliseconds to read a hand.{power_line}"
    )

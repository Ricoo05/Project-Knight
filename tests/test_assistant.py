"""Conversations, with a pretend window, a pretend voice and a pretend OpenAI."""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

import pytest

from knight import native
from knight.assistant import Assistant
from knight.commands import Command
from knight.desk import Desk
from knight.guard import Guard
from knight.keys import KEY_UNICODE, VK, Hands, Recorder


class Window:
    def __init__(self, hands: Hands, clock: Callable[[], float]) -> None:
        self.guard = Guard(hands, lambda why: None, clock)
        self.sent: list[dict[str, Any]] = []
        self.shown: list[tuple[str, str, bool]] = []
        self.shapes: list[str] = []
        self.jobs: list[Callable[[], object]] = []

    def send(self, kind: str, **fields: Any) -> None:
        self.sent.append({"type": kind, **fields})

    def show(self, who: str, text: str, final: bool = True) -> None:
        self.shown.append((who, text, final))

    def shape(self, op: str) -> None:
        self.shapes.append(op)

    def toggle_keyboard(self) -> None: ...

    def speech(self, number: int, sound: bytes, rate: int, last: bool) -> None: ...

    def later(self, function: Callable[[], object]) -> None:
        self.jobs.append(function)


class Mouth:
    available = True

    def __init__(self) -> None:
        self.said: list[str] = []
        self.dropped: list[int] = []
        self.hushed = 0

    def start(self, lines: list[str]) -> None: ...

    def say(self, text: str) -> int:
        self.said.append(text)
        return len(self.said)

    def hush(self) -> None:
        self.hushed += 1

    def drop(self, number: int) -> None:
        self.dropped.append(number)

    def keep_clips(self, on: bool) -> None: ...


class Room:
    """Somebody talking to Knight."""

    def __init__(self) -> None:
        self.now = 1000.0
        self.keys = Recorder()
        hands = Hands(self.keys)
        self.window = Window(hands, lambda: self.now)
        self.mouth = Mouth()
        self.desk = Desk(hands, pid=0, dry=True, apps={"Notepad": "np", "Spotify": "sp"})
        self.desk.load = lambda: None  # type: ignore[method-assign]
        self.knight = Assistant(self.window, self.desk, self.mouth, lambda: self.now)
        self.knight._ready = {"page", "hearing", "speaking"}
        self.knight._greeted = True
        self.utterance = 0

    def say(self, text: str, stage: str = "final") -> None:
        """Knight has finished its last answer by the time somebody says something."""
        self.quiet()
        self.interrupt(text, stage)

    def interrupt(self, text: str, stage: str = "final", sound: bytes = b"") -> None:
        self.utterance += 1
        self.again(text, stage, sound)

    def again(self, text: str, stage: str, sound: bytes = b"") -> None:
        """More about the same utterance."""
        self.knight.message({"type": "heard", "text": text, "stage": stage, "number": self.utterance}, sound)

    def quiet(self) -> None:
        self.knight.said(len(self.mouth.said))
        self.now += 1.1
        self.knight.tick()

    def done(self) -> list[tuple[str, str]]:
        return [(m["name"], m["value"]) for m in self.window.sent if m["type"] == "do"]

    def typed(self) -> str:
        units = [e[2] for e in self.keys.events if e[0] == "key" and e[3] == KEY_UNICODE]
        return b"".join(u.to_bytes(2, "little") for u in units).decode("utf-16-le")


@pytest.fixture
def room(monkeypatch: pytest.MonkeyPatch) -> Room:
    monkeypatch.setattr(native, "front", lambda: native.Front(77, 4242, "Untitled", "Notepad"))
    return Room()


def test_ignores_what_is_not_for_it(room: Room) -> None:
    room.say("The weather is nice")
    room.say("Then we suit up and go to the party")
    room.say("Fire")
    assert room.done() == [] and room.window.shown == [] and room.mouth.said == []


def test_its_own_picture_needs_no_name(room: Room) -> None:
    room.say("Suit up", "running")
    assert room.done() == []
    room.again("Suit up", "pause")
    assert room.done() == [("suit", "on")]
    # But that was no conversation.
    room.say("What time is it")
    assert len(room.mouth.said) == 1


def test_windows_needs_the_name_and_says_so(room: Room) -> None:
    room.say("Open Spotify.")
    assert room.done() == [] and room.mouth.said == []
    assert room.window.shown == [("knight", "Say my name first: “Knight, open Spotify”", True)]
    room.say("Take control")
    assert len(room.window.shown) == 1
    room.now += Assistant.REMIND
    room.say("Take control")
    assert len(room.window.shown) == 2


def test_does_what_it_is_told(room: Room) -> None:
    room.window.guard.beat(1)
    room.interrupt("Knight, suit up.")
    assert room.done() == [("suit", "on")]
    assert room.mouth.said == ["Suiting up."]


def test_the_whole_suit_needs_no_hand(room: Room) -> None:
    room.say("Knight, suit up.")
    assert room.done() == [("suit", "on")]
    assert room.mouth.said == ["Suiting up."]


def test_the_log_knows_how_quick_it_was_but_not_what_was_said(room: Room, caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level("INFO")
    room.knight.message(
        {
            "type": "heard",
            "text": "Knight, suit up",
            "stage": "pause",
            "number": 1,
            "took": 0.1,
            "waiting": 0.0,
            "length": 1.3,
        },
        b"",
    )
    assert "pause after 1.3 s" in caplog.text and "understood" in caplog.text and "suit" not in caplog.text


def test_acts_at_a_short_pause(room: Room) -> None:
    room.say("Knight, stealth finish", "pause")
    assert room.done() == [("finish", "stealth")] and room.mouth.dropped == [1]


def test_does_nothing_twice(room: Room) -> None:
    room.say("Knight, stealth finish", "pause")
    room.again("Knight, stealth finish.", "final")
    assert room.done() == [("finish", "stealth")]


def test_goes_on_while_it_speaks(room: Room) -> None:
    room.say("Knight, show me gold")
    room.knight.say("Gold. Number 79, a transition metal. It melts at 1064 °C. Known since antiquity.")
    room.now += Assistant.FOLLOW + 1
    room.interrupt("Go back.")
    assert room.done() == [("element", "gold")] and room.keys.events


def test_captions_spell_its_name(room: Room) -> None:
    room.say("Night, stealth finish.")
    assert room.window.shown[0] == ("you", "Knight, stealth finish.", True)


def test_waits_for_the_rest_of_a_sentence(room: Room) -> None:
    room.say("Knight, I would like", "pause")
    assert room.mouth.said == []


def test_the_name_alone_opens_the_conversation(room: Room) -> None:
    room.say("Knight.")
    assert room.mouth.said == ["Yes?"]
    room.say("Suit up.")
    assert room.done() == [("suit", "on")]
    # The conversation continues without the name, until it was quiet for a while.
    room.say("Fire!")
    assert room.mouth.said[-1] == "I need to see a hand first."
    room.quiet()
    room.now += Assistant.FOLLOW + 1
    room.knight.tick()
    room.say("Mute")
    assert room.done() == [("suit", "on")]


def test_small_talk_after_an_answer_is_left_alone(room: Room) -> None:
    room.say("Knight, what time is it?")
    said = len(room.mouth.said)
    room.say("I think we should go now")
    assert len(room.mouth.said) == said


def test_says_so_when_it_does_not_understand(room: Room) -> None:
    room.say("Knight, reticulate the splines")
    assert room.mouth.said == ["I didn't catch that."]


def test_does_not_answer_itself(room: Room) -> None:
    room.say("Knight, who are you?")
    room.interrupt("I'm Knight. I watch your hands, I listen.", "final")
    assert len(room.mouth.said) == 1


def test_can_be_interrupted(room: Room) -> None:
    room.say("Knight, who are you?")
    room.interrupt("Stop.", "pause")
    assert room.mouth.hushed == 1


def test_stop_also_lets_go_of_the_mouse(room: Room) -> None:
    room.window.guard.beat(1)
    assert room.window.guard.arm()
    room.knight.announce("armed")
    room.interrupt("Knight, stop!", "pause")
    assert room.mouth.hushed == 1 and not room.window.guard.armed


def test_control_needs_a_hand(room: Room) -> None:
    room.say("Knight, take control")
    assert room.mouth.said == ["I need to see a hand first."] and room.done() == []
    room.quiet()
    room.window.guard.beat(1)
    room.interrupt("Knight, take control", "final")
    assert room.done() == [("control", "on")]


def test_dictation(room: Room) -> None:
    room.say("Knight, take dictation.")
    room.say("Hello there.")
    room.say("This is a letter.")
    room.say("New paragraph.")
    room.say("Please, suit up and be quick.")
    room.say("Scratch that.")
    room.say("Regards")
    room.say("Stop dictation.")
    room.say("This is no longer written.")
    assert room.typed() == "Hello there. This is a letter.Please, suit up and be quick.Regards"
    assert [e[1] for e in room.keys.events].count(VK["enter"]) == 4
    assert [e[1] for e in room.keys.events].count(VK["backspace"]) == 2 * len("Please, suit up and be quick.")
    assert room.done() == [] and room.mouth.said[-1] == "Dictation finished."


def test_does_not_write_into_itself(room: Room, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(native, "front", lambda: native.Front(1, 0, "Knight", "Form"))
    room.say("Knight, take dictation.")
    assert room.mouth.said[-1] == "Click where I should write, then speak."
    room.say("Hello there.")
    assert room.typed() == "" and not room.knight.dictating


def test_opens_then_types(room: Room, monkeypatch: pytest.MonkeyPatch) -> None:
    room.say("Knight, open Notepad and type hello")
    assert room.desk.started == ["shell:AppsFolder\\np"] and room.typed() == ""
    monkeypatch.setattr(native, "front", lambda: native.Front(88, 5, "Untitled - Notepad", "Notepad"))
    for _ in range(40):
        room.now += 0.03
        room.knight.tick()
    assert room.typed() == "hello"


def test_nothing_happens_when_switched_off(room: Room) -> None:
    room.knight.setting("voice", False)
    room.say("Knight, suit up")
    assert room.done() == [] and room.knight.state == "off"


def test_uses_the_name_it_was_given(room: Room) -> None:
    room.say("Knight, call me boss")
    room.say("Knight")
    assert room.mouth.said == ["Very well, boss.", "Yes, boss?"]


class Cloud:
    def __init__(self) -> None:
        self.asked: list[tuple[Any, ...]] = []
        self.heard = "नाइट, नोटपैड खोलो"
        self.answer: tuple[list[Command], str] = ([Command("open", "notepad")], "")

    def transcribe(self, sound: bytes, languages: list[str]) -> str:
        self.asked.append(("transcribe", sound, tuple(languages)))
        return self.heard

    def understand(self, text: str) -> tuple[list[Command], str]:
        self.asked.append(("understand", text))
        return self.answer


def wait(room: Room) -> None:
    import time

    for _ in range(200):
        if room.window.jobs:
            break
        time.sleep(0.005)
    for job in room.window.jobs:
        job()
    room.window.jobs.clear()


def test_openai_hears_only_what_was_meant_for_knight(room: Room) -> None:
    cloud = Cloud()
    room.knight.use(cloud)  # type: ignore[arg-type]
    room.say("I told her about the splines")
    room.say("Knight, suit up")
    assert cloud.asked == []
    room.quiet()
    room.interrupt("Knight, note pad colo", "final", b"sound")
    wait(room)
    assert cloud.asked == [("transcribe", b"sound", ("english", "hindi", "gujarati")), ("understand", cloud.heard)]
    assert room.desk.started == ["shell:AppsFolder\\np"]


def test_dictation_in_gujarati(room: Room) -> None:
    room.say("Knight, dictate in Gujarati")
    assert room.mouth.said == ["That language needs an OpenAI key. You can add one in the settings."]
    cloud = Cloud()
    cloud.heard = "કેમ છો?"
    room.knight.use(cloud)  # type: ignore[arg-type]
    room.say("Knight, dictate in Gujarati")
    room.quiet()
    room.interrupt("Came so", "final", b"sound")
    wait(room)
    assert room.typed() == "કેમ છો?"


def test_trusts_the_sound_when_the_words_make_no_sense(room: Room) -> None:
    room.knight.message(
        {"type": "heard", "text": "Night Sudan.", "stage": "pause", "number": 1, "guess": "Knight, suit up"}, b""
    )
    assert room.done() == [("suit", "on")]
    assert room.window.shown[0] == ("you", "Knight, suit up", True)


def test_never_guesses_while_it_writes(room: Room) -> None:
    room.say("Knight, take dictation")
    room.quiet()
    room.knight.message({"type": "heard", "text": "See you down", "stage": "final", "number": 9, "guess": "suit up"}, b"")
    assert room.done() == [] and room.typed() == "See you down"


def test_a_likely_suit_up_is_enough_while_the_suit_is_off(room: Room) -> None:
    message = {"type": "heard", "text": "Sudami.", "stage": "pause", "number": 1, "guess": "suit up?"}
    room.knight.message(message, b"")
    room.knight.message(message | {"stage": "final"}, b"")
    assert room.done() == [("suit", "on")]
    assert room.window.shown[0] == ("you", "suit up", True)


def test_asks_when_it_is_not_sure(room: Room) -> None:
    room.knight.setting("suited", True)
    message = {"type": "heard", "text": "Sudami.", "stage": "pause", "number": 1, "guess": "suit up?"}
    room.knight.message(message, b"")
    room.knight.message(message | {"stage": "final"}, b"")
    assert room.done() == [] and room.mouth.said == []
    assert room.window.shown == [("knight", "Did you say “suit up”? Say my name first: “Knight, suit up”", True)]

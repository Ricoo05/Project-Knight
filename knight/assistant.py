"""The conversation: when Knight is meant, what it does, and what it says.

Speech reaches this module as text from the voice process. Nothing is acted on, shown or kept unless Knight was called
by name, or was just talking with somebody, or is taking dictation. There is one exception: a plain command that only
changes Knight's own picture, such as "suit up", works without the name.
"""

from __future__ import annotations

import collections
import datetime as dt
import difflib
import logging
import threading
import time
from collections.abc import Callable
from typing import Any, Protocol

from . import native, replies
from .cloud import Cloud, Unreachable
from .commands import HARMLESS, Command, Context, called, normal, parse, proper, unaddressed
from .desk import Desk
from .guard import Guard

log = logging.getLogger("knight.assistant")


class Page(Protocol):
    """What the conversation needs from the window."""

    guard: Guard

    def send(self, kind: str, **fields: Any) -> None: ...
    def show(self, who: str, text: str, final: bool = True) -> None: ...
    def shape(self, op: str) -> None: ...
    def toggle_keyboard(self) -> None: ...
    def speech(self, number: int, sound: bytes, rate: int, last: bool) -> None: ...
    def later(self, function: Callable[[], object]) -> None: ...


class Speaker(Protocol):
    """The voice process."""

    available: bool

    def start(self, lines: list[str]) -> None: ...
    def say(self, text: str) -> int: ...
    def hush(self) -> None: ...
    def drop(self, number: int) -> None: ...
    def keep_clips(self, on: bool) -> None: ...


#: Answers to these need a look at what the camera sees.
QUESTIONS = ("see", "fingers", "distance", "status")
#: Understood in the middle of a dictation without the name.
WHILE_DICTATING = ("dictation", "scratch")
BREAKS = {"new line": "\n", "next line": "\n", "new paragraph": "\n\n"}


class Assistant:
    #: After an answer, the name is not needed for this many seconds.
    FOLLOW = 8.0
    #: How often, in seconds, somebody is reminded of the name.
    REMIND = 25.0

    def __init__(self, page: Page, desk: Desk, voice: Speaker, clock: Callable[[], float] = time.monotonic) -> None:
        self.page = page
        self.desk = desk
        self.voice = voice
        self.clock = clock
        self.lines = replies.Lines()
        self.cloud: Cloud | None = None

        self.on = True
        self.aloud = True
        self.lab = False
        self.dictating = False
        self.language = "english"
        self.queue: collections.deque[Command] = collections.deque()

        self._attention = 0.0
        self._ready: set[str] = set()
        self._greeted = False
        self._speaking = 0
        self._spoken = ""
        self._until = 0.0
        self._thinking = False
        self._hearing = False
        self._talking = False
        self._question = ""
        #: The utterance that is being heard, and the newest that was acted on.
        self._number = self._done = 0
        self._reminded = -self.REMIND
        self._typed: list[str] = []
        self._waiting: tuple[int, float, float] | None = None
        self._state = ""
        self._quit = 0.0
        #: The whole suit is on, not only the gauntlets.
        self.suited = False

    # Events

    def ready(self) -> None:
        """The page has loaded."""
        self._state = ""
        self._ready.add("page")
        self.desk.load()
        self._greet()

    def message(self, message: dict[str, Any], sound: bytes) -> None:
        """From the voice process."""
        kind = message["type"]
        if kind == "heard":
            if message["number"] > self._done:
                self._number = message["number"]
                done = self._done
                self.heard(message["text"], message["stage"], sound, message.get("guess", ""))
                if message["stage"] != "running" or self._done != done:
                    self._note(message, self._done != done)
        elif kind == "speech":
            if message["id"] == self._speaking:
                log.debug("speech arrives")
                self.page.speech(message["id"], sound, message["rate"], message["last"])
        elif kind == "ready":
            self._ready.add(message["part"])
            self._greet()
        elif kind == "failed":
            log.error("voice: %s", message["detail"])
        self._tell()

    def said(self, number: int) -> None:
        """The page has finished playing an answer."""
        if number == self._speaking:
            self._quiet()

    def setting(self, name: str, value: Any) -> None:
        if name == "voice":
            self.on = bool(value)
            if self.on:
                self.voice.start(self.lines.all())
            else:
                self._attention = 0.0
                self._stop_dictation()
        elif name == "sound":
            self.aloud = bool(value)
            if not self.aloud:
                self.hush()
        elif name == "address":
            self.lines.address = str(value)[:24]
        elif name == "lab":
            self.lab = bool(value)
        elif name == "suited":
            self.suited = bool(value)
        self._tell()

    def use(self, cloud: Cloud | None) -> None:
        self.cloud = cloud
        self.voice.keep_clips(cloud is not None)
        if cloud is None:
            self.language = "english"

    def listen(self) -> None:
        """Somebody pressed the talk key: the next sentence is for Knight."""
        self._attention = self.clock() + self.FOLLOW
        self._talking = True
        self._tell()

    def tick(self) -> None:
        now = self.clock()
        if self._speaking and now > self._until:
            self._quiet()
        if self._waiting:
            self._look_for_window(now)
        if self._quit and now > self._quit:
            self._quit = 0.0
            self.page.shape("close")
        self._tell()

    # State

    def _greet(self) -> None:
        if not self._greeted and {"page", "speaking"} <= self._ready:
            self._greeted = True
            self.say(self.lines(f"ready {replies.part_of_day(dt.datetime.now())}"))

    @property
    def state(self) -> str:
        if not self.voice.available:
            return "absent"
        if not self.on:
            return "off"
        if "hearing" not in self._ready:
            return "loading"
        if self._speaking:
            return "speaking"
        if self._thinking:
            return "thinking"
        if self.dictating:
            return "dictating"
        return "listening" if self._hearing or self.clock() < self._attention else "idle"

    def _tell(self) -> None:
        if (state := self.state) != self._state:
            self._state = state
            log.debug("voice: %s", state)
            self.page.send("voice", state=state)

    # Speaking

    def say(self, text: str) -> None:
        self.page.show("knight", text)
        if self._speaking:
            self.page.send("hush")
        if self.aloud and self.voice.available and "speaking" in self._ready:
            self._speaking = self.voice.say(text)
            self._spoken = normal(text)
            self._until = self.clock() + 4 + len(text) / 8
        self._attention = self.clock() + self.FOLLOW if self._talking else 0.0

    def hush(self) -> None:
        self.voice.hush()
        self.page.send("hush")
        self._quiet()

    def _quiet(self) -> None:
        self._speaking = 0
        self._until = self.clock() + 1.0
        if self._talking:
            self._attention = self.clock() + self.FOLLOW
        self._talking = False

    def announce(self, what: str) -> None:
        """Something happened that was not asked for by voice."""
        line = {"armed": "armed", "away": "away", "refused": "refused"}.get(what)
        if what in ("fist", "escape", "gesture", "silence", "error", "failure"):
            line = "released"
        if line:
            self.say(self.lines(line))

    # Hearing

    def heard(self, text: str, stage: str, sound: bytes = b"", guess: str = "") -> None:
        """`guess` is the command that was probably meant, when the text makes no sense."""
        if not self.on or not text:
            return
        log.debug("%s: %s%s", stage, text, f" (sounds like: {guess})" if guess else "")
        if guess and not self.dictating:
            if guess.endswith("?"):
                # Putting the suit on does no harm, so while it is off a likely "suit up" is enough.
                if guess != "suit up?" or self.suited:
                    self._remind(guess[:-1], asking=True)
                    return
                guess = guess[:-1]
            text = guess
        rest = called(text)
        if self._speaking and normal(text if rest is None else rest) in ("stop", "quiet", "enough"):
            self._finish()
            self.hush()
            if self.page.guard.armed:
                self.run([Command("stop")])
            return
        if rest is None and self._echo(text):
            log.debug("that was Knight itself")
            return
        if self.dictating:
            self._dictate(text, stage, sound)
            return
        attentive = self._hearing or self.clock() < self._attention or (self._speaking and self._talking)
        if rest is None and not attentive:
            if stage == "running" or not (command := unaddressed(text, Context(lab=self.lab))):
                return
            if command.name not in HARMLESS:
                self._remind(text)
                return
        said = text if rest is None else rest
        text = proper(text)
        self._hearing = stage != "final"
        if stage == "running":
            self._attention = max(self._attention, self.clock() + 2)
            self.page.show("you", text, final=False)
            return
        commands = parse(said, Context(lab=self.lab, armed=self.page.guard.armed))
        if commands:
            self._hearing = False
            self._finish()
            # A command without the name is done, but it does not begin a conversation.
            self._talking = attentive or rest is not None
            self.page.show("you", text)
            self.run(commands)
        elif stage == "final" and rest is not None:
            self.page.show("you", text)
            self._talking = True
            if not normal(said):
                self.say(self.lines("called"))
            elif self.cloud:
                self._ask(said, sound)
            else:
                self.say(self.lines("unknown"))
        elif stage == "final":
            self._attention = 0.0

    def _remind(self, text: str, asking: bool = False) -> None:
        """A command for Windows without the name could come from the television. Say what is missing."""
        if self.clock() - self._reminded > self.REMIND:
            self._reminded = self.clock()
            text = text[:1].lower() + text[1:].rstrip(" .!?")
            self.page.show("knight", (f"Did you say “{text}”? " if asking else "") + f"Say my name first: “Knight, {text}”")

    def _note(self, message: dict[str, Any], understood: bool) -> None:
        """How quick it was goes into the log. What was said does not."""
        if "took" in message:
            log.info(
                "voice: %s after %.1f s of speech, written down in %.2f s, %.2f s behind, %s",
                message["stage"],
                message["length"],
                message["took"],
                message["waiting"],
                "understood" if understood else "nothing to do",
            )

    def _finish(self) -> None:
        """This utterance was understood."""
        self._done = self._number
        self.voice.drop(self._number)

    def _echo(self, text: str) -> bool:
        """The microphone sometimes picks up Knight itself."""
        if not self._spoken or not (self._speaking or self.clock() < self._until):
            return False
        plain = normal(text)
        close = difflib.SequenceMatcher(None, plain, self._spoken).ratio()
        return plain in self._spoken or close > 0.6

    # Dictation

    def _dictate(self, text: str, stage: str, sound: bytes) -> None:
        rest = called(text)
        said = text if rest is None else rest
        if stage == "running":
            self.page.show("you", said, final=False)
            return
        plain = normal(said)
        if plain in BREAKS:
            self._finish()
            self._type(BREAKS[plain])
            return
        commands = parse(said)
        if commands and (rest is not None or commands[0].name in WHILE_DICTATING):
            self._finish()
            self.run(commands)
            return
        if stage != "final":
            return
        if self.language != "english" and self.cloud:
            cloud, language = self.cloud, self.language
            self._away(lambda: cloud.transcribe(sound, [language]), self._type)
        else:
            self._type(said)

    def _type(self, text: str) -> None:
        if not text:
            return
        if not self.desk.front():
            self._stop_dictation()
            self.say(self.lines("own window"))
            return
        if self._typed and not self._typed[-1].endswith("\n") and not text.startswith("\n"):
            text = f" {text}"
        if self.desk.hands.type(text):
            self._typed.append(text)
        self.page.show("you", text.strip())

    def _stop_dictation(self) -> None:
        self.dictating = False
        self._typed.clear()

    # OpenAI

    def _away(self, work: Callable[[], Any], then: Callable[[Any], None]) -> None:
        """Does something slow on another thread, then continues on this one."""
        self._thinking = True

        def run() -> None:
            try:
                result = work()
            except Unreachable as e:
                log.warning("%s", e)
                self.page.later(self._no_answer)
            else:
                self.page.later(lambda: self._answered(then, result))

        threading.Thread(target=run, daemon=True).start()

    def _answered(self, then: Callable[[Any], None], result: Any) -> None:
        self._thinking = False
        then(result)
        self._tell()

    def _no_answer(self) -> None:
        self._thinking = False
        self.say(self.lines("no answer"))

    def _ask(self, said: str, sound: bytes) -> None:
        cloud = self.cloud
        assert cloud
        context = Context(lab=self.lab)

        def work() -> tuple[str, list[Command], str]:
            better = cloud.transcribe(sound, ["english", "hindi", "gujarati"]) if sound else said
            better = called(better) or better
            commands = parse(better, context)
            return (better, commands, "") if commands else (better, *cloud.understand(better))

        def then(result: tuple[str, list[Command], str]) -> None:
            text, commands, reply = result
            self._talking = True
            self.page.show("you", text)
            self.run(commands)
            if reply:
                self.say(reply)
            elif not commands:
                self.say(self.lines("unknown"))

        self._away(work, then)

    # Doing

    def run(self, commands: list[Command]) -> None:
        self.queue.extend(commands)
        self._next()

    def _next(self) -> None:
        while self.queue and not self._waiting:
            command = self.queue.popleft()
            before = native.front().hwnd if command.name in ("open", "site", "search") and self.queue else 0
            log.debug("does %s", command)
            if reply := self._do(command):
                self.say(reply)
            if before:
                now = self.clock()
                self._waiting = (before, now + 7, 0.0)

    def _look_for_window(self, now: float) -> None:
        """What was just opened needs a moment before anything can be typed into it."""
        assert self._waiting
        before, deadline, since = self._waiting
        front = native.front()
        if not since and front.hwnd not in (0, before) and front.title:
            self._waiting = (before, deadline, now)
        elif now > deadline or (since and now - since > 0.7):
            self._waiting = None
            self._next()

    def _do(self, c: Command) -> str | None:
        action = getattr(self, f"_do_{c.name}", None)
        if action:
            return action(c)  # type: ignore[no-any-return]
        if c.name in QUESTIONS:
            self._question = c.name
            self.page.send("do", name="look", value="")
        return None

    def scene(self, scene: dict[str, Any]) -> None:
        """The page answers what it sees."""
        question, self._question = self._question, ""
        battery = native.battery()
        percent = battery.percent if battery else None
        if question == "see":
            self.say(replies.see(scene, self.lines))
        elif question == "fingers":
            self.say(replies.fingers(scene, self.lines))
        elif question == "distance":
            self.say(replies.distance(scene, self.lines))
        elif question == "status":
            self.say(replies.status(scene, percent))

    def _tell_page(self, c: Command, reply: str | None = None) -> str | None:
        self.page.send("do", name=c.name, value=c.value, count=c.count)
        return self.lines(reply) if reply else None

    def _do_suit(self, c: Command) -> str | None:
        self.suited = c.value == "on"
        return self._tell_page(c, f"suit {c.value}")

    def _do_finish(self, c: Command) -> str | None:
        return self._tell_page(c, c.value if c.value in replies.LINES else None)

    def _do_view(self, c: Command) -> str | None:
        return self._tell_page(c, "vision" if c.value == "vision" else None)

    def _do_panel(self, c: Command) -> str | None:
        return self._tell_page(c)

    _do_lab = _do_element = _do_panel

    def _do_help(self, c: Command) -> str | None:
        return self._tell_page(Command("panel", "help"), "help")

    def _do_camera(self, c: Command) -> str | None:
        return self._tell_page(c, f"camera {c.value}")

    def _do_fire(self, c: Command) -> str | None:
        return self._tell_page(c) if self.page.guard.sees else self.lines("no hand")

    def _do_control(self, c: Command) -> str | None:
        guard = self.page.guard
        if c.value == "on":
            if not guard.sees:
                return self.lines("no hand")
            return None if guard.armed else self._tell_page(c)
        guard.stop("voice")
        return self.lines("released")

    def _do_window(self, c: Command) -> str | None:
        self.page.shape(c.value)
        return None

    def _do_keyboard(self, c: Command) -> str | None:
        self.page.toggle_keyboard()
        return None

    def _do_stop(self, c: Command) -> str | None:
        self.queue.clear()
        if self.dictating:
            return self._do_dictation(Command("dictation", "off"))
        if self.page.guard.armed:
            return self._do_control(Command("control", "off"))
        self.hush()
        self._attention = 0.0
        return None

    def _do_sleep(self, c: Command) -> str | None:
        self.page.send("do", name="voice", value="off")
        return self.lines("sleep")

    def _do_quit(self, c: Command) -> str | None:
        self._quit = self.clock() + 1.6
        return self.lines("quit")

    def _do_address(self, c: Command) -> str | None:
        self.lines.address = "" if c.value in ("nothing", "nobody") else c.value
        self.page.send("do", name="address", value=self.lines.address)
        return self.lines("address")

    def _do_open(self, c: Command) -> str | None:
        name = self.desk.open(c.value)
        return f"Opening {name}." if name else f"I can't find {c.value}."

    def _do_site(self, c: Command) -> str | None:
        return f"Opening {c.value}." if self.desk.site(c.value) else self.lines("unknown")

    def _do_search(self, c: Command) -> str | None:
        where, _, query = c.value.partition(":")
        self.desk.search(where, query)
        return f"Searching for {query}."

    def _do_type(self, c: Command) -> str | None:
        if not self.desk.front():
            return self.lines("own window")
        self.desk.hands.type(c.value)
        return None

    def _do_dictation(self, c: Command) -> str | None:
        if c.value == "off":
            self._stop_dictation()
            return self.lines("dictation off")
        if c.value != "on":
            if c.value != "english" and not self.cloud:
                return self.lines("needs key")
            self.language = c.value
        self._typed.clear()
        self.dictating = True
        return self.lines("dictation" if self.desk.front() else "dictation where")

    def _do_scratch(self, c: Command) -> str | None:
        if self._typed:
            self.desk.hands.erase(len(self._typed.pop()))
        else:
            self.desk.keys("ctrl+z")
        return None

    def _do_keys(self, c: Command) -> str | None:
        self.desk.keys(c.value, c.count)
        return None

    def _do_back(self, c: Command) -> str | None:
        self.desk.keys("alt+left")
        return None

    def _do_forward(self, c: Command) -> str | None:
        self.desk.keys("alt+right")
        return None

    def _do_click(self, c: Command) -> str | None:
        self.desk.hands.click(right=c.value == "right", times=2 if c.value == "double" else 1)
        return None

    def _do_scroll(self, c: Command) -> str | None:
        self.desk.hands.scroll((4 if c.value == "up" else -4) * c.count)
        return None

    def _do_zoom(self, c: Command) -> str | None:
        self.desk.hands.zoom((2 if c.value == "in" else -2) * c.count)
        return None

    def _do_volume(self, c: Command) -> str | None:
        self.desk.volume(c.value, c.count)
        return None

    def _do_front(self, c: Command) -> str | None:
        return None if self.desk.window(c.value) else self.lines("no window")

    def _do_lock(self, c: Command) -> str | None:
        if not self.desk.dry:
            native.lock()
        return None

    def _do_time(self, c: Command) -> str | None:
        return replies.clock(dt.datetime.now())

    def _do_date(self, c: Command) -> str | None:
        return replies.date(dt.datetime.now())

    def _do_battery(self, c: Command) -> str | None:
        b = native.battery()
        return replies.power(b.percent if b else None, bool(b and b.charging))

    def _do_who(self, c: Command) -> str | None:
        return self.lines("who")

    def _do_thanks(self, c: Command) -> str | None:
        return self.lines("thanks")

    def _do_hello(self, c: Command) -> str | None:
        return self.lines(f"hello {replies.part_of_day(dt.datetime.now())}")

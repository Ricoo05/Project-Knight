"""Control of the mouse must end by itself in every situation that could leave it stuck."""

from __future__ import annotations

import pytest

from knight.guard import AWAY, DEBOUNCE, DRAG, SILENCE, Guard
from knight.keys import LEFT, RIGHT, VK, WHEEL, Hands, Recorder


class World:
    def __init__(self) -> None:
        self.now = 100.0
        self.out = Recorder()
        self.reasons: list[str] = []
        self.guard = Guard(Hands(self.out), self.reasons.append, lambda: self.now)

    def run(self, seconds: float, hands: int | None = 1) -> None:
        """Lets time pass. `hands` is what the page reports, or None when it is silent."""
        end = self.now + seconds
        while self.now < end:
            self.now += 0.05
            if hands is not None:
                self.guard.beat(hands)
            self.guard.watch()

    def flags(self) -> list[int]:
        return [e[1] for e in self.out.events if e[0] == "mouse"]


@pytest.fixture
def world() -> World:
    w = World()
    w.run(0.2)
    assert w.guard.arm()
    return w


def test_needs_a_hand_to_start() -> None:
    w = World()
    assert not w.guard.arm()
    w.run(0.3, hands=0)
    assert not w.guard.arm()
    w.run(0.1, hands=1)
    assert w.guard.arm()


def test_nothing_happens_without_control() -> None:
    w = World()
    w.run(0.3)
    w.guard.move(0.5, 0.5)
    w.guard.click()
    w.guard.drag()
    w.guard.scroll(1)
    w.guard.zoom(1)
    assert w.out.events == []


def test_holds_while_everything_is_fine(world: World) -> None:
    world.run(30)
    assert world.guard.armed and world.reasons == []


def test_ends_when_the_page_hangs(world: World) -> None:
    world.run(SILENCE + 0.1, hands=None)
    assert not world.guard.armed and world.reasons == ["silence"]


def test_ends_when_the_hand_leaves(world: World) -> None:
    world.run(AWAY - 0.2, hands=0)
    assert world.guard.armed
    world.run(0.4, hands=0)
    assert not world.guard.armed and world.reasons == ["away"]


def test_ends_on_escape(world: World) -> None:
    world.out.down.add(VK["escape"])
    world.run(0.06)
    assert world.reasons == ["escape"]


def test_drops_what_it_drags(world: World) -> None:
    world.guard.drag()
    assert world.flags() == [LEFT[0]]
    world.run(DRAG + 0.1, hands=0)
    assert world.flags() == [LEFT[0], LEFT[1]]
    assert world.guard.armed


@pytest.mark.parametrize("ending", ["escape", "silence", "stop"])
def test_never_leaves_the_button_pressed(world: World, ending: str) -> None:
    world.guard.drag()
    if ending == "escape":
        world.out.down.add(VK["escape"])
        world.run(0.06)
    elif ending == "silence":
        world.run(SILENCE + 0.1, hands=None)
    else:
        world.guard.stop("test")
    assert world.flags()[-1] == LEFT[1] and not world.guard.dragging


def test_a_trembling_click_counts_once(world: World) -> None:
    world.guard.click()
    world.now += DEBOUNCE / 2
    world.guard.click()
    assert world.flags() == [*LEFT]
    world.now += DEBOUNCE
    world.guard.click(right=True)
    assert world.flags() == [*LEFT, *RIGHT]


def test_no_movement_from_an_old_position(world: World) -> None:
    world.now += 0.4
    world.guard.move(0.2, 0.2)
    assert world.out.events == []


def test_ignores_nonsense(world: World) -> None:
    world.guard.move(float("nan"), 0.5)
    world.guard.move(0.5, float("inf"))
    assert world.out.events == []
    world.guard.move(-3, 7)
    assert world.out.events == [("mouse", 0x8001, 0, 65535, 0)]


def test_gives_up_when_windows_refuses(world: World) -> None:
    world.out.works = False
    world.guard.move(0.5, 0.5)
    assert world.reasons == ["refused"]


def test_scroll_and_zoom(world: World) -> None:
    world.guard.scroll(-1)
    world.guard.zoom(1)
    ctrl = VK["ctrl"]
    assert world.out.events[0] == ("mouse", WHEEL, 0, 0, -120)
    assert [e[:2] for e in world.out.events[1:]] == [("key", ctrl), ("mouse", WHEEL), ("key", ctrl)]
    world.out.events.clear()
    world.out.down.add(ctrl)
    world.guard.zoom(1)
    assert world.out.events == [], "a Ctrl key that somebody holds must stay down"


def test_knows_how_long_nobody_was_there(world: World) -> None:
    world.run(1.0)
    assert world.guard.away < 0.1
    world.run(30.0, hands=0)
    assert 29 < world.guard.away < 31

"""What floats over Windows while a hand is in control: a ring at the pointer, and captions."""

from __future__ import annotations

import time

from System.Drawing import Bitmap, Color, Graphics, Pen, RectangleF, SizeF, SolidBrush, StringFormat
from System.Drawing.Drawing2D import GraphicsPath, LineCap, SmoothingMode
from System.Drawing.Imaging import PixelFormat
from System.Drawing.Text import TextRenderingHint

from . import native
from .dotnet import AMBER, DIM, ICE, INK, NIGHT, RED, colour, font


def _canvas(width: int, height: int) -> tuple[Bitmap, Graphics]:
    b = Bitmap(width, height, PixelFormat.Format32bppPArgb)
    g = Graphics.FromImage(b)
    g.SmoothingMode = SmoothingMode.AntiAlias
    g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit
    return b, g


def _handle(b: Bitmap, g: Graphics) -> int:
    g.Dispose()
    h = b.GetHbitmap(Color.FromArgb(0)).ToInt64()
    b.Dispose()
    return int(h)


class Ring:
    """Closes as thumb and finger close, so that a click never comes as a surprise."""

    STEPS = 14

    def __init__(self, scale: float) -> None:
        self.layer = native.Layer()
        self.scale = scale
        self.size = round(76 * scale)
        self._pictures: dict[tuple[int, int, bool], int] = {}
        self._state = (0, 0, False)

    def update(self, grip: float, hold: float, down: bool) -> None:
        n = self.STEPS
        self._state = (round(max(0.0, min(1.0, grip)) * n), round(max(0.0, min(1.0, hold)) * n * 2), down)
        self.follow()

    def follow(self) -> None:
        x, y = native.cursor()
        half = self.size // 2
        picture = self._pictures.get(self._state) or self._draw(self._state)
        self.layer.show(picture, self.size, self.size, x - half, y - half)

    def _draw(self, state: tuple[int, int, bool]) -> int:
        grip, hold, down = state[0] / self.STEPS, state[1] / self.STEPS / 2, state[2]
        s = self.scale
        b, g = _canvas(self.size, self.size)
        middle = self.size / 2
        r = (27 - 15 * grip) * s
        box = lambda q: RectangleF(middle - q, middle - q, 2 * q, 2 * q)  # noqa: E731
        shade, line = Pen(colour(NIGHT, 110), 4.5 * s), Pen(colour(AMBER if down else ICE, 235), 1.8 * s)
        g.DrawEllipse(shade, box(r))
        g.DrawEllipse(line, box(r))
        if down:
            g.FillEllipse(SolidBrush(colour(AMBER, 90)), box(r))
        if hold > 0.02:
            arc = Pen(colour(RED, 245), 3.2 * s)
            arc.StartCap = arc.EndCap = LineCap.Round
            g.DrawArc(arc, box(33 * s), -90.0, 360.0 * hold)
        self._pictures[state] = h = _handle(b, g)
        return h

    def hide(self) -> None:
        self.layer.hide()

    def close(self) -> None:
        self.layer.close()
        for h in self._pictures.values():
            native.gdi.DeleteObject(h)


class Caption:
    """What was heard and what Knight answers, while its window is small."""

    STAY = 3.6
    FADE = 0.35

    def __init__(self, scale: float, area: tuple[int, int, int, int]) -> None:
        self.layer = native.Layer()
        self.scale = scale
        self.area = area
        self._picture: tuple[int, int, int] | None = None
        self._lines: dict[str, str] = {}
        self._until = 0.0

    def say(self, who: str, text: str) -> None:
        if who == "you":
            self._lines.pop("knight", None)
        self._lines[who] = text.strip()
        self._until = time.monotonic() + self.STAY + min(4.0, len(text) / 28)
        self._draw()
        self._show(255)

    def tick(self) -> None:
        if self.layer.visible:
            left = self._until - time.monotonic()
            if left <= 0:
                self.clear()
            elif left < self.FADE:
                self._show(int(255 * left / self.FADE))

    def clear(self) -> None:
        self._lines.clear()
        self.layer.hide()

    def _show(self, alpha: int) -> None:
        if self._picture:
            handle, w, h = self._picture
            left, _, width, bottom = self.area
            self.layer.show(handle, w, h, left + (width - w) // 2, bottom - h - round(30 * self.scale), alpha)

    def _draw(self) -> None:
        s = self.scale
        rows = [(self._lines[w], f, c) for w, f, c in (("you", font(15 * s), DIM), ("knight", font(19 * s), INK)) if self._lines.get(w)]  # fmt: skip
        probe, g = _canvas(1, 1)
        limit = SizeF(min(760 * s, self.area[2] * 0.6), 400.0)
        sizes = [g.MeasureString(t, f, limit) for t, f, _ in rows]
        g.Dispose()
        probe.Dispose()
        if not sizes:
            return
        pad, gap = 20 * s, 5 * s
        w = round(max(z.Width for z in sizes) + 2 * pad)
        h = round(sum(z.Height for z in sizes) + gap * (len(rows) - 1) + 1.5 * pad)
        b, g = _canvas(w, h)
        shape, r = GraphicsPath(), 10 * s
        for x, y, turn in ((0, 0, 180), (w - 2 * r - 1, 0, 270), (w - 2 * r - 1, h - 2 * r - 1, 0), (0, h - 2 * r - 1, 90)):
            shape.AddArc(RectangleF(x, y, 2 * r, 2 * r), float(turn), 90.0)
        shape.CloseFigure()
        g.FillPath(SolidBrush(colour(NIGHT, 232)), shape)
        g.DrawPath(Pen(colour(ICE, 60), 1.0), shape)
        centred = StringFormat()
        centred.Alignment = centred.LineAlignment = type(centred.Alignment).Center
        y = 0.75 * pad
        for (text, face, ink), z in zip(rows, sizes, strict=True):
            g.DrawString(text, face, SolidBrush(colour(ink)), RectangleF(pad - 2, y, w - 2 * pad + 4, z.Height + 2), centred)
            y += z.Height + gap
        if self._picture:
            native.gdi.DeleteObject(self._picture[0])
        self._picture = (_handle(b, g), w, h)

    def close(self) -> None:
        self.layer.close()
        if self._picture:
            native.gdi.DeleteObject(self._picture[0])

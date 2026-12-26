"""An on-screen keyboard that never takes the focus, so that keys go where the cursor blinks."""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

from System.Drawing import Font, FontStyle, GraphicsUnit, Rectangle, RectangleF, SolidBrush, StringFormat, StringFormatFlags
from System.Drawing.Drawing2D import GraphicsPath, SmoothingMode
from System.Drawing.Text import TextRenderingHint
from System.Reflection import BindingFlags
from System.Windows.Forms import AutoScaleMode, Form, FormBorderStyle, FormStartPosition

from . import native
from .dotnet import AMBER, DIM, ICE, INK, KEY, NIGHT, PANEL, colour, font
from .keys import Hands

SHORTCUTS = {
    "Switch": ("alt", "tab"), "Desktop": ("win", "d"), "Windows": ("win", "tab"), "Copy": ("ctrl", "c"),
    "Paste": ("ctrl", "v"), "Undo": ("ctrl", "z"), "Select all": ("ctrl", "a"),
}  # fmt: skip
NAMES = {
    "Start": "win", "Esc": "escape", "Back": "backspace", "Del": "delete", "PgUp": "page up", "PgDn": "page down",
    "←": "left", "↑": "up", "→": "right", "↓": "down", "Mute": "mute", "Quieter": "volume down",
    "Louder": "volume up", "Play": "play",
}  # fmt: skip
HOLD = ("Ctrl", "Alt", "Shift")
ARROWS = "←↑→↓"
SHIFTED = dict(zip("1234567890-=[]\\;',./`", '!@#$%^&*()_+{}|:"<>?~', strict=True))
ROWS = [
    ["Start", "Switch", "Desktop", "Windows", "Copy", "Paste", "Undo", "Select all", "Mute", "Quieter", "Louder", "Move", "Hide"],
    ["Esc", *"1234567890-=", "Back"],
    ["Tab", *"QWERTYUIOP[]", "\\"],
    ["Ctrl", *"ASDFGHJKL;'", "Enter"],
    ["Shift", *"ZXCVBNM,./", "↑", "Del"],
    ["Fn", "Alt", "Home", "End", "Space", "PgUp", "PgDn", "←", "↓", "→"],
]  # fmt: skip
WIDE = {"Space": 5.0, "Shift": 1.9, "Ctrl": 1.5, "Tab": 1.45, "Back": 1.5, "Enter": 1.9}


class Keyboard:
    def __init__(self, area: Rectangle, hands: Hands, say: Callable[[], None] | None = None) -> None:
        self.hands = hands
        self.area = area
        self.typed = say or (lambda: None)
        self.visible = self.high = self.function = False
        self.held: list[str] = []
        self.hover: str | None = None
        self.down: str | None = None

        width = int(area.Width * 0.7)
        self.gap = max(3, round(width / 260))
        self.step = int(min(area.Height * 0.066, width / 16.5))
        self.height = self.step * len(ROWS) + self.gap * 3
        self.form = f = Form()
        f.AutoScaleMode = getattr(AutoScaleMode, "None")
        f.FormBorderStyle = getattr(FormBorderStyle, "None")
        f.StartPosition = FormStartPosition.Manual
        f.ShowInTaskbar = False
        f.TopMost = True
        f.Text = "Knight keyboard"
        f.BackColor = colour(NIGHT)
        f.Bounds = Rectangle(area.Left + 16, area.Bottom - 16 - self.height, width, self.height)
        f.GetType().GetProperty("DoubleBuffered", BindingFlags.NonPublic | BindingFlags.Instance).SetValue(f, True)
        self.hwnd = f.Handle.ToInt64()
        native.style(self.hwnd, native.NO_ACTIVATE | native.TOOL)
        native.frame(self.hwnd, NIGHT, INK)

        self.large, self.small = font(max(13, self.step * 0.33)), font(max(11, self.step * 0.235))
        self.arrows = Font("Segoe UI", float(max(13, self.step * 0.33)), FontStyle.Regular, GraphicsUnit.Pixel)
        self.centred = StringFormat()
        self.centred.Alignment = self.centred.LineAlignment = type(self.centred.Alignment).Center
        self.centred.FormatFlags = StringFormatFlags.NoWrap
        self.brush = {c: SolidBrush(colour(c)) for c in (INK, DIM, ICE, AMBER, NIGHT, PANEL, KEY, 0x24404F)}
        self._arrange()
        f.Paint += self._paint
        f.MouseDown += self._press
        f.MouseUp += self._release
        f.MouseMove += self._point
        f.MouseLeave += lambda *_: self._over(None)

    def _arrange(self) -> None:
        self.boxes: list[tuple[str, Rectangle]] = []
        for j, keys in enumerate(ROWS):
            row = ["Esc", *(f"F{n}" for n in range(1, 13)), "Back"] if self.function and j == 1 else keys
            unit = (self.form.Width - self.gap * 3) / sum(WIDE.get(k, 1.0) for k in row)
            x = self.gap * 1.5
            for k in row:
                w = unit * WIDE.get(k, 1.0)
                top = int(self.gap * 1.5) + j * self.step
                box = Rectangle(round(x + self.gap / 2), top + self.gap // 2, round(w) - self.gap, self.step - self.gap)
                self.boxes.append((k, box))
                x += w

    def _paint(self, _: Any, e: Any) -> None:
        g = e.Graphics
        g.SmoothingMode = SmoothingMode.AntiAlias
        g.TextRenderingHint = TextRenderingHint.ClearTypeGridFit
        for k, r in self.boxes:
            if not r.IntersectsWith(e.ClipRectangle):
                continue
            lit = k in self.held or self.down == k or (k == "Fn" and self.function)
            plain = len(k) == 1 and k not in ARROWS
            back = AMBER if lit else 0x24404F if self.hover == k else KEY if plain else PANEL
            shape, q = GraphicsPath(), self.gap * 2
            for x, y, turn in ((r.Left, r.Top, 180), (r.Right - q, r.Top, 270), (r.Right - q, r.Bottom - q, 0), (r.Left, r.Bottom - q, 90)):  # fmt: skip
                shape.AddArc(RectangleF(x, y, q, q), float(turn), 90.0)
            shape.CloseFigure()
            g.FillPath(self.brush[back], shape)
            label = SHIFTED.get(k, k) if "Shift" in self.held else k
            ink = NIGHT if lit else INK if plain or self.hover == k else DIM
            box = RectangleF(r.Left - 6, r.Top, r.Width + 12, r.Height)
            face = self.arrows if k in ARROWS else self.large if len(label) == 1 else self.small
            g.DrawString(label, face, self.brush[ink], box, self.centred)

    def _hit(self, e: Any) -> str | None:
        return next((k for k, r in self.boxes if r.Contains(e.Location)), None)

    def _refresh(self, key: str | None) -> None:
        for k, r in self.boxes:
            if k == key:
                self.form.Invalidate(r)

    def _over(self, key: str | None) -> None:
        if key != self.hover:
            self._refresh(self.hover)
            self.hover = key
            self._refresh(key)

    def _point(self, _: Any, e: Any) -> None:
        self._over(self._hit(e))

    def _press(self, _: Any, e: Any) -> None:
        self.down = self._hit(e)
        self._refresh(self.down)

    def _release(self, _: Any, e: Any) -> None:
        key, was = self._hit(e), self.down
        self.down = None
        self._refresh(was)
        # Sliding off a key before letting go cancels it.
        if key and key == was:
            self.tap(key)

    def tap(self, key: str) -> None:
        if key == "Move":
            self.high = not self.high
            self.form.Top = self.area.Top + 16 if self.high else self.area.Bottom - 16 - self.height
        elif key == "Hide":
            self.hide()
        elif key == "Fn":
            self.function = not self.function
            self._arrange()
        elif key in HOLD:
            if key in self.held:
                self.held.remove(key)
            else:
                self.held.append(key)
        else:
            names = SHORTCUTS.get(key) or (*(h.lower() for h in self.held), NAMES.get(key, key.lower()))
            self.held.clear()
            self.hands.keys(*names)
            self.typed()
        self.form.Invalidate()

    def toggle(self) -> None:
        if self.visible:
            self.hide()
            return
        self.visible = True
        native.float_above(self.hwnd)

    def hide(self) -> None:
        if self.visible:
            native.user.ShowWindow(self.hwnd, 0)
        self.visible = False
        self.held.clear()
        self.hover = self.down = None

    def close(self) -> None:
        self.hide()
        self.form.Dispose()

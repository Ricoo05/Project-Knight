"""Asks for the OpenAI key in a window of its own, so that it never passes through the page."""

from __future__ import annotations

from typing import Any

from System.Drawing import Point, Size
from System.Windows.Forms import (
    AutoScaleMode,
    BorderStyle,
    Button,
    DialogResult,
    FlatStyle,
    Form,
    FormBorderStyle,
    FormStartPosition,
    Label,
    TextBox,
)

from . import native, vault
from .cloud import Cloud, Unreachable
from .dotnet import DIM, ICE, INK, KEY, NIGHT, PANEL, RED, colour, font


class KeyDialog:
    def __init__(self, owner: Form, scale: float) -> None:
        self.owner = owner
        px = lambda v: round(v * scale)  # noqa: E731
        self.form = f = Form()
        f.Text = "OpenAI key"
        f.AutoScaleMode = getattr(AutoScaleMode, "None")
        f.FormBorderStyle = FormBorderStyle.FixedDialog
        f.StartPosition = FormStartPosition.CenterParent
        f.MinimizeBox = f.MaximizeBox = f.ShowInTaskbar = False
        f.BackColor = colour(PANEL)
        f.ForeColor = colour(INK)
        f.ClientSize = Size(px(520), px(262))
        native.frame(f.Handle.ToInt64(), PANEL, INK)

        def text(words: str, y: int, height: int, size: float, ink: int) -> Label:
            label = Label()
            label.Text = words
            label.Font = font(size * scale)
            label.ForeColor = colour(ink)
            label.Location = Point(px(24), px(y))
            label.Size = Size(px(472), px(height))
            label.UseCompatibleTextRendering = True
            f.Controls.Add(label)
            return label

        text(
            "Paste a secret key from platform.openai.com/api-keys. Windows keeps it in its Credential Manager, "
            "for your account only. OpenAI charges your account for what is used.",
            22, 62, 14, INK,
        )  # fmt: skip
        self.box = box = TextBox()
        box.UseSystemPasswordChar = True
        box.BorderStyle = BorderStyle.FixedSingle
        box.BackColor = colour(KEY)
        box.ForeColor = colour(INK)
        box.Font = font(16 * scale)
        box.Location = Point(px(24), px(98))
        box.Size = Size(px(472), px(30))
        f.Controls.Add(box)
        self.note = text("", 142, 44, 13, DIM)

        def button(words: str, x: int, back: int, ink: int) -> Button:
            b = Button()
            b.Text = words
            b.Font = font(14 * scale)
            b.FlatStyle = FlatStyle.Flat
            b.FlatAppearance.BorderSize = 0
            b.BackColor = colour(back)
            b.ForeColor = colour(ink)
            b.Location = Point(px(x), px(204))
            b.Size = Size(px(112), px(36))
            b.UseCompatibleTextRendering = True
            f.Controls.Add(b)
            return b

        self.save = button("Save", 384, ICE, NIGHT)
        cancel = button("Cancel", 262, KEY, INK)
        cancel.DialogResult = DialogResult.Cancel
        self.save.Click += self._save
        f.AcceptButton = self.save
        f.CancelButton = cancel

    def _save(self, *_: Any) -> None:
        key = str(self.box.Text).strip()
        if not key.startswith("sk-") or len(key) < 20:
            self._say("That does not look like an OpenAI key. They begin with sk-.", RED)
            return
        self._say("Checking with OpenAI …", DIM)
        self.form.Refresh()
        try:
            Cloud(key).valid()
        except Unreachable as e:
            self._say(f"{e}. Check the key and your connection, then try again.", RED)
            return
        vault.store(key)
        self.form.DialogResult = DialogResult.OK

    def _say(self, words: str, ink: int) -> None:
        self.note.ForeColor = colour(ink)
        self.note.Text = words

    def ask(self) -> bool:
        try:
            return bool(self.form.ShowDialog(self.owner) == DialogResult.OK)
        finally:
            self.form.Dispose()

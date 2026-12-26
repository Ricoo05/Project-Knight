"""The window of the setup. Drawn by hand on one canvas, over a picture made by web/tools/setup-window.ts."""

from __future__ import annotations

import ctypes as C
import queue
import threading
import tkinter as tk
from collections.abc import Callable
from pathlib import Path
from tkinter import font as tkfont

from ..paths import FONTS, ICON, MODELS
from ..voice.models import missing
from . import work

INK, DIM, FAINT, LINE, ICE, RED, NIGHT = "#edf8ff", "#8fc1ea", "#4a7fb5", "#123f70", "#9bd8ff", "#ff5c4d", "#030b17"
WIDTH, HEIGHT = 620, 452
SCALES = (100, 125, 150, 200)
LEFT, RIGHT = 38.0, WIDTH - 38.0
CELLS = 68


class Row:
    def __init__(self, name: str, title: str, size: str, words: str, fixed: bool = False, on: bool = True) -> None:
        self.name, self.title, self.size, self.words, self.fixed, self.on = name, title, size, words, fixed, on
        self.share: float | None = 0.0


class Window:
    def __init__(self, arguments: list[str]) -> None:
        self.arguments = arguments
        C.windll.user32.SetProcessDpiAwarenessContext(C.c_void_p(-4))
        C.windll.shell32.SetCurrentProcessExplicitAppUserModelID("Ricoo05.ProjectKnight")
        for name in ("saira.ttf", "saira-bold.ttf"):
            C.windll.gdi32.AddFontResourceExW(str(FONTS / name), 0x10, None)
        self.root = root = tk.Tk()
        root.withdraw()
        root.title("Knight setup")
        root.configure(bg=NIGHT)
        root.resizable(False, False)
        root.iconbitmap(str(ICON))
        # The pictures exist for these sizes. Any other display gets the nearest one.
        percent = min(SCALES, key=lambda p: abs(p - C.windll.user32.GetDpiForSystem() / 0.96))
        self.picture = tk.PhotoImage(master=root, file=str(Path(__file__).with_name(f"window-{percent}.png")))
        self.scale = s = percent / 100
        w, h = round(WIDTH * s), round(HEIGHT * s)
        root.geometry(f"{w}x{h}+{(root.winfo_screenwidth() - w) // 2}+{(root.winfo_screenheight() - h) // 3}")
        self.canvas = tk.Canvas(root, width=w, height=h, bg=NIGHT, highlightthickness=0)
        self.canvas.pack()
        self.faces = {
            name: tkfont.Font(family="Saira", size=-round(size * s), weight=weight)  # type: ignore[arg-type]
            for name, size, weight in (("title", 16, "bold"), ("text", 15.5, "normal"), ("small", 13.5, "normal"))
        }
        voice = sum(m.size for m in missing(MODELS))
        again = work.ready()
        self.rows = [
            Row("hands", "Hands and armour", "30 MB", "Tracking, desktop control and the element lab.", fixed=True),
            Row(
                "voice",
                "Voice",
                f"{work.megabytes(voice)} MB",
                "Knight listens and answers. What you say stays on this computer.",
            ),
            Row("shortcut", "Shortcut on the desktop", "", "", on=not again),
        ]
        self.rows[0].share = 1.0 if again else 0.0
        self.rows[1].share = 0.0 if voice else 1.0
        self.busy = self.done = False
        self.trouble = ""
        self.detail = ""
        self.hover = ""
        self.boxes: dict[str, tuple[float, float, float, float]] = {}
        self.events: queue.SimpleQueue[Callable[[], None]] = queue.SimpleQueue()
        self.setup = work.Setup(lambda *a: self.events.put(lambda: self._report(*a)))
        self.phase = 0.0

        root.protocol("WM_DELETE_WINDOW", self.close)
        root.bind("<Return>", lambda _: self.press("go"))
        root.bind("<Escape>", lambda _: self.close())
        self.canvas.bind("<Button-1>", lambda e: self.press(self._at(e.x, e.y)))
        self.canvas.bind("<Motion>", lambda e: self._point(self._at(e.x, e.y)))
        self.draw()
        root.update_idletasks()
        self._frame()
        root.deiconify()

    def run(self) -> None:
        self._pump()
        self.root.mainloop()

    def _frame(self) -> None:
        hwnd = C.windll.user32.GetParent(self.root.winfo_id())
        for which, value in ((20, 1), (35, 0x170B03), (36, 0xFFF8ED)):
            v = C.c_int(value)
            C.windll.dwmapi.DwmSetWindowAttribute(hwnd, which, C.byref(v), 4)

    # Drawing

    def _text(
        self, x: float, y: float, words: str, face: str = "text", fill: str = INK, anchor: str = "w", wrap: float = 0
    ) -> None:
        s = self.scale
        self.canvas.create_text(
            x * s, y * s, text=words, font=self.faces[face], fill=fill, anchor=anchor, width=wrap * s,  # type: ignore[arg-type]
        )  # fmt: skip

    def _box(self, name: str, x0: float, y0: float, x1: float, y1: float) -> None:
        self.boxes[name] = (x0, y0, x1, y1)

    def draw(self) -> None:
        c, s = self.canvas, self.scale
        c.delete("all")
        self.boxes.clear()
        c.create_image(0, 0, image=self.picture, anchor="nw")
        if self.trouble:
            self._text(LEFT, 108, self.trouble, fill=RED, anchor="nw", wrap=RIGHT - LEFT)
        elif self.busy:
            self._text(LEFT, 122, "Setting up. This is only needed once.")
            self._text(LEFT, 145, self.detail, "small", DIM)
        else:
            self._text(LEFT, 122, "Everything goes into Knight's own folder.")
            self._text(LEFT, 145, "Choose what you want. You can add the voice later in the settings.", "small", DIM)
        y = 168.0
        for row in self.rows:
            tall = 64 if row.words else 46
            self._row(row, y, tall)
            y += tall
        c.create_line(LEFT * s, y * s, RIGHT * s, y * s, fill=LINE)
        words = "Cancel" if self.busy else "Try again" if self.trouble else "Set up"
        self._button("go", words, RIGHT - 132, y + 22, quiet=self.busy)

    def _row(self, row: Row, y: float, tall: float) -> None:
        c, s = self.canvas, self.scale
        c.create_line(LEFT * s, y * s, RIGHT * s, y * s, fill=LINE)
        lit = row.on or row.fixed
        middle = y + (21 if row.words else tall / 2)
        edge = INK if self.hover == row.name and not row.fixed and not self.busy else ICE if lit else FAINT
        c.create_rectangle(39 * s, (middle - 8) * s, 55 * s, (middle + 8) * s, outline=edge, width=round(1.4 * s))
        if lit:
            c.create_rectangle(43 * s, (middle - 4) * s, 51 * s + 1, (middle + 4) * s + 1, fill=edge, outline="")
        self._text(72, middle, row.title, fill=INK if lit else DIM)
        if row.words:
            self._text(72, middle + 21, row.words, "small", DIM)
        if row.size:
            finished = row.share == 1.0
            self._text(RIGHT, middle, "Ready" if finished else row.size, "small", INK if finished else DIM, "e")
        if self.busy and lit and row.name != "shortcut" and row.share != 0:
            self._progress(row.share, y + tall - 6)
        if not row.fixed and not self.busy:
            self._box(row.name, LEFT, y, RIGHT, y + tall)

    def _progress(self, share: float | None, y: float) -> None:
        """Cells that light up one after another. While the size is unknown, a few of them wander."""
        c, s = self.canvas, self.scale
        step = (RIGHT - LEFT) / CELLS
        way = CELLS - 14
        start = way * (1 - abs(2 * (self.phase % 1) - 1))
        for i in range(CELLS):
            on = start <= i < start + 14 if share is None else i < round(share * CELLS)
            x = LEFT + i * step
            c.create_rectangle(x * s, y * s, (x + step - 2) * s, (y + 4) * s, fill=ICE if on else LINE, outline="")

    def _button(self, name: str, words: str, x: float, y: float, quiet: bool) -> None:
        s = self.scale
        hot = self.hover == name
        fill = NIGHT if quiet else INK if hot else ICE
        w, h, cut = 132, 40, 11
        points = [x + cut, y, x + w, y, x + w, y + h - cut, x + w - cut, y + h, x, y + h, x, y + cut]
        self.canvas.create_polygon(
            [v * s for v in points], fill=fill, outline=(INK if hot else FAINT) if quiet else fill, width=round(1.4 * s)
        )  # fmt: skip
        self._text(x + w / 2, y + h / 2, words, "text" if quiet else "title", INK if quiet else NIGHT, "center")
        self._box(name, x, y, x + w, y + h)

    # Doing

    def _at(self, x: int, y: int) -> str:
        x, y = int(x / self.scale), int(y / self.scale)
        return next((n for n, (a, b, c, d) in self.boxes.items() if a <= x <= c and b <= y <= d), "")

    def _point(self, name: str) -> None:
        if name != self.hover:
            self.hover = name
            self.canvas.configure(cursor="hand2" if name else "")
            self.draw()

    def press(self, name: str) -> None:
        if name == "go":
            if self.busy:
                self.close()
            else:
                self._begin()
        elif not self.busy:
            for row in self.rows:
                if row.name == name and not row.fixed:
                    row.on = not row.on
            self.draw()

    def _begin(self) -> None:
        self.busy, self.trouble, self.detail = True, "", "Starting"
        self.setup.cancelled.clear()
        voice, link = self.rows[1].on, self.rows[2].on

        def job() -> None:
            try:
                self.setup.run(voice, link)
            except work.Cancelled:
                return
            except Exception as e:
                words = str(e) if isinstance(e, work.Problem) else f"That did not work: {e}"
                self.events.put(lambda: self._fail(words))
            else:
                self.events.put(self._finish)

        threading.Thread(target=job, daemon=True).start()
        self.draw()

    def _report(self, part: str, share: float | None, detail: str) -> None:
        for row in self.rows:
            if row.name == part:
                row.share = share
        self.detail = detail

    def _fail(self, words: str) -> None:
        self.busy, self.trouble = False, words

    def _finish(self) -> None:
        self.done = True
        work.start(self.arguments)
        self.root.destroy()

    def _pump(self) -> None:
        changed = self.busy
        while not self.events.empty():
            self.events.get()()
            changed = True
        if self.done:
            return
        if changed:
            self.phase += 0.012
            self.draw()
        self.root.after(33, self._pump)

    def close(self) -> None:
        self.setup.cancel()
        if work.ready():
            # Hands and armour work without the voice.
            work.start(self.arguments)
        self.root.destroy()

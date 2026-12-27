"""The window around the page, and everything the page is allowed to ask of Windows.

The page draws and sees. It cannot reach the internet or the disk, and only the messages listed in `Studio` have an
effect here. Whether a hand may move the mouse is decided by `Guard`, not by the page.
"""

from __future__ import annotations

import base64
import json
import logging
import os
import subprocess
import sys
import threading
from collections.abc import Callable
from functools import wraps
from pathlib import Path
from typing import Any

from Microsoft.Web.WebView2.Core import CoreWebView2HostResourceAccessKind as Access
from Microsoft.Web.WebView2.Core import CoreWebView2PermissionKind as Permission
from Microsoft.Web.WebView2.Core import CoreWebView2PermissionState as Decision
from Microsoft.Web.WebView2.WinForms import CoreWebView2CreationProperties, WebView2
from System import Action
from System.Drawing import Color, Icon, Rectangle
from System.Windows.Forms import (
    Application,
    AutoScaleMode,
    CloseReason,
    DockStyle,
    Form,
    FormBorderStyle,
    FormStartPosition,
    FormWindowState,
    Screen,
    SystemInformation,
    Timer,
)

from . import __version__, native, vault
from .assistant import Assistant
from .cloud import Cloud
from .desk import Desk
from .dialog import KeyDialog
from .dotnet import INK, NIGHT, colour
from .guard import Guard
from .keyboard import Keyboard
from .keys import Hands, Recorder, Windows
from .machine import Machine
from .options import Options
from .overlay import Caption, Ring
from .paths import APP, DATA, ICON, ROOT
from .voice.link import Voice

log = logging.getLogger("knight")

TITLE = "Knight"
HOST = "project-knight.local"
PAGE = f"https://{HOST}/index.html"
#: What Windows answers while the browser of a Knight that just ended still uses the same folder, and how often to
#: ask again, twice a second.
BUSY, PATIENCE = 0x800700AA, 40
#: The page is packaged with everything it needs. The browser underneath may not look anything else up.
FLAGS = [
    f"--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE {HOST}",
    "--autoplay-policy=no-user-gesture-required",
    "--disable-background-timer-throttling",
    "--disable-renderer-backgrounding",
    "--disable-backgrounding-occluded-windows",
    "--disable-features=CalculateNativeWinOcclusion,msSmartScreenProtection,HardwareMediaKeyHandling",
    "--disable-background-networking",
    "--disable-component-update",
    "--disable-domain-reliability",
    "--force_high_performance_gpu",
]


def safely(function: Callable[..., Any]) -> Callable[..., Any]:
    """An exception inside a .NET event would end the program. It goes to the log, and the mouse is let go."""

    @wraps(function)
    def run(self: Studio, *arguments: Any) -> Any:
        try:
            return function(self, *arguments)
        except Exception:
            log.exception("in %s", function.__name__)
            self.guard.stop("error")
            return None

    return run


class Studio:
    def __init__(self, options: Options) -> None:
        self.options = options
        self._worked_in = native.user.GetForegroundWindow()
        native.floating = not options.hidden
        self.hands = Hands(Recorder() if options.dry else Windows())
        self.guard = Guard(self.hands, self._stopped)
        self.compact = self.immersive = False
        self._before: tuple[Any, Any] | None = None
        self._web: Any = None
        self._power: native.Battery | None = None
        self._ticks = 0
        self._tries = 0

        self.form = f = Form()
        f.Text = TITLE
        f.Icon = Icon(str(ICON))
        f.AutoScaleMode = getattr(AutoScaleMode, "None")
        f.BackColor = colour(NIGHT)
        f.StartPosition = FormStartPosition.Manual
        screen = Screen.PrimaryScreen
        self.area, self.whole = screen.WorkingArea, screen.Bounds
        self.scale = native.scale(f.Handle.ToInt64())
        if options.hidden:
            # A screen of the same size, next to the real ones.
            aside = SystemInformation.VirtualScreen.Left - 2 * self.whole.Right
            self.area = Rectangle(self.area.X + aside, self.area.Y, self.area.Width, self.area.Height)
            self.whole = Rectangle(self.whole.X + aside, self.whole.Y, self.whole.Width, self.whole.Height)
        area = self.area
        native.frame(f.Handle.ToInt64(), NIGHT, INK)
        if options.size:
            w, h = options.size
            f.ClientSize = type(f.ClientSize)(w, h)
            f.Location = type(f.Location)(area.Left, area.Top)
        else:
            f.Bounds = Rectangle.Inflate(area, -int(area.Width / 14), -int(area.Height / 14))
            f.WindowState = FormWindowState.Maximized
        f.ShowInTaskbar = not options.hidden
        self._step_back()

        self.keyboard = Keyboard(area, self.hands)
        self.ring = Ring(self.scale)
        self.caption = Caption(self.scale, (area.Left, area.Top, area.Width, area.Bottom))
        self.voice = Voice(self._from_voice, enabled=options.voice)
        self.desk = Desk(self.hands, os.getpid(), dry=options.dry)
        self.assistant = Assistant(self, self.desk, self.voice)

        self.view = v = WebView2()
        v.Dock = DockStyle.Fill
        # The page covers all of it. But a view that could be see-through is put on the screen by Windows, together with
        # everything else. A solid one goes to the display directly, and then all work on the graphics card waits for
        # the display after each picture: finding the hands takes 166 ms instead of 20.
        v.DefaultBackgroundColor = Color.Transparent
        v.AllowExternalDrop = False
        v.CreationProperties = self._properties()
        v.CoreWebView2InitializationCompleted += self._created
        f.Controls.Add(v)
        f.Shown += self._shown
        f.Resize += self._resized
        f.FormClosing += self._closing

        self._closed = threading.Event()
        threading.Thread(target=self._gauges, name="gauges", daemon=True).start()

        self.timer = Timer()
        self.timer.Interval = 30
        self.timer.Tick += self._tick
        self.actions: dict[str, Callable[[dict[str, Any]], object]] = {
            "ready": self._ready,
            "beat": lambda m: self.guard.beat(int(m["hands"])),
            "move": self._move,
            "click": lambda m: self.guard.click(),
            "right": lambda m: self.guard.click(right=True),
            "down": lambda m: self.guard.drag(),
            "up": lambda m: self.guard.release(),
            "scroll": lambda m: self.guard.scroll(m["step"]),
            "zoom": lambda m: self.guard.zoom(m["step"]),
            "keyboard": lambda m: self.toggle_keyboard(),
            "arm": lambda m: self.arm(m["on"], m["why"]),
            "window": lambda m: self.shape(m["op"]),
            "audio": lambda m: self.voice.hear(base64.b64decode(m["pcm"])),
            "listen": lambda m: self.assistant.listen(),
            "say": lambda m: self.assistant.say(str(m["text"])[:500]),
            "said": lambda m: self.assistant.said(int(m["id"])),
            "scene": lambda m: self.assistant.scene(m),
            "setting": lambda m: self.assistant.setting(m["name"], m["value"]),
            "key": lambda m: self._key(m["action"]),
            "report": lambda m: log.warning("page: %s", str(m["text"])[:600]),
            "vitals": lambda m: log.info("page: %s", str(m["text"])[:600]),
        }

    # The window

    def _properties(self) -> Any:
        p = CoreWebView2CreationProperties()
        flags = list(FLAGS)
        o = self.options
        if o.camera or o.microphone:
            flags += ["--use-fake-device-for-media-stream"]
        if o.camera:
            flags += [f'--use-file-for-fake-video-capture="{o.camera.resolve()}"']
        if o.microphone:
            flags += [f'--use-file-for-fake-audio-capture="{o.microphone.resolve()}"']
        if o.debug:
            flags += [f"--remote-debugging-port={o.debug}"]
        if o.dry:
            # Nobody asked to hear a test.
            flags += ["--mute-audio"]
        p.AdditionalBrowserArguments = " ".join(f'"{x}"' if " " in x and '"' not in x else x for x in flags)
        p.UserDataFolder = str(DATA / "webview")
        p.Language = "en"
        return p

    @safely
    def _shown(self, *_: Any) -> None:
        if self.options.hidden:
            # Opening always takes the keyboard. Give it back at once.
            native.user.SetForegroundWindow(self._worked_in)
        self.timer.Start()
        self._open()

    def _open(self) -> None:
        self._pending = self.view.EnsureCoreWebView2Async(None)

    def _give_up(self, words: str) -> None:
        if not self.options.dry:
            native.user.MessageBoxW(None, words, TITLE, 0x30)
        self.form.Close()

    @safely
    def _created(self, _: Any, e: Any) -> None:
        if not e.IsSuccess:
            busy = e.InitializationException.HResult & 0xFFFFFFFF == BUSY
            if busy and self._tries < PATIENCE:
                self._tries += 1
                threading.Timer(0.5, lambda: self.later(self._open)).start()
                return
            log.error("WebView2: %s", e.InitializationException)
            if busy:
                self._give_up("The last Knight is still closing. Wait a moment, then start Knight again.")
            else:
                self._give_up(
                    "Knight needs the Microsoft Edge WebView2 Runtime, which is part of Windows 11. Install it from "
                    "developer.microsoft.com/microsoft-edge/webview2, then start Knight again."
                )
            return
        self._web = web = self.view.CoreWebView2
        s = web.Settings
        s.AreDefaultContextMenusEnabled = False
        s.AreDevToolsEnabled = bool(self.options.debug)
        s.AreBrowserAcceleratorKeysEnabled = False
        s.AreHostObjectsAllowed = False
        s.IsStatusBarEnabled = False
        s.IsZoomControlEnabled = False
        s.IsPinchZoomEnabled = False
        s.IsSwipeNavigationEnabled = False
        s.IsPasswordAutosaveEnabled = False
        s.IsGeneralAutofillEnabled = False
        s.IsReputationCheckingRequired = False
        web.SetVirtualHostNameToFolderMapping(HOST, str(APP), Access.DenyCors)
        web.NavigationStarting += self._navigates
        web.NewWindowRequested += lambda _, e: setattr(e, "Handled", True)
        web.PermissionRequested += self._permits
        web.WebMessageReceived += self._received
        web.ProcessFailed += self._failed
        web.Navigate(PAGE)

    @safely
    def _navigates(self, _: Any, e: Any) -> None:
        if e.Uri.split("?")[0] != PAGE:
            e.Cancel = True
        self.guard.stop("reload")

    @safely
    def _permits(self, _: Any, e: Any) -> None:
        own = e.Uri.startswith(f"https://{HOST}/")
        e.State = Decision.Allow if own and e.PermissionKind in (Permission.Camera, Permission.Microphone) else Decision.Deny
        e.SavesInProfile = False

    @safely
    def _failed(self, _: Any, e: Any) -> None:
        log.error("browser process failed: %s", e.ProcessFailedKind)
        self.guard.stop("failure")
        kind = str(e.ProcessFailedKind)
        if "RenderProcessExited" in kind:
            self._web.Reload()
        elif "BrowserProcessExited" in kind:
            self._give_up("The part of Knight that draws and sees has ended unexpectedly. Start Knight again.")

    @safely
    def _resized(self, *_: Any) -> None:
        if self.form.WindowState == FormWindowState.Minimized:
            self.guard.stop("minimized")

    @safely
    def _closing(self, _: Any, e: Any) -> None:
        self.timer.Stop()
        self._closed.set()
        self.guard.stop("closing")
        self.voice.close()
        for part in (self.ring, self.caption, self.keyboard):
            part.close()
        if e.CloseReason != CloseReason.WindowsShutDown:
            self.view.Dispose()

    @safely
    def _tick(self, *_: Any) -> None:
        self.guard.watch()
        self.caption.tick()
        self.assistant.tick()
        if self.guard.armed:
            self.ring.follow()
        self._ticks += 1
        if self._ticks % 300 == 0:
            self._tell_power()
            self._go_first()
            if self.guard.away < 60 and not self.options.hidden:
                native.stay_awake()

    def later(self, function: Callable[[], object]) -> None:
        """Runs something on the thread that owns the window."""
        if not self.form.IsDisposed and self.form.IsHandleCreated:
            self.form.BeginInvoke(Action(lambda: self._run(function)))

    @safely
    def _run(self, function: Callable[[], object]) -> None:
        function()

    def _step_back(self) -> None:
        """A hidden window leaves the keyboard to whoever is working. Windows forgets this when the frame changes."""
        if self.options.hidden:
            native.never_in_front(self.form.Handle.ToInt64())

    def shape(self, op: str) -> None:
        f = self.form
        if op == "mini":
            self._compact(True)
        elif op == "studio":
            self.guard.stop("studio")
            self._compact(False)
            if not self.options.hidden:
                f.Activate()
        elif op == "side" and self.compact:
            area, margin = self.area, round(16 * self.scale)
            f.Left = area.Left + margin if f.Left > area.Left + area.Width // 2 else area.Right - f.Width - margin
        elif op == "immersive" and not self.compact:
            self._borderless(not self.immersive)
            self._tell_shape()
        elif op == "minimize":
            f.WindowState = FormWindowState.Minimized
        elif op == "close":
            f.Close()
        elif op == "setup":
            self._setup()

    def _setup(self) -> None:
        """Goes back to the setup to add the voice. It runs on the Python that Knight's own was made from."""
        if self.options.dry:
            log.info("setup")
            return
        base = Path(sys.base_prefix, "pythonw.exe")
        subprocess.Popen([str(base), "-I", str(ROOT / "knight.pyw"), "--setup"], cwd=ROOT)
        self.form.Close()

    def _borderless(self, on: bool) -> None:
        f = self.form
        if on == self.immersive:
            return
        self.immersive = on
        if on:
            self._before = (f.WindowState, f.RestoreBounds if f.WindowState == FormWindowState.Maximized else f.Bounds)
            f.WindowState = FormWindowState.Normal
            f.FormBorderStyle = getattr(FormBorderStyle, "None")
            f.Bounds = self.whole
        else:
            self._restore()
        self._step_back()

    def _restore(self) -> None:
        if self._before:
            state, bounds = self._before
            self._before = None
            f = self.form
            f.FormBorderStyle = FormBorderStyle.Sizable
            f.Bounds = bounds
            f.WindowState = state

    def _compact(self, on: bool) -> None:
        if on == self.compact:
            return
        self._borderless(False)
        f = self.form
        self.compact = on
        # The page changes first, so that the large interface never flashes in the small window.
        self._tell_shape()
        if on:
            self._before = (f.WindowState, f.RestoreBounds if f.WindowState == FormWindowState.Maximized else f.Bounds)
            area = self.area
            w, h, margin = (round(v * self.scale) for v in (292, 372, 16))
            f.WindowState = FormWindowState.Normal
            f.FormBorderStyle = getattr(FormBorderStyle, "None")
            f.Bounds = Rectangle(area.Right - w - margin, area.Bottom - h - margin, w, h)
            f.TopMost = not self.options.hidden
            native.frame(f.Handle.ToInt64(), NIGHT, INK)
        else:
            f.TopMost = False
            self._restore()
        self._step_back()

    # The page

    def send(self, kind: str, **fields: Any) -> None:
        if self._web is not None and not self.view.IsDisposed:
            self._web.PostWebMessageAsJson(json.dumps({"type": kind, **fields}))

    @safely
    def _received(self, _: Any, e: Any) -> None:
        if e.Source.split("?")[0] != PAGE:
            return
        message = json.loads(e.WebMessageAsJson)
        action = self.actions.get(message.get("type"))
        if action:
            action(message)

    def _ready(self, _: dict[str, Any]) -> None:
        key = vault.load()
        self.assistant.use(Cloud(key) if key else None)
        self.send("hello", version=__version__, voice=self.voice.available, key=bool(key))
        self._tell_shape()
        self._power = None
        self._tell_power()
        self._go_first()
        self.assistant.ready()

    def _go_first(self) -> None:
        """What draws, sees and moves the pointer goes before other programs. Otherwise the picture stutters as soon as
        they keep the processor busy. The voice keeps the normal priority. The browser sometimes sets this back."""
        native.go_first(os.getpid())
        for process in self._web.Environment.GetProcessInfos():
            native.go_first(process.ProcessId)

    def _tell_shape(self) -> None:
        self.send("window", compact=self.compact, immersive=self.immersive)

    def _tell_power(self) -> None:
        now = native.battery()
        if now and now != self._power:
            self._power = now
            self.send("power", percent=now.percent, charging=now.charging)

    def _gauges(self) -> None:
        """Runs beside the window, because Windows takes a few milliseconds to answer."""
        machine = Machine()
        while not self._closed.wait(1):
            if not self.compact:
                reading = machine.read()
                self.later(lambda r=reading: self.send("machine", **r))

    # Control of the mouse

    def arm(self, on: bool, why: str) -> None:
        if not on:
            self.guard.stop(why)
        elif self.guard.arm():
            log.info("control on (%s)", why)
            self._compact(True)
            self.send("armed", on=True, why="host")
            self.assistant.announce("armed")
        else:
            log.info("control refused: no hand in view")
            self.send("armed", on=False, why="host")

    def _stopped(self, why: str) -> None:
        log.info("control off (%s)", why)
        self.ring.hide()
        self.keyboard.hide()
        self.send("armed", on=False, why="host")
        if why not in ("closing", "studio", "reload", "voice"):
            self.assistant.announce(why)

    def toggle_keyboard(self) -> None:
        self.keyboard.toggle()

    def _move(self, m: dict[str, Any]) -> None:
        self.guard.move(float(m["x"]), float(m["y"]))
        if self.guard.armed:
            self.ring.update(float(m.get("grip", 0)), float(m.get("hold", 0)), self.guard.dragging)

    # The voice

    def _key(self, action: str) -> None:
        """Adds or removes the OpenAI key. The page only learns whether there is one."""
        if action == "set":
            KeyDialog(self.form, self.scale).ask()
        else:
            vault.clear()
        key = vault.load()
        self.assistant.use(Cloud(key) if key else None)
        self.send("key", present=bool(key))

    def _from_voice(self, message: dict[str, Any], payload: bytes) -> None:
        self.later(lambda: self.assistant.message(message, payload))

    def speech(self, number: int, sound: bytes, rate: int, last: bool) -> None:
        self.send("speech", id=number, rate=rate, last=last, pcm=base64.b64encode(sound).decode())

    def show(self, who: str, text: str, final: bool = True) -> None:
        """Captions go to the page, or over Windows while the page is small."""
        self.send("caption", who=who, text=text, final=final)
        if self.compact or self.form.WindowState == FormWindowState.Minimized:
            self.caption.say(who, text)


def run(options: Options) -> None:
    Application.EnableVisualStyles()
    studio = Studio(options)
    Application.Run(studio.form)

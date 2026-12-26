"""What Knight can do in Windows besides moving the mouse: start programs, search, windows, sound."""

from __future__ import annotations

import difflib
import json
import logging
import os
import re
import subprocess
import threading
import urllib.parse
from dataclasses import dataclass, field

from . import native
from .keys import Hands

log = logging.getLogger("knight.desk")

SITES = {
    "youtube": "youtube.com", "google": "google.com", "gmail": "mail.google.com", "google maps": "maps.google.com",
    "maps": "maps.google.com", "google drive": "drive.google.com", "drive": "drive.google.com", "github": "github.com",
    "whatsapp": "web.whatsapp.com", "whatsapp web": "web.whatsapp.com", "netflix": "netflix.com", "instagram": "instagram.com",
    "facebook": "facebook.com", "twitter": "x.com", "x": "x.com", "reddit": "reddit.com", "linkedin": "linkedin.com",
    "wikipedia": "wikipedia.org", "amazon": "amazon.in", "spotify": "open.spotify.com", "chatgpt": "chatgpt.com",
    "claude": "claude.ai", "browser": "google.com", "the browser": "google.com", "internet": "google.com", "web": "google.com",
}  # fmt: skip
PLACES = {
    "downloads": "shell:Downloads", "documents": "shell:Personal", "pictures": "shell:My Pictures", "music": "shell:My Music",
    "videos": "shell:My Video", "recycle bin": "shell:RecycleBinFolder", "file explorer": "explorer.exe", "explorer": "explorer.exe",
    "files": "explorer.exe", "file manager": "explorer.exe", "task manager": "taskmgr.exe", "windows settings": "ms-settings:",
    "system settings": "ms-settings:", "bluetooth settings": "ms-settings:bluetooth", "wi-fi settings": "ms-settings:network-wifi",
    "wifi settings": "ms-settings:network-wifi", "display settings": "ms-settings:display", "sound settings": "ms-settings:sound",
    "camera settings": "ms-settings:privacy-webcam", "microphone settings": "ms-settings:privacy-microphone",
}  # fmt: skip
ALSO = {
    "vs code": "visual studio code", "vscode": "visual studio code", "code": "visual studio code", "chrome": "google chrome",
    "edge": "microsoft edge", "word": "word", "powerpoint": "powerpoint", "calc": "calculator", "command prompt": "command prompt",
    "epic": "epic games launcher", "epic games": "epic games launcher", "snip": "snipping tool", "photos app": "photos",
}  # fmt: skip
_SEARCH = {
    "web": "https://www.google.com/search?q=",
    "youtube": "https://www.youtube.com/results?search_query=",
    "maps": "https://www.google.com/maps/search/",
}
#: Windows that belong to Windows itself.
_SHELL = {"Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd", "Windows.UI.Core.CoreWindow"}


def plain(name: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[^\w+#. -]", " ", name.lower())).strip()


def best(what: str, names: list[str]) -> str | None:
    """The program that somebody most likely means."""
    what = plain(ALSO.get(plain(what), what))
    names = [n for n in names if not re.search(r"(?i)uninstall|readme|release notes|website|documentation|\bhelp\b", n)]
    simple = {n: plain(n) for n in names}
    tight = what.replace(" ", "")
    for test in (
        lambda n: n == what or n.replace(" ", "") == tight,
        lambda n: n.startswith(what + " ") or n.endswith(" " + what),
        lambda n: all(w in n.split() for w in what.split()),
        lambda n: len(tight) > 3 and n.replace(" ", "").startswith(tight),
    ):
        if found := [n for n in names if test(simple[n])]:
            return min(found, key=len)
    near = difflib.get_close_matches(what, list(simple.values()), n=1, cutoff=0.78)
    return next(n for n in names if simple[n] == near[0]) if near else None


@dataclass
class Desk:
    hands: Hands
    #: Knight's own process, which must not type into itself.
    pid: int
    #: Only remembers what it would have started.
    dry: bool = False
    apps: dict[str, str] = field(default_factory=dict)
    started: list[str] = field(default_factory=list)

    def load(self) -> None:
        """Reads the names in the Start menu, in the background."""
        threading.Thread(target=self._load, daemon=True).start()

    def _load(self) -> None:
        command = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-StartApps | ConvertTo-Json -Compress"
        try:
            done = subprocess.run(
                ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", command],
                capture_output=True, timeout=60, creationflags=subprocess.CREATE_NO_WINDOW, check=True,
            )  # fmt: skip
            self.apps = {a["Name"]: a["AppID"] for a in json.loads(done.stdout.decode("utf8"))}
        except (OSError, subprocess.SubprocessError, ValueError, KeyError) as e:
            log.warning("could not read the Start menu: %s", e)

    def _start(self, target: str) -> None:
        if self.dry:
            self.started.append(target)
        else:
            os.startfile(target)

    def open(self, what: str) -> str | None:
        """Starts a program, folder or well-known site. Returns its proper name, or None if there is no such thing."""
        what = plain(re.sub(r"^(?:the|my|a) ", "", what))
        if what in PLACES or what.removesuffix(" folder") in PLACES:
            key = what if what in PLACES else what.removesuffix(" folder")
            self._start(PLACES[key])
            return key.capitalize()
        if name := best(what, list(self.apps)):
            self._start(f"shell:AppsFolder\\{self.apps[name]}")
            return name
        if what in SITES:
            self._start(f"https://{SITES[what]}")
            return what.capitalize()
        return None

    def site(self, address: str) -> bool:
        if not re.fullmatch(r"(?:[a-z0-9-]+\.)+[a-z]{2,}(?:/[\w./-]*)?", address):
            return False
        self._start(f"https://{address}")
        return True

    def search(self, where: str, query: str) -> None:
        self._start(_SEARCH[where] + urllib.parse.quote_plus(query))

    # The window in front

    def front(self) -> native.Front | None:
        """The window somebody is working in, unless it is Knight or the desktop."""
        f = native.front()
        return None if not f.hwnd or f.pid == self.pid or f.kind in _SHELL else f

    def window(self, command: str) -> bool:
        f = self.front()
        if not f:
            return False
        if self.dry:
            self.started.append(f"{command} window")
        elif command == "close":
            native.close_window(f.hwnd)
        else:
            native.window_command(f.hwnd, command)
        return True

    # Keys

    def keys(self, combinations: str, times: int = 1) -> bool:
        """ "ctrl+c", or several after another: "enter+enter"."""
        names = combinations.split("+")
        if len(set(names)) == 1 and len(names) > 1:
            return all(self.hands.keys(n) for _ in range(times) for n in names)
        return all(self.hands.keys(*names) for _ in range(times))

    def volume(self, direction: str, amount: int) -> None:
        """Each press of a volume key is two percent."""
        steps = round(amount / 2)
        if direction == "to":
            self.keys("volume down", 50)
            self.keys("volume up", steps)
        else:
            self.keys(f"volume {direction}", max(1, steps))

"""What the setup does: an environment for Python, the packages, and the networks for the voice.

Everything that is downloaded is compared with a checksum from this repository before it is used.
"""

from __future__ import annotations

import hashlib
import os
import shutil
import subprocess
import sys
import threading
import urllib.request
from collections.abc import Callable
from pathlib import Path

from ..paths import DATA, MODELS, ROOT
from ..voice.models import MODELS as NETWORKS
from ..voice.models import Model, missing
from . import shortcut

ENVIRONMENT = ROOT / ".venv"
REQUIREMENTS = ROOT / "requirements.txt"
STAMP = ENVIRONMENT / "knight.txt"
QUIET = 0x08000000
#: A download gives up after so many attempts without a single byte, and waits longer after each.
TRIES, PAUSE = 5, 2.0

#: (which part, 0 to 1 or None if unknown, what is happening)
Report = Callable[[str, float | None, str], None]


class Cancelled(Exception):
    """Somebody closed the setup."""


class Problem(Exception):
    """Something the person at the computer can do something about."""


def stamp() -> str:
    return hashlib.sha256(REQUIREMENTS.read_bytes()).hexdigest()


def python(windowless: bool = False) -> Path:
    return ENVIRONMENT / "Scripts" / ("pythonw.exe" if windowless else "python.exe")


def ready() -> bool:
    """The environment is complete, and the Python it was made with still exists."""
    try:
        if STAMP.read_text("utf8") != stamp():
            return False
        lines = (ENVIRONMENT / "pyvenv.cfg").read_text("utf8").splitlines()
    except OSError:
        return False
    home = next((line.partition("=")[2].strip() for line in lines if line.startswith("home")), "")
    return python(windowless=True).is_file() and (Path(home) / "python.exe").is_file()


def start(arguments: list[str]) -> None:
    subprocess.Popen([str(python(windowless=True)), "-m", "knight", *arguments], cwd=ROOT)


def megabytes(size: float) -> int:
    return round(size / 1e6)


class Setup:
    def __init__(self, report: Report) -> None:
        self.report = report
        self.cancelled = threading.Event()
        self._child: subprocess.Popen[str] | None = None

    def cancel(self) -> None:
        self.cancelled.set()
        if self._child:
            self._child.kill()

    def _check(self) -> None:
        if self.cancelled.is_set():
            raise Cancelled

    def run(self, voice: bool, link: bool = False) -> None:
        wanted = missing(MODELS) if voice else []
        needed = sum(m.size for m in wanted) + (0 if ready() else 400e6)
        if shutil.disk_usage(ROOT).free < needed + 200e6:
            raise Problem(f"There is not enough free space. Knight needs {megabytes(needed + 200e6)} MB.")
        if not ready():
            self._environment()
        self.report("hands", 1.0, "Ready")
        if link:
            # Knight can start from here on, even if somebody stops the long download.
            shortcut.create()
        if voice:
            self._networks(wanted)
            self._practise()
            self.report("voice", 1.0, "Ready")

    # Python packages

    def _lines(self, *command: str) -> list[str]:
        """Runs a program and reports on each line it prints."""
        clean = {k: v for k, v in os.environ.items() if not k.startswith(("PYTHON", "PIP_", "VIRTUAL_ENV"))}
        self._child = child = subprocess.Popen(
            command,
            cwd=ROOT,
            env=clean,
            text=True,
            encoding="utf8",
            errors="replace",
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            creationflags=QUIET,
        )
        assert child.stdout
        lines: list[str] = []
        for line in child.stdout:
            lines.append(line.rstrip())
            self._progress(line.strip())
        code = child.wait()
        self._child = None
        self._check()
        if code:
            log = DATA / "setup.log"
            log.parent.mkdir(parents=True, exist_ok=True)
            log.write_text("\n".join(lines), "utf8")
            last = next((x for x in reversed(lines) if x), f"code {code}")
            raise Problem(f"{last[:160]}\nThe details are in {log}.")
        return lines

    def _progress(self, line: str) -> None:
        word, _, rest = line.partition(" ")
        if word == "Collecting":
            self.report("hands", None, f"Getting {rest.split('==')[0].split(' ')[0]}")
        elif word == "Installing":
            self.report("hands", None, "Installing")
        elif "/" in line and line.replace("/", "").isdigit():
            done, total = map(int, line.split("/"))
            self.report("voice", done / max(1, total), f"Practising {done} of {total} sentences")

    def _environment(self) -> None:
        self.report("hands", None, "Making room")
        STAMP.unlink(missing_ok=True)
        self._lines(sys.executable.replace("pythonw.exe", "python.exe"), "-m", "venv", "--clear", str(ENVIRONMENT))
        self._lines(
            str(python()), "-m", "pip", "install", "--require-hashes", "--only-binary", ":all:", "--no-input",
            "--disable-pip-version-check", "--progress-bar", "off", "-r", str(REQUIREMENTS),
        )  # fmt: skip
        STAMP.write_text(stamp(), "utf8")

    # Networks

    def _networks(self, wanted: list[Model]) -> None:
        total = sum(m.size for m in NETWORKS)
        have = total - sum(m.size for m in wanted)
        for m in wanted:
            self._download(m, have, total)
            have += m.size

    def _download(self, m: Model, before: int, total: int) -> None:
        """Continues where an earlier attempt stopped. A connection may break a few times before anybody hears of it."""
        file = MODELS / m.path
        part = file.with_name(file.name + ".part")
        file.parent.mkdir(parents=True, exist_ok=True)
        digest = hashlib.sha256()
        have = tries = 0
        if part.is_file() and part.stat().st_size <= m.size:
            with part.open("rb") as f:
                while block := f.read(1 << 20):
                    digest.update(block)
                    have += len(block)
        while have < m.size:
            request = urllib.request.Request(m.url, headers={"User-Agent": "knight-setup", "Range": f"bytes={have}-"})
            start, trouble = have, "the connection broke"
            try:
                with urllib.request.urlopen(request, timeout=30) as source:
                    if have and source.status != 206:
                        digest, have, start = hashlib.sha256(), 0, 0
                    with part.open("ab" if have else "wb") as f:
                        while block := source.read(1 << 18):
                            self._check()
                            f.write(block)
                            digest.update(block)
                            have += len(block)
                            done = before + have
                            self.report("voice", done / total, f"{megabytes(done)} of {megabytes(total)} MB")
            except OSError as e:
                trouble = str(e)
            if have < m.size:
                # As long as something arrives, it keeps going.
                tries = 0 if have > start else tries + 1
                if tries == TRIES:
                    raise Problem(f"The download stopped ({trouble}). Try again, and it continues from there.")
                self.report("voice", (before + have) / total, "Waiting for the connection")
                self.cancelled.wait(PAUSE * tries)
                self._check()
        if have != m.size or digest.hexdigest() != m.sha256:
            part.unlink()
            raise Problem(f"{file.name} arrived damaged and was thrown away. Try again.")
        part.replace(file)

    def _practise(self) -> None:
        """Records Knight's fixed lines, so that they are spoken without delay."""
        self.report("voice", 0.0, "Practising")
        self._lines(str(python()), "-m", "knight.voice", str(MODELS), str(DATA / "speech"), "--prepare")

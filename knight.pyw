"""Starts Knight. The first time, this opens the setup.

Runs on the Python that Windows opens .pyw files with, so it uses nothing but the standard library.
"""

import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
NEWEST, OLDEST = 14, 12


def fitting():
    """Another Python on this computer that is new enough, or None."""
    for minor in range(NEWEST, OLDEST - 1, -1):
        look = (
            "import sys, pathlib; assert sys.maxsize > 2**32; print(pathlib.Path(sys.executable).with_name('pythonw.exe'))"
        )
        try:
            found = subprocess.run(
                ["py", f"-3.{minor}", "-I", "-c", look], capture_output=True, text=True, creationflags=0x08000000
            )
        except OSError:
            return None
        if found.returncode == 0:
            return found.stdout.strip()
    return None


def main():
    if sys.version_info < (3, OLDEST) or sys.maxsize <= 2**32:
        other = fitting()
        if other:
            subprocess.Popen([other, "-I", str(Path(__file__).resolve()), *sys.argv[1:]])
            return
        import ctypes

        words = "Knight needs Python 3.12 or newer, 64-bit. Install it from python.org, then start Knight again."
        ctypes.windll.user32.MessageBoxW(None, words, "Knight", 0x30)
        return

    sys.path.insert(0, str(ROOT))
    sys.dont_write_bytecode = True
    from knight.setup import work

    arguments = sys.argv[1:]
    if work.ready() and "--setup" not in arguments:
        work.start(arguments)
        return
    from knight.setup.window import Window

    Window([a for a in arguments if a != "--setup"]).run()


if __name__ == "__main__":
    main()

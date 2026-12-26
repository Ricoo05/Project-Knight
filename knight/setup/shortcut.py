"""Puts Knight on the desktop. Talks to Windows directly, because nothing is installed yet."""

from __future__ import annotations

import ctypes as C
import sys
import uuid
from ctypes import wintypes as W
from pathlib import Path
from typing import Any

from ..paths import ICON, ROOT

#: The second name is for a desktop where another copy of Knight, such as version 1, has the first.
NAMES = ("Project Knight.lnk", "Project Knight 2.lnk")
LINK, SHELL_LINK, FILE = (
    "00021401-0000-0000-c000-000000000046",
    "000214f9-0000-0000-c000-000000000046",
    "0000010b-0000-0000-c000-000000000046",
)
DESKTOP = "b4bfcc3a-db2c-424c-b029-7fe99a87c641"


def _guid(text: str) -> Any:
    return C.create_string_buffer(uuid.UUID(text).bytes_le, 16)


class _Object:
    """A COM object, called by the position of its methods."""

    def __init__(self, pointer: C.c_void_p) -> None:
        self.pointer = pointer

    def __call__(self, position: int, *arguments: tuple[Any, Any]) -> int:
        table = C.cast(C.cast(self.pointer, C.POINTER(C.c_void_p))[0], C.POINTER(C.c_void_p))
        kinds = [kind for kind, _ in arguments]
        method = C.WINFUNCTYPE(C.c_long, C.c_void_p, *kinds)(table[position])
        return int(method(self.pointer, *(value for _, value in arguments)))

    def words(self, position: int, text: str) -> None:
        if self(position, (C.c_wchar_p, text)) < 0:
            raise OSError("Windows refused the shortcut")


def desktop() -> Path:
    path = C.c_wchar_p()
    C.windll.shell32.SHGetKnownFolderPath(_guid(DESKTOP), 0, None, C.byref(path))
    if not path.value:
        raise OSError("Windows does not say where the desktop is")
    return Path(path.value)


def create(folder: Path | None = None) -> bool:
    """A shortcut that leads somewhere else is left alone. Returns False if every name is taken that way."""
    return any(_create((folder or desktop()) / name) for name in NAMES)


def _create(file: Path) -> bool:
    target = Path(sys.executable).with_name("pythonw.exe")
    arguments = f'-I "{ROOT / "knight.pyw"}"'
    C.windll.ole32.CoInitializeEx(None, 2)
    link, disk = C.c_void_p(), C.c_void_p()
    if C.windll.ole32.CoCreateInstance(_guid(LINK), None, 1, _guid(SHELL_LINK), C.byref(link)) < 0:
        raise OSError("Windows cannot make shortcuts right now")
    shell = _Object(link)
    shell(0, (C.c_char_p, _guid(FILE).raw), (C.c_void_p, C.byref(disk)))
    storage = _Object(disk)
    try:
        if file.exists():
            old = C.create_unicode_buffer(1024)
            storage(5, (C.c_wchar_p, str(file)), (W.DWORD, 0))
            shell(10, (C.c_wchar_p, old), (C.c_int, 1024))
            if str(ROOT / "knight.pyw").lower() not in old.value.lower():
                return False
        shell.words(20, str(target))
        shell.words(11, arguments)
        shell.words(9, str(ROOT))
        shell.words(7, "Hand tracking, armour and voice control")
        if shell(17, (C.c_wchar_p, str(ICON)), (C.c_int, 0)) < 0:
            raise OSError("Windows refused the icon")
        if storage(6, (C.c_wchar_p, str(file)), (W.BOOL, 1)) < 0:
            raise OSError("The shortcut could not be saved")
        return True
    finally:
        storage(2)
        shell(2)

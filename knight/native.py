"""The parts of Windows that .NET does not wrap."""

from __future__ import annotations

import ctypes as C
from ctypes import wintypes as W
from typing import NamedTuple

user = C.WinDLL("user32", use_last_error=True)
gdi = C.WinDLL("gdi32", use_last_error=True)
dwm = C.WinDLL("dwmapi")
kernel = C.WinDLL("kernel32", use_last_error=True)
shell = C.WinDLL("shell32", use_last_error=True)


class _Blend(C.Structure):
    _fields_ = [("op", C.c_byte), ("flags", C.c_byte), ("alpha", C.c_ubyte), ("format", C.c_byte)]


class _Power(C.Structure):
    _fields_ = [("line", C.c_ubyte), ("flag", C.c_ubyte), ("percent", C.c_ubyte), ("saver", C.c_ubyte), ("left", W.DWORD), ("full", W.DWORD)]  # fmt: skip


def _declare(function: C._NamedFuncPointer, result: object, *arguments: object) -> None:
    function.restype = result  # type: ignore[assignment]
    function.argtypes = arguments  # type: ignore[assignment]


_declare(user.CreateWindowExW, W.HWND, W.DWORD, W.LPCWSTR, W.LPCWSTR, W.DWORD, C.c_int, C.c_int, C.c_int, C.c_int, W.HWND, W.HMENU, W.HINSTANCE, W.LPVOID)  # fmt: skip
_declare(user.DestroyWindow, W.BOOL, W.HWND)
_declare(user.ShowWindow, W.BOOL, W.HWND, C.c_int)
_declare(user.SetWindowPos, W.BOOL, W.HWND, W.HWND, C.c_int, C.c_int, C.c_int, C.c_int, W.UINT)
_declare(user.GetWindowLongPtrW, C.c_ssize_t, W.HWND, C.c_int)
_declare(user.SetWindowLongPtrW, C.c_ssize_t, W.HWND, C.c_int, C.c_ssize_t)
_declare(user.GetDC, W.HDC, W.HWND)
_declare(user.ReleaseDC, C.c_int, W.HWND, W.HDC)
_declare(user.UpdateLayeredWindow, W.BOOL, W.HWND, W.HDC, C.POINTER(W.POINT), C.POINTER(W.SIZE), W.HDC, C.POINTER(W.POINT), W.COLORREF, C.POINTER(_Blend), W.DWORD)  # fmt: skip
_declare(user.GetForegroundWindow, W.HWND)
_declare(user.SetForegroundWindow, W.BOOL, W.HWND)
_declare(user.GetWindowThreadProcessId, W.DWORD, W.HWND, C.POINTER(W.DWORD))
_declare(user.GetWindowTextW, C.c_int, W.HWND, W.LPWSTR, C.c_int)
_declare(user.GetClassNameW, C.c_int, W.HWND, W.LPWSTR, C.c_int)
_declare(user.FindWindowW, W.HWND, W.LPCWSTR, W.LPCWSTR)
_declare(user.PostMessageW, W.BOOL, W.HWND, W.UINT, W.WPARAM, W.LPARAM)
_declare(user.GetDpiForWindow, W.UINT, W.HWND)
_declare(user.GetCursorPos, W.BOOL, C.POINTER(W.POINT))
_declare(user.MessageBoxW, C.c_int, W.HWND, W.LPCWSTR, W.LPCWSTR, W.UINT)
_declare(user.LockWorkStation, W.BOOL)
_declare(gdi.CreateCompatibleDC, W.HDC, W.HDC)
_declare(gdi.SelectObject, W.HGDIOBJ, W.HDC, W.HGDIOBJ)
_declare(gdi.DeleteObject, W.BOOL, W.HGDIOBJ)
_declare(gdi.DeleteDC, W.BOOL, W.HDC)
_declare(dwm.DwmSetWindowAttribute, C.c_long, W.HWND, W.DWORD, C.c_void_p, W.DWORD)
_declare(kernel.CreateMutexW, W.HANDLE, W.LPVOID, W.BOOL, W.LPCWSTR)
_declare(kernel.GetSystemPowerStatus, W.BOOL, C.POINTER(_Power))
_declare(kernel.OpenProcess, W.HANDLE, W.DWORD, W.BOOL, W.DWORD)
_declare(kernel.GetPriorityClass, W.DWORD, W.HANDLE)
_declare(kernel.SetPriorityClass, W.BOOL, W.HANDLE, W.DWORD)
_declare(kernel.CloseHandle, W.BOOL, W.HANDLE)
_declare(shell.SetCurrentProcessExplicitAppUserModelID, C.c_long, W.LPCWSTR)

TOPMOST, TRANSPARENT, TOOL, LAYERED, NO_ACTIVATE = 0x8, 0x20, 0x80, 0x80000, 0x08000000
KEEP_SIZE, KEEP_PLACE, KEEP_FOCUS = 0x1, 0x2, 0x10


def prepare_process() -> None:
    """Sharp on every display, with an entry of its own in the taskbar. Call this before .NET is loaded."""
    C.windll.ole32.CoInitializeEx(None, 2)
    user.SetProcessDpiAwarenessContext(C.c_void_p(-4))
    shell.SetCurrentProcessExplicitAppUserModelID("Ricoo05.ProjectKnight")


def first_instance(name: str) -> bool:
    global _mutex
    _mutex = kernel.CreateMutexW(None, True, f"Local\\{name}")
    return C.get_last_error() != 183


_mutex: int | None = None


def bring_forward(title: str) -> bool:
    hwnd = user.FindWindowW(None, title)
    if not hwnd:
        return False
    user.ShowWindow(hwnd, 9)
    user.SetForegroundWindow(hwnd)
    return True


def scale(hwnd: int) -> float:
    """How much larger Windows draws on the display this window is on. .NET does not know."""
    return (user.GetDpiForWindow(hwnd) or 96) / 96


def style(hwnd: int, extended: int) -> None:
    user.SetWindowLongPtrW(hwnd, -20, user.GetWindowLongPtrW(hwnd, -20) | extended)


def _attribute(hwnd: int, which: int, value: int) -> None:
    v = C.c_int(value)
    dwm.DwmSetWindowAttribute(hwnd, which, C.byref(v), 4)


def frame(hwnd: int, colour: int, text: int, rounded: bool = True) -> None:
    """Colours the title bar and the border. Windows 10 ignores all but the dark mode."""
    swap = lambda c: (c & 0xFF) << 16 | c & 0xFF00 | c >> 16  # noqa: E731
    _attribute(hwnd, 20, 1)
    _attribute(hwnd, 33, 2 if rounded else 1)
    _attribute(hwnd, 34, swap(colour))
    _attribute(hwnd, 35, swap(colour))
    _attribute(hwnd, 36, swap(text))


#: Tests can keep everything that floats off the screen.
floating = True


def never_in_front(hwnd: int) -> None:
    """A window that does not take the keyboard from anybody, also not when it opens."""
    user.SetWindowLongPtrW(hwnd, -20, user.GetWindowLongPtrW(hwnd, -20) | 0x08000000)


def float_above(hwnd: int) -> None:
    """Shows a window on top of all others without giving it the keyboard."""
    if floating:
        user.ShowWindow(hwnd, 4)
        user.SetWindowPos(hwnd, -1, 0, 0, 0, 0, KEEP_SIZE | KEEP_PLACE | KEEP_FOCUS)


def cursor() -> tuple[int, int]:
    p = W.POINT()
    user.GetCursorPos(C.byref(p))
    return p.x, p.y


class Front(NamedTuple):
    """The window that has the keyboard."""

    hwnd: int
    pid: int
    title: str
    kind: str


def front() -> Front:
    hwnd = user.GetForegroundWindow() or 0
    pid = W.DWORD()
    title, kind = C.create_unicode_buffer(200), C.create_unicode_buffer(80)
    if hwnd:
        user.GetWindowThreadProcessId(hwnd, C.byref(pid))
        user.GetWindowTextW(hwnd, title, 200)
        user.GetClassNameW(hwnd, kind, 80)
    return Front(hwnd, pid.value, title.value, kind.value)


def close_window(hwnd: int) -> None:
    """Like the X in the corner: the program may still ask whether to save."""
    user.PostMessageW(hwnd, 0x0112, 0xF060, 0)


def window_command(hwnd: int, command: str) -> None:
    user.ShowWindow(hwnd, {"minimize": 6, "maximize": 3, "restore": 9}[command])


def lock() -> None:
    user.LockWorkStation()


def stay_awake() -> None:
    """Windows does not notice hands in the air. This counts as if somebody had just moved the mouse."""
    kernel.SetThreadExecutionState(0x1 | 0x2)


#: One step above other programs, for those that have to react at once.
ABOVE_NORMAL = 0x8000


def priority(process: int) -> int:
    """The priority class of a process, or 0 if it is gone."""
    if not (handle := kernel.OpenProcess(0x1000, False, process)):
        return 0
    try:
        return int(kernel.GetPriorityClass(handle))
    finally:
        kernel.CloseHandle(handle)


def go_first(process: int) -> None:
    """Lets a process go first when many programs want the processor at the same time."""
    if priority(process) in (0, ABOVE_NORMAL):
        return
    if handle := kernel.OpenProcess(0x0200, False, process):
        kernel.SetPriorityClass(handle, ABOVE_NORMAL)
        kernel.CloseHandle(handle)


class Battery(NamedTuple):
    percent: int
    charging: bool


def battery() -> Battery | None:
    p = _Power()
    if not kernel.GetSystemPowerStatus(C.byref(p)) or p.percent > 100 or p.flag & 128:
        return None
    return Battery(p.percent, p.line == 1)


class Layer:
    """A picture that floats above everything. Clicks and touches fall through it."""

    def __init__(self) -> None:
        self.hwnd = user.CreateWindowExW(
            TOPMOST | TRANSPARENT | TOOL | LAYERED | NO_ACTIVATE, "Static", None, 0x80000000, 0, 0, 1, 1, None, None, None, None
        )  # fmt: skip
        self.visible = False
        self._dc = gdi.CreateCompatibleDC(None)

    def show(self, picture: int, width: int, height: int, x: int, y: int, alpha: int = 255) -> None:
        """`picture` is a bitmap handle with transparency."""
        old = gdi.SelectObject(self._dc, picture)
        blend = _Blend(0, 0, alpha, 1)
        at, size, origin = W.POINT(x, y), W.SIZE(width, height), W.POINT(0, 0)
        user.UpdateLayeredWindow(self.hwnd, None, C.byref(at), C.byref(size), self._dc, C.byref(origin), 0, C.byref(blend), 2)  # fmt: skip
        gdi.SelectObject(self._dc, old)
        if not self.visible:
            self.visible = True
            float_above(self.hwnd)

    def hide(self) -> None:
        if self.visible:
            self.visible = False
            user.ShowWindow(self.hwnd, 0)

    def close(self) -> None:
        self.hide()
        gdi.DeleteDC(self._dc)
        user.DestroyWindow(self.hwnd)

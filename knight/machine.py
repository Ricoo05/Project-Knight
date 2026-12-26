"""How busy the computer is, for the gauges around the picture. Read from Windows once a second, kept nowhere."""

from __future__ import annotations

import ctypes as C
import os
import time
from ctypes import wintypes as W
from pathlib import Path
from typing import Any

_kernel = C.WinDLL("kernel32", use_last_error=True)
_nt = C.WinDLL("ntdll")
_network = C.WinDLL("iphlpapi")


class _Core(C.Structure):
    _fields_ = [("idle", C.c_int64), ("kernel", C.c_int64), ("user", C.c_int64), ("dpc", C.c_int64), ("interrupt", C.c_int64), ("count", C.c_ulong)]  # fmt: skip


class _Memory(C.Structure):
    _fields_ = [
        ("length", W.DWORD),
        ("load", W.DWORD),
        ("total", C.c_uint64),
        ("free", C.c_uint64),
        ("rest", C.c_uint64 * 5),
    ]


class _Adapter(C.Structure):
    _fields_ = [
        ("name", C.c_wchar * 256), ("index", W.DWORD), ("type", W.DWORD), ("mtu", W.DWORD), ("speed", W.DWORD),
        ("address_length", W.DWORD), ("address", C.c_ubyte * 8), ("admin", W.DWORD), ("status", W.DWORD), ("changed", W.DWORD),
        ("received", W.DWORD), ("in_packets", W.DWORD * 5), ("sent", W.DWORD), ("out_packets", W.DWORD * 5),
        ("text_length", W.DWORD), ("text", C.c_ubyte * 256),
    ]  # fmt: skip


class _Load(C.Structure):
    _fields_ = [("gpu", C.c_uint), ("memory", C.c_uint)]


class Card:
    """The graphics card, if it is from NVIDIA. Its driver brings the library, other cards have no gauge."""

    def __init__(self) -> None:
        self._card = C.c_void_p()
        try:
            self._library: Any = C.WinDLL(str(Path(os.environ.get("SYSTEMROOT", r"C:\Windows"), "System32", "nvml.dll")))
            if self._library.nvmlInit_v2() or self._library.nvmlDeviceGetHandleByIndex_v2(0, C.byref(self._card)):
                self._library = None
        except (OSError, AttributeError):
            self._library = None

    def read(self) -> dict[str, float] | None:
        if not self._library:
            return None
        load, heat = _Load(), C.c_uint()
        if self._library.nvmlDeviceGetUtilizationRates(self._card, C.byref(load)):
            return None
        self._library.nvmlDeviceGetTemperature(self._card, 0, C.byref(heat))
        return {"load": load.gpu / 100, "heat": heat.value}


class Machine:
    def __init__(self) -> None:
        self.cores = os.cpu_count() or 1
        self.card = Card()
        self._before = self._times()
        self._traffic = self._adapters()
        self._at = time.monotonic()

    def _times(self) -> list[tuple[int, int]]:
        """Idle and total time of every core since the computer started."""
        table = (_Core * self.cores)()
        size = C.c_ulong()
        if _nt.NtQuerySystemInformation(8, C.byref(table), C.sizeof(table), C.byref(size)):
            return []
        return [(c.idle, c.kernel + c.user) for c in table[: size.value // C.sizeof(_Core)]]

    def _adapters(self) -> dict[int, tuple[int, int]]:
        size = W.DWORD()
        _network.GetIfTable(None, C.byref(size), False)
        raw = C.create_string_buffer(size.value + 4 * C.sizeof(_Adapter))
        size.value = len(raw)
        if _network.GetIfTable(raw, C.byref(size), False):
            return {}
        count = W.DWORD.from_buffer(raw).value
        rows = (_Adapter * count).from_buffer(raw, 4)
        return {r.index: (r.received, r.sent) for r in rows}

    def read(self) -> dict[str, Any]:
        now = time.monotonic()
        seconds, self._at = max(0.05, now - self._at), now
        times, before = self._times(), self._before
        self._before = times
        cores = [
            round(1 - (idle - i) / (total - t), 3) if total > t else 0.0
            for (idle, total), (i, t) in zip(times, before, strict=False)
        ]
        memory = _Memory(length=C.sizeof(_Memory))
        _kernel.GlobalMemoryStatusEx(C.byref(memory))
        # One cable shows up under several names, so the busiest adapter stands for all. Counters start over at 4 GB.
        traffic, old = self._adapters(), self._traffic
        self._traffic = traffic
        moved = [((r - old[i][0]) % 2**32, (s - old[i][1]) % 2**32) for i, (r, s) in traffic.items() if i in old]
        down, up = max(moved, key=sum, default=(0, 0))
        return {
            "cores": cores,
            "used": memory.total - memory.free,
            "total": memory.total,
            "card": self.card.read(),
            "down": round(down / seconds),
            "up": round(up / seconds),
        }

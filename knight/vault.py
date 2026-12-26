"""Keeps the OpenAI key in the Windows Credential Manager. It is never written to a file and never reaches the page."""

from __future__ import annotations

import ctypes as C
from ctypes import wintypes as W

TARGET = "Project Knight/OpenAI"


class _Credential(C.Structure):
    _fields_ = [
        ("Flags", W.DWORD), ("Type", W.DWORD), ("TargetName", W.LPWSTR), ("Comment", W.LPWSTR), ("LastWritten", W.FILETIME),
        ("BlobSize", W.DWORD), ("Blob", C.POINTER(C.c_ubyte)), ("Persist", W.DWORD), ("AttributeCount", W.DWORD),
        ("Attributes", W.LPVOID), ("TargetAlias", W.LPWSTR), ("UserName", W.LPWSTR),
    ]  # fmt: skip


_api = C.WinDLL("advapi32", use_last_error=True)
_api.CredWriteW.argtypes = [C.POINTER(_Credential), W.DWORD]
_api.CredReadW.argtypes = [W.LPCWSTR, W.DWORD, W.DWORD, C.POINTER(C.POINTER(_Credential))]
_api.CredDeleteW.argtypes = [W.LPCWSTR, W.DWORD, W.DWORD]
_api.CredFree.argtypes = [W.LPVOID]


def store(secret: str, target: str = TARGET) -> None:
    data = secret.encode()
    blob = (C.c_ubyte * len(data)).from_buffer_copy(data)
    c = _Credential(Type=1, TargetName=target, BlobSize=len(data), Blob=blob, Persist=2, UserName="Knight")
    if not _api.CredWriteW(C.byref(c), 0):
        raise C.WinError(C.get_last_error())


def load(target: str = TARGET) -> str | None:
    found = C.POINTER(_Credential)()
    if not _api.CredReadW(target, 1, 0, C.byref(found)):
        return None
    try:
        c = found.contents
        return bytes(c.Blob[: c.BlobSize]).decode()
    finally:
        _api.CredFree(found)


def clear(target: str = TARGET) -> None:
    _api.CredDeleteW(target, 1, 0)

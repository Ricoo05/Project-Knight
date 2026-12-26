"""Messages between the window and the voice process: a line of JSON and, sometimes, sound."""

from __future__ import annotations

import json
import struct
from typing import IO, Any

Message = dict[str, Any]


def write(stream: IO[bytes], message: Message, payload: bytes = b"") -> None:
    head = json.dumps(message).encode()
    stream.write(struct.pack("<II", len(head), len(payload)) + head + payload)
    stream.flush()


def _exactly(stream: IO[bytes], size: int) -> bytes | None:
    data = b""
    while len(data) < size:
        part = stream.read(size - len(data))
        if not part:
            return None
        data += part
    return data


def read(stream: IO[bytes]) -> tuple[Message, bytes] | None:
    """The next message, or None when the other side is gone."""
    sizes = _exactly(stream, 8)
    if sizes is None:
        return None
    head, payload = struct.unpack("<II", sizes)
    text = _exactly(stream, head)
    data = _exactly(stream, payload) if payload else b""
    if text is None or data is None:
        return None
    return json.loads(text), data

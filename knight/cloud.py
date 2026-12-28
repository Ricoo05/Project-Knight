"""OpenAI, only if somebody added a key: dictation in Hindi and Gujarati, and requests the grammar does not know.

Sound is sent only after Knight was called by name, or while dictating in one of those languages. What comes back can
trigger the same commands that can be spoken, and nothing else.
"""

from __future__ import annotations

import io
import json
import urllib.error
import urllib.request
import uuid
import wave
from typing import Any

from .commands import ELEMENTS, Command

BASE = "https://api.openai.com/v1"
HEARING = "gpt-transcribe"
THINKING = "gpt-6-luna"
CODES = {"english": "en", "hindi": "hi", "gujarati": "gu"}

#: Every command that may come from outside, and the values it may have. None means any short text.
ALLOWED: dict[str, tuple[str, ...] | None] = {
    "suit": ("on", "off"), "finish": ("midnight", "crimson", "steel", "stealth", "hologram", "next"), "fire": ("",),
    "view": ("suit", "hologram", "vision", "elements"), "control": ("on", "off"), "window": ("mini", "studio", "immersive"),
    "panel": ("settings", "close"), "help": ("",), "camera": ("on", "off"), "element": tuple(ELEMENTS),
    "open": None, "site": None, "search": None, "type": None, "keys": None, "dictation": ("on", "off", "english", "hindi", "gujarati"),
    "scroll": ("up", "down"), "zoom": ("in", "out"), "click": ("", "double", "right"), "volume": ("up", "down", "to"),
    "front": ("minimize", "maximize", "restore", "close"), "time": ("",), "date": ("",), "battery": ("",), "see": ("",),
    "fingers": ("",), "distance": ("",), "status": ("",), "sleep": ("",), "lock": ("",),
}  # fmt: skip

INSTRUCTIONS = """You are Knight, a desktop assistant that also sees hands through a webcam. Someone said something to you \
in English, Hindi or Gujarati. Call `respond` once.
commands: what to do, in order. Leave it empty for a plain question.
reply: at most two short sentences in English, calm, dry and polite, for reading aloud. Empty if the action speaks for itself. \
Never claim to have done something that is not in commands.
Values: open = program name; site = domain; search = "web:", "youtube:" or "maps:" and the words; type = the exact text; \
keys = names joined by "+", such as ctrl+shift+t; volume = up, down or to, with the percentage in count; \
scroll and zoom use count for steps. Use an empty value and count 1 where neither applies."""

TOOL = {
    "type": "function",
    "name": "respond",
    "description": "Carry out commands and answer.",
    "strict": True,
    "parameters": {
        "type": "object",
        "additionalProperties": False,
        "required": ["commands", "reply"],
        "properties": {
            "reply": {"type": "string"},
            "commands": {
                "type": "array",
                "items": {
                    "type": "object",
                    "additionalProperties": False,
                    "required": ["name", "value", "count"],
                    "properties": {
                        "name": {"type": "string", "enum": list(ALLOWED)},
                        "value": {"type": "string"},
                        "count": {"type": "integer"},
                    },
                },
            },
        },
    },
}


class Unreachable(Exception):
    """No connection, no credit, or a key that is not valid."""


def checked(items: list[dict[str, Any]]) -> list[Command]:
    """Keeps only commands that exist, with values that make sense."""
    good = []
    for item in items[:6]:
        name, value, count = item.get("name"), str(item.get("value", ""))[:2000], item.get("count", 1)
        if name not in ALLOWED:
            continue
        values = ALLOWED[name]
        if values is not None and value not in values:
            if values != ("",):
                continue
            value = ""
        if name == "search" and value.split(":")[0] not in ("web", "youtube", "maps"):
            value = f"web:{value}"
        good.append(Command(name, value, max(1, min(100, int(count))) if isinstance(count, int) else 1))
    return good


class Cloud:
    def __init__(self, key: str, base: str = BASE) -> None:
        self.key = key
        self.base = base

    def _ask(self, path: str, body: bytes | None, kind: str, wait: float) -> Any:
        request = urllib.request.Request(f"{self.base}/{path}", body, {"Authorization": f"Bearer {self.key}"})
        if body is not None:
            request.add_header("Content-Type", kind)
        try:
            with urllib.request.urlopen(request, timeout=wait) as answer:
                return json.load(answer)
        except urllib.error.HTTPError as e:
            raise Unreachable(f"OpenAI answered {e.code}") from None
        except (OSError, ValueError) as e:
            raise Unreachable(type(e).__name__) from None

    def valid(self) -> bool:
        """Whether OpenAI accepts the key. Asking for the list of models costs nothing."""
        self._ask("models", None, "", 12)
        return True

    def transcribe(self, sound: bytes, languages: list[str]) -> str:
        """`sound` is 16 bit, 16 kHz, one channel."""
        file = io.BytesIO()
        with wave.open(file, "wb") as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(16000)
            w.writeframes(sound)
        edge = uuid.uuid4().hex
        fields = [("model", HEARING), ("keywords[]", "Knight"), *(("languages[]", CODES[name]) for name in languages)]
        parts = [f'--{edge}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode() for k, v in fields]
        head = f'--{edge}\r\nContent-Disposition: form-data; name="file"; filename="speech.wav"\r\nContent-Type: audio/wav\r\n\r\n'
        body = b"".join([*parts, head.encode(), file.getvalue(), f"\r\n--{edge}--\r\n".encode()])
        answer = self._ask("audio/transcriptions", body, f"multipart/form-data; boundary={edge}", 20)
        return str(answer.get("text", "")).strip()

    def understand(self, text: str) -> tuple[list[Command], str]:
        body = {
            "model": THINKING,
            "instructions": INSTRUCTIONS,
            "input": text,
            "tools": [TOOL],
            "tool_choice": {"type": "function", "name": "respond"},
            "store": False,
        }
        answer = self._ask("responses", json.dumps(body).encode(), "application/json", 20)
        for item in answer.get("output", []):
            if item.get("type") == "function_call" and item.get("name") == "respond":
                given = json.loads(item["arguments"])
                return checked(given.get("commands", [])), str(given.get("reply", ""))[:400]
        return [], ""

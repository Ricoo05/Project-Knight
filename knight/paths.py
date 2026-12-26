"""Where things are."""

from __future__ import annotations

import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APP = ROOT / "app"
MODELS = ROOT / "models"
WEBVIEW = ROOT / "vendor" / "webview2"
ICON = APP / "static" / "knight.ico"
FONTS = ROOT / "knight" / "fonts"

#: Settings, the page's storage, spoken phrases and the log. Never part of the repository.
DATA = Path(os.environ.get("KNIGHT_DATA") or Path(os.environ.get("LOCALAPPDATA", Path.home())) / "Project Knight")

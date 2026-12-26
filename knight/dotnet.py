"""Loads the .NET Framework that is part of Windows, and the WebView2 control from the vendor folder."""

from __future__ import annotations

import importlib
import os
from typing import Any

from .paths import FONTS, WEBVIEW

os.environ["PYTHONNET_RUNTIME"] = "netfx"
_loader = os.add_dll_directory(str(WEBVIEW))

clr: Any = importlib.import_module("clr")

for _name in ("System", "System.Drawing", "System.Windows.Forms"):
    clr.AddReference(_name)
for _name in ("Microsoft.Web.WebView2.Core", "Microsoft.Web.WebView2.WinForms"):
    clr.AddReference(str(WEBVIEW / f"{_name}.dll"))

from System.Drawing import Color, Font, FontStyle, GraphicsUnit  # noqa: E402
from System.Drawing.Text import PrivateFontCollection  # noqa: E402

_fonts = PrivateFontCollection()
_fonts.AddFontFile(str(FONTS / "b612.ttf"))
_fonts.AddFontFile(str(FONTS / "b612-bold.ttf"))


def font(pixels: float, bold: bool = False) -> Font:
    style = FontStyle.Bold if bold else FontStyle.Regular
    return Font(_fonts.Families[0], float(pixels), style, GraphicsUnit.Pixel)


def colour(rgb: int, alpha: int = 255) -> Color:
    return Color.FromArgb(alpha, rgb >> 16, rgb >> 8 & 255, rgb & 255)


#: The same colours as in web/src/ui/style.css.
INK, DIM, ICE, AMBER, RED, NIGHT, PANEL, KEY = 0xEAF4F8, 0x9FB3BD, 0x7FDBFF, 0xFFB84D, 0xFF5A4D, 0x05080B, 0x0B1218, 0x16212A

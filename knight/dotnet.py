"""Loads the .NET Framework that is part of Windows, and the WebView2 control from the vendor folder."""

from __future__ import annotations

import importlib
import os
from collections.abc import Sequence
from typing import Any

from .paths import FONTS, WEBVIEW

os.environ["PYTHONNET_RUNTIME"] = "netfx"
_loader = os.add_dll_directory(str(WEBVIEW))

clr: Any = importlib.import_module("clr")

for _name in ("System", "System.Drawing", "System.Windows.Forms"):
    clr.AddReference(_name)
for _name in ("Microsoft.Web.WebView2.Core", "Microsoft.Web.WebView2.WinForms"):
    clr.AddReference(str(WEBVIEW / f"{_name}.dll"))

from System.Drawing import Color, Font, FontStyle, GraphicsUnit, PointF  # noqa: E402
from System.Drawing.Drawing2D import GraphicsPath  # noqa: E402
from System.Drawing.Text import PrivateFontCollection  # noqa: E402

_fonts = PrivateFontCollection()
_fonts.AddFontFile(str(FONTS / "saira.ttf"))
_fonts.AddFontFile(str(FONTS / "saira-bold.ttf"))


def font(pixels: float, bold: bool = False) -> Font:
    style = FontStyle.Bold if bold else FontStyle.Regular
    return Font(_fonts.Families[0], float(pixels), style, GraphicsUnit.Pixel)


def colour(rgb: int, alpha: int = 255) -> Color:
    return Color.FromArgb(alpha, rgb >> 16, rgb >> 8 & 255, rgb & 255)


def glass(
    x: float, y: float, w: float, h: float, cut: float, corners: Sequence[bool] = (True, True, True, True)
) -> GraphicsPath:
    """A pane with cut corners, like those of the helmet. Corners go clockwise from the top left."""
    a, b, c, d = (cut if on else 0.0 for on in corners)
    r, u = x + w, y + h
    points = [(x, y + a), (x + a, y), (r - b, y), (r, y + b), (r, u - c), (r - c, u), (x + d, u), (x, u - d)]
    path = GraphicsPath()
    path.AddPolygon([PointF(px, py) for i, (px, py) in enumerate(points) if (px, py) != points[i - 1]])
    return path


#: The same colours as in web/src/ui/style.css.
INK, DIM, ICE, BLUE, AMBER, RED = 0xEDF8FF, 0x8FC1EA, 0x9BD8FF, 0x359FFF, 0xFFB84D, 0xFF5C4D
NIGHT, PANEL, KEY = 0x030B17, 0x051A35, 0x0B2C55

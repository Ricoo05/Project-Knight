"""Makes the font files for Knight's own windows from the variable font of the page.

    python -m pip install fonttools
    python tools/fonts.py

Windows draws its text without support for variable fonts, so it gets one file for each weight.
Node unpacks the compressed font, because it brings Brotli along.
"""

from __future__ import annotations

import subprocess
import sys
import types
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "app" / "static" / "fonts" / "saira.woff2"
WEIGHTS = {"saira.ttf": ("Regular", 470), "saira-bold.ttf": ("Bold", 680)}
WIDTH = 108

UNPACK = """
const parts = []; process.stdin.on('data', (d) => parts.push(d));
process.stdin.on('end', () => process.stdout.write(require('zlib').brotliDecompressSync(Buffer.concat(parts))));
"""


class Decompressor:
    def process(self, data: bytes, output_buffer_limit: int = 0) -> bytes:
        return subprocess.run(["node", "-e", UNPACK], input=data, capture_output=True, check=True).stdout

    def is_finished(self) -> bool:
        return True


def main() -> None:
    brotli: Any = types.ModuleType("brotli")
    brotli.Decompressor = Decompressor
    sys.modules["brotli"] = brotli
    from fontTools.ttLib import TTFont
    from fontTools.varLib import instancer

    for file, (style, weight) in WEIGHTS.items():
        font = TTFont(SOURCE)
        font.flavor = None
        font = instancer.instantiateVariableFont(font, {"wght": weight, "wdth": WIDTH})
        names = font["name"]
        for record in list(names.names):
            if record.nameID in (1, 2, 3, 4, 6, 16, 17, 21, 22, 25):
                names.removeNames(nameID=record.nameID)
        full = "Saira" if style == "Regular" else f"Saira {style}"
        for number, text in (
            (1, "Saira"),
            (2, style),
            (3, f"Saira {style} {weight} {WIDTH}"),
            (4, full),
            (6, f"Saira-{style}"),
        ):
            names.setName(text, number, 3, 1, 0x409)
        bold = style == "Bold"
        font["OS/2"].usWeightClass = 700 if bold else 400
        font["OS/2"].usWidthClass = 5
        font["OS/2"].fsSelection = font["OS/2"].fsSelection & ~0x61 | (0x20 if bold else 0x40)
        font["head"].macStyle = 1 if bold else 0
        target = ROOT / "knight" / "fonts" / file
        font.save(target)
        print(target.name, target.stat().st_size)


if __name__ == "__main__":
    main()

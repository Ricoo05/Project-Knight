"""Builds knight/voice/british.gz, the pronunciation dictionary, from the misaki package (Apache-2.0).

    py tools/lexicon.py misaki-0.9.4-py3-none-any.whl

One word per line: the word, a tab, how it is said, and after another tab how it is said as a verb, if that differs.
"""

from __future__ import annotations

import gzip
import json
import sys
import zipfile
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "knight" / "voice" / "british.gz"


def main(wheel: str) -> None:
    with zipfile.ZipFile(wheel) as z:
        silver, gold = (json.loads(z.read(f"misaki/data/gb_{name}.json")) for name in ("silver", "gold"))
    lines = []
    for word, said in sorted({**silver, **gold}.items()):
        if isinstance(said, str):
            lines.append(f"{word}\t{said}")
        elif said.get("DEFAULT"):
            verb = said.get("VERB")
            lines.append(f"{word}\t{said['DEFAULT']}" + (f"\t{verb}" if verb and verb != said["DEFAULT"] else ""))
    OUT.write_bytes(gzip.compress("\n".join(lines).encode(), 9, mtime=0))
    print(f"{len(lines)} words, {OUT.stat().st_size / 1e6:.2f} MB")


if __name__ == "__main__":
    main(sys.argv[1])

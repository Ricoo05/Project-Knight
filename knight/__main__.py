"""Starts Knight: `python -m knight`."""

from __future__ import annotations

import logging
import logging.handlers
import sys
import traceback

from . import __version__
from .options import parse
from .paths import DATA


def main() -> int:
    options = parse(sys.argv[1:])
    DATA.mkdir(parents=True, exist_ok=True)
    # What people say or type is never written to the log, except in tests.
    handler = logging.handlers.RotatingFileHandler(DATA / "knight.log", maxBytes=400_000, backupCount=1, encoding="utf8")
    handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(name)s: %(message)s"))
    logging.basicConfig(level=logging.INFO, handlers=[handler])
    log = logging.getLogger("knight")
    if options.dry:
        log.setLevel(logging.DEBUG)

    from . import native

    native.prepare_process()
    if not options.dry and not native.first_instance("ProjectKnight2"):
        native.bring_forward("Knight")
        return 0
    try:
        log.info("Knight %s starts", __version__)
        # .NET has to be there before anything that is made with it.
        from . import dotnet  # noqa: F401
        from .window import run

        run(options)
        return 0
    except Exception:
        log.exception("Knight could not start")
        if options.dry:
            raise
        words = f"Knight could not start.\n\n{traceback.format_exc()[-900:]}\n\nThe log is in {DATA}."
        native.user.MessageBoxW(None, words, "Knight", 0x10)
        return 1


if __name__ == "__main__":
    sys.exit(main())

#!/usr/bin/env python3
"""Launch the locked slither.io tab with the trainer panel as the only input.

    python slither_bot.py

This opens the game page in the installed browser, blocks cookie/like overlays,
locks direct tab input and injects the panel. It never starts a game by itself.
"""

from __future__ import annotations

import sys


def main() -> int:
    try:
        from src.launcher.app import main as run_launcher
    except ModuleNotFoundError as exc:
        if exc.name == "playwright":
            print(
                "Playwright is not installed. Run:\n"
                "  python -m pip install -r requirements.txt",
                file=sys.stderr,
            )
            return 1
        raise
    return run_launcher()


if __name__ == "__main__":
    raise SystemExit(main())

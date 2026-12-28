"""Launch the user's installed browser for the trainer launcher and tests.

The production launcher uses the headed game mode (GPU enabled). The offline
Playwright test harness uses the same channel detection with conservative
headless flags. On Windows this reads the default HTTP handler from the
registry and prefers the matching Playwright channel (Chrome or Edge). If that
is unavailable it falls back to any installed Chrome/Edge channel, then to
Playwright's bundled Chromium.

Set ``SLITHER_BROWSER`` or ``TRAINER_BROWSER`` to ``chrome``, ``msedge``, or
``chromium`` to override detection. The bundled Chromium fallback requires
``python -m playwright install chromium``; channel launches do not download
anything.
"""

from __future__ import annotations

import argparse
import os
import sys


def _browser_override() -> str:
    for name in ("SLITHER_BROWSER", "TRAINER_BROWSER"):
        value = os.environ.get(name, "").strip().lower()
        if value:
            return value
    return ""


def default_channel() -> str | None:
    """Return the Playwright channel matching the default browser, if known."""
    override = _browser_override()
    if override:
        return None if override in ("chromium", "bundled") else override

    if sys.platform != "win32":
        return None

    try:
        import winreg

        key_path = (
            r"Software\Microsoft\Windows\Shell\Associations"
            r"\UrlAssociations\http\UserChoice"
        )
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, key_path) as key:
            prog_id = str(winreg.QueryValueEx(key, "ProgId")[0]).lower()
    except (ImportError, OSError):
        return None

    if "chrome" in prog_id:
        return "chrome"
    if "edge" in prog_id:
        return "msedge"
    return None


def add_browser_args(parser: argparse.ArgumentParser) -> None:
    parser.add_argument(
        "--headed",
        action="store_true",
        help="show the browser instead of running headless",
    )


def _launch_args(game_mode: bool) -> list[str]:
    args = ["--no-sandbox", "--disable-dev-shm-usage", "--mute-audio"]
    if game_mode:
        args.extend(["--start-maximized", "--disable-features=Translate"])
    else:
        args.append("--disable-gpu")
    return args


def launch_browser(playwright, headless: bool = True, *, game_mode: bool = False):
    """Launch the default browser, falling back to other installed channels."""
    args = _launch_args(game_mode)
    override = _browser_override()
    if override:
        candidates = [None if override in ("chromium", "bundled") else override]
    else:
        preferred = default_channel()
        candidates = ([preferred] if preferred else []) + ["chrome", "msedge", None]

    seen = set()
    failures = []
    for channel in candidates:
        if channel in seen:
            continue
        seen.add(channel)
        label = channel or "bundled chromium"
        try:
            return playwright.chromium.launch(
                channel=channel,
                headless=headless,
                args=args,
            )
        except Exception as exc:  # pragma: no cover - depends on host install
            failures.append(f"{label}: {type(exc).__name__}: {exc}")

    detail = "\n".join(failures)
    raise RuntimeError(
        "Could not launch a browser.\n"
        "Install Chrome/Edge, set SLITHER_BROWSER=chrome|msedge, or run:\n"
        "  python -m playwright install chromium\n\n"
        f"{detail}"
    )

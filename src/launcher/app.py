"""Open slither.io in a locked browser tab with only the trainer panel usable.

The launcher opens a fresh, non-persistent browser context, blocks social/like
and consent/tracking requests, clears overlay widgets, and injects the trainer
bundle before page scripts run. It never clicks Play, types a nickname, or
creates a run; starting a run is left to the trainer panel's explicit Start
run / Play again button.
"""

from __future__ import annotations

import argparse
import subprocess
import sys
from pathlib import Path

from playwright.sync_api import Error as PlaywrightError
from playwright.sync_api import sync_playwright

from src.launcher.browser import launch_browser
from src.launcher.guard import install_guard

ROOT = Path(__file__).resolve().parents[2]
BUNDLE = ROOT / "dist" / "trainer.js"
BUILD_SCRIPT = ROOT / "scripts" / "build.py"
DEFAULT_URL = "https://slither.io/"
NAV_TIMEOUT_MS = 60_000


def ensure_bundle() -> Path:
    """Build dist/trainer.js if it is missing or behind its source modules."""
    check = subprocess.run(
        [sys.executable, str(BUILD_SCRIPT), "--check"],
        cwd=ROOT,
        capture_output=True,
        text=True,
    )
    if check.returncode != 0:
        built = subprocess.run([sys.executable, str(BUILD_SCRIPT)], cwd=ROOT)
        if built.returncode != 0:
            raise RuntimeError("failed to build dist/trainer.js")
    return BUNDLE


def run(url: str = DEFAULT_URL, headless: bool = False) -> None:
    """Start the locked game tab and stay alive until the browser closes."""
    bundle = ensure_bundle()
    with sync_playwright() as playwright:
        browser = launch_browser(playwright, headless=headless, game_mode=True)
        try:
            context = browser.new_context(no_viewport=True)
            install_guard(context, bundle)
            page = context.new_page()
            page.goto(url, wait_until="domcontentloaded", timeout=NAV_TIMEOUT_MS)
            print("SLITHER TRAINER launcher ready. No game started.")
            print("The page is locked; use the panel's Start run button to play.")
            print("Close the browser window to exit.")
            try:
                page.wait_for_event("close", timeout=0)
            except PlaywrightError:
                pass
        finally:
            try:
                browser.close()
            except PlaywrightError:
                pass


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default=DEFAULT_URL, help="page to open")
    parser.add_argument(
        "--headless",
        action="store_true",
        help="run without a visible browser window",
    )
    args = parser.parse_args(argv)
    try:
        run(url=args.url, headless=args.headless)
    except (RuntimeError, PlaywrightError) as exc:
        print(f"slither_bot: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

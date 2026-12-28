"""Launcher guard checks: no auto-start, cookie reject, social removal, input lock.

    python tests/trainer/suites/test_launcher.py
    python tests/trainer/suites/test_launcher.py --headed

Everything runs against the local guard fixture; the suite never contacts
slither.io.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[3]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from src.launcher.browser import add_browser_args, launch_browser
from src.launcher.guard import install_guard, is_blocked_url
from tests.trainer.helpers.paths import FIXTURES, require_bundle

TRAINER = require_bundle()
GUARD_FIXTURE = FIXTURES / "guard.html"


def check(results, name, ok, detail=""):
    results.append((name, bool(ok), detail))
    print(("PASS" if ok else "FAIL"), name, detail)


def shadow(page, expr):
    return page.evaluate(
        "(expr) => { const root = document.getElementById('slither-trainer-host').shadowRoot; return eval(expr); }",
        expr,
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    add_browser_args(parser)
    args = parser.parse_args()

    results = []
    errors = []

    check(
        results,
        "social box URL blocked",
        is_blocked_url("http://slither.io/social-box/")
        and is_blocked_url("http://slither.com/io/social-box/"),
    )
    check(results, "facebook widget URL blocked", is_blocked_url("https://www.facebook.com/v2.5/plugins/like.php"))
    check(results, "twitter widget URL blocked", is_blocked_url("https://platform.twitter.com/widgets.js"))
    check(results, "consent provider URL blocked", is_blocked_url("https://cdn.cookielaw.org/scripttemplates/otSDKStub.js"))
    check(results, "game asset URL allowed", not is_blocked_url("https://slither.io/s/game.js"))

    with sync_playwright() as p:
        browser = launch_browser(p, headless=not args.headed)
        context = browser.new_context(viewport={"width": 1280, "height": 800})
        install_guard(context, TRAINER)
        page = context.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(GUARD_FIXTURE.as_uri())
        page.wait_for_timeout(800)

        snap = page.evaluate(
            """() => ({
              cookieRejected: !!window.__cookieRejected,
              cookieAccepted: !!window.__cookieAccepted,
              bannerVisible: (() => {
                const el = document.getElementById('cookie-banner');
                return !!(el && el.offsetParent !== null);
              })(),
              socialCount: document.querySelectorAll('.fb-like, iframe#social').length,
              dynamicLike: !!document.getElementById('dynamic-like'),
              playClicks: window.__playClicks || 0,
              gameKeys: window.__gameKeys || 0,
              panelPresent: !!document.getElementById('slither-trainer-host'),
              minimized: window.__slitherTrainer ? window.__slitherTrainer.state.minimized : null
            })"""
        )

        check(results, "panel injected", snap["panelPresent"])
        check(results, "launcher did not click Play", snap["playClicks"] == 0, json.dumps(snap))
        check(
            results,
            "cookie prompt rejected",
            snap["cookieRejected"] and not snap["cookieAccepted"] and not snap["bannerVisible"],
            json.dumps({k: snap[k] for k in ("cookieRejected", "cookieAccepted", "bannerVisible")}),
        )
        check(
            results,
            "social/like widgets removed",
            snap["socialCount"] == 0 and not snap["dynamicLike"],
            f'social={snap["socialCount"]} dynamic={snap["dynamicLike"]}',
        )

        play_box = page.evaluate(
            "() => { const r = document.getElementById('pagePlay').getBoundingClientRect(); return {x:r.x,y:r.y,w:r.width,h:r.height}; }"
        )
        page.mouse.click(play_box["x"] + play_box["w"] / 2, play_box["y"] + play_box["h"] / 2)
        page.wait_for_timeout(120)
        clicks = page.evaluate("() => window.__playClicks || 0")
        check(results, "tab Play click blocked", clicks == 0, str(clicks))

        page.evaluate("() => document.getElementById('pageInput').focus()")
        page.keyboard.type("hello")
        page.wait_for_timeout(120)
        typed = page.evaluate(
            "() => ({value: document.getElementById('pageInput').value, keys: window.__gameKeys || 0})"
        )
        check(results, "tab keyboard input blocked", typed["value"] == "" and typed["keys"] == 0, json.dumps(typed))

        page.mouse.move(40, 300)
        page.wait_for_timeout(120)
        moves = page.evaluate("() => window.__gameMoves || 0")
        check(results, "tab pointer movement blocked", moves == 0, str(moves))

        min_box = shadow(
            page,
            "(() => { const r = root.getElementById('minBtn').getBoundingClientRect(); return {x:r.x,y:r.y,w:r.width,h:r.height}; })()",
        )
        page.mouse.click(min_box["x"] + min_box["w"] / 2, min_box["y"] + min_box["h"] / 2)
        page.wait_for_timeout(120)
        minimized = page.evaluate("() => window.__slitherTrainer.state.minimized")
        check(results, "panel still receives pointer input", minimized is True, str(minimized))

        check(results, "no page errors", not errors, str(errors))
        browser.close()

    failed = [r for r in results if not r[1]]
    print(f"{len(results) - len(failed)}/{len(results)} checks passed")
    raise SystemExit(1 if failed or errors else 0)


if __name__ == "__main__":
    main()

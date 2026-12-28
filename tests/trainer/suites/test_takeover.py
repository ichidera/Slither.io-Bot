"""Takeover, release and game-input shielding checks on the offline mock page.

    python tests/trainer/suites/test_takeover.py
    python tests/trainer/suites/test_takeover.py --headed
"""

import argparse
import json
import math
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[3]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from tests.trainer.helpers.paths import FIXTURES, require_bundle
from src.launcher.browser import add_browser_args, launch_browser

TRAINER = str(require_bundle())
MOCK = FIXTURES / "mock.html"


def shadow(page, expr):
    return page.evaluate(
        "(expr) => { const root = document.getElementById('slither-trainer-host').shadowRoot; return eval(expr); }",
        expr,
    )


def state(page):
    return page.evaluate(
        """() => {
          const t = window.__slitherTrainer;
          return {
            takeover: t.state.takeover,
            armed: t.state.armed,
            hidden: t.state.hidden,
            sessionId: t.state.sessionId,
            mode: t.state.mode,
            heading: t.state.heading,
            clearance: t.state.clearance,
            threats: t.state.threats,
            xm: window.xm,
            ym: window.ym,
            mag: Math.hypot(window.xm || 0, window.ym || 0),
            wmd: !!(window.slither && window.slither.wmd),
            origHandler: window.onmousemove === window.__origMouseMove,
            gameMoves: window.__gameMouseMoves || 0,
            gamePointers: window.__gamePointerMoves || 0,
            gameDowns: window.__gameMouseDowns || 0,
            gameUps: window.__gameMouseUps || 0,
            gameKeys: window.__gameKeyDowns || 0,
            playClicks: window.__playClicks || 0
          };
        }"""
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    add_browser_args(parser)
    args = parser.parse_args()

    console = []
    errors = []
    results = []

    def check(name, ok, detail=""):
        results.append((name, bool(ok), detail))
        print(("PASS" if ok else "FAIL"), name, detail)

    with sync_playwright() as p:
        browser = launch_browser(p, headless=not args.headed)
        page = browser.new_page(viewport={"width": 1280, "height": 800})
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("console", lambda m: console.append((m.type, m.text)))
        page.goto(MOCK.as_uri())
        page.add_script_tag(path=TRAINER)
        page.wait_for_timeout(500)

        check("api installed", page.evaluate("() => !!window.__slitherTrainer"))
        check("panel present", page.evaluate("() => !!document.getElementById('slither-trainer-host')"))
        check(
            "status live idle",
            "Run live" in shadow(page, "root.getElementById('status').textContent"),
            shadow(page, "root.getElementById('status').textContent"),
        )
        score_text = shadow(page, "root.getElementById('score').textContent")
        check("score rendered", score_text not in ("", "\u2013"), score_text)

        # Take over the current run.
        shadow(page, "root.getElementById('takeBtn').click()")
        page.wait_for_timeout(500)
        s = state(page)
        check("takeover active", s["takeover"], json.dumps(s))
        check("steering magnitude", 550 <= s["mag"] <= 650, str(s["mag"]))
        check("session id", s["sessionId"] == 1, str(s["sessionId"]))
        check("game mousemove replaced", not s["origHandler"])
        check("no boost without threat", not s["wmd"])

        # Synthetic input must not reach the game while controlling.
        before = s["gameMoves"]
        page.mouse.move(120, 120)
        page.wait_for_timeout(120)
        s = state(page)
        check("mousemove shielded", s["gameMoves"] == before, f'{before} -> {s["gameMoves"]}')
        page.mouse.down()
        page.wait_for_timeout(60)
        page.mouse.up()
        page.wait_for_timeout(60)
        s = state(page)
        check("mousedown shielded", s["gameDowns"] == 0, str(s["gameDowns"]))
        check("mouseup shielded", s["gameUps"] == 0, str(s["gameUps"]))

        # Release restores handlers, but page input stays locked to the panel.
        shadow(page, "root.getElementById('releaseBtn').click()")
        page.wait_for_timeout(250)
        s = state(page)
        check("released", not s["takeover"])
        check("handlers restored", s["origHandler"])
        before = s["gameMoves"]
        page.mouse.move(300, 300)
        page.wait_for_timeout(120)
        s = state(page)
        check("page input stays shielded after release", s["gameMoves"] == before, f'{before} -> {s["gameMoves"]}')

        # Moving over or clicking a neutral panel area while idle must not steer,
        # boost or trigger a takeover action.
        before = s["gameDowns"]
        before_moves = s["gameMoves"]
        box = shadow(page, "(() => { const r = root.getElementById('radar').getBoundingClientRect(); return {x:r.x,y:r.y,w:r.width,h:r.height}; })()")
        page.mouse.move(box["x"] + box["w"] / 2, box["y"] + box["h"] / 2)
        page.wait_for_timeout(120)
        s = state(page)
        check(
            "panel mousemove shielded while idle",
            s["gameMoves"] == before_moves,
            f'{before_moves} -> {s["gameMoves"]}',
        )
        page.mouse.click(box["x"] + box["w"] / 2, box["y"] + box["h"] / 2)
        page.wait_for_timeout(120)
        s = state(page)
        check(
            "panel click shielded",
            s["gameDowns"] == before and not s["takeover"] and not s["armed"],
            f'{before} -> {s["gameDowns"]}, takeover={s["takeover"]}, armed={s["armed"]}',
        )

        # Direct tab input is locked permanently: typing, clicking Play and
        # clicking page controls must do nothing, while the panel still works.
        page.evaluate("() => document.getElementById('pageInput').focus()")
        page.keyboard.type("wasd")
        page.wait_for_timeout(120)
        typed = page.evaluate("() => document.getElementById('pageInput').value")
        s = state(page)
        check("page keyboard locked", typed == "" and s["gameKeys"] == 0, f'value={typed!r} keys={s["gameKeys"]}')

        play_before = s["playClicks"]
        play_box = page.evaluate(
            "() => { const r = document.getElementById('pagePlay').getBoundingClientRect(); return {x:r.x,y:r.y,w:r.width,h:r.height}; }"
        )
        page.mouse.click(play_box["x"] + play_box["w"] / 2, play_box["y"] + play_box["h"] / 2)
        page.wait_for_timeout(120)
        s = state(page)
        check("page Play click locked", s["playClicks"] == play_before, f'{play_before} -> {s["playClicks"]}')

        min_box = shadow(
            page,
            "(() => { const r = root.getElementById('minBtn').getBoundingClientRect(); return {x:r.x,y:r.y,w:r.width,h:r.height}; })()"
        )
        page.mouse.click(min_box["x"] + min_box["w"] / 2, min_box["y"] + min_box["h"] / 2)
        page.wait_for_timeout(120)
        minimized = page.evaluate("() => window.__slitherTrainer.state.minimized")
        check("panel controls receive pointer input", minimized, str(minimized))
        page.mouse.click(min_box["x"] + min_box["w"] / 2, min_box["y"] + min_box["h"] / 2)
        page.wait_for_timeout(120)

        # Panel header dragging works without exposing pointer events to page
        # listeners or shifting the game's own mouse handlers.
        hdr_box = shadow(
            page,
            "(() => { const r = root.getElementById('hdr').getBoundingClientRect(); return {x:r.x,y:r.y,w:r.width,h:r.height}; })()",
        )
        host_before = page.evaluate(
            "() => { const r = document.getElementById('slither-trainer-host').getBoundingClientRect(); return {x:r.x,y:r.y}; }"
        )
        before_drag = state(page)
        drag_x = hdr_box["x"] + hdr_box["w"] / 2
        drag_y = hdr_box["y"] + hdr_box["h"] / 2
        page.mouse.move(drag_x, drag_y)
        page.mouse.down()
        page.mouse.move(drag_x - 120, drag_y + 80, steps=4)
        page.mouse.up()
        page.wait_for_timeout(150)
        host_after = page.evaluate(
            "() => { const r = document.getElementById('slither-trainer-host').getBoundingClientRect(); return {x:r.x,y:r.y}; }"
        )
        after_drag = state(page)
        check(
            "panel drag works with page input shielded",
            host_after["x"] < host_before["x"] - 20
            and after_drag["gameMoves"] == before_drag["gameMoves"]
            and after_drag["gamePointers"] == before_drag["gamePointers"]
            and after_drag["gameDowns"] == before_drag["gameDowns"]
            and after_drag["gameUps"] == before_drag["gameUps"],
            f'host={host_before}->{host_after} pageMoves={before_drag["gameMoves"]}->{after_drag["gameMoves"]} pagePointers={before_drag["gamePointers"]}->{after_drag["gamePointers"]}',
        )

        # Emergency release while idle must not touch the player's steering.
        page.mouse.move(300, 300)
        page.wait_for_timeout(100)
        idle = state(page)
        page.keyboard.press("Alt+Shift+x")
        page.wait_for_timeout(120)
        s = state(page)
        check(
            "idle emergency release leaves steering alone",
            s["xm"] == idle["xm"] and s["ym"] == idle["ym"] and not s["takeover"],
            f'{idle["xm"]},{idle["ym"]} -> {s["xm"]},{s["ym"]}',
        )

        # Threat present: takeover should still be safe and count the threat.
        page.evaluate(
            """() => {
              window.__enemy.xx = 16684;
              window.__enemy.yy = 16384;
              window.__enemy.pts = [];
              for (let i = 0; i < 16; i++) {
                window.__enemy.pts.push({xx: 16884 - i * 12.5, yy: 16384, dying: false});
              }
              window.slithers = [window.slither, window.__enemy];
            }"""
        )
        page.wait_for_timeout(200)
        shadow(page, "root.getElementById('takeBtn').click()")
        page.wait_for_timeout(600)
        s = state(page)
        check("takeover with threat", s["takeover"], json.dumps(s))
        check("threat counted", s["threats"] >= 1, str(s["threats"]))
        check("mode set", s["mode"] in ("avoid", "danger", "escape", "farm", "cruise", "hunt", "coil", "cut", "feast"), s["mode"])

        # A server reconnect can briefly clear the client's playing flag and
        # snake reference. That must not release a healthy run. Hold the loss
        # inside the grace window, then restore the same session.
        page.evaluate(
            """() => {
              window.__savedRun = {playing: window.playing, slither: window.slither};
              window.playing = false;
              window.slither = null;
              setTimeout(() => {
                window.slither = window.__savedRun.slither;
                window.playing = true;
              }, 900);
            }"""
        )
        page.wait_for_timeout(600)
        s = state(page)
        check("transient loss keeps takeover", s["takeover"], json.dumps(s))
        page.wait_for_timeout(1000)
        s = state(page)
        check(
            "reconnect keeps session",
            s["takeover"] and s["sessionId"] == 1,
            json.dumps(s),
        )

        # Death: stop, arm, never click Play. A sustained loss is still a
        # session end; wait past the grace window.
        page.evaluate("() => { window.slither.id = -1234; }")
        page.wait_for_timeout(3000)
        s = state(page)
        check("death stops takeover", not s["takeover"])
        check("death leaves armed", s["armed"])
        check("death never clicks play", s["playClicks"] == 0, str(s["playClicks"]))
        check(
            "armed status",
            "Armed" in shadow(page, "root.getElementById('status').textContent"),
            shadow(page, "root.getElementById('status').textContent"),
        )

        # User starts the next run manually: auto-takeover re-arms.
        page.evaluate(
            """() => {
              const old = window.slither;
              const next = {
                id: 2, xx: 16384, yy: 16384, ang: 0, eang: 0, wang: 0,
                sp: 5.5, sc: 1.2, scang: 1, sct: 22, rsc: 0, fam: 0, wmd: false,
                pts: old.pts.slice()
              };
              window.slither = next;
              window.slithers = [next];
            }"""
        )
        page.wait_for_timeout(500)
        s = state(page)
        check("new run auto-takeover", s["takeover"] and s["sessionId"] == 2, json.dumps(s))

        # Hotkeys.
        page.keyboard.press("Alt+b")
        page.wait_for_timeout(120)
        check("alt+b hides", page.evaluate("() => window.__slitherTrainer.state.hidden"))
        page.keyboard.press("Alt+b")
        page.wait_for_timeout(120)
        check("alt+b shows", not page.evaluate("() => window.__slitherTrainer.state.hidden"))
        page.keyboard.press("Alt+Shift+x")
        page.wait_for_timeout(250)
        s = state(page)
        check("alt+shift+x releases", not s["takeover"] and not s["armed"], json.dumps(s))

        browser.close()

    print("\nERRORS:", errors)
    console_errors = [c for c in console if c[0] == "error"]
    print("CONSOLE ERRORS:", console_errors)
    failed = [r for r in results if not r[1]]
    print(f"\n{len(results) - len(failed)}/{len(results)} passed")
    if failed or errors or console_errors:
        raise SystemExit(1)


if __name__ == "__main__":
    main()

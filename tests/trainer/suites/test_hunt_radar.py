"""Hunt, corpse-feast, radar and UI regression checks.

    python tests/trainer/suites/test_hunt_radar.py
    python tests/trainer/suites/test_hunt_radar.py --headed
"""

import argparse
import json
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[3]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from tests.trainer.helpers.paths import FIXTURES, require_bundle
from src.launcher.browser import add_browser_args, launch_browser

TRAINER = str(require_bundle())
SIM = FIXTURES / "sim_modes.html"

results = []


def check(name, ok, detail=""):
    results.append((name, bool(ok), detail))
    print(("PASS" if ok else "FAIL"), name, detail)


def open_mode(browser, mode):
    page = browser.new_page(viewport={"width": 1280, "height": 800})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(SIM.as_uri() + "?mode=" + mode)
    page.add_script_tag(path=TRAINER)
    page.wait_for_timeout(350)
    page.evaluate(
        "() => document.getElementById('slither-trainer-host').shadowRoot.getElementById('takeBtn').click()"
    )
    return page, errors


def sample(page):
    return page.evaluate(
        """() => {
          const t = window.__slitherTrainer.state;
          const s = window.slither;
          const e = window.slithers && window.slithers[1];
          return {
            takeover: t.takeover,
            mode: t.mode,
            target: t.huntTarget ? t.huntTarget.id : null,
            targetMan: t.huntTarget ? t.huntTarget.maneuver : null,
            targetD: t.huntTarget ? t.huntTarget.d : null,
            kills: t.kills,
            corpse: !!t.corpse,
            threats: t.threats,
            clearance: t.clearance,
            danger: t.danger,
            range: t.snapshot ? t.snapshot.range : null,
            radar: t.settings.radar,
            snapshot: !!t.snapshot,
            snapRange: t.snapshot ? t.snapshot.range : null,
            snapHeads: t.snapshot ? t.snapshot.heads.length : 0,
            snapCorpse: !!(t.snapshot && t.snapshot.corpse),
            snapPath: t.snapshot ? t.snapshot.path.length : 0,
            self: s ? {x: s.xx, y: s.yy, ang: s.ang} : null,
            enemy: e ? {x: e.xx, y: e.yy, dead: !!e.dead} : null,
            sim: window.__sim,
            playing: window.playing
          };
        }"""
    )


def collect(page, seconds, interval=0.1):
    samples = []
    steps = max(1, int(round(seconds / interval)))
    for _ in range(steps):
        page.wait_for_timeout(int(interval * 1000))
        samples.append(sample(page))
        if not samples[-1]["playing"]:
            break
    return samples


def safe(samples):
    return samples and samples[-1]["playing"] and samples[-1]["sim"]["collisions"] == 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    add_browser_args(parser)
    args = parser.parse_args()

    with sync_playwright() as p:
        browser = launch_browser(p, headless=not args.headed)

        # A slower snake running away is a real hunt, not a reason to stop.
        page, errors = open_mode(browser, "hunt_flee")
        samples = collect(page, 12)
        modes = {s["mode"] for s in samples}
        check("hunt_flee survives", safe(samples), json.dumps(samples[-1]["sim"]))
        check("hunt_flee kills", samples[-1]["kills"] >= 1, str(samples[-1]["kills"]))
        check("hunt_flee chases", "chase" in modes, str(sorted(modes)))
        check("hunt_flee closes", any(s["targetD"] is not None and s["targetD"] < 220 for s in samples),
              str(min([s["targetD"] for s in samples if s["targetD"] is not None] or [None])))
        check("hunt_flee no errors", not errors, str(errors))
        page.close()

        # A close target moving at us should produce a cut and a kill.
        page, errors = open_mode(browser, "hunt_cut")
        samples = collect(page, 6)
        modes = {s["mode"] for s in samples}
        check("hunt_cut survives", safe(samples), json.dumps(samples[-1]["sim"]))
        check("hunt_cut kills", samples[-1]["kills"] >= 1, str(samples[-1]["kills"]))
        check("hunt_cut mode", "cut" in modes or samples[-1]["kills"] >= 1, str(sorted(modes)))
        check("hunt_cut corpse", any(s["corpse"] for s in samples), str([s["corpse"] for s in samples[-3:]]))
        check("hunt_cut no errors", not errors, str(errors))
        page.close()

        # A prey that crosses our path should be trapped by the trailing body.
        page, errors = open_mode(browser, "hunt_kill")
        samples = collect(page, 6)
        check("hunt_kill survives", safe(samples), json.dumps(samples[-1]["sim"]))
        check("hunt_kill kills", samples[-1]["kills"] >= 1, str(samples[-1]["kills"]))
        check("hunt_kill corpse snapshot", any(s["snapCorpse"] for s in samples), "")
        check("hunt_kill no errors", not errors, str(errors))
        page.close()

        # A larger snake must never become a hunt target.
        page, errors = open_mode(browser, "hunt_bigger")
        samples = collect(page, 5)
        check("hunt_bigger survives", safe(samples), json.dumps(samples[-1]["sim"]))
        check("hunt_bigger not targeted", all(s["target"] is None for s in samples), str([s["target"] for s in samples]))
        check("hunt_bigger no errors", not errors, str(errors))
        page.close()

        # A crowd around the prey makes it a bad target.
        page, errors = open_mode(browser, "hunt_crowd")
        samples = collect(page, 1.2)
        check("hunt_crowd survives", safe(samples), json.dumps(samples[-1]["sim"]))
        check("hunt_crowd not targeted", all(s["target"] is None for s in samples), str([s["target"] for s in samples]))
        check("hunt_crowd no errors", not errors, str(errors))
        page.close()

        # A food cluster creates a feast site.
        page, errors = open_mode(browser, "feast")
        samples = collect(page, 2)
        check("feast survives", safe(samples), json.dumps(samples[-1]["sim"]))
        check("feast mode", any(s["mode"] == "feast" for s in samples), str([s["mode"] for s in samples]))
        check("feast corpse", any(s["corpse"] and s["snapCorpse"] for s in samples), "")
        check("feast no errors", not errors, str(errors))
        page.close()

        # Radar must detect a snake beyond the default 2,000 unit view. The
        # range is fixed at 2,400 and the only panel option is radar on/off.
        page = browser.new_page(viewport={"width": 1280, "height": 800})
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(SIM.as_uri() + "?mode=radar")
        page.add_script_tag(path=TRAINER)
        page.wait_for_timeout(500)
        s = sample(page)
        check("radar detects far snake", s["threats"] >= 1 and s["snapHeads"] >= 1,
              f'threats={s["threats"]} heads={s["snapHeads"]}')
        check("radar fixed range", s["range"] == 2400 and s["snapRange"] == 2400,
              f'range={s["range"]} snap={s["snapRange"]}')
        label = page.evaluate(
            "() => document.getElementById('slither-trainer-host').shadowRoot.getElementById('radarlabel').textContent"
        )
        check("radar label", "2,400" in label, label)
        canvas_ok = page.evaluate(
            """() => {
              const c = document.getElementById('slither-trainer-host').shadowRoot.getElementById('radar');
              const g = c.getContext('2d');
              const d = g.getImageData(0, 0, c.width, c.height).data;
              let nonBg = 0;
              for (let i = 0; i < d.length; i += 4) {
                if (d[i] > 20 || d[i + 1] > 20 || d[i + 2] > 20) nonBg++;
              }
              return nonBg;
            }"""
        )
        check("radar draws", canvas_ok > 500, str(canvas_ok))
        toggle = page.evaluate(
            """() => {
              const root = document.getElementById('slither-trainer-host').shadowRoot;
              const el = root.getElementById('radarToggle');
              const wrap = root.getElementById('radarwrap');
              const before = {checked: el.checked, hidden: wrap.hidden,
                              setting: window.__slitherTrainer.settings.radar};
              el.checked = false;
              el.dispatchEvent(new Event('change', {bubbles: true}));
              const off = {checked: el.checked, hidden: wrap.hidden,
                           setting: window.__slitherTrainer.settings.radar};
              el.checked = true;
              el.dispatchEvent(new Event('change', {bubbles: true}));
              const on = {checked: el.checked, hidden: wrap.hidden,
                          setting: window.__slitherTrainer.settings.radar};
              return {before, off, on};
            }"""
        )
        check("radar toggle default on",
              toggle["before"]["checked"] and not toggle["before"]["hidden"]
              and toggle["before"]["setting"] is True,
              json.dumps(toggle["before"]))
        check("radar toggle off",
              not toggle["off"]["checked"] and toggle["off"]["hidden"]
              and toggle["off"]["setting"] is False,
              json.dumps(toggle["off"]))
        check("radar toggle back on",
              toggle["on"]["checked"] and not toggle["on"]["hidden"]
              and toggle["on"]["setting"] is True,
              json.dumps(toggle["on"]))
        check("radar no errors", not errors, str(errors))
        page.close()

        # UI controls: only the radar toggle remains; the old tuning metrics
        # and boost permission are gone. Minimize/hide still work.
        page = browser.new_page(viewport={"width": 1280, "height": 800})
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(SIM.as_uri() + "?mode=radar")
        page.add_script_tag(path=TRAINER)
        page.wait_for_timeout(350)
        page.evaluate(
            "() => document.getElementById('slither-trainer-host').shadowRoot.getElementById('takeBtn').click()"
        )
        page.wait_for_timeout(400)
        controls = page.evaluate(
            """() => {
              const root = document.getElementById('slither-trainer-host').shadowRoot;
              const removed = ['autoArm', 'hunt', 'safety', 'foodPull', 'explore',
                'aggression', 'boostEscape', 'radarRange'];
              const missing = removed.filter((id) => !!root.getElementById(id));
              const body = root.getElementById('body');
              return {
                missingRemoved: missing,
                ranges: body.querySelectorAll('input[type=range]').length,
                checks: Array.from(body.querySelectorAll('input[type=checkbox]'))
                  .map((el) => el.id),
                settingsKeys: Object.keys(window.__slitherTrainer.settings).sort(),
                map: root.getElementById('mapline').textContent
              };
            }"""
        )
        check("ui old metrics removed", not controls["missingRemoved"],
              json.dumps(controls["missingRemoved"]))
        check("ui only radar option",
              controls["ranges"] == 0 and controls["checks"] == ["radarToggle"],
              json.dumps(controls["checks"]))
        check("ui settings minimal",
              controls["settingsKeys"] == ["nickname", "radar", "x", "y"],
              json.dumps(controls["settingsKeys"]))
        check("ui map line", controls["map"].startswith("Map ") and "%" in controls["map"],
              controls["map"])

        map_before = page.evaluate(
            """() => ({
              cells: window.__slitherTrainer.state.mapCells,
              visited: window.__slitherTrainer.state.mapVisited,
              samples: window.__slitherTrainer.state.mapSamples
            })"""
        )
        page.evaluate(
            """() => {
              // A drift large enough to cross the old 250-unit bucket key,
              // but inside the map's actual-geometry tolerance. Live arena
              // updates routinely moved the radius by hundreds of units.
              window.flux_grd += 500;
              window.real_flux_grd += 540;
            }"""
        )
        page.wait_for_timeout(320)
        map_after = page.evaluate(
            """() => ({
              cells: window.__slitherTrainer.state.mapCells,
              visited: window.__slitherTrainer.state.mapVisited,
              samples: window.__slitherTrainer.state.mapSamples
            })"""
        )
        check(
            "ui map arena jitter keeps grid",
            map_after["samples"] > map_before["samples"] and
            map_after["visited"] >= map_before["visited"] and
            map_after["cells"] == map_before["cells"],
            json.dumps({"before": map_before, "after": map_after}),
        )

        density = page.evaluate(
            """() => {
              const foods = [
                {x: 100, y: 100, sz: 1, w: 1},
                {x: 130, y: 100, sz: 1, w: 1},
                {x: 160, y: 100, sz: 1, w: 1},
                {x: 190, y: 100, sz: 1, w: 1},
                {x: 9000, y: 9000, sz: 1, w: 1}
              ];
              window.__slitherTrainer.planner.enrichFoodDensity(foods);
              return {cluster: foods[0].w, isolated: foods[4].w};
            }"""
        )
        check("feed density boosts cluster", density["cluster"] > density["isolated"],
              json.dumps(density))

        page.evaluate(
            "() => document.getElementById('slither-trainer-host').shadowRoot.getElementById('minBtn').click()"
        )
        page.wait_for_timeout(100)
        hidden_body = page.evaluate(
            "() => document.getElementById('slither-trainer-host').shadowRoot.getElementById('body').hidden"
        )
        page.evaluate(
            "() => document.getElementById('slither-trainer-host').shadowRoot.getElementById('minBtn').click()"
        )
        page.wait_for_timeout(100)
        shown_body = page.evaluate(
            "() => !document.getElementById('slither-trainer-host').shadowRoot.getElementById('body').hidden"
        )
        check("ui minimize", hidden_body and shown_body, f"{hidden_body} {shown_body}")

        page.evaluate(
            "() => document.getElementById('slither-trainer-host').shadowRoot.getElementById('hideBtn').click()"
        )
        page.wait_for_timeout(100)
        tab_visible = page.evaluate(
            "() => !document.getElementById('slither-trainer-host').shadowRoot.getElementById('tab').hidden"
        )
        page.evaluate(
            "() => document.getElementById('slither-trainer-host').shadowRoot.getElementById('tab').click()"
        )
        page.wait_for_timeout(100)
        panel_visible = page.evaluate(
            "() => !document.getElementById('slither-trainer-host').shadowRoot.getElementById('panel').hidden"
        )
        check("ui hide/show", tab_visible and panel_visible, f"{tab_visible} {panel_visible}")
        check("ui no errors", not errors, str(errors))
        page.close()

        browser.close()

    failed = [r for r in results if not r[1]]
    print(f"{len(results) - len(failed)}/{len(results)} checks passed")
    raise SystemExit(1 if failed else 0)


if __name__ == "__main__":
    main()

# Trainer tests

Offline Playwright tests for the generated `dist/trainer.js` bundle (built by
`scripts/build.py` from `src/trainer/`), the launcher guard layers in
`src/launcher/`, and the shared browser launcher. The trainer bundle itself
never launches or controls a browser; the production launcher and this test
harness do. All test pages are local fixtures, so the suites never connect to
slither.io.

The shared helper in `src/launcher/browser.py` prefers the browser that owns
the default HTTP handler on Windows: `ChromeHTML` uses Playwright's installed
Chrome channel, and `MSEdgeHTM` uses Edge. It falls back to the other installed
channel, then to bundled Chromium. Override detection with `SLITHER_BROWSER` or
`TRAINER_BROWSER` set to `chrome`, `msedge`, or `chromium`.

## Setup

```bash
python -m pip install -r requirements.txt
python scripts/build.py
```

Installed Chrome/Edge is used directly. Bundled Chromium is only needed when
neither channel is available:

```bash
python -m playwright install chromium
```

## Run everything

```bash
python scripts/run_tests.py

# Force the full suite through Edge
TRAINER_BROWSER=msedge python scripts/run_tests.py
```

On PowerShell, set the environment variable first:

```powershell
$env:TRAINER_BROWSER='msedge'; python scripts/run_tests.py
```

`scripts/run_tests.py` rebuilds `dist/trainer.js` before running the suites, so
run `scripts/build.py` yourself only when invoking an individual suite.
`--headed` shows the browser. `--quick` cuts the closed-loop scenarios to four
seconds each. The full suite is about two to three minutes on the reference
machine.

## Run individual suites

```bash
# 31 closed-loop collision, wall, hunting, peer/equal, tail-bait, map, body, feast and radar scenarios
python tests/trainer/suites/test_modes.py

# 35 takeover, release, transient reconnect, death-handling and permanent input-lock checks
python tests/trainer/suites/test_takeover.py

# 41 hunt, corpse-feast, radar toggle, map/frontier and removed-control checks
python tests/trainer/suites/test_hunt_radar.py

# 14 launcher guard checks: URL blocking, no auto-Play, cookie/social cleanup and input lock
python tests/trainer/suites/test_launcher.py

# 73 panel start/Play again, nickname, pending, armed takeover and responsive/mobile checks
python tests/trainer/suites/test_panel.py

# planner FPS with a synthetic crowd
python tests/trainer/suites/bench.py
python tests/trainer/suites/bench.py --enemies 24 --segments 140 --min-fps 50
```

Useful options:

```bash
python tests/trainer/suites/test_modes.py --seconds 5
python tests/trainer/suites/test_modes.py --modes body_far_head,body_target_last
python tests/trainer/suites/test_takeover.py --headed
python tests/trainer/suites/test_launcher.py --headed
```

`test_launcher.py` runs `install_guard()` against
`tests/trainer/fixtures/guard.html`, checking that the trainer is injected, no
Play button is clicked, the cookie prompt is rejected (never accepted), static
and dynamically added Like/social widgets are removed, page pointer/keyboard
input is locked, and panel controls still receive pointer input. The takeover
suite also checks that dragging the panel header works without leaking pointer
events to page listeners.

`test_panel.py` runs `start.html` and checks that no run starts automatically,
an explicit panel **Start run** invokes the game callback once and syncs the
optional nickname, duplicate clicks are blocked while pending, a live run hides
the start control and does not auto-take over, **Play again** after death is
explicit-only, armed takeover attaches only after an explicit start, and missing
start API disables the button. Its mobile cases cover portrait (`390x844`),
landscape (`844x390`) and small (`320x568`) emulation plus slither.io's
`initial-scale=0.7` page scale: viewport fit, no horizontal overflow, 44 px
buttons, 40 px icons, scrollable controls, compact radar, hidden restore tab
placement, touch start taps and header drag without page event leakage. Layout
and Start activation were also checked on a connected Android device running
Chrome 104 at page scale `0.7`.

## Body regression scenarios

| Scenario | What it proves |
| --- | --- |
| `body_far_head` | A body crossing 300 units in front is avoided even when its head is outside the 2,400-unit threat range. |
| `body_far_moving` | A head-far body sweeps sideways through the path and remains visible to the planner. |
| `body_target_last` | The locked target's body is planned against first when eight head-far bodies compete for the body-point budget. The test also asserts that the target body appears in the snapshot. |
| `body_many` | Ten long, head-far bodies around the spawn do not cause a body collision. |

`body_far_head` reproduced the live ramming bug before the v0.2.1 fix: the
enemy head was 2,600 units away, its body crossed the trainer's path, and the
trainer died with one collision. After the fix it completes with zero
collisions and roughly 200 units of minimum enemy clearance.

## Evasive-prey scenarios

| Scenario | What it proves |
| --- | --- |
| `hunt_evasive` | An equal-speed target flees the trainer's head and repels from its body. The trainer must survive and keep pressure without ramming. |
| `hunt_evasive_peer` | The same behaviour with a near-peer target. The trainer must survive the close pursuit; a kill is not required. |

These are deliberately not kill assertions. A target that always turns away and
matches the trainer's speed can avoid a body trap in open space; the useful
regression is that the trainer no longer cuts into its body while trying.

`tail_boost`, `tail_chase` and `tail_equal` cover the opposite geometry: a
fast or boosting snake of equal-or-smaller length is behind the player, driving
toward it, and is committed enough to catch the tail. The trainer must hold its
line and let the trailing body kill the chaser, without a collision or a boost
escape. These modes do assert `kills >= 1`.

`hunt_peer` and `hunt_equal` add slower/crossing peer targets. A longer snake is
still not a deliberate target. These modes assert a kill and zero collisions.

`map_probe` runs with no food and no threats, so the only steering signal is the
map frontier. The test asserts that the sampled trail covers more than `1%` of
the reachable grid and at least three cells. A frontier path still has to pass
the normal rollout clearance and wall checks.

`hunt_early` gets a minimum `20 s` window because the first cut can overshoot the
short target; a `16 s` window occasionally ended with the trainer circling a
live target, which was a timing flake rather than a collision or
target-selection failure. `hunt_peer`, `hunt_equal`, `hunt_evasive` and
`hunt_evasive_peer` get at least `12 s`; the tail and map modes get at least
`10 s`; the runner still accepts a larger `--seconds` value.

## Reference result

Validated with Playwright 1.59.0, headless mode, using the installed Chrome
and Edge channels:

```text
test_modes.py       31/31 modes passed (Chrome and Edge)
test_takeover.py    35/35 checks passed (Chrome and Edge)
test_hunt_radar.py  41/41 checks passed (Chrome and Edge)
test_launcher.py    14/14 checks passed (Chrome and Edge)
test_panel.py       73/73 checks passed (Chrome and Edge)
bench.py             60 fps, 5 enemies x 120 points (Chrome and Edge)
```

Console and page errors are treated as failures. The closed-loop suite also
fails on any simulated collision, a non-positive wall clearance, or a missing
takeover.

## Limits

These are geometry and UI tests, not a replacement for a live run. The mock
pages approximate the client's trail, turn, speed and collision model, but they
do not reproduce server latency, other players' decisions, anti-cheat, or the
live server's exact collision resolution. A live head-on chase against a faster
or larger player can still end a run; these tests prove the body-ramming
regression and the close-pursuit safety checks, not invincibility.

The best v0.4.0 live run reached trainer length `36`, displayed length/score
`585` and rank `51` in `180.8 s`, then was released while still alive. No live
kill was confirmed; a perfect equal-speed kiter and a crowded box-in remain the
hard cases. The best v0.3.0 run reached displayed length `666` (trainer score
`647`, rank `70` of `319`) in `180 s`; a separate death screen showed game final
length `318`, and the trainer stayed armed without pressing **Play Again**.

The best v0.4.0 live run used headed Chrome. Edge automation was blocked by the
site's local-script fetch (`net::ERR_BLOCKED_BY_CLIENT`), while the offline suite
runs in both installed Chrome and Edge. Run a short manual live session before
publishing a trainer change. See
[`testing.md`](../../docs/trainer/testing.md) for the full test protocol,
live results and screenshots.

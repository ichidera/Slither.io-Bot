# Slither.io Trainer Panel

A browser-injectable trainer for [slither.io](https://slither.io) with a small
desktop launcher. The launcher opens the game in a fresh browser window, blocks
social/consent/tracking widgets, injects `dist/trainer.js`, and locks the game
tab so the panel is the only interaction surface. It never clicks **Play** or
creates a run. Once a snake is live, the panel can take over and steer it. The
trainer reads the client's own live state and writes only the game's normal
local steering and boost fields.

The trainer panel itself never launches a browser, clicks **Play**, reconnects,
or creates a run. The production launcher (`slither_bot.py`) owns browser
launch, navigation, overlay blocking and bundle injection; it also never starts
a run. The Playwright tests in `tests/trainer/` are offline and never contact
slither.io.

![Trainer at 180 seconds](assets/screenshots/trainer/v040/headed/timeline/180s.png)

> **Project status: experimental.** v0.4.0 has a radar, threat-aware steering,
> food-density farming, corpse feasts, peer hunting, tail bait and a map
> frontier. The current best headed live result is a **180 s** run that was
> released while alive at trainer length `36`, displayed length/score `585`,
> rank `51`, with `0` confirmed kills. Rank `1` and reliable live kills remain
> open problems; see [Results](#results) and
> [docs/performance.md](docs/performance.md).

> **Responsible use:** this is a research project about planning and collision
> avoidance. It is not affiliated with Slither.io or Lowtech Studios. Using bots
> may break the game's terms of service. Run it sparingly, one instance at a
> time, and do not use it to disrupt other players or hammer the game's servers.
> Use it at your own risk.

---

## Features

- **Live-state planner:** 24 coarse, 14 fine and 8 ultra-fine headings scored by a
  short rollout with turn-rate limits and a control-lag model.
- **Threat radar:** heads, predicted head motion, enemy body points and walls
  inside `2,400` units. Time-to-collision, closest approach, crowd pressure and
  faster-chaser checks decide whether a head is actually dangerous.
- **Body-aware safety:** enemy bodies are collected even when their heads are
  outside the threat radius. The locked target's body gets priority in the body
  budget.
- **Hunting and peer traps:** chase, cut, coil, tail bait and gated boost bursts.
  Prey up to the trainer's own length is eligible when it is slower or crossing.
  A fast peer that closes head-on is dropped early instead of traded.
- **Feeding and feasts:** food lanes, local pellet-density weighting, large
  pellets and timed corpse sites. Food pull is cut to `8%` while a hunt is live.
- **Map exploration:** a coarse visited grid, coverage percentage and nearest
  unvisited frontier. The **Explore** slider controls the vote; safety always has
  the final say.
- **Locked launcher:** `python slither_bot.py` opens the installed browser
  headed, blocks social/like and consent/tracking requests, rejects cookie
  prompts without accepting them, removes Like/Follow widgets, injects the
  trainer before page scripts and locks direct tab input to the panel. It never
  clicks **Play** or creates a run.
- **Takeover boundary:** page input stays locked to the panel for the whole
  session, **Release** stops steering and restores the game's handlers, hotkeys
  still work, and death stops control without clicking **Play Again**.

---

## Quick start

### Launcher (recommended)

1. Install the dependency once:
   `python -m pip install -r requirements.txt`.
2. Run `python slither_bot.py`.

The launcher opens `https://slither.io` in your installed Chrome or Edge (or
bundled Chromium) in a headed, fresh ephemeral browser context. It blocks
known social/like and consent/tracking requests, auto-rejects cookie prompts
(never accepting them), removes Like/Follow/social widgets, injects the trainer
before page scripts, and locks direct tab input so the **SLITHER TRAINER** panel
is the only interaction surface. It does not click **Play** or create a run.
Close the browser window to exit.

The trainer panel is currently the only usable control surface. Because direct
tab input is intentionally disabled, start a live run before injecting when
using the manual routes below; panel-owned run-start controls belong to the
next panel workstream.

### DevTools (manual injection)

1. Build the generated bundle once: `python scripts/build.py` (creates the
   gitignored `dist/trainer.js`).
2. Open <https://slither.io> and start a run yourself **before** injecting.
3. Press `F12` and open the **Console**.
4. Open `dist/trainer.js`, copy the whole file, paste it into the console, and
   press `Enter`.
5. The **SLITHER TRAINER** panel appears in the top-right corner and locks page
   input to the panel.
6. Click **Take over**. Click **Release** or press `Alt+Shift+X` to stop
   steering; page input stays locked to the panel.

The panel exists only in the current page. Reloading removes it.

### Userscript

Install Tampermonkey or a compatible manager, create a userscript, and paste
`src/trainer/loaders/trainer.user.js`. It loads `trainer.js` from the published
`dist` branch on jsDelivr. Change the `@require` URL for a fork or a different
branch. Because the trainer locks tab input as soon as it loads, the loader
locks the start screen too until a panel start control exists; use DevTools
after starting a run for now.

### Bookmarklet

`src/trainer/loaders/bookmarklet.txt` contains a one-line loader for the
published copy on the `dist` branch. The userscript and bookmarklet work once
the publish workflow has built and pushed that branch, or once you host your
own copy and update the URL. If the site blocks the external script, use the
DevTools method above (start the run before injecting).

For the full control reference, hunting model and troubleshooting steps, see
[docs/trainer/guide.md](docs/trainer/guide.md).

---

## Controls

Direct page input is locked to the panel for the entire session; page clicks,
taps, drags, wheel and keyboard input are blocked outside the panel. Hotkeys
are handled by the panel's input shield.

| Control | What it does |
| --- | --- |
| **Take over** | Starts steering the live snake. If no snake is live, it waits for a live run. |
| **Release** | Stops steering and restores the game's own input handlers. Page input stays locked to the panel. |
| **Re-arm after death** | Keeps the trainer armed after a death. It still never creates the next run. |
| **Hunt snakes** | Enables target selection and hunting. |
| **Safety** | Extra clearance in world units around every obstacle. |
| **Food pull** | Pellet attraction strength. `0` disables farming. |
| **Explore** | Map-frontier vote when no hunt or feast is active. |
| **Aggro** | Hunt range and commitment. `0` disables hunting. |
| **Radar range** | Rendered radar radius, `800` to `2,400` units. |
| **Allow gated boost** | Permits short boosts for a clear escape or a gated cut-off. It never boosts just to chase food. |

Hotkeys: `Alt+B` show/hide the panel, `Alt+T` take over/release,
`Alt+Shift+X` emergency release.

---

## How it works

The client derives its requested heading from viewport-centre offsets:

```js
eang = Math.atan2(ym, xm)
```

While takeover is active, the trainer saves and replaces the game's mouse/touch
handlers, writes `xm`/`ym` every animation frame, and sets the boost flag only
when a gated burst is wanted. Release restores the saved handlers, but the
permanent capture-phase shield and CSS lock keep page input blocked outside the
panel. Death stops control and leaves the game on its own screen; **Play Again**
is never clicked.

The production launcher lives under `src/launcher/` behind the thin root entry
point `slither_bot.py`. It ensures `dist/trainer.js` is current, launches the
installed browser headed in a fresh ephemeral context, installs request blocking
for social/consent/tracking hosts and `/social-box`, injects `overlays.js` to
click reject-only consent buttons and remove Like/Follow widgets in every frame,
and injects the trainer bundle before page scripts. The trainer boots only in
the top-level frame. It never invokes Play or creates a run.

The maintained source is grouped by concern under `src/trainer/` and
concatenated by `scripts/build.py` into the generated, gitignored
`dist/trainer.js` bundle:

| Module | Role |
| --- | --- |
| `core/00-foundation.js` | version, tunables, settings, math helpers, shared state |
| `world/10-world.js` | game-state readers, threats, bodies, food, corpses, kill tracking |
| `world/15-map.js` | visited grid, coverage, frontier heading |
| `strategy/20-hunt.js` | target selection, peer rules, tail bait, danger, open-sector choice |
| `strategy/25-feed.js` | food-density weighting |
| `strategy/30-planner.js` | rollout scoring, hunt maneuvers, boost gates |
| `interface/40-control.js` | steering writes, release, snapshots, control tick |
| `interface/50-panel.js` | shadow-DOM panel, controls, radar, map readout |
| `interface/60-input.js` | permanent page-input lock, takeover/release, auto-arm, hotkeys |
| `runtime/70-main.js` | animation loop, session lifecycle, public API, boot |

The planner still has the final safety vote: food, map and hunt terms can only
choose among rollout paths that keep clearance and wall margins. See
[docs/architecture.md](docs/architecture.md) and
[docs/trainer/modules.md](docs/trainer/modules.md).

---

## Tests

The offline harness uses the installed default browser and local fixture pages;
it never contacts slither.io. The trainer bundle itself does not launch a
browser; the production launcher and the test harness do.

```bash
python -m pip install -r requirements.txt
python scripts/build.py
node --check dist/trainer.js
python scripts/run_tests.py
```

`scripts/run_tests.py` rebuilds `dist/trainer.js` before running the suites.
The launcher guard suite also runs offline against a local fixture and checks
request classification, no auto-Play, cookie rejection, social removal, input
locking and panel usability.

Force the full suite through Edge:

```bash
TRAINER_BROWSER=msedge python scripts/run_tests.py
```

On PowerShell:

```powershell
$env:TRAINER_BROWSER='msedge'; python scripts/run_tests.py
```

Current deterministic coverage:

```text
test_modes.py       31/31 closed-loop modes
test_takeover.py    35/35 takeover/input-lock checks
test_hunt_radar.py  42/42 hunt/radar/map/UI checks
test_launcher.py    14/14 launcher/guard/input-lock checks
bench.py            60 fps with five enemies x 120 points
```

The closed-loop modes include body visibility, head-on evasion, peer/equal
hunts, equal-size tail bait, evasive pressure, feast and map exploration. See
[docs/trainer/testing.md](docs/trainer/testing.md) for geometry and the live
checklist.

### Build

After editing a source module:

```bash
python scripts/build.py
python scripts/build.py --check
node --check dist/trainer.js
```

The userscript, bookmarklet and tests all consume the generated bundle, which
is gitignored and not committed to the source tree.

---

## Results

All scores are per-run and server-dependent. "Trainer length" is `slither.sct`;
the game-displayed length/score is the computed score often shown as
`Your length`.

| Run | Browser | Duration | State | Trainer len | Displayed len/score | Rank | Kills |
| --- | --- | ---: | --- | ---: | ---: | ---: | ---: |
| v0.4.0 headed | Chrome | 180.8 s | released alive | 36 | 585 | 51 | 0 |
| v0.4.0 headed | Chrome | 66.6 s | died | — | — | — | 0 |
| v0.3.0 headed | Chrome | 180 s | released alive | 39 | 647 | 70 of 319 | 0 |

The 180 s v0.4.0 run tested the map-persistence, body-caution and fast-peer
bailout changes. The trainer survived a crowded arena, returned to farming and
hunting after danger, and was released while alive. It did not record a live
kill. Equal-speed kiters, boosted peers and multi-snake box-ins remain the hard
cases; see [docs/performance.md](docs/performance.md) for the full log and
screenshots.

---

## Project layout

```text
slither_bot.py          thin production entry point -> src/launcher/
requirements.txt        Python dependency for launcher and tests (Playwright)
.github/                issue templates, PR template, CI and bundle publish workflows
assets/
  screenshots/
    game/               game-start reference screenshots
    trainer/            curated trainer screenshots by version
docs/
  architecture.md       runtime, launcher, planner and takeover model
  client-probe.md       probe boundaries and usage
  performance.md        live runs, death profile and open problems
  trainer/
    guide.md            detailed trainer panel and hunting reference
    modules.md          module map, build and data flow
    testing.md          test harness, scenarios and live checklist
scripts/
  build.py              ordered source concatenation and --check
  run_tests.py          offline Playwright suite runner
src/
  launcher/
    app.py              opens the locked game tab, never starts a run
    browser.py          installed-browser detection shared with tests
    guard.py            URL blocking and overlay/trainer injection
    overlays.js         reject-only cookie cleanup + social widget removal
  probe/
    state_probe.js      read-only client-state probe
  trainer/
    core/               foundation, settings, shared state
    interface/          steering control, panel UI, permanent input lock
    loaders/            userscript and bookmarklet loaders
    runtime/            animation loop and boot
    strategy/           hunting, feeding and rollout planner
    world/              client-state readers and map coverage
tests/
  trainer/
    fixtures/           local mock, guard and simulation pages
    helpers/            shared test paths
    suites/             Playwright suites and FPS benchmark
dist/                   generated bundle (gitignored; python scripts/build.py)
```

`slither_bot.py` is the production launcher; it delegates to `src/launcher/`
and opens the locked game tab without starting a run. The browser panel remains
the only runtime game controller.

---

## Limitations

- The launcher foundation opens the start screen with direct tab input locked
  and no automatic Play. Panel-owned run-start controls are a later panel
  improvement; start a live run before manual injection for now.
- The client is server-authoritative. The trainer only requests local steering
  and boost; it does not edit length, speed, collision results, packets or
  another snake's state.
- The map sees only state the client has already received.
- A perfect equal-speed kiter can avoid a body trap in open space.
- A fast or larger snake can still end a run, especially in a multi-snake box.
- Offline tests prove geometry, input and UI invariants, not a leaderboard rank.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). The useful work is survival and
multi-threat escape, faster-peer prediction, map/farming balance, reproducible
live logs, and focused geometry tests.

## Changelog

See [CHANGELOG.md](CHANGELOG.md).

## License

MIT, see [LICENSE](LICENSE).

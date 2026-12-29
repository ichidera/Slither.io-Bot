# Slither.io Trainer Panel

A browser-injectable trainer for [slither.io](https://slither.io) with a small
desktop launcher. The launcher opens the game in a fresh browser window, blocks
social/consent/tracking widgets, injects `dist/trainer.js`, and locks the game
tab so the panel is the only interaction surface. It never starts a run. On the
start screen the panel offers an explicit **Start run** / **Play again** button;
once a snake is live, the panel can take over and steer it. The trainer reads
the client's own live state and writes only the game's normal local steering and
boost fields.

The trainer panel itself never launches a browser, reconnects, or starts a run
on its own. Its only game-start path is the explicit user press on **Start
run** / **Play again**; it never starts on launch, after death, or on a timer.
The production launcher (`slither_bot.py`) owns browser launch, navigation,
overlay blocking and bundle injection; it never clicks **Play** or starts a
run. The Playwright tests in `tests/trainer/` are offline and never contact
slither.io.

![Trainer at 180 seconds](assets/screenshots/trainer/v040/headed/timeline/180s.png)

> **Project status: experimental.** v0.5.0 keeps the radar, threat-aware
> steering, food-density farming, corpse feasts, peer hunting, tail bait and
> map frontier, with a fixed survival-first policy that always hunts, always
> re-arms after death and boosts automatically when the path is safe. The only
> panel tuning option is a Radar on/off toggle. The current best headed live
> result (v0.4.0) is a **180 s** run that was released while alive at trainer
> length `36`, displayed length/score `585`, rank `51`, with `0` confirmed
> kills. Rank `1` and reliable live kills remain open problems; see
> [Results](#results) and [docs/performance.md](docs/performance.md).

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
  faster-chaser checks decide whether a head is actually dangerous. The fixed
  `2,400`-unit view renders only while the Radar toggle is on; the planner
  always watches the full range.
- **Body-aware safety:** enemy bodies are collected even when their heads are
  outside the threat radius. The locked target's body gets priority in the body
  budget.
- **Hunting and peer traps:** always-on chase, cut, coil, tail bait and gated
  boost bursts. Prey up to the trainer's own length is eligible when it is
  slower or crossing. A fast peer that closes head-on is dropped early instead
  of traded. Boost bursts remain automatic and path-safety gated.
- **Feeding and feasts:** food lanes, local pellet-density weighting, large
  pellets and timed corpse sites. Food pull is cut to `8%` while a hunt is live.
- **Map exploration:** a coarse visited grid, coverage percentage and nearest
  unvisited frontier. A fixed frontier vote keeps the sweep alive when the local
  farm is thin; safety always has the final say.
- **Fixed optimal policy:** the planner uses one tuned survival-first line:
  always hunt, always re-arm after death, and boost when path-safe. There are
  no safety, food-pull, explore, aggression, radar-range or boost-permission
  controls; the only tuning option is the Radar on/off toggle.
- **Panel-owned start:** the panel shows an explicit **Start run** control on
  the start screen and **Play again** after a run ends. A click invokes the
  game's own start callback, optionally copies a persisted nickname, blocks
  duplicate clicks while pending, and never starts on launch, death or a timer.
- **Responsive touch panel:** safe-area margins, a scrollable body, 44 px
  buttons, 40 px header icons, compact landscape radar and host-level
  compensation for slither.io's mobile `initial-scale=0.7` viewport keep the
  panel readable and touch-sized without altering the game layout.
- **Locked launcher:** `python slither_bot.py` opens the installed browser
  headed, blocks social/like and consent/tracking requests, rejects cookie
  prompts without accepting them, removes Like/Follow widgets, injects the
  trainer before page scripts and locks direct tab input to the panel. It never
  clicks **Play** or creates a run.
- **Takeover boundary:** page input stays locked to the panel for the whole
  session, **Release** stops steering and restores the game's handlers, hotkeys
  still work, and death stops control without restarting. **Play again** runs
  only when you press the panel button.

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

The trainer panel is the only usable control surface. Because direct tab input
is intentionally disabled, use the panel's **Start run** button on the start
screen (or inject after starting a run manually and use **Take over**). On mobile
or a narrow window the panel adapts to the viewport; slither.io's mobile
`initial-scale=0.7` page scale is compensated on the panel host so touch
targets stay 40–44 px.

### DevTools (manual injection)

1. Build the generated bundle once: `python scripts/build.py` (creates the
   gitignored `dist/trainer.js`).
2. Open <https://slither.io>. You can inject on the start screen or during a
   live run.
3. Press `F12` and open the **Console**.
4. Open `dist/trainer.js`, copy the whole file, paste it into the console, and
   press `Enter`.
5. The **SLITHER TRAINER** panel appears in the top-right corner (or top-right
   within safe margins on mobile) and locks page input to the panel.
6. On the start screen click **Start run**; after a live run starts click
   **Take over**. Click **Release** or press `Alt+Shift+X` to stop steering;
   page input stays locked to the panel.

The panel exists only in the current page. Reloading removes it.

### Userscript

Install Tampermonkey or a compatible manager, create a userscript, and paste
`src/trainer/loaders/trainer.user.js`. It loads `trainer.js` from the published
`dist` branch on jsDelivr. Change the `@require` URL for a fork or a different
branch. The loader locks direct tab input as soon as it loads, including on the
start screen; use the panel's explicit **Start run** button to start playing.

### Bookmarklet

`src/trainer/loaders/bookmarklet.txt` contains a one-line loader for the
published copy on the `dist` branch. The userscript and bookmarklet work once
the publish workflow has built and pushed that branch, or once you host your
own copy and update the URL. If the site blocks the external script, use the
DevTools method above.

For the full control reference, hunting model and troubleshooting steps, see
[docs/trainer/guide.md](docs/trainer/guide.md).

---

## Controls

Direct page input is locked to the panel for the entire session; page clicks,
taps, drags, wheel and keyboard input are blocked outside the panel. Hotkeys
are handled by the panel's input shield.

| Control | What it does |
| --- | --- |
| **Nickname** | Optional name (up to 24 characters) stored in the panel and copied to the game's nickname field only on an explicit **Start run**. |
| **Start run / Play again** | Explicitly invokes the game's own start callback from a user click. Hidden while a snake is live; never triggers automatically on launch, death or a timer. |
| **Take over** | Starts steering the live snake. If no snake is live, it arms and waits for the next live run. |
| **Release** | Stops steering and restores the game's own input handlers. Page input stays locked to the panel. |
| **Radar** | Shows or hides the local `2,400`-unit radar view. The planner always uses the full range, and steering is unchanged when the radar is hidden. |

The trainer always re-arms after a death; the next run still requires an
explicit **Start run / Play again** click. Hunting, feeding, map exploration,
safety clearance and path-gated boosts are fixed policy, not user settings.
The only persisted tuning option is the Radar toggle.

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
panel. Death stops control and leaves the game on its own screen. The only
restart path is the user's explicit **Play again** press: it invokes the page's
`window.play_btn.elem.onclick` directly, avoiding a synthetic click, and blocks
duplicate starts while pending.

The production launcher lives under `src/launcher/` behind the thin root entry
point `slither_bot.py`. It ensures `dist/trainer.js` is current, launches the
installed browser headed in a fresh ephemeral context, installs request blocking
for social/consent/tracking hosts and `/social-box`, injects `overlays.js` to
click reject-only consent buttons and remove Like/Follow widgets in every frame,
and injects the trainer bundle before page scripts. The trainer boots only in
the top-level frame. The launcher never clicks **Play** or creates a run; the
panel's explicit **Start run / Play again** button is the only start path.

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
| `interface/50-panel.js` | shadow-DOM panel, responsive/touch layout, nickname, controls, radar, map readout |
| `interface/55-start.js` | explicit panel-to-game start bridge, nickname sync, pending guard |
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
The launcher guard suite runs offline against a local fixture and checks
request classification, no auto-Play, cookie rejection, social removal, input
locking and panel usability. The panel suite checks explicit start/Play again,
nickname sync, pending/duplicate protection, armed takeover, no automatic
restart, and mobile layouts including slither.io's scaled viewport (`0.7`),
touch targets, scrolling and touch input. The scaled fixture was also validated
on a connected Android device (Chrome 104, `0.700` page scale) for physical
panel fit, touch sizes, hidden-tab placement, Start activation and drag
geometry.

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
test_hunt_radar.py  41/41 hunt/radar/map/UI checks
test_launcher.py    14/14 launcher/guard/input-lock checks
test_panel.py       73/73 start/responsive/mobile touch checks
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

- Starting a run requires the game's normal `window.play_btn.elem.onclick`
  callback. If the site changes that API the panel's **Start run** button stays
  disabled; the trainer never retries or starts automatically.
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

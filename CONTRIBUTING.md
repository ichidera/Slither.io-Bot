# Contributing

Contributions are welcome. This project is a browser-side trainer for
[slither.io](https://slither.io) with a small desktop launcher, not a game
server or a headless gameplay driver. Keep changes focused on planning,
collision avoidance, feeding, hunting, map use, the panel, the launcher guards
and the test harness.

## Before you start

- Open an issue for large planner or behaviour changes so the scenario and
  success criteria can be discussed first.
- Read [docs/architecture.md](docs/architecture.md),
  [docs/trainer/modules.md](docs/trainer/modules.md) and
  [docs/trainer/testing.md](docs/trainer/testing.md).
- Use only your own runs and do not disrupt other players, the server or the
  game's normal operation.
- The trainer bundle never launches a browser, navigates, reconnects or starts
  a run automatically. Its only allowed game-start path is the explicit user
  press on the panel's **Start run** / **Play again** button in
  `src/trainer/interface/55-start.js`, which invokes the game's own start
  callback; it must never start on launch, death or a timer.
- The production launcher (`slither_bot.py` / `src/launcher/`) may launch a
  fresh browser and open the game page, but must never click **Play**, start or
  restart a run, reconnect, or send game actions. It must preserve the request
  guards, reject-only cookie/social cleanup and permanent page-input lock.

## Repository layout

```text
slither_bot.py          thin production launcher entry point
requirements.txt        Playwright dependency for launcher and tests
.github/                issue templates, PR template, CI and publish workflows
assets/screenshots/     curated game and trainer screenshots by version
docs/                   architecture, probe, performance and trainer guides
scripts/                build.py and run_tests.py entry points
src/launcher/           browser launch, guards, overlays and injection
src/trainer/            maintained modules grouped by concern
  core/                 foundation, settings and shared state
  world/                client-state readers and map coverage
  strategy/             hunting, feeding and rollout planner
  interface/            steering control, panel UI and permanent input lock
  runtime/              animation loop and boot
  loaders/              userscript and bookmarklet loaders
src/probe/              read-only client-state probe
tests/trainer/          offline Playwright fixtures, helpers and suites
dist/                   generated bundle (gitignored; python scripts/build.py)
```

## Development setup

```bash
python -m pip install -r requirements.txt
python scripts/build.py
```

The shared browser helper in `src/launcher/browser.py` prefers the installed
default browser (Chrome or Edge via Playwright channels). Bundled Chromium can
be installed only if neither channel is available:

```bash
python -m playwright install chromium
```

## Change workflow

1. **Edit a source module under `src/trainer/`.** The maintained source is
   grouped by concern; do not edit the generated `dist/trainer.js` directly,
   and do not commit it (it is gitignored).
2. **Rebuild the bundle.**

   ```bash
   python scripts/build.py
   python scripts/build.py --check
   node --check dist/trainer.js
   ```

3. **Add or update a focused test.** Movement, collision, peer rules, input
   shielding/locking, launcher guards, map state and UI changes need a scenario
   in `tests/trainer/fixtures/sim_modes.html`, `guard.html`, or an assertion in
   an existing suite.
4. **Run the full suites.**

   ```bash
   python scripts/run_tests.py
   TRAINER_BROWSER=msedge python scripts/run_tests.py
   ```

   Expected counts are `31/31` modes, `35/35` takeover checks, `41/41`
   hunt/radar/map/UI checks, `14/14` launcher guard checks and `73/73` panel
   start/responsive/mobile checks per browser. The benchmark is informational.
5. **Run a live check** when the change affects behaviour rather than only UI or
   tests. See [Live validation](#live-validation).

## Testing rules

- Offline tests must not connect to slither.io. They load local mock, guard and
  simulation pages, the generated bundle, and the local guard functions.
- The production launcher and the test harness may launch a browser; the trainer
  bundle itself must not. Launcher guard tests must exercise `install_guard()`
  against a local fixture, never the live site.
- A scenario must fail for the old behaviour and pass for the fix. Avoid adding
  a pass/fail scenario whose geometry is effectively unwinnable.
- Keep deterministic scenarios deterministic. Do not rely on random spawns or a
  particular server population for an offline assertion.
- If a short scenario needs extra time for a legitimate cut-and-circle, give it
  an explicit minimum window rather than weakening the collision assertion.
- Do not add a retry to hide a flaky scenario; fix the geometry or the timing.

### Useful commands

```bash
# One mode, headed, longer window
python tests/trainer/suites/test_modes.py --modes hunt_peer --headed --seconds 10

# One group only
python tests/trainer/suites/test_modes.py --modes body_far_head,body_many,feast

# Takeover and permanent input locking
python tests/trainer/suites/test_takeover.py

# Hunt, radar, map and panel UI
python tests/trainer/suites/test_hunt_radar.py

# Launcher guards, cookie/social cleanup and input lock (offline fixture)
python tests/trainer/suites/test_launcher.py

# Panel start/Play again, nickname, pending state and mobile/touch layout
python tests/trainer/suites/test_panel.py

# FPS benchmark
python tests/trainer/suites/bench.py
```

## Live validation

Live runs are evidence, not a unit test. A useful report includes:

- browser name and version, headed or headless, and commit/version;
- server population bucket and spawn conditions;
- duration and whether the run ended by death, release or cancellation;
- trainer length, displayed length/score, rank and confirmed kills;
- the death geometry (wall, single head, body, multi-snake box, boosted peer);
- relevant mode/clearance/threat samples around a death;
- a curated screenshot when available.

### Manual protocol

1. For takeover evidence, open <https://slither.io> yourself. Build with
   `python scripts/build.py`, then inject `dist/trainer.js` through DevTools
   (on the start screen or during a live run) or use the launcher
   (`python slither_bot.py`) for its no-auto-run, locked-tab smoke check.
2. On the start screen optionally enter nickname `test` in the panel and click
   **Start run**; confirm the launcher/panel does not start until that explicit
   press. Once live, click **Take over** and confirm the panel says
   `Takeover active`.
3. Let the run continue until a real death or the chosen time limit. Death must
   leave the death screen untouched; do not click the panel's **Play again**
   unless testing that explicit action.
4. Release or let death stop control, then record the values above. Direct tab
   input stays locked to the panel.
5. Save only curated screenshots. Keep probe logs, traces and temporary death
   captures out of git; they are covered by `.gitignore`.

The production launcher opens the page and guards it, but must never click
**Play**, start a run or reconnect. The trainer's only start path is the
explicit panel press, never an automatic restart. Offline tests use local
fixtures. Any throwaway automation that starts a run for validation must remain
outside the production paths and must not be required by the trainer or
launcher.

## Planner and safety guidelines

- Safety outranks food, map and hunt terms. A hunt may be aggressive, but it
  must not ignore an imminent wall, a second head, or a closing body.
- Do not target a snake larger than the player. Peer-sized prey is allowed only
  under the documented slower/crossing rules.
- Preserve escape clearance when adding attraction. If a new score term can
  pull the nose into a negative-clearance pocket, add a test for the conflict.
- Keep the planner deterministic given the same snapshot and settings; avoid
  hidden state that makes tests depend on wall-clock randomness.
- Keep tunables in `src/trainer/core/00-foundation.js` and name them for their
  unit and role. The panel exposes only the Radar on/off toggle; planner policy
  is fixed in `TUNE` (always hunt, always auto-arm, path-gated boosts) rather
  than user sliders.
- Comments should explain *why* a threshold exists, especially when it protects
  a previous live failure.

## Code style

- The source fragments share one IIFE. Do not use `import`/`export`, top-level
  `await`, or module-level syntax that would break concatenation.
- Match the existing ES5-compatible style (`var`, function declarations) in the
  trainer source.
- The panel is rendered in a shadow root. Keep DOM queries scoped to it.
- Do not add network calls, packet writes, memory writes or edits to another
  player's state. The only legitimate writes are the game's local steering and
  boost fields while takeover is active.
- Restore every game handler or global changed during takeover. The permanent
  capture/CSS page-input lock stays active for the session and must continue to
  allow only panel events and panel hotkeys.
- Never add automatic `play_btn`, `resetGame`, `connect` or reconnect calls to
  the trainer or launcher. The only allowed game-start bridge is the explicit
  panel **Start run** / **Play again** action in
  `src/trainer/interface/55-start.js`, triggered by a user press and calling the
  page's own start callback directly. The launcher may only open the page,
  install guards and inject the trainer bundle.
- Keep launcher overlay cleanup reject-only: never click Accept, Agree or a
  social Like/Follow control.

## Documentation

Tracked documentation lives under `docs/` unless it is a top-level project file
such as `README.md` or `CHANGELOG.md`. Update the relevant document when a
threshold, scenario, test count or live result changes. Avoid machine-specific
absolute paths in tracked files. Use relative repository paths.

## Pull request checklist

- [ ] Source modules changed; bundle rebuilt with `scripts/build.py` and
      `--check` passes.
- [ ] `node --check dist/trainer.js` passes.
- [ ] Generated `dist/trainer.js` remains untracked and gitignored.
- [ ] Full Chrome suite passes (`31/31`, `35/35`, `41/41`, `14/14`, `73/73`).
- [ ] Full Edge suite passes (`31/31`, `35/35`, `41/41`, `14/14`, `73/73`).
- [ ] New behaviour has a focused failing-before/passing-after test.
- [ ] The launcher never clicks **Play**, starts/reconnects a run, or sends
      socket actions; the trainer starts only from the explicit panel press and
      adds no launch or navigation action.
- [ ] Cookie rejection remains reject-only; social/like widgets stay removed.
- [ ] Takeover, release, death, permanent page-input lock and panel usability
      still work.
- [ ] Docs and changelog updated; no stale file references or absolute paths.
- [ ] Live evidence included when behaviour changed, with limitations stated.
- [ ] Screenshots curated; probe logs/traces not committed.

## Reporting bugs

Include the version, browser, exact reproduction steps, expected vs actual
behaviour, and whether the issue is reproducible offline. For a live death,
include duration, trainer length, displayed score, rank, kills and the final
threat/clearance/mode samples. Remove personal data and unrelated local paths.

## License

By contributing, you agree that your contribution is licensed under the
repository's MIT license.

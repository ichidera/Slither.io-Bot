# Slither.io Trainer Panel

A browser-injectable control panel for starting and driving slither.io runs,
with a small desktop launcher. The panel attaches to a game page and takes over
a live snake; it can also start a run only when you explicitly press its
**Start run** / **Play again** button.

The panel bundle itself does **not** launch a browser, navigate, or reconnect.
It never starts automatically on launch, after death, or on a timer. The
production launcher (`slither_bot.py`) opens the page in the installed browser,
blocks overlay/social requests, rejects cookie prompts, injects the panel and
locks the tab to the panel; the launcher itself never clicks **Play** or creates
a run. On the start screen the panel waits with **Start run** available. If the
snake dies, it stops steering and leaves the death screen up until you explicitly
press **Play again**.

```text
python slither_bot.py
  -> opens slither.io in a fresh locked tab (no run started)
  -> blocks cookie/like/social widgets, rejects cookie prompts
  -> injects trainer.js before page scripts
  -> panel is the only interaction surface

panel start / takeover:
start screen        ->  you press "Start run" -> game's own Play callback runs
live snake          ->  "Take over" drives that snake
release / death     ->  steering stops; tab stays locked; death leaves Play again untouched
death screen        ->  you press "Play again" only if you want another run
```

The distributed trainer is a self-contained generated bundle. The source is
grouped by concern under `src/trainer/`; run `python scripts/build.py` to
generate the gitignored `dist/trainer.js` after editing. A published copy is
produced on the `dist` branch by the repository's publish workflow. The
production launcher lives in `src/launcher/` behind `slither_bot.py`; Python
and Playwright are used by that launcher and by the offline test harness, not
as a headless gameplay driver.

### What is new in v0.5.0

- **Fixed-policy panel:** the only tuning option is a **Radar** on/off
  checkbox. The sliders and checkboxes for Safety, Food pull, Explore, Aggro,
  Radar range, Re-arm after death, Hunt snakes and Allow gated boost were
  removed.
- **Always-on behavior:** the trainer always hunts, always re-arms after a
  death (the next run still requires an explicit **Start run / Play again**
  click), always farms and explores with fixed weights, and boosts
  automatically only when the planned line is clear. Default behavior is
  numerically unchanged from v0.4.0.
- **Radar toggle:** hiding the radar hides its canvas and label and skips radar
  drawing; the planner still watches the full fixed `2,400`-unit range. The
  toggle state is persisted.
- **Persisted settings:** only the radar toggle, nickname and panel position are
  stored.
- **Locked launcher:** `python slither_bot.py` ensures the trainer bundle is
  current, launches the installed Chrome/Edge channel (or bundled Chromium) in
  a fresh headed ephemeral context, and opens <https://slither.io> without
  clicking **Play** or starting a run.
- **Cookie and social guards:** known social/like and consent/tracking hosts
  plus slither.io/slither.com `/social-box` are blocked at request time.
  `src/launcher/overlays.js` clicks only reject/decline/necessary-cookie
  buttons or closes a consent dialog (never Accept), hides consent dialogs, and
  removes Facebook Like, Twitter Follow and social-box elements in every frame.
- **Permanent page-input lock:** the panel is the only interaction surface for
  the whole session. CSS disables pointer events outside the panel host, and a
  capture-phase shield blocks page mouse, pointer, touch, click, wheel, drag,
  keyboard/IME and focus input. Panel events remain usable; hotkeys are handled
  by the same shield before page scripts see them. **Release** restores saved
  game handlers but does not unlock direct tab input.
- **Top-frame boot guard:** the trainer ignores iframes and ad/social frames;
  the launcher guard still cleans overlays in all frames.
- **Panel-owned start:** the panel shows an explicit **Start run** / **Play
  again** button on the start and death screens. It invokes the game's
  `window.play_btn.elem.onclick` directly from the user press, copies an
  optional persisted nickname only when non-empty, and blocks duplicate clicks
  while pending. It never starts automatically.
- **Responsive touch panel:** safe-area margins, dynamic viewport height,
  scrollable body, 44 px buttons, 40 px header icons, compact landscape radar,
  and host-level compensation when slither.io sets mobile
  `initial-scale=0.7`.
- **Offline launcher coverage:** `tests/trainer/suites/test_launcher.py` checks
  URL blocking, no auto-Play, reject-only cookie handling, dynamic social
  removal, input locking and panel interaction against a local fixture.
- **Offline panel coverage:** `tests/trainer/suites/test_panel.py` checks the
  explicit start/Play again flow, nickname sync, pending/duplicate protection,
  armed takeover, no automatic restart, touch layouts at portrait/landscape/
  small sizes and at page scale `0.7`, touch taps, scrollable controls and
  header drag with no page event leakage.

### What is new in v0.4.0

- **Peer hunting:** deliberate hunts now allow prey up to `100%` of the
  trainer's length when it is slower or crossing. A snake longer than the
  player is still rejected, and head-on peers still trigger the close bailout.
- **Equal-size tail bait:** a same-size chaser behind the player can be killed
  by the trailing body. The old `0.9` length gate was the only reason this
  common live shape was ignored.
- **Map exploration:** a coarse visited grid and a low-coverage frontier now
  give the planner a calm-area sweep target. Coverage and frontier distance are
  shown above the radar. The v0.4.0 **Explore** slider controlled the vote; in
  v0.5.0 the vote is fixed in `TUNE.EXPLORE`.
- **Better feeding:** food lanes are wider, tight pellet streams are weighted by
  local density instead of distance alone, and the default food pull is `1.15`.
  Food attraction is cut to `8%` while a hunt is live so a farm cannot pull the
  snake off a committed kill.
- **Fast-peer bailout:** a target at least `55%` of the player's length that is
  closing at `92%` of the player's speed is dropped at a `240`-unit contact
  margin. A slower peer still gets the normal close cut, so the trainer does
  not turn every winnable hunt into a stalemate.
- **Body-pressure caution:** after a no-target frame with less than `30` units
  of clearance, feast/farm attraction is suppressed for `900 ms`. The guard is
  disabled while an active hunt is committing, where a close cut is expected.
- **Stable map persistence:** the visited grid compares against the actual
  arena geometry with a `650`-unit tolerance instead of a rounded bucket key.
  Live `flux_grd` drift no longer resets coverage to one cell.
- **Source modules:** the trainer source is grouped by concern under
  `src/trainer/` (core, world, strategy, interface, runtime). The generated
  `dist/trainer.js` remains the single bundle consumed by the userscript,
  bookmarklet and tests.

### What was new in v0.3.0

- Hunting starts at length `6`, default aggression is `1.2`, and the radar,
  threat range and default radar view are all `2,400` units.
- Lead-intercept chase, a committed flank, a close cut, and a gated hunt boost
  make the trainer press smaller targets instead of following them forever.
- A target that runs directly away at the trainer's speed or faster is skipped.
  A locked target that boosts away or turns into an uncatchable runner is
  dropped instead of being chased across the map.
- At head-contact range the trainer bails out for `1.6 s` against a peer,
  larger snake or booster, so it cannot turn straight back into the body it
  just escaped. A genuinely tiny snake is still fair game.
- Fixed the v0.2.1 body-ramming failure: a long snake's body is collected even
  when its head is outside the `2,400`-unit threat range, and the target's body
  is prioritized in the shared body-point budget.
- Added evasive-prey simulations. They are survival/pressure scenarios: a
  perfect equal-speed kiter can avoid a body trap in open space, so those modes
  do not require a kill.
- Added tail-bait handling and regression modes. A smaller, fast or boosting
  snake chasing from behind is now allowed to run into the trailing body; the
  trainer holds its line instead of cutting its own body out of the way.

### Earlier features

Some earlier panel controls listed below were removed in v0.5.0.

- Threat range expanded from `1,200` to `2,400` units, with time-to-collision,
  closest-approach, crowd, wall and faster-chaser detection.
- Hunt smaller, isolated snakes with lead-intercept, chase, coil, cut-across and
  body-trap behaviour. It still flees real danger.
- Corpse/feast detection: a kill or a dense big-pellet cluster becomes a
  temporary high-value food site.
- Radar range slider (`800`–`2,400`), hunt toggle, aggression slider and a
  clearer target/feast overlay.
- Panic turns for urgent head-on threats and a gated cut-off boost that is only
  used when the path is already clear.

---

## Quick start (launcher, recommended)

1. Install the dependency once:
   `python -m pip install -r requirements.txt`.
2. Run `python slither_bot.py`.

The launcher opens <https://slither.io> in a fresh, headed browser context. It
blocks social/consent/tracking requests, rejects cookie prompts, removes
Like/Follow/social widgets, injects `dist/trainer.js` before page scripts and
locks direct tab input to the panel. It never clicks **Play** or creates a run.
Close the browser window to exit.

Because page input is locked to the panel, use the panel's explicit **Start
run** button on the start screen. Optionally type a nickname first; it is copied
to the game only when you press **Start run**. Once live, press **Take over**.

---

## Quick start (DevTools, manual injection)

1. Build the generated bundle: `python scripts/build.py` (creates the
   gitignored `dist/trainer.js`).
2. Open <https://slither.io> in your browser. You can inject on the start screen
   or during a live run.
3. Press `F12` (or `Ctrl+Shift+I`) to open DevTools, then open the **Console**.
4. Open `dist/trainer.js`, copy the whole file, paste it into the console, and
   press `Enter`.
5. The **SLITHER TRAINER** panel appears in the top-right corner (or top-right
   within safe margins on mobile) and locks page input to the panel.
6. On the start screen click **Start run**. After a live snake appears click
   **Take over**; the bot then drives that snake.
7. Click **Release** (or press `Alt+Shift+X`) to stop steering. Page input
   remains locked to the panel.

The panel is injected into the current page only. Reloading the page removes it;
paste it again if needed.

> Chrome may ask you to type `allow pasting` the first time you paste code into
> the DevTools console. That is normal.

---

## Userscript (auto-inject on every visit)

1. Install [Tampermonkey](https://www.tampermonkey.net/) or a compatible
   userscript manager.
2. Create a new userscript and paste the contents of
   [`trainer.user.js`](../../src/trainer/loaders/trainer.user.js).
3. Save it, then reload <https://slither.io>.

`trainer.user.js` loads the published `dist/trainer.js` bundle through its
`@require` URL. If you use a fork or a different branch, change that URL to
your copy. The userscript also shows a small warning if the `@require` file
could not be loaded. Because the trainer locks direct tab input as soon as it
loads, an auto-injecting userscript also locks the start screen; use the panel's
explicit **Start run** button to start a run.

---

## Bookmarklet

[`bookmarklet.txt`](../../src/trainer/loaders/bookmarklet.txt) contains a
one-line bookmarklet that loads the published `dist/trainer.js` from jsDelivr.
Create a bookmark and paste that line as its URL. It requires the file to be
published at the URL in the bookmarklet. If the site's Content Security Policy
blocks external scripts, use the DevTools method instead.

> **Published URL required.** The userscript and bookmarklet default to the
> `dist` branch of `ichidera/Slither.io-Bot`, populated by the publish workflow
> after changes land on `main`. Until that branch exists, or for a fork, point
> the loader at your own published copy, or use the DevTools method above.

---

## Controls

Direct page input is locked to the panel for the entire session. Clicks, taps,
drags, wheel, keyboard input and page focus outside the panel are blocked by a
capture-phase shield plus a CSS `pointer-events: none` lock; the shadow-root
panel remains usable. The hotkeys below are handled inside that shield before
page scripts receive them.

| Control | What it does |
| --- | --- |
| **Nickname** | Optional name (up to 24 characters) persisted in trainer settings and copied to the game's `#nick` field only on an explicit **Start run** when non-empty. |
| **Start run / Play again** | Explicitly invokes the game's own start callback. Hidden while a snake is live; disabled while pending or if the page start control is unavailable. Never triggers on launch, death or a timer. |
| **Take over** | Starts steering the live snake. If no snake is live, it arms and waits for a live run. |
| **Release** | Stops steering and restores the game's own mouse/touch handlers. Page input stays locked to the panel. |
| **Radar** | Shows or hides the local `2,400`-unit radar view. Hiding it hides the radar canvas and label and skips radar drawing; the planner still watches the full fixed range. The setting is persisted. |
| **Radar view** | Local view: pink = enemy heads, orange = enemy body points, red/pink target = locked prey, green = food, amber = corpse/feast food, teal = your body and planned path. |
| **Map line** | Coverage percentage, visited grid cells and distance to the current exploration frontier. |
| **Header drag** | Move the panel. The position is saved for the next injection. |
| **Minimize / hide** | Collapse the panel to its header, or hide it to the round **T** button (`Alt+B` restores it). |

### Hotkeys

| Keys | Action |
| --- | --- |
| `Alt+B` | Show or hide the panel |
| `Alt+T` | Take over / release |
| `Alt+Shift+X` | Emergency release (always returns control) |

The hotkeys work while the panel is hidden and are intercepted before page
script input; all other keyboard input outside panel controls is blocked.

The trainer always re-arms after death; the next run still requires an explicit
**Start run / Play again** click. Hunting, feeding, map exploration, safety
clearance and path-gated boosts are fixed policy rather than panel controls. To
change the fixed policy for development, edit the `TUNE` constants in
`src/trainer/core/00-foundation.js`.

### Mobile and narrow screens

On phones and narrow or short windows the panel uses safe-area margins, a
scrollable body, 44 px action buttons, 40 px header icons, 40 px checkbox rows
and 18 px checkboxes. Landscape screens with limited height compact the radar to
140 px and hide the keyboard hint so the start/action controls stay near the
top. Slither.io's mobile page uses `initial-scale=0.7`; the panel host
compensates for that zoom with a CSS zoom factor so its physical touch sizes and
readable text stay intact without changing the game's layout. Touch input on
the panel stays isolated from page listeners and touch outside the panel remains
blocked. Layout and touch sizing are covered in emulation at `390x844`,
`844x390`, `320x568` and page scale `0.7`, and on a connected Android device.

---

## How takeover works

The slither.io client reads steering from two globals:

```js
window.xm, window.ym   // mouse offset from the centre of the viewport
window.slither.wmd     // boost (the current client stores it on the snake)
```

`window.onmousemove` normally writes `xm = clientX - innerWidth / 2` and
`ym = clientY - innerHeight / 2`; the client then uses
`Math.atan2(ym, xm)` as the target angle. While takeover is active the panel:

1. Saves and temporarily replaces the game's `onmousemove`, `onmousedown`,
   `ontouchstart`, `ontouchmove` and `ontouchend` handlers.
2. The permanent shield already blocks mouse, pointer, touch, click, wheel,
   drag, context-menu, keyboard/IME and focus input outside the panel for the
   entire session, using capture listeners plus CSS `pointer-events: none` on
   page content. Panel events are allowed; hotkeys are acted on inside the
   shield.
3. Writes `xm` / `ym` every animation frame and sets
   `window.slither.wmd` (plus `window.wmd` for older builds) only when a
   gated escape or cut-off boost is wanted.
4. Leaves all events that target the panel alone, so the panel stays usable;
   panel events do not propagate to page listeners.
5. On release, restores the saved handlers, clears boost, and leaves the snake
   heading in its current direction. Direct page input stays locked to the
   panel, so the next real pointer move cannot steer the game tab; takeover
   and hotkeys remain panel-controlled.

The only game-start path is the explicit user press on **Start run** / **Play
again** in `interface/55-start.js`. It checks `window.play_btn`, syncs the
optional panel nickname, and invokes `window.play_btn.elem.onclick` directly so
the permanent input shield is not bypassed with a synthetic page click. While a
start is pending the button is disabled to prevent duplicate clicks; it clears
when a live snake appears or after the settle timeout. The trainer never calls
`resetGame`, `connect`, or any socket method. The production launcher only opens
the page and injects the guards/bundle; it never clicks **Play**, starts a run,
or reconnects. Death detection only reads `window.playing`, `window.slither.id`
and the game state. A death ends control and leaves the death screen up; it
does not restart.

### Launcher guards

`src/launcher/guard.py` intercepts context requests and aborts known
social/like/consent/tracking hosts plus slither.io's `/social-box` path.
`src/launcher/overlays.js` runs in every frame before page scripts: it injects
hiding CSS for consent and social widgets, clicks only reject/decline/necessary
cookie buttons, hides dialog-role consent containers, and removes Facebook
Like, Twitter Follow and social-box nodes. The trainer bundle is injected next
but boots only in the top-level window.

### Session behaviour

| Situation | Panel behaviour |
| --- | --- |
| Start screen, no snake | `Waiting for a run`; direct tab input is locked; explicit **Start run** is available and nothing starts automatically |
| Start run clicked | Invokes the game's start callback once, disables the button while pending, and lets the game's loader connect |
| Live snake, trainer idle | Shows stats; radar updates; Start run is hidden; no steering |
| Take over clicked while live | Control starts immediately |
| Take over clicked while not live | Arms; control starts when a live snake appears |
| Snake dies while controlling | Control stops and the death screen stays up. The trainer stays armed and waits for an explicitly started next run. It never restarts on its own. |
| Play again clicked | Explicitly invokes the game's start callback for a new run; duplicate clicks while pending are ignored |
| Release clicked / hotkey | Control stops, saved handlers restore, trainer disarms; page input stays locked to the panel |

---

## Hunting, feasts and threat model

The trainer does not flee from every snake. It measures each nearby head with a
time-to-collision model: relative velocity, closest approach, crowd pressure,
wall distance, boost state and size. A snake that is moving away or passing wide
is ignored; a faster snake sitting behind you is treated as a persistent chase
threat even before it starts closing.

Body points are collected independently of the head distance. A head 2,600
units away does not hide a body crossing 300 units in front of you. Within the
body budget, the locked target's body is always planned against first; other
bodies follow nearest-first. This matters in a crowd, where a long tail or a
different snake could otherwise consume every available body point.

Hunting is always enabled. A target must pass all of these gates:

- It is no longer than you: peer prey up to `100%` of your length is eligible,
  but only when it is slower or crossing. The trainer never deliberately hunts a
  snake longer than itself.
- It is isolated: at most one other head within `520` units of the target by
  default.
- It is within the hunt range (`900` units before the aggression scaling) and
  not sitting against the arena wall.
- It is not a fast booster far away, and it is not a snake running directly
  away at the trainer's speed or faster.

A locked target is kept for up to `4.2 s` so the trainer does not flicker
between two candidates. While locked, food attraction is cut to `8%`. A
locked target that boosts away or becomes an uncatchable runner is dropped
rather than followed. A slower target is pressed all the way in; an equal or
faster target is dropped at half the normal danger clearance. If another snake
becomes an urgent threat, the hunt is abandoned first.

| Maneuver | When it is used | What it does |
| --- | --- | --- |
| **hunt** | Target is far or crossing | Lead-intercept toward its future position. |
| **chase** | Target is running away and is catchable | Overtakes alongside the target's body instead of rear-ending its tail, then closes the gap. |
| **coil** | A close, equal-or-faster target is not fleeing | Spirals at a stand-off distance to make it turn into your body. |
| **cut** | Target is head-on, you are ahead of it, or it is slow and close | Cuts across its nose; a smaller snake that hits your trailing body dies. |
| **bait** | A fast or boosting snake of equal-or-smaller length is chasing from behind | Holds the current line so the trailing body stays in the chaser's path; no boost. |
| **bailout** | Head-contact range against a peer, larger snake or booster | Abandons the hunt for `1.6 s` and lets the body planner handle the threat. |

A target is not worth a head-on coin flip. The close bailout uses the player
radius plus the target radius plus a contact margin, and does not reacquire
that target for `1.6 s`:

- **Peer:** target length at least `max(16, 75% of self length)`. The normal
  closing margin is `70` units.
- **Fast peer:** target length at least `max(5, 55% of self length)` and speed
  at least `92%` of the player's base speed. A target closing toward the player
  gets a `240`-unit margin, so the cut is abandoned while an escape line still
  exists.
- **Booster:** a boosting target closing toward the player gets a `150`-unit
  margin.

A tail-bait chaser already behind the player is exempt because the trailing
body is the trap. A genuinely tiny, slower snake also keeps the close cut,
because its short body cannot cover the same distance. If the best rollout is
still below half the normal `18`-unit danger clearance, the trainer drops the
hunt and treats the situation as a survival problem. When an urgent head-on
threat is inside `340` units, the rollout uses a short `40 ms` panic reaction
instead of the normal `240 ms` control lag so it can still turn away.

A confirmed kill, or any visible death within `900` units, creates a feast site
for `12 s`. Large pellets around that site are weighted much more heavily than
ordinary food. A dense cluster of big pellets can also be recognised as a
corpse without seeing the kill. A corpse expires normally; it is not re-created
just because the local field is still dense.

---

## Planner

The trainer uses a compact live-state planner. It reads the game's own state
(`window.slither`, `window.slithers`, `window.foods`, `window.flux_grd`,
`window.grd`) and scores candidate headings:

- 24 coarse headings over the full circle, 14 fine headings around the previous
  choice, and 8 ultra-fine refinements around the winner.
- A 1.4 s rollout with the client's turn-rate scaling (`scang`), a 240 ms
  control lag, and a 40 ms panic lag for urgent head-on threats.
- Clearance to enemy heads, predicted head ghosts, local enemy body points and
  the local part of the player's own body.
- Time-to-collision, closest-approach and persistent faster-chaser checks for
  every visible head inside `2,400` units.
- Arena-wall clearance, crowd pressure, and a committed escape heading.
- Soft food attraction, weighted by pellet size, with corpse pellets and tight
  pellet clusters boosted.
- A map-frontier vote for unexplored ground when the local farm is thin, no
  hunt/feast is active and the trainer is not escaping. The frontier is only a
  score; the rollout can refuse it.
- Hunt scoring for lead-intercept, chase, coil, cut-across and body-trap paths.
  Target avoidance is softened above `26` units so a cut can close, but below
  the `18`-unit danger margin it becomes a hard safety penalty again.
- A small continuity bonus to avoid oscillating between two equally safe paths.
- Gated boost bursts only for a close escape or a clear cut-off; never for
  ordinary food.

The planner is deliberately conservative about body clearance. It is intended
for experimenting with a live session, not for unattended leaderboard farming.
The policy is fixed: safety clearance `18`, food pull `1.15`, map-frontier vote
`0.6`, aggression `1.2`, always hunting, always re-arming after death and
path-gated boosts. The only panel tuning option is the Radar display toggle.
Adjust `TUNE` in `src/trainer/core/00-foundation.js` only when developing a
policy change.

### Live validation

The test harness injects the trainer after the snake is live and clicks
**Take over**. Neither the trainer nor the production launcher starts, restarts
or clicks **Play**; the launcher only opens the page and injects the guarded
panel.

| Result | Observation |
| --- | --- |
| Best v0.4.0 run | `180.8 s`, trainer length `36`, game-displayed length/score `585`, rank `51`, `0` confirmed kills; harness released it while still alive. |
| Earlier v0.4.0 run | Ended at `66.6 s`; the trainer stopped and stayed armed. The final panel values were not captured cleanly because the death screen cleared the live fields. |
| Best v0.3.0 run | `180 s`, game-displayed length/score `666`, trainer score `647`, trainer length `39`, rank `70` of `319`; released while still alive. |
| Death screen | A separate v0.3.0 run ended at game final length `318`; the trainer stopped, stayed armed and did not click **Play Again**. |
| Kills | No live kill has been confirmed. Fleeing equal-speed targets, perfect kiters and boosting near-peers are still the weak case. |
| Map | `1.9%` coverage (`13` of `673` cells) in the best v0.4.0 run. The frontier is a calm-area vote; repeated crowd pressure kept the run farming locally. |

| Screenshot | What it shows |
| --- | --- |
| [`assets/screenshots/trainer/v040/headed/timeline/180s.png`](../../assets/screenshots/trainer/v040/headed/timeline/180s.png) | Best v0.4.0 run at `180 s`: trainer length `36`, displayed length/score `585`, rank `51`. |
| [`assets/screenshots/trainer/v040/headed/states/release.png`](../../assets/screenshots/trainer/v040/headed/states/release.png) | The same run after **Release**: control returns without restarting. |
| [`assets/screenshots/trainer/v030/prearm3/start.png`](../../assets/screenshots/trainer/v030/prearm3/start.png) | v0.3.0 takeover on a fresh run at length `2` with nearby threats and the `2,400` radar. |
| [`assets/screenshots/trainer/v030/prearm3/end.png`](../../assets/screenshots/trainer/v030/prearm3/end.png) | The `180 s` v0.3.0 run at trainer length `39`, displayed length `666`, rank `70`. |
| [`assets/screenshots/trainer/v030/prearm3/death.png`](../../assets/screenshots/trainer/v030/prearm3/death.png) | Game final length `318`; trainer armed and waiting, **Play Again** untouched. |

The best v0.4.0 live run used headed Chrome. Edge automation was blocked by the
site's local-script fetch (`net::ERR_BLOCKED_BY_CLIENT`), while the offline Edge
suite runs normally. Rank `1` was not reached, and the displayed length target
was exceeded in v0.3.0 but not in every run.

---

## Tests

The offline Playwright suite is in [`tests/trainer/`](../../tests/trainer/README.md).
It uses the installed default browser (Chrome or Edge) and local fixture pages;
it never contacts slither.io. The trainer bundle itself does not launch a
browser; the production launcher and the offline test harness do.

```bash
python -m pip install -r requirements.txt
python scripts/build.py
python scripts/run_tests.py

# Force the suite through Edge
TRAINER_BROWSER=msedge python scripts/run_tests.py
```

Use `--headed` to watch a run, or run one suite directly:

```bash
python tests/trainer/suites/test_modes.py
python tests/trainer/suites/test_takeover.py
python tests/trainer/suites/test_hunt_radar.py
python tests/trainer/suites/test_launcher.py
python tests/trainer/suites/bench.py --enemies 24 --segments 140
```

The launcher suite checks URL blocking, reject-only cookie cleanup, social
widget removal, no automatic Play click, permanent tab-input lock and working
panel controls. Takeover expects 35 checks, the hunt/radar/UI suite 41, the
launcher suite 14 and the panel/responsive suite 73.

The `31`-scenario closed-loop suite includes `body_far_head`,
`body_far_moving`, `body_target_last` and `body_many` for the body fix,
`hunt_evasive` and `hunt_evasive_peer` for close pursuit against a target that
flees and repels from the body, `hunt_peer`/`hunt_equal` for peer kills,
`tail_boost`/`tail_chase`/`tail_equal` for a chaser behind the player, and
`map_probe` for frontier coverage. The evasive modes are survival/pressure
scenarios, not kill assertions; the tail and peer modes assert a kill. See
[testing.md](testing.md) for geometry and validation, and
[modules.md](modules.md) for the source layout.

### Build

`dist/trainer.js` is generated from the source modules under `src/trainer/`
and is gitignored. After editing a module:

```bash
python scripts/build.py
python scripts/build.py --check
```

The userscript, bookmarklet and tests all consume the bundle, so there is no
second runtime with different behaviour.

---

## Files

| File | Purpose |
| --- | --- |
| `slither_bot.py` | Thin production launcher entry point; opens the locked game tab and never starts a run. |
| `requirements.txt` | Playwright dependency for the launcher and offline suites. |
| `src/launcher/app.py` | Builds/checks the bundle, launches a fresh browser context and keeps the tab open until close. |
| `src/launcher/browser.py` | Installed Chrome/Edge channel detection shared by launcher and tests. |
| `src/launcher/guard.py` | Request blocking and pre-document overlay/trainer injection. |
| `src/launcher/overlays.js` | Reject-only cookie cleanup, dialog hiding and social widget removal in all frames. |
| `src/trainer/interface/50-panel.js` | Shadow-DOM panel, responsive/touch layout, nickname, start/action controls, radar and map readout. |
| `src/trainer/interface/55-start.js` | Explicit panel-to-game start bridge, nickname sync and pending/duplicate-click guard. |
| `dist/trainer.js` | Self-contained generated bundle (gitignored). Build it with `scripts/build.py`, then paste it into the DevTools console or serve it as a script. |
| `src/trainer/` | Maintainable source modules grouped by concern; rebuild the bundle after edits. |
| `scripts/build.py` | Concatenates the modules into `dist/trainer.js`; `--check` detects a stale bundle. |
| `scripts/run_tests.py` | Builds the bundle and runs the offline Playwright suites. |
| `src/trainer/loaders/trainer.user.js` | Tampermonkey/Greasemonkey loader. Loads `trainer.js` with `@require`. |
| `src/trainer/loaders/bookmarklet.txt` | One-line bookmarklet for a published copy of `trainer.js`. |
| `tests/trainer/` | Offline Playwright fixtures, guard/launcher checks, takeover/UI checks and the FPS benchmark. |
| `src/probe/state_probe.js` | Read-only client-state probe; see [client-probe.md](../client-probe.md). |
| `docs/trainer/guide.md` | This file. |

---

## Troubleshooting

**The launcher does not start or says a browser could not be launched.**
Install the dependency with `python -m pip install -r requirements.txt`. The
launcher uses installed Chrome/Edge channels; if neither is available, run
`python -m playwright install chromium` or set `SLITHER_BROWSER=chrome|msedge`.
It opens the page and never clicks **Play**.

**The panel does not appear.**
Check the browser/DevTools console for errors. With the launcher, check that
`dist/trainer.js` builds (`python scripts/build.py`) and that you are on
<https://slither.io>. With manual injection, paste the whole bundle including
the final `})();`. If a userscript manager is installed, its `@require` URL may
be wrong.

**The status says "Waiting for a run".**
The launcher opens the start screen without starting a run, and direct tab
input is locked to the panel. Press the panel's **Start run** button (or press
**Play again** after a run ends). The panel requires `window.playing` and a
positive `window.slither.id` to show live controls; it never starts a run
automatically. If the button is disabled, the page has not exposed its
`window.play_btn.elem.onclick` start callback.

**The game tab does not respond to clicks or keys.**
Expected: the panel is the only interaction surface. Page pointer, touch,
wheel, drag, keyboard/IME and focus input are blocked outside the panel. Use
the panel buttons and hotkeys; Release stops steering but does not unlock the
tab.

**The snake does not move after Take over.**
Another userscript or injected planner may also be writing `xm`/`ym`. Run only
one planner at a time. Reload the page to clear the other one.

**Clicking the panel boosts the snake.**
That should not happen. Panel events are shielded and stopped before reaching
page scripts whether takeover is active or idle. If it still happens, another
injected script is also handling mouse input; remove it and reload.

**A cookie banner or social Like/Follow box remains.**
The launcher blocks known social/consent/tracking requests and removes known
cookie/consent/social elements in every frame. A custom or localized prompt may
need a new selector in `src/launcher/overlays.js` or host in
`src/launcher/guard.py`; the guard never clicks Accept.

**The userscript locks the start screen before I can press Play.**
Expected with the permanent input lock. Use the panel's explicit **Start run**
button instead of the game page's Play control.

**The panel disappeared after a reload.**
Injected scripts do not survive navigation. Use the userscript if you want it
to load automatically, or paste `dist/trainer.js` again.

**Can I use it on a phone or tablet?**
Yes. The panel is responsive and touch-friendly: it fits the viewport with
safe-area margins, scrolls inside its body, uses 44 px buttons and 40 px header
icons, compacts the radar on short landscape screens, and compensates for
slither.io's mobile `initial-scale=0.7` viewport so touch targets stay
physical-sized. Touch input outside the panel stays blocked and touches on the
panel do not leak to page listeners. The userscript route is the practical
option on mobile, subject to the same permanent input lock; use the panel's
**Start run** button to begin.

---

## Responsible use

This is a research tool for planning and collision avoidance. It is not
affiliated with Slither.io or Lowtech Studios. Using bots may break the game's
terms of service. Run it sparingly, one instance at a time, and do not use it to
disrupt other players or to hammer the game's servers. Use it at your own risk.

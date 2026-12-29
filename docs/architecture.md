# Architecture

## Runtime model

The production path has two layers: a small Python launcher that opens and
guards the page, and a browser-only panel that remains the sole interaction
surface and the only runtime game controller.

```text
python slither_bot.py
  -> ensure dist/trainer.js is current
  -> launch installed Chrome/Edge (or bundled Chromium), headed, fresh context
  -> block social/consent/tracking requests + /social-box
  -> inject overlays.js (cookie reject-only cleanup + social removal) and
     dist/trainer.js before page scripts
  -> open slither.io without clicking Play or starting a run
  -> lock direct tab input to the trainer panel
  -> close browser window to exit

panel start / takeover:
  -> "Start run" / "Play again": explicit user press invokes the game's own
     window.play_btn.elem.onclick directly (no synthetic click, no auto-start)
  -> "Take over" attaches to a live snake
       reads:  window.slither, window.slithers, window.foods,
               window.grd, window.flux_grd, window.real_flux_grd
       writes: window.xm, window.ym       (steering offsets)
               window.slither.wmd, window.wmd (boost)
  -> "Release" or death stops control; direct page input stays locked
  -> death leaves Play again untouched until the user presses it
```

The trainer bundle never launches a browser, navigates, reconnects, or starts a
run on its own. The launcher opens the page but also never clicks **Play** or
starts a run; the only start path is the explicit user press on the panel's
**Start run** / **Play again** button. The Playwright suites are offline and use
local fixtures only; they never contact slither.io.

The client derives its target heading from the viewport-centre offsets:

```js
eang = Math.atan2(ym, xm)
```

The trainer writes that integer-free absolute vector directly. It does not emit
synthetic mouse events. The permanent panel input shield blocks page input for
the whole session, while takeover additionally swaps the game's mouse/touch
handlers.

## Source layout

`dist/trainer.js` is a generated bundle and is gitignored. The maintained
source is grouped by concern under `src/trainer/`, and `scripts/build.py`
concatenates the modules in dependency order into that bundle. The userscript,
bookmarklet and tests all load the bundle, so there is only one runtime.

The production launcher lives under `src/launcher/` behind the thin root
`slither_bot.py`:

| Launcher module | Role |
| --- | --- |
| `app.py` | Ensure the bundle, launch the browser, install guards, open the page and wait for close |
| `browser.py` | Detect/launch installed Chrome or Edge, fall back to bundled Chromium; shared with tests |
| `guard.py` | Block social/consent/tracking URLs and `/social-box`; inject overlay and trainer scripts before page scripts |
| `overlays.js` | Inject hiding CSS, click reject-only cookie controls, hide consent dialogs, remove Like/Follow/social widgets in all frames |

| Module | Role |
| --- | --- |
| `core/00-foundation.js` | version, tunables, persisted settings, math helpers, shared state |
| `world/10-world.js` | self/arena readers, threats, bodies, food, corpse detection, kills |
| `world/15-map.js` | visited grid, sampled trail, coverage, calm-area frontier |
| `strategy/20-hunt.js` | target selection, peer rules, tail bait, danger, open-sector choice |
| `strategy/25-feed.js` | grid-based food-cluster density pass |
| `strategy/30-planner.js` | rollout scoring, hunt maneuvers, food lanes, boost gates |
| `interface/40-control.js` | steering writes, release, snapshots, control tick |
| `interface/50-panel.js` | shadow-DOM controls, responsive/touch layout, nickname, radar, status, map readout |
| `interface/55-start.js` | explicit panel start bridge, nickname sync, pending/duplicate-click guard |
| `interface/60-input.js` | permanent page-input lock, takeover/release, auto-arm, hotkeys |
| `runtime/70-main.js` | animation loop, session lifecycle, public API, boot |

```bash
python scripts/build.py          # generate dist/trainer.js
python scripts/build.py --check  # fail if the bundle is stale or missing
```

See [`trainer/modules.md`](trainer/modules.md) for build details and the
module-by-module data flow.

## Planner tick

Each `requestAnimationFrame` callback inside takeover:

1. **Read state** from the client's own globals. `window.slithers` is treated as
   the visible snake list, not a server query. A body is collected even when its
   head is outside the threat radius.
2. **Sample the map** into a coarse visited grid and choose a frontier. This is
   instrumentation plus a calm-area steering vote, never a safety override.
3. **Collect threats** as head capsules and bounded nearest body points. The
   per-snake heap keeps the closest `64` points; the global body budget is `460`.
4. **Collect food** over the radar range, then rank it by distance, size, corpse
   membership and local density.
5. **Assess danger** with time-to-collision, closest-approach, wall distance,
   crowd size, and a persistent faster-chaser check. Tiny snakes are low-danger.
6. **Select a hunt target** only after passing size, distance, isolation, wall,
   flee, boost and cooldown gates.
7. **Choose an escape line** when danger is urgent. A head-on escape commits to a
   perpendicular world heading for `1.8 s`; other escapes commit for `1.1 s`.
8. **Generate headings** over the full circle plus a fine fan around the previous
   choice. Each is rolled out for `1.4 s`.
9. **Score the rollout**: head/body clearance, wall clearance, food lanes, hunt
   lead-intercept, body-trap geometry, escape bias, open-sector bias, map
   frontier, continuity and the final safety bonus/penalty.
10. **Refine** the winner with a narrow final fan.
11. **Gate boost** on clearance and wall margin. Boost is reserved for a close
    escape, a cut/chase on a valid target, or a committed peer hunt.
12. **Write steering** to `window.xm` / `window.ym` and the optional boost flag.

The strategic map, food and hunt terms can only choose among rollout paths that
keep clearance and wall margins; they do not bypass the safety checks.

## Key tunables

Defined in the tunables block in `src/trainer/core/00-foundation.js`. The
planner policy constants (`SAFETY`, `FOOD_PULL`, `EXPLORE`, `AGGRESSION`) are
fixed built-in values; the panel exposes only a Radar on/off display toggle.

| Constant | Default | Meaning |
| --- | ---: | --- |
| `SAFETY` | `18` | Fixed obstacle clearance margin (world units) |
| `FOOD_PULL` | `1.15` | Fixed pellet attraction strength |
| `EXPLORE` | `0.6` | Fixed map-frontier vote when calm |
| `AGGRESSION` | `1.2` | Fixed hunt range/commitment scaling |
| `HORIZON` | `1.4 s` | Rollout lookahead |
| `STEPS` | `15` | Rollout samples |
| `CONTROL_LAG` | `0.24 s` | Steering/server delay before a turn applies |
| `TURN_RATE` | `4.125 rad/s` | Base client turn rate |
| `SPEED_MULT` | `31.25` | World units/s per `sp` unit |
| `BOOST_SPEED` | `430` | Boost speed assumed by the rollout |
| `COARSE_N` / `FINE_N` / `ULTRA_N` | `24` / `14` / `8` | Candidate counts |
| `THREAT_RANGE` | `2400` | Head/threat and radar range |
| `HEAD_MARGIN` | `26` | Extra head capsule margin |
| `BODY_HALF` | `14.5` | Rendered body half-width at `sc = 1` |
| `WALL_MARGIN` | `360` | Preferred wall clearance |
| `FOOD_RANGE` | `1900` | Food-lane range |
| `FOOD_REACH` | `360` | Rollout food catch radius |
| `FOOD_WEIGHT` / `FOOD_LANE_WEIGHT` | `24` / `12` | Food scoring weights |
| `HUNT_MIN_LEN` | `6` | Earliest deliberate hunt |
| `HUNT_MAX_RATIO` | `1.0` | No deliberate target longer than the player |
| `TAIL_BAIT_RATIO` | `1.0` | Equal-size chaser can be tail-baited |
| `HUNT_MAX_DIST` | `900` | Base hunt acquisition range |
| `HUNT_LOCK_MS` | `4200` | Target lock duration |
| `HUNT_FOOD_SCALE` | `0.08` | Food vote while a hunt is live |
| `MAP_BIAS` | `34` | Maximum calm-area frontier vote |
| `MAP_CELL` | `620` | Coverage grid cell size |
| `MAP_WALL_PAD` | `500` | Grid cells excluded near the wall |
| `BODY_CAUTION` | `30` | No-target clearance below which farming is suppressed |
| `BODY_CAUTION_MS` | `900` | How long the low-clearance caution lasts |
| `PEER_BAIL_RATIO` | `0.55` | Fast-peer length ratio for the early bailout |
| `PEER_BAIL_MARGIN` | `240` | Contact margin against a closing fast peer |
| `BOOST_BAIL_MARGIN` | `150` | Contact margin against a closing booster |

## Feeding

- Food is collected out to the radar range, then ranked by distance discounted
  by value.
- A 3x3 spatial bucket pass adds a local density multiplier, so a pellet stream
  is worth more than an isolated pellet of the same size.
- Large pellets and corpse-cluster pellets are weighted super-linearly.
- A visible kill or a dense big-pellet cluster creates a timed feast site for
  up to `12 s`.
- Food pull is fixed at `TUNE.FOOD_PULL` (`1.15`); while a hunt is live it is
  cut to `8%` so a pellet ring cannot pull the snake off a committed kill.
- When there is no active hunt and the previous rollout had less than `30` units
  of clearance, a `900 ms` body-caution state reduces food/farm attraction so
  the next frame does not steer back into the same scrape.

## Hunting

Hunting is always enabled; there is no hunt toggle or aggression control.
Boost gates are automatic and still require path clearance and wall margin.

- Deliberate hunts reject snakes longer than the player.
- Peer prey up to `100%` of the player's length is eligible when it is slower or
  crossing. A target running directly away at the player's speed or faster is
  skipped.
- A same-size or smaller fast/boosting chaser behind the player is tail-baited:
  the trainer holds its line and lets the chaser's head hit the trailing body.
- Close head-contact against a peer, larger snake or booster triggers a `1.6 s`
  bailout and a short reacquisition cooldown. A fast peer that is at least `55%`
  of the player's length and closing at `92%` of base speed gets a `240`-unit
  margin; a closing booster gets `150` units; other peer contacts use `70`.
  A tail-bait chaser is exempt because the body is the trap.
- Maneuvers: `hunt` (lead-intercept), `chase` (flank and close), `coil`
  (stand-off), `cut` (cross the nose), `bait` (hold for the body trap).
- A target that boosts away or becomes uncatchable is dropped rather than chased
  across the map.
- Food attraction is strongly reduced during a hunt; the cut/chase/peer boosts
  are gated by path clearance and wall margin.

## Map and exploration

The map layer marks the sampled trail on a coarse grid inside the arena wall
(`WALL_MARGIN +` extra pad). It reports:

- coverage (`visited / reachable cells`);
- visited and total cells;
- the current frontier target and distance.

The frontier vote is active only when no hunt or feast is running, the trainer
is not escaping, danger is calm, and the nearby food field is thin. The fixed
`TUNE.EXPLORE` value (`0.6`) scales that vote. The visited grid is keyed to the actual
arena geometry used to build it, with a `650`-unit tolerance; this absorbs live
`flux_grd` jitter without resetting coverage on every update. A real arena
change still starts a fresh grid. The map is built only from state the client
already received; it does not reveal hidden snakes or food and does not query
the server.

## Launcher guards and input

- `src/launcher/app.py` ensures `dist/trainer.js` is current, then opens a
  fresh, non-persistent browser context headed by default. The ephemeral context
  avoids stale cookies/consent state between sessions.
- `guard.py` aborts known social/like and consent/tracking hosts plus the
  slither.io/slither.com `/social-box` path, then registers `overlays.js` and
  the trainer bundle as document-start init scripts.
- `overlays.js` runs in every frame. It injects hiding CSS for cookie/consent
  and social selectors, clicks only reject/decline/necessary/continue-without-
  accepting buttons (never Accept), closes consent dialogs, hides dialog-role
  consent containers and removes Facebook Like, Twitter Follow and social-box
  nodes. A MutationObserver handles dynamically inserted widgets.
- The trainer boots only when `window.top === window`; iframes and ad/social
  frames do not mount a second panel.
- The panel lives in a shadow root, so game CSS cannot reach it. A permanent
  CSS rule sets `pointer-events: none` on page content outside
  `#slither-trainer-host`, while the panel's own controls keep
  `pointer-events: auto`.
- A capture-phase shield on `window` blocks page mouse, pointer, touch, click,
  wheel, drag, context-menu, selection, clipboard, input/IME and focus events
  outside the panel. Panel-targeted events are allowed and stopped at the host.
  Hotkeys (`Alt+B`, `Alt+T`, `Alt+Shift+X`) are handled inside the shield before
  page scripts see the keydown.
- While takeover is active, the trainer writes `xm`/`ym`, sets boost on the
  snake and legacy global, and temporarily replaces the game's mouse/touch
  handlers.
- Release restores the original game handlers and clears boost/legacy flags,
  but the permanent shield and CSS lock keep direct tab input blocked.
- The start screen and death screen keep direct page input locked. **Start
  run** / **Play again** is an explicit panel button: it syncs an optional
  nickname, calls `window.play_btn.elem.onclick` directly, and disables itself
  while pending to prevent duplicate starts. Nothing starts on launch, death or
  a timer.
- Death stops control, cancels boost, and always stays armed. **Play again**
  remains untouched until the user presses it. A live run is taken over when it
  already exists; the trainer never creates that run itself.
- On mobile and narrow/short viewports the panel uses safe-area margins, a
  scrollable body, 44 px buttons, 40 px header icons, compact landscape radar,
  and host-level zoom compensation for slither.io's `initial-scale=0.7` page
  scale so touch targets stay physical-sized without altering game layout.

## Client-state surface

All fields are on `window`; they are read for planning and diagnostics.

| Global | Use |
| --- | --- |
| `window.slither` | self: `id`, `xx`, `yy`, `ang`, `sp`, `sc`, `scang`, `sct`, `pts` |
| `window.slithers` | visible snakes with the same shape plus `dead` |
| `window.foods` | pellets: `xx`, `yy`, `sz` |
| `window.grd` | arena centre, normally `(grd, grd)` |
| `window.flux_grd`, `window.real_flux_grd` | arena radius candidates; the smaller valid value is used |
| `window.playing` | whether a run is live |
| `window.rank` | leaderboard rank, display only |

`src/probe/state_probe.js` is a read-only probe for this surface. It never
writes game fields or sends packets. See [`client-probe.md`](client-probe.md).

## Panel and radar

- Six status cells: length, score, rank, nearby threats, FPS, clearance.
- Frozen `Kills` count and current target/feast line.
- Map line: coverage, cell count and frontier distance.
- Local radar: enemy heads, enemy body points, target, food/corpse food, self
  body and planned path.
- Controls: optional nickname, **Start run / Play again**, takeover/release,
  a **Radar** on/off toggle and minimize/hide. Hunting, feeding, exploration,
  safety clearance, auto-arm and path-gated boosts are fixed policy with no
  user sliders or checkboxes.
- Responsive layout: safe-area margins, scrollable body, 44 px touch buttons,
  40 px header icons, compact short-screen radar, and mobile page-scale
  compensation on the host.
- Hotkeys: `Alt+B` panel, `Alt+T` takeover, `Alt+Shift+X` release.

## Tests

The offline suites use local fixtures and never contact slither.io:

```text
python scripts/run_tests.py
```

They cover 31 closed-loop modes, 35 takeover/input-lock checks, 41
hunt/radar/UI checks, 14 launcher/guard/input-lock checks, 73 panel start/
responsive/mobile checks, and a 5-enemy FPS benchmark. The launcher itself opens
the live site as the product; the tests exercise the same guard function against
a local fixture. See
[`trainer/testing.md`](trainer/testing.md) and
[`trainer/modules.md`](trainer/modules.md).

## Limits

- The client is server-authoritative. The trainer only requests legitimate
  local steering and boost; it does not edit length, speed, health, collision
  results, packets or another snake's state.
- The map only knows what the client has received.
- A perfect equal-speed kiter can still avoid a body trap in open space.
- A live head-on chase against a faster or larger snake can still end a run.
- Live rank and growth are server-dependent; offline tests prove geometry and
  safety invariants, not a leaderboard result.

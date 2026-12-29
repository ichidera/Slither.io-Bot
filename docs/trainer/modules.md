# Trainer modules and planner layers

The browser trainer ships as one generated file because the userscript,
bookmarklet and Playwright harness all need to load exactly the same runtime.
The source is grouped by concern under `src/trainer/`; `scripts/build.py`
concatenates the modules in dependency order into the gitignored
`dist/trainer.js`.

```text
python scripts/build.py          # rebuild dist/trainer.js
python scripts/build.py --check  # fail if the bundle is stale or missing
```

Tests continue to load the bundle. This keeps the takeover boundary honest:
there is no second runtime with different behaviour.

## Module map

| Source | Responsibility |
| --- | --- |
| `core/00-foundation.js` | version, fixed planner policy constants, minimal persisted settings (`radar`, nickname, panel position), math helpers, shared state |
| `world/10-world.js` | game-state readers: arena, self, threats, enemy bodies, food, corpse clusters, kill confirmation |
| `world/15-map.js` | coarse visited grid, sample trail, coverage metric, calm-area frontier heading |
| `strategy/20-hunt.js` | hunt target selection, peer rules, equal-size tail bait, danger assessment, open-sector choice |
| `strategy/25-feed.js` | food-cluster density pass and value weighting |
| `strategy/30-planner.js` | rollout evaluation, collision/wall scoring, food lanes, hunt maneuvers, boost gates |
| `interface/40-control.js` | input writes, release, snapshots, control/sample ticks |
| `interface/50-panel.js` | shadow-DOM panel, responsive/touch layout, nickname, start/action controls, radar toggle/canvas, status and map readout |
| `interface/55-start.js` | explicit panel-to-game start bridge, nickname sync, pending/duplicate-click guard |
| `interface/60-input.js` | permanent page-input lock, takeover/release, auto-arm, hotkeys |
| `runtime/70-main.js` | animation loop, session lifecycle, public API, boot (top frame only) |

The modules share one closure. A module can call a function declared in a later
module because the bundle is a single script and function declarations are
hoisted; the ordering above is for readability and state initialisation, not a
runtime module system.

The start boundary is intentionally narrow: `interface/55-start.js` is the only
module that calls the game's start callback, it does so only from a user press
on the panel's **Start run** / **Play again** button, and it invokes
`window.play_btn.elem.onclick` directly rather than dispatching a synthetic
click through the input shield.

## Launcher modules

The production launcher is a separate Python layer. It opens the page but never
starts a run automatically, and it is the only production code allowed to launch
a browser:

| Source | Responsibility |
| --- | --- |
| `slither_bot.py` | Thin root entry point; friendly dependency error and delegation to `src/launcher/app.py` |
| `src/launcher/app.py` | Ensure `dist/trainer.js` with `scripts/build.py --check`/build; launch a fresh context; install guards; open slither.io; wait for browser close |
| `src/launcher/browser.py` | Detect the Windows default Chrome/Edge channel, launch installed channels or bundled Chromium, shared with offline tests |
| `src/launcher/guard.py` | Abort known social/consent/tracking requests and `/social-box`; inject `overlays.js` and the trainer bundle before page scripts |
| `src/launcher/overlays.js` | All-frame overlay cleanup: hide consent/social CSS, click reject-only cookie buttons, hide consent dialogs, remove Like/Follow/social nodes dynamically |

The launcher's headed game mode uses GPU and window maximization; tests use the
same detection with conservative headless flags. `context.new_context()` is
fresh and ephemeral, so consent state and cookies do not persist between
sessions.

## Planner flow

```text
live snake
  -> read threats / bodies / self body / food
  -> update map coverage and frontier
  -> select a hunt target (or none)
  -> decide whether danger overrides the hunt
  -> build a short-horizon rollout for 24 coarse + 14 fine + 8 ultra headings
  -> score collisions, walls, food, hunt geometry, body traps, escape, frontier
  -> write one heading and an optional boost request
```

The final safety constraint is the rollout, not the strategic layer. Food,
map and hunt scores can only choose among paths that keep clearance and wall
margins.

## Feeding layer

- Local food collection reaches the radar range, then ranks by distance and
  value rather than distance alone.
- A grid-based density pass boosts tight pellet streams and corpse clusters
  without an O(n^2) scan.
- Food pull is fixed at `TUNE.FOOD_PULL` (`1.15`); food attraction is cut to
  `8%` while a hunt is live so a dense farm ring cannot pull the snake off a
  committed kill.
- Large pellets and corpse sites keep super-linear value; a detected corpse
  cluster still creates a timed feast mode of up to `12 s`.
- A no-target frame below `30` units of clearance arms a `900 ms` body caution
  that suppresses farming. It is not applied while a hunt is deliberately
  committing to a close cut.

## Hunting layer

Hunting is always enabled, auto-arm after death is always on, and boost bursts
are automatic when their clearance/wall gates pass. Only the radar display has
a panel toggle.

- Deliberate hunts still reject snakes longer than the player.
- Peer-sized prey (up to `100%` of the player's length) is now eligible when it
  is slower or crossing; a fleeing equal-speed runner is still dropped.
- Equal-size chasers behind the player can be tail-baited. The kill comes from
  the chaser's head meeting the body already behind the player, not from a
  head-on trade.
- Close-range contacts against peers, larger snakes and boosters trigger the
  `1.6 s` bailout; a head-on coin flip is not a kill plan.
- A fast peer at least `55%` of the player's length and closing at `92%` of base
  speed uses a `240`-unit contact margin; a closing booster uses `150`, and a
  slower peer keeps the normal `70`-unit close cut.
- Cut, chase and peer-target boosts are gated by clearance and wall margin.

## Map layer

`world/15-map.js` keeps a coarse grid of the arena within `500` units of the wall. It
marks the trail between samples, reports coverage in the panel, and chooses the
nearest unvisited frontier. The grid is anchored to the actual arena geometry
and accepts a `650`-unit drift tolerance, so live `flux_grd` jitter does not
reset coverage. The frontier heading becomes a planner vote only when:

- no hunt target or feast is active;
- the trainer is not escaping;
- danger is not urgent and the threat level is calm;
- the nearby food field is thin enough that a sweep is worth the time.

The map is built only from globals the client already received. It does not
query the server, reveal hidden state, or alter another snake.

## Probe

`src/probe/state_probe.js` is a separate read-only client probe. It captures
the arena, self, visible snakes, visible food and trainer map state without
writing any game field. See [client-probe.md](../client-probe.md) for its
boundaries and usage.

## Validation

The offline suite is run with:

```text
python scripts/run_tests.py
```

The runner rebuilds `dist/trainer.js` before executing the suites.

It covers closed-loop hunt/escape/tail/map scenarios, 35 takeover and
input-locking checks, 41 corpse/radar/UI checks, 14 launcher/guard checks, 73
panel start/responsive/mobile checks, and a synthetic 5-enemy FPS budget. Live
runs remain server-dependent and are not asserted by the offline suite.

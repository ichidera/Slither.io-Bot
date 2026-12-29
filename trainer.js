/* Slither.io Trainer Panel
 * ------------------------------------------------------------------
 * Injects a small control panel into a slither.io tab and steers the
 * snake that is currently on screen. The panel is the only interaction
 * surface: direct page input stays locked to it for the whole session,
 * even before a run exists.
 *
 * The trainer bundle itself never launches a browser, navigates or
 * reconnects. It starts a run only when the user clicks the panel's explicit
 * Start run/Play again control, which invokes the page's own Play callback;
 * it never starts automatically, after death, or on a timer. The production
 * launcher (slither_bot.py) opens the tab and injects this bundle without
 * starting a run. If there is no live snake, the panel waits, offers Start
 * run, and can arm a takeover for the next run.
 *
 * Usage: python slither_bot.py, or open https://slither.io and paste this
 * file in the DevTools console (or use the loader). On the start screen click
 * "Start run"; once live click "Take over". Click "Release" (or Alt+Shift+X)
 * to stop steering; page input remains locked to the panel.
 *
 * The panel lives in a shadow root so the game's CSS cannot reach it.
 * While takeover is active it:
 *   - writes window.xm / window.ym (screen-centre offsets);
 *   - writes window.slither.wmd (boost) and window.wmd for older clients;
 *   - temporarily replaces the game's mouse/touch handlers.
 * On release it restores the handlers it replaced.
 * ------------------------------------------------------------------
 */
(function () {
  'use strict';

  // The panel is only meaningful in the top-level game page, never in an ad
  // or social iframe.
  if (window.top !== window) return;

  if (window.__slitherTrainer && window.__slitherTrainer.version) {
    console.info('[trainer] already installed');
    return;
  }

  var VERSION = '0.5.0';
  var STORAGE_KEY = 'slitherTrainer.settings.v1';
  var TAU = Math.PI * 2;
  var START_NICK_MAX = 24;
  var START_SETTLE_MS = 1000;
  var START_PENDING_MS = 20000;

  // ---- planner tunables ------------------------------------------------
  // The planner is a risk-adjusted expected-value search. Survival is a hard
  // constraint; growth and kills are scored only on paths that stay clear.
  var TUNE = {
    // Fixed planner policy. The panel exposes only the radar display toggle;
    // every run uses the same survival-first, always-hunting line.
    SAFETY: 18,            // extra clearance around obstacles
    FOOD_PULL: 1.15,       // pellet attraction strength
    EXPLORE: 0.6,          // map-frontier vote when calm
    AGGRESSION: 1.2,       // hunt range and commitment
    HORIZON: 1.4,          // rollout seconds
    STEPS: 15,             // rollout samples
    CONTROL_LAG: 0.24,     // server/control delay before a new turn applies
    EMERGENCY_LAG: 0.04,   // panic turn when a head-on collision is imminent
    TURN_RATE: 4.125,      // rad/s, matches the client's base turn rate
    SPEED_MULT: 31.25,     // world units/s per sp unit
    SPEED_MIN: 120,
    BOOST_SPEED: 430,
    COARSE_N: 24,          // headings over the full circle
    FINE_N: 14,            // headings around the previous choice
    FINE_SPAN: 0.85,       // radians
    ULTRA_N: 8,            // final local refinement around the winner
    ULTRA_SPAN: 0.20,      // radians
    THREAT_RANGE: 2400,    // detect every visible snake inside this radius
    THREAT_POINTS: 64,     // local body points kept per enemy
    THREAT_TOTAL: 460,     // global body-point budget for 60 fps
    HEAD_MARGIN: 26,
    HEAD_TURN_RATE: 2.2,   // how fast an enemy is assumed to turn at us
    HEAD_PREDICT: 0.42,    // seconds of enemy-head motion used by the rollout
    HUNT_HEAD_TURN: 0.6,   // target noses are assumed to keep their line longer
    HEAD_WEIGHT: 2.2,      // clearance reward for keeping away from a nose
    ESCAPE_BIAS: 28,       // directional nudge toward the committed escape line
    SELF_SKIP: 95,         // do not treat our own neck as an obstacle
    SELF_POINTS: 120,      // local self body points kept
    BODY_HALF: 14.5,       // rendered half-width at sc = 1
    WALL_MARGIN: 360,
    WALL_HARD: 80,
    FOOD_RANGE: 1900,
    FOOD_REACH: 360,
    FOOD_POINTS: 96,
    FOOD_RADAR_POINTS: 128,
    FOOD_WEIGHT: 24,
    FOOD_LANE_WEIGHT: 12,
    FOOD_CLUSTER_RADIUS: 155,
    FOOD_CLUSTER_BONUS: 0.16,
    CORPSE_RADIUS: 360,
    CORPSE_MS: 12000,
    CORPSE_WEIGHT: 12,
    // A positive clearance below this is still a scrape: the next server
    // step or a body wiggle can close the gap. Feast/farm must not keep
    // pulling the nose back into that pocket; leave it for a moment first.
    BODY_CAUTION: 30,
    BODY_CAUTION_MS: 900,
    DANGER_CLEAR: 18,
    BOOST_CLEAR: 12,
    BOOST_MS: 800,
    BOOST_COOLDOWN: 350,
    HEADON_BOOST_MS: 1200,
    HEADON_BOOST_COOLDOWN: 120,
    CUT_BOOST_MS: 300,
    CUT_BOOST_COOLDOWN: 3400,
    CHASE_BOOST_MS: 280,
    CHASE_BOOST_COOLDOWN: 2600,
    HUNT_BOOST_MS: 700,
    HUNT_BOOST_COOLDOWN: 450,
    PREV_BONUS: 10,
    RADAR_RANGE: 2400,
    HUNT_MIN_LEN: 6,
    // Peer-sized prey is allowed when it is crossing or slow. A target that
    // is longer than the player is still rejected below, and head-on peers
    // still go through the close-range bailout.
    HUNT_MAX_RATIO: 1.0,
    HUNT_BOOST_RATIO: 1.0,
    TAIL_BAIT_RATIO: 1.0,
    // Equal-sized prey is allowed only from the side or as a tail bait. A
    // peer that is already nose-to-nose must be dropped much earlier than a
    // genuinely tiny snake: at equal speed the closing distance is a coin
    // flip, and a late bailout still puts two heads inside the same circle.
    PEER_BAIL_RATIO: 0.55,
    PEER_BAIL_MARGIN: 240,
    BOOST_BAIL_MARGIN: 150,
    HUNT_MIN_DIST: 75,
    HUNT_MAX_DIST: 900,
    HUNT_CROWD_RADIUS: 520,
    HUNT_MAX_CROWD: 1,
    HUNT_LOCK_MS: 4200,
    HUNT_STANDOFF: 90,
    HUNT_BONUS: 110,
    CHASE_BONUS: 260,
    HUNT_BODY_BONUS: 85,
    // Feeding is now much stronger in neutral play, so cut it harder while a
    // kill is live. The old 0.25 was tuned against weaker food attraction and
    // let a dense pellet ring pull the chase off a peer target.
    HUNT_FOOD_SCALE: 0.08,
    HUNT_CLEAR_CAP: 26,
    OPEN_BIAS: 55,
    OPEN_RANGE: 1900,
    OPEN_COMMIT_MS: 3200,
    // Strategic map/foraging layer. The planner still has the final say on
    // safety; this only gives it a gentle reason to sweep unexplored ground
    // instead of circling a farmed-out patch.
    MAP_BIAS: 34,
    MAP_CELL: 620,
    MAP_SAMPLE_MS: 180,
    MAP_FRONTIER_MS: 700,
    MAP_TARGET_DIST: 300,
    MAP_WALL_PAD: 500,
    // A live tab can briefly lose window.playing/window.slither while the
    // game reconnects or swaps a server. Releasing on the first missing frame
    // leaves a healthy snake unsteered; wait for a sustained loss instead.
    SESSION_GRACE_MS: 2500,
    SAFE_BONUS: 2000,
    UNSAFE_PENALTY: 2000
  };

  var DEFAULT_SETTINGS = {
    radar: true,
    nickname: '',
    x: null,
    y: null
  };

  // ---- small helpers ---------------------------------------------------
  function clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  function num(v, fallback) {
    var n = Number(v);
    return isFinite(n) ? n : fallback;
  }

  function normAngle(a) {
    a = (a + Math.PI) % TAU;
    if (a < 0) a += TAU;
    return a - Math.PI;
  }

  function angleDiff(target, current) {
    return normAngle(target - current);
  }

  function dist2(ax, ay, bx, by) {
    var dx = ax - bx;
    var dy = ay - by;
    return dx * dx + dy * dy;
  }

  function fmt(v) {
    return (v === null || v === undefined || !isFinite(v)) ? '\u2013' : String(Math.round(v));
  }

  function loadSettings() {
    var saved = {};
    try {
      saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') || {};
    } catch (e) {}
    var s = {};
    for (var k in DEFAULT_SETTINGS) {
      if (Object.prototype.hasOwnProperty.call(DEFAULT_SETTINGS, k)) {
        s[k] = (saved[k] === undefined) ? DEFAULT_SETTINGS[k] : saved[k];
      }
    }
    s.radar = (s.radar === undefined) ? DEFAULT_SETTINGS.radar : !!s.radar;
    s.nickname = String(s.nickname === null || s.nickname === undefined ? '' : s.nickname)
      .slice(0, START_NICK_MAX);
    s.x = (s.x === null || s.x === undefined || s.x === '') ? null : num(s.x, null);
    s.y = (s.y === null || s.y === undefined || s.y === '') ? null : num(s.y, null);
    return s;
  }

  function saveSettings() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        radar: state.settings.radar,
        nickname: state.settings.nickname,
        x: state.settings.x,
        y: state.settings.y
      }));
    } catch (e) {}
  }

  // ---- state -----------------------------------------------------------
  var state = {
    settings: loadSettings(),
    takeover: false,
    armed: false,
    startPending: false,
    startPendingAt: 0,
    hidden: false,
    minimized: false,
    sessionId: null,
    missingSince: 0,
    mode: 'idle',
    heading: 0,
    clearance: null,
    threats: 0,
    boost: false,
    fps: 0,
    frames: 0,
    fpsAt: 0,
    lastUiAt: 0,
    lastRadarAt: 0,
    boostUntil: 0,
    boostCooldownUntil: 0,
    cutBoostCooldownUntil: 0,
    chaseBoostCooldownUntil: 0,
    huntBoostCooldownUntil: 0,
    chaseUntil: 0,
    escapeHeading: null,
    escapeThreatId: null,
    escapeUntil: 0,
    bodyCautionUntil: 0,
    migrateHeading: null,
    migrateUntil: 0,
    danger: 0,
    nearest: null,
    huntTargetId: null,
    huntTarget: null,
    huntUntil: 0,
    huntCooldownId: null,
    huntCooldownUntil: 0,
    kills: 0,
    corpse: null,
    deadIds: {},
    coverage: 0,
    mapVisited: 0,
    mapCells: 0,
    mapHeading: null,
    mapTarget: null,
    mapSamples: 0,
    snapshot: null
  };

  // ---- game-state readers ---------------------------------------------
  function liveSelf() {
    var me = window.slither;
    if (!me) return null;
    if (num(me.id, -1) <= 0) return null;
    if (!window.playing) return null;
    if (!isFinite(num(me.xx, NaN)) || !isFinite(num(me.yy, NaN))) return null;
    return me;
  }

  function displayScore(me) {
    try {
      var k = Math.max(0, Math.floor(num(me.sct, 0) + num(me.rsc, 0)));
      var fam = num(me.fam, 0);
      var a = window.fpsls ? num(window.fpsls[k], 0) : 0;
      var b = window.fmlts ? num(window.fmlts[k], 1) : 1;
      if (!a || !b) return null;
      return Math.floor((a + fam / b - 1) * 15 - 5);
    } catch (e) {
      return null;
    }
  }

  function arenaInfo() {
    var a = num(window.flux_grd, 0);
    var b = num(window.real_flux_grd, 0);
    var r = Infinity;
    if (a > 100) r = Math.min(r, a);
    if (b > 100) r = Math.min(r, b);
    if (!isFinite(r)) r = 4500;
    var c = num(window.grd, 16384);
    return { cx: c, cy: c, r: r };
  }

  function snakeRadius(s) {
    var sc = clamp(num(s.sc, 1), 0.5, 8);
    return TUNE.BODY_HALF * sc;
  }

  // Bounded max-heap of body candidates. The heap keeps the closest
  // THREAT_POINTS points per snake without sorting or retaining the rest.
  function bodyHeapPush(heap, item) {
    heap.push(item);
    var i = heap.length - 1;
    while (i > 0) {
      var parent = (i - 1) >> 1;
      if (heap[parent].d2 >= item.d2) break;
      heap[i] = heap[parent];
      i = parent;
    }
    heap[i] = item;
  }

  function bodyHeapReplace(heap, item) {
    heap[0] = item;
    var i = 0;
    for (;;) {
      var left = i * 2 + 1;
      var right = left + 1;
      var largest = i;
      if (left < heap.length && heap[left].d2 > heap[largest].d2) largest = left;
      if (right < heap.length && heap[right].d2 > heap[largest].d2) largest = right;
      if (largest === i) break;
      var tmp = heap[i];
      heap[i] = heap[largest];
      heap[largest] = tmp;
      i = largest;
    }
  }

  function collectThreats(me, now) {
    now = now || performance.now();
    var points = [];
    var heads = [];
    var snakes = [];
    var bodies = {};
    var bodyNear = {};
    var meId = String(me.id);
    var range = TUNE.THREAT_RANGE;
    var range2 = range * range;
    var bodyRange2 = (range * 1.05) * (range * 1.05);
    var list = Array.isArray(window.slithers) ? window.slithers : [];
    for (var i = 0; i < list.length; i++) {
      var s = list[i];
      if (!s || s === me || String(s.id) === meId) continue;
      if (num(s.id, -1) <= 0) continue;
      var sx = num(s.xx, NaN);
      var sy = num(s.yy, NaN);
      if (!isFinite(sx) || !isFinite(sy)) continue;
      var d2 = dist2(sx, sy, me.xx, me.yy);
      var headNear = d2 <= range2;
      if (!headNear && !Array.isArray(s.pts)) continue;

      // A visible death is the only reliable kill confirmation. It also
      // creates a short-lived feast site, because a large snake drops a lot
      // of food around its head.
      if (s.dead) {
        var deadKey = String(s.id);
        if (!state.deadIds[deadKey]) {
          state.deadIds[deadKey] = 1;
          if (String(state.huntTargetId) === deadKey || d2 < 900 * 900) {
            state.kills++;
            state.corpse = {
              x: sx, y: sy, until: now + TUNE.CORPSE_MS, source: 'kill'
            };
          }
        }
        continue;
      }

      var r = snakeRadius(s);
      var ang = num(s.ang, 0);
      var speed = Math.max(0, num(s.sp, 0)) * TUNE.SPEED_MULT;
      var boost = !!(s.wmd || s.md) || speed > 300;
      var headR = r + TUNE.HEAD_MARGIN + Math.min(20, speed * 0.045);
      if (headNear) {
        var head = {
          x: sx, y: sy, r: headR, head: true, id: s.id,
          d: Math.sqrt(d2), ang: ang, speed: speed, boost: boost,
          sct: Math.max(0, num(s.sct, 0)), sc: clamp(num(s.sc, 1), 0.5, 8),
          s: s
        };
        heads.push(head);
        // The head is also a static obstacle at its current position. The
        // moving prediction below covers the near future; keeping the current
        // capsule closes the gap at t=0.
        points.push({ x: sx, y: sy, r: headR, head: true, id: s.id, hunt: false });
        snakes.push({
          id: String(s.id), head: head, d: head.d, sct: head.sct,
          sc: head.sc, speed: speed, boost: boost, x: sx, y: sy,
          ang: ang, r: headR, s: s
        });
      }

      // Keep the closest local body points. A long snake can cross the
      // player while its head is outside the threat radius, so body
      // collection is independent of head distance. The bounded max-heap
      // guarantees that the nearest points survive the per-snake budget even
      // when a long trail coils through the area hundreds of points deep.
      var pts = Array.isArray(s.pts) ? s.pts : [];
      var heap = [];
      var nearD2 = Infinity;
      for (var j = pts.length - 1; j >= 0; j--) {
        var p = pts[j];
        if (!p || p.dying) continue;
        var px = num(p.xx, NaN);
        var py = num(p.yy, NaN);
        if (!isFinite(px) || !isFinite(py)) continue;
        var pd2 = dist2(px, py, me.xx, me.yy);
        if (pd2 > bodyRange2) continue;
        if (pd2 < nearD2) nearD2 = pd2;
        if (heap.length < TUNE.THREAT_POINTS) {
          bodyHeapPush(heap, { x: px, y: py, d2: pd2 });
        } else if (pd2 < heap[0].d2) {
          bodyHeapReplace(heap, { x: px, y: py, d2: pd2 });
        }
      }
      if (heap.length) {
        heap.sort(function (a, b) { return a.d2 - b.d2; });
        var body = [];
        for (var k = 0; k < heap.length; k++) {
          body.push({
            x: heap[k].x, y: heap[k].y, r: r + 3,
            head: false, id: s.id, hunt: false
          });
        }
        var key = String(s.id);
        bodies[key] = body;
        bodyNear[key] = nearD2;
      }
    }
    return {
      points: points,
      headPoints: points,
      heads: heads,
      snakes: snakes,
      bodies: bodies,
      bodyNear: bodyNear
    };
  }

  // Build the body obstacle list for one planner tick. The selected target
  // gets its body points first, then the remaining bodies are added nearest
  // first. This prevents a crowded scene from silently dropping the body of
  // the snake the planner is actually hunting.
  function buildBodyPoints(threats, targetId) {
    var out = [];
    var ids = [];
    var seen = {};
    var id;
    if (targetId !== null && targetId !== undefined && threats.bodies[targetId]) {
      ids.push(targetId);
      seen[targetId] = true;
    }
    var rest = [];
    for (id in threats.bodies) {
      if (!Object.prototype.hasOwnProperty.call(threats.bodies, id)) continue;
      if (seen[id]) continue;
      rest.push(id);
    }
    rest.sort(function (a, b) {
      var da = threats.bodyNear[a];
      var db = threats.bodyNear[b];
      if (da === undefined) da = Infinity;
      if (db === undefined) db = Infinity;
      return da - db;
    });
    ids = ids.concat(rest);
    for (var i = 0; i < ids.length && out.length < TUNE.THREAT_TOTAL; i++) {
      var body = threats.bodies[ids[i]];
      for (var j = 0; j < body.length && out.length < TUNE.THREAT_TOTAL; j++) {
        out.push(body[j]);
      }
    }
    return out;
  }

  function collectSelfBody(me) {
    var pts = Array.isArray(me.pts) ? me.pts : [];
    var r = snakeRadius(me);
    var out = [];
    if (!pts.length) return out;
    var skip2 = TUNE.SELF_SKIP * TUNE.SELF_SKIP;
    var range2 = 1400 * 1400;
    // Walk from the head end so a coiled snake is covered close to the
    // head first. Every local point is kept (no stride holes).
    for (var i = pts.length - 1; i >= 0 && out.length < TUNE.SELF_POINTS; i--) {
      var p = pts[i];
      if (!p || p.dying) continue;
      var px = num(p.xx, NaN);
      var py = num(p.yy, NaN);
      if (!isFinite(px) || !isFinite(py)) continue;
      var d2 = dist2(px, py, me.xx, me.yy);
      if (d2 < skip2 || d2 > range2) continue;
      out.push({ x: px, y: py, r: r + 2, head: false, self: true });
    }
    return out;
  }

  function collectFoods(me, range, limit) {
    range = clamp(num(range, TUNE.FOOD_RANGE), 200, TUNE.THREAT_RANGE * 1.1);
    limit = Math.max(8, Math.floor(num(limit, TUNE.FOOD_POINTS)));
    var list = Array.isArray(window.foods) ? window.foods : [];
    var range2 = range * range;
    var out = [];
    var corpse = state.corpse && performance.now() < state.corpse.until ? state.corpse : null;
    var corpse2 = TUNE.CORPSE_RADIUS * TUNE.CORPSE_RADIUS;
    for (var i = 0; i < list.length; i++) {
      var f = list[i];
      if (!f) continue;
      var fx = num(f.xx, NaN);
      var fy = num(f.yy, NaN);
      if (!isFinite(fx) || !isFinite(fy)) continue;
      var d2 = dist2(fx, fy, me.xx, me.yy);
      if (d2 > range2) continue;
      var sz = Math.max(1, num(f.sz, 1));
      // A normal pellet is a small snack; a big corpse pellet is worth a
      // detour. This is deliberately super-linear in size.
      var w = 0.6 + Math.min(14, sz * 0.9);
      var isCorpse = !!(corpse && dist2(fx, fy, corpse.x, corpse.y) < corpse2);
      if (isCorpse) w *= TUNE.CORPSE_WEIGHT;
      out.push({ x: fx, y: fy, sz: sz, w: w, d2: d2, corpse: isCorpse });
    }
    // A lone pellet is a snack; a tight stream of pellets is a feeding lane.
    // Do the density pass before ranking so clusters rise above isolated
    // bait, then rank by distance discounted by the adjusted value.
    enrichFoodDensity(out);
    out.sort(function (a, b) {
      return (a.d2 / (1 + a.w * 0.35)) - (b.d2 / (1 + b.w * 0.35));
    });
    return out.slice(0, limit);
  }

  function detectCorpse(foods, now) {
    if (state.corpse && now < state.corpse.until) return;
    var big = [];
    for (var i = 0; i < foods.length; i++) {
      var f = foods[i];
      if (f.sz >= 6 && f.d2 < 1300 * 1300) big.push(f);
    }
    if (big.length < 5) return;
    var best = null;
    for (var c = 0; c < big.length; c++) {
      var count = 0;
      var total = 0;
      for (var k = 0; k < big.length; k++) {
        if (dist2(big[c].x, big[c].y, big[k].x, big[k].y) < TUNE.CORPSE_RADIUS * TUNE.CORPSE_RADIUS) {
          count++;
          total += big[k].sz;
        }
      }
      if (count >= 5 && total >= 55 && (!best || total > best.total)) {
        best = { x: big[c].x, y: big[c].y, total: total, count: count };
      }
    }
    if (best) {
      state.corpse = {
        x: best.x, y: best.y, until: now + TUNE.CORPSE_MS, source: 'cluster'
      };
      state.lastKillAt = now;
    }
  }

  // ---- strategic map probe ---------------------------------------------
  // The client already exposes the arena and the snakes/food it has received.
  // This layer keeps a coarse visited grid and chooses an unvisited frontier.
  // It is deliberately local: no extra requests, no server reads, and the
  // safety planner can always overrule the frontier heading.
  var MAP = {
    grid: null,
    inside: null,
    cols: 0,
    rows: 0,
    cell: TUNE.MAP_CELL,
    originX: 0,
    originY: 0,
    arenaCx: 0,
    arenaCy: 0,
    arenaR: 0,
    meId: null,
    lastSampleAt: 0,
    lastX: null,
    lastY: null,
    visited: 0,
    insideCount: 0,
    coverage: 0,
    samples: 0,
    target: null,
    targetAt: 0,
    heading: null
  };

  function mapArenaStable(arena) {
    // flux_grd can drift by more than a grid bucket as the client receives
    // updates. Rounding a key still crossed boundaries and reset live
    // coverage back to one cell. Compare against the actual geometry used to
    // build the grid instead, with a tolerance wider than the jitter but
    // small enough that a real arena change still starts a fresh map.
    var tolerance = Math.max(650, MAP.cell);
    return Math.abs(arena.cx - MAP.arenaCx) <= tolerance &&
      Math.abs(arena.cy - MAP.arenaCy) <= tolerance &&
      Math.abs(arena.r - MAP.arenaR) <= tolerance;
  }

  function mapReset(me, arena, now) {
    var cell = Math.max(420, TUNE.MAP_CELL);
    var span = Math.ceil((arena.r * 2) / cell) + 2;
    var total = span * span;
    MAP.grid = new Uint8Array(total);
    MAP.inside = new Uint8Array(total);
    MAP.cols = span;
    MAP.rows = span;
    MAP.cell = cell;
    MAP.originX = arena.cx - (span * cell) / 2;
    MAP.originY = arena.cy - (span * cell) / 2;
    MAP.arenaCx = arena.cx;
    MAP.arenaCy = arena.cy;
    MAP.arenaR = arena.r;
    MAP.meId = me && me.id !== undefined ? String(me.id) : null;
    MAP.lastSampleAt = 0;
    MAP.lastX = me ? num(me.xx, arena.cx) : arena.cx;
    MAP.lastY = me ? num(me.yy, arena.cy) : arena.cy;
    MAP.visited = 0;
    MAP.insideCount = 0;
    MAP.coverage = 0;
    MAP.samples = 0;
    MAP.target = null;
    MAP.targetAt = 0;
    MAP.heading = null;

    var radius = Math.max(200, arena.r - TUNE.MAP_WALL_PAD);
    var radius2 = radius * radius;
    for (var row = 0; row < span; row++) {
      for (var col = 0; col < span; col++) {
        var x = MAP.originX + (col + 0.5) * cell;
        var y = MAP.originY + (row + 0.5) * cell;
        if (dist2(x, y, arena.cx, arena.cy) <= radius2) {
          MAP.inside[row * span + col] = 1;
          MAP.insideCount++;
        }
      }
    }
    state.coverage = 0;
    state.mapVisited = 0;
    state.mapCells = MAP.insideCount;
    state.mapHeading = null;
    state.mapTarget = null;
    state.mapSamples = 0;
    if (me) mapVisit(me.xx, me.yy);
    if (now !== undefined) MAP.lastSampleAt = now;
  }

  function mapVisit(x, y) {
    if (!MAP.grid || !MAP.inside) return;
    var col = Math.floor((x - MAP.originX) / MAP.cell);
    var row = Math.floor((y - MAP.originY) / MAP.cell);
    if (col < 0 || row < 0 || col >= MAP.cols || row >= MAP.rows) return;
    var key = row * MAP.cols + col;
    if (!MAP.inside[key]) return;
    if (MAP.grid[key] === 0) MAP.visited++;
    if (MAP.grid[key] < 255) MAP.grid[key]++;
  }

  function mapMarkSegment(x0, y0, x1, y1) {
    var dx = x1 - x0;
    var dy = y1 - y0;
    var distance = Math.sqrt(dx * dx + dy * dy);
    // A sample every ~45% of a cell keeps the trail continuous without
    // spending thousands of operations when a boost moves us far.
    var steps = Math.max(1, Math.ceil(distance / (MAP.cell * 0.45)));
    for (var i = 0; i <= steps; i++) {
      var t = i / steps;
      mapVisit(x0 + dx * t, y0 + dy * t);
    }
  }

  function mapSample(me, arena, now) {
    var id = me && me.id !== undefined ? String(me.id) : null;
    if (!MAP.grid || !mapArenaStable(arena) || MAP.meId !== id) {
      mapReset(me, arena, now);
    }
    if (!me) return MAP;
    if (now - MAP.lastSampleAt < TUNE.MAP_SAMPLE_MS) return MAP;
    var x = num(me.xx, arena.cx);
    var y = num(me.yy, arena.cy);
    mapMarkSegment(MAP.lastX, MAP.lastY, x, y);
    MAP.lastX = x;
    MAP.lastY = y;
    MAP.lastSampleAt = now;
    MAP.samples++;
    MAP.coverage = MAP.insideCount > 0 ?
      MAP.visited / Math.max(1, MAP.insideCount) : 0;
    state.coverage = MAP.coverage;
    state.mapVisited = MAP.visited;
    state.mapCells = MAP.insideCount;
    state.mapSamples = MAP.samples;
    return MAP;
  }

  function mapCellCenter(col, row) {
    return {
      x: MAP.originX + (col + 0.5) * MAP.cell,
      y: MAP.originY + (row + 0.5) * MAP.cell
    };
  }

  function mapChooseFrontier(me, arena, now) {
    if (!MAP.grid) return null;
    var target = MAP.target;
    if (target) {
      var td = Math.sqrt(dist2(me.xx, me.yy, target.x, target.y));
      if (td > TUNE.MAP_TARGET_DIST && now - MAP.targetAt < 1800) {
        return {
          x: target.x, y: target.y, heading: MAP.heading,
          distance: td, unvisited: target.unvisited
        };
      }
    }
    if (now - MAP.targetAt < TUNE.MAP_FRONTIER_MS && target) {
      return {
        x: target.x, y: target.y, heading: MAP.heading,
        distance: Math.sqrt(dist2(me.xx, me.yy, target.x, target.y)),
        unvisited: target.unvisited
      };
    }

    var best = null;
    var bestScore = -Infinity;
    var unvisitedLeft = 0;
    for (var row = 0; row < MAP.rows; row++) {
      for (var col = 0; col < MAP.cols; col++) {
        var key = row * MAP.cols + col;
        if (!MAP.inside[key]) continue;
        var visits = MAP.grid[key];
        if (visits === 0) unvisitedLeft++;
        var point = mapCellCenter(col, row);
        var d = Math.sqrt(dist2(me.xx, me.yy, point.x, point.y));
        if (d < 220) continue;
        // Nearest unvisited cell first: this produces a sweep instead of a
        // random walk. Once the map is covered, prefer the least-visited
        // cell far enough away to be a useful new sweep.
        var score;
        if (visits === 0) score = 1000000 - d;
        else score = -visits * 8000 - d;
        if (MAP.heading !== null) {
          var toCell = Math.atan2(point.y - me.yy, point.x - me.xx);
          score += Math.cos(angleDiff(toCell, MAP.heading)) * 120;
        }
        if (score > bestScore) {
          bestScore = score;
          best = point;
          best.unvisited = visits === 0;
        }
      }
    }
    if (!best) {
      MAP.target = null;
      MAP.heading = null;
      state.mapHeading = null;
      state.mapTarget = null;
      return null;
    }
    MAP.target = best;
    MAP.targetAt = now;
    MAP.heading = Math.atan2(best.y - me.yy, best.x - me.xx);
    MAP.target.unvisited = best.unvisited;
    state.mapHeading = MAP.heading;
    state.mapTarget = { x: best.x, y: best.y, unvisited: !!best.unvisited };
    return {
      x: best.x,
      y: best.y,
      heading: MAP.heading,
      distance: Math.sqrt(dist2(me.xx, me.yy, best.x, best.y)),
      unvisited: !!best.unvisited,
      left: unvisitedLeft
    };
  }
  // ---- planner ---------------------------------------------------------
  function angleBlend(a, b, t) {
    t = clamp(t, 0, 1);
    var x = Math.cos(a) * (1 - t) + Math.cos(b) * t;
    var y = Math.sin(a) * (1 - t) + Math.sin(b) * t;
    return Math.atan2(y, x);
  }

  function isTailBait(me, s, selfLen) {
    // Equal-sized chasers are valid bait too. The kill comes from the head
    // behind us hitting our body, so the chaser's size is less important
    // than the fact that it is faster and already committed to our line.
    if (!s || s.sct > selfLen * TUNE.TAIL_BAIT_RATIO) return false;
    var toT = Math.atan2(s.y - me.yy, s.x - me.xx);
    var behind = Math.cos(angleDiff(toT, num(me.ang, 0))) < -0.35;
    var towardUs = Math.cos(angleDiff(s.ang, toT + Math.PI)) > 0.15;
    var selfSpeed = Math.max(TUNE.SPEED_MIN, num(me.sp, 5.5) * TUNE.SPEED_MULT);
    // A slower snake behind us cannot reach the tail. Hold the line only
    // when the chaser can actually catch up; otherwise turn and cut it.
    var canCatch = !!s.boost || num(s.speed, 0) >= selfSpeed * 1.0;
    return behind && towardUs && canCatch;
  }

  function chooseHuntSide(me, target, arena, heads) {
    var centerAng = Math.atan2(arena.cy - me.yy, arena.cx - me.xx);
    function scoreSide(sign) {
      var a = target.ang + sign * Math.PI / 2;
      var score = Math.cos(angleDiff(a, centerAng)) * 0.8;
      for (var i = 0; i < heads.length; i++) {
        var h = heads[i];
        if (String(h.id) === String(target.id)) continue;
        var d = Math.sqrt(dist2(me.xx, me.yy, h.x, h.y));
        if (d > 900) continue;
        var ha = Math.atan2(h.y - me.yy, h.x - me.xx);
        score -= Math.max(0, Math.cos(angleDiff(a, ha))) * (1 - d / 900) * 1.5;
      }
      return score;
    }
    return scoreSide(1) >= scoreSide(-1) ? 1 : -1;
  }

  // Time-to-collision model. This is what stops the trainer from treating
  // every visible head as a reason to flee. A head that is moving away or
  // passing wide is not a threat, even if it is close.
  function assessDanger(me, threats, arena, excludeId) {
    var heads = threats.heads;
    var level = 0;
    var urgent = false;
    var nearest = null;
    var crowd = 0;
    var nearby = 0;
    var chaseThreat = false;
    var selfSpeed = Math.max(TUNE.SPEED_MIN, num(me.sp, 5.5) * TUNE.SPEED_MULT);
    var selfLen = Math.max(0, num(me.sct, 0));
    var selfAng = num(me.ang, 0);
    var svx = Math.cos(selfAng) * selfSpeed;
    var svy = Math.sin(selfAng) * selfSpeed;
    for (var i = 0; i < heads.length; i++) {
      var h = heads[i];
      if (excludeId !== undefined && excludeId !== null && String(h.id) === String(excludeId)) continue;
      var dx = h.x - me.xx;
      var dy = h.y - me.yy;
      var d = Math.sqrt(dx * dx + dy * dy);
      if (!nearest || d < nearest.d) {
        nearest = {
          x: h.x, y: h.y, d: d, ang: h.ang, speed: h.speed,
          sct: h.sct, boost: h.boost, id: h.id
        };
      }
      // A three-length snake near a twenty-length snake is food or a
      // nuisance, not a reason to abandon a hunt. Its head can still kill on
      // contact, but the path planner already treats that as a hard obstacle.
      var tiny = h.sct < selfLen * 0.45;
      if (d < 620 && !tiny) crowd++;
      if (d < 1200 && !tiny) nearby++;
      if (d > TUNE.THREAT_RANGE) continue;
      var nx = dx / Math.max(1, d);
      var ny = dy / Math.max(1, d);
      var evx = Math.cos(h.ang) * h.speed;
      var evy = Math.sin(h.ang) * h.speed;
      var rvx = evx - svx;
      var rvy = evy - svy;
      var dot = nx * rvx + ny * rvy;
      var closing = -dot;
      var cpa = d;
      var ttc = Infinity;
      var rel2 = rvx * rvx + rvy * rvy;
      if (rel2 > 1) {
        cpa = Math.sqrt(Math.max(0, d * d - dot * dot));
        if (closing > 10) ttc = d / closing;
      }
      var t = 0;
      if (closing > 15 && ttc < 1.35) {
        t += ((1.35 - ttc) / 1.35) * clamp(1 - cpa / 520, 0, 1);
      }
      if (d < 260) t += ((260 - d) / 260) * 0.55;
      // A faster snake sitting behind us is a real threat even when the
      // instantaneous closing speed is low: it can follow and eventually
      // catch up. React before it is already on our tail.
      var toEnemy = Math.atan2(dy, dx);
      var behind = Math.cos(angleDiff(toEnemy, selfAng)) < -0.25;
      var towardUs = Math.cos(angleDiff(h.ang, toEnemy + Math.PI)) > 0.15;
      // A much larger snake that is closing or boosting nearby is an
      // existential threat even while it is still outside head-on range.
      // React before it is close enough to trap the player against a second
      // body; the old model only counted near heads and late time-to-collision.
      if (d < 1200 && h.sct > selfLen * 1.3 &&
          h.speed > selfSpeed * 1.1 && towardUs) {
        var bigThreat = (1 - d / 1200) * 0.85;
        if (h.boost) bigThreat *= 1.15;
        if (bigThreat > t) t = bigThreat;
      }
      if (behind && towardUs && !tiny && h.speed > selfSpeed * 1.03 && d < 1000) {
        chaseThreat = true;
        var catchT = d / Math.max(1, h.speed - selfSpeed);
        var chase = clamp(1 - catchT / 30, 0, 1) * 0.55 +
          clamp(1 - d / 1000, 0, 1) * 0.25;
        if (chase > t) t = chase;
      }
      if (h.boost) t *= 1.3;
      if (tiny) t *= 0.45;
      if (h.sct > selfLen * 1.15) t *= 1.12;
      if (t > level) level = t;
      if (t > 0.62) urgent = true;
      if (closing > 30 && cpa < 80 && ttc < 0.95 && !tiny) urgent = true;
      if (d < (tiny ? 95 : 130)) urgent = true;
    }
    if (crowd > 3) level += (crowd - 3) * 0.12;
    if (crowd > 6) urgent = true;
    if (nearby > 2) level += (nearby - 2) * 0.09;
    if (nearby > 6) urgent = true;
    var wd = Math.sqrt(dist2(me.xx, me.yy, arena.cx, arena.cy));
    var wall = arena.r - wd;
    if (wall < TUNE.WALL_MARGIN + 200) {
      level += ((TUNE.WALL_MARGIN + 200 - wall) / (TUNE.WALL_MARGIN + 200)) * 0.55;
    }
    if (wall < TUNE.WALL_MARGIN) urgent = true;
    return {
      level: clamp(level, 0, 1.5), urgent: urgent, nearest: nearest,
      crowd: crowd, nearby: nearby, wall: wall, chase: chaseThreat
    };
  }

  // Pick the least crowded sector around the player. This is not a panic
  // turn: it is what stops a short snake from being herded through a pack of
  // larger snakes for the whole run. Food and hunting still win when the
  // local area is calm, because the bias only scales with nearby threat
  // density.
  function chooseOpenHeading(me, threats, arena, excludeId) {
    var heads = threats.heads;
    var selfLen = num(me.sct, 0);
    var best = null;
    var bestScore = -Infinity;
    for (var i = 0; i < 24; i++) {
      var a = (i * TAU) / 24;
      var score = 0;
      for (var j = 0; j < heads.length; j++) {
        var h = heads[j];
        if (excludeId !== undefined && excludeId !== null && String(h.id) === String(excludeId)) continue;
        var d = Math.sqrt(dist2(me.xx, me.yy, h.x, h.y));
        if (d > TUNE.OPEN_RANGE) continue;
        var toH = Math.atan2(h.y - me.yy, h.x - me.xx);
        var align = Math.cos(angleDiff(a, toH));
        if (align <= 0) continue;
        var weight = 1 - d / TUNE.OPEN_RANGE;
        var size = h.sct > selfLen * 1.15 ? 2.2 : (h.sct > selfLen * 0.85 ? 1.5 : 1);
        score -= align * align * weight * size * (h.boost ? 1.25 : 1) * 10;
      }
      var ex = me.xx + Math.cos(a) * 600;
      var ey = me.yy + Math.sin(a) * 600;
      var wall = arena.r - Math.sqrt(dist2(ex, ey, arena.cx, arena.cy)) - TUNE.WALL_MARGIN - 100;
      if (wall < 0) score += wall * 0.8;
      score += Math.cos(angleDiff(a, num(me.ang, 0))) * 2;
      if (!best || score > bestScore) {
        best = a;
        bestScore = score;
      }
    }
    return best;
  }

  function selectHuntTarget(me, threats, arena, now) {
    var selfLen = Math.max(0, num(me.sct, 0));
    if (selfLen < TUNE.HUNT_MIN_LEN) {
      state.huntTargetId = null;
      state.huntTarget = null;
      return null;
    }
    var selfSpeed = Math.max(TUNE.SPEED_MIN, num(me.sp, 5.5) * TUNE.SPEED_MULT);
    var byId = {};
    var i;
    for (i = 0; i < threats.snakes.length; i++) {
      byId[threats.snakes[i].id] = threats.snakes[i];
    }
    var current = state.huntTargetId ? byId[String(state.huntTargetId)] : null;
    var currentCooling = current && state.huntCooldownId &&
      String(state.huntCooldownId) === String(current.id) &&
      now < state.huntCooldownUntil;
    if (current && !currentCooling && now < state.huntUntil &&
        current.d < TUNE.HUNT_MAX_DIST * 1.3 &&
        current.sct <= selfLen * TUNE.HUNT_MAX_RATIO) {
      var currentToT = Math.atan2(current.y - me.yy, current.x - me.xx);
      var currentAway = Math.cos(angleDiff(current.ang, currentToT));
      var currentTail = isTailBait(me, current, selfLen);
      // A target that boosts or turns into a faster runner is no longer a
      // kill; it is a chase that drags the trainer across the map. Drop the
      // lock before that happens, not after thirty seconds of pursuit. A
      // smaller snake boosting up our tail is the exception: it is running
      // into the body behind us, not away from it.
      var uncatchable = (!currentTail && current.boost && current.d > 200) ||
        (currentAway > 0.55 && current.speed >= selfSpeed * 0.98);
      if (!uncatchable) {
        state.huntTarget = current;
        return current;
      }
    }

    var aggression = clamp(num(TUNE.AGGRESSION, 1), 0, 2);
    // Peer-sized prey is now fair game when it is slow or crossing. A snake
    // longer than the player is still rejected, and a head-on peer still
    // triggers the close-range bailout. The extra aggression goes into range,
    // lock time and body-trap commitment rather than blind head-on ramming.
    var maxRatio = Math.min(1, TUNE.HUNT_MAX_RATIO + (aggression - 1) * 0.12);
    var maxDist = TUNE.HUNT_MAX_DIST * (0.85 + aggression * 0.15);
    var maxCrowd = TUNE.HUNT_MAX_CROWD + (aggression > 1.5 ? 1 : 0);
    var best = null;
    for (i = 0; i < threats.snakes.length; i++) {
      var s = threats.snakes[i];
      // A target that just forced us to bail out at head-contact range gets
      // a short cooldown. Reacquiring it immediately made the trainer turn
      // straight back into the body it had just escaped.
      if (state.huntCooldownId && now < state.huntCooldownUntil &&
          String(state.huntCooldownId) === String(s.id)) continue;
      if (s.sct < 4 || s.sct > selfLen * maxRatio) continue;
      if (s.d < TUNE.HUNT_MIN_DIST || s.d > maxDist) continue;
      var tailBait = isTailBait(me, s, selfLen);
      if (s.boost && s.d > 260 && !tailBait) continue;
      var crowd = 0;
      for (var k = 0; k < threats.heads.length; k++) {
        var h = threats.heads[k];
        if (String(h.id) === s.id) continue;
        if (dist2(h.x, h.y, s.x, s.y) < TUNE.HUNT_CROWD_RADIUS * TUNE.HUNT_CROWD_RADIUS) crowd++;
      }
      if (crowd > maxCrowd) continue;
      var targetWall = arena.r - Math.sqrt(dist2(s.x, s.y, arena.cx, arena.cy));
      if (targetWall < 360) continue;
      var toTarget = Math.atan2(s.y - me.yy, s.x - me.xx);
      var away = Math.cos(angleDiff(s.ang, toTarget));
      // A snake running directly away at our speed or faster cannot be
      // caught without giving up the farming line, and following it drags
      // the trainer across the map for nothing. Slower runners and crossing
      // snakes stay on the list; those are the catchable kills.
      if (away > 0.55 && s.speed >= selfSpeed * 0.98) continue;
      var ratio = s.sct / Math.max(1, selfLen);
      var score = 50 + s.sct * 1.4 + (maxDist - s.d) * 0.045 -
        ratio * 28 - crowd * 26 - (s.boost && !tailBait ? 35 : 0);
      if (tailBait) score += 18;
      score += Math.cos(angleDiff(toTarget, me.ang)) * 10;
      score *= 0.75 + aggression * 0.25;
      if (!best || score > best.score) {
        best = {
          id: s.id, head: s.head, d: s.d, sct: s.sct, sc: s.sc,
          speed: s.speed, boost: s.boost, x: s.x, y: s.y, ang: s.ang,
          r: s.head.r, s: s.s, score: score
        };
      }
    }
    if (best) {
      state.huntTargetId = best.id;
      state.huntUntil = now + TUNE.HUNT_LOCK_MS;
      state.huntTarget = best;
      return best;
    }
    state.huntTargetId = null;
    state.huntTarget = null;
    return null;
  }

  // ---- feeding value ---------------------------------------------------
  // Slither's food is not uniformly valuable. A line of small pellets at the
  // edge of the current path is usually a better farm than one isolated large
  // pellet behind the player, and a corpse cluster is better still. The world
  // collector has already applied size/corpse weight; this pass adds a local
  // density term without turning feeding into an O(n^2) scan.
  function enrichFoodDensity(foods) {
    if (!foods || foods.length < 2) return foods;
    var cell = TUNE.FOOD_CLUSTER_RADIUS;
    var cell2 = cell * cell;
    var buckets = {};
    var i;
    for (i = 0; i < foods.length; i++) {
      var f = foods[i];
      var cx = Math.floor(f.x / cell);
      var cy = Math.floor(f.y / cell);
      var key = cx + ':' + cy;
      if (!buckets[key]) buckets[key] = [];
      buckets[key].push(f);
    }
    for (i = 0; i < foods.length; i++) {
      var food = foods[i];
      var bx = Math.floor(food.x / cell);
      var by = Math.floor(food.y / cell);
      var count = 0;
      var mass = 0;
      for (var ox = -1; ox <= 1; ox++) {
        for (var oy = -1; oy <= 1; oy++) {
          var bucket = buckets[(bx + ox) + ':' + (by + oy)];
          if (!bucket) continue;
          for (var j = 0; j < bucket.length; j++) {
            var other = bucket[j];
            if (other === food) continue;
            if (dist2(food.x, food.y, other.x, other.y) > cell2) continue;
            count++;
            mass += other.sz;
          }
        }
      }
      food.density = count;
      food.clusterMass = mass;
      var densityBonus = Math.min(
        2.5,
        count * TUNE.FOOD_CLUSTER_BONUS + Math.min(1, mass / 140) * 0.30
      );
      food.w *= 1 + densityBonus;
    }
    return foods;
  }
  function evaluatePath(me, targetHeading, ctx) {
    var steps = TUNE.STEPS;
    var dt = TUNE.HORIZON / steps;
    var lagSteps = (ctx.emergency ? TUNE.EMERGENCY_LAG : TUNE.CONTROL_LAG) / dt;
    var turnRate = TUNE.TURN_RATE *
      clamp(num(me.scang, 1), 0.13, 1.2) *
      clamp(num(me.spang, 1), 0.7, 1.25);
    var maxTurn = turnRate * dt;
    var startAng = num(me.ang, 0);
    var preAng = num(me.eang, state.heading);
    var x = num(me.xx, 0);
    var y = num(me.yy, 0);
    var h = startAng;
    var minClear = 999;
    var minWall = 999;
    var score = 0;
    var path = [];
    var obstacles = ctx.obstacles;
    var heads = ctx.heads;
    var arena = ctx.arena;
    var selfR = ctx.selfR;
    var safety = ctx.safety;
    var speed = ctx.speed;
    var i;
    var j;

    for (i = 1; i <= steps; i++) {
      var desired = (i <= lagSteps) ? preAng : targetHeading;
      h += clamp(angleDiff(desired, h), -maxTurn, maxTurn);
      x += Math.cos(h) * speed * dt;
      y += Math.sin(h) * speed * dt;
      path.push(x, y);
      var early = 1 - ((i - 1) / steps) * 0.55;

      for (j = 0; j < obstacles.length; j++) {
        var o = obstacles[j];
        var dx = x - o.x;
        var dy = y - o.y;
        var rr = o.r + selfR + safety;
        var clear = Math.sqrt(dx * dx + dy * dy) - rr;
        if (clear < minClear) minClear = clear;
        if (clear < 0) score += clear * 70 * early;
        else {
          var ow = o.hunt ? 0.30 : 1;
          var clearCap = o.hunt ? TUNE.HUNT_CLEAR_CAP : 150;
          score += Math.min(clear, clearCap) * 2.1 * ow * early;
        }
        // A hunt must not buy a cut with a scrape. The capped reward above
        // keeps target avoidance from dominating, but below the normal
        // danger margin the target becomes a hard safety constraint again.
        if (o.hunt && clear < TUNE.DANGER_CLEAR) {
          score -= (TUNE.DANGER_CLEAR - clear) * 220 * early;
        }
      }

      // Moving heads are predicted separately. Fixed ghost dots create
      // holes between samples; a continuous time-to-collision capsule is
      // much more reliable for dodging and for cutting across a nose.
      for (j = 0; j < heads.length; j++) {
        var hd = heads[j];
        var t = i * dt;
        // Predict only the next fraction of a second. Extrapolating a
        // chasing head across the whole rollout makes every escape path
        // look doomed and causes the trainer to turn into the chaser.
        var predT = Math.min(t, TUNE.HEAD_PREDICT);
        var ha = hd.ang;
        if (hd.d < 900 && predT > 0.05) {
          var toMe = Math.atan2(me.yy - hd.y, me.xx - hd.x);
          var headTurn = hd.hunt ? TUNE.HUNT_HEAD_TURN : TUNE.HEAD_TURN_RATE;
          ha += clamp(angleDiff(toMe, hd.ang),
            -headTurn * predT, headTurn * predT);
        }
        var hx = hd.x + Math.cos(ha) * hd.speed * predT;
        var hy = hd.y + Math.sin(ha) * hd.speed * predT;
        var hClear = Math.sqrt(dist2(x, y, hx, hy)) - (hd.r + selfR + safety);
        if (hClear < minClear) minClear = hClear;
        if (hClear < 0) score += hClear * 80 * early;
        else {
          var hw = hd.hunt ? 0.55 : TUNE.HEAD_WEIGHT;
          var hCap = hd.hunt ? TUNE.HUNT_CLEAR_CAP : 140;
          score += Math.min(hClear, hCap) * hw * early;
        }
        if (hd.hunt && hClear < TUNE.DANGER_CLEAR) {
          score -= (TUNE.DANGER_CLEAR - hClear) * 160 * early;
        }
      }

      var wd = Math.sqrt(dist2(x, y, arena.cx, arena.cy));
      var wall = arena.r - wd - TUNE.WALL_MARGIN - safety;
      if (wall < minWall) minWall = wall;
      if (wall < 0) score += wall * 60 * early;
      else score += Math.min(wall, 260) * 0.35 * early;

      // Do not let the rollout coil back through the path it just made.
      if (me.sct >= 8) {
        var selfFutureR = selfR * 2 + 10;
        for (var q = 0; q + 1 < path.length - 8; q += 2) {
          var selfD = Math.sqrt(dist2(x, y, path[q], path[q + 1]));
          if (selfD < selfFutureR) score += (selfD - selfFutureR) * 140 * early;
        }
      }
    }

    var foodScore = 0;
    if (ctx.foods.length && TUNE.FOOD_PULL > 0) {
      for (var p = 0; p + 1 < path.length; p += 2) {
        var px = path[p];
        var py = path[p + 1];
        var decay = 1.2 - 0.6 * (p / path.length);
        for (var f = 0; f < ctx.foods.length; f++) {
          var food = ctx.foods[f];
          var fd2 = dist2(px, py, food.x, food.y);
          if (fd2 < TUNE.FOOD_REACH * TUNE.FOOD_REACH) {
            var fd = Math.sqrt(fd2);
            foodScore += food.w * (1 - fd / TUNE.FOOD_REACH) * decay;
          }
        }
      }
      foodScore *= TUNE.FOOD_PULL;
      var foodScale = ctx.huntTarget ? TUNE.HUNT_FOOD_SCALE : 1;
      // Do not trade a safe escape line for a pellet. During an urgent dodge
      // food has almost no vote; otherwise a ring of food can pull the snake
      // back across the nose it is trying to leave.
      if (ctx.escape) foodScale *= 0.06;
      score += foodScore * TUNE.FOOD_WEIGHT * foodScale;

      // A lane bonus makes distant food visible to the planner instead of
      // only rewarding food that happens to be within reach of the rollout.
      var lane = 0;
      for (var lf = 0; lf < ctx.foods.length; lf++) {
        var lfood = ctx.foods[lf];
        var lfd = Math.sqrt(lfood.d2);
        if (lfd >= TUNE.FOOD_RANGE) continue;
        var la = Math.atan2(lfood.y - me.yy, lfood.x - me.xx);
        var align = Math.cos(angleDiff(targetHeading, la));
        if (align > 0.2) lane += lfood.w * align * (1 - lfd / TUNE.FOOD_RANGE);
      }
      lane *= TUNE.FOOD_PULL;
      score += lane * TUNE.FOOD_LANE_WEIGHT * foodScale;
      foodScore += lane;
    }

    var huntScore = 0;
    var ht = ctx.huntTarget;
    if (ht && ctx.aggression > 0) {
      var htX = ht.x;
      var htY = ht.y;
      var htAng = ht.ang;
      var htSpeed = ht.speed;
      var td = Math.max(1, ht.d);
      var toT = Math.atan2(htY - me.yy, htX - me.xx);
      var standoff = clamp(TUNE.HUNT_STANDOFF + ht.sct * 1.6, 100, 210);
      var desiredHunt;
      if (ctx.maneuver === 'bait') {
        // Hold the current line. A smaller snake chasing our tail dies on the
        // body already behind us; turning across its nose moves that body out
        // of its path and turns a free kill into another close miss.
        desiredHunt = startAng;
      } else if (ctx.maneuver === 'cut') {
        desiredHunt = htAng + ctx.huntSide * Math.PI / 2;
        desiredHunt = angleBlend(desiredHunt, toT, clamp((td - 260) / 600, 0, 0.45));
      } else if (ctx.maneuver === 'chase') {
        // A slower snake running away leaves its body directly in our path.
        // Aim for a lead point beside its nose so we overtake alongside it
        // instead of rear-ending its tail, then cut across when we are ahead.
        var chaseLead = clamp(td / Math.max(180, ctx.speed + htSpeed), 0.25, 1.6);
        var sideOff = ht.r + selfR + safety + 30;
        // Close to a fleeing snake, the normal standoff is too narrow to
        // clear its tail. Open the flank so a boost can actually overtake.
        if (td < 420) sideOff *= 1.5;
        var chaseX = htX + Math.cos(htAng) * htSpeed * chaseLead -
          Math.sin(htAng) * sideOff * ctx.huntSide;
        var chaseY = htY + Math.sin(htAng) * htSpeed * chaseLead +
          Math.cos(htAng) * sideOff * ctx.huntSide;
        desiredHunt = Math.atan2(chaseY - me.yy, chaseX - me.xx);
      } else if (ctx.maneuver === 'coil') {
        var ux = Math.cos(toT);
        var uy = Math.sin(toT);
        var tx = -uy * ctx.huntSide;
        var ty = ux * ctx.huntSide;
        var radial = clamp((td - standoff) / 240, -0.9, 1.0);
        desiredHunt = Math.atan2(ty + uy * radial * 1.15, tx + ux * radial * 1.15);
      } else {
        var leadT = clamp(td / Math.max(180, ctx.speed + htSpeed), 0.2, 1.1);
        var leadX = htX + Math.cos(htAng) * htSpeed * leadT;
        var leadY = htY + Math.sin(htAng) * htSpeed * leadT;
        desiredHunt = Math.atan2(leadY - me.yy, leadX - me.xx);
      }
      var huntAlign = Math.cos(angleDiff(targetHeading, desiredHunt));
      var huntBonus = ctx.maneuver === 'chase' ? TUNE.CHASE_BONUS : TUNE.HUNT_BONUS;
      huntScore += huntAlign * huntBonus * ctx.aggression;

      if (ctx.maneuver !== 'bait') {
        var endX = path[path.length - 2];
        var endY = path[path.length - 1];
        var endD = Math.sqrt(dist2(endX, endY, htX, htY));
        if (endD > standoff) {
          huntScore += clamp(1 - (endD - standoff) / 520, 0, 1) * 22 * ctx.aggression;
        } else if (endD < standoff * 0.7) {
          huntScore -= (standoff * 0.7 - endD) * 0.9 * ctx.aggression;
        }
      }

      // Body-trap model: the target dies if its head reaches our body.
      // Our head must stay clear, but our trailing body is a weapon.
      var hitR = ht.sc * TUNE.BODY_HALF + selfR + 8;
      var trap = 0;
      for (var tt = 0.2; tt <= 1.3; tt += 0.22) {
        var px = htX + Math.cos(htAng) * htSpeed * tt;
        var py = htY + Math.sin(htAng) * htSpeed * tt;
        var minD = 999;
        for (var q = 0; q < ctx.selfBody.length; q++) {
          var sd = Math.sqrt(dist2(px, py, ctx.selfBody[q].x, ctx.selfBody[q].y));
          if (sd < minD) minD = sd;
        }
        for (var qp = 0; qp + 1 < path.length; qp += 2) {
          var pd = Math.sqrt(dist2(px, py, path[qp], path[qp + 1]));
          if (pd < minD) minD = pd;
        }
        if (minD < hitR) trap += 1;
        else if (minD < hitR + 90) trap += 1 - (minD - hitR) / 90;
      }
      huntScore += trap * TUNE.HUNT_BODY_BONUS * ctx.aggression;
      score += huntScore;
    }

    // If there is a real threat, bias toward the escape vector. Otherwise
    // the trainer is free to farm or hunt instead of running constantly.
    if (ctx.escape && ctx.nearest) {
      var away = ctx.evadeHeading;
      if (away === null || away === undefined) {
        away = Math.atan2(me.yy - ctx.nearest.y, me.xx - ctx.nearest.x);
      }
      var escapeWeight = TUNE.ESCAPE_BIAS * clamp(num(ctx.danger && ctx.danger.level, 0), 0, 1);
      score += Math.cos(angleDiff(targetHeading, away)) * escapeWeight;
    }
    if (ctx.openHeading !== null && ctx.openHeading !== undefined && ctx.openWeight > 0) {
      score += Math.cos(angleDiff(targetHeading, ctx.openHeading)) *
        TUNE.OPEN_BIAS * ctx.openWeight;
    }
    if (ctx.mapHeading !== null && ctx.mapHeading !== undefined &&
        !ctx.huntTarget && !ctx.escape && ctx.mapWeight > 0) {
      score += Math.cos(angleDiff(targetHeading, ctx.mapHeading)) *
        TUNE.MAP_BIAS * ctx.mapWeight;
    }
    if (ctx.danger && ctx.danger.wall < TUNE.WALL_MARGIN + 220) {
      var toCenter = Math.atan2(arena.cy - me.yy, arena.cx - me.xx);
      score += Math.cos(angleDiff(targetHeading, toCenter)) * 14;
    }

    // Prefer continuing in roughly the current direction. This is what
    // stops the planner from oscillating between two equally safe paths.
    score += Math.cos(angleDiff(targetHeading, startAng)) * 4;
    score += Math.cos(angleDiff(targetHeading, state.heading)) * TUNE.PREV_BONUS;

    if (minClear >= 0 && minWall >= 0) score += TUNE.SAFE_BONUS;
    else score -= TUNE.UNSAFE_PENALTY;

    return {
      score: score,
      minClear: minClear,
      minWall: minWall,
      foodScore: foodScore,
      huntScore: huntScore,
      path: path
    };
  }

  function boostPathSafe(me, heading, ctx) {
    // Every boost gate evaluates the chosen line at normal speed. Re-run the
    // winner at boost speed before spending a burst, because a turn that is
    // safe at base speed can put the head inside a body at 430 units/s. A
    // boost is never a substitute for a bailout in an already-overlapping
    // line.
    var base = ctx.speed;
    ctx.speed = TUNE.BOOST_SPEED;
    var res = evaluatePath(me, heading, ctx);
    ctx.speed = base;
    return res.minClear >= 0 && res.minWall > 60;
  }

  function nearestHead(me, heads) {
    var best = null;
    for (var i = 0; i < heads.length; i++) {
      var h = heads[i];
      var d = Math.sqrt(dist2(me.xx, me.yy, h.x, h.y));
      if (!best || d < best.d) best = { x: h.x, y: h.y, d: d };
    }
    return best;
  }

  function choosePlan(me, threats, selfBody, foods, arena, now) {
    var selfR = snakeRadius(me);
    var safety = TUNE.SAFETY;
    var baseSpeed = Math.max(TUNE.SPEED_MIN, num(me.sp, 5.5) * TUNE.SPEED_MULT);
    var speed = state.boost ? TUNE.BOOST_SPEED : baseSpeed;
    var base = num(me.ang, state.heading);
    var prev = isFinite(state.heading) ? state.heading : base;
    var candidates = [];
    var i;

    // Previous-tick clearance is a useful early warning that the current
    // lane is only just clear. A little hysteresis keeps the trainer from
    // flipping back into a corpse pocket the instant one frame looks safe.
    if (state.clearance !== null && state.clearance < TUNE.BODY_CAUTION) {
      state.bodyCautionUntil = now + TUNE.BODY_CAUTION_MS;
    }
    var bodyCautionRaw = now < state.bodyCautionUntil;

    var danger = assessDanger(me, threats, arena);
    state.danger = danger.level;
    state.nearest = danger.nearest;
    if (state.corpse && now >= state.corpse.until) state.corpse = null;
    detectCorpse(foods, now);
    // Keep the coarse map warm every tick, even while hunting. The frontier
    // heading only votes when the local area is calm and no target/feast is
    // active; otherwise it is just instrumentation.
    mapSample(me, arena, now);
    var mapInfo = mapChooseFrontier(me, arena, now);

    var target = selectHuntTarget(me, threats, arena, now);
    var selfLen = Math.max(0, num(me.sct, 0));
    var tailBait = target ? isTailBait(me, target, selfLen) : false;
    if (target) {
      var targetToMe = Math.atan2(me.yy - target.y, me.xx - target.x);
      var targetAtUs = Math.cos(angleDiff(target.ang, targetToMe)) > 0.1;
      var targetToward = target.speed *
        Math.cos(angleDiff(target.ang, targetToMe));
      var closingAtUs = targetAtUs && targetToward > Math.max(40, baseSpeed * 0.15);
      var peerTarget = target.sct >= Math.max(16, selfLen * 0.75);
      var fastPeer = target.sct >= Math.max(5, selfLen * TUNE.PEER_BAIL_RATIO) &&
        target.speed >= baseSpeed * 0.92;
      var bailMargin = closingAtUs ?
        (fastPeer ? TUNE.PEER_BAIL_MARGIN :
          (target.boost ? TUNE.BOOST_BAIL_MARGIN : 70)) : 70;
      if (!tailBait &&
          target.d < selfR + snakeRadius(target) + bailMargin &&
          (peerTarget || fastPeer || target.boost)) {
        // Head-to-head at this range is a coin flip: our head can touch the
        // target body just as easily as its head can touch ours. Bail out,
        // let the target run into the body behind us, and do not reacquire it
        // for a moment. A genuinely tiny snake has a short body and cannot
        // cover the same distance, so the close cut is still worth taking.
        // A peer that is closing toward us at near our speed is not tiny:
        // bail while there is still time for the planner to leave its line
        // instead of waiting for the 70-unit contact margin. This is the live
        // peer head-on that killed early runs while it was still nominally
        // hunting.
        state.huntCooldownId = String(target.id);
        state.huntCooldownUntil = now + 1600;
        target = null;
        state.huntTarget = null;
        state.huntTargetId = null;
        state.boostUntil = 0;
      }
    }
    var modeDanger = danger;
    if (target) {
      // Ignore the target itself when deciding whether hunting is safe.
      // Otherwise an incoming smaller snake would always look like danger,
      // and the trainer would flee instead of cutting across its nose.
      modeDanger = assessDanger(me, threats, arena, target.id);
      var keepSmall = target.sct < selfLen * 0.65 && target.d < 380;
      if ((modeDanger.urgent || modeDanger.level > 0.58) && !keepSmall) {
        target = null;
        state.huntTarget = null;
        state.huntTargetId = null;
      } else {
        var toT = Math.atan2(target.y - me.yy, target.x - me.xx);
        var facing = Math.cos(angleDiff(target.ang, toT));
        var along = (target.x - me.xx) * Math.cos(target.ang) +
          (target.y - me.yy) * Math.sin(target.ang);
        if (target.d < 340 && along < -30) target.maneuver = 'cut';
        else if (target.d < 420 && facing < -0.1) target.maneuver = 'cut';
        else if (target.d < 240 && facing > 0.4) target.maneuver = 'cut';
        else if (facing > 0.3) target.maneuver = 'chase';
        else if (target.d < 460) {
          // A slower target cannot outrun the cut; circling it with coil
          // only burns time. Equal or faster prey is the case where the
          // tangent coil actually helps bring the body around.
          target.maneuver = target.speed < baseSpeed * 0.95 ? 'cut' : 'coil';
        } else target.maneuver = 'hunt';
        if (tailBait) target.maneuver = 'bait';
        target.huntSide = chooseHuntSide(me, target, arena, threats.heads);
        var fromTarget = Math.atan2(me.yy - target.y, me.xx - target.x);
        var lateral = Math.sin(angleDiff(fromTarget, target.ang));
        if (target.maneuver === 'chase') {
          // Approach from the side we are already on. Aiming across the
          // target's body makes the planner treat its own tail as a wall and
          // settle into a parallel chase that never closes the distance.
          if (Math.abs(lateral) > 0.15) target.huntSide = lateral > 0 ? 1 : -1;
        } else if (target.maneuver === 'cut' && Math.abs(lateral) > 0.15) {
          // Cross toward the target's path, not away from it.
          target.huntSide = lateral > 0 ? -1 : 1;
        }
        state.huntTarget = target;
      }
    }
    if (modeDanger.chase) state.chaseUntil = now + 1600;
    var chaseActive = now < state.chaseUntil;
    if (chaseActive) {
      // A small target can be finished quickly, but only when the snake
      // chasing us is still far away. Ignoring a close chaser to chase a
      // minnow is how a short run turns into a death.
      var chaser = modeDanger.nearest || danger.nearest;
      var committedSmall = target && target.sct < selfLen * 0.7 &&
        target.d < 320 && (!chaser || chaser.d > 650);
      if (!committedSmall) {
        modeDanger.level = Math.max(modeDanger.level, 0.62);
        if (target) {
          target = null;
          state.huntTarget = null;
          state.huntTargetId = null;
        }
      }
    }

    // Body caution is for farming/feasting, not for an active hunt. A close
    // cut routinely sits inside the 30-unit scrape band; forcing escape mode
    // there would turn every committed kill into a stalemate. The hunt's own
    // close-clearance bailout remains in force below.
    var bodyCaution = !target && bodyCautionRaw;

    var targetKey = target ? String(target.id) : null;
    var bodyPoints = buildBodyPoints(threats, targetKey);
    threats.bodyPoints = bodyPoints;
    for (i = 0; i < threats.points.length; i++) {
      threats.points[i].hunt = !!targetKey && String(threats.points[i].id) === targetKey;
    }
    for (i = 0; i < bodyPoints.length; i++) {
      bodyPoints[i].hunt = !!targetKey && String(bodyPoints[i].id) === targetKey;
    }
    for (i = 0; i < threats.heads.length; i++) {
      threats.heads[i].hunt = !!targetKey && String(threats.heads[i].id) === targetKey;
    }

    var evadeHeading = null;
    if (modeDanger.nearest && (modeDanger.urgent || modeDanger.level > 0.55)) {
      var near = modeDanger.nearest;
      var nearId = String(near.id);
      var needNew = state.escapeHeading === null || now >= state.escapeUntil ||
        state.escapeThreatId !== nearId;
      if (needNew) {
        var away = Math.atan2(me.yy - near.y, me.xx - near.x);
        // A single nearest-head escape can run straight into the second
        // snake that is closing from another side. Use a weighted flee vector
        // from every non-target head, with boosted and larger heads counting
        // more, then use the nearest head only for the head-on side choice.
        var ax = 0;
        var ay = 0;
        var aw = 0;
        for (i = 0; i < threats.heads.length; i++) {
          var fh = threats.heads[i];
          if (targetKey && String(fh.id) === targetKey) continue;
          var fd = Math.sqrt(dist2(me.xx, me.yy, fh.x, fh.y));
          if (fd < 1 || fd > TUNE.THREAT_RANGE) continue;
          var fw = 1 / (80 + fd);
          if (fh.boost) fw *= 1.45;
          if (fh.sct > selfLen * 1.2) fw *= 1.25;
          ax += ((me.xx - fh.x) / fd) * fw;
          ay += ((me.yy - fh.y) / fd) * fw;
          aw += fw;
        }
        if (aw > 0.001) away = Math.atan2(ay, ax);
        var toCenter = Math.atan2(arena.cy - me.yy, arena.cx - me.xx);
        var left = away + Math.PI / 2;
        var right = away - Math.PI / 2;
        var centerSide = Math.cos(angleDiff(left, toCenter)) >= Math.cos(angleDiff(right, toCenter)) ? 1 : -1;
        var enemyFromMe = Math.atan2(near.y - me.yy, near.x - me.xx);
        var lateral = Math.sin(angleDiff(enemyFromMe, base));
        var side = Math.abs(lateral) > 0.2 ? (lateral > 0 ? -1 : 1) : centerSide;
        var isBehind = Math.cos(angleDiff(enemyFromMe, base)) < -0.2;
        // If the enemy nose is coming at us, running straight away keeps us
        // inside its line and lets a faster snake close the gap. Step across
        // its nose instead. The side pick keeps the dodge away from the wall
        // and from a second head where possible.
        var enemyAtUs = Math.cos(angleDiff(near.ang, enemyFromMe + Math.PI));
        var headOn = enemyAtUs > 0.25 && near.d < 900;
        // A head-on escape must leave the enemy's line, not orbit its nose.
        // Lock a perpendicular world heading for long enough to actually
        // break away; recomputing "away" every second just circles the head
        // while the faster snake turns inside the loop. In a crowd, shorten
        // the lock so the flee vector can follow the nearest opening.
        var escapeAngle = away;
        if (isBehind) {
          escapeAngle = away + side * 0.95;
        } else if (headOn) {
          var perpA = near.ang + Math.PI / 2;
          var perpB = near.ang - Math.PI / 2;
          escapeAngle = Math.cos(angleDiff(perpA, away)) >=
            Math.cos(angleDiff(perpB, away)) ? perpA : perpB;
        }
        state.escapeHeading = escapeAngle;
        state.escapeThreatId = nearId;
        state.escapeUntil = now +
          (headOn ? 1800 : (modeDanger.nearby > 3 ? 650 : 1100));
      }
      evadeHeading = state.escapeHeading;
    } else {
      state.escapeHeading = null;
      state.escapeThreatId = null;
      state.escapeUntil = 0;
    }

    var openHeading = null;
    var openWeight = 0;
    if (threats.heads.length > 1) {
      if (state.migrateHeading === null || now >= state.migrateUntil) {
        state.migrateHeading = chooseOpenHeading(me, threats, arena, target ? target.id : null);
        state.migrateUntil = now + TUNE.OPEN_COMMIT_MS;
      }
      openHeading = state.migrateHeading;
      var nearbyHeads = 0;
      for (i = 0; i < threats.heads.length; i++) {
        if (dist2(me.xx, me.yy, threats.heads[i].x, threats.heads[i].y) < 1200 * 1200) {
          nearbyHeads++;
        }
      }
      openWeight = nearbyHeads <= 1 ? 0 :
        clamp(0.04 + (nearbyHeads - 1) * 0.18 + danger.level * 0.35, 0, 1);
      if (target) openWeight *= 0.3;
      if (modeDanger.urgent) openWeight *= modeDanger.crowd > 2 ? 0.65 : 0.2;
    } else {
      state.migrateHeading = null;
      state.migrateUntil = 0;
    }

    var mapWeight = 0;
    if (mapInfo && !target && !state.corpse &&
        TUNE.EXPLORE > 0 && !modeDanger.urgent &&
        modeDanger.level <= 0.55) {
      var nearFood = 0;
      for (i = 0; i < foods.length; i++) {
        if (foods[i].d2 < 650 * 650) nearFood++;
      }
      // A dense local farm is already the best use of time. The frontier
      // becomes a real vote only when the nearby field is thin.
      mapWeight = TUNE.EXPLORE *
        clamp(0.9 - nearFood * 0.02, 0.25, 0.9);
    }

    var ctx = {
      obstacles: threats.points.concat(bodyPoints, selfBody),
      heads: threats.heads,
      foods: foods,
      arena: arena,
      selfR: selfR,
      selfBody: selfBody,
      safety: safety,
      speed: speed,
      huntTarget: target,
      maneuver: target ? target.maneuver : null,
      huntSide: target ? target.huntSide : 1,
      aggression: clamp(num(TUNE.AGGRESSION, 1), 0, 2),
      escape: modeDanger.urgent || modeDanger.level > 0.55 || bodyCaution,
      emergency: !!(danger.urgent && danger.nearest && danger.nearest.d < 340),
      danger: modeDanger,
      nearest: modeDanger.nearest || danger.nearest,
      evadeHeading: evadeHeading,
      openHeading: openHeading,
      openWeight: openWeight,
      mapHeading: mapInfo ? mapInfo.heading : null,
      mapWeight: mapWeight
    };

    for (i = 0; i < TUNE.COARSE_N; i++) {
      candidates.push(base + (i * TAU) / TUNE.COARSE_N);
    }
    for (i = 0; i < TUNE.FINE_N; i++) {
      var t = TUNE.FINE_N === 1 ? 0.5 : i / (TUNE.FINE_N - 1);
      candidates.push(prev + (t - 0.5) * TUNE.FINE_SPAN);
    }
    candidates.push(base);

    var best = null;
    for (i = 0; i < candidates.length; i++) {
      var h = candidates[i];
      var res = evaluatePath(me, h, ctx);
      if (!best || res.score > best.score) {
        best = {
          heading: h,
          score: res.score,
          minClear: res.minClear,
          minWall: res.minWall,
          foodScore: res.foodScore,
          huntScore: res.huntScore,
          path: res.path
        };
      }
    }
    if (!best) return null;

    // Second pass: refine the winner with a narrow fan. This gives much
    // finer steering than the coarse circle without paying for it globally.
    var refineCenter = best.heading;
    for (i = 0; i < TUNE.ULTRA_N; i++) {
      var u = TUNE.ULTRA_N === 1 ? 0.5 : i / (TUNE.ULTRA_N - 1);
      var uh = refineCenter + (u - 0.5) * TUNE.ULTRA_SPAN;
      var ures = evaluatePath(me, uh, ctx);
      if (ures.score > best.score) {
        best = {
          heading: uh,
          score: ures.score,
          minClear: ures.minClear,
          minWall: ures.minWall,
          foodScore: ures.foodScore,
          huntScore: ures.huntScore,
          path: ures.path
        };
      }
    }

    var mode = 'cruise';
    if (bodyCaution || modeDanger.urgent) mode = 'escape';
    else if (modeDanger.level > 0.55) mode = 'danger';
    else if (target) mode = target.maneuver;
    else if (state.corpse && TUNE.FOOD_PULL > 0) mode = 'feast';
    else if (best.foodScore > 0.5) mode = 'farm';
    else if (mapWeight > 0) mode = 'explore';

    // The target's own body is part of minClear, so a normal close chase
    // routinely sits below DANGER_CLEAR. Dropping the hunt at the full
    // threshold turned every equal-speed pursuit into a stalemate. A slower
    // target cannot ram us, so press that kill all the way in; against an
    // equal or faster snake, abandon a genuinely tight line and cancel the
    // hunt boost so the trainer cannot coast into the body.
    var closeLimit = target &&
      (target.maneuver === 'bait' || target.speed < baseSpeed * 0.95) ?
      0 : TUNE.DANGER_CLEAR * 0.5;
    if (target && best.minClear < closeLimit) {
      mode = 'danger';
      target = null;
      state.huntTarget = null;
      state.huntTargetId = null;
      state.boostUntil = 0;
    }

    var boost = now < state.boostUntil;
    if (boost && (best.minClear < 0 || best.minWall < 60)) {
      // A burst widens the turn radius. If the planned line is already at or
      // past the safety envelope, cancel the boost and give the planner the
      // sharper base-speed turn next frame.
      boost = false;
      state.boostUntil = 0;
    }
    if (!boost && now > state.boostCooldownUntil) {
      if (mode === 'escape' && best.minClear >= 0 &&
          best.minClear < TUNE.BOOST_CLEAR &&
          best.minWall > 60 && num(me.sct, 0) >= 3) {
        var nearest = modeDanger.nearest || danger.nearest;
        if (nearest && nearest.d < 480) {
          var away = Math.atan2(me.yy - nearest.y, me.xx - nearest.x);
          // A lateral escape is valid even when it is not pointing straight
          // away from the head. Only refuse a boost that drives into the nose.
          if (Math.cos(angleDiff(best.heading, away)) > -0.1) {
            var toNear = Math.atan2(nearest.y - me.yy, nearest.x - me.xx);
            var incoming = Math.cos(angleDiff(nearest.ang, toNear + Math.PI)) > 0.2;
            var boostMs = incoming ? TUNE.HEADON_BOOST_MS : TUNE.BOOST_MS;
            var coolMs = incoming ? TUNE.HEADON_BOOST_COOLDOWN : TUNE.BOOST_COOLDOWN;
            state.boostUntil = now + boostMs;
            state.boostCooldownUntil = now + boostMs + coolMs;
            boost = true;
          }
        }
      }
    }
    // Gated cut-off boost. This is only for a smaller, isolated target and
    // only when the current path is clear; it is never used to chase food.
    if (!boost && target &&
        now > state.cutBoostCooldownUntil && mode === 'cut' &&
        target.d > 120 && target.d < 540 && num(me.sct, 0) >= 12 &&
        best.minClear > 20 && best.minWall > 120 &&
        boostPathSafe(me, best.heading, ctx)) {
      var cutTo = Math.atan2(target.y - me.yy, target.x - me.xx);
      if (Math.cos(angleDiff(best.heading, cutTo)) > 0.05) {
        state.boostUntil = now + TUNE.CUT_BOOST_MS;
        state.cutBoostCooldownUntil = now + TUNE.CUT_BOOST_MS + TUNE.CUT_BOOST_COOLDOWN;
        boost = true;
      }
    }
    // A slower target that is being run down is a legitimate boost case.
    // Without it a near-peer chase can take ten seconds and let the target
    // leave the area, which is the opposite of an aggressive hunting style.
    if (!boost && target && mode === 'chase' &&
        now > state.chaseBoostCooldownUntil && target.d > 140 && target.d < 680 &&
        target.speed < baseSpeed * 0.98 && num(me.sct, 0) >= 16 &&
        best.minClear > 24 && best.minWall > 120 &&
        boostPathSafe(me, best.heading, ctx)) {
      var chaseTo = Math.atan2(target.y - me.yy, target.x - me.xx);
      if (Math.cos(angleDiff(best.heading, chaseTo)) > 0.15) {
        state.boostUntil = now + TUNE.CHASE_BOOST_MS;
        state.chaseBoostCooldownUntil = now + TUNE.CHASE_BOOST_MS + TUNE.CHASE_BOOST_COOLDOWN;
        boost = true;
      }
    }
    // Equal-speed snakes are the common live case. Without a committed
    // boost the trainer can follow one for thirty seconds while it grows,
    // which is not hunting. Close the gap, get ahead, then let the target
    // run into the body we have already placed across its path.
    if (!boost && target && mode !== 'escape' &&
        now > state.huntBoostCooldownUntil &&
        (mode === 'cut' || mode === 'chase' || mode === 'coil' || mode === 'hunt') &&
        target.d > 110 && target.d < TUNE.HUNT_MAX_DIST * 1.15 &&
        target.speed < baseSpeed * 1.06 &&
        target.sct <= num(me.sct, 0) * TUNE.HUNT_BOOST_RATIO &&
        num(me.sct, 0) >= 8 &&
        // The target's own body is part of minClear. A fixed 26-unit gate
        // therefore disables the boost exactly when the prey is close enough
        // to catch, leaving the trainer to follow at equal speed forever.
        best.minClear > TUNE.DANGER_CLEAR - 2 && best.minWall > 120 &&
        boostPathSafe(me, best.heading, ctx)) {
      var huntFromT = Math.atan2(me.yy - target.y, me.xx - target.x);
      var huntLat = Math.abs(Math.sin(angleDiff(huntFromT, target.ang))) * target.d;
      var huntTo = Math.atan2(target.y - me.yy, target.x - me.xx);
      var huntAlign = Math.cos(angleDiff(best.heading, huntTo));
      // Directly behind a close, equal-speed snake, boosting straight at it
      // only pushes our head into its tail. A slower target is still safe to
      // run down. Against an equal-speed kiter, boost only when the planned
      // line is visibly off the tail and there is enough clearance to pass.
      var tailRisk = huntLat < 45 && target.d < 300 &&
        target.speed > baseSpeed * 0.95;
      var flankBoost = !tailRisk ||
        (huntAlign < 0.97 && target.d > 190 && best.minClear > TUNE.DANGER_CLEAR);
      if (flankBoost && huntAlign > -0.6 &&
          (target.d > 260 || huntLat > 70 || huntAlign < 0.86)) {
        state.boostUntil = now + TUNE.HUNT_BOOST_MS;
        state.huntBoostCooldownUntil = now + TUNE.HUNT_BOOST_MS + TUNE.HUNT_BOOST_COOLDOWN;
        boost = true;
      }
    }

    return {
      heading: best.heading,
      minClear: best.minClear,
      minWall: best.minWall,
      foodScore: best.foodScore,
      huntScore: best.huntScore,
      mode: mode,
      boost: boost,
      threatCount: threats.heads.length,
      target: target,
      danger: modeDanger,
      path: best.path
    };
  }

  function applySteering(heading, boost) {
    // The client treats xm/ym as offsets from the centre of the viewport:
    //   window.onmousemove -> xm = clientX - ww / 2
    //   slither.eang       -> atan2(ym, xm)
    var mag = 600;
    window.xm = Math.cos(heading) * mag;
    window.ym = Math.sin(heading) * mag;
    // Current client: boost lives on the snake object.
    // Older clients / other builds: window.wmd. Set both, harmlessly.
    try {
      if (window.slither) window.slither.wmd = !!boost;
    } catch (e) {}
    window.wmd = !!boost;
  }

  function releaseSteering() {
    var me = window.slither;
    var h = me ? num(me.ang, state.heading) : state.heading;
    // Keep the requested heading so releasing does not yank the snake
    // toward atan2(0, 0). The next real mouse move overrides this.
    window.xm = Math.cos(h) * 600;
    window.ym = Math.sin(h) * 600;
    try {
      if (me) me.wmd = false;
    } catch (e) {}
    window.wmd = false;
    // Clear the client's keyboard steering flags and pending key accumulators.
    try {
      window.kd_u = false;
      window.kd_l = false;
      window.kd_r = false;
      window.kd_l_frb = 0;
      window.kd_r_frb = 0;
    } catch (e) {}
  }

  function makeSnapshot(me, arena, threats, foods, heading, plan, selfBody) {
    var heads = [];
    for (var i = 0; i < threats.heads.length; i++) {
      var h = threats.heads[i];
      heads.push({
        x: h.x, y: h.y, ang: h.ang, speed: h.speed, boost: h.boost,
        sct: h.sct, sc: h.sc, r: h.r, d: h.d, id: h.id, hunt: !!h.hunt
      });
    }
    var bodyPoints = (threats.bodyPoints || []).slice(0, 460);
    return {
      me: { x: num(me.xx, 0), y: num(me.yy, 0), ang: num(me.ang, 0) },
      arena: arena,
      heading: heading,
      path: plan && plan.path ? plan.path.slice(0, 80) : [],
      threats: bodyPoints,
      heads: heads,
      selfBody: selfBody ? selfBody.slice(0, 120) : [],
      foods: foods.slice(0, TUNE.FOOD_RADAR_POINTS),
      target: plan && plan.target ? {
        id: plan.target.id, x: plan.target.x, y: plan.target.y,
        sct: plan.target.sct, d: plan.target.d, ang: plan.target.ang,
        maneuver: plan.target.maneuver
      } : null,
      corpse: state.corpse ? { x: state.corpse.x, y: state.corpse.y } : null,
      danger: state.danger,
      kills: state.kills,
      coverage: state.coverage,
      mapVisited: state.mapVisited,
      mapCells: state.mapCells,
      mapTarget: state.mapTarget ? { x: state.mapTarget.x, y: state.mapTarget.y } : null,
      range: TUNE.RADAR_RANGE
    };
  }

  function controlTick(me, now) {
    var arena = arenaInfo();
    var threats = collectThreats(me, now);
    var selfBody = collectSelfBody(me);
    var foods = collectFoods(me, Math.max(TUNE.FOOD_RANGE, TUNE.RADAR_RANGE),
      TUNE.FOOD_RADAR_POINTS);
    var plan = choosePlan(me, threats, selfBody, foods, arena, now);
    if (!plan) return;

    state.heading = plan.heading;
    state.clearance = plan.minClear;
    state.threats = plan.threatCount;
    state.mode = plan.mode;
    state.boost = !!plan.boost;
    applySteering(plan.heading, state.boost);
    state.snapshot = makeSnapshot(me, arena, threats, foods, plan.heading, plan, selfBody);
    state.lastRadarAt = now;
  }

  function sampleSnapshot(me, now) {
    var arena = arenaInfo();
    var threats = collectThreats(me, now);
    threats.bodyPoints = buildBodyPoints(threats, null);
    var selfBody = collectSelfBody(me);
    var foods = collectFoods(me, Math.max(TUNE.FOOD_RANGE, TUNE.RADAR_RANGE),
      TUNE.FOOD_RADAR_POINTS);
    if (state.corpse && now >= state.corpse.until) state.corpse = null;
    mapSample(me, arena, now);
    mapChooseFrontier(me, arena, now);
    var danger = assessDanger(me, threats, arena);
    state.danger = danger.level;
    state.nearest = danger.nearest;
    state.snapshot = makeSnapshot(me, arena, threats, foods, num(me.ang, 0), null, selfBody);
    state.threats = threats.heads.length;
    state.clearance = null;
    state.lastRadarAt = now;
  }

  // ---- panel UI --------------------------------------------------------
  var host = null;
  var shadow = null;
  var els = {};
  var drag = null;
  var hostRectsIncludeZoom = true;

  function buildPanel() {
    host = document.createElement('div');
    host.id = 'slither-trainer-host';
    host.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;';
    syncViewportScale();
    shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = [
      '<style>',
      ':host{top:max(16px,env(safe-area-inset-top));right:max(16px,env(safe-area-inset-right));color-scheme:dark;}',
      '[hidden]{display:none !important;}',
      '*{box-sizing:border-box;}',
      '.panel{width:318px;max-width:calc(var(--vvw, 100vw) - 32px);',
      'max-height:calc(var(--vvh, 100vh) - 32px);display:flex;flex-direction:column;',
      'background:linear-gradient(180deg,rgba(17,26,36,.97),rgba(9,14,20,.97));',
      'border:1px solid #24384c;border-radius:12px;',
      'box-shadow:0 20px 50px rgba(0,0,0,.55),inset 0 1px 0 rgba(255,255,255,.04);',
      'color:#dbe7f3;font:12px/1.4 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;',
      'overflow:hidden;pointer-events:auto;user-select:none;}',
      '.hdr{display:flex;align-items:center;gap:8px;min-height:40px;padding:10px 10px 9px;border-bottom:1px solid #1e2e3e;',
      'cursor:grab;touch-action:none;background:rgba(255,255,255,.015);}',
      '.hdr:active{cursor:grabbing;}',
      '.dot{width:8px;height:8px;border-radius:50%;background:#64748b;box-shadow:0 0 0 3px rgba(100,116,139,.12);flex:none;}',
      '.dot[data-kind="active"]{background:#34d399;box-shadow:0 0 0 3px rgba(52,211,153,.16);}',
      '.dot[data-kind="armed"]{background:#fbbf24;box-shadow:0 0 0 3px rgba(251,191,36,.16);}',
      '.dot[data-kind="dead"]{background:#fb7185;box-shadow:0 0 0 3px rgba(251,113,133,.16);}',
      '.title{font-size:11px;letter-spacing:.14em;font-weight:700;color:#e6f1fb;white-space:nowrap;}',
      '.title b{color:#5eead4;}',
      '.ver{margin-left:auto;color:#53677c;font-size:10px;}',
      '.icon{width:20px;height:20px;border:1px solid #26384a;border-radius:5px;background:#101a24;',
      'color:#9fb3c8;cursor:pointer;font:12px/1 ui-monospace,monospace;padding:0;flex:none;}',
      '.icon:hover{color:#fff;border-color:#3a5570;}',
      '.body{flex:1 1 auto;min-height:0;padding:10px;overflow:auto;overscroll-behavior:contain;',
      '-webkit-overflow-scrolling:touch;scrollbar-width:thin;scrollbar-color:#2b4257 transparent;}',
      '.statusrow{display:flex;gap:8px;align-items:center;justify-content:space-between;margin-bottom:9px;}',
      '.status{font-size:11px;color:#a9bdd1;min-width:0;}',
      '.status[data-kind="active"]{color:#a7f3d0;}',
      '.status[data-kind="armed"]{color:#fde68a;}',
      '.status[data-kind="dead"]{color:#fecdd3;}',
      '.pill{font-size:9px;letter-spacing:.08em;text-transform:uppercase;padding:2px 6px;border-radius:999px;',
      'border:1px solid #2b4257;color:#8fa6bb;background:#0c151e;white-space:nowrap;}',
      '.pill[data-mode="escape"]{color:#fecdd3;border-color:#7f1d2d;background:#2a0d13;}',
      '.pill[data-mode="danger"]{color:#fed7aa;border-color:#7c4a1d;background:#2a1a0d;}',
      '.pill[data-mode="avoid"]{color:#fde68a;border-color:#66511d;background:#211c0d;}',
      '.pill[data-mode="farm"]{color:#bbf7d0;border-color:#1d5f3a;background:#0c2118;}',
      '.pill[data-mode="feast"]{color:#fde68a;border-color:#7c5a16;background:#251d08;}',
      '.pill[data-mode="hunt"]{color:#fecdd3;border-color:#7f1d2d;background:#2a0d13;}',
      '.pill[data-mode="coil"]{color:#fbcfe8;border-color:#7e2b5a;background:#280d1d;}',
      '.pill[data-mode="cut"]{color:#fed7aa;border-color:#9a3412;background:#2a130b;}',
      '.pill[data-mode="bait"]{color:#fbcfe8;border-color:#7e2b5a;background:#280d1d;}',
      '.pill[data-mode="explore"]{color:#a5f3fc;border-color:#155e75;background:#08212b;}',
      '.pill[data-mode="cruise"]{color:#bae6fd;border-color:#1d4f6b;background:#0c1c26;}',
      '.runbar{display:flex;align-items:stretch;gap:6px;margin-bottom:8px;}',
      '.nick{flex:1 1 auto;min-width:0;padding:6px 8px;border-radius:7px;border:1px solid #1c2c3b;',
      'background:#0b131c;color:#e8f3ff;font:inherit;user-select:text;-webkit-user-select:text;outline:none;}',
      '.nick::placeholder{color:#526a80;}',
      '.nick:focus{border-color:#2dd4bf;box-shadow:0 0 0 2px rgba(45,211,191,.14);}',
      'button{font:inherit;}',
      '.btn{flex:1;min-width:0;min-height:30px;padding:7px 8px;border-radius:7px;border:1px solid #2a4055;',
      'background:#101b26;color:#c9dcee;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
      '.btn:hover:not(:disabled){border-color:#3d5c78;color:#fff;}',
      '.btn:disabled{opacity:.45;cursor:default;}',
      '.btn.primary{border-color:#1c7f72;background:linear-gradient(180deg,#0f766e,#0b5f59);',
      'color:#eafffb;font-weight:700;}',
      '.btn.primary:hover:not(:disabled){border-color:#2dd4bf;}',
      '.btn.ghost{flex:0 0 92px;}',
      '.btn.start{flex:0 0 auto;min-width:96px;padding-left:10px;padding-right:10px;}',
      '.targetline{margin:-3px 0 8px;min-height:12px;color:#71889d;font-size:9px;letter-spacing:.02em;',
      'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
      '.targetline[data-kind="hunt"]{color:#fda4af;}',
      '.targetline[data-kind="feast"]{color:#fde68a;}',
      '.mapline{margin:-4px 0 8px;min-height:11px;color:#67e8f9;font-size:9px;',
      'letter-spacing:.02em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
      '.stats{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-bottom:9px;}',
      '.stat{background:#0b131c;border:1px solid #1c2c3b;border-radius:7px;padding:5px 6px;min-width:0;}',
      '.stat b{display:block;font-size:14px;color:#e8f3ff;font-weight:600;overflow:hidden;text-overflow:ellipsis;}',
      '.stat span{display:block;font-size:9px;color:#6f859b;letter-spacing:.06em;text-transform:uppercase;}',
      '.radarwrap{position:relative;width:190px;height:190px;margin:0 auto 9px;border:1px solid #1c2c3b;',
      'border-radius:8px;overflow:hidden;background:#081018;}',
      '.radar{display:block;width:100%;height:100%;}',
      '.radarlabel{position:absolute;right:6px;bottom:4px;font-size:8px;color:#4d657a;letter-spacing:.06em;}',
      '.actions{display:flex;gap:6px;margin-bottom:8px;}',
      '.check{display:flex;align-items:center;gap:6px;color:#93a9be;font-size:11px;margin:5px 0;cursor:pointer;}',
      'input[type=checkbox]{width:15px;height:15px;margin:0;accent-color:#14b8a6;}',
      '.hint{margin-top:8px;padding-top:7px;border-top:1px solid #1b2a38;color:#5e7388;font-size:9px;line-height:1.7;}',
      '.hint kbd{display:inline-block;padding:0 3px;border:1px solid #2b4055;border-radius:3px;',
      'background:#0b141d;color:#8fa6bb;font:9px ui-monospace,monospace;}',
      '.note{margin-top:5px;color:#4f657a;font-size:9px;}',
      '.tab{position:fixed;top:max(16px,env(safe-area-inset-top));right:max(16px,env(safe-area-inset-right));',
      'width:38px;height:38px;border-radius:50%;border:1px solid #2dd4bf;background:#0b1a1a;color:#5eead4;',
      'font:700 15px ui-monospace,monospace;cursor:pointer;pointer-events:auto;box-shadow:0 8px 24px rgba(0,0,0,.5);}',
      '.tab:hover{background:#0f2a28;}',
      '@media (max-width:600px), (pointer:coarse){',
      '  :host{top:max(8px,env(safe-area-inset-top));right:max(8px,env(safe-area-inset-right));}',
      '  .panel{width:min(360px,calc(var(--vvw, 100vw) - 16px));',
      '  max-width:calc(var(--vvw, 100vw) - 16px);max-height:calc(var(--vvh, 100vh) - 16px);}',
      '  .hdr{padding:8px;gap:6px;min-height:52px;}',
      '  .icon{width:40px;height:40px;font-size:16px;}',
      '  .title{font-size:10.5px;letter-spacing:.08em;}',
      '  .ver{font-size:9px;}',
      '  .nick{font-size:16px;padding:8px 10px;min-height:44px;}',
      '  .btn{min-height:44px;padding:9px 8px;}',
      '  .btn.start{min-width:104px;}',
      '  .btn.ghost{flex:0 0 96px;}',
      '  .check{min-height:40px;margin:1px 0;gap:8px;font-size:12px;}',
      '  input[type=checkbox]{width:18px;height:18px;}',
      '  .radarwrap{width:168px;height:168px;}',
      '  .tab{width:46px;height:46px;top:max(8px,env(safe-area-inset-top));right:max(8px,env(safe-area-inset-right));font-size:16px;}',
      '}',
      ':host(.short-viewport) .body{padding-top:8px;padding-bottom:8px;}',
      ':host(.short-viewport) .radarwrap{width:140px;height:140px;margin-bottom:6px;}',
      ':host(.short-viewport) .stats{gap:4px;margin-bottom:6px;}',
      ':host(.short-viewport) .hint{display:none;}',
      ':host(.narrow-viewport) .ver{display:none;}',
      ':host(.narrow-viewport) .title{letter-spacing:.05em;}',
      '</style>',
      '<div class="panel" id="panel">',
      '  <div class="hdr" id="hdr">',
      '    <span class="dot" id="dot" data-kind="idle"></span>',
      '    <span class="title">SLITHER <b>TRAINER</b></span>',
      '    <span class="ver">v' + VERSION + '</span>',
      '    <button type="button" class="icon" id="minBtn" title="Minimize">\u2013</button>',
      '    <button type="button" class="icon" id="hideBtn" title="Hide (Alt+B)">\u00d7</button>',
      '  </div>',
      '  <div class="body" id="body">',
      '    <div class="statusrow">',
      '      <span class="status" id="status" data-kind="idle">Waiting for a run</span>',
      '      <span class="pill" id="mode" data-mode="idle">idle</span>',
      '    </div>',
      '    <div class="runbar" id="runbar">',
      '      <input class="nick" id="nickname" type="text" maxlength="24" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Nickname" aria-label="Nickname (optional)">',
      '      <button type="button" class="btn primary start" id="startBtn">Start run</button>',
      '    </div>',
      '    <div class="actions">',
      '      <button type="button" class="btn" id="takeBtn">Take over</button>',
      '      <button type="button" class="btn ghost" id="releaseBtn" disabled>Release</button>',
      '    </div>',
      '    <div class="stats">',
      '      <div class="stat"><b id="len">\u2013</b><span>length</span></div>',
      '      <div class="stat"><b id="score">\u2013</b><span>score</span></div>',
      '      <div class="stat"><b id="rank">\u2013</b><span>rank</span></div>',
      '      <div class="stat"><b id="near">\u2013</b><span>nearby</span></div>',
      '      <div class="stat"><b id="fps">\u2013</b><span>fps</span></div>',
      '      <div class="stat"><b id="clr">\u2013</b><span>clearance</span></div>',
      '    </div>',
      '    <div class="targetline" id="targetline">No hunt target</div>',
      '    <div class="mapline" id="mapline">Map \u2013</div>',
      '    <div class="radarwrap" id="radarwrap">',
      '      <canvas class="radar" id="radar" width="220" height="220"></canvas>',
      '      <span class="radarlabel" id="radarlabel">2,400 unit radar</span>',
      '    </div>',
      '    <label class="check"><input type="checkbox" id="radarToggle"> Radar</label>',
      '    <div class="hint"><kbd>Alt</kbd>+<kbd>B</kbd> panel &middot; <kbd>Alt</kbd>+<kbd>T</kbd> takeover<br><kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>X</kbd> release</div>',
      '    <div class="note">Page input is locked. Start and steering stay in this panel.</div>',
      '  </div>',
      '</div>',
      '<button type="button" class="tab" id="tab" hidden title="Show trainer (Alt+B)">T</button>'
    ].join('\n');

    document.documentElement.appendChild(host);
    hostRectsIncludeZoom = rectsIncludeHostZoom();

    els.panel = shadow.getElementById('panel');
    els.hdr = shadow.getElementById('hdr');
    els.dot = shadow.getElementById('dot');
    els.status = shadow.getElementById('status');
    els.mode = shadow.getElementById('mode');
    els.len = shadow.getElementById('len');
    els.score = shadow.getElementById('score');
    els.rank = shadow.getElementById('rank');
    els.near = shadow.getElementById('near');
    els.fps = shadow.getElementById('fps');
    els.clr = shadow.getElementById('clr');
    els.radar = shadow.getElementById('radar');
    els.radarWrap = shadow.getElementById('radarwrap');
    els.radarlabel = shadow.getElementById('radarlabel');
    els.radarToggle = shadow.getElementById('radarToggle');
    els.targetline = shadow.getElementById('targetline');
    els.mapline = shadow.getElementById('mapline');
    els.body = shadow.getElementById('body');
    els.minBtn = shadow.getElementById('minBtn');
    els.hideBtn = shadow.getElementById('hideBtn');
    els.tab = shadow.getElementById('tab');
    els.runbar = shadow.getElementById('runbar');
    els.nickname = shadow.getElementById('nickname');
    els.startBtn = shadow.getElementById('startBtn');
    els.takeBtn = shadow.getElementById('takeBtn');
    els.releaseBtn = shadow.getElementById('releaseBtn');
    els.nickname.value = state.settings.nickname || '';

    applyRadarVisibility();
    applySavedPosition();
  }

  function applyRadarVisibility() {
    var on = !!state.settings.radar;
    if (els.radarWrap) els.radarWrap.hidden = !on;
    if (els.radarToggle) els.radarToggle.checked = on;
  }

  function hostZoom() {
    var z = parseFloat(host.style.zoom);
    return isFinite(z) && z > 0 ? z : 1;
  }

  // Older Chromium returns pre-zoom local coordinates from
  // getBoundingClientRect for a zoomed host while newer Chromium includes zoom.
  // Probe the shadow tree so drag/clamp geometry uses one viewport space.
  function rectsIncludeHostZoom() {
    var z = hostZoom();
    if (z <= 1.001 || !shadow) return true;
    var probe = document.createElement('div');
    probe.style.cssText = 'position:absolute;width:100px;height:1px;visibility:hidden;pointer-events:none;';
    shadow.appendChild(probe);
    var width = probe.getBoundingClientRect().width;
    shadow.removeChild(probe);
    return width >= 100 * z * 0.9;
  }

  function layoutRect(el) {
    var r = el.getBoundingClientRect();
    var k = hostRectsIncludeZoom ? 1 : hostZoom();
    return { left: r.left * k, top: r.top * k, width: r.width * k, height: r.height * k };
  }

  function syncViewportScale() {
    if (!host) return;
    var vv = window.visualViewport;
    var raw = (vv && isFinite(vv.scale) && vv.scale > 0) ? vv.scale : 1;
    // Slither's mobile page pins initial-scale=0.7. Compensate on the host
    // so panel sizes and touch targets keep physical CSS-pixel dimensions.
    var scale = clamp(raw, 0.5, 1);
    var zoomedOut = raw < 0.99;
    var zoom = zoomedOut ? 1 / scale : 1;
    // window.inner* is the visible page box on mobile. Some Android Chrome
    // versions report a larger visualViewport.height that includes browser
    // toolbar space; using it would let the panel extend below the page.
    var w = zoomedOut ? window.innerWidth * scale : (vv && vv.width > 0 ? vv.width : window.innerWidth);
    var h = zoomedOut ? window.innerHeight * scale : (vv && vv.height > 0 ? vv.height : window.innerHeight);
    host.style.setProperty('--vvw', Math.round(w) + 'px');
    host.style.setProperty('--vvh', Math.round(h) + 'px');
    host.style.zoom = zoom > 1.001 ? String(zoom) : '';
    if (shadow) hostRectsIncludeZoom = rectsIncludeHostZoom();
    host.classList.toggle('short-viewport', h < 520);
    host.classList.toggle('narrow-viewport', w < 360);
  }

  function applySavedPosition() {
    var s = state.settings;
    if (s.x === null || s.y === null) return;
    var z = hostZoom();
    var r = layoutRect(host);
    var maxX = Math.max(4, window.innerWidth - r.width - 4);
    var maxY = Math.max(4, window.innerHeight - r.height - 4);
    host.style.left = (clamp(s.x * z, 4, maxX) / z) + 'px';
    host.style.top = (clamp(s.y * z, 4, maxY) / z) + 'px';
    host.style.right = 'auto';
  }

  function setMinimized(v) {
    state.minimized = !!v;
    if (!els.body) return;
    els.body.hidden = state.minimized;
    els.minBtn.textContent = state.minimized ? '+' : '\u2013';
    els.minBtn.title = state.minimized ? 'Expand' : 'Minimize';
  }

  function setHidden(v) {
    state.hidden = !!v;
    if (!els.panel) return;
    els.panel.hidden = state.hidden;
    els.tab.hidden = !state.hidden;
  }

  function onDragStart(e) {
    if (e.button !== undefined && e.button !== 0) return;
    var target = e.target;
    if (target && target.closest && target.closest('button')) return;
    var r = layoutRect(host);
    var z = hostZoom();
    drag = { dx: e.clientX - r.left, dy: e.clientY - r.top, pointerId: e.pointerId };
    host.style.left = (r.left / z) + 'px';
    host.style.top = (r.top / z) + 'px';
    host.style.right = 'auto';
    e.preventDefault();
    e.stopPropagation();
  }

  function onDragMove(e) {
    if (!drag) return;
    var r = layoutRect(host);
    var z = hostZoom();
    var maxX = Math.max(4, window.innerWidth - r.width - 4);
    var maxY = Math.max(4, window.innerHeight - r.height - 4);
    var x = clamp(e.clientX - drag.dx, 4, maxX);
    var y = clamp(e.clientY - drag.dy, 4, maxY);
    host.style.left = (x / z) + 'px';
    host.style.top = (y / z) + 'px';
    e.preventDefault();
    e.stopPropagation();
  }

  function onDragEnd(e) {
    if (!drag) return;
    drag = null;
    state.settings.x = parseFloat(host.style.left);
    state.settings.y = parseFloat(host.style.top);
    if (!isFinite(state.settings.x)) state.settings.x = null;
    if (!isFinite(state.settings.y)) state.settings.y = null;
    saveSettings();
    e.preventDefault();
    e.stopPropagation();
  }

  function bindUi() {
    els.minBtn.addEventListener('click', function () { setMinimized(!state.minimized); });
    els.hideBtn.addEventListener('click', function () { setHidden(true); });
    els.tab.addEventListener('click', function () { setHidden(false); });
    els.startBtn.addEventListener('click', function () { requestStartRun(); });
    els.nickname.addEventListener('input', function () {
      state.settings.nickname = String(els.nickname.value || '').slice(0, START_NICK_MAX);
      saveSettings();
    });
    els.takeBtn.addEventListener('click', function () {
      if (state.takeover || state.armed) return;
      if (liveSelf()) beginTakeover('panel');
      else armTakeover();
    });
    els.releaseBtn.addEventListener('click', function () {
      stopTakeover(false, 'panel release');
    });
    els.radarToggle.addEventListener('change', function () {
      state.settings.radar = !!els.radarToggle.checked;
      saveSettings();
      applyRadarVisibility();
      drawRadar();
    });
    els.hdr.addEventListener('pointerdown', onDragStart);

    function clampMovedPanel() {
      if (!host.style.left) return;
      var z = hostZoom();
      var r = layoutRect(host);
      var maxX = Math.max(4, window.innerWidth - r.width - 4);
      var maxY = Math.max(4, window.innerHeight - r.height - 4);
      host.style.left = (clamp((parseFloat(host.style.left) || 0) * z, 4, maxX) / z) + 'px';
      host.style.top = (clamp((parseFloat(host.style.top) || 0) * z, 4, maxY) / z) + 'px';
    }
    function onViewportChange() {
      syncViewportScale();
      clampMovedPanel();
    }
    window.addEventListener('resize', onViewportChange);
    if (window.visualViewport) window.visualViewport.addEventListener('resize', onViewportChange);
  }

  function updateUi(now) {
    if (!els.status || now - state.lastUiAt < 100) return;
    state.lastUiAt = now;
    settleStartPending(now);

    var me = liveSelf();
    var text = 'Waiting for a run';
    var kind = 'idle';

    if (state.takeover && me) {
      text = 'Takeover active \u00b7 run #' + me.id;
      kind = 'active';
    } else if (state.armed) {
      text = me ? 'Armed \u2014 starting takeover' : 'Armed \u2014 waiting for a run';
      kind = 'armed';
    } else if (me) {
      text = 'Run live \u00b7 trainer idle';
    } else if (state.sessionId !== null) {
      text = 'Run ended \u00b7 trainer idle';
      kind = 'dead';
    }

    els.status.textContent = text;
    els.status.dataset.kind = kind;
    els.dot.dataset.kind = kind;
    els.mode.textContent = me ? state.mode : 'idle';
    els.mode.dataset.mode = me ? state.mode : 'idle';

    els.len.textContent = me ? fmt(num(me.sct, 0)) : '\u2013';
    var score = me ? displayScore(me) : null;
    els.score.textContent = score === null ? '\u2013' : fmt(score);
    els.rank.textContent = me ? fmt(num(window.rank, 0)) : '\u2013';
    els.near.textContent = me ? fmt(state.threats) : '\u2013';
    els.fps.textContent = fmt(state.fps);
    els.clr.textContent = (me && state.clearance !== null && state.clearance < 900) ? fmt(state.clearance) : '\u2013';

    var tline = 'Kills ' + state.kills + ' \u00b7 no hunt target';
    var tkind = '';
    if (state.takeover && me && state.huntTarget) {
      tline = 'TARGET #' + state.huntTarget.id + ' \u00b7 len ' +
        fmt(state.huntTarget.sct) + ' \u00b7 ' + fmt(state.huntTarget.d) +
        'u \u00b7 kills ' + state.kills;
      tkind = 'hunt';
    } else if (state.takeover && me && state.corpse && now < state.corpse.until) {
      var cd = Math.sqrt(dist2(me.xx, me.yy, state.corpse.x, state.corpse.y));
      tline = 'Feast site \u00b7 ' + fmt(cd) + 'u \u00b7 kills ' + state.kills;
      tkind = 'feast';
    } else if (!state.takeover) {
      tline = 'Trainer idle \u00b7 page input locked';
    }
    els.targetline.textContent = tline;
    els.targetline.dataset.kind = tkind;

    var mline = 'Map \u2013';
    if (me && state.mapCells > 0) {
      var pct = state.coverage * 100;
      mline = 'Map ' + (pct >= 10 ? Math.round(pct) : pct.toFixed(1)) +
        '% \u00b7 ' + state.mapVisited + '/' + state.mapCells + ' cells';
      if (state.mapTarget) {
        var md = Math.sqrt(dist2(me.xx, me.yy, state.mapTarget.x, state.mapTarget.y));
        mline += ' \u00b7 frontier ' + fmt(md) + 'u';
      }
    }
    els.mapline.textContent = mline;

    els.runbar.hidden = !!me;
    if (!me) {
      var startReady = gameStartReady(gameStartButton());
      var pending = !!state.startPending;
      els.startBtn.disabled = pending || !startReady;
      els.startBtn.textContent = pending ? 'Starting\u2026' :
        (state.sessionId !== null ? 'Play again' : 'Start run');
      els.startBtn.title = (startReady || pending) ? '' : 'Game start control is not ready';
    }

    els.takeBtn.classList.toggle('primary', !!me && !state.takeover && !state.armed);
    if (state.takeover) {
      els.takeBtn.disabled = true;
      els.takeBtn.textContent = 'Takeover active';
    } else if (state.armed) {
      els.takeBtn.disabled = true;
      els.takeBtn.textContent = 'Armed for next run';
    } else {
      els.takeBtn.disabled = false;
      els.takeBtn.textContent = me ? 'Take over now' : 'Arm for next run';
    }
    els.releaseBtn.disabled = !(state.takeover || state.armed);

    applyRadarVisibility();
    drawRadar();
  }

  function drawRadar() {
    var canvas = els.radar;
    if (!canvas || !state.settings.radar) return;
    var ctx = canvas.getContext('2d');
    if (!ctx) return;
    var w = canvas.width;
    var h = canvas.height;
    var cx = w / 2;
    var cy = h / 2;
    var range = TUNE.RADAR_RANGE;
    var scale = (Math.min(w, h) / 2 - 10) / range;
    if (els.radarlabel) {
      var rangeText = String(Math.round(range)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
      els.radarlabel.textContent = rangeText + ' unit radar';
    }

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#081018';
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(94,234,212,.12)';
    ctx.lineWidth = 1;
    for (var i = 1; i <= 3; i++) {
      ctx.beginPath();
      ctx.arc(cx, cy, (Math.min(w, h) / 2 - 10) * i / 3, 0, TAU);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(94,234,212,.08)';
    ctx.beginPath();
    ctx.moveTo(cx, 8);
    ctx.lineTo(cx, h - 8);
    ctx.moveTo(8, cy);
    ctx.lineTo(w - 8, cy);
    ctx.stroke();

    var snap = state.snapshot;
    if (!snap) {
      ctx.fillStyle = '#3f566b';
      ctx.font = '10px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('no live run', cx, cy + 3);
      return;
    }

    // Arena boundary (usually far outside the radar; canvas clips it).
    var ax = cx + (snap.arena.cx - snap.me.x) * scale;
    var ay = cy + (snap.arena.cy - snap.me.y) * scale;
    ctx.strokeStyle = 'rgba(251,191,36,.35)';
    ctx.beginPath();
    ctx.arc(ax, ay, snap.arena.r * scale, 0, TAU);
    ctx.stroke();

    // Our own body, so a coil or a tight turn is visible.
    ctx.fillStyle = 'rgba(45,212,191,.45)';
    for (var sb = 0; sb < snap.selfBody.length; sb++) {
      var sbp = snap.selfBody[sb];
      var sbx = cx + (sbp.x - snap.me.x) * scale;
      var sby = cy + (sbp.y - snap.me.y) * scale;
      if (sbx < -4 || sby < -4 || sbx > w + 4 || sby > h + 4) continue;
      ctx.fillRect(sbx - 1, sby - 1, 2, 2);
    }

    // Food. Corpse pellets are amber and much easier to spot.
    for (var f = 0; f < snap.foods.length; f++) {
      var food = snap.foods[f];
      var fx = cx + (food.x - snap.me.x) * scale;
      var fy = cy + (food.y - snap.me.y) * scale;
      if (fx < -4 || fy < -4 || fx > w + 4 || fy > h + 4) continue;
      ctx.fillStyle = food.corpse ? 'rgba(251,191,36,.95)' : 'rgba(74,222,128,.72)';
      var fr = 1.1 + Math.min(2.8, food.sz * 0.16);
      ctx.beginPath();
      ctx.arc(fx, fy, fr, 0, TAU);
      ctx.fill();
    }

    // Enemy bodies. The target's body is highlighted so the player can see
    // which snake the trainer is trying to trap.
    for (var t = 0; t < snap.threats.length; t++) {
      var th = snap.threats[t];
      if (th.head) continue;
      var tx = cx + (th.x - snap.me.x) * scale;
      var ty = cy + (th.y - snap.me.y) * scale;
      if (tx < -10 || ty < -10 || tx > w + 10 || ty > h + 10) continue;
      ctx.fillStyle = th.hunt ? 'rgba(251,113,133,.72)' : 'rgba(251,146,60,.55)';
      ctx.fillRect(tx - 1, ty - 1, 2, 2);
    }

    // Planned rollout path.
    if (snap.path && snap.path.length >= 4) {
      ctx.strokeStyle = 'rgba(94,234,212,.7)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (var p = 0; p + 1 < snap.path.length; p += 2) {
        var px = cx + (snap.path[p] - snap.me.x) * scale;
        var py = cy + (snap.path[p + 1] - snap.me.y) * scale;
        if (p === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      var lastX = snap.path[snap.path.length - 2];
      var lastY = snap.path[snap.path.length - 1];
      ctx.fillStyle = 'rgba(94,234,212,.85)';
      ctx.beginPath();
      ctx.arc(cx + (lastX - snap.me.x) * scale, cy + (lastY - snap.me.y) * scale, 1.8, 0, TAU);
      ctx.fill();
    }

    // Heads and their predicted tracks.
    for (var hd = 0; hd < snap.heads.length; hd++) {
      var head = snap.heads[hd];
      var hx = cx + (head.x - snap.me.x) * scale;
      var hy = cy + (head.y - snap.me.y) * scale;
      if (hx < -20 || hy < -20 || hx > w + 20 || hy > h + 20) continue;
      var track = Math.min(320, 24 + head.speed * 0.55);
      ctx.strokeStyle = head.boost ? 'rgba(248,113,113,.58)' : 'rgba(251,113,133,.24)';
      ctx.lineWidth = head.boost ? 1.5 : 1;
      ctx.beginPath();
      ctx.moveTo(hx, hy);
      ctx.lineTo(hx + Math.cos(head.ang) * track * scale,
        hy + Math.sin(head.ang) * track * scale);
      ctx.stroke();
      ctx.fillStyle = head.hunt ? '#fda4af' : (head.boost ? '#f87171' : '#fb7185');
      ctx.beginPath();
      ctx.arc(hx, hy, 2.4 + Math.min(2.4, head.sc * 0.7), 0, TAU);
      ctx.fill();
      if (head.boost) {
        ctx.strokeStyle = 'rgba(248,113,113,.8)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(hx, hy, 5.5 + Math.min(2.5, head.sc * 0.5), 0, TAU);
        ctx.stroke();
      }
    }

    // Hunt target: dashed lead line plus a crosshair.
    if (snap.target) {
      var tgx = cx + (snap.target.x - snap.me.x) * scale;
      var tgy = cy + (snap.target.y - snap.me.y) * scale;
      ctx.save();
      ctx.setLineDash([3, 4]);
      ctx.strokeStyle = 'rgba(253,164,175,.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(tgx, tgy);
      ctx.stroke();
      ctx.restore();
      ctx.strokeStyle = '#fda4af';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(tgx, tgy, 7, 0, TAU);
      ctx.moveTo(tgx - 10, tgy);
      ctx.lineTo(tgx - 4, tgy);
      ctx.moveTo(tgx + 4, tgy);
      ctx.lineTo(tgx + 10, tgy);
      ctx.moveTo(tgx, tgy - 10);
      ctx.lineTo(tgx, tgy - 4);
      ctx.moveTo(tgx, tgy + 4);
      ctx.lineTo(tgx, tgy + 10);
      ctx.stroke();
      if (snap.target.maneuver) {
        ctx.fillStyle = 'rgba(253,164,175,.85)';
        ctx.font = '8px ui-monospace, monospace';
        ctx.textAlign = 'left';
        ctx.fillText(snap.target.maneuver, tgx + 10, tgy - 7);
      }
    }

    // Corpse / feast site.
    if (snap.corpse) {
      var cgx = cx + (snap.corpse.x - snap.me.x) * scale;
      var cgy = cy + (snap.corpse.y - snap.me.y) * scale;
      ctx.strokeStyle = 'rgba(251,191,36,.8)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(cgx, cgy, 6, 0, TAU);
      ctx.moveTo(cgx - 8, cgy);
      ctx.lineTo(cgx + 8, cgy);
      ctx.moveTo(cgx, cgy - 8);
      ctx.lineTo(cgx, cgy + 8);
      ctx.stroke();
    }

    // Planned heading and self marker.
    var hx2 = Math.cos(snap.heading || 0);
    var hy2 = Math.sin(snap.heading || 0);
    ctx.strokeStyle = '#5eead4';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + hx2 * 18, cy + hy2 * 18);
    ctx.stroke();

    ctx.fillStyle = '#eafffb';
    ctx.beginPath();
    ctx.arc(cx, cy, 3, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = '#0f766e';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, 5, 0, TAU);
    ctx.stroke();
  }

  // ---- panel-owned start action ----------------------------------------
  // The launcher and trainer never click Play automatically. This is the one
  // explicit bridge from a user press on the panel's Start run button to the
  // game's own Play callback. It invokes that callback directly, without
  // dispatching a synthetic mouse event to the page or unlocking tab input.
  function gameStartButton() {
    var pb = window.play_btn;
    if (!pb || !pb.elem) return null;
    return pb;
  }

  function gameStartReady(pb) {
    if (!pb || !pb.elem) return false;
    if (pb.disabled === true || pb.elem.disabled === true) return false;
    if (typeof pb.elem.getAttribute === 'function' &&
        pb.elem.getAttribute('aria-disabled') === 'true') return false;
    return typeof pb.elem.onclick === 'function';
  }

  function syncGameNickname() {
    var nickname = String(state.settings.nickname || '').slice(0, START_NICK_MAX);
    // Leave a manually typed pre-existing page nickname alone when the panel
    // field is empty; the fresh launcher context has no stored nickname.
    if (!nickname) return;
    var pageNick = document.getElementById('nick');
    if (pageNick) pageNick.value = nickname;
  }

  function requestStartRun() {
    if (liveSelf() || state.startPending) return false;
    var pb = gameStartButton();
    if (!gameStartReady(pb)) return false;
    syncGameNickname();
    try {
      // The live client binds its start flow to elem.onclick. Calling it
      // directly starts exactly that flow and avoids leaking a synthetic
      // click event to page-level listeners through the input shield.
      pb.elem.onclick.call(pb.elem, {
        type: 'click',
        target: pb.elem,
        currentTarget: pb.elem,
        preventDefault: function () {},
        stopPropagation: function () {}
      });
    } catch (e) {
      console.warn('[trainer] start action failed:', e);
      return false;
    }
    state.startPending = true;
    state.startPendingAt = performance.now();
    state.lastUiAt = 0;
    updateUi(performance.now());
    console.info('[trainer] start requested');
    return true;
  }

  function settleStartPending(now) {
    if (!state.startPending) return;
    var elapsed = now - state.startPendingAt;
    var pb = gameStartButton();
    if (liveSelf() || !pb || elapsed >= START_PENDING_MS ||
        (gameStartReady(pb) && elapsed >= START_SETTLE_MS)) {
      state.startPending = false;
    }
  }
  // ---- input shield ----------------------------------------------------
  // The panel is the sole interaction surface. Page input stays blocked for
  // the entire session, not only while takeover is active.
  var GAME_HANDLER_KEYS = ['onmousemove', 'onmousedown', 'ontouchstart', 'ontouchmove', 'ontouchend'];
  var INPUT_LOCK_STYLE_ID = 'slither-trainer-input-lock';
  var savedHandlers = null;
  var stubHandlers = null;
  var BLOCK_EVENTS = [
    'mousemove', 'mousedown', 'mouseup', 'mouseover', 'mouseout', 'dblclick',
    'pointermove', 'pointerdown', 'pointerup', 'pointerover', 'pointerout',
    'pointercancel', 'touchstart', 'touchmove', 'touchend', 'touchcancel',
    'click', 'auxclick', 'contextmenu', 'wheel', 'dragstart', 'drag', 'drop',
    'selectstart', 'copy', 'cut', 'paste', 'beforeinput', 'input', 'change',
    'compositionstart', 'compositionupdate', 'compositionend', 'focusout'
  ];

  function hotkeyAction(e) {
    if (e.type !== 'keydown' || !e.altKey || e.repeat) return '';
    if (e.code === 'KeyB') return 'B';
    if (e.code === 'KeyT') return 'T';
    if (e.code === 'KeyX' && e.shiftKey) return 'X';
    return '';
  }

  function isPanelEvent(e) {
    if (!host) return false;
    var t = e.target;
    if (t && (t === host || (host.contains && host.contains(t)))) return true;
    if (typeof e.composedPath === 'function') {
      var path = e.composedPath();
      for (var i = 0; i < path.length; i++) {
        if (path[i] === host) return true;
      }
    }
    return false;
  }

  function silenceGameInput() {
    if (savedHandlers) return;
    savedHandlers = {};
    stubHandlers = {};
    for (var i = 0; i < GAME_HANDLER_KEYS.length; i++) {
      var key = GAME_HANDLER_KEYS[i];
      savedHandlers[key] = window[key];
      /* eslint-disable no-loop-func */
      var stub = function (e) {
        if (e && typeof e.preventDefault === 'function') e.preventDefault();
        if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
      };
      /* eslint-enable no-loop-func */
      stubHandlers[key] = stub;
      try {
        window[key] = stub;
      } catch (e) {}
    }
  }

  function restoreGameInput() {
    if (!savedHandlers) return;
    for (var i = 0; i < GAME_HANDLER_KEYS.length; i++) {
      var key = GAME_HANDLER_KEYS[i];
      try {
        // Only restore if the page has not replaced our stub in the meantime.
        if (window[key] === stubHandlers[key]) window[key] = savedHandlers[key];
      } catch (e) {}
    }
    savedHandlers = null;
    stubHandlers = null;
  }

  function dragMatches(e) {
    if (!drag) return false;
    if (drag.pointerId === undefined || e.pointerId === undefined) return true;
    return drag.pointerId === e.pointerId;
  }

  function onShieldEvent(e) {
    // Dragging the panel tracks the pointer outside the host, but the wall of
    // page input still holds: route drag pointer events internally instead of
    // letting them propagate to page listeners.
    if (drag) {
      if (e.type === 'pointermove' && dragMatches(e)) {
        if (e.cancelable) e.preventDefault();
        e.stopImmediatePropagation();
        onDragMove(e);
        return;
      }
      if ((e.type === 'pointerup' || e.type === 'pointercancel') && dragMatches(e)) {
        if (e.cancelable) e.preventDefault();
        e.stopImmediatePropagation();
        onDragEnd(e);
        return;
      }
    }
    if (isPanelEvent(e)) return;
    if (e.cancelable) e.preventDefault();
    e.stopImmediatePropagation();
  }

  function onShieldKey(e) {
    var action = hotkeyAction(e);
    if (action) {
      if (e.cancelable) e.preventDefault();
      e.stopImmediatePropagation();
      if (action === 'B') setHidden(!state.hidden);
      else if (action === 'T') toggleTakeover();
      else if (action === 'X') stopTakeover(false, 'hotkey release');
      return;
    }
    if (isPanelEvent(e)) return;
    if (e.cancelable) e.preventDefault();
    e.stopImmediatePropagation();
  }

  function onShieldFocus(e) {
    if (isPanelEvent(e)) return;
    if (e.cancelable) e.preventDefault();
    e.stopImmediatePropagation();
    var target = e.target;
    if (target && typeof target.blur === 'function') target.blur();
  }

  function installInputLockStyle() {
    if (!document.documentElement || document.getElementById(INPUT_LOCK_STYLE_ID)) return;
    var style = document.createElement('style');
    style.id = INPUT_LOCK_STYLE_ID;
    style.textContent = [
      'html > body,',
      'html > body *,',
      'html > *:not(#slither-trainer-host),',
      'html > *:not(#slither-trainer-host) * {',
      '  pointer-events: none !important;',
      '  user-select: none !important;',
      '  -webkit-user-select: none !important;',
      '  -webkit-user-drag: none !important;',
      '}',
      'html > body { cursor: default !important; }'
    ].join('\n');
    (document.head || document.documentElement).appendChild(style);
  }

  function installInputShield() {
    installInputLockStyle();
    var opts = { capture: true, passive: false };
    for (var i = 0; i < BLOCK_EVENTS.length; i++) {
      window.addEventListener(BLOCK_EVENTS[i], onShieldEvent, opts);
    }
    window.addEventListener('keydown', onShieldKey, true);
    window.addEventListener('keyup', onShieldKey, true);
    window.addEventListener('keypress', onShieldKey, true);
    window.addEventListener('focusin', onShieldFocus, true);
  }

  function installPanelShield() {
    var stop = function (e) { e.stopPropagation(); };
    var types = ['mousemove', 'pointermove', 'touchmove',
      'mousedown', 'mouseup', 'pointerdown', 'pointerup',
      'touchstart', 'touchend', 'click', 'dblclick', 'contextmenu', 'wheel',
      'keydown', 'keyup', 'keypress', 'beforeinput', 'input', 'change',
      'focusin', 'focusout', 'selectstart', 'copy', 'cut', 'paste',
      'dragstart', 'drag', 'drop'];
    for (var i = 0; i < types.length; i++) {
      host.addEventListener(types[i], stop, { passive: false });
    }
  }

  // ---- takeover --------------------------------------------------------
  function resetHuntState(full) {
    state.huntTargetId = null;
    state.huntTarget = null;
    state.huntUntil = 0;
    state.huntCooldownId = null;
    state.huntCooldownUntil = 0;
    state.cutBoostCooldownUntil = 0;
    state.chaseBoostCooldownUntil = 0;
    state.huntBoostCooldownUntil = 0;
    state.chaseUntil = 0;
    state.escapeHeading = null;
    state.escapeThreatId = null;
    state.escapeUntil = 0;
    state.bodyCautionUntil = 0;
    state.migrateHeading = null;
    state.migrateUntil = 0;
    if (full) {
      state.kills = 0;
      state.corpse = null;
      state.deadIds = {};
      state.danger = 0;
      state.nearest = null;
    }
  }

  function beginTakeover(source) {
    var me = liveSelf();
    if (!me) {
      armTakeover();
      return false;
    }
    if (state.takeover) return true;
    state.takeover = true;
    state.armed = true;
    state.sessionId = num(me.id, state.sessionId);
    state.missingSince = 0;
    state.heading = num(me.ang, 0);
    state.boost = false;
    state.boostUntil = 0;
    state.boostCooldownUntil = 0;
    resetHuntState(false);
    state.mode = 'cruise';
    state.clearance = null;
    silenceGameInput();
    applySteering(state.heading, false);
    sampleSnapshot(me, performance.now());
    state.lastUiAt = 0;
    updateUi(performance.now());
    console.info('[trainer] takeover active on run', me.id, source ? '(' + source + ')' : '');
    return true;
  }

  function armTakeover() {
    if (state.takeover) return;
    state.armed = true;
    state.mode = 'idle';
    state.boost = false;
    state.boostUntil = 0;
    state.boostCooldownUntil = 0;
    resetHuntState(false);
    releaseSteering();
    state.lastUiAt = 0;
    updateUi(performance.now());
    console.info('[trainer] armed; waiting for a live run');
  }

  function stopTakeover(keepArmed, reason) {
    var was = state.takeover;
    state.takeover = false;
    state.armed = !!keepArmed;
    state.missingSince = 0;
    state.boost = false;
    state.boostUntil = 0;
    state.boostCooldownUntil = 0;
    resetHuntState(false);
    state.mode = 'idle';
    state.clearance = null;
    // Only touch the game's steering if this call actually ends control.
    // Otherwise the emergency-release hotkey would yank an idle player's
    // snake toward its current heading.
    if (was) releaseSteering();
    restoreGameInput();
    state.lastUiAt = 0;
    updateUi(performance.now());
    if (was) console.info('[trainer] released:', reason || 'released');
  }

  function toggleTakeover() {
    if (state.takeover || state.armed) {
      stopTakeover(false, 'toggle');
    } else if (liveSelf()) {
      beginTakeover('toggle');
    } else {
      armTakeover();
    }
  }

  // ---- main loop -------------------------------------------------------
  function tick(now) {
    requestAnimationFrame(tick);

    state.frames++;
    if (now - state.fpsAt >= 500) {
      state.fps = Math.round((state.frames * 1000) / Math.max(1, now - state.fpsAt));
      state.frames = 0;
      state.fpsAt = now;
    }

    var me = liveSelf();
    if (me) {
      state.missingSince = 0;
      var id = num(me.id, 0);
      if (state.sessionId !== id) {
        state.sessionId = id;
        state.startPending = false;
        state.heading = num(me.ang, 0);
        state.boost = false;
        state.boostUntil = 0;
        state.boostCooldownUntil = 0;
        resetHuntState(true);
        state.mode = 'cruise';
        state.snapshot = null;
        if (state.armed && !state.takeover) beginTakeover('new run');
      }
      if (state.takeover) {
        controlTick(me, now);
      } else if (now - state.lastRadarAt >= 120) {
        sampleSnapshot(me, now);
      }
    } else {
      // A transient disconnect can clear window.playing and window.slither
      // for a few frames while the client reconnects to the same run. Do not
      // release on the first missing frame: that leaves a healthy snake
      // unsteered. A sustained loss is still treated as the session ending;
      // the trainer never clicks Play on its own.
      if (!state.missingSince) state.missingSince = now;
      var sessionGone = now - state.missingSince >= TUNE.SESSION_GRACE_MS;
      if (state.takeover && sessionGone) {
        stopTakeover(true, 'session ended');
      }
      if (state.sessionId !== null && (!state.takeover || sessionGone)) {
        state.sessionId = null;
        state.missingSince = 0;
        state.snapshot = null;
        state.mode = 'idle';
        state.heading = 0;
        state.clearance = null;
        state.threats = 0;
        state.boost = false;
        state.boostUntil = 0;
        state.boostCooldownUntil = 0;
        state.coverage = 0;
        state.mapHeading = null;
        state.mapTarget = null;
        resetHuntState(true);
      }
    }

    updateUi(now);
  }

  // ---- boot ------------------------------------------------------------
  function boot() {
    if (!document.documentElement) {
      setTimeout(boot, 50);
      return;
    }
    buildPanel();
    bindUi();
    installInputShield();
    installPanelShield();
    requestAnimationFrame(tick);

    window.__slitherTrainer = {
      version: VERSION,
      state: state,
      settings: state.settings,
      tune: TUNE,
      show: function () { setHidden(false); },
      hide: function () { setHidden(true); },
      arm: armTakeover,
      start: function () { return beginTakeover('api'); },
      release: function () { stopTakeover(false, 'api release'); },
      toggle: toggleTakeover,
      planner: {
        choosePlan: choosePlan,
        evaluatePath: evaluatePath,
        collectThreats: collectThreats,
        collectSelfBody: collectSelfBody,
        collectFoods: collectFoods,
        assessDanger: assessDanger,
        selectHuntTarget: selectHuntTarget,
        detectCorpse: detectCorpse,
        enrichFoodDensity: enrichFoodDensity,
        mapSample: mapSample,
        mapChooseFrontier: mapChooseFrontier,
        mapReset: mapReset,
        arenaInfo: arenaInfo
      }
    };

    console.info('[trainer] panel ready v' + VERSION +
      ' \u2014 page input is locked; Start run/Play again is explicit.');
  }

  boot();
})();


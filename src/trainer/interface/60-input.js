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


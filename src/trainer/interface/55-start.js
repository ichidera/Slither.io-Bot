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

(function () {
  'use strict';
  if (window.__slitherOverlayGuard) return;
  window.__slitherOverlayGuard = true;

  var STYLE_ID = 'slither-overlay-guard-style';
  var SWEEP_MS = 500;
  var COOKIE_RE = /^(?:(?:i\s+)?(?:reject|decline|refuse|deny|disagree|opt[\s-]?out)(?:\s+all)?(?:\s+cookies)?|(?:only|use only|use)(?:\s+strictly)?\s*necessary(?:\s+cookies)?(?:\s+only)?|necessary(?:\s+cookies)?\s+only|only allow necessary cookies|continue without accepting|do not (?:accept|sell|share)(?:\s+all)?)$/i;
  var DISMISS_RE = /^(close|dismiss|no thanks|not now|×|x)$/i;

  var COOKIE_SELECTORS = [
    '#onetrust-banner-sdk',
    '#onetrust-consent-sdk',
    '.onetrust-pc-dark-filter',
    '#CybotCookiebotDialog',
    '#qc-cmp2-container',
    '#didomi-host',
    '.fc-consent-root',
    '.cc-window',
    '.cc-banner',
    '#cookie-banner',
    '#cookie-notice',
    '#cookie-consent',
    '.cookie-consent',
    '.cookie-banner',
    '.cookie-notice',
    '[id*="cookie" i]',
    '[class*="cookie" i]',
    '[id*="consent" i]',
    '[class*="consent" i]',
    '[id*="gdpr" i]',
    '[class*="gdpr" i]'
  ];

  var SOCIAL_SELECTORS = [
    'iframe[src*="/social-box"]',
    'iframe[src*="facebook.com"]',
    'iframe[src*="facebook.net"]',
    'iframe[src*="twitter.com"]',
    'iframe[src*="platform.twitter.com"]',
    'iframe#social',
    '#fb-root',
    '.fb-like',
    '.fb_iframe_widget',
    '.twitter-follow-button',
    'script[src*="connect.facebook.net"]',
    'script[src*="platform.twitter.com"]'
  ];
  var SOCIAL_HIDE_SELECTORS = ['#fbh', '#twth'];

  function appendStyle() {
    if (!document.documentElement || document.getElementById(STYLE_ID)) return;
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = COOKIE_SELECTORS.concat(SOCIAL_SELECTORS, SOCIAL_HIDE_SELECTORS).map(function (selector) {
      return selector + '{display:none !important;visibility:hidden !important;}';
    }).join('\n');
    (document.head || document.documentElement).appendChild(style);
  }

  function labelOf(el) {
    var text = el.innerText || el.value || el.getAttribute('aria-label') ||
      el.getAttribute('title') || '';
    return String(text).replace(/\s+/g, ' ').trim();
  }

  function clickRejectButtons() {
    var nodes = document.querySelectorAll(
      'button, a, input[type="button"], input[type="submit"], [role="button"]'
    );
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (!el.isConnected || el.disabled || el.getAttribute('data-slither-guard-rejected') === '1') continue;
      if (!COOKIE_RE.test(labelOf(el))) continue;
      try {
        el.setAttribute('data-slither-guard-rejected', '1');
        el.click();
      } catch (e) {}
    }
  }

  function clickConsentDismissButtons() {
    var containers = document.querySelectorAll(
      '[role="dialog"], [aria-modal="true"], dialog, ' +
      '[id*="cookie" i], [class*="cookie" i], ' +
      '[id*="consent" i], [class*="consent" i], ' +
      '[id*="gdpr" i], [class*="gdpr" i]'
    );
    for (var i = 0; i < containers.length; i++) {
      var container = containers[i];
      if (!/cookie|consent|gdpr/i.test(container.innerText || '')) continue;
      var nodes = container.querySelectorAll(
        'button, a, input[type="button"], [role="button"]'
      );
      for (var j = 0; j < nodes.length; j++) {
        var el = nodes[j];
        if (!el.isConnected || el.disabled || el.getAttribute('data-slither-guard-rejected') === '1') continue;
        if (!DISMISS_RE.test(labelOf(el))) continue;
        try {
          el.setAttribute('data-slither-guard-rejected', '1');
          el.click();
        } catch (e) {}
      }
    }
  }

  function hideConsentDialogs() {
    var nodes = document.querySelectorAll(
      '[role="dialog"], [aria-modal="true"], dialog'
    );
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      var text = (el.innerText || '').toLowerCase();
      if (!/cookie|consent|gdpr/.test(text)) continue;
      try {
        el.setAttribute('hidden', '');
        el.style.setProperty('display', 'none', 'important');
      } catch (e) {}
    }
  }

  function removeSocialWidgets() {
    for (var i = 0; i < SOCIAL_SELECTORS.length; i++) {
      var nodes = document.querySelectorAll(SOCIAL_SELECTORS[i]);
      for (var j = 0; j < nodes.length; j++) {
        var el = nodes[j];
        if (el.parentNode) el.parentNode.removeChild(el);
      }
    }
  }

  var scheduled = false;
  function sweep() {
    try { appendStyle(); } catch (e) {}
    try { clickRejectButtons(); } catch (e) {}
    try { clickConsentDismissButtons(); } catch (e) {}
    try { hideConsentDialogs(); } catch (e) {}
    try { removeSocialWidgets(); } catch (e) {}
  }

  function scheduleSweep() {
    if (scheduled) return;
    scheduled = true;
    setTimeout(function () {
      scheduled = false;
      sweep();
    }, 30);
  }

  sweep();
  if (document.documentElement && typeof MutationObserver === 'function') {
    var observer = new MutationObserver(scheduleSweep);
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', sweep, { once: true });
  }
  var timer = setInterval(sweep, SWEEP_MS);
  window.addEventListener('pagehide', function () {
    clearInterval(timer);
  }, { once: true });
})();

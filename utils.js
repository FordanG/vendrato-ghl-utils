// utils.js — shared helpers for GHL Utils content scripts.
//
// All GHL Utils content scripts run in the same isolated world and share this
// global scope, so anything assigned to `window` here is available to every
// other script (content.js, quick-navigation.js, contact-field-inspector.js,
// bulk-contact-editor.js, workflow-*.js, revex-auth.js, api-wrapper.js).
//
// This file MUST be listed first in manifest content_scripts so its globals
// exist before any other script runs.
(function () {
  // Idempotent guard — avoid re-defining if injected twice (SPA re-injection).
  if (window.__ghlUtilsCore) return;
  window.__ghlUtilsCore = true;

  // ---------------------------------------------------------------------------
  // Debug logging
  // ---------------------------------------------------------------------------
  // Verbose logs are OFF in production so we never leak contact data / payloads
  // into the page's DevTools console. Support can enable them at runtime without
  // a rebuild via:  localStorage.setItem('ghlUtilsDebug', 'true')
  let DEBUG = false;
  try {
    DEBUG = DEBUG || localStorage.getItem('ghlUtilsDebug') === 'true';
  } catch (_) {
    // localStorage can throw in sandboxed frames — fall back to off.
  }

  const PREFIX = '[GHL Utils]';
  const GHLLog = {
    debug: (...args) => { if (DEBUG) console.log(PREFIX, ...args); },
    warn: (...args) => { if (DEBUG) console.warn(PREFIX, ...args); },
    // Errors always surface — they're useful in bug reports and don't leak
    // sensitive payloads the way debug logs do.
    error: (...args) => { console.error(PREFIX, ...args); },
    get enabled() { return DEBUG; },
  };

  // ---------------------------------------------------------------------------
  // Toast notifications (single canonical implementation)
  // ---------------------------------------------------------------------------
  const TOAST_BACKGROUNDS = {
    success: 'linear-gradient(135deg, #4CAF50 0%, #66BB6A 100%)',
    info: '#3b82f6',
    warning: '#f59e0b',
    error: '#ef4444',
  };

  /**
   * Show a toast notification.
   * Back-compatible with the historical call shapes used across the codebase:
   *   showToast('Saved')
   *   showToast('Saved', 3000, 'success')          // (message, duration, type)
   *   showToast('Saved', { duration: 3000, type: 'success' })
   */
  function showToast(message, durationOrOpts, maybeType) {
    let duration = 2500;
    let type = 'success';

    if (typeof durationOrOpts === 'number') {
      duration = durationOrOpts;
      if (maybeType) type = maybeType;
    } else if (durationOrOpts && typeof durationOrOpts === 'object') {
      if (typeof durationOrOpts.duration === 'number') duration = durationOrOpts.duration;
      if (durationOrOpts.type) type = durationOrOpts.type;
    }

    const toast = document.createElement('div');
    toast.style.cssText = `
      position: fixed;
      bottom: 20px;
      right: 20px;
      background: ${TOAST_BACKGROUNDS[type] || TOAST_BACKGROUNDS.info};
      color: white;
      padding: 12px 20px;
      border-radius: 8px;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
      z-index: 999999999;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      font-size: 14px;
      max-width: 400px;
      transform: translateX(400px);
      opacity: 0;
      transition: all 0.3s ease-out;
    `;
    toast.textContent = message;
    document.body.appendChild(toast);

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        toast.style.transform = 'translateX(0)';
        toast.style.opacity = '1';
      });
    });

    setTimeout(() => {
      toast.style.transform = 'translateX(400px)';
      toast.style.opacity = '0';
      setTimeout(() => {
        if (toast.parentNode) toast.remove();
      }, 300);
    }, duration);

    return toast;
  }

  // ---------------------------------------------------------------------------
  // Exports
  // ---------------------------------------------------------------------------
  window.GHLLog = GHLLog;
  window.ghlUtilsShowToast = showToast;       // historical name used everywhere
  window.GHLUtils = { showToast, log: GHLLog, get debug() { return DEBUG; } };
})();

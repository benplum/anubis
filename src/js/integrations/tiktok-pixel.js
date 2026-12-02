let tiktokHeld = false;
let tiktokGranted = false;

// The TikTok snippet keeps an existing `window.ttq` (`w[t] = w[t] || []`) and its loader
// replays queued `[method, ...args]` entries, so calls are queued in the same shape when
// the pixel (or a snippet without the consent methods in `ttq.methods`) isn't ready.
function callTikTok(method) {
  const ttq = window.ttq;
  if (ttq && typeof ttq[method] === 'function') {
    ttq[method]();
    return;
  }
  window.ttq = ttq || [];
  if (typeof window.ttq.push === 'function') {
    window.ttq.push([method]);
  }
}

// TikTok's Cookie Consent Mode wants holdConsent before ttq.load(). While held, the pixel
// sends nothing and grantConsent later sends the held events (so a grant mid-page still
// records the page view), whereas revokeConsent discards them. Denied consent therefore
// stays on hold, and revokeConsent is only sent when a grant is withdrawn on this page.
// Hold and revoke both still set the _ttp ID cookie unless cookies are disabled.
function applyTikTok(consent) {
  if (!tiktokHeld) {
    tiktokHeld = true;
    callTikTok('holdConsent');
  }
  const granted = consent.ad_storage === 'granted';
  callTikTok(granted ? 'enableCookie' : 'disableCookie');
  if (granted) {
    callTikTok('grantConsent');
  } else if (tiktokGranted) {
    callTikTok('revokeConsent');
  }
  tiktokGranted = granted;
}

export default {
  id: 'tiktokPixel',
  apply(command, consent) {
    applyTikTok(consent);
  },
};

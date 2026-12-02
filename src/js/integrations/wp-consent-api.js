// WP Consent API category -> Google consent key. `functional` is WordPress's necessary
// category and is always allowed.
const WP_CONSENT_KEYS = {
  preferences: 'functionality_storage',
  statistics: 'analytics_storage',
  'statistics-anonymous': 'analytics_storage',
  marketing: 'ad_storage',
};

let wpConsent = null;
let wpPending = false;
let wpTypeDefined = false;

function sendWpConsent() {
  if (typeof window.wp_set_consent !== 'function') {
    return false;
  }
  Object.keys(wpConsent).forEach((category) => {
    try {
      window.wp_set_consent(category, wpConsent[category]);
    } catch (error) {
      if (typeof console !== 'undefined' && console.error) {
        console.error('[Anubis] wp_set_consent failed', error);
      }
    }
  });
  return true;
}

// wp-consent-api.js usually loads in the footer, after Anubis, and declares
// `wp_set_consent` as a global function (which replaces any trap), so the choice is
// retried at DOMContentLoaded and load. The consent type is a plain global that
// WordPress plugins read when they check consent, so it is set immediately.
function applyWpConsentApi(consent, options) {
  window.wp_consent_type = options.defaultMode === 'opt-out' ? 'optout' : 'optin';
  if (!wpTypeDefined && typeof document !== 'undefined' && typeof CustomEvent === 'function') {
    wpTypeDefined = true;
    document.dispatchEvent(new CustomEvent('wp_consent_type_defined'));
  }

  wpConsent = { functional: 'allow' };
  Object.keys(WP_CONSENT_KEYS).forEach((category) => {
    wpConsent[category] = consent[WP_CONSENT_KEYS[category]] === 'granted' ? 'allow' : 'deny';
  });

  if (sendWpConsent()) {
    wpPending = false;
    return;
  }
  if (!wpPending && typeof document !== 'undefined') {
    wpPending = true;
    const retry = () => {
      if (wpPending && sendWpConsent()) {
        wpPending = false;
      }
    };
    document.addEventListener('DOMContentLoaded', retry, { once: true });
    window.addEventListener('load', retry, { once: true });
  }
}

export default {
  id: 'wpConsentApi',
  apply(command, consent, options) {
    applyWpConsentApi(consent, options);
  },
};

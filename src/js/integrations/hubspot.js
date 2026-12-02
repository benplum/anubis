// HubSpot only takes consent from `_hsp` with its own banner turned off, and that flag
// must be set before HubSpot's banner code loads, so it is set with the first signal.
// `_hsp` is a queue HubSpot replays on load, so HubSpot may load before or after Anubis.
function applyHubSpot(consent) {
  window.disableHubSpotCookieBanner = true;
  window._hsp = window._hsp || [];
  window._hsp.push(['setHubSpotConsent', {
    analytics: consent.analytics_storage === 'granted',
    advertisement: consent.ad_storage === 'granted',
    functionality: consent.functionality_storage === 'granted',
  }]);
}

export default {
  id: 'hubspot',
  apply(command, consent) {
    applyHubSpot(consent);
  },
};

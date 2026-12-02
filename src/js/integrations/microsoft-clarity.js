// Microsoft Clarity has its own consent API (consentv2). Its snippet keeps an existing
// `window.clarity` queue and replays it on load, so a matching stub lets the call land
// before Clarity does, with no trap needed.
function applyMicrosoftClarity(consent) {
  window.clarity = window.clarity || function clarity() {
    (window.clarity.q = window.clarity.q || []).push(arguments);
  };
  window.clarity('consentv2', {
    ad_Storage: consent.ad_storage === 'granted' ? 'granted' : 'denied',
    analytics_Storage: consent.analytics_storage === 'granted' ? 'granted' : 'denied',
  });
}

export default {
  id: 'microsoftClarity',
  apply(command, consent) {
    applyMicrosoftClarity(consent);
  },
};

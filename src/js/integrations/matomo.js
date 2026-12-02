let consentRequired = false;
let matomoGranted = false;

// Matomo's `_paq` is a queue its tracker replays, and Anubis runs before the Matomo
// snippet, so `requireConsent` lands ahead of `trackPageView`. While consent is required,
// Matomo holds this page's tracking requests and `setConsentGiven` sends them, so a grant
// mid-page still records the page view. `setConsentGiven` lasts one page, which matches
// Anubis re-sending the choice on every page. A remembered consent (`mtm_consent`, from
// `rememberConsentGiven`) makes Matomo ignore `requireConsent`, so it is cleared with
// `forgetConsentGiven` when consent is denied, as is a grant withdrawn on this page.
function applyMatomo(consent) {
  window._paq = window._paq || [];
  if (!consentRequired) {
    consentRequired = true;
    window._paq.push(['requireConsent']);
  }
  const granted = consent.analytics_storage === 'granted';
  if (granted) {
    window._paq.push(['setConsentGiven']);
  } else if (matomoGranted || /(?:^|;\s*)mtm_consent=/.test(document.cookie)) {
    window._paq.push(['forgetConsentGiven']);
  }
  matomoGranted = granted;
}

export default {
  id: 'matomo',
  apply(command, consent) {
    applyMatomo(consent);
  },
};

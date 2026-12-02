let sentDefault = false;

// Microsoft UET Consent Mode only honors ad_storage. Pushing to the uetq array
// before the UET tag loads is Microsoft's documented pattern.
function applyMicrosoftUet(command, consent) {
  window.uetq = window.uetq || [];
  const uetConsent = { ad_storage: consent.ad_storage === 'granted' ? 'granted' : 'denied' };
  // UET requires a default; send one first if UET was only enabled by a region override.
  if (!sentDefault) {
    sentDefault = true;
    window.uetq.push('consent', 'default', uetConsent);
    if (command === 'default') {
      return;
    }
  }
  window.uetq.push('consent', command, uetConsent);
}

export default {
  id: 'microsoftUet',
  apply(command, consent) {
    applyMicrosoftUet(command, consent);
  },
};

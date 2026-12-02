// Before `posthog.init()`, the snippet's `window.posthog` is a plain array without the
// method stubs, and the library runs queued `[method, ...args]` entries when it loads,
// so calls are queued in that shape until the methods exist. PostHog only captures its
// `$opt_in` event when the visitor was not already opted in, so re-sending the choice on
// every page is harmless.
function callPostHog(method) {
  const posthog = window.posthog;
  if (posthog && typeof posthog[method] === 'function') {
    posthog[method]();
    return;
  }
  window.posthog = posthog || [];
  if (typeof window.posthog.push === 'function') {
    window.posthog.push([method]);
  }
}

function applyPostHog(consent) {
  callPostHog(consent.analytics_storage === 'granted' ? 'opt_in_capturing' : 'opt_out_capturing');
}

export default {
  id: 'posthog',
  apply(command, consent) {
    applyPostHog(consent);
  },
};

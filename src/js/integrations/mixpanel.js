// Before `mixpanel.init()`, the snippet's `window.mixpanel` is a plain array without the
// method stubs, and the library runs queued `[method, ...args]` entries when it loads,
// so calls are queued in that shape until the methods exist. Mixpanel keeps the choice
// in its own storage, so re-sending it on every page is harmless.
function callMixpanel(method, options) {
  const mixpanel = window.mixpanel;
  if (mixpanel && typeof mixpanel[method] === 'function') {
    mixpanel[method](options);
    return;
  }
  window.mixpanel = mixpanel || [];
  if (typeof window.mixpanel.push === 'function') {
    window.mixpanel.push([method, options]);
  }
}

// opt_out_tracking() deletes the identified user's Mixpanel profile by default and
// opt_in_tracking() tracks an `$opt_in` event on every call, so both are turned off.
function applyMixpanel(consent) {
  if (consent.analytics_storage === 'granted') {
    callMixpanel('opt_in_tracking', { track: false });
  } else {
    callMixpanel('opt_out_tracking', { delete_user: false });
  }
}

export default {
  id: 'mixpanel',
  apply(command, consent) {
    applyMixpanel(consent);
  },
};

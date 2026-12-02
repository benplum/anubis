// Adobe Experience Platform Web SDK (alloy). setConsent with the Adobe 1.0 standard;
// Adobe keeps a hash of the last consent sent and only calls its servers when it changes,
// so re-sending it on every page is cheap. Sites must configure `defaultConsent:
// 'pending'`, or alloy collects before the choice arrives.
//
// Before alloy loads, Anubis creates the same queue stub as Adobe's base code (which then
// leaves it alone) and records the instance in `__alloyNS`. Every command before
// `configure` fails, so a `configure` queued through the stub is moved ahead of the
// consent call. Adobe Tags configures the instance itself before draining the queue.

function getInstanceName(options) {
  const name = options.integrationOptions && options.integrationOptions.adobeInstance;
  return typeof name === 'string' && name ? name : 'alloy';
}

function ensureAlloy(name) {
  if (typeof window[name] === 'function') {
    return window[name];
  }
  (window.__alloyNS = window.__alloyNS || []).push(name);
  const stub = function alloyStub() {
    const args = arguments;
    return new Promise((resolve, reject) => {
      const entry = [resolve, reject, args];
      if (args[0] === 'configure') {
        stub.q.unshift(entry);
      } else {
        stub.q.push(entry);
      }
    });
  };
  stub.q = [];
  window[name] = stub;
  return stub;
}

let sentIn = false;

// A visitor who hasn't chosen yet is left on Adobe's 'pending', where alloy holds events
// and sends them if consent is given later on the page (an 'out' would discard them).
// 'out' is sent for a decision (a choice or a privacy signal) and for a withdrawn grant.
function applyAdobe(consent, options, context) {
  const granted = consent.analytics_storage === 'granted';
  if (!granted && !(context && context.decided) && !sentIn) {
    return;
  }
  sentIn = granted;
  const alloy = ensureAlloy(getInstanceName(options));
  const general = granted ? 'in' : 'out';
  const result = alloy('setConsent', {
    consent: [{ standard: 'Adobe', version: '1.0', value: { general } }],
  });
  if (result && typeof result.catch === 'function') {
    result.catch((error) => {
      console.error('[Anubis] Adobe setConsent failed', error);
    });
  }
}

export default {
  id: 'adobeWebSdk',
  apply(command, consent, options, context) {
    applyAdobe(consent, options, context);
  },
};

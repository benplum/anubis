// Amplitude's snippet keeps an existing `window.amplitude` that it has not set up yet
// (`e.amplitude || { _q: [], _iq: {} }`) and the SDK runs its `_q` entries in order when
// it loads, so the call is queued in that shape until `setOptOut` exists.
function applyAmplitude(consent) {
  const optOut = consent.analytics_storage !== 'granted';
  const amplitude = window.amplitude;
  if (amplitude && typeof amplitude.setOptOut === 'function') {
    amplitude.setOptOut(optOut);
    return;
  }
  window.amplitude = amplitude || { _q: [], _iq: {} };
  if (Array.isArray(window.amplitude._q)) {
    window.amplitude._q.push({ name: 'setOptOut', args: [optOut] });
  }
}

export default {
  id: 'amplitude',
  apply(command, consent) {
    applyAmplitude(consent);
  },
};

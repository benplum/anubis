let disabled = false;
let trapInstalled = false;

// Intercom has no consent method, but `disabled: true` in its settings keeps the
// Messenger from booting and from setting cookies. Intercom merges `window.intercomSettings`
// into boot, and sites usually assign that object wholesale, so Anubis traps the
// assignment to keep the flag in it. Anubis never creates `window.Intercom`: the snippet
// skips loading the Messenger when it already exists.
function installSettingsTrap() {
  const descriptor = Object.getOwnPropertyDescriptor(window, 'intercomSettings');
  if (trapInstalled || (descriptor && !descriptor.configurable)) {
    return;
  }
  trapInstalled = true;
  let value = window.intercomSettings;
  Object.defineProperty(window, 'intercomSettings', {
    configurable: true,
    enumerable: true,
    get() {
      return value;
    },
    set(next) {
      value = next;
      if (disabled && value && typeof value === 'object') {
        value.disabled = true;
      }
    },
  });
}

function applyIntercom(command, consent) {
  const granted = consent.functionality_storage === 'granted';
  installSettingsTrap();
  const wasDisabled = disabled;
  disabled = !granted;
  if (!granted) {
    window.intercomSettings = window.intercomSettings || {};
    window.intercomSettings.disabled = true;
    // A Messenger already running on this page is shut down (which clears its cookies).
    if (command === 'update' && !wasDisabled && typeof window.Intercom === 'function') {
      window.Intercom('shutdown');
    }
    return;
  }
  if (window.intercomSettings && window.intercomSettings.disabled) {
    delete window.intercomSettings.disabled;
  }
  if (wasDisabled && typeof window.Intercom === 'function') {
    window.Intercom('boot', Object.assign({}, window.intercomSettings, { disabled: false }));
  }
}

export default {
  id: 'intercom',
  apply(command, consent) {
    applyIntercom(command, consent);
  },
};

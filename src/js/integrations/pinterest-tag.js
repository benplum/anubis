let consentGranted = null;
let pageDropped = false;
let trapInstalled = false;

// The Pinterest snippet only installs when `window.pintrk` is missing, so Anubis can't
// create it. Trap the snippet's assignment and queue `setconsent` on the first lookup
// after its queue exists, which is the snippet's own `pintrk('load', ...)` call.
function installPinterestTrap() {
  const descriptor = Object.getOwnPropertyDescriptor(window, 'pintrk');
  if (trapInstalled || (descriptor && !descriptor.configurable)) {
    return;
  }
  trapInstalled = true;
  let value;
  Object.defineProperty(window, 'pintrk', {
    configurable: true,
    enumerable: true,
    get() {
      if (typeof value === 'function' && Array.isArray(value.queue)) {
        Object.defineProperty(window, 'pintrk', {
          configurable: true, enumerable: true, writable: true, value,
        });
        value.queue.push(['setconsent', consentGranted]);
        pageDropped = !consentGranted;
      }
      return value;
    },
    set(next) {
      value = next;
    },
  });
}

// pintrk('setconsent', false) drops events (not held) and deletes Pinterest's cookies and
// storage; the default is true and is not remembered, so it is sent on every page. A
// page view dropped while denied is sent again when consent is granted on the same page.
function applyPinterest(consent) {
  const granted = consent.ad_storage === 'granted';
  consentGranted = granted;
  if (typeof window.pintrk !== 'function') {
    installPinterestTrap();
    return;
  }
  window.pintrk('setconsent', granted);
  if (!granted) {
    pageDropped = true;
  } else if (pageDropped) {
    pageDropped = false;
    window.pintrk('page');
  }
}

export default {
  id: 'pinterestTag',
  apply(command, consent) {
    applyPinterest(consent);
  },
};

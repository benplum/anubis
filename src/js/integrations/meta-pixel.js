let metaAction = '';
let metaPending = false;

// Meta requires fbq('consent', ...) before fbq('init'), but the pixel snippet usually
// loads after Anubis (often via GTM). Trap the snippet's `window.fbq = ...` assignment
// and replay the consent call on the first lookup after its queue exists, which is the
// snippet's own `fbq('init', ...)` call.
function installMetaTrap() {
  const descriptor = Object.getOwnPropertyDescriptor(window, 'fbq');
  if (descriptor && !descriptor.configurable) {
    return;
  }

  let value;
  const restore = (current) => {
    Object.defineProperty(window, 'fbq', {
      configurable: true, enumerable: true, writable: true, value: current,
    });
  };

  Object.defineProperty(window, 'fbq', {
    configurable: true,
    enumerable: true,
    get() {
      if (typeof value === 'function' && (value.queue || value.callMethod)) {
        const current = value;
        restore(current);
        if (metaPending) {
          metaPending = false;
          current('consent', metaAction);
        }
      }
      return value;
    },
    set(next) {
      value = next;
    },
  });
}

function applyMetaPixel(consent) {
  metaAction = consent.ad_storage === 'granted' ? 'grant' : 'revoke';
  if (typeof window.fbq === 'function') {
    window.fbq('consent', metaAction);
    return;
  }
  if (!metaPending) {
    metaPending = true;
    installMetaTrap();
  }
}

export default {
  id: 'metaPixel',
  apply(command, consent) {
    applyMetaPixel(consent);
  },
};

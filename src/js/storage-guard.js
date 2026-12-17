import { emitConsentEvent } from './events.js';

// The safety net under tag gating: drops browser-storage writes (cookies, localStorage,
// sessionStorage) for names the site's registry (`cookies`) puts in a category that isn't
// granted. It can't stop server-set cookies (Set-Cookie headers) or other sites' cookies, and a
// tag whose cookie is dropped may still send data, so gating tags stays the main control; what
// the guard blocks is reported (`consent:storage-blocked`) so those tags can be found and gated.

function patternFor(name) {
  const escaped = name.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`);
}

// A cookie write that deletes (Max-Age <= 0, or an Expires in the past) is always allowed. As
// browsers do: the last Max-Age wins, then the last Expires (GA4 writes `expires=` twice, 1970
// then a future date, which sets the cookie).
function isCookieDeletion(raw) {
  const attributes = String(raw).split(';').slice(1).map((part) => {
    const at = part.indexOf('=');
    return at < 0 ? [part.trim().toLowerCase(), ''] : [part.slice(0, at).trim().toLowerCase(), part.slice(at + 1).trim()];
  });
  const last = (name) => attributes.filter(([key]) => key === name).map(([, value]) => value).pop();
  const maxAge = last('max-age');
  if (maxAge !== undefined && /^-?\d+$/.test(maxAge)) {
    return Number(maxAge) <= 0;
  }
  const expires = last('expires');
  return expires !== undefined && Date.parse(expires) <= Date.now();
}

function cookieName(raw) {
  const pair = String(raw).split(';')[0];
  const at = pair.indexOf('=');
  try {
    return decodeURIComponent((at >= 0 ? pair.slice(0, at) : pair).trim());
  } catch (_error) {
    return (at >= 0 ? pair.slice(0, at) : pair).trim();
  }
}

export function normalizeStorageGuard(value) {
  if (value === true) {
    return { enabled: true, cookies: true, localStorage: true, sessionStorage: true, unknown: 'allow' };
  }
  if (!value || typeof value !== 'object') {
    return { enabled: false, cookies: false, localStorage: false, sessionStorage: false, unknown: 'allow' };
  }
  return {
    enabled: value.enabled !== false,
    cookies: value.cookies !== false,
    localStorage: value.localStorage !== false,
    sessionStorage: value.sessionStorage !== false,
    unknown: value.unknown === 'block' ? 'block' : 'allow',
  };
}

/** Anubis's own storage, never blocked. */
function ownKeys(options) {
  return new Set([options.storageKey, `${options.storageKey}-embeds`, options.regionKey || 'consent-region', 'consent-region']);
}

/** Registry entries in `categories` (for clearing on revoke). */
export function registryPatterns(options, categories) {
  return (options.cookies || []).filter((entry) => categories.includes(entry.category)).map((entry) => patternFor(entry.name));
}

/** Clears listed localStorage/sessionStorage keys in revoked categories (cookies are cleared separately). */
export function clearRevokedStorage(options, categories) {
  const patterns = registryPatterns(options, categories);
  if (!patterns.length) {
    return;
  }
  const keep = ownKeys(options);
  ['localStorage', 'sessionStorage'].forEach((area) => {
    let storage = null;
    try {
      storage = window[area];
    } catch (_error) {
      return;
    }
    if (!storage) {
      return;
    }
    Object.keys(storage).forEach((key) => {
      if (!keep.has(key) && patterns.some((pattern) => pattern.test(key))) {
        storage.removeItem(key);
      }
    });
  });
}

/**
 * Installs the guard on this window (and same-origin iframes as they're inserted). Installed
 * only when `storageGuard` is on in the options or any region rule; each write then checks the
 * current options, so region resolution and later choices apply.
 */
export function createStorageGuard(context) {
  const inert = { blocked: () => [], disconnect: () => {} };
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return inert;
  }

  const getOptions = () => context.getOptions();
  const blockedSeen = new Map();
  const restorers = [];
  let cachedOptions = null;
  let cachedEntries = [];

  function settings() {
    return getOptions().storageGuard || normalizeStorageGuard(false);
  }

  function entries() {
    const options = getOptions();
    if (options !== cachedOptions) {
      cachedOptions = options;
      cachedEntries = (options.cookies || []).map((entry) => ({ category: entry.category, pattern: patternFor(entry.name) }));
    }
    return cachedEntries;
  }

  // Whether a write of `name` to `type` may go ahead; reports it once when it may not.
  function allows(type, name) {
    const config = settings();
    if (!config.enabled || !config[type] || !name) {
      return true;
    }
    const options = getOptions();
    if (ownKeys(options).has(name)) {
      return true;
    }
    const entry = entries().find((item) => item.pattern.test(name));
    let allowed;
    if (!entry) {
      allowed = config.unknown !== 'block';
    } else {
      allowed = (options.requiredCategories || []).includes(entry.category) || context.isCategoryAllowed(entry.category);
    }
    if (!allowed) {
      const key = `${type}:${name}`;
      if (!blockedSeen.has(key)) {
        const record = { type, name, category: entry ? entry.category : '' };
        blockedSeen.set(key, record);
        emitConsentEvent('consent:storage-blocked', record);
      }
    }
    return allowed;
  }

  function patchWindow(win) {
    let doc;
    try {
      doc = win.document;
    } catch (_error) {
      return; // cross-origin
    }
    if (!doc || win.__anubisStorageGuard) {
      return;
    }
    win.__anubisStorageGuard = true;
    // The real storage areas, before the proxies below replace window.localStorage/sessionStorage.
    const areas = { localStorage: areaOf(win, 'localStorage'), sessionStorage: areaOf(win, 'sessionStorage') };

    // Cookies: document.cookie and the Cookie Store API.
    const DocumentProto = win.Document && win.Document.prototype;
    const cookieDescriptor = DocumentProto && Object.getOwnPropertyDescriptor(DocumentProto, 'cookie');
    if (cookieDescriptor && cookieDescriptor.set) {
      Object.defineProperty(DocumentProto, 'cookie', {
        ...cookieDescriptor,
        set(value) {
          const raw = String(value);
          if (isCookieDeletion(raw) || allows('cookies', cookieName(raw))) {
            cookieDescriptor.set.call(this, value);
          }
        },
      });
      restorers.push(() => Object.defineProperty(DocumentProto, 'cookie', cookieDescriptor));
    }
    if (win.cookieStore && typeof win.cookieStore.set === 'function') {
      const store = win.cookieStore;
      const originalSet = store.set;
      store.set = function anubisCookieStoreSet(nameOrOptions, value) {
        const name = typeof nameOrOptions === 'string' ? nameOrOptions : (nameOrOptions && nameOrOptions.name) || '';
        return allows('cookies', name) ? originalSet.call(store, nameOrOptions, value) : Promise.resolve();
      };
      restorers.push(() => { store.set = originalSet; });
    }

    // Storage: setItem, plus property assignment (`localStorage.key = v`) through a proxy.
    const StorageProto = win.Storage && win.Storage.prototype;
    if (StorageProto && typeof StorageProto.setItem === 'function') {
      const originalSetItem = StorageProto.setItem;
      StorageProto.setItem = function anubisSetItem(key, value) {
        const type = this === areas.sessionStorage ? 'sessionStorage' : 'localStorage';
        if (allows(type, String(key))) {
          return originalSetItem.call(this, key, value);
        }
        return undefined;
      };
      restorers.push(() => { StorageProto.setItem = originalSetItem; });
    }
    ['localStorage', 'sessionStorage'].forEach((type) => {
      const real = areas[type];
      if (!real || typeof Proxy === 'undefined') {
        return;
      }
      const proxy = new Proxy(real, {
        get(target, property) {
          const value = Reflect.get(target, property);
          return typeof value === 'function' ? value.bind(target) : value;
        },
        set(target, property, value) {
          if (typeof property !== 'string' || allows(type, property)) {
            target.setItem(property, value);
          }
          return true;
        },
        defineProperty(target, property, descriptor) {
          if (typeof property !== 'string' || allows(type, property)) {
            target.setItem(property, descriptor && 'value' in descriptor ? descriptor.value : '');
          }
          return true;
        },
      });
      try {
        Object.defineProperty(win, type, { configurable: true, enumerable: true, get: () => proxy });
        restorers.push(() => { delete win[type]; });
      } catch (_error) {
        // setItem is still guarded.
      }
    });
  }

  patchWindow(window);

  // Same-origin iframes have their own copies of these APIs: patch each as it's inserted
  // (synchronously, before code that inserted it can write through it).
  function patchFrames(node) {
    if (!node || node.nodeType !== 1) {
      return;
    }
    const frames = node.tagName === 'IFRAME' ? [node] : Array.from(node.querySelectorAll ? node.querySelectorAll('iframe') : []);
    frames.forEach((frame) => {
      try {
        if (frame.contentWindow) {
          patchWindow(frame.contentWindow);
        }
      } catch (_error) {
        // cross-origin
      }
    });
  }
  const intercept = (proto, method, pick) => {
    const original = proto && proto[method];
    if (typeof original !== 'function') {
      return;
    }
    const wrapped = function anubisStorageGuardInsert(...args) {
      const result = original.apply(this, args);
      pick(args).forEach(patchFrames);
      return result;
    };
    proto[method] = wrapped;
    restorers.push(() => {
      if (proto[method] === wrapped) {
        proto[method] = original;
      }
    });
  };
  intercept(Node.prototype, 'appendChild', (args) => [args[0]]);
  intercept(Node.prototype, 'insertBefore', (args) => [args[0]]);
  intercept(Node.prototype, 'replaceChild', (args) => [args[0]]);
  ['append', 'prepend', 'before', 'after', 'replaceWith', 'replaceChildren'].forEach((method) => intercept(Element.prototype, method, (args) => args));
  const observer = typeof MutationObserver !== 'undefined'
    ? new MutationObserver((mutations) => mutations.forEach((m) => m.addedNodes.forEach(patchFrames)))
    : null;
  if (observer) {
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }

  return {
    blocked: () => Array.from(blockedSeen.values()),
    disconnect: () => {
      if (observer) {
        observer.disconnect();
      }
      restorers.reverse().forEach((restore) => restore());
    },
  };
}

function areaOf(win, type) {
  try {
    const descriptor = Object.getOwnPropertyDescriptor(win.Window.prototype, type);
    return descriptor && descriptor.get ? descriptor.get.call(win) : win[type];
  } catch (_error) {
    return null;
  }
}

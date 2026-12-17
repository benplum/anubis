import { emitConsentEvent } from './events.js';
import { readMirroredObject, writeMirroredObject, clearMirroredObject } from './storage.js';

// Third-party embeds that set cookies or track visitors when they load. Matched against an
// iframe's host + path; `category` is the consent category that loads them. Sites can change a
// category or exempt a vendor with `embeds.vendors`, and gate any other iframe with
// `data-consent-category`.
export const EMBED_VENDORS = [
  { id: 'youtube', name: 'YouTube', category: 'marketing', pattern: /^(?:www\.|m\.)?youtube(?:-nocookie)?\.com\/(?:embed|v)\//i },
  { id: 'vimeo', name: 'Vimeo', category: 'analytics', pattern: /^player\.vimeo\.com\/video\//i },
  { id: 'wistia', name: 'Wistia', category: 'analytics', pattern: /^fast\.wistia\.(?:net|com)\/embed\//i },
  { id: 'vidyard', name: 'Vidyard', category: 'analytics', pattern: /^play\.vidyard\.com\//i },
  { id: 'loom', name: 'Loom', category: 'analytics', pattern: /^(?:www\.)?loom\.com\/embed\//i },
  { id: 'googleMaps', name: 'Google Maps', category: 'marketing', pattern: /^(?:(?:www|maps)\.)?google\.[a-z.]+\/maps(?:\/(?:d\/)?embed|\/?$)/i },
  { id: 'spotify', name: 'Spotify', category: 'marketing', pattern: /^open\.spotify\.com\/embed/i },
  { id: 'soundcloud', name: 'SoundCloud', category: 'marketing', pattern: /^w\.soundcloud\.com\/player/i },
  { id: 'x', name: 'X (Twitter)', category: 'marketing', pattern: /^(?:platform\.twitter\.com|platform\.x\.com|syndication\.twitter\.com)\//i },
  { id: 'instagram', name: 'Instagram', category: 'marketing', pattern: /^(?:www\.)?instagram\.com\/(?:p|reel|tv)\/[^/]+\/embed/i },
  { id: 'facebook', name: 'Facebook', category: 'marketing', pattern: /^(?:www\.)?facebook\.com\/plugins\//i },
  { id: 'tiktok', name: 'TikTok', category: 'marketing', pattern: /^(?:www\.)?tiktok\.com\/(?:embed|player)\//i },
  { id: 'linkedin', name: 'LinkedIn', category: 'marketing', pattern: /^(?:www\.)?linkedin\.com\/embed\//i },
  { id: 'calendly', name: 'Calendly', category: 'preferences', pattern: /^calendly\.com\//i },
  { id: 'typeform', name: 'Typeform', category: 'preferences', pattern: /^(?:form\.typeform\.com|[\w-]+\.typeform\.com)\/to\//i },
];

const PLACEHOLDER_STYLES = 'html,body{margin:0;height:100%}'
  + 'body{box-sizing:border-box;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:16px;text-align:center;'
  + 'font:14px/1.4 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:#1e293b;color:#f8fafc}'
  + 'p{margin:0;max-width:34em}strong{font-size:15px}'
  + 'button{font:inherit;font-weight:600;padding:8px 18px;border:0;border-radius:6px;background:#f8fafc;color:#0f172a;cursor:pointer}'
  + 'button:focus-visible,input:focus-visible{outline:2px solid #93c5fd;outline-offset:2px}'
  + 'label{display:flex;gap:6px;align-items:center;font-size:13px;opacity:.9;cursor:pointer}';

// Where lazy loaders keep an iframe's URL until it scrolls into view. While held, the URL moves
// out of these into data-consent-src: lazysizes navigates the frame itself
// (contentWindow.location.replace), which no setter sees, so it must find nothing to load.
const LAZY_ATTRIBUTES = ['data-src', 'data-lazy-src'];

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fill(template, vendorName) {
  return escapeHtml(String(template || '').replace(/\{vendor\}/g, vendorName));
}

function hostAndPath(url) {
  try {
    const parsed = new URL(url, typeof location !== 'undefined' ? location.href : undefined);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return '';
    }
    return `${parsed.hostname}${parsed.pathname}`;
  } catch (_error) {
    return '';
  }
}

export function matchEmbedVendor(url) {
  const target = hostAndPath(url);
  return target ? EMBED_VENDORS.find((vendor) => vendor.pattern.test(target)) || null : null;
}

function allowanceKey(options) {
  return `${options.storageKey}-embeds`;
}

function readAllowances(options) {
  const stored = readMirroredObject(allowanceKey(options), (parsed) => {
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.vendors)) {
      return { valid: false, expired: false };
    }
    const expiresAt = Number(parsed.expiresAt);
    return Number.isFinite(expiresAt) && Date.now() > expiresAt
      ? { valid: false, expired: true }
      : { valid: true, expired: false };
  }, options.cookieDomain);
  return new Set(stored ? stored.vendors.filter((id) => typeof id === 'string') : []);
}

function writeAllowances(options, vendors) {
  if (!vendors.size) {
    clearMirroredObject(allowanceKey(options), options.cookieDomain);
    return;
  }
  const ttl = Math.max(1, Number(options.cookieMaxAgeSeconds) || 1);
  const now = Date.now();
  writeMirroredObject(allowanceKey(options), { vendors: Array.from(vendors), updatedAt: now, expiresAt: now + ttl * 1000 }, ttl, options.cookieDomain);
}

export function embedAllowanceKey(options) {
  return allowanceKey(options);
}

/**
 * Holds third-party embeds (iframes) until their consent category is allowed, or the visitor
 * loads one from its placeholder. Started synchronously with the script gate, so it sees
 * iframes the parser inserts after Anubis. Blocked iframes keep their element (and layout):
 * the URL moves to `data-consent-src` and a `srcdoc` placeholder offers to load it.
 *
 * `context.getOptions()` and `context.isCategoryAllowed(category)` are read on every check, so
 * region resolution and later choices apply.
 */
export function createEmbedGate(context) {
  const noop = {
    refresh: () => {},
    forget: () => {},
    allowVendor: () => {},
    allowances: () => [],
    disconnect: () => {},
  };
  if (typeof document === 'undefined' || typeof MutationObserver === 'undefined' || typeof HTMLIFrameElement === 'undefined') {
    return noop;
  }

  const getOptions = () => context.getOptions();
  const settings = () => getOptions().embeds || { enabled: false, vendors: {} };
  let allowances = readAllowances(getOptions());
  const loadedOnce = new WeakSet();
  const restorers = [];

  const srcDescriptor = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'src');
  const setNativeSrc = (iframe, value) => {
    if (srcDescriptor && srcDescriptor.set) {
      srcDescriptor.set.call(iframe, value);
    } else {
      nativeSetAttribute.call(iframe, 'src', value);
    }
  };
  const nativeSetAttribute = Element.prototype.setAttribute;

  // What gates this iframe and its URL, or null when it isn't gated.
  function classify(iframe, url) {
    const config = settings();
    if (!url || iframe.getAttribute('data-consent-embed') === 'allow') {
      return null;
    }
    const explicit = (iframe.getAttribute('data-consent-category') || '').trim();
    const options = getOptions();
    if (explicit) {
      if ((options.requiredCategories || []).includes(explicit)) {
        return null;
      }
      const vendor = matchEmbedVendor(url);
      return { vendor: vendor || { id: '', name: hostAndPath(url).split('/')[0] || 'this site' }, category: explicit };
    }
    if (!config.enabled) {
      return null;
    }
    const vendor = matchEmbedVendor(url);
    if (!vendor) {
      return null;
    }
    const override = config.vendors ? config.vendors[vendor.id] : undefined;
    if (override === false) {
      return null;
    }
    return { vendor, category: typeof override === 'string' && override ? override : vendor.category };
  }

  function permitted(iframe, info) {
    return loadedOnce.has(iframe)
      || context.isCategoryAllowed(info.category)
      || (info.vendor.id && allowances.has(info.vendor.id));
  }

  function placeholder(info) {
    const strings = getOptions().strings || {};
    const name = info.vendor.name;
    const remember = info.vendor.id
      ? `<label><input type="checkbox" data-remember> ${fill(strings.embedRemember, name)}</label>`
      : '';
    const lang = escapeHtml(document.documentElement.getAttribute('lang') || '');
    return `<!doctype html><html${lang ? ` lang="${lang}"` : ''}><head><meta charset="utf-8">`
      + `<style>${PLACEHOLDER_STYLES}${getOptions().embedStyles || ''}</style></head><body>`
      + `<p><strong>${fill(strings.embedTitle, name)}</strong></p>`
      + `<p>${fill(strings.embedDescription, name)}</p>`
      + `<button type="button" data-load>${fill(strings.buttonLoadEmbed, name)}</button>${remember}`
      + '</body></html>';
  }

  // The placeholder is same-origin (srcdoc), so its button is wired from here: no inline
  // script, which a site's Content-Security-Policy could block.
  function wire(iframe) {
    let doc = null;
    try {
      doc = iframe.contentDocument;
    } catch (_error) {
      return;
    }
    if (doc && doc.URL === 'about:blank' && iframe.hasAttribute('data-consent-blocked')) {
      showPlaceholderAgain(iframe);
      return;
    }
    const button = doc && doc.querySelector('[data-load]');
    if (!button || button.hasAttribute('data-wired')) {
      return;
    }
    button.setAttribute('data-wired', '1');
    button.addEventListener('click', () => {
      const remember = doc.querySelector('[data-remember]');
      const vendorId = iframe.getAttribute('data-consent-blocked') || '';
      if (remember && remember.checked && vendorId) {
        allowVendor(vendorId);
        return;
      }
      loadedOnce.add(iframe);
      emitConsentEvent('consent:embed-allowed', { vendor: vendorId, remember: false, src: iframe.getAttribute('data-consent-src') || '' });
      load(iframe);
    });
  }

  // Chromium ignores a srcdoc set while a src-less iframe's initial about:blank is still being
  // committed (a parsed <iframe data-src>): the frame stays blank. Setting it again works.
  function showPlaceholderAgain(iframe) {
    const markup = iframe.getAttribute('srcdoc');
    if (markup) {
      nativeSetAttribute.call(iframe, 'srcdoc', markup);
    }
  }

  function placeholderMissing(iframe) {
    try {
      return iframe.hasAttribute('data-consent-blocked') && Boolean(iframe.contentDocument) && iframe.contentDocument.URL === 'about:blank';
    } catch (_error) {
      return false;
    }
  }

  function block(iframe, url, info) {
    if (iframe.getAttribute('data-consent-blocked') !== null && iframe.getAttribute('data-consent-src') === url && iframe.hasAttribute('srcdoc')) {
      return;
    }
    nativeSetAttribute.call(iframe, 'data-consent-src', url);
    LAZY_ATTRIBUTES.forEach((name) => {
      if (iframe.getAttribute(name) === url) {
        iframe.removeAttribute(name);
      }
    });
    // A sandbox without allow-same-origin would make the placeholder unreachable (its button
    // could never be wired). Set aside while the placeholder shows; restored before loading.
    if (iframe.hasAttribute('sandbox')) {
      nativeSetAttribute.call(iframe, 'data-consent-sandbox', iframe.getAttribute('sandbox'));
      iframe.removeAttribute('sandbox');
    }
    iframe.removeAttribute('src');
    iframe.removeAttribute('data-consent-loaded');
    nativeSetAttribute.call(iframe, 'data-consent-blocked', info.vendor.id || 'embed');
    nativeSetAttribute.call(iframe, 'srcdoc', placeholder(info));
    if (!iframe.hasAttribute('data-consent-wired')) {
      nativeSetAttribute.call(iframe, 'data-consent-wired', '1');
      iframe.addEventListener('load', () => wire(iframe));
    }
    setTimeout(() => {
      if (placeholderMissing(iframe)) {
        showPlaceholderAgain(iframe);
      }
    }, 0);
    emitConsentEvent('consent:embed-blocked', { vendor: info.vendor.id, category: info.category, src: url });
  }

  function load(iframe, url = iframe.getAttribute('data-consent-src')) {
    if (!url) {
      return;
    }
    iframe.removeAttribute('srcdoc');
    iframe.removeAttribute('data-consent-blocked');
    iframe.removeAttribute('data-consent-src');
    if (iframe.hasAttribute('data-consent-sandbox')) {
      nativeSetAttribute.call(iframe, 'sandbox', iframe.getAttribute('data-consent-sandbox'));
      iframe.removeAttribute('data-consent-sandbox');
    }
    nativeSetAttribute.call(iframe, 'data-consent-loaded', '1');
    // WebKit never loads a new src on a loading="lazy" frame that is already on screen (it waits
    // for an intersection change that doesn't come). Load those eagerly; off-screen ones stay lazy.
    const lazy = iframe.getAttribute('loading');
    const onScreen = lazy === 'lazy' && (() => {
      const box = iframe.getBoundingClientRect();
      return box.width > 0 && box.bottom > 0 && box.right > 0 && box.top < window.innerHeight && box.left < window.innerWidth;
    })();
    if (onScreen) {
      iframe.removeAttribute('loading');
    }
    setNativeSrc(iframe, url);
    if (onScreen) {
      nativeSetAttribute.call(iframe, 'loading', lazy);
    }
  }

  // The URL an iframe would load: its src, the URL we hold for it, or a lazy loader's.
  function pendingUrl(iframe) {
    const src = iframe.getAttribute('src');
    if (src && src !== 'about:blank') {
      return src;
    }
    const held = iframe.getAttribute('data-consent-src');
    if (held) {
      return held;
    }
    const lazy = LAZY_ATTRIBUTES.find((name) => iframe.getAttribute(name));
    return lazy ? iframe.getAttribute(lazy) : '';
  }

  function hasRealSrc(iframe) {
    const src = iframe.getAttribute('src');
    return Boolean(src && src !== 'about:blank');
  }

  function process(iframe) {
    const url = pendingUrl(iframe);
    const info = classify(iframe, url);
    if (!info) {
      return;
    }
    if (permitted(iframe, info)) {
      if (iframe.hasAttribute('data-consent-blocked') || (!hasRealSrc(iframe) && iframe.hasAttribute('data-consent-category'))) {
        load(iframe, url);
      } else if (hasRealSrc(iframe)) {
        // Allowed as it arrived: still ours to stop if consent is withdrawn. (A permitted lazy
        // iframe without a src is left to its lazy loader.)
        nativeSetAttribute.call(iframe, 'data-consent-loaded', '1');
      }
      return;
    }
    block(iframe, url, info);
  }

  // Before insertion (script-created embeds): a blocked iframe never makes a request.
  function gateBeforeInsert(node) {
    if (!node || (node.nodeType !== 1 && node.nodeType !== 11)) {
      return;
    }
    if (node.nodeType === 1 && node.tagName === 'IFRAME') {
      process(node);
      return;
    }
    if (node.firstElementChild) {
      node.querySelectorAll('iframe').forEach(process);
    }
  }

  function intercept(proto, method, pickNodes) {
    const original = proto && proto[method];
    if (typeof original !== 'function') {
      return;
    }
    const wrapped = function anubisEmbedInsert(...args) {
      if (this && this.isConnected) {
        pickNodes(args).forEach(gateBeforeInsert);
      }
      return original.apply(this, args);
    };
    proto[method] = wrapped;
    restorers.push(() => {
      if (proto[method] === wrapped) {
        proto[method] = original;
      }
    });
  }

  const first = (args) => [args[0]];
  const all = (args) => args;
  intercept(Node.prototype, 'appendChild', first);
  intercept(Node.prototype, 'insertBefore', first);
  intercept(Node.prototype, 'replaceChild', first);
  ['append', 'prepend', 'before', 'after', 'replaceWith', 'replaceChildren'].forEach((method) => intercept(Element.prototype, method, all));
  intercept(Element.prototype, 'insertAdjacentElement', (args) => [args[1]]);

  // Lazy loaders and players set `src` later: hold the URL instead of loading it.
  function gatedSrc(iframe, value) {
    const info = classify(iframe, String(value));
    if (!info || permitted(iframe, info)) {
      return false;
    }
    block(iframe, String(value), info);
    return true;
  }

  if (srcDescriptor && srcDescriptor.set) {
    Object.defineProperty(HTMLIFrameElement.prototype, 'src', {
      ...srcDescriptor,
      set(value) {
        if (!gatedSrc(this, value)) {
          srcDescriptor.set.call(this, value);
        }
      },
    });
    restorers.push(() => Object.defineProperty(HTMLIFrameElement.prototype, 'src', srcDescriptor));
  }

  const wrappedSetAttribute = function anubisSetAttribute(name, value) {
    if (this instanceof HTMLIFrameElement && String(name).toLowerCase() === 'src' && gatedSrc(this, value)) {
      return undefined;
    }
    return nativeSetAttribute.call(this, name, value);
  };
  Element.prototype.setAttribute = wrappedSetAttribute;
  restorers.push(() => {
    if (Element.prototype.setAttribute === wrappedSetAttribute) {
      Element.prototype.setAttribute = nativeSetAttribute;
    }
  });

  // Parser-inserted iframes (and innerHTML): the observer runs before the frame's request
  // completes, so blocking here stops it setting cookies.
  const observer = new MutationObserver((mutations) => {
    mutations.forEach((mutation) => {
      if (mutation.type === 'childList') {
        mutation.addedNodes.forEach((node) => {
          if (node.nodeType !== 1) {
            return;
          }
          if (node.tagName === 'IFRAME') {
            process(node);
          } else if (node.querySelectorAll) {
            node.querySelectorAll('iframe').forEach(process);
          }
        });
      } else if (mutation.target && mutation.target.tagName === 'IFRAME' && !mutation.target.hasAttribute('data-consent-blocked')) {
        process(mutation.target);
      }
    });
  });
  observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });

  // Iframes already in the page loaded before Anubis: too late to block, so flag them.
  document.querySelectorAll('iframe[src]').forEach((iframe) => {
    const info = classify(iframe, iframe.getAttribute('src'));
    if (info && !permitted(iframe, info)) {
      nativeSetAttribute.call(iframe, 'data-missed', '1');
      emitConsentEvent('consent:embed-missed', { vendor: info.vendor.id, src: iframe.getAttribute('src') });
    }
  });

  function refresh() {
    document.querySelectorAll('iframe[data-consent-blocked], iframe[data-consent-loaded]').forEach((iframe) => {
      const url = iframe.getAttribute('data-consent-src') || iframe.getAttribute('src') || '';
      const info = classify(iframe, url);
      if (!info) {
        return;
      }
      if (permitted(iframe, info)) {
        if (iframe.hasAttribute('data-consent-blocked')) {
          load(iframe);
        }
      } else if (iframe.hasAttribute('data-consent-loaded')) {
        block(iframe, url, info); // consent withdrawn: stop the embed
      }
    });
  }

  function allowVendor(vendorId) {
    if (!vendorId) {
      return;
    }
    allowances.add(vendorId);
    writeAllowances(getOptions(), allowances);
    emitConsentEvent('consent:embed-allowed', { vendor: vendorId, remember: true });
    refresh();
  }

  // After a choice: Reject All clears every allowance; a category turned off clears its
  // vendors' allowances (an embed allowance never outlives a "no" to its category).
  function forget(categoriesTurnedOff, rejectedAll) {
    // Embeds loaded once from their placeholder stop too.
    document.querySelectorAll('iframe[data-consent-loaded]').forEach((iframe) => {
      const info = loadedOnce.has(iframe) && classify(iframe, iframe.getAttribute('src') || '');
      if (info && (rejectedAll || categoriesTurnedOff.includes(info.category))) {
        loadedOnce.delete(iframe);
      }
    });
    if (!allowances.size) {
      return;
    }
    const config = settings();
    const next = new Set(Array.from(allowances).filter((id) => {
      if (rejectedAll) {
        return false;
      }
      const vendor = EMBED_VENDORS.find((item) => item.id === id);
      const override = vendor && config.vendors ? config.vendors[id] : undefined;
      const category = typeof override === 'string' && override ? override : vendor && vendor.category;
      return !categoriesTurnedOff.includes(category);
    }));
    if (next.size !== allowances.size) {
      allowances = next;
      writeAllowances(getOptions(), allowances);
    }
  }

  return {
    refresh,
    forget,
    allowVendor,
    allowances: () => Array.from(allowances),
    clear: () => {
      document.querySelectorAll('iframe[data-consent-loaded]').forEach((iframe) => loadedOnce.delete(iframe));
      allowances = new Set();
      writeAllowances(getOptions(), allowances);
    },
    disconnect: () => {
      observer.disconnect();
      restorers.forEach((restore) => restore());
    },
  };
}

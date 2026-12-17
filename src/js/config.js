import { readMirroredObject, writeMirroredObject } from './storage.js';
import { normalizeStorageGuard } from './storage-guard.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const REGION_COOKIE_FALLBACK_KEY = 'consent-region';

const EN_STRINGS = {
  bannerTitle: 'Privacy Settings',
  bannerDescription: 'Choose how this site uses cookies and similar technologies.',
  gpcNotice: 'Opt-Out Request Honored',
  statusOptedOut: 'Opt-Out Request Honored',
  statusOptedIn: '',
  buttonCloseNotice: 'Dismiss',
  buttonAccept: 'Accept All',
  buttonReject: 'Reject All',
  buttonManage: 'Manage Choices',
  dialogTitle: 'Privacy Settings',
  dialogDescription: 'Choose which categories to allow.',
  labelRequired: 'Always Enabled',
  labelEnabled: 'Enabled',
  labelDisabled: 'Disabled',
  buttonSave: 'Save Choices',
  buttonCancel: 'Cancel',
  cookieName: 'Name',
  cookieVendor: 'Vendor',
  cookieDomain: 'Domain',
  cookieDuration: 'Duration',
  cookieSession: 'Session',
  embedTitle: 'Content from {vendor}',
  embedDescription: '{vendor} may set cookies and collect data about your visit when this loads.',
  buttonLoadEmbed: 'Load Content',
  embedRemember: 'Always allow {vendor}',
  categories: {
    necessary: {
      label: 'Necessary',
      description: 'Required for core site functionality.',
    },
    marketing: { 
      label: 'Marketing', 
      description: 'Advertising and campaign-related storage.' 
    },
    analytics: { 
      label: 'Analytics', 
      description: 'Measurement and analytics storage.' 
    },
    preferences: { 
      label: 'Preferences', 
      description: 'Remembering settings and personalization.' 
    },
  },
};

const VALID_ACTION_IDS = new Set(['open', 'accept', 'reject', 'save', 'close']);

const DEFAULT_ACTIONS = {
  banner: [
    { id: 'reject', labelKey: 'buttonReject' },
    { id: 'accept', variant: 'primary', labelKey: 'buttonAccept' },
    { id: 'open', variant: 'link', labelKey: 'buttonManage' },
  ],
  dialog: {
    header: [{ id: 'close', variant: 'icon', labelKey: 'buttonCancel', closeDialog: true }],
    footer: [
      { id: 'reject', labelKey: 'buttonReject', closeDialog: true },
      { id: 'accept', labelKey: 'buttonAccept', closeDialog: true },
      { id: 'save', variant: 'primary', labelKey: 'buttonSave', closeDialog: true },
    ],
  },
};

export const DEFAULT_OPTIONS = {
//   version: '1.0.0',
  version: 1,
  storageKey: 'consent-options',
  storageDuration: 180,
  cookieDomain: '',
  waitForUpdate: 500,
  dataLayerName: 'dataLayer',
  adsDataRedaction: false,
  urlPassthrough: false,
  completeConsentKeys: false,
  saleSharingKeys: ['ad_storage', 'ad_user_data', 'ad_personalization'],
  integrations: {
    microsoftUet: false,
    metaPixel: false,
    microsoftClarity: false,
    talkFurther: false,
    hubspot: false,
    wpConsentApi: false,
    tiktokPixel: false,
    mixpanel: false,
    posthog: false,
    amplitude: false,
    matomo: false,
    shopify: false,
    heap: false,
    fullstory: false,
    segment: false,
    adobeWebSdk: false,
    intercom: false,
    pinterestTag: false,
  },
  // Per-integration settings, e.g. { adobeInstance: 'alloy' }.
  integrationOptions: {},
  //
  defaultMode: 'opt-in',
  respectPrivacySignal: true,
  defaultConsent: {},
  unknownPolicy: 'block',
  interceptScripts: true,
  // Third-party embeds (YouTube, Vimeo, maps, social posts …) wait for their category or a
  // click on their placeholder. `false` turns this off; `{ vendors: { youtube: 'analytics' } }`
  // changes a vendor's category, `{ vendors: { googleMaps: false } }` exempts one.
  embeds: true,
  // Drop cookie/localStorage/sessionStorage writes for registry (`cookies`) names whose category
  // isn't granted: a safety net for tags that weren't gated. Off by default; `true`, or
  // { cookies, localStorage, sessionStorage, unknown: 'allow' | 'block' }.
  storageGuard: false,
  // Extra CSS for the embed placeholder (its own document: body, p, strong, button, label).
  embedStyles: '',
  reloadOnRevoke: true,
  revokeCookies: 'all',
  //
  localeActive: '',
  localeFallback: 'en',
  //
  region: '',
  regionOverrides: {},
  regionTimeout: 500,
  regionCache: true,
  regionKey: 'consent-region',
  regionDuration: 1,
  //
  categories: {
    necessary: { consent: ['security_storage'], required: true },
    marketing: { consent: ['ad_storage', 'ad_user_data', 'ad_personalization'], required: false },
    analytics: { consent: ['analytics_storage'], required: false },
    preferences: { consent: ['functionality_storage', 'personalization_storage'], required: false },
  },
  consentMapping: {},
  cookieMapping: {},
  i18n: {
    locales: {
      en: EN_STRINGS,
    },
  },
  links: [],
  styles: '',
  stylesTimeout: 5000,
  className: '',
  equalButtons: false,
  actions: DEFAULT_ACTIONS,
  cookies: [],
};

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function mergeDeep(target, source) {
  const out = { ...target };
  Object.keys(source || {}).forEach((key) => {
    const sourceValue = source[key];
    const targetValue = out[key];
    if (Array.isArray(sourceValue)) {
      out[key] = sourceValue.slice();
      return;
    }
    if (isObject(sourceValue) && isObject(targetValue)) {
      out[key] = mergeDeep(targetValue, sourceValue);
      return;
    }
    out[key] = sourceValue;
  });
  return out;
}

function cloneValue(value) {
  if (Array.isArray(value)) {
    return value.slice();
  }
  if (isObject(value)) {
    return { ...value };
  }
  return value;
}

function hasOwnPath(source, pathParts) {
  let node = source;
  for (let i = 0; i < pathParts.length; i += 1) {
    const part = pathParts[i];
    if (!node || typeof node !== 'object' || !Object.prototype.hasOwnProperty.call(node, part)) {
      return false;
    }
    node = node[part];
  }
  return true;
}

function getPathValue(source, pathParts) {
  let node = source;
  for (let i = 0; i < pathParts.length; i += 1) {
    node = node[pathParts[i]];
  }
  return node;
}

function setPathValue(target, pathParts, value) {
  let node = target;
  for (let i = 0; i < pathParts.length - 1; i += 1) {
    const part = pathParts[i];
    if (!isObject(node[part])) {
      node[part] = {};
    }
    node = node[part];
  }
  node[pathParts[pathParts.length - 1]] = cloneValue(value);
}

const REPLACE_MERGE_PATHS = [
  ['categories'],
  ['links'],
  ['actions', 'banner'],
  ['actions', 'dialog', 'header'],
  ['actions', 'dialog', 'footer'],
];

function applyReplacementPaths(target, source, replacementPaths = REPLACE_MERGE_PATHS) {
  if (!isObject(source)) {
    return target;
  }

  replacementPaths.forEach((pathParts) => {
    if (hasOwnPath(source, pathParts)) {
      setPathValue(target, pathParts, getPathValue(source, pathParts));
    }
  });

  return target;
}

function normalizeAction(item, fallback) {
  const input = isObject(item) ? item : {};
  const candidateId = typeof input.id === 'string' ? input.id.trim() : '';
  const id = VALID_ACTION_IDS.has(candidateId) ? candidateId : fallback.id;
  if (!id || !VALID_ACTION_IDS.has(id)) {
    return null;
  }

  const variantCandidate = typeof input.variant === 'string' ? input.variant.trim() : '';
  const fallbackVariant = typeof fallback.variant === 'string' ? fallback.variant : '';
  const variant = variantCandidate || fallbackVariant || '';

  const normalized = {
    id,
    variant,
    visible: input.visible !== false,
  };

  if (typeof input.label === 'string' && input.label.trim()) {
    normalized.label = input.label.trim();
  } else if (typeof fallback.label === 'string' && fallback.label.trim()) {
    normalized.label = fallback.label.trim();
  }

  if (typeof input.labelKey === 'string' && input.labelKey.trim()) {
    normalized.labelKey = input.labelKey.trim();
  } else if (typeof fallback.labelKey === 'string' && fallback.labelKey.trim()) {
    normalized.labelKey = fallback.labelKey.trim();
  }

  if (typeof input.closeDialog === 'boolean') {
    normalized.closeDialog = input.closeDialog;
  } else if (typeof fallback.closeDialog === 'boolean') {
    normalized.closeDialog = fallback.closeDialog;
  } else {
    normalized.closeDialog = false;
  }

  return normalized;
}

function normalizeActionList(inputList, fallbackList) {
  const source = Array.isArray(inputList) ? inputList : fallbackList;

  function resolveFallback(item) {
    const input = isObject(item) ? item : {};
    const candidateId = typeof input.id === 'string' ? input.id.trim() : '';
    if (candidateId) {
      const matchById = fallbackList.find((fallback) => fallback && fallback.id === candidateId);
      if (matchById) {
        return matchById;
      }
    }
    return {};
  }

  const normalized = source
    .map((item) => normalizeAction(item, resolveFallback(item)))
    .filter(Boolean)
    .filter((item) => item.visible !== false);

  if (normalized.length) {
    return normalized;
  }

  return fallbackList
    .map((item) => normalizeAction(item, item))
    .filter(Boolean)
    .filter((item) => item.visible !== false);
}

// Regulators (e.g. the EDPB cookie banner taskforce) treat a more prominent Accept
// than Reject as a dark pattern. Give both the most prominent variant in the list.
function equalizeAcceptReject(list) {
  const pair = list.filter((item) => item.id === 'accept' || item.id === 'reject');
  if (pair.length < 2 || pair[0].variant === pair[1].variant) {
    return list;
  }
  // Promote to primary if either is primary; otherwise settle on a plain button so a
  // `link` or `icon` variant never pulls the other one down.
  const variant = pair.some((item) => item.variant === 'primary') ? 'primary' : '';
  return list.map((item) => (item.id === 'accept' || item.id === 'reject' ? { ...item, variant } : item));
}

function normalizeActions(actions, equalButtons) {
  const source = isObject(actions) ? actions : {};
  const dialog = isObject(source.dialog) ? source.dialog : {};
  const finish = equalButtons ? equalizeAcceptReject : (list) => list;

  return {
    banner: finish(normalizeActionList(source.banner, DEFAULT_ACTIONS.banner)),
    dialog: {
      header: finish(normalizeActionList(dialog.header, DEFAULT_ACTIONS.dialog.header)),
      footer: finish(normalizeActionList(dialog.footer, DEFAULT_ACTIONS.dialog.footer)),
    },
  };
}

function normalizeLinks(links) {
  if (!Array.isArray(links)) {
    return [];
  }

  return links
    .map((item) => {
      if (!isObject(item)) {
        return null;
      }
      const title = typeof item.title === 'string' ? item.title.trim() : '';
      const url = typeof item.url === 'string' ? item.url.trim() : '';
      if (!title || !url) {
        return null;
      }
      return { title, url };
    })
    .filter(Boolean);
}

function normalizeStyles(stylesInput) {
  return typeof stylesInput === 'string' ? stylesInput.trim() : '';
}

// 0 waits indefinitely; anything unusable falls back to the default.
function normalizeStylesTimeout(value) {
  const timeoutMs = Number(value);
  if (value === null || value === '' || !Number.isFinite(timeoutMs) || timeoutMs < 0) {
    return DEFAULT_OPTIONS.stylesTimeout;
  }

  return Math.floor(timeoutMs);
}

function normalizeclassName(classNameInput) {
  if (typeof classNameInput !== 'string') {
    return '';
  }

  const tokens = classNameInput
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  return Array.from(new Set(tokens)).join(' ');
}

function normalizeCookies(cookiesInput, cookieMapping) {
  if (!Array.isArray(cookiesInput)) {
    return [];
  }

  const mapCategory = (cat) => {
    const exact = typeof cat === 'string' ? cat.trim() : '';
    const lower = exact.toLowerCase();

    let defaultMapped = lower;
    if (lower === 'functional') defaultMapped = 'preferences';
    else if (lower === 'strictly necessary' || lower === 'essential') defaultMapped = 'necessary';

    if (isObject(cookieMapping)) {
      if (typeof cookieMapping[exact] === 'string' && cookieMapping[exact].trim()) {
        return cookieMapping[exact].trim();
      }
      if (typeof cookieMapping[lower] === 'string' && cookieMapping[lower].trim()) {
        return cookieMapping[lower].trim();
      }
      if (typeof cookieMapping[defaultMapped] === 'string' && cookieMapping[defaultMapped].trim()) {
        return cookieMapping[defaultMapped].trim();
      }
    }

    return defaultMapped;
  };

  return cookiesInput
    .map((item) => {
      if (!isObject(item)) {
        return null;
      }
      const name = typeof item.name === 'string' ? item.name.trim() : '';
      if (!name) return null;

      return {
        name,
        category: mapCategory(item.category),
        vendor: typeof item.vendor === 'string' ? item.vendor.trim() : '',
        domain: typeof item.domain === 'string' ? item.domain.trim() : '',
        expires: item.expires,
      };
    })
    .filter(Boolean);
}

function normalizedConsentKeys(value) {
  if (!Array.isArray(value)) {
    return [];
  }
  return Array.from(
    new Set(
      value
        .filter((key) => typeof key === 'string' && key.trim())
        .map((key) => key.trim()),
    ),
  );
}

export function normalizeCategoriesDefinition(categoriesInput) {
  const FALLBACK_CATEGORIES = {
    necessary: { consent: ['security_storage'], required: true },
  };

  const input = isObject(categoriesInput) ? categoriesInput : FALLBACK_CATEGORIES;
  const categoryMap = {};
  const requiredSet = new Set();

  Object.keys(input).forEach((rawName) => {
    const name = typeof rawName === 'string' ? rawName.trim() : '';
    if (!name) {
      return;
    }

    const definition = input[rawName];
    if (!isObject(definition)) {
      return;
    }

    const keys = normalizedConsentKeys(definition.consent);
    if (!keys.length) {
      return;
    }

    categoryMap[name] = keys;
    if (definition.required === true) {
      requiredSet.add(name);
    }
  });

  if (!Object.keys(categoryMap).length) {
    categoryMap.necessary = ['security_storage'];
    requiredSet.add('necessary');
  }

  const requiredCategories = Array.from(requiredSet).filter((name) => Array.isArray(categoryMap[name]) && categoryMap[name].length);

  return {
    categoryMap,
    requiredCategories,
  };
}

function uniqueConsentKeys(categories) {
  const keys = new Set();
  Object.values(categories).forEach((list) => {
    list.forEach((key) => keys.add(key));
  });
  return Array.from(keys);
}

function buildConsentMapping(consentKeys, mappingInput) {
  const mapping = {};
  consentKeys.forEach((key) => {
    const mapped = isObject(mappingInput) ? mappingInput[key] : null;
    mapping[key] = typeof mapped === 'string' && mapped.trim() ? mapped.trim() : key;
  });
  return mapping;
}

function buildDefaultInternalConsent(options) {
  const modeGranted = options.defaultMode === 'opt-out' ? 'granted' : 'denied';
  const consent = {};

  options.consentKeys.forEach((key) => {
    consent[key] = modeGranted;
  });

  if (isObject(options.defaultConsent)) {
    Object.keys(options.defaultConsent).forEach((key) => {
      const value = options.defaultConsent[key];
      if (value === 'granted' || value === 'denied') {
        consent[key] = value;
      }
    });
  }

  (options.requiredCategories || []).forEach((categoryName) => {
    const keys = options.categories[categoryName] || [];
    keys.forEach((key) => {
      consent[key] = 'granted';
    });
  });

  return consent;
}

export function toGoogleConsent(internalConsent, consentMapping) {
  const googleConsent = {};
  Object.keys(internalConsent).forEach((internalKey) => {
    const targetKey = consentMapping[internalKey] || internalKey;
    const incoming = internalConsent[internalKey] === 'granted' ? 'granted' : 'denied';
    const previous = googleConsent[targetKey];

    if (!previous) {
      googleConsent[targetKey] = incoming;
      return;
    }

    googleConsent[targetKey] = previous === 'denied' || incoming === 'denied' ? 'denied' : 'granted';
  });
  return googleConsent;
}

function pickLocale(options) {
  const locales = options.i18n && isObject(options.i18n.locales) ? options.i18n.locales : {};
  const available = Object.keys(locales);
  if (!available.length) {
    return { localeActive: 'en', strings: EN_STRINGS };
  }

  const explicit = options.localeActive || options.i18n.localeActive;
  if (explicit && locales[explicit]) {
    return {
      localeActive: explicit,
      strings: mergeDeep(EN_STRINGS, locales[explicit]),
    };
  }

  const nav = typeof navigator !== 'undefined' && navigator.language ? navigator.language.toLowerCase() : '';
  const navBase = nav.split('-')[0];
  const navMatch = available.find((name) => name.toLowerCase() === nav || name.toLowerCase() === navBase);
  if (navMatch) {
    return {
      localeActive: navMatch,
      strings: mergeDeep(EN_STRINGS, locales[navMatch]),
    };
  }

  const fallback = options.localeFallback || options.i18n.localeFallback || 'en';
  const resolvedLocale = locales[fallback] ? fallback : available[0];
  return {
    localeActive: resolvedLocale,
    strings: mergeDeep(EN_STRINGS, locales[resolvedLocale]),
  };
}

function normalizeRegionCode(value) {
  if (typeof value !== 'string') {
    return '';
  }
  return value.trim().replace(/_/g, '-').toUpperCase();
}

function getRegionOverrideKeys(region) {
  const normalized = normalizeRegionCode(region);
  if (!normalized) {
    return [];
  }

  const parts = normalized.split('-').filter(Boolean);
  const keys = [];
  const seen = new Set();
  for (let i = 1; i <= parts.length; i += 1) {
    const hyphenKey = parts.slice(0, i).join('-');
    if (!seen.has(hyphenKey)) {
      seen.add(hyphenKey);
      keys.push(hyphenKey);
    }

    const underscoreKey = parts.slice(0, i).join('_');
    if (!seen.has(underscoreKey)) {
      seen.add(underscoreKey);
      keys.push(underscoreKey);
    }
  }
  return keys;
}

async function resolveConfiguredRegion(options) {
  const fallbackRegion = normalizeRegionCode(options.region);

  if (typeof options.regionResolver !== 'function') {
    return fallbackRegion;
  }

  const cached = readRegionCache(options);
  if (cached) {
    return normalizeRegionCode(cached);
  }

  const timeoutMs = Number(options.regionTimeout) > 0 ? Number(options.regionTimeout) : 500;
  const timeoutPromise = new Promise((resolve) => {
    setTimeout(() => resolve(fallbackRegion), timeoutMs);
  });

  try {
    const result = await Promise.race([Promise.resolve(options.regionResolver()), timeoutPromise]);
    const normalized = normalizeRegionCode(result);
    if (normalized) {
      writeRegionCache(options, normalized);
      return normalized;
    }
  } catch (error) {
    return fallbackRegion;
  }

  return fallbackRegion;
}

function getRegionCacheConfig(options) {
  const regionKeyInput = typeof options.regionKey === 'string' ? options.regionKey.trim() : '';
  const regionDurationInput = Number(options.regionDuration);
  return {
    enabled: options.regionCache !== false,
    key: regionKeyInput || REGION_COOKIE_FALLBACK_KEY,
    durationDays: Number.isFinite(regionDurationInput) && regionDurationInput > 0 ? regionDurationInput : 1,
  };
}

function readRegionCache(options) {
  const config = getRegionCacheConfig(options);
  if (!config.enabled) {
    return '';
  }

  const entry = readMirroredObject(config.key, (parsed) => {
    if (!parsed || typeof parsed !== 'object') {
      return { valid: false, expired: false };
    }
    const value = typeof parsed.value === 'string' ? parsed.value.trim() : '';
    const expiresAt = Number(parsed.expiresAt);
    if (!value) {
      return { valid: false, expired: false };
    }
    if (!Number.isFinite(expiresAt) || Date.now() > expiresAt) {
      return { valid: false, expired: true };
    }
    return { valid: true, expired: false };
  }, normalizeCookieDomain(options.cookieDomain));

  if (!entry || typeof entry !== 'object') {
    return '';
  }

  return typeof entry.value === 'string' ? entry.value.trim() : '';
}

function writeRegionCache(options, value) {
  const config = getRegionCacheConfig(options);
  if (!config.enabled || !value) {
    return;
  }

  const updatedAt = Date.now();
  const expiresAt = updatedAt + (config.durationDays * DAY_MS);
  const payload = {
    value,
    updatedAt,
    expiresAt,
  };
  const maxAgeSeconds = Math.max(1, Math.floor((config.durationDays * DAY_MS) / 1000));

  writeMirroredObject(config.key, payload, maxAgeSeconds, normalizeCookieDomain(options.cookieDomain));
}

function normalizeCookieDomain(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function freezeShallow(object) {
  return Object.freeze({ ...object });
}

function normalizeWaitForUpdate(value) {
  if (value === null || typeof value === 'undefined' || value === '') {
    return null;
  }

  const waitForUpdate = Number(value);
  if (!Number.isFinite(waitForUpdate) || waitForUpdate < 0) {
    return null;
  }

  return Math.floor(waitForUpdate);
}

function normalizePrivacySignalAliases(value) {
  if (Array.isArray(value)) {
    return value.map((item) => normalizePrivacySignalAliases(item));
  }

  if (!isObject(value)) {
    return value;
  }

  const out = {};
  Object.keys(value).forEach((key) => {
    out[key] = normalizePrivacySignalAliases(value[key]);
  });

  if (typeof out.respectPrivacySignal === 'undefined' && typeof out.respectDoNotTrack !== 'undefined') {
    out.respectPrivacySignal = out.respectDoNotTrack;
  }

  return out;
}

function normalizeEmbeds(value) {
  if (value === false) {
    return { enabled: false, vendors: {} };
  }
  const input = isObject(value) ? value : {};
  const vendors = {};
  if (isObject(input.vendors)) {
    Object.keys(input.vendors).forEach((id) => {
      const setting = input.vendors[id];
      if (setting === false || (typeof setting === 'string' && setting.trim())) {
        vendors[id] = setting === false ? false : setting.trim();
      }
    });
  }
  return { enabled: input.enabled !== false, vendors };
}

function normalizeBooleanOption(value, fallback) {
  return typeof value === 'boolean' ? value : fallback;
}

function mergeInputOptions(rawOptions) {
  const sourceOptions = isObject(rawOptions) ? rawOptions : {};
  const inputOptions = normalizePrivacySignalAliases(sourceOptions);
  return applyReplacementPaths(mergeDeep(DEFAULT_OPTIONS, inputOptions), inputOptions);
}

// Resolves options without waiting on `regionResolver`, so consent defaults can be
// signaled before GTM loads. Uses the cached region when available; otherwise falls
// back to `options.region` and reports `regionPending` so callers can stay restrictive.
export function resolveOptionsSync(rawOptions = {}) {
  const options = mergeInputOptions(rawOptions);
  const fallbackRegion = normalizeRegionCode(options.region);

  if (typeof options.regionResolver !== 'function') {
    return { options: finalizeOptions(options, fallbackRegion), regionPending: false };
  }

  const cached = normalizeRegionCode(readRegionCache(options));
  if (cached) {
    return { options: finalizeOptions(options, cached), regionPending: false };
  }

  return { options: finalizeOptions(options, fallbackRegion), regionPending: true };
}

export async function resolveOptions(rawOptions = {}) {
  const options = mergeInputOptions(rawOptions);
  const region = await resolveConfiguredRegion(options);
  return finalizeOptions(options, region);
}

function finalizeOptions(baseOptions, region) {
  let options = baseOptions;
  const regionOverrides = isObject(options.regionOverrides) ? options.regionOverrides : {};
  const regionOverrideKeys = getRegionOverrideKeys(region);
  regionOverrideKeys.forEach((overrideKey) => {
    if (isObject(regionOverrides[overrideKey])) {
      const override = regionOverrides[overrideKey];
      options = applyReplacementPaths(mergeDeep(options, override), override);
    }
  });

  if (!region && isObject(regionOverrides.default)) {
    options = applyReplacementPaths(mergeDeep(options, regionOverrides.default), regionOverrides.default);
  }

  const normalizedCategories = normalizeCategoriesDefinition(options.categories);
  options.categories = normalizedCategories.categoryMap;
  options.requiredCategories = normalizedCategories.requiredCategories;
  options.links = normalizeLinks(options.links);
  options.styles = normalizeStyles(options.styles);
  options.stylesTimeout = normalizeStylesTimeout(options.stylesTimeout);
  options.className = normalizeclassName(options.className);

  options.equalButtons = options.equalButtons === true;
  options.actions = normalizeActions(options.actions, options.equalButtons);
  options.cookieDomain = normalizeCookieDomain(options.cookieDomain);
  options.revokeCookies = options.revokeCookies === 'registry' ? 'registry' : 'all';
  options.embeds = normalizeEmbeds(options.embeds);
  options.storageGuard = normalizeStorageGuard(options.storageGuard);
  // Placed inside a <style> element: a closing tag would end it early.
  options.embedStyles = typeof options.embedStyles === 'string' ? options.embedStyles.replace(/<\/style/gi, '') : '';
  options.waitForUpdate = normalizeWaitForUpdate(options.waitForUpdate);
  options.cookies = normalizeCookies(options.cookies, options.cookieMapping);
  options.respectPrivacySignal = normalizeBooleanOption(
    options.respectPrivacySignal,
    DEFAULT_OPTIONS.respectPrivacySignal,
  );
  options.respectDoNotTrack = options.respectPrivacySignal;

  const consentKeys = uniqueConsentKeys(options.categories);
  const saleSharingInput = Array.isArray(options.saleSharingKeys) ? options.saleSharingKeys : DEFAULT_OPTIONS.saleSharingKeys;
  options.saleSharingKeys = normalizedConsentKeys(saleSharingInput).filter((key) => consentKeys.includes(key));
  const consentMapping = buildConsentMapping(consentKeys, options.consentMapping);
  const defaultConsentInternal = buildDefaultInternalConsent({ ...options, consentKeys });
  const defaultConsentGoogle = toGoogleConsent(defaultConsentInternal, consentMapping);
  const locale = pickLocale(options);

  return freezeShallow({
    ...options,
    region,
    consentKeys,
    consentMapping,
    defaultConsentInternal,
    defaultConsentGoogle,
    strings: locale.strings,
    localeActive: locale.localeActive,
    cookieMaxAgeSeconds: Math.max(1, Math.floor((Number(options.storageDuration) || 180) * DAY_MS / 1000)),
  });
}

export function categoryGranted(categoryName, state, categories) {
  const keys = categories[categoryName];
  if (!Array.isArray(keys) || !keys.length) {
    return false;
  }
  return keys.every((key) => state[key] === 'granted');
}

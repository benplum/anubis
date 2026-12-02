let granted = false;
let release = null;
const consentGiven = new Promise((resolve) => {
  release = resolve;
});
let installed = false;

// Segment (Analytics.js 2.0) has no runtime opt-in. Its load options accept `disable`,
// which may return a promise; while it is pending Segment constructs nothing, stores
// nothing and keeps queued calls (the page view included) in its snippet queue, which it
// sends once the promise resolves. Anubis adds that promise to the options the snippet's
// `analytics.load()` stores, keeping any `disable` the site set, and resolves it on grant.
// A source middleware drops events after a grant is withdrawn on the page.
function wrapLoadOptions(siteOptions) {
  const options = Object.assign({}, siteOptions);
  const siteDisable = options.disable;
  options.disable = async (settings) => {
    const disabledBySite = typeof siteDisable === 'function' ? await siteDisable(settings) : siteDisable;
    if (disabledBySite) {
      return true;
    }
    await consentGiven;
    return false;
  };
  return options;
}

function install() {
  if (installed) {
    return;
  }
  installed = true;
  const analytics = window.analytics = window.analytics || [];
  // An instance already loaded (before Anubis) can only be filtered by the middleware.
  if (!analytics.initialized) {
    let loadOptions = wrapLoadOptions(analytics._loadOptions);
    Object.defineProperty(analytics, '_loadOptions', {
      configurable: true,
      enumerable: true,
      get() {
        return loadOptions;
      },
      set(next) {
        loadOptions = wrapLoadOptions(next);
      },
    });
  }
  // Segment cancels an event (without retrying it) when a middleware skips next().
  const middleware = ({ payload, next }) => {
    if (granted) {
      next(payload);
    }
  };
  if (typeof analytics.addSourceMiddleware === 'function') {
    analytics.addSourceMiddleware(middleware);
  } else if (typeof analytics.push === 'function') {
    analytics.push(['addSourceMiddleware', middleware]);
  }
}

function applySegment(consent) {
  install();
  granted = consent.analytics_storage === 'granted';
  if (granted) {
    release();
  }
}

export default {
  id: 'segment',
  apply(command, consent) {
    applySegment(consent);
  },
};

// Shopify's Customer Privacy API records consent for Shopify's own pixels and the apps
// installed in the store. Shopify allows recording consent only on a visitor interaction,
// never automatically on page load, so only updates the visitor (or the site's own UI)
// made are sent, and only when they differ from what Shopify already has.

const SALE_KEYS = ['ad_storage', 'ad_user_data', 'ad_personalization'];

function toShopifyConsent(consent, options) {
  const saleKeys = Array.isArray(options.saleSharingKeys) ? options.saleSharingKeys : SALE_KEYS;
  return {
    analytics: consent.analytics_storage === 'granted',
    marketing: consent.ad_storage === 'granted',
    preferences: consent.functionality_storage === 'granted',
    // Shopify enforces Global Privacy Control for sale of data on its own, whatever is sent here.
    sale_of_data: saleKeys.every((key) => consent[key] === 'granted'),
  };
}

function sendShopifyConsent(privacy, next) {
  const current = typeof privacy.currentVisitorConsent === 'function' ? privacy.currentVisitorConsent() || {} : {};
  const changed = Object.keys(next).some((key) => current[key] !== (next[key] ? 'yes' : 'no'));
  if (changed) {
    privacy.setTrackingConsent(next, () => {});
  }
}

function applyShopify(consent, options) {
  const shopify = window.Shopify;
  if (!shopify) {
    return;
  }
  const next = toShopifyConsent(consent, options);
  if (shopify.customerPrivacy && typeof shopify.customerPrivacy.setTrackingConsent === 'function') {
    sendShopifyConsent(shopify.customerPrivacy, next);
    return;
  }
  if (typeof shopify.loadFeatures === 'function') {
    shopify.loadFeatures([{ name: 'consent-tracking-api', version: '1.0' }], (error) => {
      if (error) {
        console.error('[Anubis] Shopify Customer Privacy API failed to load', error);
        return;
      }
      sendShopifyConsent(window.Shopify.customerPrivacy, next);
    });
  }
}

export default {
  id: 'shopify',
  apply(command, consent, options, context) {
    if (context && context.userChoice) {
      applyShopify(consent, options);
    }
  },
};

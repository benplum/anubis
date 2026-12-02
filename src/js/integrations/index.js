import microsoftUet from './microsoft-uet.js';
import metaPixel from './meta-pixel.js';
import microsoftClarity from './microsoft-clarity.js';
import talkFurther from './talk-further.js';
import hubspot from './hubspot.js';
import wpConsentApi from './wp-consent-api.js';
import tiktokPixel from './tiktok-pixel.js';
import mixpanel from './mixpanel.js';
import posthog from './posthog.js';
import amplitude from './amplitude.js';
import matomo from './matomo.js';
import shopify from './shopify.js';
import heap from './heap.js';
import fullstory from './fullstory.js';
import segment from './segment.js';
import adobeWebSdk from './adobe-web-sdk.js';
import intercom from './intercom.js';
import pinterestTag from './pinterest-tag.js';

// Every built-in integration, in the order they are applied. Keep in sync with
// src/integrations.json (the build checks both).
export default [
  microsoftUet,
  metaPixel,
  microsoftClarity,
  talkFurther,
  hubspot,
  wpConsentApi,
  tiktokPixel,
  mixpanel,
  posthog,
  amplitude,
  matomo,
  shopify,
  heap,
  fullstory,
  segment,
  adobeWebSdk,
  intercom,
  pinterestTag,
];

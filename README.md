# Anubis

Small, script-first consent mode library for Google/GTM aligned consent controls.

## What it does

- Shows a compact popup with quick `Accept all` and `Reject all`.
- Provides a `dialog`-based preferences UI with category toggles.
- Keeps any category marked `required: true` always on.
- Defaults to opt-in (everything denied except required categories) unless `defaultMode: 'opt-out'` is set.
- Pushes consent defaults/updates to `dataLayer`, and uses `gtag('consent', ...)` when available.
- Gates scripts with `data-consent-category` via `MutationObserver`.
- Emits custom consent lifecycle events.

## Category defaults

```js
window.ConsentOptions = {
  categories: {
    necessary: { consent: ['security_storage'], required: true },
    marketing: { consent: ['ad_storage', 'ad_user_data', 'ad_personalization'], required: false },
    analytics: { consent: ['analytics_storage'], required: false },
    preferences: { consent: ['functionality_storage', 'personalization_storage'], required: false },
  }
};
```

`required: true` locks that category on and shows the always-active label in the UI. Multiple categories can be marked required.

## Quick start

Load the library as a plain, synchronous `<script>` in `<head>`, **before the GTM container snippet** and before any consent-gated scripts. Do not add `async`/`defer` and do not load it through GTM: Anubis sends the Consent Mode default synchronously while it is evaluated, and that only reaches Google if it happens before `gtm.js`/`gtag.js` loads.

```html
<script>
  window.ConsentOptions = {
    defaultMode: 'opt-out',
    version: 1,
    styles: '/dist/css/theme-light.css',
    className: 'brand-consent',
    links: [
      { title: 'Privacy policy', url: '/privacy' },
      { title: 'Cookie policy', url: '/cookies' }
    ]
  };
</script>
<script src="/dist/js/consent.bundled.js"></script>

<!-- GTM container snippet goes here, after Anubis -->

<!-- Gated scripts start inert and are activated by Anubis -->
<script type="text/plain" data-type="text/javascript" data-consent-category="analytics" src="https://example.com/analytics.js"></script>
<script type="text/plain" data-type="text/javascript" data-consent-category="analytics">
  console.log('inline analytics runs only after consent allows it');
</script>
```

Always mark gated scripts `type="text/plain"` and set `data-type` to the executable type to restore on activation (usually `text/javascript`). Anubis will not implicitly promote inline `text/plain` scripts when `data-type` is missing.

### What the script gate can block

| Script | Without `type="text/plain"` | With `type="text/plain"` |
| --- | --- | --- |
| In HTML **after** the Anubis script | Blocked (caught before the parser runs it) | Blocked |
| In HTML **before** the Anubis script | **Runs immediately**; flagged, never re-run | Blocked |
| Inserted by JavaScript (`appendChild`, `insertBefore`, `append`, fragments, GTM Custom HTML, tag loaders) | Blocked (intercepted before insertion) | Blocked |

To catch scripts inserted by code, Anubis wraps the DOM insertion methods (`appendChild`, `insertBefore`, `replaceChild`, `append`, `prepend`, `before`, `after`, `replaceWith`, `replaceChildren`, `insertAdjacentElement`). The wrappers only inspect nodes inserted into the live document and only act on scripts with `data-consent-category`; everything else passes straight through. Set `interceptScripts: false` to disable this, in which case script-inserted gated scripts must use `type="text/plain"`.

Scripts that could not be blocked get `data-missed="1"`, log a console warning, and emit `consent:script-missed` (`detail.reason` is `loaded-before-anubis` or `inserted-by-script`); they are never re-run. Tags managed by GTM should be gated with GTM Consent Settings, not `data-consent-category`.

### Resetting `dataLayer`

Pages should extend the dataLayer (`window.dataLayer = window.dataLayer || []; dataLayer.push({...})`) rather than reassign it. If a page does reassign it after Anubis (`dataLayer = [{...}]`), Anubis detects the replacement before the next script runs, re-sends the consent default (and any update) at the front of the new array so it still precedes GTM's `gtm.js` event, and logs a console warning.

`dist/js/consent.bundled.js` auto-injects the base structural CSS.

Use `styles` as the single customization input for Shadow Root styling:

- Pass a stylesheet URL string, for example `'/dist/css/theme-light.css'`
- Or pass an inline CSS string block

When `styles` is a stylesheet URL, the banner stays hidden until that stylesheet finishes loading (or errors), which avoids first-paint unstyled flashes.

Anubis mounts its UI in a Shadow Root by default to isolate consent UI styles from host frameworks (for example Bulma/Tailwind).

The base stylesheet (`src/css/consent.css`) also applies safe typography/control defaults inside the Anubis root (color, font-size, font-weight, line-height, form control inheritance, box sizing) to reduce inherited host-style drift. For visual customization, prefer editing theme files (`theme-light` / `theme-dark`) or overriding Anubis CSS variables instead of relying on host-page framework styles.

If you change `window.Anubis.getOptions().styles` at runtime, call `window.Anubis.refreshStyles()` (or `api.refreshStyles()` in ESM mode) to re-apply shadow-root styles.

To clear consent storage quickly during testing, call `window.Anubis.reset()` (or `api.reset()` in ESM mode). This clears the mirrored consent cookie/localStorage entry, resets in-memory consent to defaults, and reopens the consent banner.

## Source layout

- `src/js/*` → runtime, UI, storage, consent-mode, debug helper
- `src/js/integrations/*` → one module per vendor integration; `src/js/integrations-registry.js` runs them
- `src/js/index.js` → full entry (core + every integration); `src/js/core.js` → core entry (no integrations)
- `src/integrations.json` → integration manifest (names, consent keys, detection signatures, setup notes)
- `src/css/consent.css` → structural-only CSS
- `src/css/theme-light.css` / `src/css/theme-dark.css` → paint/theme layers

## `window.ConsentOptions` (IIFE-first)

Most teams use the global options object before loading `dist/js/consent.bundled.js`.

```js
window.ConsentOptions = {
  autoStart: true,
  version: 1,
  defaultMode: 'opt-out', // or 'opt-in'
  waitForUpdate: 500,
  storageDuration: 180,
  storageKey: 'consent-options',

  links: [
    { title: 'Privacy policy', url: '/privacy' },
    { title: 'Cookie policy', url: '/cookies' },
  ],

  styles: '/dist/css/theme-light.css',
  className: 'brand-a-consent',

  categories: {
    necessary: { consent: ['security_storage'], required: true },
    marketing: { consent: ['ad_storage', 'ad_user_data', 'ad_personalization'], required: false },
    analytics: { consent: ['analytics_storage'], required: false },
    preferences: { consent: ['functionality_storage', 'personalization_storage'], required: false },
  },
};
```

`links` supports any number of banner links (`title` + `url`).

Common options:

- `className` → optional custom class (or space-separated classes) added to the shadow-root container element (which already includes `root`).

- Core: `autoStart`, `version`, `defaultMode`, `storageDuration`, `storageKey`, `cookieDomain`
- Consent behavior: `defaultConsent`, `saleSharingKeys`, `unknownPolicy`, `interceptScripts`, `reloadOnRevoke`, `revokeCookies`, `respectPrivacySignal`, `waitForUpdate`, `stylesTimeout`
- Categories/mapping: `categories`, `consentMapping`
- UI/i18n: `links`, `actions`, `equalButtons`, `localeActive`, `localeFallback`, `i18n.locales`
- Google/GTM: `dataLayerName`, `adsDataRedaction`, `urlPassthrough`, `completeConsentKeys`
- Vendor integrations: `integrations.microsoftUet`, `integrations.metaPixel`, `integrations.microsoftClarity`, `integrations.talkFurther`, `integrations.hubspot`, `integrations.wpConsentApi`, `integrations.tiktokPixel`, `integrations.mixpanel`, `integrations.posthog`, `integrations.amplitude`, `integrations.matomo`, `integrations.heap`, `integrations.fullstory`, `integrations.segment`, `integrations.adobeWebSdk`, `integrations.intercom`, `integrations.pinterestTag`, `integrations.shopify`, `integrationOptions`
- Region: `region`, `regionResolver`, `regionTimeout`, `regionCache`, `regionKey`, `regionDuration`, `regionOverrides`

`defaultMode` baseline behavior: `opt-out` starts consent keys as `granted`, while `opt-in` starts as `denied` (required categories are still forced to granted).

`respectPrivacySignal` defaults to `true`. When enabled and the browser privacy signal is on (GPC or DNT):

- With no stored choice, consent starts denied (except required categories) and the banner shows the `gpcNotice` message. This state is not stored.
- With a stored choice made **before** the signal was on that grants anything, the signal wins: consent is denied and the banner reappears so the visitor can confirm or change their choice (CCPA regs § 7025(c)(3)).
- A choice saved **while** the signal is on is stored as acknowledged and respected on later visits without showing the banner.

Legacy `respectDoNotTrack` is still supported for backward compatibility.

`waitForUpdate` maps to Google Consent Mode `wait_for_update` on the initial `gtag('consent', 'default', ...)` call. It is omitted when a stored choice is used as the default, since no update is expected.

When `regionResolver` is set and no cached region exists yet, the default is sent as **denied** for every non-required key (with `wait_for_update`), and gated scripts stay blocked. A stored choice is also sent with `wait_for_update` in this case, since the resolved region's rules may change it. Once the region resolves, the resolved state is always sent as a `gtag('consent', 'update', ...)`, which also releases tags that are waiting.

The region lookup starts once `<body>` exists, so the update arrives roughly `time to <body>` + resolver time (capped by `regionTimeout`) after the default. Set `waitForUpdate` comfortably above `regionTimeout` (for example `regionTimeout: 1200`, `waitForUpdate: 2000`); tags that would otherwise wait past it fire with the denied default instead.

The region is cached for `regionDuration` days (`regionCache: true`). With `regionCache: false`, every page load goes through this pending path.

Settings that apply to the default (`adsDataRedaction`, `urlPassthrough`, `integrations.microsoftUet`) may be set inside `regionOverrides`; when only the resolved region enables them they are sent just before the region update. `integrations.microsoftClarity`, `integrations.talkFurther`, `integrations.hubspot`, `integrations.wpConsentApi` and `integrations.tiktokPixel` may also be set there; they are first sent with the region update. That is too late for HubSpot's banner flag and TikTok's hold when those scripts load first, so enable `hubspot` and `tiktokPixel` in the base options where possible.

`stylesTimeout` controls the maximum wait (in milliseconds) for a linked theme stylesheet before allowing banner display. Default is `5000`; after that the banner is shown even if the stylesheet has not loaded, so a stalled request can never hide it. `0` waits indefinitely.

`version` may be a number or a string (for example `'1.0.0'`); changing it re-prompts every visitor.

For the required-category helper label, localize the global `labelRequired` UI key.

For per-category state labels in the switch row, localize `stateActive` and `stateDisabled`.

For the GPC/DNT notice text in the banner, localize the global `gpcNotice` UI key (default `Opt-Out Request Honored`). The opt-out status text is localized with `statusOptedOut` and `statusOptedIn` (see Opt-out status).
Legacy `doNotTrackNotice` is still supported for backward compatibility.

For the DNT notice dismiss button label, localize the global `buttonCloseNotice` UI key.

`consentMapping` is optional and only needed when your internal consent keys differ from Google Consent Mode keys. If your category `consent` lists already use Google keys (for example `analytics_storage`, `ad_storage`), you can omit `consentMapping`.

## ESM (advanced)

If you are bundling with Vite/Webpack/Rollup, use ESM:

```js
import startAnubis from '/dist/js/consent.esm.js';

startAnubis({
  defaultMode: 'opt-out',
  version: 1,
});
```

`regionResolver` lookups are cached by default (`regionCache: true`) and mirrored to both cookie + localStorage.

`actions` lets teams control which built-in buttons render in banner/dialog and in what order.

### Defaults precedence

1. Base options
2. Region override chain (broad to specific, e.g. `US` then `US-CA`)
3. Stored user choice (if `version` matches)

`regionOverrides` supports state/province level keys when `region` (or `regionResolver`) returns a composite code like `US-CA`.
Region values are normalized to uppercase with `-` separators (so `us_ca`, `us-ca`, and `US-CA` are treated the same).

Example (CCPA / CPRA style):

```js
window.ConsentOptions = {
  regionResolver: async () => 'US-CA',
  regionOverrides: {
    US: {
      links: [
        { title: 'Privacy policy', url: '/privacy-us' },
      ],
    },
    'US-CA': {
      defaultMode: 'opt-out',
      actions: {
        banner: [
          { id: 'reject', label: 'Reject all' },
          { id: 'accept', variant: 'primary', label: 'Accept all' },
          { id: 'open', variant: 'link', label: 'Your Privacy Choices' },
        ],
      },
    },
  },
};
```

## i18n options

Library selects strings in this order:

1. `localeActive` / `i18n.localeActive`
2. `navigator.language` match
3. `localeFallback` / `i18n.localeFallback`
4. Built-in English strings

## Consent triggers

Use attributes on custom UI elements:

```html
<button data-consent="open">Privacy settings</button>
<button data-consent="accept">Allow all</button>
<button data-consent="reject">Reject all</button>
<button data-consent="save">Save choices</button>
```

## Opt-out status (CCPA)

California's CCPA regulations (amended effective January 1, 2026) require a business to display whether it processed a visitor's opt-out preference signal (§ 7025(c)(6)) and to give visitors a way to confirm their opt-out of sale/sharing was processed (§ 7026(g)). Anubis provides that display:

```html
<footer>
  <a href="#" data-consent="open">Your Privacy Choices</a>
  <span data-consent-status></span>
</footer>
```

Every `[data-consent-status]` element is kept up to date, including elements added after Anubis loads (footers parsed later, SPA renders):

| Status (`data-consent-status-value`) | When | Text |
| --- | --- | --- |
| `opted-out` | Every sale/sharing key is denied **and** a privacy signal was processed or the visitor saved a choice (Reject, dialog, API) | `statusOptedOut` (default `Opt-Out Request Honored`) |
| `opted-in` | The visitor saved a choice that grants any sale/sharing key | `statusOptedIn` (default empty) |
| `none` | No choice yet and no signal (a default denial is not an opt-out request), or no sale/sharing keys configured | empty |

Empty elements get the `hidden` attribute. The same `opted-out` text is shown as a status line in the preferences dialog beside the category toggles, and the status is available as `event.detail.optOutStatus` on `consent:ready`/`consent:updated` and from `Anubis.getOptOutStatus()`.

`saleSharingKeys` lists the consent keys that represent sale/sharing (default `['ad_storage', 'ad_user_data', 'ad_personalization']`, i.e. the `marketing` category). Keys not present in any category are ignored.

When a visitor with GPC consents to sale/sharing anyway (§ 7025(c)(3)), the regulations still require the status of that choice to be displayed. The dialog toggles show it; set `statusOptedIn` (for example `'Sale/sharing allowed per your choice'`) to also show it in the status elements.

The status is plain inline text, not a notification, which § 7025(f)(3) expressly permits for sites relying on frictionless GPC processing. Whether a site "sells/shares" personal information and which keys represent that is a legal determination for each site.

## Embeds (YouTube, Vimeo, maps, social posts …)

Third-party embeds set cookies the moment their iframe loads, so Anubis holds them until their consent category is allowed, with no markup needed. Because Anubis loads first in `<head>`, it sees every iframe the parser, a CMS or a script inserts, and stops the known vendors' iframes before their request completes (tested in Chromium, WebKit and Firefox against live YouTube: no cookies, no frame). Chromium may still start the request before it is cancelled; for an airtight block, use markup (below).

A held iframe keeps its element, size and wrappers (theme layout is untouched): its URL moves to `data-consent-src` and a placeholder fills it, with **Load Content** and **Always allow {vendor}**. Lazy-loaded embeds (`data-src` or `data-lazy-src`, as lazysizes, Smush, Autoptimize and WP Rocket write them) are held the same way, and their lazy attribute is emptied so the lazy loader finds nothing to load. A `sandbox` attribute is set aside while the placeholder shows and restored before the embed loads.

- **Load Content** loads that embed only, this page view. It grants nothing else.
- **Always allow {vendor}** remembers that vendor (stored apart from the banner choice under `{storageKey}-embeds`, so it doesn't count as answering the banner). It never grants a category.
- Granting the category (Accept All, or the category in the dialog) loads every embed in it, without a reload.
- **Reject All** forgets every allowance (and every Load Content), and turning a category from on to off forgets its vendors'. Embeds that were playing go back to their placeholder.

Built-in vendors (`dist/embeds.json`): YouTube (`youtube`, also youtube-nocookie.com) and Google Maps (`googleMaps`: `/maps/embed`, `/maps?…&output=embed`, My Maps), Spotify, SoundCloud, X, Instagram, Facebook, TikTok, LinkedIn: `marketing`. Vimeo, Wistia, Vidyard, Loom: `analytics`. Calendly, Typeform: `preferences`. Anything else on another site is left alone (payment fields, captchas and booking widgets must keep working).

```js
window.ConsentOptions = {
  embeds: { vendors: { googleMaps: false, vimeo: 'marketing' } }, // exempt one, recategorize another
  // embeds: false,                                                // turn the feature off
  embedStyles: 'body { background: #0b3d2e } button { background: #f5c542 }',
};
```

```html
<!-- Gate any iframe by markup (airtight: it never has a src until allowed) -->
<iframe data-consent-category="analytics" data-src="https://widget.example.com/embed"></iframe>
<!-- Exempt one -->
<iframe data-consent-embed="allow" src="https://www.youtube.com/embed/abc"></iframe>
```

Text keys (per locale; `{vendor}` is replaced, plain text): `embedTitle`, `embedDescription`, `buttonLoadEmbed`, `embedRemember`. API: `Anubis.getEmbedAllowances()`, `Anubis.allowEmbed(vendorId)`. Events: `consent:embed-blocked`, `consent:embed-allowed` (`{ vendor, remember }`), `consent:embed-missed` (an iframe in the page before Anubis loaded).

## Storage guard (off by default)

A safety net for tags that weren't gated: with `storageGuard: true`, Anubis drops writes to cookies, localStorage and sessionStorage for names your `cookies` registry puts in a category the visitor hasn't granted. Names are matched like the registry (`_ga_*` patterns); necessary categories always pass.

```js
window.ConsentOptions = {
  storageGuard: true, // or { cookies: true, localStorage: true, sessionStorage: false, unknown: 'allow' | 'block' }
  cookies: [{ name: '_ga', category: 'analytics' }, { name: '_ga_*', category: 'analytics' }, { name: '_hj*', category: 'analytics' }],
};
```

- Catches `document.cookie`, the Cookie Store API, `localStorage.setItem` and `localStorage.key = …`, and the same in same-origin iframes. Tested in Chromium, WebKit and Firefox, including a live GA4 tag that never saw Consent Mode: no `_ga` or `_ga_*` cookies.
- Deletions always go through, and so does Anubis's own storage. Names not in the registry are allowed unless `unknown: 'block'` (which breaks logins and carts unless the registry is complete).
- A granted category's names are written again from then on. On revoke, listed localStorage and sessionStorage keys in the revoked categories are cleared along with cookies.
- Each blocked name raises `consent:storage-blocked` (`{ type, name, category }`) once per page view, and `Anubis.getBlockedStorage()` lists them: use it to find tags that need gating.
- Limits: server-set cookies (`Set-Cookie` headers), other sites' cookies and IndexedDB are out of reach, and a tag whose cookie is dropped may still send data. Gating tags (Consent Mode, `data-consent-category`, integrations) stays the main control. `window.localStorage` becomes a proxy of the real one, so `event.storageArea === localStorage` is false in `storage` events.

## Events

- `consent:ready`
- `consent:updated`
- `consent:revoked`
- `consent:embed-blocked`, `consent:embed-allowed`, `consent:embed-missed` (see Embeds)

`consent:ready` and `consent:updated` details include `state`, `region`, `version`, `mode`, `locale`, and `optOutStatus`.

```js
document.addEventListener('consent:updated', (event) => {
  console.log(event.detail.state, event.detail.googleState);
});
```

## GTM Setup (Consent + Triggers)

The Anubis script must come before the GTM container snippet (see Quick start). Anubis then does both:

- Sends Google Consent Mode commands (`gtag('consent', 'default'|'update', ...)`) when `gtag` exists.
- Pushes custom `dataLayer` events every time consent default/update is applied.

If `gtag` is not present, Anubis creates a Google-style fallback shim:

```js
window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
```

Then consent commands still execute through `gtag('consent', ...)` and land in `dataLayer`.

### What is pushed to `dataLayer`

On default:

- `event: 'consent_default'`
- `consentCommand: 'default'`
- `consentState` object with consent keys
- flattened consent keys at top-level (for GTM variable access)
- `consentRegion`, `consentVersion`

On update:

- `event: 'consent_update'`
- `consentCommand: 'update'`
- same payload fields as above

### Recommended GTM pattern (primary)

Use GTM Consent Settings to block/fire tags by consent key:

1. In GTM, open each tag and configure Consent Settings.
2. Require the relevant consent types, for example:
  - Ads tags: `ad_storage` (+ `ad_user_data`, `ad_personalization` when needed)
  - Analytics tags: `analytics_storage`
  - Preference/personalization tags: `functionality_storage` / `personalization_storage`
3. Publish container.

This is the preferred approach for consent gating in GTM.

### Optional custom trigger pattern

If you need custom logic, use Anubis `dataLayer` events:

1. Create GTM Event Triggers:
  - `consent_default`
  - `consent_update`
2. Create Data Layer Variables for keys you care about (for example `analytics_storage`, `ad_storage`).
3. Add trigger conditions such as:
  - fire only when `analytics_storage` equals `granted`
  - block or exception when `ad_storage` equals `denied`

### Category mapping reference

- `marketing` → `ad_storage`, `ad_user_data`, `ad_personalization`
- `analytics` → `analytics_storage`
- `preferences` → `functionality_storage`, `personalization_storage`
- `necessary` → `security_storage` (always granted)

### Google options (all off by default)

```js
window.ConsentOptions = {
  dataLayerName: 'dataLayer',   // match a custom name used in your GTM snippet
  adsDataRedaction: true,       // gtag('set', 'ads_data_redaction', true) before the default
  urlPassthrough: true,         // gtag('set', 'url_passthrough', true) before the default
  completeConsentKeys: true,    // always send all 7 Consent Mode keys
};
```

`completeConsentKeys` sends any Google consent key not covered by a category as `denied` (`security_storage` as `granted`). Without it, a key with no category is left unset, which Google treats as unknown rather than denied. Enable it if you remove a default category (for example `preferences`).

## Other platforms

### Vendor integrations (all off by default)

```js
window.ConsentOptions = {
  integrations: {
    microsoftUet: true,     // Microsoft Advertising UET Consent Mode
    metaPixel: true,        // Meta Pixel fbq('consent', 'grant' | 'revoke')
    microsoftClarity: true, // Microsoft Clarity clarity('consentv2', ...)
    talkFurther: true,      // TalkFurther FurtherSiteManager.setConsent(...)
    hubspot: true,          // HubSpot _hsp.push(['setHubSpotConsent', ...])
    wpConsentApi: true,     // WordPress WP Consent API wp_set_consent(...)
    tiktokPixel: true,      // TikTok Pixel ttq.holdConsent() / grantConsent() / revokeConsent()
    mixpanel: true,         // Mixpanel opt_in_tracking() / opt_out_tracking()
    posthog: true,          // PostHog opt_in_capturing() / opt_out_capturing()
    amplitude: true,        // Amplitude setOptOut()
    matomo: true,           // Matomo requireConsent / setConsentGiven
    heap: true,             // Heap stopTracking()
    fullstory: true,        // FullStory capture on startup / FS('start') / FS('shutdown')
    segment: true,          // Segment: load delayed until consent, events dropped after withdrawal
    adobeWebSdk: true,      // Adobe Experience Platform Web SDK alloy('setConsent', ...)
    intercom: true,         // Intercom Messenger disabled until consent
    pinterestTag: true,     // Pinterest Tag pintrk('setconsent', ...)
    shopify: true,          // Shopify Customer Privacy API setTrackingConsent(...)
  },
};
```

UET and Meta follow `ad_storage` (the `marketing` category by default); Clarity follows `ad_storage` and `analytics_storage`; TalkFurther, HubSpot and the WP Consent API follow `functionality_storage`, `analytics_storage` and `ad_storage`; TikTok follows `ad_storage`; Mixpanel, PostHog, Amplitude, Matomo, Heap, FullStory, Segment and the Adobe Web SDK follow `analytics_storage`; Intercom follows `functionality_storage`; Pinterest follows `ad_storage`; Shopify follows `analytics_storage`, `ad_storage`, `functionality_storage` and the `saleSharingKeys`. All are sent alongside every Google default/update, so no site markup changes are needed.

- **Microsoft UET** receives `uetq.push('consent', 'default' | 'update', { ad_storage })`. UET Consent Mode only supports `ad_storage`. Required by Microsoft Advertising for EEA/UK/CH traffic.
- **Meta Pixel** receives `fbq('consent', ...)`. Meta needs it before `fbq('init')`. When the pixel loads after Anubis (including via GTM), Anubis detects the pixel snippet's `window.fbq` assignment and queues the consent call ahead of `init`. If the pixel is placed before Anubis, the consent call still arrives but after `init`, so load Anubis first. GTM's Meta Pixel community template has not been verified with this; test it in GTM Preview (confirm `fbq` exists and the `consent` call precedes `init`) before enabling `metaPixel` on a site that uses it.
- **Microsoft Clarity** receives `clarity('consentv2', { ad_Storage, analytics_Storage })` (note Clarity's capital `S`), mapped from `ad_storage` and `analytics_storage`. A key with no category is sent as `denied`. If `window.clarity` does not exist yet, Anubis creates the same queue stub as Clarity's snippet, which Clarity keeps and replays when it loads, so Clarity may load before or after Anubis (directly or via GTM).
- **TalkFurther** receives `FurtherSiteManager.setConsent({ functional, analytics, advertising })`, mapped from `functionality_storage`, `analytics_storage` and `ad_storage` (the `preferences`, `analytics` and `marketing` categories by default). All three are always sent as Booleans; a key with no category is sent as `false`. Further only creates `window.FurtherSiteManager` at `DOMContentLoaded` or later, so Anubis traps that assignment and reports the latest choice to the new instance, which applies it when Further finishes initializing. TalkFurther has no built-in bridge for Anubis, so enable this on any site that turns on Further's Consent-Required Mode (Dashboard > Settings > Web Assistant > Visitor Consent); with that mode on and no reported choice, Further withholds all three categories even for visitors who accept. Don't gate the Further script behind a category, or it can't receive the choice. Further honors Global Privacy Control on its own, and an explicit `false` withholds a category even with Consent-Required Mode off.
- **HubSpot** receives `_hsp.push(['setHubSpotConsent', { analytics, advertisement, functionality }])`, mapped from `analytics_storage`, `ad_storage` and `functionality_storage`. HubSpot only accepts this with its own cookie banner disabled, so Anubis also sets `window.disableHubSpotCookieBanner = true`; HubSpot requires that flag before its banner code loads, so load Anubis before the HubSpot tracking code. `_hsp` is a queue HubSpot replays on load, so HubSpot may load before or after Anubis. HubSpot does not store this choice; Anubis re-sends it on every page.
- **WP Consent API** (WordPress) receives `wp_set_consent(category, 'allow' | 'deny')` for `preferences` (`functionality_storage`), `statistics` and `statistics-anonymous` (`analytics_storage`) and `marketing` (`ad_storage`); `functional` is always `allow`. Anubis also sets `window.wp_consent_type` (`optin` or `optout` from `defaultMode`) and dispatches `wp_consent_type_defined`. The WP Consent API plugin's script usually loads in the footer, after Anubis, so the choice is re-sent at `DOMContentLoaded` and `load` if `wp_set_consent` is not defined yet; a script delayed past `load` (for example by a "delay JS" optimization) misses the first page's choice until the visitor changes it, so exclude `wp-consent-api.js` from delay. Every category is set explicitly, so plugins checking consent in the browser get the right answer under either consent type. PHP-side checks (`wp_has_consent()` on the server) read the same `wp_consent_*` cookies but also need the consent type from the `wp_get_consent_type` filter, which Anubis cannot set; add `add_filter( 'wp_get_consent_type', fn() => 'optin' );` (or `'optout'`) to the theme or an mu-plugin.
- **TikTok Pixel** receives `ttq.holdConsent()` with the first signal, then `ttq.enableCookie()` + `ttq.grantConsent()` when `ad_storage` is granted or `ttq.disableCookie()` when denied. While held, the pixel sends nothing; a later grant on the same page sends the held events, so a visitor who accepts mid-page still records the page view. `ttq.revokeConsent()` (which discards held events) is only sent when a grant is withdrawn on the page. TikTok sets its `_ttp` ID cookie even while held or revoked unless cookies are disabled, which is why `disableCookie` is sent. If `window.ttq` does not exist yet, Anubis creates the queue TikTok's snippet keeps (`w[t] = w[t] || []`), so the calls land before `ttq.load()` even with an older snippet that lacks the consent methods. Turn on Cookie Consent Mode for the pixel in TikTok Events Manager, or TikTok ignores these calls. TikTok's GTM template has not been verified with this; test it in GTM Preview before enabling `tiktokPixel` on a site that uses it.

Mixpanel, PostHog and Amplitude are reached through their globals (`window.mixpanel`, `window.posthog`, `window.amplitude`), as their standard snippets set them up; a site that bundles one from npm must assign it to `window`. Before an SDK loads, Anubis queues the call in the shape its snippet replays, so the SDK may load before or after Anubis. All three stop sending when opted out, but they differ in what they store and in when they read the queued choice, so each needs the setup below (all tested against the vendors' current SDKs).

- **Mixpanel** receives `opt_in_tracking({ track: false })` or `opt_out_tracking({ delete_user: false })`. By default Mixpanel's opt-out deletes the identified user's profile and its opt-in tracks an `$opt_in` event on every call, so Anubis turns both off. Mixpanel records the page view at `init()`, before it reads the queued choice. With Mixpanel's default config, a denied visitor's page view is therefore held in localStorage, never sent, and sent if they accept. That is fine for opt-out sites. Opt-in sites should init Mixpanel with `consent_mode: 'require_consent'`, which stores nothing before consent but drops that first page view, including a new visitor's landing page, so don't use it on opt-out sites.
- **PostHog** receives `opt_in_capturing()` or `opt_out_capturing()` (PostHog only captures its `$opt_in` event once per visitor). Init PostHog with `opt_out_capturing_by_default: true` and `opt_out_persistence_by_default: true`: it then stores and sends nothing until Anubis opts the visitor in, and still captures the page view on a grant, including a mid-page accept. Without those options, PostHog stores its IDs even for visitors who decline. Alternatively, `cookieless_mode: 'on_reject'` keeps sending cookieless events for visitors who decline.
- **Amplitude** receives `setOptOut(true | false)`. Amplitude's opt-out stops sending but still stores a device ID in its `AMP_*` cookie, so on opt-in sites also gate the Amplitude script with `data-consent-category="analytics"`. The integration then covers withdrawal and opt-out regions.
- **Matomo** receives `_paq.push(['requireConsent'])` with the first signal, then `setConsentGiven` when `analytics_storage` is granted. While consent is required, Matomo holds the page's tracking requests and sets no cookies; `setConsentGiven` sends them, so a visitor who accepts mid-page is still counted. `setConsentGiven` lasts one page and Anubis re-sends it on every page. `forgetConsentGiven` is sent when a grant is withdrawn, or when a remembered Matomo consent (`mtm_consent`, from `rememberConsentGiven`) would otherwise make Matomo ignore `requireConsent`. Verified with the standard `_paq` tracking code; Matomo Tag Manager containers have not been verified.

These were tested the same way, against each vendor's current script loaded through its official snippet:

- **Heap** (v5) receives `heap.stopTracking(true)` while `analytics_storage` is denied, queued on `heapReadyCb` until Heap loads, so Heap stores and sends nothing. Heap has no working way to resume on the same page (its snippet's `startTracking` is not implemented), so a visitor who accepts mid-page is tracked from the next page. Heap Classic (v4) has no opt-out.
- **FullStory**: while `analytics_storage` is denied, Anubis sets `window._fs_capture_on_startup = false`, which FullStory reads when it loads, and calls `FS('shutdown')` on a FullStory already running; a grant sets it back and calls `FS('start')`, so a visitor who accepts mid-page is recorded from then on. A granted visitor with no denial on the page is left alone, so FullStory starts as configured. Anubis never creates `window.FS`, because FullStory's snippet refuses to install when its global exists. Don't set `captureOnStartup` in the site's own `FS('init')` options; it overrides the flag. (Start and shutdown were verified; recording itself needs a FullStory account to test.)
- **Segment** (Analytics.js 2.0) has no runtime opt-in. Anubis adds a `disable` option to the options the snippet's `analytics.load()` stores (keeping any `disable` the site set), as a promise that resolves when `analytics_storage` is granted. Until then Segment constructs nothing, stores nothing and keeps the snippet's queued calls, then sends them on a grant, so the page view is recorded when a visitor accepts mid-page. A source middleware drops events after a grant is withdrawn on the page. Needs the standard snippet; a site that loads Segment from npm must pass its own `disable`.
- **Adobe Experience Platform Web SDK** (alloy) receives `alloy('setConsent', { consent: [{ standard: 'Adobe', version: '1.0', value: { general: 'in' | 'out' } }] })`. Configure the SDK with `defaultConsent: 'pending'` (in Adobe Tags, the Web SDK extension's default consent); otherwise it collects before the choice arrives. A visitor who hasn't chosen is left on `pending`, where alloy holds events and sends them if the visitor accepts mid-page; `out` (which discards them) is sent for a decision or a privacy signal, and when a grant is withdrawn. Before alloy loads, Anubis creates the same queue stub as Adobe's base code and moves the site's `configure` call ahead of the consent call (every other command fails before `configure`). Adobe only calls its servers when the consent changes. For an instance not named `alloy`, set `integrationOptions: { adobeInstance: 'name' }`. The legacy Visitor API / AppMeasurement (`adobe.optIn`) is not supported.
- **Intercom** has no consent method; while `functionality_storage` is denied, Anubis keeps `disabled: true` in `window.intercomSettings` (trapping the site's assignment of that object), so the Messenger doesn't boot or set cookies. Intercom still sends one small `metrics` request reporting that it is disabled. A grant boots it (`Intercom('boot', ...)`); a withdrawal shuts it down. Intercom's shutdown leaves its `intercom-device-id-*` cookie and `intercom-state` localStorage. Anubis never creates `window.Intercom`: the snippet skips loading the Messenger when it exists.
- **Pinterest Tag** receives `pintrk('setconsent', true | false)` from `ad_storage`. While false, Pinterest drops events (rather than holding them) and deletes its cookies and storage; the default is true and isn't remembered, so it is sent on every page. The Pinterest snippet only installs when `window.pintrk` is missing, so Anubis traps the snippet's assignment and queues the call ahead of `pintrk('load')`, as it does for Meta. A page view dropped while denied is sent again when the visitor accepts mid-page. Load Anubis before the Pinterest base code.
- **Shopify Customer Privacy API** receives `setTrackingConsent({ analytics, marketing, preferences, sale_of_data })`, which Shopify's own pixels and store apps follow (`sale_of_data` is granted only when every `saleSharingKeys` key is). Shopify allows recording consent only on a visitor's action, never automatically on page load, so Anubis sends it only when the visitor (or the site's UI, through the API) makes a choice, and only when it differs from what Shopify has; Shopify applies Global Privacy Control itself. Choices made before the integration was turned on reach Shopify the next time the visitor chooses. Turn off Shopify's own cookie banner. (Tested against Shopify's documented API, not yet on a live store.)

### Vendors to block instead

These have no browser consent API that stops their tracking, so block them until consent (GTM consent settings or `data-consent-category`):

- **Reddit Pixel**: `disableFirstPartyCookies` only removes its first-party cookies; events are still sent with reddit.com cookies.
- **X (Twitter) Pixel**: `restricted_data_use` only limits how data is used; requests, IDs and cookies continue.
- **LinkedIn Insight Tag** and **Snap Pixel**: no consent commands at all.
- **Drift**: no consent API (and Salesloft is retiring Drift on January 31, 2027).

### Choosing which integrations to ship

The full builds (`consent.js`, `consent.bundled.js`, `consent.esm.js`) include every integration, so nothing else is needed; each still only runs when enabled. To ship only what a site uses, load a core build (`consent.core.js`, `consent.core.bundled.js`, `consent.core.esm.js`) plus the files for the integrations you enable:

```html
<script>window.ConsentOptions = { integrations: { metaPixel: true, tiktokPixel: true } };</script>
<script src="/dist/js/integrations/metaPixel.js"></script>
<script src="/dist/js/integrations/tiktokPixel.js"></script>
<script src="/dist/js/consent.core.js"></script>
```

Each integration file pushes itself onto `window.AnubisIntegrations`, which the core registers. Files can be concatenated with the core in any order within one script, because Anubis starts one microtask after the script runs. Place them before the core, or in the same script, so they receive the first signal at the same time as Google; that matters for integrations that must act before the vendor loads (TikTok's hold, HubSpot's banner flag, the Meta and TalkFurther traps). A file loaded later still receives the default and the latest update when it registers. An integration that is enabled but not included logs a console warning once the page has parsed. Including a file never turns an integration on.

Custom integrations use the same shape, `{ id, apply(command, consent, options, context) }`, where `command` is `'default'` or `'update'`, `consent` holds the Google consent keys, and `context` is `{ source, userChoice, decided }`: `userChoice` is true when the visitor (or the site's UI, through the API) made the choice, and `decided` is true when the state reflects a choice or a privacy signal rather than the defaults for a visitor who hasn't chosen. Enable them by `id` in `integrations`:

```js
(window.AnubisIntegrations = window.AnubisIntegrations || []).push({
  id: 'myVendor',
  apply(command, consent) {
    window.myVendor?.setConsent(consent.ad_storage === 'granted');
  },
});
// ESM: import { registerIntegration } from '.../consent.esm.js'; registerIntegration({ ... });
```

`dist/integrations.json` describes each built-in integration for tools that build or configure Anubis: its file, the consent keys it reads, setup steps outside Anubis, and `detect` signatures (first-party cookie names, script URL substrings and localStorage keys, `*` as a wildcard) that show the vendor runs on a site.

### Equal button prominence

`equalButtons: true` renders Accept and Reject with the same variant in the banner and dialog: `primary` if either is primary, otherwise a plain button (a `link` variant never pulls the other one down). EU regulators (EDPB cookie banner taskforce) treat a more prominent Accept as a dark pattern. Off by default to preserve existing designs.

### Sharing consent across subdomains

`cookieDomain: '.example.com'` stores the consent and region cookies on the parent domain so `www.`, `shop.`, etc. share one choice. With it set, the cookie is the source of truth and `localStorage` is not read (it is per-subdomain and may be stale). Any older host-only copy of the cookie is expired on the next write. If the browser rejects the domain (for example on a staging or preview host outside it), Anubis falls back to a host-only cookie on that host and logs a console warning.

## Build

```bash
npm install
npm run build
```

Outputs:

- `dist/js/consent.esm.js`
- `dist/js/consent.js` (lean IIFE runtime, no structural CSS injection)
- `dist/js/consent.bundled.js` (IIFE runtime + structural style injection)
- `dist/js/consent.core.esm.js`, `dist/js/consent.core.js`, `dist/js/consent.core.bundled.js` (the same three without vendor integrations)
- `dist/js/integrations/{id}.js` (one standalone file per vendor integration, for use with a core build)
- `dist/integrations.json` (integration manifest)
- `dist/embeds.json` (embed vendors held until consent)
- `dist/js/debugger.js` (debug panel helper)
- `dist/css/consent.css` (structural CSS only)
- `dist/css/theme-light.css` (default paint/theme layer)
- `dist/css/theme-dark.css` (dark paint/theme layer)

## Debug Helper

Include this only in development/debug sessions:

```html
<script src="/dist/js/consent.bundled.js"></script>
<script src="/dist/js/debugger.js"></script>
```

Optional: set debugger mode before loading `debugger.js`.

```html
<script>
  window.AnubisDebugOptions = { mode: 'console' };
</script>
<script src="/dist/js/debugger.js"></script>
```

Modes:

- `panel` (default): floating UI panel
- `console`: logs live consent events, state snapshots, `dataLayer.push`, and `gtag()` activity to the browser console

The helper shows a floating bottom-right panel with:

- `State` tab: current internal consent state
- `Log` tab: consent lifecycle events
- `DataLayer` tab: recent `dataLayer` snapshot + push args (including `gtag()` wrappers)

## Examples

- `examples/anubis-options.example.json` (full baseline options; `opt-out` baseline with one explicit denied override)
- `examples/region-resolver.example.js` (resolver + region overrides)
- `examples/us-state-overrides.example.js` (US + state-level overrides)
- `examples/opt-out-except-eu-ca.example.js` (safe fallback model: default opt-in, opt-out for non-EU/non-CA)

## Demo

```bash
npm install
npm run build
python3 -m http.server 4173
```

Then open `http://localhost:4173/demo/`.

The demo is one page that shows everything live:

- Setup: presets (opt-in, opt-out, dialog first, accept only, by region), theme, a simulated GPC signal and custom embed placeholder styles, all as query parameters
- Consent state: categories, gated scripts (external and inline) as they run, mode, region, sale/sharing status and always-allowed embeds
- Embeds: YouTube (`loading="lazy"`, as WordPress outputs it), Vimeo, Google Maps, a lazysizes-style lazy embed, one added by script, and any iframe gated by markup, each with its live status
- Event log: consent and embed events as they fire; Reset forgets every choice and allowance

## Notes / limits

- On revoke (with `reloadOnRevoke`), Anubis clears cookies before reloading. By default (`revokeCookies: 'all'`) every readable first-party cookie is cleared except Anubis's own consent and region cookies, which also clears necessary cookies such as logins.
- `revokeCookies: 'registry'` clears only `cookies` registry entries whose category lost consent (`name` supports `*` wildcards, e.g. `_ga_*`). Use it only with a complete registry: unlisted cookies, and entries whose category does not match a configured category (e.g. scanner output tagged "Uncategorized" or "Performance"), are not cleared.
- Cookie clearing is best effort for first-party readable cookies on `Path=/` only.
- Third-party and HttpOnly cookies cannot be reliably cleared by client JS.

## Changelog

### v1.8.0

- Embeds: iframes from known vendors (YouTube, Vimeo, Wistia, Vidyard, Loom, Google Maps, Spotify, SoundCloud, X, Instagram, Facebook, TikTok, LinkedIn, Calendly, Typeform) wait for their consent category behind a placeholder, wherever they come from (parser, CMS, script, lazy loader). On by default; `embeds: false` turns it off. See Embeds.
- The placeholder loads one embed, or always allows its vendor; neither grants a category. Reject All and turning a category off forget the allowances.
- `data-consent-category` works on iframes (with `data-src`); `data-consent-embed="allow"` exempts one.
- Held URLs live in `data-consent-src` (lazy-loader attributes are emptied, so lazysizes can't navigate the frame itself). Sandboxed embeds get a working placeholder; on-screen `loading="lazy"` embeds load in WebKit once allowed; Load Content stops on Reject All; the classic Google Maps `?output=embed` URL is recognized.
- New options `embeds`, `embedStyles`; text keys `embedTitle`, `embedDescription`, `buttonLoadEmbed`, `embedRemember`; API `getEmbedAllowances()`, `allowEmbed()`; events `consent:embed-blocked`, `consent:embed-allowed`, `consent:embed-missed`.
- Storage guard (`storageGuard`, off by default): drops cookie, localStorage and sessionStorage writes for registry names in categories that aren't granted, reports each (`consent:storage-blocked`, `getBlockedStorage()`), and clears listed storage keys on revoke. See Storage guard.
- New `dist/embeds.json` manifest. Browser tests (`npm test`, Chromium, WebKit, Firefox).

### v1.7.0

- Vendor integrations are separate modules. New core builds (`consent.core.js`, `consent.core.bundled.js`, `consent.core.esm.js`) leave them out, and `dist/js/integrations/{id}.js` adds each one back, registered through `window.AnubisIntegrations` (or `registerIntegration` in ESM). The full builds still include every integration and behave as before.
- Custom integrations can register through the same queue.
- An enabled integration missing from the build logs a console warning.
- New `dist/integrations.json` manifest with each integration's consent keys, setup steps and detection signatures.
- New opt-in vendor integrations: Mixpanel (`integrations.mixpanel`), PostHog (`integrations.posthog`), Amplitude (`integrations.amplitude`) and Matomo (`integrations.matomo`), from `analytics_storage`.
- New opt-in vendor integrations: Heap, FullStory, Segment, Adobe Experience Platform Web SDK (`integrations.adobeWebSdk`, with `integrationOptions.adobeInstance`), Intercom, Pinterest Tag (`integrations.pinterestTag`) and Shopify Customer Privacy (`integrations.shopify`).
- Integrations receive a fourth argument, `context` (`{ source, userChoice, decided }`).

### v1.6.0

- New opt-in vendor integrations: HubSpot (`integrations.hubspot`), WordPress WP Consent API (`integrations.wpConsentApi`) and TikTok Pixel (`integrations.tiktokPixel`).
- Removed `examples/hubspot-consent-bridge.example.js`; use `integrations.hubspot` instead.

### v1.5.0

- New opt-in vendor integration: TalkFurther consent (`integrations.talkFurther`), sent as `FurtherSiteManager.setConsent(...)` from `functionality_storage`, `analytics_storage` and `ad_storage`.

### v1.4.0

- New opt-in vendor integration: Microsoft Clarity consent (`integrations.microsoftClarity`), sent as `clarity('consentv2', ...)` from `ad_storage` and `analytics_storage`.

### v1.3.0

- Consent Mode default is now sent synchronously when the script is evaluated (previously first-visit defaults waited for `<body>` and region resolution, landing after GTM loaded).
- While `regionResolver` is pending, the default is denied and the resolved state follows as an update.
- Fixed: with a privacy signal and no stored choice, the default sent to Google could be `granted` in `opt-out` mode.
- Script gate starts synchronously and blocks parser-inserted `data-consent-category` scripts that follow Anubis.
- Scripts that ran before the gate could act (earlier in the page or inserted by JS) are flagged with `consent:script-missed` instead of being re-run on grant.
- Removed `fastDefaults` (stored choices are always applied as the default).
- GPC/DNT now overrides a stored opt-in made before the signal was on; choices made while a signal is active are stored as acknowledged and no longer re-show the banner on every page.
- Revoke never clears Anubis's own consent/region cookies. New opt-in `revokeCookies: 'registry'` clears only registered cookies in revoked categories.
- Re-activated scripts keep their CSP `nonce`.
- ESM: an explicit `startAnubis(options)` call is no longer pre-empted by autostart.
- Consent and region cookies are set with `Secure` on https.
- New opt-in options: `dataLayerName`, `adsDataRedaction`, `urlPassthrough`, `completeConsentKeys`, `equalButtons`, `cookieDomain`.
- New opt-in vendor integrations: Microsoft UET Consent Mode and Meta Pixel consent (`integrations.microsoftUet`, `integrations.metaPixel`).
- Debug helper follows `ConsentOptions.dataLayerName`.
- Script gate intercepts DOM insertion so scripts inserted by code (including `async` vendor loaders and fragments) are blocked before they run (`interceptScripts: false` to disable).
- A page that reassigns `dataLayer` after Anubis no longer loses consent signals: the default is re-sent ahead of GTM and the `gtag` shim resolves the dataLayer on every call.
- Fixed: string `version` values (e.g. `'1.0.0'`) never matched, so choices were never remembered.
- `window.Anubis` is available inside `consent:ready` listeners.
- `stylesTimeout` now defaults to `5000` ms (was unbounded).
- `cookieDomain` falls back to a host-only cookie when the browser rejects the domain.
- Region-pending defaults keep `wait_for_update` even with a stored choice, and the post-resolution update is always sent.
- A choice saved under DNT no longer acknowledges a later GPC signal.
- Site `<a href data-consent>` triggers no longer navigate.
- CCPA opt-out status display: `[data-consent-status]` elements, a dialog status line, `optOutStatus` in event details, `Anubis.getOptOutStatus()`, and the `saleSharingKeys` option.
- Default `gpcNotice` text is now `Opt-Out Request Honored` (the current CCPA regulation example; was `Opt-Out Signal Honored.`).
- The preferences dialog's privacy-signal notice is replaced by the opt-out status line, shown whenever sale/sharing is opted out.
- Fixed: `hasStoredConsent` was not updated after a choice was saved in the same page view.
- Demo: GPC on/off switch, opt-out status panel, and a footer "Your Privacy Choices" link with live status.

### v1.2.2

- Dynamic viewport sizing. 

### v1.2.0

- Refined privacy-signal UX to use a single main banner:
  - Removed the separate GPC/DNT notice banner.
  - Shows the `gpcNotice` message inline in the normal banner.
  - Keeps the same notice visible in the preferences dialog.
- Updated privacy-signal behavior to preserve user choice controls:
  - Users can still open preferences and submit consent choices while a signal is active.
  - Signal-based defaults are applied in memory and are no longer auto-persisted as stored consent.
- Improved late privacy-signal detection consistency:
  - Added non-blocking watcher checks across early timeouts and page lifecycle events (`visibilitychange`, `pageshow`).
  - Banner renders immediately, then updates notice/state when delayed GPC/DNT becomes available.
- Enhanced debug helper `State` tab:
  - Added explicit `GPC` and `DNT` status rows, including raw values when available.


### v1.1.1

- Fixed privacy-signal notice behavior so dismissing the GPC/DNT banner is persisted.
- The GPC/DNT notice banner now appears on first load only (when a privacy signal is active) and stays hidden on subsequent page loads after dismissal.
- Resetting consent state (`window.Anubis.reset()` / `api.reset()`) clears the dismissal state, allowing the notice to appear again when applicable.

### v1.1.0

- Added Global Privacy Control (GPC) signal handling (alongside DNT) when `respectPrivacySignal` is enabled.
- Renamed notice copy key from `doNotTrackNotice` to `gpcNotice`.
- Kept backward compatibility by still reading legacy `doNotTrackNotice` if `gpcNotice` is not provided.
- Updated the preferences dialog behavior when a privacy signal is honored:
  - Shows the same privacy-signal notice text in the dialog body.
  - Disables all category toggles and prevents consent changes.
  - Hides footer actions so only the header close button remains.

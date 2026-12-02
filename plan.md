Plan: Minimal Consent Mode Library (v3)

Build a small, script-first consent library with a quick accept/reject popup plus a details dialog using accessible HTML (`dialog`) and `anubis-` class prefixing, defaulting to opt-out except locked “necessary.”

The implementation aligns to Consent Mode v2 by auto-detecting `gtag` and falling back to `dataLayer`, always signaling `security_storage: 'granted'` for necessary, and sending default + update consent states.

Preferences persist in both cookie and localStorage for 180 days, and stay in sync as preferences change. Script gating uses `data-consent-category` plus a `MutationObserver`, with blocked scripts reinserted as executable nodes on grant; on revoke, clear accessible cookies and reload.

All consent categories, consent-mode mappings, consent defaults, default opt-in/out mode, and UI text are configurable through `window.ConsentOptions`.

Steps

* Define architecture and constants in `src/index.js`: category map (marketing, analytics, preferences, locked necessary), Google key mapping, defaults (denied except necessary), storage keys, TTL.
* Implement config parsing and normalization in `src/config.js`: read `window.ConsentOptions`, merge with defaults, validate shape, and freeze effective config.
* Add configurable consent model in `src/config.js` and `src/consent-mode.js`: support `defaultMode: 'opt-in' | 'opt-out'` plus per-key overrides.
* Implement persistence adapter in `src/storage.js`: read precedence, dual-write (cookie + localStorage), 180-day expiry, corruption-safe parse fallback to defaults.
* Implement consent signaling in `src/consent-mode.js`: `applyDefaultConsent()` at bootstrap, `applyUpdatedConsent()` on save, auto-detect `window.gtag` else `dataLayer.push`, include `security_storage: 'granted'`.
* Build UI renderer in `src/ui.js`: compact banner (accept/reject/manage), details dialog with category toggles, disabled necessary toggle, semantic labels, focus return, ESC/close handling.
* Add translation pipeline in `src/ui.js`: all copy from options-driven i18n dictionary (active locale override, locale auto-pick, fallback locale).
* Add base theming in `src/styles.css`: CSS custom properties only, `anubis-` prefixed classes, minimal footprint; inject once from runtime for bundled IIFE.
* Implement script gate in `src/script-gate.js`: scan + observe `script[data-consent-category]`, convert blocked scripts to inert form, reinsert executable clones on grant, track executed ids to avoid duplicates.
* Preserve script attributes on reinsert (`nonce`, `integrity`, `crossorigin`, `referrerpolicy`, `async`, `defer`) for CSP/security compatibility.
* Implement revoke behavior in `src/runtime.js`: detect granted→denied transitions, clear first-party non-HttpOnly cookies best-effort, emit revoke event, then `location.reload()` guarded by config.
* Implement events/triggers in `src/events.js`: dispatch custom events (`consent:ready`, `consent:updated`, `consent:revoked`), bind click handlers for `[data-consent]` (`open`, `accept`, `reject`, `save`).
* Add optional geo-based config in `src/runtime.js`: support async `regionResolver()` with timeout + fallback to `ConsentOptions.region`, then apply region overrides before rendering.
* Provide outputs and packaging in `package.json` and `build.config.js`: ESM source + bundled IIFE artifact with optional style injection, small-size build settings.
* Document integration in `README.md`: load-order requirements (first script, blocking), required attributes (`data-consent-category`, `data-consent`), GTM/Consent Mode behavior, cookie-clearing limitations.

Verification

Unit: storage roundtrip, consent mapping, transition detection, script-gate clone/reinsert behavior.
Browser manual: first load defaults denied, banner/dialog accessibility, trigger attributes, update/revoke event emission.
GTM checks: confirm default consent pushed before tags, then update pushes on save.
Revoke checks: granted→denied clears accessible cookies and reloads; blocked scripts remain inert after reload until re-grant.
Config checks: mode/override precedence, invalid options fallback, i18n locale/fallback logic.
Geo checks: resolver success/failure/timeout + deterministic fallback.

Decisions

Google signaling: auto-detect gtag, fallback to dataLayer.
Necessary handling: internal locked category + always `security_storage: 'granted'`.
Persistence: cookie + localStorage, 180-day TTL.
Script execution on grant: reinsert executable script nodes (not just type flip).
Config entrypoint: `window.ConsentOptions`.
Default model: `defaultMode` + per-key overrides.
Translations: locales map with active locale override + auto-pick + fallback.
Location support: async resolver callback with `ConsentOptions.region` fallback.

Start-Today Additions

Config hardening

* Add `version` to `window.ConsentOptions`; if saved version differs, reset to defaults and re-show banner.
* Add `unknownPolicy: 'block' | 'allow'` (default `'block'`) for missing/invalid `data-consent-category` values.
* Define deterministic precedence: base options → region override → persisted user choice.

Security/runtime

* Preserve script attributes when reinserting (`nonce`, `integrity`, `crossorigin`, `referrerpolicy`, `async`, `defer`).
* Add geo resolver guardrails: timeout, failure fallback path, and documented defaults.

Content/i18n

* Add configurable legal metadata and links (`links.actions`, optional `bannerDescription`).
* Add missing-key fallback order: active locale → fallback locale → built-in English.

Non-goals (v1)

* No guaranteed cookie-to-category attribution; only best-effort first-party cookie clearing on revoke.

Nice-to-have (phase 2)

* Optional category-specific cookie registry configured by implementer for more targeted revoke cleanup.
* Optional debug mode for verbose consent-state and script-gating logs.

Vendor integrations roadmap

Shipped: Microsoft UET, Meta Pixel, Microsoft Clarity, TalkFurther (v1.5.0); HubSpot, WP Consent API, TikTok Pixel (v1.6.0); Mixpanel, PostHog, Amplitude, Matomo, Heap, FullStory, Segment, Adobe Web SDK, Intercom, Pinterest Tag, Shopify Customer Privacy (v1.7.0).

Integrations are separate modules (v1.7.0): full builds include all of them, core builds none, and `dist/js/integrations/{id}.js` adds one to a core build through `window.AnubisIntegrations`. Privacy Authenticator composes per-property scripts from the core build plus the enabled files, and reads `dist/integrations.json` for settings labels and cookie/script detection.

Adding an integration:

* Write `src/js/integrations/{module}.js` exporting `{ id, apply(command, consent, options) }`. It must work whether the vendor loads before or after Anubis (queue stub, assignment trap, or retry), and must not depend on other integrations.
* Add it to `src/js/integrations/index.js` and `src/integrations.json` (same order; the build fails otherwise), with `detect` signatures and `setup` steps.
* Add `integrations.{id}: false` to `DEFAULT_OPTIONS`, the README section and the example options.
* Test it against the vendor's real script, both in the full build and as a standalone file with the core build.

Next candidates (researched 2026-12-02 from vendor docs; build when a client site uses them, after testing against the vendor's real script as above):

* Lucky Orange: `window.LOQ.push(['ready', LO => LO.privacy.setConsentStatus(true | false)])`; needs "Require Consent" on in Lucky Orange. Don't use `LO.privacy.optOut()` for a denial (it sets a 2-year opt-out cookie).
* Zendesk Messaging: `zE('messenger:set', 'cookies', 'all' | 'functional' | 'none')`; 'none' hides the widget and clears its storage.
* Klaviyo: `__kla_off=true` cookie before klaviyo.js loads (it still writes `__kla_id`, so opt-in sites must also block the script).
* ActiveCampaign site tracking: `vgo('setTrackByDefault', false)` in the snippet, then `vgo('process', 'allowTracking')` on every page after consent (newer snippets may use `pgo`; unverified).
* VWO: `VWO.init(1 | 2 | 3)` (accepted / pending / rejected) with "Cookie Consent: Partially Block" in VWO (source: VWO gists and CMP docs, not VWO's help center).
* Optimizely Web: `{type: 'holdEvents'}` before the snippet, `{type: 'sendEvents'}` on consent (sets `optimizelyEndUserId` even while held; its `optOut` sets a 10-year cookie).
* New Relic Browser (v1.303+): consent mode in New Relic, then `newrelic.consent(true | false)`.
* Datadog RUM: `trackingConsent: 'not-granted'` at init, then `DD_RUM.setTrackingConsent('granted' | 'not-granted')` on every page.
* LiveChat: no consent API, but `asyncInit` plus `LiveChatWidget.init()` can hold the widget until consent.

Block instead (no browser consent API that stops tracking; verified from each script's source or docs unless marked): Reddit Pixel and X Pixel (their options only limit cookies or data use), LinkedIn Insight, Snap Pixel, Drift (retiring January 31, 2027), CallRail, Tawk.to, Tidio, Podium, Crazy Egg (its `startRecording` delay still sets cookies), Marketo Munchkin, Hotjar (no official API; unverified), and, unverified: MNTN, The Trade Desk, CallTrackingMetrics, Brevo, Mailchimp, Drip, Pardot.

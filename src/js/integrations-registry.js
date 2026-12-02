// Vendor integrations register here instead of being imported by the core, so a build
// can include any subset. The full build registers every integration; the core build
// registers none and takes them from the `window.AnubisIntegrations` queue, which
// standalone integration files push to (before or after the core, in any order).
//
// An integration is `{ id, apply(command, consent, options, context) }`, where `context`
// is `{ source, userChoice, decided }` (see applyUpdatedConsent). It runs only while
// `options.integrations[id] === true`, so including one never turns it on.

const registered = {};
// Signals sent so far: the default, then the latest update.
const records = [];
let adopted = false;

function run(integration, record) {
  const enabled = record.options && record.options.integrations;
  if (enabled && enabled[integration.id] === true) {
    try {
      integration.apply(record.command, record.consent, record.options, record.context);
    } catch (error) {
      console.error(`[Anubis] ${integration.id} integration failed`, error);
    }
  }
}

// An integration registered after consent was signaled (a file loaded later) receives
// the default and the latest update, so it ends in the same state as the others.
export function registerIntegration(integration) {
  if (integration && integration.id && integration.apply && !registered[integration.id]) {
    registered[integration.id] = integration;
    records.forEach((record) => run(integration, record));
  }
}

export function adoptIntegrationQueue() {
  if (!adopted && typeof window !== 'undefined') {
    adopted = true;
    const queued = window.AnubisIntegrations;
    window.AnubisIntegrations = {
      push(...items) {
        items.forEach(registerIntegration);
      },
    };
    if (Array.isArray(queued)) {
      queued.forEach(registerIntegration);
    }
  }
}

// Integration files may follow the core in the same script, so missing ones are
// reported after the page has parsed rather than at the first signal.
function warnMissing() {
  const { options } = records[records.length - 1];
  const missing = Object.keys(options.integrations || {})
    .filter((id) => options.integrations[id] === true && !registered[id]);
  if (missing.length) {
    console.warn(`[Anubis] Enabled integrations missing from this build: ${missing.join(', ')}`);
  }
}

export function applyIntegrations(command, consent, options, context) {
  adoptIntegrationQueue();
  const record = { command, consent, options, context };
  if (!records.length) {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', warnMissing, { once: true });
    } else {
      setTimeout(warnMissing);
    }
  }
  records[command === 'default' ? 0 : 1] = record;
  Object.keys(registered).forEach((id) => run(registered[id], record));
}

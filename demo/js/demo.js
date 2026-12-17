// Demo page wiring: setup links, live consent state, embed status and the event log.
(function () {
  const params = new URLSearchParams(window.location.search);
  const DEFAULTS = { preset: 'default', theme: 'light', gpc: '0', placeholder: 'default' };
  const $ = (selector) => document.querySelector(selector);

  // Setup links: each sets one query parameter and keeps the rest.
  document.querySelectorAll('[data-set]').forEach((link) => {
    const [key, value] = link.getAttribute('data-set').split('=');
    const next = new URLSearchParams(params.toString());
    if (value === DEFAULTS[key]) {
      next.delete(key);
    } else {
      next.set(key, value);
    }
    const query = next.toString();
    link.setAttribute('href', `${location.pathname}${query ? `?${query}` : ''}`);
    if ((params.get(key) || DEFAULTS[key]) === value) {
      link.setAttribute('aria-current', 'true');
    }
  });

  const anubis = () => (window.Anubis && typeof window.Anubis.getState === 'function' ? window.Anubis : null);

  // ---- Consent state -------------------------------------------------------------------------

  const SCRIPTS = [
    { id: 'analytics', label: 'analytics.js', category: 'analytics' },
    { id: 'analytics-inline', label: 'Inline analytics', category: 'analytics' },
    { id: 'marketing', label: 'marketing.js', category: 'marketing' },
    { id: 'marketing-inline', label: 'Inline marketing', category: 'marketing' },
    { id: 'preferences', label: 'preferences.js', category: 'preferences' },
    { id: 'preferences-inline', label: 'Inline preferences', category: 'preferences' },
  ];

  function item(label, on, onText, offText, note) {
    const li = document.createElement('li');
    const name = document.createElement('span');
    name.textContent = label;
    if (note) {
      const small = document.createElement('small');
      small.textContent = note;
      name.append(' ', small);
    }
    const badge = document.createElement('span');
    badge.className = `badge ${on ? 'badge-on' : 'badge-off'}`;
    badge.textContent = on ? onText : offText;
    li.append(name, badge);
    return li;
  }

  function renderState() {
    const api = anubis();
    if (!api) {
      return;
    }
    const state = api.getState();
    const options = api.getOptions();
    const strings = (options.strings && options.strings.categories) || {};

    const categories = $('#categories');
    categories.replaceChildren(...Object.keys(options.categories).map((category) => {
      const keys = options.categories[category];
      const granted = keys.every((key) => state[key] === 'granted');
      const required = (options.requiredCategories || []).includes(category);
      const label = (strings[category] && strings[category].label) || category;
      return item(label, granted, required ? 'Always on' : 'Allowed', 'Denied', keys.join(', '));
    }));

    const ran = window.demoRan || {};
    $('#scripts').replaceChildren(...SCRIPTS.map((script) => item(script.label, ran[script.id], 'Ran', 'Waiting', script.category)));

    $('#factMode').textContent = options.defaultMode || '—';
    $('#factRegion').textContent = options.region || '—';
    $('#factGpc').textContent = navigator.globalPrivacyControl === true ? 'On' : 'Off';
    $('#factOptOut').textContent = api.getOptOutStatus() || '—';
    const allowances = api.getEmbedAllowances();
    $('#factAllowances').textContent = allowances.length ? allowances.join(', ') : 'None';
  }

  // ---- Embeds --------------------------------------------------------------------------------

  function describeEmbed(card) {
    const iframe = card.querySelector('iframe');
    const category = card.querySelector('.tag').textContent;
    if (!iframe) {
      return { text: 'Not inserted yet', tone: 'idle' };
    }
    if (iframe.hasAttribute('data-consent-blocked')) {
      return { text: `Held: waiting for ${category}, or a click on its placeholder`, tone: 'held' };
    }
    if (iframe.hasAttribute('data-consent-loaded') || iframe.getAttribute('src')) {
      return { text: 'Loaded', tone: 'loaded' };
    }
    return { text: 'Allowed: loads when it scrolls into view', tone: 'idle' };
  }

  function renderEmbeds() {
    document.querySelectorAll('.embed-card').forEach((card) => {
      const status = card.querySelector('.embed-status');
      const { text, tone } = describeEmbed(card);
      if (status.textContent !== text) {
        status.textContent = text;
      }
      status.setAttribute('data-tone', tone);
    });
  }

  new MutationObserver(renderEmbeds).observe($('.embeds'), {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['src', 'data-consent-blocked', 'data-consent-loaded'],
  });

  $('#insertEmbed').addEventListener('click', () => {
    const iframe = document.createElement('iframe');
    iframe.title = 'Big Buck Bunny on YouTube (added by script)';
    iframe.allow = 'autoplay; encrypted-media; picture-in-picture';
    iframe.allowFullscreen = true;
    iframe.src = 'https://www.youtube.com/embed/aqz-KE-bpKQ?start=60';
    $('#scriptSlot').replaceChildren(iframe);
  });

  // ---- Event log -----------------------------------------------------------------------------

  const log = $('#log');

  function summarize(name, detail) {
    const d = detail || {};
    switch (name) {
      case 'consent:ready':
        return `mode ${d.mode}${d.region ? `, region ${d.region}` : ''}, sale/sharing ${d.optOutStatus || '—'}`;
      case 'consent:updated':
        return `source ${d.source}, sale/sharing ${d.optOutStatus || '—'}`;
      case 'consent:revoked':
        return `source ${d.source}`;
      case 'consent:embed-blocked':
        return `${d.vendor || 'iframe'} held for ${d.category}`;
      case 'consent:embed-allowed':
        return d.remember ? `${d.vendor} always allowed` : `${d.vendor || 'iframe'} loaded once`;
      case 'consent:embed-missed':
        return `${d.vendor} was in the page before Anubis loaded`;
      case 'demo:script-ran':
        return `${d.category} script ran`;
      default:
        return '';
    }
  }

  function addLogEntry(entry) {
    const li = document.createElement('li');
    const time = document.createElement('time');
    time.textContent = entry.at.toLocaleTimeString();
    const name = document.createElement('code');
    name.textContent = entry.name;
    const text = document.createElement('span');
    text.textContent = summarize(entry.name, entry.detail);
    li.append(time, name, text);
    if (entry.detail) {
      li.title = JSON.stringify(entry.detail, null, 2);
    }
    log.prepend(li);
    while (log.children.length > 150) {
      log.lastElementChild.remove();
    }
  }

  (window.demoEvents || []).forEach(addLogEntry);
  window.demoOnEvent = (entry) => {
    addLogEntry(entry);
    renderState();
    renderEmbeds();
  };

  $('#clearLog').addEventListener('click', () => log.replaceChildren());

  // ---- Reset ---------------------------------------------------------------------------------

  function deleteCookie(name) {
    const parts = location.hostname.split('.').filter(Boolean);
    const domains = [''];
    for (let i = 0; i < parts.length; i += 1) {
      domains.push(`.${parts.slice(i).join('.')}`, parts.slice(i).join('.'));
    }
    new Set(domains).forEach((domain) => {
      document.cookie = `${name}=; Max-Age=0; Path=/${domain ? `; Domain=${domain}` : ''}`;
    });
  }

  $('#resetDemo').addEventListener('click', () => {
    const options = (anubis() && anubis().getOptions()) || window.ConsentOptions || {};
    const storageKey = options.storageKey || 'consent-options';
    const keys = [storageKey, `${storageKey}-embeds`, options.regionKey || 'consent-region'];
    keys.forEach((key) => {
      try {
        localStorage.removeItem(key);
      } catch (_error) {
        // storage blocked
      }
      deleteCookie(key);
    });
    try {
      localStorage.removeItem('demo_preferences');
    } catch (_error) {
      // storage blocked
    }
    deleteCookie('demo_analytics');
    deleteCookie('demo_marketing');
    location.reload();
  });

  // ---- Start ---------------------------------------------------------------------------------

  renderEmbeds();
  if (anubis()) {
    renderState();
  } else {
    document.addEventListener('consent:ready', renderState, { once: true });
  }
}());

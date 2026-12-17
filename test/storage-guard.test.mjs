// The storage guard, run for real: the core build in Chromium, WebKit and Firefox. Page scripts
// write cookies, localStorage and sessionStorage every way tags do; what lands in the browser is
// read back from the browser itself.
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { chromium, webkit, firefox } from 'playwright';

const core = readFileSync(new URL('../dist/js/consent.core.js', import.meta.url), 'utf8');
const registry = [
  { name: '_ga', category: 'analytics' },
  { name: '_ga_*', category: 'analytics' },
  { name: '_hj*', category: 'analytics' },
  { name: '_fbp', category: 'marketing' },
  { name: 'tt_*', category: 'marketing' },
  { name: 'cart', category: 'necessary' },
];

const writes = `
  document.cookie = '_ga=GA1.1.1; path=/; max-age=9999';
  document.cookie = '_ga_ABC123=deleted; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/; expires=Sat, 16 Dec 2028 19:47:00 GMT;'; // GA4's first write: the last expires wins
  document.cookie = '_ga_ABC123=GS1.1; path=/';
  document.cookie = '_fbp=fb.1; path=/';
  document.cookie = 'cart=1; path=/';
  document.cookie = 'theme=dark; path=/';
  localStorage.setItem('_hjSession', '1');
  localStorage.tt_sessionId = '2';
  localStorage['cart'] = '3';
  localStorage.theme = 'dark';
  sessionStorage.setItem('_hjTLD', '4');
  const frame = document.createElement('iframe');
  document.body.appendChild(frame);
  frame.contentDocument.cookie = '_fbp=via-frame; path=/';
  frame.contentWindow.localStorage.setItem('tt_frame', '5');
`;

function page(options, script = writes) {
  const json = JSON.stringify({ cookies: registry, ...options }).replace(/</g, '\\u003c');
  return `<!doctype html><html><head><script>window.ConsentOptions = ${json};</script><script>${core}</script></head>
<body><script>${script}</script></body></html>`;
}

const fixtures = {
  optIn: page({ defaultMode: 'opt-in', storageGuard: true }),
  optOut: page({ defaultMode: 'opt-out', storageGuard: true }),
  off: page({ defaultMode: 'opt-in' }),
  strict: page({ defaultMode: 'opt-in', storageGuard: { unknown: 'block' } }),
  cookiesOnly: page({ defaultMode: 'opt-in', storageGuard: { localStorage: false, sessionStorage: false } }),
  deletes: page({ defaultMode: 'opt-in', storageGuard: true }, `document.cookie = '_ga=; path=/; max-age=0'; localStorage.removeItem('_hjSession');`),
  later: page({ defaultMode: 'opt-in', storageGuard: true }, ''),
};

let server;
let base;
before(async () => {
  server = createServer((req, res) => {
    const name = new URL(req.url, 'http://x').pathname.slice(1);
    res.writeHead(fixtures[name] ? 200 : 404, { 'content-type': 'text/html' });
    res.end(fixtures[name] || '');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

async function open(browser, name) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`${base}/${name}`, { waitUntil: 'load' });
  await page.waitForTimeout(300);
  const stored = async () => ({
    cookies: (await context.cookies()).map((c) => c.name).filter((n) => !n.startsWith('consent')).sort(),
    local: await page.evaluate(() => Object.keys(localStorage).filter((k) => !k.startsWith('consent')).sort()),
    session: await page.evaluate(() => Object.keys(sessionStorage).sort()),
  });
  return { context, page, errors, stored };
}

for (const [engineName, engine] of Object.entries({ chromium, webkit, firefox })) {
  describe(engineName, () => {
    let browser;
    before(async () => { browser = await engine.launch(); });
    after(async () => { await browser?.close(); });

    test('before consent, listed names in denied categories are dropped, however they are written', async () => {
      const { context, page, errors, stored } = await open(browser, 'optIn');
      assert.deepEqual(errors, []);
      assert.deepEqual(await stored(), { cookies: ['cart', 'theme'], local: ['cart', 'theme'], session: [] });
      const blocked = (await page.evaluate(() => window.Anubis.getBlockedStorage())).map((b) => `${b.type}:${b.name}`).sort();
      assert.deepEqual(blocked, [
        'cookies:_fbp', 'cookies:_ga', 'cookies:_ga_ABC123',
        'localStorage:_hjSession', 'localStorage:tt_frame', 'localStorage:tt_sessionId',
        'sessionStorage:_hjTLD',
      ]);
      await context.close();
    });

    test('once a category is granted its names are written again, and the page reads storage normally', async () => {
      const { context, page, stored } = await open(browser, 'later');
      await page.evaluate(() => window.Anubis.saveChoices({ analytics: true }));
      await page.evaluate(() => {
        document.cookie = '_ga=GA1.1.2; path=/';
        localStorage.setItem('_hjSession', 'ok');
        document.cookie = '_fbp=fb.2; path=/';
      });
      const now = await stored();
      assert.deepEqual(now.cookies, ['_ga']);
      assert.deepEqual(now.local, ['_hjSession']);
      assert.equal(await page.evaluate(() => localStorage.getItem('_hjSession')), 'ok');
      await context.close();
    });

    test('opt-out visitors (granted by default) keep everything; the default leaves storage alone', async () => {
      for (const name of ['optOut', 'off']) {
        const { context, stored } = await open(browser, name);
        const now = await stored();
        assert.deepEqual(now.cookies, ['_fbp', '_ga', '_ga_ABC123', 'cart', 'theme'], name);
        assert.ok(now.local.includes('tt_sessionId') && now.local.includes('_hjSession'), name);
        await context.close();
      }
    });

    test('unknown names can be blocked too, but never Anubis’s own storage', async () => {
      const { context, page, stored } = await open(browser, 'strict');
      assert.deepEqual((await stored()).cookies, ['cart']);
      await page.evaluate(() => window.Anubis.rejectAll());
      assert.ok((await context.cookies()).some((c) => c.name.startsWith('consent')), 'the choice is still saved');
      await context.close();
    });

    test('each storage type can be left out, and deletions always go through', async () => {
      const cookiesOnly = await open(browser, 'cookiesOnly');
      const now = await cookiesOnly.stored();
      assert.deepEqual(now.cookies, ['cart', 'theme']);
      assert.ok(now.local.includes('tt_sessionId'));
      await cookiesOnly.context.close();

      const context = await browser.newContext();
      await context.addCookies([{ name: '_ga', value: 'old', url: base }]);
      const page = await context.newPage();
      await page.goto(`${base}/deletes`, { waitUntil: 'load' });
      assert.equal((await context.cookies()).some((c) => c.name === '_ga'), false, 'a denied cookie can still be deleted');
      await context.close();
    });
  });
}

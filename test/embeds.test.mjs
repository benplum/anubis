// The embed gate, run for real: the core build in Chromium, WebKit and Firefox, against pages
// with YouTube embeds inserted every way a CMS does it. YouTube is faked by a network route that
// answers after a realistic delay and sets a cookie, so "blocked" means no cookie and no YouTube
// document loaded in any frame, not just a changed attribute. (WebKit and Firefox drop third-party
// cookies by default, so loaded embeds are checked by their frame.)
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { chromium, webkit, firefox } from 'playwright';

const core = readFileSync(new URL('../dist/js/consent.core.js', import.meta.url), 'utf8');
const VIDEO = 'https://www.youtube.com/embed/abc123';

function page(options, body) {
  return `<!doctype html><html><head><meta charset="utf-8">
<script>window.ConsentOptions = ${JSON.stringify(options).replace(/</g, '\\u003c')};</script>
<script>${core}</script></head><body>${body}<p>${'Some page text. '.repeat(400)}</p></body></html>`;
}

const fixtures = {
  parsed: page({ defaultMode: 'opt-in' }, `<iframe width="560" height="315" src="${VIDEO}" title="Video"></iframe>`),
  lazy: page({ defaultMode: 'opt-in' }, `<iframe loading="lazy" src="${VIDEO}" title="Video"></iframe>`),
  optOut: page({ defaultMode: 'opt-out' }, `<iframe src="${VIDEO}" title="Video"></iframe>`),
  scripted: page({ defaultMode: 'opt-in' }, `<div id="slot"></div><script>
    const f = document.createElement('iframe'); f.src = '${VIDEO}'; document.getElementById('slot').appendChild(f);
  </script>`),
  setLater: page({ defaultMode: 'opt-in' }, `<iframe id="v" title="Video"></iframe><script>
    setTimeout(() => { document.getElementById('v').src = '${VIDEO}'; }, 50);
    setTimeout(() => { const g = document.createElement('iframe'); document.body.appendChild(g); g.setAttribute('src', '${VIDEO}?second'); }, 80);
  </script>`),
  innerHtml: page({ defaultMode: 'opt-in' }, `<div id="slot"></div><script>
    document.getElementById('slot').innerHTML = '<figure><iframe src="${VIDEO}"></iframe></figure>';
  </script>`),
  exempt: page({ defaultMode: 'opt-in' }, `<iframe data-consent-embed="allow" src="${VIDEO}"></iframe>`),
  off: page({ defaultMode: 'opt-in', embeds: false }, `<iframe src="${VIDEO}"></iframe>`),
  vendorOff: page({ defaultMode: 'opt-in', embeds: { vendors: { youtube: false } } }, `<iframe src="${VIDEO}"></iframe>`),
  recategorized: page({ defaultMode: 'opt-in', embeds: { vendors: { youtube: 'analytics' } } }, `<iframe src="${VIDEO}"></iframe>`),
  markup: page({ defaultMode: 'opt-in' }, `<iframe data-consent-category="analytics" data-src="https://widget.example.org/embed"></iframe>`),
  other: page({ defaultMode: 'opt-in' }, `<iframe src="https://js.stripe.com/v3/elements"></iframe>`),
  hostile: page({
    defaultMode: 'opt-in',
    embedStyles: 'button { color: red } </style><script>parent.hacked = 1</script>',
    i18n: { locales: { en: { embedTitle: '<img src=x onerror="parent.hacked=2">{vendor}' } } },
  }, `<iframe src="${VIDEO}"></iframe>`),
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

// A context where YouTube (and the other fake vendors) answer after 150 ms and set a cookie.
async function open(browser, name) {
  const context = await browser.newContext();
  await context.route(/^https:\/\/(www\.youtube\.com|widget\.example\.org|js\.stripe\.com)\//, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 150));
    await route.fulfill({
      status: 200,
      contentType: 'text/html',
      headers: { 'set-cookie': 'VISITOR_INFO1_LIVE=tracked; Path=/; SameSite=None; Secure' },
      body: '<p>embedded</p>',
    }).catch(() => {});
  });
  const page = await context.newPage();
  await page.goto(`${base}/${name}`, { waitUntil: 'load' });
  await page.waitForTimeout(600);
  // Vendor documents that actually loaded in a frame (a request the gate cancelled never commits).
  const answered = { get length() { return page.frames().filter((f) => /^https:\/\/(www\.youtube\.com|widget\.example\.org|js\.stripe\.com)\//.test(f.url())).length; } };
  const vendorCookies = async () => (await context.cookies()).filter((c) => c.name === 'VISITOR_INFO1_LIVE').length;
  const iframes = () => page.$$eval('iframe', (list) => list.map((f) => ({
    src: f.getAttribute('src'),
    dataSrc: f.getAttribute('data-src'),
    blocked: f.getAttribute('data-consent-blocked'),
    loaded: f.hasAttribute('data-consent-loaded'),
    placeholder: (f.getAttribute('srcdoc') || '').includes('Load Content'),
  })));
  return { context, page, answered, vendorCookies, iframes };
}

const engines = { chromium, webkit, firefox };
for (const [engineName, engine] of Object.entries(engines)) {
  describe(engineName, () => {
    let browser;
    before(async () => { browser = await engine.launch(); });
    after(async () => { await browser?.close(); });

    test('a parser-inserted YouTube embed waits behind a placeholder, keeping its element', async () => {
      for (const name of ['parsed', 'lazy']) {
        const { context, answered, vendorCookies, iframes } = await open(browser, name);
        assert.equal(await vendorCookies(), 0, `${name}: no YouTube cookie`);
        assert.equal(answered.length, 0, `${name}: no YouTube document loaded`);
        const [frame] = await iframes();
        assert.equal(frame.src, null);
        assert.equal(frame.dataSrc, VIDEO);
        assert.equal(frame.blocked, 'youtube');
        assert.ok(frame.placeholder, `${name}: placeholder shown`);
        await context.close();
      }
    });

    test('embeds inserted by script, set later, or written with innerHTML are held too', async () => {
      for (const name of ['scripted', 'setLater', 'innerHtml']) {
        const { context, answered, vendorCookies, iframes } = await open(browser, name);
        assert.equal(await vendorCookies(), 0, `${name}: no YouTube cookie`);
        assert.equal(answered.length, 0, `${name}: no YouTube document loaded`);
        const blocked = (await iframes()).filter((f) => f.dataSrc);
        assert.ok(blocked.length >= 1 && blocked.every((f) => f.blocked === 'youtube' && f.placeholder), `${name}: held with a placeholder`);
        await context.close();
      }
    });

    test('Load Content loads that embed only; nothing is remembered', async () => {
      const { context, page, answered, vendorCookies, iframes } = await open(browser, 'parsed');
      // force: Playwright's stability check breaks inside srcdoc frames in Firefox; it's still a real click.
      await page.frameLocator('iframe').locator('button[data-load]').click({ force: true });
      await page.waitForTimeout(800);
      const [frame] = await iframes();
      assert.equal(frame.src, VIDEO);
      assert.ok(frame.loaded);
      assert.equal(answered.length, 1, 'the visitor chose to load it');
      assert.deepEqual(await page.evaluate(() => window.Anubis.getEmbedAllowances()), []);
      assert.deepEqual(await page.evaluate(() => window.Anubis.getState().ad_storage), 'denied', 'no category was granted');

      await page.reload({ waitUntil: 'load' });
      await page.waitForTimeout(600);
      assert.equal((await iframes())[0].blocked, 'youtube', 'asks again on the next page');
      await context.close();
    });

    test('Always allow remembers the vendor (not the category); Reject All forgets it', async () => {
      const { context, page, iframes } = await open(browser, 'parsed');
      const placeholder = page.frameLocator('iframe');
      await placeholder.locator('input[data-remember]').check({ force: true });
      await placeholder.locator('button[data-load]').click({ force: true });
      await page.waitForTimeout(800);
      assert.equal((await iframes())[0].src, VIDEO);
      assert.deepEqual(await page.evaluate(() => window.Anubis.getEmbedAllowances()), ['youtube']);
      assert.equal(await page.evaluate(() => window.Anubis.getState().ad_storage), 'denied', 'marketing stays off');

      await page.reload({ waitUntil: 'load' });
      await page.waitForTimeout(600);
      assert.equal((await iframes())[0].src, VIDEO, 'loads directly on the next page');

      await page.evaluate(() => window.Anubis.rejectAll());
      await page.waitForTimeout(300);
      assert.deepEqual(await page.evaluate(() => window.Anubis.getEmbedAllowances()), []);
      assert.equal((await iframes())[0].blocked, 'youtube', 'the embed is stopped again');
      await context.close();
    });

    test('accepting the category loads every embed in it, without a reload', async () => {
      const { context, page, iframes, answered } = await open(browser, 'parsed');
      await page.evaluate(() => window.Anubis.saveChoices({ marketing: true }));
      await page.waitForTimeout(800);
      assert.equal((await iframes())[0].src, VIDEO);
      assert.equal(answered.length, 1);
      await context.close();
    });

    test('opt-out visitors get embeds straight away', async () => {
      const { context, iframes, answered } = await open(browser, 'optOut');
      const [frame] = await iframes();
      assert.equal(frame.src, VIDEO);
      assert.equal(frame.blocked, null);
      assert.equal(answered.length, 1);
      await context.close();
    });

    test('sites can exempt an embed, a vendor or the whole feature, or change a vendor’s category', async () => {
      for (const name of ['exempt', 'off', 'vendorOff']) {
        const { context, iframes, answered } = await open(browser, name);
        assert.equal((await iframes())[0].src, VIDEO, `${name}: loads`);
        assert.equal(answered.length, 1, `${name}: loads`);
        await context.close();
      }
      const { context, page, iframes } = await open(browser, 'recategorized');
      assert.equal((await iframes())[0].blocked, 'youtube');
      await page.evaluate(() => window.Anubis.saveChoices({ analytics: true }));
      await page.waitForTimeout(500);
      assert.equal((await iframes())[0].src, VIDEO, 'analytics now loads YouTube');
      await context.close();
    });

    test('placeholder text is plain text and custom styles stay styles', async () => {
      const { context, page } = await open(browser, 'hostile');
      const doc = await page.$eval('iframe', (f) => f.getAttribute('srcdoc'));
      assert.ok(doc.includes('&lt;img src=x'), 'markup in text is escaped');
      assert.ok(!doc.includes('</style><script>'), 'embedStyles cannot close its style element');
      assert.equal(await page.evaluate(() => window.hacked), undefined);
      await context.close();
    });

    test('any iframe can be gated by markup; unknown iframes are left alone', async () => {
      const marked = await open(browser, 'markup');
      assert.equal(marked.answered.length, 0);
      assert.equal((await marked.iframes())[0].blocked, 'embed');
      await marked.page.evaluate(() => window.Anubis.saveChoices({ analytics: true }));
      await marked.page.waitForTimeout(500);
      assert.equal((await marked.iframes())[0].src, 'https://widget.example.org/embed');
      await marked.context.close();

      const other = await open(browser, 'other');
      assert.equal((await other.iframes())[0].src, 'https://js.stripe.com/v3/elements', 'payment fields are not embeds');
      await other.context.close();
    });
  });
}

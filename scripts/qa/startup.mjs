// Codex (OpenAI): production first-load/sport isolation, lazy admin loading and offline relaunch.
// Run against a built localhost copy with PS_QA_BUILD_ROOT pointing to its --manifest output.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { launch, base } from './browser.mjs';
const root = process.env.PS_QA_BUILD_ROOT;
if (!root) throw Error('Set PS_QA_BUILD_ROOT to a production build made with --manifest.');
const manifest = JSON.parse(fs.readFileSync(path.join(root, '.vite/manifest.json'), 'utf8'));
const browser = await launch();
try {
  for (const sport of ['nba', 'nfl', 'soccer']) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, ignoreHTTPSErrors: !!process.env.PS_QA_PROXY });
    await context.route(url => url.origin !== new URL(base).origin, route => route.abort('blockedbyclient'));
    await context.routeWebSocket(/.*/, ws => ws.close());
    const page = await context.newPage(), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const u = new URL(base);
    u.search = new URLSearchParams({ sport, ns: 'inspect', relay: 'ws://localhost:7777' });
    await page.goto(u.href, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'NEXT', exact: true }).waitFor();
    const selected = manifest['src/data/' + sport + '.json'].file;
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) await new Promise(resolve =>
        navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), { once: true }));
    });
    assert.equal(await page.evaluate(async file => !!(await caches.match(new URL(file,location.href))), selected), true, 'selected draft precached');
    const loaded = await page.evaluate(() => performance.getEntriesByType('resource').map(e => new URL(e.name).pathname));
    assert.ok(loaded.some(p => p.endsWith('/' + selected)), 'selected sport fetched');
    for (const other of ['nba','nfl','soccer'].filter(s => s !== sport)) {
      const file = manifest['src/data/' + other + '.json'].file;
      assert.ok(!loaded.some(p => p.endsWith('/' + file)), 'unused sport not fetched by page');
      // Install every draft. Only the active sport parses its own data.
      assert.equal(await page.evaluate(async file => !!(await caches.match(new URL(file, location.href).href)), file), true, other + ' draft data precached');
    }
    const admin = manifest['src/ui/Admin.tsx'].file;
    assert.ok(!loaded.some(p => p.endsWith('/' + admin)), 'owner UI not executed at startup');
    // The first offline draft game must not silently fall back to missing player attributes.
    const attrs = manifest['src/data/' + sport + '-attrs.json']?.file;
    if (attrs) assert.equal(await page.evaluate(async file => !!(await caches.match(new URL(file, location.href).href)), attrs), true, 'real draft attributes precached');
    const forms = manifest['src/data/astra/draft-' + sport + '.json?raw']?.file;
    if (forms) assert.equal(await page.evaluate(async file => !!(await caches.match(new URL(file, location.href).href)), forms), true, 'real draft form precached');
    await context.setOffline(true);
    if (attrs) {
      const valid = await page.evaluate(async file => {
        const data = (await import(new URL(file, location.href).href)).default;
        return Array.isArray(data.fields) && data.fields.length > 0 && Object.keys(data.lines ?? {}).length > 100;
      }, attrs);
      assert.equal(valid, true, 'first offline attribute request returns real player data');
    }
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'NEXT', exact: true }).waitFor();
    assert.equal(await page.evaluate(() => localStorage.getItem('perfect-season:sport')), sport);
    // A first switch must work offline, including an unvisited soccer roster.
    for (const other of ['nba', 'nfl', 'soccer'].filter(s => s !== sport)) {
      const plain = new URL(base);
      plain.search = new URLSearchParams({ ns: 'inspect', relay: 'ws://localhost:7777' });
      await page.evaluate(s => localStorage.setItem('perfect-season:sport', s), other);
      await page.goto(plain.href, { waitUntil: 'domcontentloaded' });
      await page.getByRole('button', { name: 'NEXT', exact: true }).waitFor();
      assert.equal(await page.evaluate(() => localStorage.getItem('perfect-season:sport')), other);
    }
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ sport, selectedOnly: true, initialAdminDeferred: true, offlineAttrs: !!attrs, offlineRelaunch: true, errors }));
    await context.close();
  }
} finally { await browser.close(); }

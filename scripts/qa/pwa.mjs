// Codex (OpenAI). Exercise production workers at a Pages-style subpath with
// disposable fixture data. No live host, account, API call or relay required.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { launch, require } from './browser.mjs';
import { openUt, waitForHome } from './fixtures.mjs';

const root = path.resolve(process.env.PS_QA_BUILD_ROOT || 'dist');
const before = process.env.PS_QA_PREVIOUS_ROOT && path.resolve(process.env.PS_QA_PREVIOUS_ROOT);
const sportKeys = { nba: 'perfect-season:profile:v1', nfl: 'perfect-season:profile:nfl:v1', soccer: 'perfect-season:profile:soccer:v1' };
const read = (folder, name) => fs.readFileSync(path.join(folder, name));
const version = folder => JSON.parse(read(folder, 'version.json')).version;
const appVersion = version(root);
const page = '/perfect-season/';
const meta = name => JSON.parse(read(root, 'sw.js').toString().match(new RegExp('const ' + name + ' = (.*);'))[1]);
const groups = meta('GROUPS'), required = meta('PRECACHE');
const types = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.png': 'image/png', '.webp': 'image/webp', '.mp3': 'audio/mpeg', '.wasm': 'application/wasm' };
const traffic = [], blocked = [], errors = [];
let source = before || root, failure = '', next = '';
const currentVersion = () => next || version(source);
const debug = (...args) => { if (process.env.PS_QA_TRACE === '1') console.log(...args); };
const server = createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const name = url.pathname.slice(page.length) || 'index.html';
  if (req.method !== 'GET' || !url.pathname.startsWith(page) || !/^(assets\/)?[\w.-]+$/.test(name) ||
      !types[path.extname(name)] || !fs.existsSync(path.join(source, name)) || name === failure) {
    debug('Missing', name);
    res.writeHead(404).end();
    return;
  }
  let body = read(source, name);
  if (next && ['sw.js', 'index.html', 'version.json'].includes(name)) {
    body = Buffer.from(body.toString().replaceAll(appVersion, next));
  }
  traffic.push({ name, size: body.length });
  if (name === 'sw.js' || name === 'index.html') debug('Fetch', name, currentVersion());
  res.writeHead(200, {
    'Content-Type': types[path.extname(name)],
    'Cache-Control': 'public,max-age=600',
    // The old release includes font CDN links. Block all outside traffic,
    // including in its worker, before any real network request can happen.
    'Content-Security-Policy': "default-src 'self' 'unsafe-inline' 'unsafe-eval' blob: data:; connect-src 'self'",
  }).end(body);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = 'http://localhost:' + server.address().port + page;
const urlFor = sport => base + '?sport=' + sport + '&ns=inspect&relay=ws://localhost:7777';
const fixture = Object.fromEntries(Object.entries(sportKeys).map(([sport, key]) => {
  const dir = path.dirname(fileURLToPath(import.meta.url));
  const data = JSON.parse(read(dir, 'fixtures/ut/' + sport + '-audit.json'));
  return [key, data.storage[key]];
}));
const webkit = process.env.PS_QA_WEBKIT === '1';
const browser = webkit ? await require('playwright').webkit.launch() : await launch();
async function phone(seed = true) {
  const c = await browser.newContext({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'allow', reducedMotion: 'reduce',
  });
  // Chromium disables its HTTP cache when routes are installed. Isolate
  // networking in the server policy and the init script instead.
  c.on('request', req => {
    if (!req.url().startsWith(base) || req.method() !== 'GET') blocked.push(req.method());
  });
  await c.routeWebSocket(/.*/, ws => ws.close());
  await c.addInitScript(({ seed, fixture }) => {
    if (location.hostname !== 'localhost') return;
    Object.defineProperty(navigator, 'standalone', { value: true });
    if (seed) Object.defineProperty(window, 'WebSocket', { value: undefined });
    const get = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const url = new URL(input.url ?? input, location.href);
      if (url.origin !== location.origin || (init?.method ?? input.method ?? 'GET') !== 'GET') {
        return Promise.reject(new Error('Offline QA'));
      }
      return get(input, init);
    };
    if (!seed || localStorage.getItem('perfect-season:profile:v1')) return;
    fixture['perfect-season:profile:v1'].rewardDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
    localStorage.setItem('perfect-season:fav:asked', '1');
    for (const [key, p] of Object.entries(fixture)) localStorage.setItem(key, JSON.stringify(p));
  }, { seed, fixture });
  c.on('serviceworker', worker => debug('Worker launched', worker.url()));
  return observe(await c.newPage(), seed);
}
function observe(p, seed = true) {
  p.setDefaultTimeout(90000);
  p.setDefaultNavigationTimeout(90000);
  p.on('requestfailed', req => debug('Failure', req.url().slice(0,120), req.failure()?.errorText));
  p.on('response', res => { if (res.request().isNavigationRequest() || process.env.PS_QA_TRACE === '1' && res.fromServiceWorker()) debug('Response',res.status(),res.fromServiceWorker(),res.url().slice(page.length+22,120)); });
  p.on('console', msg => debug('Page message',msg.text().slice(0,120)));
  p.on('pageerror', err => {
    // Only the deliberate, first-load soccer import error is expected.
    // Each engine uses different wording for this single failure.
    if (!seed && failure && /^assets\/soccer-[\w-]+\.js$/.test(failure) &&
        /Failed to fetch dynamically imported module|^Importing a module script failed\.$/.test(err.message)) return;
    errors.push(err.message.slice(0, 150));
  });
  return p;
}
const snapshot = p => p.evaluate(keys => Object.values(keys).map(key => {
  const { name, coins, xp, ut: { owned, duplicateStorage, squad, packs, record } } = JSON.parse(localStorage.getItem(key));
  return { name, coins, xp, owned, duplicateStorage, squad, packs, record };
}), sportKeys);

async function play(p, sport, ut = true, expected) {
  debug('Visit', sport, ut);
  await p.goto(urlFor(sport), { waitUntil: 'domcontentloaded' });
  if (expected) await p.waitForFunction(id =>
    document.querySelector('meta[name=ps-build]')?.content === id, expected, { timeout: 60000 });
  await waitForHome(p);
  assert.equal(await p.evaluate(() => localStorage.getItem('perfect-season:sport')), sport);
  debug('Home', sport);
  if (ut) {
    await openUt(p);
    await p.locator('.ut-hub').waitFor({ state: 'visible' });
  }
  debug('Visited', sport, ut);
}
// Await the boolean here. A pending async browser predicate can otherwise
// count as truthy before a replacement service worker is actually active.
async function check(p, fn, arg) {
  const end = Date.now() + 90000;
  do {
    // An update can replace the open menu between reading the version
    // and the worker reply. Retry just that poll in the new document.
    try {
      if (await p.evaluate(fn, arg)) return;
    } catch (error) {
      if (!/Execution context was destroyed/.test(error.message) || p.isClosed()) throw error;
    }
    await delay(125);
  } while (Date.now() < end);
  throw new Error('Timed out waiting for the active offline cache');
}

async function ready(p, target) {
  debug('Ready wait', target);
  await check(p, async ({version,modern}) => {
    const r = await navigator.serviceWorker.getRegistration();
    const names = await caches.keys();
    const sw = navigator.serviceWorker.controller;
    if (!r?.active || !sw || r.installing || r.waiting || !names.some(name => name.endsWith(version))) return false;
    if (!modern) return r.active.state === 'activated';
    // WebKit can keep reporting 'activating' after navigating during a
    // controllerchange. Require a live reply from the controlling worker.
    return await new Promise(resolve => {
      const c = new MessageChannel();
      c.port1.onmessage = e => {
        if (e.data === version) console.debug('Controller verified', e.data, sw.state, r.active?.state);
        c.port1.close();
        resolve(e.data === version);
      };
      sw.postMessage({ type: 'ps-version' }, [c.port2]);
      setTimeout(() => { c.port1.close(); resolve(false); }, 1250);
    });
  }, { version: target, modern: target === currentVersion() && source === root }).catch(async error => {
    console.log('Worker status', await p.evaluate(async () => {
      const r = await navigator.serviceWorker.getRegistration();
      return [await Promise.all((await caches.keys()).map(async name => [name, (await (await caches.open(name)).keys()).length])),
        r?.installing?.state, r?.waiting?.state, r?.active?.state, navigator.serviceWorker.controller?.state];
    }),traffic.length);
    throw error;
  });
  debug('Ready', target);
}
async function cached(p, paths) {
  debug('Cache wait', paths.length);
  await check(p, async ({paths, version}) => {
    const cache = (await caches.keys()).find(k => k === 'ps-app-/perfect-season/:' + version);
    if (!cache) return false;
    const files = new Set((await (await caches.open(cache)).keys()).map(r => r.url));
    for (const path of paths) if (!files.has(new URL(path, location.href).href)) return false;
    return true;
  }, { paths, version: currentVersion() }).catch(async error => {
    console.log('Missing files',await p.evaluate(async paths => (await Promise.all(paths.map(async f => (await caches.match(new URL(f,location.href))) ? null : f))).filter(Boolean).slice(0,12), paths));
    throw error;
  });
}
try {
  if (before) {
    let p = await phone();
    // Start with the user's actual situation, an already installed copy.
    // Earlier builds could miss a card file opened before the first worker
    // claimed its initial tab. That file cannot be migrated until cached.
    await play(p, 'nba', false);
    await ready(p, version(before));
    for (const sport of Object.keys(sportKeys)) {
      await play(p, sport);
      // The previous release starts its own register() and cache.add()
      // requests at window.load. Complete that old launch before replacing
      // the files on disk or asking the browser to install the next build.
      await p.waitForLoadState('networkidle');
      await ready(p, version(before));
      await check(p, async sport => {
        const stored = await Promise.all((await caches.keys()).map(async name => (await caches.open(name)).keys()));
        return stored.flat().some(req => req.url.includes('/assets/cards-' + sport + '-'));
      }, sport);
      console.log('Previous release', sport, 'open and cached');
    }
    const saved = await snapshot(p);
    // Revisit a warm tab, then launch from the same Home Screen URL with
    // the replacement available. Let the installed worker and the app
    // negotiate the upgrade. Do not drive register() or update() from QA.
    await p.goto('about:blank');
    traffic.length = 0;
    source = root;
    // The old page may paint briefly, then perform its own menu reload.
    // Wait for the replacement's marker before inspecting live DOM/storage.
    await play(p, 'nba', false, appVersion);
    await ready(p, appVersion);
    await cached(p, [...required, ...Object.values(groups).flat()]);
    debug('Switching offline');
    await p.context().setOffline(true);
    // WebKit can serve pre-Astra HTML entirely from the document cache,
    // including a user returning to an old invite URL while disconnected.
    // That code has no offline update check. Its imports must still work.
    await play(p, 'nba');
    const warm = await p.evaluate(() => document.querySelector('meta[name=ps-build]')?.content);
    assert.ok(warm === appVersion || (webkit && !warm && !read(before,'index.html').includes('name="ps-build"')));
    assert.deepEqual(await snapshot(p), saved, 'Warm relaunch preserved all clubs');
    console.log('Warm offline relaunch', warm ?? 'legacy page and matching imports');
    const context = p.context();
    await p.close();
    p = observe(await context.newPage());
    for (const sport of Object.keys(sportKeys)) {
      await play(p, sport, true, appVersion);
      assert.equal(await p.evaluate(() => document.querySelector('meta[name=ps-build]')?.content), appVersion);
      assert.deepEqual(await snapshot(p), saved, 'Updated club snapshot for ' + sport);
      console.log('Upgraded and opened UT offline', sport);
    }
    console.log('Archive update', { requests: traffic.length, bytes: traffic.reduce((n,r) => n+r.size,0) });
    await p.context().close();
  }
  source = root;
  const p = await phone();
  traffic.length = 0;
  await play(p, 'nba', false);
  await ready(p, appVersion);
  await cached(p, required);
  const installs = traffic.slice();
  debug('Install data', installs.filter(r => /\/(cards|season-references|nfl-combine|numbered|eligibility)-/.test(r.name)));
  assert.ok(!installs.some(r => /\/(cards|season-references|nfl-combine|numbered|eligibility-nfl|eligibility-soccer)-/.test(r.name)));
  console.log('First install', { requests: installs.length, bytes: installs.reduce((n,r) => n+r.size,0) });
  await p.context().setOffline(true);
  for (const sport of Object.keys(sportKeys)) await play(p, sport, false);
  await p.context().setOffline(false);
  for (const sport of Object.keys(sportKeys)) {
    await play(p, sport);
    await cached(p, groups[sport]);
    debug('Switching offline');
    await p.context().setOffline(true);
    await play(p, sport);
    console.log('Fresh UT opened offline', sport);
    await p.context().setOffline(false);
  }
  // Synthetic second release. Only metadata changes. Leave the page on
  // the UT menu first and prove the game never auto-reloads there.
  const saved = await snapshot(p);
  const sibling = 'ps-app-/another-game/:' + appVersion;
  await p.evaluate(async sibling => {
    const cache = await caches.open(sibling);
    await cache.put('../another-game/', new Response('sibling'));
  }, sibling);
  traffic.length = 0;
  // Simulate the build clock moving forward. Offline upgrades only compare
  // real release timestamps, never commit hashes.
  const later = n => {
    const v = new Date(Date.UTC(+appVersion.slice(0,4),+appVersion.slice(4,6)-1,
      +appVersion.slice(6,8),+appVersion.slice(9,11),+appVersion.slice(11,13)+n));
    return v.toISOString().slice(0,16).replace(/[-:]/g,'').replace('T','.')+appVersion.slice(13);
  };
  next = later(1);
  await p.evaluate(async () => (await navigator.serviceWorker.ready).update());
  await ready(p, next);
  await cached(p, [...required, ...Object.values(groups).flat()]);
  assert.equal(await p.evaluate(() => document.querySelector('meta[name=ps-build]').content), appVersion);
  assert.ok(await p.evaluate(async sibling => (await caches.keys()).includes(sibling), sibling));
  assert.deepEqual(traffic.filter(r => r.name.startsWith('assets/')), [], 'Reused hashed files');
  console.log('Metadata-only update', { requests: traffic.length, bytes: traffic.reduce((n,r) => n+r.size,0) });
  await p.context().setOffline(true);
  // NBA started life as a network response. Exercise the browser's
  // original document cache as well as an already controlled route.
  await play(p, 'nba', true, next);
  await play(p, 'soccer', true, next);
  assert.equal(await p.evaluate(() => document.querySelector('meta[name=ps-build]').content), next);
  assert.deepEqual(await snapshot(p), saved, 'Metadata-only update preserved test clubs');
  await p.context().setOffline(false);

  // Foreground update from an already installed menu. The worker can
  // change while the first page opens. Allow one menu reload, never a loop.
  next = later(2);
  let navigations = 0;
  const count = () => { navigations++; };
  p.on('domcontentloaded', count);
  await p.goto(urlFor('nba'), { waitUntil: 'commit' });
  await p.waitForFunction(id => document.querySelector('meta[name=ps-build]')?.content === id, next);
  await waitForHome(p);
  await ready(p, next);
  assert.ok(navigations >= 1 && navigations <= 2, 'At most one menu reload for a new release');
  p.off('domcontentloaded', count);
  assert.deepEqual(await snapshot(p), saved, 'Menu update preserved test clubs');
  console.log('Foreground menu update', { navigations });

  // A server with an incomplete release must leave the previous worker
  // active and its complete game available for an offline relaunch.
  const previous = next;
  next = later(3);
  failure = 'manifest.webmanifest';
  const partial = await p.evaluate(async () => {
    const r = await navigator.serviceWorker.ready;
    const state = new Promise(resolve => {
      r.addEventListener('updatefound', () => {
        const w = r.installing;
        w.addEventListener('statechange', () => {
          if (['redundant', 'activated'].includes(w.state)) resolve(w.state);
        });
      }, { once: true });
      setTimeout(() => resolve('timeout'), 30000);
    });
    await r.update().catch(() => undefined);
    return state;
  });
  assert.equal(partial, 'redundant');
  await p.context().setOffline(true);
  await play(p, 'nba', true, previous);
  assert.equal(await p.evaluate(() => document.querySelector('meta[name=ps-build]').content), previous);
  assert.deepEqual(await snapshot(p), saved, 'Incomplete update preserved test clubs');
  assert.ok(await p.evaluate(async rejected => !(await caches.keys()).some(k => k.endsWith(rejected)), next));
  console.log('Incomplete deployment rejected, installed game and test clubs intact');
  await p.context().close();
  next = '';
  const q = await phone(false);
  const audio = [];
  q.on('request', request => {
    if (request.resourceType() === 'fetch' && request.url().endsWith('.mp3')) audio.push(request.url());
  });
  // npm run build may omit Rollup's private manifest. The draft is
  // the large soccer data file in the install list in either build.
  failure = required.find(file => /\/soccer-[\w-]+\.js$/.test(file) &&
    fs.statSync(path.join(root, file)).size > 500000)?.slice(2);
  assert.ok(failure, 'Install includes the soccer draft');
  await q.goto(urlFor('soccer'), { waitUntil: 'domcontentloaded' });
  await q.locator('#boot-retry button').waitFor({ timeout: 20000 });
  failure = '';
  await q.locator('#boot-retry button').tap();
  await waitForHome(q, 'fresh');
  assert.equal(await q.locator('#boot-retry').isVisible(), false);
  assert.deepEqual(audio, [], 'Retry must not start the pre-game audio queue');
  await q.context().close();
  assert.deepEqual(errors, []);
  assert.ok(blocked.every(method => method === 'GET'));
  console.log('Boot retry recovered without looping', { blockedExternalLinks: blocked.length });
} finally {
  await browser.close();
  server.closeAllConnections();
  server.close();
}

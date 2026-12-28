/* Perfect Season · Codex (OpenAI). vite.config.ts generates the complete static
   file lists. The installed page and its imports switch together. Each sport's
   Ultimate Team archive joins the cache when that sport uses it. */
const VERSION = '__VERSION__';
const PRECACHE = __PRECACHE__;
const GROUPS = __GROUPS__;
const ONLINE = __ONLINE__;
const BASE = self.registration.scope;
const urlOf = file => new URL(file, BASE).href;
const PREFIX = 'ps-app-' + new URL(BASE).pathname + ':';
const CACHE = PREFIX + VERSION;
const ASSETS = urlOf('./assets/');
const files = new Set([...PRECACHE, ...Object.values(GROUPS).flat(), ...ONLINE].map(urlOf));
const pending = new Map();

function isBuildFile(url) {
  return url.startsWith(ASSETS) && /^[\w.-]+-[\w-]{8,}\.(js|css|wasm|woff2|webp|mp3)$/.test(url.slice(ASSETS.length));
}

// An old worker used one cache per version across the entire GitHub Pages
// origin. Only migrate caches belonging to this exact deployment directory.
async function previousCaches() {
  const names = (await caches.keys()).reverse();
  const previous = [];
  for (const name of names) {
    if (name === CACHE) continue;
    if (name.startsWith(PREFIX)) previous.push(name);
    else if (/^ps-app-\d{8}\.\d{4}-(?:[a-f0-9]{7}|local)$/.test(name)) {
      const legacy = await caches.open(name);
      // After migration the old page is gone. A tab opened by WebKit's
      // document cache can still need this scope's immutable imports.
      if (await legacy.match(BASE) || (await legacy.keys()).some(req => isBuildFile(req.url))) previous.push(name);
    }
  }
  return previous;
}

async function download(url) {
  // Vite URLs contain a content hash. This can reuse a file the page fetched
  // before the worker took control, even on the very first visit.
  const res = await fetch(url, { cache: isBuildFile(url) ? 'force-cache' : 'reload', credentials: 'same-origin' });
  const mime = res.headers.get('Content-Type') || '';
  if (res.status !== 200 || res.redirected || (url !== BASE && /text\/html/i.test(mime))) {
    throw new Error('Incomplete static download');
  }
  if (url === BASE && !(await res.clone().text()).includes('name="ps-build" content="' + VERSION + '"')) {
    throw new Error('Page and worker belong to different releases');
  }
  return res;
}

// Limit concurrent transfers and temporary buffers on phones.
async function install() {
  const current = await caches.open(CACHE);
  const previous = await previousCaches();
  const source = previous.length ? await caches.open(previous[0]) : null;
  const old = source ? (await source.keys()).map(r => r.url).filter(isBuildFile) : [];
  const saved = new Set(old);
  const required = PRECACHE.map(urlOf);
  for (const [sport, group] of Object.entries(GROUPS)) {
    // The old worker cached BOTH reference archives even on fresh installs.
    // Only a card file is proof that the player actually opened a sport.
    const used = old.some(url => url.startsWith(ASSETS + 'cards-' + sport + '-'));
    for (const url of group.map(urlOf)) if (used || saved.has(url)) required.push(url);
  }
  // Never let a partially deployed page become the installed entry point.
  const page = await download(BASE);
  const queue = required.filter(url => url !== BASE);
  async function fill() {
    while (queue.length) {
      const url = queue.shift();
      const hit = source && saved.has(url) && await source.match(url);
      await current.put(url, hit || await download(url));
    }
  }
  // Wait for every stream to finish before cleaning up a failed install.
  const jobs = await Promise.allSettled(Array.from({ length: 5 }, fill));
  if (jobs.some(job => job.status === 'rejected')) throw new Error('Incomplete install');
  await current.put(BASE, page);
  await self.skipWaiting();
}

self.addEventListener('install', event => event.waitUntil(install().catch(async error => {
  await caches.delete(CACHE);
  throw error;
})));

async function activate() {
  const previous = await previousCaches();
  for (const [i, name] of previous.entries()) {
    const old = await caches.open(name);
    const keys = await old.keys();
    // An open game may still request the previous build's lazy files. Keep
    // *only* its changed immutable assets for one release. Never serve its
    // HTML, API responses, saved data or any other app's cached resources.
    for (const req of keys) {
      if (i === 0 && isBuildFile(req.url) && !files.has(req.url)) continue;
      if (name.startsWith(PREFIX) || req.url === BASE || isBuildFile(req.url) || files.has(req.url)) await old.delete(req);
    }
    if (!(await old.keys()).length) await caches.delete(name);
  }
  await self.clients.claim();
}

self.addEventListener('activate', event => event.waitUntil(activate()));

async function page() {
  const hit = await caches.open(CACHE).then(c => c.match(BASE)).catch(() => null);
  if (hit) {
    // Keep one authoritative copy in Cache Storage. A second ten-minute
    // HTTP cache of HTML could point at imports from an older release.
    const headers = new Headers(hit.headers);
    headers.set('Cache-Control', 'no-store');
    // The body provided by Cache Storage is already decompressed.
    for (const field of ['content-length', 'content-encoding', 'transfer-encoding']) headers.delete(field);
    return new Response(hit.body, { status: hit.status, headers });
  }
  // Storage eviction. Let the server supply a current page and recover on
  // the next install. Never overwrite a good shell with different HTML.
  return fetch(BASE, { cache: 'no-cache', credentials: 'same-origin' });
}

// A cache quota/permission error must never break an online purchase or game.
async function currentFile(url) {
  const cache = await caches.open(CACHE).catch(() => null);
  const hit = cache && await cache.match(url).catch(() => null);
  if (hit) return hit;
  let job = pending.get(url);
  if (!job) {
    job = (async () => {
      const res = await download(url);
      if (cache) await cache.put(url, res.clone()).catch(() => undefined);
      return res;
    })().finally(() => pending.delete(url));
    pending.set(url, job);
  }
  return (await job).clone();
}

async function oldFile(req) {
  // Old code and new code never share a URL for changed content.
  for (const name of await previousCaches()) {
    const hit = await (await caches.open(name)).match(req);
    if (hit) return hit;
  }
  return fetch(req);
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET' || req.headers.has('Range')) return;
  const url = new URL(req.url);
  if (req.mode === 'navigate') {
    url.search = '';
    url.hash = '';
    if (url.href === BASE || url.href === urlOf('index.html')) event.respondWith(page());
    return;
  }
  // Allowlist exact known static URLs only. Queries, version.json, sw.js,
  // other origin paths and services always use the browser's normal network.
  if (files.has(req.url) && req.url !== BASE) event.respondWith(currentFile(req.url));
  else if (isBuildFile(req.url)) event.respondWith(oldFile(req));
});

self.addEventListener('message', event => {
  if (event.data?.type === 'ps-version') {
    event.ports[0]?.postMessage(VERSION);
  } else if (event.data?.type === 'ps-archive' && event.data.version === VERSION) {
    const group = GROUPS[event.data.sport];
    if (Array.isArray(group)) event.waitUntil((async () => {
      const cache = await caches.open(CACHE);
      const saved = new Set((await cache.keys()).map(req => req.url));
      await Promise.allSettled(group.map(urlOf).filter(url => !saved.has(url)).map(currentFile));
    })().catch(() => undefined));
  }
});

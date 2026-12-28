// Codex (OpenAI). An installed release serves its matching shell immediately.
// App applies an available release on a menu, after the worker finishes installing.
// Avoid embedding a timestamp in a common JS chunk and changing every
// importer hash on a release that only updates the HTML or worker.
export const APP_VERSION = import.meta.env.PROD && import.meta.env.MODE !== 'artifact'
  ? (typeof document !== 'undefined' && document.querySelector<HTMLMetaElement>('meta[name="ps-build"]')?.content) || 'dev'
  : typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';

const enabled =
  import.meta.env.PROD &&
  import.meta.env.MODE !== 'artifact' &&
  typeof navigator !== 'undefined' &&
  'serviceWorker' in navigator &&
  (location.protocol === 'https:' || location.hostname === 'localhost');

let registration: Promise<ServiceWorkerRegistration | undefined> | undefined;
function registered() {
  return registration ??= navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch(() => {
    registration = undefined;
    return undefined;
  });
}

export function registerServiceWorker(): void {
  if (enabled) void registered();
}

// UT can open before the first service worker controls this page. Only warm
// the sport that actually finished loading. The worker chooses the exact URLs.
export function keepArchive(sport: string): void {
  if (!enabled) return;
  void registered().then(async r => {
    if (!r) return;
    const ready = await navigator.serviceWorker.ready;
    const tell = (worker: ServiceWorker | null) => worker?.postMessage({ type: 'ps-archive', sport, version: APP_VERSION });
    tell(ready.active);
    // The old worker can still be serving an upgraded page on the first
    // migration. Tell the replacement once it owns that page, too.
    if (ready.installing || ready.waiting) {
      navigator.serviceWorker.addEventListener('controllerchange', () => tell(navigator.serviceWorker.controller), { once: true });
    }
  }).catch(() => undefined);
}

/** Resolve only when a controller actually serves this version. A stale
 * version.json or failed deploy must not bounce the player between reloads. */
function installed(version: string): Promise<boolean> {
  const sw = navigator.serviceWorker;
  return new Promise(resolve => {
    let port: MessagePort | undefined;
    const done = (ready: boolean) => {
      clearTimeout(timer);
      sw.removeEventListener('controllerchange', check);
      port?.close();
      resolve(ready);
    };
    const check = () => {
      const worker = sw.controller;
      if (!worker) return;
      port?.close();
      const channel = new MessageChannel();
      port = channel.port1;
      port.onmessage = e => { if (e.data === version) done(true); };
      worker.postMessage({ type: 'ps-version' }, [channel.port2]);
    };
    const timer = window.setTimeout(() => done(false), 45000);
    sw.addEventListener('controllerchange', check);
    check();
  });
}

// WebKit can revive an old document without consulting the active worker.
// Only move forward from an older build. Two hashes in the same minute
// have no reliable order without a live version.json.
export function laterBuild(page: string, active: unknown): active is string {
  const valid = /^\d{8}\.\d{4}-(?:[a-f0-9]{7}|local)$/;
  return typeof active === 'string' && valid.test(page) && valid.test(active)
    && active.slice(0,13) > page.slice(0,13);
}

const LAST_ATTEMPT = 'perfect-season:worker-retry';
/** Avoid looping if the browser keeps serving an out-of-date document.
 * WebKit can keep reporting 'activating' even after a navigation. A live
 * reply from the current controller matters more than that cached label. */
async function installedAhead(): Promise<boolean> {
  const sw = navigator.serviceWorker;
  const worker = sw.controller;
  if (!worker || (worker.state !== 'activated' && worker.state !== 'activating')) return false;
  try {
    if (Date.now() - Number(sessionStorage.getItem(LAST_ATTEMPT) || 0) < 60000) return false;
    return await new Promise<boolean>(resolve => {
      const channel = new MessageChannel();
      const finish = (ready: boolean) => {
        clearTimeout(timer);
        channel.port1.close();
        resolve(ready);
      };
      const timer = window.setTimeout(() => finish(false), 1800);
      channel.port1.onmessage = e => finish(
        worker === sw.controller && worker.state !== 'redundant' && laterBuild(APP_VERSION, e.data)
      );
      worker.postMessage({ type: 'ps-version' }, [channel.port2]);
    });
  } catch {
    return false;
  }
}

/** Detect releases on launch and when iOS resumes a backgrounded game. */
export async function newerVersionLive(): Promise<boolean> {
  if (!enabled) return false;
  if (navigator.onLine === false) return installedAhead();
  try {
    const res = await fetch('./version.json', { cache: 'no-store' });
    if (!res.ok) return installedAhead();
    const live = ((await res.json()) as { version?: string }).version;
    if (!live || live === APP_VERSION) return installedAhead();
    const r = await registered();
    if (!r) return installedAhead();
    if (!r.installing) void r.update().catch(() => undefined);
    return await installed(live);
  } catch {
    return installedAhead();
  }
}

const UPDATED = 'perfect-season:updated';
const MISSING = 'perfect-season:missing-files';

/** A failed online chunk gets one reload per minute. Offline, show the
 * existing retry UI immediately so a missing archive never forces a restart. */
export function reloadForMissingFiles(): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  try {
    const last = Number(sessionStorage.getItem(MISSING) || 0);
    if (Date.now() - last < 60000) return false;
    sessionStorage.setItem(MISSING, String(Date.now()));
  } catch {
    return false;
  }
  applyUpdate();
  return true;
}

/** Remember where we started so only a real version change shows a toast. */
export function applyUpdate(): void {
  try {
    sessionStorage.setItem(UPDATED, APP_VERSION);
    sessionStorage.setItem(LAST_ATTEMPT, String(Date.now()));
  } catch {
    // Storage may be blocked on a private device.
  }
  location.reload();
}

export function justUpdated(): boolean {
  try {
    const previous = sessionStorage.getItem(UPDATED);
    sessionStorage.removeItem(UPDATED);
    if (!previous || previous === APP_VERSION) return false;
    sessionStorage.removeItem(LAST_ATTEMPT);
    return true;
  } catch {
    return false;
  }
}

// Implemented by Codex. Shared aggregate cache: one fetch/channel per sport+namespace, never per tile.
import { useCallback, useSyncExternalStore } from 'react';
import { countSnapshot, REGISTRY_BASE, REGISTRY_PUBLIC_KEY, TEST_PAGE } from './registry';
import type { CardMint, UtSport } from './types';
type Snapshot = { counts: Record<string, number>; versions: Record<string, number>; fresh: boolean };
interface Entry {
  sport: UtSport;
  ns: string;
  state: Snapshot;
  listeners: Map<() => void, string>;
  current: Set<string>;
  scheduled?: boolean;
  busy: boolean;
  again: boolean;
  stop?: () => void;
}
const entries = new Map<string, Entry>();
const entryFor = (sport: UtSport, ns: string) => {
  const key = sport + ':' + ns;
  let e = entries.get(key);
  if (!e) {
    e = { sport, ns, state: { counts: {}, versions: {}, fresh: false }, current: new Set(), listeners: new Map(), busy: false, again: false };
    entries.set(key, e);
  }
  return e;
};
export function mergeCounts(current: Snapshot, counts: Record<string, number>, versions: Record<string, number>): Snapshot {
  const next = { counts: { ...current.counts }, versions: { ...current.versions }, fresh: true };
  for (const [id, value] of Object.entries(counts))
    if (Number.isSafeInteger(value) && value >= 0 && Number.isSafeInteger(versions[id]) &&
        versions[id] >= 0 && versions[id] >= (current.versions[id] ?? 0)) {
      next.counts[id] = value;
      next.versions[id] = versions[id];
    }
  return next;
}
function publish(e: Entry, counts: Record<string, number>, versions: Record<string, number>) {
  e.state = mergeCounts(e.state, counts, versions);
  for (const id of Object.keys(counts)) if (versions[id] === e.state.versions[id]) e.current.add(id);
  e.listeners.forEach((_, fn) => fn());
}
export function receivedCount(sport: UtSport, ns: string, id: string, total: number, version: number) {
  publish(entryFor(sport, ns), { [id]: total }, { [id]: version });
}
// Coalesce a row or shelf mounting in a single frame into one list of IDs.
function schedule(e: Entry) {
  if (e.scheduled) return;
  e.scheduled = true;
  queueMicrotask(() => {
    e.scheduled = false;
    void refresh(e);
  });
}
async function refresh(e: Entry) {
  if (e.busy) {
    e.again = true;
    return;
  }
  if (!e.listeners.size || document.visibilityState === 'hidden' || navigator.onLine === false) return;
  e.busy = true;
  try {
    const ids = [...new Set(e.listeners.values())];
    for (let i = 0; i < ids.length; i += 40) {
      if (!e.listeners.size) break;
      const result = await countSnapshot(e.sport, e.ns, ids.slice(i, i + 40));
      publish(e, result.counts, result.versions);
    }
  } catch {
    e.current.clear();
    e.state = { ...e.state, fresh: false };
    e.listeners.forEach((_, fn) => fn());
  } finally {
    e.busy = false;
    if (e.again) {
      e.again = false;
      void refresh(e);
    }
  }
}
let realtime: Promise<import('@supabase/supabase-js').SupabaseClient> | null = null;
function watch(e: Entry) {
  let cancelled = false;
  let close: () => void = () => {};
  const update = () => schedule(e),
    visible = () => document.visibilityState === 'visible' && update();
  const offline = () => {
    e.current.clear();
    e.listeners.forEach((_, fn) => fn());
  };
  const timer = setInterval(update, 30000);
  window.addEventListener('offline', offline);
  window.addEventListener('focus', update);
  window.addEventListener('online', update);
  document.addEventListener('visibilitychange', visible);
  void (realtime ??= import('@supabase/supabase-js').then(({ createClient }) =>
    createClient(REGISTRY_BASE, REGISTRY_PUBLIC_KEY, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    }),
  ))
    .then((client) => {
      if (cancelled) return;
      const channel = client
        .channel('ps-circulation:' + e.sport + ':' + e.ns)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'ps_card_totals', filter: 'sport=eq.' + e.sport },
          ({ new: row }) => {
            const r = row as Record<string, unknown>;
            if (
              r.namespace === e.ns &&
              typeof r.card_id === 'string' &&
              [...e.listeners.values()].includes(r.card_id) &&
              typeof r.active_total === 'number' &&
              typeof r.revision === 'number'
            )
              publish(e, { [r.card_id]: r.active_total }, { [r.card_id]: r.revision });
          },
        )
        .subscribe((status) => {
          if (status === 'SUBSCRIBED') update();
        });
      close = () => {
        void client.removeChannel(channel);
      };
    })
    .catch(() => { realtime = null; });
  update();
  return () => {
    cancelled = true;
    close();
    clearInterval(timer);
    window.removeEventListener('offline', offline);
    window.removeEventListener('focus', update);
    window.removeEventListener('online', update);
    document.removeEventListener('visibilitychange', visible);
  };
}
/** Minted cards and the gallery share a subscription. Individual components
 * wake up only when their displayed number or connection state changes. */
export function useActiveCount(sport: UtSport, namespace: string, cardId?: string) {
  const e = entryFor(sport, namespace);
  const enabled = !!cardId && !TEST_PAGE && import.meta.env.MODE !== 'artifact';
  const subscribe = useCallback((onChange: () => void) => {
    if (!enabled || !cardId) return () => {};
    e.listeners.set(onChange, cardId);
    if (!e.stop) e.stop = watch(e);
    else schedule(e);
    return () => {
      e.listeners.delete(onChange);
      if (!e.listeners.size) {
        e.stop?.();
        e.stop = undefined;
        e.current.clear();
        e.state = { ...e.state, fresh: false };
      }
    };
  }, [e, enabled, cardId]);
  const read = useCallback(() => {
    if (!enabled || !cardId) return undefined;
    const count = e.state.counts[cardId];
    if (count === undefined) return undefined;
    // Negative values are cached counts. Offset by one to preserve zero.
    return e.current.has(cardId) ? count : -(1 + count);
  }, [e, enabled, cardId]);
  const n = useSyncExternalStore(subscribe, read, read);
  if (n === undefined) return { total: undefined, fresh: false };
  return n >= 0 ? { total: n, fresh: true } : { total: -n - 1, fresh: false };
}

export function useCirculation(mint: CardMint, cardId: string, sport: UtSport) {
  const { total, fresh } = useActiveCount(sport, mint.namespace, cardId);
  return { total: total ?? mint.activeAtPull ?? mint.totalAtPull, fresh };
}

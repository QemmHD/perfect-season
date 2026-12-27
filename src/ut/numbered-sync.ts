// Codex (OpenAI), Astra. Apply receipts to the latest profile only. Old copies keep
// their identity, level, XP, squad slot, evolution, acquisition time and first issue.
import { SAVE_CHANGED } from '../lib/save-events';
import { firstLevel, type Thresholds } from '../../supabase/functions/card-registry/eligibility';
import { receivedCount } from './circulation';
import { CopyBatchError, registryNamespace, syncCopies, TEST_PAGE, type CopyReply, type CopyRequest } from './registry';
import type { UtState } from './state';
import type { CardRetirement, UtSport } from './types';

const FILES = import.meta.glob<{ default: Thresholds }>('../data/numbered-*.json');
const PRINTED = import.meta.glob<{ default: Thresholds }>('../data/astra/eligibility-*.json');
export async function numberedEligibility(sport: UtSport): Promise<Thresholds> {
  const file = FILES['../data/numbered-' + sport + '.json'];
  return file ? (await file()).default : {};
}
export const printedEligibility = (sport: UtSport) => PRINTED['../data/astra/eligibility-' + sport + '.json']().then(m => m.default);

export function applyCopyReplies(ut: UtState, replies: CopyReply[]): UtState {
  const receipts = new Map(replies.map(r => [r.uid, r]));
  let changed = false;
  const owned = ut.owned.map(c => {
    const r = receipts.get(c.uid);
    if (!r || r.retired || r.cardId !== c.cardId || c.mint) return c;
    changed = true;
    return { ...c, mint: r.mint };
  });
  const retirements = ut.retirements?.filter(c => {
    const r = receipts.get(c.uid);
    if (!r?.retired || r.cardId !== c.cardId) return true;
    return !!c.mint && (c.mint.namespace !== r.mint.namespace || c.mint.serial !== r.mint.serial);
  });
  return changed || retirements?.length !== ut.retirements?.length ? { ...ut, owned, retirements } : ut;
}

const chase = (id: string) => /^\w+:(goat|spotlight):/.test(id);
const key = (c: Pick<CopyRequest, 'cardId' | 'uid'>) => JSON.stringify([c.uid, c.cardId]);
type Job = { ns: string; item: CopyRequest };
export function copyQueue(
  sport: UtSport, ut: UtState, current: Thresholds, legacy: Thresholds, ns: string,
) {
  const jobs: Job[] = [], ignored: CardRetirement[] = [];
  const qualifies = (c: CopyRequest) => c.level >= (firstLevel(current, sport, c.cardId) ?? Infinity);
  for (const c of ut.retirements ?? []) {
    // Only a v1 pull could have been in circulation when this old removal was
    // queued. Do not issue a brand new number to a long-gone soccer copy.
    const eligible = c.registry === 2 ? qualifies(c) : c.level >= (legacy[c.cardId] ?? Infinity);
    if (c.mint || (eligible && !chase(c.cardId))) {
      jobs.push({ ns: c.mint?.namespace ?? ns, item: { uid: c.uid, cardId: c.cardId, level: c.level, reason: c.reason } });
    } else ignored.push(c);
  }
  // The server assigns numbers by first contact. Use existing acquisition
  // order for a player's ties. New admin/promo chases require a pack receipt.
  for (const c of ut.owned) if (!c.mint && !chase(c.cardId) && qualifies(c))
    jobs.push({ ns, item: { uid: c.uid, cardId: c.cardId, level: c.level } });
  return { jobs, ignored };
}

export function startNumberedSync(sport: UtSport, read: () => UtState, write: (fn: (ut: UtState) => UtState) => void) {
  if (TEST_PAGE || import.meta.env.MODE === 'artifact') return;
  let live = true, busy = false, again = false, retryAt = 0;
  let current: Thresholds | undefined, legacy: Thresholds | undefined;
  const held = new Map<string, number>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  function schedule(delay: number) {
    clearTimeout(timer);
    if (live) timer = setTimeout(() => void flush(), delay);
  }

  async function post(ns: string, items: CopyRequest[]): Promise<void> {
    if (!live) return;
    try {
      const replies = await syncCopies(sport, items, ns);
      if (!live) return;
      write(ut => applyCopyReplies(ut, replies));
      for (const r of replies) {
        receivedCount(sport, ns, r.cardId, r.active, r.revision);
        // A stale offline save may still contain an already retired UID.
        // Never create another copy, reassign its number or erase inventory.
        if (r.retired) held.set(key(r), Date.now() + 300000);
      }
    } catch (e) {
      if (!(e instanceof CopyBatchError)) throw e;
      if (items.length === 1) {
        held.set(key(items[0]), Date.now() + 300000);
        return;
      }
      const pivot = Math.ceil(items.length / 2);
      await post(ns, items.slice(0, pivot));
      await post(ns, items.slice(pivot));
    }
  }

  async function flush() {
    if (!live || document.visibilityState === 'hidden' || navigator.onLine === false) return;
    if (busy) { again = true; return; }
    if (retryAt > Date.now()) return schedule(retryAt - Date.now());
    busy = true;
    again = false;
    try {
      const original = read();
      if (!original.owned.length && !original.retirements?.length) return;
      current ??= await printedEligibility(sport);
      if (!live) return;
      if (read().retirements?.some(c => !c.mint && c.registry !== 2)) legacy ??= await numberedEligibility(sport);
      if (!live) return;
      const { jobs, ignored } = copyQueue(sport, read(), current, legacy ?? {}, registryNamespace());
      if (ignored.length) {
        const done = new Set(ignored.map(key));
        write(ut => {
          const rest = ut.retirements?.filter(c => c.mint || !done.has(key(c)));
          return rest?.length !== ut.retirements?.length ? { ...ut, retirements: rest } : ut;
        });
      }
      const now = Date.now();
      for (const [k, until] of held) if (now >= until) held.delete(k);
      const pending = held.size ? jobs.filter(j => !held.has(key(j.item))) : jobs;
      if (pending.length) {
        const ns = pending[0].ns;
        const items = pending.filter(j => j.ns === ns).slice(0, 25).map(j => j.item);
        await post(ns, items);
        if (pending.length > items.length) again = true;
      }
      retryAt = 0;
    } catch {
      // Transport errors leave inventory and the retirement queue untouched.
      retryAt = Date.now() + 30000;
    } finally {
      busy = false;
      schedule(again && !retryAt ? 250 : 30000);
    }
  }

  const changed = () => { if (busy) again = true; else schedule(120); };
  const online = () => { retryAt = 0; changed(); };
  const visible = () => document.visibilityState === 'visible' && changed();
  window.addEventListener(SAVE_CHANGED, changed);
  window.addEventListener('online', online);
  window.addEventListener('focus', changed);
  document.addEventListener('visibilitychange', visible);
  changed();
  return () => {
    live = false;
    clearTimeout(timer);
    window.removeEventListener(SAVE_CHANGED, changed);
    window.removeEventListener('online', online);
    window.removeEventListener('focus', changed);
    document.removeEventListener('visibilitychange', visible);
  };
}

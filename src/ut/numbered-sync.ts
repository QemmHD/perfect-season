// Codex (OpenAI), Astra. Apply receipts to the latest profile only. Old copies keep
// their identity, level, XP, squad slot, evolution, acquisition time and first issue.
import { SAVE_CHANGED } from '../lib/save-events';
import { firstLevel, type Thresholds } from '../../supabase/functions/card-registry/eligibility';
import { receivedCount } from './circulation';
import { CopyBatchError, registryNamespace, syncCopies, lookupReceipts, TEST_PAGE, type CopyReply, type CopyRequest, type ReceiptResult } from './registry';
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
type Job = { ns: string; item: CopyRequest; lookup?: true };

/** A lookup can attach a verified receipt. It never removes an owned card.
 * A sale racing that lookup inherits its issue, then takes the existing
 * retirement path. Only an explicit reply to that same removal can clear it. */
export function applyLookups(ut: UtState, items: CopyRequest[], results: ReceiptResult[]): UtState {
  if (items.length !== results.length || results.some((row, i) => key(row) !== key(items[i]))) return ut;
  const live = results.filter((r, i): r is CopyReply & { found: true } =>
    !items[i].reason && r.found && !r.retired);
  const updated = live.length ? applyCopyReplies(ut, live) : ut;
  if (!ut.retirements?.length) return updated;
  const rows = new Map(results.map((r, i) => [key(r), { query: items[i], row: r }]));
  let changed = false;
  const retirements = ut.retirements.flatMap(c => {
    const result = rows.get(key(c));
    if (!result || c.mint) return [c];
    const { query, row } = result;
    if (row.found && !row.retired) {
      changed = true;
      return [{ ...c, mint: row.mint }];
    }
    if (query.reason !== c.reason || query.level !== c.level) return [c];
    changed = true;
    return [];
  });
  return changed ? { ...updated, retirements } : updated;
}

export function copyQueue(
  sport: UtSport, ut: UtState, current: Thresholds, legacy: Thresholds | undefined, ns: string,
) {
  const jobs: Job[] = [], ignored: CardRetirement[] = [];
  let needsLegacy = false;
  const qualifies = (c: CopyRequest) => c.level >= (firstLevel(current, sport, c.cardId) ?? Infinity);
  function checkLegacy(c: CopyRequest) {
    // Only these editions could have been issued by v1 without a pack
    // receipt. Load that sport's old table only after new issues are served.
    if (sport === 'soccer' || !c.cardId.startsWith(sport + ':') || !/^\w+:(season|legend|promo):/.test(c.cardId))
      return false;
    if (!legacy) {
      needsLegacy = true;
      return true; // keep any queued sale until eligibility can be checked
    }
    if (c.level < (legacy[c.cardId] ?? Infinity)) return false;
    jobs.push({ ns, item: c, lookup: true });
    return true;
  }
  for (const c of ut.retirements ?? []) {
    const item = { uid: c.uid, cardId: c.cardId, level: c.level, reason: c.reason };
    if (c.mint || (c.registry === 2 && !chase(c.cardId) && qualifies(c))) {
      jobs.push({ ns: c.mint?.namespace ?? ns, item });
    } else if (!checkLegacy(item)) ignored.push(c);
  }
  // Current qualifying imports retain first-contact order. Unnumbered
  // GOAT and Spotlight editions always require their original pack receipt.
  for (const c of ut.owned) {
    if (c.mint || chase(c.cardId)) continue;
    const item = { uid: c.uid, cardId: c.cardId, level: c.level };
    if (qualifies(c)) jobs.push({ ns, item });
    else checkLegacy(item);
  }
  return { jobs, ignored, needsLegacy };
}

export function startNumberedSync(sport: UtSport, read: () => UtState, write: (fn: (ut: UtState) => UtState) => void) {
  if (TEST_PAGE || import.meta.env.MODE === 'artifact') return;
  let live = true, busy = false, again = false, retryAt = 0;
  let current: Thresholds | undefined, legacy: Thresholds | undefined;
  const held = new Map<string, number>();
  // Only misses on owned cards are memoized. A later sale is a separate
  // decision and always rechecks the ledger, including after a failed save.
  const checked = new Set<string>();
  let lookupRetryAt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function schedule(delay: number) {
    clearTimeout(timer);
    if (live) timer = setTimeout(() => void flush(), delay);
  }

  async function post(ns: string, items: CopyRequest[], lookup = false): Promise<void> {
    if (!live) return;
    try {
      if (lookup) {
        const results = await lookupReceipts(sport, items, ns);
        if (!live) return;
        if (results.some((r, i) => items[i].reason || (r.found && !r.retired)))
          write(ut => applyLookups(ut, items, results));
        for (const [i, row] of results.entries()) {
          if (row.found) receivedCount(sport, ns, row.cardId, row.active, row.revision);
          if (!items[i].reason && (!row.found || row.retired)) checked.add(key(row));
        }
        return;
      }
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
      await post(ns, items.slice(0, pivot), lookup);
      await post(ns, items.slice(pivot), lookup);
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
      const { jobs, ignored, needsLegacy } = copyQueue(sport, read(), current, legacy, registryNamespace());
      if (ignored.length) {
        const done = new Set(ignored.map(key));
        write(ut => {
          const rest = ut.retirements?.filter(c => c.mint || !done.has(key(c)));
          return rest?.length !== ut.retirements?.length ? { ...ut, retirements: rest } : ut;
        });
      }
      const now = Date.now();
      for (const [k, until] of held) if (now >= until) held.delete(k);
      const pending = jobs.filter(j => !j.lookup && !held.has(key(j.item)));
      if (pending.length) {
        const ns = pending[0].ns;
        const items = pending.filter(j => j.ns === ns).slice(0, 25).map(j => j.item);
        await post(ns, items);
        if (pending.length > items.length) again = true;
      } else if (now >= lookupRetryAt) {
        // A missing legacy chunk or unavailable lookup must not back off
        // new issuance. Nothing is persisted for an absent *owned* copy.
        try {
          if (needsLegacy) {
            const previous = await numberedEligibility(sport);
            if (!Object.keys(previous).length) throw Error('Legacy eligibility unavailable');
            legacy = previous;
            again = true;
          } else {
            const lookups = jobs.filter(j => j.lookup && !held.has(key(j.item)) && (j.item.reason || !checked.has(key(j.item))));
            if (lookups.length) {
              await post(lookups[0].ns, lookups.slice(0, 25).map(j => j.item), true);
              if (lookups.length > 25) again = true;
            }
          }
        } catch {
          lookupRetryAt = Date.now() + 30000;
        }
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
  const online = () => { retryAt = lookupRetryAt = 0; changed(); };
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

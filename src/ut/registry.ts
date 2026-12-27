import type { AdminPackVoucher } from '../../supabase/functions/card-registry/admin-packs';
// Implemented by Codex. See docs/CODEX-UPDATE-LOG.md for ownership, connections and validation.
import { NS_SUFFIX, sign } from '../net/nostr';
import type { UtSport } from './types';
export const REGISTRY_BASE = 'https://ryqaibujweiwwvdtswxj.supabase.co';
export const REGISTRY_URL = REGISTRY_BASE + '/functions/v1/card-registry';
// Public publishable key only. Service credentials exist solely in the function's environment.
export const REGISTRY_PUBLIC_KEY = 'sb_publishable_Zl7MIzwPXVO_2azYNqh0Bw_DYZvQRbo';
export const registryNamespace = () => NS_SUFFIX.replace(/^-/, '');
export interface RegistryReceipt {
  id: string;
  kind: string;
  sport: UtSport;
  namespace: string;
  tier: string;
  cardId: string | null;
  seed: string;
  serial: number | null;
  totalAtPull: number | null;
  activeAtPull?: number | null;
}
/** A bad row is safe to isolate. Throttling and network failures retry as a batch. */
export class CopyBatchError extends Error {}

async function request(query: string, body?: unknown): Promise<any> {
  const controller = new AbortController(),
    timer = setTimeout(() => controller.abort(), 15000);
  try {
    const r = await fetch(REGISTRY_URL + query, {
      method: body ? 'POST' : 'GET',
      headers: { apikey: REGISTRY_PUBLIC_KEY, 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: controller.signal,
    }).catch((e: unknown) => {
      // Claude: a failed connection surfaced as "Failed to fetch" / "Load failed" (Safari).
      if (e instanceof TypeError)
        throw new Error('Can’t reach the card registry right now. No coins were charged. Retry when you’re back online.');
      throw e;
    });
    const data = await r.json();
    if (r.status === 400 && data?.retryIndividually === true) throw new CopyBatchError(data.error);
    if (!r.ok) throw new Error(data.error || 'Card registry unavailable. Retry your pack.');
    return data;
  } catch (e) {
    if (e instanceof Error && e.name !== 'AbortError') throw e;
    throw new Error('Card registry took too long. Retry to recover the same pack.');
  } finally {
    clearTimeout(timer);
  }
}
/**
 * Claude: test-page builds only (`vite build --mode testpage`, the owner-private claude.ai page,
 * whose sandbox blocks every outside connection). Spotlight packs and rewards roll on the device
 * with the server's own contract odds (`chaseTier`) and chase catalog, but get no worldwide serial
 * and never touch the registry. GitHub Pages and the Sites preview build in other modes, so this
 * branch is removed from them at build time.
 */
export const TEST_PAGE = import.meta.env.MODE === 'testpage';
async function testPageReceipt(sport: UtSport, id: string, kind: string): Promise<RegistryReceipt> {
  const [{ default: catalog }, { chaseTier }] = await Promise.all([
    import('../../supabase/functions/card-registry/catalog.json'),
    import('../../supabase/functions/card-registry/contract'),
  ]);
  const tier = kind==='admin-goat' ? 'goat' : kind.startsWith('event-spotlight:') ? 'spotlight' : chaseTier(Math.floor(Math.random() * 1_000_000));
  const list: string[] = tier === 'gold' ? [] : (catalog as Record<string, Record<string, string[]>>)[sport][tier] ?? [];
  return {
    id,
    kind,
    sport,
    namespace: registryNamespace(),
    tier,
    cardId: list.length ? list[Math.floor(Math.random() * list.length)] : null,
    seed: crypto.randomUUID(),
    serial: null,
    totalAtPull: null,
  };
}
export async function openRegisteredPack(sport: UtSport, id: string, kind: string, voucher?: AdminPackVoucher): Promise<RegistryReceipt> {
  if (TEST_PAGE) return testPageReceipt(sport, id, kind);
  const content = JSON.stringify({ v: 1, sport, requestId: id, kind, namespace: registryNamespace(), ...(voucher?{voucher}:{}) });
  return request('', {
    event: sign(
      27235,
      [
        ['u', REGISTRY_URL],
        ['method', 'POST'],
      ],
      content
    ),
  });
}
// Codex (OpenAI) · an explicit query returning no row is a confirmed zero.
// A malformed or half-delivered reply must never wipe a previous reading.
type Counts = Record<string, number>;
const table = (v: unknown): v is Counts => !!v && typeof v === 'object' && !Array.isArray(v);
export function readCounts(data: { activeCounts?: unknown; versions?: unknown }, ids: string[]) {
  const counts: Counts = {}, versions: Counts = {};
  if (!table(data?.activeCounts) || !table(data?.versions)) throw Error('Incomplete circulation snapshot');
  for (const id of ids) {
    const n = data.activeCounts[id], v = data.versions[id];
    if (n === undefined && v === undefined) {
      counts[id] = versions[id] = 0;
    } else {
      if (!Number.isSafeInteger(n) || n < 0 || !Number.isSafeInteger(v) || v < 1) throw Error('Invalid circulation count');
      counts[id] = n;
      versions[id] = v;
    }
  }
  return { counts, versions };
}

export async function countSnapshot(sport: UtSport, namespace: string, ids: string[]) {
  if (!ids.length || ids.length > 40) throw Error('Select 1 to 40 editions');
  const data = await request('?sport=' + sport + '&ns=' + encodeURIComponent(namespace) + '&ids=' + encodeURIComponent(JSON.stringify(ids)));
  return readCounts(data, ids);
}
export interface CopyRequest {
  uid: string;
  cardId: string;
  level: number;
  reason?: 'sold' | 'sbc';
}
export interface CopyReply {
  uid: string;
  cardId: string;
  retired: boolean;
  mint: import('./types').CardMint;
  active: number;
  revision: number;
}

export function readReplies(rows: unknown, copies: CopyRequest[], namespace: string): CopyReply[] {
  if (!Array.isArray(rows) || rows.length !== copies.length) throw Error('Incomplete registry response');
  return rows.map((r: CopyReply, i) => {
    const c = copies[i], m = r?.mint;
    if (!r || r.uid !== c.uid || r.cardId !== c.cardId || typeof r.retired !== 'boolean' ||
        (c.reason && !r.retired) || !m || !Number.isSafeInteger(m.serial) || m.serial < 1 ||
        !Number.isSafeInteger(m.totalAtPull) || m.totalAtPull < m.serial || m.namespace !== namespace ||
        typeof m.requestId !== 'string' || !m.requestId || !Number.isSafeInteger(r.active) ||
        r.active < 0 || r.active > m.totalAtPull || !Number.isSafeInteger(r.revision) ||
        r.revision < 1 || m.activeAtPull !== r.active)
      throw Error('Invalid registry copy response');
    return r;
  });
}

export async function syncCopies(sport: UtSport, copies: CopyRequest[], namespace = registryNamespace()): Promise<CopyReply[]> {
  const content = JSON.stringify({ v: 2, op: 'copies', sport, namespace, copies });
  const result = await request('', { event: sign(27235, [['u', REGISTRY_URL], ['method', 'POST']], content) });
  return readReplies(result.copies, copies, namespace);
}

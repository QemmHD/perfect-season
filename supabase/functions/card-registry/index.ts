import { verifyAdminPack } from './admin-packs.ts';
import { verifyEvent } from 'nostr-tools/pure';
import catalog from './catalog.json' with { type: 'json' };
import numbered from './numbered.json' with { type: 'json' };
import { chaseTier, EVENT_IDS } from './contract.ts';

// Codex (OpenAI) · Astra numbering. The pack and voucher contract stays at v1.
import { registrySport, cardKey, firstLevel, type Thresholds } from './eligibility.ts';
import thresholds from './thresholds.json' with { type: 'json' };

class RefusedCopy extends Error {}
const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'apikey,content-type,authorization',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store',
};
const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
const endpoint = 'https://ryqaibujweiwwvdtswxj.supabase.co/functions/v1/card-registry';
/** Rejection sampling gives uniform integer buckets, including the exact 500 / 1,000,000 GOAT rate. */
function randomInt(n: number): number {
  const limit = Math.floor(4294967296 / n) * n;
  let v: number;
  do {
    v = crypto.getRandomValues(new Uint32Array(1))[0];
  } while (v >= limit);
  return v % n;
}
async function database(path: string, body?: unknown, exact = false) {
  const r = await fetch(Deno.env.get('SUPABASE_URL') + '/rest/v1/' + path, {
    method: body ? 'POST' : 'GET',
    headers: { apikey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, Authorization: 'Bearer ' + Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, 'Content-Type': 'application/json', ...(exact ? { Prefer: 'count=exact' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!r.ok) {
    const problem = await r.json().catch(() => ({}));
    if (path === 'rpc/ps_registry_batch' &&
        ['Copy edition mismatch', 'Numbered chase receipt required', 'Invalid copy request'].includes(problem?.message))
      throw new RefusedCopy();
    throw new Error(problem.message?.includes('limit reached') ? problem.message : 'The card registry is unavailable. Your pack can be retried.');
  }
  const data = await r.json();
  if (exact) {
    // A partial PostgREST response cannot confirm that a UID was absent.
    const n = Array.isArray(data) ? data.length : -1;
    const expected = n === 0 ? '*/0' : '0-' + (n - 1) + '/' + n;
    if (n < 0 || r.status !== 200 || r.headers.get('content-range') !== expected)
      throw Error('Incomplete receipt lookup');
  }
  return data;
}
// Codex (OpenAI). An interrupted v1 reply can leave a real issue behind
// after the printed grade fell under 90. This route can only SELECT. A
// missing row must never create an issue or authorize a pack.
async function lookup(actor: string, p: { v?: number; namespace?: string; sport?: string; copies?: unknown[] }) {
  const { namespace, sport, copies } = p;
  if (p.v !== 2 || (sport !== 'nba' && sport !== 'nfl') ||
      typeof namespace !== 'string' || !/^[a-z0-9]{0,16}$/.test(namespace) ||
      !Array.isArray(copies) || !copies.length || copies.length > 25 ||
      Object.keys(p).some(k => !['v', 'op', 'namespace', 'sport', 'copies'].includes(k)))
    return answer({ error: 'Invalid receipt lookup' }, 400);

  const old: Thresholds = numbered[sport];
  const wanted = new Map<string, string>();
  for (const item of copies) {
    const c = item as { uid?: unknown; cardId?: unknown; level?: unknown };
    if (!c || typeof c.uid !== 'string' || !c.uid || c.uid.length > 200 || /[\u0000-\u001f]/.test(c.uid) ||
        typeof c.cardId !== 'string' || !cardKey(sport, c.cardId) || !Object.prototype.hasOwnProperty.call(old, c.cardId) ||
        /^\w+:(goat|spotlight):/.test(c.cardId) || typeof c.level !== 'number' || !Number.isInteger(c.level) ||
        c.level < old[c.cardId] || c.level > 5 || wanted.has(c.uid) ||
        Object.keys(c).some(k => !['uid', 'cardId', 'level'].includes(k))) throw new RefusedCopy();
    wanted.set(c.uid, c.cardId);
  }
  // The signed actor is the only source of identity. A single FK embed
  // gives the copy and its circulation snapshot in the same transaction.
  const params = new URLSearchParams({
    select: 'actor,namespace,sport,copy_uid,card_id,serial,request_id,retired_at,ps_card_totals(total,active_total,revision)',
    actor: 'eq.' + actor, namespace: 'eq.' + namespace, sport: 'eq.' + sport,
    copy_uid: 'in.(' + Array.from(wanted.keys(), uid => JSON.stringify(uid)).join(',') + ')',
  });
  const rows = await database('ps_card_copies?' + params, undefined, true);
  const receipts = new Map<string, object>();
  for (const row of rows) {
    const totals = row?.ps_card_totals;
    if (row?.actor !== actor || row.namespace !== namespace || row.sport !== sport ||
        !wanted.has(row.copy_uid) || receipts.has(row.copy_uid) ||
        !Number.isSafeInteger(row.serial) || row.serial < 1 || typeof row.request_id !== 'string' || !row.request_id ||
        !(row.retired_at === null || (typeof row.retired_at === 'string' && Number.isFinite(Date.parse(row.retired_at)))) ||
        !Number.isSafeInteger(totals?.total) || totals.total < row.serial ||
        !Number.isSafeInteger(totals.active_total) || totals.active_total < (row.retired_at === null ? 1 : 0) ||
        totals.active_total > totals.total || !Number.isSafeInteger(totals.revision) || totals.revision < 1)
      throw Error('Invalid receipt result');
    if (row.card_id !== wanted.get(row.copy_uid)) throw new RefusedCopy();
    receipts.set(row.copy_uid, {
      uid: row.copy_uid, cardId: row.card_id, found: true, retired: row.retired_at !== null,
      mint: { serial: row.serial, totalAtPull: totals.total, activeAtPull: totals.active_total, requestId: row.request_id, namespace },
      active: totals.active_total, revision: totals.revision,
    });
  }
  const lookups = Array.from(wanted, ([uid, cardId]) => receipts.get(uid) ?? { uid, cardId, found: false });
  return answer({ actor, namespace, sport, lookups });
}
Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers });
  try {
    const url = new URL(req.url);
    if (req.method === 'GET') {
      const sport = url.searchParams.get('sport'),
        ns = url.searchParams.get('ns') ?? '';
      if (!registrySport(sport) || !/^[a-z0-9]{0,16}$/.test(ns)) return answer({ error: 'Invalid count query' }, 400);
      const ids = url.searchParams.has('ids') ? JSON.parse(url.searchParams.get('ids')!) : null;
      if (ids && (!Array.isArray(ids) || ids.length > 40 || ids.some((id: unknown) => !cardKey(sport, id)))) return answer({ error: 'Invalid edition query' }, 400);
      const params = new URLSearchParams({ select: 'card_id,total,active_total,revision', sport: 'eq.' + sport, namespace: 'eq.' + ns });
      if (ids?.length) params.set('card_id', 'in.(' + ids.map((id: string) => JSON.stringify(id)).join(',') + ')');
      const rows = await database('ps_card_totals?' + params);
      return answer({ counts: Object.fromEntries(rows.map((r: any) => [r.card_id, Number(r.total)])), activeCounts: Object.fromEntries(rows.map((r: any) => [r.card_id, Number(r.active_total)])), versions: Object.fromEntries(rows.map((r: any) => [r.card_id, Number(r.revision)])) });
    }
    if (req.method !== 'POST') return answer({ error: 'Method not allowed' }, 405);
    const text = await req.text();
    if (text.length > 12000) return answer({ error: 'Request too large' }, 413);
    const { event } = JSON.parse(text);
    if (
      !event ||
      event.kind !== 27235 ||
      Math.abs(Math.floor(Date.now() / 1000) - event.created_at) > 300 ||
      !verifyEvent(event) ||
      !event.tags.some((t: string[]) => t[0] === 'u' && t[1] === endpoint) ||
      !event.tags.some((t: string[]) => t[0] === 'method' && t[1] === 'POST')
    )
      return answer({ error: 'Invalid player signature' }, 401);
    const p = JSON.parse(event.content);
    if (p.op === 'lookup') return await lookup(event.pubkey, p);
    if (p.op === 'copies') {
      const sport = p.sport;
      if ((p.v !== 1 && p.v !== 2) || !registrySport(sport) || (p.v === 1 && sport === 'soccer') ||
          typeof p.namespace !== 'string' || !/^[a-z0-9]{0,16}$/.test(p.namespace) ||
          !Array.isArray(p.copies) || p.copies.length < 1 || p.copies.length > 25)
        return answer({ error: 'Invalid copy batch' }, 400);
      const old: Thresholds = sport === 'soccer' ? {} : numbered[sport];
      const items: { uid: string; cardId: string; reason: string | null }[] = [];
      for (const c of p.copies) {
        if (!c || typeof c.uid !== 'string' || c.uid.length < 1 || c.uid.length > 200 || c.uid.includes('\u0000') ||
            !cardKey(sport, c.cardId) || !Number.isInteger(c.level) || c.level < 1 || c.level > 5 ||
            (c.reason !== undefined && !['sold', 'sbc'].includes(c.reason))) throw new RefusedCopy();
        // Keep the v1 catalog for installed versions. A legacy 90+ minted
        // before the rating change can still leave circulation through v2.
        const legacy = Object.prototype.hasOwnProperty.call(old, c.cardId) ? old[c.cardId] : 99;
        const current = firstLevel(thresholds[sport], sport, c.cardId) ?? 99;
        const minimum = p.v === 1 ? legacy : c.reason ? Math.min(legacy, current) : current;
        if (c.level < minimum) throw new RefusedCopy();
        items.push({ uid: c.uid, cardId: c.cardId, reason: c.reason ?? null });
      }
      const actor = { p_actor: event.pubkey, p_namespace: p.namespace, p_sport: sport };
      if (p.v === 2) {
        const copies = await database('rpc/ps_registry_batch', { ...actor, p_copies: items });
        return answer({ copies });
      }
      const copies = [];
      for (const c of items) copies.push(await database('rpc/ps_registry_copy', {
        ...actor, p_uid: c.uid, p_card: c.cardId, p_reason: c.reason,
      }));
      return answer({ copies });
    }
    if (
      p.v !== 1 ||
      typeof p.kind !== 'string' ||
      typeof p.namespace !== 'string' ||
      typeof p.requestId !== 'string' ||
      !['nba', 'nfl'].includes(p.sport) ||
      !/^[a-z0-9]{0,16}$/.test(p.namespace) ||
      !/^[a-f0-9-]{36}$/.test(p.requestId)
    )
      return answer({ error: 'Invalid pack request' }, 400);
    const admin = p.kind === 'admin-goat';
    if(admin && await verifyAdminPack(p.voucher,event.pubkey,p.sport,p.namespace)!==p.requestId)return answer({error:'A valid admin GOAT award is required.'},403);
    const reward = p.kind.startsWith('event-spotlight:');
    if (!admin && p.kind !== 'spotlight' && (!reward || !EVENT_IDS.includes(p.kind.slice(16)))) return answer({ error: 'Unknown pack' }, 400);
    const tier = admin ? 'goat' : reward ? 'spotlight' : chaseTier(randomInt(1_000_000));
    const lists = catalog[p.sport as 'nba' | 'nfl'];
    const list = tier === 'gold' ? [] : lists[tier];
    const chosen=admin?JSON.parse(p.voucher.event.content).goatCardId:undefined;
    if(chosen&&!list.includes(chosen))return answer({error:'This GOAT edition is unavailable.'},400);
    const cardId = chosen ?? (list.length ? list[randomInt(list.length)] : null);
    const receipt = await database('rpc/ps_registry_open', {
      p_actor: event.pubkey,
      p_namespace: p.namespace,
      p_sport: p.sport,
      p_request: p.requestId,
      p_kind: admin ? 'spotlight' : p.kind,
      p_card: cardId,
      p_tier: tier,
      p_seed: crypto.randomUUID(),
    });
    return answer(admin ? {...receipt,kind:'admin-goat'} : receipt);
  } catch (e) {
    if (e instanceof RefusedCopy) return answer({ error: 'Copy is not eligible for 90+ numbering', retryIndividually: true }, 400);
    const message = e instanceof Error ? e.message : 'Invalid request';
    return answer({ error: message }, message.includes('limit reached') ? 429 : 503);
  }
});

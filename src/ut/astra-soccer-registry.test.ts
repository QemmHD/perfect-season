// Codex (OpenAI) · preserve issue identity while the active count falls.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { firstLevel } from '../../supabase/functions/card-registry/eligibility';
import { applyCopyReplies, applyLookups, copyQueue, numberedEligibility, printedEligibility, startNumberedSync } from './numbered-sync';
import { readCounts, readLookups, readReplies, type CopyReply, type CopyRequest, type ReceiptResult } from './registry';
import { freshUt, migrateUt, type UtState } from './state';
import { removeCards } from './storage';
import type { OwnedCard } from './types';

const id = 'soccer:promo:2013:22068:FCB';
const card: OwnedCard = { uid: 'copy-one', cardId: id, level: 1, xp: 30, at: 1 };
const mint = { requestId: 'a1', namespace: 'inspect', serial: 12, totalAtPull: 32, activeAtPull: 8 };
const reply: CopyReply = { uid: card.uid, cardId: id, mint, active: 8, revision: 56, retired: true };

describe('Astra · signed circulation', () => {
  it('covers soccer upgrades, the featured calendar, foil versions and recent first contacts', async () => {
    const table = await printedEligibility('soccer');
    const late = 'soccer:season:1962:151263:BOT';
    const current = { ...freshUt(), owned: [
      card, { ...card, cardId: 'holo~'+id, uid:'second' }, { ...card, cardId: late, level: 2, uid: 'third' },
      { ...card, cardId: late, level: 3, uid: 'fourth' }, { ...card, mint, uid: 'fifth' },
    ] };
    expect(firstLevel(table, 'soccer', late)).toBe(3);
    expect(firstLevel(table, 'soccer', 'soccer:standout:2026-W51:1957:135778:RMA')).toBe(1);
    expect(firstLevel(table, 'soccer', 'holo~'+late)).toBeUndefined();
    expect(firstLevel(table, 'nba', id)).toBeUndefined();
    expect(copyQueue('soccer', current, table, {}, 'inspect').jobs.map(j => j.item.uid)).toEqual(['copy-one','second','fourth']);
    expect(await numberedEligibility('soccer')).toEqual({});
  });
  it('honors the edition, namespace and serial of a queued retirement', async () => {
    const removed = migrateUt(removeCards({ ...freshUt(), owned: [{ ...card, mint }] }, [card.uid], 'sbc'));
    expect(removed.retirements?.[0].registry).toBe(2);
    const queued = copyQueue('soccer', removed, {}, {}, 'another');
    expect(queued.jobs).toEqual([{ ns:'inspect', item:{uid:card.uid,cardId:id,reason:'sbc',level:1} }]);
    for (const bad of [{...reply, cardId:id+'x'}, {...reply, mint:{...mint, namespace:'other'}},
      {...reply,mint:{...mint, serial:99}}, {...reply,retired:false}])
      expect(applyCopyReplies(removed, [bad])).toBe(removed);
    expect(applyCopyReplies(removed,[reply]).retirements).toEqual([]);
  });
  it('protects legacy queues and does not number pre-update soccer disposals', async () => {
    const gone = removeCards({ ...freshUt(), owned: [card] }, [card.uid], 'sold');
    const table = await printedEligibility('soccer');
    expect(copyQueue('soccer', gone, table, {}, '').jobs).toHaveLength(1);
    const v1 = { ...gone, retirements: [{ ...card, reason: 'sold' as const }] };
    expect(copyQueue('soccer', v1, table, {}, '').jobs).toHaveLength(0);
    const old = 'nba:season:1960:hagancl01:ATL';
    const legacy = { ...v1, retirements: [{ ...card, cardId:old, level:2, reason:'sold' as const }] };
    expect(copyQueue('nba', legacy, await printedEligibility('nba'), await numberedEligibility('nba'), '').jobs)
      .toEqual([{ ns:'', lookup:true, item:{uid:card.uid,cardId:old,level:2,reason:'sold'} }]);
  });
  it('keeps a receipt from a prior save from reviving a sold copy', () => {
    const holding = { ...freshUt(), owned:[card] };
    const gone = removeCards(holding, [card.uid], 'sold');
    expect(applyCopyReplies(gone, [{...reply,retired:false}])).toBe(gone);
    expect(applyCopyReplies(holding, [reply])).toBe(holding);
    expect(readReplies([reply], [{ ...card, reason:'sold' }], 'inspect')).toEqual([reply]);
    for (const bad of [[],[null],[{...reply, uid:'another'}],[{...reply, retired:false}],[{...reply, active:7}]])
      expect(() => readReplies(bad, [{ ...card, reason:'sold' }], 'inspect')).toThrow();
    expect(() => readReplies([reply], [card], 'different')).toThrow();
  });
  it('distinguishes a confirmed absence from a stale, incomplete or unrelated reply', () => {
    const raw = {activeCounts:{x:9,y:0},versions:{x:11,y:12}};
    expect(readCounts(raw,['y','absent'])).toEqual({counts:{y:0,absent:0},versions:{y:12,absent:0}});
    for (const data of [{}, {activeCounts:{},versions:{x:1}}, {activeCounts:{x:9},versions:{}}, {...raw,versions:{x:-1}}, {...raw,activeCounts:{x:0.4}}])
      expect(() => readCounts(data,['x'])).toThrow();
  });
});

describe('Astra · interrupted v1 receipts', () => {
  const old = { ...card, cardId: 'nba:season:1960:hagancl01:ATL', level:2 };
  const sold = { uid:old.uid, cardId:old.cardId, level:2, reason:'sold' as const };
  const live = { ...reply, cardId:old.cardId, found:true as const, retired:false };
  const missing = { uid:old.uid, cardId:old.cardId, found:false as const };
  const held = { ...freshUt(), owned:[old], squad:{ PG:old.uid } };
  const gone = removeCards(held, [old.uid], 'sold');
  const retired = { ...live, retired:true };
  const actor = 'a'.repeat(64);
  const valid = {actor, sport:'nba', namespace:mint.namespace, lookups:[live]};
  it('validates the signed scope, edition and explicit result before changing any queue', () => {
    const read = (data:typeof valid | Record<string, unknown>) => readLookups(data, [sold], actor, mint.namespace, 'nba');
    expect(read(valid)).toEqual([live]);
    expect(read({...valid,lookups:[missing]})).toEqual([missing]);
    for (const patch of [{actor:'other'},{sport:'nfl'},{namespace:'another'}, {lookups:[]},{lookups:[null]}, {lookups:[{}]},
      {lookups:[{...live,uid:'other'}]}, {lookups:[{...live,cardId:'wrong'}]}, {lookups:[{...live,found:false}]},
      {lookups:[{...live,active:0,mint:{...mint,activeAtPull:0}}]}, {lookups:[{...live,mint:{...mint,namespace:'other'}}]},
      {lookups:[{...missing,uid:'another'}]}, {lookups:[{...missing,retired:false}]}, {lookups:[{...missing,found:null}]}])
      expect(() => read({...valid,...patch})).toThrow();
  });
  it('checks old-only grades, never reissues a legacy departure and leaves new qualifying issues first', async () => {
    const current = await printedEligibility('nba'), legacy = await numberedEligibility('nba');
    const second = { ...old, uid:'level-up',cardId:'nba:season:1960:chambwi01:GSW',level:5 };
    const uid = old.uid;
    const overview = { ...held, owned:[old,{...old,uid:'lower',level:1},second,{...old,mint,uid:'minted'}] };
    const queue = copyQueue('nba',overview,current,legacy,'inspect');
    expect(queue.jobs).toEqual([
      {ns:'inspect',item:{uid,cardId:old.cardId,level:2},lookup:true},
      {ns:'inspect',item:{uid:second.uid,cardId:second.cardId,level:5}},
    ]);
    expect(copyQueue('nba',gone,current,undefined,'inspect')).toMatchObject({needsLegacy:true,ignored:[],jobs:[]});
    expect(copyQueue('nba',gone,current,legacy,'inspect').jobs).toEqual([{ns:'inspect',item:sold,lookup:true}]);
    const beforeUpdate = { ...freshUt(), retirements:[{...sold,cardId:second.cardId,level:5}] };
    expect(copyQueue('nba',beforeUpdate,current,legacy,'inspect').jobs[0].lookup).toBe(true);
    expect(copyQueue('nba',removeCards({...held,owned:[second]},[second.uid],'sbc'),current,legacy,'inspect').jobs[0].lookup).toBeUndefined();
    expect(copyQueue('soccer',{...held,owned:[{...card,cardId:'soccer:season:1962:151263:BOT'}]},await printedEligibility('soccer'),undefined,'inspect')).toEqual({jobs:[],ignored:[],needsLegacy:false});
  });
  it('restores only the original mint while preserving XP, squad, UID and absent or stale copies', () => {
    expect(applyLookups(held,[old],[live])).toEqual({...held,owned:[{...old,mint}]});
    for (const row of [missing,retired]) expect(applyLookups(held,[old],[row])).toBe(held);
    const stamped = {...held,owned:[{...old,mint:{...mint,serial:31}}]};
    expect(applyLookups(stamped,[old],[live])).toBe(stamped);
    expect(applyLookups(held,[old],[{...live,uid:'another'}])).toBe(held);
    expect(applyLookups(held,[old],[])).toBe(held);
    expect(applyLookups(held,[sold],[live])).toBe(held);
  });
  it('attaches a real receipt to a racing sale and retries after reload until the actual retirement arrives', async () => {
    const saved = migrateUt(JSON.parse(JSON.stringify(applyLookups(gone,[old],[live]))));
    expect(saved.retirements).toEqual([{...sold,mint,registry:2}]);
    expect(copyQueue('nba',saved,{},undefined,'other').jobs).toEqual([{ns:'inspect', item:sold}]);
    expect(applyCopyReplies(saved,[live])).toBe(saved);
    expect(applyCopyReplies(saved,[retired]).retirements).toEqual([]);
    expect(applyLookups(saved,[sold],[missing])).toBe(saved);
    for (const row of [missing,retired]) {
      expect(applyLookups(gone,[sold],[row]).retirements).toEqual([]);
      expect(applyLookups(gone,[old],[row])).toBe(gone);
      expect(applyLookups(gone,[{...sold,reason:'sbc'}],[row])).toBe(gone);
    }
  });

  let stop: (() => void) | undefined;
  afterEach(() => {
    stop?.();
    stop = undefined;
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  type Packet = { op:string; copies:CopyRequest[]; sport:string; namespace:string };
  async function run(initial: UtState, answer: (body:Packet) => ReceiptResult[] | null) {
    // No real network or local storage. Use real signing with a transient
    // in-memory identity and echo that event's public actor.
    await Promise.all([printedEligibility('nba'), numberedEligibility('nba')]);
    vi.useFakeTimers({toFake:['setTimeout','clearTimeout','Date']});
    vi.stubGlobal('document', Object.assign(new EventTarget(), {visibilityState:'visible'}));
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('navigator', {onLine:true});
    let snapshot = initial;
    const packets:Packet[] = [];
    vi.stubGlobal('fetch', async (_:string, init:RequestInit) => {
      const {event} = JSON.parse(String(init.body));
      const body = JSON.parse(event.content) as Packet;
      packets.push(body);
      const rows = answer(body);
      if (rows === null) return new Response('{}',{status:503});
      const response = body.op === 'lookup' ? { actor:event.pubkey, namespace:body.namespace,sport:body.sport,lookups:rows } : {copies:rows};
      return new Response(JSON.stringify(response));
    });
    stop = startNumberedSync('nba', () => snapshot, write => {
      const next = write(snapshot);
      if (snapshot === next) return;
      snapshot = next;
      window.dispatchEvent(new Event('ps:progress-changed'));
    });
    return {packets, read: () => snapshot, update: (ut:UtState) => {
      snapshot = ut;
      window.dispatchEvent(new Event('ps:progress-changed'));
    }};
  }
  it('retries a failed signed lookup, then retires the recovered issue exactly once',async () => {
    let online = false;
    const queued = await run(gone, body => !online ? null : [{
      ...live, mint:{...mint,namespace:body.namespace}, retired:body.op==='copies',
    }]);
    await vi.advanceTimersByTimeAsync(1800);
    expect(queued.read()).toBe(gone);
    expect(queued.packets.map(p=>p.op)).toEqual(['lookup']);
    expect(queued.packets[0].copies).toEqual([{uid:old.uid,cardId:old.cardId,level:2}]);
    online = true;
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(2400);
    expect(queued.packets.map(p=>p.op)).toEqual(['lookup','lookup','copies']);
    expect(queued.packets[2].copies).toEqual([sold]);
    expect(queued.read().retirements).toEqual([]);
  });
  it('batches checks, remembers explicit misses and rechecks a later removal without ever issuing it',async () => {
    const owned = Array.from({length:26},(_,i)=>({...old,uid:'legacy-'+i}));
    const queued = await run({...held,owned}, body => body.copies.map(({uid,cardId})=>({uid,cardId,found:false})));
    await vi.advanceTimersByTimeAsync(3500);
    expect(queued.packets.map(p=>p.copies.length)).toEqual([25,1]);
    window.dispatchEvent(new Event('focus'));
    await vi.advanceTimersByTimeAsync(62000);
    expect(queued.packets).toHaveLength(2);
    queued.update(removeCards(queued.read(), [owned[0].uid], 'sbc'));
    await vi.advanceTimersByTimeAsync(3500);
    expect(queued.packets.map(p=>p.op)).toEqual(['lookup','lookup','lookup']);
    expect(queued.read().retirements).toEqual([]);
    expect(queued.read().owned).toEqual(owned.slice(1));
  });

  it('prioritizes current numbering and lets a new issue through during a failed lookup', async () => {
    const fresh = {...old,uid:'new-issue',cardId:'nba:season:1960:chambwi01:GSW',level:5};
    const queued = await run({...held,owned:[old,fresh]}, body => body.op === 'lookup' ? null :
      body.copies.map(({uid,cardId}) => ({...live,uid,cardId,mint:{...mint,namespace:body.namespace}})));
    await vi.advanceTimersByTimeAsync(1800);
    expect(queued.packets.map(p => p.op)).toEqual(['copies','lookup']);
    expect(queued.packets[0].copies[0].uid).toBe(fresh.uid);
    const newCopy = {...fresh,uid:'second-new-issue'};
    queued.update({...queued.read(),owned:[...queued.read().owned,newCopy]});
    await vi.advanceTimersByTimeAsync(1800);
    expect(queued.packets.map(p => p.op)).toEqual(['copies','lookup','copies']);
    expect(queued.packets[2].copies[0].uid).toBe(newCopy.uid);
    expect(queued.read().owned[0]).toEqual(old);
    expect(queued.read().owned[2].mint?.serial).toBe(mint.serial);
  });
  it('does not look up a below-threshold club or a saved issue', async () => {
    const queued = await run({...held,owned:[{...old,level:1},{...old,uid:'another',mint}]}, () => []);
    await vi.advanceTimersByTimeAsync(62000);
    expect(queued.packets).toHaveLength(0);
  });
});

// Codex (OpenAI) · preserve issue identity while the active count falls.
import { describe, it, expect } from 'vitest';
import { firstLevel } from '../../supabase/functions/card-registry/eligibility';
import { applyCopyReplies, copyQueue, numberedEligibility, printedEligibility } from './numbered-sync';
import { readCounts, readReplies, type CopyReply } from './registry';
import { freshUt, migrateUt } from './state';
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
    expect(copyQueue('nba', legacy, await printedEligibility('nba'), await numberedEligibility('nba'), '').jobs).toHaveLength(1);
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

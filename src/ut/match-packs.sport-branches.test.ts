// Codex (OpenAI). Runs against each game's real pool, using seeded draws only.
import { SPORT } from '../engine/sport';
import { testOpening } from '../admin/pack-preview';
import { buysLeft, isLimitedPack, recordBuy } from './content-packs';
import { freshUt, migrateUt } from './state';
import { openPack, packDefs, packName, quickSellValue, knownPack, ownedCardIds, goldsOf } from './packs';
import { getPool, type Pool } from './pool';
import { MATCH_PACKS, type MatchPack } from './match-packs';
import { standoutProgram } from './standouts';
import { specialOdds } from './pull-log';
import { fcToDisplay } from './fc-scale';
import { holoId, parseVariant } from './variants';

const week = '2026-W44';
const roles = {
  nba: ['PG,SG PRD 78', 'SF PRD 78', 'PF,C IND 82'],
  nfl: ['DE,DT BSH 78', 'LB TAK 78', 'CB,S ZCV 78', 'DE,DT BSH 82', 'LB TAK 82', 'CB,S ZCV 82'],
  soccer: ['GK REF 78', 'FB DEF 78', 'DM DEF 78', 'CB DEF 82'],
}[SPORT];
const defs = packDefs(SPORT);
let pool: Pool;

describe('Game Changers · ' + SPORT, () => {
  beforeAll(async () => { pool = await getPool(); }, 120000);
  it('keeps the registered chase exclusive and declares every local outcome', () => {
    expect(defs.spotlight.slots.reduce((s, o) => s + (o.goat ?? 0), 0)).toBe(0.0005);
    expect(defs.primetime.slots[0]).toEqual({ standout: 0.97, promo: 0.03 });
    expect(defs.primetime.slots.slice(1)).toEqual([{ g86: 1 }, ...Array({ nba: 4, nfl: 10, soccer: 7 }[SPORT]).fill({ g82: 1 })]);
    expect(defs.lockdown.slots).toEqual(roles.map(r => ({ ['g' + r.split(' ')[2]]: 1 })));
    expect(specialOdds(defs.primetime)).toBe(1);
    expect(specialOdds(defs.lockdown)).toBe(0);
    expect(() => openPack(pool, 'spotlight', 'local')).toThrow(/registry/);
    expect(() => openPack(pool, 'admin-goat', 'local')).toThrow(/registry/);
  });
  it('keeps exact roles, skill floors, player variety and price targets across openings', () => {
    const runs = 512;
    let hot = 0, holo = 0;
    for (const kind of MATCH_PACKS) {
      const def = defs[kind];
      let total = 0;
      for (let i = 0; i < runs; i++) {
        const cards = openPack(pool, kind, 'price/' + i, week);
        expect(cards).toHaveLength(def.slots.length);
        expect(new Set(cards.map(c => c.line.pid)).size).toBe(cards.length);
        if (kind === 'lockdown') {
          expect(cards.every((c, j) => {
            const [positions, key, floor] = roles[j].split(' ');
            return positions.split(',').includes(c.line.pos[0]) && c.attrs[key] >= 80 &&
              c.tier === 'gold' && c.ovr >= fcToDisplay(Number(floor), SPORT);
          })).toBe(true);
        } else {
          const [special, ...golds] = cards;
          expect(['standout', 'promo']).toContain(special.tier);
          if (special.line.holo) holo++;
          if (special.tier === 'promo') hot++;
          expect(golds.every((c, j) => c.tier === 'gold' && c.ovr >= fcToDisplay(j === 0 ? 86 : 82, SPORT))).toBe(true);
        }
        total += cards.reduce((s, c) => s + quickSellValue(c), 0);
      }
      expect(total / (runs * def.price)).toBeGreaterThan(0.45);
      expect(total / (runs * def.price)).toBeLessThan(0.60);
    }
    for (const [count, odds] of [[hot, 0.03], [holo, 0.05]]) {
      expect(count).toBeGreaterThan(0);
      expect(Math.abs(count - runs * odds)).toBeLessThan(4 * Math.sqrt(runs * odds * (1 - odds)));
    }
  }, 60000);

  it('uses unowned Standouts, succeeds for a completed collection and fails closed on missing supply', () => {
    const program = standoutProgram(pool, week);
    const nearlyFull = ownedCardIds(program.cards.slice(1).map(c => ({ cardId: holoId(c.line.id) })));
    for (let i = 0; i < 24; i++) {
      const [first] = openPack(pool, 'primetime', 'missing/' + i, week, { owned: nearlyFull });
      if (first.tier === 'standout') expect(parseVariant(first.line.id)?.base ?? first.line.id).toBe(program.featured.line.id);
    }
    const owned = new Set(goldsOf(pool).map(c => c.line.id));
    for (const kind of MATCH_PACKS) {
      const cards = openPack(pool, kind, 'complete', week, { owned });
      expect(new Set(cards.map(c => c.line.pid)).size).toBe(defs[kind].slots.length);
    }
    const missing = { ...pool, buckets: { ...pool.buckets, gold: {} } };
    expect(() => openPack(missing, 'lockdown', 'empty', week)).toThrow(/complete player pool/);
    expect(() => openPack(missing, 'primetime', 'empty', week)).toThrow(/complete player pool/);
  });
  it('resets separate limits at day and week boundaries after saving', () => {
    const monday = '2026-11-02';
    const at = Date.parse(monday + 'T15:00:00Z');
    let ut = freshUt();
    for (const k of MATCH_PACKS) {
      expect(isLimitedPack(k)).toBe(true);
      expect(buysLeft(ut, k, monday, at)).toBe(1);
      ut = migrateUt(JSON.parse(JSON.stringify(recordBuy(ut, k, monday, at))));
      expect(buysLeft(ut, k, monday, at)).toBe(0);
    }
    const left = (k: MatchPack, date: string) => buysLeft(ut, k, date, Date.parse(date + 'T15:00:00Z'));
    expect(left('lockdown', '2026-11-03')).toBe(1);
    expect(left('primetime', '2026-11-03')).toBe(0);
    expect(left('primetime', '2026-11-09')).toBe(1);
    expect(buysLeft(ut, 'standout', monday, at)).toBe(1);
    expect(buysLeft(ut, 'elite', monday, at)).toBe(2);
  });
  it('previews the exact store recipes in a throwaway namespace', () => {
    for (const kind of MATCH_PACKS) {
      const preview = testOpening(pool, { kind }, 'sample');
      expect(knownPack(SPORT, kind)).toBe(true);
      expect(preview.title).toBe(packName(SPORT, kind));
      expect(preview.cards.map(c => c.rc.line.id)).toEqual(openPack(pool, kind, 'preview/sample').map(c => c.line.id));
      expect(preview.cards.every(c => c.uid.startsWith('preview/sample/'))).toBe(true);
    }
  });
});

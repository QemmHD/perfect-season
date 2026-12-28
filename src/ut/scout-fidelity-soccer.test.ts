// Codex (OpenAI). One real catalog per sport, through the actual converters.
// Named soccer so the soccer-only CI filter also exercises its dedicated cases.
import { beforeAll, describe, expect, it } from 'vitest';
import { SPORT } from '../engine/sport';
import { loadCards } from './cards';
import { rateCard, NBA_ATTRS } from './rate';
import { cardToHooper } from './teams';
import { gradeAt, roleFit } from './role-fit';
import { matchGrade, scoutHoops } from './scouting';
import { applyEvos } from './evolutions';
import type { CardLine } from './types';

let cards: CardLine[];
beforeAll(async () => { cards = (await loadCards(SPORT)).lines; }, 60000);
function find(name: string, year: number, kind = 'season') {
  return cards.find(c => c.name === name && c.season === year && c.kind === kind)!;
}
describe.runIf(SPORT === 'nba')('court positions', () => {
  it('retains the same measured skills and badges at every listed spot from rookie level through level five', () => {
    const issues: string[] = [];
    let total = 0, fitChanges = 0;
    for (const [i, line] of cards.entries()) {
      if (line.pos.length === 1) continue;
      // Full level-one population. Include all special editions plus a
      // deterministic sample of other seasons at higher levels on CI.
      const levels = i % 29 === 0 || line.kind !== 'season' ? [1,2,3,4,5] : [1];
      for (const level of levels) {
        const own = rateCard(line, level);
        for (const spot of line.pos.slice(1)) {
          total++;
          const placed = rateCard(line, level, spot);
          const fit = gradeAt(own, spot);
          if (fit !== matchGrade(own)) fitChanges++;
          if (placed.pos !== spot || placed.line !== line || placed.ovr !== own.ovr ||
            placed.tier !== own.tier || placed.rawOvr !== own.rawOvr || fit !== matchGrade(placed) ||
            JSON.stringify(placed.attrs) !== JSON.stringify(own.attrs) ||
            JSON.stringify(placed.key) !== JSON.stringify(own.key) ||
            placed.abil.join() !== own.abil.join()) issues.push(line.id);
        }
      }
    }
    expect(total).toBeGreaterThan(9000);
    expect(fitChanges).toBeGreaterThan(100);
    expect(issues).toEqual([]);
  },60000);

  it('preserves actual on-court skills through a role change, including a levelled evolution', () => {
    const line = find('DeMar DeRozan', 2014);
    const current = rateCard(line);
    expect(current.attrs.HND).toBe(91);
    expect(line.pos).toContain('PF');
    const variant = { ...line, id: 'evo~specialist~' + line.id, evo:['specialist'], variantOf:line };
    for (const c of [line, variant]) for (const level of [1,5]) {
      const base = rateCard(c, level);
      if (c === variant) expect(base.attrs).toEqual(applyEvos(rateCard(line, level), ['specialist']).attrs);
      const player = cardToHooper(c, level, 'PF');
      expect(player.pos).toBe('PF');
      expect(player.ovr).toBe(roleFit(base, 'PF'));
      expect(player.abil).toEqual(base.abil);
      for (const [k,field] of NBA_ATTRS) expect(player[field]).toBe(base.attrs[k]);
    }
  });

  it('tempers a low-volume standing dunk estimate only if supporting evidence is missing', () => {
    const c = find('Loren Woods', 2002);
    const probe = { ...rateCard(c).attrs, SDK:96 };
    expect(scoutHoops(c,probe).SDK).toBeLessThan(90);
    expect(scoutHoops({ ...c, stats:{ ...c.stats, rim:null } }, probe).SDK).toBe(96);
    expect(scoutHoops({ ...c, stats:{ ...c.stats, rim:0.82 } }, probe).SDK).toBe(96);
    expect(scoutHoops({ ...c, ratingReference:{ ...c.ratingReference!, attrs:{ SDK:96 } } }, probe).SDK).toBe(96);
  });
});

describe.runIf(SPORT === 'nfl')('one-back offense', () => {
  it('keeps an elite lead blocker distinct from a featured runner', () => {
    const neal = rateCard(find('Lorenzo Neal',2005));
    const henry = rateCard(find('Derrick Henry',2020));
    expect(neal.ovr).toBe(59);
    expect(matchGrade(neal)).toBeGreaterThanOrEqual(90);
    expect(roleFit(neal,'RB')).toBeLessThan(75);
    expect(roleFit(henry,'RB')).toBe(matchGrade(henry));
    expect(roleFit(henry,'RB')).toBeGreaterThan(roleFit(neal,'RB'));
  });

  it('improves the blocking specialty before trucking on a low-carry promo', () => {
    const base = rateCard(find('Kyle Juszczyk',2023));
    const special = rateCard(find('Kyle Juszczyk',2023,'promo'));
    expect(special.ovr).toBe(94);
    expect(special.attrs.RBK).toBeGreaterThan(base.attrs.RBK + 10);
    expect(special.attrs.IBL).toBeGreaterThan(base.attrs.IBL + 10);
    expect(special.attrs.TRK).toBeLessThan(99);
    expect(matchGrade(special)).toBeGreaterThanOrEqual(90);
  });
});

describe.runIf(SPORT === 'soccer')('pitch specialists', () => {
  it('scores wing suitability on actual skills without mutating a secondary position', () => {
    const card = rateCard(find('Ricardo Rodríguez',2023));
    expect(card.line.pos).toContain('W');
    expect(roleFit(card,'CB')).toBe(card.ovr);
    expect(roleFit(card,'W')).toBeLessThan(65);
    expect(gradeAt(card,'W')).toBe(card.ovr);
    expect(rateCard(card.line, 1, 'W').attrs).toEqual(card.attrs);
  });

  it('separates award-winning shot stopping from team concession rates', () => {
    const player = find('Gianluigi Donnarumma',2025);
    const c = rateCard(player);
    expect(c.ovr).toBe(79);
    expect(c.attrs.REF).toBeGreaterThanOrEqual(90);
    expect(c.attrs.DIV).toBeGreaterThanOrEqual(90);
    expect(c.attrs.KIC).toBeLessThan(80);
    expect(rateCard(player,5).attrs.REF).toBe(c.attrs.REF+4);
    expect(rateCard(find('Gianluigi Donnarumma',2024)).attrs.REF).toBeLessThan(c.attrs.REF);
  });
});

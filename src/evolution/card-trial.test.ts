// Codex (OpenAI) · Astra, trial slots and possession hand-off.
import { describe, it, expect } from 'vitest';
import { trialFootball, trialFive, cardTrial } from './card-trial';
import { SPOTS } from '../game/hoops2/ratings';
import type { Hooper } from '../game/hoops2/types';
import { newPossession } from '../game/hoops2/engine';
import { practiceStart } from '../game/hoops2/game';
import { depth, offenseOf, defenseOf } from '../game/football2/squad';
import type { Lineup } from '../engine/types';
import type { RatedCard } from '../ut/types';

describe('local camp trials', () => {
  const starters = SPOTS.map((pos, i) => ({ pos, id: String(i), hnd: 65, thr: 76 }) as Hooper);
  it.each(SPOTS)('hands over to the %s without crowding the old spot', (pos) => {
    const hero = { ...starters[0], pos, id: 'trial', thr: 104, mid: 95, spd: 83 };
    const five = trialFive(starters, hero);
    const p = newPossession(five, starters, [], () => 0.34);
    practiceStart(p, 'shoot', hero.id);
    expect(p.bodies[p.handler!].p).toBe(hero);
    expect(p.bodies[5 + p.handler!].mark).toBe(p.handler);
    expect(new Set(p.bodies.map((b) => b.cx + ':' + b.cz)).size).toBe(10);
    expect(starters.every((p) => p.id !== 'trial')).toBe(true);
  });
  it('uses the point guard for ordinary camp and safely handles an obsolete lead', () => {
    for (const id of [undefined, 'removed']) {
      const p = newPossession(starters, starters, [], () => 0.32);
      practiceStart(p, 'pass', id);
      expect(p.handler).toBe(0);
      expect(p.scheme).toBe('trap');
    }
  });
  it.each(['QB', 'RB', 'WR', 'TE', 'OT', 'OG', 'C', 'K', 'DE', 'DT', 'LB', 'CB', 'S'])(
    'plays the %s once on the right side',
    (pos) => {
      const base = {} as Lineup;
      const us = offenseOf(base, () => null, 'us');
      const them = defenseOf(base, () => null, 'them');
      const hero = depth(pos, 0.96, 'trial', 'special');
      const { offense, rivalDefense } = trialFootball(us, them, hero);
      const plan = cardTrial({ pos, line: { sport: 'nfl' } } as RatedCard);
      const count = (unit: typeof us | typeof them) =>
        Object.values(unit)
          .flat()
          .filter((p) => p === hero).length;
      expect(count(offense)).toBe(plan.versus ? 0 : 1);
      expect(count(rivalDefense)).toBe(plan.versus ? 1 : 0);
      expect(plan.drills.length).toBeGreaterThan(0);
      expect(plan.drills.includes('kick')).toBe(pos === 'K');
    }
  );
});

// Codex (OpenAI) · an opponent, cup or season may use another shape on the same phone.
import { describe, expect, it } from 'vitest';
import { FORMATIONS, SOCCER_FORMATIONS, SOCCER_LINKS, rateSquad, setSoccerFormation, soccerFormationNow } from './squad';
import type { RatedCard } from './types';

describe('soccer formation on a single rating', () => {
  it('rates all 16 pairings without changing the club’s formation or chemistry', () => {
    const previous = soccerFormationNow();
    try {
      for (const own of FORMATIONS) {
        setSoccerFormation(own);
        for (const away of FORMATIONS) {
          const xi = Object.fromEntries(SOCCER_FORMATIONS[away].map((s, i) =>
            [s.id, { line: { sport: 'soccer', fr: 'BAR', season: 2015 }, ovr: 78+i } as RatedCard]
          ));
          const before = rateSquad('soccer', xi);
          const calc = rateSquad('soccer', xi, away);
          expect(calc.filled).toBe(11);
          expect(calc.complete).toBe(true);
          expect(calc.base).toBe(83);
          expect(calc.chem).toBe(100);
          expect(calc.links.map(l => [l.a,l.b])).toEqual(SOCCER_LINKS[away]);
          expect(soccerFormationNow()).toBe(own);
          expect(rateSquad('soccer', xi)).toEqual(before);
          if (own === away) expect(calc).toEqual(before);
        }
      }
    } finally { setSoccerFormation(previous); }
  });
});

// Codex (OpenAI). No trial can put an outfielder in goal or silently drop a
// player when the scenario changes. Exercise actual match bodies on both sides.
import { describe, it, expect } from 'vitest';
import { squadFor } from '../game/soccer2/squads.test-util';
import { setupAttack } from '../game/soccer2/engine';
import type { Scenario, SoccerPos } from '../game/soccer2/types';
import { trialPitch } from './card-trial';
describe('soccer card trial', () => {
  const own = squadFor('camp', 79),
    rival = squadFor('rival', 77);
  const original = JSON.stringify([own, rival]);
  const positions: SoccerPos[] = ['ST', 'W', 'AM', 'CM', 'DM', 'CB', 'FB', 'GK'];
  it.each(positions)('has one %s card on every applicable attack', (pos) => {
    const hero = { ...own.fwd[0], id: 'trial', pos, keeper: pos === 'GK' };
    const defense = ['DM', 'CB', 'FB'].includes(pos);
    const attacks: Scenario[] = defense
      ? ['wide', 'build', 'counter']
      : ['wide', 'counter', 'corner', 'penalty', 'freekick', 'build'];
    for (const kind of attacks) {
      const attack = setupAttack(kind, own, rival, 'test:' + kind);
      trialPitch(attack, hero);
      const actors = attack.bodies.filter((b) => b.p === hero);
      expect(actors).toHaveLength(1);
      expect(actors[0].role).toBe(hero.keeper ? 'gk' : defense ? 'def' : 'att');
      if (actors[0].side === 'A') expect(attack.bodies[attack.taker ?? attack.ctrl].p).toBe(hero);
      expect(JSON.stringify([own, rival])).toEqual(original);
    }
  });
});

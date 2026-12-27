// Codex (OpenAI) · drive pairing, defense accounting and the soccer shootout gate.
import { describe, expect, it } from 'vitest';
import { advanceStop, canDefend, coachFrom, emptyStops, stopPoints } from './series';
import { settleInputs, wireOf } from '../progress';
const scores = { G: 1, S: 0, FF: 0 };
const auto = { score: 2, drive: 3, ends: ['G','G','S'], done: true };

describe('defending a solo fixture', () => {
  it('accepts only the next complete attack, once', () => {
    const empty = emptyStops();
    const playing = { score: 0, drive: 1, ends: ['S'], done: false };
    expect(canDefend(empty, empty, 3)).toBe(false);
    expect(canDefend(empty, playing, 3)).toBe(true);
    expect(canDefend(empty, { ...playing, ends: [] }, 3)).toBe(false);
    expect(canDefend(empty, { ...playing, forfeit: true }, 3)).toBe(false);
    expect(canDefend(empty, auto, 3)).toBe(false);
    const turn = advanceStop(empty, 'S', 3, scores);
    expect(canDefend(turn, playing, 3)).toBe(false);
    expect(empty).toEqual(emptyStops());
    expect(turn.score).toBe(0);
  });
  it('has no forfeit, inherited or fake marks', () => {
    const state = emptyStops();
    for (const bad of ['constructor', '__proto__', 'toString', '', 'FF', '3', 'X']) {
      expect(stopPoints(scores,bad)).toBeNull();
      expect(advanceStop(state,bad,3,scores)).toBe(state);
    }
  });
  it('keeps the local defense recap out of signed progress', () => {
    expect(wireOf({ ...auto, defended: 2 })).not.toHaveProperty('defended');
  });
  it('preserves stops and conceded points on a mid-game coach handover', () => {
    const early = advanceStop(emptyStops(), 'S', 3, scores);
    const result = coachFrom(early, auto, 3, scores);
    expect(result).toEqual({ score:1, drive:3, plays:3, ends:['S','G','S'], done:true });
    expect(advanceStop(result, 'G', 3, scores)).toBe(result);
    expect(early.ends).toEqual(['S']);
    expect(auto.ends[0]).toBe('G');
  });
  it('keeps the end of a tied match open for penalties', () => {
    const match = { mine: auto, rivalLive: null, forfeit: null, watchFF: false, online: false, taken:null, takeover:null, soccer:true };
    const pending = settleInputs({...match, ai: null});
    expect(pending.level).toBe(false);
    expect(pending.final).toBeNull();
    const tie = settleInputs({...match, ai:auto});
    expect(tie.level).toBe(true);
    expect(tie.final).toBeNull();
    expect(settleInputs({...match, ai:auto, pens:{ us:5,them:4,won:true }}).final).toEqual([auto,auto]);
  });
});

import { describe, expect, it } from 'vitest';
import { MatchClock, clearWait, type WaitInput } from './match-wait';
import { settleInputs, wireOf, type Progress } from './progress';

const mid: Progress = { score: 7, drive: 1, ends: ['TD'], plays: 2, done: false };
const finished: Progress = { score: 10, drive: 3, ends: ['TD', 'FG', 'PUNT'], plays: 8, done: true };
const home: Progress = { ...finished, score: 14, ends: ['TD', 'DOWNS', 'TD'] };
const state: WaitInput = { done: true, taken: false, gone: false, rival: mid };
const online = { online: true, soccer: false, watchFF: false, forfeit: null } as const;

function clock(input: WaitInput = state) {
  const timer = new MatchClock();
  let now = 0;
  const step = (at: number, r = input, healthy = true, visible = true) => {
    while (now < at - 1000) {
      now += 1000;
      timer.check(now, r, visible, healthy);
    }
    now = at;
    return timer.check(now, r, visible, healthy);
  };
  step(0);
  return { step, timer };
}

describe('head-to-head wait and recovery', () => {
  it('keeps the no-play, no-start and gone timeouts and resets on a play within a drive', () => {
    const { step } = clock();
    expect(step(59999)).toMatchObject({ takeOver: false, deadline: 60000 });
    const next = { ...state, rival: { ...mid, plays: 3 } };
    expect(step(60000, next)).toMatchObject({ takeOver: false, deadline: 120000 });
    expect(step(120000, next).takeOver).toBe(true);
    const early = clock({ ...state, rival: null });
    expect(early.step(119999).takeOver).toBe(false);
    expect(early.step(120000).takeOver).toBe(true);
    const gone = clock({ ...state, done: false, gone: true });
    expect(gone.step(24999).takeOver).toBe(false);
    expect(gone.step(25000).takeOver).toBe(true);
  });

  it('does not replace a stored result arriving after both deadlines expired while hidden', () => {
    const { step } = clock({ ...state, gone: true });
    expect(step(24000).takeOver).toBe(false);
    expect(step(130000, state, true, false).takeOver).toBe(false);
    expect(step(130100, state)).toMatchObject({ takeOver: false, reconnecting: true });
    expect(step(149000, state).takeOver).toBe(false);
    expect(step(149100, { ...state, rival: finished })).toEqual(clearWait);
    const ours = settleInputs({ ...online, mine: home, rivalLive: wireOf(finished) });
    const theirs = settleInputs({ ...online, mine: finished, rivalLive: wireOf(home) });
    expect(ours.final?.map(r => r.score)).toEqual([14, 10]);
    expect(theirs.final?.map(r => r.score)).toEqual([10, 14]);
  });

  it('protects a frozen phone even without a visibility event, then resumes a genuine timeout', () => {
    const { timer } = clock();
    for (let t = 90000; t < 110000; t += 1000) {
      expect(timer.check(t, state, true, true)).toMatchObject({ takeOver: false, reconnecting: true });
    }
    expect(timer.check(110000, state, true, true).takeOver).toBe(true);
  });

  it('a local outage cannot award a result and a recovered connection gets a fresh grace period', () => {
    const { step } = clock();
    expect(step(100, state, false).reconnecting).toBe(true);
    expect(step(120099, state, false).canLeave).toBe(false);
    expect(step(120100, state, false)).toMatchObject({ reconnecting: true, takeOver: false, canLeave: true });
    expect(step(120200)).toMatchObject({ reconnecting: true, takeOver: false, canLeave: false });
    expect(step(139000, { ...state, rival: finished })).toEqual(clearWait);
    const stillPlaying = clock({ ...state, done: false });
    expect(stillPlaying.step(300000, { ...state, done: false }, false).canLeave).toBe(false);
  });

  it('the phone taken over can accept a loss only if the other side vanishes or stalls', () => {
    const taken = { ...state, taken: true, done: false };
    const { step } = clock(taken);
    expect(step(59999)).toEqual(clearWait);
    expect(step(60000)).toEqual({ ...clearWait, canLeave: true });
    expect(step(61000, { ...taken, rival: { ...mid, plays: 4 } })).toEqual(clearWait);
    expect(step(61100, { ...taken, gone: true }).canLeave).toBe(false);
    expect(step(86100, { ...taken, gone: true })).toEqual({ ...clearWait, canLeave: true });
    expect(step(86200, { ...taken, gone: true, rival: home })).toEqual(clearWait);
    const away = settleInputs({ ...online, mine: mid, taken: finished, rivalLive: wireOf(home) });
    const other = settleInputs({ ...online, mine: home, takeover: finished, rivalLive: wireOf(mid) });
    expect(away.final?.map(p => p.score)).toEqual([10, 14]);
    expect(other.final?.map(p => p.score)).toEqual([14, 10]);
    expect(settleInputs({ ...online, mine: mid, taken: finished, rivalLive: null }).final).toBeNull();
  });
});

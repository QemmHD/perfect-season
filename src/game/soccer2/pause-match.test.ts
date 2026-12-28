import { describe, expect, it } from 'vitest';
import { canPauseMatch, PausableTimers } from './timers';

describe('regulation submission and penalties', () => {
  it('allows the same pause action from the live button and on hide until the last manual kick settles', () => {
    expect(canPauseMatch('loading', false, null, false)).toBe(false);
    expect(canPauseMatch('live', false, null, false)).toBe(true);
    expect(canPauseMatch('after', false, null, false)).toBe(true);
    expect(canPauseMatch('after', true, null, false)).toBe(false);
    expect(canPauseMatch('final', true, null, false)).toBe(false);
    for (const ui of ['so-intro', 'so-kick', 'so-after']) {
      expect(canPauseMatch(ui, true, { done: false }, false)).toBe(true);
      expect(canPauseMatch(ui, true, { done: true }, false)).toBe(false);
      expect(canPauseMatch(ui, true, { done: false }, true)).toBe(false);
    }
    // Being scheduled for fixed penalties does not make normal attacks unpausable.
    expect(canPauseMatch('live', false, null, true)).toBe(true);
  });

  it('preserves the remaining time to the next penalty through repeated pauses and disposal', () => {
    let now = 0, steps = 0;
    const pending = new Map<number, () => void>();
    const timers = new PausableTimers(() => now, (fn, ms) => {
      pending.set(now + ms, fn);
      return now + ms;
    }, id => pending.delete(id));
    timers.later(() => steps++, 1900);
    now = 650;
    timers.pause();
    now += 21000;
    timers.pause();
    expect(pending.size).toBe(0);
    timers.resume();
    expect([...pending.keys()]).toEqual([now + 1250]);
    pending.get(now + 1250)!();
    expect(steps).toBe(1);
    pending.clear();
    timers.later(() => steps++, 1900);
    timers.pause();
    timers.dispose();
    timers.resume();
    expect(pending.size).toBe(0);
  });
});

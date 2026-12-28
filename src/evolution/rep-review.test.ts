import { describe, expect, it } from 'vitest';
import { reviewDrill } from './rep-review';
import type { Attempt } from './training';
const rep = (detail: Partial<Attempt>): Attempt => ({ success: false, detail: '', points: 0, ...detail });
describe('practice results', () => {
  it('distinguishes early and late shots without cancelling out errors or counting automatic finishes', () => {
    const reps = [-24, -31, -52, 35].map((offset) => rep({ offset }));
    const result = reviewDrill('shoot', [...reps, rep({ points: 2 }), rep({ points: 3, green: true, offset: 8 })]);
    expect(result.facts).toEqual([
      ['GREEN', '1/5'],
      ['AVG ERROR', '30 ms'],
      ['POINTS', '5'],
    ]);
    expect(result.tip).toContain('early 3');
    expect(
      reviewDrill(
        'shoot',
        reps.map((r) => ({ ...r, offset: 12 }))
      ).tip
    ).toContain('late');
    expect(
      reviewDrill(
        'shoot',
        reps.map((r) => ({ ...r, contest: 'heavy' }))
      ).tip
    ).toContain('defended');
  });
  it('keeps negative yardage in the mean, and the longest successful kick separate from misses', () => {
    expect(
      reviewDrill(
        'run',
        [-3, 12, 4, -1].map((yards) => rep({ yards }))
      ).facts
    ).toEqual([
      ['YDS / RUN', '3.0'],
      ['LONGEST', '12 yd'],
      ['NO GAIN', '2'],
    ]);
    expect(
      reviewDrill('kick', [rep({ success: true, distance: 48 }), rep({ distance: 55, kickSide: 'short' })]).facts[0][1]
    ).toBe('48 yd');
    expect(
      reviewDrill('throw', [
        rep({ miss: 'sack', yards: -7 }),
        rep({ success: true, yards: 25 }),
        rep({ miss: 'pick', yards: 9 }),
      ]).facts
    ).toEqual([
      ['PASS YDS', '25'],
      ['SACKS', '1'],
      ['PICKS', '1'],
    ]);
  });
  it('does not invent timing on zero-shot attempts', () => {
    expect(JSON.stringify(reviewDrill('break', [rep({})]))).not.toMatch(/NaN|0 ms|0\/0/);
  });
});

import { expect, it } from 'vitest';
import { defenseDifficulty, hoopsDefense, rivalHoopsDefense } from './difficulty';
it('uses selected defensive difficulty offline and the same highest setting online, including conflicting overrides', () => {
  expect(defenseDifficulty(false, 'rookie')).toBeLessThan(defenseDifficulty(false, 'pro'));
  expect(defenseDifficulty(false, 'pro')).toBeLessThan(defenseDifficulty(false, 'legend'));
  expect(defenseDifficulty(false, 'pro', 0.5)).toBe(0.5);
  for (const level of ['rookie', 'pro', 'legend'] as const)
    expect(defenseDifficulty(true, level, -0.5)).toBe(defenseDifficulty(false, 'legend'));
});

it('a solo Rookie cannot borrow the user’s timing help, and online takeover defense is always competitive', () => {
  const levels = [-0.5, 0, 0.5, 1];
  const resistance = levels.map((iq) => rivalHoopsDefense(false, iq));
  expect(resistance[0]).toBeGreaterThan(resistance[1]);
  expect(resistance[1]).toBeGreaterThan(resistance[3]);
  for (const iq of levels) {
    expect(rivalHoopsDefense(false, iq)).toBeGreaterThanOrEqual(0);
    expect(rivalHoopsDefense(true, iq)).toBe(1);
  }
});

it('preserves the full basketball ladder, including adaptive steps, and never eases online play', () => {
  expect(hoopsDefense(false, -0.5)).toBe(-0.5);
  expect(hoopsDefense(false, 1)).toBe(1);
  for (let i = -49; i <= 100; i++) {
    expect(hoopsDefense(false, i / 100)).toBeGreaterThan(hoopsDefense(false, (i - 1) / 100));
    expect(hoopsDefense(true, i / 100)).toBe(1);
  }
});

// Codex: the thumb's two screen axes must reach the field in either camera orientation.
import { describe, expect, it } from 'vitest';
import { audibleTo, CarryGate, callAllowed, runnerInput, screenRunInput } from './controls';
import { choices, newGame } from './drive';
import type { Defense, FbPlayer, Offense } from './types';
describe('football joystick mapping', () => {
  it('converts the keeper arrow on the turf to the same field direction at both pitches and pixel densities', () => {
    const at = { x: 26.3, y: 31.4 };
    for (const view of ['side', 'end'] as const) {
      for (const dpr of [1, 2, 3]) for (const sign of [-1, 1]) {
        const screenOf = (x: number, y: number) => view === 'side'
          ? { x: 15 * dpr * y, y: -15 * dpr * Math.sin(0.45) * x }
          : { x: 13 * dpr * x, y: -21 * dpr * y };
        const here = screenOf(at.x, at.y);
        const lane = screenOf(at.x + sign * 5.35, at.y + 3.6);
        const v = screenRunInput(lane.x - here.x, lane.y - here.y, view);
        for (const throttle of [0.31, 0.7, 1]) {
          const aim = runnerInput({ x: v.x * throttle, y: v.y * throttle }, at, view, { screenOf });
          expect(aim.x / aim.y).toBeCloseTo(sign * 5.35 / 3.6, 5);
          expect(Math.hypot(aim.x, aim.y)).toBeCloseTo(throttle, 5);
        }
      }
    }
  });
  it('keeps exact throttle, braking, pure axes and safe fallback before a lens exists', () => {
    const at = { x: 30, y: 20 };
    const skew = { screenOf: (x: number, y: number) => ({ x: 7 * x + y, y: -17 * y }) };
    for (const v of [{ x: 0, y: 0 }, { x: -1, y: 0 }, { x: 0, y: -0.2 }, { x: 0, y: 1 }])
      expect(runnerInput(v, at, 'end', skew)).toEqual(v);
    const diag = { x: -0.3, y: 0.5 };
    expect(runnerInput(diag, at, 'end', { screenOf: () => null })).toEqual(diag);
    expect(runnerInput(diag, at, 'end', { screenOf: () => at })).toEqual(diag);
  });
  it.each([
    ['end', 0, -1, 0, 1],
    ['end', 0, 1, 0, -1],
    ['end', 1, 0, 1, 0],
    ['end', -1, 0, -1, 0],
    ['side', 1, 0, 0, 1],
    ['side', -1, 0, 0, -1],
    ['side', 0, -1, 1, 0],
    ['side', 0, 1, -1, 0]
  ] as const)('%s view maps screen (%s,%s) to field (%s,%s)', (view, x, y, fx, fy) => {
    const v = screenRunInput(x, y, view);
    expect(v.x).toBeCloseTo(fx);
    expect(v.y).toBeCloseTo(fy);
  });
  it('keeps center/jitter still, retains partial pressure and caps diagonal speed', () => {
    expect(screenRunInput(0, 0.08, 'end')).toEqual({ x: 0, y: 0 });
    const partial = screenRunInput(0, -0.5, 'end');
    expect(partial.y).toBeGreaterThan(0.3);
    expect(partial.y).toBeLessThan(0.6);
    const diagonal = screenRunInput(1, -1, 'end');
    expect(Math.hypot(diagonal.x, diagonal.y)).toBeCloseTo(1);
    expect(screenRunInput(NaN, 1, 'end')).toEqual({ x: 0, y: 0 });
  });
});

// Claude (nfl-1): the momentum carry. The engine takes null as "nobody is steering this carrier".
describe('the momentum carry gate', () => {
  const up = { x: 0, y: 1 },
    backLeft = { x: -0.7, y: -0.7 };
  it('lets an untouched new carrier run on his momentum, and gives a touched one the stick', () => {
    const g = new CarryGate();
    expect(g.input(null, false, null)).toEqual({ x: 0, y: 0 });
    expect(g.input(7, false, null)).toBeNull();
    expect(g.input(7, false, null)).toBeNull();
    g.touch();
    expect(g.input(7, false, { x: 0, y: 0 })).toEqual({ x: 0, y: 0 });
    expect(g.input(7, false, up)).toEqual(up);
    // touched, then let go: a brake, never the momentum again for this carrier
    expect(g.input(7, false, null)).toEqual({ x: 0, y: 0 });
  });
  it('counts a stick held upfield at the change at once, and any deflection on a designed handoff', () => {
    const g = new CarryGate();
    expect(g.input(3, false, { x: 0.5, y: 0.6 })).toEqual({ x: 0.5, y: 0.6 });
    g.reset();
    expect(g.input(4, true, backLeft)).toEqual(backLeft);
    g.reset();
    // 0.3 of its length upfield is the line
    expect(g.input(5, false, { x: 0.95, y: 0.3 })).toEqual({ x: 0.95, y: 0.3 });
    g.reset();
    expect(g.input(5, false, { x: 0.96, y: 0.28 })).toBeNull();
  });
  it('honors an in-flight change of direction without a second touch', () => {
    const g = new CarryGate();
    const right = { x: 1, y: 0 };
    for (const from of [{ x: 0, y: 0 }, backLeft, up]) {
      g.reset();
      g.touch();
      g.input(null, false, from);
      g.input(null, false, right, true);
      expect(g.input(7, false, right)).toEqual(right);
      expect(g.input(7, false, null)).toEqual({ x: 0, y: 0 });
      expect(g.input(8, false, right)).toBeNull();
    }
  });
  it('filters a returning QB thumb, jitter and release while carrying a pass', () => {
    for (const atCatch of [backLeft, { x: -0.5, y: -0.6 }, { x: -0.2, y: -0.2 }, { x: 0, y: 0 }, null]) {
      const g = new CarryGate();
      g.touch();
      g.input(null, false, backLeft);
      g.input(null, false, atCatch, true);
      expect(g.input(7, false, atCatch)).toBeNull();
    }
  });
  it('keeps fine analog movement at the handoff after resting at center', () => {
    const g = new CarryGate();
    g.touch();
    expect(g.input(6, true, { x: 0, y: 0 })).toBeNull();
    const ease = { x: 0.05, y: 0.11 };
    expect(g.input(6, true, ease)).toEqual(ease);
  });
  it('ignores a stick held back-left at the catch until it moves a quarter of the way or is touched again', () => {
    const g = new CarryGate();
    expect(g.input(2, false, backLeft)).toBeNull();
    expect(g.input(2, false, { x: -0.6, y: -0.6 })).toBeNull();
    expect(g.input(2, false, { x: -0.7, y: -0.4 })).toEqual({ x: -0.7, y: -0.4 });
    g.reset();
    expect(g.input(2, false, backLeft)).toBeNull();
    g.touch();
    expect(g.input(2, false, backLeft)).toEqual(backLeft);
  });
  it('treats a centred held stick at the change as untouched (a resting thumb never brakes the catch)', () => {
    const g = new CarryGate();
    expect(g.input(6, true, { x: 0, y: 0 })).toBeNull();
    expect(g.input(6, true, { x: 0, y: 0.3 })).toEqual({ x: 0, y: 0.3 });
  });
  it('steers at once with a touch made while the ball is in the air, whatever its direction', () => {
    const right = { x: 1, y: 0 };
    const g = new CarryGate();
    // the reviewer's repro: touched in the air, held right through the catch
    g.touch(true);
    expect(g.input(null, false, right)).toEqual(right);
    expect(g.input(11, false, right)).toEqual(right);
    expect(g.input(11, false, right)).toEqual(right);
    // back-left too: a thumb that landed after the throw is deliberate
    g.reset();
    g.touch(true);
    expect(g.input(null, false, backLeft)).toEqual(backLeft);
    expect(g.input(12, false, backLeft)).toEqual(backLeft);
    // a touch in the pocket (not in the air) still waits for the upfield rule
    g.reset();
    g.touch();
    expect(g.input(null, false, right)).toEqual(right);
    expect(g.input(13, false, right)).toBeNull();
    // the air touch is used once: the next carrier (a lateral) is decided afresh
    g.reset();
    g.touch(true);
    expect(g.input(14, false, right)).toEqual(right);
    expect(g.input(15, false, right)).toBeNull();
    // let go before the catch: he runs on his momentum, never a brake
    g.reset();
    g.touch(true);
    expect(g.input(null, false, right)).toEqual(right);
    expect(g.input(16, false, null)).toBeNull();
  });
  it('decides afresh for every new carrier: a touch before the ball changes hands does not carry over', () => {
    const g = new CarryGate();
    g.touch();
    expect(g.input(null, false, { x: 0, y: 0 })).toEqual({ x: 0, y: 0 });
    expect(g.input(8, false, { x: 0, y: 0 })).toBeNull();
    g.touch();
    expect(g.input(8, false, { x: 0, y: 0 })).toEqual({ x: 0, y: 0 });
    // the next carrier (a lateral, a new play) starts over
    expect(g.input(9, false, null)).toBeNull();
  });
});

// Claude (nfl-2 review fix): AUDIBLE and the book keep to a drill's kind.
describe('practice drills keep to their call', () => {
  it('allows only runs in a run drill, only passes in a throw drill, everything in a game', () => {
    expect([callAllowed('run', 'run'), callAllowed('run', 'pass')]).toEqual([true, false]);
    expect([callAllowed('throw', 'run'), callAllowed('throw', 'pass')]).toEqual([false, true]);
    expect([callAllowed('kick', 'run'), callAllowed('kick', 'pass')]).toEqual([false, false]);
    expect([callAllowed(undefined, 'run'), callAllowed(null, 'pass')]).toEqual([true, true]);
  });
  it('never lets AUDIBLE turn a run drill into a pass (or a throw drill into a run), whatever the cards', () => {
    const run = { call: 'run' as const },
      pass = { call: 'pass' as const };
    for (const cards of [[run, run, run], [pass, pass, run], [run], [pass, run, pass]]) {
      for (const cur of cards) {
        const r = audibleTo(cur, cards, 'run');
        if (r?.kind === 'card') expect(cards[r.index].call).toBe('run');
        if (r?.kind === 'book') expect(r.call).toBe('run');
        const t = audibleTo(cur, cards, 'throw');
        if (t?.kind === 'card') expect(cards[t.index].call).toBe('pass');
        if (t?.kind === 'book') expect(t.call).toBe('pass');
      }
    }
    // a run drill's cards are all runs: AUDIBLE does nothing at all
    expect(audibleTo(run, [run, run, run], 'run')).toBeNull();
    expect(audibleTo(pass, [pass, pass, pass], 'throw')).toBeNull();
    // in a game it flips, to a card when one has the other call, else from the book
    expect(audibleTo(pass, [pass, pass, run], undefined)).toEqual({ kind: 'card', index: 2 });
    expect(audibleTo(run, [run, run, run], undefined)).toEqual({ kind: 'book', call: 'pass' });
  });
  it('a run drill lined up from the real choices offers only runs (the tray never shows a pass)', () => {
    const man = (pos: string): FbPlayer => ({ id: pos, name: pos, tag: pos, num: null, ht: 74, wt: 220, pos, ovr: 75, a: {}, abil: [] });
    const off: Offense = { qb: man('QB'), rb: man('RB'), wr: [man('WR'), man('WR'), man('WR')], te: man('TE'), ol: [man('OT'), man('OG'), man('C'), man('OG'), man('OT')], k: man('K') };
    const def: Defense = { dl: [man('DE'), man('DT'), man('DT'), man('DE')], lb: [man('LB'), man('LB'), man('LB')], cb: [man('CB'), man('CB')], s: [man('S'), man('S')] };
    const g = newGame(off, def, 'drill', 4);
    for (let down = 1; down <= 4; down++) {
      g.down = down;
      const cs = choices(g).filter((c) => callAllowed('run', c.call));
      expect(cs.length).toBeGreaterThan(0);
      expect(cs.every((c) => c.call === 'run')).toBe(true);
    }
  });
});

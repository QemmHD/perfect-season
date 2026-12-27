// Codex (OpenAI) · Estimates must stay out of the scored possession.
import { describe, expect, it } from 'vitest';
import { rng } from '../../engine/rng';
import { catchChance } from './autopilot';
import { cancelGather, contestOf, newPossession, pressShoot, releaseShoot, RIM, shotChance, step } from './engine';
import { drawWall, meterView, wallAt } from './shot-read';
import type { Hooper } from './types';

const five = (side: string): Hooper[] => ['PG', 'SG', 'SF', 'PF', 'C'].map(pos => ({
  id: side + pos, name: pos, tag: pos, pos, num: null, ht: 77, wt: 210, ovr: 75,
  spd: 75, acc: 75, hnd: 75, pas: 75, thr: 75, mid: 75, cls: 75, lay: 75, ft: 75,
  ddk: 75, sdk: 75, str: 75, vrt: 75, sta: 75, prd: 75, ind: 75, stl: 75, blk: 75, reb: 75,
  abil: []
}));

function setup(distance = 24, vx = 0) {
  const p = newPossession(five('us'), five('them'), [], rng(300));
  const [b, d] = [p.bodies[0], p.bodies[5]];
  for (const o of p.bodies.slice(5)) Object.assign(o, { cx: 10, cz: -20 });
  Object.assign(b, { cx: RIM.cx - distance, cz: 0, vx });
  return { p, b, d, odds: () => shotChance(p, b) };
}

describe('live shot read', () => {
  it('agrees on where a drive becomes a finish and which rating matters', () => {
    for (const [feet, speed, expected] of [[11.3, 5.1, 'layup'], [11.3, 5, 'close'], [11.5, 7, 'close']] as const) {
      const { p, b, odds } = setup(feet, speed);
      Object.assign(b.p, { lay: 94, cls: 42, ddk: 40 });
      const c = odds();
      pressShoot(p, { provisional: true });
      expect(p.meter?.kind).toBe(expected);
      expect(c > 0.75).toBe(expected === 'layup');
    }
  });

  it('reads a set rim protector, a rotation and weak spacing before promising a dunk', () => {
    const { p, b, d, odds } = setup(6.8, 14);
    Object.assign(b.p, { lay: 55, ddk: 80, sdk: 98 });
    const clear = odds();
    expect(clear).toBeGreaterThan(0.85);
    expect(clear).toBeLessThan(0.9);
    Object.assign(d.p, { ind: 95, blk: 96, ht: 84, vrt: 90 });
    Object.assign(d, { cx: RIM.cx - 1, cz: 0 });
    expect(contestOf(p, b)).toBe('open');
    const help = odds();
    expect(help).toBeLessThan(clear - 0.18);
    for (const teammate of p.bodies.slice(1, 5)) teammate.p.thr = 50;
    expect(odds()).toBeLessThan(help);
    d.cx = b.cx + 2;
    expect(odds()).toBeLessThan(0.4);
    pressShoot(p);
    expect(p.finish?.kind).toBe('layup');
  });

  it('respects a closeout, a defender who is late and the cost of a moving step-back', () => {
    const { b, d, p, odds } = setup();
    const clear = odds();
    Object.assign(d, { cx: b.cx + 3.6, cz: 0 });
    const closing = odds();
    d.vx = 15;
    expect(odds()).toBeGreaterThan(closing);
    d.cx = b.cx + 7;
    expect(odds()).toBeCloseTo(clear, 6);
    Object.assign(b, { vx: -13, act: 'stepback' });
    const fading = odds();
    b.act = 'dribble';
    expect(fading).toBeLessThan(odds() - 0.08);
    expect(p.meter).toBeNull();
  });

  it('makes repeated floor and receiver reads without consuming a roll or mutating state', () => {
    const { p, b, d, odds } = setup(6.8, 15);
    Object.assign(d, { cx: b.cx + 2.5, cz: 0 });
    p.rand = () => { throw Error('Preview used scoring RNG'); };
    const before = JSON.stringify(p);
    for (let i = 0; i < 20; i++) {
      expect(odds()).toBeGreaterThan(0);
      expect(catchChance(p, b, p.bodies[1])).toBeLessThan(1);
    }
    expect(JSON.stringify(p)).toBe(before);
  });

  it('preserves every event and last shot when odds are read at different frame rates', () => {
    function drive(every: number) {
      const { p, b, d } = setup(6.4, 14);
      Object.assign(d, { cx: b.cx + 2, cz: 0 });
      const events: string[] = [];
      for (let k = 0; k < 240 && !p.end; k++) {
        if (k % every === 0) shotChance(p, b);
        if (k === 0) pressShoot(p, { provisional: true });
        if (k === 25) releaseShoot(p);
        step(p, 1 / 60, null);
        events.push(...p.events);
        p.events.length = 0;
      }
      return { events, shot: p.lastShot, next: p.rand() };
    }
    const a = drive(1);
    expect(a.shot?.kind).toBeDefined();
    expect(drive(2)).toEqual(a);
    expect(drive(5)).toEqual(a);
  });
});

describe('court cues', () => {
  it('marks only recent contact against a set chest, never a win or a trailing man', () => {
    const { b, p, d } = setup();
    Object.assign(b, { contactAt: p.t, contactWith: d.idx, bullyWin: false });
    Object.assign(d, { cx: b.cx + 1.7, cz: 0 });
    expect(wallAt(p)).toBe(d);
    b.bullyWin = true;
    expect(wallAt(p)).toBeNull();
    b.bullyWin = false;
    d.cx = b.cx - 1.7;
    expect(wallAt(p)).toBeNull();
    d.cx = b.cx + 1.7;
    d.stunUntil = 0.2;
    expect(wallAt(p)).toBeNull();
    p.t = 0.46;
    expect(wallAt(p)).toBeNull();
  });

  it('centres both warning arcs on the side that met the attack, even at a flat camera angle', () => {
    const arcs: number[][] = [];
    const noop = () => {};
    const ctx = { save: noop, restore: noop, beginPath: noop, moveTo: noop, stroke: noop, quadraticCurveTo: (...a: number[]) => arcs.push(a) };
    for (const side of [-1, 1]) {
      arcs.length = 0;
      drawWall(ctx as unknown as CanvasRenderingContext2D, { x: 80, y: 50, s: 8 }, { x: 80 + 20 * side, y: 50 }, 0);
      expect(arcs).toHaveLength(2);
      for (const a of arcs) {
        expect((a[0] - 80) * side).toBeGreaterThan(0);
        expect((a[2] - 80) * side).toBeGreaterThan(0);
        expect(Math.abs(a[3] - 50)).toBeGreaterThan(0);
      }
    }
  });

  it('drops a canceled second shot after a rebound and shows the next real release only once', () => {
    const { p } = setup();
    p.lastShot = { kind: 'three', contest: 'heavy', greened: true, off: 0, p: 0.5, make: false, and1: false };
    pressShoot(p, { provisional: true });
    const canceled = meterView(p, 0, null);
    expect(cancelGather(p)).toBe(true);
    expect(meterView(p, 0.1, canceled)).toBeNull();
    pressShoot(p);
    const next = meterView(p, 0.2, null);
    p.t += p.meter!.top;
    releaseShoot(p);
    const grade = meterView(p, 0.7, next);
    expect(grade?.greened).toBe(true);
    expect(meterView(p, 0.8, grade)).toBe(grade);
    expect(meterView(setup().p, 0.8, grade)).toBeNull();
    expect(meterView(p, 1.5, grade)).toBeNull();
  });
});

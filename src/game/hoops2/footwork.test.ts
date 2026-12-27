// Codex (OpenAI) · Astra. Physical outcomes and counters on the live 60 Hz clock.
import { describe, expect, it } from 'vitest';
import { rng } from '../../engine/rng';
import {
  aimPass,
  ballPos,
  callPlay,
  crossover,
  dist,
  euroStep,
  isThree,
  newPossession,
  pass,
  pressShoot,
  releaseProbability,
  releaseShoot,
  RIM,
  step,
  stepback,
  unrise,
} from './engine';
import { contactStop } from './footwork';
import { synthSquad } from './harness';

const DT = 1 / 60;
function open() {
  const p = newPossession(synthSquad('feet-a').five, synthSquad('feet-b').five, [], rng(124));
  p.scheme = 'man';
  for (const d of p.bodies.slice(5)) Object.assign(d, { cx: 0, cz: 20, stunUntil: 99 });
  const h = p.bodies[0];
  Object.assign(h, { cx: 18, cz: 0, vx: 0, vz: 0 });
  Object.assign(h.p, { hnd: 90, spd: 90, acc: 86, lay: 88 });
  return { p, h };
}

describe('Astra • movement and contact', () => {
  it('loads a quick first step on a lateral jab and a timed plant across the body', () => {
    function go(jab: number, turn: number, hnd: number) {
      const { p, h } = open();
      h.p.hnd = hnd;
      for (let k = 0; k < jab; k++) step(p, DT, { cx: 0, cz: 0.65 }, false);
      const start = h.cx;
      for (let k = 0; k < 7; k++) step(p, DT, { cx: 0.8, cz: turn }, false);
      return { dist: h.cx - start, moves: p.events.filter((e) => e === 'jab-go').length, side: h.vz };
    }
    const fast = go(7, -0.6, 95);
    expect(fast.moves).toBe(1);
    expect(fast.side).toBeLessThan(-4);
    expect(fast.dist).toBeGreaterThan(go(7, -0.6, 55).dist);
    expect(fast.dist).toBeGreaterThan(go(7, 0.6, 95).dist);
    expect(go(3, -0.6, 95).moves).toBe(0);
    expect(go(24, -0.6, 95).moves).toBe(0);
    expect(go(7, 0.6, 95).moves).toBe(0);
  });

  it('uses both strides in a euro and exits to the swiped side without moving anyone instantly', () => {
    for (const dir of [-1, 1]) {
      const { p, h } = open();
      h.vx = 15;
      euroStep(p, dir);
      const start = h.cx;
      for (let i = 0; i < 20; i++) {
        const prev = { cx: h.cx, cz: h.cz };
        step(p, DT, null);
        expect(dist(h, prev)).toBeLessThan(0.45);
        if (i === 5) expect(h.cz * dir).toBeLessThan(-0.4);
      }
      expect(h.cz * dir).toBeGreaterThan(0.8);
      expect(h.cx - start).toBeGreaterThan(3.5);
      expect(h.act).toBe('euro');
    }
  });

  it('makes a defender easier to shake when moving away from the exit', () => {
    const attack = (vz: number) => {
      const { p, h } = open();
      const d = p.bodies[5];
      Object.assign(d, { cx: h.cx + 3, cz: 0, vz, stunUntil: 0 });
      h.p.hnd = d.p.prd = 82;
      h.p.abil = [];
      d.p.abil = [];
      p.rand = () => 0.15;
      crossover(p, 1);
      return d.stunUntil;
    };
    expect(attack(-15)).toBeGreaterThan(0);
    expect(attack(15)).toBe(0);
  });

  it('brakes on a moving crossover, plants once and steers from either hand', () => {
    function cut(side: number, hnd: number, drive: boolean) {
      const { p, h } = open();
      h.p.hnd = hnd;
      h.vz = -14 * side;
      crossover(p, side);
      expect(h.vz).toBe(-14 * side);
      for (let k = 0; k < 16; k++) {
        const from = { cx: h.cx, cz: h.cz };
        // Start steering after seeing the plant, not at the instant of the swipe.
        step(p, DT, drive && k >= 6 ? { cx: 1, cz: 0 } : null, false);
        expect(dist(from, h)).toBeLessThan(0.4);
        if (!k) expect(h.cz * side).toBeLessThan(0);
      }
      const exit = { forward: h.cx, across: h.cz * side, at: h.crossPlant!.pushAt! };
      expect(exit.across).toBeGreaterThan(1);
      crossover(p, -side);
      step(p, DT, null);
      expect(h.crossPlant).toBeUndefined();
      expect(p.events.filter((e) => e === 'cross-plant')).toHaveLength(1);
      return exit;
    }
    const wide = cut(1, 90, false);
    const turn = cut(1, 90, true);
    expect(turn).toEqual(cut(-1, 90, true));
    expect(turn.forward).toBeGreaterThan(wide.forward + 0.8);
    expect(wide.across).toBeGreaterThan(turn.across + 0.5);
    expect(cut(1, 55, false).at).toBeGreaterThan(wide.at);
  });

  it('keeps a plant through a reversed touch gather and clears it on a pass', () => {
    const { p, h } = open();
    crossover(p, 1);
    pressShoot(p, { provisional: true });
    while (p.meter?.gather && p.t < 1) step(p, DT, null);
    expect(h.crossPlant).toBeUndefined();
    expect(unrise(p)).toBe(true);
    expect(h.crossPlant?.pushAt).toBeDefined();
    pass(p, 1, false);
    expect(h.crossPlant).toBeUndefined();
  });

  it('cannot use a second push-off after crossing into a defender’s chest', () => {
    const { p, h } = open();
    const d = p.bodies[5];
    Object.assign(d, { cx: h.cx + 0.7, cz: 1.75, stunUntil: 0 });
    Object.assign(h.p, { hnd: 82, wt: 185, str: 50 });
    Object.assign(d.p, { wt: 245, str: 92, prd: 96, acc: 84 });
    p.rand = () => 0.42;
    crossover(p, 1);
    for (let k = 0; k < 16; k++) step(p, DT, { cx: 1, cz: 0 }, false);
    expect(p.events.filter((e) => e === 'body-up')).toHaveLength(1);
    expect(h.crossPlant).toBeUndefined();
    expect(dist(h, d)).toBeGreaterThan(1.5);
    expect(Math.abs(h.vx) + Math.abs(h.vz)).toBeLessThan(3);
  });

  it('a shoulder brush costs less speed than a direct charge', () => {
    const { h } = open();
    h.vx = 14;
    expect(contactStop(h, 14)).toBeCloseTo(0.35);
    expect(contactStop(h, 3)).toBeGreaterThan(0.9);
  });

  it('absorbs a direct charge once, without projecting the handler backward', () => {
    const { p, h } = open();
    const d = p.bodies[5];
    Object.assign(h, { vx: 15 });
    Object.assign(d, { cx: h.cx + 1.7, cz: h.cz, stunUntil: 0 });
    p.rand = () => 0.25;
    Object.assign(h.p, { wt: 185, str: 50 });
    Object.assign(d.p, { wt: 245, str: 92 });
    step(p, DT, { cx: 1, cz: 0 }, true);
    expect(p.events).toContain('body-up');
    expect(h.vx).toBeGreaterThanOrEqual(-0.1);
    expect(h.vx).toBeLessThan(1);
    expect(h.contactWith).toBe(d.idx);
  });

  it('needs both a dunk rating and enough downhill speed for a long takeoff', () => {
    const finish = (ddk: number, vx = 10, vz = 0) => {
      const { p, h } = open();
      h.p.ddk = ddk;
      Object.assign(h, { cx: RIM.cx - 10, vx, vz });
      pressShoot(p);
      return p.finish?.kind;
    };
    expect(finish(76)).toBe('layup');
    expect(finish(93)).toBe('dunk');
    expect(finish(93, 5, 9)).toBe('layup');
  });

  it('recovers the sprint before allowing another burst, without flickering every few frames', () => {
    const { p, h } = open();
    h.burst = 0.03;
    for (let k = 0; k < 54; k++) {
      step(p, DT, { cx: 0, cz: 1 }, true);
      expect(p.sprinting).toBe(false);
    }
    for (let k = 0; k < 10; k++) step(p, DT, { cx: 0, cz: 1 }, true);
    expect(p.sprinting).toBe(true);
  });
});

describe('Astra • movement away from the ball', () => {
  it('gives shooters separate arc spots on a drive, held through the kick-out', () => {
    const { p, h } = open();
    Object.assign(h, { cx: 37, cz: 7 });
    for (const b of p.bodies.slice(1, 5)) b.p.thr = 91;
    step(p, DT, null);
    const spots = p.drive!.spots.filter((s) => !!s);
    expect(spots).toHaveLength(4);
    for (const a of spots) {
      expect(isThree(a)).toBe(true);
      for (const b of spots) if (a !== b) expect(dist(a, b)).toBeGreaterThan(8);
    }
    const shape = p.drive;
    pass(p, 2, false);
    for (let i = 0; i < 20; i++) step(p, DT, null);
    expect(p.drive).toBe(shape);
  });

  it('keeps a non-shooter behind the help and lets a called cut win its lane', () => {
    const { p, h } = open();
    Object.assign(h, { cx: 36, cz: -7 });
    const big = p.bodies[4];
    Object.assign(big.p, { thr: 42, sdk: 92 });
    p.bodies[3].p.thr = 88;
    p.target = 1;
    callPlay(p, 'cut');
    step(p, DT, null);
    expect(p.drive!.spots[1]).toBeUndefined();
    expect(p.drive!.spots[4]!.cz).toBeGreaterThan(6);
    expect(dist(p.drive!.spots[4]!, RIM)).toBeLessThan(9);
    expect(p.bodies[1].cutUntil).toBeGreaterThan(p.t);
  });

  it('finds a shooter with a neutral stick, reads a denial and honors a manually aimed pass', () => {
    const { p, h } = open();
    const [left, right] = p.bodies.slice(1, 3);
    // Matched windows either side. A third defender can step into the skip.
    for (const side of [-1, 1]) {
      const b = side === 1 ? right : left;
      Object.assign(b, { cx: 18, cz: side * 15 });
      b.p.thr = side === 1 ? 75 : 92;
      Object.assign(p.bodies[b.idx + 5], { cx: 24, cz: b.cz, stunUntil: 0 });
    }
    for (const i of [3, 4]) {
      Object.assign(p.bodies[i], { cx: 30, cz: i === 3 ? 4 : -4 });
      Object.assign(p.bodies[i + 5], { cx: 30, cz: p.bodies[i].cz, stunUntil: 0 });
    }
    Object.assign(p.bodies[5], { cx: 20, cz: 0, stunUntil: 0 });
    expect(aimPass(p, null)).toBe(left.idx);
    Object.assign(p.bodies[5], { cx: h.cx, cz: -8 });
    p.bodies[5].p.stl = 94;
    expect(aimPass(p, null)).toBe(right.idx);
    expect(aimPass(p, { cx: 0, cz: -1 })).toBe(left.idx);
  });

  it('tapped pass leads a dunker in stride, hold serves a lob, and throwing lanes stay in bounds', () => {
    for (const lob of [true, false]) {
      const { p, h } = open();
      h.p.pas = 90;
      const cutter = p.bodies[1];
      Object.assign(cutter, { cx: 30, cz: 0, vx: 15, vz: 0, cutUntil: 2 });
      Object.assign(cutter.p, { ddk: 92, vrt: 88 });
      pass(p, 1, lob);
      expect(p.ball!.kind).toBe(lob ? 'lob' : 'pass');
      if (!lob) {
        expect(p.ball!.through).toBeDefined();
        expect(p.ball!.to.cx).toBeGreaterThan(34.5);
        for (let k = 0; k < 90 && p.ball && !p.end; k++) step(p, DT, null);
        expect(p.handler).toBe(cutter.idx);
        expect(cutter.vx).toBeGreaterThan(7);
      }
    }
    const { p } = open();
    Object.assign(p.bodies[1], { cx: 44, cz: 23, vx: 2, vz: 16 });
    pass(p, 1, false);
    expect(p.ball!.to.cz).toBeLessThan(25);
  });
});

describe('Astra • jumper geometry', () => {
  it('carries a lateral sprint past the shot and lets a balanced closeout jump', () => {
    function attempt(vz: number, touch = false, prd = 82) {
      const { p, h } = open();
      const d = p.bodies[5];
      Object.assign(h.p, { ht: 75, vrt: 74, mid: 86, thr: 86, wt: 195 });
      Object.assign(d, { cx: h.cx + 3, cz: 0, vz, stunUntil: 0, mark: h.idx });
      Object.assign(d.p, { prd, ht: 75, vrt: 74, acc: 84, spd: 86 });
      pressShoot(p, { provisional: touch });
      while (p.meter?.gather && p.t < 1) step(p, DT, null);
      const jump = d.h > 0;
      const top = p.meter!.top;
      while (p.t < top) step(p, DT, null);
      releaseShoot(p, p.t - top);
      return { jump, side: d.cz, contest: p.lastShot!.contest };
    }
    const set = attempt(4);
    expect(set.jump).toBe(true);
    const late = attempt(16);
    expect(late.jump).toBe(false);
    expect(late.side).toBeGreaterThan(set.side + 2);
    expect(attempt(-16).side).toBeCloseTo(-late.side);
    expect(late.contest).toBe('open');
    expect(set.contest).toBe('heavy');
    expect(attempt(18, true).jump).toBe(false);
    expect(attempt(10, false, 60).jump).toBe(false);
    expect(attempt(10, false, 96).jump).toBe(true);
  });
  it('records points consistently with the shot type when drifting across the line after takeoff', () => {
    const { p, h } = open();
    h.cx = RIM.cx - 23.5;
    h.vx = -16;
    pressShoot(p);
    const top = p.meter!.top;
    while (p.t < top) step(p, DT, null);
    expect(isThree(h)).toBe(true);
    releaseShoot(p, p.t - top);
    expect(p.lastShot!.kind).toBe('mid');
    expect(p.ball!.points).toBe(2);
    expect(p.events).toContain('fga:0:mid:2');
  });

  it('rechecks the three point line during a touch gather, including step-back timing', () => {
    const { p, h } = open();
    h.cx = RIM.cx - 23.2;
    stepback(p);
    pressShoot(p, { provisional: true });
    expect(p.meter!.kind).toBe('mid');
    while (p.meter?.gather && p.t < 1) step(p, DT, null);
    expect(isThree(h)).toBe(true);
    const { green, kind, retreat } = p.meter!;
    expect(kind).toBe('three');
    expect(retreat).toBeGreaterThan(0);
    expect(Math.abs(h.face)).toBeLessThan(0.1);
    const leaning = releaseProbability(p, h, kind, 'open', green + 0.08, green);
    expect(releaseProbability(p, h, kind, 'open', 0, green)).toBe(1);
    p.meter!.retreat = undefined;
    expect(releaseProbability(p, h, kind, 'open', green + 0.08, green)).toBeGreaterThan(leaning);
    const top = p.meter!.top;
    while (p.t < top) step(p, DT, null);
    releaseShoot(p, p.t - top);
    expect(p.lastShot!.kind).toBe('three');
    expect(p.ball!.points).toBe(3);
  });

  it('keeps a 25 foot jumper on a ballistic arc from the hand to the rim', () => {
    const { p, h } = open();
    h.cx = RIM.cx - 25;
    pressShoot(p);
    const top = p.meter!.top;
    while (p.t < top) step(p, DT, null);
    releaseShoot(p, p.t - top);
    const b = p.ball!;
    p.t = (b.t0 + b.t1) / 2;
    expect(ballPos(p).h).toBeGreaterThan(14);
    expect(ballPos(p).h).toBeLessThan(18);
    p.t = b.t1;
    expect(ballPos(p).h).toBeCloseTo(10);
  });
});

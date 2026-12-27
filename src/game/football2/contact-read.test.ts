// Codex (OpenAI) · Astra. Pressure cues and skill input share one live carrier window.
import { describe, expect, it } from 'vitest';
import { hashString, rng } from '../../engine/rng';
import { contactRead } from './contact-read';
import { canMoveWithBall, coverBall, flipPlay, giveUp, keepOption, lineUp, moveWithBall, setBurst, snap, step } from './engine';
import { Gestures, stickZone, type Ctx } from './gestures';
import { contactMark, recoveryMark } from './overlay';
import { fixtureTeams } from './sim-kit';
import type { Body, Play, RunPlay } from './types';

const gold = fixtureTeams('gold');
function start(seed = 0, run: RunPlay = 'inside', iq = 0) {
  const p = lineUp(gold.off, gold.def, 'run', 'slants', run, 35, 26.67, rng(hashString('astra-read:' + seed)), iq);
  if (seed % 2) flipPlay(p);
  snap(p);
  return p;
}

function isolated(side = 1) {
  const p = start();
  p.phase = 'run';
  p.t = 1;
  p.carrier = p.rb;
  for (const b of p.bodies) {
    b.x = b.y = b.vx = b.vy = b.heldUntil = b.stunUntil = 0;
  }
  const c = Object.assign(p.rb, { x: 24, y: 38, vy: 7 });
  const d = p.bodies.find(b => b.slot === 'WLB')!;
  Object.assign(d, { x: c.x + side * 2, y: c.y + 4, vx: -side * 6, vy: -5 });
  return { p, c, d };
}

describe('one readable tackle', () => {
  it.each([-1, 1])('marks the correct side before the wind-up, mirrored %s', (side) => {
    const { p, d } = isolated(side);
    const read = contactRead(p)!;
    expect(read.defender).toBe(d);
    expect(read.committed).toBe(false);
    expect(Math.sign(Math.cos(read.angle))).toBe(side);
    d.windAt = p.t;
    d.x -= side;
    d.y -= 2;
    expect(contactRead(p, d)?.committed).toBe(true);
    d.vx = 0;
    d.vy = 9;
    expect(contactRead(p, d)).toBeNull();
  });

  it('ignores a stunned man, a pick-up in progress and a live block, but releases stale holds', () => {
    const { p, d } = isolated();
    d.stunUntil = 2;
    expect(contactRead(p)).toBeNull();
    d.stunUntil = 0;
    const guard = p.bodies.find(b => b.slot === 'RG')!;
    Object.assign(guard, { x: d.x - 0.5, y: d.y - 2, vy: 5 });
    expect(contactRead(p)).toBeNull();
    guard.heldUntil = 2;
    expect(contactRead(p)?.defender).toBe(d);
    d.blocker = guard.id;
    d.heldUntil = 2;
    guard.y = d.y - 1;
    expect(contactRead(p, d)).toBeNull();
    guard.y -= 5;
    expect(contactRead(p)?.defender).toBe(d);
  });

  it('keeps the same shoulder on a close call and drops it when it no longer threatens', () => {
    const { p, c, d } = isolated();
    const s = p.bodies.find(b => b.slot === 'FS')!;
    Object.assign(s, { x: c.x - 2, y: d.y - 0.2, vx: 6, vy: -5 });
    expect(contactRead(p)?.defender).toBe(s);
    expect(contactRead(p, d)?.defender).toBe(d);
    d.stunUntil = 2;
    expect(contactRead(p, d)?.defender).toBe(s);
    s.vx = 0;
    s.vy = c.vy;
    expect(contactRead(p, s)).toBeNull();
  });

  it.each([0, 1])('skips the end running past the option exchange on keep %s', (seed) => {
    const p = start(seed, 'option');
    p.option!.crash = true;
    for (let i = 0; i < 30; i++) step(p, 1 / 60, null);
    expect(keepOption(p)).toBe(true);
    for (let i = 0; i < 20 && p.phase === 'drop'; i++) step(p, 1 / 60, null);
    expect(p.carrier).toBe(p.qb);
    expect(p.phase).toBe('run');
    expect(contactRead(p)).toBeNull();
  });

  it('leaves enough time to respond on mirrored gold handoffs, without consuming any random draws', () => {
    for (const iq of [-0.5, 0, 1]) {
      let reads = 0;
      for (let seed = 0; seed < 12; seed++) {
        const run = seed % 3 === 0 ? 'inside' : seed % 3 === 1 ? 'power' : 'outside';
        const p = start(seed, run, iq);
        const control = start(seed, run, iq);
        let previous: Body | undefined;
        let first = -1;
        for (let tick = 0; tick < 300 && !p.end; tick++) {
          const read = contactRead(p, previous);
          previous = read?.defender;
          if (read && first < 0) first = tick;
          steer(p);
          steer(control);
          if (first >= 0 && tick - first >= 12) break;
        }
        if (first >= 0 && !p.end) reads++;
        expect(p.end).toEqual(control.end);
        expect(p.events).toEqual(control.events);
        expect(p.rand()).toBe(control.rand());
      }
      expect(reads).toBeGreaterThanOrEqual(10);
    }
  });
});

function steer(p: Play) {
  const dx = p.hole - p.rb.x;
  const dy = p.los - p.rb.y;
  const scale = Math.max(1, Math.hypot(dx, dy));
  setBurst(p, true);
  step(p, 1 / 60, dy > 0.45 ? { x: dx / scale, y: dy / scale } : { x: 0, y: 1 });
}

describe('recovery and eligibility', () => {
  it('hides the skill cue through a real cooldown, cover, dive and the whistle', () => {
    const { p, d } = isolated();
    moveWithBall(p, 'juke');
    const move = p.move;
    p.t = p.moveReady - 0.001;
    expect(canMoveWithBall(p)).toBe(false);
    expect(contactRead(p, d)).toBeNull();
    moveWithBall(p, 'truck');
    expect(p.move).toBe(move);
    p.t = p.moveReady;
    expect(contactRead(p)?.defender).toBe(d);
    expect(coverBall(p, true)).toBe(true);
    expect(contactRead(p)).toBeNull();
    coverBall(p, false);
    expect(giveUp(p, 'dive')).toBe(true);
    expect(contactRead(p)).toBeNull();
    p.phase = 'dead';
    expect(canMoveWithBall(p)).toBe(false);
    expect(contactRead(p)).toBeNull();
  });

  it.each([false, true])('drops a press begun before recovery, preserves cover and accepts a fresh press, touch %s', (touch) => {
    const { p } = isolated();
    moveWithBall(p, 'spin');
    p.t = p.moveReady - 0.05;
    const g = new Gestures();
    const ctx = (): Ctx => ({ state: 'carrier', w: 320, zone: stickZone(320, 568), touchView: touch ? 'end' : undefined, skillReady: canMoveWithBall(p) });
    const press = { id: 1, ctl: 'A', x: 244, y: 360, t: 0 };
    g.down(press, ctx(), { pendingA: true });
    g.down({ ...press, id: 2, ctl: null }, ctx());
    p.t = p.moveReady;
    expect(g.up(1, 190, 360, 100)).toEqual([]);
    expect(g.up(2, 190, 360, 100)).toEqual([]);
    g.down(press, ctx(), { pendingA: true });
    expect(g.up(1, 190, 360, 100)).toEqual([{ kind: touch ? 'cut' : 'swipe', dir: -1 }]);
    moveWithBall(p, 'juke');
    g.down({ ...press, ctl: null }, ctx());
    expect(g.tick(310)).toEqual([{ kind: 'cover', on: true }]);
    expect(g.up(1, 244, 360, 320)).toEqual([{ kind: 'cover', on: false }]);
  });

  it('draws distinct keyed shapes at minimum scale and keeps the reduced-motion cue fixed', () => {
    const { p, c, d } = isolated();
    const arcs: number[][] = [];
    const ctx = {
      save() {}, restore() {}, beginPath() {}, moveTo() {}, stroke() {},
      ellipse(...args: number[]) { arcs.push(args); }
    } as unknown as CanvasRenderingContext2D;
    const lens = { at: (x: number, y: number) => ({ x: x * 4, y: y * -4, s: 4 }), pitch: () => 0.21 };
    contactMark(ctx, lens, c, contactRead(p)!, 1);
    expect(arcs).toHaveLength(3);
    expect(arcs[0][2]).toBeGreaterThanOrEqual(9);
    expect(arcs[0][3]).toBeGreaterThanOrEqual(5);
    arcs.length = 0;
    d.windAt = p.t;
    contactMark(ctx, lens, c, contactRead(p)!, 1);
    expect(arcs).toHaveLength(2);
    expect(arcs[0][6] - arcs[0][5]).toBe(2 * Math.PI);
    arcs.length = 0;
    moveWithBall(p, 'spin');
    recoveryMark(ctx, lens, p, 1, true);
    const still = arcs.splice(0);
    expect(still).toHaveLength(2);
    p.t += 0.4;
    recoveryMark(ctx, lens, p, 1, true);
    expect(arcs).toEqual(still);
    arcs.length = 0;
    coverBall(p, true);
    recoveryMark(ctx, lens, p, 1, true);
    expect(arcs).toHaveLength(0);
    coverBall(p, false);
    p.t = p.moveReady;
    recoveryMark(ctx, lens, p, 1, true);
    expect(arcs).toHaveLength(0);
  });
});

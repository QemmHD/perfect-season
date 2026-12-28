// Codex (OpenAI) · Astra. Exercise the same steps a thumb drives at 60 Hz.
import { describe, expect, it } from 'vitest';
import { rng } from '../../engine/rng';
import { BOX_HALF, FIELD_W, dist, flipPlay, lineUp, moveWithBall, nearestTackler, pocketThreat, snap, step, throwToReceiver } from './engine';
import { rushFrom } from './overlay';
import { synthTeams } from './sim-kit';
import type { Concept, Play, RunInput, RunPlay } from './types';

const dt = 1 / 60;
const teams = synthTeams(0.65);
const slot = (p: Play, name: string) => p.bodies.find((b) => b.slot === name)!;
function setup(run?: RunPlay, flip = false, concept: Concept = 'mesh', shell = 0.7) {
  const draw = rng(123);
  let first = true;
  const p = lineUp(teams.off, teams.def, run ? 'run' : 'pass', concept, run ?? 'inside', 35, FIELD_W / 2, () => {
    if (!first) return draw();
    first = false;
    return shell;
  });
  if (flip) flipPlay(p);
  snap(p);
  return p;
}

function ticks(p: Play, n: number, input: RunInput = null) {
  for (let i = 0; i < n && !p.end; i++) step(p, dt, input);
}

describe('reading the defense', () => {
  it('shows two deep halves and shallow corners, one high with deep thirds, or man before the snap', () => {
    const two = setup(undefined, false, 'verts', 0.11);
    const three = setup(undefined, false, 'verts', 0.26);
    const one = setup(undefined, false, 'verts', 0.82);
    expect(slot(two, 'FS').x).toBeGreaterThan(two.bx + 5);
    expect(slot(two, 'SS').x).toBeLessThan(two.bx - 5);
    for (const s of ['FS', 'SS']) expect(slot(two, s).zone!.y - two.los).toBeGreaterThanOrEqual(15);
    for (const s of ['CB1', 'CB2']) {
      expect(slot(two, s).zone!.y - two.los).toBeLessThan(10);
      expect(slot(three, s).zone!.y - three.los).toBeGreaterThan(15);
      expect(slot(one, s).job).toBe('man');
    }
  });

  it.each([false, true])('crosses the outside receivers at different depths, flipped %s', (flip) => {
    const p = setup(undefined, flip);
    const x = slot(p, 'X');
    const z = slot(p, 'Z');
    const side = Math.sign(z.x - x.x);
    ticks(p, 140);
    expect((x.x - z.x) * side).toBeGreaterThan(1);
    expect(z.y - x.y).toBeGreaterThan(0.75);
  });

  it.each([-1, 1])('offers a short outlet on a roll to side %i and releases the tapped pass', (side) => {
    const p = setup();
    for (const d of p.bodies) if (d.job === 'rush') d.stunUntil = Infinity;
    ticks(p, 36);
    expect(p.outlet).toBeUndefined();
    ticks(p, 88, { x: side, y: 0 });
    expect((p.qb.x - p.bx) * side).toBeGreaterThan(BOX_HALF);
    expect(p.outlet).toBeDefined();
    const b = p.bodies[p.outlet!];
    const toward = b.route[0];
    expect(b.sit).toBe(true);
    expect((toward.x - p.bx) * side).toBeGreaterThan(10);
    expect(toward.y).toBeCloseTo(p.los + 5);
    p.passType = 'bullet';
    expect(throwToReceiver(p, b.id)).toBe(true);
    expect(p.ball).toMatchObject({ type: 'bullet', target: b.id });
    expect(pocketThreat(p)).toBeNull();
  });
});

describe('anchored pocket', () => {
  it.each([false, true])('keeps both sides separate and points the arc toward the free edge, flipped %s', (flip) => {
    const p = setup(undefined, flip);
    for (const d of p.bodies) if (d.job === 'rush') d.winAt = d.slot === 'RE' ? 2.2 : 5;
    ticks(p, 135);
    expect(dist(slot(p, 'LE'), slot(p, 'RE'))).toBeGreaterThan(6);
    expect(dist(slot(p, 'LDT'), slot(p, 'RDT'))).toBeGreaterThan(2);
    const rush = pocketThreat(p)!;
    expect(rush.defender.slot).toBe('RE');
    const arc = rushFrom(p)!;
    expect(arc.heat).toBeCloseTo(rush.pressure);
    expect(Math.sign(Math.cos(arc.angle))).toBe(flip ? -1 : 1);
    ticks(p, 130);
    expect(p.end?.kind).toBe('sack');
    expect(dist(p.qb, rush.defender)).toBeLessThan(0.8);
    expect(rushFrom(p)).toBeNull();
  });

  it('buys time by stepping up against a speed rush and exposes a drifting passer', () => {
    const play = (dy: number) => {
      const p = setup();
      for (const d of p.bodies) if (d.job === 'rush') d.winAt = d.slot.endsWith('DT') ? 5 : 2.5;
      ticks(p, 84);
      ticks(p, 42, { x: 0, y: dy });
      ticks(p, 200);
      return p;
    };
    const pocket = play(0);
    const stepped = play(1);
    expect(stepped.t).toBeGreaterThan(pocket.t + 0.08);
    expect(slot(play(-1), 'RE').winAt).toBeLessThan(2.5);
  });
});

function space() {
  const p = setup('inside');
  for (const d of p.bodies) if (d.side === 'D') d.stunUntil = Infinity;
  ticks(p, 44);
  Object.assign(p.rb, { x: FIELD_W / 2, y: 60, vx: 0, vy: 7.5 });
  return p;
}

describe('ball carrier balance and contact', () => {
  it.each([false, true])('a strong guard seals the play side and a weaker guard gives ground, flipped %s', (flip) => {
    const fit = (o: number, d: number, run: RunPlay) => {
      const p = setup(run, flip);
      const guard = slot(p, 'RG');
      const tackle = slot(p, 'RDT');
      guard.p = { ...guard.p, wt: 305, a: { ...guard.p.a, STR: o, RBK: o } };
      tackle.p = { ...tackle.p, wt: 305, a: { ...tackle.p.a, STR: d, BSH: d } };
      // Same hold time isolates lateral leverage and forward drive.
      guard.heldUntil = 3.2;
      tackle.heldUntil = 2;
      const x = tackle.x;
      ticks(p, 52);
      expect(tackle.blocker).toBe(guard.id);
      expect(dist(guard, tackle)).toBeLessThan(1.6);
      return { x: (tackle.x - x) * (flip ? -1 : 1), y: tackle.y - p.los };
    };
    const good = fit(95, 55, 'inside');
    const poor = fit(55, 95, 'inside');
    expect(good.x).toBeGreaterThan(0.25);
    expect(fit(95, 55, 'power').x).toBeLessThan(-0.25);
    expect(good.y).toBeGreaterThan(poor.y + 0.4);
  });

  it.each(['spin', 'juke'] as const)('plants and exits a %s toward the stick without snapping velocity', (move) => {
    const cut = (side: number, rating: number) => {
      const p = space();
      const b = p.rb;
      b.p = { ...b.p, a: { ...b.p.a, SPM: rating, JKM: rating } };
      moveWithBall(p, move, side);
      for (let i = 0; i < 13; i++) {
        const { vx, vy } = b;
        ticks(p, 1, { x: -side, y: 0 });
        expect(Math.hypot(b.vx - vx, b.vy - vy)).toBeLessThan(1.1);
      }
      const width = (b.x - p.bx) * side;
      ticks(p, 21, { x: -side, y: 0 });
      expect(b.vx * side).toBeLessThan(0);
      return width;
    };
    expect(cut(1, 99)).toBeGreaterThan(cut(1, 50) + 0.1);
    expect(cut(-1, 99)).toBeCloseTo(cut(1, 99), 5);
  });

  it.each([-1, 1])('carries a planted spin past a trailing shoulder on side %i, except when braking or wrapped', (dir) => {
    const contact = (side: number, stick: RunInput, help = false, roll = 0.999) => {
      const p = space();
      moveWithBall(p, 'spin', dir);
      ticks(p, 9, { x: 0, y: 1 });
      const { x, y } = p.rb;
      const wake = { vx: 0, vy: -3, stunUntil: 0, readUntil: 0 };
      Object.assign(slot(p, 'FS'), wake, { x: x + side * 0.42, y: y + 0.26 });
      if (help) Object.assign(slot(p, 'SS'), wake, { x: x + dir * 1.17, y: y + 0.6 });
      p.rand = () => roll;
      ticks(p, 1, stick);
      return p;
    };
    const up = { x: 0, y: 1 };
    const clean = contact(-dir, up);
    expect(clean.events).toContain('beat:spin');
    expect(clean.slowUntil - clean.t).toBeLessThan(0.2);
    for (const other of [contact(dir, up), contact(-dir, up, true), contact(-dir, { x: 0, y: 0 }), contact(-dir, { x: -dir, y: 0 })]) {
      expect(other.events).toContain('beat:spin');
      expect(other.slowUntil - other.t).toBeCloseTo(0.3);
    }
    // A reaching defender gets less purchase than the same player
    // meeting the spin squarely, even with an identical tackle roll.
    const cleanRoll = contact(-dir, up, false, 0.53);
    expect(cleanRoll.end).toBeNull();
    expect(contact(dir, up, false, 0.53).end?.kind).toBe('tackle');
    expect(contact(-dir, up, true, 0.53).end?.kind).toBe('tackle');
  });

  it('ignores fallen and pinned defenders, respects the sideline and lets a real input override it', () => {
    const p = space();
    p.rb.x = 1.5;
    const near = slot(p, 'LDT');
    const live = slot(p, 'FS');
    Object.assign(near, { x: 1.8, y: 60, stunUntil: 0, heldUntil: p.t + 1 });
    Object.assign(slot(p, 'LG'), { x: 2.4, y: 60 });
    Object.assign(live, { x: 3, y: 61, stunUntil: 0 });
    expect(nearestTackler(p, p.rb)).toBe(live);
    moveWithBall(p, 'juke');
    expect(p.move?.dir).toBe(1);
    const deliberate = space();
    deliberate.rb.x = 1.5;
    moveWithBall(deliberate, 'juke', -1);
    expect(deliberate.move?.dir).toBe(-1);
  });

  it('releases a defender immediately when a blocker has left the play', () => {
    const p = space();
    const d = slot(p, 'RE');
    Object.assign(d, { x: p.rb.x, y: p.rb.y + 2, stunUntil: 0, heldUntil: p.t + 2 });
    expect(dist(slot(p, 'RT'), d)).toBeGreaterThan(5);
    expect(nearestTackler(p, p.rb)).toBe(d);
    ticks(p, 1);
    expect(d.heldUntil).toBeLessThanOrEqual(p.t);
  });

  it('requires a run-up to power through the same tackle', () => {
    const hit = (speed: number) => {
      const p = space();
      const d = slot(p, 'FS');
      p.rb.vy = speed;
      p.rb.p = { ...p.rb.p, wt: 220, a: { ...p.rb.p.a, TRK: 85, BTK: 85, STR: 85 } };
      d.p = { ...d.p, wt: 220, a: { ...d.p.a, TAK: 85, HIT: 85, STR: 85 } };
      Object.assign(d, { x: p.rb.x, y: p.rb.y + 0.72, vx: 0, vy: -4, stunUntil: 0, readUntil: 0 });
      p.rand = () => 0.57;
      moveWithBall(p, 'truck');
      ticks(p, 1, { x: 0, y: 1 });
      return p;
    };
    expect(hit(0).end?.kind).toBe('tackle');
    const knockedBack = hit(8);
    expect(knockedBack.end).toBeNull();
    expect(slot(knockedBack, 'FS').stunUntil).toBeGreaterThan(knockedBack.t);
  });
});

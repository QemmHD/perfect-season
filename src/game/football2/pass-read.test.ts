// Codex (OpenAI) · Astra. Actual touch intents and catch decisions on seeded plays.
import { describe, expect, it } from 'vitest';
import { rng } from '../../engine/rng';
import { catchMove, dist, isLine, lineUp, receiverLead, secureCatch, snap, step, throwAway, throwToReceiver } from './engine';
import { passRead, readWindow } from './pass-read';
import { synthTeams } from './sim-kit';
import type { Play } from './types';

const dt = 1 / 60;
const teams = synthTeams(0.62);
function play(seed = 42) {
  const p = lineUp(teams.off, teams.def, 'pass', 'slants', 'inside', 35, 26, rng(seed));
  snap(p);
  p.passType = 'touch';
  return p;
}
const slot = (p: Play, name: string) => p.bodies.find((b) => b.slot === name)!;
function run(p: Play, ticks: number) {
  for (let i = 0; i < ticks && !p.end; i++) step(p, dt, null);
}

describe('receiver taps and the catch window', () => {
  it('accepts a quick tap after the snap and releases it on the first legal step, including changing the read', () => {
    const p = play();
    const z = slot(p, 'Z');
    expect(throwToReceiver(p, slot(p, 'LT').id)).toBe(false);
    expect(throwToReceiver(p, p.qb.id)).toBe(false);
    expect(throwToReceiver(p, p.rb.id)).toBe(true);
    run(p, 15);
    expect(p.ball).toBeNull();
    expect(throwToReceiver(p, z.id)).toBe(true);
    expect(passRead(p, 'touch', 10, null)?.id).toBe(z.id);
    run(p, 3);
    expect(p.ball?.target).toBe(z.id);
    expect(p.ball?.t0).toBeCloseTo(0.3);
    expect(p.queuedReceiver).toBeUndefined();
    expect(throwToReceiver(p, p.rb.id)).toBe(false);
  });

  it('respects the tapped receiver even at the same point of a crossing route', () => {
    const p = play();
    run(p, 60);
    const x = slot(p, 'X');
    const z = slot(p, 'Z');
    Object.assign(z, { x: x.x, y: x.y, vx: x.vx, vy: x.vy, route: x.route.slice(), p: x.p });
    p.rand = () => 0.5;
    expect(throwToReceiver(p, z.id)).toBe(true);
    expect(p.ball?.target).toBe(z.id);
    expect(z.job).toBe('track');
    expect(x.job).toBe('route');
    expect(dist(p.aim!, p.ball!.to)).toBeLessThan(1e-5);
  });

  it('leads a receiver already in stride farther than one still accelerating', () => {
    const p = play();
    const x = slot(p, 'X');
    x.route = [{ x: x.x, y: 95 }];
    const standing = receiverLead(p, x, 'bullet');
    x.vy = 8;
    const moving = receiverLead(p, x, 'bullet');
    expect(moving.y).toBeGreaterThan(standing.y + 0.5);
    expect(receiverLead(p, x, 'lob').y).toBeGreaterThan(moving.y);
  });

  it('shows a two-receiver progression but lets the thumb override it immediately', () => {
    const p = play();
    run(p, 31);
    const z = slot(p, 'Z');
    const first = passRead(p, 'bullet', 10, null)!;
    expect(['SL', 'X']).toContain(p.bodies[first.id].slot);
    expect(passRead(p, 'bullet', 10, first.id, z.id)?.id).toBe(z.id);
    expect(throwToReceiver(p, z.id)).toBe(true);
    expect(p.ball?.target).toBe(z.id);
  });

  it('warns of a stride-for-stride defender downfield even when the landing spot looks empty', () => {
    const p = play();
    run(p, 60);
    const x = slot(p, 'X');
    const cb = slot(p, 'CB1');
    Object.assign(x, { x: 15, y: 46, vx: 0, vy: 8.6, route: [{ x: 15, y: 80 }] });
    for (const d of p.bodies) if (d.side === 'D') d.y = 85;
    expect(readWindow(p, x, 'touch', 10).tight).toBe(false);
    Object.assign(cb, { x: 15.4, y: 46, vx: 0, vy: 8.6, p: x.p });
    expect(readWindow(p, x, 'touch', 10).tight).toBe(true);
  });

  it('reads the catch point, the first down line and the pass lane without using the play RNG or changing physics', () => {
    const p = play();
    run(p, 60);
    const x = slot(p, 'X');
    const cb = slot(p, 'CB1');
    Object.assign(x, { x: 25, y: 43, vx: 0, vy: 0, route: [], sit: true });
    for (const d of p.bodies) if (d.side === 'D') d.y = 85;
    const open = readWindow(p, x, 'bullet', 6);
    expect(open.tight).toBe(false);
    expect(open.score).toBeGreaterThan(readWindow(p, x, 'bullet', 10).score);
    Object.assign(cb, { x: x.x, y: x.y - 0.5, vx: 0, vy: 0 });
    const tight = readWindow(p, x, 'bullet', 6);
    expect(tight.tight).toBe(true);
    expect(tight.score).toBeLessThan(open.score);
    p.rand = () => { throw new Error('reticle consumed a seeded roll'); };
    const before = JSON.stringify(p);
    const read = passRead(p, 'touch', 9, null)!;
    expect(isLine(p.bodies[read.id])).toBe(false);
    expect(JSON.stringify(p)).toBe(before);
  });
});

// A controlled catch point. The DB cannot swat in the lane before the ball arrives.
function incoming(roll: number, contested = false, y = 50) {
  const p = play();
  const off = slot(p, 'X');
  const cb = slot(p, 'CB1');
  for (const b of p.bodies) if (b.side === 'D') b.y = 85;
  Object.assign(off, { x: 15, y, vx: 0, vy: 0, job: 'track' });
  if (contested) Object.assign(cb, { x: 15.3, y, vx: 0, vy: 0 });
  Object.assign(p, { phase: 'air', carrier: null, t: 0.99, rand: () => roll });
  p.ball = { from: { x: 26, y: 32 }, to: { x: 15, y }, t0: 0, t1: 1, peak: 2, target: off.id };
  return p;
}

function arrival(secure: boolean, roll: number, contested = false, y = 50) {
  const p = incoming(roll, contested, y);
  if (secure) {
    expect(secureCatch(p)).toBe(true);
    expect(secureCatch(p)).toBe(false);
  }
  run(p, 1);
  return p;
}

describe('a swipe through the catch', () => {
  const cut = { kind: 'juke', dir: -1 } as const;
  const spin = { kind: 'spin' } as const;

  it('accepts one late move for the intended receiver and charges it only on possession', () => {
    const p = incoming(0.2);
    const id = slot(p, 'X').id;
    p.t = 0.75;
    expect(catchMove(p, id, cut)).toBe(false);
    p.t = 0.85;
    expect(catchMove(p, p.rb.id, cut)).toBe(false);
    const fuel = p.stamina;
    expect(catchMove(p, id, cut)).toBe(true);
    expect(catchMove(p, id, spin)).toBe(false);
    expect(p.stamina).toBe(fuel);
    expect(p.used.juke).toBeUndefined();
    run(p, 10);
    expect(p.move).toMatchObject({ ...cut, gather: true });
    expect(p.stamina).toBeLessThan(fuel);
    expect(p.used.juke).toBe(1);
    expect(p.carrier?.act).toBe('catch');
    expect(catchMove(p, id, spin)).toBe(false);
    run(p, 8);
    expect(p.carrier?.act).toBe('juke');
    expect(p.carrier!.vx).toBeLessThan(0);
  });

  it('accepts a release crossing the catch, with the normal cooldown and no late replay', () => {
    const p = arrival(false, 0.2);
    run(p, 6);
    expect(catchMove(p, p.rb.id, spin)).toBe(false);
    expect(catchMove(p, p.catcher!.id, spin)).toBe(true);
    expect(p.used.spin).toBe(1);
    expect(catchMove(p, p.catcher!.id, cut)).toBe(false);
    const late = arrival(false, 0.2);
    run(late, 10);
    expect(catchMove(late, late.catcher!.id, cut)).toBe(false);
  });

  it('gives SECURE priority and ignores a throwaway, a different catcher or a score', () => {
    const p = incoming(0.2);
    const id = slot(p, 'X').id;
    expect(catchMove(p, id, cut)).toBe(true);
    expect(secureCatch(p)).toBe(true);
    expect(p.ball?.firstStep).toBeUndefined();
    expect(catchMove(p, id, spin)).toBe(false);
    run(p, 1);
    expect(p.end?.text).toBe('SECURE CATCH');
    expect(catchMove(p, id, spin)).toBe(false);
    const away = incoming(0.2);
    away.ball!.away = true;
    expect(catchMove(away, id, spin)).toBe(false);
    const tip = incoming(0.2);
    Object.assign(slot(tip, 'X'), { x: 8 });
    Object.assign(slot(tip, 'Z'), { x: 15, y: 50, vx: 0, vy: 0 });
    expect(catchMove(tip, id, cut)).toBe(true);
    run(tip, 1);
    expect(tip.catcher?.id).toBe(slot(tip, 'Z').id);
    const score = incoming(0.2, false, 102);
    expect(catchMove(score, id, cut)).toBe(true);
    run(score, 1);
    expect(score.end?.kind).toBe('td');
    for (const play of [tip, score, p]) expect(play.used.juke).toBeUndefined();
  });

  it('keeps the same contested receptions, picks and incompletions at every roll', () => {
    for (let i = 0; i < 100; i++) {
      const live = arrival(false, i / 100, true);
      const p = incoming(i / 100, true);
      expect(catchMove(p, slot(p, 'X').id, cut)).toBe(true);
      run(p, 1);
      expect(p.catcher?.id).toBe(live.catcher?.id);
      expect(p.end?.kind).toBe(live.end?.kind);
      expect(p.used.juke ?? 0).toBe(p.catcher ? 1 : 0);
    }
  });

  it('gives a DB on the catch a better wrap against a swipe into him than away', () => {
    const tackle = (dir: -1 | 1) => {
      const p = incoming(0.2);
      expect(catchMove(p, slot(p, 'X').id, { kind: 'juke', dir })).toBe(true);
      run(p, 1);
      const c = p.catcher!;
      const d = slot(p, 'CB1');
      Object.assign(d, { x: c.x + 0.41, y: c.y + 0.23, vx: 0, vy: -3, readUntil: 0 });
      d.p = { ...d.p, a: { ...d.p.a, PUR: 65, TAK: 65 } };
      c.p = { ...c.p, a: { ...c.p.a, JKM: 93, BTK: 65 } };
      p.rand = () => 0.72;
      step(p, dt, { x: 0, y: 1 });
      return p;
    };
    expect(tackle(1).end?.kind).toBe('tackle');
    expect(tackle(-1).events).toContain('beat:juke');
  });
});

describe('optional SECURE catch', () => {
  it('keeps the normal catch live and spots a possession catch at the receiver', () => {
    const live = arrival(false, 0.2);
    expect(live.phase).toBe('run');
    expect(live.end).toBeNull();
    const down = arrival(true, 0.2);
    expect(down.end).toMatchObject({ caught: true, kind: 'tackle', text: 'SECURE CATCH', gain: 15 });
    expect(down.events).toContain('catch-secure');
    expect(secureCatch(down)).toBe(false);
    expect(arrival(true, 0.2, false, 102).end?.kind).toBe('td');
  });

  it('wins more contested catches without changing the interception chance', () => {
    let extra = 0;
    for (let i = 0; i < 100; i++) {
      const live = arrival(false, i / 100, true);
      const down = arrival(true, i / 100, true);
      expect(down.end?.kind === 'int').toBe(live.end?.kind === 'int');
      extra += Number(!!down.catcher) - Number(!!live.catcher);
    }
    expect(extra).toBeGreaterThan(6);
    expect(extra).toBeLessThan(20);
  });

  it('cannot request possession before the pass or on a throwaway', () => {
    const p = play();
    run(p, 45);
    expect(secureCatch(p)).toBe(false);
    p.qb.x = p.bx + 6;
    expect(throwAway(p)).toBe(true);
    expect(secureCatch(p)).toBe(false);
  });
});

// Codex (OpenAI) · Astra. Per-play state, contact and clock checks for the
// stand-up pass rusher, defensive promos and special teams. No card edits.
import { describe, expect, it } from 'vitest';
import { rng } from '../../engine/rng';
import { fgInRange, fgMax, kick, kickHeat, kickWindow, newGame, startPlay } from './drive';
import { flipPlay, lineUp, scramble, snap, step, throwTo } from './engine';
import { ABILITY_TEXT, abilityToPop } from './hud';
import { synthTeams } from './sim-kit';
import type { Play, RunInput } from './types';

const slot = (p: Play, name: string) => p.bodies.find((b) => b.slot === name)!;
const dt = 1 / 60;
function advance(p: Play, n: number, input: RunInput = null) {
  for (let i = 0; i < n && !p.end; i++) step(p, dt, input);
}
function lineup(call: 'pass' | 'run' = 'pass', flip = false) {
  const { off, def } = synthTeams(0.65);
  const p = lineUp(off, def, call, 'slants', 'outside', 40, 26.67, rng(183));
  if (flip) flipPlay(p);
  for (const b of p.bodies) b.on = [];
  snap(p);
  return p;
}

describe('a linebacker with Edge Threat', () => {
  // Isolate his first unobstructed plant after the handoff or tuck.
  function rep(side: number, armed: boolean, qb: boolean, wide = true, held = false) {
    const p = lineup(qb ? 'pass' : 'run', side < 0);
    const lb = slot(p, 'SLB');
    if (armed) lb.on = ['edge-threat'];
    advance(p, 36);
    if (qb) {
      expect(p.fired).toBeUndefined();
      expect(scramble(p)).toBe(true);
    }
    const c = p.carrier!;
    expect(c).toBe(qb ? p.qb : p.rb);
    const x = p.bx + side * (wide ? 3.5 : 0.1);
    Object.assign(c, { x, y: p.los - 2.5, vx: wide ? side * 6 : 0, vy: 4, trail: [] });
    Object.assign(lb, { x: p.bx + side * 2.5, y: p.los + 4, vx: 0, vy: 0, readUntil: 0, heldUntil: 0 });
    if (held) {
      const te = slot(p, 'TE');
      Object.assign(te, { x: lb.x, y: lb.y - 0.6, heldUntil: p.t + 1, vx: 0, vy: 0 });
      lb.blocker = te.id;
      lb.heldUntil = p.t + 0.5;
    }
    advance(p, 6, { x: wide ? side : 0, y: 0.75 });
    return { p, lb, dx: (lb.x - p.bx) * side };
  }

  it.each([-1, 1])('gets wider on a stretch or a tucked QB, side %i', (side) => {
    for (const qb of [false, true]) {
      const base = rep(side, false, qb);
      const edge = rep(side, true, qb);
      expect(edge.dx).toBeGreaterThan(base.dx + 0.01);
      expect(base.p.fired).toBeUndefined();
      expect(edge.p.events.filter((e) => e.startsWith('ability:'))).toEqual(['ability:edge-threat:' + edge.lb.id]);
      expect(edge.p.end).toBeNull();
    }
  });
  it('honors his block and stays honest on an inside cut', () => {
    const held = rep(1, true, false, true, true);
    expect(held.lb.act).toBe('block');
    expect(held.p.fired).toBeUndefined();
    const inside = rep(1, true, true, false);
    expect(inside.p.fired).toBeUndefined();
    expect(inside.dx).toBe(rep(1, false, true, false).dx);
  });
});

describe('a single defensive Heat Check against a hot QB', () => {
  function pressure(hot = true) {
    const p = lineup();
    p.fire = hot;
    for (const d of p.bodies) {
      if (d.job !== 'rush') continue;
      d.winAt = d.slot === 'RE' ? 2.24 : 2.35;
      d.on = ['heat-check'];
    }
    advance(p, 118);
    return p;
  }

  it('lets one nearby lineman shed early, even if several are live', () => {
    const hot = pressure(), cold = pressure(false);
    const end = slot(hot, 'RE');
    expect(end.winAt).toBeCloseTo(2.12);
    expect(slot(cold, 'RE').winAt).toBe(2.24);
    expect(hot.pressure).toBeGreaterThan(cold.pressure);
    expect(hot.heatResponder).toBe(end.id);
    expect(cold.heatResponder).toBeUndefined();
    expect(abilityToPop(hot.events, { done: false })).toEqual({ id: 'heat-check', body: end.id });
    expect(ABILITY_TEXT['heat-check']).toBe('HEAT CHECK');
    expect(hot.rand()).toBe(cold.rand());
    hot.events.length = 0;
    advance(hot, 5);
    expect(slot(hot, 'LE').winAt).toBe(2.35);
    slot(hot, 'CB1').on = ['heat-check'];
    expect(throwTo(hot, slot(hot, 'X'), 'touch')).toBe(true);
    expect(hot.events.some((e) => e.startsWith('ability:heat-check'))).toBe(false);
    expect(hot.fired).toEqual(['ability:heat-check:' + end.id]);
  });

  function quick(slots: string[], hot = true, beaten = false, armed = true) {
    const p = lineup();
    p.fire = hot;
    advance(p, 44);
    p.bust = undefined;
    const x = slot(p, 'X');
    for (const name of slots) {
      const d = slot(p, name);
      d.on = armed ? ['heat-check'] : [];
      d.x = x.x + (name === 'CB1' ? 1 : 2);
      d.y = x.y;
      d.brokenUntil = beaten ? 2 : 0;
    }
    expect(throwTo(p, x, 'touch', x.id)).toBe(true);
    return p;
  }

  it.each(['CB1', 'WLB', 'FS'])('a live %s breaks sooner on a nearby throw with no reroll', (name) => {
    const hot = quick([name]);
    const plain = quick([name], true, false, false);
    const b = slot(hot, name);
    expect(hot.ball).toEqual(plain.ball);
    expect(b.breakAt).toBeCloseTo(slot(plain, name).breakAt - 0.055);
    expect(b.breakAt).toBeGreaterThanOrEqual(hot.t + 0.09);
    expect(hot.heatResponder).toBe(b.id);
    expect(hot.rand()).toBe(plain.rand());
  });

  it('picks the nearest live defender and respects a lost route or cold QB', () => {
    const p = quick(['WLB', 'FS', 'CB1']);
    expect(p.heatResponder).toBe(slot(p, 'CB1').id);
    expect(quick(['WLB'], false).heatResponder).toBeUndefined();
    expect(quick(['CB1'], true, true).heatResponder).toBeUndefined();
  });

  it('replays the original activation roll on both phones, with no extra random draw', () => {
    const { off, def } = synthTeams(0.65);
    for (const b of def.dl) b.abil = ['heat-check'];
    const play = (seed: string) => {
      const g = newGame(off, def, seed);
      g.fire = true;
      const p = startPlay(g, 'pass');
      snap(p);
      advance(p, 300);
      expect(p.end?.kind).toBe('sack');
      return { events: p.events, end: p.end, who: p.heatResponder, next: p.rand(),
        active: p.bodies.filter((b) => b.on?.includes('heat-check')).map((b) => b.id) };
    };
    // An eligible player whose teammate gets home first stays quiet.
    const late = play('astra:promo-heat');
    expect(late.active.length).toBe(1);
    expect(late.who).toBeUndefined();
    const first = play('astra:promo-heat-2');
    expect(first.active).toContain(first.who);
    expect(play('astra:promo-heat-2')).toEqual(first);
  });
});

describe('Heat Check kicker', () => {
  function game(distance: number, hot: boolean) {
    const { off, def } = synthTeams(0.65);
    off.k.abil = hot ? ['heat-check'] : [];
    const g = newGame(off, def, 'long-kick');
    g.ballOn = 117 - distance;
    return g;
  }

  it('matches the visible meter on a long kick, no extra range or automatic points', () => {
    const cold = game(43, false), hot = game(43, true);
    expect(kickHeat(hot)).toBe(true);
    expect(fgMax(cold)).toBe(fgMax(hot));
    expect(kickWindow(hot) - kickWindow(cold)).toBeCloseTo(0.036);
    const aim = kickWindow(cold) + 0.015;
    expect(kick(hot, aim).points).toBe(3);
    expect(kick(cold, aim).points).toBe(0);
    expect(kick(game(43, true), 0.9).points).toBe(0);
    const far = game(68, true);
    expect(fgInRange(far)).toBe(false);
    expect(kickHeat(far)).toBe(false);
    expect(kick(far, 0).points).toBe(0);
    expect(kickWindow(game(39, true))).toBe(kickWindow(game(39, false)));
  });

  it('builds the timing margin smoothly without making a longer kick easier', () => {
    let previous = kickWindow(game(39, true));
    for (let distance = 40; distance <= 45; distance++) {
      const hot = game(distance, true);
      expect(kickHeat(hot)).toBe(true);
      expect(kickWindow(hot)).toBeLessThan(previous);
      expect(kickWindow(hot)).toBeGreaterThan(kickWindow(game(distance, false)));
      previous = kickWindow(hot);
    }
  });
});

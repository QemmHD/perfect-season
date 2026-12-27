// Codex (OpenAI) · Astra. Decisions taken by a player on a live snap.
import { describe, expect, it } from 'vitest';
import { rng } from '../../engine/rng';
import { canEvade, dist, evadePressure, flipPlay, giveUp, keepOption, keeperLane, lineUp, optionRead, pocketThreat, scramble, snap, step, throwErrorRadius, throwToReceiver } from './engine';
import { fixtureTeams } from './sim-kit';
import type { Play, RunInput } from './types';

const teams = fixtureTeams('gold');
const create = (call: 'pass' | 'run', seed = 16, difficulty = 0) =>
  lineUp(teams.off, teams.def, call, 'mesh', 'option', 35, 26.67, rng(seed), difficulty);
const tick = (p: Play, n: number, input: RunInput = null) => {
  for (let i = 0; i < n && !p.end; i++) step(p, 1 / 60, input);
};

describe('Read Option', () => {
  it.each([false, true])('reads an unblocked end from his feet in either formation, flip %s', (flip) => {
    for (const crash of [true, false]) {
      const p = create('run');
      p.option!.crash = crash;
      if (flip) expect(flipPlay(p)).toBe(true);
      expect(optionRead(p)).toBeNull();
      expect(keepOption(p)).toBe(false);
      const end = p.bodies[p.option!.edge];
      expect(end.slot).toBe('LE');
      expect(end.blocker).toBeUndefined();
      expect(Math.sign(keeperLane(p) - p.bx)).toBe(flip ? 1 : -1);
      snap(p);
      expect(optionRead(p)).toBe('watch');
      tick(p, 18);
      expect(optionRead(p)).toBe(crash ? 'keep' : 'give');
      expect(end.heldUntil).toBe(0);
      // Cues follow movement even if the internal key is changed.
      p.option!.crash = !crash;
      expect(optionRead(p)).toBe(crash ? 'keep' : 'give');
    }
  });

  it('waits for the mesh, gives by default and never transfers back after a keeper', () => {
    for (const keep of [true, false]) {
      const p = create('run');
      p.option!.crash = keep;
      snap(p);
      tick(p, 41);
      expect(p.phase).toBe('drop');
      expect(p.carrier).toBe(p.qb);
      expect(dist(p.qb, p.rb)).toBeLessThan(1.5);
      expect(evadePressure(p, null)).toBe(false);
      if (keep) {
        expect(keepOption(p)).toBe(true);
        expect(keepOption(p)).toBe(false);
        expect(optionRead(p)).toBe('locked');
      }
      tick(p, 12);
      const runner = keep ? p.qb : p.rb;
      expect(p.phase).toBe('run');
      expect(p.carrier).toBe(runner);
      expect(optionRead(p)).toBeNull();
      expect(keepOption(p)).toBe(false);
      expect(throwToReceiver(p, p.rb.id)).toBe(false);
      expect(giveUp(p, 'slide')).toBe(false);
      tick(p, 15);
      expect(p.carrier).toBe(runner);
      expect(p.events.filter((e) => e === 'keeper' || e === 'handoff')).toEqual([keep ? 'keeper' : 'handoff']);
      if (keep) {
        expect(p.rb.y).toBeGreaterThan(p.qb.y);
        expect(p.qb.x).toBeLessThan(p.bx - 1.45);
      }
    }
  });

  it('provides an outside landmark until a stick takes over', () => {
    const x = (stick: RunInput) => {
      const p = create('run');
      p.option!.crash = true;
      snap(p);
      keepOption(p);
      tick(p, 79, stick);
      return p.qb.x;
    };
    expect(x({ x: 1, y: 0 }) - x(null)).toBeGreaterThan(1);
  });

  it.each([-0.5, 0, 1])('rewards reading the same front at defensive IQ %s', (iq) => {
    const gain = (seed: number, crash: boolean, keep: boolean) => {
      const p = create('run', seed, iq);
      if (seed % 2) flipPlay(p);
      p.option!.crash = crash;
      snap(p);
      tick(p, 30);
      if (keep) keepOption(p);
      tick(p, 1320);
      expect(p.end).toBeDefined();
      return p.end!.gain;
    };
    for (const crash of [true, false]) {
      const leads = Array.from({ length: 12 }, (_, i) => gain(i + 1, crash, crash) - gain(i + 1, crash, !crash));
      expect(leads.filter((d) => d > 0).length).toBeGreaterThan(7);
      expect(gain(123, crash, true)).toBe(gain(123, crash, true));
    }
  });
});

describe('QB pocket step', () => {
  it('follows the stick once, then resets his feet and retains passing', () => {
    const p = create('pass');
    expect(p.option).toBeUndefined();
    expect(keepOption(p)).toBe(false);
    snap(p);
    expect(canEvade(p)).toBe(false);
    tick(p, 72);
    const x = p.qb.x;
    const baseline = throwErrorRadius(p, 12);
    expect(evadePressure(p, { x: -1, y: 0 })).toBe(true);
    expect(evadePressure(p, { x: 1, y: 0 })).toBe(false);
    expect(throwErrorRadius(p, 12)).toBeGreaterThan(baseline + 0.3);
    tick(p, 12);
    expect(p.qb.x).toBeLessThan(x - 0.45);
    expect(p.qb.act).toBe('juke');
    tick(p, 30);
    const expected = throwErrorRadius({ ...p, evade: undefined }, 12);
    expect(throwErrorRadius(p, 12)).toBe(expected);
    expect(evadePressure(p, null)).toBe(false);
    expect(throwToReceiver(p, p.rb.id)).toBe(true);
    expect(p.phase).toBe('air');
  });

  it('taps away from a free rusher, still allows an instant throw and can be caught', () => {
    for (const release of [true, false]) {
      const p = create('pass');
      snap(p);
      tick(p, 90);
      const edge = p.bodies.find((b) => b.slot === 'LE')!;
      edge.winAt = 0;
      edge.x = p.qb.x - (release ? 1.45 : 0.48);
      edge.y = p.qb.y;
      expect(pocketThreat(p)?.defender).toBe(edge);
      expect(evadePressure(p, null)).toBe(true);
      expect(p.evade!.dir.x).toBeGreaterThan(0);
      if (release) {
        expect(throwToReceiver(p, p.rb.id)).toBe(true);
        expect(p.phase).toBe('air');
      } else {
        tick(p, 2);
        expect(p.end?.kind).toBe('sack');
      }
    }
  });
  it('respects a queued throw and normal run rules', () => {
    const p = create('pass');
    snap(p);
    expect(throwToReceiver(p, p.rb.id)).toBe(true);
    expect(evadePressure(p, null)).toBe(false);
    tick(p, 21);
    expect(p.phase).toBe('air');
    expect(evadePressure(p, null)).toBe(false);
    const q = create('pass');
    snap(q);
    tick(q, 60);
    expect(evadePressure(q, null)).toBe(true);
    expect(scramble(q)).toBe(true);
    tick(q, 4);
    expect(q.phase).toBe('run');
    expect(throwToReceiver(q, q.rb.id)).toBe(false);
  });
});

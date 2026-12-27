// Codex (OpenAI) · Regression checks around the existing seeded rival.
import { describe, expect, it } from 'vitest';
import { fieldAt, fieldCam } from '../pixel/field';
import { stickDown, stickGeom, stickIdle, stickMove, stickOut } from '../stick';
import type { StopInput, StopResult } from '../stops/types';
import { autoplay } from './autopilot';
import { newGame, startPlay } from './drive';
import { dist, snap, step } from './engine';
import { type FbKit, pocketLead } from './render';
import { fixtureTeams, LEVELS } from './sim-kit';
import { containPoint, FootballStop, footballStop, type FootballStopSeries, switchDefender } from './stop';

const idle: StopInput = { x: 0, y: 0, a: false, b: false, c: false, pressA: false, pressB: false, pressC: false };
const dt = 1 / 60;
function config(seed: string, index = 0, series: FootballStopSeries = {}) {
  const { off, def } = fixtureTeams('gold');
  const kit = { jersey: '#aa1313', trim: '#ffffff', pants: '#ffffff', helmet: '#ffffff',
    stripe: '#000000', socks: '#001122', shoes: '#ffffff', mask: '#ffffff' } satisfies FbKit;
  const field = { homeC1: '#aa1313', homeC2: '#ffffff', homeName: 'Home',
    awayC1: '#111122', awayC2: '#eeeeee', awayName: 'Away' };
  return { offense: off, defense: def, seed, index, series, ourKit: kit, theirKit: kit, field, ...LEVELS.pro };
}

describe('a solo opponent drive', () => {
  for (const level of [LEVELS.rookie, LEVELS.pro, LEVELS.legend]) {
    it('preserves the original idle pilot at skill ' + level.skill, () => {
      const series: FootballStopSeries = {};
      const cfg = { ...config('stop-check:1'), ...level, series };
      const seed = 'ai:' + cfg.seed;
      const expected = newGame(cfg.offense, cfg.defense, seed, 4, cfg.defIQ);
      autoplay(expected, cfg.skill, seed);
      for (let index = 0; index < 4; index++) {
        const session = footballStop({ ...cfg, index });
        let result: StopResult | null = null;
        for (let tick = 0; tick < 30000 && !result; tick++) result = session.step(idle);
        const end = expected.ends[index];
        expect(result?.mark).toBe(end === 'TIME' ? 'DOWNS' : end);
        expect(session.step(idle)).toBe(result);
        session.dispose();
      }
      expect(series.checkpoint?.state.ends).toEqual(expected.ends);
      expect(series.checkpoint?.state.score).toBe(expected.score);
      expect(series.checkpoint?.state.plays).toBe(expected.plays);
    });
  }

  it('selects all eleven positions before a snap without advancing the opponent or publishing a result', () => {
    const cfg = config('roles');
    const s = new FootballStop(cfg);
    const seen = new Set<number>();
    for (const count of [3, 4, 2, 2]) {
      for (let i = 0; i < count; i++) {
        seen.add(s.selected.id);
        expect(s.view().a).toBe('READY');
        s.step({ ...idle, pressC: true });
      }
      s.step({ ...idle, pressB: true });
    }
    expect(seen.size).toBe(11);
    expect(s.play.t).toBe(0);
    expect(s.selected.slot).toBe('MLB');
    s.step({ ...idle, pressA: true });
    expect(s.play.phase).toBe('drop');
    expect(s.view().b).toBe('CONTAIN');
    s.dispose();
    expect(cfg.series.checkpoint).toBeUndefined();
    expect(s.step(idle)).toBeNull();
  });

  it('keeps the same kickoff and first call when resuming an AI series without a checkpoint', () => {
    const cfg = config('resume');
    const s = new FootballStop(cfg);
    for (let i = 0; i < 30000; i++) if (s.step(idle)) break;
    expect(cfg.series.checkpoint?.state.drive).toBe(1);
    const carried = new FootballStop({ ...cfg, index: 1 });
    const joined = new FootballStop({ ...cfg, index: 1, series: {} });
    expect(joined.game.ends).toEqual(carried.game.ends);
    expect(joined.game.playNo).toBe(carried.game.playNo);
    expect(joined.game.ballOn).toBe(carried.game.ballOn);
    expect(joined.game.streak).toBe(carried.game.streak);
    expect(joined.play.call).toBe(carried.play.call);
    expect(joined.play.concept).toBe(carried.play.concept);
    expect(joined.play.coverage).toBe(carried.play.coverage);
  });

  it('maps both stick axes and applies analog throttle', () => {
    function travel(x: number, y: number) {
      const s = new FootballStop(config('throttle'));
      const d = s.selected;
      const origin = { x: d.x, y: d.y };
      s.step({ ...idle, pressA: true });
      for (let i = 0; i < 20; i++) s.step({ ...idle, x, y });
      return { x: d.x - origin.x, y: d.y - origin.y, distance: dist(d, origin) };
    }
    expect(travel(1, 0).x).toBeGreaterThan(0.7);
    expect(travel(0, -1).y).toBeGreaterThan(0.7);
    expect(travel(0, 1).y).toBeLessThan(-0.7);
    expect(travel(-1, 0).x).toBeLessThan(-0.7);
    expect(travel(0.34, 0).distance).toBeLessThan(travel(1, 0).distance);
  });

  it('honors a ten-pixel coverage step after the shared thumb dead zone', () => {
    const geom = stickGeom({ x: 0, y: 260, w: 154, h: 308 }, { x: 70, y: 496 }, 52, { sprint: false });
    const down = { id: 3, x: 70, y: 496, t: 0 };
    const start = stickDown(stickIdle(geom), down, geom);
    function move(dx: number) {
      const { x, y } = stickOut(stickMove(start, { ...down, x: down.x + dx, t: 20 }, geom), geom);
      const s = new FootballStop(config('throttle'));
      const b = s.selected, before = { x: b.x, y: b.y };
      s.step({ ...idle, pressA: true });
      for (let i = 0; i < 20; i++) s.step({ ...idle, x, y });
      return { x: b.x - before.x, y: b.y - before.y };
    }
    expect(move(6)).toEqual(move(0));
    expect(move(10).x).toBeGreaterThan(0.1);
    expect(move(-10).x).toBeCloseTo(-move(10).x);
    expect(move(10).y).toBeCloseTo(0);
    expect(move(10).x).toBeLessThan(move(24).x);
  });

  it('keeps the sideline pocket clear of either resting stick with and without a notch', () => {
    for (const [w, h, inset] of [[568, 320, 0], [667, 375, 0], [812, 375, 44], [844, 390, 59], [956, 440, 62]]) {
      for (const defending of [true, false]) {
        const cam = fieldCam(w, h, 26, 25);
        const lead = pocketLead(cam, defending, inset);
        cam.fy = 25 + Math.min(11, lead);
        const location = fieldAt(cam, 26, 25);
        expect(location.x).toBeGreaterThanOrEqual((defending ? 144 : 122) + inset + 16);
        expect(location.x).toBeLessThan(w * 0.4);
      }
    }
  });
});

function isolated() {
  const cfg = config('collision');
  const p = startPlay(newGame(cfg.offense, cfg.defense, cfg.seed), 'pass');
  snap(p);
  p.t = 1;
  const d = p.bodies.find(b => b.slot === 'MLB')!;
  for (const b of p.bodies) {
    b.stunUntil = b === d ? 0 : 12;
    b.x = 43;
    b.y = 48;
  }
  p.rand = () => 0.5;
  return { p, d };
}

describe('one defender controls a real play', () => {
  it('keeps assisted coverage on the player’s recognition delay and still rewards a manual read', () => {
    function read(x: number, contain: boolean) {
      const s = new FootballStop(config('jump'));
      const { p, d } = isolated();
      s.play = p;
      s.selected = d;
      p.phase = 'air';
      p.carrier = null;
      p.ball = { from: { x: 27, y: 20 }, to: { x: 30, y: 36 }, t0: 1, t1: 2, peak: 2 };
      Object.assign(d, { x: 22, y: 31, breakAt: 1.5 });
      for (let i = 0; i < 10; i++) s.step({ ...idle, x, b: contain });
      return d.x;
    }
    expect(read(0, true)).toBe(read(0, false));
    expect(read(1, false)).toBeGreaterThan(read(0, true));
  });

  it('does not let repeated shed presses erase pass protection', () => {
    const cfg = config('shed');
    const s = new FootballStop(cfg);
    const p = s.play = startPlay(s.game, 'pass');
    const d = s.selected = p.bodies.find(b => b.slot === 'LE')!;
    snap(p);
    s.ai.readAt = 4;
    d.winAt = 3.4;
    for (let i = 0; i < 23; i++) s.step(idle);
    s.step({ ...idle, pressA: true });
    const after = d.winAt;
    expect(after).toBeLessThan(3.4);
    expect(after).toBeGreaterThan(3);
    for (let i = 0; i < 56; i++) s.step({ ...idle, pressA: true });
    expect(d.winAt).toBe(after);
    expect(s.view().ready).toBe(0);
  });

  it('only switches to a free teammate and offers outside leverage against the current stride', () => {
    const { p, d } = isolated();
    p.phase = 'run';
    p.carrier = p.rb;
    Object.assign(p.rb, { x: 29, y: 26, vx: 2, vy: 5 });
    Object.assign(d, { x: 34, y: 32 });
    const free = p.bodies.find(b => b.slot === 'SS')!;
    Object.assign(free, { x: 32, y: 28, stunUntil: 0 });
    expect(switchDefender(p, d)).toBe(free);
    expect(containPoint(p, d)!.x).toBeGreaterThan(p.rb.x);
    free.dive = { until: 2, vx: 1, vy: 0 };
    expect(switchDefender(p, d)).toBe(d);
  });

  it('requires actual contact and commits a mistimed tackle past a cutting runner', () => {
    function test(gap: number) {
      const { p, d } = isolated();
      p.phase = 'run';
      p.carrier = p.rb;
      Object.assign(p.rb, { x: 28, y: 32 });
      Object.assign(d, { x: 28, y: 32 + gap });
      step(p, dt, null, { id: d.id, steer: null, tackle: true, swat: false });
      return { p, d };
    }
    const near = test(2.3);
    expect(near.d.dive === null).toBe(false);
    expect(near.p.end).toBeNull();
    for (let i = 0; i < 26; i++) step(near.p, dt, null);
    expect(near.p.end?.kind).toBe('tackle');
    const missed = test(3);
    missed.p.rb.x += 2.5;
    for (let i = 0; i < 26; i++) step(missed.p, dt, null);
    expect(missed.p.end).toBeNull();
    expect(missed.d.stunUntil).toBeGreaterThan(missed.p.t);
    expect(test(8).d.dive).toBeNull();
  });

  it('cannot walk through pass protection or force a tackle while held', () => {
    const { p, d } = isolated();
    const block = p.bodies.find(b => b.slot === 'C')!;
    Object.assign(block, { x: 27, y: 30, stunUntil: 0 });
    Object.assign(d, { x: 27, y: 30.91, vy: -5 });
    const ctl = { id: d.id, steer: { x: 0, y: -1 }, swat: false, tackle: false };
    step(p, dt, null, ctl);
    expect(dist(d, block)).toBeGreaterThanOrEqual(0.929);
    p.phase = 'run';
    p.carrier = p.rb;
    Object.assign(p.rb, { x: d.x, y: d.y });
    d.blocker = block.id;
    d.heldUntil = p.t + 0.45;
    step(p, dt, null, { ...ctl, tackle: true });
    expect(d.dive).toBeNull();
    expect(p.end).toBeNull();
  });

  it('trades a pick for a timed swat at the catch, never at a distance or on a throwaway', () => {
    function atCatch(gap: number, swat: boolean, away = false) {
      const { p, d } = isolated();
      p.rand = () => 0.7;
      p.phase = 'air';
      p.carrier = null;
      p.ball = { from: { x: 27, y: 20 }, to: { x: 27, y: 36 }, t0: 0, t1: 1 + dt, peak: 2, away };
      d.x = 27 + gap;
      d.y = 36;
      p.rb.x = 27;
      p.rb.y = 36;
      step(p, dt, null, { id: d.id, steer: { x: 0, y: 0 }, tackle: false, swat });
      return p;
    }
    expect(atCatch(1.2, false).phase).toBe('run');
    expect(atCatch(1.2, true).events).toContain('user-swat');
    expect(atCatch(3, true).phase).toBe('run');
    expect(atCatch(0, true, true).end?.text).toBe('THROWN AWAY');
  });

  it('never asks for or spends a second swat after a defender missed in the lane', () => {
    const s = new FootballStop(config('one attempt'));
    const { p, d } = isolated();
    s.play = p;
    s.selected = d;
    p.phase = 'air';
    p.carrier = null;
    p.ball = { from: { x: 27, y: 20 }, to: { x: 27, y: 36 }, t0: 0, t1: 1.2, peak: 2 };
    Object.assign(d, { x: 27, y: 36 });
    expect(s.view().cue).toContain('Swat now');
    p.ball.tried = [d.id];
    expect(s.view().cue).toContain('Switch');
    expect(s.view().ready).toBe(0);
    s.step({ ...idle, pressA: true });
    const safety = p.bodies.find(b => b.slot === 'FS')!;
    Object.assign(safety, { x: 27, y: 36, stunUntil: 0 });
    s.selected = safety;
    expect(s.view().ready).toBe(1);
    expect(s.view().cue).toContain('Swat now');
    p.ball.away = true;
    expect(s.view().ready).toBe(0);
    expect(s.view().cue).toBe('Throwaway');
  });
});

describe('Third Down camp', () => {
  it('starts on a selected defensive card and only counts live input', () => {
    const cfg = config('third-down-first');
    const ref = new FootballStop(cfg);
    const guest = ref.play.bodies.find(b => b.side === 'D' && b.slot !== 'MLB')!.p.id;
    ref.dispose();
    const turn = new FootballStop({ ...cfg, practice:{yards:6, guest} });
    expect(turn.selected.p.id).toBe(guest);
    expect(turn.view().clock).toContain('3RD & 6');
    turn.step({...idle,pressC:true});
    turn.step({...idle,pressA:true});
    expect(turn.played).toBe(false);
    turn.step({...idle,b:true});
    expect(turn.played).toBe(true);
    turn.dispose();
    expect(cfg.series.checkpoint).toBeUndefined();
  });
  it('ends after the one legal down without settling a drive or accepting a late action', () => {
    for (let i=0; i<50; i++) {
      const cfg = config('third-down-'+i);
      const turn = new FootballStop({...cfg,practice:{yards:i%10+1}});
      let result: StopResult | null = null;
      for (let t=0; t<3600 && !result; t++) result = turn.step(idle);
      expect(result).toBeTruthy();
      expect(['SACK','HELD','INT','FUM','SAF','FIRST','TD']).toContain(result!.mark);
      expect(turn.step({...idle,pressA:true})).toBe(result);
      expect(turn.played).toBe(false);
      expect(cfg.series.checkpoint).toBeUndefined();
      turn.dispose();
    }
  });
});

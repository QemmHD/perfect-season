// Codex (OpenAI) · Local defensive possessions and the unchanged seeded rival.
import { describe, expect, it } from 'vitest';
import { joints, shapeOf } from '../pixel/rig';
import type { StopInput } from '../stops/types';
import { autoplay } from './autopilot';
import { camOf, camStart, camStep, project, screenToCourtAt, type Frame } from './camera';
import { dist, newPossession, pressShoot, releaseShoot, RIM, RIM_H, step } from './engine';
import { newHoopsGame, POSSESSIONS } from './game';
import { Guard } from './guard';
import { DT, MAX_STEPS, synthSquad } from './harness';
import { defensivePose } from './render';
import { hoopsStop, type HoopsStopInput } from './stop';
import type { BallFlight } from './types';

const idle: StopInput = { x: 0, y: 0, a: false, b: false, c: false, pressA: false, pressB: false, pressC: false };
const press = { ...idle, b: true };
const tap = { ...idle, pressA: true };
const zero = { cx: 0, cz: 0 };

function fixture(seed: string, skill: number, defIQ: number): HoopsStopInput {
  const them = synthSquad('attack-' + seed);
  const kit = { jersey: '#123456', shorts: '#000000', trim: '#abcdef', socks: '#222222', shoes: '#ffffff' };
  return {
    seed, skill, defIQ, series: {}, index: 0, ...them, defense: synthSquad('defense-' + seed).five,
    ourKit: kit, theirKit: { ...kit, jersey: '#ffffff' }, court: { c1: '#113355', c2: '#ff9966', abbr: 'TST' },
  };
}

function simulate(o: HoopsStopInput, play: (k: number) => StopInput) {
  const marks: string[] = [];
  for (let index = o.index; index < POSSESSIONS; index++) {
    const turn = hoopsStop({ ...o, index });
    for (let k = 0; k < MAX_STEPS; k++) {
      const mark = turn.step(play(k));
      if (!mark) continue;
      expect(turn.step(tap)).toBe(mark);
      marks.push(mark.mark);
      break;
    }
    turn.dispose();
    turn.dispose();
  }
  expect(marks).toHaveLength(POSSESSIONS - o.index);
  return marks;
}

function court() {
  const p = newPossession(synthSquad('guard-a').five, synthSquad('guard-d').five, [], () => 0.3);
  const g = new Guard(), h = p.bodies[0], d = p.bodies[5];
  Object.assign(h, { cx: 25, cz: 0, act: 'dribble', bounce: 0.45 });
  Object.assign(d, { cx: 27, cz: 0 });
  return { p, g, h, d };
}

const flight = (kind: BallFlight['kind'], arc = 0): BallFlight => ({
  kind, t0: 0, t1: 1, from: { cx: 25, cz: 0, h: 4 }, to: { cx: 29, cz: 0, h: 4 }, who: 1, arc,
});

describe('playable local basketball defense', () => {
  it('keeps all idle marks, including a late join, reserves, earlier substitutions and halftime', () => {
    for (const o of [fixture('easy', 0.39, -0.5), fixture('pro', 0.7, 0), fixture('hard', 0.96, 1)]) {
      const snap = JSON.stringify(o);
      const seed = 'ai:' + o.seed;
      const game = newHoopsGame(o.five, o.defense, seed, POSSESSIONS, o.bench, o.defIQ);
      autoplay(game, o.skill, seed);
      expect(simulate(o, () => idle)).toEqual(game.marks);
      expect(simulate({ ...o, index: 11, series: {} }, () => idle)).toEqual(game.marks.slice(11));
      expect(JSON.stringify(o)).toBe(snap);
    }
  });

  it('lets user decisions change a series, repeatably and independently of an idle series', () => {
    const o = fixture('manual', 0.87, 0.6);
    const play = (k: number) => ({ ...press, pressA: k % 44 === 0, pressC: k % 130 === 0 });
    const marks = simulate(o, play);
    expect(simulate({ ...o, series: {} }, () => idle)).not.toEqual(marks);
    expect(simulate({ ...o, series: {} }, play)).toEqual(marks);
  });

  it('drives both axes through normal acceleration, honors a planted recovery and releases back to the AI', () => {
    const { p, d, g } = court();
    const start = { cx: d.cx, cz: d.cz };
    for (let i = 0; i < 15; i++) {
      g.control(p, idle, { cx: 0.6, cz: 0.8 });
      step(p, DT, null);
      if (!i) expect(dist(start, d)).toBeLessThan(0.1);
    }
    expect(d.cx).toBeGreaterThan(start.cx + 1);
    expect(d.cz).toBeGreaterThan(start.cz + 1);
    d.stunUntil = p.t + 0.5;
    d.vx = d.vz = 0;
    const x = d.cx;
    g.control(p, idle, { cx: -1, cz: 0 });
    step(p, DT, null);
    expect(d.cx).toBe(x);
    p.t += 1;
    g.control(p, idle, zero);
    expect(p.guard).toBeUndefined();
  });

  it('shades a shoulder with PRESS, drains only the active player and restores him on release', () => {
    const { p, d, g } = court();
    g.control(p, press, zero);
    const gap = p.guard!.target!;
    g.control(p, press, { cx: 0, cz: -0.6 });
    expect(p.guard!.target!.cz).toBeLessThan(gap.cz - 1);
    const pace = p.guard!.pace;
    for (let i = 0; i < 450; i++) g.control(p, press, zero);
    expect(d.winded).toBe(true);
    expect(g.view(p).readyB).toBe(0);
    expect(p.guard!.pace).toBeLessThan(pace);
    expect(p.bodies[6].burst).toBe(1);
    for (let i = 0; i < 150; i++) g.control(p, idle, zero);
    expect(d.winded).toBe(false);
    expect(g.view(p).readyB).toBe(1);
  });

  it('retains a chosen player through a pass, ignores rival taps and switches only once per press', () => {
    const { p, g } = court();
    g.select(p, idle, 2);
    expect(g.selected).toBe(5);
    g.select(p, idle, 8);
    p.handler = null;
    p.ball = flight('pass');
    g.follow(p);
    expect(g.selected).toBe(8);
    g.select(p, { ...idle, pressC: true }, null);
    const replacement = g.selected;
    expect(replacement).not.toBe(8);
    expect(replacement).toBeGreaterThanOrEqual(5);
    g.select(p, { ...idle, c: true }, null);
    expect(g.selected).toBe(replacement);
    p.t = 1;
    p.handler = 0;
    p.ball = null;
    g.follow(p);
    expect(g.selected).toBe(5);
  });

  it('steals on a reachable low bounce, penalizes a bad reach and ignores a held button', () => {
    const { p, g, d, h } = court();
    p.rand = () => 0;
    expect(g.stealWindow(p)).toBe(true);
    d.cx = h.cx - 2;
    expect(g.stealWindow(p)).toBe(false);
    d.cx = h.cx + 2;
    h.bounce = 0.96;
    g.control(p, tap, zero);
    expect(p.end).toBeNull();
    expect(d.stunUntil).toBeGreaterThan(0.4);
    h.bounce = 0.45;
    p.t = 1;
    g.control(p, tap, zero);
    expect(p.end).toBeNull();
    expect(g.view(p).ready).toBeLessThan(1);
    p.t = 2;
    g.control(p, { ...idle, a: true }, zero);
    expect(p.end).toBeNull();
    g.control(p, tap, zero);
    expect(p.end?.kind).toBe('steal');
    expect(p.events).toContain('stl:5');
  });

  it('accepts a 200 ms response to a low bounce sampled at 60, 30 and 20 Hz', () => {
    for (const ticksPerFrame of [1, 2, 3]) {
      const { p, g, h } = court();
      p.rand = () => 0;
      let cue = -1;
      for (let tick = 0; tick < 20; tick++) {
        p.t = tick * DT;
        h.bounce = Math.min(0.99, 0.22 + tick * 0.05);
        g.follow(p);
        if (tick % ticksPerFrame) continue;
        if (cue < 0 && g.stealWindow(p)) cue = tick;
        if (cue >= 0 && tick === cue + 12) {
          expect(g.stealWindow(p)).toBe(false);
          g.control(p, tap, zero);
          g.follow(p);
          break;
        }
      }
      expect(p.end?.kind).toBe('steal');
      expect(g.secured).toBe(5);
    }
  });

  it('drops a late reach after a switch, pass, loss of position, new handler or expired grace', () => {
    for (const condition of ['switch', 'pass', 'behind', 'away', 'other', 'late']) {
      const { p, g, h, d } = court();
      g.follow(p);
      h.bounce = 0.96;
      p.rand = () => 0;
      p.t = DT * (condition === 'late' ? 12 : 11);
      if (condition === 'switch') {
        g.select(p, idle, 6);
        g.select(p, idle, 5);
      }
      if (condition === 'pass') {
        p.ball = flight('pass');
        g.follow(p);
        p.ball = null;
      }
      if (condition === 'behind') d.cx = h.cx - 2;
      if (condition === 'away') d.cz = 4;
      if (condition === 'other') {
        Object.assign(p.bodies[1], { cx: h.cx, cz: h.cz, act: 'dribble', bounce: 0.96 });
        p.handler = 1;
      }
      g.control(p, tap, zero);
      expect(p.end, condition).toBeNull();
    }
  });

  it('picks a pass only once, respecting the position and height of the actual ball', () => {
    for (const condition of ['clean', 'overhead', 'spent', 'away']) {
      const { p, g, d } = court();
      p.handler = null;
      p.ball = flight('pass', condition === 'overhead' ? 9 : 0);
      if (condition === 'away') d.cz = -4;
      if (condition === 'spent') p.ball.tried = [d.idx];
      p.t = 0.5;
      let rolls = 0;
      p.rand = () => { rolls++; return 0; };
      expect(g.view(p).a).toBe('PICK');
      g.control(p, tap, zero);
      expect(p.ball.tried).toEqual([5]);
      expect(rolls).toBe(condition === 'clean' ? 1 : 0);
      if (condition === 'clean') expect(p.end?.kind).toBe('int');
      else {
        p.t += 0.24;
        g.control(p, idle, zero);
        expect(p.end).toBeNull();
        expect(g.view(p).ready).toBe(0);
        if (condition !== 'spent') expect(d.stunUntil).toBeGreaterThan(p.t);
      }
    }
  });

  it('leads a reachable lane, allows a stick override and rewards an accurate passer', () => {
    const { p, g, d } = court();
    p.handler = null;
    p.t = 0.2;
    d.cz = 2.9;
    d.p.stl = 69;
    p.ball = flight('lob', 9);
    expect(g.pickWindow(p)).toBe(false);
    p.ball = flight('pass');
    expect(g.pickWindow(p)).toBe(true);
    g.control(p, tap, zero);
    expect(g.pickWindow(p)).toBe(false);
    expect(p.guard?.target?.cz).toBe(0);
    g.control(p, idle, { cx: 0, cz: 1 });
    expect(p.guard?.target?.cz).toBeGreaterThan(d.cz);
    for (const pas of [38, 100]) {
      const { p, g, d, h } = court();
      p.handler = null;
      p.t = 0.5;
      d.p.stl = 69;
      h.p.pas = pas;
      p.ball = { ...flight('pass'), passer: 0 };
      p.rand = () => 0.5;
      g.control(p, tap, zero);
      g.follow(p);
      expect(g.secured).toBe(pas === 38 ? d.idx : -1);
      if (pas === 100) {
        expect(d.burst).toBeLessThan(1);
        expect(d.stunUntil).toBeLessThan(p.t);
      }
    }
  });

  it('blocks a jumper near the peak without relaunching or reversing a shot after release', () => {
    for (const jump of [-1, 0, 8, 25]) {
      const { p, g, d } = court();
      for (const other of p.bodies.slice(6)) Object.assign(other, { cx: 4, cz: -20, stunUntil: 6 });
      g.control(p, press, zero);
      pressShoot(p);
      expect(d.h).toBe(0);
      expect(g.view(p).a).toBe('BLOCK');
      for (let i = 0; i < 26; i++) {
        g.control(p, { ...press, pressA: i === jump }, zero);
        step(p, DT, null);
      }
      p.rand = () => 0.12;
      releaseShoot(p);
      expect(p.events.includes('blocked:5')).toBe(jump === 8);
      expect(p.ball?.kind).toBe(jump === 8 ? 'loose' : 'shot');
      const ball = p.ball;
      g.control(p, tap, zero);
      expect(p.ball).toBe(ball);
    }
  });

  it('shows a low swipe, a high pick and a swat above the head through the real block window', () => {
    for (const smooth of [false, true]) {
      const { p, g, d } = court();
      const pose = (at: number) => {
        const frame = defensivePose(g, d, at, smooth)!;
        return joints({ ...frame.pose, lift: 0 }, shapeOf(d.p));
      };
      g.gesture = { idx: 5, at: 0, kind: 'swipe', side: 1 };
      const swipe = pose(0.10);
      expect(swipe.handR.y).toBeLessThan(swipe.handL.y - 0.2);
      g.gesture.kind = 'pick';
      const pick = pose(0.13);
      expect(pick.handR.y).toBeGreaterThan(swipe.handR.y + 0.22);
      expect(pick.handR.x).toBeGreaterThan(pick.handL.x + 0.2);
      g.control(p, press, zero);
      pressShoot(p);
      g.control(p, tap, zero);
      for (let k = 0; k < 18; k++) step(p, DT, null);
      const high = pose(p.t);
      expect(high.handR.y).toBeGreaterThan(high.head.y);
      expect(d.h).toBeGreaterThan(0.45);
      d.h = d.vh = 0;
      const landed = pose(0.73);
      expect(landed.handR.y).toBeLessThan(landed.head.y);
      g.gesture = { idx: 5, at: 1, kind: 'seal', side: 0 };
      d.vx = d.vz = 0;
      expect(pose(1.2).head.y).toBeLessThan(landed.head.y);
      p.end = { kind: 'miss', points: 0, text: 'BOARD', who: 0 };
      p.events.push('drb:7');
      g.follow(p);
      expect(g.selected).toBe(7);
      expect(defensivePose(g, p.bodies[7], p.t, smooth)?.key).toBe('won');
    }
  });

  it('boxes out until a carom or manual override, then jumps at the ball only once', () => {
    const { p, g, d, h } = court();
    p.handler = null;
    p.ball = flight('shot');
    p.t = 0.2;
    expect(g.view(p).a).toBe('BOX OUT');
    g.control(p, tap, zero);
    const target = p.guard!.target!;
    expect(target.cx).toBeGreaterThan(h.cx);
    expect(target.cx).toBeLessThan(RIM.cx);
    expect(d.h).toBe(0);
    g.control(p, press, zero);
    expect(p.guard!.target).toEqual(target);
    g.control(p, idle, { cx: 0, cz: 1 });
    expect(p.guard!.target!.cz).toBeGreaterThan(0);
    p.ball = flight('loose');
    expect(g.view(p).a).toBe('BOARD');
    g.control(p, tap, zero);
    expect(d.vh).toBeGreaterThan(0);
    g.control(p, tap, zero);
    expect(p.events.filter(e => e === 'board-jump')).toHaveLength(1);
  });

  it('pans across a switch without a cut, keeps both wings in view and maps the stick at the defender’s feet', () => {
    for (const [W, H, safeTop, safeBottom] of [[320, 568, 76, 368], [393, 852, 115, 568], [568, 320, 100, 296]]) {
      const h = { cx: 27, cz: 17 }, d = { cx: 31, cz: -17 };
      const box = { land: W > H, safeTop, safeBottom, hudBottom: safeTop - 10 };
      const frame: Frame = { W, H, box, rim: { ...RIM, h: RIM_H }, mode: 'close', yaw: 0.15, zoom: 0.92,
        subject: { at: h, ball: h, flying: false, shot: false, defender: h } };
      let s = camStep(camStart(), frame, DT);
      frame.subject.defender = d;
      let peak = 0;
      for (let i = 0; i < 60; i++) {
        const prev = project(camOf(s, W, H, box), RIM.cx, 0, RIM_H);
        s = camStep(s, frame, DT);
        const rim = project(camOf(s, W, H, box), RIM.cx, 0, RIM_H);
        peak = Math.max(peak, Math.hypot(rim.x - prev.x, rim.y - prev.y));
      }
      expect(peak).toBeLessThan(15);
      const c = camOf(s, W, H, box);
      for (const at of [d, h]) {
        const feet = project(c, at.cx, at.cz);
        const head = project(c, at.cx, at.cz, 7);
        expect(feet.y).toBeLessThan(safeBottom);
        expect(head.y).toBeGreaterThan(safeTop);
        expect(head.x).toBeGreaterThan(0);
        expect(head.x).toBeLessThan(W);
      }
      const go = screenToCourtAt(c, d, 0, -0.7);
      const a = project(c, d.cx, d.cz), b = project(c, d.cx + go.cx, d.cz + go.cz);
      expect(b.y).toBeLessThan(a.y);
      expect(b.x).toBeCloseTo(a.x, 4);
    }
  });
});

describe('Lockdown practice', () => {
  it('allows a defender to take a stance before the first reach and ignores a bare switch', () => {
    const o = fixture('take-a-stance', .7, 0);
    const snapshot = JSON.stringify(o.defense);
    const turn = hoopsStop({ ...o, practice:true, guest:o.defense[3].id });
    expect(turn.played).toBe(false);
    turn.step({ ...idle, pressC:true });
    expect(turn.played).toBe(false);
    expect(turn.view().ready).toBeLessThan(1);
    turn.step(press);
    expect(turn.played).toBe(true);
    expect(turn.view().b).toBe('PRESS');
    turn.dispose();
    expect(JSON.stringify(o.defense)).toBe(snapshot);
  });
  it('gives time to react, then accepts the first real result only', () => {
    for (let i=0; i<24; i++) {
      const turn = hoopsStop({ ...fixture('start-'+i,.68,.4), practice:true });
      const action = [idle, tap, press][i%3];
      for (let t=0;t<30;t++) expect(turn.step(action)).toBeNull();
      let result;
      for (let t=0; t<MAX_STEPS && !result; t++) result = turn.step(action);
      expect(result).toBeTruthy();
      expect(turn.step(tap)).toBe(result);
      expect(turn.played).toBe(action !== idle);
      turn.dispose();
    }
  });
});

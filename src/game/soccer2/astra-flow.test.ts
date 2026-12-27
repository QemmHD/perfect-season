// Codex (OpenAI), Astra. All ball movement here comes from the fixed-step game.
import { describe, expect, it } from 'vitest';
import { fieldGesture, powerAim } from './controls';
import { rivalLevel } from './autopilot';
import { aiProgress, aiProgressFor, cardPlayer, cardSquad } from './arcade';
import { agility, receivingSpeed, tackleWin } from './ratings';
import {
  callRun,
  cancelQueued,
  ctrlOf,
  cutWithBall,
  dist,
  footSkill,
  GX,
  keeperSpot,
  kickOff,
  meetPoint,
  offsideLine,
  pass,
  passPlan,
  playSkill,
  PL,
  pressDrive,
  pressShoot,
  releaseShoot,
  setAim,
  setSprint,
  setupAttack,
  shotPressure,
  shotVerdict,
  step,
  TOP,
} from './engine';
import { cardsFor, squadFor } from './squads.test-util';
import type { Attack, Body, Pt } from './types';

const DT = 1 / 60;
const stop = { x: 0, y: 0 };
const ahead = { x: 0, y: 1 };
function open(seed = 'flow', side = 1, defIQ = 0) {
  const a = setupAttack('build', squadFor('east', 78), squadFor('west', 78), seed, { side, defIQ });
  kickOff(a);
  for (const q of a.bodies) if (q.side === 'D') q.stunUntil = 1e6;
  return a;
}
const slot = (a: Attack, key: string) => a.bodies.find((b) => b.slot === key)!;
const at = (from: Body, q: Body) => ({ x: (q.x - from.x) / dist(q, from), y: (q.y - from.y) / dist(q, from) });
function run(a: Attack, frames: number, stick: Pt = stop) {
  for (let n = 0; n < frames && !a.end; n++) step(a, DT, stick);
}
function incoming(a: Attack) {
  const c = ctrlOf(a);
  const q = slot(a, 'RCM');
  const dir = at(c, q);
  expect(pass(a, 'ground', dir, true, q.id)).toBe(true);
  for (let i = 0; i < 120 && dist(q, a.ball) > 3; i++) step(a, DT, dir);
  expect(a.ball.flight?.to).toBe(q.id);
  return { c, q };
}

describe('Astra passing', () => {
  it('plays a through ball into the stride on either wing, with a matching preview', () => {
    for (const side of [-1, 1]) {
      for (const kind of ['through', 'loftedThrough'] as const) {
        let count = 0;
        for (let i = 0; i < 16; i++) {
          const a = open('in-stride' + i, side);
          const q = slot(a, 'ST');
          const start = q.y;
          q.vy = 5;
          const dir = at(ctrlOf(a), q);
          const plan = passPlan(a, 'through', dir)!;
          expect(plan.to).toBe(q);
          expect(plan.spot.y).toBeGreaterThan(start + 4);
          expect(pass(a, kind, dir, true)).toBe(true);
          expect(a.kick?.lead).toEqual(plan.spot);
          for (let k = 0; k < 180 && !a.end && a.ball.owner !== q.id; k++) step(a, DT, dir);
          if (a.ball.owner === q.id && q.y > start + 3) count++;
        }
        expect(count).toBeGreaterThanOrEqual(12);
      }
    }
  });
  it('honours a tapped teammate even if another player overlaps his passing direction', () => {
    const a = open();
    const c = ctrlOf(a);
    const q = slot(a, 'ST');
    const decoy = slot(a, 'CM');
    decoy.x = (q.x + c.x) / 2;
    decoy.y = (q.y + c.y) / 2;
    expect(pass(a, 'ground', at(c, q), true, c.id)).toBe(false);
    expect(pass(a, 'ground', at(c, q), true, slot(a, 'GK').id)).toBe(false);
    expect(pass(a, 'ground', at(c, q), true, q.id)).toBe(true);
    expect(a.kick?.to).toBe(q.id);
  });
  it('sees the gap to the side of a marking defender, keeping the pass in the same channel', () => {
    const a = open();
    const q = slot(a, 'ST');
    const dir = at(ctrlOf(a), q);
    const before = passPlan(a, 'through', dir)!;
    const marker = slot(a, 'RCB');
    marker.x = (a.ball.x + before.spot.x) / 2;
    marker.y = (a.ball.y + before.spot.y) / 2;
    marker.stunUntil = 0;
    const plan = passPlan(a, 'through', dir)!;
    expect(plan.to).toBe(q);
    expect(Math.abs(plan.spot.x - before.spot.x)).toBeGreaterThan(1);
    expect(Math.abs(plan.spot.x - before.spot.x)).toBeLessThan(4);
  });
  it('queues exactly one first-time pass for the receiver and releases it from his touch', () => {
    const a = open();
    const { c, q } = incoming(a);
    expect(pass(a, 'ground', at(q, c), true, c.id)).toBe(true);
    expect(a.kick).toBeNull();
    expect(a.oneTouch?.by).toBe(q.id);
    for (let k = 0; k < 45 && !a.kick; k++) step(a, DT, at(q, c));
    expect(a.kick?.by).toBe(q.id);
    expect(a.kick?.to).toBe(c.id);
    expect(a.oneTouch).toBeUndefined();
    expect(dist(q, a.ball)).toBeLessThan(1);
    run(a, 10);
    expect(a.ball.flight?.from).toBe(q.id);
    expect(a.ball.flight?.to).toBe(c.id);
    expect(a.events.filter((e) => e === 'one-touch')).toHaveLength(1);
  });
  it('never plays a ghost return after a pause, a changed action or an expired buffer', () => {
    for (const how of ['pause', 'shoot', 'expire', 'new-ball']) {
      const a = open();
      const { c, q } = incoming(a);
      expect(pass(a, 'ground', at(q, c), true, c.id)).toBe(true);
      if (how === 'pause') cancelQueued(a);
      if (how === 'expire') a.oneTouch!.expires = a.t;
      if (how === 'new-ball') a.ball.flight!.at += DT;
      if (how === 'shoot') {
        expect(pressShoot(a)).toBe(true);
        expect(releaseShoot(a, null)).toBe(true);
      }
      run(a, 45);
      expect(a.oneTouch).toBeUndefined();
      expect(a.events).not.toContain('one-touch');
    }
  });
  it('aims the exit before the pass arrives, staying on the receiving run', () => {
    const a = open();
    const { q } = incoming(a);
    for (let i = 0; i < 90 && a.ball.owner !== q.id; i++) step(a, DT, ahead);
    expect(a.ball.owner).toBe(q.id);
    expect(q.fy).toBeGreaterThan(0.95);
    run(a, 10, ahead);
    expect(q.vy).toBeGreaterThan(2);
  });
  it('turns a sideways flick just before reception into one real cut in either direction', () => {
    for (const side of [-1, 1] as const) {
      const a = open('flow', side, 1);
      const { q } = incoming(a);
      const before = a.stamina;
      expect(cutWithBall(a, side)).toBe(true);
      expect(a.touchCut?.by).toBe(q.id);
      expect(cutWithBall(a, side)).toBe(false);
      expect(a.cut).toBeUndefined();
      expect(a.stamina).toBe(before);
      for (let k = 0; k < 30 && a.ball.owner !== q.id; k++) step(a, DT, ahead);
      expect(a.ball.owner).toBe(q.id);
      expect(a.touchCut).toBeUndefined();
      expect(a.cut).toEqual({ by: q.id, at: a.t, side });
      expect(a.stamina).toBeLessThan(before - 0.09);
      expect(cutWithBall(a, side)).toBe(false);
      const { x, y } = q;
      run(a, 24, ahead);
      expect((q.x - x) * side).toBeGreaterThan(0.5);
      expect(q.y - y).toBeGreaterThan(0.5);
      expect(a.events.filter((event) => event === 'cut')).toHaveLength(1);
    }
  });
  it('keeps the through runner on track until his touch and rejects an early or aerial cut', () => {
    for (const kind of ['through', 'loftedThrough'] as const) {
      const a = open('in-stride0');
      const q = slot(a, 'ST');
      q.vy = 5;
      const dir = at(ctrlOf(a), q);
      expect(pass(a, kind, dir, true)).toBe(true);
      run(a, 10, dir);
      expect(a.ball.flight?.to).toBe(q.id);
      expect(cutWithBall(a, 1)).toBe(false);
      // An onrushing ball can reach the runner's feet well before it
      // reaches the planned point in space. Don't wait for a frame-perfect tap.
      for (let i = 0; i < 180 && dist(q, a.ball) > 2.7; i++) step(a, DT, dir);
      expect(a.ball.flight?.to).toBe(q.id);
      expect(cutWithBall(a, 1)).toBe(kind === 'through');
      run(a, 35, ahead);
      expect(a.events.includes('cut')).toBe(kind === 'through');
    }
  });
  it('drops a buffered cut if the ball, command or receiving player changes or control fails', () => {
    for (const how of ['pause', 'pass', 'shoot', 'expire', 'new-ball', 'redirect', 'deflection', 'heavy-touch', 'offside', 'tired']) {
      const a = open();
      const { c, q } = incoming(a);
      expect(cutWithBall(a, -1)).toBe(true);
      if (how === 'pause') cancelQueued(a);
      if (how === 'pass') {
        expect(pass(a, 'ground', at(q, c), true, c.id)).toBe(true);
        expect(cutWithBall(a, -1)).toBe(false);
      }
      if (how === 'shoot') {
        expect(pressShoot(a)).toBe(true);
        expect(cutWithBall(a, -1)).toBe(false);
      }
      if (how === 'expire') a.touchCut!.expires = a.t;
      if (how === 'new-ball') a.ball.flight!.at += DT;
      if (how === 'redirect') a.ball.flight!.to = c.id;
      if (how === 'deflection') a.ball.flight!.kind = 'clear';
      if (how === 'heavy-touch') {
        Object.assign(a.ball, { x: q.x, y: q.y, vx: 19, vy: 0 });
        a.rand = () => 0.999;
      }
      if (how === 'offside') a.offIds = [q.id];
      if (how === 'tired') a.stamina = 0.02;
      run(a, 40, ahead);
      expect(a.touchCut).toBeUndefined();
      expect(a.events).not.toContain('cut');
      if (how === 'heavy-touch') expect(a.events).toContain('heavy-touch');
      if (how === 'offside') expect(a.end?.kind).toBe('O');
      if (how === 'pass') expect(a.events).toContain('one-touch');
    }
  });
  it('leaves the incoming ball open to an interception and spends no stamina if the defender wins it', () => {
    const a = open();
    incoming(a);
    expect(cutWithBall(a, 1)).toBe(true);
    const marker = slot(a, 'RCB');
    Object.assign(marker, { x: a.ball.x, y: a.ball.y, vx: 0, vy: 0, stunUntil: 0, tried: -1 });
    a.rand = () => 0;
    run(a, 3, ahead);
    expect(a.events).toContain('intercept');
    expect(a.events).not.toContain('cut');
    expect(a.touchCut).toBeUndefined();
    expect(a.ball.owner).toBe(marker.id);
    expect(a.stamina).toBe(1);
  });
  it('sprints into a give-and-go and keeps a non-sprinting passer available for support', () => {
    for (const sprint of [true, false]) {
      const a = open();
      const c = ctrlOf(a);
      const receiver = slot(a, 'RCM');
      setSprint(a, sprint);
      run(a, 18, ahead);
      a.events.length = 0;
      const here = c.y;
      expect(pass(a, 'ground', at(c, receiver), true, receiver.id)).toBe(true);
      setSprint(a, false);
      run(a, 8, ahead);
      if (sprint) {
        expect(c.run?.y).toBeGreaterThan(here + 10);
        expect(a.events).toContain('run');
        expect(a.called).toBe(c.id);
      } else expect(c.run).toBeNull();
    }
  });
  it('reports a playable meet point with the actual height and pace of the through ball', () => {
    const a = open();
    const q = slot(a, 'ST');
    q.vy = 5;
    expect(pass(a, 'loftedThrough', at(ctrlOf(a), q), true, q.id)).toBe(true);
    run(a, 8);
    const m = meetPoint(a, q)!;
    expect(m.v).toBeGreaterThan(1);
    const p = a.path!.find((p) => Math.abs(p.t + a.pathAt - a.t - m.t) < 0.00001)!;
    expect(m.h).toBe(p.h);
    expect(m.v).toBe(p.v);
  });
  it('uses a skilled first touch to hook a slipping pass without vacuuming in fast or distant balls', () => {
    function collect(dri: number, speed: number, distance: number) {
      const a = open('slipping');
      const q = slot(a, 'RCM');
      const from = a.ctrl;
      a.ctrl = q.id;
      q.p.a.DRI = dri;
      Object.assign(a.ball, {
        owner: null,
        x: q.x,
        y: q.y + distance,
        vx: 0,
        vy: speed,
        h: 0,
        vh: 0,
        flight: { kind: 'ground', from, to: q.id, at: a.t },
      });
      run(a, 1);
      return a.ball.owner === q.id;
    }
    expect(collect(95, 5, 0.85)).toBe(true);
    expect(collect(45, 5, 0.85)).toBe(false);
    expect(collect(95, 14, 0.65)).toBe(false);
    expect(collect(95, 5, 1.05)).toBe(false);
  });
});

describe('Astra touch commands', () => {
  it('requires a clear direction and distance and ignores taps, drag drift, slow cuts and diagonals', () => {
    for (const mate of [false, true]) {
      expect(fieldGesture(9, 5, 90, mate)).toBeNull();
      expect(fieldGesture(44, -4, 125, mate)).toBeNull();
      expect(fieldGesture(-62, 2, 440, mate)).toBeNull();
      expect(fieldGesture(81, -80, 200, mate)).toBeNull();
      expect(fieldGesture(1, 95, 120, mate)).toBeNull();
      expect(fieldGesture(2, -107, 920, mate)).toBeNull();
      expect(fieldGesture(-72, 14, 135, mate)).toBe('cut');
      expect(fieldGesture(-38, -77, 168, mate)).toBe(mate ? 'run' : 'drive');
    }
    expect(fieldGesture(7, -45, 122, false)).toBeNull();
    expect(fieldGesture(7, -45, 122, true)).toBe('run');
  });
  it('calls one angled run, rejects spam, checks the offside line, then releases the runner', () => {
    for (const side of [-1, 1]) {
      const a = open('slope', side);
      const q = slot(a, 'ST');
      const line = offsideLine(a);
      q.y = line - 2.5;
      const x = q.x;
      expect(callRun(a, a.ctrl)).toBe(false);
      expect(callRun(a, slot(a, 'GK').id)).toBe(false);
      expect(callRun(a, q.id, side * 0.45)).toBe(true);
      expect((q.run!.x - x) * side).toBeGreaterThan(5);
      expect(callRun(a, slot(a, 'CM').id)).toBe(false);
      run(a, 66);
      expect((q.x - x) * side).toBeGreaterThan(2);
      expect(q.y).toBeLessThanOrEqual(line + 0.15);
      const next = slot(a, 'CM');
      expect(callRun(a, next.id)).toBe(true);
      expect(q.run).toBeNull();
    }
  });
  it('finds a requested run on neutral THRU and respects a different direction or a cancelled call', () => {
    for (const side of [-1, 1]) {
      const a = open('target', side);
      const c = ctrlOf(a);
      const forward = slot(a, 'ST');
      const wide = slot(a, 'LW');
      expect(callRun(a, wide.id)).toBe(true);
      expect(passPlan(a, 'through', null)?.to).toBe(wide);
      expect(passPlan(a, 'through', at(c, forward))?.to).toBe(forward);
      cancelQueued(a);
      expect(a.called).toBeUndefined();
      run(a, 32);
      expect(callRun(a, wide.id)).toBe(true);
      expect(pass(a, 'through', null, true)).toBe(true);
      expect(a.kick?.to).toBe(wide.id);
      expect(a.called).toBeUndefined();
    }
  });
  it('plants before the cut, costs stamina, recovers and stays player controlled', () => {
    for (const side of [-1, 1] as const) {
      const a = open();
      const q = ctrlOf(a),
        x = q.x;
      expect(cutWithBall(a, side)).toBe(true);
      expect(a.stamina).toBeLessThan(0.9);
      run(a, 3, ahead);
      expect((q.x - x) * side).toBeLessThan(0);
      run(a, 17, ahead);
      expect((q.x - x) * side).toBeGreaterThan(0.24);
      expect(a.cut).toBeUndefined();
      expect(cutWithBall(a, side)).toBe(false);
      run(a, 68);
      expect(cutWithBall(a, side)).toBe(true);
      cancelQueued(a);
      a.stamina = 0.09;
      run(a, 2);
      expect(a.cut).toBeUndefined();
      expect(pressDrive(a)).toBe(false);
    }
  });
  it('makes a green power strike faster, slower to load and less forgiving than a normal shot', () => {
    function shot(drive: boolean) {
      const a = open();
      expect(drive ? pressDrive(a) : pressShoot(a)).toBe(true);
      const { top, green } = a.meter!;
      expect(cutWithBall(a, 1)).toBe(false);
      expect(callRun(a, slot(a, 'ST').id)).toBe(false);
      a.used = a.clock - 0.1;
      run(a, Math.ceil(top / DT));
      expect(releaseShoot(a, { x: 0.55, y: -0.45 }, a.t - top)).toBe(true);
      const s = a.strike!.info;
      expect(s.greened).toBe(true);
      expect(!!s.driven).toBe(drive);
      return { top, green, speed: s.speed, cone: s.cone, stamina: a.stamina };
    }
    const normal = shot(false),
      driven = shot(true);
    expect(driven.top).toBeGreaterThan(normal.top + 0.1);
    expect(driven.green).toBeLessThan(normal.green);
    expect(driven.speed).toBeGreaterThan(normal.speed * 1.09);
    expect(driven.cone).toBeGreaterThan(normal.cone);
    expect(driven.stamina).toBeLessThan(normal.stamina);
  });
  it('leaves a vertical power swipe on AUTO and lets a thumb pick either post or return to AUTO', () => {
    const a = open();
    expect(fieldGesture(6, -100, 180, false)).toBe('drive');
    expect(pressDrive(a)).toBe(true);
    for (const dx of [0, 6, -13]) expect(powerAim(dx, -100)).toBeNull();
    for (const side of [-1, 1]) {
      setAim(a, powerAim(side * 49, -65));
      expect(a.meter?.aim).toEqual({ x: side * 0.875, y: -0.5 });
      setAim(a, powerAim(side * 100, -185));
      expect(a.meter?.aim).toEqual({ x: side, y: 0.84 });
    }
    setAim(a, powerAim(0, -120));
    expect(a.meter?.aim).toBeNull();
    run(a, 47);
    expect(releaseShoot(a, null)).toBe(true);
    expect(a.strike?.info).toMatchObject({ driven: true, assisted: true, greened: true });
    expect(Math.abs(a.strike!.info.aim.x - GX)).toBeGreaterThan(1);
  });
  it('beats a forced center shot in a 1v1 while leaving the keeper a chance and rewarding release timing', () => {
    // Repeat the same shots with equal ratings, a live keeper and no outfield interference.
    const us = squadFor('east', 80);
    const them = squadFor('west', 80);
    for (const team of [us, them]) for (const p of [team.gk, ...team.def, ...team.mid, ...team.fwd]) {
      p.ht = 182;
      for (const key of Object.keys(p.a)) p.a[key] = 80;
    }
    const trials = 36;
    function goals(aim: Pt | null, frames: number) {
      let n = 0;
      for (let i = 0; i < trials; i++) {
        const a = setupAttack('counter', us, them, 'goalshots:' + i, { side: 1, defIQ: 1 });
        kickOff(a);
        const c = ctrlOf(a);
        const gk = slot(a, 'GK');
        for (const b of a.bodies) if (b !== c && b !== gk) Object.assign(b, { x: 1, y: 62 + b.id, stunUntil: 1e6 });
        Object.assign(c, { x: GX + ((i % 7) - 3) * 0.15, y: PL - 13, fx: 0, fy: 1 });
        Object.assign(a.ball, { x: c.x, y: c.y });
        Object.assign(gk, keeperSpot(a, gk, 0));
        pressDrive(a);
        setAim(a, aim);
        run(a, frames);
        releaseShoot(a, null);
        for (let j = 0; j < 90 && !a.end && !a.events.includes('save-parry'); j++) step(a, DT, stop);
        if (a.end?.kind === 'G') n++;
      }
      return n;
    }
    const auto = powerAim(0, -100);
    const green = goals(auto, 47);
    expect(green).toBeGreaterThan(goals({ x: 0, y: 0 }, 47) + trials / 3);
    expect(green).toBeGreaterThan(goals(auto, 33) + trials / 6);
    expect(green).toBeLessThan(trials);
  });
  it('leaves set pieces to their existing aiming, crossing and bend controls', () => {
    for (const kind of ['corner', 'freekick', 'penalty'] as const) {
      const a = setupAttack(kind, squadFor('east', 78), squadFor('west', 78), kind);
      kickOff(a);
      expect(callRun(a, 1)).toBe(false);
      expect(cutWithBall(a, 1)).toBe(false);
      expect(pressDrive(a)).toBe(false);
      expect(pressShoot(a)).toBe(kind !== 'corner');
    }
  });
});

describe('Astra finishing and defensive reads', () => {
  it('never blames assisted aim or a previous shot when the keeper claims the next ball', () => {
    const a = open('feedback');
    pressShoot(a);
    run(a, 37);
    releaseShoot(a, null);
    const shot = a.strike!.info;
    a.lastShot = shot;
    shot.gkX = shot.aim.x;
    a.end = { kind: 'S', text: 'SAVED · HELD BY KEEPER', t: 1.3, x: GX, y: PL - 1 };
    expect(shotVerdict(a)).toBe('GOOD SAVE');
    shot.assisted = false;
    expect(shotVerdict(a)).toContain('AIM AWAY');
    a.end.text = 'KEEPER CLAIMS';
    expect(shotVerdict(a)).toBeNull();
    a.end.text = 'SMOTHERED BY KEEPER';
    expect(shotVerdict(a)).toBeNull();
    Object.assign(a.end, { kind: 'W', text: 'GOAL KICK' });
    expect(shotVerdict(a)).toBeNull();
  });
  it('turns a glancing tackle into a live race, clearing the dribbler’s charged shot', () => {
    const a = open('poke');
    const c = ctrlOf(a);
    const d = slot(a, 'RCB');
    d.stunUntil = 0;
    d.x = c.x;
    d.y = c.y + 0.95;
    d.commit = 0;
    expect(pressShoot(a)).toBe(true);
    a.rand = () => tackleWin(d.p, c.p, false, a.defIQ);
    run(a, 1);
    expect(a.events).toContain('poke');
    expect(a.end).toBeNull();
    expect(a.meter).toBeNull();
    expect(a.ball.flight?.kind).toBe('clear');
    expect(a.ball.last).toBe(d.id);
    expect(a.ball.owner).toBeNull();
    expect(Math.hypot(a.ball.vx, a.ball.vy)).toBeGreaterThan(4);
    expect(releaseShoot(a, null)).toBe(false);
    run(a, 2);
    expect(a.ctrl).toBe(c.id);
    expect(a.ball.owner).toBeNull();
    const teammate = slot(a, 'CM');
    teammate.x = a.ball.x;
    teammate.y = a.ball.y + 0.35;
    run(a, 1);
    expect(a.ball.owner).toBe(teammate.id);
    expect(a.ctrl).toBe(teammate.id);
    expect(a.lastShot).toBeNull();
  });
  it('cushions a late press before charging under control', () => {
    const a = open();
    const { q } = incoming(a);
    while (dist(q, a.ball) > 1.35 && a.ball.flight && a.t < 3) run(a, 1);
    expect(pressShoot(a)).toBe(true);
    expect(a.meter?.first).toBe(true);
    run(a, 10);
    expect(a.ball.owner).toBe(q.id);
    expect(a.meter?.first).toBe(false);
    expect(a.meter?.top).toBe(TOP);
    expect(a.strike).toBeNull();
  });
  it('drops held, released and cushioned shots on broken passes or a change of control', () => {
    for (const kind of ['held', 'released', 'heavy', 'lost']) {
      const a = open();
      const { q } = incoming(a);
      expect(pressShoot(a)).toBe(true);
      if (kind === 'released') expect(releaseShoot(a, null)).toBe(true);
      if (kind === 'heavy') {
        a.rand = () => 0.999;
        a.ball.x = q.x;
        a.ball.y = q.y - 0.56;
        a.ball.vx = 0;
        a.ball.vy = 21;
        run(a, 1);
        expect(a.events).toContain('heavy-touch');
      } else if (kind === 'lost') {
        a.ball.owner = null;
        a.ball.flight = null;
        a.meter!.first = false;
        expect(releaseShoot(a, null)).toBe(false);
      } else a.ball.flight!.at += 0.2;
      run(a, 20);
      expect(a.meter).toBeNull();
      expect(a.first).toBeNull();
      expect(a.strike).toBeNull();
      expect(a.lastShot).toBeNull();
    }
  });
  it('distinguishes a beaten marker, a recovering marker and a real shot block', () => {
    const a = open();
    const c = ctrlOf(a);
    const marker = slot(a, 'RCB');
    marker.x = c.x;
    marker.y = c.y + 1;
    expect(shotPressure(a, c)).toBe(0);
    marker.stunUntil = 0;
    const block = shotPressure(a, c);
    marker.y = c.y - 1;
    const recovery = shotPressure(a, c);
    expect(block).toBeGreaterThan(0.7);
    expect(recovery).toBeGreaterThan(0);
    expect(recovery).toBeLessThan(block * 0.4);
  });
  it('assigns separate press and cover roles with finite reads that speed up with DEF and level', () => {
    function read(def: number, defIQ: number) {
      const a = open('read', 1, defIQ);
      for (const b of a.bodies)
        if (b.side === 'D') {
          b.p.a.DEF = def;
          b.stunUntil = 0;
        }
      run(a, 1, ahead);
      const first = a.press!;
      expect(first.close).toBeGreaterThan(-1);
      expect(first.cover).toBeGreaterThan(-1);
      expect(first.close).not.toBe(first.cover);
      run(a, 2, { x: 1, y: 0 });
      expect(a.press).toBe(first);
      run(a, 19);
      expect(a.press).not.toBe(first);
      return first.until - first.at;
    }
    expect(read(90, 1)).toBeLessThan(read(90, -0.5));
    expect(read(90, 0)).toBeLessThan(read(60, 0));
  });
  it('keeps online simulation identical from both seats and isolates the solo rival', () => {
    const a = squadFor('east', 78),
      b = squadFor('west', 78);
    const key = 'solo-ladder';
    for (const online of [false, true])
      for (const rival of [false, true]) {
        const skill = 0.45,
          defIQ = -0.5;
        const level = rival && !online ? rivalLevel(skill, defIQ) : { skill, defIQ };
        const result = aiProgressFor(a, b, key, skill, defIQ, { rival, online });
        expect(result).toEqual(aiProgress(a, b, key, level.skill, level.defIQ));
      }
    expect(rivalLevel(0.45, -0.5).skill).toBeLessThan(rivalLevel(0.68, 0).skill);
    expect(rivalLevel(0.68, 0).skill).toBeLessThan(rivalLevel(0.88, 1).skill);
  });
});

describe('Astra squads', () => {
  it('uses the correct winger and supporting fullback on each wing without duplicate players', () => {
    const us = squadFor('wide-us', 80),
      them = squadFor('wide-them', 78);
    for (const side of [1, -1]) {
      const a = setupAttack('wide', us, them, 'wing', { side });
      const carrier = ctrlOf(a);
      expect(carrier.p.id).toBe(us.fwd[side === 1 ? 0 : 2].id);
      expect((carrier.x - 34) * side).toBeLessThan(-15);
      expect(slot(a, 'LB').p.id).toBe(us.def[side === 1 ? 0 : 3].id);
      expect(slot(a, 'RB').p.id).toBe(them.def[side === 1 ? 3 : 0].id);
      expect(new Set(a.bodies.map((q) => q.p.id)).size).toBe(a.bodies.length);
      kickOff(a);
      const striker = slot(a, 'ST');
      // Make a target in the box and keep him onside before hitting the cross.
      striker.y = PL - 11;
      slot(a, 'RCB').y = PL - 7;
      run(a, 6);
      expect(pass(a, 'lofted', at(carrier, striker), true, striker.id)).toBe(true);
      run(a, 9);
      expect(a.ball.flight?.kind).toBe('cross');
      expect(a.ball.vx * side).toBeGreaterThan(0);
    }
  });
  it('varies the seeded counter while keeping the same opening on both devices', () => {
    const shape = (i: number) =>
      setupAttack('counter', squadFor('same', 83), squadFor('other', 77), 'flank' + i, { side: 1 }).bodies.map((b) => [
        b.x,
        b.y,
        b.vx,
        b.vy,
        b.p.id,
      ]);
    expect(shape(4)).toEqual(shape(4));
    expect(shape(4)).not.toEqual(shape(7));
  });
  it('accepts older Ultimate Team cards with missing ratings and unchanged collectible identities', () => {
    const cards = cardsFor('old-save', 72);
    const promo = cards.find((c) => c.pos[0] === 'W')!;
    promo.ovr = 107;
    promo.attrs.PAC = 108;
    promo.attrs.DRI = 103;
    const older = cards.find((c) => c.pos[0] === 'CM')!;
    older.ht = null;
    older.num = null;
    delete older.attrs.PAS;
    delete older.attrs.DRI;
    const saved = JSON.stringify(cards);
    const player = cardPlayer(older);
    expect(player.id).toBe([older.pid, older.season, older.fr].join(':'));
    expect(player.a.PAS).toBe(60);
    expect(player.ht).toBe(181);
    expect(Number.isFinite(agility(player) + receivingSpeed(player, 20, false))).toBe(true);
    const squad = cardSquad(cards, { name: 'old', abbr: 'OLD', c1: '#222222', c2: '#ffffff' });
    const rival = squadFor('other', 82);
    const winger = squad.fwd.find((p) => p.id === cardPlayer(promo).id)!;
    expect(winger.ovr).toBe(107);
    expect(winger.a.DRI).toBe(103);
    const a = setupAttack('wide', squad, rival, 'saved-squad');
    kickOff(a);
    run(a, 120, ahead);
    expect(a.bodies.every((q) => Number.isFinite(q.x + q.y + q.vx + q.vy))).toBe(true);
    expect(JSON.stringify(cards)).toBe(saved);
  });
  it('gives a ten-point advantage in a tackling duel without deciding every challenge', () => {
    const d = cardPlayer(cardsFor('def', 72)[2]);
    const c = cardPlayer(cardsFor('att', 72)[9]);
    d.a.DEF = 88;
    d.a.PHY = 78;
    c.a.DRI = c.a.PHY = 78;
    const chance = tackleWin(d, c, false, 0);
    expect(chance).toBeGreaterThan(0.55);
    expect(chance).toBeLessThan(0.75);
    expect(tackleWin(d, c, true, 0)).toBeGreaterThan(chance);
  });
});

describe('Astra footwork', () => {
  it('uses DRI to plant quickly on a cut without making reverse input instantaneous', () => {
    function reverse(dri: number) {
      const a = open();
      const b = ctrlOf(a);
      b.p.a.DRI = dri;
      run(a, 60, ahead);
      const before = b.y;
      let n = 0;
      while (b.vy > 0 && n++ < 60) step(a, DT, { x: 0, y: -1 });
      return { ms: n * 1000 * DT, d: b.y - before };
    }
    const stiff = reverse(50),
      elite = reverse(95);
    expect(elite.ms).toBeGreaterThan(110);
    expect(elite.ms).toBeLessThan(250);
    expect(stiff.ms).toBeGreaterThan(elite.ms + 50);
    expect(elite.d).toBeLessThan(stiff.d);
  });
  it('sprinting exposes the ball more than a gentle dribble', () => {
    function carry(sprinting: boolean) {
      const a = open();
      const q = ctrlOf(a);
      setSprint(a, sprinting);
      let longest = 0;
      for (let n = 0; n < 95; n++) {
        step(a, DT, ahead);
        longest = Math.max(longest, dist(q, a.ball));
      }
      return longest;
    }
    expect(carry(true)).toBeGreaterThan(carry(false) + 0.2);
  });
  it('ends a dribble over the byline and counts a carried ball across the open goal line', () => {
    for (const x of [34, 17]) {
      const a = open();
      const c = ctrlOf(a);
      c.y = PL - 0.9;
      c.x = x;
      a.ball.x = x;
      a.ball.y = c.y + 0.35;
      run(a, 40, ahead);
      expect(a.end?.kind).toBe(x === 34 ? 'G' : 'W');
    }
  });
  it('counts the second deepest defender at level y and never behind halfway', () => {
    const a = open();
    for (const b of a.bodies) if (b.side === 'D') b.y = 35;
    expect(offsideLine(a)).toBe(PL / 2);
    slot(a, 'RCB').y = 83;
    slot(a, 'LCB').y = 83;
    expect(offsideLine(a)).toBe(83);
  });
});

describe('Astra mobile skills and recovery', () => {
  it('meets an ordinary pass in stride on both wings without pulling the receiver back down the pitch', () => {
    for (const side of [1,-1]) {
      for (const distance of [6,12,18,25]) {
        const a = open('feet-' + side + '-' + distance, side);
        const c = ctrlOf(a);
        const q = slot(a, 'RCM');
        Object.assign(c, { x: GX, y: 52, fx: 0, fy: 1 });
        Object.assign(a.ball, { x: GX, y: 52.4 });
        Object.assign(q, { x: GX + side * 0.6 * distance, y: 52 + 0.8 * distance, vx: 0, vy: 6 });
        for (const other of a.bodies) if (other !== c && other !== q) other.stunUntil = 100;
        const origin = q.y;
        const dir = at(c, q);
        expect(pass(a, 'ground', dir, true, q.id)).toBe(true);
        expect(a.kick?.lead?.y).toBeGreaterThan(origin);
        for (let i = 0; i < 145 && a.ball.owner !== q.id; i++) step(a, DT, dir);
        expect(a.ball.owner).toBe(q.id);
        expect(q.y).toBeGreaterThan(origin + 1);
        expect(q.vy).toBeGreaterThan(-0.3);
      }
    }
  });
  it('offers the same cuts from the button and the field, including on an incoming pass', () => {
    for (const receiving of [false, true]) for (const side of [-1, 1] as const) {
      const tap = open();
      const swipe = open();
      if (receiving) {
        incoming(tap);
        incoming(swipe);
      }
      const dir = { x: side, y: 0 };
      expect(footSkill(tap, dir)).toBe('cut');
      expect(playSkill(tap, dir)).toBe(true);
      expect(cutWithBall(swipe, side)).toBe(true);
      expect(playSkill(tap, dir)).toBe(false);
      run(tap, 33, dir);
      run(swipe, 33, dir);
      expect(tap.events).toEqual(swipe.events);
      expect(tap.events).toContain('cut');
      expect(tap.ball).toEqual(swipe.ball);
      expect(tap.stamina).toBe(swipe.stamina);
    }
  });
  it('keeps a neutral cut away from the nearest opponent and inside the touchline', () => {
    for (const side of [-1,1]) {
      const a = open();
      const c = ctrlOf(a);
      const marker = slot(a, 'RCB');
      Object.assign(marker, { x: c.x + side * 1.4, y: c.y, stunUntil: 0 });
      expect(playSkill(a, stop)).toBe(true);
      expect(a.cut?.side).toBe(-side);
      const line = open();
      ctrlOf(line).x = side < 0 ? 0.8 : 67;
      expect(playSkill(line, stop)).toBe(true);
      expect(line.cut?.side).toBe(-side);
    }
  });
  it('pushes a live ball into space, then runs onto the bounce with no teleport or free stamina', () => {
    for (const side of [-1,0,1]) {
      const a = open();
      const c = ctrlOf(a);
      const dir = { x: side * 0.48, y: 0.86 };
      const start = { ...a.ball };
      expect(footSkill(a, dir)).toBe('push');
      expect(playSkill(a, dir)).toBe(true);
      expect(a.ball.owner).toBeNull();
      expect(a.ball.flight?.push?.meetAt).toBeGreaterThan(a.t);
      expect(dist(start, a.ball)).toBe(0);
      expect(playSkill(a, dir)).toBe(false);
      run(a, 12, dir);
      expect(a.ball.h).toBeGreaterThan(0.12);
      expect(a.ball.h).toBeLessThan(0.26);
      expect(dist(c, a.ball)).toBeGreaterThan(1.1);
      expect(Math.sign(a.ball.vx)).toBe(side);
      run(a, 40, dir);
      expect(a.events).toContain('bounce');
      expect(a.ball.owner).toBe(c.id);
      expect(a.chase).toBeUndefined();
      expect(a.stamina).toBeLessThan(0.89);
      expect(playSkill(a, dir)).toBe(false);
    }
  });
  it('rewards beating the marker to space and punishes knocking it straight into a defender or keeper', () => {
    for (const role of ['RCB', 'GK']) {
      const a = open('danger-' + role, 1, 1);
      const c = ctrlOf(a);
      const rival = slot(a, role);
      if (role === 'GK') Object.assign(c, { x: GX, y: PL - 6 });
      Object.assign(a.ball, { x: c.x, y: c.y + 0.5 });
      Object.assign(rival, { x: c.x, y: c.y + 2.4, stunUntil: 0 });
      expect(playSkill(a, ahead)).toBe(true);
      expect(pass(a, 'ground', null, true, slot(a, 'RCM').id)).toBe(true);
      run(a, 60, ahead);
      expect(a.end?.kind).toBe(role === 'GK' ? 'S' : 'L');
      expect(a.ball.owner).toBe(rival.id);
      expect(a.oneTouch).toBeUndefined();
      expect(a.chase).toBeUndefined();
      expect(a.events).not.toContain('one-touch');
    }
  });
  it('can set up a pass or a timed strike on the next stride', () => {
    for (const action of ['pass','finish']) {
      const a = open('next-stride');
      const c = ctrlOf(a);
      expect(playSkill(a, ahead)).toBe(true);
      run(a, 6, ahead);
      if (action === 'pass') {
        expect(pass(a, 'ground', null, true, slot(a,'RCM').id)).toBe(true);
        run(a, 60, ahead);
        expect(a.events).toContain('one-touch');
        expect(a.ball.flight?.from).toBe(c.id);
      } else {
        expect(pressShoot(a)).toBe(true);
        expect(a.meter?.first).toBe(true);
        run(a, Math.round(a.meter!.top / DT), ahead);
        expect(releaseShoot(a, null)).toBe(true);
        run(a, 36, ahead);
        expect(a.events).toContain('release-green');
        expect(a.events).toContain('shot');
      }
    }
  });
  it('chases a second ball on demand and yields to manual steering, pause or another flight', () => {
    for (const mode of ['neutral','chase','turn','pause','new-ball']) {
      const a = open('second');
      const c = ctrlOf(a);
      Object.assign(a.ball, { owner: null, x: c.x + 1, y: c.y + 2, vx: 1, vy: 4,
        flight: { kind: 'clear', from: slot(a,'RCB').id, to: null, at: a.t } });
      expect(footSkill(a, stop)).toBe('chase');
      if (mode !== 'neutral') {
        expect(playSkill(a, stop)).toBe(true);
        expect(playSkill(a, stop)).toBe(false);
      }
      if (mode === 'pause') cancelQueued(a);
      if (mode === 'new-ball') a.ball.flight!.at += DT;
      run(a, 84, mode === 'turn' ? { x: -1, y: 0 } : stop);
      expect(a.chase).toBeUndefined();
      expect(a.ball.owner).toBe(mode === 'chase' ? c.id : null);
      if (mode === 'turn') expect(c.vx).toBeLessThan(-1);
    }
  });
  it('declines invalid, tired or competing commands, including set pieces', () => {
    const a = open();
    expect(playSkill(a, { x: NaN, y: 1 })).toBe(false);
    a.stamina = 0.22;
    expect(playSkill(a, ahead)).toBe(false);
    a.stamina = 1;
    expect(pressShoot(a)).toBe(true);
    expect(playSkill(a, stop)).toBe(false);
    for (const sc of ['freekick','corner','penalty'] as const) {
      const piece = setupAttack(sc, squadFor('east',78), squadFor('west',78), 'piece');
      kickOff(piece);
      expect(playSkill(piece, ahead)).toBe(false);
      expect(footSkill(piece, stop)).toBe('wait');
    }
  });
});

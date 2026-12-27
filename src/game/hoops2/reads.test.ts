// Codex (OpenAI) · Astra. Drive reads on the live clock and the shared
// gesture tracker, including a Safari-style pointerup with no prior move.
import { describe, expect, it } from 'vitest';
import { rng } from '../../engine/rng';
import { ClusterTracker } from '../hud/gestures';
import { BoxTracker } from './box';
import {
  aimPass, callPlay, cancelGather, cancelShoot, canDish, canSlip, dish, dishTarget, dist,
  newPossession, pass, pressShoot, pumpFake, releaseShoot, RIM, slipScreen, step,
} from './engine';
import { synthSquad } from './harness';
import { liftShoot, offOf, readOf, ShotTouch, slotsFor } from './HoopsControls';
import { incoming, Receiving } from './receiving';

function setup(style = 'layup', skill = 80) {
  const p = newPossession(synthSquad('touch-a').five, synthSquad('touch-b').five, [], rng(83));
  p.scheme = 'man';
  p.events.length = 0;
  for (const d of p.bodies.slice(5)) Object.assign(d, { cx: 0, cz: 21, stunUntil: 99 });
  const h = p.bodies[0];
  Object.assign(h, { cx: style === 'dunk' ? 37 : style === 'standdunk' ? 38 : 36, cz: 0, vx: style === 'standdunk' ? 0 : 11, vz: 0 });
  Object.assign(h.p, { ddk: style === 'dunk' ? 97 : 36, sdk: style === 'standdunk' ? 91 : 35, vrt: 91, pas: skill, hnd: skill, abil: [] });
  const box = new BoxTracker();
  box.begin(p);
  const touch = new Receiving();
  const log: string[] = [];
  const drain = (before: number | null) => {
    box.onStep(p, before);
    log.push(...p.events);
    p.events.length = 0;
  };
  const run = (n: number) => {
    for (let i = 0; i < n && !p.end; i++) {
      const before = p.handler;
      touch.apply(p, null);
      step(p, 1 / 60, null, false);
      drain(before);
    }
  };
  return { p, h, run, drain, box, log, touch };
}

describe('driving into help', () => {
  it('keeps pass targets alive through a layup or dunk until lift or release', () => {
    for (const style of ['layup', 'dunk', 'standdunk']) {
      const { p, run } = setup(style);
      pressShoot(p, { provisional: true });
      run(10);
      expect(p.finish?.kind).toBe(style);
      expect(readOf(p, false)).toBe('dish');
      expect(readOf(p, true)).toBe('normal');
      expect(offOf(p, false)).toBe('c');
      expect(offOf(p, true)).toBe('a b c');
      expect(dishTarget(p, { cx: 1, cz: 0 })).toBe(aimPass(p, null));
      expect(dishTarget(p, { cx: 0, cz: 1 })).toBe(2);
      for (const invalid of [-1, 0, 1.5, 5, 12]) expect(dish(p, invalid)).toBe(false);
      expect(p.passes).toBe(0);
      if (liftShoot(p, false) === 'release') releaseShoot(p);
      expect(canDish(p)).toBe(false);
      expect(dish(p, 1)).toBe(false);
      expect(cancelGather(p)).toBe(false);
      expect(pumpFake(p)).toBe(false);
      run(48);
      expect(p.lastShot?.kind).toBe(style);
    }
  });

  it('cannot turn a jumper, an interrupted touch, a released ball or the horn into an outlet', () => {
    for (const why of ['jumper', 'cancel', 'release', 'clock', 'end']) {
      const { p, h } = setup();
      if (why === 'jumper') h.cx = 18;
      pressShoot(p, { provisional: true });
      if (why === 'cancel') cancelShoot(p);
      if (why === 'release') releaseShoot(p);
      if (why === 'clock') p.clock = 0;
      if (why === 'end') p.end = { kind: 'clock', points: 0, text: '', who: 0 };
      expect(dish(p, 1)).toBe(false);
      expect(p.passes).toBe(0);
    }
  });

  it('carries jump momentum into a real pass and credits the helper read only on an open catch', () => {
    const { p, h, run, drain, box, log, touch } = setup();
    pressShoot(p, { provisional: true });
    run(22);
    expect(h.h).toBeGreaterThan(0);
    Object.assign(p.bodies[6], { cx: h.cx - 1, cz: -2, stunUntil: 0 });
    const vx = h.vx;
    expect(dish(p, 1)).toBe(true);
    drain(0);
    expect(p.finish).toBeNull();
    expect(p.meter).toBeNull();
    expect(p.ball).toMatchObject({ kind: 'pass', passer: 0, who: 1, dish: { drewHelp: true } });
    expect(p.ball!.from.h).toBeGreaterThan(5);
    expect(dish(p, 2)).toBe(false);
    run(1);
    expect(h.vx).toBeGreaterThan(vx * 0.95);
    expect(log).not.toContain('draw-kick:1');
    for (let i = 0; i < 90 && !incoming(p); i++) run(1);
    expect(touch.beginShot(p)).toBe(true);
    for (let i = 0; i < 24 && !p.meter; i++) run(1);
    expect(log).toContain('draw-kick:1');
    expect(p.handler).toBe(1);
    expect(p.passes).toBe(1);
    expect(p.lastShot).toBeNull();
    expect(box.team('us').fga).toBe(0);
    for (let i = 0; i < 60 && p.t < p.meter!.t0 + p.meter!.top; i++) run(1);
    releaseShoot(p, p.t - p.meter!.t0 - p.meter!.top);
    run(150);
    box.onEnd(p);
    expect(p.end?.kind).toBe('make');
    expect(box.team('us').fga).toBe(1);
    expect(box.lines('us').find(l => l.id === h.p.id)?.ast).toBe(1);
    expect(h.airPass).toBeUndefined();
  });

  it('charges the passer for a picked jump pass and never credits a shot', () => {
    const { p, h, run, drain, log, box } = setup();
    pressShoot(p, { provisional: true });
    run(22);
    const to = p.bodies[1];
    const defender = p.bodies[7];
    Object.assign(defender, { cx: (h.cx + to.cx) / 2, cz: (h.cz + to.cz) / 2, stunUntil: 0, mark: 1 });
    Object.assign(defender.p, { stl: 80, acc: 53, spd: 55 });
    p.rand = () => 0;
    expect(dish(p, 1)).toBe(true);
    drain(0);
    run(100);
    box.onEnd(p);
    expect(p.end?.kind).toBe('int');
    expect(log).not.toContain('draw-kick:1');
    expect(box.team('us').fga).toBe(0);
    expect(box.lines('us').find(l => l.id === h.p.id)?.tov).toBe(1);
  });

  it('protects early decisions and rewards a stronger passer without boosting shots', () => {
    const read = (skill: number, frames: number, help: boolean) => {
      const { p, h, run } = setup('layup', skill);
      pressShoot(p, { provisional: true });
      run(frames);
      if (help) Object.assign(p.bodies[6], { cx: h.cx - 1, cz: -2, stunUntil: 0 });
      expect(dish(p, 1)).toBe(true);
      const b = p.ball!;
      return { exposure: b.dish!.exposure, speed: dist(b.from, b.to) / (b.t1 - b.t0) };
    };
    const earlier = read(50, 10, true);
    const late = read(50, 28, true);
    const expert = read(90, 28, true);
    expect(late.exposure).toBeGreaterThan(earlier.exposure);
    expect(late.speed).toBeLessThan(earlier.speed);
    expect(expert.exposure).toBeLessThan(late.exposure);
    expect(expert.speed).toBeGreaterThan(late.speed);
    expect(expert.exposure).toBeGreaterThan(read(90, 28, false).exposure);
  });
});

describe('screen slips', () => {
  it('sends the called screener early without a second play call or a free refresh', () => {
    const go = (slip: boolean) => {
      const { p, h, run, touch } = setup();
      Object.assign(h, { cx: 18, vx: 0 });
      expect(callPlay(p, 'screen')).toBe(true);
      expect(slipScreen(p)).toBe(false);
      const actor = p.bodies[p.playCall!.actor];
      const ready = p.callReadyAt;
      run(21);
      expect(readOf(p, false)).toBe('slip');
      expect(slotsFor('offense', 'slip').C.label).toBe('SLIP');
      expect(offOf(p, false)).toBe('');
      if (slip) {
        expect(slipScreen(p)).toBe(true);
        expect(slipScreen(p)).toBe(false);
        expect(actor.cutUntil).toBeGreaterThan(p.t);
        expect(p.callReadyAt).toBe(ready);
        expect(callPlay(p, 'iso')).toBe(false);
        expect(offOf(p, false)).toBe('c');
      }
      run(70);
      const gap = dist(actor, RIM);
      if (slip) {
        expect(aimPass(p, null)).toBe(actor.idx);
        expect(touch.beginPass(p, null)).toBe(true);
        touch.liftPass(p, null);
        run(1);
        expect(p.ball?.who).toBe(actor.idx);
      } else expect(actor.act).toBe('screen');
      return gap;
    };
    expect(go(true)).toBeLessThan(go(false) - 10);
  });

  it('does not reopen after a pass, the roll, a shot, the horn or the expiration', () => {
    for (const why of ['pass', 'rolling', 'shot', 'horn', 'expired']) {
      const { p, h, run } = setup();
      Object.assign(h, { cx: 18, vx: 0 });
      callPlay(p, 'screen');
      run(21);
      expect(canSlip(p)).toBe(true);
      if (why === 'pass') {
        pass(p, 1);
        for (let i = 0; i < 80 && p.handler !== 1; i++) run(1);
        pass(p, 0);
        for (let i = 0; i < 80 && p.handler !== 0; i++) run(1);
        expect(p.handler).toBe(0);
      }
      if (why === 'rolling') p.playCall!.rolling = true;
      if (why === 'shot') pressShoot(p);
      if (why === 'horn') p.clock = 0.5;
      if (why === 'expired') p.playCall!.until = p.t;
      expect(slipScreen(p)).toBe(false);
    }
  });
});

describe('one-thumb SHOOT gestures', () => {
  const down = (buttons = false) => {
    const tracker = new ClusterTracker(() => !buttons);
    const shot = new ShotTouch();
    const event = tracker.down('A', 7, 266, 510, 0)!;
    shot.begin(event);
    // 320 x 568 and zero bottom inset. The 56px PASS is below-left.
    const button = () => ({ left: 162, top: 508, width: 56, height: 56 });
    const move = (x: number, y: number, t: number, rim = true) => shot.read(tracker.move(7, x, y, t)!, rim, button);
    const lift = (x: number, y: number, t: number, rim = true, cancel = false) =>
      shot.read(tracker.up(7, x, y, t, cancel)!, rim, button);
    return { move, lift, shot };
  };

  it('does not cancel a rim finish or a held jumper when a thumb drifts 12 to 35 pixels', () => {
    for (const rim of [true, false]) for (const drift of [12, 15, 24, 35]) {
      const { move, lift } = down();
      expect(move(266 - drift, 510, 72, rim)).toBe('wait');
      expect(lift(266 - drift, 510, 395, rim)).toBe('lift');
    }
  });

  it('waits for the actual PASS circle and triggers once, including a batched lift and buttons mode', () => {
    for (const buttons of [true, false]) {
      const { move, lift } = down(buttons);
      expect(move(266, 510, 130)).toBe('wait');
      expect(move(229, 518, 160)).toBe('wait');
      expect(move(190, 536, 205)).toBe('dish');
      expect(lift(190, 536, 213)).toBe('wait');
      expect(down(buttons).lift(190, 536, 188)).toBe('dish');
      expect(down(buttons).lift(215, 511, 275)).toBe('lift');
    }
  });

  it('keeps a quick swipe, a slow crossing, a jumper and a lost pointer distinct', () => {
    expect(down().lift(190, 536, 90)).toBe('swipe');
    expect(down().lift(308, 510, 174)).toBe('swipe');
    expect(down().lift(266, 555, 187)).toBe('swipe');
    const moving = down();
    expect(moving.move(240, 510, 70)).toBe('wait');
    expect(moving.lift(190, 536, 159)).toBe('swipe');
    expect(down().lift(190, 536, 310, false)).toBe('lift');
    expect(down().lift(190, 536, 290, true, true)).toBe('cancel');
    const old = down();
    old.shot.clear();
    expect(old.lift(190, 536, 290)).toBe('wait');
  });
});

// Codex (OpenAI) · Astra. Use the same before/after event boundaries as a touch
// match, including a direct tap between steps and a catch-and-shoot.
import { describe, expect, it } from 'vitest';
import { rng } from '../../engine/rng';
import { BoxTracker } from './box';
import { cancelGather, newPossession, pass, pressShoot, releaseShoot, step } from './engine';
import { liftShoot, offOf } from './HoopsControls';
import { incoming, Receiving } from './receiving';
import { synthSquad } from './harness';

const DT = 1 / 60;

function fixture() {
  const p = newPossession(synthSquad('touch-a').five, synthSquad('touch-b').five, [], rng(83));
  p.scheme = 'man';
  for (const d of p.bodies.slice(5)) Object.assign(d, { cx: 0, cz: 21, stunUntil: 99 });
  const touch = new Receiving();
  const box = new BoxTracker();
  box.begin(p);
  const tick = () => {
    const before = p.handler;
    touch.apply(p, null);
    step(p, DT, null, false);
    box.onStep(p, before);
    p.events.length = 0;
  };
  const until = (ready: () => boolean) => {
    for (let i = 0; i < 180 && !p.end && !ready(); i++) tick();
    expect(ready()).toBe(true);
  };
  const send = () => {
    pass(p, 1); // direct court tap, handler already null at the next step
    expect(incoming(p)).toBeNull();
    expect(touch.beginShot(p)).toBe(false);
    expect(touch.beginPass(p, null)).toBe(false);
    until(() => !!incoming(p));
    expect(offOf(p, false)).toBe('c');
  };
  return { p, box, touch, tick, until, send };
}

describe('Astra • the next touch', () => {
  it('starts a held shot exactly on the catch and gives the original passer one assist', () => {
    const { p, touch, box, until, send } = fixture();
    send();
    expect(touch.beginShot(p)).toBe(true);
    until(() => !!p.meter);
    expect(p.meter!.t0).toBe(p.bodies[1].lastCatchAt);
    expect(p.meter!.style).toBe('catch');
    until(() => p.t >= p.meter!.t0 + p.meter!.top);
    releaseShoot(p, p.t - p.meter!.t0 - p.meter!.top);
    until(() => !!p.end);
    box.onEnd(p);
    expect(p.lastShot?.greened).toBe(true);
    expect(p.end?.kind).toBe('make');
    expect(box.team('us').ast).toBe(1);
    expect(box.lines('us').find((l) => l.id === p.bodies[0].p.id)?.ast).toBe(1);
  });

  it('can swing a pass on the first step after the catch, once, to the player tapped', () => {
    const { p, touch, until, tick, send } = fixture();
    send();
    expect(touch.beginPass(p, null, 1)).toBe(false);
    expect(touch.beginPass(p, null, 2)).toBe(true);
    until(() => p.handler === 1);
    tick();
    expect(p.ball).toMatchObject({ kind: 'pass', who: 2, passer: 1 });
    until(() => p.handler === 2);
    tick();
    expect(p.passes).toBe(2);
    expect(p.ball).toBeNull();
  });

  it('respects a tapped aim and a held lob even while the preceding pass is in the air', () => {
    for (const lob of [true, false]) {
      const { p, touch, until, tick, send } = fixture();
      send();
      expect(touch.beginPass(p, { cx: 0.42, cz: 1 })).toBe(true);
      if (!lob) touch.liftPass(p, null);
      until(() => p.handler === 1);
      tick();
      expect(p.ball?.kind).toBe('pass');
      expect(p.ball?.who).toBe(2);
      expect(!!p.ball?.high).toBe(lob);
    }
  });

  it('lets a tap pass on release instead of adding the full lob delay', () => {
    const { p, touch, tick } = fixture();
    expect(touch.beginPass(p, null)).toBe(true);
    tick();
    expect(p.handler).toBe(0);
    touch.liftPass(p, null);
    tick();
    expect(p.ball?.kind).toBe('pass');
    expect(p.t).toBeLessThan(0.12);
  });

  it('drops a pending shot on early lift, interrupted input, changed flight, interception or wrong receiver', () => {
    for (const why of ['lift', 'blur', 'change', 'stolen', 'wrong']) {
      const { p, touch, until, tick, send } = fixture();
      send();
      expect(touch.beginShot(p)).toBe(true);
      if (why === 'lift') touch.clearShot();
      if (why === 'blur') touch.clear();
      if (why === 'change') p.ball = { ...p.ball! };
      if (why === 'stolen') {
        p.end = { kind: 'int', points: 0, text: 'stolen', who: 1 };
        touch.apply(p, null);
        p.end = null;
      }
      until(() => p.handler === 1);
      if (why === 'wrong') p.handler = 2;
      tick();
      p.handler = 1;
      tick();
      expect(p.meter).toBeNull();
    }
  });

  it('allows fakes at the rim while a released layup stays final', () => {
    const { p, tick } = fixture();
    Object.assign(p.bodies[0], { cx: 38, cz: 0, vx: 0, vz: 0 });
    Object.assign(p.bodies[0].p, { ddk: 55, sdk: 55 });
    pressShoot(p, { provisional: true });
    tick();
    expect(p.finish?.kind).toBe('layup');
    expect(liftShoot(p, true)).toBe('pump');
    expect(p.finish).toBeNull();
    expect(p.meter).toBeNull();
    pressShoot(p, { provisional: true });
    releaseShoot(p);
    expect(cancelGather(p)).toBe(false);
    expect(p.finish?.kind).toBe('layup');
  });
});

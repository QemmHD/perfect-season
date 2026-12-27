// Astra, Codex (OpenAI). Drive the controls from the picture. For a ground
// point in the camera, replaying its screen direction should point back at it.
import { describe, expect, it } from 'vitest';
import { project, type PCam } from '../pixel/persp';
import { aimedCorner, camStep, controlDirection, newCamState, pitchDirection } from './camera';
import { aimOffset, playerHit } from './controls';
import { callRun, ctrlOf, footSkill, GH, GHALF, GX, kickOff, pass, passPlan, passTarget, PL, PW, setSprint, setupAttack, step } from './engine';
import { squadFor } from './squads.test-util';
import type { Pt, Scenario } from './types';
import { geometryFor, stickDown, stickGeom, stickIdle, stickMove, stickOut } from './v2';

const us = squadFor('east', 80);
const them = squadFor('west', 80);
const phones = [
  [320, 568, 0, 0, 0],
  [393, 852, 0, 59, 34],
  [568, 320, 0, 0, 0],
  [667, 375, 0, 0, 0],
  [852, 393, 59, 0, 21],
  [932, 430, 59, 0, 21],
].map(([W, H, pad, t, b]) => geometryFor(W, H, { l: pad, r: pad, t, b }, W > H));
const modes = ['live', 'close', 'wide'] as const;
const start = (sc: Scenario, side: number) => {
  const a = setupAttack(sc, us, them, 'cam', { side });
  kickOff(a);
  return a;
};

function line(cam: PCam, from: Pt, to: Pt): Pt {
  const p = project(cam, from.x, from.y);
  const q = project(cam, to.x, to.y);
  const len = Math.hypot(q.x - p.x, q.y - p.y);
  return { x: (q.x - p.x) / len, y: (q.y - p.y) / len };
}

describe('Astra · aiming from the visible pitch', () => {
  it('tracks both wings in both orientations, preserves pressure and keeps the sideways skill', () => {
    let worst = 0;
    let switched = 0;
    for (const g of phones) for (const mode of modes) for (const side of [1, -1]) {
      for (const sc of ['build', 'wide', 'counter'] as const) {
        const a = start(sc, side);
        const c = ctrlOf(a);
        const cam = camStep(newCamState(), a, { ...g, mode }, 1 / 60, 0);
        for (let degrees = 0; degrees < 360; degrees += 15) {
          const rad = degrees * Math.PI / 180;
          const screen = { x: Math.sin(rad), y: -Math.cos(rad) };
          const d = controlDirection(cam, a, { x: 0.7 * screen.x, y: 0.7 * screen.y }, 'run');
          const onScreen = line(cam, c, { x: c.x + d.x, y: c.y + d.y });
          worst = Math.max(worst, Math.abs(Math.hypot(d.x, d.y) - 0.7), Math.hypot(onScreen.x - screen.x, onScreen.y - screen.y));
          const expected = footSkill(a, { x: screen.x, y: -screen.y });
          if (footSkill(a, controlDirection(cam, a, screen, 'skill')) !== expected) switched++;
        }
      }
    }
    expect(worst).toBeLessThan(1e-9);
    expect(switched).toBe(0);
  });

  it('applies the ring dead zone once and keeps release, neutral and pre-draw input safe', () => {
    const g = stickGeom({ x: 0, y: 0, w: 200, h: 200 }, { x: 90, y: 100 }, 60);
    const s = stickDown(stickIdle(g), { id: 7, x: 90, y: 100, t: 0 }, g);
    const drag = (px: number) => stickOut(stickMove(s, { id: 7, x: 90, y: 100 - px, t: 30 }, g), g);
    const a = start('build', 1);
    const cam = camStep(newCamState(), a, phones[4], 1 / 60, 0);
    expect(controlDirection(cam, a, drag(6), 'run')).toEqual({ x: 0, y: 0 });
    const nudge = controlDirection(cam, a, drag(12), 'run');
    expect(Math.hypot(nudge.x, nudge.y)).toBeCloseTo((0.2 - 0.12) / 0.88, 8);
    expect(drag(70).sprint).toBe(true);
    expect(controlDirection(null, a, { x: 0, y: -1 }, 'run')).toEqual({ x: 0, y: 1 });
    expect(controlDirection(cam, a, { x: NaN, y: 1 }, 'pass')).toEqual({ x: 0, y: 0 });
  });

  it('samples aim on release without wiping a set-piece stick under a stationary shooting thumb', () => {
    expect(aimOffset(3, 7, false)).toBeUndefined();
    expect(aimOffset(3, 7, true)).toBeNull();
    expect(aimOffset(NaN, 5, true)).toBeUndefined();
    for (const x of [-1, 1]) for (const y of [-1, 1]) {
      const aim = aimOffset(x * 80, y * 60, false)!;
      expect(aim.x).toBeCloseTo(x * 0.8, 8);
      expect(aim.y).toBeCloseTo(-y * 0.6, 8);
    }
  });

  it('links exact directions to the visible receiver for PASS, THRU, lofts and aimed corners', () => {
    let checks = 0;
    let missed = 0;
    for (const g of phones) for (const mode of modes) for (const side of [1, -1]) {
      for (const sc of ['build', 'wide', 'counter', 'freekick', 'corner'] as const) {
        const a = start(sc, side);
        const c = ctrlOf(a);
        const cam = camStep(newCamState(), a, { ...g, mode }, 1 / 60, 0);
        for (const b of a.bodies) {
          if (b.side !== 'A' || b.id === c.id || Math.hypot(b.x - a.ball.x, b.y - a.ball.y) < 3) continue;
          const p = project(cam, b.x, b.y);
          if (p.x < 0 || p.x > g.W || p.y < g.safe.y || p.y > g.safe.y + g.safe.h) continue;
          const dir = controlDirection(cam, a, line(cam, a.ball, b), 'pass');
          if (sc === 'corner') {
            checks++;
            if (aimedCorner(a, dir) !== b.id) missed++;
            continue;
          }
          for (const kind of ['ground', 'lofted', 'through'] as const) {
            if (kind === 'through' && b.y < c.y - 2) continue;
            checks++;
            if (passPlan(a, kind, dir)?.to !== b) missed++;
          }
        }
      }
    }
    expect(checks).toBeGreaterThan(900);
    expect(missed).toBe(0);
  });

  it('keeps corner assistance at rest and honors the chosen player for a short or a cross', () => {
    for (const side of [1, -1]) for (const kind of ['ground', 'lofted'] as const) {
      const a = start('corner', side);
      const cam = camStep(newCamState(), a, phones[4], 1 / 60, 0);
      const other = a.bodies.find((q) => q.side === 'A' && q.id !== a.taker && q !== passTarget(a, null, kind))!;
      expect(aimedCorner(a, null)).toBeUndefined();
      expect(aimedCorner(a, { x: 0.1, y: 0 })).toBeUndefined();
      const dir = controlDirection(cam, a, line(cam, a.ball, other), 'pass');
      expect(pass(a, kind, dir, false, aimedCorner(a, dir))).toBe(true);
      expect(a.kick?.to).toBe(other.id);
    }
  });

  it('uses the runner for a channel swipe and the receiver for a first-time pass', () => {
    for (const g of [phones[1], phones[4]]) for (const side of [1, -1]) {
      const a = start('build', side);
      const cam = camStep(newCamState(), a, g, 1 / 60, 0);
      const b = a.bodies.find((q) => q.side === 'A' && q.id !== a.ctrl && q.y < 80)!;
      const desired = { x: b.x + 3 * side, y: b.y + 14 };
      const at = line(cam, b, desired);
      const d = pitchDirection(cam, b, at);
      expect(callRun(a, b.id, d.x / d.y)).toBe(true);
      expect(line(cam, b, b.run!).x).toBeCloseTo(at.x, 8);
      expect(pass(a, 'ground', d, true, b.id)).toBe(true);
      for (let i = 0; i < 20 && a.kick; i++) step(a, 1 / 60, null);
      expect(a.ball.owner).toBeNull();
      expect(a.ctrl).toBe(b.id);
      const queued = controlDirection(cam, a, line(cam, b, desired), 'pass');
      expect(queued.x / queued.y).toBeCloseTo((desired.x - b.x) / (desired.y - b.y), 8);
    }
  });

  it('keeps wide starts clear of landscape buttons, with room for the far post near goal', () => {
    for (const g of phones.filter((q) => q.W > q.H)) for (const mode of modes) for (const side of [1, -1]) {
      const a = start('wide', side);
      const c = ctrlOf(a);
      for (const y of [c.y, 88, 99]) {
        c.y = a.ball.y = y;
        const cam = camStep(newCamState(), a, { ...g, mode }, 1 / 60, 0);
        const p = project(cam, c.x, c.y);
        expect(Math.abs(p.x - g.W / 2)).toBeLessThan(g.W * 0.15);
        for (const b of [g.stickGhost, g.a, g.b, g.c, g.d])
          expect(Math.hypot(p.x - b.cx, p.y - b.cy)).toBeGreaterThan(b.d / 2 + 12);
        for (const x of [GX - GHALF, GX + GHALF]) {
          const post = project(cam, x, PL, GH);
          expect(post.y).toBeGreaterThan(g.safe.y);
          expect(Math.abs(post.x - g.W / 2)).toBeLessThan(g.W * 0.42);
        }
      }
    }
  });

  it('follows a cross toward the box without swinging back to either flag', () => {
    for (const g of [phones[2], phones[4]]) for (const side of [1, -1]) {
      const a = start('corner', side);
      const state = newCamState();
      const initial = camStep(state, a, g, 1 / 60, 0);
      let frames = 0;
      expect(pass(a, 'lofted', null)).toBe(true);
      for (let i = 0; i < 90 && !a.end; i++) {
        step(a, 1 / 60, null);
        if (!a.kick && !a.ball.flight) break;
        const cam = camStep(state, a, g, 1 / 60, a.t);
        const ball = project(cam, a.ball.x, a.ball.y, a.ball.h);
        expect((cam.cx - initial.cx) * side).toBeGreaterThanOrEqual(-1e-6);
        expect(Math.abs(ball.x - g.W / 2)).toBeLessThan(g.W / 2);
        expect(ball.y).toBeGreaterThan(g.safe.y);
        expect(ball.y).toBeLessThan(g.safe.y + g.safe.h);
        frames++;
      }
      expect(frames).toBeGreaterThan(30);
    }
  });

  it('does not steer a steady upward sprint out of play along either touchline', () => {
    for (const g of [phones[0], phones[4]]) for (const x of [1, PW - 1]) {
      const a = start('wide', 1);
      const c = ctrlOf(a);
      c.x = a.ball.x = x;
      c.y = a.ball.y = 63;
      c.vx = c.vy = 0;
      for (const b of a.bodies) if (b !== c) b.stunUntil = 10;
      setSprint(a, true);
      const state = newCamState();
      for (let i = 0; i < 110; i++) {
        const cam = camStep(state, a, g, 1 / 60, a.t);
        step(a, 1 / 60, controlDirection(cam, a, { x: 0, y: -1 }, 'run'));
      }
      expect(a.end).toBeNull();
      expect(c.y).toBeGreaterThan(72);
      expect(c.x).toBeCloseTo(x, 3);
    }
  });

  it('tests the visible model from head to feet, without accepting remote taps', () => {
    const players = [{ id: 4, x: 99, y: 210, top: 120 }, { id: 2, x: 138, y: 170, top: 139 }];
    expect(playerHit(players, 100, 121)).toBe(4);
    expect(playerHit(players, 100, 209)).toBe(4);
    expect(playerHit(players, 134, 151)).toBe(2);
    expect(playerHit(players, 151, 98)).toBeNull();
    expect(playerHit([], 99, 140)).toBeNull();
  });
});

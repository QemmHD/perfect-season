import { describe, expect, it } from 'vitest';
import { wings, wingAt } from './outlets';
import { CAM, camOf, camStart, camStep, project, subjectOf, type Subject } from './camera';
import { RIM, RIM_H } from './engine';
import { synthSquad } from './harness';
import { newHoopsGame, startPossession } from './game';

const frame = {
  W: 393,
  H: 852,
  box: { safeTop: 115, safeBottom: 568, land: false, hudBottom: 114 },
  rim: { ...RIM, h: RIM_H },
  yaw: CAM.yaw,
  zoom: 1,
};
const at = { cx: 26, cz: 0 };
const subject: Subject = { at, ball: at, shot: false, flying: false };

describe('Astra basketball camera and edge passes', () => {
  it('keeps wing passes in the safe area, gives priority to the selected player and leaves visible players alone', () => {
    const base = { x: -5, y: 126, text: '7', idx: 2, selected: false };
    const m = wings(
      [base, { ...base, idx: 4, selected: true }, { ...base, idx: 3, x: 190 }, { ...base, idx: 1, x: 491, y: 721 }],
      393,
      frame.box
    );
    expect(m).toHaveLength(3);
    expect(m[0].idx).toBe(4);
    for (const q of m) {
      expect(q.y - 22).toBeGreaterThanOrEqual(115);
      expect(q.y + 22).toBeLessThanOrEqual(568);
      expect(wingAt(m, q.x - 22, q.y + 22)).toBe(q.idx);
      expect(wingAt(m, q.x + 22, q.y - 22)).toBe(q.idx);
    }
    expect(wingAt(m, 190, 126)).toBeNull();
  });
  it('offers three distinct lenses and keeps the rim clear of the scoreboard', () => {
    const scales = (['wide', 'live', 'close'] as const).map((mode) => {
      const st = camStep(camStart(), { ...frame, subject, mode }, 1 / 60);
      const cam = camOf(st, frame.W, frame.H, frame.box);
      expect(project(cam, RIM.cx, RIM.cz, RIM_H).y).toBeGreaterThan(154);
      return project(cam, at.cx, at.cz).s;
    });
    expect(scales[2] / scales[0]).toBeGreaterThan(1.15);
    expect(scales[1]).toBeLessThan(scales[2]);
    expect(scales[1]).toBeGreaterThan(scales[0]);
  });
  it('keeps a constant bearing through the gather and under reduced motion', () => {
    for (const mode of ['live', 'close', 'wide'] as const) {
      for (const reduced of [true, false]) {
        const st = camStep(camStart(), { ...frame, subject, mode }, 1 / 60, reduced);
        const next = camStep(st, { ...frame, mode, yaw: -CAM.yaw, subject: { ...subject, locked: true } }, 1 / 60, reduced);
        expect(next.yaw).toBe(st.yaw);
        const move = camStep(next, { ...frame, mode, yaw: -CAM.yaw, subject }, 1 / 60, reduced);
        expect(Math.abs(move.yaw - st.yaw)).toBeLessThanOrEqual(reduced || mode === 'wide' ? 0 : 0.014);
      }
    }
  });
  it('follows the travelling ball on a skip pass without teleporting to its destination', () => {
    const us = synthSquad('wing-us'),
      them = synthSquad('wing-them');
    const p = startPossession(newHoopsGame(us.five, them.five, 'wing', 16, us.bench, 0));
    const from = { cx: 28, cz: -19, h: 5 },
      to = { cx: 31, cz: 19, h: 4 };
    p.handler = null;
    p.ball = { from, to, who: 1, t0: 0, t1: 0.9, arc: 2, kind: 'pass' };
    let st = camStart();
    for (let i = 0; i <= 54; i++) {
      p.t = i / 60;
      const sub = subjectOf(p);
      if (!i) expect(sub.at?.cz).toBe(from.cz);
      if (i === 54) expect(sub.at?.cz).toBe(to.cz);
      st = camStep(st, { ...frame, subject: sub }, 1 / 60);
      const cam = camOf(st, frame.W, frame.H, frame.box);
      const q = project(cam, sub.ball.cx, sub.ball.cz, 4);
      expect(q.x).toBeGreaterThan(1);
      expect(q.x).toBeLessThan(frame.W - 1);
    }
  });
});

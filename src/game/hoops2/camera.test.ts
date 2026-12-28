// The broadcast camera (nba-3, plan §3.8 camera rows; Claude 2026-11-16). The camera is pure, so these
// drive it with the engine's own autoplay frames at the two V2 sizes (and the six others), the
// same way the renderer does, and measure what the browser probe (scripts/audit/nba-hud.mjs) measures
// on screen: the rim's row, the handler's row, the safe box, the zoom near the rim, the on-ball
// defender at releases; plus frame-rate independence, the shooter hold and the defensive yaw rule.
import { describe, expect, it } from 'vitest';
import { hashString, rng } from '../../engine/rng';
import { decide, pilot } from './autopilot';
import { CAM, camOf, camStart, camStep, type CamState, depthOf, type Frame, guardOf, hidden, project, type Pt2, type SafeBox, screenToCourtAt, subjectOf, yawFor } from './camera';
import { type PCam, pcam, project as oldProject } from '../pixel/persp';
import type { Possession } from './types';
import { aimPass, ballPos, newPossession, RIM, RIM_H, step } from './engine';
import { afterPossession, newHoopsGame, startPossession } from './game';
import { env, synthSquad } from './harness';

/** The safe boxes `hud/geometry.ts` reads from the tokens at each size (CSS px; nba-hud.mjs checks them live). */
export const BOXES: Record<string, { W: number; H: number; box: SafeBox }> = {
  '393': { W: 393, H: 852, box: { safeTop: 115, safeBottom: 568, land: false, hudBottom: 114 } },
  '320': { W: 320, H: 568, box: { safeTop: 76, safeBottom: 368, land: false, hudBottom: 65 } },
  '430': { W: 430, H: 932, box: { safeTop: 115, safeBottom: 932 - 284, land: false, hudBottom: 114 } },
  '375': { W: 375, H: 667, box: { safeTop: 76, safeBottom: 667 - Math.round(200 + (55 * 84) / 73), land: false, hudBottom: 69 } },
  '852land': { W: 852, H: 393, box: { safeTop: 100, safeBottom: 393 - 24, land: true, hudBottom: 94 } },
  '568land': { W: 568, H: 320, box: { safeTop: 100, safeBottom: 320 - 24, land: true, hudBottom: 94 } },
};

const DT = 1 / 60;
const rim = { ...RIM, h: RIM_H };

interface Sample {
  rimY: number;
  rimS: number;
  feetY: number | null;
  headY: number | null;
  dRim: number;
}

/** A camera under test: follows a possession frame by frame, then projects and orders points. */
interface Rig {
  frame(p: Possession, dt: number): void;
  at(cx: number, cz: number, h: number): { x: number; y: number; s: number };
  depth(cx: number, cz: number): number;
}

/** The new camera, fed exactly as render.ts feeds it. */
function newRig(W: number, H: number, box: SafeBox): Rig {
  let st: CamState = camStart();
  let c = camOf(st, W, H, box);
  return {
    frame(p, dt) {
      const sub = subjectOf(p);
      const ref = p.handler ?? (p.ball?.kind === 'shot' ? p.ball.who : null);
      const man = ref !== null ? p.bodies[ref] : null;
      const yaw = man ? yawFor(man, guardOf(p, man.idx), st.yaw) : st.yaw;
      st = camStep(st, { W, H, box, rim, subject: sub, yaw, zoom: 1 }, dt);
      c = camOf(st, W, H, box);
    },
    at: (cx, cz, h) => project(c, cx, cz, h),
    depth: (cx, cz) => depthOf(c, cx, cz),
  };
}

/** The camera before nba-3 (render.ts at 143eee7): a per-frame drift after the ball, no yaw. */
function oldRig(W: number, H: number): Rig {
  const focus = { x: 0, y: 14 };
  let pc: PCam = pcam(W, H, 0, 14, { row: 0.68, s: W / 30, horizon: 0.1, pitch: 0.45, fov: 0.6 });
  return {
    frame(p) {
      const bp = ballPos(p);
      focus.x += (Math.max(-10, Math.min(10, bp.cz * 0.6)) - focus.x) * 0.07;
      focus.y += (Math.max(13, Math.min(30, bp.cx)) - focus.y) * 0.05;
      pc = W > H ? pcam(W, H, focus.x, focus.y, { row: 0.74, s: H / 38, horizon: -0.25, pitch: 0.5, fov: 0.55 }) : pcam(W, H, focus.x, focus.y, { row: 0.68, s: W / 30, horizon: 0.1, pitch: 0.45, fov: 0.6 });
    },
    at: (cx, cz, h) => oldProject(pc, cz, cx, h),
    depth: (cx) => cx,
  };
}

/** Of two bodies, how much of the farther one the nearer one hides (0-1 of its silhouette): each
 * drawn where he is, in the air too (a shooter at the top of his jump, a defender up to contest). */
function hides(r: Rig, near: Pt2 & { h?: number }, far: Pt2 & { h?: number }, width: number): number {
  const box = (q: Pt2 & { h?: number }) => {
    const f = r.at(q.cx, q.cz, q.h ?? 0);
    const hd = r.at(q.cx, q.cz, (q.h ?? 0) + CAM.head);
    return { x0: f.x - (width / 2) * f.s, x1: f.x + (width / 2) * f.s, y0: hd.y, y1: f.y };
  };
  const N = box(near);
  const F = box(far);
  const ix = Math.max(0, Math.min(N.x1, F.x1) - Math.max(N.x0, F.x0));
  const iy = Math.max(0, Math.min(N.y1, F.y1) - Math.max(N.y0, F.y0));
  return (ix * iy) / ((F.x1 - F.x0) * (F.y1 - F.y0));
}

/** Autoplay games framed by a camera at one size: every frame's rows, and each release's overlap. */
function film(size: string, games: number, seed: string, which: 'new' | 'old' = 'new') {
  const { W, H, box } = BOXES[size];
  const samples: Sample[] = [];
  // at each release, with the nearest defender (nba-1's probe): `front` how much of the shooter he
  // hides when he's drawn in front; `either` either man hiding the other; `wide` the same as front
  // with nba-1's 2.4 ft box
  const front: number[] = [];
  const either: number[] = [];
  const wide: number[] = [];
  const jumpers: number[] = [];
  for (let gi = 0; gi < games; gi++) {
    const a = synthSquad(seed + 'a' + gi);
    const b = synthSquad(seed + 'b' + gi);
    const g = newHoopsGame(a.five, b.five, seed + gi, 16, a.bench, 0);
    const pl = pilot(0.7, seed + gi);
    const rig = which === 'new' ? newRig(W, H, box) : oldRig(W, H);
    while (!g.over) {
      const p = startPossession(g);
      pl.letGo = null;
      pl.driving = false;
      pl.goal = null;
      pl.nextThink = 0;
      pl.crosses = 0;
      let wasShot = false;
      for (let i = 0; i < 60 * 30 && !p.end; i++) {
        step(p, DT, decide(p, pl));
        p.events.length = 0;
        rig.frame(p, DT);
        const r = rig.at(RIM.cx, RIM.cz, RIM_H);
        const rf = rig.at(RIM.cx, RIM.cz, 0);
        const h = p.handler !== null ? p.bodies[p.handler] : null;
        const bp = ballPos(p);
        samples.push({
          rimY: r.y,
          rimS: rf.s,
          feetY: h ? rig.at(h.cx, h.cz, 0).y : null,
          headY: h ? rig.at(h.cx, h.cz, CAM.head).y : null,
          dRim: Math.hypot(bp.cx - RIM.cx, bp.cz - RIM.cz),
        });
        const isShot = p.ball?.kind === 'shot';
        if (isShot && !wasShot) {
          const sh = p.bodies[p.ball!.who];
          let gd = sh;
          let gr = Infinity;
          for (const d of p.bodies)
            if (d.side === 'D' && Math.hypot(d.cx - sh.cx, d.cz - sh.cz) < gr) {
              gr = Math.hypot(d.cx - sh.cx, d.cz - sh.cz);
              gd = d;
            }
          const inFront = rig.depth(gd.cx, gd.cz) < rig.depth(sh.cx, sh.cz);
          front.push(inFront ? hides(rig, gd, sh, CAM.shoulders) : 0);
          if (!['layup', 'dunk', 'contact', 'standdunk', 'oop'].includes(p.ball!.shot ?? '')) jumpers.push(front[front.length - 1]);
          wide.push(inFront ? hides(rig, gd, sh, 2.4) : 0);
          either.push(inFront ? hides(rig, gd, sh, CAM.shoulders) : hides(rig, sh, gd, CAM.shoulders));
        }
        wasShot = isShot;
      }
      if (!p.end) p.end = { kind: 'clock', points: 0, text: '', who: -1 };
      afterPossession(g, p);
    }
  }
  return { W, H, box, samples, front, either, wide, jumpers };
}

const median = (xs: number[]) => {
  const s = xs.slice().sort((a, b) => a - b);
  return s[(s.length - 1) >> 1];
};

/** The plan §3.8 numbers for one size (the same definitions as nba-hud.mjs). */
export function cameraRows(size: string, games = 6, seed = 'cam', which: 'new' | 'old' = 'new') {
  const f = film(size, games, seed, which);
  const ok = (xs: number[]) => xs.filter((x) => x <= 0.35).length / Math.max(1, xs.length);
  const withH = f.samples.filter((s) => s.feetY !== null);
  const inBox = (y: number) => y >= f.box.safeTop && y <= f.box.safeBottom;
  const near = f.samples.filter((s) => s.dRim <= 15).map((s) => s.rimS);
  const mean = near.reduce((a, x) => a + x, 0) / Math.max(1, near.length);
  return {
    frames: f.samples.length,
    rimRow: median(f.samples.map((s) => s.rimY)) / f.H,
    handlerRow: median(withH.map((s) => s.feetY!)) / f.H,
    safe: withH.filter((s) => inBox(s.feetY!) && inBox(s.headY!) && inBox(s.rimY)).length / withH.length,
    outFeet: withH.filter((s) => !inBox(s.feetY!)).length / withH.length,
    outHead: withH.filter((s) => !inBox(s.headY!)).length / withH.length,
    outRim: withH.filter((s) => !inBox(s.rimY)).length / withH.length,
    zoomVar: near.length ? (Math.max(...near) - Math.min(...near)) / mean : 0,
    releases: f.front.length,
    overlapOk: ok(f.front),
    separateOk: ok(f.either),
    overlapOkWide: ok(f.wide),
    jumpers: f.jumpers.length,
    overlapOkJumpers: ok(f.jumpers),
  };
}

// Codex (OpenAI) · The projected floor under a player is the stick's
// reference plane. Keep the old yaw-only helper for an unknown subject.
describe('pointer aim on the court', () => {
  it('keeps a defensive shuffle moving with the thumb through an opening camera turn', () => {
    for (const size of Object.values(BOXES)) for (const hz of [20, 30, 60, 120])
      for (const sign of [-1, 1]) {
        const { W, H, box } = size;
        const defender = { cx: 17, cz: 0 }, at = { cx: 12, cz: -1 };
        const frame: Frame = { ...size, rim, mode: 'live', yaw: sign * 1.5 * CAM.yaw, zoom: 0.92,
          subject: { at, ball: at, flying: false, shot: false, steering: true, defender, outlets: [defender] } };
        let state = camStep(camStart(), frame, 1 / hz);
        let c = camOf(state, W, H, box);
        const start = project(c, defender.cx, defender.cz);
        frame.yaw = -frame.yaw;
        // A direct right stick through a fast crossing drive. Include
        // camera motion in the measurement, as it appears on the phone.
        for (let i = 0; i < 0.4 * hz; i++) {
          const v = screenToCourtAt(c, defender, 1, 0);
          defender.cx += v.cx * 10 / hz;
          defender.cz += v.cz * 10 / hz;
          at.cx += 13 / hz;
          at.cz -= 6 / hz;
          state = camStep(state, frame, 1 / hz);
          c = camOf(state, W, H, box);
        }
        const feet = project(c, defender.cx, defender.cz);
        const error = Math.abs(Math.atan2(feet.y - start.y, feet.x - start.x)) * 180 / Math.PI;
        expect(feet.x - start.x).toBeGreaterThan(12);
        expect(error).toBeLessThan(box.land && H < 340 ? 15 : 4);
        expect(project(c, rim.cx, rim.cz, rim.h).y).toBeGreaterThan(box.safeTop);
        expect(project(c, at.cx, at.cz).y).toBeLessThan(box.safeBottom);
      }
  });

  it('tracks the floor and preserves analog magnitude in each camera mode', () => {
    let error = 0;
    let drift = 0;
    let targets = 0;
    let correct = 0;
    const p = newPossession(synthSquad('aim-a').five, synthSquad('aim-b').five, [], rng(12));
    for (const [i, [dx, cz]] of [[3, -21], [3, 21], [22, -12], [21, 13]].entries())
      Object.assign(p.bodies[i + 1], { cx: RIM.cx - dx, cz });
    const at = p.bodies[0];
    for (const size of Object.values(BOXES)) for (const mode of ['wide', 'live', 'close'] as const)
      for (const yaw of [-CAM.yaw, CAM.yaw]) for (const cx of [8, 16, 25, 31, 35, 39, 42]) for (const cz of [-20, -8, 0, 8, 20]) {
        Object.assign(at, { cx, cz });
        const state = camStep(camStart(), { ...size, rim, subject: { at, ball: at, flying: false, shot: false }, yaw, zoom: 1, mode }, DT);
        const c = camOf(state, size.W, size.H, size.box);
        const from = project(c, cx, cz);
        for (let i = 0; i < 16; i++) {
          const a = i * Math.PI / 8;
          const x = Math.sin(a) * 0.73, y = -Math.cos(a) * 0.73;
          const v = screenToCourtAt(c, at, x, y);
          const to = project(c, cx + v.cx, cz + v.cz);
          const dx = to.x - from.x, dy = to.y - from.y;
          error = Math.max(error, Math.abs(Math.atan2(x * dy - y * dx, x * dx + y * dy)));
          drift = Math.max(drift, Math.abs(Math.hypot(v.cx, v.cz) - 0.73));
        }
        for (const m of p.bodies.slice(1, 5)) {
          const to = project(c, m.cx, m.cz);
          const x = to.x - from.x, y = to.y - from.y;
          const mag = Math.hypot(x, y);
          if (mag < 25) continue;
          targets++;
          if (aimPass(p, screenToCourtAt(c, at, x / mag, y / mag)) === m.idx) correct++;
        }
      }
    expect(error).toBeLessThan(1e-7);
    expect(drift).toBeLessThan(1e-7);
    expect(targets).toBeGreaterThan(4500);
    expect(correct).toBe(targets);
  });

  it('keeps held input steady when a defender changes sides during a drive', () => {
    let worstTurn = 0;
    for (const size of Object.values(BOXES)) for (const mode of ['wide', 'live', 'close'] as const)
      for (let n = 0; n < 16; n++) {
        const a = (n - 7.5) / 8 * 0.98;
        const x = Math.sin(a) * 0.79, y = -Math.cos(a) * 0.79;
        const at = { cx: 13, cz: -x * 19 };
        let state = camStart();
        let prev: Pt2 | null = null;
        for (let i = 0; i < 112; i++) {
          const guard = { cx: at.cx + 4, cz: at.cz + 4 * Math.sin(i * 0.085) };
          const lead: Pt2 | undefined = prev ? { cx: prev.cx * 1.7, cz: prev.cz * 1.7 } : undefined;
          const subject = { at, ball: at, flying: false, shot: false, lead };
          const yaw = yawFor(at, guard, state.yaw);
          state = camStep(state, { ...size, rim, subject, yaw, zoom: 1, mode }, DT);
          const c = camOf(state, size.W, size.H, size.box);
          const v = screenToCourtAt(c, at, x, y);
          if (prev) worstTurn = Math.max(worstTurn, Math.abs(Math.atan2(v.cx * prev.cz - v.cz * prev.cx, v.cx * prev.cx + v.cz * prev.cz)));
          prev = v;
          at.cx += v.cx * 18 * DT;
          at.cz += v.cz * 18 * DT;
        }
      }
    expect(worstTurn * 180 / Math.PI).toBeLessThan(2);
  });
});

describe('the broadcast camera (V2 B.1.3)', () => {
  it('frames the rim at 20-24% and the handler at 50-55% (median), both in the safe box, zoom fixed near the rim, at 393 and 320', () => {
    for (const size of ['393', '320']) {
      const r = cameraRows(size);
      expect(r.frames, size).toBeGreaterThan(3000);
      expect(r.rimRow, size).toBeGreaterThanOrEqual(0.2);
      expect(r.rimRow, size).toBeLessThanOrEqual(0.24);
      expect(r.handlerRow, size).toBeGreaterThanOrEqual(0.5);
      expect(r.handlerRow, size).toBeLessThanOrEqual(0.55);
      expect(r.safe, size).toBeGreaterThanOrEqual(0.98);
      expect(r.zoomVar, size).toBeLessThanOrEqual(0.02);
      // the on-ball defender drawn in front of a jump shooter hides ≤ 35% of him at ≥ 90% of releases;
      // a chase-down from right behind a finish can't be split by any 12° view (recorded, not hidden)
      expect(r.jumpers, size).toBeGreaterThan(40);
      expect(r.overlapOkJumpers, size).toBeGreaterThanOrEqual(0.9);
      expect(r.overlapOk, size).toBeGreaterThanOrEqual(0.85);
    }
  });

  it('keeps the handler and the rim in the safe box at the other sizes, sideways included', () => {
    for (const size of ['430', '375', '852land', '568land']) {
      const r = cameraRows(size, 3, 'cam-' + size);
      // the SE turned sideways leaves a 196 px box under the bug and the toast: a man walking up from
      // half court dips under it for a moment (recorded in nba.md); everywhere else ≥ 98%
      expect(r.safe, size).toBeGreaterThanOrEqual(size === '568land' ? 0.85 : 0.98);
      expect(r.zoomVar, size).toBeLessThanOrEqual(0.035);
      expect(r.overlapOkJumpers, size).toBeGreaterThanOrEqual(0.9);
    }
  });

  it.skipIf(!env.NBA_CAM)('reports the camera rows before (143eee7) and after, every size (NBA_CAM=1)', () => {
    const j = (o: object) => JSON.stringify(o, (_k, v) => (typeof v === 'number' ? +v.toFixed(3) : v));
    for (const size of Object.keys(BOXES)) {
      const games = size === '393' || size === '320' ? 6 : 3;
      const seed = games === 6 ? 'cam' : 'cam-' + size;
      console.log(size, 'before', j(cameraRows(size, games, seed, 'old')));
      console.log(size, 'after ', j(cameraRows(size, games, seed)));
    }
  });

  it('settles to the same place at 30 and 60 fps (time-based damping, within 0.5 px)', () => {
    const { W, H, box } = BOXES['393'];
    const at = (t: number) => ({ cx: 14 + 18 * Math.min(1, t / 1.5), cz: -8 + 14 * Math.min(1, t / 1.2) });
    const run = (fps: number) => {
      let st = camStart();
      const dt = 1 / fps;
      for (let t = 0; t <= 3; t += dt) {
        const p = at(t);
        st = camStep(st, { W, H, box, rim, subject: { at: p, ball: p, flying: false, shot: false }, yaw: CAM.yaw, zoom: 1 }, dt);
      }
      return project(camOf(st, W, H, box), RIM.cx, RIM.cz, RIM_H);
    };
    const a = run(60);
    const b = run(30);
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(0.5);
  });

  it('holds the shooter while his shot is up: the focus moves at most 2 ft, the tilt 2% toward the rim', () => {
    const { W, H, box } = BOXES['393'];
    const shooter = { cx: 18, cz: 9 };
    let st = camStart();
    const still = { W, H, box, rim, yaw: CAM.yaw, zoom: 1 };
    for (let i = 0; i < 120; i++) st = camStep(st, { ...still, subject: { at: shooter, ball: shooter, flying: false, shot: false } }, DT);
    const before = { ...st };
    // the ball flies to the rim over a second
    for (let i = 0; i < 60; i++) {
      const k = i / 60;
      const ball = { cx: shooter.cx + (RIM.cx - shooter.cx) * k, cz: shooter.cz * (1 - k) };
      st = camStep(st, { ...still, subject: { at: shooter, ball, flying: true, shot: true } }, DT);
    }
    expect(Math.hypot(st.a - before.a, st.b - before.b)).toBeLessThanOrEqual(2);
    expect(st.tilt).toBeGreaterThan(0.015);
    expect(st.tilt).toBeLessThanOrEqual(CAM.shotTilt);
  });

  it('the defensive yaw rule keeps the AI handler and your defender apart: overlap ≤ 35% at ≥ 90% of 1,000 releases, both orientations', () => {
    const { W, H, box } = BOXES['393'];
    const r = rng(hashString('def-yaw'));
    for (const orient of ['up', 'v2b'] as const) {
      let ok = 0;
      let okFixed = 0;
      for (let i = 0; i < 1000; i++) {
        // the AI shooter 6-26 ft out, anywhere round the arc; your man between him and the rim
        const d = 6 + 20 * r();
        const ang = (r() - 0.5) * 2.8;
        const sh = { cx: RIM.cx - d * Math.cos(ang), cz: d * Math.sin(ang) };
        const gap = 2.5 + 2.5 * r();
        const toRim = { cx: (RIM.cx - sh.cx) / d, cz: (RIM.cz - sh.cz) / d };
        const lat = (r() - 0.5) * 3;
        const me = { cx: sh.cx + toRim.cx * gap - toRim.cz * lat, cz: sh.cz + toRim.cz * gap + toRim.cx * lat };
        const fr = (yaw: number): Frame => ({ W, H, box, rim, subject: { at: sh, ball: sh, flying: false, shot: false }, yaw, zoom: 1 });
        const yaw = yawFor(sh, me, CAM.yaw, orient, true);
        const st = camStep(camStart(), fr(yaw), DT);
        if (hidden(camOf(st, W, H, box), sh, me) <= 0.35) ok++;
        const base = orient === 'v2b' ? Math.PI + CAM.yaw : CAM.yaw;
        const fixed = camStep(camStart(), fr(base), DT);
        if (hidden(camOf(fixed, W, H, box), sh, me) <= 0.35) okFixed++;
      }
      expect(ok / 1000, orient).toBeGreaterThanOrEqual(0.9);
      // the rule is what does it (with one fixed sign the man on the wrong side stacks up)
      expect(ok, orient).toBeGreaterThanOrEqual(okFixed);
    }
  });

  it('turns the stick with the camera: up the screen is the camera forward', async () => {
    const { screenToCourt, facingIndex, makeCam } = await import('./camera');
    const c = makeCam(393, 852, BOXES["393"].box, CAM.yaw, 1, 0, 0);
    const up = screenToCourt(c, 0, -1);
    expect(up.cx).toBeCloseTo(Math.cos(CAM.yaw), 6);
    expect(up.cz).toBeCloseTo(Math.sin(CAM.yaw), 6);
    // a man running straight up the screen faces away from the camera (index 0 of the sheet's 16 is
    // toward the camera… the drawing's convention: atan2(-forward, right) = -90° → 12 of 16)
    expect(facingIndex(c, CAM.yaw, 16)).toBe(12);
    expect(facingIndex(makeCam(393, 852, BOXES["393"].box, 0, 1, 0, 0), 0, 16)).toBe(12);
  });
});

// Codex (OpenAI). A tall screen hid the edge case at midcourt. Close needs
// both depth and width to keep shoes and glass visible on a short phone.
describe('Astra · court framing at both extremes', () => {
  for (const mode of ['live', 'wide', 'close'] as const) {
    it('keeps the full handler and basket clear on long carries in ' + mode, () => {
      for (const [size, { W, H, box }] of Object.entries(BOXES)) {
        let margin = Infinity;
        for (const yaw of [-CAM.yaw, CAM.yaw]) {
          for (const cz of [-24, -12, 0, 12, 24]) {
            for (const zoom of [1, 1.06]) {
              let st = camStart();
              for (let i = 0; i <= 184; i++) {
                const at = { cx: 46 - Math.abs(i * 0.5 - 46), cz };
                const subject = { at, ball: at, flying: false, shot: false };
                st = camStep(st, { W, H, box, rim, subject, yaw, zoom, mode }, DT);
                const camera = camOf(st, W, H, box);
                const head = project(camera, at.cx, cz, CAM.head);
                const feet = project(camera, at.cx, cz, 0);
                const hoop = project(camera, rim.cx, rim.cz, rim.h);
                margin = Math.min(margin, feet.x - 12, W - feet.x - 12, head.x - 12,
                  W - head.x - 12, head.y - box.safeTop, box.safeBottom - feet.y,
                  hoop.x - 16, W - hoop.x - 16, hoop.y - box.safeTop, box.safeBottom - hoop.y);
              }
            }
          }
        }
        expect(margin, size).toBeGreaterThanOrEqual(-0.001);
      }
    });
  }
});

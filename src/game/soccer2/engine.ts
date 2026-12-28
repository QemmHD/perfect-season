// Soccer v2: one attack, simulated. Implemented by Claude (Anthropic), 2026-11-01.
//
// The ball is a 2.5D body: on the grass it rolls against grass resistance and air drag; in the air
// it falls under gravity, slows with drag (∝ v²), bends with spin (a sideways Magnus push ∝ speed)
// and bounces. Passes and shots are solved for the speed that gets them there under that physics,
// then thrown off by the passer's or shooter's error. Defenders hold a zonal back line (the
// offside line) that steps up and drops with the ball, the nearest presses and tackles (DEF
// against DRI within 1.2 m), the next covers. The keeper stands on the angle's bisector, reacts
// to a strike after his REF delay, dives as far as his DIV carries him and catches (HAN) or parries.
// Everything random comes from the attack's seeded generator, so an attack replays exactly from
// its seed and its inputs.
import { hashString, rng } from '../../engine/rng';
import { aimedNearKeeper, finalShot } from './finishing';
import { breakAway, buildUp, defensiveLine, recover, wingAttack } from './shape';
import {
  accelOf,
  agility,
  blockChance,
  dribblePace,
  gkArm,
  gkCatch,
  gkDive,
  gkMisread,
  gkPenaltyRead,
  gkPositionError,
  gkReaction,
  gkSmother,
  greenHalf,
  headerSpeed,
  interceptChance,
  interceptReach,
  JOG,
  jumpReach,
  passError,
  receivingSpeed,
  rt,
  shotCone,
  shotSpeed,
  tackleWin,
  topSpeed,
} from './ratings';
import type { Act, Attack, AttackEnd, Ball, Body, PassKind, Pt, Scenario, ShotInfo, SoccerPlayer, Squad } from './types';

/* ---------- the pitch (metres) ---------- */
export const PW = 68;
export const PL = 105;
export const GX = 34;
export const GHALF = 3.66;
export const GH = 2.44;
export const BOX = 16.5;
export const BOXHALF = 20.16;
export const SIX = 5.5;
export const SIXHALF = 9.16;
export const SPOT_Y = PL - 11;
export const BALL_R = 0.11;
/** the attack's clock (seconds of open play), and stoppage time's */
export const CLOCK = 30;
export const STOPPAGE_CLOCK = 15;
/** the power meter: fills in METER s, the green sits at TOP (0.72 s until 2026-11-02: a quicker
 * wind-up gets the shot off before the man closing you down arrives) */
export const METER = 0.86;
export const TOP = 0.62;

const G = 9.81;
/** air drag, per metre: a = DRAG v² (a match ball, about 0.013) */
export const DRAG = 0.013;
/** rolling resistance on cut grass, m/s², and the share of air drag a rolling ball still feels */
export const ROLL = 1.4;
const ROLL_DRAG = 0.8 * DRAG;

const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const lerp = (a: number, b: number, t: number) => a + (b - a) * clamp(t, 0, 1);
export const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const gauss = (r: () => number) => (r() + r() + r() + r() - 2) * 1.732;
const norm = (x: number, y: number) => {
  const l = Math.hypot(x, y);
  return l > 1e-9 ? { x: x / l, y: y / l } : { x: 0, y: 0 };
};
const goalC: Pt = { x: GX, y: PL };
export const inBox = (q: Pt) => q.y > PL - BOX && Math.abs(q.x - GX) < BOXHALF;

/* ---------- the ball ---------- */

/** One physics step of a free ball. */
export function stepBall(b: Ball, dt: number) {
  const sp = Math.hypot(b.vx, b.vy);
  if (b.h > 0.001 || b.vh > 0.01) {
    const s3 = Math.hypot(sp, b.vh);
    const k = DRAG * s3 * dt;
    b.vx -= k * b.vx;
    b.vy -= k * b.vy;
    b.vh -= k * b.vh + (G + b.dip) * dt;
    if (sp > 0.5 && b.curl) {
      // the Magnus push: sideways, to the left of travel for a positive curl
      const a = b.curl * sp * dt;
      b.vx += (-b.vy / sp) * a;
      b.vy += (b.vx / sp) * a;
    }
    b.curl *= Math.exp(-0.45 * dt);
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.h += b.vh * dt;
    if (b.h <= 0) {
      b.h = 0;
      if (b.vh < -1.6) {
        b.vh = -b.vh * 0.55;
        b.vx *= 0.8;
        b.vy *= 0.8;
        b.curl *= 0.3;
        b.dip = 0;
      } else b.vh = 0;
    }
    return;
  }
  b.h = 0;
  b.vh = 0;
  b.dip = 0;
  if (sp > 0) {
    const dec = (ROLL + ROLL_DRAG * sp * sp) * dt;
    const k = Math.max(0, sp - dec) / sp;
    b.vx *= k;
    b.vy *= k;
    if (sp > 0.5 && b.curl) {
      const a = b.curl * 0.25 * sp * dt;
      b.vx += (-b.vy / sp) * a;
      b.vy += (b.vx / sp) * a;
    }
  }
  b.curl *= Math.exp(-3 * dt);
  b.x += b.vx * dt;
  b.y += b.vy * dt;
}

export interface PathPt {
  t: number;
  x: number;
  y: number;
  h: number;
  v: number;
}

/** Where a free ball goes: a point every 1/30 s for up to `maxT` s (stops when it's at rest). */
export function tracePath(b: Ball, maxT = 3.2): PathPt[] {
  const q: Ball = { ...b, flight: null };
  const out: PathPt[] = [{ t: 0, x: q.x, y: q.y, h: q.h, v: Math.hypot(q.vx, q.vy) }];
  const dt = 1 / 120;
  for (let i = 1; i <= maxT * 120; i++) {
    stepBall(q, dt);
    if (i % 4 === 0) {
      const v = Math.hypot(q.vx, q.vy);
      out.push({ t: i * dt, x: q.x, y: q.y, h: q.h, v });
      if (v < 0.2 && q.h < 0.01) break;
    }
  }
  return out;
}

/** The speed a pass along the grass leaves the foot at to cover `d` m and arrive at `vEnd`. */
export function groundSpeedFor(d: number, vEnd: number): number {
  const c = ROLL_DRAG;
  const v0sq = ((ROLL + c * vEnd * vEnd) * Math.exp(2 * c * d) - ROLL) / c;
  return Math.sqrt(Math.max(vEnd * vEnd, v0sq));
}

/** A ball struck from `from` (height h0) to land at `to` after about `T` s, drag included. */
export function loftVelocity(from: Pt & { h?: number }, to: Pt, T: number): { vx: number; vy: number; vh: number } {
  const h0 = from.h ?? 0;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const d = Math.hypot(dx, dy) || 1e-6;
  let horiz = d / T;
  let vh = (G * T) / 2 - h0 / T;
  for (let it = 0; it < 4; it++) {
    const q: Ball = { x: from.x, y: from.y, h: h0, vx: (dx / d) * horiz, vy: (dy / d) * horiz, vh, curl: 0, dip: 0, owner: null, last: null, flight: null };
    let tt = 0;
    while (tt < 6) {
      stepBall(q, 1 / 120);
      tt += 1 / 120;
      if (q.h <= 0 && q.vh <= 0.01 && tt > 0.05) break;
      if (q.h <= 0.0001 && tt > 0.05) break;
    }
    const got = Math.hypot(q.x - from.x, q.y - from.y);
    horiz *= clamp(d / Math.max(0.5, got), 0.7, 1.4);
    vh *= clamp(Math.sqrt(T / Math.max(0.2, tt)), 0.85, 1.2);
  }
  return { vx: (dx / d) * horiz, vy: (dy / d) * horiz, vh };
}

/** A shot from `from` at speed `v` that crosses the goal line at (tx, th). */
export function shotVelocity(from: Pt & { h?: number }, tx: number, th: number, v: number, dip = 0): { vx: number; vy: number; vh: number } {
  const h0 = from.h ?? 0.11;
  const dir = norm(tx - from.x, PL - from.y);
  const d = Math.max(1, Math.hypot(tx - from.x, PL - from.y));
  let t = d / v;
  let vh = (th - h0) / t + ((G + dip) * t) / 2;
  for (let it = 0; it < 4; it++) {
    const q: Ball = { x: from.x, y: from.y, h: h0, vx: dir.x * v, vy: dir.y * v, vh, curl: 0, dip, owner: null, last: null, flight: null };
    let tt = 0;
    let lastH = h0;
    while (q.y < PL && tt < 5) {
      lastH = q.h;
      stepBall(q, 1 / 120);
      tt += 1 / 120;
      if (q.vy <= 0.1) break;
    }
    const hm = q.y >= PL ? q.h : lastH;
    t = tt;
    vh += (th - hm) / Math.max(0.15, t);
  }
  return { vx: dir.x * v, vy: dir.y * v, vh };
}

/* ---------- bodies and set-up ---------- */

function body(id: number, side: 'A' | 'D', p: SoccerPlayer, slot: string, x: number, y: number): Body {
  return { id, side, role: side === 'A' ? 'att' : p.keeper && slot === 'GK' ? 'gk' : 'def', p, slot, x, y, vx: 0, vy: 0, h: 0, vh: 0, act: 'idle', actAt: 0, home: { x, y }, mark: null, stunUntil: 0, tackleReady: 0, commit: Infinity, run: null, runUntil: 0, carried: 0, fx: 0, fy: side === 'A' ? 1 : -1, tried: -1 };
}

export function act(b: Body, a: Act, t: number) {
  if (b.act === a) return;
  b.act = a;
  b.actAt = t;
}

const keeperOf = (a: Attack) => a.bodies.find((b) => b.role === 'gk')!;
export const ctrlOf = (a: Attack) => a.bodies[a.ctrl];
export const ownerOf = (a: Attack): Body | null => (a.ball.owner === null ? null : a.bodies[a.ball.owner]);

/** The offside line: the second-last defender (the keeper usually the last), never short of halfway. */
export function offsideLine(a: Attack): number {
  let deepest = -Infinity;
  let second = PL / 2;
  for (const b of a.bodies) {
    if (b.side !== 'D') continue;
    if (b.y > deepest) {
      second = Math.max(second, deepest);
      deepest = b.y;
    } else if (b.y > second) second = b.y;
  }
  return second;
}

export interface AttackOpts {
  clock?: number;
  stoppage?: boolean;
  defIQ?: number;
  /** -1 mirrors the set-up to the right side; 1 or unset: seeded */
  side?: number;
  /** a penalty's taker (a shootout's order), else the best finisher */
  taker?: SoccerPlayer;
}

/**
 * A corner's layout from the left flag (x 0; mirror x for the right one): the taker, the ball, five
 * attackers' spots in the box (the strongest in the air first), seven defenders' zones (near post,
 * the six-yard line, then the penalty spot's ring) and the keeper. One source for a dealt corner
 * (setupAttack) and one earned in play (setPieceAfterOut, R-2).
 */
export const CORNER = {
  taker: { x: 0.9, y: PL - 0.9 },
  spot: { x: 0.5, y: PL - 0.5 },
  box: [
    { x: 33, y: PL - 9 },
    { x: 37, y: PL - 11.5 },
    { x: 29, y: PL - 12.5 },
    { x: 40, y: PL - 7.5 },
    { x: 25, y: PL - 18 },
  ] as readonly Pt[],
  zone: [
    { x: 30.6, y: PL - 0.8 },
    { x: 32, y: PL - 4 },
    { x: 36, y: PL - 4.4 },
    { x: 40, y: PL - 4 },
    { x: 33.5, y: PL - 9.8 },
    { x: 38, y: PL - 11 },
    { x: 29.5, y: PL - 13.5 },
  ] as readonly Pt[],
  gk: { x: 34.6, y: PL - 0.7 },
} as const;

/** CORNER for the flag on `side` (1: the left, x 0; -1: the right, x 68), in pitch metres. */
export function cornerLayout(side: number) {
  const m = (p: Pt): Pt => ({ x: side === 1 ? p.x : PW - p.x, y: p.y });
  return { taker: m(CORNER.taker), spot: m(CORNER.spot), box: CORNER.box.map(m), zone: CORNER.zone.map(m), gk: m(CORNER.gk) };
}

/**
 * Line up an attack: `att` attacks up the pitch at `def`'s goal. Each scenario uses the players
 * that would be there (a counter: the front three against two centre-backs and recovering
 * midfielders; a corner: the big men in the box), mirrored left or right by the seed.
 */
export function setupAttack(scenario: Scenario, att: Squad, def: Squad, seed: string, opts: AttackOpts = {}): Attack {
  const rand = rng(hashString('soccer:' + seed));
  const side = opts.side ?? (rand() < 0.5 ? 1 : -1);
  const mx = (x: number) => (side === 1 ? x : PW - x);
  const bodies: Body[] = [];
  const A = (p: SoccerPlayer, slot: string, x: number, y: number) => {
    const b = body(bodies.length, 'A', p, slot, mx(x), y);
    bodies.push(b);
    return b;
  };
  const D = (p: SoccerPlayer, slot: string, x: number, y: number) => {
    const b = body(bodies.length, 'D', p, slot, mx(x), y);
    bodies.push(b);
    return b;
  };
  const [lb, lcb, rcb] = att.def;
  const [lcm, hold, rcm] = att.mid;
  const [lw, st, rw] = att.fwd;
  // their back four as we see them: their right-back on our left
  const [dLB, dLCB, dRCB, dRB] = def.def;
  const [dLCM, dDM, dRCM] = def.mid;
  let carrier: Body;
  let setPiece: Attack['setPiece'] = null;
  const ball: Ball = { x: 0, y: 0, h: 0, vx: 0, vy: 0, vh: 0, curl: 0, dip: 0, owner: null, last: null, flight: null };
  const gk = D(def.gk, 'GK', 34, PL - 1.5);
  gk.role = 'gk';
  // The same scenario can recur in stoppage time. Vary the shape, never
  // the card grades. A separate stream keeps the contest rolls independent.
  const shape = rng(hashString('shape:' + seed));
  switch (scenario) {
    case 'counter': {
      const channel = shape() < 0.32;
      const start = 48 + shape() * 8;
      const lane = channel ? 19 + shape() * 4 : 26 + shape() * 4;
      if (att.shape) carrier = breakAway(att.shape, side, A, lane, start, shape);
      else {
        // The quickest of the front three breaks with it.
        const runner = [lw, st, rw].sort((p, q) => rt(q.a.PAC) - rt(p.a.PAC))[0];
        const others = [lw, st, rw].filter((p) => p !== runner);
        const slot = (p: SoccerPlayer) => p === lw ? 'LW' : p === st ? 'ST' : 'RW';
        carrier = A(runner, slot(runner), lane, start);
        A(others[0], slot(others[0]), channel ? 33 : 12 + shape() * 4, start + 2 + shape() * 4);
        A(others[1], slot(others[1]), 46 + shape() * 4, start + 1 + shape() * 5);
        A(rcm, 'RCM', 40, start - 11);
      }
      if (def.shape) recover(def.shape, side, D, start, lane, channel, shape);
      else {
        // Catch a pair split by a wide run, or a narrow pair shielding the middle.
        D(dRCB, 'RCB', channel ? 27 + shape() * 3 : 25 + shape() * 5, start + 14 + shape() * 6);
        D(dLCB, 'LCB', 38 + shape() * 5, start + 14 + shape() * 6);
        D(dDM, 'DM', lane + 1 + shape() * 5, start - 4 - shape() * 5);
        D(dLCM, 'LCM', 44, start - 6 - shape() * 4);
      }
      for (const b of bodies) if (b.side === 'A') b.vy = 6.2;
      for (const b of bodies) if (b.role === 'def') b.vy = b.y < start ? 5.5 : -1.5;
      break;
    }
    case 'wide': {
      const overlap = shape() < 0.46;
      if (att.shape) carrier = wingAttack(att.shape, side, A, overlap, shape);
      else {
        const wide = side === 1 ? lw : rw;
        const far = side === 1 ? rw : lw;
        carrier = A(wide, 'LW', overlap ? 13 : 9, 71);
        const fullback = A(side === 1 ? lb : att.def[3], 'LB', 5, overlap ? 69 : 62);
        if (overlap) fullback.vy = 5.4;
        A(lcm, 'LCM', 22, 67 + shape() * 5);
        A(st, 'ST', 28 + shape() * 8, 80 + shape() * 4);
        A(far, 'RW', 50 + shape() * 5, 78 + shape() * 5);
        A(hold, 'CM', 34, 60);
      }
      if (def.shape) defensiveLine(def.shape, side, D, 'wide', overlap, shape);
      else {
        D(side === 1 ? dRB : dLB, 'RB', overlap ? 14 : 11, 77 + shape() * 3);
        D(dRCB, 'RCB', 24 + shape() * 5, 85 + shape() * 3);
        D(dLCB, 'LCB', 37 + shape() * 6, 85 + shape() * 3);
        D(side === 1 ? dLB : dRB, 'LB', 53, 85);
        D(dRCM, 'RCM', 18 + shape() * 3, 69 + shape() * 6);
        D(dDM, 'DM', 32, 76);
      }
      break;
    }
    case 'corner': {
      // the shared layout (an earned corner lines up the same way: setPieceAfterOut); A and D mirror it
      const L = CORNER;
      const taker = [lcm, rcm, hold, lw, rw].sort((p, q) => rt(q.a.PAS) - rt(p.a.PAS))[0];
      carrier = A(taker, 'TKR', L.taker.x, L.taker.y);
      const pool = [st, lcb, rcb, lw, rw, lcm, rcm, hold].filter((p) => p !== taker);
      L.box.forEach((s, i) => A(pool[i], 'BX' + i, s.x, s.y));
      [dLB, dLCB, dRCB, dRB, dDM, dLCM, dRCM].forEach((p, i) => D(p, 'Z' + i, L.zone[i].x, L.zone[i].y));
      setPiece = { kind: 'corner', spot: { x: mx(L.spot.x), y: L.spot.y }, side };
      gk.x = mx(L.gk.x);
      gk.y = L.gk.y;
      break;
    }
    case 'freekick': {
      const fy = 78 + rand() * 8;
      const fxRaw = 22 + rand() * 24;
      const taker = [st, lw, rw, lcm, rcm, hold].sort((p, q) => rt(q.a.SHO) - rt(p.a.SHO))[0];
      carrier = A(taker, 'TKR', fxRaw - 0.4, fy - 1.3);
      const pool = [st, lw, rw, lcm, rcm, lcb].filter((p) => p !== taker);
      const spots: Pt[] = [
        { x: 36, y: PL - 11 },
        { x: 45, y: PL - 10 },
        { x: 28, y: PL - 12 },
        { x: fxRaw + 6, y: fy + 1 },
      ];
      spots.forEach((s, i) => A(pool[i], 'BX' + i, s.x, s.y));
      // the wall: four men 9.15 m off, across the line to the middle of the goal
      const to = norm(GX - fxRaw, PL - fy);
      const wallC = { x: fxRaw + to.x * 9.15, y: fy + to.y * 9.15 };
      const across = { x: -to.y, y: to.x };
      const nearSide = fxRaw < GX ? -1 : 1;
      [dLCB, dRCB, dDM, dRCM].forEach((p, i) => {
        const o = (i - 1.5) * 0.62 + nearSide * 0.45;
        const w = D(p, 'WALL', wallC.x + across.x * o, wallC.y + across.y * o);
        w.act = 'wall';
      });
      D(dLB, 'LB', 44, PL - 9);
      D(dRB, 'RB', 30, PL - 10);
      D(dLCM, 'LCM', 37, PL - 14);
      setPiece = { kind: 'freekick', spot: { x: mx(fxRaw), y: fy }, side };
      break;
    }
    case 'penalty': {
      const taker = opts.taker ?? [st, lw, rw, lcm, rcm, hold].sort((p, q) => rt(q.a.SHO) - rt(p.a.SHO))[0];
      carrier = A(taker, 'TKR', 34, SPOT_Y - 1.6);
      [lw, rw, lcm].filter((p) => p !== taker).forEach((p, i) => A(p, 'RIM' + i, 26 + i * 8, PL - 19));
      [dLCB, dRCB, dDM].forEach((p, i) => D(p, 'RIM', 28 + i * 7, PL - 19.5));
      setPiece = { kind: 'penalty', spot: { x: GX, y: SPOT_Y }, side: 1 };
      gk.x = GX;
      gk.y = PL - 0.2;
      break;
    }
    default: {
      if (att.shape) carrier = buildUp(att.shape, side, A);
      else {
        // build-up: from the left centre-mid, just inside their half
        carrier = A(lcm, 'LCM', 27, 51);
        A(hold, 'CM', 36, 44);
        A(rcm, 'RCM', 45, 55);
        A(lw, 'LW', 8, 65);
        A(st, 'ST', 33, 69);
        A(rw, 'RW', 60, 65);
      }
      if (def.shape) defensiveLine(def.shape, side, D, 'build', false, shape);
      else {
        D(dRB, 'RB', 11, 73);
        D(dRCB, 'RCB', 27, 75);
        D(dLCB, 'LCB', 41, 75);
        D(dLB, 'LB', 57, 73);
        D(dRCM, 'RCM', 22 + shape() * 6, 60 + shape() * 4);
        D(dDM, 'DM', 32 + shape() * 6, 62 + shape() * 4);
      }
      break;
    }
  }
  for (const b of bodies) b.home = { x: b.x, y: b.y };
  if (setPiece) {
    ball.x = setPiece.spot.x;
    ball.y = setPiece.spot.y;
  } else {
    ball.owner = carrier.id;
    ball.last = carrier.id;
    ball.x = carrier.x;
    ball.y = carrier.y + 0.5;
  }
  const a: Attack = {
    t: 0,
    used: 0,
    scenario,
    clock: opts.clock ?? CLOCK,
    stoppage: !!opts.stoppage,
    bodies,
    ball,
    ctrl: carrier.id,
    phase: 'pre',
    setPiece,
    end: null,
    rand,
    stamina: 1,
    sprinting: false,
    meter: null,
    lastShot: null,
    curl: 0,
    defIQ: clamp(opts.defIQ ?? 0, -0.5, 1),
    events: [],
    fouls: 0,
    strike: null,
    kick: null,
    path: null,
    pathAt: 0,
    chaser: null,
    offIds: [],
    gkPlan: null,
    first: null,
    taker: setPiece ? carrier.id : null,
    shotBy: null,
    press: undefined,
    scanAt: 0.36,
    oneTouch: undefined,
    cut: undefined,
    cutReady: 0,
    callReady: 0,
  };
  gk.home = keeperSpot(a, gk, 0);
  if (!setPiece || setPiece.kind === 'freekick') {
    gk.x = gk.home.x;
    gk.y = gk.home.y;
  }
  return a;
}

/** Kick off (the whistle). */
export function kickOff(a: Attack) {
  if (a.phase !== 'pre') return;
  a.phase = 'live';
  a.events.push('whistle');
}

/* ---------- ending ---------- */

function endAttack(a: Attack, kind: AttackEnd, text: string) {
  if (a.end) return;
  a.end = { kind, text, x: a.ball.x, y: a.ball.y, t: a.t };
  a.phase = 'dead';
  cancelQueued(a);
  a.meter = null;
  a.sprinting = false;
  a.events.push('end:' + kind);
  if (kind === 'G') {
    const s = a.shotBy !== null ? a.bodies[a.shotBy] : null;
    if (s) act(s, 'celebrate', a.t);
  }
}

/* ---------- controls: the stick, sprint, pass, shoot ---------- */

/** Sprint at the cost of shared stamina (it comes back as you jog). */
export function setSprint(a: Attack, held: boolean): boolean {
  a.sprinting = held && !a.end && a.phase === 'live';
  return a.sprinting;
}

function freeCarrier(a: Attack): Body | null {
  if (a.phase !== 'live' || a.end || a.kick || a.strike || a.meter || a.setPiece || a.ball.owner !== a.ctrl) return null;
  const c = ctrlOf(a);
  return c.side === 'A' && a.t >= c.stunUntil ? c : null;
}

/** Swipe a teammate up the pitch, with an optional diagonal, for a channel run.
 * The runner still checks the line and must win the ensuing race. */
export function callRun(a: Attack, id: number, slope = 0): boolean {
  const c = freeCarrier(a);
  const q = a.bodies[id];
  if (!c || !q || !Number.isFinite(slope) || c === q || q.side !== 'A' || q.y >= PL - 4 || a.t < q.stunUntil || a.t < (a.callReady ?? 0))
    return false;
  const length = Math.min(PL - 3 - q.y, 15.2 + 2.6 * rt(q.p.a.PAC));
  // Keep a supporting lane instead of sending the whole team in behind.
  for (const b of a.bodies) if (b.side === 'A' && b !== q) b.run = null;
  q.run = { x: clamp(q.x + length * clamp(slope, -0.72, 0.72), 1.5, PW - 1.5), y: q.y + length };
  q.runUntil = a.t + 2.5;
  a.called = q.id;
  a.scanAt = q.runUntil;
  a.callReady = a.t + 0.45;
  a.events.push('run');
  return true;
}

/** Astra (Codex, OpenAI). This is the fourth button's *current* action.
 * The turf flick still cuts either way regardless of the stick. */
export type FootSkill = 'cut' | 'push' | 'chase' | 'wait';

function canChase(a: Attack): boolean {
  const f = a.ball.flight;
  return a.phase === 'live' && !a.end && !a.setPiece && !a.kick && !a.strike && (!a.meter || (a.meter.first && !!f?.push)) &&
    a.ball.owner === null && !!f && (f.kind === 'clear' || f.kind === 'parry') && ctrlOf(a).side === 'A';
}

function nearCut(a: Attack): boolean {
  const f = a.ball.flight;
  if (!f || (f.kind !== 'ground' && f.kind !== 'through') || f.to !== a.ctrl || a.passStick === undefined) return false;
  if (a.phase !== 'live' || a.end || a.setPiece || a.first || a.meter || a.strike || a.kick || a.oneTouch || a.touchCut) return false;
  const q = ctrlOf(a);
  if (q.side !== 'A' || a.t < q.stunUntil) return false;
  // Account for the 0.8 m trap radius. A runner reaches the ball before
  // its centre arrives at the planned lead.
  const b = a.ball;
  const gap = dist(q, b);
  const closing = ((q.x - b.x) * (b.vx - q.vx) + (q.y - b.y) * (b.vy - q.vy)) / Math.max(0.01, gap);
  return gap <= 0.8 + 0.3 * clamp(closing, 0, 20) || (meetPoint(a, q, 1.1)?.t ?? Infinity) <= 0.3;
}

export function footSkill(a: Attack, stick: Pt): FootSkill {
  if (!Number.isFinite(stick.x + stick.y)) return 'wait';
  if (canChase(a)) return a.chase || a.first || a.oneTouch || a.meter ? 'wait' : 'chase';
  if (a.t < (a.cutReady ?? 0) || a.stamina < 0.16) return 'wait';
  if (a.ball.owner === null) return nearCut(a) ? 'cut' : 'wait';
  const c = freeCarrier(a);
  if (!c) return 'wait';
  if (stick.y < 0.53 || stick.y < Math.abs(stick.x)) return 'cut';
  // Reserve enough for a long stride and its sprint. An exhausted player
  // should not knock it out of his own reach, or cut when he expected PUSH.
  return a.stamina >= 0.39 && c.vy >= -1.4 ? 'push' : 'wait';
}

/** Tap the fourth button. Sideways stick chooses a cut. With a centred stick,
 * turn away from the nearest challenge, respecting the touchline. */
export function playSkill(a: Attack, stick: Pt): boolean {
  const action = footSkill(a, stick);
  if (action === 'wait') return false;
  const c = ctrlOf(a);
  if (action === 'cut') {
    const rival = nearestDefender(a, c, true).b;
    const away = c.x < 2 || (c.x < PW - 2 && (rival && Math.abs(c.x - rival.x) > 0.2 ? rival.x < c.x : c.x < GX));
    return cutWithBall(a, Math.abs(stick.x) > 0.2 ? (stick.x > 0 ? 1 : -1) : away ? 1 : -1);
  }
  const b = a.ball;
  if (action === 'push') {
    // Knock it out in front at the current contact point. Momentum sets the
    // length, close control shortens the riskier touch. It is now anyone's ball.
    const control = agility(c.p);
    const direction = norm(stick.x, stick.y);
    const top = topSpeed(c.p);
    const stride = clamp((c.vx * direction.x + c.vy * direction.y) / top, 0, 1);
    // Calculate his next long stride in metres. Include the distance already
    // between ball and boot and the time he needs to turn and accelerate.
    const strideTime = 0.48 + 0.17 * stride + 0.13 * (1 - control);
    const pace = top * lerp(0.88, 1, a.stamina - 0.22);
    const accel = accelOf(c.p) * (1.5 + control * 0.58);
    const deficit = Math.max(0, pace - stride * top) ** 2 / (2 * accel);
    const gap = (b.x - c.x) * direction.x + (b.y - c.y) * direction.y;
    const travel = Math.max(1.7, pace * strideTime - deficit + 0.8 - gap);
    // A shallow skip loses a fifth of its horizontal speed on its first
    // bounce. Let stepBall handle the impact and drag after release.
    const desired = travel / (strideTime - 0.2 * Math.max(0, strideTime - 0.38));
    const speed = desired + DRAG * desired * desired * strideTime * 0.48;
    a.offIds = offsideOnKick(a, c);
    cancelQueued(a);
    b.owner = null;
    b.last = c.id;
    b.vx = direction.x * speed;
    b.vy = direction.y * speed;
    b.vh = 2.04;
    b.curl = b.dip = 0;
    // A pass or finish can be lined up on the next stride. The other
    // attackers can still reach the ball first, as on any clearance.
    a.passStick = undefined;
    b.flight = { kind: 'clear', from: c.id, to: c.id, at: a.t, push: { meetAt: a.t + strideTime + 0.03 } };
    setPath(a, tracePath(b, 2.6));
    a.chaser = null;
    for (const q of a.bodies) {
      q.tried = -1;
      q.commit = Infinity;
    }
    a.cutReady = a.t + 1.53 - control * 0.34;
    a.stamina = Math.max(0, a.stamina - 0.16 + control * 0.042);
    act(c, 'kick', a.t);
    a.events.push('push');
  } else a.events.push('chase');
  // One tap, one race. A deliberate change of direction takes back control.
  a.chase = { flightAt: b.flight!.at, until: a.t + 1.8, stick: { ...stick } };
  return true;
}

function chaseBall(a: Attack, c: Body, dt: number) {
  const m = meetPoint(a, c, 1.4) ?? a.ball;
  const direction = norm(m.x - c.x, m.y - c.y);
  const pushing = !!a.ball.flight?.push;
  const speed = topSpeed(c.p) * (a.stamina > 0.05 ? 1 : JOG) * lerp(0.88, 1, a.stamina);
  const spring = pushing ? 1.5 + agility(c.p) * 0.58 : 1.1;
  accelTo(c, direction.x * speed, direction.y * speed, dt, spring);
}

/** Swipe sideways on the pitch. The player leans one way, plants his foot and
 * drives the other. He never snaps position, gains immunity or exceeds top speed. */
export function cutWithBall(a: Attack, side: 1 | -1): boolean {
  if ((side !== 1 && side !== -1) || a.t < (a.cutReady ?? 0) || a.stamina < 0.16) return false;
  if (a.ball.owner === null) {
    if (!nearCut(a)) return false;
    a.touchCut = { by: a.ctrl, flightAt: a.ball.flight!.at, expires: a.t + 0.32, side };
    return true;
  }
  const c = freeCarrier(a);
  if (!c) return false;
  const skill = agility(c.p);
  a.cut = { at: a.t, by: c.id, side };
  a.cutReady = a.t + 1.38 - skill * 0.37;
  a.stamina = Math.max(0, a.stamina - 0.16 + skill * 0.055);
  a.events.push('cut');
  return true;
}

const facingOf = (b: Body): Pt => (Math.hypot(b.fx, b.fy) > 0.1 ? norm(b.fx, b.fy) : { x: 0, y: b.side === 'A' ? 1 : -1 });

/** Who a pass in direction `dir` (field vector; null: the way he faces) goes to. */
export function passTarget(a: Attack, dir: Pt | null, kind: PassKind = 'ground'): Body | null {
  const c = ownerOf(a) ?? (a.taker !== null ? a.bodies[a.taker] : null);
  if (!c) return null;
  const d = dir && Math.hypot(dir.x, dir.y) > 0.2 ? norm(dir.x, dir.y) : null;
  const f = d ?? facingOf(c);
  let best: Body | null = null;
  let bestS = -Infinity;
  for (const b of a.bodies) {
    if (b.side !== 'A' || b === c) continue;
    const v = { x: b.x - c.x, y: b.y - c.y };
    const len = Math.hypot(v.x, v.y);
    if (len < 2) continue;
    const cos = (v.x * f.x + v.y * f.y) / len;
    // a through ball looks for a man going forward; set pieces for the head in the box
    let s = cos * 1.6 - len / (kind === 'ground' ? 55 : 90);
    if (!d) s += (b.y - c.y) / 60;
    if (kind === 'through') s += (b.y - c.y) / 40;
    if (a.setPiece?.kind === 'corner') s += inBox(b) ? 0.5 + rt(b.p.a.PHY) * 0.4 : -0.5;
    if (d && cos < 0.3) s -= 2;
    if (s > bestS) {
      bestS = s;
      best = b;
    }
  }
  return best;
}

/** How long a pass of `kind` takes to cover `d` metres (the lead on a moving receiver). */
function passTime(kind: PassKind | 'cross', d: number, box = false, endSpeed = 9): number {
  if (kind === 'lofted' || kind === 'cross') return box ? lerp(1.15, 1.85, d / 40) : lerp(0.95, 1.6, d / 40);
  const v0 = Math.min(26, groundSpeedFor(d, endSpeed));
  return (2 * d) / (v0 + endSpeed);
}

/** Astra, Codex (OpenAI). Nearest defender to the corridor between two points. A defender
 * moving across the path will still be moving when the ball gets there. No hidden target snap. */
export function laneSpace(a: Attack, from: Pt, to: Pt): number {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len2 = dx * dx + dy * dy || 1;
  let clear2 = 36;
  for (const b of a.bodies) {
    if (b.side !== 'D' || a.t < b.stunUntil) continue;
    const k = ((b.x - from.x) * dx + (b.y - from.y) * dy) / len2;
    if (k < 0.06 || k > 1.12) continue;
    const lead = Math.min(0.32, k * 0.9);
    const x = b.x + lead * b.vx - from.x - dx * Math.min(k, 1);
    const y = b.y + lead * b.vy - from.y - dy * Math.min(k, 1);
    clear2 = Math.min(clear2, x * x + y * y);
  }
  return Math.sqrt(clear2);
}

/** A runner checks the far shoulder of his marker. Find a small lateral correction inside
 * the same passing lane. A better passer sees more of the gap and weights it into the run. */
function leadSpot(a: Attack, from: Pt, q: Body, passer: SoccerPlayer): Pt {
  const d = dist(from, q);
  const pace = topSpeed(q.p);
  const forward = q.run && q.run.y > q.y + 1 ? norm(q.run.x - q.x, q.run.y - q.y) : norm((GX - q.x) * 0.016, 1);
  const momentum = clamp((q.vx * forward.x + q.vy * forward.y) / pace, -1, 1);
  const range = clamp((d - 4) / 22, 0, 1);
  const lead = clamp(pace * (0.56 + 0.5 * range + 0.33 * momentum), 2.5, 11.5);
  const y = clamp(q.y + forward.y * lead, 1, PL - 2.8);
  const x = clamp(q.x + forward.x * lead + q.vx * 0.17, 1.2, PW - 1.2);
  let best = { x, y };
  let score = Math.min(2.5, laneSpace(a, from, best));
  if (score < 2.5) {
    const width = Math.min(lead * 0.5, d * 0.17, 1.65 + rt(passer.a.PAS) * 2.15);
    for (const side of [-1, 1]) {
      const alt = { x: clamp(x + width * side, 1.2, PW - 1.2), y };
      const s = Math.min(2.5, laneSpace(a, from, alt)) - 0.48;
      if (s > score) {
        best = alt;
        score = s;
      }
    }
  }
  return best;
}

/**
 * Where a pass to `to` should arrive: a through ball into the space ahead of him, the rest where his
 * run takes him by the time it gets there (solved twice: the lead changes the distance), a cross a
 * yard short of him so he attacks it.
 */
function passSpot(a: Attack, from: Pt, to: Body, kind: PassKind): Pt {
  const sp = a.setPiece;
  const lead = Math.hypot(to.vx, to.vy) > 1 ? { x: to.vx, y: to.vy } : { x: 0, y: 0 };
  const lofted = kind === 'lofted' || (sp?.kind === 'corner' && kind !== 'ground');
  const passer = (ownerOf(a) ?? ctrlOf(a)).p;
  if (kind === 'through') return leadSpot(a, from, to, passer);
  const box = sp?.kind === 'corner' || inBox(to);
  let spot: Pt = { x: to.x, y: to.y };
  for (let i = 0; i < 2; i++) {
    const d = dist(from, spot);
    const T = lofted
      ? lerp(0.95, 1.55, dist(from, to) / 40) * 0.8
      : Math.min(0.68, passTime(kind, d, false, receivingSpeed(passer, d, false)) * 0.55);
    spot = { x: to.x + lead.x * T, y: to.y + lead.y * T };
  }
  if (lofted) {
    spot = { x: clamp(spot.x, 1, PW - 1), y: clamp(spot.y, 1, PL - 1.5) };
    // a cross aims at his head, a yard short of where he is, so he attacks it
    if (box) spot = { x: spot.x + (from.x < GX ? -0.6 : 0.6), y: spot.y - 0.8 };
  } else spot = { x: clamp(spot.x, 0.6, PW - 0.6), y: clamp(spot.y, 1, PL - 1.2) };
  return spot;
}

/** Free passing (Claude 2026-11-02): how wide (degrees) the gentle pull toward a teammate reaches. */
export const PASS_ASSIST = { ground: 22, lofted: 18, through: 30, centred: 32 };

export interface PassPlan {
  /** the teammate it's meant for (null: into space) */
  to: Body | null;
  /** where it's played to (before the passer's error) */
  spot: Pt;
  /** the stick's way (unit) */
  dir: Pt;
  /** how much the assist bent it toward him (0 none, 1 dead on) */
  w: number;
}

/**
 * A person's pass (free and directional: no lock-on). It goes the way the stick points; a teammate
 * whose run is within a narrow cone of that way pulls it gently toward him (fully when aimed right at
 * him, not at all at the cone's edge); nobody there and it goes into space along the stick, weighted
 * to be level with the nearest man that way, for whoever gets to it. Deterministic (the HUD draws it).
 */
export function passPlan(a: Attack, kind: PassKind, dir: Pt | null): PassPlan | null {
  const c = ownerOf(a) ?? (a.taker !== null ? a.bodies[a.taker] : null);
  if (!c) return null;
  const from = { x: a.ball.x, y: a.ball.y };
  const on = !!dir && Math.hypot(dir.x, dir.y) > 0.2;
  const d = on ? norm(dir!.x, dir!.y) : facingOf(c);
  // Let the left thumb go to send the ball into the run you asked for. A
  // deliberate stick direction always wins, even with another runner free.
  if (!on && kind === 'through' && !a.setPiece && a.called !== undefined) {
    const q = a.bodies[a.called];
    if (q && q.run && (q.runUntil ?? 0) > a.t && q !== c && q.y >= c.y - 2 && dist(c, q) <= 48) {
      const spot = passSpot(a, from, q, kind);
      return { to: q, spot, dir: norm(spot.x - from.x, spot.y - from.y), w: 1 };
    }
  }
  const cone = ((on ? PASS_ASSIST[kind] : PASS_ASSIST.centred) * Math.PI) / 180;
  let best: { q: Body; spot: Pt; ang: number; s: number } | null = null;
  for (const q of a.bodies) {
    if (q.side !== 'A' || q === c) continue;
    const L = dist(c, q);
    if (L < 3 || L > 48) continue;
    if (kind === 'through' && q.y < c.y - 2) continue;
    const spot = passSpot(a, from, q, kind);
    const v = norm(spot.x - from.x, spot.y - from.y);
    // the nearer of his spot and where he stands now (aiming at the man counts as aiming at his run)
    const vNow = norm(q.x - from.x, q.y - from.y);
    const ang = Math.min(Math.acos(clamp(v.x * d.x + v.y * d.y, -1, 1)), Math.acos(clamp(vNow.x * d.x + vNow.y * d.y, -1, 1)));
    if (ang > cone) continue;
    // A tap or an exact direction still wins. When two players overlap, favour the
    // through runner and prefer a free corridor to passing into a defender's feet.
    const loose = Math.min(1, ang / (cone * 0.38));
    const closed = Math.max(0, 1.8 - laneSpace(a, from, spot));
    const off = q.y > Math.max(offsideLine(a) + 0.15, from.y);
    const s = ang / cone + dist(from, spot) / 110
      + loose * ((kind === 'lofted' ? 0 : closed * 0.08) + (off ? 0.26 : 0) - (kind === 'through' && q.run ? 0.19 : 0));
    if (!best || s < best.s) best = { q, spot, ang, s };
  }
  if (best) {
    const w = 1 - (best.ang / cone) ** 2;
    const L = dist(from, best.spot);
    const to = norm(best.spot.x - from.x, best.spot.y - from.y);
    const bent = norm(d.x + (to.x - d.x) * w, d.y + (to.y - d.y) * w);
    return { to: best.q, spot: { x: from.x + bent.x * L, y: from.y + bent.y * L }, dir: d, w };
  }
  // into space: level with the nearest teammate that way, or a sensible length for the pass
  let L = kind === 'lofted' ? 24 : kind === 'through' ? 18 : 14;
  let near = Infinity;
  for (const q of a.bodies) {
    if (q.side !== 'A' || q === c) continue;
    const rx = q.x - from.x;
    const ry = q.y - from.y;
    const along = rx * d.x + ry * d.y;
    const off = Math.abs(rx * d.y - ry * d.x);
    if (along < 5 || off > along * 0.9) continue;
    if (off < near) {
      near = off;
      L = clamp(along + (kind === 'through' ? 5 : 1), 6, 34);
    }
  }
  const spot = { x: clamp(from.x + d.x * L, 0.5, PW - 0.5), y: clamp(from.y + d.y * L, 1, PL - 1) };
  return { to: null, spot, dir: d, w: 0 };
}

/** Start a pass. ground: along the grass to his feet; lofted: in the air (a cross from wide, or
 * from a corner); through: into the space ahead of a runner. `free` (a person's pass, Claude
 * 2026-11-02): it goes the stick's way with a gentle assist (passPlan) instead of to the teammate
 * nearest that way; the autopilot and a corner's "stick picks the man" keep the teammate pick. */
export function pass(a: Attack, how: PassKind | 'loftedThrough', dir: Pt | null, free = false, target?: number): boolean {
  if (a.ball.owner === null && !a.setPiece && free) {
    const f = a.ball.flight;
    if (!f || f.to !== a.ctrl || a.first || a.strike || a.kick || a.meter || a.end || a.phase !== 'live') return false;
    if (f.kind !== 'ground' && f.kind !== 'through' && f.kind !== 'lofted' && f.kind !== 'cross' && !f.push) return false;
    // A short buffer tied to this ball. The thumb can set up a return ball while the
    // receiver is still meeting the first pass, without losing the assisted run.
    const q = ctrlOf(a);
    const near = dist(q, a.ball) < clamp(Math.hypot(a.ball.vx, a.ball.vy) * 0.52, 3.2, 8.5);
    if (!near || q.side !== 'A' || (target !== undefined && (target === q.id || a.bodies[target]?.side !== 'A'))) return false;
    a.touchCut = undefined;
    a.oneTouch = { by: q.id, flightAt: f.at, expires: a.t + (f.push ? 0.96 : 0.56), kind: how, dir: dir && { ...dir }, target };
    return true;
  }
  return playPass(a, how, dir, free, target, false);
}

function playPass(a: Attack, how: PassKind | 'loftedThrough', dir: Pt | null, free: boolean, target: number | undefined, first: boolean): boolean {
  if (a.end || a.phase !== 'live' || a.strike || a.kick || a.meter) return false;
  const sp = a.setPiece;
  const c = ownerOf(a) ?? (sp && a.taker !== null ? a.bodies[a.taker] : null);
  if (!c || (sp && sp.kind === 'penalty')) return false;
  if (sp && dist(c, sp.spot) > 1.8) return false;
  // the lofted through ball (THRU held; Claude 2026-11-16, soccer-2, a person's pass only: the
  // autopilot never plays it, so no AI simulation changes): a through ball's runner and space, in the air
  const loftThru = how === 'loftedThrough';
  const kind: PassKind = loftThru ? 'through' : how;
  const p = c.p;
  const from = { x: a.ball.x, y: a.ball.y };
  const corner = sp?.kind === 'corner';
  const tapped = target === undefined ? null : a.bodies[target];
  if (target !== undefined && (!tapped || tapped.side !== 'A' || tapped === c || dist(tapped, c) < 1.2)) return false;
  const plan = free && !corner && !tapped ? passPlan(a, kind, dir) : null;
  const to = tapped ?? (plan ? plan.to : passTarget(a, dir, kind));
  if (!plan && !to) return false;
  const lofted = kind === 'lofted' || (corner && kind !== 'ground') || loftThru;
  const spot = plan ? plan.spot : passSpot(a, from, to!, kind);
  if (kind === 'through' && to) {
    to.run = { ...spot };
    to.runUntil = a.t + 2.4;
  }
  let vx: number, vy: number, vh: number;
  // the passer's error: off line by PAS (worse on the run and under pressure)
  const pressed = nearestDefender(a, c).d < 2.2;
  const d = dist(from, spot);
  const dirv = norm(spot.x - from.x, spot.y - from.y);
  const turn = Math.max(0, -c.fx * dirv.x - c.fy * dirv.y);
  const rushed = first ? 1.06 + turn * 0.22 + (kind === 'through' ? turn * 0.23 : 0) : 1;
  const sprinting = a.sprinting && Math.hypot(c.vx, c.vy) > topSpeed(c.p) * 0.78;
  const longLob = loftThru ? clamp((d - 20) / 17, 0, 1) * (1 - rt(p.a.PAS) * 0.7) : 0;
  const err = (passError(p) * rushed * (pressed ? (lofted ? 1.55 : 1.35) : 1) * (sprinting ? 1.15 : 1) * (1 + longLob * 0.44) * Math.PI) / 180;
  const ang = gauss(a.rand) * err;
  const ca = Math.cos(ang);
  const sa = Math.sin(ang);
  const rd = { x: dirv.x * ca - dirv.y * sa, y: dirv.x * sa + dirv.y * ca };
  const box = corner || (!!to && inBox(to));
  if (lofted) {
    const dd = d * (1 + gauss(a.rand) * err * 0.6);
    const tgt = { x: from.x + rd.x * dd, y: from.y + rd.y * dd };
    const airTime = loftThru ? clamp(0.65 + d / 30 + longLob * 0.22, 1.15, 2.08) : passTime('lofted', d, box);
    const v = loftVelocity(from, tgt, airTime);
    vx = v.vx;
    vy = v.vy;
    vh = v.vh;
  } else {
    // and the weight: a person's pass is over- or under-hit by PAS too (about 11% at PAS 40, 2.5% at 99)
    const dw = free ? d * (1 + gauss(a.rand) * passError(p) * 0.016 * (pressed ? 1.3 : 1)) : d;
    // The receiver stays higher up the pitch on a pass to feet. A firmer
    // delivery offsets the extra distance. The top end still asks for a
    // clean first touch when he checks towards a hard, overhit ball.
    const firm = free && to && kind === 'ground' && !sp ? clamp((d - 6) / 13, 0, 1) * 1.32 : 0;
    const endSpeed = receivingSpeed(p, d, kind === 'through');
    const v0 = Math.min(26, groundSpeedFor(Math.max(2, dw), firm ? Math.min(13.6, endSpeed + firm) : endSpeed));
    vx = rd.x * v0;
    vy = rd.y * v0;
    vh = 0;
  }
  const curl = lofted && corner ? (from.x < GX ? -1 : 1) * 0.12 : 0;
  const delay = first ? 0.045 : kind === 'ground' && d < 17 && !sp ? 0.068 : 0.1;
  a.kick = { at: a.t + delay, by: c.id, to: to ? to.id : null, kind: lofted ? (box && !loftThru ? 'cross' : 'lofted') : kind, vx, vy, vh, curl };
  if (free && kind === 'ground' && !sp) {
    // The two thumbs can leave the screen one event apart. A carrier still
    // above his jogging pace is on the sprint even if the stick lifted first.
    const fast = Math.hypot(c.vx, c.vy) > topSpeed(p) * dribblePace(p) * (JOG + 0.045);
    a.kick.exchange = !first && (a.sprinting || fast);
    // A ground pass is to feet. Let the receiver hold his lane or carry
    // his momentum into its real point of arrival instead of running straight
    // down the pass and taking the ball back towards the passer.
    if (to) a.kick.lead = spot;
  }
  a.called = undefined;
  if (kind === 'through' && to && !sp) a.kick.lead = spot;
  if (loftThru) a.kick.loftedThrough = true;
  act(c, 'kick', a.t);
  if (to) a.ctrl = to.id;
  a.passStick = free && dir && Math.hypot(dir.x, dir.y) > 0.2 ? norm(dir.x, dir.y) : free ? null : undefined;
  a.oneTouch = undefined;
  a.touchCut = undefined;
  a.cut = undefined;
  if (first) a.events.push('one-touch');
  a.events.push('windup-pass');
  return true;
}

/** Pressure on the striking leg. A player the attacker just beat can't shrink
 * the meter from the turf. A recovering defender is less dangerous from behind. */
export function shotPressure(a: Attack, c: Body): number {
  const aim = norm(GX - c.x, PL - c.y);
  let pressure = 0;
  for (const d of a.bodies) {
    if (d.role !== 'def' || a.t < d.stunUntil || d.act === 'wall') continue;
    const dx = d.x - c.x,
      dy = d.y - c.y;
    const gap = Math.hypot(dx, dy);
    if (gap >= 3.3) continue;
    const front = clamp((dx * aim.x + dy * aim.y) / Math.max(0.01, gap) + 0.45, 0.24, 1);
    const reach = clamp((3.3 - gap) / 2.04, 0, 1);
    const risk = front * reach * (0.73 + 0.27 * rt(d.p.a.DEF));
    pressure = Math.max(pressure, risk);
  }
  return clamp(pressure, 0, 1);
}

/** Press SHOOT: the power meter starts (on the ball, at a set piece, or for a first-time hit). */
export function pressShoot(a: Attack): boolean {
  if (a.end || a.phase !== 'live' || a.meter || a.strike || a.kick || a.first) return false;
  const c = ctrlOf(a);
  const sp = a.setPiece;
  const own = a.ball.owner === c.id;
  const taking = !!sp && a.taker === c.id && sp.kind !== 'corner';
  const incoming = !own && !sp && a.ball.flight && a.ball.flight.to === c.id;
  if (!own && !taking && !incoming) return false;
  a.oneTouch = undefined;
  a.touchCut = undefined;
  a.cut = undefined;
  let green = greenHalf(c.p);
  if (!sp) {
    const composure = 0.52 * rt(c.p.a.SHO) + 0.3 * agility(c.p) + 0.18 * rt(c.p.a.PHY);
    green *= 1 - shotPressure(a, c) * (0.38 - 0.21 * composure);
  }
  // set-piece tuning (Claude 2026-11-01, docs/SOCCER.md): penalties about 75%, not 79%
  if (sp?.kind === 'penalty') green *= SP_TUNE.penGreen;
  if (sp?.kind === 'freekick') green *= SP_TUNE.fkGreen;
  if (Math.hypot(c.vx, c.vy) > topSpeed(c.p) * 0.9) green *= 0.88;
  green *= 1 - 0.12 * a.defIQ;
  // A return pass or cutback can arrive inside the normal 620 ms wind-up.
  // The meter shows the actual time to contact. On a very late press, let
  // him cushion the pass and continue charging instead of forcing a scuff.
  const contact = incoming && !cornerPlay(a) ? meetPoint(a, c, 2.4) : null;
  const rejoin = incoming && a.chase && a.ball.flight?.push;
  const top = rejoin ? clamp(rejoin.meetAt - a.t - 0.06, 0.34, TOP) : contact ? clamp(contact.t - 0.04, 0.34, TOP) : TOP;
  const minGreen = sp ? 0.012 : 0.028;
  a.meter = {
    by: c.id, flightAt: incoming ? a.ball.flight!.at : undefined,
    t0: a.t, top, green: Math.max(minGreen, green), first: !!incoming, assist: assistAim(a, c),
  };
  a.events.push('meter');
  return true;
}

/** A deliberate upward swipe on empty grass starts a longer, more powerful
 * strike. The meter still judges the release. The wind-up leaves the ball live. */
export function pressDrive(a: Attack): boolean {
  if (!freeCarrier(a) || a.stamina < 0.1 || !pressShoot(a) || !a.meter) return false;
  a.meter.driven = true;
  a.meter.top = 0.775;
  a.meter.green = Math.max(0.025, a.meter.green * 0.84);
  return true;
}

/** Let go of SHOOT: the strike, timed against the green. `aim` is where in the goal (x -1 left post
 * to 1 right, y -1 low to 1 high: the drag on SHOOT, or the stick at a set piece), or null for aim
 * assist (the open side, low). `lag` (s) comes off a person's release (the screen shows the meter a
 * beat behind). */
export function releaseShoot(a: Attack, aim: Pt | null, lag = 0): boolean {
  const m = a.meter;
  if (!m || a.end) return false;
  a.meter = null;
  const c = ctrlOf(a);
  if (m.by !== c.id) return false;
  if (m.first) {
    if (a.ball.flight?.to !== c.id || a.ball.flight.at !== m.flightAt) return false;
  } else if (a.ball.owner !== c.id && !(a.setPiece && a.taker === c.id)) return false;
  const held = Math.max(0, a.t - lag - m.t0);
  const off = held - m.top;
  const greened = Math.abs(off) <= m.green;
  const power = clamp(held / m.top, 0.3, 1.35);
  a.release = { at: a.t, off, green: m.green, top: m.top };
  if (!aim && m.aim) aim = m.aim;
  const want = aim ?? m.assist ?? null;
  if (m.first) {
    a.first = { by: c.id, flightAt: m.flightAt!, off, greened, power, aim, green: m.green };
    a.events.push(greened ? 'release-green' : 'release');
    return true;
  }
  strikeShot(a, c, off, greened, power, want, m.green, false, !aim, m.driven);
  a.events.push(greened ? 'release-green' : 'release');
  return true;
}

/** The aim while SHOOT is held (the drag on SHOOT, already snapped; null: aim assist). A first-time
 * hit still held when the ball arrives goes where this points. */
export function setAim(a: Attack, aim: Pt | null) {
  if (a.meter) a.meter.aim = aim ? { x: clamp(aim.x, -1, 1), y: clamp(aim.y, -1, 1) } : null;
}

export function cancelShoot(a: Attack) {
  a.meter = null;
}

/** Clear pending first-touch inputs when the user pauses, loses focus or concedes a restart. */
export function cancelQueued(a: Attack) {
  a.first = null;
  a.oneTouch = undefined;
  a.touchCut = undefined;
  a.cut = undefined;
  a.chase = undefined;
  a.called = undefined;
}

/** Sideways bend for the next set-piece kick (a swipe across the screen). */
export function setCurl(a: Attack, k: number) {
  a.curl = clamp(k, -1, 1);
}

/**
 * The BEND buttons' curl: k is the way the button's arrow points on screen (-1 left, 0 straight,
 * 1 right; the camera looks up the pitch, so screen right is +x). A positive curl bends the ball to
 * its left, so Bend left is +0.75. Claude 2026-11-10 (studio overhaul soccer-1, C-4): the buttons
 * set k * 0.75, which bent the ball against their arrows (Bend left ended 2.5 m right of the aim).
 * The swipe across the pitch (Soccer2: -dx / 140) always had this sign.
 */
export const bendCurl = (k: number): number => (k === 0 ? 0 : -k * 0.75);

/* ---------- aiming (Claude 2026-11-02, docs/SOCCER-ENGINE.md "Aim and shoot") ---------- */

/** Half the goal's width the aim spans: full aim is 0.56 m inside the post. */
export const AIM_X = 3.1;
/** Aim assist's height (aim space: low); how far across it goes depends on the range and his SHO. */
export const ASSIST = { y: -0.75 };

/**
 * Aim assist (no drag): the side of the goal the keeper leaves open, with a little preference for
 * the far post, low, and as far inside the post as his accuracy needs. Returned in aim space.
 */
export function assistAim(a: Attack, shooter: Body, was?: Pt): Pt {
  // how fine it can cut it: two of his error cones (at a good release) inside the post, so a
  // finisher's assist goes nearer the corner than a defender's
  const d = Math.hypot(GX - shooter.x, PL - shooter.y);
  const margin = clamp(2 * d * Math.tan((shotCone(shooter.p) * 0.6 * rangeCone(d) * Math.PI) / 180), 0.7, 1.6);
  const ax = clamp((GHALF - margin) / AIM_X, 0.45, 0.95);
  const o = openSide(a, shooter);
  let side = o.side;
  // hold the side it picked unless the other opens up clearly (the reticle doesn't flicker)
  if (was && Math.sign(was.x) !== side && o.edge < 0.06) side = Math.sign(was.x) || side;
  // A manual drag can cut closer to a post than automatic low-side placement.
  const range = clamp((d - 17) / 8, 0, 1);
  const accuracy = a.setPiece ? 1 : 0.84 + 0.095 * rt(shooter.p.a.SHO) - 0.18 * range;
  return { x: side * ax * accuracy, y: ASSIST.y };
}

/**
 * The side of the goal the keeper leaves open as the shooter sees it: the bigger angle between the
 * keeper and a post (a keeper off his line covers more than his place across the goal suggests),
 * with a slight lean to the far post. `edge`: how much bigger, in radians.
 */
export function openSide(a: Attack, shooter: Pt): { side: number; edge: number } {
  const gk = keeperOf(a);
  const ang = (x: number, y: number) => Math.atan2(x - shooter.x, Math.max(0.3, y - shooter.y));
  const k = ang(gk.x, gk.y);
  const right = ang(GX + GHALF, PL) - k + (shooter.x < GX ? 0.03 : 0);
  const left = k - ang(GX - GHALF, PL) + (shooter.x >= GX ? 0.03 : 0);
  return { side: right >= left ? 1 : -1, edge: Math.abs(right - left) };
}

/** A gentle pull toward the corners (low/high, inside each post): an area-cursor style magnet, so
 * a rough drag lands on a sensible spot. Deterministic; the HUD shows the snapped aim. */
export function snapAim(v: Pt): Pt {
  const pull = (x: number, marks: number[]) => {
    let best = marks[0];
    for (const m of marks) if (Math.abs(m - x) < Math.abs(best - x)) best = m;
    const d = Math.abs(best - x);
    return d < 0.45 ? x + (best - x) * 0.55 * (1 - d / 0.45) : x;
  };
  const x = clamp(v.x, -1, 1);
  const y = clamp(v.y, -1, 1);
  return { x: pull(x, [-0.85, 0.85]), y: pull(y, [-0.75, 0.75]) };
}

/** Where in the goal an aim points (x across, h up). null: the assist. */
export function aimPoint(a: Attack, shooter: Body, aim: Pt | null): { x: number; h: number } {
  const v = aim ?? a.meter?.assist ?? assistAim(a, shooter);
  return { x: GX + clamp(v.x, -1, 1) * AIM_X, h: 0.3 + clamp((v.y + 1) / 2, 0, 1) * 1.75 };
}

/** Distance costs placement, especially past 22 m. */
export function rangeCone(d: number): number {
  return 1 + clamp((d - 12) / 8, 0, 1.25) + clamp((d - 22) / 6, 0, 1.8);
}

/** A release's distance from the green's centre in green half-widths (0 dead centre, 1 the slice's edge). */
export function timingMiss(off: number, green: number): number {
  return Math.abs(off) / Math.max(0.015, green);
}
/**
 * The error cone's multiplier for a release: tightest dead in the middle of the green and growing
 * smoothly the further off it you let go (no step at the slice's edge): 0.5 at the centre, 0.85 at
 * the slice's edge, 1.3 at twice that, 1.75 at three times, capped at 3.2.
 */
export function coneMult(off: number, green: number): number {
  return Math.min(3.2, 0.5 + 0.35 * Math.pow(timingMiss(off, green), 1.15));
}
/** The read-out word for a release. */
export function timingWord(off: number, green: number): 'PERFECT' | 'GOOD' | 'EARLY' | 'LATE' {
  const u = timingMiss(off, green);
  return u <= 1 ? 'PERFECT' : u <= 2.2 ? 'GOOD' : off < 0 ? 'EARLY' : 'LATE';
}

/** Why a shot didn't go in, in a few words for the HUD (null: nothing worth saying). */
export function shotVerdict(a: Attack): string | null {
  const s = finalShot(a);
  const e = a.end;
  if (!s || !e || e.kind === 'G') return null;
  const w = timingWord(s.off, s.green ?? 0.05);
  const at = s.cross ?? s.aim;
  if (e.kind === 'W') {
    if (w === 'LATE') return at.h > GH ? 'LATE RELEASE · IT ROSE OVER' : 'LATE RELEASE · DRAGGED WIDE';
    if (w === 'EARLY') return 'EARLY RELEASE · SCUFFED WIDE';
    if (at.h > GH) return 'OVER · AIM A LITTLE LOWER';
    if (!s.assisted && Math.abs(s.aim.x - GX) > GHALF - 0.75) return 'TOO FINE · AIM INSIDE THE POST';
    return 'JUST WIDE';
  }
  if (e.kind === 'S') {
    if (w === 'EARLY') return 'EARLY RELEASE · NOT ENOUGH ON IT';
    if (s.kind === 'pen') return null;
    if (aimedNearKeeper(s)) return 'AIM AWAY FROM THE KEEPER';
    return 'GOOD SAVE';
  }
  if (e.kind === 'B' && s.kind !== 'fk') return 'BLOCKED · GET A YARD OF SPACE';
  return null;
}

function strikeShot(a: Attack, c: Body, off: number, greened: boolean, power: number, aim: Pt | null, green: number, header = false, assisted = false, driven = false) {
  const sp = a.setPiece;
  const kind: ShotInfo['kind'] = header ? 'header' : sp?.kind === 'penalty' ? 'pen' : sp?.kind === 'freekick' ? 'fk' : a.ball.h > 0.4 ? 'volley' : 'shot';
  let tgt = aimPoint(a, c, aim);
  // a header without an aim goes where his head sends it: one side or the other, any height
  if (header && (!aim || Math.hypot(aim.x, aim.y) < 0.15)) tgt = { x: GX + (a.rand() < 0.5 ? -1 : 1) * (1 + a.rand() * 1.9), h: 0.3 + a.rand() * 1.4 };
  let th = tgt.h;
  // the further from the green's centre, the worse the contact (continuous, Claude 2026-11-02): late
  // gets under it and it rises; early is weak and low
  const slack = 0.3 * green;
  const late = Math.max(0, off - slack);
  const early = Math.max(0, -off - slack);
  th += late * 8;
  if (early > 0) th = Math.max(0.15, th - early * 2);
  const base = header ? headerSpeed(c.p) : shotSpeed(c.p);
  const pf = power < 1 ? lerp(0.62, 1, (power - 0.3) / 0.7) : Math.min(1.08, 1 + (power - 1) * 0.3);
  const drive = driven ? 1 + (0.09 + 0.065 * rt(c.p.a.PHY)) * clamp(1 - Math.abs(off) * 1.8, 0, 1) : 1;
  const speed = base * pf * drive * (kind === 'volley' ? 0.92 : 1) * (kind === 'pen' ? 0.95 : 1) * (kind === 'fk' ? 0.92 : 1);
  let cone = shotCone(c.p) * coneMult(off, green);
  if (!sp && !header) {
    cone *= 1 + shotPressure(a, c) * (0.43 - 0.22 * rt(c.p.a.SHO));
    // A first-time finish on a square ball rewards a clean release. Let it
    // run across the body to make room for a more accurate controlled strike.
    if (a.ball.owner === null && kind === 'shot') cone *= lerp(1.18, 0.92, rt(c.p.a.SHO));
  }
  if (driven) cone *= 1.28 - rt(c.p.a.SHO) * 0.12;
  if (kind === 'header') cone *= 2.4;
  if (kind === 'volley') cone *= 1.3;
  if (kind === 'pen') cone *= SP_TUNE.penCone;
  if (kind === 'fk') cone *= SP_TUNE.fkCone;
  // a header from a corner: under a crowd of bodies, a worse contact than an open-play cross
  if (kind === 'header' && cornerPlay(a)) cone *= SP_TUNE.cornerHeaderCone;
  const from = { x: a.ball.x, y: a.ball.y, h: Math.max(0.11, a.ball.h) };
  // across his body: a shot well away from the way he's running is harder to keep true; and from
  // range it's harder to place (Claude 2026-11-02)
  if (kind === 'shot' || kind === 'volley') {
    const distance = dist(from, goalC);
    const reach = clamp((distance - 17) / 9, 0, 1);
    // Perfect timing buys back part of the power strike's extra scatter.
    // A driven shot is never more precise than a placed shot at the same range.
    const powerBonus = driven && greened ? 0.09 * reach : 0;
    cone *= rangeCone(distance) * (1 + (assisted ? 0.38 * reach : 0) - powerBonus);
    const f = facingOf(c);
    const to = norm(tgt.x - from.x, PL - from.y);
    const ang = (Math.acos(clamp(f.x * to.x + f.y * to.y, -1, 1)) * 180) / Math.PI;
    cone *= 1 + clamp((ang - 55) / 90, 0, 1) * 0.5;
  }
  // a free kick is struck with topspin: it gets up over the wall and comes down again
  const dip = kind === 'fk' ? 4.6 : 0;
  const v = shotVelocity(from, tgt.x, th, speed, dip);
  const eh = (gauss(a.rand) * cone * Math.PI) / 180;
  const ev = (gauss(a.rand) * cone * 0.6 * Math.PI) / 180;
  const ch = Math.cos(eh);
  const shh = Math.sin(eh);
  const vx = v.vx * ch - v.vy * shh;
  const vy = v.vx * shh + v.vy * ch;
  const vh = v.vh + ev * speed;
  // open play: a touch of finesse bend back toward the far post; a free kick: the swipe's curl
  const curl = kind === 'fk' ? a.curl * 0.3 : kind === 'shot' && greened ? -Math.sign(tgt.x - from.x) * 0.04 : 0;
  const info: ShotInfo = { by: c.id, greened, off, power, speed, aim: { x: tgt.x, h: tgt.h }, cross: null, cone, kind, green, assisted, gkX: keeperOf(a).x };
  if (driven) {
    info.driven = true;
    a.stamina = Math.max(0, a.stamina - 0.095);
  }
  a.strike = { at: a.t + (header ? 0.04 : 0.11), by: c.id, vx, vy, vh, curl, dip, info };
  act(c, header ? 'header' : 'kick', a.t);
  a.shotBy = c.id;
}

/* ---------- the keeper ---------- */

/**
 * Set-piece tuning (Claude 2026-11-01): the autopilot scored about a third of corners and free kicks
 * and 79% of penalties. Targets (docs/SOCCER.md): corners 8-12%, direct free kicks 10-15%, penalties
 * about 75%. Measured by src/game/soccer2/setpieces.test.ts.
 */
export const SP_TUNE = {
  penGreen: 1.06,
  penCone: 0.95,
  penRead: 0.07,
  fkGreen: 0.7,
  fkCone: 2.15,
  fkReact: 0.55,
  fkRead: 0.4,
  cornerHeaderCone: 3.8,
  cornerDuel: 0.8,
  /** how close a marker has to be to go up with the header (open-play crosses 1.5 m) */
  cornerMark: 3.2,
  cornerClaimDepth: 9.5,
};

/**
 * Keeper tuning for the aim-assist update (Claude 2026-11-02): with shots no longer going at him by
 * default, he narrows tight angles and gets across on a long shot he has time for.
 */
export const KEEP = { tightDepth: 1.3, shuffle: 3.2, tightX: 9, chargeAt: 6, narrow: 0.3, setSlow: 0.8, rushFrom: 18, spreadIn: 8, spread: [1.0, 1.12] as [number, number] };

/** Where the keeper stands: on the bisector of the angle the posts make from the ball, off his line by how far away it is. */
export function keeperSpot(a: Attack, _gk: Body, err: number): Pt {
  const b = a.ball.owner !== null ? a.bodies[a.ball.owner] : a.ball;
  const bx = clamp(b.x, 0, PW);
  const by = Math.min(b.y, PL - 0.5);
  const u1 = norm(GX - GHALF - bx, PL - by);
  const u2 = norm(GX + GHALF - bx, PL - by);
  const bis = norm(u1.x + u2.x, u1.y + u2.y);
  const far = dist({ x: bx, y: by }, goalC);
  // off his line with the range, and further at a tight angle close in (he narrows it: Claude 2026-11-02)
  const tight = clamp((Math.atan2(Math.abs(bx - GX), Math.max(0.5, PL - by)) - 0.55) / 0.6, 0, 1) * clamp((24 - far) / 10, 0, 1);
  const depth = a.setPiece ? 0.7 : clamp(far * 0.065, 0.5, 3.6) + tight * KEEP.tightDepth;
  const yk = PL - depth;
  const s = bis.y > 0.05 ? (yk - by) / bis.y : 0;
  let x = clamp(bx + bis.x * s, GX - GHALF - 0.6, GX + GHALF + 0.6);
  // a free kick: the wall has the near post, he shades toward the far one
  if (a.setPiece?.kind === 'freekick') x = GX + Math.sign(GX - a.setPiece.spot.x) * 0.35;
  return { x: clamp(x + err, GX - GHALF - 1, GX + GHALF + 1), y: Math.max(by + 1, yk) > PL ? PL - 0.3 : yk };
}

/** The keeper reads a strike: when he moves, where he goes. A penalty: he guesses at the kick. */
function planKeeper(a: Attack) {
  const gk = keeperOf(a);
  const path = a.path ?? [];
  // where the shot passes him: the nearest point of its path (his line for a shot up the pitch)
  let at: PathPt | null = null;
  let best = Infinity;
  for (const q of path) {
    const d = Math.hypot(q.x - gk.x, q.y - gk.y);
    if (d < best) {
      best = d;
      at = q;
    }
    if (q.y > PL + 0.5) break;
  }
  const cross = at ?? path[path.length - 1] ?? { t: 1, x: GX, y: PL, h: 1, v: 20 };
  if (a.setPiece?.kind === 'penalty' || a.lastShot?.kind === 'pen') {
    const real = Math.abs(cross.x - GX) < 0.9 ? 0 : Math.sign(cross.x - GX);
    const right = a.rand() < gkPenaltyRead(gk.p) + SP_TUNE.penRead;
    const others = [-1, 0, 1].filter((g) => g !== real);
    const guess = a.guess ?? (right ? real : others[Math.floor(a.rand() * others.length)]);
    a.gkPlan = { react: a.t + 0.1, x0: gk.x, tx: GX + guess * 2.1, th: 0.4 + a.rand() * 1.2, at: cross.t + a.t };
    return;
  }
  const mis = gkMisread(gk.p) * (1 + 0.6 * Math.max(0, (cross.v - 22) / 10)) * (a.lastShot?.kind === 'fk' ? SP_TUNE.fkRead : 1);
  // he goes for the point where it passes him, misread across its line (Claude 2026-11-02: across
  // the pitch as well as along his line, for a shot from near the byline)
  const s0 = path[0] ?? cross;
  const across = norm(-(cross.y - s0.y), cross.x - s0.x);
  const e = gauss(a.rand) * mis;
  a.gkPlan = {
    // a direct free kick: the keeper is set and sees it struck (he reacts a little sooner)
    react: a.t + gkReaction(gk.p) * (1 - 0.15 * a.defIQ) * (a.lastShot?.kind === 'fk' ? SP_TUNE.fkReact : 1) + a.rand() * 0.04,
    x0: gk.x,
    y0: gk.y,
    tx: cross.x + across.x * e,
    ty: Math.min(PL - 0.2, cross.y + across.y * e),
    th: clamp(cross.h + gauss(a.rand) * mis * 0.6, 0.1, 2.5),
    at: a.t + cross.t,
  };
}

/** The keeper during a shot: set, then the dive (as far and as fast as DIV takes him). */
function keeperInFlight(a: Attack, gk: Body) {
  const plan = a.gkPlan;
  if (!plan) return;
  gk.vx = 0;
  gk.vy = 0;
  if (a.t < plan.react) return;
  const dv = gkDive(gk.p);
  const y0 = plan.y0 ?? gk.y;
  const wx = plan.tx - plan.x0;
  const wy = (plan.ty ?? y0) - y0;
  const want = Math.hypot(wx, wy);
  const tau = a.t - plan.react;
  // the dive, and a quick shuffle across first if there's time for it
  const reach = dv.reach * Math.pow(Math.min(1, tau / dv.time), 0.8) + Math.max(0, tau - dv.time) * KEEP.shuffle;
  const move = want > 0.25 ? Math.min(want - (want > 0.9 ? 0.55 : 0), reach) / want : 0;
  const nx = plan.x0 + wx * move;
  const ny = y0 + wy * move;
  gk.vx = (nx - gk.x) * 60;
  gk.vy = (ny - gk.y) * 60;
  gk.x = nx;
  gk.y = ny;
  if (want > 0.9) {
    act(gk, 'dive', plan.react);
    gk.h = Math.min(plan.th, 1.6) * 0.5 * Math.sin(Math.min(1, tau / dv.time) * Math.PI);
  } else if (plan.th > 1.9) {
    act(gk, 'catch', plan.react);
    gk.h = Math.min(0.5, tau * 1.5);
  } else act(gk, 'set', plan.react);
}

/**
 * A parry's direction (R-2, Claude 2026-11-16, studio overhaul soccer-1). `outLo`..`outHi`: the
 * share pushed out wide (away from the goal line) rather than back into the middle, by HAN; only a
 * ball parried from outside ±(GHALF − `postIn`) m goes on round the post; a keeper with HAN under
 * `fumbleHan` may knock it back across his six-yard box. The HAN fit itself is soccer-4's.
 */
export const PARRY = { outLo: 0.5, outHi: 0.85, postIn: 0.72, fumbleHan: 55 };

/** The ball reaches the keeper's line during a shot: does he get to it? */
function keeperSave(a: Attack, gk: Body, prev: Pt & { h: number }) {
  const b = a.ball;
  // where the ball passes him: the nearest point of this step's travel (Claude 2026-11-02: it used to
  // be where it crossed his y, wrong for a shot from near the byline that runs across him)
  const ux = b.x - prev.x;
  const uy = b.y - prev.y;
  const k = clamp(((gk.x - prev.x) * ux + (gk.y - prev.y) * uy) / Math.max(1e-9, ux * ux + uy * uy), 0, 1);
  const bx = prev.x + ux * k;
  const by = prev.y + uy * k;
  const bh = prev.h + (b.h - prev.h) * k;
  if (Math.abs(bx - GX) > GHALF + 1.6 || bh > GH + 0.6) return false;
  const plan = a.gkPlan;
  const diving = gk.act === 'dive';
  const arm = gkArm(gk.p);
  // close in (struck within 9 m of him) he spreads himself, big, rather than diving (Claude
  // 2026-11-02): a one-on-one he's come out for isn't an open goal either side of him
  const o = a.path?.[0];
  const spread = !diving && !!o && Math.hypot(o.x - gk.x, o.y - gk.y) < KEEP.spreadIn && a.lastShot?.kind !== 'pen';
  const ax = diving ? arm + 0.15 : spread ? lerp(KEEP.spread[0], KEEP.spread[1], rt(gk.p.a.DIV)) : 0.9;
  const cy = diving ? clamp(plan?.th ?? 0.8, 0.35, 1.7) : spread ? 0.75 : 1.2;
  const ay = diving ? 0.9 : spread ? 1.1 : 1.4;
  // he had no time to move at all: only what comes at him
  const dx = (Math.sign(bx - gk.x) || 1) * Math.hypot(bx - gk.x, by - gk.y);
  const q = Math.sqrt((dx / ax) ** 2 + ((bh - cy) / ay) ** 2);
  if (q > 1) return false;
  const margin = 1 - q;
  const speed = Math.hypot(b.vx, b.vy, b.vh);
  if (margin < 0.12 && a.rand() > 0.45 + margin * 4) return false;
  const stretch = Math.min(1, Math.abs(dx) / (ax + 0.01));
  const held = margin >= 0.12 && a.rand() < gkCatch(gk.p, speed, stretch, bh > 1.8);
  b.curl = 0;
  if (a.lastShot) a.lastShot.cross = null;
  if (held) {
    b.owner = gk.id;
    b.last = gk.id;
    b.vx = b.vy = b.vh = 0;
    b.flight = null;
    b.x = gk.x;
    b.y = gk.y;
    b.h = Math.max(0.6, bh);
    a.path = null;
    a.events.push('save-catch');
    endAttack(a, 'S', 'SAVED · HELD BY ' + gk.p.tag);
    return true;
  }
  // a penalty saved is over (no rebounds in a shootout, none in the match either)
  if (a.lastShot?.kind === 'pen') {
    b.vx = -b.vx * 0.2 + (a.rand() - 0.5) * 6;
    b.vy = -Math.abs(b.vy) * 0.25;
    b.vh = 1.5;
    b.last = gk.id;
    b.flight = { kind: 'parry', from: gk.id, to: null, at: a.t };
    a.events.push('save-parry');
    endAttack(a, 'S', 'SAVED BY ' + gk.p.tag);
    return true;
  }
  // parried (R-2, Claude 2026-11-16): pushed away from the goal line, toward the side he went (the
  // side away from the middle of the goal, unless his hands are poor: HAN under PARRY.fumbleHan can
  // knock it back across the six-yard box). Only one parried from outside ±(GHALF − PARRY.postIn)
  // goes on round the post (a corner). Before, 45% went "out" toward the line from anywhere across
  // the goal, and 14.3% of all goals were parries straight into his own net.
  const body = Math.sign(dx) || (a.rand() < 0.5 ? -1 : 1);
  const wide = Math.sign(bx - GX) || body;
  const han = gk.p.a.HAN;
  const away = Number.isFinite(han) && han < PARRY.fumbleHan ? body : wide;
  const out = a.rand() < clamp(lerp(PARRY.outLo, PARRY.outHi, rt(han)), PARRY.outLo, PARRY.outHi);
  const sp = speed * lerp(0.25, 0.45, a.rand());
  const roundPost = out && Math.abs(bx - GX) > GHALF - PARRY.postIn;
  const dir = !out ? norm(away * (0.3 + a.rand() * 0.8), -1) : roundPost ? norm(wide * 0.9, 0.45) : norm(away * 0.9, -0.35);
  b.x = bx;
  b.y = gk.y - 0.2;
  b.h = bh;
  b.vx = dir.x * sp;
  b.vy = dir.y * sp;
  b.vh = 1 + a.rand() * 3;
  b.last = gk.id;
  b.flight = { kind: 'parry', from: gk.id, to: null, at: a.t };
  setPath(a, tracePath(b));
  a.offIds = [];
  a.events.push('save-parry');
  return true;
}

/* ---------- helpers for the brains ---------- */

export function nearestDefender(a: Attack, q: Pt, gk = false): { b: Body | null; d: number } {
  let best: Body | null = null;
  let d = Infinity;
  for (const b of a.bodies) {
    if (b.side !== 'D' || a.t < b.stunUntil || (!gk && b.role === 'gk')) continue;
    const e = dist(b, q);
    if (e < d) {
      d = e;
      best = b;
    }
  }
  return { b: best, d };
}

function setPath(a: Attack, path: PathPt[]) {
  a.path = path;
  a.pathAt = a.t;
}

/** The first point still ahead on the ball's path he can reach in time (and play: under his reach).
 * Its t is seconds from now. */
export function meetPoint(a: Attack, b: Body, maxH = 1.7): PathPt | null {
  const path = a.path;
  if (!path) return null;
  const f = a.ball.flight;
  if (f?.lead && f.to === b.id && f.lead.h <= maxH && f.lead.at >= a.t + 0.08) {
    return { ...f.lead, t: f.lead.at - a.t };
  }
  const sp = topSpeed(b.p) * 0.95;
  const now = a.t - a.pathAt;
  let last: PathPt | null = null;
  for (const q of path) {
    if (q.t < now + 0.03 || (f?.push && f.from === b.id && q.t + a.pathAt < f.at + 0.3)) continue;
    last = q;
    if (q.h > maxH) continue;
    const need = Math.max(0, dist(b, q) - 0.6) / sp;
    if (need <= q.t - now) return { ...q, t: q.t - now };
  }
  return last && last.h <= maxH ? { ...last, t: Math.max(0, last.t - now) } : null;
}

/** A through runner wants the ball over his shoulder. The old earliest-reachable search ran
 * him BACK down the incoming pass, even if the pass itself was perfect. Pick the playable
 * point on its real trajectory nearest the intended lead. Leave late balls and interceptions live. */
function onTheRun(path: PathPt[], spot: Pt, to: Body): PathPt | null {
  const pace = topSpeed(to.p);
  const dir = norm(spot.x - to.x, spot.y - to.y);
  const start = clamp(to.vx * dir.x + to.vy * dir.y, -pace, pace);
  const accel = accelOf(to.p);
  const full = (pace - start) / accel;
  let best: PathPt | null = null;
  let bestScore = Infinity;
  for (const point of path) {
    if (point.h > 1.08 || point.t < 0.15 || point.y >= PL || point.x <= 0 || point.x >= PW) continue;
    const t = Math.min(point.t, full);
    const reach = start * t + accel * t * t * 0.5 + (point.t - t) * pace;
    const miss = Math.max(0, dist(to, point) - reach - 0.62);
    const score = dist(spot, point) + miss * 2;
    if (score < bestScore) {
      bestScore = score;
      best = point;
    }
  }
  return best;
}

function steer(b: Body, tx: number, ty: number, speed: number, dt: number, arrive = true) {
  const dx = tx - b.x;
  const dy = ty - b.y;
  const d = Math.hypot(dx, dy);
  const v = arrive ? Math.min(speed, d * 3) : speed;
  const want = d < 0.05 ? { x: 0, y: 0 } : { x: (dx / d) * v, y: (dy / d) * v };
  accelTo(b, want.x, want.y, dt);
}

function accelTo(b: Body, wx: number, wy: number, dt: number, scale = 1) {
  const acc = accelOf(b.p) * scale;
  const dvx = wx - b.vx;
  const dvy = wy - b.vy;
  const dl = Math.hypot(dvx, dvy);
  const braking = Math.hypot(wx, wy) < 0.3;
  const k = Math.min(1, ((braking ? acc * 1.6 : acc) * dt) / Math.max(1e-6, dl));
  b.vx += dvx * k;
  b.vy += dvy * k;
}

/* ---------- the step ---------- */

/**
 * Advance the attack by dt. `stick` is the controlled attacker's run (a field vector, length ≤ 1;
 * {0,0} stands still). null lets the brain move him (the autopilot, or an assisted run onto a pass).
 */
export function step(a: Attack, dt: number, stick: Pt | null) {
  if (a.phase !== 'live' || a.end) return;
  a.t += dt;
  const t = a.t;
  const ball = a.ball;
  const queued = a.oneTouch;
  if (queued && (queued.expires < t || queued.flightAt !== ball.flight?.at || queued.by !== a.ctrl || queued.by !== ball.flight?.to)) a.oneTouch = undefined;
  const flick = a.touchCut;
  if (flick) {
    const f = ball.flight;
    if (!f || flick.expires < t || flick.flightAt !== f.at || flick.by !== a.ctrl || flick.by !== f.to ||
      (f.kind !== 'ground' && f.kind !== 'through')) a.touchCut = undefined;
  }
  // Both a held and an already released first-time strike belong to one pass.
  // An interception, deflection or heavy touch cancels it before the next release.
  const first = a.first ?? (a.meter?.first ? a.meter : null);
  if (first && (first.by !== a.ctrl || first.by !== ball.flight?.to || first.flightAt !== ball.flight.at)) {
    a.first = null;
    a.meter = null;
  }
  if (a.cut && (a.t > a.cut.at + 0.31 || ball.owner !== a.cut.by || a.ctrl !== a.cut.by)) a.cut = undefined;
  // the attack's clock: it holds for a set piece, a shot being struck and a shot or parry on its way,
  // and runs again once the ball is slower than DEAD.speed (a dying shot doesn't stop time: R-1)
  const onItsWay = !!ball.flight && (ball.flight.kind === 'shot' || ball.flight.kind === 'parry') && Math.hypot(ball.vx, ball.vy, ball.vh) >= DEAD.speed;
  if (!a.setPiece && !a.strike && !onItsWay) a.used += dt;

  // the kick or strike lands on the ball
  if (a.kick && t >= a.kick.at) launchPass(a);
  if (a.strike && t >= a.strike.at) launchShot(a);

  // stamina: sprinting drains it, jogging brings it back
  const c = ctrlOf(a);
  if (a.chase) {
    const changed = !stick || (Math.hypot(stick.x, stick.y) > 0.3 && dist(stick, a.chase.stick) > 0.5);
    if (changed || t > a.chase.until || a.chase.flightAt !== ball.flight?.at || !canChase(a)) a.chase = undefined;
  }
  const moving = stick ? Math.hypot(stick.x, stick.y) > 0.15 : Math.hypot(c.vx, c.vy) > 2;
  const sprint = a.stamina > 0.05 && (!!a.chase || (a.sprinting && moving));
  a.stamina = clamp(a.stamina + (sprint ? -0.2 : 0.09) * dt, 0, 1);

  // the meter held too long: it goes anyway (and goes over)
  if (a.meter && t - a.meter.t0 > METER * 1.3) releaseShoot(a, null);
  // aim assist follows the keeper while SHOOT is held (it keeps its side unless the other opens up)
  if (a.meter) a.meter.assist = assistAim(a, ctrlOf(a), a.meter.assist);

  const owner = ownerOf(a);
  refreshPress(a, owner);
  if (owner && !a.kick && !a.strike && !a.meter && a.t >= (a.scanAt ?? 0)) scanForRun(a, owner);
  for (const b of a.bodies) {
    if (t < b.stunUntil) {
      b.vx *= Math.pow(0.04, dt);
      b.vy *= Math.pow(0.04, dt);
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      continue;
    }
    const manual = b.role === 'def' && b.id === a.defense?.id ? a.defense : undefined;
    const divingIn = manual?.action === 'tackle';
    if ((b.act === 'tackle' && !divingIn) || b.act === 'down' || b.act === 'dive' ||
        ((b.act === 'kick' || b.act === 'header') && t - b.actAt > 0.37)) act(b, 'idle', t);
    if (b.role === 'gk' && a.setPiece?.kind === 'freekick' && a.defense?.id === b.id && a.defense.run) {
      const aim = clamp(b.x + a.defense.run.x, GX - GHALF + 0.35, GX + GHALF - 0.35);
      steer(b, aim, b.y, KEEP.shuffle, dt);
    } else if (b.role === 'gk') keeper(a, b, dt);
    else if (manual?.run) {
      // A live user command overrides just this defender's steering. Momentum,
      // contact, boundaries and speed still come from the same pitch and card.
      const speed = topSpeed(b.p);
      accelTo(b, manual.run.x * speed, manual.run.y * speed, dt, divingIn ? 1.45 : 1);
      if (divingIn) act(b, 'tackle', t);
      else if (manual.action === 'clear' && ball.h > 0.9 && dist(b, ball) < 2.8 && ball.vh < 0)
        act(b, 'header', t);
    } else if (b.side === 'D') defend(a, b, dt);
    else if (b.id === a.ctrl && a.chase) chaseBall(a, b, dt);
    else if (b.id === a.ctrl && stick && !receiving(a, b)) human(a, b, stick, sprint, dt);
    else attackOffBall(a, b, dt, b.id === a.ctrl ? sprint : false);
    // nobody leaves the pitch by much (the touchline, the goal line)
    b.x = clamp(b.x + b.vx * dt, -1.5, PW + 1.5);
    b.y = clamp(b.y + b.vy * dt, 30, PL + 1.2);
    const v = Math.hypot(b.vx, b.vy);
    if (manual?.run && !divingIn && v < 4.5 && dist(b, ball) < 7) {
      // Short lateral steps are a jockey. Face the carrier to shuffle or
      // backpedal, then turn into the sprint when chasing a runner.
      const face = norm(ball.x - b.x, ball.y - b.y);
      b.fx = face.x;
      b.fy = face.y;
    } else if (v > 0.4) {
      b.fx = b.vx / v;
      b.fy = b.vy / v;
    }
    if (b.act === 'idle' || b.act === 'run' || b.act === 'dribble') act(b, ball.owner === b.id ? 'dribble' : v > 1.2 ? 'run' : 'idle', t);
  }
  separate(a);

  // the ball at his feet, or free
  const prev = { x: ball.x, y: ball.y, h: ball.h };
  if (owner && ball.owner === owner.id) {
    const f = facingOf(owner);
    const v = Math.hypot(owner.vx, owner.vy);
    // Each stride sends the ball out in front before the next foot catches up. At a
    // sprint that longer touch can be poked away. A close turn keeps it under the body.
    const control = agility(owner.p);
    const pace = Math.min(1, v / topSpeed(owner.p));
    const stride = 1.4 + 0.95 * pace + 0.35 * (1 - control);
    owner.carried = (owner.carried ?? 0) + v * dt;
    const phase = (owner.carried * Math.PI) / stride;
    const extra = sprint && owner.id === a.ctrl ? 0.23 : 0;
    const sweep = (0.11 + 0.07 * (1 - control)) * Math.sin(phase) * pace;
    const touch = 0.31 + pace * (0.28 + 0.13 * (1 - control) + extra + Math.sin(phase * 2) * (0.1 + extra * 0.36));
    ball.x = owner.x + f.x * touch - f.y * sweep;
    ball.y = owner.y + f.y * touch + f.x * sweep;
    ball.h = owner.role === 'gk' ? 0.9 : 0;
    ball.vx = owner.vx;
    ball.vy = owner.vy;
    ball.vh = 0;
    if (owner.side === 'A' && prev.y < PL && ball.y >= PL) {
      // A carried ball used to get stuck behind the net until the clock ran out.
      // Apply the same posts and line as any other live ball.
      ball.owner = null;
      a.kick = null;
      a.strike = null;
      a.shotBy = owner.id;
      duringFlight(a, prev);
    } else if (owner.side === 'A') tackles(a, owner);
  } else if (ball.owner === null && a.kick?.kind === 'throw') {
    // a quick throw-in: the thrower holds it over his head until it goes
    const th = a.bodies[a.kick.by];
    ball.x = clamp(th.x, 0, PW);
    ball.y = th.y;
    ball.h = THROW.hold;
    ball.vx = ball.vy = ball.vh = 0;
  } else if (ball.owner === null) {
    stepBall(ball, dt);
    // it came down hard enough to bounce (stepBall turned it back up): a sound for the renderer, and
    // the count the dead-shot rule reads
    if (ball.h === 0 && ball.vh > 0) {
      a.events.push('bounce');
      if (ball.flight) ball.flight.bounces = (ball.flight.bounces ?? 0) + 1;
    }
    duringFlight(a, prev);
    if (!a.end) deadShot(a);
    // keep the predicted path fresh (a ball still running past its end, a bounce off a body)
    if (!a.end && ball.owner === null && a.t - a.pathAt > 0.5 && ball.flight?.kind !== 'shot') setPath(a, tracePath(ball));
  }
  if (a.end) return;
  if (ball.owner === null && !a.strike && !a.kick) contact(a, stick);
  if (a.chase && (ball.owner !== null || a.chase.flightAt !== ball.flight?.at)) a.chase = undefined;
  if (a.end) return;
  if (ball.x < -0.2 || ball.x > PW + 0.2) {
    overTheTouchline(a);
    return;
  }
  // the clock (a shot in the air finishes first)
  const flying = a.strike || (ball.flight && (ball.flight.kind === 'shot' || ball.flight.kind === 'parry') && Math.hypot(ball.vx, ball.vy) > 2);
  if (a.used >= a.clock && !flying && !a.kick && !(a.meter && t - a.meter.t0 < a.meter.top + 0.08)) endAttack(a, 'T', 'TIME UP');
  // a hard stop: nothing (an idle set piece, a ball stuck between bodies) runs an attack forever
  else if (t > a.clock * 3 + 30) endAttack(a, 'T', 'TIME UP');
}

/** Stay on the pass while the user prepares the next turn or return ball. */
function receiving(a: Attack, b: Body): boolean {
  if (a.kick && a.kick.to === b.id && a.kick.by !== b.id) return true;
  const f = a.ball.flight;
  return !!f && a.ball.owner === null && f.to === b.id && f.kind !== 'shot' && f.kind !== 'clear' && f.kind !== 'parry';
}

/** A teammate who runs onto a long touch is subject to the same offside
 * line as the target of an ordinary pass. */
function offsideOnKick(a: Attack, by: Body): number[] {
  const line = Math.max(PL / 2, offsideLine(a) + 0.15, a.ball.y);
  return a.bodies.filter(q => q.side === 'A' && q.id !== by.id && q.y > line).map(q => q.id);
}

function launchPass(a: Attack) {
  const k = a.kick!;
  a.kick = null;
  const b = a.ball;
  const by = a.bodies[k.by];
  b.owner = null;
  b.last = by.id;
  b.vx = k.vx;
  b.vy = k.vy;
  b.vh = k.vh;
  b.curl = k.curl;
  b.flight = { kind: k.kind, from: by.id, to: k.to, at: a.t };
  by.passKind = k.loftedThrough ? 'loftedThrough' : k.kind;
  // offside is judged now: who's past the second-last defender and the ball, in their half (never
  // from a throw-in)
  const exempt = k.kind === 'throw' || a.setPiece?.kind === 'corner';
  a.offIds = exempt ? [] : offsideOnKick(a, by);
  setPath(a, tracePath(b, 4));
  if (k.lead && k.to !== null && a.path) {
    const dest = onTheRun(a.path, k.lead, a.bodies[k.to]);
    if (dest) b.flight.lead = { x: dest.x, y: dest.y, h: dest.h, v: dest.v, at: a.t + dest.t };
  }
  if (a.setPiece) {
    a.setPiece = null;
    a.taker = null;
    for (const q of a.bodies) if (q.act === 'wall') act(q, 'idle', a.t);
  }
  for (const q of a.bodies) {
    q.tried = -1;
    q.commit = Infinity; // the receiver gets his own challenge, not the passer's
  }
  const maxH = k.kind === 'ground' || k.kind === 'through' ? 0.9 : 2.4;
  // a pass into space: it's for whichever teammate gets to it first (he runs onto it)
  if (k.to === null) {
    let bt = Infinity;
    for (const q of a.bodies) {
      if (q.side !== 'A' || q.id === by.id) continue;
      const m = meetPoint(a, q, maxH);
      if (m && m.t < bt) {
        bt = m.t;
        k.to = q.id;
      }
    }
    if (k.to !== null) {
      b.flight.to = k.to;
      a.ctrl = k.to;
    }
  }
  // the defender (if any) who can get to the pass before the man it's for
  const recv = k.to !== null ? a.bodies[k.to] : null;
  if (k.kind === 'ground' && recv && (k.exchange ?? a.sprinting) && by.vy > 1.2 && by.y < PL - 10 && dist(by, recv) < 26) {
    // Play a give-and-go by passing on the sprint. The passer attacks the
    // defender's shoulder while the return ball is still available.
    const side = by.x === recv.x ? (by.x < GX ? 1 : -1) : Math.sign(by.x - recv.x);
    const x = Math.abs(by.x - recv.x) < 6 ? by.x + side * 4.4 : by.x + (recv.x - by.x) * 0.19;
    by.run = { x: clamp(x, 2, PW - 2), y: Math.min(PL - 4.5, by.y + 15) };
    by.runUntil = a.t + 2.2;
    if (k.exchange) a.called = by.id;
    a.scanAt = a.t + 1.75;
    a.events.push('run');
  }
  const theirs = recv ? (meetPoint(a, recv, maxH)?.t ?? 9) : 9;
  a.chaser = null;
  let bestT = theirs - 0.1;
  for (const q of a.bodies) {
    if (q.side !== 'D' || q.role === 'gk' || q.stunUntil > a.t) continue;
    const m = meetPoint(a, q, maxH);
    if (m && m.t + 0.25 < bestT) {
      bestT = m.t + 0.25;
      a.chaser = q.id;
    }
  }
  if (k.kind === 'throw') act(by, 'idle', a.t);
  a.events.push(k.kind === 'cross' || k.kind === 'lofted' ? 'cross' : k.kind === 'throw' ? 'throw' : 'pass');
}

function launchShot(a: Attack) {
  const s = a.strike!;
  a.strike = null;
  const b = a.ball;
  b.owner = null;
  b.last = s.by;
  b.vx = s.vx;
  b.vy = s.vy;
  b.vh = s.vh;
  b.curl = s.curl;
  b.dip = s.dip;
  b.h = Math.max(0.11, b.h);
  b.flight = { kind: 'shot', from: s.by, to: null, at: a.t };
  a.lastShot = s.info;
  setPath(a, tracePath(b, 3));
  a.offIds = [];
  a.first = null;
  const wasPen = a.setPiece?.kind === 'penalty';
  if (a.setPiece) {
    a.setPiece = null;
    a.taker = null;
  }
  for (const q of a.bodies) {
    q.tried = -1;
    q.commit = Infinity;
    // the wall jumps
    if (q.act === 'wall' && !a.defense?.wallJump) {
      q.vh = 2.6;
      q.h = 0.01;
    }
  }
  planKeeper(a);
  if (wasPen && a.gkPlan) a.gkPlan.react = a.t + 0.1;
  a.events.push(s.info.kind === 'header' ? 'header' : 'shot');
}

/** A ball in flight: blocks and interceptions, the keeper, the goal line and the woodwork. */
function duringFlight(a: Attack, prev: Pt & { h: number }) {
  const b = a.ball;
  const f = b.flight;
  // the wall's jump
  for (const q of a.bodies)
    if (q.act === 'wall' && (q.h > 0 || q.vh > 0)) {
      q.h = Math.max(0, q.h + q.vh / 60);
      q.vh -= G / 60;
      if (q.h <= 0) q.vh = 0;
    }
  if (f?.kind === 'shot' || f?.kind === 'parry') {
    // a body in the way: crossing his line within his reach
    for (const q of a.bodies) {
      if (q.side !== 'D' || q.role === 'gk' || q.tried === 1) continue;
      const crossed = (prev.y - q.y) * (b.y - q.y) <= 0;
      if (!crossed || f.kind !== 'shot') continue;
      const k = (q.y - prev.y) / Math.max(1e-6, b.y - prev.y);
      const bx = prev.x + (b.x - prev.x) * k;
      const bh = prev.h + (b.h - prev.h) * k;
      const wall = q.act === 'wall';
      const block = q.id === a.defense?.id && a.defense.action === 'block';
      const reachH = wall ? q.p.ht / 100 + q.h : q.p.ht / 100 - 0.05;
      if (Math.abs(bx - q.x) < (wall ? 0.42 : block ? 0.74 : 0.45) && bh < reachH) {
        q.tried = 1;
        if (a.rand() < Math.min(0.97, blockChance(q.p, wall) + (block ? 0.32 : 0))) {
          b.vx = (a.rand() - 0.5) * 8;
          b.vy = -Math.abs(b.vy) * 0.3;
          b.vh = 2 + a.rand() * 3;
          b.last = q.id;
          b.flight = { kind: 'clear', from: q.id, to: null, at: a.t };
          a.events.push('block');
          endAttack(a, 'B', 'BLOCKED BY ' + q.p.tag);
          return;
        }
      }
    }
    const gk = keeperOf(a);
    if (f.kind === 'shot') {
      keeperInFlight(a, gk);
      // the ball passes him (its travel this step goes by his position along its line)
      const ux = b.x - prev.x;
      const uy = b.y - prev.y;
      const passes = (gk.x - prev.x) * ux + (gk.y - prev.y) * uy >= 0 && (gk.x - b.x) * ux + (gk.y - b.y) * uy <= 0;
      if (passes && gk.tried !== 1) {
        gk.tried = 1;
        if (keeperSave(a, gk, prev)) return;
      }
    }
  }
  // the goal line
  if (prev.y < PL && b.y >= PL) {
    const k = (PL - prev.y) / Math.max(1e-6, b.y - prev.y);
    const x = prev.x + (b.x - prev.x) * k;
    const h = prev.h + (b.h - prev.h) * k;
    if (a.lastShot && f?.kind === 'shot') a.lastShot.cross = { x, h };
    const inside = Math.abs(x - GX) < GHALF - BALL_R && h < GH - BALL_R;
    const post = Math.abs(Math.abs(x - GX) - GHALF) < BALL_R + 0.06 && h < GH + 0.06;
    const bar = Math.abs(h - GH) < BALL_R + 0.06 && Math.abs(x - GX) < GHALF + 0.06;
    if (inside) {
      if (f?.push) a.shotBy = f.from;
      a.events.push('goal');
      b.flight = { kind: f?.kind ?? 'shot', from: f?.from ?? b.last ?? 0, to: null, at: a.t };
      endAttack(a, 'G', 'GOAL');
      return;
    }
    if (post || bar) {
      // off the woodwork: back into play
      b.y = PL - 0.05;
      b.vy = -Math.abs(b.vy) * 0.55;
      b.vx += (a.rand() - 0.5) * 5;
      if (bar) b.vh = -Math.abs(b.vh) * 0.4 - 1;
      a.events.push(post ? 'post' : 'bar');
      setPath(a, tracePath(b));
      b.flight = { kind: 'parry', from: b.last ?? 0, to: null, at: a.t };
      return;
    }
    const last = b.last !== null ? a.bodies[b.last] : null;
    // over the byline off a defender or the keeper: a corner, played in this attack (R-2)
    if (last && last.side === 'D' && (a.restarts ?? 0) < RESTARTS.max) {
      setPieceAfterOut(a, 'corner', x < GX ? 1 : -1);
      return;
    }
    // (out of restarts) the keeper's touch last (a parry, or one that died and rolled on) is his save
    if ((f?.kind === 'parry' || f?.kind === 'clear') && last?.role === 'gk') endAttack(a, 'S', 'SAVED · TURNED ROUND');
    else if (last && last.side === 'D') endAttack(a, 'B', 'DEFLECTED OUT');
    // off an attacker: their goal kick
    else endAttack(a, 'W', f?.kind === 'shot' ? (h > GH ? 'OVER THE BAR · GOAL KICK' : 'WIDE · GOAL KICK') : 'GOAL KICK');
    return;
  }
}

/**
 * When a shot or a parry has died (R-1, Claude 2026-11-10, studio overhaul soccer-1): rolling slower
 * than `speed` (m/s, along the grass) below `h` (m), or bounced `bounces` times. Until then a shot is
 * the keeper's and the blockers' business (nobody else may touch it), and a shot or a parry still
 * moving at `speed` or more holds the attack's clock.
 */
export const DEAD = { speed: 3, h: 0.3, bounces: 2 };

/**
 * A shot or parry that has died short is a loose ball again (a clearance from whoever touched it
 * last): anyone can play it, the keeper stops waiting on his read of it, and the clock runs. Before
 * this, a weak shot or header that stopped short of the line stayed a "shot" nobody could touch and
 * the attack hung until its 120 s hard stop (25 in 3,000 real-squad attacks, the 2026-11-09 audit).
 */
function deadShot(a: Attack) {
  const b = a.ball;
  const f = b.flight;
  if (b.owner !== null || !f || (f.kind !== 'shot' && f.kind !== 'parry')) return;
  const slow = Math.hypot(b.vx, b.vy) < DEAD.speed && b.h < DEAD.h;
  if (!slow && (f.bounces ?? 0) < DEAD.bounces) return;
  b.flight = { kind: 'clear', from: b.last ?? f.from, to: null, at: a.t };
  a.gkPlan = null;
  setPath(a, tracePath(b));
  a.events.push('shot-dead');
}

/** Who gets to a free ball: a pass arriving, a loose ball, a rebound. */
function contact(a: Attack, stick: Pt | null) {
  const b = a.ball;
  const f = b.flight;
  // a shot in the air is the keeper's and the blockers' business (duringFlight)
  if (f?.kind === 'shot') return;
  const speed = Math.hypot(b.vx, b.vy);
  // Only the closest few players can reach the ball. Most flight frames
  // have no candidates, avoiding a full sort of the team on every tick.
  const cands: { q: Body; d: number }[] = [];
  for (const q of a.bodies) {
    if (a.t < q.stunUntil || q.act === 'wall' || (f && q.id === f.from && a.t - f.at < 0.3)) continue;
    const dx = q.x - b.x;
    const dy = q.y - b.y;
    if (dx * dx + dy * dy <= 2) cands.push({ q, d: Math.hypot(dx, dy) });
  }
  if (cands.length > 1) cands.sort((x, y) => x.d - y.d);
  for (const { q, d } of cands) {
    if (q.role === 'gk') {
      const reach = q.h > 0.1 ? 1.4 : 1.15;
      if (d > reach || b.h > 2.55) continue;
      if (Math.abs(q.x - GX) > 22 || q.y < PL - 18) continue;
      b.owner = q.id;
      b.last = q.id;
      b.flight = null;
      a.path = null;
      a.events.push('claim');
      endAttack(a, 'S', f?.kind === 'cross' || f?.kind === 'lofted' ? 'KEEPER CLAIMS' : 'KEEPER COLLECTS');
      return;
    }
    if (q.side === 'D') {
      const clearing = q.id === a.defense?.id && a.defense.action === 'clear';
      const reach = interceptReach(q.p) + (clearing ? 0.24 : 0);
      const high = b.h > 0.9;
      if (d > reach || b.h > (high ? jumpReach(q.p) : 0.9) || (high && b.vh > 0)) continue;
      if (f && f.kind !== 'clear' && q.tried === 0) continue;
      const loose = !f || speed < 3;
      if (!loose && q.tried === -1) {
        q.tried = 0;
        // the man pressing the passer: the pass is played around him, mostly
        const atFoot = a.t - f.at < 0.2 ? 0.22 : 1;
        const chance = interceptChance(q.p, speed, a.defIQ) * atFoot * (high ? (f.kind === 'cross' ? 0.5 : 0.6) : 1);
        if (a.rand() >= Math.min(0.98, chance + (clearing ? 0.31 * atFoot : 0))) continue;
      }
      b.owner = q.id;
      b.last = q.id;
      b.flight = null;
      a.path = null;
      if (clearing) {
        // Let a won challenge continue into the whistle animation.
        act(q, high ? 'header' : 'kick', a.t);
        b.owner = null;
        b.vx = q.x < GX ? -5 : 5;
        b.vy = high ? -8 : -13;
        b.vh = high ? 2 : 3.5;
        b.curl = b.dip = 0;
        b.flight = { kind: 'clear', from: q.id, to: null, at: a.t };
      }
      a.events.push(b.h > 0.9 ? 'header-clear' : 'intercept');
      endAttack(a, 'L', loose ? 'CLEARED BY ' + q.p.tag : b.h > 0.9 ? 'HEADED CLEAR' : 'INTERCEPTED BY ' + q.p.tag);
      return;
    }
    // a teammate it isn't for lets a pass that's still moving run on to the man it is for (Claude
    // 2026-11-02: a cross used to stop at the first head on its line)
    if (f && f.to !== null && f.to !== q.id && f.kind !== 'clear' && f.kind !== 'parry' && speed > 7 && a.bodies[f.to]?.side === 'A') continue;
    // an attacker: in reach, at a height he can play
    const air = b.h > 1.0;
    // A slow ground pass can roll just past the receiver as he plants to
    // control it. Give him a toe's reach to hook it back before a long chase.
    const slipping =
      f?.kind === 'ground' && f.to === q.id && speed < 12 && b.h < 0.25 &&
      (b.vx - q.vx) * (b.x - q.x) + (b.vy - q.vy) * (b.y - q.y) > 0;
    const control = slipping ? 0.8 + 0.2 * rt(q.p.a.DRI) : 0.8;
    if (d > (air ? 0.95 : control) || b.h > (air ? jumpReach(q.p) : 1.0)) continue;
    // in the air, a defender close by goes up with him
    if (air) {
      const rival = nearestDefender(a, q);
      if (rival.b && rival.d < (f?.kind === 'cross' ? (cornerPlay(a) ? SP_TUNE.cornerMark : 1.5) : 0.9)) {
        const reach = clamp(jumpReach(q.p) - jumpReach(rival.b.p), -0.4, 0.4);
        const headStart = clamp(dist(rival.b, b) - d, -0.85, 0.85);
        const att = rt(q.p.a.PHY) + 0.15 * rt(q.p.a.SHO) + 0.27 * reach + 0.105 * headStart;
        const def = rt(rival.b.p.a.PHY) * 0.7 + rt(rival.b.p.a.DEF) * 0.45 + 0.06 * a.defIQ;
        // a corner: the box is marked man for man, so the defenders win more of them
        const clearance = rival.b.id === a.defense?.id && a.defense.action === 'clear';
        const base = (cornerPlay(a) ? SP_TUNE.cornerDuel : 0.42) + (clearance ? 0.2 : 0);
        if (a.rand() < clamp(base + (def - att) * 0.8, 0.15, 0.85)) {
          b.owner = null;
          b.last = rival.b.id;
          b.vx = (a.rand() - 0.5) * 9;
          b.vy = -6 - a.rand() * 4;
          b.vh = 3;
          b.flight = { kind: 'clear', from: rival.b.id, to: null, at: a.t };
          act(rival.b, 'header', a.t);
          a.events.push('header-clear');
          endAttack(a, 'L', 'WON IN THE AIR BY ' + rival.b.p.tag);
          return;
        }
      }
    }
    if (f && a.offIds.includes(q.id) && f.from !== q.id) {
      a.events.push('offside');
      endAttack(a, 'O', 'OFFSIDE · ' + q.p.tag);
      return;
    }
    // a first-time hit: SHOOT was let go (or is held) as it came
    const latePress = a.meter?.first && a.t - a.meter.t0 < a.meter.top - 0.135 && !air && !cornerPlay(a);
    const firstGo = q.id === a.ctrl && !latePress && (a.first || a.meter?.first);
    if (firstGo) {
      let fs = a.first;
      if (!fs && a.meter) {
        const m = a.meter;
        const held = a.t - m.t0;
        fs = { by: q.id, flightAt: m.flightAt!, off: held - m.top, greened: Math.abs(held - m.top) <= m.green, power: clamp(held / m.top, 0.3, 1.35), aim: m.aim ?? null, green: m.green };
        a.release = { at: a.t, off: fs.off, green: m.green, top: m.top };
        a.events.push(fs.greened ? 'release-green' : 'release');
        a.meter = null;
      }
      a.first = null;
      if (fs) {
        b.vx *= 0.2;
        b.vy *= 0.2;
        b.owner = null;
        strikeShot(a, q, fs.off, fs.greened, fs.power, fs.aim, fs.green, b.h > 1.2, !fs.aim);
        b.flight = { kind: 'shot', from: q.id, to: null, at: a.t };
        b.vx = 0;
        b.vy = 0;
        b.vh = 0;
        b.h = Math.min(b.h, jumpReach(q.p));
        return;
      }
    }
    const queued = a.oneTouch;
    a.oneTouch = undefined;
    const flick = a.touchCut;
    a.touchCut = undefined;
    if (q.id !== a.ctrl) {
      a.first = null;
      if (a.meter?.first) cancelShoot(a);
    }
    // a hard ball is harder to kill: a poor first touch lets it run
    if (speed > 15 && a.rand() > lerp(0.55, 0.97, rt(q.p.a.DRI))) {
      const fwd = facingOf(q);
      b.vx = fwd.x * speed * 0.35 + (a.rand() - 0.5) * 3;
      b.vy = fwd.y * speed * 0.35;
      b.vh = 0;
      b.last = q.id;
      b.flight = { kind: 'clear', from: q.id, to: null, at: a.t };
      setPath(a, tracePath(b, 2));
      if (a.meter?.first) cancelShoot(a);
      a.events.push('heavy-touch');
      return;
    }
    if (latePress && a.meter?.first) {
      a.meter.first = false;
      a.meter.flightAt = undefined;
      a.meter.top = TOP;
    }
    b.owner = q.id;
    b.last = q.id;
    b.flight = null;
    b.h = 0;
    b.vh = 0;
    a.path = null;
    a.offIds = [];
    a.ctrl = q.id;
    q.run = null;
    q.carried = 0;
    if (queued && queued.by === q.id && queued.flightAt === f?.at && !air) {
      // A first-time redirect uses the incoming ball's actual contact point. Never
      // pass it forward from a guessed location or on an interception or offside.
      if (playPass(a, queued.kind, queued.dir, true, queued.target, true)) return;
    }
    if (f?.to === q.id && stick && a.passStick !== undefined) openFirstTouch(q, stick, a.passStick, speed);
    a.events.push(air ? 'chest' : 'control');
    // Use the ordinary move only after a clean trap. It spends the same
    // stamina, honours the same recovery time and leaves the ball live.
    if (flick?.by === q.id && flick.flightAt === f?.at && !air) cutWithBall(a, flick.side);
    return;
  }
}

/* ---------- the man on the ball ---------- */

/** Ease into a new direction selected while the ball was coming. Keep momentum on a
 * through ball if the thumb never changed. A hard return ball takes longer to cushion. */
function openFirstTouch(b: Body, stick: Pt, previous: Pt | null, speed: number) {
  const length = Math.min(1, Math.hypot(stick.x, stick.y));
  if (length < 0.22) return;
  const wish = norm(stick.x, stick.y);
  if (previous && previous.x * wish.x + previous.y * wish.y > 0.87) return;
  const change = clamp(1 - b.fx * wish.x - b.fy * wish.y, 0, 2);
  const control = agility(b.p);
  const k = clamp(0.52 + control * 0.33 - change * 0.08 - Math.max(0, speed - 10) * 0.012, 0.3, 0.86);
  const pace = Math.min(topSpeed(b.p) * 0.72, (1.3 + control * 1.9 + Math.hypot(b.vx, b.vy) * 0.34) * length);
  b.vx += (wish.x * pace - b.vx) * k;
  b.vy += (wish.y * pace - b.vy) * k;
  b.fx = wish.x;
  b.fy = wish.y;
}

function human(a: Attack, b: Body, stick: Pt, sprint: boolean, dt: number) {
  const mag = Math.hypot(stick.x, stick.y);
  const owner = a.ball.owner === b.id;
  if (a.setPiece && a.taker === b.id) {
    // over the ball: the stick aims, he doesn't wander off it
    b.vx = 0;
    b.vy = 0;
    return;
  }
  const kicking = b.act === 'kick' && a.t - b.actAt < 0.3;
  let top = topSpeed(b.p) * (sprint ? 1 : JOG) * lerp(0.88, 1, a.stamina);
  if (owner) top *= dribblePace(b.p);
  // winding up a shot slows him a little (0.75 until 2026-11-02, when the stick still aimed; 0.85 until
  // the soccer-2 re-review, which left C4 no margin once stamina drains: 0.87 keeps the raw ratio over
  // 0.85). The autopilot's stick is still while a meter is up, so its matches (golden) don't move.
  if (a.meter) top *= 0.87;
  if (kicking) top *= 0.4;
  if (a.cut?.by === b.id && owner) {
    const age = a.t - a.cut.at;
    const skill = agility(b.p);
    const plant = age < 0.073;
    const target = norm(plant ? -0.65 * a.cut.side : a.cut.side, plant ? 0.54 : 0.28 + 0.42 * stick.y);
    const pace = topSpeed(b.p) * (plant ? 0.42 : 0.69 + skill * 0.2);
    accelTo(b, target.x * pace, target.y * pace, dt, 1.85 + skill * 1.45);
    return;
  }
  const dir = mag > 0.01 ? { x: stick.x / Math.max(1, mag), y: stick.y / Math.max(1, mag) } : { x: 0, y: 0 };
  const v = Math.hypot(b.vx, b.vy);
  // Raise the braking force during a plant, then return to the player's actual
  // acceleration as he drives out of the turn. A long sprint needs more room.
  const cos = v > 0.25 && mag > 0.02 ? (b.vx * stick.x + b.vy * stick.y) / (mag * v) : 1;
  const plant = clamp((0.88 - cos) / 1.32, 0, 1) * clamp(v / 1.5, 0, 1);
  const touch = agility(b.p);
  const launch = clamp(1 - v / 4.5, 0, 1) * (0.1 + 0.24 * touch);
  const brake = mag < 0.1 ? 0.16 + 0.36 * touch : plant * (0.72 + 1.18 * touch) * (sprint ? 0.66 : 1);
  accelTo(b, dir.x * top, dir.y * top, dt, owner ? 1 + brake + launch : 1.1);
}

/** Offer one diagonal run in a free lane. Keeping an outlet behind him gives the
 * carrier two distinct decisions. No formation metadata or extra control is needed. */
function scanForRun(a: Attack, c: Body) {
  a.scanAt = a.t + 0.36;
  if (c.y > PL - 14 || c.fy < -0.35) return;
  const line = offsideLine(a);
  let best = 0.8;
  let runner: Body | undefined;
  let end: Pt | undefined;
  for (const q of a.bodies) {
    if (q.side !== 'A' || q === c || q.stunUntil > a.t) continue;
    if (q.run && (q.runUntil ?? 0) > a.t) return;
    const back = q.slot === 'RB' || q.slot === 'LB' || q.slot === 'RWB' || q.slot === 'LWB';
    const front = /^(LST|RST|ST|LW|RW)$/.test(q.slot);
    const gap = dist(c, q);
    if (!front && !back && !/^(LCM|RCM|CAM|LM|RM)$/.test(q.slot)) continue;
    if (q.y > line - 0.5 || q.y > c.y + 25 || q.y < c.y - (back ? 13 : 4) || gap > 32 || gap < 4) continue;
    const dy = Math.min(PL - 6, q.y + 12 + 3 * rt(q.p.a.PAC));
    const side = Math.sign(q.x - GX) || 1;
    const x = q.x - (q.x - GX) * (back ? 0 : 0.22);
    const width = back ? 1.8 : 4.1;
    for (const offset of [-1, 1]) {
      const spot = { x: clamp(x + offset * side * width, 2.2, PW - 2.2), y: dy };
      if (Math.abs(spot.x - c.x) < 2.4 && q.y < c.y + 6) continue;
      const shoulder = dist(c, spot);
      const lane = Math.min(4.5, laneSpace(a, c, spot));
      const room = Math.min(6, nearestDefender(a, spot).d);
      const score =
        lane * 0.37 +
        room * 0.15 +
        rt(q.p.a.PAC) * 0.52 +
        rt(q.p.a.SHO) * 0.46 -
        shoulder * 0.033 -
        Math.abs(spot.x - GX) * 0.013 +
        (front ? 0.35 : back ? 0.5 : 0.1);
      if (score > best) {
        best = score;
        runner = q;
        end = spot;
      }
    }
  }
  if (runner && end) {
    runner.run = end;
    runner.runUntil = a.t + 1.78;
    a.scanAt = a.t + 1.9;
    a.events.push('run');
  }
}

/** An attacker the stick isn't on: onto a pass, after a loose ball, or into his lane and his runs. */
function attackOffBall(a: Attack, b: Body, dt: number, sprint: boolean) {
  const ball = a.ball;
  const f = ball.flight;
  const top = topSpeed(b.p);
  if (a.setPiece) {
    if (a.taker === b.id) {
      b.vx = 0;
      b.vy = 0;
      return;
    }
    // jostling for the delivery: a few steps around his spot
    const wob = Math.sin(a.t * 1.3 + b.id) * 0.8;
    steer(b, b.home.x + wob, b.home.y + Math.cos(a.t + b.id) * 0.4, 2.5, dt);
    return;
  }
  if (ball.owner === b.id) {
    // the brain owns him (autopilot): it sets his velocity through dribble(); hold course
    return;
  }
  if (a.kick?.to === b.id && a.kick.lead) {
    steer(b, a.kick.lead.x, a.kick.lead.y, top, dt);
    return;
  }
  if (f && f.to === b.id && a.path) {
    const m = meetPoint(a, b, f.kind === 'ground' || f.kind === 'through' ? 1.1 : 2.6);
    if (m) {
      if (f.lead && f.lead.at > a.t + 0.08) {
        const need = dist(b, m) / Math.max(0.05, m.t);
        const minimum = f.kind === 'ground' ? 0 : 0.55 * top;
        steer(b, m.x, m.y, clamp(need * 1.04, minimum, top), dt, false);
      } else steer(b, m.x, m.y, top * (sprint || dist(b, m) > 4 ? 1 : 0.9), dt);
      return;
    }
  }
  if (ball.owner === null && f?.kind !== 'shot' && (!f || f.kind === 'clear' || f.kind === 'parry' || Math.hypot(ball.vx, ball.vy) < 6)) {
    // the nearest two go for a loose ball
    const dd = (b.x - ball.x) ** 2 + (b.y - ball.y) ** 2;
    let closer = 0;
    for (const q of a.bodies) {
      // A brief stumble on a glancing tackle shouldn't switch the user's stick
      // to a distant teammate if the dribbler can still win the ball back.
      if (q === b || q.side !== 'A' || (q.id !== a.ctrl && a.t < q.stunUntil)) continue;
      const qq = (q.x - ball.x) ** 2 + (q.y - ball.y) ** 2;
      if (qq < dd || (qq === dd && q.id < b.id)) closer++;
      if (closer === 2) break;
    }
    if (closer < 2) {
      const m = a.path ? meetPoint(a, b, 1.8) : null;
      steer(b, m?.x ?? ball.x, m?.y ?? ball.y, top, dt);
      if (closer === 0 && b.id !== a.ctrl) a.ctrl = b.id;
      return;
    }
  }
  // his run in behind
  const line = Math.max(ball.y, offsideLine(a));
  if (b.run) {
    if (dist(b, b.run) < 1.2 || a.t > (b.runUntil ?? 0) || b.run.y > PL - 2 || f?.kind === 'shot') {
      b.run = null;
      if (a.called === b.id) a.called = undefined;
    } else {
      // Curve along the line until the ball leaves the passer's foot. The
      // onside check remains at launch. A late pass can still be offside.
      const brake = Math.max(0, b.vy) ** 2 / (2 * accelOf(b.p));
      const check = line - 0.52 - brake * 0.74;
      steer(b, b.run.x, Math.min(b.run.y, check), top, dt);
      return;
    }
  }
  const owner = ownerOf(a);
  const bx = owner ? owner.x : ball.x;
  const by = owner ? owner.y : ball.y;
  const slot = b.slot;
  const wide = slot === 'LW' || slot === 'RW' || slot === 'LB' || slot === 'RB';
  const isFwd = slot === 'LW' || slot === 'RW' || slot === 'ST' || slot.startsWith('BX');
  const lane = b.home.x;
  let tx: number;
  let ty: number;
  if (slot === 'LST' || slot === 'RST') {
    // Two forwards split the centre-backs, then attack different posts.
    // The near striker checks out for a low ball, the far one goes deep.
    const flank = slot === 'LST' ? -1 : 1;
    const near = flank * (bx - GX) > 0;
    const box = by > PL - 28;
    tx = GX + flank * (box ? 5 : 7.8) + (bx - GX) * (box ? 0.08 : 0.17);
    ty = box ? PL - (near ? 11.6 : 7.5) : by + (near ? 13.5 : 17);
  } else if (slot === 'LWB' || slot === 'RWB' || slot === 'LM' || slot === 'RM') {
    // Stay available for a switch instead of becoming a third striker.
    const flank = slot.startsWith('L') ? -1 : 1;
    const wingBack = slot.endsWith('WB');
    const near = flank * (bx - GX) > 0;
    tx = GX + flank * (wingBack ? 27 : near ? 24 : 21);
    ty = Math.min(line - 2, PL - (wingBack ? 15 : 11), by + (near ? 7 : 4));
  } else if (slot === 'CAM') {
    // Find a pocket between the lines and trail the striker for a cutback.
    tx = GX + clamp((bx - GX) * 0.37, -9, 9);
    ty = Math.min(line - 4, by + 8, PL - 16);
  } else if (slot === 'LDM' || slot === 'RDM') {
    // Stagger the double pivot, leaving a safe short outlet and a switch.
    const flank = slot === 'LDM' ? -1 : 1;
    const near = flank * (bx - GX) > 0;
    tx = GX + flank * 8.5 + clamp((bx - GX) * 0.38, -9, 9);
    ty = Math.min(line - 7, by - (near ? 6 : 9.5), PL - 22);
  } else if (by > PL - 26 && isFwd) {
    // the ball's near the box: attack the near post, the far post, the spot
    const near = bx < GX ? -1 : 1;
    const role = slot === 'ST' ? 0 : (lane < GX ? -1 : 1) * near;
    tx = GX + (role === 0 ? near * 1.5 : role > 0 ? near * 6.7 : -near * 5.5);
    ty = PL - (role === 0 ? 7 : role > 0 ? 11.5 : 8.2);
    if (Math.abs(bx - GX) < 12) {
      tx = slot === 'ST' ? GX + (bx < GX ? 4 : -4) : lane < GX ? GX - 9 : GX + 9;
      ty = Math.min(PL - 10, line - 0.7);
    }
  } else if (isFwd) {
    tx = wide ? lane : GX + (bx - GX) * 0.25;
    ty = Math.min(line - 0.8, by + 16);
  } else if (wide) {
    tx = lane;
    ty = Math.min(line - 3, by + 4);
  } else {
    // The holder sits behind the move. An advanced midfielder moves diagonally
    // into the half-space and trails the winger for a cutback at the box.
    const side = lane < GX ? -1 : 1;
    const ballSide = bx < GX ? -1 : 1;
    if (slot === 'CM' || slot === 'CDM') {
      tx = clamp(GX + (bx - GX) * 0.56, 8, PW - 8);
      ty = Math.min(line - 6, by - 8);
    } else if (side === ballSide && Math.abs(GX - bx) > 10) {
      tx = GX + side * Math.min(10, Math.abs(GX - bx) * 0.5);
      ty = Math.min(line - 3, by - 1.7, PL - 14);
    } else {
      tx = clamp(bx + side * 11.6, 8, PW - 8);
      ty = Math.min(line - 3, by + (Math.abs(bx-GX) < 10 ? 2 : -4));
    }
  }
  // keep onside unless running
  ty = Math.min(ty, line - 0.4);
  // spread out from teammates
  for (const q of a.bodies) {
    if (q === b || q.side !== 'A') continue;
    const d = dist(q, { x: tx, y: ty });
    if (d < 6) {
      const n = norm(tx - q.x, ty - q.y);
      tx += n.x * (6 - d) * 0.6;
      ty += n.y * (6 - d) * 0.3;
    }
  }
  const recovering = b.y > line + 0.18;
  steer(b, clamp(tx, 2, PW - 2), clamp(Math.min(ty, line - 0.44), 35, PL - 2), top * (sprint || recovering ? 1 : JOG), dt);
}

/** A glancing tackle pushes the ball into the channel. Both players have to
 * recover their balance and chase it. It can also fall to a teammate. */
function poke(a: Attack, c: Body, d: Body) {
  const ball = a.ball;
  const side = (ball.x - d.x) * c.fy - (ball.y - d.y) * c.fx >= 0 ? 1 : -1;
  const direction = norm(c.fx * 0.92 + c.fy * side * 0.56, c.fy * 0.92 - c.fx * side * 0.56);
  const speed = 4.4 + 0.32 * Math.hypot(c.vx, c.vy);
  ball.owner = null;
  ball.last = d.id;
  ball.vx = direction.x * speed;
  ball.vy = direction.y * speed;
  ball.vh = 0.65;
  ball.curl = ball.dip = 0;
  ball.flight = { kind: 'clear', from: d.id, to: null, at: a.t };
  setPath(a, tracePath(ball, 2));
  a.offIds = [];
  a.chaser = null;
  a.meter = null;
  cancelQueued(a);
  for (const q of a.bodies) {
    q.tried = -1;
    q.commit = Infinity;
  }
  c.stunUntil = a.t + 0.21 - 0.09 * agility(c.p);
  c.vx *= 0.72;
  c.vy *= 0.72;
  d.stunUntil = a.t + 0.29;
  d.vx *= 0.55;
  d.vy *= 0.55;
  a.events.push('poke');
}

/** Tackles on the man with the ball: a defender inside 1.2 m gathers, then goes in. */
function tackles(a: Attack, c: Body) {
  const t = a.t;
  if (c.act === 'kick' && t - c.actAt < 0.15) return;
  for (const d of a.bodies) {
    if (d.side !== 'D' || t < d.stunUntil || d.act === 'wall') continue;
    if (d.role === 'gk') {
      // the keeper comes out to smother a one-on-one
      if (dist(d, c) < 1.35 && t >= d.tackleReady) {
        d.tackleReady = t + 1.5;
        if (a.rand() < gkSmother(d.p, c.p) * (1 + 0.1 * a.defIQ)) {
          a.ball.owner = d.id;
          a.ball.last = d.id;
          act(d, 'dive', t);
          a.events.push('smother');
          endAttack(a, 'S', 'SMOTHERED BY ' + d.p.tag);
          return;
        }
        act(d, 'dive', t);
        d.stunUntil = t + 1.1;
        a.events.push('beat');
      }
      continue;
    }
    // The human can jockey without automatically leaving his feet. A
    // challenge cuts out reaction lag but must make genuine ball contact.
    const manual = d.id === a.defense?.id;
    if (manual && a.defense?.action !== 'tackle') {
      d.commit = Infinity;
      continue;
    }
    const e = dist(d, c);
    const reach = dist(d, a.ball);
    const sprinting = a.sprinting && c.id === a.ctrl && a.stamina > 0.05 && Math.hypot(c.vx, c.vy) > 4.8;
    // Read an exposed ball before the carrier collides. A recovering
    // defender must get level to contest it instead of clipping his heels.
    const exposed = sprinting && reach < 1.06 && e > reach + 0.38;
    if (manual ? reach > 1.36 && e > 1.08 : e > 1.2 && !exposed) {
      d.commit = Infinity;
      continue;
    }
    if (t < d.tackleReady) continue;
    if (manual) d.commit = t;
    if (d.commit === Infinity) {
      const read = lerp(0.45, 0.16, rt(d.p.a.DEF)) * (1 - 0.25 * a.defIQ) + a.rand() * 0.2;
      d.commit = t + (exposed ? read * 0.68 : read);
      continue;
    }
    if (t < d.commit) continue;
    d.commit = Infinity;
    d.tackleReady = t + 1.6;
    // a tackle from behind (the defender chasing) is harder to time cleanly
    const behind = (d.x - c.x) * c.fx + (d.y - c.y) * c.fy < -0.3;
    // A long exposed sprint touch gives a direct route to the ball. Rolling away
    // with a gentle stick shields it with the attacker's body and strength.
    const shield = !sprinting && reach > e + 0.18;
    const exposure = clamp((e - reach - 0.18) / 0.57, 0, 1);
    const contact = shield ? 0.87 - 0.19 * rt(c.p.a.PHY) : 1;
    const p = clamp(
      tackleWin(d.p, c.p, sprinting, a.defIQ) * (behind ? 0.64 : 1) * contact
        + exposure * (sprinting ? 0.14 : 0.035) + Math.min(0, 0.16 * a.defIQ)
        + (manual && !behind && !shield && reach <= 1.36 ? 0.24 : 0),
      0.06, manual ? 0.96 : 0.88
    );
    act(d, 'tackle', t);
    const roll = a.rand();
    if (!a.strike && !a.kick && reach < 1.4 && Math.abs(roll - p) < (sprinting ? 0.105 : 0.062)) {
      poke(a, c, d);
      return;
    }
    if (roll < p) {
      const away = norm(c.x - d.x + (a.rand() - 0.5), -1.2);
      a.ball.owner = null;
      a.ball.last = d.id;
      a.ball.vx = away.x * 6;
      a.ball.vy = away.y * 6;
      a.ball.flight = { kind: 'clear', from: d.id, to: null, at: t };
      c.stunUntil = t + 0.8;
      act(c, 'down', t);
      a.events.push('tackle');
      endAttack(a, 'L', 'TACKLED BY ' + d.p.tag);
      return;
    }
    d.stunUntil = t + 0.95;
    d.vx *= 0.5;
    d.vy *= 0.5;
    a.events.push('beat');
    // a mistimed tackle can be a foul: in the box a penalty, near the box a free kick
    const pf = clamp(0.028 + 0.12 * (1 - Math.min(1, rt(d.p.a.DEF))) + (behind ? 0.055 : 0) + 0.035 * rt(c.p.a.DRI) - 0.025 * a.defIQ, 0.025, 0.25);
    if (a.rand() < pf) {
      a.fouls++;
      act(c, 'down', t);
      c.stunUntil = t + 0.7;
      if (inBox(c)) {
        a.events.push('foul', 'penalty');
        a.penaltyFrom = d.p.tag;
        setPieceAfterFoul(a, 'penalty', { x: GX, y: SPOT_Y });
      } else if (c.y > 70) {
        a.events.push('foul', 'freekick');
        setPieceAfterFoul(a, 'freekick', { x: c.x, y: c.y });
      } else {
        // advantage: play on
        a.events.push('foul', 'advantage');
        c.stunUntil = t + 0.25;
      }
    }
    return;
  }
}

/** A foul given: everyone lines up for the free kick or the penalty (the clock waits). */
function setPieceAfterFoul(a: Attack, kind: 'freekick' | 'penalty', at: Pt) {
  const atts = a.bodies.filter((b) => b.side === 'A');
  const defs = a.bodies.filter((b) => b.side === 'D' && b.role !== 'gk');
  const gk = keeperOf(a);
  const taker = [...atts].sort((p, q) => rt(q.p.a.SHO) - rt(p.p.a.SHO))[0];
  const spot = kind === 'penalty' ? { x: GX, y: SPOT_Y } : { x: clamp(at.x, 3, PW - 3), y: clamp(at.y, 60, PL - BOX - 1.5) };
  a.setPiece = { kind, spot, side: 1 };
  a.taker = taker.id;
  a.ctrl = taker.id;
  a.meter = null;
  cancelQueued(a);
  const ball = a.ball;
  ball.owner = null;
  ball.flight = null;
  ball.x = spot.x;
  ball.y = spot.y;
  ball.h = 0;
  ball.vx = ball.vy = ball.vh = 0;
  a.path = null;
  const to = norm(GX - spot.x, PL - spot.y);
  taker.x = spot.x - to.x * 1.5;
  taker.y = spot.y - to.y * 1.5;
  for (const b of a.bodies) {
    b.vx = b.vy = 0;
    b.stunUntil = 0;
    b.run = null;
    b.commit = Infinity;
    if (b.act !== 'celebrate') act(b, 'idle', a.t);
  }
  if (kind === 'penalty') {
    let i = 0;
    for (const b of atts) if (b !== taker) ((b.x = 24 + (i++ % 4) * 6), (b.y = PL - 18.5), (b.home = { x: b.x, y: b.y }));
    i = 0;
    for (const b of defs) ((b.x = 27 + (i++ % 5) * 4.5), (b.y = PL - 19.2), (b.home = { x: b.x, y: b.y }));
    gk.x = GX;
    gk.y = PL - 0.2;
  } else {
    const wallC = { x: spot.x + to.x * 9.15, y: spot.y + to.y * 9.15 };
    const across = { x: -to.y, y: to.x };
    const nearSide = spot.x < GX ? -1 : 1;
    const wallN = dist(spot, goalC) < 30 ? 4 : 2;
    defs.forEach((b, i) => {
      if (i < wallN) {
        const o = (i - (wallN - 1) / 2) * 0.62 + nearSide * 0.45;
        b.x = wallC.x + across.x * o;
        b.y = wallC.y + across.y * o;
        act(b, 'wall', a.t);
      } else {
        b.x = clamp(GX + (i - wallN - 1) * 6, 20, 48);
        b.y = PL - 8 - (i % 2) * 3;
      }
      b.home = { x: b.x, y: b.y };
    });
    let i = 0;
    for (const b of atts) if (b !== taker) ((b.x = GX - 8 + (i++ % 4) * 5.5), (b.y = PL - 10.5 - (i % 2) * 2), (b.home = { x: b.x, y: b.y }));
    gk.home = keeperSpot(a, gk, 0);
    gk.x = gk.home.x;
    gk.y = gk.home.y;
  }
  taker.home = { x: taker.x, y: taker.y };
  a.events.push('whistle');
}

/**
 * Restarts earned in play (R-2, Claude 2026-11-16, studio overhaul soccer-1; V2 earns set pieces
 * from play): at most `max` per attack (corners and quick throw-ins together); each one leaves at
 * least `play` s on the attack's clock, so a corner won as time runs out is still taken; a quick
 * throw-in only from beyond y `throwY` (the final third).
 */
export const RESTARTS = { max: 2, play: 5, throwY: 75 };
/** A quick throw-in: the beat before it goes (s), the height it's held at and thrown from (m), the
 * longest throw (m). */
export const THROW = { beat: 0.6, hold: 2.05, reach: 24 };

/** A corner's rules (the marking, the duels in the air, the keeper's box, the header's cone) apply to
 * a dealt corner and to the rest of an attack after an earned one. */
const cornerPlay = (a: Attack) => a.scenario === 'corner' || a.restart === 'corner';

/** Over the touchline: off a defender in the final third, a quick throw-in for us; off us, theirs. */
function overTheTouchline(a: Attack) {
  const b = a.ball;
  const last = b.last !== null ? a.bodies[b.last] : null;
  if (last?.side === 'D') {
    if (b.y > RESTARTS.throwY && (a.restarts ?? 0) < RESTARTS.max) setPieceAfterOut(a, 'throw', b.x < GX ? -1 : 1);
    else endAttack(a, last.role === 'gk' ? 'S' : 'L', last.role === 'gk' ? 'SAVED · OUT OF PLAY' : 'OUT OF PLAY');
    return;
  }
  endAttack(a, 'L', 'THROW-IN · THEIRS');
}

/**
 * A restart earned in play (R-2). A corner: everyone lines up as for a dealt one (cornerLayout: the
 * best passer takes it, the strongest in the air go to the first spots in the box, the defenders to
 * their zones), from the flag on `side` (1 the left, -1 the right), and the person or the autopilot
 * takes it like any corner. A quick throw-in: the attacker nearest where it went out takes it from
 * the touchline on `side` (-1 the left, 1 the right) to the nearest teammate, a beat later.
 */
function setPieceAfterOut(a: Attack, kind: 'corner' | 'throw', side: number) {
  a.restarts = (a.restarts ?? 0) + 1;
  a.restart = kind;
  a.clock = Math.max(a.clock, a.used + RESTARTS.play);
  const ball = a.ball;
  const out = { x: ball.x, y: ball.y };
  a.meter = null;
  cancelQueued(a);
  a.strike = null;
  a.kick = null;
  a.path = null;
  a.gkPlan = null;
  a.offIds = [];
  a.chaser = null;
  ball.owner = null;
  ball.flight = null;
  ball.vx = ball.vy = ball.vh = 0;
  ball.h = 0;
  ball.curl = 0;
  ball.dip = 0;
  const atts = a.bodies.filter((b) => b.side === 'A');
  for (const b of a.bodies) b.tried = -1;
  if (kind === 'corner') {
    const L = cornerLayout(side);
    const gk = keeperOf(a);
    const taker = [...atts].sort((p, q) => rt(q.p.a.PAS) - rt(p.p.a.PAS))[0];
    const aerial = (b: Body) => rt(b.p.a.PHY) + (b.p.ht - 180) / 40;
    const box = atts.filter((b) => b !== taker).sort((p, q) => aerial(q) - aerial(p));
    const zone = a.bodies.filter((b) => b.side === 'D' && b.role !== 'gk').sort((p, q) => rt(q.p.a.DEF) + rt(q.p.a.PHY) - rt(p.p.a.DEF) - rt(p.p.a.PHY));
    const place = (b: Body, at: Pt) => {
      b.x = at.x;
      b.y = at.y;
      b.home = { x: at.x, y: at.y };
    };
    place(taker, L.taker);
    // more than five in the box: the rest wait on the edge of it
    box.forEach((b, i) => place(b, L.box[i] ?? { x: GX + (i % 2 ? 9 : -9), y: PL - 20 - i }));
    zone.forEach((b, i) => place(b, L.zone[i] ?? { x: GX + (i % 2 ? 6 : -6), y: PL - 16 }));
    gk.x = L.gk.x;
    gk.y = L.gk.y;
    a.setPiece = { kind: 'corner', spot: L.spot, side };
    a.taker = taker.id;
    a.ctrl = taker.id;
    ball.x = L.spot.x;
    ball.y = L.spot.y;
    for (const b of a.bodies) {
      b.vx = b.vy = b.vh = 0;
      b.h = 0;
      b.stunUntil = 0;
      b.run = null;
      b.commit = Infinity;
      act(b, 'idle', a.t);
    }
    gk.home = keeperSpot(a, gk, 0);
    a.events.push('corner-won', 'whistle');
    return;
  }
  // the quick throw-in
  a.setPiece = null;
  a.taker = null;
  const spot = { x: side < 0 ? 0 : PW, y: clamp(out.y, 32, PL - 2) };
  const byDist = [...atts].sort((p, q) => dist(p, spot) - dist(q, spot));
  const thrower = byDist[0];
  const to = byDist[1] ?? null;
  // he stands just off the pitch; the ball is on the line, over his head
  thrower.x = spot.x + side * 0.3;
  thrower.y = spot.y;
  thrower.vx = thrower.vy = 0;
  thrower.run = null;
  const inward = norm(GX - thrower.x, 0);
  thrower.fx = inward.x;
  thrower.fy = inward.y;
  // he holds it until it goes (the brains leave a stunned man where he is)
  thrower.stunUntil = a.t + THROW.beat;
  act(thrower, 'catch', a.t);
  ball.x = spot.x;
  ball.y = spot.y;
  ball.h = THROW.hold;
  ball.last = thrower.id;
  const from = { x: spot.x, y: spot.y, h: THROW.hold };
  let tgt: Pt = to ? { x: to.x, y: to.y } : { x: spot.x - side * 12, y: spot.y };
  const d = dist(from, tgt);
  if (d > THROW.reach) {
    const u = norm(tgt.x - from.x, tgt.y - from.y);
    tgt = { x: from.x + u.x * THROW.reach, y: from.y + u.y * THROW.reach };
  }
  const v = loftVelocity(from, tgt, lerp(0.7, 1.25, Math.min(d, THROW.reach) / THROW.reach));
  a.kick = { at: a.t + THROW.beat, by: thrower.id, to: to ? to.id : null, kind: 'throw', vx: v.vx, vy: v.vy, vh: v.vh, curl: 0 };
  if (to) a.ctrl = to.id;
  a.passStick = undefined;
  a.events.push('throw-in');
}

/* ---------- defenders ---------- */

/** Defenders share the same observation of the carrier. One goes to the player, one
 * tracks the line to goal, and the others mark. They commit to that decision for a
 * real reaction interval. A change of direction during it can take them out of play. */
function refreshPress(a: Attack, owner: Body | null) {
  const q = owner ?? a.ball;
  const f = a.ball.flight;
  if (a.setPiece || (!owner && f && f.kind !== 'parry' && f.kind !== 'clear')) {
    a.press = undefined;
    return;
  }
  const prior = a.press;
  const by = owner?.id ?? -1;
  if (prior && prior.by === by && a.t < prior.until && prior.close >= 0 && a.bodies[prior.close].stunUntil <= a.t) return;
  const g = norm(GX - q.x, PL - q.y);
  let close = -1;
  let cover = -1;
  let best = Infinity;
  let next = Infinity;
  for (const d of a.bodies) {
    if (d.role !== 'def' || d.act === 'wall' || d.stunUntil > a.t) continue;
    const dx = d.x - q.x;
    const dy = d.y - q.y;
    const gap = Math.hypot(dx, dy);
    const lateral = Math.abs(dx * g.y - dy * g.x);
    const behind = dx * g.x + dy * g.y < -0.4;
    // A closer chaser shouldn't keep a centre-back from stepping into the route
    // when the carrier has clearly won the foot race in front of him.
    const recovery = owner && behind ? clamp((gap - 1.2) * 0.8, 0, 5) : 0;
    const cost = gap + recovery + 0.14 * lateral - (d.id === prior?.close ? 0.66 : 0);
    if (cost < best) {
      best = cost;
      close = d.id;
    }
  }
  for (const d of a.bodies) {
    if (d.id === close || d.role !== 'def' || d.act === 'wall' || d.stunUntil > a.t) continue;
    const depth = owner ? 4.8 : 0;
    const cost = Math.hypot(d.x - q.x - g.x * depth, d.y - q.y - g.y * depth) - (d.id === prior?.cover ? 0.45 : 0);
    if (cost < next) {
      next = cost;
      cover = d.id;
    }
  }
  const read = close === -1 ? 0 : rt(a.bodies[close].p.a.DEF);
  const delay = lerp(0.255, 0.118, read) * (1 - 0.31 * a.defIQ);
  a.press = { by, at: a.t, until: a.t + delay, close, cover, x: q.x, y: q.y, vx: q.vx, vy: q.vy };
}

function defend(a: Attack, d: Body, dt: number) {
  const ball = a.ball;
  const owner = ownerOf(a);
  const top = topSpeed(d.p);
  if (d.act === 'wall' && a.setPiece) {
    d.vx = d.vy = 0;
    return;
  }
  if (a.setPiece) {
    // set pieces: hold the zone, mark the man nearest it
    const m = nearestAttacker(a, d.home, 5);
    const tx = m ? m.x + (GX - m.x) * 0.1 : d.home.x;
    const ty = m ? m.y + 0.9 : d.home.y;
    steer(d, (tx + d.home.x) / 2, (ty + d.home.y) / 2, 3, dt);
    return;
  }
  const bx = owner ? owner.x : ball.x;
  const by = owner ? owner.y : ball.y;
  // what he sees: the man on the ball a beat ago (sharper defenders read it sooner)
  const lag = lerp(0.24, 0.07, rt(d.p.a.DEF)) * (1 - 0.3 * a.defIQ);
  // the line: high while the ball's in midfield, dropping toward the box as it comes
  const lineY = clamp(by + 17 - Math.max(0, by - 50) * 0.32, 70, PL - 6);
  // pressing: the nearest to the ball goes, the next covers
  const f = ball.flight;
  if (ball.owner === null && f && a.path && f.kind !== 'shot' && f.kind !== 'clear' && f.kind !== 'parry') {
    // a pass: after his read (sharper defenders sooner), the one man who can beat the receiver to
    // it goes for it; the rest keep their shape
    if (a.t - f.at > lag + 0.12 && a.chaser === d.id) {
      const m = meetPoint(a, d, f.kind === 'ground' || f.kind === 'through' ? 0.9 : 2.4);
      if (m) {
        steer(d, m.x, m.y, top, dt);
        return;
      }
    }
  }
  const read = a.press;
  if (!owner && read && (!f || f.kind === 'clear' || f.kind === 'parry')) {
    if (read.close === d.id || read.cover === d.id) {
      steer(d, ball.x, ball.y, top, dt);
      return;
    }
  }
  if (owner && read && (read.close === d.id || read.cover === d.id)) {
    const age = a.t - read.at;
    const x = read.x + age * read.vx;
    const y = read.y + age * read.vy;
    const g = norm(GX - x, PL - y);
    const stride = Math.max(0, read.vx * g.x + read.vy * g.y);
    const anticipation = clamp(0.07 + 0.17 * rt(d.p.a.DEF) + (a.defIQ < 0 ? 0.24 : 0.104) * a.defIQ, 0.035, 0.38);
    if (read.close === d.id) {
      const gap = Math.hypot(d.x - x, d.y - y);
      if ((d.x - x) * g.x + (d.y - y) * g.y < -0.45) {
        steer(d, x + read.vx * anticipation, y + read.vy * anticipation, top, dt, false);
        return;
      }
      // Face the ball and match an approaching sprinter's run before stepping in.
      // The cover stays goal-side so a simple straight sprint can't split both.
      const space = gap > 4 ? 1.8 : 0.78;
      const lead = anticipation * (gap > 3.6 ? 1.08 : 0.72);
      steer(d, x + g.x * space + read.vx * lead, y + g.y * space + read.vy * lead, top * (gap > 6 ? 1 : 0.94), dt);
      return;
    }
    const cover = 4.35 + stride * (0.25 + anticipation * 0.7);
    const shade = clamp((d.home.x - x) * 0.085, -1.5, 1.5) * (1 - clamp(stride / 9, 0, 0.88));
    steer(d, x + g.x * cover + shade, Math.min(PL - 0.6, y + g.y * cover), top * 0.98, dt);
    return;
  }
  // zonal: his slot across the line, shifted toward the ball; mark the man in his zone, goal-side
  const isBack = /^(LB|LCB|CB|RCB|RB|Z[0-3])$/.test(d.slot);
  const wingBack = d.slot === 'LWB' || d.slot === 'RWB';
  const zx = clamp(d.home.x + (bx - GX) * 0.45, 4, PW - 4);
  // Wing-backs drop into the back line once the opposition breaks wide.
  const zy = isBack ? lineY : wingBack ? lineY - (by > 73 ? 1.8 : 5.4) : Math.min(lineY - 9, by + 6);
  let tx = zx;
  let ty = zy;
  const m = nearestAttacker(a, { x: zx, y: zy }, isBack ? 11 : 9);
  let speed = top * JOG;
  if (m && (!owner || m !== owner)) {
    const behind = m.y > lineY - 0.3;
    tx = m.x + (GX - m.x) * 0.1;
    ty = isBack && !behind ? Math.max(lineY, Math.min(m.y + 1.5, lineY + 2)) : m.y + 1.4;
    if (behind || m.run) {
      // a runner going in behind: track him (goal-side), at full speed
      ty = Math.max(m.y + 1.2 + Math.max(0, m.vy) * 0.25, d.y);
      tx = m.x + m.vx * 0.2;
      speed = top;
    }
  }
  steer(d, tx, Math.min(ty, PL - 1), speed, dt);
}

function nearestAttacker(a: Attack, q: Pt, within: number): Body | null {
  let best: Body | null = null;
  let bd = within;
  for (const b of a.bodies) {
    if (b.side !== 'A') continue;
    const d = dist(b, q);
    if (d < bd) {
      bd = d;
      best = b;
    }
  }
  return best;
}

function keeper(a: Attack, gk: Body, dt: number) {
  const ball = a.ball;
  const f = ball.flight;
  if (f?.kind === 'shot' && a.gkPlan) return;
  if (a.setPiece?.kind === 'penalty') {
    gk.vx = gk.vy = 0;
    gk.x = GX + Math.sin(a.t * 2.2) * 0.25;
    return;
  }
  const owner = ownerOf(a);
  // a one-on-one: no defender between the man on the ball and the goal, inside 18 m (20 before
  // 2026-11-02): come out. From
  // a tight angle (Claude 2026-11-02) he narrows it along the angle's bisector instead of running at
  // the ball, which left the far side of the goal open.
  const far = owner ? dist(owner, goalC) : 99;
  if (owner && owner.side === 'A' && far < KEEP.rushFrom && !a.setPiece) {
    const toGoal = norm(GX - owner.x, PL - owner.y);
    const blocked = a.bodies.some((d) => d.role === 'def' && a.t >= d.stunUntil && (d.x - owner.x) * toGoal.x + (d.y - owner.y) * toGoal.y > 0.5 && Math.abs((d.x - owner.x) * toGoal.y - (d.y - owner.y) * toGoal.x) < 2.2);
    if (!blocked && Math.abs(owner.x - GX) < 18) {
      // At close range take away the ball. At the edge of the box hold the
      // bisector until the attacker's next touch invites the rush. A composed
      // keeper narrows the angle without following every sideways feint.
      const read = rt(gk.p.a.POS);
      const lead = 0.24 + read * 0.14;
      const parallel = owner.vx * toGoal.x + owner.vy * toGoal.y;
      const hold = clamp((far - 7.5 - Math.max(0, parallel) * 0.32) / 8, 0, 1);
      const set = hold * (0.3 + 0.5 * read);
      let tx = owner.x + owner.vx * lead;
      let ty = owner.y + owner.vy * lead + 0.9;
      tx += (GX - tx) * set;
      ty += (PL - 2.6 - ty) * set;
      if (far > KEEP.chargeAt && Math.abs(owner.x - GX) > KEEP.tightX) {
        const u1 = norm(GX - GHALF - owner.x, PL - owner.y);
        const u2 = norm(GX + GHALF - owner.x, PL - owner.y);
        const bis = norm(u1.x + u2.x, u1.y + u2.y);
        const along = bis.y > 0.05 ? (PL - owner.y) / bis.y : far;
        const out = clamp(far * KEEP.narrow, 1.2, 5);
        tx = owner.x + bis.x * (along - out);
        ty = owner.y + bis.y * (along - out);
      }
      // he sees the backlift (SHOOT held) and gets set rather than running into the shot
      const braced = a.meter && a.t - a.meter.t0 > 0.3 && far > 8;
      steer(gk, tx, ty, topSpeed(gk.p) * (braced ? KEEP.setSlow * 0.7 : a.meter ? KEEP.setSlow : 1), dt);
      gk.y = Math.min(gk.y, PL - 0.3);
      return;
    }
  }
  // a cross or through ball he can reach first: claim it
  if (f && (f.kind === 'cross' || f.kind === 'lofted' || f.kind === 'through' || f.push) && a.path) {
    const m = meetPoint(a, gk, 2.5);
    // from a corner he commands a little more of his box
    const corner = cornerPlay(a);
    if (m && m.y > PL - (corner ? SP_TUNE.cornerClaimDepth : 7.5) && Math.abs(m.x - GX) < (corner ? 11 : 10)) {
      const rivals = a.bodies.filter((q) => q.side === 'A').map((q) => meetPoint(a, q, 2.4)?.t ?? 9);
      const mine = Math.max(0, dist(gk, m) - 1) / topSpeed(gk.p);
      if (mine < Math.min(...rivals) - 0.05) {
        steer(gk, m.x, m.y, topSpeed(gk.p), dt);
        return;
      }
    }
  }
  // on his angle, a little off it by POS (a slow drift, not jitter)
  const err = Math.sin(a.t * 0.37 + gk.id * 1.7) * gkPositionError(gk.p) * (1 - 0.3 * a.defIQ);
  const spot = keeperSpot(a, gk, err);
  steer(gk, spot.x, spot.y, topSpeed(gk.p) * 0.85, dt);
  if (gk.act === 'catch' || gk.act === 'set') act(gk, 'idle', a.t);
  gk.h = 0;
}

/** Bodies don't stand in each other. */
function separate(a: Attack) {
  const bs = a.bodies;
  for (let i = 0; i < bs.length; i++)
    for (let j = i + 1; j < bs.length; j++) {
      const p = bs[i];
      const q = bs[j];
      const dx = q.x - p.x;
      const dy = q.y - p.y;
      const dd = dx*dx + dy*dy;
      if (dd >= 0.49 || dd < 1e-12) continue;
      const d = Math.sqrt(dd);
      const push = (0.7 - d) / 2;
      p.x -= (dx / d) * push;
      p.y -= (dy / d) * push;
      q.x += (dx / d) * push;
      q.y += (dy / d) * push;
    }
}

/** After the whistle: the ball runs on (into the net), the scorer wheels away, the rest slow down. */
export function settle(a: Attack, dt: number) {
  a.t += dt;
  const b = a.ball;
  if (b.owner !== null) {
    const o = a.bodies[b.owner];
    b.x = o.x + o.fx * 0.4;
    b.y = o.y + o.fy * 0.4;
  } else {
    stepBall(b, dt);
    if (a.end?.kind === 'G') {
      // the net: it stops the ball and drops it
      if (b.y > PL + 1.8) {
        b.y = PL + 1.8;
        b.vy = -Math.abs(b.vy) * 0.08;
        b.vx *= 0.3;
        b.vh = Math.min(b.vh, 0);
      }
      b.x = clamp(b.x, GX - GHALF + 0.15, GX + GHALF - 0.15);
      b.h = Math.min(b.h, GH - 0.15);
    }
  }
  for (const q of a.bodies) {
    if (q.act === 'celebrate') {
      const corner = { x: q.x < GX ? 2 : PW - 2, y: PL - 2 };
      steer(q, corner.x, corner.y, topSpeed(q.p) * 0.8, dt);
    } else {
      q.vx *= Math.pow(0.15, dt);
      q.vy *= Math.pow(0.15, dt);
    }
    q.x += q.vx * dt;
    q.y += q.vy * dt;
    if (q.act === 'dive' || q.h > 0) q.h = Math.max(0, q.h - dt * 2);
  }
}

/** The dribbler with the brain's (autopilot's) run: a field vector, as the stick would give. */
export function brainRun(a: Attack, b: Body, run: Pt, sprint: boolean, dt: number) {
  human(a, b, run, sprint, dt);
}

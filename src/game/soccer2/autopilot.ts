// Soccer v2: the AI on the ball. Implemented by Claude (Anthropic), 2026-11-01. It plays the
// attacks a person would, with the same controls (the stick, sprint, pass, through ball, cross,
// SHOOT held and let go): it looks at the goal and the teammates every few tenths of a second,
// dribbles into space, passes to the man who's open and further on (a through ball to a runner
// who's onside), crosses from wide and shoots when it has the angle. Its skill (0-1) is how
// sharp those reads are and how close to the green it lets the meter go.
import { hashString, rng } from '../../engine/rng';
import {
  AIM_X, ctrlOf, dist, GX, inBox, kickOff, laneSpace, nearestDefender, offsideLine,
  openSide, ownerOf, pass, PL, pressDrive, pressShoot, releaseShoot, setCurl, setSprint, step, TOP,
} from './engine';
import { rt } from './ratings';
import type { Attack, Body, PassKind, Pt } from './types';

export interface Pilot {
  skill: number;
  rand: () => number;
  /** the next look around, and the run it's on until then */
  next: number;
  run: Pt;
  sprint: boolean;
  /** SHOOT held: let go at this meter time, aiming here */
  releaseAt: number | null;
  aim: Pt | null;
  /** A stance cue for a keeper facing this kick. It never uses a ball roll. */
  approach?: import('./penalty-view').Approach;
  spotSeed?: number;
  /** Only local penalty practice can replace a corner attempt with a central shot. */
  practiceSpot?: boolean;
  /** a set piece waits a beat before it's taken */
  setAt: number | null;
  /** the cross it last went to meet first time */
  firstTried: number;
}

const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

/**
 * In a solo match the difficulty selects the rival's timing and the pressure
 * we face in possession. Keep OUR automated defenders at one baseline across
 * levels. Otherwise Rookie gives the rival the same free run at our goal.
 * Player attributes continue to decide speed, interception and keeper reach.
 */
export function rivalLevel(skill: number, difficulty: number) {
  const level = clamp(difficulty, -0.5, 1);
  return { skill: clamp(skill + (skill - 0.68) * 0.16 + level * (level < 0 ? 0.085 : 0.03), 0.15, 0.97), defIQ: 0.4 };
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * clamp(t, 0, 1);
const gauss = (r: () => number) => (r() + r() + r() + r() - 2) * 1.732;
const norm = (x: number, y: number) => {
  const l = Math.hypot(x, y);
  return l > 1e-9 ? { x: x / l, y: y / l } : { x: 0, y: 1 };
};

export function pilot(skill: number, seed: string): Pilot {
  return { spotSeed: hashString('stance:' + seed), skill: clamp(skill, 0, 1), rand: rng(hashString('pilot:' + seed)), next: 0, run: { x: 0, y: 1 }, sprint: false, releaseAt: null, aim: null, setAt: null, firstTried: -1 };
}

/** How open a teammate is: the nearest defender to him, and to the line of a pass to him. */
function openness(a: Attack, from: Pt, q: Body, to: Pt = q): { man: number; lane: number } {
  let man = 99;
  let lane = 99;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const L2 = dx * dx + dy * dy || 1;
  for (const d of a.bodies) {
    if (d.side !== 'D' || a.t < d.stunUntil) continue;
    man = Math.min(man, dist(d, q));
    const k = clamp(((d.x - from.x) * dx + (d.y - from.y) * dy) / L2, 0.08, 0.92);
    lane = Math.min(lane, Math.hypot(from.x + dx * k - d.x, from.y + dy * k - d.y));
  }
  return { man, lane };
}

/** Look through the gap to either corner. A defender in the middle can block
 * one route while leaving another open. Read only the current positions and
 * momentum, never the keeper's pending move or a future roll. */
function shootingLane(a: Attack, c: Body, side: number): number {
  const post = GX + side * 2.65;
  const range = Math.max(0.3, PL - c.y);
  let gap = 5;
  for (const q of a.bodies) {
    if (q.role !== 'def' || a.t < q.stunUntil || q.y < c.y + 0.32 || q.y > PL) continue;
    const away = q.y - c.y;
    const read = Math.min(0.27, away / 25 + 0.06);
    const x = c.x + (post - c.x) * clamp((away + q.vy * read) / range, 0, 1);
    gap = Math.min(gap, Math.abs(q.x + q.vx * read - x));
  }
  return gap;
}

/** Better pilots recognise a clean finish, avoid a speculative shot if they
 * can take another touch, or load a power strike when a defence sits deep. */
function finishPlan(a: Attack, c: Body, skill: number, pressure: number) {
  const d = dist(c, { x: GX, y: PL });
  const range = lerp(15, 24, rt(c.p.a.SHO));
  if (d > range || c.y > PL - 1.5) return null;
  const angle = Math.abs(Math.atan2(c.x - GX, PL - c.y));
  if (angle > lerp(1.12, 0.89, skill) && d > 7) return null;
  const open = openSide(a, c);
  const main = shootingLane(a, c, open.side);
  const alt = shootingLane(a, c, -open.side);
  const switchPost = main < 0.9 && alt > main + 0.82 && open.edge < 0.2;
  const side = switchPost ? -open.side : open.side;
  const gap = switchPost ? alt : main;
  const urgent = a.used > a.clock - 2.4 || pressure < 1.8;
  if (gap < lerp(0.44, 1.05, skill) && d > (urgent ? 12 : 8)) return null;
  const drive = d > 18 && pressure > 5.2 && angle < 0.52 && gap > 1.7 && a.stamina > 0.3;
  // Don't trade a free run inside the box for a long power attempt.
  const deeper = skill * (pressure > 3.1 ? 3.7 : 1.4);
  const rangePenalty = clamp((d - 15 + deeper) / 6, 0, 1);
  const chance = d < 12 || urgent ? 1 : (1 - rangePenalty * (0.24 + 0.52 * skill)) * (drive ? 0.76 : 0.88);
  return { d, side, drive, chance };
}

/** Each step: decide (every few tenths), then the stick for the man it's on. */
export function decide(a: Attack, pl: Pilot): Pt | null {
  if (a.phase === 'pre') kickOff(a);
  const c = ctrlOf(a);
  const own = ownerOf(a);
  const r = pl.rand;
  // the meter's going: let go on the planned beat
  if (a.meter && pl.releaseAt !== null && a.t - a.meter.t0 >= pl.releaseAt) {
    releaseShoot(a, pl.aim);
    pl.releaseAt = null;
  }
  if (a.meter || a.strike || a.kick) return own === c ? { x: 0, y: 0 } : null;
  // a set piece: a beat to line it up, then take it
  if (a.setPiece && a.taker === c.id) {
    if (pl.setAt === null) pl.setAt = a.t + 0.6 + r() * 0.6;
    if (a.t < pl.setAt) return { x: 0, y: 0 };
    pl.setAt = null;
    const sp = a.setPiece;
    if (sp.kind === 'corner') pass(a, 'lofted', null);
    else if (sp.kind === 'penalty') {
      const target = { x: (r() < .5 ? -1 : 1) * (.55 + r() * .4), y: -.8 + r() * 1.4 };
      // Independent of the game and autopilot streams. Higher-skill takers
      // more often change their mind after starting the approach.
      const style = rng(pl.spotSeed ?? 0);
      if (pl.practiceSpot && style() < .23) target.x *= .14;
      beginShot(a, pl, target, 1.15);
      const side = Math.abs(target.x) < .2 ? 0 : Math.sign(target.x);
      const feint = style() < Math.max(0, (pl.skill - .4) * .53);
      const lean = feint ? side ? -side : style() < .5 ? -1 : 1 : side;
      pl.approach = { lean, hold: pl.releaseAt ?? TOP };
    }
    else {
      const d = dist(sp.spot, { x: GX, y: PL });
      if (d < 31) {
        const gk = a.bodies.find((b) => b.role === 'gk')!;
        const sideX = gk.x >= GX ? -1 : 1;
        setCurl(a, sideX > 0 ? 0.25 : -0.25);
        beginShot(a, pl, { x: sideX * (0.6 + r() * 0.3), y: 0.55 + r() * 0.4 }, 1);
      } else pass(a, 'lofted', null);
    }
    return { x: 0, y: 0 };
  }
  if (!own || own.id !== c.id) {
    // not on the ball: run onto the pass (the engine's assist) or after the loose ball; a cross
    // coming to him in the box he meets first time (a header, a volley)
    const f = a.ball.flight;
    if (f && f.to === c.id && (f.kind === 'cross' || (f.kind === 'lofted' && inBox(c))) && !a.first && a.t - f.at > 0.3 && pl.firstTried !== f.at) {
      pl.firstTried = f.at;
      if (r() < lerp(0.4, 0.85, pl.skill)) beginShot(a, pl, null);
    }
    setSprint(a, true);
    return null;
  }
  if (a.t >= pl.next) {
    pl.next = a.t + lerp(0.36, 0.14, pl.skill) + r() * 0.08;
    think(a, pl, c);
    if (a.kick || a.meter) return { x: 0, y: 0 };
  }
  setSprint(a, pl.sprint);
  return pl.run;
}

function beginShot(a: Attack, pl: Pilot, aim: Pt | null, timing = 1, drive = false) {
  if (!(drive && pressDrive(a)) && !pressShoot(a)) return;
  const sd = (a.setPiece ? lerp(0.12, 0.028, pl.skill) : lerp(0.175, 0.012, pl.skill)) / timing;
  pl.releaseAt = Math.max(0.15, (a.meter?.top ?? TOP) + gauss(pl.rand) * sd);
  pl.aim = aim;
}

function think(a: Attack, pl: Pilot, c: Body) {
  const r = pl.rand;
  const goal = { x: GX, y: PL };
  const pressure = nearestDefender(a, c).d;
  const noise = (1 - pl.skill) * 0.45;
  const shot = finishPlan(a, c, pl.skill, pressure);
  if (shot && (shot.chance === 1 || r() < shot.chance)) {
    const corner = lerp(1.15 + pl.skill * 1.28, 2.9, r());
    const margin = clamp((shot.d - 13) / 8, 0, 1) * (1 - rt(c.p.a.SHO)) * 0.89;
    const x = (shot.side * (corner - margin)) / AIM_X;
    const y = -0.9 + r() * lerp(1.66, 0.5, pl.skill);
    beginShot(a, pl, { x, y }, 1, shot.drive);
    pl.run = { x: 0, y: 0.4 };
    return;
  }
  // the options: each teammate, and carrying it on
  const line = offsideLine(a);
  let best: { q: Body; kind: PassKind; v: number } | null = null;
  const wideCross = Math.abs(c.x - GX) > 14 && c.y > PL - 24;
  for (const q of a.bodies) {
    if (q.side !== 'A' || q === c) continue;
    const through = !!q.run && q.y > c.y - 2 && q.run.y > q.y + 1;
    const spot = through && q.run ? { x: q.x * 0.4 + q.run.x * 0.6, y: Math.min(PL - 4, q.y + 8) } : q;
    const o = openness(a, c, q, spot);
    const offside = q.y + q.vy * 0.09 > line + 0.1 && q.y > c.y;
    const d = dist(c, q);
    if (d < 4 || d > 42) continue;
    let kind: PassKind = 'ground';
    let v = (q.y - c.y) / 22 + Math.min(o.man, 8) / 9 + (inBox(q) ? 0.35 : 0) - d / 70;
    if (o.lane < 1.6) {
      if (d > 14) kind = 'lofted';
      else v -= 1.2;
    }
    if (wideCross && inBox(q)) {
      kind = 'lofted';
      v += 0.5 + rt(q.p.a.PHY) * 0.3;
    }
    if (through && !offside && o.lane > 1.4 && laneSpace(a, c, spot) > 1.3) {
      kind = 'through';
      v += 0.4;
    } else if (offside) v -= 3;
    if (kind === 'lofted' && !wideCross) v -= 0.24 + 0.18 * pl.skill;
    if (!wideCross && o.man < 2.1) v -= 0.21 * pl.skill;
    if (inBox(q) && Math.abs(q.x - GX) < 9 && o.lane > 1.25) v += 0.45 * pl.skill;
    v += gauss(r) * noise;
    if (!best || v > best.v) best = { q, kind, v };
  }
  // carrying it: space ahead, and a little more for a good dribbler
  let space = 99;
  for (const d of a.bodies) if (d.side === 'D' && d.role !== 'gk' && d.y > c.y - 1) space = Math.min(space, dist(d, c));
  const carry = Math.min(space, 10) / 8 + rt(c.p.a.DRI) * 0.25 + (c.y < PL - 30 ? 0.15 : 0) - (pressure < 2 ? 0.6 : 0);
  const urgency = a.used > a.clock - 8 ? 0.4 : 0;
  if (best && best.v > carry + 0.15 - urgency && (pressure < 3.4 || best.kind === 'through' || r() < 0.25)) {
    pass(a, best.kind, { x: best.q.x - c.x, y: best.q.y - c.y }, false, best.q.id);
    return;
  }
  // dribble: at goal, away from the men around him, down the wing if he's out wide
  let dir = norm(goal.x - c.x, goal.y - c.y);
  if (Math.abs(c.x - GX) > 16 && c.y < PL - 20) dir = norm((goal.x - c.x) * 0.022, 1);
  let rx = dir.x;
  let ry = dir.y;
  for (const d of a.bodies) {
    if (d.side !== 'D' || a.t < d.stunUntil) continue;
    const e = dist(d, c);
    if (e > 7 || e < 0.01) continue;
    const w = (7 - e) / 7;
    rx += ((c.x - d.x) / e) * w * 1.3;
    ry += ((c.y - d.y) / e) * w * (d.y > c.y ? 0.9 : 0.2);
  }
  const n = norm(rx + gauss(r) * noise * 0.4, Math.max(-0.2, ry));
  pl.run = n;
  pl.sprint = space > 4.5 && a.stamina > 0.3;
}

/** Play an attack out with the pilot on the ball (tests, sims, the AI's attacks). */
export function autoplayAttack(a: Attack, skill: number, seed: string): Attack {
  const pl = pilot(skill, seed);
  const dt = 1 / 60;
  kickOff(a);
  let n = 0;
  while (!a.end && n++ < 60 * 120) step(a, dt, decide(a, pl));
  return a;
}

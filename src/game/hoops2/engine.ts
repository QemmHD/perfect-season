// One possession of arcade basketball, stepped at a fixed rate. Court feet: cx along the court
// (0 midcourt, 47 the baseline), cz across (-25 to 25); the rim is at (41.75, 0), ten feet up.
// Your five attack, the rival's five defend with their real ratings.
//
// Hold to rise and release on time. Open perfect releases score; contested timing still respects defense;
// the green window is wide for a great shooter and a sliver for a poor one, and it shrinks the
// closer and longer the defender who closes out on him. Near the rim, what he can do comes from his
// ratings: a layup, a driving dunk, a standing dunk, or through a defender only for a posterizer.
//
// Getting open is the game: the stick at its edge is a sprint (on a stamina bar) that beats a slower
// man, crossovers and step-backs shake a defender by the handle, and each possession the defense
// shows a look to read (man, sagging off a poor shooter, switching, trapping the ball).
//
// Box-score events (Claude 2026-11-10, observation only: pushed beside the existing ones, they never
// change state or the order of `p.rand` draws, so seeded games come out identical):
//   fga:<shooter>:<kind>:<2|3>  a field-goal attempt as it leaves his hands (blocked ones too)
//   drb:<defender>              a defensive rebound (the possession ends 'miss')
//   stl:<defender>              a strip on the dribble (ends 'steal')
//   int:<defender>              a pass picked off (ends 'int')
//   foul:<defender>             the contact on an and-one (its 'ft:make' / 'ft:miss' follows)
// `box.ts` builds per-player lines from them.
import { badgeMult, badgeTier } from './badges';
import { leadCut, spread } from './spacing';
import { contactStop, firstStep, flyByTime, launchAccel, loadCross, plantEuro, shiftAdvantage, stepCross } from './footwork';
import type { Act, BallFlight, Body, Contest, EndKind, Hooper, Meter, Possession, Pt, Scheme, ShotKind } from './types';

export const RIM: Pt = { cx: 41.75, cz: 0 };
export const RIM_H = 10;
export const SHOT_CLOCK = 14;
const MAX_CX = 46.6;
const MAX_CZ = 24.4;

const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const lerp = (a: number, b: number, t: number) => a + (b - a) * clamp(t, 0, 1);
/** a 0-99 rating as 0-1 between two marks */
const rate = (r: number, lo = 40, hi = 95) => clamp((r - lo) / (hi - lo), 0, 1) + (r > 99 ? Math.min(11, r - 99) * 0.009 : 0);
export const dist = (a: Pt, b: Pt) => Math.hypot(a.cx - b.cx, a.cz - b.cz);

export function has(p: Hooper, a: string): boolean {
  return p.abil.includes(a);
}

/** Where each position sets up (behind the arc for the shooters, the bigs inside). */
const SPOTS: Record<string, Pt> = {
  PG: { cx: 17.5, cz: 0 },
  SG: { cx: 28.2, cz: -20.6 },
  SF: { cx: 44.1, cz: 22.75 },
  PF: { cx: 33, cz: 10 },
  C: { cx: 40, cz: -6.5 }
};
/** spacing spots to drift to when the ball goes inside */
/** ISO: where the four clear to, from the rim (cx) and on the weak side (cz, mirrored by the call's side). */
const ISO_SPOTS: Pt[] = [
  { cx: -3, cz: 20 },
  { cx: -17, cz: 18 },
  { cx: -26, cz: 6 },
  { cx: -7, cz: 9 }
];
const DRIFT: Pt[] = [
  { cx: 44.1, cz: -22.75 },
  SPOTS.SF,
  SPOTS.SG,
  { cx: 28.2, cz: 20.6 },
  { cx: 17.1, cz: 0 }
];

export function isThree(p: Pt): boolean {
  if (p.cx > 41.75 - Math.cos(Math.asin(22 / 23.75)) * 23.75) return Math.abs(p.cz) >= 22;
  return dist(p, RIM) >= 23.75;
}

function body(idx: number, side: 'O' | 'D', p: Hooper, at: Pt, mark: number, energy: number): Body {
  return {
    idx,
    side,
    p,
    cx: at.cx,
    cz: at.cz,
    vx: 0,
    vz: 0,
    h: 0,
    vh: 0,
    face: 0,
    act: 'idle',
    actAt: 0,
    home: { ...at },
    mark,
    cutUntil: 0,
    stunUntil: 0,
    energy,
    burst: 1,
    trail: [],
    // Keep both units on one object layout. Most actions start as optional
    // fields and are updated very frequently by the fixed-step simulation.
    bumped: undefined,
    fallKind: undefined,
    beatenAt: undefined,
    lastMoveAt: undefined,
    probe: undefined,
    launchAt: undefined,
    crossPlant: undefined,
    euroPlant: undefined,
    winded: false,
    contactWith: undefined,
    contactAt: undefined,
    bullyWin: undefined,
    lastCatchAt: undefined,
    dimed: undefined,
    receivedFrom: undefined,
    reboundAt: undefined,
    shotTempo: undefined,
    loadTime: undefined,
    bounce: undefined,
    pumpAt: undefined,
    baitedAt: undefined
  };
}

/** A big who is a genuine shooting threat can draw the rim protector outside.
 * Keep inside finishers in the dunker spot even on a high-overall card. */
export function stretchesFloor(p: Hooper): boolean {
  return (p.pos === 'C' || p.pos === 'PF') && p.thr >= 78 && p.thr + 5 >= Math.max(p.sdk, p.ddk);
}

/** A pick-and-pop has one destination, chosen as the screener releases.
 * Two wings, a high slot and the corners. Leave the handler a driving lane. */
function popSpot(p: Possession, b: Body, handler: Body): Pt {
  let spot = DRIFT[4];
  let best = Infinity;
  for (const at of DRIFT) {
    if (dist(handler, at) < 8) continue;
    let cost = dist(b, at) + 2.5 * Math.max(0, 12 - dist(handler, at));
    for (const o of p.bodies) {
      if (o.side === 'O' && o !== b && o !== handler) cost += 4 * Math.max(0, 10 - dist(o, at));
    }
    if (cost < best) {
      best = cost;
      spot = at;
    }
  }
  return { ...spot };
}

/**
 * A new possession: the point guard (or whoever is first) brings it over the top, the others in
 * their spots, each guarded by the defender at the same index.
 */
export function newPossession(ours: Hooper[], theirs: Hooper[], energy: number[], rand: () => number, defIQ = 0, theirEnergy: number[] = []): Possession {
  const bodies: Body[] = [];
  ours.forEach((p, i) => {
    const s = stretchesFloor(p) ? (p.pos === 'C' ? DRIFT[0] : DRIFT[3]) : SPOTS[p.pos] ?? DRIFT[i];
    const at = i === 0 ? { cx: 12, cz: (rand() - 0.5) * 6 } : { cx: s.cx - 3, cz: s.cz };
    const b = body(i, 'O', p, at, -1, energy[i] ?? 1);
    b.home = { ...s };
    bodies.push(b);
  });
  theirs.forEach((p, i) => {
    const man = bodies[i];
    const toRim = unit({ cx: RIM.cx - man.cx, cz: RIM.cz - man.cz });
    const b = body(5 + i, 'D', p, { cx: man.cx + toRim.cx * 4.5, cz: man.cz + toRim.cz * 4.5 }, i, theirEnergy[i] ?? 1);
    b.face = Math.PI;
    bodies.push(b);
  });
  const scheme = schemeFor(ours, rand);
  return {
    t: 0,
    clock: SHOT_CLOCK,
    bodies,
    handler: 0,
    ball: null,
    meter: null,
    finish: null,
    end: null,
    defIQ,
    events: ['scheme:' + scheme],
    rand,
    lastShot: null,
    passes: 0,
    fire: -1,
    target: null,
    scheme,
    trapper: null,
    trapped: false,
    sprinting: false,
    drive: undefined,
    playCall: undefined,
    callReadyAt: undefined,
    rebounder: undefined,
    rotation: undefined
  };
}

/**
 * The defense's look for a possession, read off the five it faces: it sags off a team that can't
 * shoot, traps a star ball handler, and otherwise mixes man-to-man with switching everything.
 */
function schemeFor(ours: Hooper[], rand: () => number): Scheme {
  const shooting = ours.reduce((a, p) => a + p.thr, 0) / Math.max(1, ours.length);
  const handle = ours[0]?.hnd ?? 60;
  const w: [Scheme, number][] = [
    ['man', 0.42],
    ['sag', clamp(0.14 + (70 - shooting) / 60, 0.06, 0.4)],
    ['switch', 0.2],
    ['trap', clamp(0.1 + (handle - 72) / 80, 0.05, 0.3)]
  ];
  let x = rand() * w.reduce((a, [, v]) => a + v, 0);
  for (const [k, v] of w) {
    x -= v;
    if (x <= 0) return k;
  }
  return 'man';
}

function unit(v: Pt): Pt {
  const l = Math.hypot(v.cx, v.cz) || 1;
  return { cx: v.cx / l, cz: v.cz / l };
}

function act(b: Body, a: Act, t: number) {
  if (b.act !== a) {
    if (b.act === 'cross') b.crossPlant = undefined;
    b.act = a;
    b.actAt = t;
  }
}

/** top speed in feet a second: 14 to 20.5 by speed rating, slowed by tiredness */
export function topSpeed(b: Body, withBall: boolean): number {
  const s = (lerp(14, 20.5, rate(b.p.spd, 30, 99)) + Math.max(0, Math.min(11, b.p.spd - 99)) * 0.12) * lerp(0.86, 1, b.energy);
  return withBall ? s * lerp(0.86, 0.95, rate(b.p.hnd)) : s;
}

/** acceleration, feet a second squared: 0 to top speed in about 0.6 s for a 45, 0.26 s for a 99 */
export function accelOf(b: Body): number {
  return lerp(28, 80, rate(b.p.acc, 45, 99)) + Math.max(0, Math.min(11, b.p.acc - 99)) * 0.6;
}

/** quickness for an on-ball matchup: speed and acceleration together */
const quick = (h: Hooper) => (h.spd + h.acc) / 2;

function steer(b: Body, tx: number, tz: number, speed: number, dt: number) {
  const dx = tx - b.cx;
  const dz = tz - b.cz;
  const d = Math.hypot(dx, dz);
  const want = d < 0.05 ? { x: 0, z: 0 } : { x: (dx / d) * Math.min(speed, d * 5), z: (dz / d) * Math.min(speed, d * 5) };
  const a = accelOf(b) * dt;
  b.vx += clamp(want.x - b.vx, -a, a);
  b.vz += clamp(want.z - b.vz, -a, a);
}

function move(b: Body, dt: number) {
  b.cx = clamp(b.cx + b.vx * dt, -6, MAX_CX);
  b.cz = clamp(b.cz + b.vz * dt, -MAX_CZ, MAX_CZ);
  if (b.h > 0 || b.vh > 0) {
    b.h += b.vh * dt;
    b.vh -= 34 * dt;
    if (b.h <= 0) {
      b.h = 0;
      b.vh = 0;
      if (b.airPass) delete b.airPass;
      if (b.bumped) {
        // the and-one: he absorbed the contact and lands off balance
        b.bumped = false;
        b.act = 'stumble';
      }
    }
  }
}

function end(p: Possession, kind: EndKind, points: number, text: string, who: number) {
  if (p.end) return;
  p.end = { kind, points, text, who };
  p.events.push('end:' + kind);
}

/** The defender nearest a point among those in front of the shooter (between him and the rim). */
function closest(p: Possession, at: Body): { d: Body; r: number } {
  let best = p.bodies[5];
  let r = 99;
  const toRim = unit({ cx: RIM.cx - at.cx, cz: RIM.cz - at.cz });
  for (const d of p.bodies) {
    if (d.side !== 'D') continue;
    const dx = d.cx - at.cx;
    const dz = d.cz - at.cz;
    const ahead = dx * toRim.cx + dz * toRim.cz;
    // a man behind him counts for less: a contest from the side or behind is weaker
    const x = Math.hypot(dx, dz) + (ahead < 0 ? 2.2 : 0);
    if (x < r) {
      r = x;
      best = d;
    }
  }
  return { d: best, r };
}

/** How open a man is: his space from the nearest defender. */
export function openness(p: Possession, b: Body): number {
  let r = 99;
  for (const d of p.bodies) if (d.side === 'D') r = Math.min(r, dist(d, b) + (p.t < d.stunUntil ? 4 : 0));
  return r;
}

/**
 * The contest on a shooter right now: the closest defender's distance, made tighter by his reach
 * over the shooter (height and leap) and his perimeter defense, looser if he's stumbling.
 */
export function contestOf(p: Possession, s: Body): Contest {
  const { d, r } = closest(p, s);
  // "make him land": a man who bit on the pump fake and is still in the air contests one tier
  // lighter than he would have standing in the same spot (nba-2)
  const baited = d.baitedAt !== undefined && d.h > 0.2 && p.t - d.baitedAt < 1.2;
  if (p.t < d.stunUntil && !baited) return r < 3 ? 'light' : 'open';
  // Codex. The extra reach of a leaper requires a real contest off the
  // floor. A defender who bought the fake has already missed that window.
  const leap = d.h > 1 && !baited ? 0.6 + clamp((d.p.vrt - s.p.vrt) / 30, -0.6, 0.7) : 0;
  // Use a paint defender's interior rating near the cup. Blend through
  // the lane so a single step across a boundary cannot flip a matchup.
  const inside = clamp((14 - dist(s, RIM)) / 8, 0, 1);
  const toward = unit({ cx: RIM.cx - s.cx, cz: RIM.cz - s.cz });
  const behind = (d.cx - s.cx) * toward.cx + (d.cz - s.cz) * toward.cz < -0.7;
  // A defender on the side of a pull-up contests less than a defender
  // squared to the release. A skilled scorer can shoot over a switch.
  const lateral = Math.abs((d.cz - s.cz) * toward.cx - (d.cx - s.cx) * toward.cz) / Math.max(0.1, r);
  const shoulder = behind ? 1.95 : 1.06 * lateral * lateral * (1 - inside);
  const gather = p.meter?.style;
  const square = gather !== 'pullup' || s.idx !== p.handler ? 0 : 0.55 * rate(s.p.hnd, 68, 96);
  const grade = gradeAt(s, d, r, inside, shoulder, square, leap);
  return baited ? CONTESTS[Math.max(0, CONTESTS.indexOf(grade) - 1)] : grade;
}

// The same pressure and reach grade both a real contest and an
// estimated one. The preview supplies a projected separation only.
function gradeAt(s: Body, d: Body, r: number, inside: number, shoulder: number, square: number, leap: number): Contest {
  const reach = (d.p.ht - s.p.ht) / 12 + (d.p.vrt - s.p.vrt) / 120 + leap;
  const skill = lerp(d.p.prd, d.p.ind, inside);
  const clampDef = lerp(0.6 * badgeMult(d.p, 'clamps'), 0.45 * badgeMult(d.p, 'rim-protector'), inside);
  // A strong body also squeezes the release at close range. Fade the
  // leverage out over the last step and outside the paint.
  const pressure = clamp((d.p.str - s.p.str) / 32, -0.42, 0.64) * clamp((3.6 - r) / 1.55, 0, 1) * inside;
  const eff = r - pressure - reach * 0.7 - clampDef - (skill - 70) / 30 + shoulder + square;
  return eff >= 4.2 ? 'open' : eff >= 2.6 ? 'light' : eff >= 1.0 ? 'heavy' : 'smothered';
}

const CONTESTS: Contest[] = ['open', 'light', 'heavy', 'smothered'];

/**
 * A late closeout caps the contest. Over 6.25 feet at the gather is open, over 4.25 feet
 * allows a light hand and over 2.5 feet allows a heavy contest. Catch-and-shoot,
 * a step-back and coming off a screen pay off (before, even a closeout from 9 feet was 'light').
 */
export function closeoutCap(c: Contest, room: number | undefined): Contest {
  if (room === undefined) return c;
  const cap = room >= 6.25 ? 0 : room >= 4.25 ? 1 : room >= 2.5 ? 2 : 3;
  return CONTESTS[Math.min(CONTESTS.indexOf(c), cap)];
}

/** How much of the green window a contest leaves, and what it does to a release outside it. */
const CONTEST_WINDOW: Record<Contest, number> = { open: 1, light: 0.7, heavy: 0.4, smothered: 0.15 };
const CONTEST_MAKE: Record<Contest, number> = { open: 1, light: 0.84, heavy: 0.52, smothered: 0.3 };
/** at the rim a hand in the face matters less than on a jumper: the window shrinks less, and so
 * does a finish's chance */
const RIM_WINDOW: Record<Contest, number> = { open: 1, light: 0.85, heavy: 0.65, smothered: 0.45 };
const RIM_MAKE: Record<Contest, number> = { open: 1, light: 0.93, heavy: 0.7, smothered: 0.5 };

/**
 * A shot rating as 0-1 for the jump-shot curve: 40 to 99, then 0.02 a point above 99 (at most 11
 * points: a 110 plays like a 99 with a touch more, never unbounded).
 */
export function shotQ(r: number): number {
  return clamp((r - 40) / 59, 0, 1) + (r > 99 ? Math.min(11, r - 99) * 0.02 : 0);
}
/** an unclamped lerp for a q that can run a little past 1 above 99 */
const ext = (a: number, b: number, q: number) => a + (b - a) * Math.max(0, q);

/** Deep threes past 26 feet: Limitless (by tier) keeps most of his touch. */
function deepFactor(b: Body, d: number, floor: number): number {
  if (d <= 26) return 1;
  const tier = badgeTier(b.p, 'limitless', b.p.thr);
  const fall = lerp(1, floor, (d - 26) / 6);
  return tier ? Math.max(fall, lerp(0.8, 0.92, (tier - 1) / 4)) : fall;
}

/** A jumper's chance released just outside the green, open (timing and the contest come off it). */
function offGreenBase(b: Body, kind: ShotKind, d: number): number {
  const rt = shotRating(b, kind);
  if (kind === 'layup') return lerp(0.42, 0.82, rate(rt, 40, 97));
  const q = shotQ(rt);
  // the plan's curve (GAMEPLAY-RATINGS.md): an open three released just off green is 6% for a 40
  // shooter, 40% for a 99; mid-range and close a little easier
  const base = kind === 'three' ? 0.06 : kind === 'mid' ? 0.1 : 0.14;
  const v = ext(base, base + 0.34, q);
  return kind === 'three' ? v * deepFactor(b, d, 0.5) : v;
}

/** How a shooter's make chance falls away outside the green (seconds): a great shooter's touch
 * forgives a near miss, a poor one's doesn't. */
function touchWidth(b: Body, kind: ShotKind): number {
  return kind === 'layup' ? 0.065 : ext(0.014, 0.03, shotQ(shotRating(b, kind)));
}

/** The best a perfect release can do through a contest (jumpers): rating-scaled, 2K-style. */
function perfectCap(b: Body, kind: ShotKind, contest: Contest): number {
  if (kind === 'layup') return { open: 1, light: 0.97, heavy: 0.79, smothered: 0.48 }[contest];
  if (contest === 'open') return 1;
  const q = shotQ(shotRating(b, kind));
  const [lo, hi] = contest === 'light' ? [0.8, 0.97] : contest === 'heavy' ? [0.32, 0.62] : [0.1, 0.3];
  // Deadeye (by tier) takes part of the contest off a matching jump shot
  const dead = badgeMult(b.p, 'deadeye', shotRating(b, kind));
  return Math.min(0.99, ext(lo, hi, q) + dead * (1 - ext(lo, hi, q)) * 0.25);
}

/** The rating that matters for a shot from here. */
function shotRating(b: Body, kind: ShotKind): number {
  const p = b.p;
  return kind === 'three' ? p.thr : kind === 'mid' ? p.mid : kind === 'close' ? p.cls : kind === 'layup' ? p.lay : p.ddk;
}

function shotKindAt(b: Body): ShotKind {
  const d = dist(b, RIM);
  if (isThree(b)) return 'three';
  if (d > 14) return 'mid';
  return 'close';
}

/** Base jump-shot half-window in seconds before bonuses. */
export const GREEN_W = 0.036;

/**
 * Half the green window (seconds) for this shooter on this shot under this contest. Arcade: a good
 * open shooter's window is wide; a poor shooter's is a sliver; deep threes past his range shrink it.
 */
export function greenWindow(p: Possession, b: Body, kind: ShotKind, contest: Contest): number {
  const r = shotRating(b, kind);
  // Difficulty scales timing tolerance, never the underlying card. An open perfect release is
  // rewarded; perfect timing through a set defender still has to beat the contest.
  let w = GREEN_W * (0.12 + 0.88 * Math.pow(rate(r, 45, 97), 1.6));
  if (kind === 'layup') w = 0.07 * Math.pow(rate(r, 40, 97), 1.2);
  const d = dist(b, RIM);
  if (kind === 'three') w *= deepFactor(b, d, 0.4);
  const cw = (kind === 'layup' ? RIM_WINDOW : CONTEST_WINDOW)[contest];
  // Deadeye works on the jump shot it was earned with, by tier (Bronze 35% .. Legend all of it)
  const dead = kind === 'layup' ? 0 : badgeMult(b.p, 'deadeye', r);
  w *= cw + (1 - cw) * 0.5 * dead;
  if (p.fire === b.idx) w *= 1.2;
  const motion = Math.hypot(b.vx, b.vz);
  const balance = kind === 'layup' ? 1 : lerp(1, 0.72 + 0.2 * rate(b.p.hnd, 55, 96), (motion - 3) / 13);
  const rhythm = b.lastCatchAt !== undefined && p.t - b.lastCatchAt < 0.85 && motion < 4 ? 1.16 * (1 + 0.12 * (b.dimed ?? 0)) : 1;
  const clean = contest === 'open' || contest === 'light';
  const patient = clean && kind !== 'layup' && motion < 4;
  // On lower difficulties buy a little more time to square up on an
  // imperfect look. A clean Pro set shot still uses the same skill curve.
  const ease = Math.max(0, -p.defIQ);
  const pullup = kind === 'mid' || kind === 'close' ? rate(r, 60, 94) * 0.005 : 0;
  // A composed pull-up rewards a practiced scorer, even in a tight
  // matchup. The contest still limits the probability at perfect timing.
  // Give a planted shooter a readable mark on a clean, in-range three.
  const arc = patient && kind === 'three' ? 0.002 * rate(r, 78, 92) * deepFactor(b, d, 0.4) * cw : 0;
  const extra = arc + (patient ? 0.0012 : 0) + pullup * cw + (clean ? 0.033 : 0.023) * ease;
  return Math.max(clean ? 0.006 : 0.003, w * lerp(0.85, 1, b.energy) * (1 - 0.16 * p.defIQ) * balance * rhythm + extra);
}

/** Continuous timing response: being one frame outside green is not a sudden 60% penalty.
 * This is our arcade model, inspired by published 2K timing/contest principles, not its proprietary formula. */
export function releaseProbability(p: Possession, b: Body, kind: ShotKind, contest: Contest, off: number, green: number, previewFade?: number): number {
  const rim = kind === 'layup';
  const perfect = perfectCap(b, kind, contest);
  const cm = (rim ? RIM_MAKE : CONTEST_MAKE)[contest];
  const base = Math.min(perfect, offGreenBase(b, kind, dist(b, RIM)) * cm);
  const missBy = Math.max(0, Math.abs(off) - green);
  const touch = Math.exp(-Math.pow(missBy / touchWidth(b, kind), 1.35));
  const latePenalty = lerp(1, 0.35, missBy / 0.26);
  // A midrange specialist with a hand to the side can finish a nearly
  // timed release. A square block attempt still sets the same hard ceiling.
  const touchBonus = kind === 'mid' ? 0.18 * shotQ(b.p.mid) * (1 - touch) : 0;
  // Timing a retreat is learnable. A perfectly timed jumper still earns
  // the full make chance. Fading before the feet are set punishes misses
  // more than a planted shot, especially with a weak handle.
  const fade = previewFade ?? (p.handler === b.idx && p.meter?.kind === kind ? p.meter.retreat ?? 0 : 0);
  const leaning = fade * (1 - touch);
  const probability = (base + (perfect - base) * (touch + touchBonus)) * latePenalty * (1 - leaning);
  return clamp(probability * (p.fire === b.idx && missBy > 0 ? 1.05 : 1), 0.01, perfect);
}

/**
 * What a shot from here is worth to a shooter with release timing of spread `sd` (seconds): the
 * chance it goes in (green or not) times its points. For the AI's choices.
 */
export function shotValue(p: Possession, b: Body, sd: number): { kind: ShotKind; contest: Contest; value: number } {
  const kind = shotKindAt(b);
  const contest = contestOf(p, b);
  const w = greenWindow(p, b, kind, contest);
  // the chance of a green with a normal spread of release timing
  const z = w / Math.max(0.005, sd);
  const pGreen = clamp(1 - 2 * normTail(z), 0, 1);
  const miss = releaseProbability(p, b, kind, contest, Math.max(w, sd * 0.85), w);
  const pm = pGreen * releaseProbability(p, b, kind, contest, 0, w) + (1 - pGreen) * miss;
  return { kind, contest, value: pm * (kind === 'three' ? 3 : 2) };
}

/** A person's thumb on the release: within about 70 ms of the top either way (the live % assumes it). */
const THUMB = 0.07;

/**
 * The live shot %: the chance a shot from here goes in with an ordinary release, as the game shows
 * it under the ball handler (and over an open teammate when you aim a pass). Near the rim, the
 * finish he'd get (layup or dunk), the block risk taken off.
 */
export function shotChance(p: Possession, b: Body): number {
  return shotChanceWith(p, b, contestOf(p, b));
}

/** A diagonal catch needs momentum toward the rim. Start farther
 * out and the gather also requires a better dunk rating. */
function canLaunch(b: Body, distance: number, forward: number) {
  return distance < 11.5 && forward > 6 && b.p.ddk >= 68 + 3.25 * Math.max(distance - 6, 0);
}

// Codex (OpenAI) · The read at the player's feet and the actual gather
// share the finish rules. Only a committed attempt draws a random number.
function atBasket(d: number, speed: number, toward: number) {
  return d < 6 || (d < 11.5 && toward > 0.45 && speed > 5);
}

function finishForm(b: Body, d: number, speed: number, toward: number, inWay: boolean): ShotKind {
  const pp = b.p;
  if (canLaunch(b, d, speed * toward) && (!inWay || pp.ddk >= 75)) return 'dunk';
  if (d < 5.5 && pp.sdk >= 72 && speed < 7) return 'standdunk';
  return 'layup';
}

function wallStrength(p: Possession, def: Body, pp: Hooper) {
  let helpers = 0;
  for (const o of p.bodies) if (o.side === 'D' && o !== def && p.t >= o.stunUntil && dist(o, RIM) < 8) helpers++;
  return 0.5 * def.p.blk + 0.5 * def.p.ind + (def.p.ht - pp.ht) * 3 + (def.p.vrt - pp.vrt) / 4 + helpers * 5;
}

/** The same with the contest given (a pass target's, as it will be once his man closes out). */
export function shotChanceWith(p: Possession, b: Body, contest: Contest): number {
  const d = dist(b, RIM);
  const speed = Math.hypot(b.vx, b.vz);
  const toward = speed > 0.5 ? (b.vx * (RIM.cx - b.cx) + b.vz * (RIM.cz - b.cz)) / (speed * Math.max(d, 0.01)) : 0;
  const { d: def, r } = closest(p, b);
  if (atBasket(d, speed, toward)) {
    const inWay = r < 4.2 && p.t >= def.stunUntil;
    let kind = finishForm(b, d, speed, toward, inWay);
    let layup = kind === 'layup' ? 1 : 0;
    if (inWay && !layup) {
      // Average the wall's ±6 variation. A preview must never sample p.rand.
      if (has(b.p, 'posterizer')) kind = 'contact';
      else layup = clamp((wallStrength(p, def, b.p) - b.p.ddk + 10) / 12, 0, 1);
    }
    return finishRead(p, b, kind, contest, def, r, d, layup);
  }
  const kind = shotKindAt(b);
  const shot = p.handler === b.idx ? closeoutRead(p, b, def, r, d, speed, contest) : contest;
  const block = r < 3.5 ? jumperBlock(b, def, shot, kind) : 0;
  return ordinaryReleaseChance(p, b, kind, contest, shot, speed) * (1 - block);
}

// The timing window belongs to the gather. Coverage can change by
// release. Reuse both halves of the same symmetric ±70 ms thumb model.
function ordinaryReleaseChance(p: Possession, b: Body, kind: ShotKind, gather: Contest, shot: Contest, speed = 0): number {
  let green = greenWindow(p, b, kind, gather);
  let fade = 0;
  if (kind !== 'layup' && b.act === 'stepback' && speed > 6) {
    const balance = retreatBalance(b, kind);
    const drift = retreatDrift(b);
    fade = retreatPenalty(balance, drift);
    green *= retreatWidth(balance, drift);
  }
  let sum = 0;
  for (let i = 0; i < 4; i++) sum += releaseProbability(p, b, kind, shot, (i + 0.5) * (THUMB / 4), green, fade);
  return sum / 4;
}

function jumperStyle(p: Possession, b: Body, speed: number): 'catch' | 'pullup' | 'set' {
  return b.lastCatchAt !== undefined && p.t - b.lastCatchAt < 0.85 && speed < 4 ? 'catch' : speed > 6 ? 'pullup' : 'set';
}

// One-step estimate for a thumb release.
// A late or off-balance defender cannot erase the shooter's space.
function closeoutRead(p: Possession, b: Body, def: Body, r: number, d: number, speed: number, now: Contest): Contest {
  if (r >= 6.25) return 'open';
  if (p.t < def.stunUntil || def.h > 0.2 || d < 0.01) return now;
  const dx = def.cx - b.cx, dz = def.cz - b.cz;
  const nx = (RIM.cx - b.cx) / d, nz = (RIM.cz - b.cz) / d;
  const front = dx * nx + dz * nz;
  if (front < 0 || flyByTime(def, dx, dz, r)) return now;
  const style = jumperStyle(p, b, speed);
  const time = releaseTempo(b.p, style) - GATHER_S;
  const into = -(dx * def.vx + dz * def.vz) / Math.max(0.1, r);
  const cover = Math.min(topSpeed(def, false), into + 0.5 * accelOf(def) * time) * time;
  const drift = (b.vx * nx + b.vz * nz) * GATHER_S;
  const side = Math.abs(dx * nz - dz * nx) / Math.max(0.1, r);
  if (front - drift < 0.4 || side > 0.74 || r - drift - cover > 3.2) return now;
  // A balanced closeout can get to arm's length. Preserve the real
  // cap on late closeouts and the shooter's pull-up skill.
  const separation = Math.max(2, r - drift - cover);
  const inside = clamp((14 - d) / 8, 0, 1);
  const grade = gradeAt(b, def, separation, inside, 0, style === 'pullup' ? 0.55 * rate(b.p.hnd, 68, 96) : 0, 0);
  return closeoutCap(CONTESTS[Math.max(CONTESTS.indexOf(now), CONTESTS.indexOf(grade))], r);
}

function finishRead(p: Possession, b: Body, kind: ShotKind, now: Contest, cd: Body, cr: number, d: number, layup: number) {
  // At speed the nearest man to the dribbler can be trailing him. A
  // second defender already at the basket will challenge the finish.
  let shot = now;
  if (d > 1 && (now === 'open' || now === 'light')) {
    let guard: Body | null = null;
    let gap = 5;
    for (const o of p.bodies) {
      if (o.side !== 'D' || p.t < o.stunUntil || (o.beatenAt !== undefined && p.t - o.beatenAt < 0.6)) continue;
      const r = dist(o, RIM);
      if (r < gap && r < d + 1) {
        guard = o;
        gap = r;
      }
    }
    if (guard) {
      cd = guard;
      cr = Math.max(1.7, gap - 1.8);
      shot = gradeAt(b, cd, cr, 1, 0, 0, 0);
    }
  }
  const anchor = paintAnchor(p, cd, cr);
  const spacing = crowdEstimate(rimCrowd(p, b, cd));
  let pm = 0;
  if (layup < 1) {
    const dunk = dunkChance(b, kind, shot, cd);
    const block = finishBlock(b, kind, cd, cr, anchor, false);
    pm += (1 - layup) * (1 - block) * finishChance(b, kind, shot, cd, anchor, spacing, dunk, false);
  }
  if (layup > 0) {
    const touch = ordinaryReleaseChance(p, b, 'layup', now, shot);
    const green = greenWindow(p, b, 'layup', now);
    const block = lerp(finishBlock(b, 'layup', cd, cr, anchor, false), finishBlock(b, 'layup', cd, cr, anchor, true), green / THUMB);
    pm += layup * (1 - block) * finishChance(b, 'layup', shot, cd, anchor, spacing, touch, false);
  }
  return pm;
}

/** the chance a normal variable is above z */
function normTail(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989423 * Math.exp((-z * z) / 2);
  const q = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z >= 0 ? q : 1 - q;
}

// ---------- actions ----------

/**
 * SHOOT pressed: a jump shot (the meter starts), or near the rim a finish. What finish is up to
 * his ratings: a dunker throws it down, a posterizer dunks through a defender in his way, anyone
 * else lays it up.
 */
export function pressShoot(p: Possession, opts: { at?: number; provisional?: boolean } = {}) {
  if (p.handler === null || p.ball || p.end || p.meter || p.finish) return;
  // a person's touch: the meter counts from the touch itself (its timestamp, in game time), never
  // from the 60 Hz step that happened to hear it
  // A touch can land in the small interval between the last simulated step
  // and the next repaint. Keep that fraction on both the press and the lift.
  const t0 = opts.at !== undefined ? clamp(opts.at, p.t - 0.25, p.t + 1 / 30) : p.t;
  const b = p.bodies[p.handler];
  const d = dist(b, RIM);
  const speed = Math.hypot(b.vx, b.vz);
  const toward = speed > 0.5 ? (b.vx * (RIM.cx - b.cx) + b.vz * (RIM.cz - b.cz)) / (speed * Math.max(d, 0.01)) : 0;
  // at the rim, or running at it from the edge of the paint on: a finish, never a jumper
  if (atBasket(d, speed, toward)) {
    const { d: def, r } = closest(p, b);
    const inWay = r < 4.2 && p.t >= def.stunUntil;
    const pp = b.p;
    let kind = finishForm(b, d, speed, toward, inWay);
    if (kind !== 'layup' && inWay) {
      // a man set in the way: an elite dunker goes up through him, an ordinary one lays it in around
      // him (shot blocking, interior defense, size and bounce against the dunk rating). Before, any
      // 75 dunker threw it down over an even defender, so 60% of AI rim attempts were 93% dunks.
      // (a second man in the paint makes it harder still; and it's a read, not a certainty)
      const wall = wallStrength(p, def, pp) + (p.rand() - 0.5) * 12 > pp.ddk - 4;
      kind = has(pp, 'posterizer') ? 'contact' : wall ? 'layup' : kind;
    }
    // from further out he takes a step or two more before he goes up, from about 7 feet
    const gather = kind === 'standdunk' ? 0.2 : Math.min(0.7, Math.max(0.26, (d - 7) / Math.max(speed, 6)));
    p.finish = { kind, t0: p.t, tUp: p.t + gather, target: inWay ? def.idx : null };
    act(b, kind === 'layup' ? 'layup' : kind === 'contact' ? 'contact' : kind === 'standdunk' ? 'standdunk' : 'dunk', p.t);
    p.events.push('gather:' + kind);
    if (kind === 'layup') p.meter = { t0, top: LAYUP_TOP, green: greenWindow(p, b, 'layup', contestOf(p, b)), kind: 'layup', room: closest(p, b).r };
    return;
  }
  const kind = shotKindAt(b);
  const contest = contestOf(p, b);
  const style = jumperStyle(p, b, speed);
  const top = releaseTempo(b.p, style);
  b.shotTempo = JUMPER_TOP / top;
  b.loadTime = 0;
  p.meter = { t0, top, style, green: greenWindow(p, b, kind, contest), kind, room: closest(p, b).r };
  if (b.act === 'stepback' && style === 'pullup') setRetreat(p.meter, b);
  if (opts.provisional) {
    // he gathers; he leaves the floor at GATHER_S unless a tap or a swipe takes it back first
    p.meter.gather = true;
    p.meter.gatherAt = p.t;
    return;
  }
  rise(p, b);
}

function retreatBalance(b: Body, kind: ShotKind) {
  return rate((b.p.hnd + shotRating(b, kind)) / 2, 62, 98);
}
function retreatDrift(b: Body) {
  return clamp(Math.sqrt(b.vx * b.vx + b.vz * b.vz) / 15, 0, 1);
}
const retreatPenalty = (balance: number, drift: number) => drift * (0.84 - 0.52 * balance);
const retreatWidth = (balance: number, drift: number) => 1 - (0.45 - 0.3 * balance) * drift;

function setRetreat(m: Meter, b: Body) {
  const balance = retreatBalance(b, m.kind);
  const drift = retreatDrift(b);
  m.retreat = retreatPenalty(balance, drift);
  m.green *= retreatWidth(balance, drift);
}

/** A person's SHOOT stays a gather this long before he goes up (the tap / swipe window, 120 ms + a frame's grace). */
export const GATHER_S = 0.125;

/** The jumper goes up: the jump, and the nearest defender closing out with him. */
function rise(p: Possession, b: Body) {
  const m = p.meter;
  const provisional = !!m?.gather;
  if (m?.gather) {
    // A gather can still carry us over the arc before leaving the floor.
    // Resolve the real location once and lock the rating, meter and points.
    const kind = shotKindAt(b);
    if (kind !== m.kind) {
      m.kind = kind;
      m.green = greenWindow(p, b, kind, contestOf(p, b));
      if (m.retreat !== undefined) setRetreat(m, b);
    }
    delete m.gather;
  }
  const before = { at: p.t, vx: b.vx, vz: b.vz, act: b.act, actAt: b.actAt, crossPlant: b.crossPlant };
  act(b, 'shoot', p.t);
  b.loadTime = provisional && m ? clamp(p.t - m.t0, 0, m.top * 0.65) : 0;
  b.vh = 12.5;
  b.h = 0.01;
  b.vx *= 0.25;
  b.vz *= 0.25;
  p.events.push('rise');
  // the nearest defender closes out and goes up with him
  const { d: cd, r } = closest(p, b);
  // A defender has to be on balance, close enough and in front to jump
  // with the shooter. A fly-by or a late help rotation gets a running closeout.
  const dx = cd.cx - b.cx, dz = cd.cz - b.cz;
  const rim = unit({ cx: RIM.cx - b.cx, cz: RIM.cz - b.cz });
  const inFront = dx * rim.cx + dz * rim.cz > -0.55;
  const runningAway = cd.vx * dx + cd.vz * dz > 3.5 * r;
  const reach = 2.84 + 0.97 * rate(cd.p.prd) + 0.33 * rate(cd.p.vrt) + 0.56 * p.defIQ;
  const near = r < reach && p.t >= cd.stunUntil && cd.h === 0 && inFront && !runningAway;
  const drift = near ? flyByTime(cd, dx, dz, r) : 0;
  if (m && drift) m.flyBy = { def: cd.idx, recoverAt: p.t + drift };
  const goes = near && !drift && p.guard?.idx !== cd.idx;
  // a person's gather: remember what the rise changed, so a tap heard a few frames late is still a pump fake
  if (provisional && m) m.rose = { ...before, def: goes ? cd.idx : null, dh: cd.h, dvh: cd.vh, dvx: cd.vx, dvz: cd.vz, dAct: cd.act, dActAt: cd.actAt };
  if (goes) {
    act(cd, 'contest', p.t);
    cd.vh = lerp(10, 13.5, rate(cd.p.vrt));
    cd.h = 0.01;
    // Push off the outside foot. Keep some lateral momentum in the air.
    const push = clamp((r - 1.85) * 1.7, 0, 3.3) / Math.max(0.5, r);
    cd.vx = cd.vx * 0.32 - dx * push;
    cd.vz = cd.vz * 0.32 - dz * push;
  }
}

/** How long after a provisional gather rose a tap's lift can still take it back (three 60 Hz frames). */
export const UNRISE_S = 0.06;

/**
 * Take back a provisional gather's rise (nba-2 fix): the gesture says the touch was a tap, but its lift
 * reached the game a frame or three after the gather's rise. He comes back down as if he never went
 * up, and so does the man who closed out with him; the caller then plays the pump fake. Only while
 * nothing has happened since: the ball not released, no finish, at most UNRISE_S after the rise.
 */
export function unrise(p: Possession, within = UNRISE_S): boolean {
  const m = p.meter;
  if (!m?.rose || m.gather || m.off !== undefined || p.handler === null || p.ball || p.finish || p.end) return false;
  if (p.t - m.rose.at > within + 1e-9) return false;
  const b = p.bodies[p.handler];
  const r = m.rose;
  b.h = 0;
  b.vh = 0;
  b.vx = r.vx;
  b.vz = r.vz;
  b.act = r.act;
  b.actAt = r.actAt;
  b.crossPlant = r.crossPlant;
  if (r.def !== null) {
    const d = p.bodies[r.def];
    d.h = r.dh;
    d.vh = r.dvh;
    d.vx = r.dvx;
    d.vz = r.dvz;
    d.act = r.dAct;
    d.actAt = r.dActAt;
  }
  p.meter = null;
  p.events.push('unrise');
  return true;
}

/** The top of a jump shot's meter (seconds after SHOOT): the green, and where the drawing puts
 * the release at the height of his jump. A layup's comes sooner. */
export const JUMPER_TOP = 0.52;

/** The release stays learnable for a given player. Quick shot prep, handles
 * and a compact build shorten the load. Everyone shares the gesture thresholds.
 * The meter, the pose and the autopilot all consume the exact same duration. */
export function releaseTempo(p: Hooper, style: 'catch' | 'pullup' | 'set'): number {
  const base = style === 'catch' ? 0.45 : style === 'pullup' ? 0.59 : JUMPER_TOP;
  const range = style === 'pullup' ? p.mid : Math.max(p.mid, p.thr);
  const prep = 0.64 * range + 0.36 * p.hnd;
  const size = (p.ht - 78) * 0.0025 + (p.wt - 215) * 0.00013;
  return base + clamp(size - (prep - 75) * 0.0013, -0.046, 0.055);
}
export const LAYUP_TOP = 0.42;

/** A system-canceled held jumper is not a release. Committed finishes/shots keep playing. */
export function cancelShoot(p: Possession): boolean {
  // a gather that never left the floor goes back for free; a finish already under way plays on
  if (p.meter?.gather && cancelGather(p)) return true;
  if (p.finish) {
    p.finish.committed = true;
    return false;
  }
  if (!p.meter || p.meter.off !== undefined || p.handler === null || p.ball || p.end) return false;
  p.meter = null;
  act(p.bodies[p.handler], 'land', p.t);
  return true;
}

/**
 * Take back a gather that hasn't left the floor (a person's SHOOT turned into a tap or a swipe): the
 * provisional jumper, or a finish still on its gather steps. Free: no time, no animation to wait out.
 */
export function cancelGather(p: Possession): boolean {
  if (p.handler === null || p.ball || p.end) return false;
  const b = p.bodies[p.handler];
  if (p.meter?.gather) {
    p.meter = null;
    return true;
  }
  if (p.finish && !p.finish.committed && p.t < p.finish.tUp && p.meter?.off === undefined && b.h === 0 && b.vh === 0 && p.finish.kind !== 'oop') {
    p.finish = null;
    p.meter = null;
    act(b, 'dribble', p.t);
    return true;
  }
  return false;
}

/** One pump fake per this many seconds, and how long the ball stays up. */
export const PUMP_EVERY = 0.8;
export const PUMP_T = 0.34;

/**
 * A pump fake (SHOOT tapped, nba-2): the ball comes up and he stays down. His closest defender bites
 * (leaves his feet) by the shooter's threat from there against the defender's perimeter defense and
 * the defense's discipline, a seeded draw. A man who bit and is still in the air contests a tier
 * lighter (contestOf). Never a shot; at most one per PUMP_EVERY.
 */
export function pumpFake(p: Possession): boolean {
  if (p.handler === null || p.ball || p.end) return false;
  const h = p.bodies[p.handler];
  const loadingFinish = p.finish && !p.finish.committed && p.t < p.finish.tUp && p.meter?.off === undefined;
  if (h.h > 0.05 || (p.meter && !p.meter.gather && !loadingFinish) || (p.finish && !loadingFinish)) return false;
  cancelGather(p);
  if (p.t - (h.pumpAt ?? -9) < PUMP_EVERY) return false;
  h.pumpAt = p.t;
  act(h, 'pump', p.t);
  h.vx *= 0.4;
  h.vz *= 0.4;
  const { d, r } = closest(p, h);
  if (r < 7 && p.t >= d.stunUntil && d.h === 0) {
    const near = dist(h, RIM) < 10;
    const threat = near ? (h.p.lay + h.p.cls) / 2 : shotRating(h, shotKindAt(h));
    const learned = d.baitedAt !== undefined && p.t - d.baitedAt < 5 ? 0.12 + 0.14 * rate(d.p.prd) : 0;
    const bite = clamp(0.2 + (threat - 70) / 110 - (d.p.prd - 70) / 160 - 0.12 * p.defIQ + (r < 4 ? 0.06 : 0) - learned, 0.04, 0.62);
    if (p.rand() < bite) {
      d.baitedAt = p.t;
      act(d, 'contest', p.t);
      d.vh = lerp(10, 13.5, rate(d.p.vrt));
      d.h = 0.01;
      // in the air he can't change direction: he comes down where he jumped
      d.stunUntil = p.t + ((2 * d.vh) / 34) * 0.9;
      d.vx *= 0.3;
      d.vz *= 0.3;
      p.events.push('pump:bit:' + d.idx);
      return true;
    }
  }
  p.events.push('pump');
  return true;
}

/** Rebound timing is a real jump/reach, never a pre-selected possession roll. */
export function jumpRebound(p: Possession): boolean {
  if (p.end || p.ball?.kind !== 'loose' || p.rebounder === undefined) return false;
  const b = p.bodies[p.rebounder];
  if (!b || b.h > 0.05 || (b.reboundAt !== undefined && p.t - b.reboundAt < 0.65)) return false;
  reboundJump(p, b);
  return true;
}

export function reboundJump(p: Possession, b: Body) {
  b.reboundAt = p.t;
  b.vh = lerp(10, 14.5, rate(b.p.vrt, 35, 99)) * lerp(0.85, 1, b.energy);
  b.h = 0.01;
  act(b, 'rebound', p.t);
  p.events.push('board-jump');
}

/**
 * SHOOT let go: the jump shot (or layup) leaves his hands, timed against the green window. `lag`
 * (seconds) is taken off a person's release: a phone shows the meter a little behind and hears the
 * finger come up a little after, so what they saw when they let go was that much earlier.
 */
export function releaseShoot(p: Possession, lag = 0) {
  const m = p.meter;
  if (!m || p.handler === null || p.end || m.off !== undefined) return;
  const b = p.bodies[p.handler];
  // let go before the gather even left the floor: he goes up now, and it's an early release
  if (m.gather) rise(p, b);
  const held = p.t - m.t0 - lag;
  const off = held - m.top;
  m.off = clamp(off / 0.25, -1, 1);
  m.greened = Math.abs(off) <= m.green;
  if (m.kind === 'layup') return; // the layup goes up at the top of the finish; its timing is kept
  shoot(p, b, m.kind, m.greened, off, m.green);
}

// A hand on the release can block a smothered shot, even with excellent timing.
function jumperBlock(b: Body, cd: Body, contest: Contest, kind: ShotKind) {
  return contest === 'smothered' && kind !== 'layup' ? clamp(0.04 + (cd.p.blk - 60) / 250 + (cd.p.ht - b.p.ht) / 120, 0.02, 0.22) : 0;
}

/** A manual leap needs the right player, a live hand and an actual release.
 * The same single block roll resolves it. A late reach cannot alter a ball in flight. */
function challenge(p: Possession, cd: Body, r: number, contest: Contest, base: number, finish: boolean): number {
  if (cd.challengeAt === undefined || cd.h < 0.45 || cd.act !== 'contest' || p.t < cd.stunUntil) return base;
  const age = p.t - cd.challengeAt;
  if (age < 0.08 || age > 0.58 || r > 3.7 || contest === 'open') return base;
  const timing = clamp(1 - Math.abs(age - 0.3) / 0.28, 0, 1);
  const quality = timing * clamp((4 - r) / 1.9, 0, 1) * (contest === 'light' ? 0.4 : 1);
  return Math.min(0.58, base + quality * (0.13 + 0.19 * rate(cd.p.blk) + 0.06 * rate(finish ? cd.p.ind : cd.p.prd)));
}

function shoot(p: Possession, b: Body, kind: ShotKind, greened: boolean, off: number, green: number) {
  const r = p.rand;
  const contest = closeoutCap(contestOf(p, b), p.meter?.room);
  const { d: cd, r: cr } = closest(p, b);
  const d = dist(b, RIM);
  const pm = releaseProbability(p, b, kind, contest, off, green);
  const blockP = challenge(p, cd, cr, contest, jumperBlock(b, cd, contest, kind), false);
  if (r() < blockP && cr < 3.5) {
    act(cd, 'block', p.t);
    // swatted: he comes down off balance
    b.bumped = true;
    loose(p, b, false);
    p.lastShot = { kind, contest, greened, off: clamp(off / 0.25, -1, 1), make: false, p: pm, and1: false };
    p.events.push(fgaEvent(b, kind, kind === 'three' ? 3 : 2), 'blocked:' + cd.idx);
    return;
  }
  const make = r() < pm;
  p.lastShot = { kind, contest, greened, off: clamp(off / 0.25, -1, 1), make, p: pm, and1: false };
  if (contest !== 'open') badgeEvent(p, b, 'deadeye', shotRating(b, kind));
  if (kind === 'three' && d > 26) badgeEvent(p, b, 'limitless', b.p.thr);
  if (b.dimed && b.lastCatchAt !== undefined && p.t - b.lastCatchAt < 0.9) {
    const passer = b.receivedFrom === undefined ? undefined : p.bodies[b.receivedFrom];
    if (passer) badgeEvent(p, passer, 'dimer');
  }
  if (cr < 5 && contest !== 'open') badgeEvent(p, cd, 'clamps');
  const flight = Math.max(0.55, 0.62 + d * 0.022);
  // Both the score and the box use the last grounded location. A foot
  // drifting across the line while airborne cannot change the basket.
  const points = kind === 'three' ? 3 : 2;
  p.ball = {
    kind: 'shot',
    from: { cx: b.cx, cz: b.cz, h: b.h + 8.2 },
    to: { cx: RIM.cx, cz: RIM.cz, h: RIM_H },
    t0: p.t,
    t1: p.t + flight,
    // Same gravity as the players (34 ft/s²). The high, softer floater
    // keeps a little extra loft on the short jumper just outside the cup.
    arc: (34 * flight * flight) / 8 + (kind === 'close' ? 0.72 : 0),
    who: b.idx,
    make,
    points,
    shot: kind
  };
  p.handler = null;
  p.meter = null;
  p.events.push(fgaEvent(b, kind, points), greened ? 'release-green' : 'release');
}

/** The box score's attempt (observation only): who, what shot, and what it's worth (a jumper from
 * where he let it go; a finish is a two, its and-one booked as a free throw). */
function fgaEvent(b: Body, kind: ShotKind, points: number): string {
  return 'fga:' + b.idx + ':' + kind + ':' + points;
}

// A beaten defender needs time to recover. The anchor also affects
// the finish if the shooter avoids the block.
function paintAnchor(p: Possession, cd: Body, cr: number) {
  const set = p.t >= cd.stunUntil && !(cd.beatenAt !== undefined && p.t - cd.beatenAt < 0.6);
  return cr < 3.5 && set ? rate(cd.p.ind, 50, 99) : null;
}

function finishBlock(b: Body, kind: ShotKind, cd: Body, cr: number, anchor: number | null, greened: boolean) {
  const reach = (cd.p.ht - b.p.ht) / 12 + (cd.p.vrt - b.p.vrt) / (cd.h > 1 ? 28 : 100);
  const protector = 0.08 * badgeMult(cd.p, 'rim-protector');
  let blockP = cr < 3.2 && anchor !== null ? clamp((cd.p.blk - 50) / 250 + reach * 0.05 + protector, 0, 0.3) * ((3.2 - cr) / 3.2) : 0;
  if (kind === 'layup' && greened) blockP *= 0.65;
  if (kind === 'dunk' || kind === 'standdunk') blockP *= 0.45;
  if (kind === 'contact') blockP *= 0.3 * lerp(1.3, 0.6, rate(b.p.ddk, 80, 99));
  if (kind === 'oop') blockP *= 0.3;
  if (anchor !== null) blockP = clamp(blockP + (cd.p.ind - 60) / 320, 0, 0.35);
  return blockP;
}

function dunkChance(b: Body, kind: ShotKind, contest: Contest, cd: Body) {
  if (kind === 'contact') return lerp(0.64, 0.91, rate(b.p.ddk, 80, 99)) * (0.8 + 0.2 * badgeMult(b.p, 'posterizer')) * (contest === 'smothered' ? lerp(0.65, 0.9, rate(b.p.str - cd.p.str, -25, 25)) : 1);
  if (kind === 'oop') return lerp(0.82, 0.96, rate(b.p.ddk, 60, 99)) + (has(b.p, 'lob-city') ? 0.06 : 0);
  return lerp(0.78, 0.97, rate(kind === 'standdunk' ? b.p.sdk : b.p.ddk, 60, 99)) * (contest === 'smothered' ? 0.8 : contest === 'heavy' ? 0.9 : 1);
}

// The spacing read includes nearby help plus the defenders who can
// leave non-shooters. It is measured again at the actual finish.
function rimCrowd(p: Possession, b: Body, cd: Body): number {
  let crowd = 0;
  for (const o of p.bodies) if (o.side === 'D' && o !== cd && p.t >= o.stunUntil && dist(o, b) < 6) crowd++;
  return crowd + spacingHelp(p, b);
}

// Interpolate the 10% penalty between whole defenders for a quick
// on-screen estimate. The scored play keeps the exact curve below.
function crowdEstimate(count: number) {
  let factor = 1;
  while (count >= 1) {
    factor *= 0.9;
    count--;
  }
  return factor * (1 - 0.1 * count);
}

function finishChance(b: Body, kind: ShotKind, contest: Contest, cd: Body, anchor: number | null, spacing: number, pm: number, greened: boolean) {
  if (anchor !== null && kind !== 'oop') pm *= lerp(1.06, 0.8, anchor);
  if (kind !== 'oop') pm *= spacing;
  // Strength matters through contact as well as on the initial drive.
  if ((contest === 'heavy' || contest === 'smothered') && kind !== 'oop' && kind !== 'contact') pm *= clamp(1 + (b.p.str - cd.p.str) / 250, 0.9, 1.1);
  return clamp(pm, 0.02, greened && contest === 'open' ? 1 : 0.99);
}

/** the finish at the rim, at the top of his jump */
function finishNow(p: Possession, b: Body, kind: ShotKind) {
  // Codex: preserve measured layup timing for the HUD; the accuracy calculation below is unchanged.
  const releaseOff = kind === 'layup' ? (p.meter?.off ?? 0.8) : 0;
  const releaseGreened = kind === 'layup' && !!p.meter?.greened;
  const r = p.rand;
  const contest = contestOf(p, b);
  const { d: cd, r: cr } = closest(p, b);
  const anchor = paintAnchor(p, cd, cr);
  const blockP = challenge(p, cd, cr, contest, finishBlock(b, kind, cd, cr, anchor, releaseGreened), true);
  if (r() < blockP) {
    badgeEvent(p, cd, 'rim-protector');
    act(cd, 'block', p.t);
    if (cd.challengeAt === undefined || p.t - cd.challengeAt > 0.8 || !cd.h) {
      cd.vh = 13;
      cd.h = 0.01;
    }
    b.bumped = true;
    loose(p, b, false);
    p.lastShot = { kind, contest, greened: releaseGreened, off: releaseOff, make: false, p: 0, and1: false };
    p.events.push(fgaEvent(b, kind, 2), 'blocked:' + cd.idx);
    return;
  }
  p.events.push(fgaEvent(b, kind, 2));
  let pm: number;
  let greened = false;
  if (kind === 'layup') {
    const m = p.meter;
    const off = m?.off !== undefined ? m.off * 0.25 : 0.2;
    greened = !!m?.greened;
    pm = releaseProbability(p, b, 'layup', contest, off, m?.green ?? 0.05);
  } else pm = dunkChance(b, kind, contest, cd);
  const spacing = kind === 'oop' ? 1 : Math.pow(0.9, rimCrowd(p, b, cd));
  pm = finishChance(b, kind, contest, cd, anchor, spacing, pm, greened);
  const make = r() < pm;
  // an and-one: contact on the way up, more often the stronger he is; then he has to make the free
  // throw (FT rating: 45% for a 40, 92% for a 97)
  const contact = cr < 3 && p.t >= cd.stunUntil;
  const fouled = make && contact && r() < (kind === 'contact' ? 0.42 : lerp(0.1, 0.28, rate(b.p.str)));
  const and1 = fouled && r() < freeThrow(b.p);
  if (fouled) p.events.push('foul:' + cd.idx, and1 ? 'ft:make' : 'ft:miss');
  p.lastShot = { kind, contest, greened, off: releaseOff, make, p: pm, and1 };
  const dunk = kind !== 'layup';
  p.ball = {
    kind: 'shot',
    from: { cx: b.cx, cz: b.cz, h: b.h + 8.6 },
    to: { cx: RIM.cx, cz: RIM.cz, h: RIM_H },
    t0: p.t,
    t1: p.t + (dunk ? 0.16 : 0.34),
    arc: dunk ? 0 : 1.5,
    who: b.idx,
    make,
    points: 2 + (and1 ? 1 : 0),
    shot: kind
  };
  if (fouled) b.bumped = true;
  if (kind === 'contact' && make && cd) {
    // posterized: knocked back and down under the rim, then he picks himself up
    const away = unit({ cx: cd.cx - b.cx, cz: cd.cz - b.cz });
    cd.vx = away.cx * 9;
    cd.vz = away.cz * 9;
    cd.stunUntil = p.t + 2.2;
    act(cd, 'fall', p.t);
    cd.fallKind = 'posterized';
    p.events.push('posterized:' + cd.idx);
    badgeEvent(p, b, 'posterizer');
  }
  p.handler = null;
  p.meter = null;
  p.events.push('finish:' + kind + (make ? ':make' : ':miss'));
}

/** A drive can become a pass until the finish leaves the hand or the player
 * commits by lifting SHOOT. An alley-oop is already a committed catch. */
export function canDish(p: Possession): boolean {
  return p.handler !== null && !p.ball && !p.end && !!p.finish && !p.finish.committed &&
    p.finish.kind !== 'oop' && p.meter?.off === undefined && p.clock > 0;
}

/** The left stick often stays pointed at the hoop through a drive. Preserve
 * that as a neutral pass, but allow a turn toward a particular outlet. */
export function dishTarget(p: Possession, dir: Pt | null): number | null {
  if (p.handler === null || !dir) return aimPass(p, null);
  const h = p.bodies[p.handler];
  const rim = unit({ cx: RIM.cx - h.cx, cz: RIM.cz - h.cz });
  const forward = dir.cx * rim.cx + dir.cz * rim.cz;
  const keepDriving = forward > 0 && Math.abs(dir.cx * rim.cz - dir.cz * rim.cx) < 0.42 * forward;
  return aimPass(p, keepDriving ? null : dir);
}

/** Draw the defense, then pass at the actual point of the gather or jump.
 * A late, twisting pass costs time and exposes the ball in traffic. The
 * existing flight, lane checks and catch still decide whether it arrives. */
export function dish(p: Possession, target: number): boolean {
  if (!canDish(p) || p.handler === null || !p.finish || !Number.isInteger(target)) return false;
  const h = p.bodies[p.handler], to = p.bodies[target];
  if (!to || to === h || to.side !== 'O') return false;
  const lane = unit({ cx: to.cx - h.cx, cz: to.cz - h.cz });
  const momentum = clamp(-(h.vx * lane.cx + h.vz * lane.cz) / 14, 0, 1);
  const late = clamp((p.t - p.finish.tUp) / 0.29, 0, 1);
  const crowd = p.bodies.filter(d => d.side === 'D' && d.stunUntil <= p.t && dist(d, h) < 5);
  const skill = rate(0.8 * h.p.pas + 0.2 * h.p.hnd, 45, 99);
  const exposure = clamp((0.17 * momentum + 0.22 * Math.min(2, crowd.length) +
    (h.h > 0 ? 0.24 + 0.4 * late : 0)) * (1.1 - 0.69 * skill), 0, 1);
  const drewHelp = crowd.some(d => d.mark === to.idx && dist(d, to) > 5);
  p.meter = null;
  p.finish = null;
  if (h.h > 0) h.airPass = true;
  launchPass(p, h, to, false, { exposure, drewHelp });
  return true;
}

/**
 * Pass to a teammate (or, with none given, to the one the stick points at or the most open). To a
 * dunker cutting to the rim, the AI can choose a lob automatically. An
 * explicit tap (false) stays a regular pass, even to a great dunker.
 */
export function pass(p: Possession, to: number | null, lob?: boolean) {
  if (p.handler === null || p.ball || p.end || p.meter || p.finish) return;
  const h = p.bodies[p.handler];
  const target = to ?? p.target ?? bestOpen(p, h);
  if (target === null || target === h.idx) return;
  launchPass(p, h, p.bodies[target], lob);
}

function launchPass(p: Possession, h: Body, rcv: Body, lob?: boolean, outlet?: BallFlight['dish']) {
  if (p.playCall?.caller !== undefined) delete p.playCall.caller;
  const dRim = dist(rcv, RIM);
  const cutting = rcv.cutUntil > p.t || (rcv.vx * rcv.vx + rcv.vz * rcv.vz > 64 && rcv.vx * (RIM.cx - rcv.cx) + rcv.vz * (RIM.cz - rcv.cz) > 0);
  // PASS held (nba-2): a lob. To a dunker near the rim it's an alley-oop even before he cuts;
  // to anyone else it's a lofted pass over the hands, slower and harder to jump
  const oop = dRim < 13 && (lob ?? cutting) && canOop(rcv.p);
  const high = !!lob && !oop;
  const speed = lerp(36, 50, rate(h.p.pas)) / (high ? 1.35 : 1) * (1 - 0.33 * (outlet?.exposure ?? 0));
  const run = !oop && cutting ? leadCut(p, h, rcv, RIM, speed) : null;
  const lead = oop
    ? { cx: RIM.cx - 1.6 * Math.sign(RIM.cx - rcv.cx || 1), cz: rcv.cz * 0.25 }
    : run?.at ?? { cx: clamp(rcv.cx + rcv.vx * 0.3, 0, MAX_CX), cz: clamp(rcv.cz + rcv.vz * 0.3, -MAX_CZ, MAX_CZ) };
  const flight = oop ? Math.max(0.55, dist(h, lead) / 30) : Math.max(high ? 0.27 : 0.2, dist(h, lead) / speed);
  p.ball = {
    kind: oop ? 'lob' : 'pass',
    passer: h.idx,
    ...(run ? { through: run.through } : {}),
    from: { cx: h.cx, cz: h.cz, h: outlet ? h.h + 5.1 : 4.6 },
    to: { cx: lead.cx, cz: lead.cz, h: oop ? RIM_H + 1.5 : 4.4 },
    t0: p.t,
    t1: p.t + flight,
    arc: oop ? 4 : high ? 3.2 : 0.8,
    who: rcv.idx,
    ...(outlet ? { dish: outlet } : {}),
    ...(high ? { high: true } : {})
  };
  act(h, 'pass', p.t);
  // a Dimer's pass sets the catch-and-shoot up (by his tier)
  rcv.dimed = badgeMult(h.p, 'dimer');
  p.handler = null;
  p.passes++;
  p.events.push(oop ? 'lob' : 'pass');
  if (oop) {
    rcv.cutUntil = p.t + 2;
  }
}

/** A free throw's chance: 45% for a 40 shooter, 92% for a 97, a touch more above 99. */
export function freeThrow(p: Hooper): number {
  return Math.min(0.97, lerp(0.45, 0.92, rate(p.ft, 40, 97)) + (p.ft > 99 ? Math.min(11, p.ft - 99) * 0.003 : 0));
}

/** Who a lob can go to: a real dunker with some bounce; Lob City lowers the dunk bar (80 → 74). */
export function canOop(p: Hooper): boolean {
  return p.ddk >= (has(p, 'lob-city') ? 74 : 80) && p.vrt >= 60;
}

function bestOpen(p: Possession, h: Body): number | null {
  let best: number | null = null;
  let score = -Infinity;
  for (const m of p.bodies) {
    if (m.side !== 'O' || m === h) continue;
    const range = dist(m, RIM);
    const shooting = isThree(m);
    const threat = shooting ? m.p.thr : range < 8 ? Math.max(m.p.lay, m.p.sdk) : range > 14 ? m.p.mid : m.p.cls;
    // With a neutral stick, reward a real open shooter or a rolling finisher,
    // and avoid handing the ball straight to a defender in the lane.
    const dx = m.cx - h.cx, dz = m.cz - h.cz;
    const length = Math.sqrt(dx * dx + dz * dz) || 1;
    let lane = 0;
    for (let i = 5; i < 10; i++) {
      const d = p.bodies[i];
      if (p.t < d.stunUntil) continue;
      const x = d.cx - h.cx, z = d.cz - h.cz;
      const along = (x * dx + z * dz) / length;
      if (along < 0.28 * length || along > 0.93 * length) continue;
      const gap = Math.abs(x * dz - z * dx) / length;
      lane = Math.max(lane, (2.4 - gap) * (0.45 + 0.43 * rate(d.p.stl)));
    }
    const call = p.playCall;
    const read = call?.actor === m.idx && call.until > p.t && (call.rolling || call.kind === 'cut');
    const s = openness(p, m) - length * 0.026 + (threat - 74) * 0.042
      + (shooting ? rate(threat, 68, 91) * 1.2 : range < 6 ? 1.4 : 0)
      + (read ? 2.2 : m.cutUntil > p.t ? 0.75 : 0) - lane;
    if (s > score) {
      score = s;
      best = m.idx;
    }
  }
  return best;
}

/** The teammate the stick points at (screen direction already turned into court dx, dz). */
export function aimPass(p: Possession, dir: Pt | null, source = p.handler): number | null {
  if (source === null) return null;
  const h = p.bodies[source];
  if (!dir || Math.hypot(dir.cx, dir.cz) < 0.3) {
    // A manual slip is a specific request. Keep the neutral aim on that
    // cutter until this guard passes, unless the stick chooses a teammate.
    const c = p.playCall;
    if (c?.kind === 'cut' && c.caller === source && c.until > p.t && c.actor !== source) return c.actor;
    return bestOpen(p, h);
  }
  const d = unit(dir);
  let best: number | null = null;
  let score = -9;
  for (const m of p.bodies) {
    if (m.side !== 'O' || m === h) continue;
    const v = unit({ cx: m.cx - h.cx, cz: m.cz - h.cz });
    const s = v.cx * d.cx + v.cz * d.cz;
    if (s > score) {
      score = s;
      best = m.idx;
    }
  }
  return score > 0.2 ? best : bestOpen(p, h);
}

/**
 * A crossover: a quick shift that can leave his man stumbling (more with a great handle against a
 * poor defender; an ankle breaker can drop him). A bad handle against a thief risks the ball.
 */
export function crossover(p: Possession, dir: number) {
  if (p.handler === null || p.ball || p.end || p.meter || p.finish) return;
  const h = p.bodies[p.handler];
  if (p.t - lastMove(h) < 1.3) return;
  act(h, 'cross', p.t);
  h.lastMoveAt = p.t;
  const r = p.rand;
  const toRim = unit({ cx: RIM.cx - h.cx, cz: RIM.cz - h.cz });
  loadCross(h, toRim, dir, topSpeed(h, true));
  const side = { cx: -toRim.cz * dir, cz: toRim.cx * dir };
  const def = p.bodies.find((d) => d.side === 'D' && d.mark === h.idx);
  if (!def || dist(def, h) > 6) return;
  const edge = (h.p.hnd - def.p.prd) / 100;
  const ankles = badgeMult(h.p, 'ankle-breaker');
  const wrongFoot = shiftAdvantage(def, side);
  const shake = clamp(0.12 + 0.13 * wrongFoot + edge * 0.7 + 0.1 * ankles - 0.1 * badgeMult(def.p, 'clamps') - 0.1 * p.defIQ, 0.04, 0.5);
  if (r() < shake) {
    const dropped = ankles > 0 && r() < 0.22 * ankles;
    def.stunUntil = p.t + (dropped ? 1.2 : 0.38);
    act(def, dropped ? 'fall' : 'stumble', p.t);
    if (dropped) def.fallKind = 'ankles';
    p.events.push(dropped ? 'ankles:' + def.idx : 'shook:' + def.idx);
    if (dropped) badgeEvent(p, h, 'ankle-breaker');
  } else if (r() < clamp(0.03 + (def.p.stl - h.p.hnd) / 400, 0.01, 0.1)) {
    p.events.push('stl:' + def.idx);
    end(p, 'steal', 0, 'STRIPPED BY ' + def.p.tag, h.idx);
  }
}

/** The handler's last move, for the shared cool-down between crossovers, step-backs and spins. */
function lastMove(h: Body): number {
  return h.lastMoveAt ?? -9;
}

/** Shake his man with a move: by the handle against the defender's perimeter defense. */
function shakeMan(p: Possession, h: Body, bonus: number) {
  const def = p.bodies.find((d) => d.side === 'D' && d.mark === h.idx);
  if (!def || dist(def, h) > 6) return;
  const r = p.rand;
  const edge = (h.p.hnd - def.p.prd) / 100;
  const ankles = badgeMult(h.p, 'ankle-breaker');
  const shake = clamp(0.1 + bonus + edge * 0.7 + 0.1 * ankles - 0.1 * badgeMult(def.p, 'clamps') - 0.1 * p.defIQ, 0.04, 0.55);
  if (r() < shake) {
    const dropped = ankles > 0 && r() < 0.22 * ankles;
    def.stunUntil = p.t + (dropped ? 1.2 : 0.38);
    act(def, dropped ? 'fall' : 'stumble', p.t);
    if (dropped) def.fallKind = 'ankles';
    p.events.push(dropped ? 'ankles:' + def.idx : 'shook:' + def.idx);
    if (dropped) badgeEvent(p, h, 'ankle-breaker');
  } else if (r() < clamp(0.03 + (def.p.stl - h.p.hnd) / 400, 0.01, 0.1)) {
    p.events.push('stl:' + def.idx);
    end(p, 'steal', 0, 'STRIPPED BY ' + def.p.tag, h.idx);
  }
}

/** A step-back: a hop away from his man and the rim, space for the jumper. */
export function stepback(p: Possession) {
  if (p.handler === null || p.ball || p.end || p.meter || p.finish) return;
  const h = p.bodies[p.handler];
  if (p.t - lastMove(h) < 1.3) return;
  act(h, 'stepback', p.t);
  h.lastMoveAt = p.t;
  const away = unit({ cx: h.cx - RIM.cx, cz: h.cz - RIM.cz });
  // A sudden change from a downhill sprint spends part of the plant on
  // braking. Elite handles can reach the arc with a compact hop.
  const brake = clamp(-(h.vx * away.cx + h.vz * away.cz) / 17, 0, 1);
  const skill = rate(h.p.hnd, 52, 98);
  const burst = topSpeed(h, true) * (0.59 + 0.27 * skill - brake * (0.2 - 0.13 * skill));
  h.vx = away.cx * burst;
  h.vz = away.cz * burst;
  // The hop creates actual space. A defender is only shaken when the handle/defense matchup wins,
  // rather than being rooted automatically on every step-back.
  shakeMan(p, h, -0.02);
}

/** A spin: around his man toward the rim, turning the way `dir` says (+1 his right). */
export function spin(p: Possession, dir: number) {
  if (p.handler === null || p.ball || p.end || p.meter || p.finish) return;
  const h = p.bodies[p.handler];
  if (p.t - lastMove(h) < 1.3) return;
  act(h, 'spin', p.t);
  h.lastMoveAt = p.t;
  const toRim = unit({ cx: RIM.cx - h.cx, cz: RIM.cz - h.cz });
  const side = { cx: -toRim.cz * dir, cz: toRim.cx * dir };
  const burst = topSpeed(h, true) * 0.9;
  h.vx = toRim.cx * burst * 0.7 + side.cx * burst * 0.5;
  h.vz = toRim.cz * burst * 0.7 + side.cz * burst * 0.5;
  // a spin beats a man who's up on him more often, and the strong ones bully through
  const d = p.bodies.find((b) => b.side === 'D' && b.mark === h.idx);
  shakeMan(p, h, 0.04 + (h.p.str - 60) / 600 + (d ? 0.09 * shiftAdvantage(d, side) : 0));
}

/** Driving at the rim: moving fast, mostly toward it, inside 24 ft (a swipe is a euro-step then). */
export function driving(p: Possession): boolean {
  if (p.handler === null) return false;
  const h = p.bodies[p.handler];
  // sqrt (correctly rounded everywhere), not hypot: the sim math stays bit-identical on every engine
  const speed = Math.sqrt(h.vx * h.vx + h.vz * h.vz);
  const d = dist(h, RIM);
  if (speed < 5 || d > 24) return false;
  return (h.vx * (RIM.cx - h.cx) + h.vz * (RIM.cz - h.cz)) / (speed * Math.max(d, 0.01)) > 0.45;
}

/**
 * A euro-step (a swipe on SHOOT while driving, nba-2): a long step one way and the gather the other,
 * still going at the rim. It shares the moves' cool-down and beats his man by the finishing touch
 * against the defense. `dir` +1 is his right.
 */
export function euroStep(p: Possession, dir: number) {
  if (p.handler === null || p.ball || p.end) return;
  cancelGather(p);
  if (p.meter || p.finish) return;
  const h = p.bodies[p.handler];
  if (h.h > 0.05 || p.t - lastMove(h) < 1.3) return;
  act(h, 'euro', p.t);
  h.lastMoveAt = p.t;
  const toRim = unit({ cx: RIM.cx - h.cx, cz: RIM.cz - h.cz });
  const side = { cx: -toRim.cz * dir, cz: toRim.cx * dir };
  const burst = topSpeed(h, true) * 0.95;
  h.euroPlant = { ...toRim, side: dir };
  h.vx = burst * (toRim.cx * 0.82 - side.cx * 0.51);
  h.vz = burst * (toRim.cz * 0.82 - side.cz * 0.51);
  const d = p.bodies.find((b) => b.side === 'D' && b.mark === h.idx);
  shakeMan(p, h, 0.06 + (h.p.lay - 60) / 500 + (d ? 0.1 * shiftAdvantage(d, side) : 0));
}

/**
 * The card an ISO is run for (nba-2): the five's go-to scorer, by overall and then his best way to
 * score. nba-8 swaps this for the real usage split (hoops2/usage.ts).
 */
export function isoStar(p: Possession): Body {
  const five = p.bodies.filter((b) => b.side === 'O');
  const usage = (b: Body) => b.p.ovr + Math.max(b.p.thr, b.p.mid, (b.p.lay + b.p.ddk) / 2) / 10;
  return five.reduce((a, b) => (usage(b) > usage(a) ? b : a));
}

// ---------- the step ----------

/** The stick past this share of its reach sprints; the stamina a second of it costs, and refills. */
export const SPRINT_AT = 0.92;
const BURST_DRAIN = 0.34;
const BURST_FILL = 0.2;

/** Call the aimed teammate through, bring a big to the ball, spread the floor, or clear out for the star (ISO). */
export function callPlay(p: Possession, kind: 'screen' | 'cut' | 'space' | 'iso'): boolean {
  if (p.end || p.handler === null || p.ball || (p.meter && !p.meter.gather) || p.finish || p.clock < 1) return false;
  if (kind !== 'space' && p.t < (p.callReadyAt ?? 0)) return false;
  const handler = p.bodies[p.handler];
  const mates = p.bodies.filter((b) => b.side === 'O' && b !== handler);
  if (!mates.length) return false;
  for (const b of mates) b.cutUntil = 0;
  if (kind === 'iso') {
    // ISO (nba-2): the four clear to the weak side and the star gets the ball on the strong wing
    const star = isoStar(p);
    const side = (star === handler ? handler.cz : star.cz) >= 0 ? 1 : -1;
    const target = { cx: RIM.cx - 21, cz: side * 12 };
    p.playCall = { kind, actor: star.idx, target, until: p.t + 6, sides: {}, from: p.t, side, feed: star !== handler };
    p.callReadyAt = p.t + 4.5;
    p.target = star.idx;
    p.events.push('call:iso');
    return true;
  }
  const toward = unit({ cx: RIM.cx - handler.cx, cz: RIM.cz - handler.cz });
  const score = (b: Body) => (b.p.pos === 'C' ? 7 : b.p.pos === 'PF' ? 6 : 0) + b.p.str / 10 - dist(b, handler) * 0.6;
  const actor =
    kind === 'cut'
      ? (mates.find((b) => b.idx === p.target) ?? mates.slice().sort((a, b) => b.p.lay + b.p.ddk - dist(b, RIM) - (a.p.lay + a.p.ddk - dist(a, RIM)))[0])
      : mates.slice().sort((a, b) => score(b) - score(a))[0];
  const side = handler.cz >= 0 ? -1 : 1;
  const target = {
    cx: clamp(handler.cx + toward.cx * 3.3 - toward.cz * side * 3, 2, MAX_CX - 2),
    cz: clamp(handler.cz + toward.cz * 3.3 + toward.cx * side * 3, -MAX_CZ + 2, MAX_CZ - 2)
  };
  p.playCall = { kind, actor: actor.idx, target, until: p.t + (kind === 'screen' ? 6.5 : 3.5), sides: {},
    ...(kind === 'screen' ? { caller: handler.idx, from: p.t } : {}) };
  if (kind !== 'space') p.callReadyAt = p.t + 4.5;
  if (kind === 'cut') {
    actor.cutUntil = p.t + 3;
    p.target = actor.idx;
  }
  p.events.push('call:' + kind);
  return true;
}

/** While his screen is approaching, the caller can send the big to the
 * basket early. Giving up the screen costs its protection and its pop. */
export function canSlip(p: Possession): boolean {
  const c = p.playCall;
  return !!c && c.kind === 'screen' && p.handler !== null && c.caller === p.handler && !c.rolling &&
    p.t >= (c.from ?? 0) + 0.22 && p.t < c.until && !p.end && !p.ball &&
    !p.meter && !p.finish && p.clock >= 1;
}

export function slipScreen(p: Possession): boolean {
  const c = p.playCall;
  if (!c || !canSlip(p)) return false;
  const actor = p.bodies[c.actor];
  const until = p.t + 2.6;
  actor.cutUntil = until;
  p.playCall = { kind: 'cut', actor: c.actor, caller: c.caller, target: c.target, until, sides: {} };
  p.target = actor.idx;
  p.events.push('slip:' + actor.idx);
  return true;
}

/**
 * The chance a set defender stonewalls a driver who runs into him: even men about half the time;
 * strength counts most (30 points of STR is about 40%), then weight, then his perimeter defense
 * against the handle. On a scouting read before the drive, the ball
 * handler can still change the angle and avoid full contact.
 */
export function stonewallChance(d: Hooper, o: Hooper, contact = 1): number {
  return clamp(0.5 + (d.str - o.str) * contact / 70 + (d.wt - o.wt) / 250 + (d.prd - o.hnd) / 200, 0.05, 0.9);
}

/** A badge that just made a difference: the HUD pops it over his head (badge:<id>:<body>:<tier>). */
function badgeEvent(p: Possession, b: Body, id: string, shot?: number) {
  const tier = badgeTier(b.p, id, shot);
  if (tier) p.events.push('badge:' + id + ':' + b.idx + ':' + tier);
}

function plantedScreen(p: Possession, b: Body): boolean {
  const c = p.playCall;
  return !!c && c.kind === 'screen' && c.actor === b.idx && c.until > p.t && c.plantedAt !== undefined && !c.rolling && Math.hypot(b.vx, b.vz) < 2;
}

/**
 * Advance by dt. `stick` is where the controlled man wants to go, as a court direction (length up to
 * 1), or null to stand. `sprint`: a person's floating stick says sprint itself (pushed past 1.15 x its
 * ring, nba-2) and its direction already has its dead zone taken out; left out (the autopilot, the
 * recorded tests), the old rule holds: the stick past SPRINT_AT sprints, under 0.12 is centred.
 */
export function step(p: Possession, dt: number, stick: Pt | null, sprintHeld?: boolean) {
  if (p.end) return;
  p.t += dt;
  const t = p.t;
  const r = p.rand;
  const live = !p.ball || p.ball.kind === 'pass' || p.ball.kind === 'lob';
  if (live) p.clock -= dt;
  const trailLength = Math.ceil(0.5 / dt);
  for (const b of p.bodies) {
    // Reuse the expired sample. The defense and the renderer still see a
    // chronological trail, without allocating 600 points a second.
    const frame = b.trail.length >= trailLength ? b.trail.shift()! : { cx: 0, cz: 0 };
    frame.cx = b.cx;
    frame.cz = b.cz;
    b.trail.push(frame);
  }
  const handler = p.handler !== null ? p.bodies[p.handler] : null;
  const rebounder = !handler && p.ball?.kind === 'loose' && p.rebounder !== undefined ? p.bodies[p.rebounder] : null;
  const controlled = handler ?? rebounder;
  const ballAt: Pt = handler ?? (p.ball ? ballPos(p) : RIM);
  const inside = handler ? dist(handler, RIM) < 14 : false;
  if (!handler) p.sprinting = false;
  spread(p, handler, inside, RIM, DRIFT);
  // a trap: once the ball's past the top of the key, the nearest man off the ball comes to double it
  // (his own man is left open: the pass out beats it); it ends when the ball moves, once a possession
  if (p.scheme === 'trap') {
    if (!handler || p.meter || p.finish || p.ball) p.trapper = null;
    else if (p.trapper === null && !p.trapped && t > 1.4 && dist(handler, RIM) < 29) {
      let best: Body | null = null;
      for (const d of p.bodies) if (d.side === 'D' && d.mark !== handler.idx && t >= d.stunUntil && (!best || dist(d, handler) < dist(best, handler))) best = d;
      if (best && dist(best, handler) < 18) {
        p.trapper = best.idx;
        p.trapped = true;
        p.events.push('trap:' + best.idx);
      }
    }
  }
  if (!p.rotation || t >= p.rotation.at) {
    const on = handler && p.bodies.find((b) => b.side === 'D' && b.mark === handler.idx);
    const need = handler && inside && on && (dist(on, handler) > 3 || t < on.stunUntil);
    const helper = need ? helpDefender(p, handler) : null;
    const cover = helper ? p.bodies[helper.mark] : null;
    const rotator = cover ? p.bodies.filter((b) => b.side === 'D' && b !== helper && b !== on && b.idx !== p.trapper).sort((a, b) => dist(a, cover) - dist(b, cover))[0] : null;
    p.rotation = { at: t + 0.18, helper: helper?.idx ?? null, rotator: rotator?.idx ?? null, cover: cover?.idx ?? null };
  }
  // switching: two defenders whose men cross swap them
  if (p.scheme === 'switch' && Math.floor(t * 4) !== Math.floor((t - dt) * 4)) switchMarks(p);

  // a person's provisional gather leaves the floor once the tap / swipe window has passed
  if (p.meter?.gather && handler && t - (p.meter.gatherAt ?? p.meter.t0) >= GATHER_S) rise(p, handler);

  // ISO: the ball goes to the star on the strong wing once he's there or open (or after 1.1 s)
  const iso = p.playCall?.kind === 'iso' && p.playCall.feed ? p.playCall : null;
  if (iso && handler && !p.meter && !p.finish && !p.ball && handler.idx !== iso.actor && handler.h === 0) {
    const star = p.bodies[iso.actor];
    const since = t - (iso.from ?? t);
    if (since > 1.1 || (since >= 0.4 && (dist(star, iso.target) < 4 || openness(p, star) > 4))) {
      iso.feed = false;
      pass(p, star.idx);
    }
  } else if (iso && handler && handler.idx === iso.actor) iso.feed = false;

  // the finish at the rim: gather, rise, then it goes up at the top
  if (p.finish && handler) {
    const f = p.finish;
    const b = handler;
    if (t >= f.tUp && b.h === 0 && b.vh === 0) {
      b.vh = f.kind === 'layup' ? 12 : lerp(13, 16, rate(b.p.vrt));
      b.h = 0.01;
      // carry toward the rim
      const toRim = unit({ cx: RIM.cx - b.cx, cz: RIM.cz - b.cz });
      const sp = Math.min(dist(b, RIM) / 0.45, 14);
      b.vx = toRim.cx * sp;
      b.vz = toRim.cz * sp;
      if (f.target !== null) {
        const d = p.bodies[f.target];
        if (t >= d.stunUntil && p.guard?.idx !== d.idx && !(d.challengeAt !== undefined && d.h > 0)) {
          act(d, 'contest', t);
          d.vh = lerp(10, 13.5, rate(d.p.vrt));
          d.h = 0.01;
        }
      }
    }
    if (b.h > 0 && b.vh <= 1.5 && !p.ball) {
      p.finish = null;
      finishNow(p, b, f.kind);
    }
  }

  for (const b of p.bodies) {
    if (t < b.stunUntil) {
      b.vx *= 0.82;
      b.vz *= 0.82;
      move(b, dt);
      continue;
    }
    if (b === controlled) {
      let attacking = false;
      if (p.meter && p.meter.kind !== 'layup' && !p.meter.gather) {
        b.vx *= 0.85;
        b.vz *= 0.85;
        // held too long: it goes up on the way down
        if (t - p.meter.t0 > p.meter.top + 0.3 && p.meter.off === undefined) releaseShoot(p);
      } else if (!p.finish) {
        const assist = rebounder && p.ball ? unit({ cx: p.ball.to.cx - b.cx, cz: p.ball.to.cz - b.cz }) : null;
        const s = stick && Math.hypot(stick.cx, stick.cz) > (sprintHeld === undefined ? 0.12 : 0.01) ? stick : assist && dist(b, p.ball!.to) > 1 ? { cx: assist.cx * 0.82, cz: assist.cz * 0.82 } : null;
        // the stick at its edge: a sprint while the stamina lasts (faster for a fast man), which
        // refills when he eases off
        const mag = s ? Math.min(1, Math.hypot(s.cx, s.cz)) : 0;
        if (b.burst <= 0.04) b.winded = true;
        else if (b.burst >= 0.22) b.winded = false;
        const sprint = (sprintHeld === undefined ? mag >= SPRINT_AT : sprintHeld && mag > 0.5) && !b.winded;
        p.sprinting = sprint;
        b.burst = clamp(b.burst + (sprint ? -BURST_DRAIN : BURST_FILL) * dt, 0, 1);
        const sp = topSpeed(b, !!handler) * (sprint ? lerp(1.12, 1.22, rate(b.p.spd, 30, 99)) : 1);
        const want = s ? { x: (s.cx / mag) * sp * mag, z: (s.cz / mag) * sp * mag } : { x: 0, z: 0 };
        if (b.act === 'euro') plantEuro(b, t);
        else if (b.euroPlant) b.euroPlant = undefined;
        const moveDuration = b.act === 'cross' ? 0.28 : b.act === 'stepback' ? 0.3 : b.act === 'spin' ? 0.38 : b.act === 'euro' ? 0.34 : b.act === 'pump' ? PUMP_T : 0;
        const movingSkill = moveDuration > 0 && t - b.actAt < moveDuration;
        if (b.crossPlant && movingSkill && stepCross(b, t, dt, s)) p.events.push('cross-plant');
        if (!movingSkill) {
          if (b.crossPlant) b.crossPlant = undefined;
          if (handler && !p.meter && firstStep(b, RIM, t, s, mag)) p.events.push('jab-go');
          const a = accelOf(b) * dt * (handler ? launchAccel(b, t, want.x, want.z) : 1);
          b.vx += clamp(want.x - b.vx, -a, a);
          b.vz += clamp(want.z - b.vz, -a, a);
        }
        const moving = Math.hypot(b.vx, b.vz) > 1.5;
        if (rebounder && b.h === 0) act(b, moving ? 'run' : 'idle', t);
        else if (!rebounder && !movingSkill && !(b.act === 'catch' && t - b.actAt < 0.22) && !(b.act === 'rebound' && !moving && t - (b.lastCatchAt ?? -1) < 0.32) && !(b.lastMoveAt !== undefined && t - b.lastMoveAt < 0.42)) act(b, 'dribble', t);
        if (b.act === 'dribble') {
          // Integrate, never multiply the entire possession time by current
          // speed. Changing speed used to teleport the bounce to another beat.
          const pace = clamp((Math.abs(b.vx) + Math.abs(b.vz)) / 21, 0, 1);
          b.bounce = ((b.bounce ?? 0) + dt * (1.78 + pace * 1.07 + rate(b.p.hnd) * 0.41)) % 1;
        } else b.bounce = 0;
        // Load the jumper and retreat facing the rim. Running backward
        // used to turn the shooter all the way around on a step-back.
        attacking = moving && !p.meter && !movingSkill && b.act !== 'stepback' && b.act !== 'pump';
        // into the backcourt is out
        if (b.cx < -1.5) {
          end(p, 'out', 0, 'BACKCOURT', b.idx);
          return;
        }
      }
      b.face = attacking ? Math.atan2(b.vz, b.vx) : Math.atan2(RIM.cz - b.cz, RIM.cx - b.cx);
      move(b, dt);
      continue;
    }
    if (b.side === 'O') {
      offBall(p, b, handler, inside, dt);
      continue;
    }
    defend(p, b, handler, ballAt, inside, dt);
    if (p.end) return;
  }

  // nobody walks through anybody: offense gives way to a defender standing his ground
  for (let i = 0; i < 5; i++) {
    const o = p.bodies[i];
    if (o.h > 2) continue;
    for (let j = 5; j < 10; j++) {
      const d = p.bodies[j];
      if (d.h > 2 || t < d.stunUntil) continue;
      const dx = o.cx - d.cx;
      const dz = o.cz - d.cz;
      const min = 1.7 * (0.85 + 0.15 * ((o.p.wt + d.p.wt) / 460));
      if (Math.abs(dx) >= min || Math.abs(dz) >= min) continue;
      const dd = Math.hypot(dx, dz);
      if (dd < min && dd > 1e-6) {
        const push = (min - dd) / dd;
        const nx = dx / dd,
          nz = dz / dd;
        let entering = o.vx * nx + o.vz * nz;
        // The ball handler driving into a set defender: one contact read per bump, size, strength
        // and the defender's perimeter D against the handle. The defender usually walls him off
        // (stonewall: the drive stops); a bigger, stronger driver often bullies through with half
        // his momentum and moves the man back. (Before, every defender absorbed 96% of every drive
        // regardless of either man's strength.)
        if (o === handler && entering < 0 && (o.contactAt === undefined || t - o.contactAt > 0.3)) {
          o.contactAt = t;
          o.contactWith = d.idx;
          d.contactAt = t;
          o.bullyWin = r() >= stonewallChance(d.p, o.p);
          if (!o.bullyWin) {
            const stop = contactStop(o, -entering);
            o.vx *= stop;
            o.vz *= stop;
            // Project only the momentum that's left. Removing the full
            // incoming velocity a second time used to bounce the handler
            // backward at more than half his approach speed.
            entering *= stop;
          } else {
            // he moves the man back a step
            d.cx -= nx * 0.35;
            d.cz -= nz * 0.35;
          }
          p.events.push(o.bullyWin ? 'bump-through:' + d.idx : 'body-up');
        }
        const bully = o === handler && o.contactWith === d.idx && !!o.bullyWin && t - (o.contactAt ?? -9) < 0.3;
        // A planted screener holds his ground. Moving screens retain the usual offensive give.
        const strength = plantedScreen(p, o)
          ? clamp(0.18 + (d.p.str - o.p.str) / 500, 0.1, 0.3)
          : bully
            ? clamp(0.45 + (d.p.str - o.p.str) / 400, 0.3, 0.6)
            : clamp(0.85 + (d.p.str - o.p.str) / 500, 0.7, 0.95);
        o.cx += dx * push * strength;
        o.cz += dz * push * strength;
        d.cx -= dx * push * (1 - strength);
        d.cz -= dz * push * (1 - strength);
        // Preserve tangential movement around the defender; absorb momentum into his chest.
        // A positional nudge alone let a straight sprint carry the entire defense to the rim.
        if (entering < 0) {
          const absorb = bully ? 0.5 : 0.96;
          o.vx -= nx * entering * absorb;
          o.vz -= nz * entering * absorb;
        }
        const closing = d.vx * nx + d.vz * nz;
        if (closing > 0) {
          d.vx -= nx * closing * 0.8;
          d.vz -= nz * closing * 0.8;
        }
      }
    }
  }

  // Teammates yield space rather than occupying the same feet during a cut or rebound race.
  // Resolve gradually, so contact never relocates a player to a new animation/ball endpoint.
  for (let i = 0; i < p.bodies.length; i++)
    for (let j = i + 1; j < p.bodies.length; j++) {
      const a = p.bodies[i],
        b = p.bodies[j];
      if (a.side !== b.side || a.h > 2 || b.h > 2) continue;
      const dx = b.cx - a.cx,
        dz = b.cz - a.cz,
        d = Math.hypot(dx, dz);
      if (d > 0.001 && d < 1.45) {
        const shift = Math.min((1.45 - d) / 2, dt * 2);
        a.cx -= (dx / d) * shift;
        a.cz -= (dz / d) * shift;
        b.cx += (dx / d) * shift;
        b.cz += (dz / d) * shift;
      }
    }

  // the ball
  const ball = p.ball;
  if (ball) {
    const k = (t - ball.t0) / (ball.t1 - ball.t0);
    if (ball.kind === 'pass' || ball.kind === 'lob') {
      const at = lerpPt(ball.from, ball.to, k);
      // a defender in the lane gets one look at it
      if (k > 0.3 && k < 0.92) {
        ball.tried ??= [];
        for (const d of p.bodies) {
          if (d.side !== 'D' || t < d.stunUntil || ball.tried.includes(d.idx)) continue;
          const lofted = ball.kind === 'lob' || !!ball.high;
          const exposed = ball.dish?.exposure ?? 0;
          if (dist(d, at) < (lofted ? 1.1 : 1.4) + 0.25 * p.defIQ + 0.65 * exposed) {
            ball.tried.push(d.idx);
            // A skip pass can outlast the throwing animation. Keep the true
            // passer's skill on it, even after a one-touch pass.
            const passer = ball.passer === undefined ? undefined : p.bodies[ball.passer];
            const dimer = passer ? (1 - 0.4 * badgeMult(passer.p, 'dimer')) * lerp(1.4, 0.6, rate(passer.p.pas)) : 1;
            if (r() < (0.03 + 0.16 * rate(d.p.stl, 40, 99)) * dimer * (lofted ? 0.5 : 1) * (1 + 0.6 * p.defIQ) * (1 + 1.8 * exposed)) {
              p.events.push('int:' + d.idx);
              end(p, 'int', 0, 'PICKED OFF BY ' + d.p.tag, ball.who);
              return;
            }
          }
        }
      }
      if (t >= ball.t1) {
        const to = p.bodies[ball.who];
        p.ball = null;
        if (dist(to, ball.to) > (ball.kind === 'lob' ? 3 : 3.2)) {
          end(p, 'out', 0, ball.kind === 'lob' ? 'MISSED LOB' : 'PASS OUT OF REACH', to.idx);
          return;
        }
        if (ball.kind === 'lob') {
          const reach = to.h + to.p.ht / 12 + 2.1;
          if (reach < ball.to.h - 0.7 || dist(to, RIM) > 6) {
            end(p, 'out', 0, 'MISSED LOB', to.idx);
            return;
          }
          act(to, 'dunk', t);
          p.handler = to.idx;
          p.events.push('oop-catch');
          if (has(to.p, 'lob-city')) p.events.push('badge:lob-city:' + to.idx + ':5');
          finishNow(p, to, 'oop');
        } else {
          p.handler = to.idx;
          to.cutUntil = 0;
          to.lastCatchAt = t;
          to.receivedFrom = ball.passer;
          act(to, 'catch', t);
          p.events.push('catch');
          if (ball.dish?.drewHelp && contestOf(p, to) === 'open') p.events.push('draw-kick:' + to.idx);
        }
      }
    } else if (ball.kind === 'shot' && t >= ball.t1) {
      const shooter = p.bodies[ball.who];
      if (ball.make) {
        const pts = ball.points ?? 2;
        const label =
          ball.shot === 'contact'
            ? 'POSTERIZED!'
            : ball.shot === 'oop'
              ? 'ALLEY-OOP!'
              : ball.shot === 'dunk' || ball.shot === 'standdunk'
                ? 'SLAM!'
                : pts >= 3 && ball.shot === 'three'
                  ? 'SPLASH!'
                  : 'BUCKET';
        end(p, 'make', pts, label, shooter.idx);
        return;
      }
      p.ball = null;
      loose(p, RIM, true);
    } else if (ball.kind === 'loose') {
      const at = ballPos(p),
        age = t - ball.t0;
      for (const b of p.bodies)
        if (
          b.idx !== p.rebounder &&
          b.idx !== p.guard?.idx &&
          b.h === 0 &&
          dist(b, at) < 3.5 &&
          age > 0.18 + 0.065 * (1 - rate(b.p.reb)) - (b.side === 'D' ? 0.04 * p.defIQ : 0) &&
          (b.reboundAt ?? -1) < ball.t0
        )
          reboundJump(p, b);
      const available = p.bodies.filter(
        (b) => t >= b.stunUntil && dist(b, at) < 1.25 + 0.45 * rate(b.p.reb) + 0.27 * rate(b.p.reb, 75, 95) + Math.min(0.45, b.h * 0.2) && b.h + b.p.ht / 12 + 2.1 >= at.h && age > 0.18
      );
      available.sort((a, b) => dist(a, at) - a.p.reb * 0.023 - a.h * 0.15 - (dist(b, at) - b.p.reb * 0.023 - b.h * 0.15));
      const grab = available[0];
      if (grab) {
        act(grab, 'rebound', t);
        if (grab.side === 'D') {
          p.events.push('drb:' + grab.idx);
          end(p, 'miss', 0, 'REBOUND ' + grab.p.tag, -1);
          return;
        }
        p.ball = null;
        p.handler = grab.idx;
        p.rebounder = undefined;
        grab.lastCatchAt = t;
        grab.dimed = 0;
        grab.receivedFrom = undefined;
        p.clock = Math.max(p.clock, 10);
        p.events.push('orb:' + grab.idx);
      } else if (t > ball.t1 + 2.5) {
        end(p, 'miss', 0, 'LOOSE BALL LOST', -1);
        return;
      }
    }
  }
  if (p.clock <= 0 && live && !p.meter && !p.finish) end(p, 'clock', 0, 'SHOT CLOCK', p.handler ?? -1);
}

function offBall(p: Possession, b: Body, handler: Body | null, inside: boolean, dt: number) {
  const t = p.t;
  const r = p.rand;
  const call = p.playCall && p.playCall.until > t ? p.playCall : null;
  if (b.airPass && b.h > 0) {
    // The passer cannot push off again in the air to run back to his spot.
    b.vx *= 1 - 0.45 * dt;
    b.vz *= 1 - 0.45 * dt;
  } else if (p.ball?.kind === 'shot' || p.ball?.kind === 'loose') {
    const big = b.p.pos === 'C' || b.p.pos === 'PF';
    const tgt = p.ball.kind === 'loose' ? p.ball.to : big ? { cx: RIM.cx - 4, cz: b.cz > 0 ? 3 : -3 } : b.home;
    steer(b, tgt.cx, tgt.cz, topSpeed(b, false) * 0.9, dt);
  } else if ((p.ball?.kind === 'pass' || p.ball?.kind === 'lob') && p.ball.who === b.idx) {
    const to = p.ball.through ?? p.ball.to;
    steer(b, to.cx, to.cz, topSpeed(b, false), dt);
    if (p.ball.kind === 'lob' && p.ball.t1 - t < 0.43 && dist(b, p.ball.to) < 5 && b.h === 0) {
      b.vh = lerp(11.5, 15.5, rate(b.p.vrt));
      b.h = 0.01;
      act(b, 'rebound', t);
    }
  } else if (call?.kind === 'iso') {
    const side = call.side ?? 1;
    if (call.actor === b.idx) steer(b, call.target.cx, call.target.cz, topSpeed(b, false) * 0.95, dt);
    else {
      // the weak side: corner, wing, top and the dunker spot, by his place among the four
      const four = p.bodies.filter((m) => m.side === 'O' && m.idx !== call.actor && m !== handler);
      const k = Math.max(0, four.indexOf(b));
      const spot = ISO_SPOTS[k % ISO_SPOTS.length];
      steer(b, RIM.cx + spot.cx, spot.cz * -side, topSpeed(b, false) * 0.8, dt);
    }
  } else if (call?.kind === 'screen' && call.actor === b.idx && handler) {
    if (call.plantedAt === undefined && dist(b, call.target) < 1.15 && Math.hypot(b.vx, b.vz) < 2) call.plantedAt = t;
    if (call.plantedAt !== undefined && (t - call.plantedAt > 1.5 || (handler.cx > b.cx + 1 && dist(handler, b) < 7))) {
      if (!call.rolling) {
        call.rolling = true;
        if (stretchesFloor(b.p) && t + 0.7 < call.until) {
          call.pop = popSpot(p, b, handler);
          p.events.push('pop:' + b.idx);
        } else {
          b.cutUntil = t + 2;
          p.events.push('cut:' + b.idx);
        }
      }
    }
    const to = call.pop ?? (call.rolling ? { cx: RIM.cx - 2, cz: b.cz > 0 ? 2.5 : -2.5 } : call.target);
    steer(b, to.cx, to.cz, topSpeed(b, false) * (call.plantedAt !== undefined && !call.rolling ? 0 : 0.9), dt);
  } else if (b.cutUntil > t) {
    steer(b, RIM.cx - 2, b.cz > 0 ? 2.5 : -2.5, topSpeed(b, false), dt);
  } else {
    const home = call?.kind === 'space' ? DRIFT[b.idx % DRIFT.length] : p.drive?.spots[b.idx] ?? b.home;
    steer(b, home.cx, home.cz, topSpeed(b, false) * 0.62, dt);
    const md = p.bodies.find((d) => d.side === 'D' && d.mark === b.idx);
    // A slasher attacks behind a sleeping defender. A shooter holds for
    // the kick-out more often. Explicit CUT still always wins.
    const rimEdge = Math.max(b.p.lay, b.p.ddk, b.p.sdk) - b.p.thr;
    const rateOfCut = clamp(0.21 + rimEdge * 0.005, 0.08, 0.43);
    if (call?.kind !== 'space' && md && handler && !inside && dist(handler, RIM) > 16 && (dist(md, b) > 6.5 || t < md.stunUntil) && r() < dt * rateOfCut && b.p.pos !== 'PG') {
      b.cutUntil = t + 1.5;
      p.events.push('cut:' + b.idx);
    }
  }
  const moving = Math.hypot(b.vx, b.vz) > 2;
  if (plantedScreen(p, b)) act(b, 'screen', t);
  else if (b.act !== 'catch' && b.act !== 'pass' && b.act !== 'rebound') act(b, moving ? 'run' : 'idle', t);
  else if (t - b.actAt > 0.4 && !b.airPass && !(b.act === 'rebound' && b.h > 0)) act(b, moving ? 'run' : 'idle', t);
  const release = p.ball?.kind === 'shot' && p.ball.who === b.idx;
  const facing = b.act === 'pass' && p.ball && (!b.airPass || p.ball.passer === b.idx) ? p.ball.to :
    p.ball?.kind === 'pass' && p.ball.who === b.idx && !p.ball.through ? p.ball.from :
    moving ? null : handler;
  // Keep the follow-through facing the hoop until the feet land. A
  // stationary receiving wing squares to the passer, not the baseline.
  if (!release || b.h <= 0) b.face = facing ? Math.atan2(facing.cz - b.cz, facing.cx - b.cx) : moving ? Math.atan2(b.vz, b.vx) : b.face;
  move(b, dt);
}

function defend(p: Possession, b: Body, handler: Body | null, ballAt: Pt, inside: boolean, dt: number) {
  const t = p.t;
  const r = p.rand;
  const man = p.bodies[b.mark];
  // how well this defense plays (the difficulty): sooner reads, tighter gaps, quicker recoveries
  const iq = p.defIQ;
  // a weaker defender reads late
  const lag = Math.round((lerp(14, 4, rate(b.p.prd, 40, 99)) * (1 - 0.35 * iq)) / (60 * dt));
  const index = Math.max(0, man.trail.length - 1 - lag);
  const seen = man.trail[index] ?? man;
  const previous = man.trail[Math.max(0, index - 1)] ?? seen;
  const readVelocity = { cx: (seen.cx - previous.cx) / dt, cz: (seen.cz - previous.cz) / dt };
  const onBall = man === handler;
  const trapping = p.trapper === b.idx && !!handler;
  const helper = handler && inside && !onBall && !trapping && p.rotation?.helper === b.idx;
  const rotation = !onBall && !trapping && p.rotation?.rotator === b.idx && p.rotation.cover !== null ? p.bodies[p.rotation.cover] : null;
  // beaten off the dribble: his man got by him toward the rim; he turns and chases, slower a moment
  if (onBall && handler && !p.meter && !p.finish) {
    const toRim = unit({ cx: RIM.cx - handler.cx, cz: RIM.cz - handler.cz });
    const ahead = (b.cx - handler.cx) * toRim.cx + (b.cz - handler.cz) * toRim.cz;
    if (ahead < -0.6 && (b.beatenAt === undefined || t - b.beatenAt > 1.2)) b.beatenAt = t;
  }
  const beaten = b.beatenAt !== undefined && t - b.beatenAt < 0.22;
  let target: Pt;
  if (p.ball?.kind === 'loose') target = p.ball.to;
  else if (rotation) target = { cx: rotation.cx + (RIM.cx - rotation.cx) * 0.14, cz: rotation.cz * 0.87 };
  else if (p.ball?.kind === 'shot') target = { cx: RIM.cx - 4.5, cz: b.cz * 0.5 };
  else if (trapping && handler) {
    // the double: at his shoulder on the side away from the first man
    const side = unit({ cx: handler.cx - man.cx || 1, cz: handler.cz - man.cz });
    target = { cx: handler.cx + side.cx * 2.2 + (RIM.cx - handler.cx) * 0.06, cz: handler.cz + side.cz * 2.2 };
  } else if (helper && handler) target = { cx: handler.cx + (RIM.cx - handler.cx) * 0.4, cz: handler.cz + (RIM.cz - handler.cz) * 0.4 };
  else {
    const toRim = unit({ cx: RIM.cx - seen.cx, cz: RIM.cz - seen.cz });
    // the cushion: a sagging defense plays off a man who can't shoot and packs the paint
    // (on the ball a sag gives a non-shooter room to shoot, not a run at the rim: it's the help that
    // packs the paint; a 2.2-foot cushion for him had sent every drive in at full speed)
    // Guard a specialist out to the arc even in a sagging team defense.
    // Against a reluctant shooter, keep the inside foot towards the paint.
    const range = dist(seen, RIM);
    const threat = rate(range > 20 ? man.p.thr : man.p.mid, 59, 94);
    const know = clamp(0.6 + 0.24 * rate(b.p.prd) + 0.16 * iq, 0.35, 1);
    const sagOff = (p.scheme === 'sag' ? (onBall ? 0.8 : 2.4) * (1 - 0.83 * threat) : 0)
      + (range > 13 ? (0.46 - threat) * (onBall ? 1.1 : 1.65) * know : 0);
    const gap = Math.max(
      1.8,
      (onBall ? lerp(4, 2.35, rate(b.p.prd, 40, 99)) - 0.51 * iq + Math.max(0, -iq) * 0.91 : 3.2 + Math.min(2.5, dist(seen, ballAt) * 0.08) - iq - rate(man.p.thr, 65, 99)) + sagOff
    );
    const sag = onBall ? { cx: 0, cz: 0 } : unit({ cx: ballAt.cx - seen.cx, cz: ballAt.cz - seen.cz });
    target = { cx: seen.cx + toRim.cx * gap + sag.cx * 1.3, cz: seen.cz + toRim.cz * gap + sag.cz * 1.3 };
    const anticipate = lerp(0.08, 0.22, rate(b.p.prd, 40, 99)) * (1 + 0.2 * iq);
    target.cx += readVelocity.cx * anticipate;
    target.cz += readVelocity.cz * anticipate;
  }
  const closing = p.meter && handler && closest(p, handler).d === b &&
    (!p.meter.gather || t - (p.meter.gatherAt ?? t) > (0.155 - rate(b.p.prd) * 0.08) * (1 - 0.2 * iq));
  if (onBall && handler && !p.meter && !p.finish) {
    const toward = unit({ cx: RIM.cx - handler.cx, cz: RIM.cz - handler.cz });
    const ahead = (b.cx - handler.cx) * toward.cx + (b.cz - handler.cz) * toward.cz;
    const lateral = Math.abs((b.cx - handler.cx) * -toward.cz + (b.cz - handler.cz) * toward.cx);
    const driving = readVelocity.cx * toward.cx + readVelocity.cz * toward.cz;
    // Meet a direct drive with the chest. Mirroring a fixed cushion forever let every defender
    // backpedal underneath the basket without trying to contain the ball.
    if (driving < -5 && ahead > 1.2 && lateral < 4) {
      // Once a retreat is visible in the defender's delayed history, step
      // out to contest. This commits him forward if the guard attacks again.
      const chase = clamp((-driving - 5) / 8, 0, 1) * (0.54 + 0.95 * rate(b.p.prd) + 0.34 * iq);
      target.cx -= toward.cx * chase;
      target.cz -= toward.cz * chase;
    }
    if (ahead > 1 && lateral < 3.3 && driving > 4) {
      const retreat = Math.max(0, (target.cx - b.cx) * toward.cx + (target.cz - b.cz) * toward.cz);
      target.cx -= toward.cx * retreat;
      target.cz -= toward.cz * retreat;
    }
  }
  if (closing && handler) {
    // Aim for the release side and chop the last steps. A rushed closeout
    // carries through when the shooter fakes or drives.
    const dir = unit({ cx: RIM.cx - handler.cx, cz: RIM.cz - handler.cz });
    const brake = 1.12 + 0.63 * rate(b.p.prd);
    const hip = b.cz > handler.cz ? 0.39 : -0.39;
    target = { cx: handler.cx + dir.cx * brake - hip * dir.cz, cz: handler.cz + dir.cz * brake + hip * dir.cx };
  }
  // Only the selected defender takes a stick order. Keep his screens, momentum,
  // contact, gravity, stamina and the other four defenders on the same court.
  const order = p.guard?.idx === b.idx ? p.guard : undefined;
  if (order?.target) target = order.target;
  // Read the obstacle and go around it. Contact consumes distance rather than stunning a defender
  // or gifting the ball handler an artificial shooting bonus.
  const call = p.playCall;
  const screen = call?.kind === 'screen' ? p.bodies[call.actor] : null;
  if (screen && call && plantedScreen(p, screen) && dist(b, screen) < 7 && b.mark !== screen.idx) {
    const dx = target.cx - b.cx,
      dz = target.cz - b.cz,
      len2 = dx * dx + dz * dz;
    const projection = len2 > 0.01 ? ((screen.cx - b.cx) * dx + (screen.cz - b.cz) * dz) / len2 : -1;
    const gap = Math.hypot(b.cx + dx * projection - screen.cx, b.cz + dz * projection - screen.cz);
    if (projection > 0 && projection < 1.3 && gap < 2.3) {
      const toward = unit({ cx: dx, cz: dz });
      const side = call.sides[b.idx] ?? (call.sides[b.idx] = (b.cx - screen.cx) * -toward.cz + (b.cz - screen.cz) * toward.cx >= 0 ? 1 : -1);
      target = { cx: screen.cx - toward.cz * side * 2.8 - toward.cx, cz: screen.cz + toward.cx * side * 2.8 - toward.cz };
    }
  }
  // on the ball, quickness against quickness: a slow defender can't stay in front of a quick guard
  const footspeed = onBall ? clamp(1 + (quick(b.p) - quick(man.p)) / 150, 0.85, 1.08) : 1;
  if ((b.act === 'contest' || b.act === 'block' || (order && b.act === 'rebound' && p.t - (b.reboundAt ?? 0) < 0.16)) && b.h > 0) {
    // After takeoff there is no second push-off. Momentum survives the release
    // even as the rest of the defense starts to box out.
    const drift = Math.max(0, 1 - dt * 0.33);
    b.vx *= drift;
    b.vz *= drift;
  } else {
    const landing = b.act === 'contest' || b.act === 'block' ? 0.72 + 0.23 * rate(b.p.acc) : 1;
    // A lateral sprint carries through the shot. He can still steer and
    // contest on the ground. Help defenders retain their full closeout.
    const fly = p.meter?.flyBy;
    const plant = fly?.def === b.idx && t < fly.recoverAt ? 0.24 : 1;
    const pace = order?.target ? order.pace : closing ? 1.12 : onBall ? footspeed : 0.94;
    steer(b, target.cx, target.cz, topSpeed(b, false) * pace * (beaten ? 0.92 : 1) * landing, dt * plant);
  }
  move(b, dt);
  if (b.act === 'contest' || b.act === 'block' || b.act === 'stumble' || b.act === 'rebound') {
    if (t - b.actAt > 0.75 && b.h === 0) act(b, 'defend', t);
  } else act(b, 'defend', t);
  b.face = Math.atan2(ballAt.cz - b.cz, ballAt.cx - b.cx);
  // reaching in on the dribble: a thief against a loose handle
  // (and the help, digging at a drive into the paint: a driver who barrels into traffic gives it up
  // sometimes, Claude 2026-11-01)
  if (!order && p.t >= (p.checkInUntil ?? 0) && (onBall || trapping || helper) && handler && !p.meter && !p.finish && !p.ball && dist(b, handler) < 2.6) {
    // (0.13 a second before: reach-in steals ended one possession in six for even teams; 0.09 until
    // the AI started driving, Claude 2026-11-01)
    // (by steal rating, but not as steeply: a 90 thief against even handles took 1.7x a 75's
    // steals; NBA teams range about 6.5-9.5 steals per 100 possessions)
    const chance = dt * (trapping ? 0.17 : helper ? 0.034 : 0.068) * (0.35 + 0.65 * rate(b.p.stl, 30, 99)) * (1.15 - rate(handler.p.hnd, 30, 99)) * (1 + 0.6 * iq);
    if (r() < chance) {
      p.events.push('stl:' + b.idx);
      end(p, 'steal', 0, 'STRIPPED BY ' + b.p.tag, handler.idx);
    }
  }
}

/** A switch: two defenders whose men have come together (a cut past, a crossing) take each other's. */
function switchMarks(p: Possession) {
  const ds = p.bodies.filter((d) => d.side === 'D' && p.t >= d.stunUntil);
  for (let i = 0; i < ds.length; i++)
    for (let j = i + 1; j < ds.length; j++) {
      const a = ds[i];
      const b = ds[j];
      const ma = p.bodies[a.mark];
      const mb = p.bodies[b.mark];
      if (dist(ma, mb) > 6) continue;
      if (dist(a, mb) + dist(b, ma) + 1 < dist(a, ma) + dist(b, mb)) {
        const k = a.mark;
        a.mark = b.mark;
        b.mark = k;
        p.events.push('switch');
      }
    }
}

/** How much help the defense can spare because his teammates can't shoot (0 for shooters, about
 * 0.4 a man for a 57-or-worse shooter, smooth between). */
export function spacingHelp(p: Possession, b: Body): number {
  let n = 0;
  for (const o of p.bodies) if (o.side === 'O' && o !== b) n += clamp((72 - o.p.thr) / 15, 0, 1) * 0.4;
  return n;
}

/** Who steps over to help on a drive: the nearest defender off the ball, shot blockers first. */
function helpDefender(p: Possession, h: Body): Body | null {
  let best: Body | null = null;
  let score = 99;
  for (const d of p.bodies) {
    if (d.side !== 'D' || d.mark === h.idx || p.t < d.stunUntil || d.idx === p.trapper) continue;
    // (a shot blocker is the first choice, but only from as far as anyone comes: help from further
    // off for a better blocker left shooters open and made more BLK concede more. Spacing: the man
    // guarding a non-shooter helps from further, and first; a sniper's man stays home. Claude
    // 2026-11-01: once the AI attacked the rim, a five of 60 shooters outscored average ones.)
    const leave = 1 - rate(p.bodies[d.mark]?.p.thr ?? 75, 55, 95);
    // A clean path inside the restricted area forces a weak-side
    // rotation even against five-out. The helper still has to travel.
    const emergency = 9 * clamp((10.5 - dist(h, RIM)) / 4, 0, 1);
    if (dist(d, h) >= 9 + 2 * p.defIQ + 7 * leave + emergency) continue;
    const s = dist(d, h) - rate(d.p.blk, 40, 99) * 5 - leave * 6;
    if (s < score) {
      score = s;
      best = d;
    }
  }
  // a smarter defense comes over from further
  return best;
}

/** A miss (off the rim) or a block: the ball comes loose, and the two sides' rebounding decides whose it is. */
function loose(p: Possession, from: Pt, offRim: boolean) {
  const r = p.rand;
  const ang = (r() - 0.5) * Math.PI * 1.4;
  const len = offRim ? 4 + r() * 8 : 3 + r() * 6;
  const at = { cx: clamp(RIM.cx - Math.cos(ang) * len, 20, MAX_CX - 0.5), cz: clamp(RIM.cz + Math.sin(ang) * len, -22, 22) };
  p.ball = {
    kind: 'loose',
    from: { cx: offRim ? RIM.cx : from.cx, cz: offRim ? RIM.cz : from.cz, h: offRim ? RIM_H : 8 },
    to: { ...at, h: 0 },
    t0: p.t,
    t1: p.t + 0.8,
    arc: 3.5,
    who: -1
  };
  p.rebounder = p.bodies.filter((b) => b.side === 'O').sort((a, b) => dist(a, at) - a.p.reb * 0.018 - (dist(b, at) - b.p.reb * 0.018))[0]?.idx;
  p.handler = null;
  p.meter = null;
  p.finish = null;
  p.events.push(offRim ? 'rim' : 'loose');
}

function lerpPt(a: Pt, b: Pt, k: number): Pt {
  const t = clamp(k, 0, 1);
  return { cx: a.cx + (b.cx - a.cx) * t, cz: a.cz + (b.cz - a.cz) * t };
}

/** The ball's position and height now (in a flight, in a hand, or on the dribble). */
export function ballPos(p: Possession): Pt & { h: number } {
  const b = p.ball;
  if (b) {
    const k = clamp((p.t - b.t0) / (b.t1 - b.t0), 0, 1);
    const base = b.from.h + (b.to.h - b.from.h) * k;
    return { cx: b.from.cx + (b.to.cx - b.from.cx) * k, cz: b.from.cz + (b.to.cz - b.from.cz) * k, h: base + 4 * b.arc * k * (1 - k) };
  }
  if (p.handler !== null) {
    const h = p.bodies[p.handler];
    return { cx: h.cx, cz: h.cz, h: h.h + 4 };
  }
  return { ...RIM, h: RIM_H };
}

/** Is it a three from where he stands (for the HUD). */
export function threeHere(b: Body): boolean {
  return isThree(b);
}

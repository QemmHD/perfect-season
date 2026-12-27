// A game of arcade basketball: two halves of possessions on offense against the rival's five.
// Players tire as they go (less by stamina, back up at the half); three straight buckets put a man
// on fire (a wider green window until he misses).
import { hashString, rng } from '../../engine/rng';
import type { Drill } from '../../evolution/training';
import { newPossession, RIM } from './engine';
import type { Hooper, Possession } from './types';

export const PER_HALF = 8;
export const POSSESSIONS = PER_HALF * 2;

/** how each possession ended, for the strip and the wire: '2', '3', 'A' (and-one, 3), 'X' miss, 'TO' turnover */
export type Mark = '2' | '3' | 'A' | 'X' | 'TO';
export const MARK_POINTS: Record<Mark, number> = { '2': 2, '3': 3, A: 3, X: 0, TO: 0 };

export interface HoopsGame {
  ours: Hooper[];
  theirs: Hooper[];
  seed: string;
  total: number;
  done: number;
  score: number;
  marks: Mark[];
  energy: number[];
  streak: number[];
  fire: number;
  /** points by player */
  box: number[];
  over: boolean;
  /** Ultimate Team: the bench, and how fresh each man on it is; a tired starter comes off for one */
  bench: Hooper[];
  benchEnergy: number[];
  /** how well the other side defends beyond its ratings (Squad Battles' difficulty; 0 standard) */
  defIQ: number;
  /** how fresh the five defending are (they tire too, by their stamina); optional for old saves */
  theirEnergy?: number[];
}

/** the last possessions of a game: Icon cards play their best (+3 on every rating) */
export const CLUTCH = 4;
const RATING_KEYS = ['spd', 'acc', 'hnd', 'pas', 'thr', 'mid', 'cls', 'lay', 'ft', 'ddk', 'sdk', 'str', 'vrt', 'sta', 'prd', 'ind', 'stl', 'blk', 'reb'] as const;
/** An Icon in the clutch: every rating +3 (above 99 stays finite: the engine caps the extra). */
export function clutchOf(h: Hooper): Hooper {
  if (!h.abil.includes('icon')) return h;
  const out = { ...h };
  for (const k of RATING_KEYS) out[k] = h[k] + 3;
  return out;
}
/** three straight makes put a man on fire; a Heat Check card two */
export const fireAt = (h: Hooper | undefined) => (h?.abil.includes('heat-check') ? 2 : 3);

/** a starter this tired comes off, when someone on the bench is fresh */
export const SUB_AT = 0.65;
const FRESH = 0.85;

export function newHoopsGame(ours: Hooper[], theirs: Hooper[], seed: string, total = POSSESSIONS, bench: Hooper[] = [], defIQ = 0): HoopsGame {
  return { ours: ours.slice(), theirs, seed, total, done: 0, score: 0, marks: [], energy: ours.map(() => 1), streak: ours.map(() => 0), fire: -1, box: ours.map(() => 0), over: false, bench: bench.slice(), benchEnergy: bench.map(() => 1), defIQ, theirEnergy: theirs.map(() => 1) };
}

/**
 * Subs: a starter under SUB_AT comes off for the best rested man on the bench (one at his position
 * first), who takes his spot on the floor. The bench gets its legs back while it sits.
 */
function substitute(g: HoopsGame): void {
  for (let j = 0; j < g.bench.length; j++) g.benchEnergy[j] = Math.min(1, g.benchEnergy[j] + 0.05);
  for (let i = 0; i < g.ours.length; i++) {
    if (g.energy[i] >= SUB_AT || i === g.fire) continue;
    let best = -1;
    for (let j = 0; j < g.bench.length; j++) {
      if (g.benchEnergy[j] < FRESH) continue;
      const fits = (k: number) => (g.bench[k].pos === g.ours[i].pos ? 1 : 0);
      if (best < 0 || fits(j) > fits(best) || (fits(j) === fits(best) && g.bench[j].ovr > g.bench[best].ovr)) best = j;
    }
    if (best < 0) continue;
    const off = g.ours[i];
    g.ours[i] = { ...g.bench[best], pos: off.pos };
    g.bench[best] = off;
    [g.energy[i], g.benchEnergy[best]] = [g.benchEnergy[best], g.energy[i]];
    g.streak[i] = 0;
  }
}

export function startPossession(g: HoopsGame): Possession {
  const clutch = g.done >= g.total - CLUTCH;
  const ours = clutch ? g.ours.map(clutchOf) : g.ours;
  const theirs = clutch ? g.theirs.map(clutchOf) : g.theirs;
  const p = newPossession(ours, theirs, g.energy, rng(hashString('h2:' + g.seed + ':' + g.done)), g.defIQ, g.theirEnergy);
  if (clutch && [...ours, ...theirs].some((h) => h.abil.includes('icon'))) p.events.push('clutch:icon');
  p.fire = g.fire;
  return p;
}

/**
 * A practice drill's set-up (Training Camp and Moments): the handler on his spot (the top of the
 * arc, or the elbow extended to finish), his man a step off; the passing drill faces a trap.
 */
export function practiceStart(p: Possession, drill: Drill, leadId?: string): void {
  const lead = leadId ? p.bodies.findIndex(b => b.side==='O' && b.p.id===leadId) : 0;
  const i = Math.max(0, lead);
  const h = p.bodies[i];
  if (i) {
    // The point guard takes the vacated spot, along with his own defender.
    // Keep the original player order and all ratings intact for the box score.
    const pg=p.bodies[0], marker=p.bodies[5];
    pg.home={...h.home};
    Object.assign(pg,{cx:h.cx,cz:h.cz});
    const other=p.bodies[i+5];
    Object.assign(marker,{cx:other.cx,cz:other.cz});
    p.handler=i;
  }
  const at = drill === 'finish' ? { cx: RIM.cx - 13, cz: 0 } : { cx: RIM.cx - 24.5, cz: 0 };
  Object.assign(h, at);
  h.home = { ...at };
  Object.assign(p.bodies[5+i], { cx: at.cx + 7, cz: at.cz + 2 });
  if (drill === 'pass') {
    p.scheme = 'trap';
    p.events = ['scheme:trap'];
  }
}

export function half(g: HoopsGame): 1 | 2 {
  return g.done < g.total / 2 ? 1 : 2;
}

/** Book a finished possession. Returns the mark it left. */
export function afterPossession(g: HoopsGame, p: Possession): Mark {
  const e = p.end ?? { kind: 'clock' as const, points: 0, text: '', who: -1 };
  let mark: Mark;
  if (e.kind === 'make') mark = e.points >= 3 ? (p.lastShot?.and1 ? 'A' : '3') : '2';
  else if (e.kind === 'miss') mark = 'X';
  else mark = 'TO';
  g.score += MARK_POINTS[mark];
  g.marks.push(mark);
  if (e.kind === 'make' && e.who >= 0 && e.who < 5) {
    g.box[e.who] += MARK_POINTS[mark];
    g.streak[e.who]++;
    if (g.streak[e.who] >= fireAt(g.ours[e.who])) g.fire = e.who;
  }
  const shooter = p.lastShot && !p.lastShot.make ? p.bodies.find((b) => b.side === 'O' && p.events.includes('release')) : null;
  void shooter;
  if (e.kind !== 'make') {
    // a miss or a turnover cools whoever was on fire
    for (let i = 0; i < 5; i++) if (i === e.who || e.kind === 'miss') g.streak[i] = Math.min(g.streak[i], 0);
    if (g.fire >= 0 && (e.kind === 'miss' || e.who === g.fire)) g.fire = -1;
  }
  // tiring: everyone a little, the ball handler and the scorer more, much less for great stamina
  // (a 50 drains about 2.7 times a 99); the defense tires by its own stamina too
  for (let i = 0; i < 5; i++) {
    const drain = 0.03 * (1.6 - g.ours[i].sta / 80) * (i === e.who ? 1.4 : 1);
    g.energy[i] = Math.max(0.55, g.energy[i] - Math.max(0.004, drain));
  }
  g.theirEnergy ??= g.theirs.map(() => 1);
  for (let i = 0; i < g.theirs.length; i++) g.theirEnergy[i] = Math.max(0.55, g.theirEnergy[i] - Math.max(0.004, 0.03 * (1.6 - g.theirs[i].sta / 80) * 0.9));
  g.done++;
  if (g.done === g.total / 2) {
    for (let i = 0; i < 5; i++) g.energy[i] = Math.min(1, g.energy[i] + 0.3);
    for (let i = 0; i < g.theirEnergy.length; i++) g.theirEnergy[i] = Math.min(1, g.theirEnergy[i] + 0.3);
    for (let j = 0; j < g.bench.length; j++) g.benchEnergy[j] = Math.min(1, g.benchEnergy[j] + 0.3);
  }
  if (g.bench.length) substitute(g);
  if (g.done >= g.total) g.over = true;
  return mark;
}

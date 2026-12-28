// Codex (OpenAI) · Astra. A read for the reticle only. No random rolls, hidden
// assignments, impending coverage busts, or changes to what either team does.
import { dist, flightTime, isLine, maxThrow, peakOf, receiverLead, rt, speedOf } from './engine';
import type { Body, Concept, PassType, Play, Pt } from './types';

export interface Read {
  id: number;
  at: Pt;
  tight: boolean;
  score: number;
}

/** A defender carries his current stride before he can plant and break on the throw. */
function room(d: Body, at: Pt, time: number) {
  const read = rt(d.p.a.PRC ?? d.p.a.AWR);
  const delay = Math.min(time, 0.43 - 0.2 * read);
  const dx = at.x - d.x - delay * d.vx;
  const dy = at.y - d.y - delay * d.vy;
  const separation = Math.hypot(dx, dy);
  const speed = speedOf(d.p);
  // A DB already running down the seam loses much less ground than one
  // planting for a change of direction. Estimate it from visible motion.
  const aligned = (d.vx * dx + d.vy * dy) / Math.max(0.1, speed * separation);
  const closing = Math.min(0.99, 0.68 + 0.17 * read + 0.19 * aligned);
  return separation - Math.max(0, time - delay) * speed * closing;
}

/** How much space the route might have at the catch and along the low part of the pass. */
export function readWindow(p: Play, b: Body, type: PassType | undefined, toGo: number): Read {
  const at = receiverLead(p, b, type);
  const dx = at.x - p.qb.x;
  const dy = at.y - p.qb.y;
  const len = Math.max(1.5, dist(at, p.qb));
  const flight = flightTime(p, len, type);
  const peak = peakOf(len, type);
  const depth = at.y - p.los;
  const speed = Math.hypot(b.vx, b.vy);
  const stride = (b.vx * (at.x - b.x) + b.vy * (at.y - b.y)) / Math.max(1, speed * dist(b, at));
  let window = 7;
  for (const d of p.bodies) {
    if (d.side !== 'D' || d.job === 'rush' || d.stunUntil > p.t) continue;
    window = Math.min(window, room(d, at, flight));
    // A defender running alongside the receiver can play through his
    // hands. Don't light up a seam just because the landing point itself
    // is far away. A break across his face or a speed gap can open it.
    if (speed > 3.5 && stride > 0.9) {
      const gain = Math.max(0, speedOf(b.p) - speedOf(d.p)) * flight;
      window = Math.min(window, dist(b, d) + gain + (1 - stride) * 6);
    }
    const k = ((d.x - p.qb.x) * dx + (d.y - p.qb.y) * dy) / (len * len);
    if (k < 0.15 || k > 0.92 || 1.8 + 4 * peak * k * (1 - k) > 2.75) continue;
    const lane = { x: p.qb.x + k * dx, y: p.qb.y + k * dy };
    window = Math.min(window, room(d, lane, flight * k));
  }
  // On an early read an open back still behind his line isn't automatically
  // the best target. Under pressure, a fast checkdown becomes more valuable.
  const need = Math.min(toGo, 100 - p.los);
  const value = Math.min(need + 4, depth) * 0.18 + (depth >= need ? 1.1 : 0) + Math.min(0, depth) * 0.5;
  const range = Math.max(0, len - maxThrow(p)) * 3;
  const risk = Math.max(0, flight - 0.85) * (1.05 + 2.2 * p.pressure);
  const score = Math.min(4, window) + value - risk - range;
  return { id: b.id, at, tight: window < 1.35 || range > 0, score };
}

// Read the play from its first break to the second window. Slot names
// travel with the formation when flipped. Every receiver is still live.
const PROGRESSION: Record<Concept, readonly [string, string, string, string]> = {
  verts: ['TE', 'SL', 'X', 'Z'],
  slants: ['SL', 'X', 'Z', 'TE'],
  smash: ['X', 'SL', 'Z', 'TE'],
  flood: ['TE', 'SL', 'Z', 'X'],
  dagger: ['TE', 'Z', 'X', 'SL'],
  mesh: ['X', 'Z', 'TE', 'SL'],
  curls: ['X', 'Z', 'TE', 'SL'],
  posts: ['TE', 'SL', 'Z', 'X']
};

/** The ring is the QB's current read. It cannot choose or delay a throw. */
export function passRead(p: Play, type: PassType | undefined, toGo: number, previous: number | null, held: number | null = null): Read | null {
  const selected = held ?? p.queuedReceiver;
  const progression = PROGRESSION[p.concept];
  const awareness = rt(p.qb.p.a.AWR);
  // A veteran works through his reads sooner. Once protection breaks
  // down, he brings a potential checkdown into the progression earlier.
  const start = p.t < 1.11 - 0.24 * awareness ? 0 : p.t < 2.01 - 0.37 * awareness ? 1 : 2;
  const checkdown = p.pressure >= 0.45 - 0.21 * awareness || p.t >= 2.85 - 0.38 * awareness;
  let best: Read | null = null;
  for (const b of p.bodies) {
    if (b.side !== 'O' || b === p.qb || isLine(b)) continue;
    if (b.id === selected) return readWindow(p, b, type, toGo);
    const rank = progression.indexOf(b.slot);
    if (b.id !== p.outlet && !(checkdown && b === p.rb) && (rank < start || rank > start + 1)) continue;
    const read = readWindow(p, b, type, toGo);
    if (read.id === previous) read.score += 0.45;
    if (!best || best.score < read.score) best = read;
  }
  return best;
}

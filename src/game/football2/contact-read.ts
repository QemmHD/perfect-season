// Astra · Codex (OpenAI). A read of one closing defender, never an input or a tackle roll.
import { canMoveWithBall, climbTarget, diveSpeed, engagedWith, OPTION_EXCHANGE } from './engine';
import type { Body, Play } from './types';

export interface ContactRead {
  defender: Body;
  committed: boolean;
  /** Pressure side a short stride ahead, in field coordinates. */
  angle: number;
}

const HORIZON = 0.345;

/** Distance at closest approach within the next few steps, given relative position and velocity. */
function clearance(x: number, y: number, vx: number, vy: number, limit: number) {
  const t = Math.max(0, Math.min(limit, -(x * vx + y * vy) / Math.max(0.01, vx * vx + vy * vy)));
  return Math.hypot(x + vx * t, y + vy * t);
}

function aboutToBlock(p: Play, d: Body, eta: number) {
  if (d.id === p.option?.edge && p.t < OPTION_EXCHANGE + 0.27) return false;
  for (const b of p.bodies) {
    if (b.side !== 'O' || b === p.carrier || b === p.qb || b.heldUntil > p.t || b.stunUntil > p.t) continue;
    if (b === p.rb && p.option?.keep && p.t - (p.carrierAt ?? 0) < 0.4) continue;
    const target = climbTarget(p, b);
    if (target && target !== d.slot) continue;
    // Give a lead block credit only inside the 1.3 yd fit, over the next step.
    const y = d.y - b.y;
    if (y > -1.35 && clearance(d.x - b.x, y, d.vx - b.vx, d.vy - b.vy, Math.min(eta, 0.145)) < 1.25) return true;
  }
  return false;
}

/** Pick one closing shoulder. A nearby defender running parallel or into a block
 * isn't a reason to spend a skill. Keep a real wind-up through a glancing dive.
 * Previous is the body painted last frame. It only breaks close calls, and
 * identity (not the slot or number) prevents carry-over into another play. */
export function contactRead(p: Play, previous?: Body): ContactRead | null {
  const c = p.carrier;
  if (!c || !canMoveWithBall(p)) return null;
  const speed = Math.hypot(c.vx, c.vy);
  let best: ContactRead | null = null;
  let score = Infinity;
  for (const d of p.bodies) {
    if (d.side !== 'D' || p.t < d.stunUntil || engagedWith(p, d)) continue;
    const x = d.x - c.x;
    const y = d.y - c.y;
    const gap = Math.hypot(x, y);
    if (gap > 6.1) continue;
    const vx = d.vx - c.vx;
    const vy = d.vy - c.vy;
    const closing = -(x * vx + y * vy) / Math.max(0.1, gap);
    const same = d === previous;
    const committed = Number.isFinite(d.windAt) || !!d.dive;
    // A defender on a slower runner's hip can gain ground as he dives.
    // Include up to 0.3 s of that speed advantage in the read only.
    const reach = committed ? Math.min(0.55, Math.max(0, diveSpeed(d) - speed) * 0.3) : 0;
    const wrap = committed && gap < 2.6 && (
      (gap < 1.4 + reach && closing > -1.5) ||
      (closing > 1.5 && clearance(x, y, vx, vy, HORIZON) < (same ? 1.48 : 1.32) + reach)
    );
    if (!wrap && closing < 1.5) continue;
    // At the exchange or catch an end can cross the runner's path without
    // reaching him. Require a real wrap line during that first short step.
    if (!committed && p.t - (p.carrierAt ?? -Infinity) < 0.12 && gap < 2.6 &&
        clearance(x, y, vx, vy, HORIZON) > 0.84) continue;
    const eta = Math.max(0, (gap - 0.8) / Math.max(0.1, closing));
    const miss = Math.hypot(x + vx * eta, y + vy * eta);
    if (!wrap && (eta > HORIZON || miss > (same ? 1.55 : 1.32))) continue;
    if (!wrap && eta > 0.1 && aboutToBlock(p, d, eta)) continue;
    // Keep a shoulder already in reach ahead of a second tackler.
    // Within 45 ms, favour the same live threat to avoid flickering in a pile.
    const rank = (wrap ? gap * 0.06 - 0.08 : eta + miss * 0.012) - (same ? 0.045 : 0);
    if (rank >= score) continue;
    score = rank;
    const stride = Math.min(0.09, eta * 0.4);
    best = { defender: d, committed, angle: Math.atan2(y + vy * stride, x + vx * stride) };
  }
  return best;
}

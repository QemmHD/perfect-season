// Codex (OpenAI) · Astra. Visual staging for a place kick. The drive resolves
// success from kickWindow and fgInRange. This module never rolls a result.
import type { Ball, Play } from './types';
import { FIELD_W } from './engine';
import { KICK_RESULT } from './pacing';

export const HOLD_BACK = 7;
export const STRIKE = 0.22;
export const POSTS = 110;
export const KICK_START = 9.45;

export function setForKick(p: Play) {
  const { bx, los } = p;
  p.placeKick = true;
  // The holder is to the side of the ball. The kicker approaches on an angle.
  p.qb.x = bx + 0.77;
  p.qb.y = los - HOLD_BACK;
  p.rb.x = bx - 1.18;
  p.rb.y = los - KICK_START;
  p.rb.route = [];
  p.carrier = null;
  const wings: Record<string, number> = { X: -4.1, SL: -5.3, Z: 4.1, TE: 5.3 };
  for (const b of p.bodies) {
    if (b.side === 'O' && b.slot in wings) {
      b.x = bx + wings[b.slot];
      b.y = los - 0.9;
      b.route = [];
    }
    b.vx = 0;
    b.vy = 0;
  }
  p.call = 'run';
}

/** On a perfect release the ball flies down the middle. Just inside the
 * meter clears an upright, just outside misses on the correct side. */
export function kickPath(p: Play, pos: number, window: number, inRange: boolean): Ball {
  const from = { x: p.bx, y: p.los - HOLD_BACK };
  const error = (pos - 0.5) * 2;
  const ratio = Math.abs(error) / Math.max(0.0001, window);
  const offset = Math.sign(error) * (ratio <= 1 ? 2.58 * ratio : 3.72 + Math.min(4, (ratio - 1) * 2.72));
  const d = POSTS - from.y;
  const target = FIELD_W / 2 + offset;
  const factor = inRange ? 1.32 : 0.93;
  const t0 = p.t + STRIKE;
  return {
    from,
    to: { x: from.x + (target - from.x) * factor, y: from.y + d * factor },
    t0,
    t1: t0 + (KICK_RESULT - STRIKE) * factor,
    peak: 5.4 + d * 0.067,
  };
}

/** Commit only the approach to the render-only play. No engine step or
 * tackles on this formation. The holder stays outside the swing path. */
export function followThrough(p: Play) {
  const t = Math.max(0, p.t - p.rb.actAt);
  const r = Math.min(1, t / STRIKE);
  const f = 1 - Math.exp(-6 * Math.max(0, t - STRIKE));
  p.rb.x = p.bx - 1.18 + r * 0.97 + 0.12 * f;
  p.rb.y = p.los - KICK_START + r * (KICK_START - HOLD_BACK - 0.44) + f * 0.84;
  const b = p.ball;
  if (!b || p.t < b.t0) return;
  const k = (p.t - b.t0) / (b.t1 - b.t0);
  if (k >= 1 || b.from.y + (b.to.y - b.from.y) * k > 117) p.ball = null;
}

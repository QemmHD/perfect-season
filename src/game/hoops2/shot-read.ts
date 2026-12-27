// Codex (OpenAI) · Read-only cues for the current possession. The renderer
// may skip a step or draw one multiple times. Neither changes a result.
import { RIM } from './engine';
import { meterPosition } from './timing';
import type { Body, Possession } from './types';

/** A shoulder graze, a defender left behind or a successful power
 * move should never look like a stop. Only flag a set chest in the lane. */
export function wallAt(p: Possession): Body | null {
  if (p.handler === null || p.ball || p.meter || p.finish || p.end) return null;
  const h = p.bodies[p.handler];
  if (h.h > 0 || h.bullyWin !== false || h.contactAt === undefined || h.contactWith === undefined) return null;
  const age = p.t - h.contactAt;
  if (age < 0 || age > 0.4) return null;
  const d = p.bodies[h.contactWith];
  if (!d || d.side !== 'D' || d.h > 0 || p.t < d.stunUntil) return null;
  const dx = d.cx - h.cx, dz = d.cz - h.cz, r = Math.sqrt(dx * dx + dz * dz);
  const nx = RIM.cx - h.cx, nz = RIM.cz - h.cz;
  return r <= 2.65 && dx * nx + dz * nz > 0.65 * r * Math.sqrt(nx * nx + nz * nz) ? d : null;
}

/** Mark the side of the defender that actually met the ball. The
 * centre stays clear for the handler's shoes and the odds label. */
export function drawWall(ctx: CanvasRenderingContext2D, guard: { x: number; y: number; s: number },
  handler: { x: number; y: number }, projection: number) {
  const w = Math.max(9, guard.s * 1.95);
  const tilt = Math.max(0.16, projection);
  const dx = handler.x - guard.x, dy = (handler.y - guard.y) / tilt;
  const length = Math.sqrt(dx * dx + dy * dy);
  if (length < 0.1) return;
  const x = w * dx / length, y = w * dy / length;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.beginPath();
  // Use the floor's projected forward and lateral axes. The two short
  // curves wrap the facing side and leave the middle free.
  for (let side = -1; side <= 1; side += 2) {
    const u = -y * side, v = x * side;
    ctx.moveTo(guard.x + 0.93 * x + 0.37 * u, guard.y + tilt * (0.93 * y + 0.37 * v));
    ctx.quadraticCurveTo(
      guard.x + 0.74 * x + 0.84 * u, guard.y + tilt * (0.74 * y + 0.84 * v),
      guard.x + 0.25 * x + 0.97 * u, guard.y + tilt * (0.25 * y + 0.97 * v)
    );
  }
  ctx.strokeStyle = '#311708cc';
  ctx.lineWidth = 3.5;
  ctx.stroke();
  ctx.strokeStyle = '#ff994f';
  ctx.lineWidth = 1.75;
  ctx.stroke();
  ctx.restore();
}

export interface MeterView {
  player: Body;
  prior: Possession['lastShot'];
  top: number;
  green: number;
  until: number;
  frac: number;
  greened: boolean | null;
}

/** After an offensive board, lastShot still describes the previous
 * attempt. A canceled second hold must not show the first grade again. */
export function meterView(p: Possession, real: number, prev: MeterView | null): MeterView | null {
  const m = p.meter;
  if (m && p.handler !== null) {
    const player = p.bodies[p.handler];
    const frac = meterPosition(m.top, p.t - m.t0, m.off);
    return { player, prior: p.lastShot, top: m.top, green: m.green, until: Infinity, frac, greened: m.off !== undefined ? !!m.greened : null };
  }
  if (!prev || prev.player !== p.bodies[prev.player.idx] || real > prev.until || p.handler !== null || p.ball?.dish) return null;
  const shot = p.lastShot;
  if (!shot || shot === prev.prior) return null;
  if (prev.until !== Infinity) return prev;
  return { ...prev, frac: meterPosition(prev.top, 0, shot.off), greened: shot.greened, until: real + 0.7 };
}

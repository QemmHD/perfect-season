// Codex (OpenAI) · Astra. Half-court movement. Choose a destination once
// when the drive begins, so a shooter won't reverse on every dribble.
import type { Body, Possession, Pt } from './types';

const length = (x: number, z: number) => Math.sqrt(x * x + z * z);
const distance = (a: Pt, b: Pt) => length(a.cx - b.cx, a.cz - b.cz);

export interface Drive {
  from: number;
  until: number;
  spots: (Pt | undefined)[];
}

/** Extend the shape through a kick-out. A shooter who sees the ball move
 * stays ready for the next swing. A fresh drive can override that shape. */
export function spread(p: Possession, h: Body | null, inside: boolean, rim: Pt, arc: Pt[]) {
  if (!inside && !p.drive) return;
  const call = p.playCall && p.playCall.until > p.t ? p.playCall : undefined;
  if (call?.kind === 'iso' || call?.kind === 'space' || p.ball?.kind === 'loose' || p.ball?.kind === 'shot') {
    p.drive = undefined;
    return;
  }
  if (p.drive && p.drive.until < p.t) p.drive = undefined;
  if (!inside || !h || p.finish || p.meter) return;
  if (p.drive?.from === h.idx) {
    p.drive.until = p.t + 0.78;
    return;
  }
  const spots: (Pt | undefined)[] = [];
  const options = arc.slice();
  const free: Body[] = [];
  for (let i = 0; i < 5; i++) {
    const b = p.bodies[i];
    if (b === h || b.cutUntil > p.t) continue;
    if (call?.kind === 'screen' && call.actor === i) {
      if (call.pop) {
        const index = options.findIndex((o) => distance(o, call.pop!) < 4);
        if (index >= 0) options.splice(index, 1);
      }
      continue;
    }
    free.push(b);
  }
  // Keep one interior finisher available behind the defense. At the
  // baseline he slides away from the drive instead of meeting it.
  const big = free
    .filter((b) => (b.p.pos === 'C' || b.p.pos === 'PF') && b.p.thr < 76 && Math.max(b.p.lay, b.p.sdk) >= b.p.thr)
    .sort((a, b) => distance(a, rim) - distance(b, rim))[0];
  if (big) {
    const side = Math.abs(h.cz) > 2 ? -Math.sign(h.cz) : Math.sign(big.cz) || 1;
    spots[big.idx] = { cx: rim.cx + 0.5, cz: side * 7.8 };
    free.splice(free.indexOf(big), 1);
  }
  // Set shooters keep their spots first. If a guard drives the baseline,
  // the near corner lifts and the opposing side holds for a skip pass.
  const baseline = h.cx > rim.cx - 7 && Math.abs(h.cz) > 6;
  const cost = (b: Body, spot: Pt) => {
    const lift = baseline && spot.cx > rim.cx && spot.cz * h.cz > 0;
    return distance(b, spot) + 2.3 * Math.max(0, 14 - distance(h, spot)) + (lift ? 18 : 0);
  };
  while (free.length && options.length) {
    let best = Infinity;
    let receiver = 0;
    let target = 0;
    for (let i = 0; i < free.length; i++)
      for (let j = 0; j < options.length; j++) {
        const score = cost(free[i], options[j]);
        if (score < best) {
          best = score;
          receiver = i;
          target = j;
        }
      }
    spots[free[receiver].idx] = options[target];
    free.splice(receiver, 1);
    options.splice(target, 1);
  }
  p.drive = { from: h.idx, until: p.t + 0.78, spots };
}

/** Meet a cutter in stride. Run two short time-of-flight estimates so a
 * diagonal pass from the corner leads further than a short handoff. Stop
 * the lead at the rim, and brake for a defender standing in the path. */
export function leadCut(p: Possession, h: Body, to: Body, rim: Pt, velocity: number): { at: Pt; through: Pt } | null {
  const dx = rim.cx - to.cx;
  const dz = rim.cz - to.cz;
  const range = length(dx, dz);
  if (range < 5) return null;
  const speed = (to.vx * dx + to.vz * dz) / range;
  if (speed < 4 || (to.cutUntil <= p.t && (range > 18 || speed < 9))) return null;
  const stride = { cx: dx / range, cz: dz / range };
  let maxLead = range - 2.8;
  for (const b of p.bodies.slice(5)) {
    if (b.stunUntil > p.t) continue;
    const x = b.cx - to.cx,
      z = b.cz - to.cz;
    const run = x * stride.cx + z * stride.cz;
    if (run > 0 && Math.abs(x * stride.cz - z * stride.cx) < 1.7) maxLead = Math.min(maxLead, run - 1.8);
  }
  if (maxLead < 1.1) return null;
  const control = Math.max(0, Math.min(1, (h.p.pas - 38) / 61));
  const runSpeed = speed * (0.82 + 0.15 * control);
  const point = (s: number) => ({ cx: to.cx + stride.cx * s, cz: to.cz + stride.cz * s });
  let lead = 0;
  for (let i = 0; i < 2; i++) {
    const flight = Math.max(0.2, distance(h, point(lead)) / velocity);
    lead = Math.min(maxLead, 12, runSpeed * flight);
  }
  return { at: point(lead), through: point(Math.min(maxLead + 0.5, lead + 3.4)) };
}

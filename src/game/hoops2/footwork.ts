// Codex (OpenAI) · Astra. All directions and distances are in court feet.
// These mechanics work on the fixed possession clock. Camera and input
// device don't affect the outcome of a move.
import type { Body, Pt } from './types';

const clamp = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));
const grade = (v: number) => clamp((v - 52) / 47, 0, 1.08);
const speed = (b: Body) => Math.sqrt(b.vx * b.vx + b.vz * b.vz);

/** A short lateral probe from a standstill loads the outside leg. Turn
 * across the loaded foot within one beat to get a quicker first step.
 * The stick must do both parts, a straight sprint earns nothing. */
export function firstStep(b: Body, rim: Pt, t: number, stick: Pt | null, magnitude: number): boolean {
  const load = b.probe;
  if (load && t - load.at > 0.34) b.probe = undefined;
  if (!stick || magnitude < 0.24 || b.h > 0) {
    if (load && t - load.at < 0.075) b.probe = undefined;
    return false;
  }
  if (!b.probe && speed(b) >= 3.8) return false;
  const dx = rim.cx - b.cx;
  const dz = rim.cz - b.cz;
  const d = Math.sqrt(dx * dx + dz * dz);
  if (d < 6) return false;
  const side = (dx * stick.cz - dz * stick.cx) / (d * magnitude);
  const forward = (dx * stick.cx + dz * stick.cz) / (d * magnitude);
  if (b.probe) {
    const age = t - b.probe.at;
    if (age < 0.075 && side * b.probe.side < 0.35) {
      b.probe = undefined;
      return false;
    }
    if (age >= 0.075 && magnitude > 0.58 && forward > 0.12 && side * b.probe.side < -0.27) {
      b.probe = undefined;
      b.launchAt = t;
      return true;
    }
  } else if (Math.abs(side) > 0.78 && t - (b.launchAt ?? -9) > 1 && t - (b.lastMoveAt ?? -9) > 0.45) {
    b.probe = { at: t, side: Math.sign(side) };
  }
  return false;
}

/** A plant is most useful *braking* across the old path. A good handle
 * takes fewer steps to redirect. The speed cap still comes from SPD. */
export function launchAccel(b: Body, at: number, x: number, z: number): number {
  const age = at - (b.launchAt ?? -9);
  if (age >= 0.23) return 1;
  const plant = b.vx * x + b.vz * z < 0;
  const quick = grade(0.65 * b.p.hnd + 0.35 * b.p.acc) * (0.65 + 0.35 * b.energy);
  return 1 + (plant ? 0.53 + quick * 1.52 : 0.2 + quick * 0.83) * (1 - age / 0.23);
}

/** Two physical strides. Show the ball across the lane, then plant and
 * cross back to the chosen side. Take the second step once, keeping the
 * momentum lost against a set chest on the first step. */
export function plantEuro(b: Body, t: number) {
  const first = b.euroPlant;
  if (!first || t - b.actAt < 0.125) return;
  b.euroPlant = undefined;
  if (b.act !== 'euro' || b.h > 0) return;
  const v = speed(b);
  const step = grade((b.p.hnd + 2 * b.p.lay) / 3);
  const skip = first.side * (0.55 + 0.19 * step);
  const forward = Math.sqrt(1 - skip * skip);
  b.vx = v * (first.cx * forward - first.cz * skip);
  b.vz = v * (first.cz * forward + first.cx * skip);
}

/** A defender with momentum toward the wrong hip needs time to recover.
 * A move back into a moving defender earns no such advantage. */
export function shiftAdvantage(d: Body, exit: Pt): number {
  const momentum = d.vx * exit.cx + d.vz * exit.cz;
  return clamp(-momentum / 15, -0.85, 1) * (1.12 - 0.34 * grade(d.p.prd));
}

/** Contact is strongest when a defender is directly in the dribbler's
 * path. A hip check from the side may take away the inside step, but
 * shouldn't also erase the tangential momentum that got him past. */
export function contactStop(b: Body, toward: number): number {
  const headOn = clamp(toward / Math.max(0.001, speed(b)), 0, 1);
  return 1 - 0.65 * headOn * headOn;
}

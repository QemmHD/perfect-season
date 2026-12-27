// Astra / Codex (OpenAI). The event and the last simulated frame share a
// monotonic time base. Fixed steps are 16.67 ms but touches are continuous.
export interface StepClock {
  p: { t: number };
  at: number;
  remainder: number;
  speed: number;
}

/** Map a hardware timestamp into the latest fixed step. Ignore stale clocks
 * after a pause, and epoch-based or invalid event stamps on older WebKit. */
export function touchTime(p: { t: number }, frame: StepClock | null, stamp: number, now: number, lift = false): number {
  if (!frame || frame.p !== p || Math.abs(now - frame.at) > 220 || frame.speed <= 0) return p.t;
  const event = stamp > 0 && stamp <= now + 2 && now - stamp < 500 ? stamp : now;
  // One short presentation allowance on the lift only. Delivery delay is
  // already included in event, and should never be counted twice.
  const delta = (event - frame.at - (lift ? 12 : 0)) * 0.001 * frame.speed + frame.remainder;
  return p.t + Math.max(-0.16, Math.min(1 / 30, delta));
}

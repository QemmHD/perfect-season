/** The engine stores a release error in quarter seconds, clamped at ±1. */
export function meterPosition(top: number, elapsed: number, off?: number): number {
  const at = off === undefined ? elapsed : top + off * 0.25;
  return Math.max(0, Math.min(1, at / (top * 1.3)));
}

export function timingLabel(off: number): string {
  return Math.round(Math.abs(off) * 250) + (Math.abs(off) >= 1 ? '+' : '') + ' MS ' + (off < 0 ? 'EARLY' : 'LATE');
}

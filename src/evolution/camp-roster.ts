// Codex (OpenAI) · Astra. Choose the practice defense from the sport's
// actual Draft pool. Keep both the athlete and every other year he played
// off the opposing side. Camp is local and has no reward or lineup writes.
import { CELLS } from '../engine/data';
import { SLOTS, type Lineup } from '../engine/types';

export function campSide(percentile: number, skip: string[] = []): Lineup {
  const all = CELLS.flatMap((c) => c.players).sort((a, b) => a.val - b.val);
  const used = new Set(skip);
  return Object.fromEntries(SLOTS.map((slot) => {
    const pool = all.filter((p) => p.pos.includes(slot) && !used.has(p.pid));
    const p = pool[Math.floor((pool.length - 1) * percentile)];
    used.add(p.pid);
    return [slot, p];
  }));
}

export function campRival(pressure: number, skip: string[]): Lineup {
  return campSide(pressure > 0 ? 0.95 : pressure < 0 ? 0.62 : 0.82, skip);
}

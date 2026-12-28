// Codex (OpenAI) · One local defensive turn for each completed solo attack.
// This ledger is short-lived. The original match's settlement is the sole writer.
import type { Progress } from '../progress';

export type HandOff = (played: Progress, resume: () => void) => boolean;
export interface Turn {
  played: Progress;
  resume: () => void;
}
export const emptyStops = (): Progress => ({ score: 0, drive: 0, done: false, ends: [], plays: 0 });

export function canDefend(defended: Progress, played: Progress, total: number): boolean {
  return !defended.done && !played.forfeit && played.drive <= total &&
    played.ends.length === played.drive && played.drive === defended.drive + 1;
}

export function stopPoints(points: Record<string, number>, mark: string): number | null {
  if (mark === 'FF' || !Object.prototype.hasOwnProperty.call(points, mark)) return null;
  return points[mark] ?? null;
}

export function advanceStop(prev: Progress, mark: string, total: number, points: Record<string, number>): Progress {
  const cost = stopPoints(points, mark);
  if (prev.done || prev.drive >= total || cost === null) return prev;
  const drive = prev.drive + 1;
  return { score: prev.score + cost, drive, done: drive === total, ends: [...prev.ends, mark], plays: drive };
}

/** Keep outcomes already earned. A coach taking over never rerolls them. */
export function coachFrom(prev: Progress, sim: Progress, total: number, points: Record<string, number>): Progress {
  return sim.ends.slice(prev.drive, total).reduce((p, mark) => advanceStop(p, mark, total, points), prev);
}

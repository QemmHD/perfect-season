// Codex (OpenAI). Read-only helpers for the final whistle and Last Play.
// Keep them independent of the simulator so the shared readout stays small.
import type { Attack, ShotInfo } from './types';

/** A parry can lead to a second attack, a lost pass or a keeper claim. An
 * earlier strike still belongs in the replay, but cannot explain that result. */
export function finalShot(a: Attack): ShotInfo | null {
  const s = a.lastShot;
  const e = a.end;
  if (!s || !e) return null;
  switch (e.kind) {
    case 'G':
      return s.cross && a.ball.flight?.kind === 'shot' && a.shotBy === s.by ? s : null;
    case 'W':
      return s.cross && a.ball.flight?.kind === 'shot' ? s : null;
    case 'S':
      // A catch and a smother both put the keeper in possession.
      return e.text.startsWith('SAVED') ? s : null;
    case 'B':
      return e.text.startsWith('BLOCKED') ? s : null;
    default:
      return null;
  }
}

/** Compare the chosen target with the keeper's position at release. */
export const aimedNearKeeper = (s: ShotInfo) =>
  !s.assisted && s.kind !== 'pen' && s.gkX !== undefined && Math.abs(s.aim.x - s.gkX) < 1.3;

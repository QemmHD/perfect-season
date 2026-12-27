// Codex (OpenAI). Slot advice is derived from the exact owned card. It never
// goes into squad OVR, the registry, player attributes, or a player's save.
import { faceMean } from './card-face';
import { matchGrade } from './scouting';
import type { RatedCard } from './types';

export function gradeAt(rc: RatedCard, pos: string | null): number {
  if (pos && rc.line.sport === 'nba' && pos !== rc.pos && rc.line.pos.includes(pos)) {
    return matchGrade({ ...rc, pos });
  }
  return matchGrade(rc);
}

/** The match grade usually describes the assignment directly. Two exceptions:
 * secondary positions on the pitch and fullbacks in the single ball-carrier
 * slot. Show a fit estimate separately, never reduce the player's skills. */
export function roleFit(rc: RatedCard, pos: string | null): number {
  const grade = gradeAt(rc, pos);
  if (!pos) return grade;
  if (rc.line.sport === 'soccer' && pos !== rc.line.pos[0] && rc.line.pos.includes(pos)) {
    // Same tolerance as the primary position's face balancing. No automatic
    // penalty for playing another role if the six skills already support it.
    return Math.min(grade, Math.round(faceMean('soccer', pos, rc.attrs) + 2));
  }
  const a = rc.attrs;
  if (rc.line.sport === 'nfl' && pos === 'RB' && a.RBK != null && a.IBL != null) {
    // Keep power, vision and space for a receiving back. Blocking alone
    // cannot make a slow lead blocker the best runner in a one-back offense.
    const carrying = 0.19*a.SPD + 0.13*a.ACC + 0.17*a.BTK + 0.14*a.BCV +
      0.10*a.CAR + 0.10*Math.max(a.TRK, a.JKM) + 0.09*a.CTH + 0.08*a.AGI;
    return Math.min(grade, Math.round(carrying));
  }
  return grade;
}

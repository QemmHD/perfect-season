// Implemented by Codex. One defensive ruleset for played games, simulations and online takeovers.
import type { BotLevel } from '../engine/types';
export const DEFENSE_LEVEL: Record<BotLevel, number> = { rookie: -0.5, pro: 0, legend: 1 };
export const COMPETITIVE_DEFENSE = 1;
export function defenseDifficulty(online: boolean, level: BotLevel, override?: number): number {
  return online ? COMPETITIVE_DEFENSE : Math.max(-0.5, Math.min(1, override ?? DEFENSE_LEVEL[level]));
}

/**
 * When simulating the rival's offense in solo basketball, our own defenders
 * should still contest shots on Rookie. Otherwise both teams benefit from the
 * same larger release window and the easiest setting can score the most.
 * The user still faces the selected difficulty. Online applies it to both sides.
 */
export function rivalHoopsDefense(online: boolean, defense: number): number {
  return online ? COMPETITIVE_DEFENSE : Math.min(0.95, 0.79 - defense * (defense < 0 ? 0.2 : 0.19));
}

/** The two middle solo basketball settings give players a little extra
 * separation time to release after a cut. Keep the curve continuous for
 * seasonal form and custom battles. Never ease an online possession. */
export function hoopsDefense(online: boolean, defense: number): number {
  if (online) return COMPETITIVE_DEFENSE;
  const iq = Math.max(-0.5, Math.min(1, defense));
  return iq - 0.13 * (iq < 0 ? 1 + 2 * iq : 1 - iq);
}

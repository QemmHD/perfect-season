import { NFL_GAMES, TEAM_GAMES } from './nfl-participation-evidence';
import type { CardLine } from './types';

export interface NflParticipation {
  games: number | null;
  starts: number | null;
  estimatedGames: number | null;
  kind: 'league' | 'roster' | 'archive' | 'estimate' | 'unknown';
  /** For auditing only. Card details work entirely offline. */
  source?: string;
}

const SKILL = new Set(['QB', 'RB', 'WR', 'TE']);

/**
 * The compact archive drops g_src and gs_src. A first-string depth-chart
 * listing counts towards the legacy rating inputs even on an inactive week.
 * Keep those fields intact and resolve appearances only for the season strip.
 */
export function nflParticipation(l: CardLine): NflParticipation {
  const { games, starts, season } = l;
  if (games === null) return { games, starts: null, estimatedGames: null, kind: 'unknown' };

  const skill = SKILL.has(l.pos[0]);
  if (!skill && season >= 2001 && starts !== null && starts > games) {
    // Reuse across editions, never across a trade or a different season.
    const key = `${l.pid}:${season}:${l.fr}`;
    const league = NFL_GAMES[key];
    const row = league ?? TEAM_GAMES[key];
    if (row && (league ? row[0] <= games : row[0] === games)) {
      return {
        games: row[0],
        starts: row[1],
        estimatedGames: null,
        kind: league ? 'league' : 'roster',
        source: league ? `https://www.nfl.com/players/${row[2]}/` : `https://www.profootballarchives.com/${row[2]}.html`,
      };
    }
  }

  // nfl_more_sources.py uses active or stat weeks beginning in 1999.
  // nfl_sources.py runs out of PFR season rows after 2021 for skill players.
  if (season >= (skill ? 2022 : 1999)) {
    return { games: null, starts: null, estimatedGames: games, kind: 'estimate' };
  }
  // Retain the archive's season games. Starts aren't consistently sourced
  // even on skill lines (e.g. weeks with at least ten pass attempts).
  return { games, starts: null, estimatedGames: null, kind: 'archive' };
}

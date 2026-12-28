// Codex (OpenAI): additive, sport-specific season saves. No owned-card data is replaced.
import type { Level } from './battles';
import type { Formation } from './squad';
import type { UtSport } from './types';
export interface LeagueStats {
  games: number;
  /** Soccer regular season. Penalty shootouts never inflate the score. */
  goals?: number;
  cleanSheets?: number;
  points: number;
  rebounds: number;
  assists: number;
  yards: number;
  touchdowns: number;
  tackles: number;
  sacks: number;
}
export interface LeaguePlayer {
  cardId: string;
  slot: string;
  name: string;
  base: number;
  form: number;
  /** Level-one attributes used for simulated scoring and creation. */
  shooting?: number;
  passing?: number;
  stats: LeagueStats;
}
export interface LeagueTeam {
  id: number;
  abbr: string;
  name: string;
  base: number;
  form: number;
  /** The opposition keeps its own shape, even if the user refits their XI. */
  formation?: Formation;
  /** A soccer club's starting difficulty adjustment, independent of recent results. */
  levelOffset?: number;
  players: LeaguePlayer[];
  w: number;
  l: number;
  pf: number;
  pa: number;
  last: boolean[];
}
export interface LeagueGame {
  key: string;
  phase: 'regular' | 'playoffs';
  round: number;
  h: number;
  a: number;
  hs: number;
  as: number;
  winner: number;
  /** Actual kicks on a played draw, kept separately from goals. */
  shootout?: { home: number; away: number };
  forfeit?: true;
  /** Club-only counts from regulation play. No estimated user events. */
  clubStats?: [number, number, number];
}

/** An old result, incomplete progress or invalid stats are still perfectly
 * good scores. Count only the complete games backed by real play endings. */
const plays = { nba: 16, nfl: 4, soccer: 7 };
// A team can reach 110 skill + 3 chemistry. Individual cards still
// stop at 110. Keep this save reader independent of the full squad code.
export const LEAGUE_TEAM_LIMIT = 113;
export function clubNumbers(sport: UtSport, ends: string[], score: number): LeagueGame['clubStats'] {
  if (!Array.isArray(ends) || ends.length !== plays[sport]) return;
  const count = (...keys: string[]) => ends.filter(e => keys.includes(e)).length;
  if (sport === 'nba') {
    const twos = count('2', 'A'),
      threes = count('3'),
      turnovers = count('TO');
    if (
      twos + threes + turnovers + count('X') === ends.length &&
      twos * 2 + count('A') + threes * 3 === score
    )
      return [twos, threes, turnovers];
  } else if (sport === 'nfl') {
    const td = count('TD'),
      fg = count('FG'),
      lost = count('INT', 'FUM');
    if (
      td + fg + lost + count('MISS', 'DOWNS', 'PUNT', 'SAF', 'TIME') === ends.length &&
      td * 7 + fg * 3 === score
    )
      return [td, fg, lost];
  } else if (count('G', 'S', 'B', 'W', 'L', 'O', 'T') === ends.length && count('G') === score) {
    // S includes claims of crosses, W includes ordinary goal kicks.
    // Record unambiguous events instead of inferring shooting accuracy.
    return [score, count('L'), count('O')];
  }
}

function readClubStats(sport: UtSport, g: LeagueGame): LeagueGame['clubStats'] {
  const row = g.clubStats;
  if (
    g.forfeit ||
    (g.h && g.a) ||
    !Array.isArray(row) ||
    row.length !== 3 ||
    row.some(x => !Number.isInteger(x) || x < 0) ||
    row[0] + row[1] + row[2] > plays[sport]
  )
    return;
  const score = g.h === 0 ? g.hs : g.as;
  const [a, b, c] = row;
  if (sport === 'soccer' && a !== score) return;
  if (sport === 'nfl' && a * 7 + b * 3 !== score) return;
  if (sport === 'nba' && (score < a * 2 + b * 3 || score > (a + b) * 3)) return;
  return [a, b, c];
}
// Same 20-round limit as soccer2/shootout. A level shootout at the
// limit goes to squad strength. Missing details on older saves are OK.
export function shootoutOf(g: LeagueGame): LeagueGame['shootout'] {
  const pair = g.shootout;
  if (
    !pair ||
    (g.h && g.a) ||
    g.hs !== g.as ||
    g.forfeit ||
    ![pair.home, pair.away].every(v => Number.isInteger(v) && v >= 0 && v <= 20) ||
    (pair.home !== pair.away && (g.winner === g.h) !== pair.home > pair.away)
  )
    return;
  return { home: pair.home, away: pair.away };
}
export interface LeagueSeries {
  h: number;
  a: number;
  hw: number;
  aw: number;
}
export interface LeagueSeason {
  v: 1;
  id: string;
  sport: UtSport;
  number: number;
  level: Level;
  at: number;
  anchor: number;
  clubOvr: number;
  adaptive: number;
  round: number;
  phase: 'regular' | 'playoffs' | 'complete';
  teams: LeagueTeam[];
  results: LeagueGame[];
  seeds: number[];
  bracket: LeagueSeries[];
  playoffRound: number;
  champion?: number;
}
export interface LeagueArchive {
  id: string;
  number: number;
  w: number;
  l: number;
  rank: number;
  champion: string;
  title: boolean;
}
export interface LeagueState {
  active: LeagueSeason;
  history: LeagueArchive[];
}
/** Six chances plus stoppage time. Keep the match chunk lazy. */
export const SOCCER_GOAL_LIMIT = 7;
export const leagueSize = (sport: UtSport) => ({ nba: 30, nfl: 32, soccer: 20 })[sport];
export const seasonGames = (sport: UtSport) => ({ nba: 82, nfl: 17, soccer: 38 })[sport];
export const emptyLeagueStats = (sport?: UtSport): LeagueStats => ({
  ...(sport === 'soccer' ? { goals: 0, cleanSheets: 0 } : {}),
  games: 0,
  points: 0,
  rebounds: 0,
  assists: 0,
  yards: 0,
  touchdowns: 0,
  tackles: 0,
  sacks: 0
});
const object = (v: unknown): Record<string, any> =>
  v && typeof v === 'object' && !Array.isArray(v)
    ? (v as Record<string, any>)
    : {};
const n = (v: unknown, lo = 0, hi = 1e7) =>
  typeof v === 'number' && Number.isFinite(v)
    ? Math.max(lo, Math.min(hi, v))
    : Math.max(0, lo);
const str = (v: unknown, max = 100) =>
  typeof v === 'string' ? v.slice(0, max) : '';
/** Invalid optional season data is isolated from every existing inventory/progress field. */
export function normalizeLeague(raw: unknown): LeagueState | undefined {
  const r = object(raw),
    s = object(r.active),
    sport = s.sport;
  if (
    s.v !== 1 ||
    !['nba', 'nfl', 'soccer'].includes(sport) ||
    typeof s.id !== 'string' ||
    !s.id.length ||
    !['regular', 'playoffs', 'complete'].includes(s.phase) ||
    !['rookie', 'pro', 'allstar', 'legend'].includes(s.level) ||
    !Array.isArray(s.teams) ||
    s.teams.length !== leagueSize(sport)
  )
    return;
  const soccer = sport === 'soccer';
  const games = soccer ? seasonGames('soccer') : 82;
  const scoreLimit = soccer ? SOCCER_GOAL_LIMIT : 1000;
  const teams: LeagueTeam[] = s.teams.map((value: any, i: number) => {
    const t = object(value);
    // The CAM slot distinguishes the two saved AI shapes. Recover it
    // from the roster even if an optional formation tag goes missing.
    const playmaker = soccer && Array.isArray(t.players) &&
      t.players.some((p: unknown) => object(p).slot === 'CAM');
    return {
      id: i,
      abbr: str(t.abbr, 5),
      ...(soccer && i > 0 ? {
        formation: playmaker ? '4-2-3-1' as const : '4-3-3' as const,
        levelOffset: n(t.levelOffset, -7, 7)
      } : {}),
      name: str(t.name, 60),
      base: n(t.base, 1, LEAGUE_TEAM_LIMIT),
      form: n(t.form, -6, 6),
      w: Math.floor(n(t.w, 0, games)),
      l: Math.floor(n(t.l, 0, games)),
      pf: Math.floor(n(t.pf)),
      pa: Math.floor(n(t.pa)),
      last: Array.isArray(t.last)
        ? t.last.filter((x: unknown) => typeof x === 'boolean').slice(-10)
        : [],
      players: (Array.isArray(t.players) ? t.players : [])
        .slice(0, soccer ? 11 : 23)
        .flatMap((v: any) => {
          const p = object(v);
          if (typeof p.cardId !== 'string' || typeof p.slot !== 'string')
            return [];
          const stats = Object.fromEntries(
            Object.keys(emptyLeagueStats(sport)).map((k) => [
              k,
              Math.floor(n(object(p.stats)[k]))
            ])
          ) as unknown as LeagueStats;
          return [
            {
              cardId: str(p.cardId, 180),
              slot: str(p.slot, soccer ? 16 : 4),
              name: str(p.name, 60),
              ...(soccer ? {
                shooting: n(p.shooting ?? p.base, 1, 110),
                passing: n(p.passing ?? p.base, 1, 110)
              } : {}),
              base: n(p.base, 1, 110),
              form: n(p.form, -6, 6),
              stats
            }
          ];
        })
    };
  });
  if (teams.some((t) => !t.abbr || !t.name)) return;
  if (soccer && teams.slice(1).some(({ players }) =>
    players.length !== 11 ||
    players.some((p) => !p.cardId || !p.slot) ||
    new Set(players.map((p) => p.cardId)).size !== 11 ||
    new Set(players.map((p) => p.slot)).size !== 11
  )) return;
  const validId = (x: unknown): x is number =>
    Number.isInteger(x) && Number(x) >= 0 && Number(x) < teams.length;
  const keys = new Set<string>();
  const results: LeagueGame[] = (Array.isArray(s.results) ? s.results : [])
    .slice(0, 1500)
    .flatMap((value: any) => {
      const g = object(value);
      if (
        typeof g.key !== 'string' ||
        keys.has(g.key) ||
        !validId(g.h) ||
        !validId(g.a) ||
        g.h === g.a ||
        ![g.h, g.a].includes(g.winner) ||
        !['regular', 'playoffs'].includes(g.phase)
      )
        return [];
      keys.add(g.key);
      const shootout = soccer ? shootoutOf(g as LeagueGame) : undefined;
      const clubStats = readClubStats(sport,g as LeagueGame);
      return [
        {
          key: str(g.key, 180),
          phase: g.phase,
          round: Math.floor(n(g.round, 0, 82)),
          h: g.h,
          a: g.a,
          hs: Math.floor(n(g.hs, 0, scoreLimit)),
          as: Math.floor(n(g.as, 0, scoreLimit)),
          winner: g.winner,
          ...(shootout && { shootout }),
          ...(clubStats && { clubStats }),
          ...(g.forfeit === true && { forfeit: true as const })
        }
      ];
    });
  const bracket: LeagueSeries[] = (Array.isArray(s.bracket) ? s.bracket : [])
    .slice(0, 4)
    .flatMap((v: any) =>
      validId(v?.h) && validId(v?.a) && v.h !== v.a
        ? [
            {
              h: v.h,
              a: v.a,
              hw: Math.floor(n(v.hw, 0, 4)),
              aw: Math.floor(n(v.aw, 0, 4))
            }
          ]
        : []
    );
  if (s.phase === 'playoffs' && !bracket.length) return;
  return {
    active: {
      v: 1,
      id: str(s.id, 80),
      sport,
      number: Math.floor(n(s.number, 1, 1e6)),
      level: s.level,
      at: n(s.at, 0, Number.MAX_SAFE_INTEGER),
      anchor: n(s.anchor, 1, LEAGUE_TEAM_LIMIT),
      clubOvr: n(s.clubOvr, 1, LEAGUE_TEAM_LIMIT),
      adaptive: n(s.adaptive, -5, 5),
      round: Math.floor(n(s.round, 0, seasonGames(sport))),
      phase: s.phase,
      teams,
      results,
      seeds: Array.isArray(s.seeds) ? s.seeds.filter(validId).slice(0, 8) : [],
      bracket,
      playoffRound: Math.floor(n(s.playoffRound, 0, 3)),
      ...(validId(s.champion) ? { champion: s.champion } : {})
    },
    history: (Array.isArray(r.history) ? r.history : [])
      .slice(-10)
      .flatMap((v: any) =>
        typeof v?.id === 'string'
          ? [
              {
                id: str(v.id, 80),
                number: Math.floor(n(v.number, 1)),
                w: Math.floor(n(v.w, 0, 82)),
                l: Math.floor(n(v.l, 0, 82)),
                rank: Math.floor(n(v.rank, 1, 32)),
                champion: str(v.champion, 60),
                title: v.title === true
              }
            ]
          : []
      )
  };
}

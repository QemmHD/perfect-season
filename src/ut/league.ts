// Codex (OpenAI): deterministic season simulation, stable AI rosters and bounded between-game adaptation.
import { DRIVES } from '../game/football2/drive';
import { NBA_TEAMS, NFL_TEAMS } from '../data/teams';
import { hashString, rng } from '../engine/rng';
import { pickFor } from '../engine/sport';
import type { RatedCard, UtSport } from './types';
import { LEVEL, type Level } from './battles';
import type { Pool } from './pool';
import type { UtState } from './state';
import { canPlay, CHEM_BONUS, rateSquad, slotsFor } from './squad';
import { rateCard } from './rate';
import { withLeagueForm } from './league-form';
import { soccerClubs, soccerScore } from './league-soccer';
import { leagueBox } from './league-box';
import {
  emptyLeagueStats,
  LEAGUE_TEAM_LIMIT,
  clubNumbers,
  shootoutOf,
  leagueSize,
  seasonGames,
  SOCCER_GOAL_LIMIT,
  type LeagueSeason,
  type LeagueTeam,
  type LeaguePlayer,
  type LeagueGame,
  type LeagueArchive,
  type LeagueSeries
} from './league-state';
export { seasonGames } from './league-state';
export interface LeagueRequest {
  id: string;
  round: number;
  game: string;
}
export interface LeagueFixture {
  key: string;
  h: number;
  a: number;
}
const bound = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
/** 82 NBA, 17 NFL and 38 home-and-away soccer rounds. */
export function leagueSchedule(sport: UtSport): [number, number][][] {
  const count = leagueSize(sport),
    wheel = Array.from({ length: count }, (_, i) => i),
    rounds: [number, number][][] = [];
  for (let r = 0; r < count - 1; r++) {
    rounds.push(
      Array.from({ length: count / 2 }, (_, i) => {
        const a = wheel[i],
          b = wheel[count - 1 - i];
        // Codex (OpenAI): keep every user fixture, including its venue and
        // key. The other clubs already rotate one place each week. Flipping
        // by week as well as place left some clubs away for 17 straight.
        // This parity gives 41/41 over 82, 8/9 over 17, and keeps soccer's
        // existing 19/19 schedule. Saved results are never regenerated.
        const away = i === 0 ? r % 2 : (i + (sport === 'soccer' ? 0 : 1)) % 2;
        return away ? [b, a] : [a, b];
      })
    );
    wheel.splice(1, 0, wheel.pop()!);
  }
  return Array.from({ length: seasonGames(sport) }, (_, i) =>
    rounds[i % (count - 1)].map(([h, a]) =>
      Math.floor(i / (count - 1)) % 2 ? [a, h] : [h, a]
    )
  );
}
export function leagueStandings(s: LeagueSeason): LeagueTeam[] {
  return s.teams
    .slice()
    .sort(
      (a, b) =>
        b.w - a.w || b.pf - b.pa - (a.pf - a.pa) || b.pf - a.pf || a.id - b.id
    );
}
export function leagueBoost(
  s: LeagueSeason,
  t: LeagueTeam,
  p?: LeaguePlayer
): number {
  return bound(
    t.form +
      (t.levelOffset ?? 0) +
      (p?.form ?? 0) +
      s.adaptive +
      bound((s.clubOvr - s.anchor) * 0.35, -4, 4),
    -10,
    10
  );
}

// Read the lineup entering this fixture, even if the user swapped cards
// since last week's result. Never rebase the season or edit a saved lineup.
export function fixtureSeason(s: LeagueSeason, clubOvr = s.clubOvr): LeagueSeason {
  if (!Number.isFinite(clubOvr) || clubOvr < 1 || clubOvr === s.clubOvr) return s;
  return { ...s, clubOvr: bound(clubOvr, 1, LEAGUE_TEAM_LIMIT) };
}

/** One source for standings, scouting, strength in the sim and the VS
 * screen. Reuse the rated pool. Rebuilding hundreds of cards per round
 * stalls small phones. Only a secondary role needs a different copy. */
export function leagueLineup(s: LeagueSeason, t: LeagueTeam, pool: Pool) {
  const slots = slotsFor(s.sport, t.formation);
  const lineup: Record<string, RatedCard> = {};
  for (const p of t.players) {
    const slot = slots.find(sl => sl.id === p.slot);
    const card = pool.base.get(p.cardId);
    if (!slot || !card) continue;
    let rc = card;
    if (slot.pos && slot.pos !== card.pos && s.sport !== 'soccer') {
      if (s.sport === 'nfl') rc = rateCard(card.line, 1, slot.pos);
      else rc = { ...card, pos: slot.pos };
    }
    lineup[p.slot] = withLeagueForm(rc, leagueBoost(s, t, p));
  }
  return lineup;
}
// Pass the same temporary cards to both the matchup and the stat model.
function teamSnapshot(s: LeagueSeason, t: LeagueTeam, pool?: Pool) {
  const lineup = pool && t.id && s.sport !== 'soccer' ? leagueLineup(s, t, pool) : undefined;
  if (lineup) {
    const rating = rateSquad(s.sport, lineup, t.formation);
    if (rating.complete) return { lineup, ovr: rating.ovr };
  }
  return { lineup, ovr: savedOverall(s, t, pool) };
}
export function leagueOverall(s: LeagueSeason, t: LeagueTeam, pool?: Pool) {
  return teamSnapshot(s, t, pool).ovr;
}
function savedOverall(
  s: LeagueSeason,
  t: LeagueTeam,
  pool?: Pool
): number {
  if (t.id === 0) return Math.round(s.clubOvr);
  if (s.sport === 'soccer') {
    // All eleven share a club, so every link is full. Use the same
    // bounded per-card rounding as the actual XI, even without a pool.
    const sum = t.players.reduce((n, p) => {
      const base = pool?.base.get(p.cardId)?.ovr ?? p.base;
      return n + bound(Math.round(base + leagueBoost(s, t, p)), 1, 110);
    }, 0);
    return Math.round(sum / Math.max(t.players.length, 1) + CHEM_BONUS);
  }
  // Older pool-free offline fixtures only know saved base ratings.
  const slots = slotsFor(s.sport),
    weight = slots.reduce((sum, slot) => sum + slot.weight, 0);
  const form =
    t.players.reduce(
      (sum, p) =>
        sum + (slots.find((slot) => slot.id === p.slot)?.weight ?? 0) * p.form,
      0
    ) / weight;
  return Math.round(bound(t.base + leagueBoost(s, t) + form, 1, LEAGUE_TEAM_LIMIT));
}
function courtOrGridironTeams(
  pool: Pool,
  id: string,
  ovr: number,
  level: Level,
  favorite?: string | null
): LeagueTeam[] {
  const info = pickFor(pool.sport, { nba: NBA_TEAMS, nfl: NFL_TEAMS, soccer: [] }).slice(),
    fav = info.findIndex((t) => t.abbr === favorite);
  if (fav > 0) [info[0], info[fav]] = [info[fav], info[0]];
  const rand = rng(hashString(id)),
    all = [...pool.base.values()],
    slots = slotsFor(pool.sport);
  const candidates = Object.fromEntries(
    slots.map((slot) => [slot.id, all.filter((rc) => canPlay(slot, rc))])
  );
  const teams: LeagueTeam[] = info.map((team, i) => {
    const target = bound(
        ovr + LEVEL[level].ovr[pool.sport] + (rand() - 0.5) * 12,
        55,
        105
      ),
      used = new Set<string>();
    const players: LeaguePlayer[] =
      i === 0
        ? []
        : slots.map((slot) => {
            let best: (typeof all)[number] | undefined,
              cost = Infinity;
            for (const rc of candidates[slot.id]) {
              if (used.has(rc.line.pid)) continue;
              const distance =
                Math.abs(rc.ovr - target) + (rc.line.fr === team.abbr ? 0 : 5);
              // Same selection, but avoid hashing candidates that cannot beat the current roster choice.
              if (distance > cost) continue;
              const c =
                distance +
                (hashString(id + ':' + i + ':' + slot.id + ':' + rc.line.id) %
                  100) /
                  100;
              if (c < cost) {
                cost = c;
                best = rc;
              }
            }
            if (!best)
              throw Error('This card pool cannot fill a season roster.');
            used.add(best.line.pid);
            return {
              cardId: best.line.id,
              slot: slot.id,
              name: best.line.name,
              base: rateCard(best.line, 1, slot.pos ?? undefined).ovr,
              form: 0,
              stats: emptyLeagueStats()
            };
          });
    const base =
      i === 0
        ? ovr
        : rateSquad(
            pool.sport,
            Object.fromEntries(
              players.map((p) => [
                p.slot,
                rateCard(
                  pool.byId.get(p.cardId)!,
                  1,
                  slots.find((s) => s.id === p.slot)?.pos ?? undefined
                )
              ])
            )
          ).ovr;
    return {
      id: i,
      abbr: team.abbr,
      name: i === 0 ? 'Your Club' : team.name,
      base,
      form: 0,
      players,
      w: 0,
      l: 0,
      pf: 0,
      pa: 0,
      last: []
    };
  });
  return teams;
}

export function startLeague(
  ut: UtState,
  pool: Pool,
  id: string,
  at: number,
  ovr: number,
  level: Level,
  favorite?: string | null,
  clubName?: string | null
): UtState {
  if (ut.league && ut.league.active.phase !== 'complete') return ut;
  if (!id || id.length > 80 || !Number.isFinite(ovr) || ovr < 1 || ovr > LEAGUE_TEAM_LIMIT) return ut;
  const teams = pool.sport === 'soccer'
    ? soccerClubs(pool, id, ovr, LEVEL[level].ovr.soccer, favorite, clubName)
    : courtOrGridironTeams(pool, id, ovr, level, favorite);
  if (!teams) return ut;
  const old = ut.league,
    history = old ? [...old.history, leagueSummary(old.active)].slice(-10) : [];
  return {
    ...ut,
    league: {
      history,
      active: {
        v: 1,
        id,
        sport: pool.sport,
        number: old ? old.active.number + 1 : 1,
        level,
        at,
        anchor: ovr,
        clubOvr: ovr,
        adaptive: 0,
        round: 0,
        phase: 'regular',
        teams,
        results: [],
        seeds: [],
        bracket: [],
        playoffRound: 0
      }
    }
  };
}
const needed = (s: LeagueSeason) => pickFor(s.sport, { nba: 4, nfl: 1, soccer: 1 });
const seriesWon = (s: LeagueSeason, b: LeagueSeries) =>
  Math.max(b.hw, b.aw) >= needed(s);
function fixtures(s: LeagueSeason): LeagueFixture[] {
  if (s.phase === 'complete') return [];
  if (s.phase === 'regular')
    return (leagueSchedule(s.sport)[s.round] ?? []).map(([h, a]) => ({
      h,
      a,
      key: s.id + ':r:' + s.round + ':' + h + ':' + a
    }));
  return s.bracket.flatMap((b, i) => {
    if (seriesWon(s, b)) return [];
    const game = b.hw + b.aw,
      flip = s.sport === 'nba' && [2, 3, 5].includes(game);
    return [
      {
        h: flip ? b.a : b.h,
        a: flip ? b.h : b.a,
        key: s.id + ':p:' + s.playoffRound + ':' + i + ':' + game
      }
    ];
  });
}
export function nextLeagueGame(s: LeagueSeason): LeagueFixture | null {
  return fixtures(s).find((g) => g.h === 0 || g.a === 0) ?? null;
}
export function leagueRequest(s: LeagueSeason): LeagueRequest | null {
  const game = nextLeagueGame(s);
  return game ? { id: s.id, round: s.round, game: game.key } : null;
}
export function validLeagueRequest(ut: UtState, req: LeagueRequest): boolean {
  const s = ut.league?.active,
    g = s && nextLeagueGame(s);
  return !!s && s.id === req.id && s.round === req.round && g?.key === req.game;
}
export function leagueOpponent(pool: Pool, ut: UtState, req: LeagueRequest, clubOvr?: number) {
  if (!validLeagueRequest(ut, req) || ut.league?.active.sport !== pool.sport)
    return null;
  const s = fixtureSeason(ut.league!.active, clubOvr),
    g = nextLeagueGame(s)!,
    t = s.teams[g.h === 0 ? g.a : g.h];
  if (!t || t.players.some((p) => !pool.byId.has(p.cardId))) return null;
  const form = Object.fromEntries(
    t.players.map((p) => [p.cardId, leagueBoost(s, t, p)])
  );
  const lineup = leagueLineup(s,t,pool);
  const rating = rateSquad(s.sport, lineup, t.formation);
  if (!rating.complete || t.players.length !== rating.size) return null;
  return {
    team: t,
    form,
    rating,
    squad: t.players.map(
      (p) => [p.slot, p.cardId, 1] as [string, string, number]
    ),
    skill: bound(
      0.66 + LEVEL[s.level].skill + s.adaptive * 0.012 + t.form * 0.008,
      0.42,
      0.94
    ),
    def: bound(LEVEL[s.level].def + s.adaptive * 0.045, -0.6, 1)
  };
}
interface PlayedResult {
  us: number;
  them: number;
  won: boolean;
  clubOvr?: number;
  pens?: { us: number; them: number };
  clubEnds?: string[];
  quit?: boolean;
  forfeit?: boolean;
}
function playRound(
  s: LeagueSeason,
  human?: PlayedResult,
  pool?: Pool
): LeagueSeason {
  const next: LeagueSeason = JSON.parse(JSON.stringify(s)),
    games = fixtures(s);
  for (const f of games) {
    const h = next.teams[f.h],
      a = next.teams[f.a],
      random = rng(hashString(f.key)),
      { ovr: hr, lineup: home } = teamSnapshot(s,h,pool),
      { ovr: ar, lineup: away } = teamSnapshot(s,a,pool),
      expect = 1 / (1 + Math.exp(-(hr - ar + 1.4) / 10));
    let hs: number, as: number, winner: number;
    if (human && (f.h === 0 || f.a === 0)) {
      hs = f.h === 0 ? human.us : human.them;
      as = f.a === 0 ? human.us : human.them;
      winner = human.won ? 0 : f.h === 0 ? f.a : f.h;
    } else if (s.sport === 'soccer') {
      const edge = hr - ar + 1.4;
      hs = soccerScore(edge, random);
      as = soccerScore(-edge, random);
      // Penalties decide the winner without changing goals or clean sheets.
      const homeWin = hs === as ? random() < 0.5 + (expect - 0.5) * 0.4 : hs > as;
      winner = homeWin ? f.h : f.a;
    } else {
      const homeWin = random() < expect,
        pace = pickFor(s.sport, { nba: 14, nfl: 17, soccer: 0 });
      const low = Math.max(
          0,
          Math.round(pace + (random() - 0.5) * pickFor(s.sport, { nba: 16, nfl: 24, soccer: 0 }))
        ),
        margin = 1 + Math.floor(random() * pickFor(s.sport, { nba: 9, nfl: 14, soccer: 0 }));
      hs = homeWin ? low + margin : low;
      as = homeWin ? low : low + margin;
      if (s.sport === 'nfl') {
        const score = () =>
          Array.from({ length: DRIVES }, () => {
            const roll = random();
            return roll < 0.43 ? 7 : roll < 0.64 ? 3 : 0;
          }).reduce((sum: number, p) => sum + p, 0);
        const scores = [score(), score()].sort((a, b) => a - b);
        hs = homeWin ? scores[1] : scores[0];
        as = homeWin ? scores[0] : scores[1];
        // Claude: equal drive totals used to record a tied score with a winner. The
        // winner takes it with an overtime field goal, so the box score agrees with W/L.
        if (hs === as) {
          if (homeWin) hs += 3;
          else as += 3;
        }
      }
      winner = homeWin ? f.h : f.a;
    }
    const result: LeagueGame = {
      ...f,
      phase: s.phase === 'regular' ? 'regular' : 'playoffs',
      round: s.phase === 'regular' ? s.round : s.playoffRound,
      hs,
      as,
      winner
    };
    if (human && (!f.h || !f.a)) {
      if (s.phase === 'regular' && human.clubEnds && !human.quit && !human.forfeit) {
        const stats = clubNumbers(s.sport,human.clubEnds,human.us);
        if (stats) result.clubStats = stats;
      }
      if (human.quit || human.forfeit) result.forfeit = true;
      else if (s.sport === 'soccer' && human.pens) {
        const { us, them } = human.pens;
        const shootout = f.h === 0 ? { home: us, away: them } : { home: them, away: us };
        if (shootoutOf({ ...result, shootout })) result.shootout = shootout;
      }
    }
    next.results.push(result);
    if (s.phase === 'regular') {
      for (const [t, score, against] of [
        [h, hs, as],
        [a, as, hs]
      ] as const) {
        const won = t.id === winner;
        t.w += won ? 1 : 0;
        t.l += won ? 0 : 1;
        t.pf += score;
        t.pa += against;
        t.last = [...t.last, won].slice(-10);
      }
      // A forfeit carries the official awarded score for standings only.
      // It does not prove that anyone played a full game or scored a goal.
      if (!result.forfeit) {
        if (h.id) leagueBox(s.sport, h, hs, as, winner === h.id, random, home);
        if (a.id) leagueBox(s.sport, a, as, hs, winner === a.id, random, away);
      }
    }
    for (const [t, expected] of [
      [h, expect],
      [a, 1 - expect]
    ] as const)
      if (t.id) {
        const won = t.id === winner;
        t.form = bound(
          t.form * 0.92 + ((won ? 1 : 0) - expected) * 0.75,
          -6,
          6
        );
      }
    if (s.phase === 'playoffs') {
      const b = next.bracket.find(
        (b) => (b.h === h.id && b.a === a.id) || (b.h === a.id && b.a === h.id)
      )!;
      if (winner === b.h) b.hw++;
      else b.aw++;
    }
  }
  if (human) {
    const margin =
      (human.us - human.them) /
      Math.max(pickFor(s.sport, { nba: 12, nfl: 17, soccer: 3 }), human.us + human.them);
    const signal = (human.won ? 1 : -1) * 0.38 + bound(margin, -1, 1) * 0.4;
    next.adaptive = bound(next.adaptive * 0.96 + signal, -5, 5);
  }
  if (s.phase === 'regular') {
    next.round++;
    if (next.round === seasonGames(s.sport)) {
      next.phase = 'playoffs';
      next.seeds = leagueStandings(next)
        .slice(0, 8)
        .map((t) => t.id);
      next.bracket = [
        [0, 7],
        [3, 4],
        [1, 6],
        [2, 5]
      ].map(([h, a]) => ({ h: next.seeds[h], a: next.seeds[a], hw: 0, aw: 0 }));
    }
  } else if (next.bracket.every((b) => seriesWon(next, b))) {
    const winners = next.bracket.map((b) => (b.hw > b.aw ? b.h : b.a));
    next.playoffRound++;
    if (winners.length === 1) {
      next.phase = 'complete';
      next.champion = winners[0];
    } else
      next.bracket = Array.from({ length: winners.length / 2 }, (_, i) => ({
        h: winners[i * 2],
        a: winners[i * 2 + 1],
        hw: 0,
        aw: 0
      }));
  }
  return next;
}
export function settleLeague(
  ut: UtState,
  req: LeagueRequest,
  r: PlayedResult,
  pool?: Pool
): UtState {
  if (
    !validLeagueRequest(ut, req) ||
    typeof r.won !== 'boolean' ||
    (r.clubOvr !== undefined && !Number.isFinite(r.clubOvr)) ||
    (r.us !== r.them && r.won !== (r.us > r.them)) ||
    ![r.us, r.them].every((x) =>
      Number.isInteger(x) && x >= 0 && x <= (ut.league?.active.sport === 'soccer' ? SOCCER_GOAL_LIMIT : 1000)
    )
  )
    return ut;
  const state = ut.league!;
  let active = playRound(fixtureSeason(state.active, r.clubOvr), r, pool);
  // Finish AI-only playoff matchdays until the club has an opponent or a champion is crowned.
  for (
    let i = 0;
    i < 30 && active.phase === 'playoffs' && !nextLeagueGame(active);
    i++
  )
    active = playRound(active, undefined, pool);
  return { ...ut, league: { ...state, active } };
}
export function leagueSummary(s: LeagueSeason): LeagueArchive {
  const t = s.teams[0];
  return {
    id: s.id,
    number: s.number,
    w: t.w,
    l: t.l,
    rank: leagueStandings(s).findIndex((t) => t.id === 0) + 1,
    champion:
      s.champion !== undefined ? s.teams[s.champion].name : 'Unfinished',
    title: s.champion === 0
  };
}

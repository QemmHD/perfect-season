// Codex (OpenAI) · game planning from the actual opposition, including the
// same bounded boosts that go into the match. Pure and safe to open repeatedly.
import { pickFor } from '../engine/sport';
import { seasonGames, type LeagueGame, type LeaguePlayer, type LeagueSeason, type LeagueTeam } from './league-state';
import { leagueLineup } from './league';
import { matchGrade } from './scouting';
import { slotsFor } from './squad';
import type { Pool } from './pool';
import type { UtSport } from './types';

export function squadReport(pool: Pool, s: LeagueSeason, t: LeagueTeam) {
  const slots = slotsFor(s.sport, t.formation);
  const lineup = leagueLineup(s, t, pool);
  const opening = leagueLineup(
    { ...s, clubOvr: s.anchor, adaptive: 0 },
    { ...t, form: 0, players: t.players.map(p => ({ ...p, form: 0 })) },
    pool
  );
  return t.players.flatMap(player => {
    const rc = lineup[player.slot];
    const spot = slots.find(sl => sl.id === player.slot);
    if (!rc || !spot) return [];
    const match = matchGrade(rc);
    return [{ player, rc, bench: !spot.weight, match, change: match - matchGrade(opening[player.slot]) }];
  });
}

type Read = { slots: RegExp; keys: string[]; label: string; tip: string };
const plans: Record<UtSport, Read[]> = {
  nba: [
    { slots: /^(C|PF)$/, keys: ['BLK', 'IND'], label: 'Rim protection', tip: 'Bring the big out with a screen. If help closes the lane, slide Shoot to Pass for the kick-out.' },
    { slots: /^(PG|SG|SF)$/, keys: ['PRD'], label: 'On-ball defense', tip: 'Call a screen. Turn the corner if the defender trails, or stop behind the screen if they go under.' },
    { slots: /^(PG|SG|SF)$/, keys: ['STL'], label: 'Steals', tip: 'Keep passes short. Send a cutter behind the defender before throwing across the key.' }
  ],
  nfl: [
    { slots: /^(DT|DE)/, keys: ['PMV','FMV'], label: 'Pass rush', tip: 'Try a quick slant or take the flat before the rush closes the pocket.' },
    { slots: /^(LB|DE|DT)/, keys: ['BSH','TAK'], label: 'Run defense', tip: 'Stay behind your lead block, then turn upfield through the first open gap.' },
    { slots: /^(CB|FS|SS)/, keys: ['ZCV','MCV'], label: 'Coverage', tip: 'Watch the safety. Take the underneath route if the deep ball draws a second defender.' }
  ],
  soccer: [
    { slots: /^GK$/, keys: ['REF','DIV'], label: 'Shot stopping', tip: 'Move the keeper with a square pass, then aim across goal as you release.' },
    { slots: /^(LCB|CB|RCB|CDM|LDM|RDM)$/, keys: ['DEF'], label: 'Central defense', tip: 'Switch to a winger and play a low pass back inside before the defense resets.' },
    { slots: /^(LB|RB|LWB|RWB)$/, keys: ['PAC'], label: 'Recovery pace', tip: 'Use a give-and-go on the wing. Turn inside before the fullback can recover.' }
  ],
};
export function gamePlan(pool: Pool, s: LeagueSeason, t: LeagueTeam) {
  const reads = plans[s.sport];
  const picks = squadReport(pool,s,t).flatMap(({player,rc,bench,match}) => bench ? [] :
    reads.filter(r => r.slots.test(player.slot)).flatMap(r =>
      r.keys.map(k => ({ player, rc, match, label:r.label, tip:r.tip, skill:k, value:rc.attrs[k] }))
    ));
  return picks.filter(c => Number.isFinite(c.value) && c.value>0)
    .sort((a,b) => b.value-a.value || b.rc.ovr-a.rc.ovr)[0] ?? null;
}

type Category = {
  label: string;
  unit: string;
  positions: RegExp;
  key: keyof LeaguePlayer['stats'];
  average?: boolean;
};
const all = /./;
const starters = /^(?!B\d)/;
const backs = /^(CB|FS|SS|LB|DE|DT)/;
const scorer = /^(QB|RB|WR|TE)/;
export const leaderStats: Record<UtSport, Category[]> = {
  nba: [
    { label:'Scoring', unit:'PTS', positions:starters, key:'points', average:true },
    { label:'Rebounds', unit:'REB', positions:starters, key:'rebounds', average:true },
    { label:'Assists', unit:'AST', positions:starters, key:'assists', average:true },
  ],
  nfl: [
    { label:'Passing', unit:'YDS', positions:/^QB$/, key:'yards' },
    { label:'Rushing', unit:'YDS', positions:/^RB$/, key:'yards' },
    { label:'Receiving', unit:'YDS', positions:/^(WR|TE)/, key:'yards' },
    { label:'Touchdowns', unit:'TD', positions:scorer, key:'touchdowns' },
    { label:'Sacks', unit:'SACK', positions:backs, key:'sacks' },
    { label:'Tackles', unit:'TKL', positions:backs, key:'tackles' },
    { label:'Kicking', unit:'PTS', positions:/^K$/, key:'points' },
  ],
  soccer: [
    { label:'Goals', unit:'G', positions:all, key:'goals' },
    { label:'Assists', unit:'AST', positions:all, key:'assists' },
    { label:'Clean sheets', unit:'CS', positions:/^GK$/, key:'cleanSheets' },
  ],
};

export function leadersFor(s: LeagueSeason, stat: Category) {
  return s.teams.slice(1).flatMap(t => t.players
    .filter(p => p.stats.games > 0 && stat.positions.test(p.slot))
    .map(p => ({ p,t,value:(p.stats[stat.key] ?? 0)/(stat.average ? p.stats.games : 1) }))
  ).filter(x => x.value > 0)
    .sort((a,b) => b.value-a.value || b.p.stats.games-a.p.stats.games || a.t.id-b.t.id)
    .slice(0,8);
}

export function lineStats(sport: UtSport, p: LeaguePlayer): string {
  const n = p.stats;
  return pickFor(sport,{
    nba: `${n.points} PTS · ${n.rebounds} REB · ${n.assists} AST`,
    nfl: scorer.test(p.slot) ? `${n.yards} ${p.slot === 'QB' ? 'PASS' : p.slot === 'RB' ? 'RUSH' : 'REC'} YDS · ${n.touchdowns} TD`
      : p.slot === 'K' ? `${n.points} KICKING PTS`
        : backs.test(p.slot) ? `${n.tackles} TKL · ${n.sacks} SACKS` : 'OFFENSIVE LINE',
    soccer: p.slot === 'GK' ? `${n.cleanSheets ?? 0} CS` : `${n.goals ?? 0} G · ${n.assists} AST`
  });
}

export const wonOnPens = (sport: UtSport, g: LeagueGame) =>
  sport === 'soccer' && g.hs === g.as && !g.forfeit &&
  (!g.shootout || g.shootout.home !== g.shootout.away);

/** All clubs play once per round. Compare to the other side of the cut.
 * A tied record can move either way, even on the last matchday. */
export function playoffRace(s: LeagueSeason, table: LeagueTeam[]) {
  if (!s.round) return 'Top eight qualify';
  const inEight = table.findIndex(t => t.id === 0) < 8;
  const wins = Math.abs(s.teams[0].w - table[inEight ? 8 : 7].w);
  if (wins > seasonGames(s.sport) - s.round)
    return inEight ? 'Playoff spot clinched' : 'Out of playoff race';
  if (wins === 0) return inEight ? 'In on tiebreak' : 'Outside on tiebreak';
  return wins + (wins === 1 ? ' win ' : ' wins ') + (inEight ? 'above 9th' : 'behind 8th');
}

/** A club recap always reads our score first, even on the road. */
export function clubScore(sport: UtSport, g: LeagueGame) {
  const home = g.h === 0;
  const score = (g.winner === 0 ? 'W ' : 'L ') + (home ? g.hs : g.as) + '–' + (home ? g.as : g.hs);
  if (g.forfeit) return score + ' · Forfeit';
  if (g.hs !== g.as) return score;
  if (sport !== 'soccer') return score + ' · Tiebreak';
  const p = g.shootout;
  if (!p) return score + ' · Pens';
  const kicks = home ? p.home + '–' + p.away : p.away + '–' + p.home;
  return score + ' · ' + kicks + (p.home === p.away ? ' pens, tiebreak' : ' pens');
}

export function clubTotals(s: LeagueSeason) {
  const totals = [0, 0, 0];
  let games = 0;
  for (const g of s.results) {
    if (g.phase !== 'regular' || (g.h && g.a) || !g.clubStats || g.forfeit) continue;
    games++;
    g.clubStats.forEach((value, i) => {
      totals[i] += value;
    });
  }
  const labels = pickFor(s.sport, {
    nba: ['2PT made', '3PT made', 'Turnovers'],
    nfl: ['Touchdowns', 'Field goals', 'Giveaways'],
    soccer: ['Goals', 'Ball lost', 'Offside']
  });
  return { games, entries: labels.map((label, i) => ({ label, value: totals[i] })) };
}

/** A playoff round can last seven games. Show the most recent score
 * from each series without dropping the full history from the schedule. */
export function latestResults(s: LeagueSeason) {
  const last = s.results[s.results.length - 1];
  const results = new Map<number, LeagueGame>();
  if (last) {
    for (const g of s.results) {
      if (g.phase === last.phase && g.round === last.round) results.set(Math.min(g.h, g.a), g);
    }
  }
  return [...results.values()];
}

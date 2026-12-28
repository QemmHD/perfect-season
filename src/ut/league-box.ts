// Codex (OpenAI) · Arcade-length individual estimates for the AI only.
// Scores and winners are fixed before these draws. Never invent user stats.
import { DRIVES } from '../game/football2/drive';
import type { LeaguePlayer, LeagueTeam } from './league-state';
import { soccerBox } from './league-soccer';
import type { RatedCard, UtSport } from './types';

type Lineup = Record<string, RatedCard>;
type Random = () => number;
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(n, hi));

function change(p: LeaguePlayer, contribution: number) {
  p.form = clamp(p.form + clamp(contribution, -0.25, 0.25), -6, 6);
}

/** The live attributes already include form. Old pool-free simulations
 * use the saved player as a fallback, without reaching into owned cards. */
function skill(p: LeaguePlayer, lineup: Lineup, ...keys: string[]) {
  const a = lineup[p.slot]?.attrs;
  return keys.reduce((sum, k) => sum + (a?.[k] ?? p.base + p.form), 0) / keys.length;
}
const weight = (value: number) => clamp(1 + (value - 78) / 35, 0.3, 1.9);

function pick<T>(items: T[], chance: (v: T) => number, rand: Random) {
  const weights = items.map(chance);
  let draw = rand() * weights.reduce((sum, v) => sum + v, 0);
  return items.find((_, i) => (draw -= weights[i]) < 0);
}

const frontcourt = /^(C|PF)$/;
const guard = /^(PG|SG)$/;

function basketball(team: LeagueTeam, score: number, against: number, rand: Random, lineup: Lineup) {
  const entries = team.players.map(p => {
    const bench = p.slot.startsWith('B');
    const role = lineup[p.slot]?.pos ?? p.slot;
    const big = frontcourt.test(role);
    const back = guard.test(role);
    const mins = bench ? 0.08 : 1;
    const history = lineup[p.slot]?.line.stats;
    // A pass-first center or scoring forward should keep that identity.
    // Limit the influence of real per-game volume in a 16-possession game.
    const volume = clamp(1 + ((history?.pts ?? 15) - 15) / 36, 0.7, 1.4);
    const creator = clamp(1 + ((history?.ast ?? 4) - 4) / 11, 0.75, 1.5);
    return {
      p,
      pts: 0,
      ast: 0,
      reb: 0,
      inside:
        mins *
        volume *
        (big ? 1.4 : 1) *
        weight(skill(p, lineup, big ? 'CLS' : 'MID', 'LAY', big ? 'SDK' : 'HND')),
      outside: mins * volume * (big ? 0.55 : 1.15) * weight(skill(p, lineup, '3PT')),
      pass:
        mins *
        creator *
        (role === 'PG' ? 1.6 : back ? 1.15 : big ? 0.85 : 1) *
        weight(skill(p, lineup, 'PAS', 'HND')),
      board: mins * (big ? 1.45 : back ? 0.8 : 1) * weight(skill(p, lineup, 'REB'))
    };
  });
  // Allocate whole makes without leaving one point for the last man or
  // crediting the shooter with assisting himself.
  let left = score;
  while (left > 0) {
    const pts = left <= 3 ? left : left !== 4 && (left === 5 || rand() < 0.32) ? 3 : 2;
    const scorer = pick(entries, e => (pts === 3 ? e.outside : e.inside), rand);
    if (!scorer) break;
    scorer.pts += pts;
    left -= pts;
    if (pts > 1 && rand() < 0.6) {
      const passer = pick(entries, e => (e === scorer ? 0 : e.pass), rand);
      if (passer) passer.ast++;
    }
  }
  // More defensive rebounds are available against a cold opponent.
  const boards = Math.round(clamp(10 - against / 5 + (rand() - 0.5) * 4, 2, 13));
  for (let i = 0; i < boards; i++) {
    const rebounder = pick(entries, e => e.board, rand);
    if (rebounder) rebounder.reb++;
  }
  // Evaluate a player's production against their share of opportunities.
  // Otherwise running the offense improves every guard just for being a PG.
  const usage = entries.map(e => e.inside + e.outside * 0.7 + e.pass * 0.75 + e.board * 0.8);
  const opportunity = usage.reduce((sum, v) => sum + v, 0);
  const total = entries.reduce((sum, e) => sum + e.pts + e.ast * 1.5 + e.reb, 0);
  entries.forEach(({ p, pts, ast, reb }, i) => {
    p.stats.points += pts;
    p.stats.assists += ast;
    p.stats.rebounds += reb;
    change(p, (pts + ast * 1.5 + reb - (total * usage[i]) / opportunity) * 0.032);
  });
}

/** One optional field goal beyond regulation resolves an AI tie. Five
 * field goals, for example, are 15 points without a touchdown. */
function touchdowns(points: number) {
  for (let td = 0; td <= DRIVES; td++) {
    const fg = (points - td * 7) / 3;
    if (Number.isInteger(fg) && fg >= 0 && td + fg <= DRIVES + (fg > 0 ? 1 : 0)) return td;
  }
  return Math.floor(points / 7); // administrative awards or old scores
}

function football(team: LeagueTeam, points: number, against: number, rand: Random, lineup: Lineup) {
  const ps = team.players;
  const qb = ps.find(p => p.slot === 'QB');
  const rb = ps.find(p => p.slot === 'RB');
  const kicker = ps.find(p => p.slot === 'K');
  const td = touchdowns(points);
  const passing = qb ? skill(qb, lineup, 'SAC', 'MAC', 'DAC') : 78;
  const rushing = rb ? skill(rb, lineup, 'BCV', 'BTK', 'SPD') : 78;
  const share = clamp(0.6 + (passing - rushing) * 0.003 + (rand() - 0.5) * 0.3, 0.36, 0.84);
  const yards = Math.round(60 + points * 8 + rand() * 65);
  const pass = Math.round(yards * share);
  let passTd = 0;
  for (let i = 0; i < td; i++) if (rand() < share + 0.05) passTd++;
  if (qb) {
    qb.stats.yards += pass;
    qb.stats.touchdowns += passTd;
    change(qb, (pass - 125) / 570 + (passTd - 1.1) * 0.08);
  }
  if (rb) {
    rb.stats.yards += yards - pass;
    rb.stats.touchdowns += td - passTd;
    change(rb, (yards - pass - 85) / 400 + (td - passTd - 0.6) * 0.1);
  }
  if (kicker) {
    const kick = Math.max(0, points - td * 6);
    kicker.stats.points += kick;
    change(kicker, (kick - 4) * 0.025);
  }
  const targets = ps
    .filter(p => /^(WR|TE)/.test(p.slot))
    .map(p => ({
      p,
      yards: 0,
      td: 0,
      share: weight(skill(p, lineup, 'CTH', 'RTE', 'CIT')) * (0.25 + rand() * 1.5)
    }));
  let weightLeft = targets.reduce((sum, r) => sum + r.share, 0),
    left = pass;
  for (const r of targets) {
    r.yards = Math.round((left * r.share) / weightLeft);
    left -= r.yards;
    weightLeft -= r.share;
  }
  for (let i = 0; i < passTd; i++) {
    const rec = pick(targets, r => Math.max(0, r.yards - r.td), rand);
    if (rec) rec.td++;
  }
  for (const r of targets) {
    r.p.stats.yards += r.yards;
    r.p.stats.touchdowns += r.td;
    // A four-drive game calls for a share of this QB's output. A fixed
    // 45-yard target systematically cooled every receiving position.
    change(r.p, (r.yards - pass / targets.length) / 180 + (r.td - passTd / targets.length) * 0.12);
  }
  for (const p of ps) {
    if (/^(LT|RT|LG|RG|C)$/.test(p.slot)) change(p, (yards - 210) / 750);
    if (!/^(CB|FS|SS|LB|DE|DT)/.test(p.slot)) continue;
    const line = /^(DE|DT)/.test(p.slot),
      lb = p.slot.startsWith('LB');
    const tackle = weight(skill(p, lineup, 'TAK'));
    const rush = weight(line ? skill(p, lineup, 'PMV', 'FMV') : skill(p, lineup, 'TAK'));
    const activity = (lb ? 2.9 : 1.9) * (0.65 + 0.35 * tackle);
    const pressure = (line ? 0.22 : lb ? 0.105 : 0.015) * rush;
    const sacks = Number(rand() < pressure);
    const tackles = Math.max(sacks, Math.round(activity * (0.35 + 1.3 * rand())));
    p.stats.tackles += tackles;
    p.stats.sacks += sacks;
    change(p, (14 - against) * 0.007 + (tackles - activity) * 0.04 + (sacks - pressure) * 0.14);
  }
}

export function leagueBox(
  sport: UtSport,
  team: LeagueTeam,
  score: number,
  against: number,
  win: boolean,
  rand: Random,
  lineup: Lineup = {}
) {
  if (sport === 'soccer') return soccerBox(team, score, against, win, rand);
  for (const p of team.players) {
    p.stats.games++;
    p.form = clamp(p.form * 0.92 + (win ? 0.17 : -0.17) + (rand() - 0.5) * 0.7, -6, 6);
  }
  if (sport === 'nba') basketball(team, score, against, rand, lineup);
  else football(team, score, against, rand, lineup);
}

// Soccer Club Season. Codex (OpenAI). All player data comes from the loaded
// soccer pool. No engine, campaign, trophy or catalog load at profile startup.
import { SOCCER_TEAMS } from '../data/teams';
import { hashString, rng, shuffle } from '../engine/rng';
import {
  emptyLeagueStats,
  leagueSize,
  type LeaguePlayer,
  type LeagueTeam
} from './league-state';
import type { Pool } from './pool';
import { CHEM_BONUS, SOCCER_FORMATIONS, type Formation } from './squad';
import type { RatedCard } from './types';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Build a historical club XI from the same franchise. Use specialist
 * positions first so that a versatile player cannot block the only keeper.
 * If the requested shape cannot field eleven, try the other shape. */
function eleven(
  cards: RatedCard[],
  formation: Formation,
  target: number,
  seed: string,
  taken: Set<string>
): LeaguePlayer[] | null {
  const slots = SOCCER_FORMATIONS[formation];
  const chosen = new Map<string, RatedCard>();
  const used = new Set<string>();
  const options = slots.map((slot) => ({
    slot,
    choices: cards.filter((c) => c.line.pos.includes(slot.pos!))
  }));
  options.sort((a, b) => a.choices.length - b.choices.length);
  for (const { slot, choices } of options) {
    let pick: RatedCard | undefined;
    let cost = Infinity;
    // A featured striker or creator can sit above the team's average.
    const salt = seed + ':' + slot.id + ':';
    const aim = target - CHEM_BONUS + (slot.pos === 'ST' || slot.pos === 'AM' ? 2.5 : -0.4)
      + (hashString(salt) % 7) - 3;
    for (const rc of choices) {
      if (used.has(rc.line.pid)) continue;
      // Prefer faces the user has not met on any other rival team.
      const gap = Math.abs(rc.ovr - aim) + (rc.line.pos[0] === slot.pos ? 0 : 1.5)
        + (taken.has(rc.line.pid) ? 120 : 0);
      if (gap >= cost) continue;
      const next = gap + (hashString(salt + rc.line.id) % 1000) / 500;
      if (next < cost) {
        pick = rc;
        cost = next;
      }
    }
    if (!pick) return null;
    used.add(pick.line.pid);
    chosen.set(slot.id, pick);
  }
  return slots.map(({ id }) => {
    const rc = chosen.get(id)!;
    taken.add(rc.line.pid);
    return {
      cardId: rc.line.id,
      slot: id,
      name: rc.line.name.slice(0, 60),
      base: rc.ovr,
      form: 0,
      shooting: rc.attrs.SHO ?? rc.ovr,
      passing: rc.attrs.PAS ?? rc.attrs.KIC ?? rc.ovr,
      stats: emptyLeagueStats('soccer')
    };
  });
}

/** One catalog scan, then a seeded draw. Never substitute a different
 * club's players or change the user's global formation for an AI match. */
export function soccerClubs(
  pool: Pool,
  id: string,
  ovr: number,
  difficulty: number,
  favorite?: string | null,
  clubName?: string | null
): LeagueTeam[] | null {
  const rand = rng(hashString('soccer-clubs:' + id));
  const code = SOCCER_TEAMS.find((t) => t.abbr === favorite)?.abbr ?? 'YOU';
  const name = clubName?.trim().slice(0, 60) || 'Your Club';
  const clubs = shuffle(SOCCER_TEAMS.filter((t) =>
    t.abbr !== code && t.name.toLowerCase() !== name.toLowerCase()
  ), rand);
  const byClub = new Map(clubs.map((t) => [t.abbr, [] as RatedCard[]]));
  for (const rc of pool.base.values()) byClub.get(rc.line.fr)?.push(rc);

  const empty = { form: 0, w: 0, l: 0, pf: 0, pa: 0 };
  const teams: LeagueTeam[] = [
    { ...empty, id: 0, abbr: code, name, base: ovr, players: [], last: [] }
  ];
  const taken = new Set<string>();
  for (const team of clubs) {
    const cards = byClub.get(team.abbr)!;
    const target = clamp(ovr + difficulty + (rand() - 0.5) * 10, 55, 104);
    const shapes: Formation[] = rand() < 0.5 ? ['4-3-3', '4-2-3-1'] : ['4-2-3-1', '4-3-3'];
    for (const formation of shapes) {
      const players = eleven(cards, formation, target, id + ':' + team.abbr, taken);
      if (!players) continue;
      // A single-club XI has full chemistry. An offset covers part of the
      // gap at either end of this club's historical range. Keep its limits
      // at the extremes so opponents still have distinct strengths.
      const base = Math.round(players.reduce((n, p) => n + p.base, 0) / players.length + CHEM_BONUS);
      teams.push({
        ...empty, id: teams.length, abbr: team.abbr, name: team.name,
        formation, base, levelOffset: clamp(Math.round(target - base), -7, 7),
        players, last: []
      });
      break;
    }
    if (teams.length === leagueSize('soccer')) return teams;
  }
  return null;
}

/** Seven chances at arcade length, with different conversion rates for
 * build-up, counter, wing, corner, free kick, build-up and added time. */
const chances = [0.28, 0.27, 0.18, 0.075, 0.085, 0.28, 0.23];
const levelGoals = chances.reduce((sum, chance) => sum + chance, 0);
export function soccerScore(edge: number, rand: () => number): number {
  const shift = clamp(edge * 0.006, -0.115, 0.17);
  let goals = 0;
  // Rough Pro calibration from seeded Arcade attacks. Set pieces convert
  // less often than open play. Equal teams average 1.4 goals apiece.
  for (const chance of chances) {
    if (rand() < clamp(chance + shift, 0.03, 0.6)) goals++;
  }
  return goals;
}

// Relative opportunities at each position. Within a role, the card's
// actual finishing or passing and current form influence who contributes.
const roles: Record<string, [number, number]> = {
  ST: [4.6, 1.2], W: [2.1, 2.6], AM: [1.6, 2.9], CM: [0.88, 1.8],
  DM: [0.4, 0.95], FB: [0.26, 1.05], CB: [0.32, 0.24], GK: [0, 0.05]
};

function contributor(team: LeagueTeam, rand: () => number, credit: number[], scorer?: LeaguePlayer) {
  const slots = SOCCER_FORMATIONS[team.formation ?? '4-3-3'];
  const weights = team.players.map((p) => {
    if (p === scorer) return 0;
    const pos = slots.find((slot) => slot.id === p.slot)?.pos ?? 'CM';
    const skill = (scorer ? p.passing : p.shooting) ?? p.base;
    const volume = roles[pos][scorer ? 1 : 0];
    return volume * clamp(1 + (skill + p.form - 70) * 0.025, 0.28, 2);
  });
  const total = weights.reduce((sum, v) => sum + v, 0);
  let draw = rand() * total;
  const chosen = weights.findIndex(w => (draw -= w) < 0);
  if (chosen < 0) return;
  // Codex (OpenAI). A striker is expected to finish more of the team's
  // chances than a centre-back. Reward the share above expectation. Each
  // goal and assist uses its own odds, including the no-self-assist rule.
  const value = scorer ? 0.33 : 0.52;
  for (let i = 0; i < weights.length; i++)
    credit[i] += value * (Number(chosen === i) - weights[i] / total);
  return team.players[chosen];
}

/** Regular-season AI credits. Actual played scores and the shootout
 * winner are authoritative. AI individual credits are estimates. */
export function soccerBox(
  t: LeagueTeam,
  goals: number,
  against: number,
  won: boolean,
  random: () => number
) {
  const credit = t.players.map(() => 0);
  for (const p of t.players) {
    p.stats.games++;
    const keeper = p.slot === 'GK';
    if (keeper && !against) p.stats.cleanSheets = (p.stats.cleanSheets ?? 0) + 1;
    const defend = keeper || /^(LB|RB|LCB|RCB|[CLR]DM)$/.test(p.slot);
    const back = defend ? clamp((levelGoals - against) * 0.17, -0.38, 0.22) : 0;
    const decision = (won ? 1 : -1) * (goals === against ? 0.08 : 0.17);
    p.form = clamp(p.form * 0.9 + decision + back + (random() - 0.5) * 0.38, -6, 6);
  }
  for (let i = 0; i < goals; i++) {
    const scorer = contributor(t, random, credit);
    if (!scorer) continue;
    scorer.stats.goals = (scorer.stats.goals ?? 0) + 1;
    if (random() > 0.72) continue;
    const passer = contributor(t, random, credit, scorer);
    if (passer) passer.stats.assists++;
  }
  // Evaluate the whole match at the same strength, then carry performance
  // into the next fixture. No rerolling of the completed score or winner.
  t.players.forEach((p, i) => { p.form = clamp(p.form + credit[i], -6, 6); });
}

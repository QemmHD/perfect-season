// Squads: the slots each sport fills, where they sit on the court or field, the links between
// neighbours that make chemistry, the team overall, and auto-build. See docs/ULTIMATE-TEAM.md.
import { pickFor } from '../engine/sport';
import { assign } from './assignment';
import type { RatedCard, UtSport } from './types';

export interface SlotDef {
  id: string;
  /** the position it takes; null is any (a basketball bench spot) */
  pos: string | null;
  /** where it sits, in % of the court or that unit's half of the field */
  x: number;
  y: number;
  /** basketball: start / bench; football: off / def (the kicker is with the offense) */
  unit: 'start' | 'bench' | 'off' | 'def';
  /** its share of the team overall */
  weight: number;
}

const s = (id: string, pos: string | null, x: number, y: number, unit: SlotDef['unit'], weight: number): SlotDef => ({ id, pos, x, y, unit, weight });

/** Basketball: five starters on the half court (basket at the top), five on the bench. */
export const NBA_SLOTS: SlotDef[] = [
  s('C', 'C', 50, 13, 'start', 1),
  s('PF', 'PF', 16, 40, 'start', 1),
  s('SF', 'SF', 84, 40, 'start', 1),
  s('SG', 'SG', 24, 82, 'start', 1),
  s('PG', 'PG', 76, 82, 'start', 1),
  s('B1', null, 10, 50, 'bench', 0),
  s('B2', null, 30, 50, 'bench', 0),
  s('B3', null, 50, 50, 'bench', 0),
  s('B4', null, 70, 50, 'bench', 0),
  s('B5', null, 90, 50, 'bench', 0),
];

/**
 * Football: the full 22 and a kicker. Offense attacks up the screen (receivers on the top row, the
 * line, the quarterback, the back); defense faces it (the secondary on top, the line at the bottom).
 */
export const NFL_SLOTS: SlotDef[] = [
  s('WR1', 'WR', 9, 13, 'off', 1),
  s('WR3', 'WR', 30, 17, 'off', 0.9),
  s('TE', 'TE', 70, 17, 'off', 0.8),
  s('WR2', 'WR', 91, 13, 'off', 1),
  s('LT', 'OT', 14, 42, 'off', 0.9),
  s('LG', 'OG', 32, 42, 'off', 0.7),
  s('C', 'C', 50, 42, 'off', 0.7),
  s('RG', 'OG', 68, 42, 'off', 0.7),
  s('RT', 'OT', 86, 42, 'off', 0.9),
  s('QB', 'QB', 50, 67, 'off', 2.2),
  // offset back (Claude, final QA 2026-11-01): straight under the QB, his card covered the QB's tag on
  // short phones (iPhone SE: the pitch is too short for four stacked rows); display only
  s('RB', 'RB', 30, 90, 'off', 1),
  s('K', 'K', 87, 88, 'off', 0.4),
  s('CB1', 'CB', 9, 14, 'def', 1),
  s('FS', 'S', 34, 14, 'def', 0.8),
  s('SS', 'S', 66, 14, 'def', 0.8),
  s('CB2', 'CB', 91, 14, 'def', 1),
  s('LB1', 'LB', 22, 45, 'def', 0.8),
  s('LB2', 'LB', 50, 45, 'def', 0.8),
  s('LB3', 'LB', 78, 45, 'def', 0.8),
  s('DE1', 'DE', 11, 77, 'def', 1),
  s('DT1', 'DT', 37, 77, 'def', 0.8),
  s('DT2', 'DT', 63, 77, 'def', 0.8),
  s('DE2', 'DE', 89, 77, 'def', 1),
];

/** Neighbours: each pair is a chemistry link (and a line on the court or field). */
export const NBA_LINKS: [string, string][] = [
  ['PG', 'SG'],
  ['SG', 'PF'],
  ['PF', 'C'],
  ['C', 'SF'],
  ['SF', 'PG'],
];

export const NFL_LINKS: [string, string][] = [
  // offense: the line, the tight end and receivers beside it, the quarterback and the back
  ['LT', 'LG'],
  ['LG', 'C'],
  ['C', 'RG'],
  ['RG', 'RT'],
  ['RT', 'TE'],
  ['TE', 'WR2'],
  ['WR1', 'WR3'],
  ['WR3', 'LT'],
  ['QB', 'C'],
  ['QB', 'RB'],
  // defense: the front four, the backers behind them, the secondary behind those
  ['DE1', 'DT1'],
  ['DT1', 'DT2'],
  ['DT2', 'DE2'],
  ['DE1', 'LB1'],
  ['DT1', 'LB2'],
  ['DT2', 'LB2'],
  ['DE2', 'LB3'],
  ['LB1', 'LB2'],
  ['LB2', 'LB3'],
  ['LB1', 'FS'],
  ['LB3', 'SS'],
  ['FS', 'SS'],
  ['CB1', 'FS'],
  ['CB2', 'SS'],
];

// ---------- soccer (Claude 2026-11-01) ----------

/**
 * Soccer's formations: eleven on one pitch, attacking up the screen. Slot ids are the same in every
 * formation where the role is (GK, LB, LCB, RCB, RB, ST...), so changing formation keeps most of the
 * squad where it was (`refitSquad`). A slot takes a card that lists that position (W covers both wings,
 * FB both full-backs; a wing-back is a full-back).
 */
export const FORMATIONS = ['4-3-3', '4-4-2', '4-2-3-1', '3-5-2'] as const;
export type Formation = (typeof FORMATIONS)[number];
const back4 = [s('LB', 'FB', 12, 70, 'start', 1), s('LCB', 'CB', 33, 76, 'start', 1), s('RCB', 'CB', 67, 76, 'start', 1), s('RB', 'FB', 88, 70, 'start', 1)];
const gk = s('GK', 'GK', 50, 93, 'start', 1);
// Claude, final QA 2026-11-01 (display only): the centre backs stand a little wider and 3-5-2's middle
// CB/CDM a little higher. Straight above the keeper at 78%, 3-5-2's CB hid the GK's rating on every
// phone; on a 320px phone the back four's cards and tags covered the keeper's top too.
export const SOCCER_FORMATIONS: Record<Formation, SlotDef[]> = {
  '4-3-3': [gk, ...back4, s('LCM', 'CM', 26, 47, 'start', 1), s('CDM', 'DM', 50, 55, 'start', 1), s('RCM', 'CM', 74, 47, 'start', 1), s('LW', 'W', 14, 21, 'start', 1), s('ST', 'ST', 50, 13, 'start', 1), s('RW', 'W', 86, 21, 'start', 1)],
  '4-4-2': [gk, ...back4, s('LM', 'W', 11, 43, 'start', 1), s('LCM', 'CM', 37, 49, 'start', 1), s('RCM', 'CM', 63, 49, 'start', 1), s('RM', 'W', 89, 43, 'start', 1), s('LST', 'ST', 36, 15, 'start', 1), s('RST', 'ST', 64, 15, 'start', 1)],
  '4-2-3-1': [gk, ...back4, s('LDM', 'DM', 34, 54, 'start', 1), s('RDM', 'DM', 66, 54, 'start', 1), s('LW', 'W', 13, 31, 'start', 1), s('CAM', 'AM', 50, 34, 'start', 1), s('RW', 'W', 87, 31, 'start', 1), s('ST', 'ST', 50, 11, 'start', 1)],
  '3-5-2': [gk, s('LCB', 'CB', 24, 75, 'start', 1), s('CB', 'CB', 50, 72, 'start', 1), s('RCB', 'CB', 76, 75, 'start', 1), s('LWB', 'FB', 10, 46, 'start', 1), s('LCM', 'CM', 31, 47, 'start', 1), s('CDM', 'DM', 50, 50, 'start', 1), s('RCM', 'CM', 69, 47, 'start', 1), s('RWB', 'FB', 90, 46, 'start', 1), s('LST', 'ST', 36, 15, 'start', 1), s('RST', 'ST', 64, 15, 'start', 1)],
};
/** Neighbours in each formation: the keeper and his back line, the lines up the pitch and across. */
export const SOCCER_LINKS: Record<Formation, [string, string][]> = {
  '4-3-3': [['GK', 'LCB'], ['GK', 'RCB'], ['LB', 'LCB'], ['LCB', 'RCB'], ['RCB', 'RB'], ['LB', 'LCM'], ['LCB', 'CDM'], ['RCB', 'CDM'], ['RB', 'RCM'], ['LCM', 'CDM'], ['CDM', 'RCM'], ['LCM', 'LW'], ['RCM', 'RW'], ['LCM', 'ST'], ['RCM', 'ST'], ['LW', 'ST'], ['ST', 'RW']],
  '4-4-2': [['GK', 'LCB'], ['GK', 'RCB'], ['LB', 'LCB'], ['LCB', 'RCB'], ['RCB', 'RB'], ['LB', 'LM'], ['LCB', 'LCM'], ['RCB', 'RCM'], ['RB', 'RM'], ['LM', 'LCM'], ['LCM', 'RCM'], ['RCM', 'RM'], ['LM', 'LST'], ['LCM', 'LST'], ['RCM', 'RST'], ['RM', 'RST'], ['LST', 'RST']],
  '4-2-3-1': [['GK', 'LCB'], ['GK', 'RCB'], ['LB', 'LCB'], ['LCB', 'RCB'], ['RCB', 'RB'], ['LB', 'LW'], ['LCB', 'LDM'], ['RCB', 'RDM'], ['RB', 'RW'], ['LDM', 'RDM'], ['LDM', 'CAM'], ['RDM', 'CAM'], ['LW', 'CAM'], ['CAM', 'RW'], ['CAM', 'ST'], ['LW', 'ST'], ['RW', 'ST']],
  '3-5-2': [['GK', 'CB'], ['GK', 'LCB'], ['GK', 'RCB'], ['LCB', 'CB'], ['CB', 'RCB'], ['LCB', 'LWB'], ['RCB', 'RWB'], ['CB', 'CDM'], ['LWB', 'LCM'], ['LCM', 'CDM'], ['CDM', 'RCM'], ['RCM', 'RWB'], ['LCM', 'LST'], ['RCM', 'RST'], ['LWB', 'LST'], ['RWB', 'RST'], ['LST', 'RST']],
};
let soccerFormation: Formation = '4-3-3';
/** The formation soccer squads use on this page (UltimateTeam.tsx sets it from `ut.formation`). */
export function setSoccerFormation(f: string | undefined): void {
  soccerFormation = (FORMATIONS as readonly string[]).includes(f ?? '') ? (f as Formation) : '4-3-3';
}
export function soccerFormationNow(): Formation {
  return soccerFormation;
}

/**
 * Keep as much of the selected XI as possible on a formation change. First
 * fill legal roles, then prefer existing starters, then their previous slots.
 * A flexible starter can move when that is the only way to field eleven.
 */
export function refitSquad(squad: Record<string, string>, to: Formation, posOf: (uid: string) => string[] | undefined, club: Candidate[] = []): Record<string, string> {
  const old = new Set(Object.values(squad));
  const slots = SOCCER_FORMATIONS[to];
  const byUid = new Map(club.map(c => [c.uid, c.rc]));
  const cards = Array.from(new Set([...old, ...byUid.keys()]), uid => {
    const rc = byUid.get(uid);
    return { uid, pid: rc?.line.pid ?? uid, roles: posOf(uid) ?? rc?.line.pos ?? [], ovr: rc?.ovr ?? 0 };
  });
  // One retained starter outweighs 11 exact locations, and one retained
  // location outweighs the entire team's collectible ratings.
  const picks = assign(slots.map(sl => cards
    .filter(c => c.roles.includes(sl.pos!))
    .map(c => ({
      value: c.uid, pid: c.pid,
      score: (old.has(c.uid) ? 24000 : 0) + (squad[sl.id] === c.uid ? 2000 : 0) + c.ovr,
    }))
    .sort((a, b) => b.score - a.score)));
  const out: Record<string, string> = {};
  picks.forEach((uid, i) => { if (uid) out[slots[i].id] = uid; });
  return out;
}

/** A saved opponent's shape is local to its rating. It never changes your editor or your next match. */
export function slotsFor(sport: UtSport, formation: Formation = soccerFormation): SlotDef[] {
  return pickFor(sport, { nba: NBA_SLOTS, nfl: NFL_SLOTS, soccer: SOCCER_FORMATIONS[formation] });
}
/**
 * Whether a squad spot is one that plays: in basketball the five and the first three off the bench,
 * in football all of them. Auto-fill keeps these out of challenges.
 */
export function playsIn(sport: UtSport, slot: string | null): boolean {
  return !!slot && !(sport === 'nba' && (slot === 'B4' || slot === 'B5'));
}
export function linksFor(sport: UtSport, formation: Formation = soccerFormation): [string, string][] {
  return pickFor(sport, { nba: NBA_LINKS, nfl: NFL_LINKS, soccer: SOCCER_LINKS[formation] });
}

/** How many of each position a full squad's starters need: the packs draw positions in this mix. */
export function positionMix(sport: UtSport): Record<string, number> {
  const out: Record<string, number> = {};
  for (const sl of slotsFor(sport)) if (sl.pos) out[sl.pos] = (out[sl.pos] ?? 0) + 1;
  return out;
}
export const POSITIONS: Record<UtSport, string[]> = {
  nba: ['PG', 'SG', 'SF', 'PF', 'C'],
  nfl: ['QB', 'RB', 'WR', 'TE', 'OT', 'OG', 'C', 'DE', 'DT', 'LB', 'CB', 'S', 'K'],
  soccer: ['GK', 'CB', 'FB', 'DM', 'CM', 'AM', 'W', 'ST'],
};

export function canPlay(sl: SlotDef, rc: RatedCard): boolean {
  return sl.pos === null || rc.line.pos.includes(sl.pos);
}

// ---------- chemistry ----------

/** Same franchise +3, same decade +2, same season +4 (so 9 at most). */
export const LINK_POINTS = { franchise: 3, decade: 2, season: 4 };
/** A link this strong counts as full chemistry (same season, or same franchise and decade nearly). */
export const FULL_LINK = 6;
/** Full chemistry adds this much to the team overall. */
export const CHEM_BONUS = 3;

/**
 * Soccer's links (Claude 2026-11-01), by club and league (the data has no nationality): same club +4,
 * same league +2 (a legend's spell counts by its club), same season +1; full is 6 (a club link and its
 * league), so two clubmates link fully, two players of one league halfway.
 */
export const SOCCER_LINK_POINTS = { club: 4, league: 2, season: 1 };

export function linkScore(a: RatedCard, b: RatedCard): number {
  if (a.line.sport === 'soccer') {
    let m = 0;
    if (a.line.fr === b.line.fr) m += SOCCER_LINK_POINTS.club;
    if (a.line.fr === b.line.fr || (!!a.line.league && a.line.league === b.line.league)) m += SOCCER_LINK_POINTS.league;
    if (a.line.season === b.line.season) m += SOCCER_LINK_POINTS.season;
    return m;
  }
  let n = 0;
  if (a.line.fr === b.line.fr) n += LINK_POINTS.franchise;
  if (Math.floor(a.line.season / 10) === Math.floor(b.line.season / 10)) n += LINK_POINTS.decade;
  if (a.line.season === b.line.season) n += LINK_POINTS.season;
  return n;
}

export type Lineup = Record<string, RatedCard | null | undefined>;

export interface LinkInfo {
  a: string;
  b: string;
  score: number;
}

/** Chemistry 0-100: the links' points over FULL_LINK each, capped; an empty end scores nothing. */
export function chemistry(sport: UtSport, lineup: Lineup, formation?: Formation): { chem: number; links: LinkInfo[] } {
  const links = linksFor(sport, formation).map(([a, b]) => {
    const ca = lineup[a];
    const cb = lineup[b];
    return { a, b, score: ca && cb ? linkScore(ca, cb) : 0 };
  });
  const total = links.reduce((t, l) => t + Math.min(FULL_LINK, l.score), 0);
  return { chem: Math.round((100 * total) / (links.length * FULL_LINK)), links };
}

export interface SquadRating {
  /** the weighted average of the starters (an empty slot counts as 0), plus chemistry's bonus */
  ovr: number;
  /** unrounded, for comparing squads */
  raw: number;
  base: number;
  chem: number;
  links: LinkInfo[];
  filled: number;
  size: number;
  complete: boolean;
}

export function rateSquad(sport: UtSport, lineup: Lineup, formation?: Formation): SquadRating {
  const slots = slotsFor(sport, formation);
  let w = 0;
  let sum = 0;
  let filled = 0;
  for (const sl of slots) {
    const c = lineup[sl.id];
    if (c) filled++;
    if (!sl.weight) continue;
    w += sl.weight;
    if (c) sum += sl.weight * c.ovr;
  }
  const base = w ? sum / w : 0;
  const { chem, links } = chemistry(sport, lineup, formation);
  const raw = base + (CHEM_BONUS * chem) / 100;
  return { ovr: Math.round(raw), raw, base, chem, links, filled, size: slots.length, complete: filled === slots.length };
}

/** The squad's starters complete (basketball's bench can wait). */
export function startersComplete(sport: UtSport, lineup: Lineup): boolean {
  return slotsFor(sport).every((sl) => sl.weight === 0 || !!lineup[sl.id]);
}

// ---------- auto-build ----------

export interface Candidate {
  uid: string;
  rc: RatedCard;
}

export type SlotGrade = (card: RatedCard, position: string | null) => number;
const collectible: SlotGrade = c => c.ovr;

/** Average of starters at their actual spots. The advisory fit is computed
 * separately and never replaces the UT grade used for matchmaking or SBCs. */
export function starterGrade(sport: UtSport, lineup: Lineup, grade: SlotGrade, formation?: Formation): number {
  let n = 0, total = 0;
  for (const sl of slotsFor(sport, formation)) {
    const rc = lineup[sl.id];
    if (!rc || !sl.weight) continue;
    n += sl.weight;
    total += grade(rc, sl.pos) * sl.weight;
  }
  return n ? total / n : 0;
}

/**
 * Codex (OpenAI). Maximise legal coverage and weighted starter grades first.
 * Then improve chemistry with single replacements and two-player exchanges.
 * Caller chooses the goal. Default UT OVR keeps the starter pack path light.
 */
export function autoBuild(sport: UtSport, club: Candidate[], grade: SlotGrade = collectible, formation?: Formation): Record<string, string> {
  const slots = slotsFor(sport, formation);
  const starts = slots.filter(sl => sl.weight > 0);
  const cards = [...new Map(club.map(c => [c.uid, c])).values()];
  // Compute once per eligible card and distinct role, not per slot/iteration.
  const cache = new Map<string | null, Map<Candidate, number>>();
  const value = (c: Candidate, pos: string | null) => {
    let map = cache.get(pos);
    if (!map) { map = new Map(); cache.set(pos, map); }
    const saved = map.get(c);
    if (saved != null) return saved;
    const score = grade(c.rc, pos);
    map.set(c, score);
    return score;
  };
  const options = starts.map(sl => cards.filter(c => canPlay(sl, c.rc))
    .map(c => ({ value: c, pid: c.rc.line.pid, score: sl.weight * value(c, sl.pos) }))
    .sort((a,b) => b.score - a.score || b.value.rc.ovr - a.value.rc.ovr));
  const picked = assign(options);
  const owner = new Map<string, number>();
  const lineup: Lineup = {};
  picked.forEach((c, i) => {
    if (!c) return;
    owner.set(c.rc.line.pid, i);
    lineup[starts[i].id] = c.rc;
  });
  const weight = starts.reduce((n, s) => n + s.weight, 0);
  const quality = () => {
    let total = 0;
    for (let i = 0; i < starts.length; i++) {
      const sl = starts[i], c = picked[i];
      if (c) total += value(c, sl.pos) * sl.weight;
    }
    return total / weight + CHEM_BONUS * chemistry(sport, lineup, formation).chem / 100;
  };
  const put = (i: number, c: Candidate | undefined) => {
    picked[i] = c;
    lineup[starts[i].id] = c?.rc;
  };
  let best = quality();
  for (let pass = 0; pass < 4; pass++) {
    let changed = false;
    for (let i = 0; i < starts.length; i++) {
      const current = picked[i];
      if (!current) continue;
      let choice: Candidate | undefined, swap: number | undefined;
      // Limit chemistry probes on a phone. Coverage above uses all eligible
      // players, including specialists well below this shortlist.
      for (const option of options[i].slice(0, 24)) {
        const c = option.value;
        if (c === current) continue;
        const j = owner.get(option.pid);
        const other = j !== i && j != null ? j : undefined;
        if (other != null && !canPlay(starts[other], current.rc)) continue;
        const back = other == null ? undefined : picked[other];
        if (other != null) put(other, current);
        put(i, c);
        const result = quality();
        if (result > best + 1e-9) { best = result; choice = c; swap = other; }
        if (other != null) put(other, back);
      }
      put(i, choice ?? current);
      if (!choice) continue;
      owner.delete(current.rc.line.pid);
      if (swap != null) { put(swap, current); owner.set(current.rc.line.pid, swap); }
      owner.set(choice.rc.line.pid, i);
      changed = true;
    }
    if (!changed) break;
  }
  const out: Record<string, string> = {};
  picked.forEach((c, i) => { if (c) out[starts[i].id] = c.uid; });
  const bench = slots.filter(sl => !sl.weight);
  if (bench.length) {
    cards.sort((a,b) => value(b, null) - value(a, null) || b.rc.ovr - a.rc.ovr);
    for (const sl of bench) {
      const c = cards.find(x => !owner.has(x.rc.line.pid) && canPlay(sl, x.rc));
      if (!c) break;
      out[sl.id] = c.uid;
      owner.set(c.rc.line.pid, -1);
    }
  }
  return out;
}

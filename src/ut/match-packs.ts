// Codex (OpenAI). Fixed store products shared with Studio. No catalog, pool or
// profile imports here. Existing and future gifts carry just these stable IDs.
import type { FloorKind, PackDef } from './packs';
import type { UtSport } from './types';
import { fcToDisplay } from './fc-scale';

export const MATCH_PACKS = ['lockdown', 'primetime'] as const;
export type MatchPack = (typeof MATCH_PACKS)[number];
export const MATCH_NAMES = { lockdown: 'Lockdown', primetime: 'Prime Time' };
export const isMatchPack = (k: string): k is MatchPack => k === 'lockdown' || k === 'primetime';

export interface DefensiveRole {
  positions: string[];
  skill: string;
  label: string;
  floor: FloorKind;
}
export const DEFENSE_FLOOR = 80;
const role = (positions: string[], skill: string, label: string, floor: FloorKind = 'g78'): DefensiveRole =>
  ({ positions, skill, label, floor });

/** The same rows describe eligibility in the draw and in the odds sheet. */
export const LOCKDOWN: Record<UtSport, DefensiveRole[]> = {
  nba: [
    role(['PG', 'SG'], 'PRD', 'Guard · perimeter'),
    role(['SF'], 'PRD', 'Small forward · perimeter'),
    role(['PF', 'C'], 'IND', 'Big · interior', 'g82'),
  ],
  nfl: [
    role(['DE', 'DT'], 'BSH', 'Line · block shedding'),
    role(['LB'], 'TAK', 'Linebacker · tackling'),
    role(['CB', 'S'], 'ZCV', 'Secondary · zone coverage'),
    role(['DE', 'DT'], 'BSH', 'Line · block shedding', 'g82'),
    role(['LB'], 'TAK', 'Linebacker · tackling', 'g82'),
    role(['CB', 'S'], 'ZCV', 'Secondary · zone coverage', 'g82'),
  ],
  soccer: [
    role(['GK'], 'REF', 'Keeper · reflexes'),
    role(['FB'], 'DEF', 'Fullback · defending'),
    role(['DM'], 'DEF', 'Holding mid · defending'),
    role(['CB'], 'DEF', 'Centre back · defending', 'g82'),
  ],
};

const offers = {
  nba: { lockdown: 1000, prime: 3300, golds: 5, roles: 'Guard, small forward and big' },
  nfl: { lockdown: 750, prime: 2000, golds: 11, roles: 'Two linemen, two linebackers and two DBs' },
  soccer: { lockdown: 775, prime: 2700, golds: 8, roles: 'Keeper, fullback, holding mid and centre back' },
};

const HOT_CHANCE = 0.03;
export function matchPackDefs(sport: UtSport): Record<MatchPack, PackDef> {
  const offer = offers[sport];
  const roles = LOCKDOWN[sport];
  const at = (n: number) => fcToDisplay(n, sport) + '+';
  return {
    lockdown: {
      kind: 'lockdown',
      name: MATCH_NAMES.lockdown,
      price: offer.lockdown,
      blurb: offer.roles + '. All gold with an ' + DEFENSE_FLOOR + '+ defensive skill',
      slots: roles.map(({ floor }) => ({ [floor]: 1 })),
      prefer: true,
    },
    primetime: {
      kind: 'primetime',
      name: MATCH_NAMES.primetime,
      price: offer.prime,
      blurb: offer.golds + ' golds ' + at(82) + ', one ' + at(86) + '. Plus ' +
        Math.round(100 * (1 - HOT_CHANCE)) + '% Weekly Standout or ' + Math.round(100 * HOT_CHANCE) + '% Hot Season',
      // Roll the special first so the golds can exclude its player without
      // rerolling the special or changing the Featured Standout chance.
      slots: [
        { standout: 1 - HOT_CHANCE, promo: HOT_CHANCE },
        { g86: 1 },
        ...Array.from({ length: offer.golds - 1 }, () => ({ g82: 1 })),
      ],
      prefer: true,
    },
  };
}

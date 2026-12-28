// Codex (OpenAI). Preview changes using the same legal slots and cards as the
// squad editor. This module never mutates the club or the saved formation.
import { roleFit } from './role-fit';
import { autoBuild, canPlay, type Candidate, type Formation, type Lineup, rateSquad, type SlotDef, slotsFor, starterGrade } from './squad';
import type { RatedCard, UtSport } from './types';

export function swapPreview(lineup: Lineup, slot: SlotDef, card: RatedCard, from?: SlotDef) {
  const out = { ...lineup, [slot.id]: card };
  const previous = lineup[slot.id];
  if (from && from.id !== slot.id) out[from.id] = previous && canPlay(from, previous) ? previous : null;
  return out;
}

/** Both modes use the same full collection (minus duplicates in storage),
 * chemistry formula and slot rules. Report actual UT OVR alongside estimated
 * fit so the player can tell if a choice would change event eligibility. */
export function squadPlans(sport: UtSport, club: (Candidate & { storage?: boolean })[], current: Record<string, string>, formation?: Formation) {
  const available = club.filter(c => !c.storage);
  const cards = new Map(available.map(c => [c.uid, c.rc]));
  const slots = slotsFor(sport, formation);
  const describe = (squad: Record<string, string>) => {
    const lineup = Object.fromEntries(Object.entries(squad).map(([slot, uid]) => [slot, cards.get(uid)]));
    const rating = rateSquad(sport, lineup, formation);
    const fit = starterGrade(sport, lineup, roleFit, formation);
    const coverage = slots.filter(s => s.weight && lineup[s.id]).length;
    const weight = slots.reduce((n,sl) => n + (lineup[sl.id] ? sl.weight : 0), 0);
    const total = slots.reduce((n,sl) => n + sl.weight, 0);
    const points = fit * weight / total + rating.raw - rating.base;
    return { squad, rating, fit, coverage, points };
  };
  const active = describe(current);
  const byFit = describe(autoBuild(sport, available, roleFit, formation));
  const byOvr = describe(autoBuild(sport, available, undefined, formation));
  // A hand-built lineup can already have better chemistry than either new
  // assignment. Preserve a better legal squad with equal coverage.
  const seen = new Set<string>();
  const valid = Object.entries(current).every(([id, uid]) => {
    const c = cards.get(uid), slot = slots.find(sl => sl.id === id);
    if (!c || !slot || !canPlay(slot, c) || seen.has(c.line.pid)) return false;
    seen.add(c.line.pid);
    return true;
  });
  const plans = [byFit, byOvr];
  if (valid && active.coverage === byFit.coverage && active.rating.filled === byFit.rating.filled) plans.push(active);
  const match = plans.slice().sort((a,b) => b.points - a.points || b.rating.raw - a.rating.raw)[0];
  const ut = plans.sort((a,b) => b.rating.raw - a.rating.raw || b.points - a.points)[0];
  return { active, match, ut };
}

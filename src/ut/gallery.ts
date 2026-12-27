// Codex (OpenAI) · index every published edition that can be obtained today,
// plus retired drops preserved in this player's permanent collection.
import { promosOn } from './calendar';
import { landmarkId } from './editions';
import { landmarkCatalog } from './landmarks';
import { promoCards } from './live-cards';
import { byValue, seasonText, type Pool } from './pool';
import { weekOf } from './sbc';
import { standoutProgram } from './standouts';
import type { RatedCard, Tier } from './types';
import type { ClubCard } from './UltimateTeam';

export type Shelf = 'all' | 'owned' | 'missing' | 'numbers' | 'new';
export interface Filter {
  query: string;
  tier: Tier | 'all';
  shelf: Shelf;
  elite: boolean;
  franchise?: string;
}
export const defaultFilter: Filter = { query: '', tier: 'all', shelf: 'all', elite: false };

export function bookEditions(pool: Pool, day: string, seen: Set<string>) {
  const editions = new Map(pool.base);
  function include(id: string) {
    if (editions.has(id)) return;
    const card = pool.base.get(id);
    if (card) editions.set(id, card);
  }
  for (const key of landmarkCatalog(pool.lines).keys()) {
    const season = pool.byId.get(key);
    if (season) include(landmarkId(season));
  }
  for (const card of standoutProgram(pool, weekOf(day)).cards) include(card.line.id);
  for (const promo of promosOn(day)) {
    for (const card of promoCards(pool, promo.id, day)) include(card.line.id);
  }
  for (const key of seen) include(key);
  return Array.from(editions.values()).sort(byValue);
}

/** Each tile is one edition. Show a real copy with its own rating, XP level
 * and serial. The detail sheet can step through the other copies by UID. */
export function bookCopies(inventory: ClubCard[]) {
  const groups = new Map<string, ClubCard[]>();
  for (const c of inventory) {
    const id = c.oc.cardId;
    const items = groups.get(id);
    if (items) items.push(c);
    else groups.set(id, [c]);
  }
  for (const group of groups.values()) if (group.length > 1) group.sort((a, b) =>
    b.rc.ovr - a.rc.ovr || b.oc.level - a.oc.level || Number(!!b.oc.mint) - Number(!!a.oc.mint) ||
    Number(!!a.storage) - Number(!!b.storage) || a.oc.at - b.oc.at || a.uid.localeCompare(b.uid)
  );
  return groups;
}

const search = new WeakMap<RatedCard, string>();
const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[.’']/g, '').replace(/[\-/]/g, ' ').replace(/\s+/g, ' ').trim();
function keyFor(rc: RatedCard) {
  const known = search.get(rc);
  if (known) return known;
  const l = rc.line;
  const key = fold([l.name, l.teamName, l.abbr, l.fr, l.pos.join(' '), l.season, seasonText(l)].join(' '));
  search.set(rc, key);
  return key;
}

export function selectCopy(group: ClubCard[] | undefined, f: Filter) {
  // A previous serial is valid even if that edition was regraded below 90.
  return group?.find(c => (!f.elite || c.rc.ovr >= 90) && (f.shelf !== 'numbers' || c.oc.mint));
}

export function filterBook(
  editions: RatedCard[], copies: Map<string, ClubCard[]>, seen: Set<string>, f: Filter,
) {
  const terms = fold(f.query).split(' ').filter(Boolean);
  const players = new Set<string>();
  if (f.franchise) {
    for (const { line } of editions) if (line.fr === f.franchise && seen.has(line.id)) players.add(line.pid);
  }
  return editions.filter(rc => {
    const l = rc.line;
    if (f.franchise && (f.franchise !== l.fr || players.has(l.pid))) return false;
    if (f.tier !== 'all' && rc.tier !== f.tier) return false;
    const group = copies.get(l.id);
    if ((f.shelf === 'owned' && !group) || (f.shelf === 'missing' && group) ||
        (f.shelf === 'new' && seen.has(l.id))) return false;
    const card = selectCopy(group, f);
    if (f.shelf === 'numbers' && !card || f.elite && (card?.rc.ovr ?? rc.ovr) < 90) return false;
    if (terms.length) {
      const full = keyFor(rc);
      if (!terms.every(t => full.includes(t))) return false;
    }
    return true;
  });
}

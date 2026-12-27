// Codex (OpenAI) · Use the same verified copies for payout, removal and retirement.
import type { Profile } from '../lib/profile';
import type { ClubCard } from './UltimateTeam';
import { lockedSet } from './content-state';
import { playId } from './evolutions';
import { quickSellValue } from './packs';
import { ratedOf, type Pool } from './pool';
import { removeCards } from './storage';

export function quickSale(p: Profile, pool: Pool, quote: readonly ClubCard[]): Profile {
  if (!quote.length) return p;
  const ut = p.ut;
  const locked = lockedSet(ut);
  const stored = new Set(ut.duplicateStorage);
  const club = new Set(ut.owned.filter(c => !stored.has(c.uid)).map(c => c.cardId));
  const slots = new Map(Object.entries(ut.squad).map(([slot, uid]) => [uid, slot]));
  const owned = new Map(ut.owned.map(c => [c.uid, c]));
  const sold = new Set<string>();
  let proceeds = 0;
  for (const { uid, oc, rc, storage, slot } of quote) {
    const card = owned.get(uid);
    if (!card || sold.has(uid) || locked.has(uid)) continue;
    if (uid !== oc.uid || card.cardId !== oc.cardId || card.level !== oc.level) continue;
    // A swap can move a selected spare into the club or the active squad.
    // Never sell it or substitute whichever UID has taken its place.
    if (!!storage !== stored.has(uid) || (slots.get(uid) ?? null) !== slot) continue;
    if (storage && (slots.has(uid) || !club.has(card.cardId))) continue;
    const current = ratedOf(pool, { cardId: playId(ut, card), level: card.level });
    if (!current || current.line.id !== rc.line.id || quickSellValue(current) !== quickSellValue(rc)) continue;
    sold.add(uid);
    proceeds += quickSellValue(current);
  }
  if (!sold.size) return p;
  return {
    ...p,
    coins: p.coins + proceeds,
    ut: {
      ...removeCards(ut, sold, 'sold'),
      sold: { cards: ut.sold.cards + sold.size, coins: ut.sold.coins + proceeds },
    },
  };
}

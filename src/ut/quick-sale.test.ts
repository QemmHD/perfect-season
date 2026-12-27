import { describe, expect, it } from 'vitest';
import { freshProfile } from '../lib/profile';
import type { ClubCard } from './UltimateTeam';
import { toggleLock } from './content-state';
import { quickSellValue } from './packs';
import type { Pool } from './pool';
import { quickSale } from './quick-sale';
import { organizeStorage, useStoredCopy } from './storage';
import type { RatedCard } from './types';

function fixture() {
  const p = freshProfile();
  const rc = { line: { id: 'card', sport:'nba' }, ovr: 86, tier: 'gold' } as RatedCard;
  const pool = { base: new Map([['card', rc]]) } as Pool;
  const cards: ClubCard[] = ['club','one','two','three'].map((uid,i)=> ({
    uid, rc, storage: i>0, slot: i ? null : 'PG',
    oc: {uid, cardId:'card', at:i, xp:0, level:1},
  }));
  p.ut = organizeStorage({ ...p.ut, squad:{ PG:'club' }},cards.map(c=>c.oc));
  return {p, cards, pool, price:quickSellValue(rc)};
}

describe('Codex · quick sale', () => {
  it('pays, removes and retires the same live copies after swaps and locks', () => {
    const {p, pool, cards, price} = fixture();
    const quote = [...cards.slice(1), cards[2]];
    p.ut = toggleLock(useStoredCopy(p.ut, 'one'), 'three');
    const next = quickSale(p, pool, quote);
    expect(next.coins).toBe(p.coins+price);
    expect(next.ut.sold).toEqual({cards:1,coins:price});
    expect(next.ut.owned.map(c=>c.uid)).toEqual(['club','one','three']);
    expect(next.ut.squad).toEqual({PG:'one'});
    expect(next.ut.duplicateStorage).toEqual(['club','three']);
    expect(next.ut.retirements?.map(c=>c.uid)).toEqual(['two']);
    expect(quickSale(next, pool, quote)).toBe(next);
    expect(p.ut.owned).toHaveLength(4);
  });
  it('treats moved, locked, missing or newly upgraded cards as a no-op', () => {
    const {p, pool, cards} = fixture();
    p.ut = toggleLock(useStoredCopy(p.ut, 'one'),'two');
    p.ut.owned = p.ut.owned.map(c=>c.uid==='three'?{...c,level:2}:c);
    expect(quickSale(p,pool,cards)).toBe(p);
    expect(quickSale(p,pool,[])).toBe(p);
  });
  it('a deliberate sale from the squad promotes a spare and retires only the selected copy', () => {
    const {p,pool,cards} = fixture();
    const next = quickSale(p,pool,[cards[0]]);
    expect(next.ut.squad).toEqual({});
    expect(next.ut.duplicateStorage).toHaveLength(2);
    expect(next.ut.retirements?.map(c=>c.uid)).toEqual(['club']);
    expect(quickSale(next,pool,[cards[1]])).toBe(next);
  });
});

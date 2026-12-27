// Codex (OpenAI), Astra. The gallery ties stored UIDs to the exact card being shown.
import { describe, expect, it } from 'vitest';
import { claimCollection, collectionRewards } from './collection';
import { freshUt } from './state';
import { getPool, ratedOf } from './pool';
import { bookCopies, bookEditions, defaultFilter, filterBook, selectCopy } from './gallery';
import { standoutId } from './editions';
import { holoId } from './variants';
import { landmarkCatalog } from './landmarks';
import { STANDOUT_COUNT } from './standouts';
import type { ClubCard } from './UltimateTeam';

describe('Astra · collection', () => {
  const day = '2026-12-27';
  it('includes derived releases, old discoveries and one entry per ID', async () => {
    const pool = await getPool();
    const season = pool.lines.find(l => l.kind === 'season' && !l.sparse)!;
    const retired = standoutId('2024-W11', true, season);
    const foil = holoId(retired);
    const book = bookEditions(pool, day, new Set([retired, foil, 'invalid-id']));
    const ids = new Set(book.map(c => c.line.id));
    expect(ids.size).toBe(book.length);
    expect(ids.has(retired)).toBe(true);
    expect(ids.has(foil)).toBe(true);
    expect(ids.has('invalid-id')).toBe(false);
    expect(book.filter(c => c.tier === 'standout')).toHaveLength(STANDOUT_COUNT[pool.sport] + 2);
    expect(book.filter(c => c.tier === 'landmark')).toHaveLength(landmarkCatalog(pool.lines).size);
    expect(book.length).toBeGreaterThan(pool.base.size);
  });
  it('joins duplicate storage by exact edition, keeps a level and a serial together and never mutates inventory', async () => {
    const pool = await getPool();
    const base = [...pool.base.values()].find(c => c.line.kind === 'season' && c.ovr === 88)!;
    const cardId = base.line.id;
    const make = (uid: string, level: number, storage: boolean, issue?: number): ClubCard => {
      const mint = issue ? { requestId: uid, serial: issue, totalAtPull: issue, namespace: 'test' } : undefined;
      const oc = { uid, cardId, level, at: level, xp: 0, mint };
      return { uid, rc: ratedOf(pool, oc)!, oc, slot: null, storage };
    };
    const club = make('club',1,false,9), stored = make('spare',5,true);
    const inventory = [club, stored];
    const copies = bookCopies(inventory);
    expect(inventory[0]).toBe(club);
    expect(copies.size).toBe(1);
    expect(selectCopy(copies.get(cardId), defaultFilter)).toBe(stored);
    const ids = new Set([cardId]);
    const f = { ...defaultFilter, shelf:'numbers' as const };
    expect(selectCopy(copies.get(cardId), f)).toBe(club);
    expect(filterBook([base], copies, ids, { ...f, elite:true })).toEqual([]);
    expect(filterBook([base], copies, ids, { ...defaultFilter, elite:true })).toEqual([base]);
    expect(filterBook([base], copies, ids, { ...defaultFilter, shelf:'missing' })).toEqual([]);
    expect(filterBook([base], new Map(), ids, { ...defaultFilter, shelf:'missing' })).toEqual([base]);
    expect(filterBook([base], new Map(), ids, { ...defaultFilter, shelf:'new' })).toEqual([]);
  });
  it('finds a name across accents and narrows a franchise to players never seen', async () => {
    const pool = await getPool();
    const base = [...pool.base.values()][0];
    const card = { ...base, line: { ...base.line, name:'Éric O’Díaz', fr:'Z', abbr:'ZED', pid:'a', teamName:'The Ravens', season:2004 } };
    const alt = { ...card, line:{...card.line,id:card.line.id+'2',season:2002} };
    const other = { ...card, line:{...card.line,id:card.line.id+'3',pid:'b',name:'Sam'} };
    const book = [card, alt, other], seen = new Set([card.line.id]);
    expect(filterBook(book, new Map(), seen, {...defaultFilter, query:'odiaz 2004 eric'})).toEqual([card]);
    expect(filterBook(book, new Map(), seen, {...defaultFilter, shelf:'new',franchise:'Z'})).toEqual([other]);
  });
  it('makes each franchise achievable using distinct players and protects its claim ID', async () => {
    const pool = await getPool();
    const byTeam = new Map<string, Map<string, string>>();
    for (const l of pool.lines) {
      let group = byTeam.get(l.fr);
      if (!group) byTeam.set(l.fr, group = new Map());
      group.set(l.pid, l.id);
    }
    const state = freshUt();
    const goals = collectionRewards(pool, state).filter(row => row.id.startsWith('franchise:'));
    expect(goals.length).toBe(byTeam.size);
    for (const g of goals) expect(g.need).toBe(Math.min(5, byTeam.get(g.id.slice(10))!.size));
    const goal = goals.slice().sort((a,b) => a.need - b.need)[0];
    const ids = [...byTeam.get(goal.id.slice(10))!.values()].slice(0,goal.need);
    const short = { ...state, collected: ids.slice(0,-1) };
    expect(claimCollection(pool, short, goal.id, 1).claimed).toBe(false);
    const got = claimCollection(pool, { ...state, collected: ids }, goal.id, 2);
    expect(got.claimed).toBe(true);
    expect(got.coins).toBe(100);
    expect(got.ut.packs.length).toBe(state.packs.length+1);
    expect(claimCollection(pool, got.ut, goal.id, 3).ut).toBe(got.ut);
  });
});

import { it,expect } from 'vitest';
import { SPORT } from '../../engine/sport';
import { CELL_BY_ID } from '../../engine/data';
import { draftedPlayer } from './arcade';

it.skipIf(SPORT!=='soccer')('uses matched seasons and number in a Draft eleven, with no goalkeeping grades on an attacker',()=>{
  const player=CELL_BY_ID['BAR-2010'].players.find(p=>p.pid==='28003')!;
  const star=draftedPlayer(player);
  expect(star).toMatchObject({num:10,ht:170,keeper:false});
  expect(star.a.DRI).toBeGreaterThan(90);
  expect(star.a.REF).toBeUndefined();
  expect(star.a.SHO).toBeGreaterThan(star.a.DEF+25);
  const keeper=draftedPlayer(CELL_BY_ID['BAR-2010'].players.find(p=>p.role==='GK')!);
  expect(keeper.keeper).toBe(true);
  expect(keeper.a.DRI).toBeUndefined();
  expect(keeper.a.REF).toBeGreaterThan(40);
});

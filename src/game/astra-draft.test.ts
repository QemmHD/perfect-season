// Codex (OpenAI) · Astra. Exercise the same Draft conversions used by Arcade.
import { describe, it, expect } from 'vitest';
import { CELLS, CELL_BY_ID, primeVersion } from '../engine/data';
import { SPORT } from '../engine/sport';
import type { Lineup,Player } from '../engine/types';
import { loadAttrs } from './attrs';
import { draftedHooper } from './hoops2/ratings';
import { defenseOf, fromDraft } from './football2/squad';
import { rateDraftLine } from './football2/draftrate';

const all=CELLS.flatMap(c=>c.players);
function find(cell:string,name:string) {
  const player=CELL_BY_ID[cell]?.players.find(p=>p.name===name);
  if(!player) throw new Error('Missing '+cell+' '+name);
  return player;
}

describe.skipIf(SPORT!=='nba')('Draft · NBA',()=>{
  it('makes a playmaker, a shooter and a post player distinct and uses the right years and number',async()=>{
    const attrs=await loadAttrs(true);
    const jordan=find('CHI-1990','Michael Jordan');
    const curry=find('GSW-2010','Stephen Curry');
    const shaq=find('LAL-2000',"Shaquille O'Neal");
    const mj=draftedHooper(jordan,attrs(jordan),'SG');
    const sc=draftedHooper(curry,attrs(curry),'PG');
    const so=draftedHooper(shaq,attrs(shaq),'C');
    expect(mj).toMatchObject({from:jordan.from,to:jordan.to,num:23});
    expect(mj.mid).toBeGreaterThan(mj.thr+8);
    expect(sc.thr).toBeGreaterThan(mj.thr+8);
    expect(sc.pas).toBeGreaterThan(so.pas);
    expect(so.sdk).toBeGreaterThan(sc.sdk+25);
    expect(so.str).toBeGreaterThan(mj.str);
    expect(so.thr).toBeLessThan(60);
  });
  it('does not leak a Prime booster into the cached original',async()=>{
    const lookup=await loadAttrs(true);
    const base=all.find(p=>primeVersion(p) && lookup(p)?.form?.confidence && lookup(primeVersion(p)!)?.form?.confidence)!;
    const boosted=primeVersion(base)!;
    const original=lookup(base)!;
    const peak=lookup(boosted)!;
    expect(original).not.toBe(peak);
    expect(lookup(base)).toBe(original);
    expect(peak.form).toEqual(lookup(find(boosted.primedFrom!.cellId,base.name))!.form);
    expect(peak.num).toBe(original.num);
  });
});

describe.skipIf(SPORT!=='nfl')('Draft · NFL',()=>{
  it('uses a real defensive role once in the correct gap or secondary spot',async()=>{
    const attrs=await loadAttrs(true);
    for(const [slot,role,group,index,pos] of [
      ['DL','DT','dl',1,'DT'],['DL','NT','dl',1,'DT'],['DL','DE','dl',0,'DE'],
      ['LB','OLB','lb',0,'LB'],['LB','ILB','lb',1,'LB'],
      ['DB','CB','cb',0,'CB'],['DB','SS','s',1,'S'],['DB','FS','s',0,'S'],
    ] as const){
      const player=all.find(p=>p.role===role)!;
      const d=defenseOf({[slot]:player} as Lineup,attrs,'roles');
      expect(d[group][index]).toMatchObject({id:player.id,pos});
      expect(Object.values(d).flat().filter(p=>p.id===player.id)).toHaveLength(1);
    }
  });
  it('gives a mobile QB real running skills and keeps the six visible grades in sync',async()=>{
    const attrs=await loadAttrs(true);
    const qb=(p:Player)=>fromDraft(p,attrs(p),'QB');
    const runner=find('BAL-2020','Lamar Jackson');
    const l=qb(runner), b=qb(find('NE-2010','Tom Brady'));
    for(const key of ['SPD','JKM','BCV','TRK','SPM','CAR']) expect(Number.isFinite(l.a[key])).toBe(true);
    expect(l.a.SPD).toBeGreaterThan(b.a.SPD+15);
    expect(l.a.JKM).toBeGreaterThan(b.a.JKM+10);
    const r=rateDraftLine(runner,attrs(runner),'QB');
    for(const [k,,v] of r.key) expect(v).toBe(l.a[k]);
  });
});

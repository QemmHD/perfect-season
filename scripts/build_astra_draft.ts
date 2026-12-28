// Codex (OpenAI) · Astra. Offline crosswalk from the project's archived regular
// seasons to each Draft / Binder line. No special editions, promo boosts or XP.
// Regenerate with PS_SPORT={nba,nfl,soccer} npx vite-node scripts/build_astra_draft.ts.
import { mkdirSync, writeFileSync } from 'node:fs';
import { CELLS } from '../src/engine/data';
import { SPORT, pick } from '../src/engine/sport';
import { loadCards } from '../src/ut/cards';
import { rateCard, NBA_ATTRS } from '../src/ut/rate';
import { matchGrade } from '../src/ut/scouting';
import type { CardLine } from '../src/ut/types';
import type { FormFile } from '../src/game/draft-form';

const { lines } = await loadCards(SPORT);
const stints = new Map<string, CardLine[]>();
const byPid = new Map<string,number>();
for (const line of lines) {
  if (line.kind !== 'season') continue;
  const key = line.pid + '|' + line.fr;
  if (!stints.has(key)) stints.set(key, []);
  stints.get(key)!.push(line);
  if (line.ht) byPid.set(line.pid, line.ht);
}

const weight = (l: CardLine) => {
  const games = l.games ?? 0;
  return pick({
    nba: Math.max(0, (l.stats.mpg ?? 22) * games),
    // Sparse vintage lines have no game counter. An actual starting honor
    // supplies some evidence and should not get the weight of zero snaps.
    nfl: l.sparse && !games && l.honors.some(x => ['ALLPRO1','ALLPRO2','DPOY','MVP','PB'].includes(x))
      ? 14 : games + 1.5 * (l.starts ?? 0),
    soccer: Math.max(0, l.stats.min ?? games * 60),
  });
};
const reliability = pick({nba: 1000, nfl: 28, soccer: 1700});
const file: FormFile = { groups:{}, rows:{} };
let all=0, matched=0, measured=0, jerseys=0;
for (const cell of CELLS) for (const p of cell.players) {
  all++;
  const rows=(stints.get(p.pid+'|'+cell.fr) ?? []).filter(l=>l.season>=p.from && l.season<=p.to);
  // If a player changed positions, never borrow a QB's passing, or a keeper's
  // shot stopping, for an unrelated position. The position's own fallbacks remain.
  const compatible=rows.filter(l=>pick({
    nba:true, nfl:l.pos.includes(p.pos[0]) || ['DB','LB','DL'].includes(p.pos[0]) && l.pos.some(a=>({
      DL: ['DT','DE','NT'], LB: ['OLB','ILB','LB'], DB:['CB','S','SS','FS'],
    } as Record<string,string[]>)[p.pos[0]].includes(a)),
    soccer:(p.role==='GK') === (l.pos[0]==='GK'),
  }));
  const samples=compatible.map(l=>({rc:rateCard(l),w:weight(l)})).filter(x=>x.w>0);
  const ht=rows.find(l=>l.ht)?.ht ?? byPid.get(p.pid) ?? null;
  const wt=rows.find(l=>l.wt)?.wt ?? null;
  const numbers=new Map<number,number>();
  for (const r of rows) if (r.num!=null) numbers.set(r.num, (numbers.get(r.num)??0)+weight(r));
  const num=[...numbers].sort((a,b)=>b[1]-a[1])[0]?.[0] ?? null;
  if (ht) measured++;
  if (num!=null) jerseys++;
  if (!samples.length && !ht && !wt && num==null) continue;
  const group=pick({nba:'NBA',nfl:p.pos[0],soccer:p.role==='GK'?'GK':'OUT'});
  const known=new Set(samples.flatMap(x=>Object.keys(x.rc.attrs)));
  const codes=file.groups[group]??=[];
  for(const k of known) if(!codes.includes(k)) codes.push(k);
  const sum=samples.reduce((s,x)=>s+x.w,0);
  const n=p.seasons || 1;
  const confidence=Math.round(100 * Math.min(1, sum/reliability) * Math.min(1,samples.length/n));
  const goal=sum ? Math.round(samples.reduce((s,x)=>s+x.w*matchGrade(x.rc),0)/sum) : null;
  const skills=codes.map(k=>{
    let points=0, total=0;
    for (const {rc,w} of samples) if (rc.attrs[k]!=null) {
      total+=w;
      points+=w*rc.attrs[k];
    }
    return total>0 ? Math.round(points/total) : null;
  });
  if(goal) matched++;
  file.rows[p.id]=[group,ht,wt,num,confidence,goal,...skills];
}
// Store the NBA engine field names to avoid importing the full card pool into a game.
if (file.groups.NBA) file.groups.NBA=file.groups.NBA.map(k=>{
  const field=NBA_ATTRS.find(([code])=>code===k)?.[1];
  if(!field) throw new Error(k);
  return field;
});
const path='src/data/astra';
mkdirSync(path,{recursive:true});
const text=JSON.stringify(file);
writeFileSync(path+'/draft-'+SPORT+'.json',text+'\n');
console.log({sport:SPORT,all,matched,measured,jerseys,bytes:text.length});

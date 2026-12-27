// Codex (OpenAI) · Astra. Loaded when the first draft card becomes visible.
// Keep the large seasonal card pool out of Classic, Daily and the binder.
import type { Player } from '../../engine/types';
import { SPORT, pick } from '../../engine/sport';
import { hashString } from '../../engine/rng';
import { loadAttrs, type Attrs } from '../attrs';
import { loadAppearance } from './appearance';
import { cardLook } from './looks';
import { drawPortrait } from './portrait';

type Lookup = (p: Player) => Attrs | null;
async function loadDetails():Promise<Lookup> {
  if (__SOCCER__ && SPORT === 'soccer') {
    const {pitchForm}=await import('../soccer2/draft-form');
    return p=>{
      const data=pitchForm(p.id);
      return data?{ ht:data.ht,num:data.num,wt:null }:null;
    };
  }
  return loadAttrs(true);
}

const art=new Map<string,string>();
const queue=new Map<string, { p:Player; callbacks:Set<(src:string)=>void> }>();
let ready:Promise<Lookup> | null=null;
let frame=0;
function pump(lookup:Lookup) {
  const started=performance.now();
  while(queue.size && performance.now()-started<4) {
    const [key,request]=queue.entries().next().value!;
    queue.delete(key);
    const {p,callbacks}=request;
    if(!callbacks.size) continue;
    try {
      const data=lookup(p);
      const spot=p.role ?? p.pos[0];
      const season=pick({nba:Math.round((p.from+p.to)/2),nfl:Math.round((p.from+p.to)/2),soccer:p.to});
      const look=cardLook({
        sport:SPORT, pid:p.pid, fr:p.cellId.split('-')[0], name:p.name, abbr:p.abbr, pos:[spot], season, c1:p.c1,c2:p.c2,
        num:data?.num??null,ht:data?.ht??null,wt:data?.wt??null,
      }, SPORT==='soccer' ? undefined : [p.from,p.to]);
      const src=drawPortrait(look,spot,false,hashString(p.pid)>>>0,{...p.s,a3:data?.a3??null,fta:data?.fta??null});
      if (art.size>=200) art.delete(art.keys().next().value!);
      art.set(key,src);
      for(const callback of callbacks) callback(src);
    } catch { /* Low canvas memory: the accessible jersey remains. */ }
  }
  frame=queue.size ? requestAnimationFrame(()=>pump(lookup)) : 0;
}
export function requestPortrait(p:Player, callback:(src:string)=>void) {
  const key=p.id+'|'+(p.primedFrom?.cellId??'');
  const hit=art.get(key);
  if(hit) { callback(hit); return ()=>{}; }
  const request=queue.get(key) ?? {p,callbacks:new Set<(src:string)=>void>()};
  request.callbacks.add(callback);
  queue.set(key,request);
  ready??=Promise.all([loadDetails(),loadAppearance(SPORT)]).then(([lookup])=>lookup);
  ready.then(lookup=>{
    if(!frame && queue.size) frame=requestAnimationFrame(()=>pump(lookup));
  },()=>{
    queue.delete(key);
    ready=null;
  });
  return ()=>{
    request.callbacks.delete(callback);
    if(!request.callbacks.size && queue.get(key)===request) queue.delete(key);
  };
}

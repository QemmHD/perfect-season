// Codex (OpenAI) · Static studio photos for large cards. No match loop or
// account references. The small grid portraits still use the classic atlas.
import type { Look } from '../body';
import { compose, withProp } from '../portrait';
import { celebrate } from '../poses';
import { printUniform } from './lettering';
import { NativeModels, prepareModels } from './native';
import { bounds, position, type Tile } from './pack';
import { canModel } from './preference';

export const COVER_W = 320;
export const COVER_H = 336;

// Centre the torso, then make enough room for the working hand on either
// side. Keep space above a raised ball. The nameplate crops the lower body.
export function frameCover(tile: Tile) {
  const margin = 6;
  const scale = Math.min(1, (COVER_W - 2 * margin) / tile.w);
  const x = COVER_W / 2 - tile.ax * scale;
  tile.region.x = Math.max(margin, Math.min(COVER_W - margin - tile.w * scale, x));
  tile.region.y = 9;
  return scale;
}

type Job = {
  look: Look;
  pos: string;
  variant: number;
  stats: Record<string,number|null>;
  cheer?: boolean;
};

function photo(model: NativeModels, {look,pos,variant,stats,cheer}: Job) {
  const shot = cheer ? { pose:celebrate(.21), facing:1.28 } : compose(look,pos,variant,stats);
  const kit = withProp(look,shot);
  const view = {facing:shot.facing,pitch:.055};
  const batch = model.athletes;
  batch.reset();
  const size = (cheer ? 370 : 457) * Math.max(.94,Math.min(1.09,look.ht/77));
  batch.write(kit,shot.pose,view,size,0,0,1,false,true,printUniform(model,kit));
  const tile = bounds(batch.data,0,batch.count);
  position(batch.data,0,batch.count,tile,frameCover(tile));
  model.paint(COVER_W,COVER_H);
  const url = model.canvas.toDataURL();
  if (!url.startsWith('data:image/')) throw new Error('No portrait memory');
  return url;
}

let driver: NativeModels | undefined;
let timer = 0;
const pending = new Map<string, { job: Job; readers: Set<(url:string)=>void> }>();
let raf = 0;
function pump() {
  raf = 0;
  if (!canModel()) { pending.clear(); return; }
  const first = pending.entries().next().value;
  if (!first) return;
  const [key, {job, readers}] = first;
  pending.delete(key);
  clearTimeout(timer);
  try {
    // One shared scratch surface, at most one portrait per frame. The caller
    // holds a bounded cache of finished images, never a WebAssembly instance.
    driver ??= new NativeModels(COVER_W,COVER_H);
    const src = photo(driver,job);
    for (const receive of readers) receive(src);
  } catch {
    // Canvas allocation, WebAssembly or PNG encoding may fail under pressure.
    // The already visible classic image stays in place.
    driver?.dispose();
    driver = undefined;
  }
  if (pending.size) raf=requestAnimationFrame(pump);
  timer = window.setTimeout(()=>{ driver?.dispose(); driver=undefined; },1800);
}

export function requestCover(key: string, job: Job, read: (src: string)=>void) {
  if (!canModel()) return () => {};
  const item = pending.get(key) ?? {job,readers:new Set<(url:string)=>void>()};
  pending.set(key,item);
  item.readers.add(read);
  void prepareModels().then(ok=>{
    if (!ok) { pending.clear(); return; }
    if (!raf && pending.size) raf=requestAnimationFrame(pump);
  });
  return () => {
    item.readers.delete(read);
    if (!item.readers.size && pending.get(key)===item) pending.delete(key);
  };
}

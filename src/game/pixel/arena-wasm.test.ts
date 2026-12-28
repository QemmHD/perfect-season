// Codex (OpenAI) · Astra. Load the actual shipping module without a browser or network.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeCam } from '../hoops2/camera';
import { drawCourtFloor } from '../hoops2/floor';
import { ArenaFloor, ArenaTrial, winsTrial } from './arena-wasm';
import type { FieldTex } from './persp';

const block = (n: number) => Uint32Array.from({length:n}, (_,i) => (Math.imul(31781,i) | 0xff000000) >>> 0);
const makeTexture = ():FieldTex => ({
  lv:[4,2,1].map(k=>({ w:64*k,h:72*k,k,px:block(64*72*k*k) })),
  x0:-32, y0:-10, dark:0xff112233, wallY:56, wallH:12, wallK:4,
  wall:block(48*257), wallW:257, sky:block(256),
});
const camera = (w=195,h=357,yaw=0) =>
  makeCam(w,h,{safeTop:44,safeBottom:h-70,land:w>h},yaw,1.02,7,19,.01);

async function loadFixture() {
  const fs = await import('node:fs' as string) as { readFileSync(name:string):Uint8Array };
  const bytes = new Uint8Array(fs.readFileSync('src/assets/astra/arena.wasm'));
  vi.stubGlobal('window', {});
  vi.stubGlobal('fetch', async()=>({ok:true, arrayBuffer:async()=>bytes.buffer}));
}
afterEach(()=>vi.unstubAllGlobals());

describe('Astra arena',()=>{
  it('requires a measured gain and ignores outliers and coarse clocks',()=>{
    const times=(ms:number)=>[100,50,10,...Array(14).fill(ms),0,0,0];
    expect(winsTrial(times(1),times(.93))).toBe(true);
    expect(winsTrial(times(1),times(.96))).toBe(false);
    expect(winsTrial(times(0),times(0))).toBe(false);
    expect(winsTrial(times(.2),times(0))).toBe(false);
  });
  it('casts identical pixels across resizes, odd dimensions, rotations and texture replacements',async()=>{
    await loadFixture();
    const floor=new ArenaFloor();
    expect(await floor.prepare()).toBe(true);
    let texture=makeTexture();
    for (const [w,h,q,yaw] of [[195,357,2,0],[253,205,1,-.17],[357,195,2,.21],[196,359,2,.06],[393,852,2,-.1]]) {
      if(w===196) {
        texture=makeTexture();
        texture.lv[0].px.fill(0xff336699);
      }
      const c=camera(w,h,yaw);
      const out=new Uint32Array(Math.ceil(w/q)*Math.ceil(h/q));
      const ref=out.slice();
      drawCourtFloor(c,texture,ref,q);
      expect(floor.draw(c,texture,out,q)).toBe(true);
      expect(out.findIndex((v,i)=>v!==ref[i])).toBe(-1);
      expect(new Set(out).size).toBeGreaterThan(8);
    }
    const c=camera(), out=new Uint32Array(c.W*c.H);
    expect(floor.draw(c,texture,out,2)).toBe(false);
    expect(floor.draw(c,{...texture,sky:new Uint32Array(1)},out,1)).toBe(false);
    floor.dispose();
    expect(floor.draw(c,texture,out,1)).toBe(false);
    expect(await floor.prepare()).toBe(false);
  });
  it('keeps the reference frame on disagreement, stops a pending trial and falls back on failure',async()=>{
    await loadFixture();
    const c=camera(), t=makeTexture(), out=new Uint32Array(c.W*c.H);
    const a=new ArenaTrial();
    await a.start();
    expect(a.path).toBe('verify');
    a.cast(c,t,out,1,(_c,_t,p)=>{p.fill(7)});
    expect(a.path).toBe('script');
    expect(out.every(p=>p===7)).toBe(true);
    const b=new ArenaTrial(), pending=b.start();
    b.stop();
    await pending;
    expect(b.path).toBe('script');
    b.cast(c,t,out,1,drawCourtFloor);
    expect(out.some(p=>p!==7)).toBe(true);
  });
});

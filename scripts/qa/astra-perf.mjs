// Codex (OpenAI). Run on a local Vite dev server. The same camera poses and real
// texture in both paths, checking every pixel. Median warm time includes copies.
// PS_QA_PACKAGE_JSON=... PS_QA_URL=http://localhost:5173 node scripts/qa/astra-perf.mjs
import { createRequire } from 'node:module';
import { isolate, launch } from './browser.mjs';

const url = new URL(process.env.PS_QA_URL || 'http://localhost:5173');
if (!['localhost', '127.0.0.1'].includes(url.hostname)) throw Error('Serve a local copy');
const require = createRequire(process.env.PS_QA_PACKAGE_JSON || new URL('../../package.json', import.meta.url));
const useWebKit = process.env.WEBKIT === '1';
const b = useWebKit ? await require('playwright').webkit.launch() : await launch();
try {
  const ctx = await b.newContext({ serviceWorkers: 'block' });
  const blocked = await isolate(ctx);
  const page = await ctx.newPage();
  await page.route(url.href, r => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Court bench</title><script>window.__SOCCER__=true;window.__APP_VERSION__="bench"</script>' }));
  await page.goto(url.href);
  const result = await page.evaluate(async () => {
    const { ArenaFloor } = await import('/src/game/pixel/arena-wasm.ts');
    const { courtTexture } = await import('/src/game/pixel/persp.ts');
    const { makeCam } = await import('/src/game/hoops2/camera.ts');
    const { drawCourtFloor } = await import('/src/game/hoops2/floor.ts');
    const native = new ArenaFloor();
    const tex = courtTexture({ c1: '#075167', c2: '#49eedd', abbr: 'PS' });
    const start = performance.now();
    if (!await native.prepare()) throw Error('Wasm unavailable');
    const startup = performance.now() - start;
    const shots = [];
    for (const [w,h,q] of [[393,852,2],[320,568,2],[844,390,2],[430,932,2],[393,852,1]]) {
      const cams = Array.from({length:36},(_,i)=>makeCam(w,h,{safeTop: h>w?112:60, safeBottom:h-(h>w?192:85), land:w>h},
        0.2 * Math.cos(i/7), 0.89 + i%7 * 0.055, 8*Math.sin(i/4), 16+i%17, i%3*0.01));
      const ts = new Uint32Array(Math.ceil(w/q) * Math.ceil(h/q));
      const rust = ts.slice();
      const reference = i => drawCourtFloor(cams[i%36],tex,ts,q);
      const accelerated = i => { if (!native.draw(cams[i%36],tex,rust,q)) throw Error('Fallback'); };
      let mismatch=0;
      for (let i = 0; i < cams.length; i++) {
        reference(i); accelerated(i);
        for (let j = 0; j < ts.length; j++) if (ts[j] !== rust[j]) mismatch++;
      }
      const rounds = q === 1 ? 30 : 84;
      const time = draw => {
        const before = performance.now();
        for(let i=0; i<rounds;i++)draw(i);
        return (performance.now() - before) / rounds;
      };
      const a=[],d=[];
      for(let i=0;i<9;i++) {
        if(i%2) { d.push(time(accelerated)); a.push(time(reference)); }
        else { a.push(time(reference)); d.push(time(accelerated)); }
      }
      const median = xs => +xs.sort((a,b)=>a-b)[4].toFixed(4);
      shots.push({w,h,q,ts:median(a),rust:median(d),mismatch,pixels:ts.length*cams.length});
    }
    native.dispose();
    return {startup,shots};
  });
  console.log(JSON.stringify({ engine: useWebKit?'webkit':'chromium',version:b.version(),...result, blocked },null,2));
  if (blocked.length || result.shots.some(r=>r.mismatch)) process.exitCode=1;
} finally { await b.close(); }

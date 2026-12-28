// Codex (OpenAI) · Measure live defensive rendering on a disposable local
// profile using Vite. Geometry and inputs are identical in both conditions.
// No speed target, since hosted browsers share CPU with other processes.
import assert from 'node:assert/strict';
import { fixture, launch, require } from './browser.mjs';
import { waitForHome } from './fixtures.mjs';

const webkit = process.env.PS_QA_WEBKIT === '1';
const browser = webkit ? await require('playwright').webkit.launch() : await launch();
const sports = process.argv.slice(2);
const median = xs => xs.toSorted((a,b) => a-b)[Math.floor(xs.length/2)];
try {
  for (const sport of sports.length ? sports : ['nba','nfl','soccer']) {
    assert.ok(['nba','nfl','soccer'].includes(sport));
    for (const auto of [true,false,true]) {
      const { page, context, errors } = await fixture(browser,sport,'Astra QA',393,
        { isMobile:true,hasTouch:true },{ height:852,dsf:1,serialized:true,standalone:true,insets:[59,0,34,0] });
      page.setDefaultTimeout(90000);
      try {
        await waitForHome(page);
        await page.evaluate(async ({sport,auto}) => {
          const { MatchSurface } = await import('/src/game/pixel/surface.ts');
          // Override just the automatic cap in the disposable control page.
          // Forced 3D would also change the model atlas, confounding the result.
          if (!auto) MatchSurface.prototype.frame = () => {};
          const proto = sport==='nba' ? (await import('/src/game/hoops2/render.ts')).HoopsRenderer.prototype
            : sport==='nfl' ? (await import('/src/game/football2/render.ts')).FootballRenderer.prototype
            : (await import('/src/game/soccer2/render.ts')).SoccerRenderer.prototype;
          let previous = 0;
          const draw = proto.draw, samples = window.surfaceSamples = [];
          proto.draw = function(ctx,...args) {
            const start = performance.now();
            const result = draw.call(this,ctx,...args);
            samples.push({ delay:start-previous, cost:performance.now()-start, width:ctx.canvas.width, cached:this.surface.useFloor });
            previous = start;
            return result;
          };
        }, {sport,auto});
        await page.locator('.training-entry').first().tap();
        await page.locator('.camp-modes button').nth(1).tap();
        await page.locator('.camp-drills [data-drill=defend]').tap();
        await page.locator('.camp-brief .big').tap();
        await page.locator('.stop-turn[data-stop=live]').waitFor();
        if (sport==='nfl') await page.locator('.stop-turn .ps-ctl-a').tap();
        await page.keyboard.down('j');
        await page.waitForFunction(() => window.surfaceSamples.length >= 120);
        const samples = await page.evaluate(() => window.surfaceSamples.slice(6,120));
        assert.deepEqual(errors,[]);
        if (!auto) assert.ok(samples.every(x => !x.cached && x.width===786));
        const detail = [...new Set(samples.map(s=>s.width))].map(width => {
          const subset = samples.filter(s=>s.width===width);
          return { width, frames:subset.length, medianIntervalMs:+median(subset.map(s=>s.delay)).toFixed(2),
            medianDrawMs:+median(subset.map(s=>s.cost)).toFixed(2) };
        });
        console.log(JSON.stringify({ sport, webkit, auto, detail }));
      } finally { await context.close(); }
    }
  }
} finally { await browser.close(); }

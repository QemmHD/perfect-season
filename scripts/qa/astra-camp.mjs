// Codex (OpenAI). Browser practice, real controls and isolated synthetic clubs.
// First use scripts/qa/fixtures.mjs make --profiles standard. Set PS_QA_WEBKIT=1
// for WebKit. Set PS_QA_CAMP_FULL=1 to complete all forty live possessions.
import assert from 'node:assert/strict';
import { launch, fixture, shot, require } from './browser.mjs';
import { waitForHome } from './fixtures.mjs';

const webkit = process.env.PS_QA_WEBKIT === '1';
const full = process.env.PS_QA_CAMP_FULL === '1';
const browser = webkit ? await require('playwright').webkit.launch() : await launch();
const wanted = process.argv.slice(2);
const cases = [
  ['nba',393,852,[59,0,34,0]],
  ['nfl',320,568,[20,0,0,0]],
  ['soccer',393,852,[59,0,34,0]],
];
try {
  for (const [sport,width,height,insets] of cases) {
    if (wanted.length && !wanted.includes(sport)) continue;
    const {page,context,current,errors} = await fixture(browser,sport,'Astra QA',width,
      {hasTouch:true,isMobile:true},{height,insets,standalone:true,serialized:true,dsf:1});
    const snap = name => shot(page,'camp-'+sport+'-'+(webkit?'webkit':'chrome')+'-'+name);
    page.setDefaultTimeout(55000);
    try {
      await waitForHome(page);
      const before = await current();
      await page.locator('.training-entry').first().tap();
      const camp = page.locator('.camp-drills');
      await camp.waitFor();
      await page.getByRole('button',{name:'MY ULTIMATE TEAM'}).tap();
      const sides = page.getByRole('group',{name:'Drill type'});
      await sides.getByRole('button',{name:/DEFENSE/}).tap();
      assert.equal(await sides.locator('[aria-pressed=true]').count(),1);
      await snap('defense');
      const turn = page.locator('.stop-turn');
      const active = page.locator('.stop-turn[data-stop=live]');
      for (const id of sport==='soccer'?['saves','defend']:['defend']) {
        await camp.locator('[data-drill='+id+']').tap();
        await page.locator('.camp-brief .big').tap();
        await active.waitFor();
        const pause = turn.getByRole('button',{name:'Pause defense'});
        await pause.tap();
        await turn.locator('.ps-hud-sheet').waitFor();
        assert.doesNotMatch(await turn.innerText(),/LOSS|QUIT GAME|OFFENSE ONLY/);
        // The frozen view must also rotate when the sheet owns input.
        for (const [w,h] of [[height,width],[width,height]]) {
          await page.setViewportSize({width:w,height:h});
          await page.waitForFunction(wide => {
            const field=document.querySelector('.stop-turn canvas');
            if (!field || (field.width>field.height)!==wide) return false;
            return field.getContext('2d').getImageData(field.width>>1,field.height>>1,1,1).data[3]>0;
          },w>h);
          assert.match(await turn.innerText(),/REP 1\/10/);
        }
        await turn.getByRole('button',{name:'RESTART DRILL'}).tap();
        await active.waitFor();
        assert.match(await turn.innerText(),/REP 1\/10/);
        const count = full ? 10 : 1;
        for (let rep=1; rep<=count; rep++) {
          const live = active.filter({hasText:'REP '+rep+'/10'});
          await live.waitFor();
          if (id==='saves') {
            await live.locator(rep%2 ? '.ps-ctl-a' : '.ps-ctl-b').tap();
          } else {
            if (sport==='nfl') await live.locator('.ps-ctl-a').tap();
            if (rep===1) await live.locator('.ps-ctl-b').tap();
            await page.keyboard.down('j');
          }
          // On a busy device a full-frame screenshot can outlast the run-up.
          // Feed the real pointer input before recording the presentation.
          if (rep===1) {
            const labels = await turn.locator('.ps-bug-team i').evaluateAll(els=>els.map(e=>[e.clientWidth,e.scrollWidth]));
            for (const [w,content] of labels) assert.ok(w>=content,'clipped drill score label');
            await snap(id);
          }
          await live.waitFor({state:'detached',timeout:120000});
          await page.keyboard.up('j');
          await page.locator('.stop-turn[data-stop=result]').waitFor();
          assert.match(await turn.innerText(),/REP (WON|MISSED)/);
        }
        if (full) {
          await page.locator('.camp-score').waitFor();
          const result = await page.locator('.camp-results').innerText();
          assert.match(result,/YOU PLAYED\s+10\/10/);
          await snap(id+'-recap');
        } else {
          await active.filter({hasText:'REP 2/10'}).waitFor();
          await pause.tap();
        }
        await page.getByRole('button',{name:'BACK TO CAMP'}).tap();
        await camp.waitFor();
      }
      const after = await current();
      for(const key of ['coins','xp','inventory']) assert.deepEqual(after[key],before[key],key);
      for(const key of ['squad','owned','league','duplicateStorage','matches','record','packs'])
        assert.deepEqual(after.ut[key],before.ut[key],key);
      assert.deepEqual(errors,[]);
      console.log(sport,full?'full sets':'first rep, pause, restart and exit','passed');
    } catch(error) {
      await snap('failure').catch(()=>{});
      throw error;
    } finally { await context.close(); }
  }
} finally { await browser.close(); }

// Codex (OpenAI) · play both sides in a local Club Season, using only a disposable fixture.
// Requires the Vite server and scripts/qa/fixtures.mjs make --profiles standard.
import assert from 'node:assert/strict';
import { launch, fixture, shot, require } from './browser.mjs';
import { waitForHome, openUt } from './fixtures.mjs';

const webkit = process.env.PS_QA_WEBKIT === '1';
process.env.PW_TEST_SCREENSHOT_NO_FONTS_READY = '1';
const browser = webkit ? await require('playwright').webkit.launch() : await launch();
const sports = process.argv.slice(2);
const cases = [
  ['nba', 393, 852, [59,0,34,0]],
  ['nfl', 320, 568, [20,0,0,0]],
  ['soccer', 430, 932, [59,0,34,0]],
];
try {
  for (const [sport, width, height, insets] of cases) {
    if (sports.length && !sports.includes(sport)) continue;
    const { page, context, current, errors } = await fixture(browser, sport, 'Astra QA', width,
      { hasTouch:true, isMobile:true }, { insets, height, serialized:true, standalone:true, dsf:1 });
    page.setDefaultTimeout(18000);
    const label = 'defense-' + (webkit ? 'webkit-' : '') + sport;
    page.on('console', m => {
      if (m.type() === 'error' && /Solo defense|two children with the same key/.test(m.text())) errors.push(m.text().slice(0,340));
    });
    const league = page.locator('.league-page');
    const field = page.locator('.stop-turn');
    const active = page.locator('.stop-turn[data-stop=live]');
    const screen = name => shot(page, label+'-'+name);
    const open = async () => {
      await waitForHome(page);
      await openUt(page);
      for (let i=0; i<4 && await page.locator('[role=dialog]').count(); i++) {
        await page.keyboard.press('Escape');
        await page.waitForTimeout(290);
      }
      await page.locator('.ut-tabs button').filter({hasText:/PLAY/}).tap();
      await page.locator('.play-discovery .stop-option').waitFor();
    };
    try {
      await open();
      const before = await current();
      const opts = page.locator('.play-discovery .stop-toggle button');
      assert.equal(await opts.nth(0).getAttribute('aria-pressed'),'true');
      await opts.nth(1).tap();
      assert.equal(await opts.nth(1).getAttribute('aria-pressed'),'true');
      await opts.nth(0).tap();
      await page.waitForTimeout(400);
      await screen('play');
      await page.locator('.play-mode').filter({hasText:/Club Season/i}).tap();
      await league.locator('.utb-level').nth(1).tap();
      await league.locator('.ut-cta-bar button.primary').tap();
      await league.locator('.league-next .stop-toggle').waitFor();
      const lineup = await current();
      assert.equal(lineup.ut.league.active.round,0);
      await page.waitForTimeout(360);
      await screen('league');
      // Observe the turn boundaries from mount, including very quick steals where
      // Playwright may still be taking the previous screenshot. Never let a locator
      // for the first possession silently rebind to the second one.
      await page.evaluate(() => {
        window.turns = [];
        const ob = new MutationObserver(() => {
          const root = document.querySelector('.stop-turn');
          const phase = root?.dataset.stop ?? 'offense';
          const period = root?.querySelector('.ps-bug-per')?.innerText.split('\n')[0] ?? '';
          const stamp = (phase+' '+period).trim();
          if (window.turns.at(-1) !== stamp) window.turns.push(stamp);
        });
        ob.observe(document.body, {subtree:true, childList:true, attributes:true, attributeFilter:['data-stop']});
      });
      await league.locator('.league-next .btn.primary').tap();
      const action = page.locator({nba:'.hg2-nba .ps-ctl-a',nfl:'.fb2-ctl.a[aria-label=SNAP]',soccer:'.sc2-ctl-a'}[sport]);
      await action.waitFor({timeout:45000});
      await page.waitForTimeout(470);
      await screen('kick');
      if (sport === 'nfl') {
        // No user-controlled passing on this drive. Deliberately take a sack if possible.
        for (let i=0;i<24 && !(await field.count());i++) {
          const choice = page.locator('.fb2-ctl.a').filter({hasText:/SNAP|PUNT|GO|KICK/});
          if (await choice.count()) await choice.first().tap({timeout:2000}).catch(()=>{});
          await page.waitForTimeout(900);
        }
      } else {
        await action.tap();
        if (sport==='soccer') {
          await page.waitForTimeout(600);
          if (!(await field.count()) && await action.isVisible()) await action.tap();
        }
      }
      await active.waitFor({timeout:55000});
      const elements = await active.evaluate(el=>{
        const rect = e=>e.getBoundingClientRect();
        const c = rect(el.querySelector('canvas'));
        const top = rect(el.querySelector('.ps-bug')).y;
        const b = [...el.querySelectorAll('.ps-ctl-btn')].map(e=>{
          const {x,y,width,height} = rect(e);
          return {label:e.innerText, w:width, h:height, hit:e.contains(document.elementFromPoint(x+width/2,y+height/2))};
        });
        return {top,b,width:c.width,height:c.height, text:el.innerText};
      });
      assert.equal(elements.width,width);
      assert.equal(elements.height,height);
      assert.ok(elements.top>=insets[0]-1);
      assert.ok(elements.b.length===3 && elements.b.every(e=>e.w>=43&&e.h>=43&&e.hit),JSON.stringify(elements));
      assert.ok(await page.locator('.arcade-full[data-defending][inert]').count()===1);
      assert.match(elements.text, /DEF 1\//);
      await screen('live');
      await active.locator('.ps-ctl-c').tap();
      await active.locator('.ps-hud-pause').tap();
      await field.locator('.ps-hud-sheet').waitFor();
      await screen('pause');
      await field.locator('.ps-hud-sheet-btn.primary').tap();
      // The challenge can be successful instantly. Take the shot of the end
      // pose only if still visible. The observer above records the actual order.
      if (await active.count()) {
        const first = await active.locator('.ps-ctl-a').elementHandle({timeout:800}).catch(()=>null);
        if (first) await first.tap({timeout:900}).catch(async e => {
          if (await first.isVisible().catch(()=>false)) throw e;
        });
      }
      if (sport === 'nba') {
        await page.waitForFunction(() => window.turns.includes('result DEF 1/16'), null, {timeout:47000});
        if (await page.locator('.stop-turn[data-stop=result]').count()) await screen('outcome');
        await field.waitFor({state:'detached'});
        assert.equal(await page.locator('.arcade-full[data-defending]').count(),0);
        await action.tap();
        await active.waitFor({timeout:46000});
        const turns = await page.evaluate(() => window.turns);
        assert.deepEqual(turns.filter(t=>t.startsWith('intro DEF')), ['intro DEF 1/16', 'intro DEF 2/16'], JSON.stringify(turns));
        assert.deepEqual(turns.filter(t=>t.startsWith('live DEF')), ['live DEF 1/16', 'live DEF 2/16'], JSON.stringify(turns));
        assert.match(await active.locator('.ps-bug-per').innerText(),/2\/16/);
      }
      await active.locator('.ps-hud-pause').tap();
      if (sport === 'nfl') {
        await field.locator('.stop-coach').tap();
        await field.waitFor({state:'detached'});
        await page.locator('.fb2 .ps-hud-pause,.fb2 button[aria-label=Pause]').first().tap();
        await page.locator('.fb2-pm-row.quit').tap();
        await page.locator('.fb2-pm-confirm .fb2-pm-row.quit').tap();
      } else {
        await field.locator('.ps-hud-sheet-btn.danger').tap();
        await field.locator('.ps-hud-sheet-btn.danger.solid').tap();
      }
      await page.locator('.utm-result').getByRole('button',{name:'DONE'}).tap();
      await league.locator('.league-next').waitFor();
      const saved=await current(), state=saved.ut.league.active;
      assert.equal(state.round,1);
      assert.equal(state.teams[0].l,1);
      assert.equal(saved.coins,before.coins);
      assert.equal(saved.xp,before.xp);
      assert.deepEqual(saved.ut.owned,before.ut.owned);
      assert.deepEqual(saved.ut.squad,before.ut.squad);
      await page.reload({waitUntil:'domcontentloaded'});
      await open();
      assert.deepEqual((await current()).ut.league.active,state);
      assert.deepEqual(errors,[]);
      console.log(label,'PASS',elements.text.slice(0,120).replaceAll('\n',' '));
    } catch(e) {
      console.error(label, await page.evaluate(()=>window.turns).catch(()=>[]), errors.slice(-3), (await page.locator('body').innerText().catch(()=>'' )).slice(-480));
      await screen('error').catch(()=>{});
      throw e;
    } finally { await context.close(); }
  }
} finally { await browser.close(); }

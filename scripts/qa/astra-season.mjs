// Codex (OpenAI) · real Club Season UI, isolated local saves and offline opponents.
// A phone plays and forfeits one fixture. Only the calendar fast-forward uses
// direct settlement, on a disposable profile, with no reward calls.
import assert from 'node:assert/strict';
import { launch, fixture, shot } from './browser.mjs';
import { waitForHome, openUt } from './fixtures.mjs';

const browser = await launch();
try {
  for (const [sport, width, height, insets, rounds, clubs, stats] of [
    ['soccer', 393, 852, [59,0,34,0], 38, 20, 3],
    ['nfl', 320, 568, [20,0,0,0], 17, 32, 7],
    ['nba', 430, 932, [59,0,34,0], 82, 30, 3],
  ]) {
    const { page, context, current, errors } = await fixture(browser, sport, 'Astra QA', width,
      { hasTouch: true, isMobile: true }, { insets, height, serialized: true, standalone: true, dsf: 1 });
    page.setDefaultTimeout(16000);
    const snap = async name => {
      await page.waitForTimeout(250);
      await shot(page, 'season-' + sport + '-' + name);
    };
    const league = page.locator('.league-page');
    const open = async () => {
      await waitForHome(page);
      await openUt(page);
      for (let i=0; i<4 && await page.locator('[role=dialog]').count(); i++) {
        await page.keyboard.press('Escape');
        await page.waitForTimeout(300);
      }
      await page.locator('.ut-tabs button').filter({ hasText: /PLAY/ }).tap();
      if (!await league.count()) await page.locator('.play-mode').filter({ hasText: /Club Season/i }).tap();
      await league.waitFor();
    };
    const tab = async title => {
      await league.locator('.league-tabs button').filter({ hasText: title }).tap();
      await page.waitForTimeout(180);
    };
    const fit = async () => {
      const dims = await league.evaluate(el => ({view: el.clientWidth, content: el.scrollWidth, top: el.scrollTop}));
      assert.ok(dims.content <= dims.view + 1 && dims.view >= width - 50, sport+' width '+JSON.stringify(dims));
    };
    try {
      await open();
      const before = await current();
      assert.equal(before.ut.league?.active, undefined);
      await league.locator('.league-banner').waitFor();
      await snap('setup');
      await fit();
      assert.equal(await league.locator('.utb-level').count(), 4);
      await league.locator('.utb-level').nth(1).tap();
      await league.locator('.ut-cta-bar button.primary').tap();
      await league.locator('.league-next').waitFor();
      await league.locator('.league-scout').waitFor();
      await snap('opponent');
      await fit();
      const start = (await current()).ut.league.active;
      assert.equal(start.teams.length, clubs);
      assert.equal(start.level, 'pro');
      assert.equal(start.round, 0);
      await tab('Standings');
      assert.equal(await league.locator('.league-table tbody tr').count(), clubs);
      await fit();
      await tab('Schedule');
      await league.getByRole('button', { name: /REST OF SCHEDULE/ }).tap();
      assert.equal(await league.locator('.league-schedule-row').count(), rounds);
      await fit();
      await tab('Stats');
      const keys = league.locator('.league-categories button');
      assert.equal(await keys.count(), stats);
      await keys.last().tap();
      await fit();
      await tab('Season');
      let state = start;
      if (sport === 'soccer') {
        await league.locator('.league-next .btn.primary').tap();
        const pause = page.locator('.sc2-pause');
        await pause.waitFor({timeout: 30000});
        await page.locator('.sc2-ctl-a').tap();
        await page.waitForTimeout(550);
        await snap('game');
        await pause.tap();
        await page.locator('.sc2-sheet-btn.danger').tap();
        await page.locator('.sc2-sheet-btn.danger.solid').tap();
        await page.locator('.utm-result').getByRole('button',{name:'DONE'}).tap();
        await league.locator('.league-next').waitFor();
        const saved = await current();
        state = saved.ut.league.active;
        assert.equal(state.round, 1);
        assert.equal(state.results.length, 10);
        assert.equal(state.teams[0].l, 1);
        const loss = state.results.find(g => g.h === 0 || g.a === 0);
        assert.equal(loss.h === 0 ? loss.as-loss.hs : loss.hs-loss.as, 3);
        assert.equal(saved.coins, before.coins);
        assert.deepEqual(saved.ut.owned, before.ut.owned);
        assert.deepEqual(saved.ut.squad, before.ut.squad);
        await snap('results');
      }
      await page.reload({waitUntil:'domcontentloaded'});
      await open();
      await league.locator('.league-next').waitFor();
      assert.deepEqual((await current()).ut.league.active, state);
      const next = await page.evaluate(async () => {
        const { loadProfile, saveProfile } = await import('/src/lib/profile.ts');
        const { leagueRequest, settleLeague } = await import('/src/ut/league.ts');
        const p = loadProfile();
        for (let i = 0; i < 112 && p.ut.league.active.phase !== 'complete'; i++) {
          const s = p.ut.league.active;
          const us = s.sport === 'soccer' ? 2 : 24;
          const them = s.sport === 'soccer' ? (s.phase === 'playoffs' ? 2 : 1) : 10;
          p.ut = settleLeague(p.ut, leagueRequest(s), { us, them, won: true });
        }
        if (!saveProfile(p)) throw Error('local synthetic save');
        return p.ut.league.active;
      });
      assert.equal(next.phase, 'complete');
      assert.equal(next.champion, 0);
      await page.reload({waitUntil:'domcontentloaded'});
      await open();
      await league.locator('.league-finale').waitFor();
      await snap('champion');
      await fit();
      await tab('Stats');
      for (let i=0; i<stats; i++) {
        await keys.nth(i).tap();
        assert.ok(await league.locator('.league-leaders .league-player').count() > 0, sport+' category '+i);
      }
      await snap('stats');
      await fit();
      await tab('Schedule');
      await league.locator('.league-bracket summary').tap();
      await fit();
      if (sport === 'soccer') {
        assert.equal(next.results.length, 387);
        assert.match(await league.locator('.league-bracket').innerText(), /YOU ON PENS/i);
        await snap('final');
      }
      const final = await current();
      assert.deepEqual(final.ut.owned, before.ut.owned);
      assert.deepEqual(final.ut.squad, before.ut.squad);
      assert.equal(final.coins, before.coins);
      assert.deepEqual(errors, []);
      console.log('Club Season QA', JSON.stringify({ sport,width,rounds,clubs,stats,results:next.results.length }));
    } catch (e) {
      console.error('Club Season QA',sport,String(e).slice(0,780),errors,(await page.locator('body').innerText()).slice(-540));
      await snap('error');
      throw e;
    } finally { await context.close(); }
  }
} finally { await browser.close(); }

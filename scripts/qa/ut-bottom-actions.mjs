// Codex (OpenAI) · Scaled mobile stages. Local, disposable, serialized save fixtures.
// PS_QA_WEBKIT=1 node scripts/qa/ut-bottom-actions.mjs  (unset for Chromium)
import assert from 'node:assert/strict';
import { fixture, FONT_HOSTS, launch, require, shot } from './browser.mjs';
import { openUt, waitForHome } from './fixtures.mjs';

FONT_HOSTS.length = 0; // Close the fixture's external font exception for this process.
const webkit = process.env.PS_QA_WEBKIT === '1';
const browser = webkit ? await require('playwright').webkit.launch() : await launch();
const engine = webkit ? 'webkit' : 'chromium';
const phones = [
  ['nfl', 320, 568, [20, 0, 0, 0]],
  ['soccer', 393, 852, [59, 0, 34, 0]],
  ['nba', 430, 932, [59, 0, 34, 0]],
];
try {
  for (const [sport, width, height, insets] of phones) {
    const { page, context, errors, current } = await fixture(browser, sport, 'QA Club', width,
      { isMobile: true, hasTouch: true, serviceWorkers: 'block' },
      { height, insets, standalone: true, serialized: true, profile: 'checkpoint', dsf: 1 });
    page.setDefaultTimeout(30000);
    const label = 'actions-' + engine + '-' + width;
    const gaps = {};
    async function check(name, button, scroller, tabs = '.ut-tabs') {
      await page.locator(button).waitFor();
      // Measure before tapping. Playwright's auto-scroll can hide a clipped button.
      const samples = await page.evaluate(async ({ button, scroller, tabs }) => {
        const b = document.querySelector(button), s = document.querySelector(scroller), nav = document.querySelector(tabs);
        const frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const samples = [];
        for (const fraction of [0, 0.5, 1]) {
          s.scrollTop = (s.scrollHeight - s.clientHeight) * fraction;
          await frame();
          const box = b.getBoundingClientRect();
          const gap = nav.getBoundingClientRect().top - box.bottom;
          const hit = [box.top + 2, box.top + box.height / 2, box.bottom - 2]
            .every(y => b.contains(document.elementFromPoint(box.left + box.width / 2, y)));
          samples.push({ hit, gap: Math.round(gap), h: Math.round(box.height), y: Math.round(box.y),
            scroll: s.scrollTop, clear: s.getBoundingClientRect().bottom <= box.top + 1,
            fits: box.left >= 0 && box.right <= innerWidth + 1 && s.scrollWidth <= s.clientWidth + 1 });
        }
        return samples;
      }, { button, scroller, tabs });
      const fail = label + ' ' + name + ' ' + JSON.stringify(samples);
      for (const s of samples) {
        assert.ok(s.hit && s.fits && s.clear && s.h >= 44 && s.gap >= 6 && s.gap <= 17, fail);
        assert.ok(Math.abs(s.y - samples[0].y) <= 1, fail);
      }
      if (name.startsWith('cup') || width === 320) assert.ok(samples[2].scroll > 0, fail);
      gaps[name] = samples[0].gap;
      if (process.env.PS_QA_ACTION_SHOTS === '1') await shot(page, label + '-' + name);
    }

    try {
      await waitForHome(page, 'checkpoint');
      await page.locator('.home .continue-card').waitFor();
      await page.locator('.home .playbar button').tap({ trial: true });
      await check('home', '.home .playbar button', '.home-scroll', '.tabs');
      await openUt(page);
      for (let i = 0; i < 4 && await page.locator('[role=dialog]').count(); i++) {
        await page.keyboard.press('Escape');
        await page.waitForTimeout(300);
      }
      const before = await current();
      await page.locator('.ut-tabs button').filter({ hasText: /PLAY/ }).tap();
      await page.locator('.play-mode').filter({ hasText: /Club Season/i }).tap();
      const start = '.league-page .ut-cta-bar button.primary';
      await page.locator('.league-page .utb-level').last().tap();
      await check('season', start, '.league-page > .hq-page');
      await page.locator(start).tap();
      await page.locator('.league-next').waitFor();
      assert.equal((await current()).ut.league.active.level, 'legend');

      await page.locator('.ut-back').tap();
      await page.locator('.play-mode').filter({ hasText: /Club Cups/i }).tap();
      const picks = page.locator('.cup-pick');
      await picks.first().waitFor();
      const difficulty = page.getByRole('combobox', { name: 'Cup difficulty' });
      if (process.env.PS_QA_ACTION_SHOTS === '1') await shot(page, label + '-open');
      assert.ok(await difficulty.evaluate(el => {
        const r = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(r.x + r.width / 2, r.bottom - 2));
      }), label + ' difficulty visible on Open Cup');
      await picks.nth(1).tap();
      await check('cupSilver', '.cup-go', '.cup-details');
      await picks.first().tap();
      await difficulty.selectOption('pro');
      await check('cupEntry', '.cup-go', '.cup-details');
      await page.getByRole('button', { name: 'ENTER OPEN CLUB CUP' }).tap();
      await page.locator('.cup-opponent').waitFor();
      await check('cupPlay', '.cup-go', '.cup-details');
      await page.getByRole('button', { name: 'RETIRE THIS ENTRY' }).tap();
      await page.getByRole('button', { name: 'KEEP PLAYING' }).tap();
      await page.getByRole('dialog').waitFor({ state: 'hidden' });
      await page.getByRole('button', { name: 'PLAY QUARTERFINAL' }).tap({ trial: true });
      const after = await current();
      assert.equal(after.ut.cup.active.level, 'pro');
      assert.equal(after.ut.cup.active.round, 0);
      assert.deepEqual(after.ut.owned, before.ut.owned);
      assert.deepEqual(after.ut.squad, before.ut.squad);
      assert.equal(after.coins, before.coins);
      assert.deepEqual(errors, []);
      console.log(label, JSON.stringify({ sport, gaps }));
    } catch (error) {
      console.error(label, errors);
      await shot(page, label + '-failure');
      throw error;
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}

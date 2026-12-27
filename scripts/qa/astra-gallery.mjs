// Codex (OpenAI). Synthetic club only, localhost and the per-run mock count route.
// No sends to Supabase, live Nostr relays or real profiles.
import assert from 'node:assert/strict';
import { launch, fixture, shot } from './browser.mjs';
import { waitForHome, openUt } from './fixtures.mjs';

const browser = await launch();
const active = { total: 32, rev: 40 };
try {
  for (const [sport, width, height, insets] of [
    ['nba', 393, 852, [59,0,34,0]], ['nfl', 320, 568, [20,0,0,0]], ['soccer', 440, 956, [62,0,34,0]],
  ]) {
    const { page, context, current, errors } = await fixture(browser, sport, 'Astra QA', width,
      { hasTouch: true, isMobile: true }, { insets, height, serialized: true, standalone: true, dsf: 1 });
    page.setDefaultTimeout(30000);
    const snap = async name => {
      await page.waitForTimeout(200);
      await shot(page, 'gallery-' + sport + '-' + name);
    };
    try {
      await waitForHome(page);
      const c = await page.evaluate(async () => {
        const { getPool } = await import('/src/ut/pool.ts');
        const { loadProfile, saveProfile } = await import('/src/lib/profile.ts');
        const { organizeStorage } = await import('/src/ut/storage.ts');
        const pool = await getPool();
        const p = loadProfile();
        const used = new Set(p.ut.owned.map(card => card.cardId));
        const rc = [...pool.base.values()].find(card => card.line.kind === 'season' && card.ovr >= 90 && !used.has(card.line.id));
        const cardId = rc.line.id;
        const copies = [12, 13].map((serial,i) => ({
          cardId, uid: 'gallery-qa-' + serial, xp: 4, level: i ? 1 : 4, at: 500 + i,
          mint: { serial, totalAtPull:32, activeAtPull:32, namespace:'inspect', requestId: 'test-' + serial },
        }));
        p.ut = organizeStorage(p.ut, copies);
        if (!saveProfile(p)) throw Error('Could not set up synthetic gallery profile');
        return { cardId, name:rc.line.name };
      });
      active.total = 32;
      active.rev = 40;
      const queries = [];
      await page.route('**/functions/v1/card-registry**', async route => {
        const headers = { 'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'GET,POST,OPTIONS' };
        const method = route.request().method();
        if (method === 'OPTIONS') return route.fulfill({status:204,headers});
        if (method !== 'GET') return route.fulfill({status:503,headers,json:{error:'offline fixture'}});
        const params = new URL(route.request().url()).searchParams;
        const ids = JSON.parse(params.get('ids') ?? '[]');
        queries.push({ids, ns:params.get('ns')});
        return route.fulfill({ status:200, headers, json:{
          counts:{[c.cardId]:32}, activeCounts:{[c.cardId]:active.total}, versions:{[c.cardId]:active.rev},
        }});
      });
      await page.reload({waitUntil:'domcontentloaded'});
      await waitForHome(page);
      const before = await current();
      assert.equal(before.ut.owned.filter(x => x.cardId === c.cardId).length, 2);
      await openUt(page);
      for (let i=0; i<4 && await page.locator('[role=dialog]').count(); i++) {
        await page.keyboard.press('Escape');
        await page.waitForTimeout(300);
      }
      await page.locator('.ut-tabs button').filter({hasText:/CLUB/}).click();
      await page.getByRole('tab',{name:/COLLECTION/}).click();
      const book = page.locator('.astra-book');
      await book.waitFor();
      const button = name => page.getByRole('button',{name,exact:true});
      await snap('shelf');
      const dims = await book.evaluate(el => {
        const grid = el.querySelector('.ut-grid'), first = grid.firstElementChild;
        return { scroll:el.scrollWidth-el.clientWidth, columns:getComputedStyle(grid).gridTemplateColumns.split(' ').length,
          firstHeight:first.getBoundingClientRect().height, designHeight:first.offsetHeight,
          width:first.getBoundingClientRect().width, clearance:first.parentNode.children[5].getBoundingClientRect().top-first.getBoundingClientRect().bottom,
          scrollFilters:el.querySelector('[aria-label="Gallery ownership"]').scrollWidth - el.querySelector('[aria-label="Gallery ownership"]').clientWidth,
          badgeWidths:[...el.querySelectorAll('.book-actions b')].map(el=>el.offsetWidth),
          fits:[...grid.children].every(c => c.getBoundingClientRect().right <= innerWidth + 1 && c.getBoundingClientRect().left >= -1) };
      });
      assert.ok(dims.fits && dims.scroll <= 1 && dims.columns >= 3 && dims.designHeight >= 120
        && dims.clearance >= 6 && dims.width >= 60 && dims.firstHeight >= 1.48 * dims.width
        && dims.scrollFilters <= 1 && dims.badgeWidths.every(n => n >= 18 && n <= 32), JSON.stringify(dims));
      await button('90+ overall').click();
      await button('SERIALS').click();
      const card = book.locator('.ut-book-card').filter({hasText:'OWNED ×2'}).first();
      await card.waitFor();
      await snap('serials');
      await card.click();
      const detail = page.locator('.book-edition');
      const number = detail.locator('.book-serial > b');
      await detail.waitFor();
      assert.equal((await number.innerText()).replace(/\s/g,''),'12/32');
      await detail.locator('.book-copies button').filter({hasText:'#13'}).click();
      assert.equal((await number.innerText()).replace(/\s/g,''),'13/32');
      await snap('copy');
      active.total = 8;
      active.rev++;
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await page.waitForFunction(() => document.querySelector('.book-serial > b')?.textContent?.replace(/\s/g,'')==='13/8');
      await button('PLAYER').click();
      await detail.locator('.kit-view').waitFor();
      await button('Turn right').click();
      assert.equal(await detail.locator('.kit-angle').innerText(),'22.5°');
      await snap('model');
      await detail.getByRole('button',{name:'MANAGE THIS COPY'}).click();
      await page.locator('.player-tabs').waitFor();
      assert.match(await page.locator('.ut-card-serial').innerText(), /#13\b/);
      await page.keyboard.press('Escape');
      await page.locator('.player-tabs').waitFor({state:'detached'});
      await button('RESET').click();
      await book.locator('input[type=search]').fill(c.name);
      await book.locator('.ut-book-card').first().waitFor();
      await snap('search');
      await page.getByRole('button',{name:/^COLLECTION REWARDS/}).click();
      const rewards = page.locator('.book-prizes');
      await rewards.waitFor();
      await snap('rewards');
      // The first six goals are milestones. Select an incomplete franchise.
      await rewards.locator('.ut-book-goal').filter({hasText:'collection'}).getByRole('button',{name:'FIND'}).first().click();
      await book.locator('.book-target').waitFor();
      assert.equal(await book.locator('.ut-book-card.owned').count(),0);
      await snap('find');
      assert.ok(queries.some(q => q.ns === 'inspect' && q.ids.includes(c.cardId)));
      assert.ok(queries.every(q => q.ids.length >= 1 && q.ids.length <= 40));
      const after = await current();
      assert.deepEqual(before.ut.owned,after.ut.owned);
      assert.deepEqual(before.ut.squad,after.ut.squad);
      assert.deepEqual(before.ut.collectionClaims,after.ut.collectionClaims);
      assert.equal(before.coins,after.coins);
      assert.deepEqual(errors,[]);
      console.log('Collection QA', JSON.stringify({sport,width,dims,serials:['12/32','13/32','13/8'],queryCount:queries.length}));
    } catch (e) {
      console.error('Collection QA', sport, String(e).slice(0,780), errors, (await page.locator('body').innerText()).slice(-400));
      await snap('error');
      process.exitCode = 1;
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}

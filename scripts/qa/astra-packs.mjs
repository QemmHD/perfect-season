// Codex (OpenAI). Local serialized profiles only. Exercise purchases on these
// disposable copies and stop before any gifting, signing or publishing action.
import assert from 'node:assert/strict';
import { base, dismissPack, fixture, launch, require, shot } from './browser.mjs';
import { waitForHome } from './fixtures.mjs';

const webkit = process.env.PS_QA_BROWSER === 'webkit';
const instance = webkit ? await require('playwright').webkit.launch({ headless: true }) : await launch();
const app = new URL(base);
const browser = {
  async newContext(opts) {
    const context = await instance.newContext({ ...opts, serviceWorkers: 'block' });
    // Keep the helper's route restrictions. Also exclude the font CDN and
    // the localhost test relay. Allow only the app server and its Vite socket.
    await context.route(url => !['data:', 'about:', 'blob:'].includes(url.protocol) && url.origin !== app.origin,
      route => route.abort('blockedbyclient'));
    await context.routeWebSocket(url => url.host !== app.host, ws => ws.close());
    return context;
  },
};

const kinds = ['Lockdown', 'Prime Time'];
try {
  for (const [sport, width, height, counts, prices] of [
    ['nfl', 320, 568, [6, 12], [750, 2000]],
    ['soccer', 393, 852, [4, 9], [775, 2700]],
    ['nba', 320, 568, [3, 6], [1000, 3300]],
  ]) {
    const id = 'packs-' + (webkit ? 'wk' : 'cr') + '-' + sport + '-' + width + '-';
    const { page, context, current, errors } = await fixture(browser, sport, 'Astra QA', width,
      { isMobile: true, hasTouch: true },
      { insets: width === 320 ? [20, 0, 0, 0] : [59, 0, 34, 0], height, serialized: true, standalone: true, dsf: 1 });
    const save = async name => {
      await page.waitForTimeout(350);
      await shot(page, id + name);
    };
    const button = name => page.getByRole('button', { name, exact: true });
    const tap = name => button(name).tap();
    const align = selector => page.locator(selector).evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const fit = async selector => {
      const dims = await page.locator(selector).evaluate(el => ({
        cw: el.clientWidth, sw: el.scrollWidth, right: el.getBoundingClientRect().right, left: el.getBoundingClientRect().left,
      }));
      assert(dims.sw <= dims.cw + 2 && dims.left >= -2 && dims.right <= width + 2, selector + JSON.stringify(dims));
    };
    try {
      page.setDefaultTimeout(60000);
      await waitForHome(page);
      await page.evaluate(() => sessionStorage.setItem('ps-admin', '03'.repeat(32)));
      await tap('Settings');
      await tap('ADMIN');
      await page.getByRole('heading', { name: 'CONTROL ROOM' }).waitFor();
      await tap('SEND GIFTS');
      await tap('CHOOSE REWARDS');
      await tap('One more Icon pack');
      await tap('STORE PACKS');
      const before = await current();
      await align('.adm-match-offers');
      await fit('.admin');
      await save('studio');

      for (const [i, name] of kinds.entries()) {
        const k = name.toLowerCase().replace(' ', '');
        await tap('Preview ' + name);
        const dialog = page.getByRole('dialog', { name: 'Preview ' + name });
        await dialog.waitFor({ timeout: 120000 });
        await save(k + '-seal');
        await dialog.locator('.ut-cinema-open').tap();
        await dialog.locator('.ut-cinema-next,.ut-reveal-btns').first().waitFor();
        if (await dialog.locator('.ut-cinema-next').count()) await page.keyboard.press('Escape');
        await button('BACK TO PACK STUDIO').waitFor();
        const cards = dialog.locator('.ut-reveal-cell');
        assert.equal(await cards.count(), counts[i]);
        // Measure the cards themselves. The halo intentionally extends 6px.
        assert(await cards.evaluateAll(els => els.every(el => {
          const r = el.getBoundingClientRect();
          return r.left >= 0 && r.right <= innerWidth;
        })));
        await page.waitForFunction(() => [...document.querySelectorAll('.adm-sample-stage .ut-flip-front')]
          .every(c => c.querySelector('img.utc-px')?.naturalWidth > 0));
        await save(k + '-open');
        await tap('BACK TO PACK STUDIO');
        await dialog.waitFor({ state: 'detached' });
      }

      await tap('Gift Lockdown');
      await tap('MYSELF');
      await tap('CHOOSE QUANTITY');
      await tap('One more Lockdown pack');
      await fit('.adm-direct .admin-pack');
      await save('self');
      await tap('REVIEW GIFT');
      await button('GIVE TO ME').waitFor();
      const review = page.locator('.adm-gift-review li');
      assert.equal(await review.innerText(), '2 × Lockdown pack');
      await tap('REGULAR GIFTS');
      await tap('CHOOSE REWARDS');
      await tap('REVIEW GIFT');
      assert.equal(await review.innerText(), '1 × Icon pack');
      await tap('STORE PACKS');
      await tap('Gift Prime Time');
      await tap('ONE PLAYER');
      await page.locator('.admin-gift summary').filter({ hasText: 'Send to an offline player' }).tap();
      const input = page.getByPlaceholder('64-character public key');
      await input.fill('ab'.repeat(31));
      assert.equal(await button('CHOOSE QUANTITY').isDisabled(), true);
      await input.fill('ab'.repeat(32));
      await input.blur();
      await tap('CHOOSE QUANTITY');
      await tap('REVIEW GIFT');
      await button('SEND TO 1 PLAYER').waitFor();
      await fit('.admin');
      await save('direct-review');
      const rect = await button('SEND TO 1 PLAYER').boundingBox();
      assert(rect && rect.y + rect.height <= height, 'Review button below viewport');
      assert.equal(await button('SEND TO EVERYONE').count(), 0);
      assert.equal(await review.innerText(), '1 × Prime Time pack');
      const after = await current();
      assert.equal(after.coins, before.coins);
      assert.deepEqual(after.ut, before.ut);

      await tap('CLOSE ADMIN');
      await page.getByRole('button', { name: /Ultimate Team:/ }).tap();
      await page.locator('.ut-tabs button').filter({ hasText: 'STORE' }).tap();
      await align('.ut-shopitem.s-lockdown');
      await fit('.ut-shopitem.s-primetime');
      await fit('.ut-shopitem.s-lockdown');
      await save('store');
      for (const [i, name] of kinds.entries()) {
        const k = name.toLowerCase().replace(' ', '');
        await tap(name + ' odds');
        await fit('.ut-odds');
        await save(k + '-odds');
        const odds = page.locator('.ut-odds');
        if (i === 1) {
          const text = await odds.innerText();
          assert(text.includes('3%') && text.includes('97%'));
        } else assert.equal(await odds.locator('.ut-role').count(), counts[i]);
        await odds.locator('.btn').tap();
        await odds.waitFor({ state: 'detached' });
      }

      // Synthetic purchases. A second tap must not debit again, even if a
      // browser dispatches a tap to the aria-disabled button.
      for (const [i, name] of kinds.entries()) {
        const k = name.toLowerCase().replace(' ', '');
        const prior = await current();
        const offer = button('Buy ' + name + ' for ' + prices[i] + ' coins');
        await offer.tap();
        await page.locator('.ut-open-screen').waitFor();
        await dismissPack(page);
        const opened = await current();
        assert.equal(opened.coins, prior.coins - prices[i]);
        assert.equal(opened.ut.packsOpened, prior.ut.packsOpened + 1);
        assert.equal(opened.ut.owned.length - prior.ut.owned.length, counts[i]);
        assert.equal(opened.ut.content.pulls.a[k].n, 1);
        assert.equal(await offer.getAttribute('aria-disabled'), 'true');
        await offer.tap({ force: true });
        await page.waitForTimeout(800);
        assert.equal((await current()).coins, opened.coins);
        for (const card of prior.ut.owned) assert.deepEqual(opened.ut.owned.find(x => x.uid === card.uid), card);
        assert.deepEqual(opened.ut.packs, prior.ut.packs);
      }
      assert.deepEqual(errors, []);
      console.log(JSON.stringify({ id, counts, prices, previews: true, drafts: true, purchaseLimits: true, errors }));
    } finally {
      await context.close();
    }
  }
} finally {
  await instance.close();
}

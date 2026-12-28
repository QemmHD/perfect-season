// Codex (OpenAI). Run only against the local fixture app. Playwright terminates
// every relay socket in memory. No owner keys, relay server or live requests.
import assert from 'node:assert/strict';
import { finalizeEvent, generateSecretKey, getPublicKey, verifyEvent } from 'nostr-tools/pure';
import { base, fixture, launch, require, artifacts } from './browser.mjs';
import { waitForHome } from './fixtures.mjs';

import { join } from 'node:path';
const app = new URL(base);
const webkit = process.env.PS_QA_BROWSER === 'webkit';
const instance = webkit ? await require('playwright').webkit.launch({ headless: true }) : await launch();

function isolatedRelay(sport) {
  const events = [];
  const members = Array.from({ length: 3 }, (_, i) => ({
    sk: generateSecretKey(), name: i === 2 ? 'Third' : 'Teammate', present: true,
  }));
  while (getPublicKey(members[0].sk).slice(0, 4) === getPublicKey(members[1].sk).slice(0, 4))
    members[1].sk = generateSecretKey();
  let presence, nonce = 0, ack = true;
  function announce(person, here) {
    person.present = here;
    if (!presence) return;
    const e = finalizeEvent({
      kind: 25890, created_at: Math.floor(Date.now() / 1000), tags: [['t', 'ps1-online-inspect']],
      content: JSON.stringify({ name: person.name, sp: sport, st: here ? 'menu' : 'off', seq: ++nonce }),
    }, person.sk);
    presence.ws.send(JSON.stringify(['EVENT', presence.id, e]));
  }
  const beat = setInterval(() => members.filter(m => m.present).forEach(m => announce(m, true)), 9000);
  beat.unref();
  const browser = {
    async newContext(opts) {
      const context = await instance.newContext({ ...opts, serviceWorkers: 'block' });
      await context.route(u => !['data:', 'about:', 'blob:'].includes(u.protocol) && u.origin !== app.origin,
        r => r.abort('blockedbyclient'));
      await context.routeWebSocket(u => u.host !== app.host, ws => {
        if (new URL(ws.url()).host !== 'localhost:7777') return ws.close();
        // Never call connectToServer(). All replies are generated here.
        ws.onMessage(msg => {
          const [op, item, ...filters] = JSON.parse(String(msg));
          const reply = (...args) => ws.send(JSON.stringify(args));
          if (op === 'REQ') {
            if (filters.some(f => f.kinds?.includes(25890))) {
              presence = { ws, id: item };
              members.filter(m => m.present).forEach(m => announce(m, true));
            }
            reply('EOSE', item);
          } else if (op === 'EVENT') {
            if (item.kind === 30078 && item.tags.some(t => t[0] === 't' && t[1].startsWith('ps1-gift'))) {
              events.push(item);
              if (!ack) return;
            }
            reply('OK', item.id, true, '');
          }
        });
      });
      return context;
    },
  };
  return { browser, events, present: (i, here) => announce(members[i], here),
    key: i => getPublicKey(members[i].sk), confirm: yes => { ack = yes; }, close: () => clearInterval(beat) };
}

async function exercise(sport, width) {
  const relay = isolatedRelay(sport);
  const height = width === 320 ? 568 : 852;
  const { page, current, context, errors } = await fixture(relay.browser, sport, 'Owner QA', width,
    { isMobile: true, hasTouch: true },
    { insets: width === 320 ? [20, 0, 0, 0] : [59, 0, 34, 0], height, serialized: true, standalone: true, dsf: 1 });
  const b = name => page.getByRole('button', { name, exact: true });
  const tap = name => {
    if (process.env.PS_QA_TRACE) console.log(sport, name);
    return b(name).tap();
  };
  const align = el => el.evaluate(e => e.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const fit = async selector => {
    const ok = await page.locator(selector).evaluateAll(els => els.length && els.every(el => {
      const rect = el.getBoundingClientRect();
      return el.scrollWidth <= el.clientWidth + 2 && rect.left >= -1 && rect.right <= innerWidth + 1;
    }));
    assert(ok, selector + ' too wide or missing');
  };
  const rows = page.locator('.adm-player-results button');
  const editions = page.getByLabel('Reward card tier');
  const review = page.locator('.adm-gift-review');
  const finish = () => b('EDIT / SEND ANOTHER').waitFor();
  const check = (e, ids) => {
    assert(e && verifyEvent(e), 'missing or unsigned fixture');
    const keys = e.tags.filter(t => t[0] === 'p').map(t => t[1]);
    assert(keys.length === ids.length && ids.every(i => keys.includes(relay.key(i))), 'unexpected audience');
    return JSON.parse(e.content);
  };
  const snap = async name => {
    // Screenshots are limited to anonymous self, never player IDs or logs.
    await page.waitForTimeout(350);
    await page.screenshot({ path: join(artifacts, ['gifts', sport, width, name].join('-') + '.png'),
      animations: 'disabled', timeout: 60000 });
  };
  try {
    page.setDefaultTimeout(95000);
    await waitForHome(page);
    await page.evaluate(() => sessionStorage.setItem('ps-admin',
      Array.from(crypto.getRandomValues(new Uint8Array(32)), n => n.toString(16).padStart(2, '0')).join('')));
    await tap('Settings');
    await tap('ADMIN');
    await tap('SEND GIFTS');
    await tap('CHOOSE REWARDS');
    const original = await current();
    await tap('One more Icon pack');
    await align(page.locator('.adm-pack-group').first());
    await fit('.admin');
    await fit('.admin-pack:visible');
    const targets = page.locator('.adm-pack-group .chip:visible, .admin-nav button, .adm-categories button');
    assert(await targets.evaluateAll(els => els.every(el => {
      const { height, width } = el.getBoundingClientRect();
      return height >= 43 && width >= 43;
    })), 'small touch controls');
    await snap('packs');
    await tap('REVIEW GIFT');
    assert.equal(await review.locator('li').innerText(), '1 × Icon pack');
    await tap('GIVE TO ME');
    await finish();
    const afterIcon = await current();
    assert.deepEqual(afterIcon.ut.packs.slice(0, -1), original.ut.packs);
    assert.equal(afterIcon.ut.packs.at(-1).kind, 'admin-icon');
    assert.equal(await b('GIVE TO ME').count(), 0);
    await tap('EDIT / SEND ANOTHER');
    await tap('CLEAR REWARDS');
    await tap('Player cards');
    assert.ok(await editions.evaluate(el=>el.getBoundingClientRect().height>=43),'edition tap target');
    await editions.selectOption('standout');
    await rows.first().waitFor();
    const count = { nba: 8, nfl: 15, soccer: 11 }[sport];
    assert.equal(await rows.count(), count);
    assert(await rows.evaluateAll(els => els.every(el => {
      const r = el.querySelector('.utc').getBoundingClientRect();
      return Math.abs(r.height / r.width - 1.4) < 0.03;
    })), 'stretched card');
    if (sport !== 'soccer') {
      await editions.selectOption('goat');
      await rows.first().waitFor();
      await align(rows.first());
      await page.waitForFunction(() => [...document.querySelectorAll('.adm-player-results .utc')]
        .every(c => c.querySelector('img.utc-px')?.naturalWidth > 0));
      await snap('editions');
      const name = await rows.first().locator('span:last-child > b').last().innerText();
      await rows.first().tap();
      await tap('REVIEW GIFT');
      assert((await review.innerText()).includes(name));
      await tap('GIVE TO ME');
      assert.deepEqual((await current()).ut.packs, afterIcon.ut.packs, 'test identity cannot self-issue GOATs');
      await tap('BACK TO REWARDS');
      await editions.selectOption('standout');
    } else {
      assert.equal(await editions.locator('option[value=goat]').count(), 0);
    }
    await rows.first().tap();
    await tap('REVIEW GIFT');
    assert.equal(await review.locator('li').count(), 1);
    assert.match(await review.innerText(), /\d{4}-W\d{2}/);
    await tap('GIVE TO ME');
    await finish();
    assert.match((await current()).ut.packs.at(-1).kind, /^admin-card:.*%3Astandout%3A/);
    assert.equal(relay.events.length, 0);
    await tap('EDIT / SEND ANOTHER');
    await tap('CLEAR REWARDS');
    await tap('Packs');
    await tap('One more Icon pack');
    if (sport !== 'soccer') await tap('One more GOAT pack');
    await tap('CHANGE');
    await tap('CHOOSE PLAYERS');
    const online = page.locator('.admin-player');
    await online.nth(2).waitFor();
    const names = await online.locator('b').allInnerTexts();
    assert(new Set(names).size === 3, 'same name must be distinguishable');
    await online.first().tap();
    // Select by roster identity. The first two names deliberately match.
    const i = [0, 1].find(k => names[0].endsWith(relay.key(k).slice(0, 4)));
    assert(i !== undefined);
    await page.locator('.admin-gift summary').filter({ hasText: 'Send to an offline player' }).tap();
    const field = page.getByPlaceholder('64-character public key');
    await field.fill(relay.key(i).slice(1));
    assert(await b('CHOOSE REWARDS').isDisabled());
    await field.fill(relay.key(i));
    assert.equal(await page.locator('.adm-picked button').count(), 1);
    await field.fill('');
    await field.blur();
    await tap('CHOOSE REWARDS');
    await tap('REVIEW GIFT');
    relay.present(i, false);
    await page.waitForFunction(() => document.querySelectorAll('.admin-player').length === 2);
    assert((await review.innerText()).includes(names[0]));
    await fit('.adm-gift-review');
    await tap('SEND TO 1 PLAYER');
    await finish();
    const one = check(relay.events.at(-1), [i]);
    assert.equal(one.packs.icon, 1);
    if (sport !== 'soccer') assert.equal(one.packs.goat, 1);
    if (sport === 'nba') {
      await tap('EDIT / SEND ANOTHER');
      await tap('CHANGE');
      assert((await page.locator('.adm-picked button').innerText()).includes('Offline'));
      await page.locator('.adm-picked button').tap();
      assert(await b('CHOOSE REWARDS').isDisabled());
      await tap('RANDOM ONLINE');
      await tap('CHOOSE REWARDS');
      await tap('REVIEW GIFT');
      relay.confirm(false);
      await tap('SEND TO 2 PLAYERS');
      await b('RETRY SAME GIFT').waitFor();
      const first = relay.events.at(-1);
      check(first, [1 - i, 2]);
      relay.present(2, false);
      await page.waitForFunction(() => document.querySelector('.admin-random .note')?.textContent.includes('of 1 online'));
      relay.confirm(true);
      await tap('RETRY SAME GIFT');
      await finish();
      const retry = relay.events.at(-1);
      assert(first.id === retry.id && JSON.stringify(first) === JSON.stringify(retry), 'retry changed event');
      await tap('EDIT / SEND ANOTHER');
      await tap('CHANGE');
      await tap('EVERYONE');
      await tap('CHOOSE REWARDS');
      await tap('REVIEW GIFT');
      relay.confirm(false);
      await tap('SEND TO EVERYONE');
      await b('RETRY SAME GIFT').waitFor();
      const broadcast = relay.events.at(-1);
      assert(broadcast.tags.some(t => t[0] === 't' && t[1] === 'ps1-gift-studio-all-inspect'));
      await tap('BACK TO REWARDS');
      await tap('One more Icon pack');
      await tap('REVIEW GIFT');
      assert((await page.locator('.adm-delivery').innerText()).includes('new gift'));
      relay.confirm(true);
      await tap('SEND TO EVERYONE');
      await finish();
      const changed = relay.events.at(-1);
      assert(changed.id !== broadcast.id && check(changed, []).packs.icon === 2);
      assert.equal(relay.events.length, 5);
    }
    await tap('STORE PACKS');
    await tap('Gift Prime Time');
    await tap('ONE PLAYER');
    await online.first().waitFor();
    await online.first().tap();
    await tap('CHOOSE QUANTITY');
    await tap('REVIEW GIFT');
    await tap('SEND TO 1 PLAYER');
    await finish();
    assert.equal(check(relay.events.at(-1), [1 - i]).packs.primetime, 1);
    await tap('MY ACCOUNT');
    await page.locator('.adm-account summary').filter({ hasText: 'Give myself packs' }).tap();
    assert.equal(await b('+ICON PACK').count(), 1);
    assert.equal(await b('+GOAT PACK').count(), sport === 'soccer' ? 0 : 1);
    await fit('.admin');
    assert.deepEqual((await current()).ut.owned, original.ut.owned);
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ sport, width, webkit, count, timeoutAndRetry: sport === 'nba', isolatedEvents: relay.events.length }));
  } finally {
    relay.close();
    await context.close();
  }
}
try {
  for (const sport of (process.env.PS_ADMIN_SPORTS ?? 'nba,nfl,soccer').split(',')) {
    await exercise(sport, Number(process.env.PS_ADMIN_WIDTH ?? (sport === 'soccer' ? 393 : 320)));
  }
} finally {
  await instance.close();
}

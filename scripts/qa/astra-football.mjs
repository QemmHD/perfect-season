// Codex (OpenAI) · Astra. PS_QA_URL=http://127.0.0.1:5173/ node scripts/qa/astra-football.mjs
// Use Vite dev without HMR. Lab supplies the sample teams. No app account or external service.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { artifacts, base, launch } from './browser.mjs';
import { phone, report } from './nfl-lib.mjs';

// Force a fresh first down for each control path. Vite's ?slowmo multiplier
// lets a small fixed number of RAFs exercise the real 60 Hz engine on CI.
const seed = 'astra-phone-181229';
const url = new URL(base);
url.search = new URLSearchParams({
  arcade: '', sport: 'nfl', level: '0.74', rival: '0.43', seed,
  ns: 'inspect', relay: 'ws://localhost:7777', slowmo: '2'
});

// The Vite lab has no debugger API. Observe its real draw call and the renderer's
// own projection. Only DOM touches drive the play. Never alter a live play or RNG.
async function observe() {
  const [{ FootballRenderer }, engine, { hashString, rng }] = await Promise.all([
    import('/src/game/football2/render.ts'),
    import('/src/game/football2/engine.ts'),
    import('/src/engine/rng.ts')
  ]);
  const draw = FootballRenderer.prototype.draw;
  const qa = window.__astraNFL = { engine, hashString, rng, presses: [] };
  FootballRenderer.prototype.draw = function (...args) {
    const result = draw.apply(this, args);
    if (!this.replay && Object.keys(this.heads).length) {
      qa.play = args[1];
      qa.field = this;
    }
    return result;
  };
  document.addEventListener('pointerdown', e => {
    if (e.isTrusted && e.pointerType === 'touch') qa.presses.push(e.target.closest('button,.v2-stick')?.className);
  }, true);
  await document.fonts.ready;
}

function frame() {
  const { play: p, field, engine } = window.__astraNFL;
  const c = p.carrier;
  const lane = engine.keeperLane(p);
  return {
    call: p.call, run: p.run, concept: p.concept, t: p.t, phase: p.phase,
    mode: field.mode, keeper: p.option?.keep, lane, los: p.los,
    from: field.screenOf(p.qb.x, p.qb.y), to: field.screenOf(lane, p.los),
    dx: lane - p.qb.x, dy: p.los - p.qb.y, target: p.ball?.target,
    catcher: p.catcher?.id, caughtAt: p.carrierAt, end: p.end?.kind, burst: p.bursting,
    runner: c && { slot: c.slot, id: c.id, x: c.x, y: c.y, vx: c.vx, vy: c.vy }
  };
}

// Find a catch with room for a lateral cut in the *sample* matchup. Replay
// a copy at the exact release tick to avoid hard-coding a roster or forcing
// a completion. A bad actual throw, catch or unresponsive stick still fails.
function rehearsal(seed) {
  const { play, engine, rng, hashString } = window.__astraNFL;
  const slots = Object.fromEntries(play.bodies.map(b => [b.slot, structuredClone(b.p)]));
  const take = (...names) => names.map(s => slots[s]);
  const off = { qb: slots.QB, rb: slots.RB, te: slots.TE, wr: take('X', 'Z', 'SL'), ol: take('LT', 'LG', 'C', 'RG', 'RT') };
  const def = { dl: take('LE', 'LDT', 'RDT', 'RE'), lb: take('WLB', 'MLB', 'SLB'), cb: take('CB1', 'CB2'), s: take('FS', 'SS') };
  const ids = [...document.querySelectorAll('.fb2-icon')].filter(el => getComputedStyle(el).visibility === 'visible').map(el => +el.dataset.icon);
  ids.sort((a,b) => Number(a===6)-Number(b===6)); // prefer a wideout over a checkdown
  for (const id of ids) {
    const p = engine.lineUp(off, def, 'pass', play.concept, play.run, play.los, play.bx,
      rng(hashString('play:' + seed + ':0:0')), play.defIQ);
    p.passType = 'touch';
    engine.snap(p);
    for (let i = 0; i < Math.round(play.t * 60); i++) engine.step(p, 1 / 60, null);
    if (!engine.throwToReceiver(p, id) || p.ball?.target !== id) continue;
    for (let i = 0; i < 110 && p.phase === 'air'; i++) engine.step(p, 1 / 60, null);
    if (p.catcher?.id !== id || p.end) continue;
    const caught = p.t;
    // Cut across his incoming momentum. Coasting on a forgotten stick must fail.
    const sign = p.carrier.vx > 0 ? -1 : 1;
    for (let i = 0; i < 18 && !p.end; i++) {
      engine.setBurst(p, true);
      engine.step(p, 1 / 60, { x: sign, y: 0 });
    }
    if (!p.end && sign * p.carrier.vx > 3) return { id, sign, caught };
  }
  return null;
}

// Use the composited screenshot (including DOM above the canvas). Look for a
// broad solid dark tile in the action area rather than failing on jersey trim,
// stadium shadows, the narrow toast or the playbook's intentional backdrop.
async function checkScreen({ png, tray, receivers }) {
  const root = document.querySelector('.arcade-full.fb2');
  const [top, right, bottom, left] = window.__psInsets;
  const W = innerWidth, H = innerHeight;
  const check = (ok, why) => { if (!ok) throw Error(why); };
  const expect = selector => {
    const node = root.querySelector(selector);
    check(node, 'Missing ' + selector);
    return node;
  };
  const rect = el => el.getBoundingClientRect();
  const visible = el => getComputedStyle(el).visibility === 'visible' && rect(el).width > 0;
  const label = el => el.getAttribute('aria-label') || el.className;
  const overlap = (a,b) => Math.min(a.right,b.right)-Math.max(a.left,b.left) > 1 &&
    Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top) > 1;
  const canvas = rect(expect('canvas.hg2-canvas'));
  check(Math.abs(canvas.width-W)<1 && Math.abs(canvas.height-H)<1, 'Field does not fill the viewport');
  const bug = rect(expect('.v2-bug'));
  check(Math.abs(bug.top-top-4)<1, 'Scoreboard misses small-screen inset');
  expect('.v2-pause');
  expect('.v2-stick:not(.off)');
  expect('.fb2-ctl.a');
  const icons = [...root.querySelectorAll('.fb2-icon')].filter(visible);
  check(receivers ? icons.length >= 3 : !icons.length, 'Unexpected receiver count ' + icons.length);
  const boxes = [];
  for (const el of root.querySelectorAll('.v2-bug,.v2-pause,.v2-heat,.v2-toast,.fb2-tray,.fb2-ctl,.fb2-icon')) {
    if (!visible(el)) continue;
    const b = rect(el), name = label(el);
    const span = el.matches('.fb2-icon') && rect(el.firstElementChild);
    const box = { left: span ? Math.min(b.left,span.left) : b.left, right: span ? Math.max(b.right,span.right) : b.right,
      top: b.top, bottom: b.bottom, name };
    check(box.left>=left-1 && box.right<=W-right+1 && box.top>=top-1 && box.bottom<=H-bottom+1,
      'Clipped ' + JSON.stringify(box));
    for (const other of boxes) check(!overlap(box,other), 'Overlap ' + JSON.stringify([box,other]));
    boxes.push(box);
    if (el.matches('button')) {
      check(b.width>=43.5 && b.height>=43.5, 'Small target ' + name);
      check(el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)), 'Obstructed ' + name);
    }
  }
  check(!!root.querySelector('.fb2-tray') === tray, 'Play tray in wrong phase');
  if (tray) {
    const strip = expect('.fb2-tray-strip'), edge = rect(strip);
    const cards = [...strip.querySelectorAll('button')].slice(0,5);
    check(cards.length === 5 && cards[4].hasAttribute('data-book'), 'Missing play or tool');
    for (const card of cards) {
      const r = rect(card);
      check(r.width>=43.5 && r.height>=43.5 && r.left>=edge.left-1 && r.right<=edge.right+1 &&
        card.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)), 'Hidden tray item ' + label(card) + ' ' + JSON.stringify([r.left,r.right,edge.left,edge.right,strip.scrollLeft]));
    }
  }

  const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(png), c=>c.charCodeAt(0))], { type:'image/png' }));
  const ctx = new OffscreenCanvas(W,H).getContext('2d');
  ctx.drawImage(bitmap,0,0,W,H);
  bitmap.close();
  const data = ctx.getImageData(0,0,W,H).data;
  const step = 4, size = 48;
  const minY = Math.ceil(Math.max(bug.bottom+10,H*.25));
  let turf = 0, total = 0, black = 0;
  for (let y=minY; y<H*.73; y+=step) for(let x=W>>3; x<W*.875; x+=step) {
    const i=(y*W+x)*4;
    turf += data[i+1] > 48 && data[i+1] > data[i]+10 && data[i+1] > data[i+2]+6 ? 1 : 0;
    total++;
  }
  for (let y=minY; y+size<H*.78; y+=12) for(let x=Math.floor(W*.15); x+size<W*.85; x+=12) {
    let count = 0;
    for(let j=y; j<y+size; j+=step) for(let i=x; i<x+size; i+=step) {
      const k=(j*W+i)*4;
      if (Math.max(data[k],data[k+1],data[k+2])<25) count++;
    }
    black = Math.max(black,count/(size/step)**2);
  }
  check(turf/total>.045,'Blank field or missing turf');
  check(black<.96,'Dark rectangle covers the action area');
  return { receivers: icons.length, turf: +(turf/total).toFixed(2), darkest: +black.toFixed(2) };
}

async function tap(page, locator) {
  const point = await locator.evaluate(el => {
    const b = el.getBoundingClientRect(), x = b.x + b.width/2, y = b.y + b.height/2;
    if (!el.contains(document.elementFromPoint(x,y))) throw Error('Tap would miss ' + el.outerHTML.slice(0,100));
    return { x, y };
  });
  await page.touchscreen.tap(point.x, point.y);
}

// Leave virtual time stopped between inputs. Chromium still dispatches real
// touches. Button and receiver hit testing happens against the painted frame.
async function pressStick(page, cdp, dx, dy) {
  const start = await page.locator('.fb2 .v2-stick').evaluate(el => {
    const r = el.getBoundingClientRect(), x = Math.round(r.width*.51), y = Math.round(r.bottom-r.height*.43);
    if (!el.contains(document.elementFromPoint(x,y))) throw Error('Stick covered');
    return { x, y, travel: .625 * parseFloat(getComputedStyle(el).getPropertyValue('--stick-d')) };
  });
  const send = (type, point) => cdp.send('Input.dispatchTouchEvent', {
    type, touchPoints: point ? [{ x: point.x, y: point.y, id: 3, radiusX: 4, radiusY: 4 }] : []
  });
  await send('touchStart', start);
  const scale = start.travel / Math.hypot(dx,dy);
  await send('touchMove',{ x: start.x + dx*scale, y: start.y + dy*scale });
  await page.locator('.v2-stick.held.sprint').waitFor({state:'attached'});
  return () => send('touchEnd');
}

async function test(browser, viewport, run) {
  const { page, context, errors, viewport: v } = await phone(browser, { viewport, dsf: 2, reducedMotion: 'reduce' });
  const label = 'astra-nfl-' + v.w + 'x' + v.h;
  const job = run ? 'keeper' : 'pass';
  const capture = async stage => {
    const png = await page.screenshot({ type: 'png', scale: 'css', timeout: 12000 });
    writeFileSync(path.join(artifacts, label + '-' + stage + '.png'), png);
    const screen = await page.evaluate(checkScreen, { png: png.toString('base64'), tray: stage === 'tray', receivers: stage === 'pass' });
    console.log(label, stage, screen);
  };
  const advance = async ms => {
    await page.clock.runFor(ms);
    return page.evaluate(frame);
  };
  try {
    // nfl-lib guards the page, storage, WebSockets and service workers.
    // Restrict even the shared font exception and the local relay to this run.
    await context.route(url => /^(fonts\.googleapis\.com|fonts\.gstatic\.com)$/.test(url.hostname),
      route => route.fulfill({ status: 204 }));
    await context.routeWebSocket('**/*', ws => ws.close());
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'standalone', { configurable:true, get:()=>true });
    });
    page.on('console', msg => {
      if (msg.type()==='error' && msg.text().startsWith('[draw]')) errors.push(msg.text());
    });
    const cdp = await context.newCDPSession(page);
    await page.clock.install();
    await page.goto(url.href, { waitUntil:'domcontentloaded', timeout:90000 });
    const snap = page.locator('.fb2-ctl.a[aria-label="SNAP"]');
    await snap.waitFor({timeout:90000});
    await page.locator('.splash').waitFor({state:'detached'});
    await page.evaluate(observe);
    await page.waitForFunction(() => !!window.__astraNFL.play);
    page.setDefaultTimeout(6000);
    await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now()+10000)));
    const initial = await advance(32);
    assert.equal(initial.phase, 'pre');
    assert.equal(initial.mode, v.w > v.h ? 'side' : 'end');

    if (run) {
      await tap(page, page.locator('.v2-pause'));
      await page.locator('.fb2-pm-resume').waitFor({state:'attached'});
      for (const [width,height] of [[v.h,v.w],[v.w,v.h]]) {
        await page.setViewportSize({width,height});
        const frozen = await advance(112);
        assert.equal(frozen.t,initial.t,'Rotation advanced the paused play');
        assert.equal(frozen.mode,width>height?'side':'end');
        const filled = await page.locator('canvas.hg2-canvas').evaluate(canvas => {
          const ctx = canvas.getContext('2d');
          const {width:w,height:h} = canvas;
          return ctx.getImageData(w>>1,h>>1,1,1).data[3]===255;
        });
        assert.ok(filled,'Paused rotation erased the field');
      }
      await tap(page, page.locator('.fb2-pm-resume'));
      await advance(64);
      await page.locator('.fb2-pause-shade').waitFor({state:'detached'});
    }
    const strip = page.locator('.fb2-tray-strip');
    const flip = strip.locator('.tool[aria-pressed]');
    if (run) {
      await tap(page, flip);
      await strip.locator('.tool[aria-pressed=true]').waitFor({state:'attached'});
      await tap(page, flip);
      await strip.locator('.tool[aria-pressed=false]').waitFor({state:'attached'});
    }
    await tap(page, strip.locator('[data-book]'));
    const name = run ? 'Read Option' : 'Slants';
    const card = page.locator('dialog[open] .fb2-book-grid button').filter({hasText:name});
    await card.evaluate(el => el.scrollIntoView({block:'center',behavior:'instant'}));
    await tap(page, card);
    await page.locator('.fb2-book-shade').waitFor({state:'detached'});
    const called = await advance(32);
    assert.equal(called.call, run ? 'run' : 'pass');
    assert.equal(run ? called.run : called.concept, run ? 'option' : 'slants');
    assert.match(await strip.locator('[aria-checked=true]').getAttribute('aria-label'), new RegExp(name));
    if (run) await capture('tray');
    else assert.ok(await strip.locator('[aria-checked=true]').evaluate(el => {
      const b=el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));
    }), 'Selected pass outside viewport');
    await tap(page, snap);

    if (run) {
      await advance(256);
      const keep = page.locator('.fb2-ctl.option.keep,.fb2-ctl.option.give');
      const cue = await keep.textContent();
      await tap(page, keep);
      const read = await advance(112);
      assert.ok(read.keeper && read.t < .8, 'Keeper not locked before the exchange');
      assert.equal(await page.locator('.option.locked').getAttribute('aria-pressed'), 'true');
      const lift = await pressStick(page, cdp, read.to.x-read.from.x, read.to.y-read.from.y);
      const play = await advance(144);
      assert.equal(play.phase, 'run', JSON.stringify(play));
      assert.equal(play.runner.slot, 'QB');
      assert.ok(play.burst && (play.runner.x-read.runner.x)*Math.sign(read.dx)>.75, 'QB did not accelerate into the lane');
      const degrees = (x,y) => 180*Math.atan2(x,y)/Math.PI;
      const angle = degrees(play.runner.vx,play.runner.vy), goal = degrees(read.dx,read.dy);
      assert.ok(Math.abs(angle-goal)<7, 'Keeper misses projected heading ' + JSON.stringify({angle,goal}));
      await capture('keeper');
      await lift();
      console.log(label, { cue, goal, angle, burst: play.burst });
    } else {
      await advance(480);
      let plan = await page.evaluate(rehearsal,seed);
      for (let i=0; i<2 && !plan; i++) {
        await advance(64);
        plan = await page.evaluate(rehearsal,seed);
      }
      assert.ok(plan, 'No reception with room to cut in the sample matchup');
      await capture('pass');
      await tap(page, page.locator('.fb2-icon[data-icon="' + plan.id + '"]'));
      const flight = await advance(48);
      assert.equal(flight.phase, 'air', JSON.stringify(flight));
      assert.equal(flight.target, plan.id, 'Throw went to another receiver');
      await page.locator('.fb2-ctl.secure').waitFor({state:'attached'});
      const lift = await pressStick(page, cdp, v.w > v.h ? 0 : plan.sign, v.w > v.h ? -plan.sign : 0);
      const play = await advance(16*Math.round((plan.caught+.267-flight.t)/.032));
      assert.equal(play.phase, 'run', JSON.stringify(play));
      assert.equal(play.catcher, plan.id);
      assert.equal(play.runner.id, plan.id);
      assert.ok(play.burst && play.runner.vx*plan.sign>1, 'Air touch did not turn the receiver ' + JSON.stringify(play));
      await capture('catch');
      await lift();
      console.log(label, { receiver:plan.id, cut:plan.sign, vx:play.runner.vx });
    }
    await page.locator('.v2-stick.held').waitFor({state:'detached'});
    const touches = await page.evaluate(() => window.__astraNFL.presses);
    assert.ok(touches.some(s=>s?.includes(run ? 'option' : 'fb2-icon')), 'Missing trusted action tap');
    assert.ok(touches.some(s=>s?.includes('v2-stick')), 'No trusted stick touch');
    assert.deepEqual(errors, []);
  } catch (e) {
    await page.screenshot({path:path.join(artifacts,label+'-'+job+'-failure.png'),scale:'css',timeout:5000}).catch(()=>{});
    console.error(label, job, errors, await page.evaluate(frame).catch(()=>null));
    throw e;
  } finally {
    await context.close();
  }
}

const browser = await launch();
try {
  for (const viewport of ['C','D']) for (const run of [true,false]) await test(browser,viewport,run);
  assert.ok(report(), 'Unexpected non-local request');
  console.log('Astra NFL touch passed', artifacts);
} finally {
  await browser.close();
}

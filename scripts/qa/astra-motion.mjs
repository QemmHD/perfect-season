// Codex (OpenAI) · manual touch + camera regression. The lab exposes only
// existing dev probes. Position and scores are never injected by this test.
import assert from 'node:assert/strict';
import { base, isolate, launch, shot } from './browser.mjs';

const screens = [
  [393, 852, [59, 0, 34, 0]],
  [852, 393, [0, 59, 21, 59]],
  [320, 568, [20, 0, 0, 0]]
];
const browser = await launch();
const action = { nba: '.ps-ctl-a', soccer: '.sc2-ctl-a' };
const pause = { nba: '.ps-hud-pause', soccer: '.sc2-pause' };

// Query a live player using the dev harness, never a mock game.
async function sample(page, sport) {
  return page.evaluate(s => {
    const a = s === 'nba' ? window.__hg2?.possession() : window.__soccer?.a;
    const i = s === 'nba' ? a?.handler : a?.ctrl;
    const b = a?.bodies?.[i];
    return {
      t: a?.t, i, x: b?.cx ?? b?.x, y: b?.cz ?? b?.y,
      meter: !!a?.meter, shot: !!(a?.strike || a?.lastShot || a?.finish ||
        a?.ball?.kind === 'shot' || a?.ball?.flight?.kind === 'shot'),
      ended: !!a?.end, live: s === 'nba' ? !window.__hg2?.paused() : !window.__soccer?.view?.paused,
    };
  }, sport);
}
async function center(page, selector) {
  const box = await page.locator(selector).first().boundingBox({timeout:8000});
  assert.ok(box?.width && box?.height, 'missing ' + selector);
  return { x:box.x + box.width / 2, y:box.y + box.height / 2 };
}

async function run(sport, [width,height,insets]) {
  const id = 'touch-' + sport + '-' + width;
  const context = await browser.newContext({
    viewport: { width, height }, hasTouch:true, isMobile:true, deviceScaleFactor:1,
    reducedMotion:'no-preference',
  });
  await isolate(context);
  await context.addInitScript(ins => {
    window.__psInsets = ins;
    Object.defineProperty(navigator,'standalone',{configurable:true,get:()=>true});
  }, insets);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror',err=>errors.push(err.message));
  page.setDefaultTimeout(12500);
  try {
    const u = new URL(base);
    u.search = '?' + (sport === 'soccer' ? 'soccer-lab&scenario=build&qa' : 'arcade') +
      '&sport=' + sport + '&seed=fit&slowmo=0.72&ns=inspect&relay=ws://localhost:7777';
    await page.goto(u.href,{waitUntil:'domcontentloaded',timeout:60000});
    const A = page.locator(action[sport]);
    await A.waitFor({timeout:60000});
    if (sport === 'soccer') {
      await A.tap();
      await page.locator('.sc2-ctl-b').waitFor();
    }
    await page.waitForFunction(s=>{
      const p=s==='nba'?window.__hg2?.possession():window.__soccer?.a;
      return p?.t>0.12 && p.bodies[s==='nba'?p.handler:p.ctrl];
    },sport);
    const selector = sport === 'nba' ? '.hg2-controls .ps-ctl-btn' : '.sc2-ctl';
    const buttons = await page.locator(selector).evaluateAll(els=>els.map(el=>{
      const r = el.getBoundingClientRect();
      const x = r.left+r.width/2, y = r.top+r.height/2;
      return {
        text: el.innerText.replace(/\n/g,' '), width:r.width, height:r.height,
        x:r.left,y:r.top,r:r.right,b:r.bottom,front:el.contains(document.elementFromPoint(x,y))
      };
    }).filter(b=>b.width>0 && b.height>0));
    assert.ok(buttons.length >= 3, id + ' action count ' + buttons.length);
    for (const b of buttons) {
      const ok = b.x>=insets[3]-1 && b.y>=insets[0]-1 && b.r<=width-insets[1]+1 && b.b<=height-insets[2]+1;
      assert.ok(ok && b.front && Math.min(b.width,b.height)>=43.9, id+' touch target '+JSON.stringify(b));
    }
    // Pause, check both preferences and that game time holds, then play using the selected lens.
    await page.locator(pause[sport]).tap();
    const lens = page.getByRole('group',{name:'Match camera'});
    const models = page.getByRole('group',{name:'Player models'});
    const resume = page.getByRole('button',{name:/resume/i});
    await resume.first().waitFor();
    const stopped = await sample(page,sport);
    await lens.waitFor();
    await models.waitFor();
    // Codex (OpenAI). Check the six-letter title over the live score on
    // the same phone sizes without changing a result, seed or clock.
    if (sport === 'nba') {
      await page.evaluate(()=>window.__hg2.phase('clutch'));
      const bug=page.locator('.ps-bug.ph-clutch');
      await bug.waitFor({state:'attached'});
      const spacing=await bug.evaluate(el=>{
        const rect=selector=>el.querySelector(selector).getBoundingClientRect();
        const title=rect('.ps-bug-per em'),clock=rect('.ps-bug-clock');
        return [title.left-rect('.t-you b').right,clock.left-title.right,rect('.t-riv b').left-clock.right];
      });
      assert.ok(spacing.every(space=>space>=2),id+' clutch label crowds a score '+spacing);
      await page.evaluate(()=>window.__hg2.phase(null));
    }
    const choose = async (group,name) => {
      const btn = group.getByRole('button',{name,exact:true});
      await btn.tap();
      assert.equal(await btn.getAttribute('aria-pressed'),'true');
    };
    const camera = width === 393 ? 'Live' : width === 320 ? 'Wide' : 'Close';
    await choose(lens,'Wide');
    await choose(lens,camera);
    await choose(models,'Classic');
    await choose(models,'3D');
    await shot(page,id+'-pause');
    const frozen = await sample(page,sport);
    assert.equal(frozen.t,stopped.t,id+' time during pause');
    await resume.first().tap();
    await page.waitForFunction(({s,t})=>(s==='nba'?window.__hg2?.possession():window.__soccer?.a)?.t > t+0.08,{s:sport,t:stopped.t});
    const cdp = await context.newCDPSession(page);
    const send = (type,touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
    const stick = await center(page,'.ps-stick-ghost');
    const drive = { x:stick.x+19, y:stick.y-51, id:1 };
    const start = await sample(page,sport);
    await send('touchStart',[{...stick,id:1}]);
    await send('touchMove',[drive]);
    await page.waitForFunction(({s,t})=>(s==='nba'?window.__hg2.possession():window.__soccer.a).t >= t+0.34,{s:sport,t:start.t});
    const moved = await sample(page,sport);
    const distance = Math.hypot(moved.x-start.x,moved.y-start.y);
    assert.ok(moved.i===start.i && distance>0.25,id+' stick '+JSON.stringify({start,moved,stick}));
    if (sport === 'nba') {
      const vis = await page.evaluate(() => {
        const game = window.__hg2;
        const pos = game.possession();
        const b = pos.bodies[pos.handler];
        const head = game.screenOf(b.cx, b.cz, 7.5);
        const feet = game.screenOf(b.cx, b.cz, 0);
        return { ...game.geometry(), top: head.y * game.zoom(), bottom: feet.y * game.zoom() };
      });
      assert.ok(vis.top >= vis.safeTop - 1 && vis.bottom <= vis.safeBottom + 1, id+' framing '+JSON.stringify(vis));
    }
    await shot(page,id);
    const shoot = { ...(await center(page,action[sport])), id:2 };
    await send('touchStart',[drive,shoot]);
    await page.waitForFunction(s=>{
      const a=s==='nba'?window.__hg2.possession():window.__soccer.a;
      return a?.meter || a?.finish || a?.strike;
    },sport,{timeout:2400});
    const held = await sample(page,sport);
    await page.waitForTimeout(330);
    if (width===393) await shot(page,id+'-charge');
    await send('touchEnd',[]);
    await page.waitForTimeout(245);
    const released = await sample(page,sport);
    assert.ok(!released.meter,id+' shot stayed held');
    assert.deepEqual(errors,[]);
    console.log('Touch game',JSON.stringify({id,camera,buttons:buttons.length,min:Math.round(Math.min(...buttons.map(b=>Math.min(b.width,b.height)))),paused:true,travel:+distance.toFixed(2),held,released}));
  } catch(e) {
    console.error('Touch QA',id,await sample(page,sport).catch(()=>null),errors,(await page.locator('body').innerText().catch(()=>'' )).slice(0,310));
    await shot(page,id+'-error').catch(()=>{});
    throw e;
  } finally { await context.close(); }
}
let failed=0;
try {
  for (const sport of ['nba','soccer']) {
    for (const screen of screens) {
      try { await run(sport,screen) } catch(e) { failed++; console.error(e); }
    }
  }
} finally {
  await browser.close();
}
if(failed) throw Error(failed+' manual touch checks failed');

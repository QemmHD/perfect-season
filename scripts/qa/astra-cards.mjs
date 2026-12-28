// Codex (OpenAI) · Local Vite app and disposable club only. This exercises the
// real scaled stage. A static browser page can miss WebKit's sticky offsets.
import assert from 'node:assert/strict';
import { base, fixture, launch, require, shot } from './browser.mjs';
import { detailBarAudit } from './edge-lib.mjs';
import { waitForHome, openUt } from './fixtures.mjs';

const webkit=process.env.PS_QA_WEBKIT==='1';
const browser=webkit ? await require('playwright').webkit.launch() : await launch();
const engine=webkit?'webkit':'chrome';
const extra=process.env.PS_QA_CARDS_FULL==='1';
const sizes=[
  ['nba',320,568,20,0],['soccer',393,852,59,34],['nfl',430,932,59,34],
  ...(extra ? [['nfl',375,812,44,34],['soccer',320,568,20,0],['nba',440,956,62,34],['nba',390,844,47,34,'classic'],['soccer',402,874,62,34,'unavailable']] : []),
];

try {
  for(const [sport,width,height,top,bottom,condition='auto'] of sizes) {
    const { page,context,errors,current }=await fixture(browser,sport,'Card QA',width,
      {hasTouch:true,isMobile:true},{height,insets:[top,0,bottom,0],standalone:true,serialized:true,dsf:1});
    page.setDefaultTimeout(75000);
    const name=['player',engine,sport,width,condition].join('-');
    const snap=async stage=>{
      await page.waitForTimeout(250);
      await shot(page,name+'-'+stage);
    };
    const image=async selector=>{
      await page.waitForFunction(selector=>document.querySelector(selector)?.naturalWidth>0,selector);
      if (condition==='auto') await page.waitForFunction(selector=>{
        const el=document.querySelector(selector);
        return el?.dataset.studio==='true' && el.naturalWidth===320 && el.naturalHeight===336;
      },selector);
      else {
        await page.waitForTimeout(300);
        assert.equal(await page.locator(selector).first().getAttribute('data-studio'),null);
      }
    };
    try {
      // The fixture blocks external services. Give the deliberate offline
      // registry stub a CORS response so WebKit doesn't emit a browser error
      // during these long touch tests. No production request is forwarded.
      await page.route('**/functions/v1/card-registry*',route=>route.fulfill({
        status:route.request().method()==='OPTIONS'?204:503,
        contentType:'application/json',
        headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'GET, POST, OPTIONS'},
        body:route.request().method()==='OPTIONS'?'':'{"error":"Offline during phone QA"}'
      }));
      await waitForHome(page);
      if(condition==='unavailable') await page.route('**/players*.wasm*',r=>r.abort());
      // Create one real draft binder entry in this disposable profile.
      const id=await page.evaluate(async ()=>{
        const { franchises,coreSet }=await import('/src/engine/collection.ts');
        return franchises().flatMap(f=>f.cells).map(c=>coreSet(c)[0]).find(Boolean).id;
      });
      await page.addInitScript(({id,sport})=>{
        if (location.hostname!=='127.0.0.1' && location.hostname!=='localhost') return;
        const key='perfect-season:profile:'+(sport==='nba'?'':sport+':')+'v1';
        const p=JSON.parse(localStorage.getItem(key));
        p.collection={[id]:1};
        localStorage.setItem(key,JSON.stringify(p));
      },{id,sport});
      const target=new URL(page.url(),base);
      if(condition==='classic') target.searchParams.set('models','classic');
      await page.goto(target.href,{waitUntil:'domcontentloaded'});
      await waitForHome(page);
      const before=await current();
      assert.equal(before.collection[id],1);
      await page.locator('.tabs button').filter({hasText:'PROFILE'}).tap();
      await page.locator('.binder-card').tap();
      await page.locator('.binder .fr:not(.none) .fr-row').first().tap({timeout:12000});
      await page.locator('.binder button.mini').first().tap({timeout:12000});
      await image('.cardsheet .tc-athlete img');
      const frame=page.locator('.cardsheet .tc-big');
      assert.ok(await frame.evaluate(el=>el.clientWidth>=180 && el.clientWidth===el.closest('.cs-card').clientWidth),
        'Inspect view must not enlarge a thumbnail');
      await snap('draft');
      await page.keyboard.press('Escape');
      await page.locator('.cardsheet').waitFor({state:'detached'});
      await page.keyboard.press('Escape');
      await page.locator('.binder').waitFor({state:'detached'});
      await openUt(page);
      await image('.club-star');
      await snap('hub');
      await page.locator('.ut-tabs button, .ut-nav button').filter({hasText:'CLUB'}).first().tap();
      await page.locator('.ut-gridcard').first().tap();
      await image('.ut-detail-top .utc-px');
      await snap('card');
      const sheet=page.locator('.player-sheet');
      const scroll=sheet.locator('.scroll-player');
      const check=async (tab)=>{
        for(const fraction of [0,.5,1]) {
          await scroll.evaluate((el,f)=>{ el.scrollTop=Math.round((el.scrollHeight-el.clientHeight)*f); },fraction);
          await page.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok))));
          const audit=await detailBarAudit(page);
          assert.ok(audit && Math.abs(audit.gap)<1 && audit.textBelowBar.length===0,JSON.stringify(audit));
          const geometry=await sheet.evaluate((el,bottom)=>{
            const box=el.querySelector('.scroll-player');
            const field=box.getBoundingClientRect();
            const footer=el.querySelector('.ut-detail-btns').getBoundingClientRect();
            const buttons=[...el.querySelectorAll('.ut-detail-btns button,.player-tabs button')];
            const end=box.lastElementChild.getBoundingClientRect();
            return {scroll:box.scrollTop,max:box.scrollHeight-box.clientHeight,
              covered:field.bottom-footer.top,last:end.bottom-footer.top,
              over:box.scrollWidth-box.clientWidth,
              fits:buttons.every(b=>{
                const r=b.getBoundingClientRect();
                return r.x>=-1 && r.right<=innerWidth+1 && r.y>0 && r.bottom<=innerHeight-bottom+1 &&
                  (b.disabled || b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)));
              })};
          },bottom);
          assert.ok(geometry.covered<=1 && geometry.fits && geometry.over<=1,tab+' '+JSON.stringify(geometry));
          if(fraction===1)assert.ok(geometry.last<=1 && Math.abs(geometry.scroll-geometry.max)<2,JSON.stringify(geometry));
        }
      };
      await sheet.locator('.ut-detail-more summary').tap();
      await check('card');
      await snap('end');
      for(const tab of ['Compare','Player view']) {
        await sheet.getByRole('button',{name:tab,exact:true}).tap();
        assert.equal(await scroll.evaluate(el=>el.scrollTop),0);
        if(tab==='Player view' && condition==='auto')await sheet.locator('.kit-model').waitFor();
        await check(tab);
      }
      await sheet.locator('.trial-button').tap();
      await image('.trial-player');
      await snap('trial');
      const after=await current();
      for(const k of ['coins','xp','collection']) assert.deepEqual(after[k],before[k],k);
      for(const k of ['owned','duplicateStorage','squad','record','packs'])assert.deepEqual(after.ut[k],before.ut[k],k);
      assert.deepEqual(errors,[]);
      console.log(name,'binder, matchday, card, compare, kit, trial passed');
    } catch (error) {
      await snap('failure').catch(()=>{});
      console.error(name,errors);
      throw error;
    } finally { await context.close(); }
  }
} finally { await browser.close(); }

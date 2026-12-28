// Codex (OpenAI) · Isolated, read-only Pack Studio test on serialized profiles.
// The browser fixture prevents external requests. Use only its dummy session.
// Run with the same environment as scripts/qa/screen-fit.mjs.
import assert from 'node:assert/strict';
import { launch, fixture, shot } from './browser.mjs';

const browser=await launch();
try {
  for (const sport of (process.env.PS_ADMIN_SPORTS ?? 'nba,nfl,soccer').split(',')) {
    const w=Number(process.env.PS_ADMIN_WIDTH ?? 393), short=w<=320;
    const {page,context,current,errors}=await fixture(browser,sport,'Astra Local QA',w,
      {hasTouch:true,isMobile:true},{insets:short?[20,0,0,0]:[59,0,34,0],height:short?568:852,serialized:true,standalone:true,dsf:1});
    const snap=async name => {
      await page.waitForTimeout(320);
      await shot(page,['owner',sport,w,name].join('-'));
    };
    try {
      page.setDefaultTimeout(85000);
      const button=name=>page.getByRole('button',{name,exact:true});
      const click=async name=>button(name).click();
      await page.waitForSelector('.home');
      await page.evaluate(()=>sessionStorage.setItem('ps-admin','03'.repeat(32)));
      await click('Settings');
      await click('ADMIN');
      await page.getByRole('heading',{name:'CONTROL ROOM'}).waitFor();
      await snap('home');
      await click('STORE PACKS');
      const before=await current();
      const library=page.locator('.adm-pack-deck');
      await library.waitFor();
      await snap('library');
      const previews=async(kind,selector)=>{
        await selector.click();
        const dialog=page.getByRole('dialog',{name:/^Preview /});
        await dialog.waitFor();
        await snap('seal-'+kind);
        await dialog.locator('.ut-cinema-open').focus();
        await page.keyboard.press('Enter');
        // A reduced-motion preview either jumps to its rare card or to its grid.
        await page.locator('.adm-sample-stage .ut-cinema-next,.adm-sample-stage .ut-reveal-btns').first().waitFor();
        assert.equal(await dialog.evaluate(d=> d.contains(document.activeElement)),true,'focus left pack');
        if(await dialog.locator('.ut-cinema-next').count()){
          if (kind==='goat' || kind==='spotlight') await dialog.locator('.utc-px[data-studio]').first().waitFor();
          await snap('walk-'+kind);
          await page.keyboard.press('Escape');
        }
        const back=button('BACK TO PACK STUDIO');
        await back.waitFor();
        assert.equal(await dialog.locator('.ut-mint-receipt,.ut-storage-receipt').count(),0);
        assert.equal(await dialog.getByText('SEE CLUB').count(),0);
        if (kind==='goat'||kind==='spotlight') {
          const grid=dialog.locator('.ut-reveal-grid');
          assert.equal(await grid.locator(':scope > *').count(),sport==='nba'?8:16);
          assert.equal(await grid.evaluate(el=>el.getBoundingClientRect().right<=innerWidth+1 && el.getBoundingClientRect().left>=-1),true);
        }
        await snap('grid-'+kind);
        await back.click();
        await dialog.waitFor({state:'detached'});
      };
      if (sport !== 'soccer') {
        await previews('spotlight',button('SPOTLIGHT'));
        await previews('goat',button('GOAT'));
      } else {
        assert.equal(await button('GOAT').count() + await button('SPOTLIGHT').count(),0);
      }
      await previews('icon',button('ICON'));
      await library.getByRole('button',{name:/Captains Pack/}).click();
      await page.getByText('Pack details',{exact:false}).click();
      const title=page.getByLabel('Pack name',{exact:true});
      assert.ok(await page.locator('.adm-tier > button,.admin-studio input:visible').evaluateAll(els=>
        els.length>2 && els.every(el=>Math.min(el.getBoundingClientRect().height,el.getBoundingClientRect().width)>=43)),
        'small pack editor controls');
      await title.fill('Sample Captains');
      await page.getByLabel('Coin price',{exact:true}).fill('4300');
      await snap('details');
      await page.getByText('Pack details',{exact:false}).click();
      await button('PREVIEW THIS PACK').scrollIntoViewIfNeeded();
      await snap('recipe');
      await previews('recipe',button('PREVIEW THIS PACK'));
      assert.equal(await title.inputValue(),'Sample Captains');
      await click('SEND GIFTS');
      await button('MYSELF').waitFor();
      await snap('gifts');
      const next=await current();
      assert.equal(before.coins,next.coins);
      for (const key of ['owned','packs','squad','dupes']) assert.equal(JSON.stringify(before.ut[key]),JSON.stringify(next.ut[key]),key);
      assert.deepEqual(errors,[]);
      console.log('Pack studio',sport,w,'OK');
    } catch (e) {
      await snap('failed');
      console.error(sport,e.message.slice(0,500),(await page.locator('body').innerText()).slice(-370),errors);
      process.exitCode=1;
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}

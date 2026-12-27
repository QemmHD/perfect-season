// Codex (OpenAI) · Astra. Identity survives the trip from the club to the playing surface.
import { describe, expect, it } from 'vitest';
import { LOOKS } from './__fixtures__/looks';
import { defaultAppearance, buildOf, type Appearance } from './appearance';
import { rasterBody, shapeFor, type Look } from './body';
import { joints, mirrorMotion } from './rig';
import { idle, jumpShot } from './poses';

const look: Look = {...LOOKS[0], app:defaultAppearance('nba','identity-test',2026,'SG')};
const front={facing:Math.PI/2,pitch:.07};
const pic=(fields:Partial<Appearance>,facing=front.facing)=>rasterBody({...look,app:{...look.app!,...fields}},idle(.25),{...front,facing},126);

describe('Astra player identity',()=>{
  it('has a readable stencil on front and back, no floating stencil at the side',()=>{
    for (const facing of [Math.PI/2,-Math.PI/2,0]) {
      const view={...front,facing};
      const a=rasterBody(look,idle(.25),view,126);
      const b=rasterBody({...look,num:84},idle(.25),view,126);
      const changed=a.px.filter((c,i)=>b.px[i]!==c).length;
      if (facing===0) expect(changed).toBe(0);
      else expect(changed).toBeGreaterThan(8);
      expect(a.handL).toEqual(b.handL);
      expect(a.handR).toEqual(b.handR);
    }
  });
  it('changes head contours, hair and facial hair without changing reach',()=>{
    const base=pic({face:'round',hair:'bald',facial:'none'});
    for (const edit of [{face:'square'},{hair:'afro'},{facial:'full'}] as Partial<Appearance>[]) {
      const other=pic({face:'round',hair:'bald',facial:'none',...edit});
      expect(other.px.some((p,i)=>p!==base.px[i])).toBe(true);
      expect(other.handL).toEqual(base.handL);
      expect(other.handR).toEqual(base.handR);
    }
  });
  it('mirrors a complete skeleton and carries both hand anchors through the release',()=>{
    const right=joints(jumpShot(.68),shapeFor(look)),left=mirrorMotion(right);
    expect(left.handL).toEqual({...right.handR,z:-right.handR.z});
    expect(left.elR).toEqual({...right.elL,z:-right.elL.z});
    expect(mirrorMotion(left)).toEqual(right);
    expect(left.ankleR.y).toBe(right.ankleL.y);
  });
  it('keeps known measurements and falls back by sport and position',()=>{
    expect(buildOf('nba',{ht:83,wt:236,pos:'SF'})).toMatchObject({htIn:83,wt:236});
    expect(buildOf('nfl',{pos:'LT'}).wt).toBeGreaterThan(buildOf('nfl',{pos:'WR'}).wt);
  });
});

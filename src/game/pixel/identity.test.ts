// Codex (OpenAI) · Astra. Identity survives the trip from the club to the playing surface.
import { describe, expect, it } from 'vitest';
import { LOOKS } from './__fixtures__/looks';
import { defaultAppearance, buildOf, type Appearance } from './appearance';
import { rasterBody, shapeFor, type Look } from './body';
import { STAND, joints, mirrorMotion } from './rig';
import { idle, jumpShot } from './poses';
import { lettering } from './kit';
import { cardCrop,compose,withProp } from './portrait';
import { buffer } from './raster';
import { JERSEY,SKIN,NUM } from './identity';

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

describe('Astra close-ups',()=>{
  it('keeps the season abbreviation on the chest and the surname on the back',()=>{
    const shirt={...look,portrait:true,name:'Matt Hamilton',club:'CHI',num:23,ht:78,wt:198,
      app:{...look.app!,build:'muscular' as const,hair:'bald' as const}};
    const pose={...STAND,lean:.055,spread:.24,twist:-.04,hipR:.18,hipL:-.18,kneeR:.18,kneeL:.2,shR:-.17,shL:-.19,elR:.38,elL:.44,abR:.12,abL:.14};
    for(const facing of [Math.PI/2,0,-Math.PI/2]) {
      const render=(fields:Partial<Look>)=>rasterBody({...shirt,...fields},pose,{facing,pitch:.068},144);
      const full=render({});
      const diff=(fields:Partial<Look>)=>{
        const altered=render(fields);
        return full.px.filter((p,i)=>p!==altered.px[i]).length;
      }
      expect(diff({club:undefined})>9).toBe(facing>0);
      expect(diff({name:undefined})>9).toBe(facing<0);
      expect(diff({name:'M. Hamilton Jr.'})).toBe(0);
    }
  });
  it('leaves space for a crossing arm and omits text if it cannot fit',()=>{
    const b=buffer(30,14);
    b.slot.fill(JERSEY);
    expect(lettering(b,'ANTETOKOUNMPO',true,15,7,24)).toBe(false);
    b.slot.fill(SKIN,4*30,9*30);
    expect(lettering(b,'MIL',false,15,7,24)).toBe(false);
    expect(b.slot.includes(NUM)).toBe(false);
    b.slot.fill(JERSEY);b.slot[5*30+10]=SKIN;
    expect(lettering(b,'MIL',false,15,7,24)).toBe(true);
    expect(b.slot.includes(NUM)).toBe(true);
    expect(b.slot[5*30+10]).toBe(SKIN);
  });
  it('keeps the head, both shoulders and the ball in frame through rotations',()=>{
    for (const [index,pos] of [[0,'SG'],[1,'C'],[2,'PG'],[3,'QB'],[3,'WR'],[4,'W'],[5,'GK']] as const){
      const base=LOOKS[index];
      for(const side of ['L','R'] as const){
        const person={...base,app:{...defaultAppearance(base.sport,'studio-test',2024,pos),hand:side,foot:side}};
        const shot=compose(person,pos,3,{pts:32});
        const player=withProp(person,shot);
        for(const facing of [shot.facing,0,Math.PI,-Math.PI/2]){
          const art=rasterBody(player,shot.pose,{facing,pitch:.055},126);
          const b=art.bounds!;
          expect(Math.min(b.top,b.left,art.w-b.right,art.h-b.bottom),pos+' '+facing).toBeGreaterThan(0);
          const crop=cardCrop(art);
          expect(crop.x+b.left).toBeGreaterThanOrEqual(2);
          expect(crop.x+b.right).toBeLessThanOrEqual(crop.w-2);
          expect(crop.y+b.top).toBeGreaterThanOrEqual(2);
        }
      }
    }
  });
});

// Codex (OpenAI) · Static portrait composition across all six fixture models.
import { describe, expect, it } from 'vitest';
import { LOOKS } from '../__fixtures__/looks';
import { compose, withProp } from '../portrait';
import { defaultAppearance } from '../appearance';
import { Athletes } from './athlete';
import { bounds, position } from './pack';
import { COVER_W, COVER_H, frameCover } from './cover';

describe('Studio cards', () => {
  it('fits hands, shoulder pads and an overhead ball inside the same printed area', () => {
    const batch = new Athletes();
    const positions = { nba:['PG','C','PF','SG','SF'], nfl:['QB','RB','WR','LB','C','TE'], soccer:['GK','W','ST','CB'] };
    for (const fixture of LOOKS) {
      for (const pos of positions[fixture.sport]) {
        for (const index of [0,1,2,3]) {
          const app = defaultAppearance(fixture.sport,'portrait-' + index,2018,pos);
          const look = {...fixture, app, portrait:true};
          const shot = compose(look,pos,index,{pts:index*11,ast:2,a3:3,reb:index*4});
          batch.reset();
          batch.write(withProp(look,shot),shot.pose,{facing:shot.facing,pitch:.055},457,0,0,1,false,true,true);
          const tile = bounds(batch.data,0,batch.count);
          const scale = frameCover(tile);
          expect(scale).toBeGreaterThan(.45);
          expect(scale).toBeLessThanOrEqual(1);
          expect(tile.region.x).toBeGreaterThanOrEqual(5);
          expect(tile.region.x+tile.w*scale).toBeLessThanOrEqual(COVER_W-5);
          expect(tile.region.y).toBeGreaterThanOrEqual(5);
          expect(tile.region.y+tile.h*scale).toBeGreaterThan(COVER_H*.6);
          position(batch.data,0,batch.count,tile,scale);
          const covered = bounds(batch.data,0,batch.count);
          expect(covered.w).toBeLessThan(COVER_W);
          expect(covered.ay).toEqual(1);
        }
      }
    }
  });
});

import { describe, expect, it } from 'vitest';
import { SPORT } from '../engine/sport';
import { SLOTS, type Lineup } from '../engine/types';
import { campRival, campSide } from './camp-roster';

const ids = (l: Lineup) => Object.values(l).map((p) => p!.pid);
const sum = (l: Lineup) => Object.values(l).reduce((n,p) => n + p!.val,0);
describe('Astra camp sides · '+ SPORT, () => {
  it('fields two different legal teams and scales the defense by pressure', () => {
    const us = campSide(0.94);
    const rivals = [-1,0,1].map((p) => campRival(p,ids(us)));
    for (const squad of rivals) {
      expect(new Set([...ids(us), ...ids(squad)]).size).toBe(2*SLOTS.length);
      for (const slot of SLOTS) expect(squad[slot]!.pos).toContain(slot);
    }
    expect(sum(rivals[2])).toBeGreaterThan(sum(rivals[1]));
    expect(sum(rivals[1])).toBeGreaterThan(sum(rivals[0]));
    expect(ids(campRival(0,ids(us)))).toEqual(ids(rivals[1]));
  });
});

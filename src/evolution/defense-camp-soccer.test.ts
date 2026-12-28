// Codex (OpenAI) · All three sports use the same local practice credit rules.
import { describe, expect, it } from 'vitest';
import { defenseDrills, defensiveRep, defensiveScenario, defenseReview, distanceToGoal, practicePoints, thirdDownYards } from './defense-camp';

describe('defensive practice', () => {
  it('keeps 10 distinct situations with the correct sides and a reachable target', () => {
    const reps = Array.from({ length: 10 }, (_,i) => i);
    expect(reps.map(thirdDownYards)).toEqual([6,3,8,2,5,10,4,7,1,5]);
    expect(new Set(reps.map(i => defensiveScenario('defend',i)))).toEqual(new Set(['counter','wide','build','corner','freekick']));
    expect(reps.every(i => defensiveScenario('saves',i) === 'penalty')).toBe(true);
    expect(reps.every(i => ['counter','wide','build'].includes(defensiveScenario('defend',i,true)))).toBe(true);
    expect(reps.map(distanceToGoal).filter(Boolean)).toHaveLength(6);
    for (const drill of Object.values(defenseDrills).flat()) {
      expect(drill.target).toBeGreaterThan(0);
      expect(drill.target).toBeLessThanOrEqual(reps.length);
    }
  });

  it('scores actual stops and rejects missing, foreign, or inherited marks', () => {
    for (const [sport, stops, losses] of [
      ['nba','TO X','2 3 A'],['nfl','SACK HELD INT FUM SAF','FIRST TD'],['soccer','S B W L T O','G'],
    ] as const) {
      for (const mark of stops.split(' ')) {
        expect(defensiveRep(sport,'defend',mark,true).success).toBe(true);
        expect(defensiveRep(sport,'defend',mark,false)).toMatchObject({idle:true, success:false, green:false});
      }
      for (const mark of losses.split(' ')) expect(defensiveRep(sport,'defend',mark,true).success).toBe(false);
      for (const mark of ['','constructor','toString','NO_MARK']) expect(practicePoints(sport,'defend',mark)).toBeNull();
    }
    expect(defensiveRep('nba','defend','A',true).points).toBe(3);
    expect(() => defensiveRep('soccer','saves','TD',true)).toThrow();
  });

  it('credits only an active save against a penalty, never a miss or an unattended stop', () => {
    const reps = ['S','S','G','B','W','G'].map((mark,i) => defensiveRep('soccer','saves',mark,i !== 0));
    const result = defenseReview('soccer','saves',reps);
    expect(result.facts).toEqual([['YOU PLAYED','5/6'],['SAVES','1'],['BEATEN','2']]);
    expect(result.tip).toMatch(/Coach covered 1 rep\./);
    expect(reps.filter(r=>r.success)).toHaveLength(1);
    expect(reps[1].green).toBe(true);
  });
});

// Codex (OpenAI). Practice has its own outcomes. No drive can settle a match here.
import type { SportId } from '../engine/sport';
import type { Scenario } from '../game/soccer2/types';
import type { Attempt, Drill, DrillDef } from './training';
import type { Review } from './rep-review';

export const defenseDrills: Record<SportId, DrillDef[]> = {
  nba: [
    { id:'defend', title:'LOCKDOWN', goal:'Get 6 stops in 10 possessions', target:6, icon:'shield',
      subtitle:'Read the dribble. Protect the rim. Finish with a rebound.' },
  ],
  nfl: [
    { id:'defend', title:'THIRD DOWN', goal:'Get 5 stops in 10 snaps', target:5, icon:'shield',
      subtitle:'Beat a block, stuff the run or break up the pass before the line to gain.' },
  ],
  soccer: [
    { id:'defend', title:'HOLD THE LINE', goal:'Stop 8 of 10 attacks', target:8, icon:'shield',
      subtitle:'Defend the box, cover the break and meet the cross.' },
    { id:'saves', title:'LAST LINE', goal:'Save 3 of 10 penalties', target:3, icon:'glove',
      subtitle:'Play as the keeper. Pick a side or stand tall down the middle.' },
  ],
};
export const defending = (id: Drill) => id === 'defend' || id === 'saves';

export function defensiveTips(sport: SportId, id: Drill): string[] {
  if (id === 'saves') return [
    'Read the run-up. Tap LEFT, STAY or RIGHT before the shot.',
    'You can also tap the goal or tilt the stick to pick a side.',
    'Only saves count. A shot off target is a miss.',
  ];
  return {
    nba: [
      'Hold PRESS to close in. Steer between your man and the rim.',
      'Watch for the teal arc to tap STEAL. On a pass, step into the lane and tap PICK.',
      'BLOCK as they rise. BOX OUT, then grab the BOARD.',
    ],
    nfl: [
      'Tap a defender or pick a role. READY starts the snap early.',
      'Steer or hold CONTAIN. Tap SHED to beat a block, SWAT on a pass or TACKLE up close.',
      'Keep them short of the yellow line. The distance changes every rep.',
    ],
    soccer: [
      'Tap a defender or SWITCH to cover the run. Hold PRESS to close in.',
      'Steer goal side. TACKLE when you are close enough to win the ball.',
      'CLEAR a high ball, BLOCK a shot or JUMP as a free kick leaves the boot.',
    ],
  }[sport];
}

/** Ten fresh situations. Each opponent gets the same play sequence on a retry. */
export function thirdDownYards(i: number): number {
  return [6, 3, 8, 2, 5, 10, 4, 7, 1, 5][i % 10];
}

export function defensiveScenario(id: Drill, i: number, guest = false): Scenario {
  const reps: Scenario[] = guest
    ? ['counter', 'build', 'wide', 'counter', 'wide']
    : ['counter', 'wide', 'build', 'corner', 'counter', 'build', 'wide', 'freekick', 'build', 'counter'];
  return id === 'saves' ? 'penalty' : reps[i % reps.length];
}

/** Mix full runs with isolated last-man reads. Distance from goal in metres.
 * Reps 4 and 8 may be ordinary attacks in a card trial, never a forced set piece. */
export function distanceToGoal(i: number): number | undefined {
  return [undefined, 18, 13, undefined, 12, 15, undefined, undefined, 12, 13][i % 10];
}

const values: Record<SportId, Record<string, number>> = {
  nba: { TO:0, X:0, '2':2, '3':3, A:3 },
  nfl: { SACK:0, HELD:0, INT:0, FUM:0, SAF:0, FIRST:1, TD:1 },
  soccer: { G:1, S:0, B:0, W:0, L:0, T:0, O:0 },
};

export function practicePoints(sport: SportId, id: Drill, mark: string): number | null {
  if (!Object.hasOwnProperty.call(values[sport],mark)) return null;
  if (id === 'saves') return mark === 'S' ? 0 : 1;
  return values[sport][mark];
}

export function defensiveRep(sport: SportId, id: Drill, mark: string, active: boolean): Attempt {
  const points = practicePoints(sport, id, mark);
  if (points === null) throw new Error('Unknown practice result');
  const success = active && points === 0;
  return {
    points, mark, success, idle: !active,
    green: success && ['TO','SACK','INT','FUM','SAF','B','S'].includes(mark),
    detail: !active ? 'Coach covered' : success ? id === 'saves' ? 'Save' : 'Stop' : 'Miss',
  };
}

export function defenseReview(sport: SportId, id: Drill, reps: Attempt[]): Review {
  const num = (...marks: string[]) => String(reps.filter(r => !r.idle && marks.includes(r.mark!)).length);
  const coached = reps.filter(r => r.idle).length;
  const stops = reps.filter(r=>r.success).length;
  const active: [string,string] = ['YOU PLAYED', (reps.length - coached) + '/' + reps.length];
  const tip = coached ? 'Coach covered ' + coached + (coached === 1 ? ' rep. ' : ' reps. ') +
    (id === 'saves' ? 'Choose a side or STAY before each kick.' : 'Steer, press or challenge on each play. Only your stops count.') : '';
  if (id === 'saves') return {
    facts: [active, ['SAVES', num('S')], ['BEATEN', num('G')]],
    tip: tip || (stops >= 3 ? 'Try a faster set on Intense. Stay set until the run-up.' : 'Choose a side before contact. You can change your mind while the striker runs up.'),
  };
  if (sport === 'nfl') return {
    facts: [active, ['SACKS', num('SACK')], ['TAKEAWAYS', num('INT','FUM')]],
    tip: tip || (stops >= 5 ? 'Try a new role before the snap. Move a safety underneath on short yardage.' : 'Start at linebacker. Protect the yellow line, then close on the ball. Dive only when you can reach.'),
  };
  if (sport === 'nba') return {
    facts: [active, ['TURNOVERS', num('TO')], ['THREES IN', num('3')]],
    tip: tip || (Number(num('3')) >= 2 ? 'Switch on the pass and close out to the arc. Wait for the jump before you try to block.' :
      stops >= 6 ? 'Go for a pass interception on the next set. Move to the lane as the ball leaves the hand.' : 'Keep your body between the ball and the rim. Reach once on a low bounce.'),
  };
  return {
    facts: [active, ['BLOCKS', num('B')], ['GOALS', num('G')]],
    tip: tip || (stops >= 8 ? 'Try Intense. Switch early to cover the runner on the other side.' : 'Cover the shooting lane first. Release PRESS to recover energy and time your tackle.'),
  };
}

export type Drill = 'shoot' | 'finish' | 'pass' | 'throw' | 'run' | 'kick' | 'penalties' | 'delivery' | 'break' | 'defend' | 'saves';
export interface Attempt {
  points: number;
  success: boolean;
  green?: boolean;
  offset?: number;
  contest?: string;
  yards?: number;
  detail: string;
  /** Practice-only defensive outcome and a flag for an unattended rep. */
  mark?: string;
  idle?: boolean;
  /** How far the snap, throw or kick missed, independent of the final score. */
  distance?: number;
  kickSide?: 'left'|'right'|'short';
  miss?: 'sack'|'pick';
}
export interface Practice {
  /** Only local card trials use this. Never part of a match or a network payload. */
  leadId?: string;
  guestId?: string;
  attempts?: Attempt[];
  pitchGuest?: import('../game/soccer2/types').SoccerPlayer;
  drill: Drill;
  target?: number;
  good?: number;
  onAttempt: (attempt: Attempt) => void;
}
export interface DrillDef {
  id: Drill;
  title: string;
  subtitle: string;
  goal: string;
  icon: string;
  target: number;
}
export const HOOPS_DRILLS: DrillDef[] = [
  {
    id: 'shoot',
    title: 'GREEN MACHINE',
    subtitle: 'Find the release. Feel the rhythm.',
    goal: 'Make 6 of 10 shots',
    icon: '◎',
    target: 6,
  },
  {
    id: 'finish',
    title: 'ABOVE THE RIM',
    subtitle: 'Beat your man. Finish with authority.',
    goal: 'Finish 6 of 10 possessions',
    icon: '↗',
    target: 6,
  },
  {
    id: 'pass',
    title: 'READ & REACT',
    subtitle: 'Draw the help. Find the open man.',
    goal: 'Pass, then score on 5 possessions',
    icon: '⇄',
    target: 5,
  },
];
export const FOOTBALL_DRILLS: DrillDef[] = [
  {
    id: 'throw',
    title: 'POCKET POETRY',
    subtitle: 'Read the route. Put it on the money.',
    goal: 'Complete 6 of 10 passes',
    icon: '⌁',
    target: 6,
  },
  {
    id: 'run',
    title: 'BREAKAWAY',
    subtitle: 'Hit the hole. Make someone miss.',
    goal: 'Gain 5+ yards on 5 of 10 runs',
    icon: '↯',
    target: 5,
  },
  {
    id: 'kick',
    title: 'ICE IN YOUR VEINS',
    subtitle: 'One meter. No second thoughts.',
    goal: 'Make 6 of 10 field goals',
    icon: '⊔',
    target: 6,
  },
];

// Codex (OpenAI). Real attacks in the same engine as the match, with ten
// equal-length reps and one training record per drill. No match rewards.
export const SOCCER_DRILLS: DrillDef[] = [
  { id: 'penalties', title: 'FROM THE SPOT', subtitle: 'Pick your corner. Beat the keeper.', goal: 'Score 7 of 10 penalties', icon: '◎', target: 7 },
  { id: 'delivery', title: 'DEAD BALL', subtitle: 'Bend free kicks and find a runner at corners.', goal: 'Convert 3 of 10 set pieces', icon: '↗', target: 3 },
  { id: 'break', title: 'ON THE BREAK', subtitle: 'Split the back line before it can recover.', goal: 'Finish 4 of 10 attacks', icon: '⇢', target: 4 },
];

export function soccerReps(id: Drill): import('../game/soccer2/types').Scenario[] {
  if (id === 'penalties') return ['penalty'];
  if (id === 'delivery') return ['freekick', 'corner'];
  return ['counter', 'wide', 'counter', 'build', 'counter'];
}

export function soccerTips(id: Drill): string[] {
  if (id === 'penalties') return [
    'Tap KICK OFF to step up to the spot.',
    'Hold SHOOT and slide toward a corner.',
    'Release in the green. Change sides to keep the keeper guessing.',
  ];
  if (id === 'delivery') return [
    'Take five free kicks and five corners.',
    'Swipe across the pitch to bend a free kick, then hold SHOOT and aim.',
    'At a corner, point the stick at a teammate and tap CROSS.',
  ];
  return [
    'Start with a three-on-two break. Use the stick to carry the ball.',
    'Draw a defender in, then tap THRU to lead a runner or PASS to feet.',
    'Hold SHOOT and slide to place the finish. Release in the green.',
  ];
}

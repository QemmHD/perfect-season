// Codex (OpenAI), Astra. Give one owned card ten tries without moving a
// single copy. These substitutions only touch freshly constructed camp teams.
import { pickFor } from '../engine/sport';
import type { RatedCard } from '../ut/types';
import type { Drill } from './training';
import type { Defense, Offense, FbPlayer } from '../game/football2/types';
import type { Hooper } from '../game/hoops2/types';
import type { Attack, SoccerPlayer } from '../game/soccer2/types';

interface Trial {
  drills: Drill[];
  cue: string;
  versus?: boolean;
}

function hoops(rc: RatedCard): Trial {
  const { attrs: a } = rc;
  const drills: Drill[] =
    a.PAS > 86 && a.PAS > Math.max(a['3PT'], a.DDK, a.LAY)
      ? ['pass', 'shoot', 'finish']
      : Math.max(a.DDK, a.SDK, a.LAY) > a['3PT'] + 4
        ? ['finish', 'shoot', 'pass']
        : ['shoot', 'finish', 'pass'];
  return { drills: [...drills, 'defend'], cue: 'Start with the ball on offense or take control of your card on defense.' };
}

function football({ pos }: RatedCard): Trial {
  switch (pos) {
    case 'QB':
      return { drills: ['throw'], cue: 'Start under center. Read the coverage and lead the receiver before the break.' };
    case 'RB':
      return {
        drills: ['run', 'throw'],
        cue: 'Take the handoff on runs. On pass plays, check the route out of the backfield.',
      };
    case 'WR':
      return {
        drills: ['throw'],
        cue: 'Look for your receiver on the left. Tap the name to throw or drag to lead the route.',
      };
    case 'TE':
      return { drills: ['throw', 'run'], cue: 'Read the tight end on a pass or follow his lead block on an outside run.' };
    case 'OT':
    case 'OG':
    case 'C':
      return {
        drills: ['run', 'throw'],
        cue:
          pos === 'C'
            ? 'Follow your center on inside runs. Watch the pocket hold up on passes.'
            : 'Run behind the left side of your line. Watch for the block before you turn upfield.',
      };
    case 'K':
      return { drills: ['kick'], cue: 'Test the leg from ten distances. Tap on the center of the kick meter.' };
    case 'DE':
    case 'DT':
    case 'LB':
      return {
        drills: ['defend', 'run', 'throw'],
        versus: true,
        cue: 'On Third Down you control your card. In the other drills, try to beat the rush.',
      };
    default:
      return {
        drills: ['defend', 'throw'],
        versus: true,
        cue: 'Cover a receiver as your card on Third Down, or try to complete a pass against it.',
      };
  }
}

function soccer({ pos }: RatedCard): Trial {
  if (pos === 'GK')
    return {
      drills: ['saves', 'penalties', 'delivery', 'break'],
      versus: true,
      cue: 'Make the saves yourself in Last Line or face your keeper in a finishing drill.',
    };
  if (pos === 'CB' || pos === 'FB' || pos === 'DM')
    return {
      drills: ['defend', 'break'],
      versus: true,
      cue: 'Defend the break as your card or try to beat it as the attacker.',
    };
  return {
    drills: pos === 'ST' ? ['break', 'penalties', 'delivery'] : ['break', 'delivery', 'penalties'],
    cue: 'Take the first touch on every attack, including free kicks, corners and penalties.',
  };
}

export function cardTrial(rc: RatedCard): Trial {
  return pickFor(rc.line.sport, { nba: hoops, nfl: football, soccer })(rc);
}

// Preserve the lineup's matchups, the roster's IDs and the attributes at the
// card's actual position. Only change who's holding the ball at the check.
export function trialFive(five: Hooper[], hero: Hooper): Hooper[] {
  return five.map((p) => (p.pos === hero.pos ? hero : p));
}

export function trialFootball(us: Offense, them: Defense, hero: FbPlayer) {
  switch (hero.pos) {
    case 'QB':
      us.qb = hero;
      break;
    case 'RB':
      us.rb = hero;
      break;
    case 'WR':
      us.wr[0] = hero;
      break;
    case 'TE':
      us.te = hero;
      break;
    case 'OT':
      us.ol[0] = hero;
      break;
    case 'OG':
      us.ol[1] = hero;
      break;
    case 'C':
      us.ol[2] = hero;
      break;
    case 'K':
      us.k = hero;
      break;
    case 'DE':
      them.dl[0] = hero;
      break;
    case 'DT':
      them.dl[1] = hero;
      break;
    case 'LB':
      them.lb[1] = hero;
      break;
    case 'CB':
      them.cb[0] = hero;
      break;
    case 'S':
      them.s[0] = hero;
      break;
    default:
      throw new Error('This position has no practice assignment yet.');
  }
  return { offense: us, rivalDefense: them };
}

/** The scenarios have different numbers of bodies. Swap into a role that is
 * actually on the pitch for this attack. These bodies are local to the rep. */
export function trialPitch(a: Attack, hero: SoccerPlayer) {
  const defenders = a.bodies.filter((b) => b.role === 'def');
  const carrier = a.bodies[a.taker ?? a.ctrl];
  if (hero.keeper) {
    a.bodies.find((b) => b.role === 'gk')!.p = hero;
  } else if (['CB', 'FB', 'DM'].includes(hero.pos)) {
    const best = defenders.find((b) => b.slot === (hero.pos === 'FB' ? 'RB' : hero.pos === 'DM' ? 'DM' : 'RCB'));
    const mark =
      best ??
      defenders.sort(
        (b, c) => Math.hypot(b.x - carrier.x, b.y - carrier.y) - Math.hypot(c.x - carrier.x, c.y - carrier.y)
      )[0];
    if (mark) mark.p = hero;
  } else carrier.p = hero;
}

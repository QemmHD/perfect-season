// Codex (OpenAI) · Astra. Coaching cues follow the player's playable attributes.
// Read the active position, including secondary positions and level bonuses.
import { pickFor } from '../engine/sport';
import { groupOf } from '../game/football2/ratings';
import type { RatedCard } from './types';

export interface Report { role: string; tip: string; codes: string[] }
const report = (role: string, tip: string, ...codes: string[]): Report => ({ role, tip, codes });

function hoop({ attrs: a, pos }: RatedCard): Report {
  const big = pos === 'C' || pos === 'PF';
  if (big && a.PAS >= 85 && a.HND >= 65)
    return report('Point center', 'Catch at the elbow. Call a cut and hit the runner when the low defender steps up.', 'PAS', 'CLS', 'HND');
  if (pos === 'PF' && a.PRD >= 81 && a.PRD >= a.IND && a.PRD >= a.SDK && a.PRD >= a.REB)
    return a['3PT'] >= 80
      ? report('Two-way wing', 'Space the corner. Shoot on the catch or cut behind the closeout.', 'PRD', '3PT', a.STL > a.LAY ? 'STL' : 'LAY')
      : report('Wing stopper', 'Use this defender to contain the drive. On offense, cut into the open lane after a pass.', 'PRD', 'STL', 'LAY');
  if (big && a.PAS >= 79 && a.PAS >= a.SDK - 7 && a.PAS > a['3PT'] + 8 && a.PAS >= a.MID - 3)
    return report('Post playmaker', 'Receive at the elbow. Wait for the help to turn, then find the runner going backdoor.', 'PAS', 'CLS', 'REB');
  if (big && a.SDK >= 90 && a.STR >= 88 && a.SDK >= a['3PT'])
    return report('Power finisher', 'Use a screen to roll inside. Feed the big early and finish before the help arrives.', 'SDK', 'STR', 'CLS');
  if (big && a.BLK >= 83 && a.REB >= 80 && a.IND > a.MID)
    return report('Paint anchor', 'Protect the rim and attack the glass. Look for a quick putback after the rebound.', 'BLK', 'IND', 'REB');
  if (big && a['3PT'] >= 78 && a['3PT'] + 5 >= Math.max(a.SDK, a.DNK))
    return report('Stretch big', 'Call a screen. Watch for POP, draw the help inside and pass back out for a set three.', '3PT', 'MID', 'REB');
  if (big) return report('Interior scorer', 'Catch close to the rim. A quick fake can open a clean finish or a pass to a cutter.', 'CLS', 'REB', 'IND');
  if (a['3PT'] >= 87 && a['3PT'] >= a.MID - 2 && a['3PT'] > a.DNK)
    return report('Deep shooter', 'Call a screen, take one dribble into the gap and stop before the release.', '3PT', 'HND', 'MID');
  if (a.PAS >= 87 && a.PAS >= a.MID - 3 && a.HND >= 79 && (pos === 'PG' || a.PAS >= a.LAY - 2))
    return report('Floor general', 'Drive at the second defender. Pass to the teammate they leave open.', 'PAS', 'HND', 'LAY');
  if (a.MID >= 88 && a.MID > a['3PT'] + 4)
    return report('Pull-up scorer', 'Get a shoulder past the defender. Stop near the elbow for a balanced pull-up.', 'MID', 'HND', 'LAY');
  if (a.PRD >= 83 && a.PRD >= a.DNK && a.PRD > a.PAS)
    return report('Two-way wing', 'Attack closeouts on the catch. On the other end this card helps contain ball handlers.', 'PRD', 'STL', 'LAY');
  if (Math.max(a.LAY, a.DNK) > a['3PT'] + 5)
    return report('Slasher', 'Attack a gap with a crossover. Gather on the move while the rim protector is late.', 'LAY', 'ACC', a.DNK > a.HND ? 'DNK' : 'HND');
  return report('Perimeter creator', 'Use a screen to get downhill. If the help stays back, set your feet and take the jumper.', 'HND', 'MID', 'PAS');
}

function football({ attrs: a, pos }: RatedCard): Report {
  switch (groupOf(pos)) {
    case 'QB':
      if (a.SPD >= 80 && (a.JKM >= 68 || a.BCV >= 68)) return report('Dual threat', 'Let the route develop. If the edge opens, scramble and slide before contact.', 'SPD', 'JKM', 'THP');
      if (a.THP >= 90 && a.DAC > a.SAC - 6) return report('Vertical passer', 'Give the deep route time to clear. Plant in a clean pocket before you throw.', 'THP', 'DAC', 'TUP');
      return report('Pocket passer', 'Read the first break and throw on time. Check down if the rush closes in.', 'SAC', 'MAC', 'TUP');
    case 'RB':
      if (a.RBK != null && a.IBL != null) return report('Fullback', 'Follow the guard through the crease. Use power at contact or let this back seal a defender after a catch.', 'RBK', 'TRK', 'STR');
      if (a.TRK > a.JKM || a.STR >= 80 && a.BTK >= 88) return report('Power back', 'Follow the blocker, square up in the gap and use power just before contact.', 'BTK', 'TRK', 'STR');
      if (a.CTH >= 75 && a.CTH > a.BTK) return report('Receiving back', 'Use a short throw to get outside. Turn upfield before the coverage gets there.', 'CTH', 'ACC', 'AGI');
      return report('Elusive back', 'Wait for the lane to open. Cut hard once and burst into daylight.', 'JKM', 'ACC', 'BCV');
    case 'WR':
      if (a.SPD > a.RTE && a.SPD >= 89) return report('Deep threat', 'Look for single coverage and lead the receiver downfield.', 'SPD', 'REL', 'CTH');
      return report('Route technician', 'Throw at the break. A sharp change of direction creates a short window of separation.', 'RTE', 'CIT', 'CTH');
    case 'TE': return report('Seam target', 'Check the middle behind the linebackers. A quick throw beats a collapsing pocket.', 'CTH', 'CIT', 'RBK');
    case 'OL': return a.RBK >= a.PBK
      ? report('Run blocker', 'Run behind this side. Let the block engage before you accelerate through the gap.', 'RBK', 'STR', 'IBL')
      : report('Pass protector', 'Step up behind the block to buy time for a longer route.', 'PBK', 'AWR', 'STR');
    case 'DL': return report('Line disruptor', 'Use this card up front to break blocks and hurry the opposing passer.', 'BSH', 'PMV', 'FMV');
    case 'LB': return report('Pursuit backer', 'Pair with a strong front to free up this tackler against the run.', 'PUR', 'TAK', 'PRC');
    case 'CB': case 'S':
      return a.MCV > a.ZCV ? report('Man coverage', 'Use against a vertical threat. Speed and close coverage narrow the deep window.', 'MCV', 'SPD', 'PRS')
        : report('Zone defender', 'Use in the secondary to read passing lanes and close on the ball.', 'ZCV', 'SPD', 'TAK');
    case 'K': return report('Placekicker', 'Check the distance before committing. Tap when the marker crosses the center.', 'KPW', 'KAC');
    default: return report('Utility player', 'Compare the key skills at the position you need.', ...Object.keys(a).slice(0,3));
  }
}

function pitch({ attrs: a, pos }: RatedCard): Report {
  if (pos === 'GK') return report('Last line', 'Reflexes help at close range. Positioning matters before the shot is taken.', 'REF', 'POS', 'DIV');
  if (pos === 'CB') return report('Center back', 'Anchor the middle. Pair a strong tackler with enough pace to cover runs behind.', 'DEF', 'PHY', 'PAC');
  if (pos === 'FB') return report('Wide defender', 'Use a wide outlet to play through pressure and move the ball forward.', 'PAC', 'DEF', 'PAS');
  if (pos === 'DM') return report('Holding midfielder', 'Move the ball early and protect the space in front of the back line.', 'DEF', 'PHY', 'PAS');
  if (pos === 'ST' && a.DRI >= 88 && a.PAS >= 84 && a.PAS >= a.SHO - 10) return report('False nine', 'Drop between the lines. Draw a center back out, then slip a runner through the gap.', 'DRI', 'PAS', 'SHO');
  if (pos === 'ST' && a.PHY >= 81) return report('Target forward', 'Hold up the ball to bring a winger into play. Get into the box for the return cross.', 'SHO', 'PHY', 'PAC');
  if (pos === 'ST') return report('Poacher', 'Lead the run with a through ball. Aim across the keeper before the angle closes.', 'SHO', 'PAC', 'DRI');
  if (a.PAS >= a.DRI || pos === 'CM') return report('Playmaker', 'Draw the first defender, then play a through ball into the space behind.', 'PAS', 'DRI', 'SHO');
  if (a.SHO > a.PAS && a.SHO >= 80) return report('Inside forward', 'Cut inside at the edge of the box and place the finish across the keeper.', 'DRI', 'SHO', 'PAC');
  return report('Wide creator', 'Beat the fullback in space and cross as the runner reaches the box.', 'PAC', 'DRI', 'PAS');
}

export function scoutReport(rc: RatedCard): Report {
  const result = pickFor(rc.line.sport, { nba: hoop, nfl: football, soccer: pitch })(rc);
  const codes = [...new Set([...result.codes, ...rc.key.map(([k]) => k)])].filter(k => rc.attrs[k] != null);
  return { ...result, codes: codes.slice(0,3) };
}

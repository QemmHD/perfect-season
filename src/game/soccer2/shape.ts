// Codex (OpenAI). Team shapes are reconstructed locally from the existing
// wire slots. No dependence on a phone's selected formation or display name.
import type { CardForPitch } from './arcade';
import type { Body, SoccerPlayer, SoccerPos, Squad } from './types';

type Shape = NonNullable<Squad['shape']>;
type Formation = Shape['formation'];
type Place = (p: SoccerPlayer, slot: string, x: number, y: number) => Body;

/** The fixed eleven arrays still drive totals, set pieces and penalties.
 * These are groups for those purposes only. Open play uses named slots. */
const order: Record<Formation, string[]> = {
  '4-3-3': ['LB', 'LCB', 'RCB', 'RB', 'LCM', 'CDM', 'RCM', 'LW', 'ST', 'RW'],
  '4-2-3-1': ['LB', 'LCB', 'RCB', 'RB', 'LDM', 'RDM', 'CAM', 'LW', 'ST', 'RW'],
  '4-4-2': ['LB', 'LCB', 'RCB', 'RB', 'LCM', 'RCM', 'RM', 'LM', 'LST', 'RST'],
  '3-5-2': ['LCB', 'CB', 'RCB', 'CDM', 'LWB', 'LCM', 'RCM', 'LST', 'RST', 'RWB']
};
const positions: Record<string, SoccerPos> = {
  GK: 'GK', LCB: 'CB', CB: 'CB', RCB: 'CB',
  LB: 'FB', RB: 'FB', LWB: 'FB', RWB: 'FB',
  LDM: 'DM', CDM: 'DM', RDM: 'DM', LCM: 'CM', RCM: 'CM', CAM: 'AM',
  LM: 'W', RM: 'W', LW: 'W', RW: 'W', LST: 'ST', ST: 'ST', RST: 'ST'
};

export function selectedSquad(
  cards: CardForPitch[],
  players: SoccerPlayer[],
  info: Pick<Squad, 'name' | 'abbr' | 'c1' | 'c2'>
): Squad | null {
  const formation = cards[0]?.formation;
  if (!formation || cards.length !== 11 || !Array.isArray(order[formation])) return null;
  const rows = new Map(cards.map((c, i) => [c.slot, i]));
  if (new Set(cards.map((c) => c.pid)).size !== 11) return null;
  const slots: Shape['slots'] = {};
  const ids = [...order[formation], 'GK'];
  for (const slot of ids) {
    const i = rows.get(slot);
    if (i === undefined || cards[i].formation !== formation) return null;
    const p = players[i], role = positions[slot];
    if (!p.pos2.includes(role) || p.keeper !== (role === 'GK')) return null;
    // Show his selected role in the match. Retain all listed positions,
    // physical attributes and his card's exact level-adjusted match stats.
    slots[slot] = p.pos === role ? p : { ...p, pos: role };
  }
  const [a, b, c, d, e, f, g, h, i, j] = order[formation].map((slot) => slots[slot]);
  return {
    ...info, shape: { formation, slots }, gk: slots.GK,
    def: [a, b, c, d], mid: [e, f, g], fwd: [h, i, j]
  };
}

/** All coordinates below start on the left. The engine mirrors the metres.
 * Mirror the player assignment with it. The facing team uses its own right. */
function placeFor(team: Shape, side: number, add: Place) {
  return (slot: string, x: number, y: number) => {
    if (side < 0) {
      if (slot.startsWith('L')) slot = 'R' + slot.slice(1);
      else if (slot.startsWith('R')) slot = 'L' + slot.slice(1);
    }
    return add(team.slots[slot], slot, x, y);
  };
}

export function buildUp(team: Shape, side: number, add: Place): Body {
  const put = placeFor(team, side, add);
  switch (team.formation) {
    case '4-3-3': {
      const carrier = put('LCM', 26, 51);
      put('CDM', 36, 44);
      put('RCM', 45, 55);
      put('LW', 8, 65);
      put('ST', 33, 69);
      put('RW', 60, 65);
      return carrier;
    }
    case '4-2-3-1': {
      const carrier = put('LDM', 24, 51);
      put('RDM', 42, 48);
      put('CAM', 35, 60);
      put('LW', 9, 64);
      put('ST', 34, 70);
      put('RW', 57, 65);
      return carrier;
    }
    case '4-4-2': {
      const carrier = put('LCM', 25, 51);
      put('RCM', 42, 49);
      put('LM', 9, 59);
      put('RM', 58, 61);
      put('LST', 26, 68);
      put('RST', 41, 70);
      return carrier;
    }
    case '3-5-2': {
      // The holder plays out while the near midfielder shows between
      // the lines. Both wing-backs are high and wide in possession.
      const carrier = put('CDM', 31, 50);
      put('LCM', 19, 56);
      put('LWB', 6, 58);
      put('RWB', 61, 59);
      put('LST', 27, 69);
      put('RST', 42, 67);
      return carrier;
    }
  }
}

export function wingAttack(team: Shape, side: number, add: Place, overlap: boolean, rand: () => number): Body {
  const put = placeFor(team, side, add);
  const shape = team.formation;
  const three = shape === '3-5-2';
  const pair = three || shape === '4-4-2';
  const carrier = put(three ? 'LWB' : pair ? 'LM' : 'LW', overlap ? 13 : 9, 71);
  // A wing-back is already on the touchline. His midfielder underlaps.
  const support = put(three ? 'LCM' : 'LB', three ? 21 : 5, overlap ? 69 : 62);
  if (overlap) support.vy = 5.4;
  const height = 67 + rand() * 5;
  const x = 28 + rand() * 8, y = 80 + rand() * 4;
  const farX = 50 + rand() * 5, farY = 78 + rand() * 5;
  if (pair) {
    put(three ? 'CDM' : 'LCM', three ? 33 : 25, three ? 61 : height);
    put('LST', 26, y);
    put('RST', 42, farY);
    put(three ? 'RWB' : 'RM', farX + 2, 72);
  } else {
    const ten = shape === '4-2-3-1';
    put(ten ? 'CAM' : 'LCM', ten ? 26 : 24, height + (ten ? 3 : 0));
    put('ST', x, y);
    put('RW', farX, farY);
    put(ten ? 'LDM' : 'CDM', ten ? 23 : 34, 60);
  }
  return carrier;
}

export function breakAway(team: Shape, side: number, add: Place, x: number, y: number, rand: () => number): Body {
  const put = placeFor(team, side, add);
  const shape = team.formation;
  const pair = shape === '3-5-2' || shape === '4-4-2';
  const wing = shape === '3-5-2' ? 'LWB' : pair ? 'LM' : 'LW';
  const runner = side < 0 ? 'R' + wing.slice(1) : wing;
  const striker = pair ? 'LST' : 'ST';
  const target = pair && side < 0 ? 'RST' : striker;
  const outside = team.slots[runner].a.PAC > team.slots[target].a.PAC;
  const carrier = put(outside ? wing : striker, x, y);
  put(outside ? striker : wing, outside ? 33 : 12 + rand() * 3, y + 3 + rand() * 3);
  put(pair ? 'RST' : 'RW', (pair ? 41 : 46) + rand() * 4, y + 2 + rand() * 4);
  put(shape === '4-2-3-1' ? 'CAM' : 'RCM', 39, y - (shape === '4-2-3-1' ? 7 : 10));
  return carrier;
}

export function defensiveLine(
  team: Shape,
  side: number,
  add: Place,
  scenario: 'wide' | 'build',
  overlap: boolean,
  rand: () => number
) {
  const put = placeFor(team, side, add);
  const shape = team.formation;
  const wide = scenario === 'wide';
  const three = shape === '3-5-2';
  const near = wide ? 77 + rand() * 3 : 73;
  const depth = wide ? 85 : 75;
  // In a back three, the near wing-back has to recover from higher up
  // the pitch. A quick pass down that wing can beat him to the corner.
  const nearWB = wide ? (overlap ? 15 : 10) : 12;
  const flank = put(three ? 'RWB' : 'RB', three ? nearWB : wide && overlap ? 14 : 11,
    three ? 65 : near);
  if (three) flank.vy = 4.4;
  put('RCB', wide ? 24 + rand() * 5 : three ? 22 : 27, depth + (wide ? rand() * 3 : 0));
  put('LCB', wide ? 37 + rand() * 6 : three ? 46 : 41, depth + (wide ? rand() * 3 : 0));
  put(three ? 'LWB' : 'LB', wide ? (three ? 60 : 53) : 57,
    depth - (three ? (wide ? 15 : 6) : wide ? 0 : 2));
  const shift = wide ? 17 + rand() * 2 : 22 + rand() * 6;
  const step = wide ? 69 + rand() * 6 : 60 + rand() * 3;
  if (three) {
    put('CB', wide ? 33 : 34, depth + 1);
    put('CDM', wide ? 29 : 32, wide ? 73 : 63);
  } else {
    const double = shape === '4-2-3-1';
    const flat = shape === '4-4-2';
    put(double ? 'RDM' : flat && wide ? 'RM' : 'RCM', shift, step);
    put(double ? 'LDM' : flat ? (wide ? 'RCM' : 'LCM') : 'CDM',
      wide ? (double ? 37 : 32) : (flat ? 37 : double ? 38 : 32) + rand() * (flat ? 3 : 6),
      wide ? 76 : (flat ? 60 : 62) + rand() * 3);
  }
}

export function recover(team: Shape, side: number, add: Place, start: number, lane: number, channel: boolean, rand: () => number) {
  const put = placeFor(team, side, add);
  const shape = team.formation;
  const three = shape === '3-5-2';
  put('RCB', three ? 21 : channel ? 27 + rand() * 3 : 25 + rand() * 5, start + 14 + rand() * 6);
  put('LCB', three ? 45 : 38 + rand() * 5, start + 14 + rand() * 6);
  put(shape === '4-4-2' ? 'RCM' : shape === '4-2-3-1' ? 'RDM' : 'CDM',
    Math.min(32, lane + 1 + rand() * 5), start - 4 - rand() * 5);
  if (three) put('CB', 34, start + 17);
  else put(shape === '4-2-3-1' ? 'LDM' : 'LCM', 44, start - 6 - rand() * 4);
}

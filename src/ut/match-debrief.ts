// Codex (OpenAI): observed drive/possession endings only, never fabricated shooting or player stats.
import type { UtSport } from './types';
export interface Debrief {
  total: number;
  metrics: { label: string; value: string }[];
  title: string;
  advice: string;
}
export function matchDebrief(sport: UtSport, raw: readonly string[]): Debrief {
  const allowed = {
    nba: ['2', '3', 'A', 'X', 'TO'],
    nfl: ['TD', 'FG', 'MISS', 'INT', 'DOWNS', 'PUNT', 'FUM', 'SAF', 'TIME'],
    soccer: ['G', 'S', 'W', 'B', 'L', 'O', 'T'],
  }[sport];
  const ends = raw.filter((x) => allowed.includes(x)),
    total = ends.length,
    n = (...codes: string[]) => ends.filter((e) => codes.includes(e)).length;
  if (!total)
    return {
      total,
      metrics: [],
      title: 'Match overview',
      advice:
        'Play a match to see a breakdown of its completed possessions, drives or attacks.',
    };
  if (sport === 'nba') {
    const scored = n('2', '3', 'A'),
      turnovers = n('TO'),
      points = n('2') * 2 + n('3', 'A') * 3;
    return {
      total,
      metrics: [
        { label: 'Points per possession', value: (points / total).toFixed(2) },
        { label: 'Scoring possessions', value: scored + ' / ' + total },
        { label: 'Turnovers', value: String(turnovers) },
      ],
      title:
        turnovers / total >= 0.25
          ? 'Protect your possessions'
          : scored / total < 0.5
            ? 'Create a cleaner look'
            : 'Keep the ball moving',
      advice:
        turnovers / total >= 0.25
          ? `${turnovers} possessions ended in turnovers. Pass before help arrives and use the dribble moves to change direction.`
          : scored / total < 0.5
            ? `${total - scored} possessions ended without points. Try a pass to an open teammate, let their feet settle, then time the release.`
            : 'Use Last Play during your next game to compare release timing and contest. Keep creating open looks rather than forcing the same shot.',
    };
  }
  if (sport === 'nfl') {
    const td = n('TD'),
      fg = n('FG'),
      giveaways = n('INT', 'FUM'),
      downs = n('DOWNS'),
      timed = n('TIME');
    return {
      total,
      metrics: [
        { label: 'Scoring drives', value: td + fg + ' / ' + total },
        { label: 'Touchdowns / field goals', value: td + ' / ' + fg },
        { label: 'Giveaways', value: String(giveaways) },
      ],
      title: giveaways
        ? 'Keep the ball safe'
        : downs
          ? 'Stay ahead of the chains'
          : timed
            ? 'Manage the last drive'
            : 'Build the next drive',
      advice: giveaways
        ? `${giveaways} drives ended in an interception or fumble. Read coverage before throwing; save burst for a lane rather than holding it through contact.`
        : downs
          ? `${downs} drives ended on downs. Mix short passes and runs, follow your blockers, and use a field goal when it is in range.`
          : timed
            ? 'The clock ended a drive. Incompletions and going out of bounds stop it; check the clock before the next snap.'
            : 'Use Last Play to compare your run gains and pass outcomes. Short gains can keep a drive alive while you wait for an open route.',
    };
  }
  // S can be a keeper claiming a cross or smothering a pass. W also
  // includes a goal kick. Neither is shot-attempt telemetry.
  const goals = n('G'),
    keeper = n('S'),
    lost = n('L'),
    offside = n('O');
  return {
    total,
    metrics: [
      { label: 'Goals / attacks', value: goals + ' / ' + total },
      { label: 'Goal or keeper stop', value: (goals + keeper) + ' / ' + total },
      { label: 'Lost / offside', value: lost + ' / ' + offside },
    ],
    title:
      offside >= 2
        ? 'Time the final pass'
        : lost >= 2
          ? 'Keep the attack alive'
          : keeper >= 2
            ? 'Move the keeper'
            : 'Work the next opening',
    advice:
      offside >= 2
        ? `${offside} attacks ended offside. Release the pass before your runner goes beyond the last defender.`
        : lost >= 2
          ? `${lost} attacks ended with the ball lost. Pass out of pressure and use space before trying the final shot.`
          : keeper >= 2
            ? `${keeper} attacks ended with the keeper. Change the angle with a square pass and aim across goal.`
            : 'Look for an open lane before releasing. Use Last Play to compare your timing and pressure.',
  };
}

/** Codex (OpenAI) · the actually played defensive prefix, excluding coach-only drives. */
export function defenseDebrief(sport: UtSport, marks: readonly string[]) {
  const scoring: Record<string, number> = {
    nba: { '2': 2, '3': 3, A: 3, TO: 0, X: 0 },
    nfl: { FG: 3, TD: 7, DOWNS: 0, INT: 0, FUM: 0, PUNT: 0, SAF: 0, TIME: 0, MISS: 0 },
    soccer: { G: 1, S: 0, W: 0, O: 0, T: 0, B: 0, L: 0 },
  }[sport];
  const valid = marks.filter(m => Object.prototype.hasOwnProperty.call(scoring, m));
  if (!valid.length) return null;
  const stops = valid.filter(m => scoring[m] === 0).length;
  const points = valid.reduce((sum,m) => sum + scoring[m], 0);
  const count = (n: number, word: string) => n + ' ' + word + (n === 1 ? '' : 's');
  const times = (...keys: string[]) => valid.filter(m => keys.includes(m)).length;
  const line = {
    nba: count(points, 'point') + ' allowed · ' + count(times('TO'), 'turnover'),
    nfl: count(points, 'point') + ' allowed · ' + count(times('INT', 'FUM'), 'takeaway'),
    soccer: count(points, 'goal') + ' allowed · ' + count(times('S'), 'keeper stop'),
  }[sport];
  return { total: valid.length, stops, line };
}

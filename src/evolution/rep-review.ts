// Codex (OpenAI). Count the user's actual reps. No guessed release times on
// dunks or assisted headers, and no invented scoring chances.
import type { Attempt, Drill } from './training';

export interface Review {
  facts: [string, string][];
  tip: string;
}

export function reviewDrill(id: Drill, reps: Attempt[]): Review {
  const good = reps.filter((r) => r.success);
  const mean = (values: number[]) => values.reduce((x, y) => x + y, 0) / Math.max(1, values.length);
  const length = (r: Attempt) => r.yards ?? 0;
  const total = (values: number[]) => values.reduce((x, y) => x + y, 0);
  const yards = reps.map(length);
  if (id === 'run') {
    const losses = yards.filter((y) => y <= 0).length;
    const longest = yards.length ? Math.max(...yards) : 0;
    return {
      facts: [
        ['YDS / RUN', mean(yards).toFixed(1)],
        ['LONGEST', longest + ' yd'],
        ['NO GAIN', String(losses)],
      ],
      tip:
        losses >= 3
          ? 'Ease off the outer ring until your block lands. Cut toward daylight, then push upfield to burst.'
          : good.length < 5
            ? 'Choose one lane. Turn upfield after the first cut to keep your speed.'
            : 'Try the same run to the other side. Watch the gap color as the defense shifts.',
    };
  }
  if (id === 'throw') {
    const sacks = reps.filter((r) => r.miss === 'sack').length;
    const picks = reps.filter((r) => r.miss === 'pick').length;
    return {
      facts: [
        ['PASS YDS', String(total(good.map(length)))],
        ['SACKS', String(sacks)],
        ['PICKS', String(picks)],
      ],
      tip:
        sacks > picks && sacks >= 2
          ? 'Find your short option before the snap. Throw to it when the pocket closes.'
          : picks
            ? 'Read the defender between you and the catch. Throw as the receiver breaks away.'
            : good.length >= 6
              ? 'Try leading a receiver into space. Drag back and release before the cut.'
              : 'Tap a receiver as the route breaks. Choose the shorter route when a defender drops deep.',
    };
  }
  if (id === 'kick') {
    const far = Math.max(...good.map((r) => r.distance ?? 0), 0);
    const left = reps.filter((r) => r.kickSide === 'left').length;
    const right = reps.filter((r) => r.kickSide === 'right').length;
    return {
      facts: [
        ['LONGEST', far ? far + ' yd' : '—'],
        ['WIDE L', String(left)],
        ['WIDE R', String(right)],
      ],
      tip: reps.some((r) => r.kickSide === 'short')
        ? 'The longest kicks were outside this leg’s range. In a match, pick up more yards first.'
        : left + right
          ? 'Watch the center mark. Start your tap just before the needle reaches it.'
          : 'You hit every kick. Try a different leg to compare how tight the window gets.',
    };
  }

  const soccer = ['delivery', 'penalties', 'break'].includes(id);
  const shots = reps.filter((r) => r.offset !== undefined);
  const rushed = shots.filter((r) => !r.green && r.offset! < 0).length;
  const late = shots.filter((r) => !r.green && r.offset! > 0).length;
  const green = shots.filter((r) => r.green).length;
  const contested = reps.filter((r) => r.contest === 'heavy' || r.contest === 'smothered').length;
  const offset = shots.length ? Math.round(mean(shots.map((r) => Math.abs(r.offset!)))) : null;
  const facts: Review['facts'] = [
    ['GREEN', green + '/' + shots.length],
    ['AVG ERROR', offset === null ? '—' : offset + ' ms'],
    soccer ? ['GOALS', String(good.length)] : ['POINTS', String(total(reps.map((r) => r.points)))],
  ];
  let tip: string;
  if (id === 'pass' && reps.some((a) => a.detail === 'MOVE THE BALL FIRST'))
    tip = 'Move the ball before the finish. A basket without a pass earns no rep in this drill.';
  else if (contested >= 3)
    tip = 'You took ' + contested + ' heavily defended attempts. Try a screen or a pump fake to get a cleaner look.';
  else if (!shots.length) {
    facts[0] = ['SCORED', String(good.length)];
    facts[1] = ['TRIES', String(reps.length)];
    tip =
      id === 'finish'
        ? 'Win the outside shoulder and finish moving toward the rim.'
        : soccer
          ? 'Pass before the tackle arrives. Change direction as the runner moves into space.'
          : 'Hold SHOOT in space. Release when your hands reach the top of the jump.';
  } else if (soccer && shots.length < 4 && id !== 'penalties')
    tip = 'Take a shot before the angle closes. A quick pass across the box can free a teammate.';
  else if (rushed >= late + 2) tip = 'You released early ' + rushed + ' times. Hold a beat longer and release at the notch.';
  else if (late >= rushed + 2) tip = 'You released late ' + late + ' times. Let go as the meter reaches the green.';
  else if (soccer)
    tip =
      green > good.length
        ? 'Your timing is there. Aim across the keeper and change corners.'
        : 'Pick your corner before you wind up. Slide to aim while holding SHOOT.';
  else
    tip =
      green >= shots.length / 2
        ? 'Your release is consistent. Try a catch-and-shoot look for a faster release.'
        : 'Get your feet set before you shoot. Watch the notch and release at the top.';
  return { facts, tip };
}

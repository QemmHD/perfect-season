// Codex (OpenAI): observations from completed engine state, never extra rolls or changes to ratings.
import type { Possession } from './hoops2/types';
import type { Play } from './football2/types';
import type { Attack } from './soccer2/types';
import { aimedNearKeeper, finalShot } from './soccer2/finishing';
export interface PlayFeedback {
  title: string;
  result: string;
  facts: { label: string; value: string }[];
  next: string;
}
const LABELS: Record<string, string> = {
  three: 'Three-pointer',
  mid: 'Mid-range',
  close: 'Close shot',
  standdunk: 'Standing dunk',
  contact: 'Contact dunk',
  oop: 'Alley-oop',
  inside: 'Inside Zone',
  outside: 'Outside Zone',
  option: 'Read Option',
  verts: 'Four Verticals',
  curls: 'Curl Flats',
  posts: 'Double Post',
  build: 'Build-up',
  counter: 'Counter-attack',
  wide: 'Wide overload',
  freekick: 'Free kick',
  fk: 'Free kick',
  pen: 'Penalty',
};
const words = (s: string) =>
  LABELS[s] ?? s.replace(/[-:]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
export function releaseText(
  milliseconds: number,
  green: boolean,
  clipped = false,
): string {
  if (!Number.isFinite(milliseconds)) return 'Not recorded';
  const n = Math.round(Math.abs(milliseconds));
  if (n === 0) return green ? 'Perfect · on time' : 'On time';
  return (
    (green ? 'Perfect · ' : '') +
    n +
    (clipped && n >= 250 ? '+' : '') +
    ' ms ' +
    (milliseconds < 0 ? 'early' : 'late')
  );
}
export function basketballFeedback(p: Possession): PlayFeedback {
  const e = p.end,
    shot =
      e && !(['make', 'miss', 'block'] as string[]).includes(e.kind)
        ? null
        : p.lastShot;
  const timed =
    !!shot && ['three', 'mid', 'close', 'layup'].includes(shot.kind);
  const next = !shot
    ? e?.kind === 'clock'
      ? 'Use a screen or a quick pass before the shot clock expires.'
      : 'Keep the pass lane clear; move the ball before the double arrives.'
    : !timed
      ? shot.make
        ? 'Keep creating that lane. The finish used the player’s dunk and contact ratings.'
        : 'Create a clearer lane or pass out when the rim defender is set.'
      : shot.contest === 'heavy' || shot.contest === 'smothered'
        ? 'Create space with SCREEN, a pass or STEP BACK before the next shot.'
        : timed && !shot.greened
          ? 'Match the release to the green slice; catch-and-shoot and moving shots have different rhythms.'
          : shot.make
            ? 'Keep finding that look. The timing and space were both there.'
            : 'The timing was good. Even a clean release can miss through a contest; keep creating space.';
  return {
    title: 'Last possession',
    result: e?.text ?? (shot?.make ? 'Basket made' : 'Shot attempt'),
    facts: [
      ...(shot
        ? [
            { label: 'Shot', value: words(shot.kind) },
            {
              label: 'Release',
              value: timed
                ? releaseText(shot.off * 250, shot.greened, true)
                : 'Automatic finish',
            },
            { label: 'Coverage', value: words(shot.contest) + ' contest' },
          ]
        : []),
      {
        label: 'Ball movement',
        value: p.passes + ' ' + (p.passes === 1 ? 'pass' : 'passes'),
      },
    ],
    next,
  };
}
export function footballFeedback(
  p: Play,
  settlement?: { text: string; flag?: { kind: string; by: string } },
): PlayFeedback {
  const e = p.end,
    run = p.call === 'run';
  const gain = e ? Math.round(e.gain) : 0;
  const read = p.option;
  const choice = read && (read.keep ? 'QB keeper' : 'RB handoff');
  const advice = read && (read.crash
    ? read.keep
      ? 'You read the crash. Follow the tackle around the end, then cut upfield.'
      : 'The end cut inside. Tap KEEP after the snap to take the QB around him.'
    : read.keep
      ? 'The end stayed wide. Wait for the handoff to attack inside him.'
      : 'You read the contain. Let the guards open the inside lane before you burst.');
  const next = settlement?.flag
    ? 'The flag changed this play. Check the new down and distance before choosing your next call.'
    : advice || (e?.kind === 'sack'
      ? p.evade
        ? 'EVADE buys a short window. Get the ball out to your nearest open receiver or tap RUN IT.'
        : 'When the red arc appears, aim the stick away from the rush and tap EVADE. You can still throw.'
      : e?.kind === 'int'
        ? 'Check the defender in the throwing lane, not just the receiver. Touch and lob can clear underneath coverage.'
        : run && p.stamina < 0.25
          ? 'Stamina was low at the whistle. Save the burst for a clear lane; it shares energy with your skill moves.'
          : run && gain < 3
            ? 'Follow the lane arrow through the hole before cutting upfield. Flip the play to attack the other side.'
            : !run && !e?.caught
              ? 'Lead the receiver into space. Under pressure, take the shorter throw, step away with the stick, or throw it away outside the tackles.'
              : gain >= 10
                ? 'Keep exploiting that space. Use a different concept if the next coverage takes it away.'
                : 'Mix runs with quick throws to keep the next down manageable.');
  return {
    title: 'Last play',
    result: settlement?.flag ? settlement.text : (e?.text ?? 'Play complete'),
    facts: [
      { label: run ? 'Run' : 'Concept', value: choice || words(run ? p.run : p.concept) },
      read ? { label: 'Read Option', value: read.crash ? 'End crashed' : 'End stayed wide' }
        : { label: 'Defense', value: words(p.coverage) + ' coverage' },
      {
        label: settlement?.flag ? 'Gain before flag' : 'Gain',
        value: (gain > 0 ? '+' : '') + gain + ' yd',
      },
      ...(settlement?.flag
        ? [{ label: 'Flag accepted', value: words(settlement.flag.kind) }]
        : []),
      { label: 'Energy at whistle', value: Math.round(p.stamina * 100) + '%' },
    ],
    next,
  };
}
function soccerTip(e: Attack['end'], s: Attack['lastShot']) {
  if (e?.kind === 'O') return 'Release the pass before your runner crosses the last defender, or use a runner starting deeper.';
  if (e?.kind === 'T') return 'Play forward earlier. A quick pass can beat a defender and save sprint energy.';
  if (e?.kind === 'G') return s?.driven ? 'You found room for the longer wind-up. Watch for that space on the next attack.' : 'Keep creating that angle. Watch the keeper before repeating the same finish.';
  if (e?.kind === 'B') return 'Take a touch sideways to open a shooting lane, or pass across the box.';
  if (!s) {
    if (e?.text.startsWith('SMOTHERED')) return 'The keeper closed you down. Shoot sooner or pass across the box as he rushes out.';
    if (e?.kind === 'S') return 'The keeper reached the ball first. Try a shorter pass or a low cutback.';
    if (e?.text.startsWith('TACKLED')) return 'Ease off sprint to keep the ball close. Flick sideways as the defender commits.';
    if (e?.text.startsWith('INTERCEPTED')) return 'Draw the defender toward you, then tap a teammate with a clear passing lane.';
    return 'Use PASS to escape pressure or THRU for a runner behind the defense.';
  }
  if (!s.greened) return s.off < 0 ? 'Hold a little longer. Release as the marker reaches the green.' : 'Release a little sooner, as the marker reaches the green.';
  if (e?.kind === 'W') {
    if (e.text.startsWith('OVER')) return 'Good timing. Aim a little lower to keep the ball under the bar.';
    if (s.driven) return 'Good timing. Power shots spread more. Aim inside the post or use SHOOT for placement.';
    return 'Good timing. Leave more room inside the post or take another touch toward goal.';
  }
  if (s.kind === 'pen') return 'Try a different corner with the same release timing.';
  if (aimedNearKeeper(s)) return 'Your aim was close to the keeper. Slide farther toward the open post.';
  return 'Good timing. Try moving the keeper with a pass across goal before the finish.';
}
export function soccerFeedback(a: Attack): PlayFeedback {
  const s = finalShot(a);
  const e = a.end;
  return {
    title: 'Last attack',
    result: e?.text ?? 'Attack complete',
    facts: [
      { label: 'Attack', value: words(a.scenario) },
      ...(s
        ? [
            { label: 'Shot', value: s.driven ? 'Power strike' : s.kind === 'shot' ? 'Placed' : words(s.kind) },
            { label: 'Release', value: releaseText(s.off * 1000, s.greened) },
            { label: 'Aim', value: s.assisted ? 'Assisted' : 'Manual' },
            ...(Number.isFinite(s.speed) ? [{ label: 'Ball speed', value: Math.round(s.speed * 3.6) + ' km/h' }] : []),
          ]
        : []),
      { label: 'Sprint energy', value: Math.round(a.stamina * 100) + '%' },
    ],
    next: soccerTip(e, s),
  };
}

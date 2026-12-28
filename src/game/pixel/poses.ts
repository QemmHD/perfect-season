// The moves, as poses over time. Each takes a phase (0 to 1 through the move, or any number for a
// loop like a run) and returns the pose for that moment. Animations step at a pixel-art frame rate
// (the games quantize the phase), so each frame reads as a drawn frame.
import { blend, type Pose, STAND } from './rig';

const TAU = Math.PI * 2;
const ease = (t: number) => t * t * (3 - 2 * t);
const clamp = (t: number) => Math.max(0, Math.min(1, t));

/** Standing ready, breathing. */
export function idle(phase: number): Pose {
  const b = Math.sin(phase * TAU) * 0.008;
  return { ...STAND, crouch: 0.02 + b };
}

/**
 * Running: legs cycle, arms swing opposite, a forward lean that grows with speed (0-1). One phase
 * unit is one stride pair.
 */
export function run(phase: number, speed = 1): Pose {
  const a = phase * TAU;
  const s = Math.sin(a);
  const k = 0.4 + 0.6 * speed;
  // the leg swinging back kicks its heel up; the one coming through stays fairly straight
  const kick = (x: number) => 0.25 + 1.25 * Math.max(0, x) ** 1.5;
  return {
    lean: 0.1 + 0.12 * speed,
    crouch: 0.025 + 0.02 * Math.abs(Math.cos(a)) * k,
    lift: 0.03 * Math.max(0, Math.sin(a * 2 + 0.5)) * k,
    hipL: 0.58 * s * k,
    kneeL: kick(-Math.sin(a + 0.5)) * k + 0.1,
    hipR: -0.58 * s * k,
    kneeR: kick(Math.sin(a + 0.5)) * k + 0.1,
    shL: -0.7 * s * k,
    elL: 1.45,
    shR: 0.7 * s * k,
    elR: 1.45,
    abL: 0.16,
    abR: 0.16,
  };
}

/** Dribbling: his right hand pumps the ball; the left guards. Running or standing (speed 0). */
export function dribble(phase: number, speed: number, beat?: number): Pose {
  const base = speed > 0.05 ? run(phase, speed) : { ...idle(phase), crouch: 0.07, lean: 0.2, hipL: 0.25, kneeL: 0.5, hipR: -0.1, kneeR: 0.45 };
  const bounce = beat === undefined ? Math.sin(phase * TAU * (speed > 0.05 ? 2 : 1.6)) : bounceHeight(beat) * 2 - 1;
  return {
    ...base,
    shR: 0.55 + 0.12 * bounce,
    elR: 0.35 - 0.25 * bounce,
    abR: 0.22,
    shL: 0.7,
    elL: 0.9,
    abL: 0.35,
  };
}

/** The ball's height in a dribble (0 at the floor, 1 at the hand), for the same phase. */
export function dribbleBall(phase: number, speed: number): number {
  return bounceHeight((phase * (speed > 0.05 ? 2 : 1.6)) % 1);
}

export function bounceHeight(p: number): number {
  // fast down, slower back up
  return p < 0.45 ? 1 - ease(p / 0.45) : ease((p - 0.45) / 0.55);
}

/**
 * The jump shot. 0-0.25 the gather (dip, ball to the chest), 0.25-0.75 the rise (up, ball above the
 * head), 0.75-1 the release and follow-through at the top. `release` is where the ball leaves.
 */
export function jumpShot(phase: number): Pose {
  const t = clamp(phase);
  const gather: Pose = { lean: 0.08, crouch: 0.09, lift: 0, hipL: 0.4, kneeL: 0.85, hipR: 0.35, kneeR: 0.8, shL: 1.0, elL: 1.4, shR: 1.1, elR: 1.6, abL: 0.25, abR: 0.15, nod: 0.1 };
  // the set point: shooting elbow under the ball, forearm straight up, guide hand on its side
  const set: Pose = { lean: -0.04, crouch: 0, lift: 0.14, hipL: 0.1, kneeL: 0.25, hipR: 0.05, kneeR: 0.2, shL: 2.15, elL: 0.95, shR: 2.3, elR: 0.8, abL: 0.3, abR: 0.08, nod: 0.25 };
  // the release: the shooting arm snaps straight up and forward
  const flick: Pose = { lean: -0.05, crouch: 0, lift: 0.15, hipL: 0.12, kneeL: 0.35, hipR: 0.06, kneeR: 0.3, shL: 2.05, elL: 0.75, shR: 2.8, elR: 0.12, abL: 0.32, abR: 0.06, nod: 0.3 };
  if (t < 0.25) return blend(STAND, gather, ease(t / 0.25));
  if (t < 0.75) return blend(gather, set, ease((t - 0.25) / 0.5));
  return blend(set, flick, ease((t - 0.75) / 0.25));
}

/** Coming down after a shot (0-1): back to the floor with a soft landing. */
export function land(phase: number, from: Pose): Pose {
  const t = clamp(phase);
  const landing: Pose = { ...STAND, crouch: 0.08, hipL: 0.35, kneeL: 0.7, hipR: 0.3, kneeR: 0.65, shL: 0.6, elL: 0.6, shR: 0.7, elR: 0.5 };
  if (t < 0.5) return blend(from, { ...landing, lift: 0 }, ease(t / 0.5));
  return blend(landing, STAND, ease((t - 0.5) / 0.5));
}

/** A layup off one foot: the right knee drives up, the right arm lays it in at full stretch. */
export function layup(phase: number): Pose {
  const t = clamp(phase);
  const step: Pose = { lean: 0.15, crouch: 0.06, lift: 0, hipL: 0.5, kneeL: 0.6, hipR: -0.45, kneeR: 0.4, shL: 0.9, elL: 1.2, shR: 1.0, elR: 1.3, abL: 0.2, abR: 0.15 };
  const up: Pose = { lean: 0.02, crouch: 0, lift: 0.2, hipL: -0.15, kneeL: 0.4, hipR: 1.35, kneeR: 1.7, shL: 1.4, elL: 1.1, shR: 2.95, elR: 0.15, abL: 0.35, abR: 0.08, nod: 0.3 };
  if (t < 0.35) return blend(STAND, step, ease(t / 0.35));
  return blend(step, up, ease((t - 0.35) / 0.65));
}

/**
 * A dunk. `kind`: 'two' two hands, 'one' one-handed tomahawk, 'contact' through a defender (the
 * same rise with knees tucked and both arms cocked back further).
 */
export type DunkStyle = 'one' | 'two' | 'contact' | 'tomahawk' | 'windmill' | 'hang';
export function dunk(phase: number, kind: DunkStyle): Pose {
  const t = clamp(phase);
  const load: Pose = { lean: 0.25, crouch: 0.12, lift: 0, hipL: 0.55, kneeL: 1.1, hipR: 0.5, kneeR: 1.05, shL: -0.4, elL: 0.6, shR: -0.45, elR: 0.6, abL: 0.2, abR: 0.2 };
  if (kind === 'hang') {
    // on the rim after the slam: both hands up on it, knees tucked, swinging a little
    const sw = Math.sin(t * Math.PI * 2) * 0.12;
    return { lean: -0.05 + sw * 0.3, crouch: 0, lift: 0.3, hipL: 0.7 + sw, kneeL: 1.3, hipR: 0.6 + sw, kneeR: 1.2, shL: 3.05, elL: 0.05, shR: 3.1, elR: 0.05, abL: 0.15, abR: 0.15, nod: 0.15 };
  }
  if (kind === 'tomahawk') {
    // one hand, the ball cocked far back behind his head, then hammered down
    const cock: Pose = { lean: -0.25, crouch: 0, lift: 0.4, hipL: 0.35, kneeL: 1.4, hipR: 0.6, kneeR: 1.7, shL: 1.6, elL: 0.8, shR: 3.95, elR: 1.6, abL: 0.5, abR: 0.1, nod: 0.3 };
    const slam: Pose = { ...cock, lean: 0.2, shR: 2.0, elR: 0.1, shL: 1.0, nod: -0.15 };
    if (t < 0.25) return blend(STAND, load, ease(t / 0.25));
    if (t < 0.72) return blend(load, cock, ease((t - 0.25) / 0.47));
    return blend(cock, slam, ease((t - 0.72) / 0.28));
  }
  if (kind === 'windmill') {
    // the ball arm swings a full circle down, back and over the top on the way up
    const base: Pose = { lean: -0.1, crouch: 0, lift: 0.4, hipL: 0.4, kneeL: 1.3, hipR: 0.5, kneeR: 1.5, shL: 1.2, elL: 0.9, shR: 0, elR: 0.1, abL: 0.5, abR: 0.25, nod: 0.25 };
    if (t < 0.25) return blend(STAND, load, ease(t / 0.25));
    const k = (t - 0.25) / 0.75;
    const up = blend(load, base, ease(Math.min(1, k * 2)));
    // the arm angle runs from at his side, back (negative), down, forward and up over the rim
    const arm = -0.6 - 1.2 * Math.sin(Math.min(1, k) * Math.PI) + Math.min(1, k) * 3.2;
    return { ...up, shR: k < 0.85 ? arm : 2.6 - (k - 0.85) * 4, elR: 0.1, twist: Math.sin(k * Math.PI) * 0.35 };
  }
  const cock: Pose =
    kind === 'one'
      ? { lean: -0.12, crouch: 0, lift: 0.36, hipL: 0.2, kneeL: 1.1, hipR: 0.45, kneeR: 1.5, shL: 1.3, elL: 0.9, shR: 3.6, elR: 0.9, abL: 0.45, abR: 0.15, nod: 0.25 }
      : kind === 'contact'
        ? { lean: -0.18, crouch: 0, lift: 0.4, hipL: 0.85, kneeL: 1.9, hipR: 0.75, kneeR: 1.8, shL: 3.5, elL: 0.8, shR: 3.6, elR: 0.8, abL: 0.25, abR: 0.25, nod: 0.3 }
        : { lean: -0.1, crouch: 0, lift: 0.36, hipL: 0.35, kneeL: 1.2, hipR: 0.3, kneeR: 1.15, shL: 3.3, elL: 0.5, shR: 3.35, elR: 0.5, abL: 0.2, abR: 0.2, nod: 0.25 };
  const slam: Pose = { ...cock, lean: 0.12, shL: kind === 'one' ? 1.0 : 2.2, elL: 0.2, shR: 2.25, elR: 0.15, nod: -0.1 };
  if (t < 0.25) return blend(STAND, load, ease(t / 0.25));
  if (t < 0.7) return blend(load, cock, ease((t - 0.25) / 0.45));
  return blend(cock, slam, ease((t - 0.7) / 0.3));
}

/** A chest pass: both arms push out (0-1). */
export function pass(phase: number): Pose {
  const t = clamp(phase);
  const load: Pose = { ...STAND, lean: 0.1, crouch: 0.05, hipL: 0.35, kneeL: 0.5, hipR: -0.2, kneeR: 0.35, shL: 0.6, elL: 1.9, shR: 0.6, elR: 1.9, abL: 0.35, abR: 0.35 };
  const out: Pose = { ...load, lean: 0.18, shL: 1.45, elL: 0.15, shR: 1.45, elR: 0.15, abL: 0.15, abR: 0.15 };
  if (t < 0.4) return blend(STAND, load, ease(t / 0.4));
  return blend(load, out, ease((t - 0.4) / 0.6));
}

/** Guarding: low, wide, hands up and out; shuffles with the phase. */
export function defend(phase: number, active: number): Pose {
  const s = Math.sin(phase * TAU);
  return {
    lean: 0.22,
    crouch: 0.087 + 0.011 * s,
    side: 0.082 * s,
    twist: 0.11 * s,
    lift: 0,
    spread: 0.27,
    hipL: 0.35 + 0.12 * s * active,
    kneeL: 0.75,
    hipR: 0.3 - 0.12 * s * active,
    kneeR: 0.7,
    shL: 1.15 + 0.64 * active + 0.25 * s,
    elL: 0.35,
    shR: 0.98 + 0.37 * active - 0.25 * s,
    elR: 0.5,
    abL: 0.9,
    abR: 0.85,
  };
}

/** Going up to contest or block (0-1). */
export function contest(phase: number): Pose {
  const t = clamp(phase);
  const up: Pose = { lean: -0.02, crouch: 0, lift: 0.17, hipL: 0.15, kneeL: 0.4, hipR: 0.1, kneeR: 0.35, shL: 3.0, elL: 0.15, shR: 2.6, elR: 0.3, abL: 0.25, abR: 0.3, nod: 0.25 };
  const load: Pose = { ...defend(0, 0), crouch: 0.12 };
  if (t < 0.3) return blend(defend(0, 0), load, ease(t / 0.3));
  if (t < 0.7) return blend(load, up, ease((t - 0.3) / 0.4));
  return blend(up, { ...up, lift: 0.04 }, ease((t - 0.7) / 0.3));
}

/** Arms out to catch (0-1). */
export function catchBall(phase: number): Pose {
  const t = clamp(phase);
  const reach: Pose = { ...STAND, lean: 0.12, shL: 1.3, elL: 0.4, shR: 1.3, elR: 0.4, abL: 0.25, abR: 0.25 };
  return blend(STAND, reach, ease(t));
}

/** A celebration: fist pump. */
export function celebrate(phase: number): Pose {
  const s = Math.abs(Math.sin(phase * TAU));
  return { ...STAND, lift: 0.05 * s, shR: 2.5 + 0.5 * s, elR: 0.9, shL: 0.3, elL: 1.2, nod: 0.2 };
}

/** Off balance: crossed up or posterized, leaning back with the arms out (0-1). */
export function stumble(phase: number): Pose {
  const t = clamp(phase);
  const fall: Pose = { lean: -0.38, side: 0.18, crouch: 0.12, lift: 0, spread: 0.3, hipL: 0.75, kneeL: 1.1, hipR: -0.25, kneeR: 0.5, shL: 1.5, elL: 0.4, shR: 2.2, elR: 0.6, abL: 1.1, abR: 0.9, nod: 0.35 };
  if (t < 0.3) return blend(defend(0, 0), fall, ease(t / 0.3));
  return blend(fall, { ...fall, lean: -0.3, crouch: 0.1 }, ease((t - 0.3) / 0.7));
}

/** A crossover: low, the ball whipped from one hand to the other, a hard plant (0-1). */
export function crossover(phase: number): Pose {
  const t = clamp(phase);
  const s = Math.sin(t * Math.PI);
  return {
    lean: 0.3,
    side: -0.25 * s,
    crouch: 0.1,
    lift: 0,
    spread: 0.25,
    hipL: 0.5 * s,
    kneeL: 0.9,
    hipR: -0.3 * s,
    kneeR: 0.7,
    shL: 0.5 + 0.3 * s,
    elL: 0.9,
    shR: 0.4 + 0.4 * (1 - s),
    elR: 0.5,
    abL: 0.3 + 0.4 * s,
    abR: 0.3 + 0.4 * (1 - s),
  };
}

/** A standing dunk: a two-foot power jump, both hands (0-1). */
export function standDunk(phase: number): Pose {
  return dunk(phase, 'two');
}

// ---------- football ----------

/** Set at the line: a lineman's three-point stance, a skill player's two-point. */
export function stance(three: boolean): Pose {
  if (three)
    return { lean: 1.05, crouch: 0.16, lift: 0, spread: 0.18, hipL: 1.0, kneeL: 1.5, hipR: 0.6, kneeR: 1.3, shL: 1.25, elL: 0.1, shR: 0.4, elR: 0.6, abL: 0.15, abR: 0.2, nod: 0.5 };
  return { lean: 0.35, crouch: 0.08, lift: 0, spread: 0.12, hipL: 0.5, kneeL: 0.8, hipR: 0.2, kneeR: 0.6, shL: 0.5, elL: 0.9, shR: 0.4, elR: 1.0, abL: 0.25, abR: 0.25, nod: 0.3 };
}

// Astra. A slot receiver rocks onto a forward foot, the back leans into his
// first step and the QB shows both hands. Staggered feet help read the exchange.
export function readyAtSnap(role: 'back' | 'receiver' | 'pocket' | 'coverage', phase: number): Pose {
  const s = Math.sin(phase * TAU);
  const base = { ...stance(false), crouch: 0.064 + s * 0.006, spread: 0.2 };
  if (role === 'pocket') return { ...base, lean: 0.14, twist: -0.08, hipL: 0.38, hipR: 0.23, shL: 0.58, shR: 0.62, elL: 1.14, elR: 1.12, abL: -0.17, abR: -0.18 };
  if (role === 'coverage') return { ...base, lean: 0.43, spread: 0.31, hipL: 0.48, hipR: 0.51, elL: 0.35, elR: 0.39, shL: -0.18, shR: -0.11, abL: 0.45, abR: 0.4 };
  const wide = role === 'receiver';
  return { ...base, lean: wide ? 0.66 : 0.51, crouch: base.crouch + 0.024, spread: wide ? 0.14 : 0.21, nod: 0.63,
    hipL: wide ? 1.02 : 0.84, kneeL: 1.11, hipR: -0.15, kneeR: 0.68, twist: -0.22, shL: -0.88, elL: 0.82, shR: 0.14, elR: 0.92, abL: 0.16, abR: 0.12 };
}

/** A stutter, the outside foot planted wide, then a spring back into the run. */
export function cutWithBall(phase: number, sign: number): Pose {
  const t = clamp(phase);
  const end = carry(t * 0.64, 0.92);
  const load = Math.sin(Math.PI * t);
  const left = sign < 0;
  return { ...end, side: 0.31 * sign * load, lean: 0.28 + 0.18 * load, twist: -0.48 * sign * load,
    crouch: 0.035 + 0.09 * load, spread: 0.15 + 0.35 * load, lift: end.lift * (1 - load),
    kneeL: end.kneeL + (left ? 0.35 : 0.05) * load, kneeR: end.kneeR + (left ? 0.05 : 0.35) * load,
    shR: 0.15 - load * 0.51, elR: 1.13 - 0.4 * load, abR: 0.21 + 0.83 * load };
}

/** Blocking: low, hands out into the man in front. */
export function block(phase: number): Pose {
  const s = Math.sin(phase * TAU) * 0.08;
  return { lean: 0.45, crouch: 0.1, lift: 0, spread: 0.2, hipL: 0.55 + s, kneeL: 0.9, hipR: 0.2 - s, kneeR: 0.7, shL: 1.45, elL: 0.35, shR: 1.4, elR: 0.4, abL: 0.25, abR: 0.25 };
}

/** The throw: the ball cocked back by the ear, then the arm comes over the top (0-1). */
export function throwBall(phase: number): Pose {
  const t = clamp(phase);
  const cock: Pose = { lean: -0.1, crouch: 0.03, lift: 0, hipL: 0.45, kneeL: 0.3, hipR: -0.3, kneeR: 0.4, shL: 1.3, elL: 0.6, shR: 2.6, elR: 1.9, abL: 0.2, abR: 0.5, twist: -0.4 };
  const release: Pose = { lean: 0.3, crouch: 0.05, lift: 0, hipL: 0.5, kneeL: 0.5, hipR: -0.4, kneeR: 0.3, shL: 0.4, elL: 0.9, shR: 2.4, elR: 0.1, abL: 0.2, abR: 0.15, twist: 0.4 };
  const finish: Pose = { ...release, shR: 1.2, elR: 0.4, lean: 0.4 };
  if (t < 0.45) return blend(STAND, cock, ease(t / 0.45));
  if (t < 0.7) return blend(cock, release, ease((t - 0.45) / 0.25));
  return blend(release, finish, ease((t - 0.7) / 0.3));
}

/** Running with the ball tucked under his left arm. */
export function carry(phase: number, speed = 1): Pose {
  return { ...run(phase, speed), shL: 0.35, elL: 1.85, abL: 0.05 };
}

/** The stiff arm: the free arm locked straight out at the tackler. */
export function stiffArm(phase: number): Pose {
  return { ...carry(phase, 0.9), shR: 1.55, elR: 0.05, abR: 0.25, lean: 0.25 };
}

/** Lowering the shoulder: bent low into contact. */
export function truck(phase: number): Pose {
  return { ...carry(phase, 0.9), lean: 0.75, crouch: 0.08, shR: 0.9, elR: 1.6, nod: -0.3 };
}

/** A spin: the shoulders whip around. */
export function spin(phase: number): Pose {
  const t = clamp(phase);
  return { ...carry(t * 2, 0.8), twist: Math.sin(t * Math.PI * 2) * 1.2, side: Math.sin(t * Math.PI) * 0.2 };
}

/** Diving at the ball carrier (0-1). */
export function dive(phase: number): Pose {
  const t = clamp(phase);
  const flat: Pose = { lean: 1.35, crouch: 0.3, lift: 0.04, spread: 0.1, hipL: -0.4, kneeL: 0.4, hipR: -0.2, kneeR: 0.3, shL: 1.6, elL: 0.3, shR: 1.6, elR: 0.3, abL: 0.25, abR: 0.25, nod: 0.6 };
  return blend({ ...STAND, lean: 0.5 }, flat, ease(t));
}

/** Down on the turf. */
export function grounded(): Pose {
  return { lean: 1.45, crouch: 0.42, lift: 0, spread: 0.15, hipL: -0.6, kneeL: 0.3, hipR: -0.5, kneeR: 0.4, shL: 1.8, elL: 0.6, shR: 1.4, elR: 0.9, abL: 0.6, abR: 0.5, nod: 0.5 };
}

/** Backpedaling in coverage. */
export function backpedal(phase: number): Pose {
  const s = Math.sin(phase * TAU);
  return { lean: 0.32, crouch: 0.07, lift: 0, spread: 0.1, hipL: 0.25 + 0.3 * s, kneeL: 0.8, hipR: 0.25 - 0.3 * s, kneeR: 0.8, shL: 0.5 - 0.4 * s, elL: 1.2, shR: 0.5 + 0.4 * s, elR: 1.2, abL: 0.3, abR: 0.3 };
}

/** The kick: plant and swing through (0-1). */
export function kickLeg(phase: number): Pose {
  const t = clamp(phase);
  const plant: Pose = { lean: 0.1, crouch: 0.04, lift: 0, hipL: 0.1, kneeL: 0.3, hipR: -0.7, kneeR: 1.3, shL: 0.6, elL: 0.4, shR: -0.4, elR: 0.3, abL: 0.7, abR: 0.5 };
  const swing: Pose = { lean: -0.2, crouch: 0.02, lift: 0, hipL: 0.05, kneeL: 0.2, hipR: 1.6, kneeR: 0.1, shL: 1.0, elL: 0.3, shR: -0.6, elR: 0.3, abL: 0.9, abR: 0.6 };
  if (t < 0.5) return blend(STAND, plant, ease(t / 0.5));
  return blend(plant, swing, ease((t - 0.5) / 0.5));
}

/** Two planted steps. The ball moves across the torso, never drops into a third bounce. */
export function euroGather(phase: number): Pose {
  const t = clamp(phase);
  const first: Pose = { ...STAND, lean: 0.34, crouch: 0.085, hipR: 0.88, kneeR: 1.14, hipL: -0.3, kneeL: 0.66,
    spread: 0.32, side: 0.29, twist: -0.3, shL: 0.94, elL: 1.46, abL: -0.51, shR: 0.45, elR: 1.52, abR: 0.1 };
  const step: Pose = { ...first, hipL: 0.75, kneeL: 1.05, hipR: -0.26, kneeR: 0.52, side: -0.22, twist: 0.15,
    crouch: 0.07, shR: 0.89, elR: 1.52, abR: -0.57, shL: 0.85, elL: 1.5, abL: 0.09 };
  const finish = { ...layup(0.43), hipR: 0.86, kneeR: 1.24, side: -0.13, twist: 0.19 };
  if (t < 0.23) return blend(dribble(0.12, 0.34), first, ease(t / 0.23));
  if (t < 0.7) return blend(first, step, ease((t - 0.23) / 0.47));
  return blend(step, finish, ease((t - 0.7) / 0.3));
}

/** Show the ball above the brow and sink back to the loaded leg, keeping both feet down. */
export function pumpFake(phase: number): Pose {
  const t = clamp(phase);
  const load = jumpShot(0.25);
  const show = { ...jumpShot(0.67), crouch: 0.022, lift: 0, lean: 0.09, hipR: 0.16, kneeR: 0.31, hipL: 0.2, kneeL: 0.38 };
  return blend(load, show, ease(t < 0.43 ? t / 0.43 : t < 0.57 ? 1 : (1 - t) / 0.43));
}

/** Snatch, chin, absorb. Keep elbows out while bringing a board back into traffic. */
export function secureBoard(phase: number): Pose {
  const t = clamp(phase);
  const rise = { ...contest(0.88), abL: 0.05, abR: 0.06, shL: 2.77, shR: 2.76, elL: 0.27, elR: 0.28 };
  const pull = { ...jumpShot(0.24), twist: 0.2, side: 0.11, lean: 0.23, elL: 1.83, elR: 1.75, abL: -0.2, abR: -0.19 };
  const brace = { ...pull, spread: 0.35, crouch: 0.095, kneeR: 0.96, twist: -0.15, side: -0.05 };
  if (t < 0.39) return blend(rise, pull, ease(t / 0.39));
  if (t < 0.71) return blend(pull, brace, ease((t - 0.39) / 0.32));
  return blend(brace, { ...pull, crouch: 0.048 }, ease((t - 0.71) / 0.29));
}

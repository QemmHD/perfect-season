// Codex: screen-relative, full two-axis movement. Field y increases toward the far end zone.
import type { Pt } from './types';

type FieldProjection = { screenOf(x: number, y: number): Pt | null };

/**
 * Codex (OpenAI) · Astra. A screen diagonal should follow the turf under
 * the runner. In the side view a yard across has less than half the pixels
 * of a yard upfield. Portrait scale also changes with depth and lens.
 * Input has already turned with the screen. Undo the two local scales,
 * keeping exact field axes and the thumb's radial throttle.
 */
export function runnerInput(v: Pt, at: Pt, view: 'end' | 'side', field: FieldProjection): Pt {
  if (!v.x || !v.y) return v;
  const origin = field.screenOf(at.x, at.y);
  const across = field.screenOf(at.x + 1, at.y);
  const up = field.screenOf(at.x, at.y + 0.1);
  if (!origin || !across || !up) return v;
  // Ignore horizontal perspective drift on upfield runs. Straight ahead
  // must still hold the sideline even when the camera pans across.
  const lateral = Math.abs(view === 'side' ? across.y - origin.y : across.x - origin.x);
  const forward = 10 * Math.abs(view === 'side' ? up.x - origin.x : up.y - origin.y);
  if (!Number.isFinite(lateral + forward) || lateral < 0.01 || forward < 0.01) return v;
  const x = v.x * forward, y = v.y * lateral;
  const scale = Math.hypot(v.x, v.y) / Math.hypot(x, y);
  return { x: x * scale, y: y * scale };
}

/** Radial dead zone removes thumb jitter; full deflection retains the full speed budget. */
export function screenRunInput(x: number, y: number, view: 'end' | 'side'): Pt {
  const length = Math.hypot(x, y);
  if (!Number.isFinite(length) || length <= 0.12) return { x: 0, y: 0 };
  const strength = (Math.min(1, length) - 0.12) / 0.88;
  const sx = (x / length) * strength,
    sy = (y / length) * strength;
  return view === 'side' ? { x: -sy, y: sx } : { x: sx, y: -sy };
}

/** A held stick counts for a new carrier when its upfield share is at least this (or on a designed handoff). */
export const CARRY_UPFIELD = 0.3;
/** An uncounted stick takes over once it has moved this far from where it was when the ball changed hands. */
export const CARRY_MOVE = 0.25;

/**
 * The momentum carry (Claude, nfl-1, extended by Codex for Astra). At a possession change, a
 * held stick takes over on a designed handoff, an upfield push or a new direction in flight. Otherwise
 * the new carrier runs on his momentum (`null`) until a new touch of the stick (or a key press), or
 * until the held stick moves CARRY_MOVE from where it was. From then on the stick is direct control:
 * its vector, and {0,0} (a brake) when it is centred or let go. So a thumb drifting the quarterback
 * back-left never sends the receiver back-left after the catch, and a late thumb never stops him.
 * A touch made while the ball is in the air (`touch(true)`: nobody carries it, and the stick can only
 * be there for whoever catches it) is deliberate, so a stick it holds at the catch counts whatever
 * its direction. A held pocket thumb can also select the exit by turning while the ball travels.
 */
export class CarryGate {
  private carrier: number | null = null;
  private steering = false;
  private at: Pt | null = null;
  /** a touch made while the ball was in the air, waiting for the catch (Claude, nfl-1 review fix) */
  private fresh = false;
  private inFlight = false;
  private pocket: Pt | null = null;

  /**
   * A new touch of the stick, or a key press: the player has the carrier from now on. `inAir`:
   * made while the ball is in the air, so it is meant for the receiver who catches it.
   */
  touch(inAir = false) {
    this.steering = true;
    if (inAir && this.carrier === null) this.fresh = true;
  }

  /** A new play: nobody has the ball yet. */
  reset() {
    this.carrier = null;
    this.steering = false;
    this.at = null;
    this.fresh = false;
    this.inFlight = false;
    this.pocket = null;
  }

  /**
   * This step's input. `carrier` is the ball carrier's id while he runs (null otherwise),
   * `handoff` whether he got it on a designed run, `stick` the held stick as a field vector
   * (after the dead zone), or null when nothing is held.
   */
  input(carrier: number | null, handoff: boolean, stick: Pt | null, inFlight = false): Pt | null {
    if (carrier === null) {
      if (!inFlight) this.pocket = stick;
      this.inFlight = inFlight;
    }
    if (carrier !== this.carrier) {
      this.carrier = carrier;
      const len = stick ? Math.hypot(stick.x, stick.y) : 0;
      // The thrower's thumb never lifted. Compare with the pocket direction
      // instead of resetting the origin to the new command at the catch.
      // Easing off along the same heading is not a command to run backward.
      let turned = false;
      if (this.inFlight && stick && len >= CARRY_MOVE) {
        const old = this.pocket ?? { x: 0, y: 0 };
        const size = Math.hypot(old.x, old.y);
        const scale = size > len ? len / size : 1;
        turned = Math.hypot(stick.x - old.x * scale, stick.y - old.y * scale) >= CARRY_MOVE;
      }
      this.at = stick;
      this.steering = !!stick && len > 0 && (handoff || this.fresh || turned || stick.y >= CARRY_UPFIELD * len);
      this.fresh = false;
      this.inFlight = false;
    } else if (!this.steering && stick && this.at) {
      // A stick resting inside its own radial dead zone has already removed
      // jitter. Don't add a second dead zone to a new runner's first steps.
      const centered = !this.at.x && !this.at.y;
      const moved = Math.hypot(stick.x - this.at.x, stick.y - this.at.y);
      if (centered ? moved > 0 : moved >= CARRY_MOVE) this.steering = true;
    }
    if (carrier === null) return stick ?? { x: 0, y: 0 };
    return this.steering ? (stick ?? { x: 0, y: 0 }) : null;
  }
}

/**
 * Which calls a practice drill allows (Training and UT Moments run Football2 with a drill): a run
 * drill only runs, a throw drill only passes, a kick drill no play call at all, a real game anything.
 * The tray, the book and AUDIBLE all go through this, so a run drill can never snap a pass (nfl-2
 * review fix: AUDIBLE used to flip a rushing Moment into a pass, which then counted as a rep).
 */
export function callAllowed(drill: string | null | undefined, call: 'run' | 'pass'): boolean {
  if (!drill) return true;
  if (drill === 'run') return call === 'run';
  if (drill === 'throw') return call === 'pass';
  return false;
}

/** What AUDIBLE does: line up the picked card's opposite call, if the drill allows it. */
export type Audible = { kind: 'card'; index: number } | { kind: 'book'; call: 'run' | 'pass' } | null;
export function audibleTo(cur: { call: 'run' | 'pass' }, cards: readonly { call: 'run' | 'pass' }[], drill: string | null | undefined): Audible {
  const call = cur.call === 'pass' ? 'run' : 'pass';
  if (!callAllowed(drill, call)) return null;
  const index = cards.findIndex((c) => c.call === call);
  return index >= 0 ? { kind: 'card', index } : { kind: 'book', call };
}

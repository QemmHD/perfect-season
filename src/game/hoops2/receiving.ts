// Codex (OpenAI) · Astra. The receiver can plan the next touch while the
// pass is on the way. This is controller state only and never enters a save.
import { aimPass, pass, pressShoot } from './engine';
import type { BallFlight, Possession, Pt } from './types';

export const RELEASE_TO_LOB = 0.12;
export const RECEIVING_WINDOW = 0.19;

/** A reachable chest/skip pass about to arrive. Lobs already have a finish. */
export function incoming(p: Possession): BallFlight | null {
  const b = p.ball;
  return !p.end && b?.kind === 'pass' && b.t1 - p.t <= RECEIVING_WINDOW ? b : null;
}

type NextTouch =
  | { kind: 'shoot'; flight: BallFlight }
  | {
      kind: 'pass';
      flight: BallFlight | null;
      source: number;
      target: number | null;
      at: number;
      held: boolean;
      tappedPlayer?: boolean;
    };

/** A single intent, tied to one pass / one ball handler. A second action
 * replaces the first. Losing the ball or interrupting input discards it. */
export class Receiving {
  private next: NextTouch | null = null;

  clear() {
    this.next = null;
  }

  beginShot(p: Possession) {
    const flight = incoming(p);
    this.next = flight ? { kind: 'shoot', flight } : null;
    return !!flight;
  }

  /** Letting go or swiping before the ball arrives cancels the read. */
  clearShot() {
    if (this.next?.kind === 'shoot') this.clear();
  }

  beginPass(p: Possession, dir: Pt | null, tappedPlayer?: number) {
    const flight = incoming(p);
    const source = flight?.who ?? p.handler;
    if (source === null || p.end || p.meter || p.finish || (p.ball && !flight) || source === tappedPlayer) return false;
    const direct = tappedPlayer !== undefined;
    this.next = {
      kind: 'pass',
      flight,
      source,
      target: tappedPlayer ?? (dir ? aimPass(p, dir, source) : null),
      tappedPlayer: direct,
      held: !direct,
      at: direct ? p.t : p.t + RELEASE_TO_LOB,
    };
    return true;
  }

  /** A tap sends it on the next step. Holding through the wind-up lifts it. */
  liftPass(p: Possession, dir: Pt | null) {
    const next = this.next;
    if (next?.kind !== 'pass' || next.tappedPlayer) return;
    if (dir) next.target = aimPass(p, dir, next.source);
    // If the ball hasn't reached us yet, still distinguish an intentional lob.
    next.held = p.t >= next.at;
    next.at = p.t;
  }

  clearPass() {
    if (this.next?.kind === 'pass' && !this.next.tappedPlayer) this.clear();
  }

  /** Run once just before each fixed step. Never backdate a shot to a time
   * before the catch or transfer a queued action to another ball handler. */
  apply(p: Possession, dir: Pt | null) {
    const next = this.next;
    if (!next) return;
    if (p.end || p.meter || p.finish) return this.clear();
    if (p.ball) {
      if (p.ball !== next.flight) this.clear();
      return;
    }
    const source = next.kind === 'shoot' ? next.flight.who : next.source;
    if (p.handler !== source) return this.clear();
    if (next.kind === 'shoot') {
      this.clear();
      if (p.bodies[source].h <= 0.15) pressShoot(p, { at: p.t, provisional: true });
      return;
    }
    if (p.t < next.at) return;
    this.clear();
    const target = next.held && dir ? aimPass(p, dir) : (next.target ?? aimPass(p, null));
    pass(p, target, next.held);
  }
}

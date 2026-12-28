// Codex (OpenAI). One local clock for the existing H2H timeouts. It never scores a game.
// MatchConn restores a missed final on wake. Give its 3s checks, 12s silence test
// and 4s stored-result query time to finish before using an expired deadline.
const WAKE_MS = 20000;
const GONE_MS = 25000;
const STALL_MS = 60000;
const GAP_MS = 7000;

export interface WaitInput {
  /** This phone has finished playing or the other phone is finishing our side. */
  done: boolean;
  taken: boolean;
  gone: boolean;
  rival: { drive: number; plays?: number; done: boolean } | null;
}
export interface MatchWait {
  deadline: number | null;
  reconnecting: boolean;
  /** The rival already took over or we are offline. Only an explicit, unpaid loss can leave. */
  canLeave: boolean;
  takeOver: boolean;
}
export const clearWait: MatchWait = { deadline: null, reconnecting: false, canLeave: false, takeOver: false };

export class MatchClock {
  private last: number | null = null;
  private goneAt: number | null = null;
  private waitingAt: number | null = null;
  private offlineAt: number | null = null;
  private progress = '';
  private graceUntil = 0;
  private asleep = false;

  check(now: number, state: WaitInput, visible: boolean, healthy: boolean, wake = false): MatchWait {
    if (state.rival?.done) return clearWait;
    const gap = this.last === null ? 0 : now - this.last;
    this.last = now;
    if (!visible) {
      this.asleep = true;
      this.offlineAt = null;
      return { ...clearWait, reconnecting: true };
    }
    if (this.asleep || wake || gap > GAP_MS || gap < 0 || (this.offlineAt !== null && healthy)) {
      this.graceUntil = now + WAKE_MS;
      this.offlineAt = null;
      this.asleep = false;
    }
    const waiting = state.done || state.taken;
    const progress = state.rival ? state.rival.drive + '/' + (state.rival.plays ?? 0) : '';
    if (!waiting) this.waitingAt = null;
    else if (this.waitingAt === null || this.progress !== progress) this.waitingAt = now;
    this.progress = progress;
    this.goneAt = state.gone ? this.goneAt ?? now : null;

    // If this phone lost its relays, no amount of silence authorizes an AI result.
    if (!healthy) {
      this.offlineAt ??= now;
      const canLeave = this.waitingAt !== null && now - Math.max(this.offlineAt, this.waitingAt) >= 2 * STALL_MS;
      return { ...clearWait, reconnecting: true, canLeave };
    }
    if (now < this.graceUntil) return { ...clearWait, reconnecting: true };
    const gone = this.goneAt === null ? Infinity : this.goneAt + GONE_MS;
    const stall = this.waitingAt === null ? Infinity : this.waitingAt + (state.rival ? STALL_MS : 2 * STALL_MS);
    const deadline = Math.min(gone, stall);
    // Never answer a takeover with another one. Keep listening for their final.
    if (state.taken) return { ...clearWait, canLeave: now >= deadline };
    return { ...clearWait, deadline: Number.isFinite(deadline) ? deadline : null, takeOver: now >= deadline };
  }
}

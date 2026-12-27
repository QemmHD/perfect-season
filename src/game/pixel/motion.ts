// Codex (OpenAI) · Presentation only, downstream of each sport's animation selector.
// Game time and clip events stay authoritative. No state is written to a body or selector memo.
import { type Look, shapeFor } from './body';
import { clipMeta, type Frame, frameAt, getClip, type Ground, retarget, sample } from './mocap';
import { bounceHeight } from './poses';
import type { Joints } from './rig';
import type { Anim as Dribble } from './select-nba';
import type { Anim as Carry } from './select-nfl';

type Choice = { clip?: string; ct?: number; ground?: Ground };

// Slow carriers use a grounded, breathing base and the existing ball arm. The
// renderer supplies possession and phase eligibility. Only replace the specific
// low-speed fallbacks, leaving bumps, set formations and missing bundles alone.
export function carryStance(an: Carry, t: number, id: number, eligible: boolean): Carry {
  if (!eligible || an.clip || !an.key.startsWith('ca') || !getClip('ready')) return an;
  return { ...an, clip: 'ready', ct: t + id * 0.37, step: 3, ground: 'clip', ball: 'tuck' };
}

export function dribbleStance(an: Dribble, t: number, id: number, beat: number, eligible: boolean): Dribble {
  if (!eligible || an.clip || !an.key.startsWith('dr') || !getClip('ready')) return an;
  return { ...an, clip: 'ready', ct: t + id * 0.37, step: 3, ground: 'clip', dribble: Math.round(bounceHeight(beat) * 4) / 4 };
}

// The existing jog/run loops contain one stride each. Sprint contains two. At equal
// fractions of these recordings a switch can put the *other* foot in front. Offsets
// in strides align ankle travel over a cycle, using jog as the common phase.
const strides = (name: string) => name === 'sprint' ? 2 : name === 'jog' || name === 'run' ? 1 : 0;
const lead = (name: string) => name === 'run' ? 0.18 : name === 'sprint' ? 0.10 : 0;
const moving = (name: string) => strides(name) > 0 || name === 'shuffle' || name === 'shuffle_l' || name === 'backpedal' || name === 'ready';

// Only touch the newly sampled directions. Retarget once, after blending, so limbs
// keep their lengths and the lowest shoe clears the floor for any build.
function easeFrom(prev: Frame, next: Frame, weight: number): void {
  next.lift += (prev.lift - next.lift) * weight;
  for (let i = 0; i < next.dirs.length; i++) {
    const a = prev.dirs[i], b = next.dirs[i];
    const x = b.x + (a.x - b.x) * weight;
    const y = b.y + (a.y - b.y) * weight;
    const z = b.z + (a.z - b.z) * weight;
    const r = x * x + y * y + z * z;
    if (r < 1e-8) continue;
    const k = 1 / Math.sqrt(r);
    b.x = x * k;
    b.y = y * k;
    b.z = z * k;
  }
}

class Motion {
  private name = '';
  private time = -Infinity;
  private ground: Ground = 'clip';
  private ct = 0;
  private raw = 0;
  private offset = 0;
  private last?: Frame;
  private from?: Frame;
  private cut = 0;
  private duration = 0;

  select(t: number, { clip = '', ct = 0, ground = 'clip' }: Choice): this {
    const dt = t - this.time;
    if (dt === 0 && this.name === clip && this.raw === ct && this.ground === ground) return this;
    // Break continuity on seeks, long gaps, aerial and hand-keyed poses and
    // event-driven clips. A shot, kick, hit or catch always plays at its exact beat.
    const link = dt > 0 && dt < 0.12 && this.ground === 'clip' && ground === 'clip'
      && moving(this.name) && moving(clip);
    if (!link || this.name !== clip) {
      this.from = link ? this.last : undefined;
      this.cut = this.time;
      this.duration = strides(this.name) && strides(clip) ? 0.067 : 0.105;
    }
    this.last = undefined;
    if (!link) this.offset = 0;
    else if (this.name !== clip) {
      // The selectors carry the raw fraction across clips. Choose the time
      // offset at the *previous* pose so this frame still advances at its new
      // rate. Hold it constant for the whole run, including both sprint strides.
      const n = strides(clip), old = strides(this.name);
      this.offset = 0;
      if (n && old) {
        const prev = clipMeta(this.name).duration;
        const phase = this.ct / prev * old - lead(this.name);
        const delta = (phase + lead(clip)) / n - this.raw / prev;
        this.offset = (delta - Math.floor(delta)) * clipMeta(clip).duration;
      }
    }
    this.ct = this.offset ? (ct + this.offset) % clipMeta(clip).duration : ct;
    this.raw = ct;
    this.ground = ground;
    this.name = clip;
    this.time = t;
    return this;
  }

  /** Classic sprites still cache a finite set of integer frames. Keep a carrier's
   * fast feet at native cadence. Space distant poses uniformly even when the
   * selected step doesn't divide the loop (frame 21 of 20 used to wrap to 1 then 0). */
  frame(step: number, carrier: boolean): number {
    if (!this.name) return 0;
    if (carrier && strides(this.name)) step = 1;
    const { frames, fps, loop } = clipMeta(this.name);
    if (loop && step > 1 && frames % step && moving(this.name)) {
      const slots = Math.max(1, Math.round(frames / step));
      const k = Math.round(this.ct * fps * slots / frames);
      return Math.round(((k % slots + slots) % slots) * frames / slots);
    }
    return frameAt(this.name, this.ct, step);
  }

  /** 3D gets continuous poses. Fade only on a change of gait or stance. */
  joints(look: Look): Joints {
    const f = sample(this.name, this.ct);
    if (this.from) {
      const u = (this.time - this.cut) / this.duration;
      if (u < 1) easeFrom(this.from, f, (1 - u) ** 2);
      else this.from = undefined;
    }
    if (moving(this.name)) this.last = f;
    return retarget(f, shapeFor(look), { ground: this.ground });
  }
}

// One small cursor per renderer-owned player memo. It expires with the memo.
// Consume immediately inside sprite(), before the next call for this player.
const cursors = new WeakMap<object, Motion>();
export function motionFor(owner: object, t: number, choice: Choice): Motion {
  let m = cursors.get(owner);
  if (!m) {
    m = new Motion();
    cursors.set(owner, m);
  }
  return m.select(t, choice);
}

/**
 * In classic mode a pan can invalidate every sprite. With a fixed traversal,
 * only the first few players would ever advance. Hold slots for last frame's
 * oldest misses, leaving one flexible for an immediate request. No draw order
 * changes. New arrivals and priority carriers retain their existing exemption.
 */
export class SpriteBudget {
  private tick = 0;
  private remaining = 0;
  private priority?: string;
  private lastPriority?: string;
  private waiting = new Map<string, number>();
  private reserved = new Set<string>();

  begin(limit: number): void {
    this.remaining = limit;
    // A carrier drawn late still needs a slot. On a hit cached() returns it.
    this.reserved.clear();
    this.lastPriority = this.priority;
    if (this.lastPriority !== undefined) this.reserved.add(this.lastPriority);
    this.priority = undefined;
    for (const [who, seen] of this.waiting) {
      if (seen !== this.tick) this.waiting.delete(who);
      else if (this.reserved.size < limit) this.reserved.add(who);
    }
    this.tick++;
  }

  private served(who: string): void {
    this.reserved.delete(who);
    this.waiting.delete(who);
  }

  cached(who: string): void {
    if (who === this.lastPriority && this.priority === undefined) this.priority = who;
    this.served(who);
  }

  take(who: string, immediate: boolean, prefer = false): boolean {
    if (immediate || prefer) this.priority = who;
    // The soccer dribbler gets priority within the budget. The NBA and NFL
    // carriers have always been able to exceed it, as can a first drawing.
    const available = this.reserved.has(who) ? this.remaining : this.remaining - this.reserved.size;
    if (!immediate && available <= 0) {
      this.waiting.set(who, this.tick);
      return false;
    }
    this.served(who);
    this.remaining--;
    return true;
  }
}

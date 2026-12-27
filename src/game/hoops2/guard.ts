// Codex (OpenAI). Local, fixed-step defense for the other half of a played fixture.
// This controller never runs in autoplay, replays or online offense.
import type { StopInput, StopView } from '../stops/types';
import { ballPos, dist, reboundJump, RIM } from './engine';
import type { BallFlight, Body, Possession, Pt } from './types';

const limit = (x: number) => Math.max(0, Math.min(1, x));
const scale = (rating: number) => limit((rating - 38) / 62);
const size = (x: number, z: number) => Math.sqrt(x * x + z * z);
const DT = 1 / 60;
const COOL = 1.85;
// Some low bounces last just seven ticks. Cover touch delivery and one or
// two slow frames, while still requiring the same defender in reach.
const TOUCH_GRACE = 11 * DT;
const PICK_SEC = 0.21;

function assignment(p: Possession): number {
  return p.handler ?? (p.ball?.kind === 'pass' || p.ball?.kind === 'lob' ? p.ball.who : -1);
}

function bestGuard(p: Possession, exclude = -1): number {
  const mark = assignment(p);
  const goal = mark >= 0 ? p.bodies[mark] : p.ball?.kind === 'loose' ? p.ball.to : RIM;
  let best = 5, score = Infinity;
  for (let i = 5; i < 10; i++) {
    if (i === exclude) continue;
    const d = p.bodies[i];
    const v = dist(d, goal) + (p.t < d.stunUntil ? 8 : 0) - (d.mark === mark ? 2.2 : 0)
      - (mark < 0 ? 1.4 * scale(d.p.reb) : 0);
    if (v < score) {
      best = i;
      score = v;
    }
  }
  return best;
}

function action(p: Possession) {
  if (p.ball?.kind === 'shot') return 'BOX OUT';
  if (p.ball?.kind === 'loose') return 'BOARD';
  if (p.meter || p.finish) return 'BLOCK';
  return p.ball ? 'PICK' : 'STEAL';
}

/** Watch the bounce and reach when the ball is low. Crosses expose it briefly. */
function exposed(p: Possession, h: Body) {
  if (h.act === 'cross') return p.t - h.actAt > 0.08 && p.t - h.actAt < 0.23;
  return h.act === 'dribble' && Math.abs((h.bounce ?? 0) - 0.45) < 0.18;
}

function canReach(b: Body, h: Body) {
  const dx = b.cx - h.cx, dz = b.cz - h.cz;
  const front = dx * (RIM.cx - h.cx) + dz * (RIM.cz - h.cz);
  return front > -0.6 * dist(h, RIM) && size(dx, dz) < 2.55 + 0.52 * scale(b.p.stl);
}

/** Read a point along the live pass near the defender's current stride.
 * Only lead as far as this reach can last. A lob can still sail over him. */
function lanePoint(ball: BallFlight, d: Body, now: number, until: number) {
  const span = Math.max(DT, ball.t1 - ball.t0);
  const dx = ball.to.cx - ball.from.cx, dz = ball.to.cz - ball.from.cz;
  const ahead = Math.min(0.12, Math.max(0, until - now));
  const x = d.cx - ball.from.cx + ahead * d.vx;
  const z = d.cz - ball.from.cz + ahead * d.vz;
  const closest = (x * dx + z * dz) / Math.max(0.01, dx * dx + dz * dz);
  const k = limit(Math.max(0.15, (now - ball.t0) / span, Math.min(closest, (until - ball.t0) / span)));
  return {
    cx: ball.from.cx + dx * k, cz: ball.from.cz + dz * k,
    h: ball.from.h + (ball.to.h - ball.from.h) * k + 4 * ball.arc * k * (1 - k),
    seconds: Math.max(0, ball.t0 + span * k - now),
  };
}

function canSwat(p: Possession, d: Body) {
  return !!(p.meter || p.finish) && d.act === 'contest' && d.h > 0 && d.vh > -2 &&
    (d.challengeAt === undefined || d.challengeAt < d.actAt);
}

function launch(p: Possession, d: Body, shooter: Body): void {
  // On a driving layup meet the release, not the spot the ball left.
  const meet = p.finish ? 0.62 * Math.min(1, 6.3 / Math.max(1, dist(shooter, RIM))) : 0;
  const dx = shooter.cx + (RIM.cx - shooter.cx) * meet - d.cx;
  const dz = shooter.cz + (RIM.cz - shooter.cz) * meet - d.cz;
  const r = size(dx, dz);
  const push = Math.min(meet ? 8.4 : 4.3, Math.max(0, (r - (meet ? 0.35 : 1.7)) * 2.85)) / Math.max(0.5, r);
  d.vx = d.vx * 0.36 + dx * push;
  d.vz = d.vz * 0.36 + dz * push;
  d.h = 0.01;
  d.vh = (10 + 4.2 * scale(d.p.vrt)) * (0.88 + 0.12 * d.energy);
  d.challengeAt = p.t;
  d.act = 'contest';
  d.actAt = p.t;
}

/** Take a line between the marked player and the glass. The collision
 * system resolves contact. A box-out cannot decide or predict the carom. */
function boxOut(p: Possession, d: Body) {
  const man = p.bodies[d.mark];
  const range = Math.max(0.1, dist(man, RIM));
  const toward = Math.min(Math.max(1.5, range - 1.8), 4.7) / range;
  return { idx: d.idx, pace: 1, target: { cx: RIM.cx + (man.cx - RIM.cx) * toward, cz: man.cz * toward } };
}

// Press closes on the ball. A short stick bias shades a shoulder. Moving
// without press controls the full velocity vector with normal acceleration.
function direct(p: Possession, d: Body, stick: Pt, mag: number, press: boolean) {
  const fatigue = d.winded ? 0.73 : 1;
  if (!press) {
    if (!mag) return { idx: d.idx, pace: 1 };
    return { idx: d.idx, target: { cx: d.cx + 8 * stick.cx, cz: d.cz + 8 * stick.cz }, pace: mag * fatigue };
  }
  const ball = p.ball;
  const pace = (1.02 + 0.09 * scale(d.p.prd)) * fatigue;
  if (ball?.kind === 'loose' || ball?.kind === 'shot') {
    const goal = ball.kind === 'loose' ? ball.to : { cx: RIM.cx - 3, cz: d.cz * 0.32 };
    return { idx: d.idx, pace, target: { cx: goal.cx + 3 * stick.cx, cz: goal.cz + 3 * stick.cz } };
  }
  const h = p.bodies[assignment(p)];
  if (!h) return { idx: d.idx, pace };
  const aim = ball?.to ?? h;
  const range = Math.max(0.1, dist(aim, RIM));
  const lift = !!p.meter || !!p.finish;
  const anticipation = ball || lift ? 0 : 0.055 + 0.055 * scale(d.p.prd);
  const gap = p.finish ? Math.min(3.8, range) : lift ? 1.3 : 2.04 + 0.47 * (1 - scale(d.p.prd)) + (d.winded ? 1.2 : 0);
  const cx = aim.cx + (RIM.cx - aim.cx) * gap / range + h.vx * anticipation + stick.cx * 3.3;
  const cz = aim.cz + (RIM.cz - aim.cz) * gap / range + h.vz * anticipation + stick.cz * 3.3;
  return { idx: d.idx, pace, target: { cx, cz } };
}

export class Guard {
  selected = 5;
  pressing = false;
  // Fixed-step action times are for the renderer. Reading them cannot
  // consume a random draw or change the possession.
  secured = -1;
  gesture?: { idx: number; at: number; kind: 'swipe' | 'pick' | 'seal' | 'swat'; side: number };
  private mark = 0;
  private looseAt = -1;
  private shotAt = -1;
  private boxing?: { ball: Possession['ball']; idx: number };
  private manualUntil = 0;
  private activeUntil = 0;
  private readyAt = 0;
  private nextSteal = 0;
  private lowAt = -1;
  private lowDef = -1;
  private lowMan = -1;
  private cooldown = 0.5;
  private note = '';
  private until = 0;
  private pick?: { ball: Possession['ball']; idx: number; until: number };
  private recover(p: Possession, seconds: number) {
    this.cooldown = seconds;
    this.readyAt = p.t + seconds;
  }
  private flash(p: Possession, text: string, duration = 0.45) {
    this.note = text;
    this.until = p.t + duration;
  }

  /** Update once after each fixed step so the ring, stick and buttons always
   * refer to the same athlete. Explicit switches take priority over assistance. */
  follow(p: Possession) {
    const mark = assignment(p);
    const shot = p.ball?.kind === 'shot' && p.ball.t0 !== this.shotAt;
    if (shot) this.shotAt = p.ball!.t0;
    const loose = p.ball?.kind === 'loose' && p.ball.t0 !== this.looseAt;
    if (loose) this.looseAt = p.ball!.t0;
    if (p.t >= this.manualUntil && ((mark >= 0 && mark !== this.mark) || loose || shot)) this.selected = bestGuard(p);
    this.mark = mark;
    if (this.stealWindow(p)) {
      this.lowAt = p.t;
      this.lowDef = this.selected;
      this.lowMan = mark;
    } else if (this.lowMan !== mark || this.lowDef !== this.selected || p.ball || p.finish || p.meter) this.lowAt = -1;
    if (p.events.some((event) => event.startsWith('blocked:'))) this.flash(p, 'Block! Get the board', 0.58);
    else if (p.events.includes('body-up') && p.bodies[this.selected].contactAt === p.t) this.flash(p, 'Drive stopped');
    if (p.end) {
      const won = p.events.find(e => e.startsWith('drb:') || e.startsWith('stl:') || e.startsWith('int:'));
      if (won) this.selected = this.secured = Number(won.slice(4));
    }
  }

  select(p: Possession, input: StopInput, tap: number | null) {
    if (tap !== null && p.bodies[tap]?.side === 'D') this.selected = tap;
    else if (input.pressC) this.selected = bestGuard(p, this.selected);
    else return;
    if (this.lowDef !== this.selected) this.lowAt = -1;
    this.manualUntil = p.t + 0.85;
  }

  control(p: Possession, input: StopInput, stick: Pt) {
    const d = p.bodies[this.selected];
    const mag = limit(size(stick.cx, stick.cz));
    this.pressing = input.b || input.pressB;
    const move = mag > 0.1;
    if (move || this.pressing || input.pressA) this.activeUntil = p.t + 0.22;
    if (move && !this.pressing) this.manualUntil = p.t + 0.28;
    if (this.activeUntil > p.t) {
      p.guard = direct(p, d, move ? stick : { cx: 0, cz: 0 }, move ? mag : 0, this.pressing);
    } else if (p.guard) delete p.guard;
    for (let i = 5; i < 10; i++) {
      const body = p.bodies[i];
      const drain = d === body && this.pressing ? -(0.24 - 0.1 * scale(d.p.sta)) : 0.42;
      body.burst = limit(body.burst + DT * drain);
      if (body.burst <= 0.04) body.winded = true;
      else if (body.winded && body.burst >= 0.28) body.winded = false;
    }
    if (p.ball?.kind === 'shot' && input.pressA && d.h === 0 && p.t >= d.stunUntil && !this.boxing) {
      this.boxing = { ball: p.ball, idx: d.idx };
      this.gesture = { idx: d.idx, at: p.t, kind: 'seal', side: 0 };
    }
    if (this.boxing) {
      if (this.boxing.ball !== p.ball || this.boxing.idx !== this.selected || move) {
        this.boxing = undefined;
        this.gesture = undefined;
      } else p.guard = boxOut(p, d);
    }
    if (this.pick) this.tryPick(p, move);
    if (!input.pressA || this.pick || p.end || p.t < this.readyAt || (d.h > 0 && !canSwat(p, d)) || p.t < d.stunUntil) return;
    const kind = action(p);
    if (kind === 'BOX OUT') return;
    if (kind === 'BOARD') {
      this.recover(p, 0.68);
      const at = ballPos(p);
      const dx = at.cx - d.cx, dz = at.cz - d.cz;
      const jump = Math.min(4, size(dx, dz) * 1.5) / Math.max(0.01, size(dx, dz));
      d.vx = d.vx * 0.45 + dx * jump;
      d.vz = d.vz * 0.45 + dz * jump;
      reboundJump(p, d);
      this.flash(p, 'Go for the board');
      return;
    }
    if (kind === 'BLOCK' && p.handler !== null) {
      this.recover(p, 0.72);
      this.gesture = { idx: d.idx, at: p.t, kind: 'swat', side: 0 };
      if (d.h > 0) d.challengeAt = p.t; // swat during an assisted jump, no second launch
      else launch(p, d, p.bodies[p.handler]);
      this.flash(p, 'Hands up');
      return;
    }
    if (kind === 'PICK' && p.ball) {
      // The engine and the user's reach share one chance on this pass.
      // Reserve it even if the ball ultimately sails over the defender.
      const tried = p.ball.tried ??= [];
      if (tried.includes(d.idx)) return;
      tried.push(d.idx);
      this.recover(p, 0.64);
      this.gesture = { idx: d.idx, at: p.t, kind: 'pick', side: p.ball.to.cz > d.cz ? -1 : 1 };
      this.pick = { ball: p.ball, idx: d.idx, until: p.t + PICK_SEC };
      this.tryPick(p, move);
      return;
    }
    if (p.handler === null || p.t < this.nextSteal || p.t < (p.checkInUntil ?? 0)) return;
    // Give the offense a window after a reach. A later jumper can still
    // be challenged once the defender has recovered his balance.
    this.recover(p, 0.56);
    this.nextSteal = p.t + COOL;
    const h = p.bodies[p.handler];
    this.gesture = { idx: d.idx, at: p.t, kind: 'swipe', side: h.cz > d.cz ? -1 : 1 };
    const same = this.lowDef === d.idx && this.lowMan === h.idx && (h.act === 'dribble' || h.act === 'cross');
    const timing = exposed(p, h) || (same && p.t - this.lowAt <= TOUCH_GRACE + 1e-9);
    this.lowAt = -1;
    const close = timing && canReach(d, h);
    if (close) {
      const chance = Math.max(0.045, Math.min(0.42, 0.112 + (d.p.stl - h.p.hnd) * 0.003 + 0.04 * scale(d.p.prd)));
      if (p.rand() < chance) {
        this.win(p, d, 'steal', h.idx);
        return;
      }
    }
    this.miss(p, d, close ? 'Ball protected' : 'Reach missed', close);
  }

  private tryPick(p: Possession, move: boolean) {
    const play = this.pick!;
    const d = p.bodies[play.idx];
    const ball = p.ball;
    if (!ball || play.ball !== ball || p.t > play.until) {
      this.pick = undefined;
      this.miss(p, d, 'Missed the lane');
      return;
    }
    if (!move && this.selected === d.idx) {
      const lane = lanePoint(ball, d, p.t, play.until);
      p.guard = { idx: d.idx, pace: d.winded ? 0.8 : 1.1, target: lane };
    }
    const at = ballPos(p);
    if (p.t - ball.t0 < (ball.t1 - ball.t0) * 0.15 || at.h > d.p.ht / 12 + 1.6 || dist(d, at) > 1.9 + scale(d.p.stl)) return;
    this.pick = undefined;
    const pass = ball.passer === undefined ? 0.6 : scale(p.bodies[ball.passer].p.pas);
    const chance = 0.32 + 0.44 * scale(d.p.stl) + 0.2 * (0.6 - pass);
    if (p.t >= d.stunUntil && p.rand() < chance) this.win(p, d, 'int', ball.who);
    // Reaching the ball in time and losing to a good pass costs energy.
    // An empty lunge costs position too.
    else this.miss(p, d, 'Pass got through', true);
  }

  private win(p: Possession, d: Body, kind: 'steal' | 'int', who: number) {
    p.end = { kind, points: 0, text: d.p.tag, who };
    p.events.push((kind === 'int' ? 'int:' : 'stl:') + d.idx, 'end:' + kind);
  }

  private miss(p: Possession, d: Body, cue: string, close = false) {
    if (p.t >= d.stunUntil && d.h === 0) {
      if (!close) d.stunUntil = p.t + 0.41 + (1 - scale(d.p.prd)) * 0.12;
      else d.burst = limit(d.burst - 0.12);
      d.act = close ? 'defend' : 'stumble';
      d.actAt = p.t;
    }
    this.flash(p, cue);
  }

  // The arc is visible on the court while the dribble is actually exposed.
  // Keep the instruction stable while the ball bounces.
  stealWindow(p: Possession): boolean {
    if (p.handler === null || p.ball || p.finish || p.meter || p.t < this.readyAt || p.t < this.nextSteal || p.t < (p.checkInUntil ?? 0)) return false;
    const d = p.bodies[this.selected], h = p.bodies[p.handler];
    return d.h === 0 && p.t >= d.stunUntil && exposed(p, h) && canReach(d, h);
  }

  /** Same teal cue as a low dribble, shown before the ball reaches the lane. */
  pickWindow(p: Possession): boolean {
    const b = p.ball;
    if (!b || (b.kind !== 'pass' && b.kind !== 'lob') || this.pick || p.t < this.readyAt) return false;
    const d = p.bodies[this.selected];
    if (d.h > 0 || p.t < d.stunUntil || b.tried?.includes(d.idx)) return false;
    const at = lanePoint(b, d, p.t, p.t + 0.17 + PICK_SEC);
    const reach = 1.9 + scale(d.p.stl);
    return at.h <= d.p.ht / 12 + 1.6 && dist(d, at) < reach + (d.winded ? 4 : 7) * at.seconds;
  }

  view(p: Possession): StopView {
    const d = p.bodies[this.selected];
    const h = p.handler === null ? null : p.bodies[p.handler];
    const a = action(p);
    const recovering = limit(1 - (Math.max(this.readyAt, d.stunUntil) - p.t) / this.cooldown);
    const ready = a === 'STEAL' ? Math.min(recovering, limit(1 - (Math.max(this.nextSteal, p.checkInUntil ?? 0) - p.t) / COOL))
      : a === 'PICK' && p.ball?.tried?.includes(d.idx) ? 0 : recovering;
    let cue = 'Hold PRESS · shade with stick';
    if (a === 'BLOCK') cue = p.finish && p.t < p.finish.tUp - 0.06 ? 'Stay down · wait for lift' : 'Block on the rise';
    else if (a === 'PICK') cue = this.pickWindow(p) ? 'Cut into the lane · PICK' : 'Read the pass · stay close';
    else if (a === 'BOX OUT') cue = this.boxing ? 'Seal your man · watch the rim' : 'Box out for the rebound';
    else if (a === 'BOARD') cue = 'Chase the bounce · jump';
    else if (d.winded) cue = 'Release PRESS to recover';
    else if (h && ready >= 1 && canReach(d, h)) cue = 'Steal on the teal arc';
    else if (p.t > 1.75) cue = d.mark !== p.handler ? 'Protect your man · SWITCH' : 'Reach on the low bounce';
    if (this.until > p.t && (a === 'STEAL' || d.h > 0 || this.note.startsWith('Block!'))) cue = this.note;
    return {
      a, b: 'PRESS', c: 'SWITCH', clock: Math.max(0, p.clock).toFixed(1) + ' SEC', cue,
      ready: d.h > 0 && !canSwat(p, d) ? 0 : a === 'BOX OUT' && p.t >= d.stunUntil ? 1 : ready,
      readyB: d.burst,
    };
  }
}

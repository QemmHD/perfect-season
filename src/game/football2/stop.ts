// Codex (OpenAI) · Astra. One playable defensive series in solo football.
// The host owns the fixture, score, RAF, input surface and disposal. This
// session owns only the opponent’s current possession, at 60 fixed ticks/s.
import { sfx } from '../../lib/sound';
import { artScale } from '../pixel/art-scale';
import type { FieldTheme } from '../pixel/field';
import type { StopFrame, StopInput, StopResult, StopSession, StopView } from '../stops/types';
import { advancePilot, chooseCall, decide, fourthDown, pilot, pilotKick, type Pilot } from './autopilot';
import { runnerInput } from './controls';
import { afterPlay, clockText, downText, DRIVES, fgDistance, fgInRange, kick, kickWindow, newGame, punt, startPlay, type DriveEnd, type Game } from './drive';
import { dist, diveSpeed, engagedWith, pursuitTarget, rt, snap, speedOf, step, type DefenseInput } from './engine';
import { KICK_RESULT } from './pacing';
import { followThrough, kickPath, setForKick } from './placekick';
import { FootballRenderer, type FbKit } from './render';
import { haptic } from './shared-v2';
import type { Body, Defense, Offense, Play, Pt } from './types';

/** Local and ephemeral. The live game object, player bodies and closures are
 * never retained. Publish only once a drive has actually been completed. */
export interface FootballStopSeries {
  checkpoint?: { seed: string; skill: number; rolls: number; state: Omit<Game, 'off' | 'def'> };
}

export interface FootballStopInput {
  offense: Offense;
  defense: Defense;
  ourKit: FbKit;
  theirKit: FbKit;
  field: FieldTheme;
  seed: string;
  index: number;
  skill: number;
  defIQ: number;
  drives?: number;
  series?: FootballStopSeries;
  /** Practice only. A fresh third down ends at the line to gain. No fixture ledger. */
  practice?: { yards: number; guest?: string };
}

const DT = 1 / 60;
const ROLES = [['MLB', 'WLB', 'SLB'], ['LE', 'RE', 'LDT', 'RDT'], ['FS', 'SS'], ['CB1', 'CB2']];
const TITLES: Record<DriveEnd, string> = {
  TD: 'TOUCHDOWN ALLOWED', FG: 'HELD TO THREE', MISS: 'KICK MISSED', INT: 'INTERCEPTION',
  DOWNS: 'TURNOVER ON DOWNS', PUNT: 'FORCED A PUNT', FUM: 'FUMBLE RECOVERED', SAF: 'SAFETY', TIME: 'TIME EXPIRED',
};
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(x, hi));

function relative(b: Body, x: number, y: number): Pt {
  const d = Math.max(0.85, Math.hypot(x - b.x, y - b.y));
  return { x: (x - b.x) / d, y: (y - b.y) / d };
}

/** Hold outside leverage against a runner. Underneath defenders can close
 * downhill from the edge. Trailing defenders take a pursuit angle instead. */
export function containPoint(p: Play, b: Body): Pt | null {
  if (p.ball) return p.ball.away ? null : p.ball.to;
  const c = p.carrier;
  if (p.phase === 'run' && c) {
    const at = pursuitTarget(b, c, { x: c.vx, y: c.vy }, speedOf(b.p));
    const gap = dist(c, b);
    const shade = clamp((gap - 1.85) * 0.5, 0, 1);
    const edge = Math.sign(c.x - p.bx) || Math.sign(b.x - c.x);
    if (b.y > c.y && (b.x - c.x) * edge > 0) {
      at.x += edge * shade * 0.72;
      at.y += shade * 0.38;
    }
    return at;
  }
  if (b.job === 'rush') return p.qb;
  if (b.job === 'zone') return b.zone;
  const mark = b.mark === null ? undefined : p.bodies[b.mark];
  if (b.job === 'man' && mark) {
    return { x: mark.x + mark.vx * 0.14, y: mark.y + 1.4 + Math.max(0, mark.vy) * 0.2 };
  }
  return { x: p.qb.x, y: p.los + 3 };
}

/** Compare time to the catch or running lane, including missed tackles and
 * blockers. Never select an opponent, stunned player or committed diver. */
export function switchDefender(p: Play, current: Body): Body {
  let best = current;
  let cost = Infinity;
  for (const b of p.bodies) {
    if (b === current || b.side !== 'D' || b.dive || p.t < b.stunUntil) continue;
    const target = p.ball?.to ?? p.carrier ?? p.qb;
    const at = p.phase === 'run' ? containPoint(p, b) ?? target : target;
    const behind = p.phase === 'run' && b.y < target.y - 0.6;
    const rushing = b.job === 'rush' && p.phase === 'drop';
    const busy = engagedWith(p, b) ? Math.max(0, b.heldUntil - p.t) + 0.3 : 0;
    const delay = rushing ? Math.max(0, b.winAt - p.t) * 0.32 : 0;
    const score = dist(b, at) / speedOf(b.p) + busy + delay + (behind ? 0.42 : 0);
    if (score < cost) {
      cost = score;
      best = b;
    }
  }
  return best;
}

function roleOf(d: Body) {
  return Math.max(0, ROLES.findIndex(unit => unit.includes(d.slot)));
}

/** The player can commit to a downhill gap from coverage. The offense
 * still sees the vacated receiver. The stick can redirect or cancel it. */
function blitzPoint(p: Play, b: Body) {
  if (b.y < p.los - 2.5) return p.qb;
  const side = Math.sign(b.x - p.bx) || 1;
  return { x: p.bx + side * (Math.abs(b.x - p.bx) > 2.5 ? 4.15 : 0.8), y: p.los - 3.4 };
}

function blocked(p: Play, b: Body) {
  return !!engagedWith(p, b) || (p.call === 'pass' && b.job === 'rush' && p.phase === 'drop' && p.t < b.winAt);
}

/** The lane and catch resolve a single hand play per defender. */
function canSwat(p: Play, b: Body) {
  return !!p.ball && !p.ball.away && !p.ball.tried?.includes(b.id);
}

function actionOf(p: Play, b: Body) {
  if (p.phase === 'air') return 'SWAT';
  if (blocked(p, b)) return 'SHED';
  return p.phase === 'run' ? 'TACKLE' : 'BLITZ';
}

function lineCue(b: Body) {
  return b.job === 'man' ? 'Guard your man' : b.job === 'zone' ? 'Cover your zone'
    : b.job === 'rush' ? 'Beat the block' : 'Watch the QB';
}

function activeCue(p: Play, b: Body, action: string, hot: boolean) {
  if (p.t < b.stunUntil || b.dive) return 'Switch to a free defender';
  if (action === 'SWAT') {
    if (!canSwat(p, b)) return p.ball?.away ? 'Throwaway' : 'Switch or play the catch';
    if (hot) return 'Swat now or play the pick';
    if (p.ball && dist(b, p.ball.to) <= 3 + (p.ball.t1 - p.t) * speedOf(b.p)) return 'Cover the landing mark';
    return 'Switch to the catch point';
  }
  if (action === 'SHED') return hot ? 'Shed now to break free' : 'Wait for the block to set';
  if (action === 'BLITZ') return b.job === 'rush' ? 'Close on the QB' : 'Hold contain or blitz';
  return hot ? 'Tackle now · aim with stick' : 'Hold contain to close';
}

const COOLDOWN = 0.76;

/** Testable without a canvas. Only an actual draw enables audio and touch
 * feedback. Input, play calls and time never depend on a render timestamp. */
export class FootballStop implements StopSession {
  readonly game: Game;
  readonly ai: Pilot;
  play!: Play;
  selected!: Body;
  private renderer?: FootballRenderer;

  private rolls = 0;
  private picks = 0;
  private presnap = 'MLB';
  private countdown = 0;
  private pause = 0;
  private final: DriveEnd | null = null;
  private result: StopResult | null = null;
  private drillResult?: StopResult;
  private manual = false;
  get played() { return this.manual; }
  private kickError = 0;
  private swatId = -1;
  private swatUntil = -1;
  private nextAt = 0;
  private blitz = -1;
  private sheds = new Set<number>();
  private last = '';
  private notice = '';
  private noticeUntil = 0;
  private aim: Pt | null = null;
  private closed = false;

  constructor(private readonly config: FootballStopInput) {
    const { seed, index, offense, defense, defIQ, skill, drives = DRIVES, series } = config;
    const key = 'ai:' + seed;
    this.ai = pilot(skill, key);
    const cp = series?.checkpoint;
    const take = cp?.seed === key && cp.skill === skill && cp.state.drive === index &&
      cp.state.drives === drives && cp.state.defIQ === defIQ && !cp.state.over;
    const rand = this.ai.rand;
    this.ai.rand = () => { this.rolls++; return rand(); };
    if (config.practice) {
      const g = this.game = newGame(offense, defense, key, DRIVES, defIQ);
      g.ballOn = 63;
      g.down = 3;
      g.toGo = config.practice.yards;
      g.clock = null;
    } else if (cp && take) {
      this.game = { ...cp.state, off: offense, def: defense, ends: cp.state.ends.slice() };
      for (let i = 0; i < cp.rolls; i++) this.ai.rand();
    } else {
      this.game = newGame(offense, defense, key, drives, defIQ);
      if (index > 0) advancePilot(this.game, this.ai, index);
    }
    this.lineUp();
  }

  private lineUp() {
    const g = this.game;
    const fourth = g.down === 4 ? fourthDown(g) : 'go';
    const p = this.play = startPlay(g, fourth === 'go' ? chooseCall(g, this.ai) : 'run');
    const guest = this.config.practice?.guest;
    if (guest && this.picks === 0) {
      this.presnap = p.bodies.find(b => b.side === 'D' && b.p.id === guest)?.slot ?? this.presnap;
    }
    this.selected = p.bodies.find(b => b.slot === this.presnap)!;
    this.aim = null;
    this.sheds.clear();
    this.swatUntil = this.swatId = this.blitz = -1;
    this.nextAt = this.noticeUntil = 0;
    this.countdown = this.picks++ === 0 ? 156 : 96;
    if (fourth === 'kick') {
      p.rb.p = g.off.k;
      setForKick(p);
      this.countdown = 37;
    } else if (fourth === 'punt') {
      this.finish(punt(g).driveOver!);
    }
  }

  private finish(mark: DriveEnd) {
    this.final = mark;
    this.pause = 31;
  }

  private complete(): StopResult {
    const mark = this.final!;
    const { off, def, ...state } = this.game;
    if (this.config.series) {
      // Keep the previous, completed drive intact during a pause or retry.
      this.config.series.checkpoint = {
        seed: this.game.seed, skill: this.ai.skill, rolls: this.rolls, state: { ...state, ends: state.ends.slice() },
      };
    }
    const count = this.picks + (this.picks === 1 ? ' play' : ' plays');
    const detail = mark === 'FG' || mark === 'MISS' ? Math.round(117 - this.play.los) + ' yd kick · ' + count
      : mark === 'TIME' ? 'Clock expired · ' + count : count;
    return this.result = { mark: mark === 'TIME' ? 'DOWNS' : mark, title: TITLES[mark], detail };
  }

  private select(b: Body) {
    if (b === this.selected) return;
    this.selected = b;
    // Cycling defenders never postpones the snap.
    if (this.play.phase === 'pre') this.presnap = b.slot;
    this.blitz = -1;
    this.noticeUntil = 0;
    if (this.renderer) sfx.tick();
  }

  private choose(input: StopInput) {
    const p = this.play;
    const b = this.selected;
    const r = this.renderer;
    if (input.tap && r) {
      let best = b;
      let near = 28;
      for (const d of p.bodies) {
        if (d.side !== 'D' || d.dive || p.t < d.stunUntil) continue;
        const pos = r.screenOf(d.x, d.y);
        const head = r.heads[d.id];
        if (!pos || !head) continue;
        const gap = Math.hypot(input.tap.x - pos.x, input.tap.y - (head.y + pos.y) / 2);
        if (gap < near) { best = d; near = gap; }
      }
      this.select(best);
    } else if (p.phase === 'pre' && (input.pressB || input.pressC)) {
      const unit = ROLES[roleOf(b)];
      const slot = input.pressB ? ROLES[(roleOf(b) + 1) % ROLES.length][0]
        : unit[(unit.indexOf(b.slot) + 1) % unit.length];
      this.select(p.bodies.find(d => d.slot === slot)!);
    } else if (input.pressC) this.select(switchDefender(p, b));
  }

  private message(text: string, secs = 0.45) {
    this.notice = text;
    this.noticeUntil = this.play.t + secs;
  }

  /** Bright ring on the real action window. No future play call or
   * pre-snap route is exposed to the defense. */
  private hot(action: string) {
    const p = this.play, b = this.selected;
    if (p.t < this.nextAt || p.t < b.stunUntil || b.dive) return false;
    if (action === 'SWAT') {
      return !!p.ball && canSwat(p, b) && p.ball.t1 - p.t <= 0.32 &&
        dist(b, p.ball.to) <= 1.4 + Math.max(0, p.ball.t1 - p.t) * speedOf(b.p);
    }
    if (action === 'TACKLE' && p.carrier) {
      const c = p.carrier, reach = 0.35 * diveSpeed(b);
      const horizon = Math.min(0.35, dist(c, b) / Math.max(1, speedOf(b.p) + Math.hypot(c.vx, c.vy)));
      return dist(c, b) <= 4.15 && Math.hypot(c.x + c.vx * horizon - b.x, c.y + c.vy * horizon - b.y) <= reach + 1;
    }
    if (action === 'SHED') return p.t >= 0.27 && b.act === 'block' && !this.sheds.has(b.id);
    return true;
  }

  private input(i: StopInput): DefenseInput | undefined {
    const p = this.play, b = this.selected;
    const view = this.renderer?.mode ?? 'end';
    // StickPad already removed the dead zone. Filtering the normalized
    // vector again silently hands small coverage adjustments back to the AI.
    const strength = Math.hypot(i.x, i.y);
    let stick: Pt | null = null;
    if (strength > 0 && Number.isFinite(strength)) {
      const scale = Math.max(1, strength);
      const x = i.x / scale, y = i.y / scale;
      const field = view === 'side' ? { x: -y, y: x } : { x, y: -y };
      stick = this.renderer ? runnerInput(field, b, view, this.renderer) : field;
    }
    const contain = i.b || i.pressB;
    const action = actionOf(p, b);
    let tackle = false;
    if (action === 'SHED' && this.sheds.has(b.id)) return undefined;
    if (stick || i.pressB || p.phase !== 'drop') this.blitz = -1;
    if (i.pressA && p.t >= this.nextAt && !b.dive && p.t >= b.stunUntil && (action !== 'SWAT' || canSwat(p, b))) {
      if (action === 'SWAT') {
        this.swatId = b.id;
        this.swatUntil = p.t + 0.335;
        this.nextAt = p.t + COOLDOWN;
        if (this.renderer) sfx.whoosh();
      } else if (action === 'TACKLE') {
        tackle = !!p.carrier && dist(p.carrier, b) <= 5.2;
        this.nextAt = p.t + (tackle ? COOLDOWN : 0.32);
        if (!tackle) this.message('Closer · hold contain', 0.3);
      } else if (action === 'SHED') {
        this.nextAt = p.t + COOLDOWN;
        if (p.t >= 0.27 && b.act === 'block') {
          this.sheds.add(b.id);
          this.manual = true;
          // Work through the contact. A shed buys time, never a free hit.
          const blocker = engagedWith(p, b);
          const move = blocker ? b.p.a.BSH : Math.max(b.p.a.FMV ?? 0, b.p.a.PMV ?? 0);
          const edge = rt(move);
          if (blocker) b.heldUntil = Math.max(p.t + DT, b.heldUntil - 0.17 - 0.26 * edge);
          else b.winAt = Math.max(p.t + DT, b.winAt - 0.13 - 0.2 * edge);
          this.message('Rip through the gap');
          if (this.renderer) sfx.hit(0.4);
        } else this.message('Too early · set your feet');
      } else {
        this.blitz = b.id;
        this.nextAt = p.t + 0.36;
        this.message('Blitz · gap exposed');
      }
    }
    const swat = this.swatId === b.id && p.phase === 'air' && p.t < this.swatUntil;
    // Assistance respects this card's read of a pass. Anticipating the
    // throw with the stick can still put the defender in the lane sooner.
    const read = !p.ball || p.t >= b.breakAt;
    const point = this.blitz === b.id ? blitzPoint(p, b) : (contain || swat) && read ? containPoint(p, b) : null;
    this.aim = point;
    const steer = stick ?? (point ? relative(b, point.x, point.y) : null);
    if (!steer && !tackle && !swat) return undefined;
    return { id: b.id, steer, tackle, swat };
  }

  private effects() {
    const events = this.play.events;
    if (this.renderer) {
      if (events.includes('snap')) sfx.hit(0.17);
      if (events.includes('throw') || events.includes('throw-pressure')) sfx.whoosh();
      if (events.includes('handoff') || events.some(e => e.startsWith('catch'))) sfx.catch();
      if (events.includes('user-swat') || events.includes('pass-deflected')) { sfx.block(); haptic('tick'); }
      if (events.includes('tackle') || events.includes('sack') || events.includes('fumble')) {
        sfx.tackle(events.includes('bighit') ? 1 : 0.6);
        haptic('double');
      }
    }
    events.length = 0;
  }

  private settle() {
    const p = this.play;
    const end = p.end!;
    const result = afterPlay(this.game, end);
    this.last = result.flag ? 'Flag · ' + result.flag.kind : end.kind === 'sack' ? 'Sack · ' + end.gain + ' yd'
      : end.kind === 'incomplete' ? end.text : end.gain + ' yd' + (result.firstDown ? ' · First down' : '');
    if (this.config.practice) {
      // A replayed down isn't an attempt. Use the same foul enforcement as a match.
      if (result.flag && !result.firstDown) { this.pause = 44; return; }
      const mark = result.driveOver ?? (result.firstDown ? 'FIRST' : end.kind === 'sack' ? 'SACK' : 'HELD');
      const title = mark === 'HELD' ? 'FOURTH DOWN' : mark === 'FIRST' ? 'FIRST DOWN' :
        mark === 'SACK' ? 'SACK' : TITLES[mark];
      this.drillResult = { mark, title, detail: this.last };
      this.pause = 31;
      return;
    }
    if (result.driveOver) this.finish(result.driveOver);
    else this.pause = 44;
  }

  step(i: StopInput): StopResult | null {
    if (this.closed || this.result) return this.result;
    const p = this.play;

    if (this.pause) {
      // Let the pads settle without advancing decisions, RNG or game time.
      p.t += DT;
      for (const b of p.bodies) {
        b.x += b.vx * DT;
        b.y += b.vy * DT;
        b.vx *= 0.91;
        b.vy *= 0.91;
      }
      if (--this.pause > 0) return null;
      if (this.drillResult) return this.result = this.drillResult;
      if (this.final) return this.complete();
      this.lineUp();
      return null;
    }
    if (p.placeKick) {
      if (p.phase === 'pre') {
        if (--this.countdown > 0) return null;
        this.kickError = pilotKick(this.ai);
        p.rb.act = 'kick';
        p.rb.actAt = p.t;
        p.ball = kickPath(p, 0.5 + this.kickError * 0.5, kickWindow(this.game), fgInRange(this.game));
        p.phase = 'air';
        if (this.renderer) sfx.kick(0.22);
      }
      p.t += DT;
      followThrough(p);
      if (p.t >= KICK_RESULT) {
        p.phase = 'dead';
        this.finish(kick(this.game, Math.abs(this.kickError)).driveOver!);
      }
      return null;
    }
    this.choose(i);
    if (p.phase === 'pre') {
      if (--this.countdown <= 0 || i.pressA) {
        snap(p);
        this.ai.readAt = 0;
        this.effects();
      }
      return null;
    }
    // Both decisions see the same frame. No action can anticipate a throw
    // just because the AI happened to run first on the main thread.
    const input = this.input(i);
    if (input) this.manual = true;
    const lane = decide(p, this.game, this.ai);
    step(p, DT, lane, input);
    this.effects();
    if (p.end) this.settle();
    return null;
  }

  view(): StopView {
    const p = this.play, b = this.selected, g = this.game;
    const clock = downText(g).replace('INCHES', 'IN');
    if (this.pause || p.placeKick) {
      const cue = this.final ? TITLES[this.final] : p.placeKick ? fgDistance(g) + ' yd field goal' : this.last;
      return { clock: this.final ? 'FINAL' : clock, a: '—', b: '—', c: '—', ready: 0, readyB: 0, cue: cue.slice(0, 30) };
    }
    if (p.phase === 'pre') {
      const hint = g.clock === null && this.picks === 1 && this.countdown > 85 && b.slot === 'MLB'
        ? 'Tap a defender or pick a role' : b.slot + ' · ' + lineCue(b);
      const time = g.clock === null ? '' : clockText(g.clock) + ' · ';
      return { clock, a: 'READY', b: 'ROLE', c: 'SWITCH', cue: time + hint };
    }
    const a = actionOf(p, b);
    const locked = (a === 'SHED' && this.sheds.has(b.id)) || (a === 'SWAT' && !canSwat(p, b));
    const ready = locked ? 0 : clamp(1 - (Math.max(this.nextAt, b.stunUntil, b.dive?.until ?? 0) - p.t) / COOLDOWN, 0, 1);
    const cue = p.t < this.noticeUntil ? this.notice : a === 'SHED' && this.sheds.has(b.id)
      ? 'Work the gap or switch' : activeCue(p, b, a, this.hot(a));
    return { clock, a, b: 'CONTAIN', c: 'SWITCH', ready, cue };
  }

  draw(canvas: HTMLCanvasElement, frame: StopFrame) {
    if (this.closed) return;
    const { w, h, safeTop, safeBottom, reduced } = frame;
    const { field, ourKit, theirKit } = this.config;
    const r = this.renderer ??= new FootballRenderer({
      homeC1: field.awayC1, homeC2: field.awayC2, homeName: field.awayName,
      awayC1: field.homeC1, awayC2: field.homeC2, awayName: field.homeName,
    }, [theirKit, ourKit], frame.surface);
    if (r.W !== Math.round(w) || r.H !== Math.round(h)) r.resize(w, h);
    r.art = r.surface.scale(artScale(canvas, r.W, r.H));
    const bw = Math.round(r.W * r.art.backing), bh = Math.round(r.H * r.art.backing);
    if (canvas.width !== bw) canvas.width = bw;
    if (canvas.height !== bh) canvas.height = bh;
    const c = canvas.getContext('2d');
    if (!c) return;
    const p = this.play, b = this.selected;
    const show = !this.pause && !p.placeKick;
    const guide = p.phase === 'pre' ? containPoint(p, b) : p.ball?.to ?? this.aim;
    const action = actionOf(p, b);
    r.draw(c, p, p.los, {
      aim: null, toGain: show ? p.los + this.game.toGo : null, routes: false, chips: true,
      open: false, shake: 0, flash: 0,
      defender: { b, show, guide, hot: show && (action === 'TACKLE' || action === 'SWAT') && this.hot(action) },
      frame: { safe: { top: Math.max(frame.hudBottom, safeTop), bottom: safeBottom }, reduced },
    });
    if (show) this.locate(c, frame, r);
  }

  /** A player left behind by a long throw stays locatable without pulling
   * the camera off the ball. Keep the arrow out of the main control bank. */
  private locate(c: CanvasRenderingContext2D, frame: StopFrame, r: FootballRenderer) {
    const d = this.selected;
    const spot = r.screenOf(d.x, d.y);
    if (!spot) return;
    const { w, h, land, safeTop, hudBottom, safeBottom } = frame;
    // Landscape hudBottom already includes the toast under the scoreboard.
    const top = Math.max(safeTop, hudBottom + 4);
    const bottom = safeBottom;
    if (spot.x >= 9 && spot.x <= w - 9 && spot.y > top + 8 && spot.y < bottom) return;
    const edge = land ? 55 : 15;
    const x = clamp(spot.x, edge, w - edge);
    const y = clamp(spot.y, top + 16, Math.min(bottom - 15, land ? h * 0.51 : bottom));
    c.save();
    c.translate(x, y);
    c.rotate(Math.atan2(spot.y - y, spot.x - x));
    c.fillStyle = '#f6b93b';
    c.strokeStyle = '#071426';
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(10, 0);
    c.lineTo(-8, 8);
    c.lineTo(-5, 0);
    c.lineTo(-8, -8);
    c.closePath();
    c.fill();
    c.stroke();
    c.restore();
  }

  dispose() {
    this.closed = true;
    this.renderer?.dispose();
    this.renderer = undefined;
  }
}

export function footballStop(config: FootballStopInput): StopSession {
  return new FootballStop(config);
}

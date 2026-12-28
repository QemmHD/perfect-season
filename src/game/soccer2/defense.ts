// Codex (OpenAI). A solo defensive turn, driven at the same 60 Hz as autoplay.
// No touch, timer or rendering state is serialized into the attacking game.
import type { StopInput, StopResult, StopView } from '../stops/types';
import { decide, pilot, rivalLevel } from './autopilot';
import { act, dist, GX, meetPoint, ownerOf, PL, step } from './engine';
import { attackFor, ATTACKS, minuteOf, newMatch } from './match';
import { topSpeed } from './ratings';
import type { Attack, AttackEnd, Body, Pt, Scenario, SoccerPlayer, Squad } from './types';
import { trialPitch } from '../../evolution/card-trial';

export interface DefenseDeal {
  us: Squad;
  them: Squad;
  seed: string;
  index: number;
  skill: number;
  defIQ: number;
  /** Only for Training Camp. Does not change the seeded deal of an actual match. */
  practice?: { scenario: Scenario; guest?: SoccerPlayer; depth?: number };
}

interface Lens {
  defensiveRun(a: Attack, id: number, stick: Pt): Pt;
  defenderAt(a: Attack, x: number, y: number): number | null;
  goalMouth(): { x: number; w: number } | null;
}

type Move = 'tackle' | 'block' | 'clear';
interface Attempt {
  by: number;
  kind: Move;
  until: number;
  dir: Pt;
}

const dt = 1 / 60;
const minGap = 0.13;
const cooldown = { tackle: 1.2, block: 1.05, clear: 0.9 };
const active = { tackle: 0.23, block: 0.58, clear: 0.38 };
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const toward = (p: Pt, q: Pt, slow = 1) => {
  const k = 1 / Math.max(slow, dist(p, q));
  return { x: (q.x - p.x) * k, y: (q.y - p.y) * k };
};
const keeper = (a: Attack) => a.bodies.find(b => b.role === 'gk')!;
const playable = (b: Body) => b.role === 'def' && b.act !== 'wall';
const pen = (a: Attack) => a.setPiece?.kind === 'penalty';
const wall = (a: Attack) => (a.setPiece?.kind === 'freekick' && dist(a.ball, { x: GX, y: PL }) < 31) ||
  (a.lastShot?.kind === 'fk' && a.ball.flight?.kind === 'shot' && a.t - a.ball.flight.at < 0.14);
const diving = (a: Attack) => a.lastShot?.kind === 'pen' && a.ball.flight?.kind === 'shot';

function moveFor(a: Attack): Move {
  if (a.strike || (a.meter && !a.meter.first) || a.ball.flight?.kind === 'shot') return 'block';
  return a.kick || a.setPiece || a.ball.owner === null ? 'clear' : 'tackle';
}

function threat(a: Attack): Pt {
  const f = a.ball.flight;
  if (f?.to != null && f.to !== f.from) return a.bodies[f.to];
  if (a.setPiece?.kind === 'corner') return { x: GX + Math.sign(a.ball.x - GX) * 3, y: PL - 8 };
  const owner = ownerOf(a);
  if (!owner) return a.ball;
  return { x: owner.x + 0.35 * owner.vx, y: owner.y + 0.35 * owner.vy };
}

/** Switch to a defender who can face the play. A second quick tap cycles
 * through the other options, instead of toggling the closest pair forever. */
function picks(a: Attack): Body[] {
  const target = threat(a);
  const score = (b: Body) => {
    const stalled = Math.max(0, b.stunUntil - a.t);
    const behind = Math.max(0, target.y - b.y);
    return dist(b, target) + behind * 0.8 + stalled * 18;
  };
  return a.bodies.filter(playable).sort((b, c) => score(b) - score(c));
}

/** B closes on the runner's goal side. While the ball is travelling, find
 * a reachable spot on its path. Stick bias lets the user shut one channel. */
function closeDown(a: Attack, b: Body, stick: Pt): Pt {
  const owner = ownerOf(a);
  let target: Pt;
  if (a.setPiece) target = b.home;
  else if (owner) {
    const goal = toward(owner, { x: GX, y: PL });
    const anticipation = clamp(dist(owner, b) / 28, 0.05, 0.33);
    target = {
      x: owner.x + owner.vx * anticipation + goal.x * 0.97,
      y: owner.y + owner.vy * anticipation + goal.y * 0.97
    };
  } else if (a.ball.flight?.kind === 'shot') {
    // Keep the line from the ball to goal, without knowing the AI aim.
    target = { x: a.ball.x + (GX - a.ball.x) * clamp((b.y - a.ball.y) / Math.max(0.5, PL - a.ball.y), 0, 1), y: b.y };
  } else target = meetPoint(a, b, 2.2) ?? a.ball;
  return toward(b, { x: target.x + stick.x * 3.4, y: target.y + stick.y * 3.4 }, 0.21 * topSpeed(b.p));
}

const titles: Record<AttackEnd, string> = {
  G: 'GOAL AGAINST', B: 'BLOCKED', S: 'SAVED', W: 'GOAL KICK', O: 'OFFSIDE', T: 'HELD ON', L: 'WON BACK'
};

function verdict(a: Attack): StopResult {
  const { kind, text } = a.end!;
  const touched = a.ball.last === null ? undefined : a.bodies[a.ball.last];
  const title = kind === 'L' && /HEAD|AIR/.test(text) ? 'HEADED CLEAR'
    : kind === 'L' && /TACKLED/.test(text) ? 'TACKLED'
    : kind === 'L' && /INTERCEPTED/.test(text) ? 'INTERCEPTED'
    : kind === 'S' && /CLAIMS|COLLECTS/.test(text) ? 'KEEPER CLAIM' : titles[kind];
  const detail = kind === 'G' ? (a.shotBy === null ? touched : a.bodies[a.shotBy])?.p.tag
    : kind === 'S' ? keeper(a).p.tag
    : touched?.side === 'D' ? touched.p.tag
    : kind === 'O' ? 'Caught beyond the line' : undefined;
  return { mark: kind, title, detail };
}

// A Training Camp restart just outside or inside the box. Use the ordinary
// athletes, offside line and match engine. The first two defenders cover the
// near channel and a cutback, the remaining players recover from behind.
// The roster, the decision stream and every non-practice deal stay untouched.
function lastLine(a: Attack, depth: number, guest?: SoccerPlayer) {
  const c = ownerOf(a);
  if (!c || a.setPiece) return;
  const side = c.x > GX ? 1 : -1;
  const lane = a.scenario === 'wide' ? 12 : a.scenario === 'build' ? 8 : 3;
  const defenders = a.bodies.filter(playable).sort((l, r) =>
    Number(r.p === guest) - Number(l.p === guest) || Math.abs(l.x - c.x) - Math.abs(r.x - c.x));
  const mates = a.bodies.filter(b => b.side === 'A' && b !== c).sort((l, r) => r.y - l.y);
  c.x = GX + side * lane;
  c.y = PL - depth;
  c.vy = 4.5;
  defenders.forEach((b, i) => {
    b.y = c.y + (i === 0 ? 4.1 : i === 1 ? 2.2 : -6 - (i - 2) * 2.5);
    b.x = GX + side * (i === 0 ? lane + 2.1 : i === 1 ? -10 : [9, -4, 15, -17, 0][(i - 2) % 5]);
  });
  mates.forEach((b, i) => {
    b.x = GX + side * (i === 0 ? -4 : i === 1 ? -17 : [4, -12, 19, -6][(i - 2) % 4]);
    b.y = c.y + (i === 0 ? 1 : i === 1 ? -4 : -10 - i * 1.8);
  });
  for (const b of a.bodies) b.home = { x: b.x, y: b.y };
  a.ball.x = c.x;
  a.ball.y = c.y + .5;
}

/** Run an ordinary seeded rival attack. Passing no controls is exactly
 * autoplay, including its deal, skill, tackle reads and goalkeeper rolls. */
export function defensiveTurn({ us, them, seed, index, skill, defIQ, practice }: DefenseDeal) {
  const level = rivalLevel(skill, defIQ);
  const m = newMatch(them, us, 'ai:' + seed, ATTACKS, level.defIQ);
  if (practice) {
    m.practice = true;
    m.deal[index] = practice.scenario;
  }
  const a = attackFor(m, index);
  if (practice?.guest) trialPitch(a, practice.guest);
  if (practice?.depth) lastLine(a, practice.depth, practice.guest);
  const ai = pilot(level.skill, m.seed + ':ai:' + index);
  ai.practiceSpot = practice?.scenario === 'penalty';
  const minute = practice ? '' : minuteOf(m, index);
  const guest = practice?.guest && a.bodies.find(b => b.p === practice.guest && playable(b));
  let selected = guest?.id ?? picks(a)[0]?.id ?? keeper(a).id;
  let restart = a.setPiece;
  let lockedUntil = guest ? 1.55 : 0;
  let nextPick = 0;
  let switchOrder: number[] = [];
  let switchUntil = 0;
  let attempt: Attempt | undefined;
  let jump = false;
  let readyAt = 0;
  let recover = 1;
  let hint = '';
  let hintUntil = 0;
  let pressing = false;
  let energy = 1;
  let result: StopResult | null = null;
  let lastTilt = 0;
  let played = false;

  const selectedId = () => pen(a) || diving(a) ? keeper(a).id : selected;
  function say(text: string, sec: number) {
    hint = text;
    hintUntil = a.t + sec;
  }

  function restartPlay() {
    restart = a.setPiece;
    if (!restart) return;
    selected = picks(a)[0]?.id ?? keeper(a).id;
    attempt = undefined;
    switchOrder = [];
    lockedUntil = readyAt = hintUntil = nextPick = 0;
    jump = pressing = false;
    energy = 1;
    if (pen(a)) a.guess = undefined;
  }

  function select(input: StopInput, lens?: Lens) {
    const tap = input.tap && lens?.defenderAt(a, input.tap.x, input.tap.y);
    if (tap != null && a.bodies[tap] && playable(a.bodies[tap])) {
      selected = tap;
      switchOrder = [];
      lockedUntil = a.t + 1.55;
    } else if (input.pressC) {
      if (!switchOrder.length || a.t > switchUntil) switchOrder = picks(a).filter(b => b.id !== selected).map(b => b.id);
      selected = switchOrder.shift() ?? selected;
      switchUntil = a.t + 0.65;
      lockedUntil = a.t + 1.35;
    } else if (a.t >= nextPick && a.t >= lockedUntil && !a.setPiece) {
      nextPick = a.t + 0.12;
      const best = picks(a)[0];
      const old = a.bodies[selected];
      const p = threat(a);
      if (best && (!playable(old) || old.stunUntil > a.t || dist(best, p) + 2.7 < dist(old, p))) selected = best.id;
    }
  }

  function coverGoal(input: StopInput, lens?: Lens) {
    const mouth = lens?.goalMouth();
    const tilt = Math.abs(input.x) > 0.45 ? Math.sign(input.x) : 0;
    let choice: number | undefined;
    if (input.pressB) choice = -1;
    else if (input.pressC) choice = 0;
    else if (input.pressA) choice = 1;
    else if (input.tap && mouth) {
      const d = input.tap.x - (mouth.x + mouth.w / 2);
      choice = Math.abs(d) <= mouth.w / 6 ? 0 : Math.sign(d);
    } else if (tilt && lastTilt !== tilt) choice = tilt;
    lastTilt = tilt;
    if (choice !== undefined) {
      a.guess = choice;
      played = true;
      say(choice === 0 ? 'Hold the centre' : choice < 0 ? 'Cover left' : 'Cover right', 3);
    }
  }

  function command(input: StopInput, lens?: Lens) {
    a.defense = undefined;
    if (pen(a)) {
      coverGoal(input, lens);
      return;
    }
    if (diving(a)) return;
    lastTilt = Math.abs(input.x) > 0.45 ? Math.sign(input.x) : 0;
    // A free kick earned on a break may put every available defender
    // in the wall. After the strike they can turn to win a rebound.
    const touch = input.pressA || input.pressB || input.b || input.pressC || input.tap || Math.hypot(input.x, input.y) > minGap;
    if (touch && !a.setPiece && a.lastShot?.kind === 'fk' && !wall(a)) {
      for (const q of a.bodies) {
        const passed = a.ball.flight?.kind !== 'shot' || a.ball.y > q.y;
        if (q.act === 'wall' && q.h <= 0 && q.vh <= 0 && passed) act(q, 'idle', a.t);
      }
      if (!playable(a.bodies[selected])) selected = picks(a)[0]?.id ?? selected;
    }
    if (attempt && (a.t >= attempt.until || a.bodies[attempt.by].stunUntil > a.t)) {
      const tackler = a.bodies[attempt.by];
      // A slide into empty grass leaves the player recovering for a beat.
      if (attempt.kind === 'tackle' && a.t >= attempt.until && a.t >= tackler.tackleReady) {
        tackler.stunUntil = a.t + 0.37;
        tackler.tackleReady = readyAt;
        lockedUntil = 0;
        say('Missed · switch cover', 0.48);
      }
      attempt = undefined;
    }
    // Let the thumb switch immediately, even while the previous defender
    // is committed. His recovery stays with him, and A still has to refill.
    if (!attempt || input.pressC || input.tap) select(input, lens);
    if (attempt && selected !== attempt.by) {
      if (attempt.kind === 'tackle') {
        const prev = a.bodies[attempt.by];
        prev.stunUntil = Math.max(prev.stunUntil, attempt.until + 0.37);
        prev.tackleReady = Math.max(prev.tackleReady, readyAt);
      }
      attempt = undefined;
    }
    const b = a.bodies[selected];
    pressing = input.b || input.pressB;
    energy = clamp(energy + (pressing && !a.setPiece ? -0.21 : 0.29) * dt, 0, 1);
    if ((!playable(b) && !wall(a)) || b.stunUntil > a.t) return;
    const tilt = Math.hypot(input.x, input.y) > minGap;
    const stick = tilt ? lens?.defensiveRun(a, b.id, input) ?? toward({ x: 0, y: 0 }, { x: input.x, y: -input.y }) : { x: 0, y: 0 };
    if (tilt) lockedUntil = Math.max(lockedUntil, a.t + 0.33);
    if (input.pressA && a.t >= readyAt) {
      if (wall(a) && !jump) {
        for (const q of a.bodies) if (q.act === 'wall') {
          q.h = Math.max(0.01, q.h);
          q.vh = Math.sqrt(Math.max(0, 3.65 ** 2 - 19.62 * q.h));
        }
        jump = true;
        say('Wall up', 0.55);
      } else if (!wall(a)) {
        const kind = moveFor(a);
        if (kind !== 'tackle' || b.tackleReady <= a.t) {
          recover = cooldown[kind];
          readyAt = a.t + recover;
          const dir = kind === 'tackle' ? toward(b, a.ball, 0.3) : stick;
          attempt = { by: b.id, kind, until: a.t + active[kind], dir };
          lockedUntil = Math.max(lockedUntil, attempt.until);
          say(kind === 'block' ? 'Holding the line' : kind === 'clear' ? 'Attack the ball'
            : dist(b, a.ball) > 3.7 ? 'Too far · close first' : 'Stepping in', active[kind] + 0.15);
        }
      }
    }
    let run = pressing ? closeDown(a, b, stick) : stick;
    if (pressing && energy < 0.4) {
      const pace = 0.63 + 0.37 * energy / 0.4;
      run = { x: run.x * pace, y: run.y * pace };
    }
    if (attempt?.kind === 'block') run = { x: 0, y: 0 };
    else if (attempt?.kind === 'tackle') run = attempt.dir;
    else if (attempt?.kind === 'clear' && !tilt) run = closeDown(a, b, stick);
    // Free kicks must leave 9.15 m to the ball. No walking into the
    // corner taker or moving a wall player before the restart.
    if (a.setPiece && dist(b, a.ball) < 10.5 && run.x * (a.ball.x - b.x) + run.y * (a.ball.y - b.y) > 0) run = { x: 0, y: 0 };
    // When the entire back line forms the wall, let the player adjust
    // keeper positioning instead of moving someone out of the wall.
    if (b.role === 'gk' && wall(a) && a.setPiece) {
      run = { x: input.pressB || input.b ? -1 : input.pressC || input.c ? 1 : stick.x, y: 0 };
      if (run.x) {
        a.defense = { id: b.id, run, wallJump: jump };
        return;
      }
    }
    if (tilt || pressing || attempt || jump) {
      a.defense = { id: b.id, run: playable(b) && (tilt || pressing || attempt) ? run : undefined, action: attempt?.kind, wallJump: jump };
    }
  }

  function advance(input: StopInput, lens?: Lens): StopResult | null {
    if (result) return result;
    if (restart !== a.setPiece) restartPlay();
    a.events.length = 0;
    command(input, lens);
    // The post-kick hold and dive have no accepted commands. This cannot
    // give a late tap credit for a save that the CPU already made.
    if (a.defense?.run || a.defense?.action || a.defense?.wallJump) played = true;
    step(a, dt, decide(a, ai));
    if (restart !== a.setPiece) restartPlay();
    if (jump && !wall(a)) jump = false;
    if (!a.setPiece && a.events.includes('beat')) say('Beaten · switch cover', 0.55);
    if (a.end) result = verdict(a);
    return result;
  }

  function view(): StopView {
    const clock = (minute ? minute + ' ' : '') + Math.ceil(Math.max(0, a.clock - a.used)) + 's';
    const note = a.t < hintUntil ? hint : '';
    if (pen(a) || diving(a)) return {
      a: 'RIGHT', b: 'LEFT', c: 'STAY', clock: minute ? minute + ' PEN' : 'PENALTY',
      cue: diving(a) ? 'Dive locked' : note || 'Read the run-up · tap a side'
    };
    const b = a.bodies[selected];
    const kind = moveFor(a);
    const standing = wall(a);
    if (!standing && b.role === 'gk') return {
      a: 'BLOCK', b: 'PRESS', c: 'SWITCH', clock, cue: 'Watch for the rebound', ready: 0
    };
    const cool = Math.max(readyAt, kind === 'tackle' ? b.tackleReady : 0, b.stunUntil);
    const ready = standing ? (jump ? 0 : 1) : clamp(1 - (cool - a.t) / recover, 0, 1);
    // Give the thumb a short lead. A fast cross can travel four metres in
    // the time between reading a cue and touching the control.
    const dx = a.ball.x - b.x;
    const dy = a.ball.y - b.y;
    const vx = a.ball.vx - b.vx;
    const vy = a.ball.vy - b.vy;
    const until = clamp(-(dx * vx + dy * vy) / Math.max(1, vx * vx + vy * vy), 0, 0.19);
    const gap = Math.hypot(dx + vx * until, dy + vy * until);
    const near = kind === 'clear' ? !a.kick && gap < 3.2 && a.ball.h + a.ball.vh * until < 3.3
      : gap < 2.32 && Math.hypot(dx, dy) < 4.25;
    const lift = !!a.strike || !a.setPiece || (!!a.meter && a.t - a.meter.t0 > a.meter.top - 0.04);
    const windUp = a.strike || a.ball.flight?.kind === 'shot' || (a.meter && a.t - a.meter.t0 > a.meter.top - 0.23);
    const cue = note || (standing ? jump ? 'Watch for a rebound' : lift ? 'Jump now' : 'Jump as they strike'
      : a.setPiece?.kind === 'corner' ? 'Mark a run · clear on contact'
      : kind === 'block' ? windUp && ready === 1 ? 'Block now' : 'Cover the shooting lane'
      : kind === 'clear' ? near && ready === 1 ? 'Clear now' : 'Press to cut the pass'
      : near && ready === 1 ? 'Tackle now' : energy < 0.25 && pressing ? 'Ease off · recover pace'
      : pressing ? 'Steer to close the lane' : 'Hold press · tap to switch');
    if (standing && b.role === 'gk') return { clock, a: 'JUMP', b: 'LEFT', c: 'RIGHT', cue, ready };
    return {
      clock, a: standing ? 'JUMP' : kind.toUpperCase(), b: a.setPiece ? 'MARK' : 'PRESS',
      c: 'SWITCH', cue, ready, readyB: energy
    };
  }
  return { attack: a, selectedId, advance, view, approach: () => ai.approach, get played() { return played; } };
}

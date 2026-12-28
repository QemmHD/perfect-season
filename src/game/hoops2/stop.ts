// Codex (OpenAI). One playable defensive possession of the offline fixture.
import { sfx } from '../../lib/sound';
import type { StopFrame, StopInput, StopResult, StopSession } from '../stops/types';
import { artScale } from '../pixel/art-scale';
import type { CourtTheme } from '../pixel/court';
import { decide, type Pilot, pilot } from './autopilot';
import { step } from './engine';
import { afterPossession, type HoopsGame, type Mark, newHoopsGame, POSSESSIONS, startPossession } from './game';
import { Guard } from './guard';
import { HoopsRenderer, type Kit } from './render';
import type { Hooper, Possession } from './types';

export interface HoopsStopInput {
  five: Hooper[];
  bench?: Hooper[];
  defense: Hooper[];
  ourKit: Kit;
  theirKit: Kit;
  court: CourtTheme;
  seed: string;
  index: number;
  skill: number;
  defIQ: number;
  series: object;
  /** Optional selected defender for a local card trial. */
  guest?: string;
  /** Give a human time to take a stance before an AI skill move can end a drill. */
  practice?: boolean;
}

const DT = 1 / 60;
const MAX_TICKS = 60 * 40;
interface Series { game: HoopsGame; ai: Pilot }
const series = new WeakMap<object, Series>();

// Keep the same AI stream, energy, substitutions, hot streaks and halftime
// recovery as autoplaySteps. An idle late join advances the original side.
function start({ game, ai }: Series): Possession {
  const p = startPossession(game);
  ai.letGo = null;
  ai.driving = false;
  ai.goal = null;
  ai.nextThink = 0;
  ai.crosses = 0;
  return p;
}

function finish(game: HoopsGame, p: Possession): Mark {
  p.end ??= { kind: 'clock', points: 0, text: 'SHOT CLOCK', who: -1 };
  return afterPossession(game, p);
}

function atIndex(o: HoopsStopInput): Series {
  const seed = 'ai:' + o.seed;
  const index = Math.max(0, Math.min(POSSESSIONS - 1, Math.floor(o.index)));
  let s = series.get(o.series);
  if (!s || s.game.seed !== seed || s.game.done > index) {
    s = { game: newHoopsGame(o.five, o.defense, seed, POSSESSIONS, o.bench, o.defIQ), ai: pilot(o.skill, seed) };
    series.set(o.series, s);
  }
  while (s.game.done < index) {
    const p = start(s);
    for (let i = 0; i < MAX_TICKS && !p.end; i++) {
      step(p, DT, decide(p, s.ai));
      p.events.length = 0;
    }
    finish(s.game, p);
  }
  return s;
}

function outcome(mark: Mark, p: Possession, blocked: boolean): StopResult {
  const e = p.end!;
  if (mark === 'TO') {
    const title = e.kind === 'int' ? 'PASS PICKED' : e.kind === 'steal' ? 'STEAL' : e.kind === 'clock' ? 'SHOT CLOCK' : 'TURNOVER';
    return { mark, title, detail: e.text };
  }
  if (mark === 'X') return { mark, title: blocked ? 'BLOCK & BOARD' : 'FORCED A MISS', detail: e.text };
  return { mark, title: mark === 'A' ? 'AND ONE' : mark === '3' ? 'THREE POINTS' : 'TWO POINTS', detail: p.bodies[e.who]?.p.tag };
}

export function hoopsStop(o: HoopsStopInput): StopSession {
  const s = atIndex(o);
  const p = start(s);
  const guard = new Guard();
  let played = false;
  if (o.practice) {
    // The first crossover can otherwise be stripped on the opening tick.
    // Bring the ball up to the arc before making a read. Input is live now.
    // Vary the entry across both slots and the top of the key. This is
    // a practice-only pilot. Matches retain their exact original draws.
    p.checkInUntil = .5;
    s.ai.nextThink = .54 + s.ai.rand() * .2;
    const lane = s.ai.rand() * 2 - 1;
    s.ai.goal = { cx: 17 + lane * lane, cz: p.bodies[0].cz + 5.8 * lane };
  }
  if (o.guest) {
    const guest = p.bodies.find(b => b.side === 'D' && b.p.id === o.guest);
    if (guest) guard.selected = guest.idx;
  }
  let renderer: HoopsRenderer | undefined;
  let ticks = 0, blocked = false, disposed = false;
  let result: StopResult | null = null;
  const fx = { swish: 0, shake: 0, crowd: 0, flash: 0 };

  // Only the live court emits effects. A headless simulation, late join or
  // repeated repaint stays silent. The host owns the result and crowd bed.
  let drawnAt = -1, lastShoe = -1, lastBeat = 0, owner: number | null = null;
  function sound() {
    if (p.t - drawnAt > 0.12 || p.end) return;
    const h = p.handler === null ? null : p.bodies[p.handler];
    const beat = h?.bounce ?? 0;
    if (h && h.act === 'dribble' && h.idx === owner && lastBeat < 0.45 && beat >= 0.45) sfx.dribble(h.vx * h.vx + h.vz * h.vz > 144);
    owner = p.handler;
    lastBeat = beat;
    for (const e of p.events) {
      if (e === 'rim') sfx.rim();
      else if (e.startsWith('blocked:')) sfx.block();
      else if (e === 'pass' || e === 'lob') sfx.whoosh();
      else if (e === 'catch' || e === 'oop-catch' || e.startsWith('orb:')) sfx.catch();
      else if (p.t - lastShoe > 0.32 && (e === 'cross-plant' || e === 'body-up' || e === 'board-jump' || e === 'rise')) {
        lastShoe = p.t;
        sfx.squeak();
      }
    }
  }

  function draw(canvas: HTMLCanvasElement, frame: StopFrame) {
    if (disposed || frame.w < 1 || frame.h < 1) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    if (!renderer) {
      // The rival is the attacking five (indices 0..4), we are the defenders.
      renderer = new HoopsRenderer(o.court, [o.theirKit, o.ourKit], frame.surface);
      renderer.showOdds = false;
      renderer.defense = guard;
      renderer.startFloor();
    }
    renderer.reduced = frame.reduced;
    renderer.resize(frame.w, frame.h, {
      safeTop: frame.safeTop, safeBottom: frame.safeBottom, hudBottom: frame.hudBottom, land: frame.land,
    });
    // Separate CSS geometry from the high-density model backing. A double
    // backing must never double the player's on-screen size or tap offset.
    if (canvas.style.width !== renderer.W + 'px') canvas.style.width = renderer.W + 'px';
    if (canvas.style.height !== renderer.H + 'px') canvas.style.height = renderer.H + 'px';
    renderer.art = renderer.surface.scale(artScale(canvas, renderer.W, renderer.H));
    const w = Math.round(renderer.W * renderer.art.backing), h = Math.round(renderer.H * renderer.art.backing);
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    renderer.draw(ctx, p, frame.now, fx);
    drawnAt = p.t;
  }

  return {
    get played() { return played; },
    step(input: StopInput) {
      if (disposed || result) return result;
      const tap = input.tap && renderer ? renderer.defenderAt(p, input.tap.x, input.tap.y) : null;
      guard.select(p, input, tap);
      const d = p.bodies[guard.selected];
      const stick = renderer?.stickToCourt(input.x, input.y, d) ?? { cx: -input.y, cz: input.x };
      guard.control(p, input, stick);
      if (p.guard) played = true;
      if (!p.end) step(p, DT, decide(p, s.ai));
      guard.follow(p);
      if (renderer) sound();
      for (const event of p.events) {
        if (event.startsWith('blocked:')) blocked = true;
        else if (event.startsWith('orb:')) blocked = false;
      }
      p.events.length = 0;
      if (++ticks >= MAX_TICKS || p.end) result = outcome(finish(s.game, p), p, blocked);
      return result;
    },
    view: () => guard.view(p),
    draw,
    dispose() {
      renderer?.dispose();
      renderer = undefined;
      disposed = true;
    },
  };
}

// Codex (OpenAI). Solo defense must agree with an untouched opponent sim.
// Synthetic players and ordinary deals exercise both manual and assisted play.
import { describe, expect, it } from 'vitest';
import { project } from '../pixel/persp';
import type { StopInput, StopResult } from '../stops/types';
import { aiProgressFor, soccerKits, soccerStop } from './arcade';
import { camStep, defensiveLens, heightK, newCamState, pitchDirection } from './camera';
import { defensiveTurn } from './defense';
import { dealOf } from './match';
import { squadFor } from './squads.test-util';

const idle: StopInput = { x: 0, y: 0, a: false, b: false, c: false, pressA: false, pressB: false, pressC: false };
const home = { c1: '#b82110', c2: '#ffffff' };
const away = { c1: '#2a3680', c2: '#ffffff' };
const kits = soccerKits(home, away);
const match = { us: squadFor('us', 80), them: squadFor('rval', 80), skill: 0.8, defIQ: 0.75, seed: 'solo', kits };
function play(index: number, seed = match.seed) {
  return defensiveTurn({ ...match, seed, index });
}

describe('Solo defense', () => {
  it('reproduces every unplayed slot, including stoppage time, and never mutates the XIs', () => {
    const snapshot = JSON.stringify(match);
    for (const [seed, skill, defIQ] of [['low', 0.41, -0.5], ['mid', 0.68, 0.4], ['high', 0.96, 1]] as const) {
      const sim = aiProgressFor(match.them, match.us, seed, skill, defIQ, { rival: true, online: false });
      const played = sim.ends.map((_, index) => {
        const game = soccerStop({ ...match, seed, skill, defIQ, index });
        const first = game.view();
        expect(game.view()).toEqual(first);
        expect(first.clock.length).toBeLessThanOrEqual(10);
        expect(first.clock).toContain(index === 6 ? "90+' 15s" : '30s');
        let verdict: StopResult | null = null;
        for (let n = 0; !verdict && n < 7300; n++) verdict = game.step(idle);
        expect(verdict).not.toBeNull();
        expect(game.step({ ...idle, pressA: true })).toBe(verdict);
        game.dispose();
        game.dispose();
        return verdict?.mark;
      });
      expect(played).toEqual(sim.ends);
    }
    expect(JSON.stringify(match)).toEqual(snapshot);
  });

  it('cycles through shirts, pins the tapped player while moving and refuses to steer the attacker', () => {
    const turn = play(2);
    const a = turn.attack;
    const first = turn.selectedId();
    turn.advance({ ...idle, pressC: true });
    const second = turn.selectedId();
    turn.advance({ ...idle, pressC: true });
    expect(new Set([first, second, turn.selectedId()]).size).toBe(3);
    const b = a.bodies[first];
    expect(b.role).toBe('def');
    const start = b.x;
    const lens = {
      defensiveRun: (_a: typeof a, id: number) => ({ x: id === first ? 1 : -1, y: 0 }),
      goalMouth: () => null,
      defenderAt: () => first
    };
    turn.advance({ ...idle, tap: { x: 31, y: 54 }, y: -1 }, lens);
    expect(turn.selectedId()).toBe(first);
    expect(a.defense?.run).toEqual({ x: 1, y: 0 });
    turn.advance({ ...idle, tap: { x: 83, y: 52 }, y: -1 }, { ...lens, defenderAt: () => a.ctrl });
    for (let n = 0; n < 28; n++) turn.advance({ ...idle, x: 1 });
    expect(turn.selectedId()).toBe(first);
    expect(b.x).toBeGreaterThan(start + 1);
    expect(a.bodies[a.ctrl].side).toBe('A');
  });

  it('makes a missed slide cost time, even when switching, and recharges pressure on release', () => {
    const turn = play(2);
    const a = turn.attack;
    const b = a.bodies[turn.selectedId()];
    turn.advance({ ...idle, pressA: true, pressB: true });
    expect(b.act).toBe('tackle');
    turn.advance({ ...idle, pressC: true, b: true });
    expect(turn.selectedId()).not.toBe(b.id);
    expect(b.stunUntil).toBeGreaterThan(a.t);
    for (let i = 0; i < 18; i++) turn.advance({ ...idle, b: true, pressA: true });
    const tired = turn.view();
    expect(tired.ready).toBeLessThan(0.4);
    expect(tired.readyB).toBeLessThan(1);
    expect(a.defense?.action).toBeUndefined();
    for (let i = 0; i < 10; i++) turn.advance(idle);
    expect(turn.view().readyB).toBeGreaterThan(tired.readyB!);
    expect(a.defense).toBeUndefined();
  });

  it('turns a timed intervention into actual contact on a run, a pass, a corner and a shot', () => {
    for (const [seed, index, expected] of [
      ['stats0', 0, 'TACKLED'], ['stats0', 1, 'INTERCEPTED'],
      ['stats0', 2, 'HEADED CLEAR'], ['stats1', 6, 'BLOCKED'], ['stats4', 0, 'TACKLED'], ['stats6', 5, 'TACKLED']
    ] as const) {
      const turn = play(index, seed);
      let verdict: StopResult | null = null;
      for (let n = 0; !verdict && n < 1800; n++) {
        const v = turn.view();
        expect(v.a.length).toBeLessThanOrEqual(7);
        expect(v.ready).toBeGreaterThanOrEqual(0);
        expect(v.ready).toBeLessThanOrEqual(1);
        const pressA = ['Jump now', 'Block now', 'Clear now', 'Tackle now'].includes(v.cue);
        verdict = turn.advance({ ...idle, b: true, pressA });
      }
      expect(verdict?.title).toBe(expected);
      expect(turn.attack.ball.last).toBe(turn.selectedId());
      const action = expected === 'TACKLED' ? 'tackle' : expected === 'BLOCKED' ? 'block' : 'clear';
      expect(turn.attack.defense?.action).toBe(action);
    }
    const empty = play(5, 'stats6');
    for (let i = 0; i < 1800 && !empty.attack.end; i++) empty.advance(idle);
    expect(empty.attack.end?.kind).toBe('G');
  });

  it('allows one wall jump and no second launch for mistiming it', () => {
    const index = dealOf('ai:wave45').indexOf('freekick');
    const early = play(index, 'wave45');
    const timed = play(index, 'wave45');
    expect(early.view().a).toBe('JUMP');
    early.advance({ ...idle, pressA: true });
    const wall = early.attack.bodies.filter(b => b.act === 'wall');
    expect(wall).toHaveLength(4);
    expect(wall.every(b => b.vh > 0)).toBe(true);
    for (let i = 0; i < 60; i++) early.advance({ ...idle, pressA: true });
    expect(wall.every(b => b.h === 0)).toBe(true);
    for (let i = 0; i < 480 && !timed.attack.end; i++) {
      timed.advance({ ...idle, pressA: timed.view().cue === 'Jump now' });
    }
    expect(timed.attack.end?.kind).toBe('B');
    expect(wall.map(b => b.id)).toContain(timed.attack.ball.last);
  });

  it('still allows a manual jump when a foul on a counter puts all four defenders in the wall', () => {
    const turn = play(1);
    const a = turn.attack;
    const c = a.bodies[a.ctrl];
    Object.assign(c, { x: 34, y: 79, vx: 0, vy: 0, fx: 0, fy: 1 });
    Object.assign(a.ball, { x: 34, y: 79.3 });
    Object.assign(a.bodies[turn.selectedId()], { x: 34, y: 78.12 });
    const rng = a.rand;
    let draw = 0;
    a.rand = () => draw++ === 0 ? 0.999 : 0.001;
    turn.advance({ ...idle, pressA: true });
    a.rand = rng;
    const gk = a.bodies[turn.selectedId()];
    const x = gk.x;
    expect(gk.role).toBe('gk');
    expect(turn.view()).toMatchObject({ a: 'JUMP', b: 'LEFT', c: 'RIGHT' });
    turn.advance({ ...idle, pressA: true });
    for (let i = 0; i < 17; i++) turn.advance({ ...idle, b: true });
    expect(a.bodies.filter(b => b.act === 'wall' && b.h > 0.6)).toHaveLength(4);
    expect(gk.x).toBeLessThan(x - 0.3);
  });

  it('hands an earned penalty to the keeper, respects all three choices and locks at contact', () => {
    const turn = play(2);
    const a = turn.attack;
    const c = a.bodies[a.ctrl];
    Object.assign(c, { x: 34, y: 93, vx: 0, vy: 0, fx: 0, fy: 1 });
    Object.assign(a.ball, { x: 34, y: 93.3 });
    Object.assign(a.bodies[turn.selectedId()], { x: 34, y: 92.12 });
    const rng = a.rand;
    let draw = 0;
    a.rand = () => draw++ === 0 ? 0.999 : 0.001;
    turn.advance({ ...idle, pressA: true });
    a.rand = rng;
    expect(a.setPiece?.kind).toBe('penalty');
    expect(a.bodies[turn.selectedId()].role).toBe('gk');
    expect(turn.view()).toMatchObject({ a: 'RIGHT', b: 'LEFT', c: 'STAY' });
    turn.advance({ ...idle, pressA: true });
    expect(a.guess).toBe(1);
    turn.advance({ ...idle, pressB: true });
    expect(a.guess).toBe(-1);
    turn.advance({ ...idle, pressC: true });
    expect(a.guess).toBe(0);
    turn.advance({ ...idle, x: -1 });
    expect(a.guess).toBe(-1);
    turn.advance({ ...idle, tap: { x: 202, y: 120 } }, {
      defenderAt: () => null, defensiveRun: () => ({ x: 0, y: 0 }), goalMouth: () => ({ x: 100, w: 120 })
    });
    expect(a.guess).toBe(1);
    for (let i = 0; i < 180 && a.setPiece; i++) turn.advance(idle);
    expect(a.ball.flight?.kind).toBe('shot');
    turn.advance({ ...idle, pressB: true });
    expect(a.guess).toBe(1);
  });

  it('fits the live ball above both thumb bands and steers on the same portrait and landscape ray', () => {
    for (const [W, H, top, bottom] of [[320, 568, 91, 387], [568, 320, 69, 296], [812, 375, 72, 351]]) {
      const safe = { x: 0, y: top, w: W, h: bottom - top };
      const state = newCamState();
      const turn = play(1);
      const a = turn.attack;
      const d = a.bodies[turn.selectedId()];
      d.y = a.ball.y - 9;
      const base = camStep(state, a, { W, H, safe }, 1 / 60, a.t);
      const cam = defensiveLens(state, base, a, d, safe, W > H ? 1 : heightK(W), 1 / 60);
      const ball = project(cam, a.ball.x, a.ball.y);
      const feet = project(cam, d.x, d.y);
      expect(ball.y).toBeGreaterThan(top);
      expect(ball.y).toBeLessThan(bottom);
      expect(feet.y).toBeLessThan(bottom);
      const v = pitchDirection(cam, d, { x: -0.6, y: -0.8 });
      const tip = project(cam, d.x + v.x, d.y + v.y);
      expect((tip.y - feet.y) / (tip.x - feet.x)).toBeCloseTo(4 / 3, 6);
    }
  });
});

describe('defensive training', () => {
  it('uses a guest stopper on the right side, onside runners, and no fixture mutations', () => {
    const snapshot = JSON.stringify(match);
    const guest = squadFor('guest',86).def[2];
    for (const scenario of ['counter','wide','build'] as const) {
      const d = defensiveTurn({...match,index:0,practice:{scenario,guest,depth:12}});
      const a = d.attack;
      expect(a.bodies[d.selectedId()].p).toBe(guest);
      expect(a.bodies[d.selectedId()].role).toBe('def');
      expect(a.bodies[a.ctrl].y).toBe(93);
      const line = Math.max(...a.bodies.filter(b=>b.role==='def').map(b=>b.y));
      expect(a.bodies.filter(b=>b.side==='A').every(b=>b.y < line)).toBe(true);
      d.advance({...idle,pressC:true});
      expect(d.played).toBe(false);
      d.advance({...idle,b:true});
      expect(d.played).toBe(true);
      expect(JSON.stringify(match)).toBe(snapshot);
    }
  });

  it('lets a guest keeper change sides until contact and ignores late taps on an unattended dive', () => {
    const guest = squadFor('guest',84).gk;
    for (const manual of [true,false]) {
      const d = defensiveTurn({...match,index:0,practice:{scenario:'penalty',guest,depth:12}});
      const a = d.attack;
      expect(a.bodies[d.selectedId()].p).toBe(guest);
      expect(d.view().a).toBe('RIGHT');
      if (manual) {
        d.advance({...idle,pressA:true});
        expect(a.guess).toBe(1);
        d.advance({...idle,pressC:true});
        expect(a.guess).toBe(0);
        d.advance({...idle,pressB:true});
        expect(a.guess).toBe(-1);
      }
      for (let t=0; t<360 && !a.ball.flight; t++) d.advance(idle);
      expect(a.ball.flight?.kind).toBe('shot');
      const choice = a.guess;
      expect(d.view().cue).toBe('Dive locked');
      for (let t=0; t<360 && !a.end; t++) d.advance({...idle,pressA:true});
      expect(a.end).toBeTruthy();
      expect(a.guess).toBe(choice);
      expect(d.played).toBe(manual);
    }
  });
  it('gives a useful but fallible read and uses all three directions', () => {
    const choices = new Set<number>();
    let hits=0, feints=0;
    for (let k=0; k<100; k++) {
      const d = defensiveTurn({...match,seed:'spot-'+k,index:0,practice:{scenario:'penalty'}});
      for (let t=0; !d.approach() && t<300; t++) d.advance(idle);
      const {lean} = d.approach()!;
      expect(d.attack.meter).toBeTruthy();
      choices.add(lean);
      d.advance({...idle,pressA:lean>0,pressB:lean<0,pressC:lean===0});
      for (let t=0; !d.attack.end && t<360; t++) d.advance(idle);
      const shot=d.attack.lastShot!;
      expect(shot.kind).toBe('pen');
      if (d.attack.end?.kind==='S') hits++;
      if ((Math.abs(shot.aim.x-34)<.7?0:Math.sign(shot.aim.x-34))!==lean) feints++;
    }
    expect(choices.size).toBe(3);
    expect(hits).toBeGreaterThan(30);
    expect(feints).toBeGreaterThan(5);
    expect(feints).toBeLessThan(50);
  });
});

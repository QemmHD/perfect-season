// Codex (OpenAI) · Astra. A deliberate change to contest momentum, closeouts, release windows
// and shot movement changed seeded scoring and clocks. NBA draft and UT rules both advanced to 12.
// Claude's original 78a1c86 fixtures remain in the pre-Astra restore branch.
// The determinism test compares runs of the same engine. These fixed outcomes also catch drift.
//  - `aiPossessionsOf` (the rival's offense in every solo match, and both sides of a sim): its exact
//    body, run on made-up fives with a bench at four skills and four defensive IQs;
//  - the same autoplay loop step by step, also recording each possession's end (kind, points,
//    who, text) and its final clock, so a change in timing shows even when the score doesn't.
// If a deliberate gameplay change moves these (a calibration task), re-record them from that
// commit with NBA_GOLDEN_RECORD=1 and write "Protocol bump needed: NBA draft + UT" in the team doc.
/// <reference types="vite/client" />
import { hashString, rng } from '../../engine/rng';
import { autoplay, decide, pilot } from './autopilot';
import { step } from './engine';
import { afterPossession, newHoopsGame, POSSESSIONS, startPossession } from './game';
import type { Hooper } from './types';

const SPOTS = ['PG', 'SG', 'SF', 'PF', 'C'];
const HT: Record<string, number> = { PG: 74, SG: 77, SF: 79, PF: 81, C: 83 };
const BADGES = ['posterizer', 'deadeye', 'limitless', 'clamps', 'rim-protector', 'ankle-breaker', 'dimer', 'lob-city', 'heat-check', 'icon'];

/** A made-up five and bench (only fields the base engine already had, so the base can run it too). */
function squad(seed: string): { five: Hooper[]; bench: Hooper[] } {
  const r = rng(hashString('golden:' + seed));
  const v = (lo: number, hi: number) => Math.round(lo + (hi - lo) * r());
  const man = (spot: string, k: number): Hooper => {
    const big = spot === 'PF' || spot === 'C' ? 1 : 0;
    return {
      id: seed + ':' + spot + ':' + k,
      name: 'Golden ' + spot + k,
      tag: spot + k,
      num: k,
      ht: HT[spot] + v(-2, 2),
      wt: 190 + big * 50 + v(-10, 25),
      pos: spot,
      ovr: v(58, 92),
      spd: v(55, 95) - big * 8,
      acc: v(55, 95) - big * 8,
      hnd: v(45, 95) - big * 15,
      pas: v(45, 95) - big * 10,
      thr: v(40, 97) - big * 12,
      mid: v(50, 95),
      cls: v(50, 95),
      lay: v(50, 95),
      ft: v(45, 95),
      ddk: v(40, 97) + big * 5,
      sdk: v(30, 70) + big * 25,
      str: v(40, 75) + big * 20,
      vrt: v(50, 95),
      sta: v(60, 99),
      prd: v(45, 95),
      ind: v(40, 75) + big * 20,
      stl: v(35, 95),
      blk: v(30, 70) + big * 25,
      reb: v(40, 70) + big * 25,
      abil: BADGES.filter(() => r() < 0.2),
    };
  };
  return { five: SPOTS.map((s) => man(s, 0)), bench: [man('SG', 1), man('SF', 1), man('C', 1)] };
}

const GAMES = [
  { a: 'g1', b: 'g2', skill: 0.3, def: -0.5 },
  { a: 'g3', b: 'g4', skill: 0.55, def: 0 },
  { a: 'g5', b: 'g6', skill: 0.75, def: 0.5 },
  { a: 'g7', b: 'g8', skill: 0.95, def: 1 },
  { a: 'g2', b: 'g7', skill: 0.68, def: 0 },
  { a: 'g8', b: 'g3', skill: 0.88, def: -0.5 },
];

/** aiPossessionsOf (Hoops2.tsx) exactly: its game and its autoplay, seeded 'ai:' + seed. */
function aiGame(i: number): string {
  const G = GAMES[i];
  const A = squad(G.a);
  const B = squad(G.b);
  const seed = 'golden' + i;
  const g = newHoopsGame(A.five, B.five, 'ai:' + seed, POSSESSIONS, A.bench, G.def);
  autoplay(g, G.skill, 'ai:' + seed);
  return g.score + '|' + g.marks.join(',');
}

/** autoplay's own loop, step by step, with each possession's end and final clock. */
function stepped(i: number): string {
  const G = GAMES[i];
  const A = squad(G.a);
  const B = squad(G.b);
  const seed = 'golden-step' + i;
  const g = newHoopsGame(A.five, B.five, seed, POSSESSIONS, A.bench, G.def);
  const pl = pilot(G.skill, seed);
  const ends: string[] = [];
  while (!g.over) {
    const p = startPossession(g);
    pl.letGo = null;
    pl.driving = false;
    pl.goal = null;
    pl.nextThink = 0;
    pl.crosses = 0;
    for (let k = 0; k < 60 * 40 && !p.end; k++) {
      step(p, 1 / 60, decide(p, pl));
      p.events.length = 0;
    }
    if (!p.end) p.end = { kind: 'clock', points: 0, text: 'SHOT CLOCK', who: -1 };
    ends.push(`${p.end.kind}:${p.end.points}:${p.end.who}:${p.end.text}@${p.t.toFixed(6)}`);
    afterPossession(g, p);
  }
  return g.score + '|' + g.marks.join(',') + '|' + ends.join(';');
}

/** Astra rules 12 (NBA_GOLDEN_RECORD=1 npx vitest run src/game/hoops2/golden.test.ts). */
const GOLDEN_AI: string[] = [
  '20|3,X,X,X,X,3,3,X,2,X,3,3,TO,X,A,X',
  '16|TO,3,X,X,2,2,TO,3,2,TO,X,2,TO,2,X,TO',
  '22|2,X,X,2,2,X,2,2,2,X,2,2,2,TO,2,2',
  '25|TO,3,2,3,TO,3,3,3,X,3,2,TO,TO,X,X,3',
  '21|3,X,X,X,X,3,X,X,3,3,3,X,X,TO,3,3',
  '25|3,3,X,3,TO,TO,2,2,3,3,3,X,X,3,X,X',
];
const GOLDEN_STEPPED: string[] = [
  '15|3,X,3,X,2,X,2,X,X,X,X,X,3,X,2,X|make:3:1:SPLASH!@4.466667;miss:0:-1:REBOUND C0@4.300000;make:3:1:SPLASH!@3.800000;miss:0:-1:REBOUND C0@4.566667;make:2:1:SLAM!@3.483333;miss:0:-1:REBOUND C0@5.466667;make:2:3:BUCKET@7.433333;miss:0:-1:REBOUND C0@4.433333;miss:0:-1:REBOUND C0@4.050000;miss:0:-1:REBOUND C0@4.433333;miss:0:-1:REBOUND PF0@5.733333;miss:0:-1:REBOUND PG0@3.766667;make:3:0:SPLASH!@7.200000;miss:0:-1:REBOUND PG0@5.900000;make:2:4:SLAM!@3.950000;miss:0:-1:REBOUND C0@6.966667',
  '16|X,2,2,X,X,2,TO,X,X,2,2,X,3,TO,X,3|miss:0:-1:REBOUND C0@9.466667;make:2:4:ALLEY-OOP!@4.400000;make:2:4:SLAM!@6.300000;miss:0:-1:REBOUND PF0@8.733333;miss:0:-1:REBOUND C0@4.666667;make:2:3:SLAM!@5.516667;steal:0:0:STRIPPED BY PG0@3.683333;miss:0:-1:REBOUND PG0@5.083333;miss:0:-1:REBOUND PF0@8.966667;make:2:4:SLAM!@4.333333;make:2:4:BUCKET@4.566667;miss:0:-1:REBOUND C0@5.266667;make:3:1:SPLASH!@4.983333;int:0:1:PICKED OFF BY SG0@3.583333;miss:0:-1:REBOUND C0@9.216667;make:3:1:SPLASH!@4.316667',
  '12|X,2,X,2,TO,2,2,2,X,X,X,X,2,TO,X,X|miss:0:-1:REBOUND C0@10.566667;make:2:4:ALLEY-OOP!@5.733333;miss:0:-1:REBOUND PF0@11.050000;make:2:4:BUCKET@10.566667;steal:0:0:STRIPPED BY PG0@1.366667;make:2:4:ALLEY-OOP!@7.033333;make:2:2:BUCKET@8.333333;make:2:4:ALLEY-OOP!@6.766667;miss:0:-1:REBOUND PF0@4.900000;miss:0:-1:REBOUND C0@5.483333;miss:0:-1:REBOUND C0@10.616667;miss:0:-1:REBOUND C0@16.933333;make:2:4:SLAM!@9.900000;int:0:2:PICKED OFF BY PG0@3.633333;miss:0:-1:REBOUND PF0@11.083333;miss:0:-1:REBOUND PF0@11.100000',
  '15|TO,3,X,TO,X,X,3,3,TO,3,3,TO,X,X,X,X|steal:0:0:STRIPPED BY PG0@1.300000;make:3:2:SPLASH!@7.066667;miss:0:-1:REBOUND PF0@4.850000;steal:0:0:STRIPPED BY PG0@2.200000;miss:0:-1:REBOUND PF0@6.616667;miss:0:-1:REBOUND C0@6.700000;make:3:2:SPLASH!@5.150000;make:3:2:SPLASH!@6.666667;int:0:2:PICKED OFF BY SF0@2.916667;make:3:2:SPLASH!@4.633333;make:3:2:SPLASH!@7.650000;int:0:2:PICKED OFF BY SF0@4.966667;miss:0:-1:REBOUND C0@10.416667;miss:0:-1:REBOUND PF0@6.916667;miss:0:-1:REBOUND C0@4.833333;miss:0:-1:REBOUND C0@11.016667',
  '17|3,3,3,X,2,X,X,3,X,TO,X,3,X,X,X,X|make:3:1:SPLASH!@3.933333;make:3:2:SPLASH!@6.500000;make:3:2:SPLASH!@6.566667;miss:0:-1:REBOUND C0@7.050000;make:2:4:SLAM!@5.216667;miss:0:-1:REBOUND C0@7.066667;miss:0:-1:REBOUND C0@7.816667;make:3:2:SPLASH!@6.416667;miss:0:-1:REBOUND PF0@6.416667;steal:0:0:STRIPPED BY PG0@0.966667;miss:0:-1:REBOUND PF0@7.383333;make:3:2:SPLASH!@6.633333;miss:0:-1:REBOUND C0@4.750000;miss:0:-1:REBOUND C0@6.266667;miss:0:-1:REBOUND C0@5.266667;miss:0:-1:REBOUND C0@5.116667',
  '32|X,3,3,TO,3,2,3,3,X,TO,3,3,3,3,3,X|miss:0:-1:REBOUND C0@4.583333;make:3:1:SPLASH!@4.116667;make:3:1:SPLASH!@3.666667;int:0:1:PICKED OFF BY SG0@2.166667;make:3:1:SPLASH!@3.983333;make:2:1:BUCKET@6.233333;make:3:1:SPLASH!@3.916667;make:3:2:SPLASH!@4.333333;miss:0:-1:REBOUND PF0@4.683333;steal:0:0:STRIPPED BY PG0@1.833333;make:3:2:SPLASH!@4.466667;make:3:2:SPLASH!@4.250000;make:3:2:SPLASH!@2.733333;make:3:2:SPLASH!@2.650000;make:3:2:SPLASH!@2.483333;miss:0:-1:REBOUND C0@3.183333',
];

const SOURCES = import.meta.glob<string>(['./Hoops2.tsx'], { query: '?raw', import: 'default', eager: true });

describe('hoops2 golden AI games (Astra rules 12)', () => {
  if ((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.NBA_GOLDEN_RECORD === '1') {
    it('records', () => {
      console.log('GOLDEN ' + JSON.stringify({ ai: GAMES.map((_, i) => aiGame(i)), stepped: GAMES.map((_, i) => stepped(i)) }));
    }, 120_000);
    return;
  }

  it('aiPossessionsOf still plays exactly newHoopsGame + autoplay, seeded ai:<seed>', () => {
    const src = SOURCES['./Hoops2.tsx'].replace(/\s+/g, ' ');
    expect(src).toContain("const g = newHoopsGame(offense, defense, 'ai:' + seed, possessions, bench, defIQ); autoplay(g, skill, 'ai:' + seed);");
  });

  it('seeded AI games score and end exactly as on the rules 12 engine', () => {
    expect(GOLDEN_AI.length).toBe(GAMES.length);
    expect(GAMES.map((_, i) => aiGame(i))).toEqual(GOLDEN_AI);
  }, 120_000);

  it('the autoplay loop ends every possession at the same clock as on the rules 12 engine', () => {
    expect(GOLDEN_STEPPED.length).toBe(GAMES.length);
    expect(GAMES.map((_, i) => stepped(i))).toEqual(GOLDEN_STEPPED);
  }, 120_000);
});

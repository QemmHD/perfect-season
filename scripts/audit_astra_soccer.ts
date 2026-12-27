// Perfect Season · Astra. Codex (OpenAI). Seeded ball-control, tactics and difficulty checks.
// PS_SPORT=soccer npx vite-node scripts/audit_astra_soccer.ts [pairs=120] [beeline,pilot,rival,turn,delivery]
// Uses the existing historical squad fixtures. This is a regression tool, not a forecast of human win rates.
import { hashString, rng } from '../src/engine/rng';
import { autoplayAttack, rivalLevel } from '../src/game/soccer2/autopilot';
import { ctrlOf, dist, kickOff, pass, setSprint, setupAttack, step } from '../src/game/soccer2/engine';
import type { Attack, Scenario } from '../src/game/soccer2/types';
import { arg, beeline, pairsOf, realSquads, squad } from './soccer/lib';

const N = Number(arg(0, '120'));
const modes = arg(1, 'beeline,pilot,rival,turn,delivery').split(',');
const DT = 1 / 60;
const scenarios: Scenario[] = ['build', 'counter', 'wide'];
const levels = [
  ['rookie', 0.45, -0.5],
  ['pro', 0.68, 0],
  ['allstar', 0.76, 0.5],
  ['legend', 0.88, 1],
] as const;
const raw = { name: 'run', shootAt: 16, drag: false, sd: 0.06, sprint: true };
function summarize(k: string, results: Attack[]) {
  if (results.some((a) => !a.end || !Number.isFinite(a.t))) throw new Error(k + ' did not finish');
  const n = results.length;
  const mean = (fn: (a: Attack) => number) => results.reduce((total, a) => total + fn(a), 0) / n;
  const event = (name: string) => mean((a) => a.events.filter((e) => e === name).length);
  const pct = (test: (a: Attack) => boolean) => (100 * mean((a) => +test(a))).toFixed(1);
  const passes = event('pass') + event('cross');
  console.log(
    k.padEnd(24),
    'n',
    n,
    'goal',
    pct((a) => a.end?.kind === 'G'),
    'shot',
    pct((a) => !!a.lastShot),
    'lost',
    pct((a) => a.end?.kind === 'L'),
    'off',
    pct((a) => a.end?.kind === 'O'),
    'pen',
    pct((a) => a.events.includes('penalty')),
    'passes',
    passes.toFixed(2),
    'time',
    mean((a) => a.t).toFixed(1)
  );
}
if (modes.some((x) => ['beeline', 'pilot', 'rival'].includes(x))) {
  const pairs = pairsOf(realSquads(), N, 'human-pairs');
  for (const [name, skill, defIQ] of levels) {
    const forMode = (sc: Scenario, mode: string) =>
      pairs.map(([att, def], i) => {
        const difficulty = mode === 'rival' ? rivalLevel(skill, defIQ) : { skill: 0.68, defIQ };
        const a = setupAttack(sc, att, def, 'h' + sc + i, { defIQ: difficulty.defIQ });
        if (mode === 'beeline') return beeline(a, raw, rng(hashString('hr' + i + 'beeline sprint, shoot@16m assist')));
        return autoplayAttack(a, difficulty.skill, 'p' + i);
      });
    for (const mode of modes.filter((x) => ['beeline', 'pilot', 'rival'].includes(x))) {
      const all = scenarios.flatMap((sc) => {
        const r = forMode(sc, mode);
        if (name === 'pro' || name === 'legend') summarize([name, mode, sc].join(' '), r);
        return r;
      });
      summarize([name, mode, 'all'].join(' '), all);
    }
  }
}
if (modes.includes('turn')) {
  for (const v of [55, 75, 95]) {
    const a = setupAttack('build', squad(75, 75, { DRI: v }), squad(75), 'turn', { side: 1 });
    kickOff(a);
    for (const b of a.bodies) if (b.side === 'D') b.stunUntil = 1e9;
    const q = ctrlOf(a);
    for (let i = 0; i < 60; i++) step(a, DT, { x: 0, y: 1 });
    const y0 = q.y;
    let frames = 0;
    while (q.vy > 0 && ++frames < 120) step(a, DT, { x: 0, y: -1 });
    console.log('turn DRI', v, 'ms to reverse', Math.round(1000 * frames * DT), 'extra metres', (q.y - y0).toFixed(2));
  }
}
if (modes.includes('delivery')) {
  for (const [kind, slot] of [
    ['ground', 'RCM'],
    ['through', 'ST'],
    ['loftedThrough', 'ST'],
  ] as const) {
    let got = 0,
      sec = 0,
      y = 0,
      speed = 0;
    for (let i = 0; i < N; i++) {
      const a = setupAttack('build', squad(75), squad(75), 'deliver:' + i, { side: 1 });
      kickOff(a);
      for (const b of a.bodies) if (b.side === 'D') b.stunUntil = 1e9;
      const carrier = ctrlOf(a);
      const runner = a.bodies.find((b) => b.slot === slot)!;
      const y0 = runner.y;
      if (kind !== 'ground') runner.vy = 5;
      const len = dist(carrier, runner);
      const stick = { x: (runner.x - carrier.x) / len, y: (runner.y - carrier.y) / len };
      if (!pass(a, kind, stick, true)) throw new Error('pass failed');
      setSprint(a, true);
      for (let k = 0; k < 60 * 4 && !a.end && a.ball.owner !== runner.id; k++) step(a, DT, stick);
      if (a.ball.owner === runner.id) {
        got++;
        sec += a.t;
        y += runner.y - y0;
        speed += Math.hypot(runner.vx, runner.vy);
      }
    }
    console.log(
      'delivery',
      kind,
      'reached',
      got + '/' + N,
      'seconds',
      (sec / got).toFixed(2),
      'gain',
      (y / got).toFixed(2),
      'pace',
      (speed / got).toFixed(2)
    );
  }
}

if (modes.includes('attributes')) {
  const defense = squad(78);
  for (const mode of ['all', 'pace', 'skill'])
    for (const rating of [60, 70, 80, 90, 99]) {
      const att = mode === 'all' ? squad(rating) : squad(78, 78, mode === 'pace' ? { PAC: rating } : { DRI: rating });
      const results = Array.from({ length: N }, (_, i) => {
        const a = setupAttack('counter', att, defense, 'rhcounter' + i, {});
        return beeline(a, raw, rng(hashString('astra-attack:' + i)));
      });
      summarize([mode, rating, 'vs 78'].join(' '), results);
    }
}
if (modes.includes('range')) {
  const pairs = pairsOf(realSquads(), N, 'human-pairs');
  for (const d of [12, 16, 20, 25, 30]) {
    const results = scenarios.flatMap((sc) =>
      pairs.map(([att, def], i) => {
        const a = setupAttack(sc, att, def, 'h' + sc + i, { defIQ: 0 });
        return beeline(a, { ...raw, shootAt: d }, rng(hashString('hr' + i + 'beeline sprint, shoot@16m assist')));
      })
    );
    summarize('Pro sprint @' + d + 'm', results);
  }
}

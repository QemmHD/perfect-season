// Codex (OpenAI). Fixed-seed diagnostics of actual NFL plays. This writes
// only to stdout. Set PS_PASS_SAMPLES=64 to include the Astra passing probe.
import { hashString, rng } from '../src/engine/rng';
import { flipPlay, lineUp, snap, step, throwToReceiver } from '../src/game/football2/engine';
import { passRead } from '../src/game/football2/pass-read';
import { fixtureTeams } from '../src/game/football2/sim-kit';
import { newGame } from '../src/game/football2/drive';
import { decide, pilot } from '../src/game/football2/autopilot';
import { depth } from '../src/game/football2/squad';
import type { Defense, Offense, RunPlay } from '../src/game/football2/types';
import { loadCards } from '../src/ut/cards';
import { rateCard } from '../src/ut/rate';
import { NFL_SLOTS } from '../src/ut/squad';
import { offenseOfSquad, defenseOfSquad, type SquadCards } from '../src/ut/teams';
const env = (globalThis as { process?: { env?: Record<string, string> } }).process?.env ?? {};
const samples = Number(env.PS_RUN_SAMPLES ?? 80);
const passSamples = Number(env.PS_PASS_SAMPLES ?? 0);
if (![samples, passSamples].every((n) => Number.isSafeInteger(n) && n >= 0)) throw Error('Use nonnegative integer sample counts');
const cards = samples ? (await loadCards('nfl')).lines.map((c) => rateCard(c)) : [];
function squad(tier: 'silver' | 'gold'): SquadCards {
  const sq: SquadCards = {};
  const used = new Set<string>();
  for (const s of NFL_SLOTS) {
    const options = cards
      .filter((c) => c.tier === tier && c.line.pos.includes(s.pos!) && !used.has(c.line.name))
      .sort((a, b) => a.ovr - b.ovr || a.line.id.localeCompare(b.line.id));
    const c = options[Math.floor(options.length * 0.6)];
    if (!c) throw Error('Missing fixture ' + tier + '/' + s.id);
    sq[s.id] = { line: c.line, level: 1 };
    used.add(c.line.name);
  }
  return sq;
}
const fixtures = (samples ? ['silver', 'gold'] : []).map((t) => {
  const sq = squad(t as 'silver' | 'gold');
  return { name: 'UT ' + t, off: offenseOfSquad(sq, 'run-audit'), def: defenseOfSquad(sq, 'run-audit') };
});
const dp = (pos: string, slot: string) => depth(pos, 0.5, 'run-audit', slot);
if (samples) fixtures.push({
  name: 'draft depth',
  off: {
    qb: dp('QB', 'QB'),
    rb: dp('RB', 'RB'),
    wr: [dp('WR', 'X'), dp('WR', 'Z'), dp('WR', 'SL')],
    te: dp('TE', 'TE'),
    ol: ['OT', 'OG', 'C', 'OG', 'OT'].map((pos, i) => dp(pos, 'OL' + i)) as Offense['ol'],
    k: dp('K', 'K'),
  },
  def: {
    dl: ['DE', 'DT', 'DT', 'DE'].map((pos, i) => dp(pos, 'DL' + i)) as Defense['dl'],
    lb: [0, 1, 2].map((i) => dp('LB', 'LB' + i)) as Defense['lb'],
    cb: [dp('CB', 'CB1'), dp('CB', 'CB2')],
    s: [dp('S', 'FS'), dp('S', 'SS')],
  },
});
const results = [];
for (const f of fixtures)
  for (const difficulty of [-0.5, 0, 1])
    for (const run of ['inside', 'power', 'outside'] as RunPlay[])
      for (const control of ['lane', 'straight', 'pilot', 'stick', 'cut', 'delay']) {
        const gains: number[] = [],
          handoffs: number[] = [],
          crossings: number[] = [];
        let fum = 0,
          td = 0;
        const tacklers: Record<string, number> = {};
        for (let i = 0; i < samples; i++) {
          const seed = 'run-audit:' + i,
            p = lineUp(f.off, f.def, 'run', 'slants', run, 35, 26.67, rng(hashString(seed)), difficulty),
            g = newGame(f.off, f.def, seed, 1, difficulty),
            pl = pilot(0.65, seed);
          snap(p);
          let handed = false,
            crossed = false;
          for (let k = 0; k < 1500 && !p.end; k++) {
            // Test the actual two-axis input the iPhone sends in addition to historic
            // auto-lane and numeric pilot targets. A cut follows the play then straightens.
            const lane = Math.max(-1, Math.min(1, (p.hole - p.rb.x) * 0.36));
            const steer = control === 'pilot' ? decide(p, g, pl)
              : control === 'straight' ? (p.carrier?.x ?? null)
              : control === 'stick' ? { x: 0, y: 1 }
              : control === 'cut' && handed ? { x: lane, y: p.rb.y < p.los && run === 'outside' ? 0.5 : 1 }
              : control === 'delay' && p.t > 0.94 ? { x: 0, y: 1 } : null;
            step(p, 1 / 60, steer);
            if (!handed && p.carrier === p.rb) {
              handed = true;
              handoffs.push(p.t);
            }
            if (!crossed && p.carrier === p.rb && p.rb.y >= p.los) {
              crossed = true;
              crossings.push(p.rb.x - p.bx);
            }
          }
          if (!p.end || !Number.isFinite(p.end.gain) || !handed) throw Error('Invalid run ' + seed);
          gains.push(p.end.gain);
          if (p.end.kind === 'fumble') fum++;
          if (p.end.kind === 'td') td++;
          const d = p.bodies.find((b) => b.side === 'D' && b.act === 'tackle' && Math.hypot(b.x - p.rb.x, b.y - p.rb.y) < 1.7);
          if (d) tacklers[d.slot] = (tacklers[d.slot] ?? 0) + 1;
        }
        gains.sort((a, b) => a - b);
        const avg = (a: number[]) => Math.round((a.reduce((a, b) => a + b, 0) / Math.max(1, a.length)) * 100) / 100;
        results.push({
          team: f.name,
          difficulty,
          run,
          control,
          samples,
          mean: avg(gains),
          median: gains[Math.floor(samples / 2)],
          stuffRate: gains.filter((g) => g <= 0).length / samples,
          tenPlusRate: gains.filter((g) => g >= 10).length / samples,
          td,
          fum,
          handoff: avg(handoffs),
          crossedRate: crossings.length / samples,
          crossingX: avg(crossings),
          tacklers,
        });
      }

// A pinned gold team keeps the read comparison meaningful after rerating
// cards. Sample the same dropbacks at different times, without a prior
// suggested receiver or input. This measures the prompt in isolation.
function passingProbe(n: number) {
  const { off, def } = fixtureTeams('gold');
  const calls = ['slants', 'verts', 'flood', 'dagger', 'mesh', 'posts', 'smash', 'curls'] as const;
  const runs = ['inside', 'power', 'outside'] as const;
  const mean = (sum: number, count = n) => count ? +(sum / count).toFixed(3) : null;
  return [1.1, 2.2, 2.65].map((readAt) => {
    let sacks = 0, catches = 0, ints = 0, yards = 0, heat = 0, tight = 0, attempted = 0;
    const targets: Record<string, number> = {};
    for (let i = 0; i < n; i++) {
      const p = lineUp(off, def, 'pass', calls[i % calls.length], runs[i % runs.length], 35, 26.67, rng(hashString('astra-probe:' + i)));
      if (i % 2) flipPlay(p);
      snap(p);
      p.passType = 'touch';
      while (!p.end && p.t < readAt) step(p, 1 / 60, null);
      if (p.end) {
        if (p.end.kind !== 'sack') throw Error('Unexpected pocket outcome at seed ' + i);
        sacks++;
        continue;
      }
      const read = passRead(p, 'touch', 10, null);
      if (!read || !throwToReceiver(p, read.id) || p.ball?.target !== read.id) throw Error('Lost a receiver tap at seed ' + i);
      const slot = p.bodies[read.id].slot;
      targets[slot] = (targets[slot] ?? 0) + 1;
      attempted++;
      heat += p.pressure;
      tight += Number(read.tight);
      while (p.phase === 'air' && p.t < 10) step(p, 1 / 60, null);
      if (p.phase === 'air') throw Error('Unresolved flight at seed ' + i);
      if (p.catcher) {
        catches++;
        yards += p.catcher.y - p.los;
      }
      if (p.events.includes('int')) ints++;
    }
    return {
      readAt, dropbacks: n, sacks, attempted, targets, catches, ints,
      catchesPerDropback: mean(catches), airYardsPerAttempt: mean(yards, attempted),
      meanPressure: mean(heat, attempted), tightRate: mean(tight, attempted)
    };
  });
}
console.log(
  JSON.stringify(
    {
      implementedBy: 'Codex',
      samples,
      fixtures: fixtures.map((f) => ({
        name: f.name,
        rb: { name: f.off.rb.name, a: f.off.rb.a },
        runBlocking: f.off.ol.map((p) => p.a.RBK),
        blockShedding: f.def.dl.map((p) => p.a.BSH),
      })),
      results,
      passes: passSamples ? passingProbe(passSamples) : undefined,
    },
    null,
    2,
  ),
);

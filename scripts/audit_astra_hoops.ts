// Codex (OpenAI) · Astra. An equal-team, paired-seed balance check for solo
// basketball. PS_HOOPS_GAMES=60 npx vite-node scripts/audit_astra_hoops.ts
// The synthetic human model varies timing around the correct release. It's a
// repeatable comparison of the mechanics, not a phone playtester or a win forecast.
import { getPool } from '../src/ut/pool';
import { LEVEL, LEVELS } from '../src/ut/battles';
import { newHoopsGame } from '../src/game/hoops2/game';
import { dist, RIM } from '../src/game/hoops2/engine';
import { playSide, zoneOf, squadRaw, MEDIAN_SD, SKILLED_SD, STRATEGIES, env, type Strategy } from '../src/game/hoops2/harness';
import { hoopsDefense, rivalHoopsDefense } from '../src/game/difficulty';

const pool = await getPool();
const pairs = Array.from({ length: 10 }, (_, i) => [squadRaw(pool, 78, 'H78:' + i), squadRaw(pool, 78, 'R78:' + i)]);
const games = Math.max(1, Math.min(300, Number(env.PS_HOOPS_GAMES) || 36));
const round = (v: number) => Math.round(v * 1000) / 1000;
const levels = env.PS_HOOPS_LEVELS?.split(',');
for (const lv of LEVELS) {
  if (levels && !levels.includes(lv)) continue;
  const { def, skill: offset } = LEVEL[lv];
  const skill = 0.68 + offset;
  const scores: number[] = [];
  const result: Record<string, number> = {};
  const strategies = (env.PS_STRATEGIES ?? STRATEGIES.join(',')).split(',') as Strategy[];
  function measure(strategy?: Strategy, sd = MEDIAN_SD) {
    let points = 0,
      wins = 0,
      turnovers = 0,
      attempts = 0,
      clean = 0,
      passes = 0,
      driveFrames = 0,
      crowded = 0,
      rim = 0,
      three = 0,
      green = 0;
    for (let i = 0; i < games; i++) {
      const [a, b] = pairs[i % pairs.length];
      const [o, d] = strategy ? [a, b] : [b, a];
      const seed = 'astra:paired:' + i + ':' + (strategy ?? 'ai');
      const defense = strategy ? hoopsDefense(false, def) : rivalHoopsDefense(false, def);
      const g = newHoopsGame(o.five, d.five, seed, undefined, o.bench, defense);
      playSide(g, {
        skill,
        seed,
        human: strategy ? { strategy, sd } : undefined,
        each: (p) => {
          // Spacing while a live dribbler is in the lane. A cramped frame
          // has two teammates within 3 feet. Leave shots and rebounds out.
          if (p.handler !== null && !p.ball && !p.meter && !p.finish && dist(p.bodies[p.handler], RIM) < 14) {
            driveFrames++;
            let cramped = false;
            for (let a = 0; a < 4 && !cramped; a++) {
              for (let b = a + 1; b < 5 && !cramped; b++) {
                const dx = p.bodies[a].cx - p.bodies[b].cx;
                const dz = p.bodies[a].cz - p.bodies[b].cz;
                cramped = dx * dx + dz * dz < 9;
              }
            }
            if (cramped) crowded++;
          }
          if (p.end) passes += p.passes;
          if (p.end && p.lastShot) {
            attempts++;
            const shot = p.lastShot;
            clean += Number(shot.contest === 'open' || shot.contest === 'light');
            green += Number(shot.greened);
            rim += Number(zoneOf(shot.kind) === 'rim');
            three += Number(shot.kind === 'three');
          }
        },
      });
      points += g.score;
      turnovers += g.marks.filter((m) => m === 'TO').length;
      if (!strategy) scores.push(g.score);
      else wins += g.score > scores[i] ? 1 : g.score === scores[i] ? 0.5 : 0;
    }
    const label = strategy ? (sd === MEDIAN_SD ? strategy : 'skilled') : 'ai';
    result[label] = round(points / (16 * games));
    if (!strategy || strategy === 'mixed') {
      if (strategy) result[label + 'Win'] = round(wins / games);
      result[label + 'Clean'] = round(clean / Math.max(1, attempts));
      result[label + 'Green'] = round(green / Math.max(1, attempts));
      result[label + 'TO'] = round(turnovers / (16 * games));
      result[label + 'Passes'] = round(passes / (16 * games));
      if (driveFrames) result[label + 'Cramped'] = round(crowded / driveFrames);
      result[label + 'Rim'] = round(rim / Math.max(1, attempts));
      result[label + 'Three'] = round(three / Math.max(1, attempts));
    }
  }
  measure();
  for (const tactic of strategies) measure(tactic);
  if (strategies.includes('mixed')) measure('mixed', SKILLED_SD);
  console.log(JSON.stringify({ level: lv, games, ...result }));
}

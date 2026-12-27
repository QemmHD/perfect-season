// Codex (OpenAI) · Astra. The comparison set is the game's historical season
// catalogue. Every player-season edition counts once, even across team changes.
import type { Pool } from './pool';
import type { RatedCard } from './types';

interface Cohort {
  size: number;
  atLeast: Record<string, Uint32Array>;
}

const cohorts = new WeakMap<Pool, Map<string, Cohort>>();
const MAX_SKILL = 110;
const valid = (v: number) => Number.isInteger(v) && v >= 1 && v <= MAX_SKILL;

function cohort(pool: Pool, position: string): Cohort {
  let cache = cohorts.get(pool);
  if (!cache) {
    cache = new Map();
    cohorts.set(pool, cache);
  }
  const found = cache.get(position);
  if (found) return found;

  // These buckets already hold level-one cards by primary position. Index
  // only the position being inspected and keep no references to individual cards.
  const atLeast: Cohort['atLeast'] = Object.create(null);
  let size = 0;
  for (const tier of ['bronze', 'silver', 'gold'] as const) {
    for (const { line, attrs } of pool.buckets[tier][position] ?? []) {
      if (line.sport !== pool.sport || line.kind !== 'season' || line.variantOf || line.pos[0] !== position) continue;
      size++;
      for (const k in attrs) {
        const v = attrs[k];
        if (valid(v)) (atLeast[k] ??= new Uint32Array(MAX_SKILL + 1))[v]++;
      }
    }
  }
  for (const counts of Object.values(atLeast)) {
    for (let i = MAX_SKILL - 1; i >= 1; i--) counts[i] += counts[i + 1];
  }
  const result = { size, atLeast };
  cache.set(position, result);
  return result;
}

/** Rank current match attributes, including edition and level effects. Count
 * the entire tied group and round its share up. A score above the catalogue
 * maximum gets the smallest visible band. Skip skills missing on any peer. */
export function positionRanks(pool: Pool, rc: RatedCard) {
  const position = rc.line.pos[0];
  if (!position || rc.line.sport !== pool.sport || rc.pos !== position) return null;
  const { size, atLeast } = cohort(pool, position);
  if (size < 2) return null;
  const skills = [];
  for (const [code, value] of Object.entries(rc.attrs)) {
    const counts = atLeast[code];
    if (!valid(value) || counts?.[1] !== size) continue;
    const peers = counts[value];
    skills.push({ code, value, peers, top: Math.max(1, Math.ceil(peers * 100 / size)) });
  }
  // Compare exact counts before rounding. Prefer the higher skill on a tie.
  skills.sort((a, b) => a.peers - b.peers || b.value - a.value);
  return skills.length ? { position, size, skills: skills.slice(0, 3) } : null;
}

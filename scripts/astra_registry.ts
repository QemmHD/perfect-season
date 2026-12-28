// Codex (OpenAI), Astra. Derive serial thresholds without touching inventory,
// gameplay, pack weights or the v1 catalog shared with cached apps.
import { seasonsOfCycle, cycleSuffix } from '../src/ut/calendar';
import { landmarkId, standoutId } from '../src/ut/editions';
import { selectPromo } from '../src/ut/live-cards';
import type { Pool } from '../src/ut/pool';
import { levelBonus, rateCard } from '../src/ut/rate';
import { firstLevel, type Thresholds } from '../supabase/functions/card-registry/eligibility';
import { holoId } from '../src/ut/variants';

export function registryFor(pool: Pool, exhaustive: boolean) {
  const { sport, lines } = pool;
  const rows: Thresholds = {};
  let eligible = 0, upgrades = 0, checks = 0;
  function register(id: string, key = id, base?: number) {
    const line = pool.byId.get(id);
    if (!line) throw new Error('Unknown edition ' + id);
    let first = 0;
    for (let level = 1; level <= 5; level++) {
      // Base editions use levelBonus. Verify that shortcut with --exhaustive.
      const meets = base === undefined || exhaustive ? rateCard(line, level).ovr >= 90 : base + levelBonus(level) >= 90;
      if (base !== undefined && meets !== (base + levelBonus(level) >= 90)) throw new Error('Level rule changed ' + id);
      if (meets && !first) first = level;
      if (!meets && first) throw new Error('Non-monotone rating ' + id);
      checks++;
    }
    if (first) rows[key] = first;
    if (firstLevel(rows, sport, id) !== (first || undefined)) throw new Error('Invalid threshold ' + id);
    if (['legend', 'promo', 'standout', 'landmark', 'live'].includes(line.kind) &&
        firstLevel(rows, sport, holoId(id)) !== (first || undefined)) throw new Error('Invalid foil threshold ' + id);
    return first;
  }

  for (const line of lines) {
    const base = pool.base.get(line.id)!.ovr;
    const first = register(line.id, line.id, base);
    if (first) eligible++;
    if (first > 1) upgrades++;
    // Weekly featured +5, level 5 +2. Lower bases cannot reach 90.
    if (line.kind !== 'season' || base < 83) continue;
    for (const featured of [false, true]) {
      const id = standoutId('2026-W44', featured, line);
      register(id, id.replace('2026-W44', ''));
    }
    // Match the fallback for older awarded Landmarks in editions.ts.
    if (sport !== 'soccer') register(landmarkId(line));
  }
  if (sport !== 'soccer') {
    for (const cycle of [0, 1]) for (const season of seasonsOfCycle(cycle))
      for (const promo of season.raw.promos)
        for (const card of selectPromo(pool, promo.id + cycleSuffix(cycle))) register(card.id);
  }
  return {
    table: Object.fromEntries(Object.entries(rows).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)),
    summary: { total: lines.length, checks, levelOne: eligible - upgrades, upgrades, specialRows: Object.keys(rows).length - eligible },
  };
}

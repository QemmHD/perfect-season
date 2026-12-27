// Codex (OpenAI). Independent exact checks for small assignment problems and
// real failure modes in the auto builder and the change preview.
import { describe, expect, it } from 'vitest';
import { assign, type Option } from './assignment';
import { fakeCard } from './fake.test-util';
import { autoBuild, NBA_SLOTS, refitSquad, type Candidate } from './squad';
import { squadPlans, swapPreview } from './squad-plan';
import { rng } from '../engine/rng';

function brute(rows: Option<string>[][], i = 0, used = new Set<string>()): number {
  if (i === rows.length) return 0;
  let best = brute(rows, i + 1, used);
  for (const c of rows[i]) {
    if (used.has(c.pid)) continue;
    used.add(c.pid);
    best = Math.max(best, 1000 + c.score + brute(rows, i + 1, used));
    used.delete(c.pid);
  }
  return best;
}
const candidate = (uid: string, pos: string[], ovr: number, pid = uid): Candidate =>
  ({ uid, rc: fakeCard({ pos, ovr, pid }) });

describe('squad assignment', () => {
  it('agrees with exhaustive selection on small clubs with overlapping positions and editions', () => {
    const random = rng(437);
    for (let n = 0; n < 100; n++) {
      const rows = Array.from({ length: 1 + n % 5 }, (_, i) => Array.from({ length: 8 }, (_, j) => ({
        value: i + '-' + j, pid: String(Math.floor(random() * 6)), score: Math.floor(random() * 110)
      })).filter(() => random() < 0.55).sort((a,b) => b.score - a.score));
      const picked = assign(rows);
      const taken = picked.flatMap((uid,i) => rows[i].filter(c => uid === c.value));
      expect(new Set(taken.map(c => c.pid)).size).toBe(taken.length);
      expect(taken.reduce((total,c) => total + 1000 + c.score, 0)).toBe(brute(rows));
    }
  });

  it('places a flexible starter even when the only full team needs a chain of swaps', () => {
    const club = [
      candidate('versatile', ['C','PF','SF'], 96),
      candidate('big', ['C'], 80), candidate('wing', ['PF','SF'], 83),
      candidate('variant', ['PF','SF'], 94, 'versatile'),
      candidate('one', ['PG'], 75), candidate('two', ['SG'], 77)
    ];
    const lineup = autoBuild('nba', club);
    expect(lineup.C).toBe('big');
    expect([lineup.PF, lineup.SF].sort()).toEqual(['versatile', 'wing']);
    expect(Object.keys(lineup)).toHaveLength(5);
    expect(autoBuild('nba', club)).toEqual(lineup);
  });

  it('retains the XI and uses an eligible player once across a formation switch', () => {
    const club = [
      candidate('flex', ['FB','DM'], 88), candidate('left', ['FB'], 74), candidate('right', ['FB'], 71),
      candidate('dupe', ['FB','DM'], 99, 'flex'), candidate('backup', ['DM'], 95)
    ];
    const before = { LB: 'flex', RB: 'right', LM: 'left' };
    const next = refitSquad(before, '4-3-3', uid => club.find(c => c.uid === uid)?.rc.line.pos, club);
    expect(next).toEqual({ LB: 'left', RB: 'right', CDM: 'flex' });
    expect(before.LB).toBe('flex');
  });

  it('shows a vacated slot if the previous starter cannot swap back', () => {
    const pg = NBA_SLOTS.find(s => s.id === 'PG')!;
    const sg = NBA_SLOTS.find(s => s.id === 'SG')!;
    const lineup = { SG: candidate('two', ['SG'], 90).rc, PG: candidate('both', ['PG','SG'], 86).rc };
    expect(swapPreview(lineup, sg, lineup.PG, pg)).toEqual({ PG: null, SG: lineup.PG });
    expect(swapPreview(lineup, sg, lineup.PG, { ...pg, pos: null }).PG).toBe(lineup.SG);
    expect(lineup.PG.line.pid).toBe('both');
  });

  it('lets the user favor a stronger match profile without changing the UT objective or saved squad', () => {
    const club = [candidate('collector',['PG'],82), candidate('passer',['PG'],80)];
    club[0].rc.rawOvr = 72;
    club[1].rc.rawOvr = 93;
    for (const c of club) c.rc.attrs = { HND:95, PAS:96, '3PT':93, MID:94, LAY:95, PRD:88, SPD:90, STL:87, STA:95 };
    const squad = { PG:'collector' };
    const plans = squadPlans('nba', club, squad);
    expect(plans.ut.squad.PG).toBe('collector');
    expect(plans.match.squad.PG).toBe('passer');
    expect(plans.match.fit).toBeGreaterThan(plans.ut.fit);
    expect(plans.match.rating.raw).toBeLessThan(plans.ut.rating.raw);
    expect(squad).toEqual({ PG:'collector' });
  });

  it('respects a stronger hand-picked lineup and never uses a card in storage', () => {
    // The current team is one franchise and season. All 25 higher ranked
    // centers are outside that group. None can beat the full links.
    const team = ['PG','SG','SF','PF','C'].map(p => candidate(p,[p],80));
    const reserves = Array.from({length:25}, (_,i) => ({
      uid:'reserve'+i, rc:fakeCard({ pos:'C', ovr:81, fr:'UTA', season:1973 })
    }));
    const storage = { ...candidate('stored',['C'],99), storage: true };
    const squad = { PG:'PG', SG:'SG', SF:'SF', PF:'PF', C:'C',
      B1:'reserve0', B2:'reserve1', B3:'reserve2', B4:'reserve3', B5:'reserve4' };
    const plans = squadPlans('nba', [...team, ...reserves, storage], squad);
    expect(plans.ut.rating.raw).toBeGreaterThanOrEqual(plans.active.rating.raw);
    expect(plans.match.points).toBeGreaterThanOrEqual(plans.active.points);
    expect(plans.ut.squad.C).toBe('C');
    for (const p of [plans.ut,plans.match]) expect(Object.values(p.squad)).not.toContain('stored');
  });
});

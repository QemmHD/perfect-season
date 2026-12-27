// Codex (OpenAI) · the same matchday report must work in all three builds.
import { beforeAll, describe, expect, it } from 'vitest';
import { SPORT } from '../engine/sport';
import { getPool, type Pool } from './pool';
import { freshUt, type UtState } from './state';
import { leagueRequest, leagueOpponent, startLeague, settleLeague } from './league';
import { gamePlan, leadersFor, leaderStats, lineStats, squadReport, wonOnPens } from './league-scout';
import { settle } from './play';

describe('Club Season report · ' + SPORT, () => {
  let pool: Pool, ut: UtState;
  beforeAll(async () => {
    pool = await getPool();
    ut = startLeague(freshUt(), pool, 'test-scout-' + SPORT, 100, 85, 'pro');
  }, 60000);

  it('reads a real starter and their in-form attribute on each side without mutating the save', () => {
    const before = JSON.stringify(ut);
    const s = ut.league!.active;
    for (const team of s.teams.slice(1)) {
      const report = squadReport(pool, s, team);
      const advice = gamePlan(pool, s, team)!;
      const starter = report.find(x => !x.bench && x.player.cardId === advice.player.cardId)!;
      expect(advice.value).toBeGreaterThan(0);
      expect(starter.rc.attrs[advice.skill]).toEqual(advice.value);
      expect(advice.tip.length).toBeGreaterThan(20);
    }
    expect(JSON.stringify(ut)).toBe(before);
  });

  it('ranks active players in their own disciplines using real season box scores', () => {
    let after = ut;
    for (let n = 0; n < 6; n++) {
      const request = leagueRequest(after.league!.active)!;
      const rival = leagueOpponent(pool, after, request)!;
      expect(gamePlan(pool, after.league!.active, rival.team)).toBeTruthy();
      after = settleLeague(after, request, { us: 3, them: 0, won: true });
    }
    const s = after.league!.active;
    for (const stat of leaderStats[SPORT]) {
      expect(leadersFor(ut.league!.active, stat)).toHaveLength(0);
      const leaders = leadersFor(s, stat);
      expect(leaders.length).toBeGreaterThan(0);
      for (const [i, { value, p }] of leaders.entries()) {
        expect(value).toBeLessThanOrEqual(i > 0 ? leaders[i - 1].value : Infinity);
        expect(value).toEqual((p.stats[stat.key] ?? 0) / (stat.average ? p.stats.games : 1));
        expect(stat.positions.test(p.slot)).toBe(true);
        expect(lineStats(SPORT, p)).not.toMatch(/NaN|undefined/);
      }
    }
  });

  it.runIf(SPORT === 'soccer')('pays once on shootouts, rejects invalid scores and charges a forfeited fixture without rewards', () => {
    const active = ut.league!.active;
    const league = leagueRequest(active)!;
    const game = {
      league, matchId: 'played-soccer', us: 2, them: 2, won: true,
      online: false, rung: null, played: [], week: '2026-10-26', day: '2026-10-31',
      packId: 'reward', at: 300, how: 'played' as const
    };
    for (const invalid of [
      { ...game, us: 8 }, { ...game, quit: true, us: 0, them: 1, won: false },
      { ...game, forfeit: true }, { ...game, how: 'sim' as const }
    ]) {
      expect(settle(ut, invalid).ut).toBe(ut);
    }
    const loss = settle(ut, { ...game, us: 0, them: 3, quit: true, won: false });
    expect(loss.ut.league!.active.teams[0].l).toBe(1);
    expect([loss.coins, loss.xp]).toEqual([0, 0]);
    const win = settle(ut, game);
    const s = win.ut.league!.active;
    expect(s.teams[0].w).toBe(1);
    expect(s.results).toHaveLength(10);
    expect(wonOnPens(SPORT, s.results.find(g => g.key === league.game)!)).toBe(true);
    expect(win.coins).toBeGreaterThan(0);
    expect(settle(win.ut, game).coins).toBe(0);
    expect(settle(win.ut, { ...game, matchId: 'retry' }).ut).toBe(win.ut);
  });
});

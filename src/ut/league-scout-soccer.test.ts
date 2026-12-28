// Codex (OpenAI) · the same matchday report must work in all three builds.
import { beforeAll, describe, expect, it } from 'vitest';
import { SPORT } from '../engine/sport';
import { getPool, type Pool } from './pool';
import { freshUt, migrateUt, type UtState } from './state';
import { fixtureSeason, leagueOverall, leagueRequest, leagueOpponent, startLeague, settleLeague } from './league';
import { clubScore, clubTotals, gamePlan, leadersFor, leaderStats, lineStats, playoffRace, squadReport, wonOnPens } from './league-scout';
import { normalizeLeague, seasonGames, LEAGUE_TEAM_LIMIT } from './league-state';
import { CHEM_BONUS } from './squad';
import { withLeagueForm } from './league-form';
import { applyLeagueTeams } from './league-match';
import { matchGrade } from './scouting';
import { squadFromWire, teamsOf } from './teams';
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

  it('uses today’s lineup for the scout, the AI-only win odds and the actual match', () => {
    const before = ut.league!.active;
    const req = leagueRequest(before)!;
    const s = fixtureSeason(before, 95);
    const rival = leagueOpponent(pool, ut, req, 95)!;
    expect(before.clubOvr).toBe(85);
    expect(rival.rating.ovr).toBe(leagueOverall(s, rival.team, pool));
    expect(rival.rating.ovr).toBeGreaterThan(leagueOpponent(pool, ut, req)!.rating.ovr);
    const sq = squadFromWire(pool, rival.squad);
    const base = teamsOf(SPORT, sq, sq, 'live season grades');
    const live = applyLeagueTeams(base, pool, rival.form, rival.team);
    for (const { player, rc, match, change } of squadReport(pool, s, rival.team)) {
      expect(match).toBe(matchGrade(rc));
      expect(change).toBeGreaterThanOrEqual(0);
      if (SPORT === 'nba') {
        const h = [...live.rivalFive!, ...live.rivalBench!].find(p => p.id === player.cardId)!;
        expect([h.ovr, h.spd, h.pas]).toEqual([match, rc.attrs.SPD, rc.attrs.PAS]);
      } else if (SPORT === 'nfl') {
        const o = live.rivalOffense!,
          d = live.rivalDefense!;
        const f = [o.qb, o.rb, o.te, o.k, ...o.ol, ...o.wr, ...d.dl, ...d.lb, ...d.cb, ...d.s].find(
          p => p.id === player.cardId
        )!;
        expect(f.ovr).toBe(match);
        expect(f.a).toEqual(rc.attrs);
      } else {
        const p = live.soccerCards!.them.find(c => c.pid === rc.line.pid)!;
        expect(p.ovr).toBe(match);
        expect(p.attrs).toEqual(rc.attrs);
      }
    }
    const after = settleLeague(ut, req, { us: 2, them: 1, won: true, clubOvr: 95 }, pool).league!.active;
    expect(after.clubOvr).toBe(95);
    for (const g of after.results) {
      const edge = leagueOverall(s, s.teams[g.h], pool) - leagueOverall(s, s.teams[g.a], pool) + 1.4;
      const odds = 1 / (1 + Math.exp(-edge / 10));
      if (g.h) expect(after.teams[g.h].form).toBeCloseTo((Number(g.h === g.winner) - odds) * 0.75, 8);
      if (g.a) expect(after.teams[g.a].form).toBeCloseTo((Number(g.a === g.winner) + odds - 1) * 0.75, 8);
    }
  });

  it('keeps a warm season copy at least as strong as the starting card', () => {
    const season = ut.league!.active;
    const regressions = [];
    for (const t of season.teams.slice(1)) {
      for (const p of t.players) {
        const card = pool.base.get(p.cardId)!;
        const warm = withLeagueForm(card, 1);
        const cold = withLeagueForm(card, -1);
        if (
          warm.ovr < card.ovr ||
          matchGrade(warm) < matchGrade(card) ||
          cold.ovr > card.ovr ||
          matchGrade(cold) > matchGrade(card) ||
          withLeagueForm(card, 0.1) !== card
        )
          regressions.push(p.cardId);
      }
    }
    expect(regressions).toEqual([]);
  });

  it('preserves a full-strength club including chemistry when reloaded', () => {
    const active = structuredClone(ut.league!.active);
    active.teams[0].base = active.anchor = active.clubOvr = 110 + CHEM_BONUS;
    expect(active.clubOvr).toBe(LEAGUE_TEAM_LIMIT);
    expect(normalizeLeague({ active, history: [] })!.active).toEqual(active);
  });

  it('shows ties and only clinches when even a loss cannot erase the lead', () => {
    const active = structuredClone(ut.league!.active);
    active.round = seasonGames(SPORT) - 1;
    const team = active.teams[0],
      table = active.teams.slice(1);
    const inEight = [team, ...table];
    const outside = [...table, team];
    for (const rival of table) rival.w = 8;
    team.w = 9;
    expect(playoffRace(active, inEight)).toBe('1 win above 9th');
    team.w = 10;
    expect(playoffRace(active, inEight)).toBe('Playoff spot clinched');
    team.w = 8;
    expect(playoffRace(active, inEight)).toBe('In on tiebreak');
    expect(playoffRace(active, outside)).toBe('Outside on tiebreak');
    team.w = 6;
    expect(playoffRace(active, outside)).toBe('Out of playoff race');
  });

  it('reads regulation credits, away shootouts and ties on the club side after reload', () => {
    const inputs = {
      nba: { us: 8, ends: ['2', 'A', '3', 'TO', ...Array(12).fill('X')], totals: [2, 1, 1] },
      nfl: { us: 10, ends: ['TD', 'FG', 'INT', 'PUNT'], totals: [1, 1, 1] },
      soccer: { us: 1, ends: ['G', 'S', 'L', 'B', 'O', 'L', 'W'], totals: [1, 2, 1] }
    }[SPORT];
    const { us, ends, totals } = inputs;
    const home = settleLeague(
      ut,
      leagueRequest(ut.league!.active)!,
      { us, them: 0, won: true, clubEnds: ends },
      pool
    );
    const req = leagueRequest(home.league!.active)!;
    const game = {
      league: req,
      matchId: 'away',
      us,
      them: us,
      won: false,
      clubEnds: ends,
      seasonPool: pool,
      pens: { us: 3, them: 4 },
      online: false,
      rung: null,
      played: [],
      week: '2026-10-26',
      day: '2026-10-31',
      packId: 'round2',
      at: 400,
      how: 'played' as const
    };
    const settled = settle(home, game);
    const loaded = migrateUt(JSON.parse(JSON.stringify(settled.ut))).league!;
    expect(loaded).toEqual(settled.ut.league);
    const active = loaded.active,
      g = active.results.find(x => x.key === req.game)!;
    expect(g.a).toBe(0);
    expect([active.teams[0].w, active.teams[0].l, active.teams[0].pf, active.teams[0].pa]).toEqual([
      1,
      1,
      us * 2,
      us
    ]);
    expect(g.clubStats).toEqual(totals);
    const sums = clubTotals(active);
    expect(sums.games).toEqual(2);
    expect(sums.entries.map(x => x.value)).toEqual(totals.map(n => 2 * n));
    expect(clubScore(SPORT, g)).toContain(SPORT === 'soccer' ? '3–4 pens' : 'Tiebreak');
    if (SPORT === 'soccer') {
      expect(g.shootout).toEqual({ home: 4, away: 3 });
      expect(wonOnPens(SPORT, g)).toBe(true);
      const level = { ...g, shootout: { home: 18, away: 18 } };
      expect(wonOnPens(SPORT, level)).toBe(false);
      expect(clubScore(SPORT, level)).toContain('18–18 pens, tiebreak');
    } else expect(g.shootout).toBeUndefined();
    expect(settle(settled.ut, game).ut).toBe(settled.ut);
    const quit = settle(home, { ...game, them: us + 3, quit: true });
    const loss = quit.ut.league!.active.results.find(x => x.key === req.game)!;
    expect([quit.coins, quit.xp]).toEqual([0, 0]);
    expect(loss.forfeit).toBe(true);
    expect(loss.clubStats).toBeUndefined();
    expect(quit.ut.league!.active.teams[loss.h].players).toEqual(home.league!.active.teams[loss.h].players);
    expect(quit.ut.league!.active.teams[loss.h].pf).toBe(home.league!.active.teams[loss.h].pf + us + 3);
    expect(migrateUt(quit.ut).league).toEqual(quit.ut.league);
    expect(clubScore(SPORT, loss)).toContain('Forfeit');
    g.shootout = { home: 99, away: 8 };
    g.clubStats = [-1, 2, 3];
    const safe = normalizeLeague(loaded)!.active;
    expect(safe.results.find(x => x.key === req.game)!.shootout).toBeUndefined();
    expect(clubTotals(safe).games).toBe(1);
    expect(safe.teams[0]).toEqual(active.teams[0]);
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

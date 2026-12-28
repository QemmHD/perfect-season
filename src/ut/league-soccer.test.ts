// Codex (OpenAI), Astra. The soccer pool is loaded only in the soccer run.
import { beforeAll, describe, expect, it } from 'vitest';
import { SOCCER_TEAMS } from '../data/teams';
import { rng } from '../engine/rng';
import { SPORT } from '../engine/sport';
import { cardSquad } from '../game/soccer2/arcade';
import { elevenOf, gkReaction, shotSpeed, squadOvr } from '../game/soccer2/ratings';
import { LEVELS, type Level } from './battles';
import {
  leagueOpponent,
  leagueOverall,
  leagueRequest,
  leagueSchedule,
  leagueStandings,
  leagueSummary,
  seasonGames,
  settleLeague,
  startLeague
} from './league';
import { applyLeagueTeams } from './league-match';
import { soccerBox, soccerScore } from './league-soccer';
import { normalizeLeague, SOCCER_GOAL_LIMIT } from './league-state';
import { getPool, type Pool } from './pool';
import {
  CHEM_BONUS,
  FORMATIONS,
  SOCCER_FORMATIONS,
  setSoccerFormation,
  soccerFormationNow
} from './squad';
import { freshUt, migrateUt, type UtState } from './state';
import { squadFromWire, teamsOf } from './teams';

describe.runIf(SPORT === 'soccer')('soccer Club Season', () => {
  let pool: Pool;
  let initial: UtState;
  const name = 'Río de la Plata Athletic Football Club';
  const start = (level: Level = 'pro') =>
    startLeague(freshUt(), pool, 'sample', 500, 78, level, 'RMA', name);
  const advance = (ut: UtState, won: boolean, us = 2, them = 2) =>
    settleLeague(ut, leagueRequest(ut.league!.active)!, { us, them, won });

  beforeAll(async () => {
    pool = await getPool();
    initial = start();
  }, 60000);

  it('plays every opponent once at each ground, with no long venue streaks', () => {
    const rounds = leagueSchedule('soccer');
    expect(rounds).toHaveLength(38);
    expect(seasonGames('soccer')).toBe(38);
    const pairs = rounds.flat().map(([h, a]) => h + '/' + a);
    expect(new Set(pairs).size).toBe(380);
    for (const round of rounds) {
      expect(round).toHaveLength(10);
      expect(new Set(round.flat()).size).toBe(20);
    }
    for (let club = 0; club < 20; club++) {
      const home = rounds.map((r) => r.some(([h]) => h === club));
      expect(home.filter(Boolean)).toHaveLength(19);
      for (let i = 0; i < 19; i++) expect(home[i + 19]).toBe(!home[i]);
      expect(home.map(Number).join('')).not.toMatch(/0000|1111/);
    }
  });

  it('draws 19 distinct real clubs, each with legal cards from that club', () => {
    const { teams } = initial.league!.active;
    expect(start().league).toEqual(initial.league);
    expect(teams[0]).toMatchObject({ abbr: 'RMA', name });
    expect(new Set(teams.map((t) => t.abbr)).size).toBe(20);
    for (const t of teams.slice(1)) {
      expect(SOCCER_TEAMS.find((c) => c.abbr === t.abbr)?.name).toBe(t.name);
      const slots = SOCCER_FORMATIONS[t.formation!];
      expect(t.players.map((p) => p.slot)).toEqual(slots.map((s) => s.id));
      const cards = t.players.map((p) => pool.byId.get(p.cardId)!);
      expect(new Set(cards.map((c) => c.pid)).size).toBe(11);
      expect(cards.every((c, i) =>
        c.fr === t.abbr && c.pos.includes(slots[i].pos!)
      )).toBe(true);
    }
    const ut = freshUt();
    expect(startLeague(ut, { ...pool, base: new Map() }, 'empty', 0, 80, 'pro')).toBe(ut);
    expect(startLeague(initial, pool, 'reset', 0, 80, 'legend')).toBe(initial);
  });

  it('keeps the saved opposition independent of all four user formations', () => {
    const previous = soccerFormationNow();
    const season = initial.league!.active;
    try {
      for (const shape of FORMATIONS) {
        setSoccerFormation(shape);
        const seen = new Set<string>();
        for (let round = 0; round < 19; round++) {
          const active = { ...season, round };
          const ut = { ...initial, league: { ...initial.league!, active } };
          const o = leagueOpponent(pool, ut, leagueRequest(active)!)!;
          expect(o.rating).toMatchObject({ complete: true, filled: 11, chem: 100 });
          expect(o.rating.ovr).toBe(leagueOverall(active, o.team));
          expect(o.rating.ovr).toBe(leagueOverall(active, o.team, pool));
          expect(soccerFormationNow()).toBe(shape);
          seen.add(o.team.formation!);
        }
        expect(seen.size).toBe(2);
      }
    } finally {
      setSoccerFormation(previous);
    }
  });

  it('changes all eleven rival cards on the pitch without changing your cards or the pool', () => {
    const s = initial.league!.active;
    const request = leagueRequest(s)!;
    const o = leagueOpponent(pool, initial, request)!;
    const cards = squadFromWire(pool, o.squad);
    const match = teamsOf('soccer', cards, cards, 'same XI');
    const original = match.soccerCards!;
    const before = JSON.stringify(original);
    const info = { name: o.team.name, abbr: o.team.abbr, c1: '#123', c2: '#abc' };
    const live = (adaptive: number) => {
      const ut = JSON.parse(JSON.stringify(initial)) as UtState;
      ut.league!.active.adaptive = adaptive;
      ut.league!.active.teams[o.team.id].levelOffset = 0;
      const rival = leagueOpponent(pool, ut, request)!;
      const pitch = applyLeagueTeams(match, pool, rival.form, rival.team).soccerCards!;
      expect(pitch.us).toBe(original.us);
      const team = cardSquad(pitch.them, info);
      expect(Math.round(squadOvr(team) + CHEM_BONUS)).toBe(rival.rating.ovr);
      for (const p of rival.team.players) {
        const base = pool.base.get(p.cardId)!;
        const c = pitch.them.find((x) => x.pid === base.line.pid)!;
        expect(c.ovr).toBe(p.base + adaptive);
        expect(base.ovr).toBe(p.base);
        for (const [key, v] of Object.entries(base.attrs)) {
          expect(c.attrs[key]).toBe(Math.max(1, v + adaptive));
          expect(original.them.find((x) => x.pid === c.pid)!.attrs[key]).toBe(v);
        }
      }
      return team;
    };
    const cold = live(-3), hot = live(3);
    expect(elevenOf(hot)).toHaveLength(11);
    expect(gkReaction(hot.gk)).toBeLessThan(gkReaction(cold.gk));
    expect(shotSpeed(hot.fwd[1])).toBeGreaterThan(shotSpeed(cold.fwd[1]));
    expect(JSON.stringify(original)).toBe(before);
  });

  it('keeps versatile rivals in their booked roles in open play', () => {
    for (let round = 0; round < 19; round++) {
      const active = { ...initial.league!.active, round };
      const ut = { ...initial, league: { ...initial.league!, active } };
      const o = leagueOpponent(pool, ut, leagueRequest(active)!)!;
      const xi = squadFromWire(pool, o.squad);
      const match = teamsOf('soccer', xi, xi, 'slot assignments');
      const pitch = applyLeagueTeams(match, pool, o.form, o.team).soccerCards!;
      const slots = SOCCER_FORMATIONS[o.team.formation!];
      const side = cardSquad(pitch.them, { ...o.team, c1: '#000', c2: '#fff' });
      expect(side.shape?.formation).toBe(o.team.formation);
      for (const p of o.team.players) {
        const card = pool.byId.get(p.cardId)!;
        const player = pitch.them.find((x) => x.pid === card.pid)!;
        expect(player.slot).toBe(p.slot);
        expect(player.pos).toEqual(card.pos);
        const active = side.shape!.slots[p.slot];
        expect(active.id).toBe(card.pid + ':' + card.season + ':' + card.fr);
        expect(active.pos).toBe(slots.find((x) => x.id === p.slot)!.pos);
        expect(pitch.us.find((x) => x.pid === card.pid)!.pos).toEqual(card.pos);
      }
      expect(side.gk.pos).toBe('GK');
      expect(side.def.map((p) => p.pos)).toEqual(['FB', 'CB', 'CB', 'FB']);
      expect(side.fwd.map((p) => p.pos)).toEqual(['W', 'ST', 'W']);
      expect(side.mid[1].pos).toBe('DM');
      expect(side.mid.every((p) => ['AM', 'CM', 'DM'].includes(p.pos))).toBe(true);
    }
  });

  it('raises the opposition with difficulty and adapts between matches', () => {
    const levels = LEVELS.map((level) => {
      const ut = start(level), s = ut.league!.active;
      const o = leagueOpponent(pool, ut, leagueRequest(s)!)!;
      const sum = s.teams.slice(1).reduce((n, t) => n + leagueOverall(s, t), 0);
      return [o.skill, o.def, sum];
    });
    for (let i = 1; i < levels.length; i++) {
      expect(levels[i].every((v, j) => v > levels[i - 1][j])).toBe(true);
    }
    const win = advance(initial, true, 4, 1).league!.active;
    const loss = advance(initial, false, 1, 4).league!.active;
    expect(win.adaptive).toBeGreaterThan(0);
    expect(loss.adaptive).toBeLessThan(0);
    const rival = win.results.find((g) => !g.h || !g.a)!;
    const id = rival.h || rival.a;
    expect(win.teams[id].form).toBeLessThan(loss.teams[id].form);
    expect(win.teams[id].players.some((p) => p.form !== 0)).toBe(true);
  });

  it('rewards performance without a built-in run of form for forwards', () => {
    const random = rng(554808);
    let st = 0,
      gk = 0,
      n = 0;
    const striker = [0, 0, 0],
      keeper = [0, 0, 0],
      scoredGames = [0, 0, 0],
      concededGames = [0, 0, 0];
    for (let repeat = 0; repeat < 3; repeat++) {
      for (const original of initial.league!.active.teams.slice(1)) {
        const team = structuredClone(original);
        const forward = team.players.find(p => p.slot === 'ST')!;
        const goalie = team.players.find(p => p.slot === 'GK')!;
        for (let round = 0; round < 38; round++) {
          const goals = soccerScore(0, random),
            against = soccerScore(0, random);
          const won = goals > against || (goals === against && random() < 0.5);
          const before = forward.stats.goals!;
          const oldSt = forward.form * 0.9,
            oldGk = goalie.form * 0.9;
          soccerBox(team, goals, against, won, random);
          const scored = Math.min(2, forward.stats.goals! - before),
            lost = Math.min(2, against);
          striker[scored] += forward.form - oldSt;
          keeper[lost] += goalie.form - oldGk;
          scoredGames[scored]++;
          concededGames[lost]++;
        }
        st += forward.form;
        gk += goalie.form;
        n++;
      }
    }
    expect(Math.abs(st / n)).toBeLessThan(0.5);
    expect(Math.abs(gk / n)).toBeLessThan(0.5);
    for (const i of [1, 2]) {
      expect(striker[i] / scoredGames[i]).toBeGreaterThan(striker[i - 1] / scoredGames[i - 1]);
      expect(keeper[i] / concededGames[i]).toBeLessThan(keeper[i - 1] / concededGames[i - 1]);
    }
  });

  it('records penalties at the actual score and rejects impossible or stale results', () => {
    const request = leagueRequest(initial.league!.active)!;
    for (const won of [true, false]) {
      const ut = advance(initial, won, 0, 0);
      const s = ut.league!.active;
      const g = s.results.find((x) => x.key === request.game)!;
      expect([g.hs, g.as, g.winner === 0]).toEqual([0, 0, won]);
      expect(s.teams[0]).toMatchObject({ w: Number(won), l: Number(!won), pf: 0, pa: 0 });
      const keeper = s.teams[g.h || g.a].players.find((p) => p.slot === 'GK')!;
      expect(keeper.stats.cleanSheets).toBe(1);
      expect(settleLeague(ut, request, { us: 0, them: 0, won })).toBe(ut);
    }
    expect(SOCCER_GOAL_LIMIT).toBe(7);
    expect(advance(initial, true, 7, 0)).not.toBe(initial);
    expect(advance(initial, true, 8, 0)).toBe(initial);
    expect(advance(initial, false, 0, 8)).toBe(initial);
    expect(advance(initial, false, 4, 2)).toBe(initial);
    expect(advance(initial, true, 2.5, 2)).toBe(initial);
  });

  it('persists the exact XI, credits, form, numbered cards and duplicates midseason', () => {
    const ut = advance(initial, false, 0, 3);
    const id = ut.league!.active.teams[1].players[0].cardId;
    ut.formation = '3-5-2';
    ut.owned = [
      { uid: 'kept', cardId: id, level: 4, xp: 31, at: 1,
        mint: { serial: 8, totalAtPull: 20, requestId: 'pulled', namespace: 'test' } },
      { uid: 'dup', cardId: id, level: 1, xp: 0, at: 2 }
    ];
    ut.duplicateStorage = ['dup'];
    ut.squad = { GK: 'kept' };
    ut.packs = [{ id: 'saved', kind: 'gold', at: 2 }];
    const loaded = migrateUt(JSON.parse(JSON.stringify(ut)));
    expect(loaded.league).toEqual(ut.league);
    expect(loaded.owned).toEqual(ut.owned);
    expect(loaded.duplicateStorage).toEqual(ut.duplicateStorage);
    expect(loaded.packs).toEqual(ut.packs);
    expect(loaded.squad).toEqual(ut.squad);
    expect(loaded.formation).toBe('3-5-2');
    expect(advance(loaded, true).league).toEqual(advance(ut, true).league);
    const broken = JSON.parse(JSON.stringify(ut)) as UtState;
    broken.league!.active.teams[1].players.pop();
    expect(migrateUt(broken).league).toBeUndefined();
    expect(migrateUt(broken).owned).toEqual(ut.owned);
  });

  it('plays 380 regular results, balances AI credits and awards one title in seven knockout games', () => {
    let ut = initial;
    for (let i = 0; i < 38; i++) ut = advance(ut, true);
    const season = ut.league!.active;
    expect(season.results).toHaveLength(380);
    expect(season.phase).toBe('playoffs');
    expect(season.seeds).toEqual(leagueStandings(season).slice(0, 8).map((t) => t.id));
    expect(season.teams[0]).toMatchObject({ w: 38, l: 0, pf: 76, pa: 76 });
    expect(season.teams.reduce((n, t) => n + t.w, 0)).toBe(380);
    expect(season.teams.reduce((n, t) => n + t.pf - t.pa, 0)).toBe(0);
    expect(season.adaptive).toBeLessThanOrEqual(5);
    expect(season.results.every((g) =>
      g.hs <= 7 && g.as <= 7 && (g.hs === g.as || (g.hs > g.as) === (g.winner === g.h))
    )).toBe(true);
    for (const t of season.teams.slice(1)) {
      expect(t.w + t.l).toBe(38);
      expect(t.players.every((p) => p.stats.games === 38 && Math.abs(p.form) <= 6)).toBe(true);
      expect(t.players.reduce((n, p) => n + p.stats.goals!, 0)).toBe(t.pf);
      expect(t.players.reduce((n, p) => n + p.stats.assists, 0)).toBeLessThanOrEqual(t.pf);
      const clean = season.results.filter((g) =>
        (g.h === t.id && !g.as) || (g.a === t.id && !g.hs)
      ).length;
      for (const p of t.players) expect(p.stats.cleanSheets).toBe(p.slot === 'GK' ? clean : 0);
    }
    for (const n of [4, 2, 1]) {
      expect(ut.league!.active.bracket).toHaveLength(n);
      ut = advance(migrateUt(JSON.parse(JSON.stringify(ut))), true, 0, 0);
    }
    const complete = ut.league!.active;
    expect(complete.phase).toBe('complete');
    expect(complete.champion).toBe(0);
    expect(new Set(complete.results.map((g) => g.key)).size).toBe(387);
    expect(leagueRequest(complete)).toBeNull();
    expect(normalizeLeague(ut.league)).toEqual(ut.league);
    const next = startLeague(ut, pool, 'next', 12, 80, 'allstar');
    expect(next.league!.history).toEqual([leagueSummary(complete)]);
    expect(next.league!.history[0]).toMatchObject({ title: true, champion: name, rank: 1 });
    expect(next.league!.active.number).toBe(2);
  });

  it('finishes the remaining bracket even when the player misses qualification', () => {
    let ut = initial;
    for (let i = 0; i < 38; i++) ut = advance(ut, false, 1, 2);
    const s = ut.league!.active;
    expect(s.phase).toBe('complete');
    expect(s.results).toHaveLength(387);
    expect(s.teams[0].l).toBe(38);
    expect(s.seeds).not.toContain(0);
    expect(s.seeds).toContain(s.champion);
    expect(leagueSummary(s).title).toBe(false);
  });
});

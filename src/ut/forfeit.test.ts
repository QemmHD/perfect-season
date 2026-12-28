/// <reference types="vite/client" />
// nba-2 review fix: a game quit from the pause sheet is a loss that pays nothing. Before, it settled as
// an ordinary played loss: +30 coins, card XP and 80 season points for a 3-second quit at tip-off.
import { describe, expect, it } from 'vitest';
import { SPORT } from '../engine/sport';
import { settleInputs, wireOf, type Progress } from '../game/progress';
import { abandonOnline, COINS_LOSS, COINS_WIN, quitByUs, settle, XP_PER_GAME } from './play';
import { hqOf } from './progression';
import { rivalsMatch } from './rivals';
import matchHost from './Match.tsx?raw';
import { freshUt } from './state';

const base = {
  won: false,
  us: 0,
  them: 11,
  online: false,
  rung: null,
  played: [],
  week: '2026-W46',
  day: '2026-11-16',
  packId: 'p1',
  at: 5,
  matchId: 'ut-ai:quit-1',
  how: 'played' as const,
};

describe('a quit pays nothing (forfeit)', () => {
  it('Squad Battles: no coins, XP or season points, no paid game used; the loss is recorded once', () => {
    const u = freshUt();
    const played = settle(u, base);
    expect(played.coins).toBe(COINS_LOSS);
    expect(played.seasonXP).toBeGreaterThan(0);
    const q = settle(u, { ...base, forfeit: true });
    expect(q.coins).toBe(0);
    expect(q.xp).toBe(0);
    expect(q.seasonXP).toBe(0);
    expect(q.ups).toEqual([]);
    expect(q.pack).toBeNull();
    expect(q.ut.record.l).toBe(u.record.l + 1);
    expect(q.ut.record.w).toBe(u.record.w);
    expect(q.ut.paid.n).toBe(u.paid.day === base.day ? u.paid.n : 0);
    expect(q.ut.settled).toContain(base.matchId);
    // exactly once
    const again = settle(q.ut, { ...base, forfeit: true });
    expect(again.ut).toBe(q.ut);
  });
  it('a forfeit can never be a win', () => {
    const u = freshUt();
    const r = settle(u, { ...base, won: true, us: 12, them: 3, forfeit: true });
    expect(r.ut).toBe(u);
    expect(r.coins).toBe(0);
  });
  it('a Cup game quit: the round is lost and the run moves on, with no wallet or XP change', () => {
    const u = {
      ...freshUt(),
      cup: {
        active: { id: 'run', kind: 'open' as const, week: '2026-W46', sport: SPORT, level: 'pro' as const, anchor: 70, at: 1, round: 0, results: [], done: false },
        history: [],
        claims: [],
        trophies: { open: 0, silver: 0, chemistry: 0 },
      },
    };
    // the quit's scores as Arcade now reports them: them is at least us + 1
    const r = settle(u, { ...base, us: 14, them: 15, matchId: 'cup-quit', cup: { runId: 'run', round: 0 }, forfeit: true });
    expect(r.ut).not.toBe(u);
    expect(r.coins).toBe(0);
    expect(r.xp).toBe(0);
    expect(r.seasonXP).toBe(0);
    expect(r.ut.record.l).toBe(u.record.l + 1);
    expect(r.ut.cup?.active?.done ?? r.ut.cup?.history.length).toBeTruthy();
  });
});

describe('online soccer in Ultimate Team', () => {
  const club = () => ({
    ...freshUt(),
    owned: [{ uid: 'one', cardId: 'soccer:one', at: 1, level: 1, xp: 5 }],
    paid: { day: base.day, n: 2 },
    rivals: rivalsMatch(undefined, base.week, 'previous', true),
  });
  const conceded: Progress = {
    score: 2, drive: 7, done: true, ends: ['G', 'G', 'FF', 'FF', 'FF', 'FF', 'FF'], forfeit: true,
  };
  const playing: Progress = { score: 0, drive: 1, done: false, ends: ['S'] };
  const match = (mine: Progress, rivalLive: Progress | null) => {
    const { final, ff } = settleInputs({
      mine, rivalLive, online: true, watchFF: true, soccer: true, forfeit: null,
    });
    const [us, them] = final!;
    return {
      ...base, online: true, matchId: 'head-to-head', played: ['one'],
      won: ff ? ff === 'them' : us.score > them.score,
      us: us.score, them: them.score, quit: quitByUs(ff),
    };
  };

  it('routes the same quit decision to activity, settlement, Evolution and the result in the match host', () => {
    expect(matchHost).toContain('const quit = quitByUs(ff, soloQuit)');
    expect(matchHost).toContain("bankActivity('ut:' + req.id, quit ? 'forfeit' : 'complete')");
    expect(matchHost).toMatch(/const input = \{[^;]*\bquit,\s*\};\s*const shown = settle\(ut, input\)/);
    expect(matchHost).toContain('const evo = quit ? r.ut : recordEvoMatch');
    expect(matchHost).toContain('forfeit: input.quit');
  });

  it('conceding while ahead records a single unpaid loss even before the rival reports a score', () => {
    const before = club();
    const input = match(conceded, null);
    expect(input).toMatchObject({ us: 0, them: 3, won: false, quit: true });
    const result = settle(before, input);
    expect(result).toMatchObject({ coins: 0, xp: 0, seasonXP: 0, pack: null, ups: [] });
    expect(result.ut.record).toEqual({ w: 0, l: 0, h2hW: 0, h2hL: 1 });
    expect(result.ut.rivals).toMatchObject({ w: 1, l: 1, points: before.rivals.points - 12 });
    expect(result.ut.paid).toEqual(before.paid);
    expect(result.ut.owned).toEqual(before.owned);
    expect(hqOf(result.ut)).toEqual(hqOf(before));
    expect(settle(result.ut, match(conceded, playing)).ut).toBe(result.ut);
  });

  it('the other phone sees the FF ends and keeps a paid win', () => {
    const input = match(playing, wireOf(conceded));
    expect(input).toMatchObject({ us: 3, them: 0, won: true, quit: false });
    const result = settle(club(), input);
    expect(result.coins).toBe(COINS_WIN);
    expect(result.ut.record).toEqual({ w: 0, l: 0, h2hW: 1, h2hL: 0 });
    expect(result.ut.paid.n).toBe(3);
    expect(result.seasonXP).toBeGreaterThan(0);
  });

  it('accepting a loss for a missing score has no payout or replay, and cannot overwrite a settled game', () => {
    const before = club();
    const input = match(playing, wireOf(conceded));
    const result = abandonOnline(before, input);
    expect(result.record).toEqual({ w: 0, l: 0, h2hW: 0, h2hL: 1 });
    expect(result.rivals).toMatchObject({ w: 1, l: 1, points: before.rivals.points - 12 });
    expect(result.paid).toEqual(before.paid);
    expect(hqOf(result)).toEqual(hqOf(before));
    expect(result.owned).toEqual(before.owned);
    expect(abandonOnline(result, input)).toBe(result);
    expect(settle(result, input).ut).toBe(result);
    const paidWin = settle(before, input).ut;
    expect(abandonOnline(paidWin, input)).toBe(paidWin);
  });

  it('finishing a 0–3 loss is paid, and the solo quit flag still works', () => {
    const lost: Progress = { score: 0, drive: 7, done: true, ends: Array(7).fill('S') };
    const won = { ...lost, score: 3, ends: ['G', 'G', 'G', 'S', 'S', 'S', 'S'] };
    const result = settle(club(), match(lost, won));
    expect(result).toMatchObject({ coins: COINS_LOSS, xp: XP_PER_GAME });
    expect(result.ut.paid.n).toBe(3);
    expect(hqOf(result.ut).days[base.day].games).toBe(1);
    expect(quitByUs(undefined, true)).toBe(true);
    expect(quitByUs()).toBe(false);
  });
});

# Match settlement and recovery

## Ultimate Team concessions

Codex (OpenAI), 2026-12-28. Maintenance notes for Claude and other contributors.

Arcade reports a solo quit through `onQuit`. Soccer's online concession takes a different route. `src/game/progress.ts` reads the explicit FF attack ends, applies the awarded score and identifies the conceding side. `onFinish` passes that side to `src/ut/Match.tsx`. The host had used this information for the winner and playtime only. A player conceding a ranked game could still receive the ordinary loss payout, a paid slot debit and progress toward objectives or an Evolution.

`quitByUs` in `src/ut/play.ts` combines both explicit signals once, before the host settles the game. A local concession records one loss in head-to-head and Rivals with the usual loss of ranking points. It pays no coins, XP or Season Points, consumes no paid slot and earns no Evolution or objective progress. The other phone still earns its normal win. A played loss still pays normally. A missing score, interruption or unplayed game supplies no concession signal on its own.

The update changes no queue key, network field, save schema or past result. The test uses the same score and FF conversion as Arcade, including the case where the conceding player had a 2–0 lead. A second result with the same match ID cannot apply the loss again. The tests use local fixtures and make no live match or leaderboard requests.

Run these checks at the repository root.

```sh
VITEST_MAX_WORKERS=1 PS_SPORT=soccer node_modules/.bin/vitest run --maxWorkers=1 src/ut/forfeit.test.ts src/game/soccer2/forfeit.test.ts src/game/soccer2/quit-settle.test.ts src/game/stops/series.test.ts
VITEST_MAX_WORKERS=1 PS_SPORT=nba node_modules/.bin/vitest run --maxWorkers=1 src/ut/forfeit.test.ts
VITEST_MAX_WORKERS=1 PS_SPORT=nfl node_modules/.bin/vitest run --maxWorkers=1 src/ut/forfeit.test.ts
```

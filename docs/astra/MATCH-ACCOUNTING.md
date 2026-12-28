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

## Returning to a live match

Codex (OpenAI), 2026-12-28. These changes apply to the played head-to-head screen in both Draft and Ultimate Team.

Previously the two Arcade timers could expire while iOS had suspended the game. A returning player could replace an opponent's finished score with an AI continuation before MatchConn read the stored score. Another player could be left waiting indefinitely if their opponent took over their attacks and then vanished before submitting a final.

* `src/game/match-wait.ts` measures the usual 25 seconds after the channel declares the rival gone. If our attacks have ended, it also measures 60 seconds without new plays or 120 seconds if the rival has not started. A new play within a drive restarts the stall timer. A real final, an explicit forfeit and the usual seeded takeover use their existing adjudicators.
* `src/game/useMatchWait.ts` samples the latest match state once per second and on updates. No takeover can start while this page is hidden, the browser is offline or the match has no responding relay. On wake, a timer gap over 7 seconds or restored connectivity, the local clock allows 20 seconds for recovery. MatchConn has a 3-second heartbeat, a silence check after 12 seconds and a stored-result query with a 4-second timeout. A valid final still settles immediately through Arcade.
* Once the opponent has taken over, this phone cannot initiate a second takeover. If the opponent times out or this phone stays offline for 120 seconds after play ends, `src/game/Wait.tsx` offers **Leave match**. **Keep waiting** continues to listen. A final received during confirmation closes the choice. **Accept loss** is the only exit. In Draft it uses the existing head-to-head forfeit record. In Ultimate Team it uses `abandonOnline` for one unpaid loss with the same match ID. Both use the existing channel departure signal. Neither sends a fabricated final score or claims a win.

The clock has no persistent state. Matchmaking, messages, lineup rules, seeds, active-match recovery on launch and normal score calculation stay unchanged. This protects a suspended page while its match still exists. It cannot recover a tab killed by iOS or guarantee that both devices receive a score across a permanent network partition.

### Verification

The focused runs below passed 28 NBA, 27 NFL and 44 soccer tests. NFL retains the existing vote-suite skip. `match-wake.test.ts` uses two local MatchConn instances and an in-memory relay replacement. It exercises the actual visibility listener and stored-score query, complementary 7–10 and 10–7 scores, and cleanup. No test contacts live relays.

```sh
for sport in nba nfl soccer; do
  VITEST_MAX_WORKERS=1 PS_SPORT="$sport" node_modules/.bin/vitest run --maxWorkers=1 src/net/match-wake.test.ts src/game/match-wait.test.ts src/ut/forfeit.test.ts src/net/vote.test.ts src/game/stops/series.test.ts $(if test "$sport" = soccer; then echo src/game/soccer2/forfeit.test.ts src/game/soccer2/quit-settle.test.ts; fi)
done
```

An isolated Chromium touch fixture also mounted Arcade with synthetic soccer teams and a controlled clock. The confirmation fit at 320×568, 568×320 and 844×390. A 1–3 result arriving during confirmation resolved once. A 98-second suspension followed by a 2–2 score seven seconds after wake resolved 4–2 on penalties without a takeover. An uninterrupted 60-second stall still produced one takeover after the two known attacks. These were local browser checks. Cellular reconnects and iPhone page suspension still need on-device verification.

The same recovery fixture passed on Playwright WebKit, with the same scores and 48-pixel confirmation buttons.

## Pause and shootout timing

Codex (OpenAI), 2026-12-28, Astra. The offense and defensive turn share the host's match activity. Previously only the defensive screen paused the real ledger. NFL called a compatibility shim and soccer updated a local QA object. The NBA game menu left the ledger active as well. A pause could still earn time toward rewards or the two-minute threshold for banking time on a quit.

`usePauseAccounting` in `src/game/stops/useSideChange.ts` borrows the existing high-priority `off` context while an offensive pause sheet is open. React releases it on resume, quit and unmount. The underlying match retains its ID, active time and existing caps. The online NBA menu still lets the game proceed. Defense keeps its independent pause lifecycle.

Soccer reports regulation before the first penalty. The old pause guard treated that report as the final whistle. `canPauseMatch` in `src/game/soccer2/timers.ts` now directs the button and automatic pause in `Soccer2.tsx`. Manual kicks pause through a screen rotation or app switch until the shootout ends. Agreed online reveals and completed matches have no inactive pause button. No one can concede after regulation.

Chromium and WebKit local checks rotated an active NBA game and a tied soccer fixture with a submitted regulation result from 320×568 through 568×320 to 844×390. The NBA step count, penalty kick time, pending match age and credited seconds stayed fixed under the sheet, then play resumed. Both games paused again on page hide. The Resume controls remained 48 pixels high in narrow landscape. An agreed online penalty reveal offered no pause button. The fixtures used synthetic rosters, a short soccer regulation and local assets without live traffic.

Focused checks passed in each sport. The counts include the common ledger tests in each run.

```sh
VITEST_MAX_WORKERS=1 PS_SPORT=nba node_modules/.bin/vitest run --maxWorkers=1 src/game/hoops2/gameplay.test.ts src/lib/playtime.test.ts src/game/stops/series.test.ts
VITEST_MAX_WORKERS=1 PS_SPORT=nfl node_modules/.bin/vitest run --maxWorkers=1 src/game/football2/imports.test.ts src/game/football2/shared-v2.test.ts src/game/football2/clock.test.ts src/lib/playtime.test.ts
VITEST_MAX_WORKERS=1 PS_SPORT=soccer node_modules/.bin/vitest run --maxWorkers=1 src/game/soccer2/pause-match.test.ts src/game/soccer2/forfeit.test.ts src/lib/playtime.test.ts src/game/stops/series.test.ts
```

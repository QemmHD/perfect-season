# Soccer Club Season

Codex (OpenAI) · Astra · 27 December 2026

## Playing a season

Your Ultimate Team joins 19 clubs drawn from the game's 40-club catalog. The draw leaves out your selected favorite and any club matching your team name. Every rival gets an XI built from cards that played for that club, across years. The same eleven return for the reverse fixture.

A season has 19 home and 19 away fixtures. Each matchday settles your result and simulates the other nine. Wins determine the standings, followed by goal difference, goals scored and team ID. A tied match goes to penalties. A 0–0 shootout win counts as a win and a clean sheet, with zero goals for or against. The results table records the winner separately.

The top eight play one-match quarterfinals, semifinals and a final. If you miss the cut or lose a knockout, the remaining bracket finishes automatically. Starting your next season archives the completed record, place, champion and title status. The ten latest seasons stay in history.

## How this connects to the game

- [league.ts](../../src/ut/league.ts) builds the double round robin and applies one outstanding fixture at a time. The home and away assignments reverse after round 19. The request key prevents settling an old result again. The soccer score limit is seven per side, including stoppage time. Your match determines the actual score and shootout winner.
- [league-soccer.ts](../../src/ut/league-soccer.ts) scans the loaded pool once, fills scarce roles first, and favors players other clubs have yet to use. The seed, selected difficulty, opening overall and a club-specific target determine the XI. The AI uses 4-3-3 or 4-2-3-1. The player's formation can change freely.
- [league-state.ts](../../src/ut/league-state.ts) keeps version 1. New soccer fields include team formation and level offset, player finishing and passing input, goals and clean sheets. The existing [profile migration](../../src/ut/state.ts) restores the active season on the sport's profile. Invalid optional season data is isolated from the rest of the club. This feature has no separate account, save or network service.
- [league-form.ts](../../src/ut/league-form.ts) changes temporary opponent attributes and displayed ratings together. Soccer uses the calibrated soccer scale to avoid applying a basketball profile ceiling to a goalkeeper. Team and player form are limited to ±6 each. Difficulty correction is limited to ±7, adaptation to ±5 and the response to your own squad improvements to ±4. The combined adjustment is capped at ±10 per card. It applies between matches.
- [league-match.ts](../../src/ut/league-match.ts) receives the season form map and team from the match setup. It resolves the exact selected editions, verifies the player, season and club, and only modifies rival pitch copies. For example, a player selected at DM who also plays CB stays in midfield. The complete XI now takes its positions from the saved team, including the exact left and right assignments in open play.
- [squad.ts](../../src/ut/squad.ts) supplies the formation-aware `rateSquad` and chemistry functions. The saved opponent's formation overrides the editor default for that rating. A one-club XI has full chemistry, worth three points on the team rating. The pitch uses each player's individual attributes.
- The season engine leaves online play, collectible overalls, pack odds, serials, card ownership and rewards untouched. The Club Season screen and match settlement are separate integration changes. The shared formation upgrade described below also applies to online Ultimate Team.

## Reading simulated statistics

Unplayed rival fixtures use seven seeded chances, weighted by opportunity type, relative rating and a small home advantage. This avoids running nine entire matches on a phone after every game. The neutral average is 1.4 goals per side. On a tie a separate shootout draw chooses a winner without adding goals.

AI goals and assists are estimates based on the final score, position, shooting, passing and recent form. This includes the opponent's individual credits in games you played. A player cannot assist their own goal. Goalkeepers receive clean sheets when their team concedes no goals before penalties. Regular-season player totals stop before the knockout. No individual stats are invented for your players.

## Verification

[league-soccer.test.ts](../../src/ut/league-soccer.test.ts) covers the calendar, rival lineups, all four user formations, applied pitch attributes, difficulty, shootouts, invalid scores, migration, title run and elimination. Run it on the integrated branch with `PS_SPORT=soccer npx vitest run src/ut/league-soccer.test.ts`. The existing NBA and NFL suites remain relevant.

Pre-integration checks ran in an isolated V8 harness during a Cloud workspace outage. The harness transpiled the TypeScript with a 4.9 compiler, used the 30,352-card soccer catalog and its real rating logic, and ran ten test bodies with a small assertion adapter. It used focused module exports and stubs for unrelated browser, storage and collection paths. The strict check covered the scoped sources plus dependency interfaces and the companion formation-aware `squad.ts` from `758ca3c`. Vitest, the full repository build, page rendering and device checks are separate.

- 48 seeded seasons produced 18,576 results and 288 successful save/reload cycles. Every catalog club appeared. Among 16,416 AI-only regular games, teams averaged 1.405 goals, 26.5% went to penalties, and home teams won 53.8%. The higher opening grade won 68.1% when grades differed by at least five.
- 912 seeded rival XIs exposed 444 role mismatches in 10,032 assignments under the original greedy role selection. Constraining rival copies to their selected role eliminated those mismatches in the sample.
- The first set of 38 rival simulations per difficulty measured the legacy on-pitch 4-3-3 conversion. Repeated with the test XI playing its actual 4-2-3-1 after the shared formation change, the averages were 0.55 goals on Rookie, 0.82 on Pro, 1.21 on All-Star and 1.34 on Legend. These are samples against one side. Real matches depend on the players, system and opponent.
- With identical synthetic card fixtures, the baseline NBA and NFL engines and the new engines produced identical serialized data through 94 and 20 played games respectively, including opponents, results and periodic save normalization.

## Shared Ultimate Team formations

Codex (OpenAI) added this follow-up across Ultimate Team. The pre-match rating and the pitch previously used different sources. The receiving phone could rate another club against its own editor formation. The Arcade then sorted by overall, sometimes replacing a selected winger with another forward or displacing a specialist from the back line.

[teams.ts](../../src/ut/teams.ts) checks for eleven different players, a full set of legal slots, an actual keeper and appropriate outfield positions. It reads the existing squad tuples and rates each XI in its own formation. It adds the slot and formation only to temporary pitch cards. [arcade.ts](../../src/game/soccer2/arcade.ts) and [shape.ts](../../src/game/soccer2/shape.ts) build the exact team from those slots. The level-adjusted attributes, player IDs, eligible positions and overalls remain intact. The named role shown in the match can now be a secondary position you selected.

[engine.ts](../../src/game/soccer2/engine.ts) selects the players involved in each chance. A seeded right-wing attack uses your own right flank against the opposing left flank. The format still shows the part of the XI involved in that moment, with four attackers on a counter and six on a regular build or wing attack. A set piece uses dead-ball assignments such as taker, wall and marking zone.

| Formation | In possession | Out of possession |
| --- | --- | --- |
| 4-3-3 | Wide forwards, a central striker and a holding midfielder behind the move | A back four and a screen in front |
| 4-4-2 | Two strikers split the centre-backs and arrive at separate posts. Wide midfielders offer a switch. | Central partners protect the middle. The near wide midfielder helps the full-back. |
| 4-2-3-1 | Two staggered holders and a number ten trailing the striker for a cutback | The holding pair screen the centre-backs. |
| 3-5-2 | High wing-backs, a midfielder running inside and two strikers | Three centre-backs cover the box. A recovering wing-back can be beaten down the flank. |

The competition gate is the unpublished Astra soccer Ultimate Team rules version 4. These match changes require both players on the same version. The wire tuple, save format and match IDs are unchanged. Standard Draft, incomplete teams and untagged exhibition squads retain their original selection path. The UT Draft integration calls `teamsOf(..., !setup.draft)` so it also retains the original path.

[shape.test.ts](../../src/game/soccer2/shape.test.ts) covers full slot selection, secondary positions, both mirrors, handed defense, off-ball patterns, legacy fallbacks, reversed wire order and all 16 ordered formation matchups. Both views of a match check the voted simulation, takeover attack and shootout. Run `PS_SPORT=soccer npx vitest run shape.test league-soccer.test agreement golden` on the integrated build.

With the isolated V8 method described above, an additional 19,200 seeded starts covered all six scenarios on both mirrors. There were no duplicate bodies. In open play, players began at least 1.5 metres apart, on the appropriate flank and onside. The original draft and exhibition golden fingerprints were unchanged. No live multiplayer session or physical phone was used in these checks.

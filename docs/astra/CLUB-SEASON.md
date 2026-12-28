# Club Season matchups, records and stats

Codex (OpenAI) · Astra · 27 December 2026

## Playing a season

In **Ultimate Team → Play → Club Season**, choose a difficulty and play with the squad you own. You can change your lineup between fixtures. Each game advances every club in the league. The top eight qualify. See [the original league](../UT-CLUB-SEASON.md) and [soccer formations and rules](SOCCER-LEAGUE.md) for the foundations.

| Sport | Clubs | Regular games per club | Home and away | Three playoff rounds |
| --- | ---: | ---: | --- | --- |
| Basketball | 30 | 82 | 41 each | Best of seven |
| Football | 32 | 17 | 8 and 9 | Single elimination |
| Soccer | 20 | 38 | 19 each | Single elimination |

- **Season** shows your last result from your side of the scoreboard. A tie decided on penalties keeps its regulation score. The playoff race compares your wins to ninth if you are in, or to eighth if you are outside. A place is secure only when the lead exceeds all remaining games.
- **Scouting** opens the next opponent from the season card or a specific rival from Standings. The signed change beside AI OVR compares today's matchup with opening strength. OVR includes team chemistry. The individual match grade and skill listed in the scouting report are the values used in play. A change of zero is neutral.
- **Stats → League stats** counts your completed regular games with recorded possessions. Only those games contribute to the three team totals. League leaders below them use estimated AI stats. Choose **Scout roster** for an opponent's complete lineup and individual season stats.
- **Schedule** lists your scores first even in road games. Around the League lists home first, and shows each NBA playoff series once with its most recent result. Schedule retains the individual games.

## How the ratings reach play

1. [LeagueSeason.tsx](../../src/ut/LeagueSeason.tsx) and [Match.tsx](../../src/ut/Match.tsx) use the current complete squad OVR. Previously a substitution could take a whole game to affect adaptive difficulty. The opening anchor stays fixed. Team and player form are each limited to ±6. The league challenge is limited to ±5. A lineup change contributes 35% of the difference from opening OVR, limited to ±4. The combined skill shift is limited to ±10 and locks before play.
2. [league.ts](../../src/ut/league.ts) takes temporary cards from the rated pool, rerating secondary football positions as needed. Basketball slots use their assigned role. Soccer uses the booked XI and full same-club chemistry. The chosen formation belongs to that rival. Attributes and individual OVR remain within 1–110. Team OVR can reach 113 with chemistry.
3. [league-form.ts](../../src/ut/league-form.ts) rounds the skill shift once. A small change that moves no skill keeps the card unchanged. The quality ceiling limits additional OVR without lowering an existing grade during a positive run. [league-scout.ts](../../src/ut/league-scout.ts) reports the same player grades that [league-match.ts](../../src/ut/league-match.ts) applies to temporary runtime players.
4. [play.ts](../../src/ut/play.ts) passes the loaded pool into local league settlement. AI-only win odds now use the same team strength shown by Standings, including form, role and chemistry. Older callers without a pool can still advance a fixture from saved ratings. The pool never enters profile storage or a network message.

## Simulation and saved records

The old venue rotation could leave a computer-controlled club away for all 17 football games. The new rotation balances future AI fixtures. Every user fixture, venue, opponent and fixture key is preserved. Previously settled games stay as played. A season partway through the old calendar can therefore finish with uneven AI home totals.

[league-box.ts](../../src/ut/league-box.ts) allocates estimates after the score is fixed. Basketball credits whole makes, prevents self-assists, allows a small bench role and weighs scoring, passing and rebounds by skill and role. Football splits rushing and passing credits, matches receiver yards and touchdowns to the passer, counts the deciding field goal and evaluates receivers against their share of the four-drive game. Pass rushers and linebackers have different opportunities for sacks and tackles. Passing and receiving credits can describe the same score. Team points count it once.

[league-soccer.ts](../../src/ut/league-soccer.ts) compares each goal or assist to that player's share of the eligible finishing or passing opportunities. A scorer cannot assist their own goal. Defensive form uses the expected goals conceded against an equal side. These adjustments affect subsequent form. Existing profiles keep their saved form and totals.

[league-state.ts](../../src/ut/league-state.ts) accepts three optional fields on existing version 1 results. Missing details stay missing. Invalid play counts or inconsistent totals are ignored without dropping a valid score.

| Field | Meaning |
| --- | --- |
| `clubStats` | Three counts from complete regular play. NBA has 2PT makes including and-ones, 3PT makes and turnovers. NFL has touchdowns, field goals and interceptions plus fumbles. Soccer has goals, ball lost and offside. |
| `shootout` | Home and away kicks scored on a drawn soccer fixture. Stored separately from goals. The winner remains authoritative even at the shootout limit. |
| `forfeit` | An administrative score counts for standings. It awards no individual AI credits and contributes no club play totals. |

No season reconstructs plays for earlier scores. [match-debrief.ts](../../src/ut/match-debrief.ts) treats a goalkeeper claim and a save as keeper stops. A pass out for a goal kick cannot establish a shot attempt. The game therefore reports observed endings and leaves shooting percentages out. Postseason games do not inflate regular leaders. Owned cards, XP rules, packs, IDs, rewards, storage keys and online matchmaking are unchanged.

## Verification

At Pro difficulty, use `startLeague(freshUt(), pool, 'astra-check-' + SPORT, 0, 85, 'pro')`. Alternate wins and losses, beginning with a win. For NBA and NFL use 21–14 and 7–14. For soccer use 2–1 and 0–1. Pass the pool to `settleLeague`. Compare the full graded roster from `squadReport` with `applyLeagueTeams` over `teamsOf`, and compare the next AI team form to win probability from each displayed OVR. Check after every round that a JSON round trip through `normalizeLeague` preserves the complete state.

| Check | NBA | NFL | Soccer |
| --- | ---: | ---: | ---: |
| Differences between displayed strength and the old AI estimate | 599 / 2,378 | 107 / 527 | 0 / 722 |
| Differences in AI form update using displayed strength now | 0 / 2,370 | 0 / 519 | 0 / 714 |
| Scouted match grade different from runtime | 0 / 820 | 0 / 391 | 0 / 418 |
| Saved rounds with any state drift | 0 / 82 | 0 / 17 | 0 / 38 |
| Extra JSON characters for the team's three counts each regular game in this sample | 1,640 | 340 | 760 |

The second row excludes the eight playoff teams in the last regular round because the bracket may already have advanced their form. The storage comparison excludes shootouts. These counts describe one reproducible season per sport.

In that sample, centers averaged 2.48 rebounds and point guards 0.40, compared with 1.51 and 1.50 before. Point guards averaged 1.61 assists and centers 0.26. Across 527 NFL team games every passing total matched receiving totals and no touchdown went to a receiver with zero yards. Mean form for the four receiving roles moved from the range −0.95 to −0.79 into the range −0.11 to −0.04.

In a separate equal-strength test, play both scores through `soccerScore(0, random)` and call `soccerBox` for 38 games on each of 19 fresh AI teams. Repeat ten times with one seeded stream from `rng(554808)`, using a coin flip on draws. Across 7,220 club games, final mean striker form went from +2.70 to +0.04 and keeper form from −0.46 to −0.02. After existing form decays, strikers who scored twice or more gained 0.60 on average, versus −0.25 in matches where they did not score. Keeper clean sheets averaged +0.36 versus −0.26 for two or more conceded.

Automated regression coverage lives in `src/ut/league.test.ts`, `league-soccer.test.ts`, `league-scout-soccer.test.ts` and `match-debrief.test.ts`. The first file runs for NBA and NFL. The second runs for soccer. The scout suite runs for all three sports. Run [the browser check](../../scripts/qa/astra-season.mjs) against an isolated local QA server and fixture profiles. It uses touch navigation, a real soccer forfeit and seeded calendar advancement to test leaders, playoffs and restoration.

The focused Vitest runs passed 64 checks, with the soccer-only settlement case intentionally skipped in the other two sports. The local Chromium and WebKit runs covered three complete calendars at 320×568, 393×852 and 430×932, including reloading after the title. On a 320-pixel-wide Chromium page, an isolated layout check combined a three-digit match grade, a long name and a 20–20 penalty tiebreak. A 292-pixel content area still measured 292 pixels across after layout.

An extra rating check compared the opening strength and full lineup formula on 1,422 computer-controlled clubs across Rookie, Pro and Legend with squad OVRs 45, 65, 80, 95, 108 and 113. There were zero differences.

A separate Chromium run seeded a first home result, played the next away game through accelerated QA autoplay and checked the score, payment, league, recap and totals before and after reload. Examples include a 28–10 basketball win, a 7–7 football loss on tiebreak and a 0–0 soccer win on penalties 8–7. Portrait was 320×568, with rotation to 844×390 for scouting and schedule. Simulated phone viewports cannot verify a physical iPhone's installed home-screen behavior.

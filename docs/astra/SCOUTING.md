# Astra · Player ratings and squad selection

Implemented and audited by **Codex (OpenAI)** against Perfect Season revision `9bfca62`. The squad editor, player comparisons and lineup builder use the existing club. No new account setup or migration is needed.

## What the numbers mean

| Label | What it measures | Where it matters |
| --- | --- | --- |
| UT overall | The collectible number, including earned level boosts | Squad OVR, packs, rewards, challenges, event entry and serial eligibility still use their existing rules. |
| Match rating | The player's game grade at a listed position | Player details, comparison and game roster. The match uses the actual player attributes. |
| Fit | Suitability for the selected slot | An estimate used to help pick players. It never changes an attribute or grants a bonus. |
| Chem | Links between neighbors, on the existing 0–100 scale | The same formula adds up to three points to team OVR. |

Select a starter in **Squad** to see eligible players. Sort by fit or UT overall. Large lists support player, team and season searches, including cards beyond the first page. Moving a player from another slot warns if it will leave a hole. **Card → Compare** puts squad members first and orders alternatives by fit at the selected position. The two large numbers are match ratings. Fit and UT overall appear under each name. The **All attributes** section still identifies the skills that gain XP.

**Squad → Auto** previews match fit and team overall separately. Both options include chemistry in the selection. The Fit column shows the weighted average for occupied starting slots before chemistry. Check the projected changes and number of starters, then choose Apply or Cancel. The preview does not touch the saved squad. The recommendations can agree when one lineup serves both goals.

## What changed

- [Basketball ratings](../../src/ut/rate.ts) now build a player's natural card once, including the edition, ability checks, evolution and earned XP. A legal alternate slot changes the assignment and the role test for the match grade. The skills, badges, height estimate and card value stay with the athlete. For example, the 2013–14 Toronto DeMar DeRozan card keeps 91 ball handling at power forward. The previous calculation reduced it to 73. On the 2022–23 OG Anunoby promo, the three-point grade stays at 90 instead of falling to 85.
- [Scouting](../../src/ut/scouting.ts) now tempers unsupported standing-dunk estimates for lightly used bigs. Minutes per game, total minutes, rim conversion and dunk share can each protect a grade. A missing shot profile or a measured standing-dunk attribute bypasses the adjustment. This is a narrow correction for cases where height and a small sample of possessions produced an elite estimate.
- [Football fit](../../src/ut/role-fit.ts) distinguishes the demands of the single ball-carrier slot from a specialist's blocking value. For a fullback only, the advisory is capped by a run score made from speed, acceleration, breaking tackles, vision, carrying, power or evasion, catching and agility. Lorenzo Neal in 2005 remains 59 UT and 94 match. His 97 run blocking and 96 impact blocking are real strengths, while the current offense gives him a 68 fit as its featured runner.
- The 2023 Kyle Juszczyk promo had 99 trucking on five rushes, 74 run blocking and 76 impact blocking. The specialist boost now prioritizes the two blocking skills before adding trucking to low-volume blocking backs. It gives this promo 94 trucking and 91 in both blocking skills. His base season still has the original measured 85, 70 and 72. The promo remains 94 UT and now has a 94 match rating.
- **Soccer** keeps the published six skills at every position. When assessing a listed secondary role, the picker uses the same [position weights](../../src/ut/card-face.ts) as the face, allowing two points of tolerance up to the player's OVR. A 2022–23 Torino Ricardo Rodríguez has 77 UT and match grades, with 77 fit at center back and 59 at wing. The estimate highlights his 83 defending versus 37 shooting. The user is still free to choose either assignment.
- The domestic keeper data includes concessions and clean sheets, with incomplete evidence for saves outside league matches. Six documented keeper seasons receive conservative floors only on diving and reflexes, with at least 1,350 domestic minutes. These estimates credit shot stopping independently of team defending, distribution and speed. Gianluigi Donnarumma's 2024–25 PSG card keeps 79 UT. His reflexes move from 85 to 92 and diving from 86 to 90. The [engine](../../src/game/soccer2/ratings.ts) uses those skills to reduce base reaction time from 163 to 141 milliseconds and add roughly 5 cm of dive reach.

## Selection and compatibility

[Squad selection](../../src/ut/squad.ts) uses a [rectangular assignment solver](../../src/ut/assignment.ts). Each athlete has one column across all seasons and editions. Each legal position can pick a different best edition. Covering a slot takes priority over increasing the score of a shorter lineup. For a team with *n* starting slots, each position only needs the best *n* distinct athletes because at most *n* − 1 can be used elsewhere. A separate local pass tries up to 24 alternatives per starter and exchanges compatible players over four rounds to improve chemistry. The initial coverage and weighted assignment are exact. Chemistry optimization is a bounded search and may miss a globally optimal combination.

[Auto previews](../../src/ut/squad-plan.ts) compare both candidate teams and an existing legal lineup with the same coverage. A stronger hand-built team can remain selected. The default starter-pack path still prefers UT ratings. Formation changes preserve as many existing starters as possible, then their exact slots, while allowing a flexible player to move to cover a required role. The player's selection remains authoritative. No auto rebuild runs on load.

The playable profile is resolved on both phones from the same card, level and slot. Existing squad wire, edition IDs, slot eligibility, storage and challenge rules are unchanged here. The [pool fingerprint](../../src/ut/pool.ts) includes the resulting natural attributes so stale and updated pools are distinguishable. The release owner coordinates the rules version. Draft player generation and midgame substitution logic are outside this change.

## Evidence and limits

The game maintains its own scales. The mobile titles serve as references for communicating power, skill development and on-field impact. No proprietary gameplay formulas or new third-party datasets were imported.

- [NBA 2K Mobile Season 6](https://www.nba2kmobile.com/news/season-6-is-almost-here) describes training, theme versus foundation PWR differences and seasonal player attribute updates. [Rewind](https://www.nba2kmobile.com/news/introducing-rewind) covers both PWR and attribute boosts.
- [Madden NFL Mobile Power Progression](https://help.ea.com/en/articles/madden-nfl/madden-nfl-mobile/power-progression-player-traits/) describes the role of chemistry and evolution in OVR, plus individual attribute and trait effects during play.
- [EA SPORTS FC Mobile training and comparison](https://help.ea.com/en/articles/ea-sports-fc/fc-mobile/how-to-rank-up-players/) separates rank-up OVR and trained skills and describes comparing attributes before replacing a player.
- Goalkeeper evidence includes [Alisson's 2019 awards](https://www.liverpoolfc.com/news/kop-10-alisson-beckers-best-liverpool-moments-so-far), [Donnarumma's 2021 tournament performance](https://www.uefa.com/uefaeuro/history/news/026b-12bbaca60278-20409c108613-1000--gianluigi-donnarumma-named-euro-2020-player-of-the-tourn/), [Courtois in the 2022 Champions League final](https://www.uefa.com/uefachampionsleague/news/0275-15415a46222f-56deb06b7df5-1000--official-champions-league-final-playstation-player-of-the-ma/), [Martínez's 2023 and 2024 Yashin trophies](https://www.avfc.co.uk/news/2024/october/28/mart-nez-wins-2024-yashin-trophy-/) and [Donnarumma's 2025 FIFA award](https://www.fifa.com/en/the-best-fifa-football-awards/2025/articles/mens-goalkeeper-2025-winner-gianluigi-donnarumma). International awards give evidence of individual technique. They do not replace the club's own statistics.

The baseline audit used the repository's bundled archive references for NBA and NFL, including same-season and next-release entries. Among 10,214 NBA season lines with primary, final or next-release OVR evidence, the average absolute difference was 1.07 points for the match grade and 5.16 for UT. Among 18,509 football lines those figures were 0.91 and 11.42. These measure agreement with calibration inputs. They do not independently validate a mobile rating or a formula. In 2018 and later, 19 of the 27 NFL differences of at least ten points were quarterbacks. Several reserve passers have dated low OVR references despite passing attributes within one point of the corresponding archive. These attributes were left intact. Soccer uses game-specific [season estimates](../SOCCER-DATA.md), positional corrections and selected individual evidence. Its seasonal archive has no corresponding external per-card OVR field.

## Checks

The reference snapshot had 22,082 NBA, 32,242 NFL and 30,352 soccer catalog entries. At level one every natural card's displayed match skills matched the attributes passed to the game. The compressed rating was the main reason for a different-looking card overall. In the NFL, 25,674 of 30,855 regular season lines had at least ten points between UT and match grades.

| Listed NBA alternate slots | At level 1 before | At level 5 before | After |
| --- | ---: | ---: | ---: |
| Any altered skill out of 9,195 assignments | 5,266 | 9,180 | 0 |
| Visible skill shift of at least five | 794 | 1,776 | 0 |

All 9,195 NBA and 5,946 soccer alternate assignments were checked across levels 1–5. In 75,705 comparisons every card kept its attributes, featured skills, abilities, raw rating, UT overall and tier when moved. The match grade still changed with role in 358 level-one NBA assignments. Of the soccer secondary roles, 2,167 scored below the card's natural match grade for fit and 192 were at least five points lower. No NFL line listed a second position. All 18,390 NBA alternate conversions to game players at levels one and five agreed with the skills and grade shown for that slot.

The before-and-after catalog check covered 423,380 combinations of the 84,676 bundled lines and levels 1–5. There were no differences in card ID, athlete ID, legal positions, raw overall, UT overall, tier or the ≥90 UT test. Level-one natural skills changed on 31 basketball cards, one football promo and six keeper seasons. That changes the pool fingerprints. The catalog test covers bundled lines, with separate regression checks for earned evolutions. It does not enumerate every possible generated edition.

### Auto lineup comparison

For each sport a seeded draw (seed 93, with replacement) created 100 clubs from regular season cards. Soccer cycled through all four formations. The previous Auto result served as each club's current lineup. The table reports unrounded team scores averaged across clubs, with empty starters contributing zero and chemistry included. Each column uses the corresponding Auto priority. The displayed Fit column in the app instead averages occupied starters before chemistry.

| Sport | Cards per club | UT before → after | Match fit before → after | Clubs with fit gain over 0.01 |
| --- | ---: | ---: | ---: | ---: |
| NBA | 24 | 78.33 → 78.56 | 83.05 → 83.44 | 50 |
| NFL | 96 | 78.09 → 78.23 | 89.13 → 89.52 | 100 |
| Soccer | 48 | 77.91 → 78.00 | 77.77 → 77.92 | 81 |

Neither option lost starter coverage or reduced its intended score by more than 0.01 in this sample. The number of open positions was unchanged. A separate [assignment test](../../src/ut/squad-plan.test.ts) covers a short club where a chain of swaps can fill the final slot, plus 100 small rosters compared with exhaustive search.

### Local validation

- [Scout regressions](../../src/ut/scout-fidelity-soccer.test.ts), squad and assignment, sport branches, rating audits, match and soccer season tests passed across the relevant builds. The grouped runs covered 60 active tests under NBA, 38 under NFL and 24 under soccer. A timed-out NBA ratings setup passed on rerun with the original time limit. TypeScript checked the edited components and their dependencies.
- Local WebKit touch checks exercised the squad preview and picker in the app at 320 × 568 (NBA) and 393 × 852 (NFL). The corresponding full-app soccer and landscape runs timed out during loading. Isolated WebKit checks loaded the actual squad, picker and comparison components and card data at 320 × 568 across all three sports and 844 × 390 in basketball. The sheets fit horizontally, including a separate soccer check with long surnames. In the isolated checks, search and position changes worked, and no external services were used. Physical iPhone testing and live multiplayer were outside this check.

## Release comparison with the original game

Codex (OpenAI) compared `2598bf3` with `546b940` on 28 December 2026. [Per-tier counts](card-audit.json) · [Reproduction script](../../scripts/audit_astra_cards.ts)

| Sport | Player IDs | Editions | Level-one editions with changed skills | Individual skills changed | Editions with changed ability lists |
| --- | ---: | ---: | ---: | ---: | ---: |
| Basketball | 3,587 | 22,082 | 19,530 | 60,616 | 2,203 |
| Football | 7,343 | 32,242 | 21,821 | 106,213 | 1,966 |
| Soccer | 9,008 | 30,352 | 24,403 | 45,029 | 0 |
| Total | 19,938 | 84,676 | 65,754 | 211,858 | 4,169 |

The comparison loads both bundled catalogs, matches each edition by ID, and compares every named attribute on the natural level-one card. It counts changes in either direction. Abilities are compared as ordered lists. The 423,380 edition and level combinations had **zero** changed collectible OVR, tiers or quick-sale prices. No player assignment, position list or edition ID changed. All sampled attributes and overalls were finite and within 0–110. The audit covers bundled editions. Dynamically generated weekly versions and evolution paths have separate tests.

Of these editions, 11,980 basketball and 20,197 football entries have an attached rating reference, including special editions that inherit a base reference. These counts differ from the independent player count. Others draw on the available seasonal evidence and the sport model, including historical estimates. A change count measures coverage. It cannot establish realism, official equivalence, or that every player has a measured attribute for every skill.

### Reproduce without any profile

From an Astra checkout with dependencies installed, use a new temporary directory. The original tree is the source of the baseline. Use the same audit script on each revision. The captured files contain public card statistics only and are never included in a build.

```sh
work="$(mktemp -d)"
mkdir -p "$work/main" "$work/cards"
git archive 2598bf3 | tar -x -C "$work/main"
cp scripts/audit_astra_cards.ts "$work/main/scripts/"
export ASTRA_CARD_SNAPSHOT="$work/cards"
(cd "$work/main" && npm ci && node_modules/.bin/vite-node scripts/audit_astra_cards.ts -- --capture)
node_modules/.bin/vite-node scripts/audit_astra_cards.ts
```

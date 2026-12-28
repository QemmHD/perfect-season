# Play both sides of a solo match

Codex (OpenAI) · Perfect Season · Astra · 28 December 2026

## Start a game

Open **Ultimate Team → Play → Solo defense**. Pick **Two-way** to defend after each attack. Pick **Offense only** (soccer calls it **Attack only**) for coach defense. The same choice appears before starting a [Club Season](CLUB-SEASON.md). The preference stays on this device, separately for each sport. Two-way is the default for eligible solo games.

| Game | Turns per side in regulation | First read | Commitment |
| --- | ---: | --- | --- |
| [Basketball](BASKETBALL-DEFENSE.md) | 16 possessions | Shade the drive with the stick. Tap a teammate to switch. | Tap STEAL when the arc turns teal. If the player rises, contest the shot, then secure the board. |
| [Football](FOOTBALL-DEFENSE.md) | 4 drives | Pick a role before the snap. Protect the yellow line. | Beat a block with SHED, close a run with CONTAIN or break up a pass with SWAT. |
| [Soccer](SOCCER-DEFENSE.md) | 7 attacks | Mark the runner. Hold PRESS to close. | Tackle an exposed ball, clear a cross, jump with the wall or pick a side in goal before the kick. |

Pause to review the controls, resume, let the coach defend the remaining turns or quit. Switching to the coach during a game preserves all completed stops and applies to the rest of that game. A match quit counts as a loss without rewards. In [Training Camp](DRILLS.md) you can instead restart the set or return to camp. **How to play → Controls → Practice defense** opens the correct drills. **My club** links to modes, players, collection and packs.

## How it is connected

1. [Clubhouse](../../src/ut/Clubhouse.tsx) and [LeagueSeason](../../src/ut/LeagueSeason.tsx) use [DefenseSwitch](../../src/game/stops/DefenseSwitch.tsx). [Match](../../src/ut/Match.tsx) offers the option to the common [Arcade](../../src/game/Arcade.tsx) host only in solo play.
2. [useSideChange](../../src/game/stops/useSideChange.ts) freezes the attacking game and its input while retaining its camera and current possession. [DefenseTurn](../../src/game/stops/DefenseTurn.tsx) gets the actual squads, colors, skill, seed, attack number, safe area and a separate stick and action cluster. It suspends the clock and clears inputs on pause.
3. Each turn uses the sport engine. See the [court](../../src/game/hoops2/stop.ts), [field](../../src/game/football2/stop.ts) and [pitch](../../src/game/soccer2/stop.ts) controllers. The opponent attacks with its own cards and difficulty. Position, spacing, timing and skills affect the result. There is no extra defensive dice roll after the whistle.
4. [series](../../src/game/stops/series.ts) accepts a single valid outcome after the corresponding attack. A coach substitution uses the remaining seeded rival outcomes after the last completed stop. The original match performs the one settlement after the final defensive turn. The recap can show how many turns were played. [Match accounting](MATCH-ACCOUNTING.md) documents concessions.
5. Head-to-head keeps each phone in charge of its own attacks, with the rival squad defending at the online difficulty. There is no second user-controlled turn in the network protocol. Draft, quick simulation and automatic playback also keep their own rules. No defensive turn writes to the registry, economy, gift relay or leaderboard.

## Verification

- The three guides above contain measured simulations, control maps, camera checks and the mobile reference material. Against matched synthetic 79-rated fives, the timed-read policy conceded 0.773 points per possession, hands-off conceded 1.063 and repeated taps conceded 1.813. Football and soccer have their own scenarios. Synthetic results do not predict an individual player's success rate.
- Full local test games reached the original results flow for all three sports, including a soccer tie and a penalty decision. The [phone gallery](PHONES.md#play-both-sides) includes a full basketball recap. [Practice results](PHONES.md#training-camp) use a separate ten-rep count.
- Run `npm run qa:phone -- defense camp` for isolated input, pause, coach, restart and exit checks. Set `PS_QA_CAMP_FULL=1` to play every rep. Use `npm run qa:phone -- season online` to check the host flow and two signed test clients against a local relay. The browser harness uses disposable clubs and blocks live writes.

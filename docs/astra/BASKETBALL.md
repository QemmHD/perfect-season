# Astra basketball

Codex (OpenAI), 27 December 2026. This change extends Perfect Season's existing half-court engine and touch controls. The same possession simulation runs in Draft, Ultimate Team and practice. The on-court work does not import a third-party game, animation, sound or player database.

## How to play

| Play | What to do | What to read |
| --- | --- | --- |
| Jab and go | From a standstill, nudge the left stick sideways, then cut diagonally toward the rim on the opposite side. Listen for the plant. | Drive past the outside hip. A square chest can still stop you. |
| Two-step finish | While driving, swipe SHOOT sideways or tap CROSS in Buttons mode. | The first step shows the ball away from the chosen side. The second takes you toward it. A defender in your path can shorten either stride. |
| Retreat jumper | Swipe down on SHOOT or tap STEP. Hold SHOOT and release at the top. | Shooting immediately beats a slow closeout. Planting first is easier to time, but the defender has time to chase. |
| Cut or lob | Call CUT. Aim PASS at the cutter or tap the player. Hold PASS to loft it. | A tap leads the cutter in stride. A high pass to a dunker in range can become an alley-oop. |
| One more pass | Just before a regular pass arrives, tap another teammate or aim and tap PASS. | Swing the ball away from the help defender. The attack can use one touch to beat a late rotation. |
| Catch and shoot | Hold SHOOT just before a regular pass arrives and release at the top. | Timing starts when the receiver actually catches it. Lift early or swipe to cancel the queued shot. |

Open the match menu for controls. Its SHOOT instructions follow the selected mode. Passing, finishing and shooting drills use their existing single toast line for the first two reps, then return to defense reads. No permanent extra controls or overlays are required.

## What changed and where

All paths below are relative to [src/game/hoops2](../../src/game/hoops2).

- [Hoops2.tsx](../../src/game/hoops2/Hoops2.tsx), [HoopsControls.tsx](../../src/game/hoops2/HoopsControls.tsx) and [receiving.ts](../../src/game/hoops2/receiving.ts) connect touch input to a single queued action. The last 190 ms of an incoming regular pass accept the next decision. A tap releases on the next simulation step. Holding PASS for 120 ms selects a lob. An interception, changed flight, input interruption or a different receiver cancels the old action. A swipe delivered only on pointer-up still counts. The camera and screen-edge pass targets use the same controls.
- [footwork.ts](../../src/game/hoops2/footwork.ts) detects the jab, weights the next 230 ms of acceleration by handle, acceleration and energy, and leaves top speed alone. Crossover and spin success consider the defender's real movement. Sprint must recover after exhaustion before another burst. Euro-steps use two physical strides. The existing sound system plays a shoe squeak on a successful jab.
- [spacing.ts](../../src/game/hoops2/spacing.ts) gives shooters separate perimeter spots. One interior finisher can slide behind help across the baseline. Explicit screens, cuts and isolations take priority. The shape holds for up to 780 ms through a kick-out. A cutter's lead depends on velocity, time of flight, passing skill and bodies in the lane. A neutral stick favors shooting threats, available lanes and called cutters. Direct targeting remains available.
- [engine.ts](../../src/game/hoops2/engine.ts) lets a defender meet a drive or recover toward a retreat using delayed movement samples. Glancing contact preserves lateral motion. A direct stop absorbs the remaining momentum once, fixing a backward bounce. A successful power move gives leverage against that defender only. Reusing expired samples retains the half-second history and avoids allocating ten new points every frame.
- A driving dunk now needs momentum toward the basket. The further the takeoff, the more dunk skill it takes. A jumper uses its takeoff location for shot type, timing and points, even when the shooter drifts across the arc. Step-back misses cost more while unbalanced. A perfect open release keeps its reward. The shooter faces the rim through release, and the ball follows a lower gravity-based arc.
- [types.ts](../../src/game/hoops2/types.ts) holds temporary possession and movement fields. [box.ts](../../src/game/hoops2/box.ts) uses the actual passer on the flight to credit long passes and turnovers, even when the passing animation has ended. The assist follows the last successful pass and clears on an offensive rebound.
- [The balance script](../../scripts/audit_astra_hoops.ts) adds per-possession passing, final shot location and offensive crowding. A crowded frame means any two attackers are within three feet while the live dribbler is within 14 feet of the basket, excluding gathers, finishes and airborne balls.

## References and decisions

**Primary mobile benchmark.** The [official NBA 2K Mobile iPhone listing](https://apps.apple.com/us/app/nba-2k-mobile-basketball-game/id1252850847) describes improvements to rhythm dribbling, crossovers and upgrading card attributes. The [official Mobile store](https://nba.2k.com/mobile/) explains theme-card PWR. A [hands-on mobile controls guide](https://en.androidayuda.com/games/Tutorials/nba-2k-mobile-tips/) describes a stationary feint, changing direction and reading the defender's side. Our response keeps the existing one-stick layout. A brief lateral motion loads the first step and a directional swipe changes the finish. Ratings affect usable actions and recovery. PWR, card tiers and Perfect Season collectible OVR have different scales.

**Secondary console references.** The [NBA 2K26 gameplay report](https://nba.2k.com/2k26/courtside-report/gameplay/) discusses planted movement, physical collisions and receiving a pass ready to shoot. The [official player ratings](https://nba.2k.com/2k26/ratings/) explain how similar overall numbers can describe different strengths, including Şengün's playmaking and Miller's perimeter scoring. Those distinctions informed separate tests for passing, handle, attacking, shooting and defense. The windows, equations, assignment logic, touch gestures and tuning here are original Perfect Season choices. No proprietary player attributes, shot tables or animation data were transferred.

## Repeatable checks

The paired simulation uses ten pairs of 78-rated Squad Battles teams and 36 games per difficulty. The mixed strategy varies release error around the correct time. Skilled play repeats the same strategy with 35 ms timing deviation in place of 50 ms. A tie counts as half a win. These are seeded simulation results, so they do not predict a particular person's win rate.

| Difficulty | Rival points per trip | Mixed points per trip | Mixed wins | Skilled wins |
| --- | ---: | ---: | ---: | ---: |
| Rookie | 1.028 | 1.325 | 68.1% | 84.7% |
| Pro | 1.063 | 0.957 | 43.1% | 58.3% |
| All-Star | 1.163 | 0.922 | 26.4% | 41.7% |
| Legend | 1.259 | 0.825 | 20.8% | 26.4% |

The 40-game shot selection fixture measured 1.058 points per possession for equal 75-rated attributes, 1.150 for shooters with 92 three and 90 midrange, and 1.455 for high-speed slashers. The corresponding three-point shares were 26.8%, 68.3% and 14.7%. The 60-game shooting fixture yielded 0.941, 1.059 and 1.190 points per possession at 60, 75 and 90 shooting. The checks use the same synthetic teams and seeds as [ratings-matter.test.ts](../../src/game/hoops2/ratings-matter.test.ts). They evaluate gameplay response, with no edits to the ratings fingerprint or card collection.

A separate Pro comparison used 35 games per strategy, or 560 possessions each. From the first touch update (`4d18622`) to the final footwork pass (`aa0c98b`), crowded frames in the mixed strategy dropped from 4.5% to 0.7%. Taking a step-back every trip dropped from 1.584 to 1.345 points per possession. This tactic still outscores the scripted mixed strategy, which makes it worth watching against real opponents.

In isolated touch checks with defenders moved clear, Chromium at 393 × 852 and WebKit at 320 × 568 both recognized a sideways swipe delivered on lift. Queuing SHOOT 173 ms and 157 ms before the catch respectively started both meters on the exact catch step. Both browsers recorded a three-point attempt without a page error. These were simulated mobile viewports.

Run from the repository root.

```sh
PS_HOOPS_GAMES=36 PS_STRATEGIES=mixed npx vite-node scripts/audit_astra_hoops.ts
PS_HOOPS_LEVELS=pro PS_HOOPS_GAMES=35 PS_STRATEGIES=stepback,kick,mixed npx vite-node scripts/audit_astra_hoops.ts
npx vitest run src/game/hoops2/{receiving,footwork,finish,box,gameplay,controls,golden,determinism,ratings-matter}.test.ts
```

On a phone, check a stationary jab, diagonal release, early lift on an incoming pass, a quick swing, a manual pass across a blocked lane and a closeout against a step-back. Check both input modes and rotate once with a pass in flight. Browser input tests cannot measure physical thumb feel, speaker output or haptics.

## Compatibility for Claude and future updates

The new state lasts for one possession or one touch. Player IDs, collectible OVR, saves, inventory, coins, unlocks, storage keys, leaderboard namespaces and account access are unchanged by this basketball work. Online play keeps the simultaneous offense format. The earlier Astra update already advanced [NBA draft](../../src/net/match.ts) and [Ultimate Team](../../src/ut/Match.tsx) to rule 12. Keep both on the same released simulation. New opponents should use the same build.

The intentional motion and timing changes alter exact scores and possession clocks. [golden.test.ts](../../src/game/hoops2/golden.test.ts) records six seeded autoplay games and six step-by-step games. [controls.test.ts](../../src/game/hoops2/controls.test.ts) pins another eighteen games. The equality checks remain strict. Re-record only for deliberate simulation changes, with both versions advanced if rules have shipped. The pre-Astra base commit is `2598bf3`.

# Astra basketball

Codex (OpenAI), 27 December 2026. This change extends Perfect Season's existing half-court engine and touch controls. The same possession simulation runs in Draft, Ultimate Team and practice. The on-court work does not import a third-party game, animation, sound or player database.

## How to play

| Play | What to do | What to read |
| --- | --- | --- |
| Jab and go | From a standstill, nudge the left stick sideways, then cut diagonally toward the rim on the opposite side. Listen for the plant. | Drive past the outside hip. A square chest can still stop you. |
| Moving crossover | Outside a drive, swipe sideways on SHOOT or tap CROSS. Leave the stick centered to step wide, or aim toward the basket as the outside foot plants. | Attack the hip the defender leaves open. If he sprints across your path, pull up while he brakes. |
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
- Codex added a moving crossover to [footwork.ts](../../src/game/hoops2/footwork.ts). During the existing 280 ms move, incoming velocity, handle, acceleration and energy determine when the dribbler changes direction. After that plant the stick can bend the stride toward the basket. A body check ends the burst. A pass or shot clears the move, and undoing a late touch gather restores it. The `cross-plant` cue shares a 160 ms sound limit with jab, stumble and rise cues.
- The jumper checks the nearest defender's speed across the shooter at takeoff. Perimeter defense and acceleration help him chop his steps. A defender sprinting across the shot stays on the ground and needs a fraction of a second to brake. Straight closeouts and help defenders still contest. Actual spacing and jump height feed the existing shot calculation. The crossover adds no automatic scoring bonus.
- [spacing.ts](../../src/game/hoops2/spacing.ts) gives shooters separate perimeter spots. One interior finisher can slide behind help across the baseline. Explicit screens, cuts and isolations take priority. The shape holds for up to 780 ms through a kick-out. A cutter's lead depends on velocity, time of flight, passing skill and bodies in the lane. A neutral stick favors shooting threats, available lanes and called cutters. Direct targeting remains available.
- [engine.ts](../../src/game/hoops2/engine.ts) lets a defender meet a drive or recover toward a retreat using delayed movement samples. Glancing contact preserves lateral motion. A direct stop absorbs the remaining momentum once, fixing a backward bounce. A successful power move gives leverage against that defender only. Reusing expired samples retains the half-second history and avoids allocating ten new points every frame.
- A driving dunk now needs momentum toward the basket. The further the takeoff, the more dunk skill it takes. A jumper uses its takeoff location for shot type, timing and points, even when the shooter drifts across the arc. Step-back misses cost more while unbalanced. A perfect open release keeps its reward. The shooter faces the rim through release, and the ball follows a lower gravity-based arc.
- [types.ts](../../src/game/hoops2/types.ts) holds temporary possession and movement fields. [box.ts](../../src/game/hoops2/box.ts) uses the actual passer on the flight to credit long passes and turnovers, even when the passing animation has ended. The assist follows the last successful pass and clears on an offensive rebound.
- [The balance script](../../scripts/audit_astra_hoops.ts) adds per-possession passing, final shot location and offensive crowding. A crowded frame means any two attackers are within three feet while the live dribbler is within 14 feet of the basket, excluding gathers, finishes and airborne balls.

## References and decisions

**Primary mobile benchmark.** The [official NBA 2K Mobile iPhone listing](https://apps.apple.com/us/app/nba-2k-mobile-basketball-game/id1252850847) describes improvements to rhythm dribbling, crossovers and upgrading card attributes. The [official Mobile store](https://nba.2k.com/mobile/) explains theme-card PWR. A [hands-on mobile controls guide](https://en.androidayuda.com/games/Tutorials/nba-2k-mobile-tips/) describes a stationary feint, changing direction and reading the defender's side. Our response keeps the existing one-stick layout. A brief lateral motion loads the first step and a directional swipe changes the finish. Ratings affect usable actions and recovery. PWR, card tiers and Perfect Season collectible OVR have different scales.

**Secondary console references.** The [NBA 2K26 gameplay report](https://nba.2k.com/2k26/courtside-report/gameplay/) discusses planted movement, physical collisions and receiving a pass ready to shoot. The [official player ratings](https://nba.2k.com/2k26/ratings/) explain how similar overall numbers can describe different strengths, including Şengün's playmaking and Miller's perimeter scoring. Those distinctions informed separate tests for passing, handle, attacking, shooting and defense. The windows, equations, assignment logic, touch gestures and tuning here are original Perfect Season choices. No proprietary player attributes, shot tables or animation data were transferred.

## Crossover and closeout checks

Codex tested both directions at 60 Hz. A guard moving sideways at 14 ft/s previously reversed immediately. The new move reversed on frame four with 90 handle and frame six with 55 handle at the same 90 speed and 86 acceleration. From rest after 16 frames, a neutral crossover covered 4.06 feet laterally and 1.42 feet toward the rim. Holding toward the basket changed that to 2.69 feet laterally and 3.08 forward. The old move covered 4.69 laterally and 1.64 forward with either input.

In [footwork.test.ts](../../src/game/hoops2/footwork.test.ts), the same defender three feet away jumped for a heavy contest moving at 4 ft/s across the shooter, and ran past an open shot at 16 ft/s. At 10 ft/s a 96 perimeter defender could plant to jump and a 60 could not. The tests include a touch gather, a collision, a pass interrupt and a replay of the move from the opposite side.

Local pointer tests used WebKit at 320 × 568 and Chromium at 393 × 852. Both accepted the swipe and simultaneous stick movement, turned both ways and covered more ground toward the basket with the stick held up. Defenders were moved clear to isolate the input. These checks used simulated viewports. Test the sound, haptics and thumb reach on a physical iPhone.

## Contact and airborne contests

Codex (OpenAI) reviewed the defense against the Pro attack in [ratings-matter.test.ts](../../src/game/hoops2/ratings-matter.test.ts). The same five 75-rated players faced identical opposition in 60 seeded games of 16 possessions. Only the named defensive skill changed to 90. Each row is points conceded per possession, so lower is better.

| Test set | Even teams | Strength 90 | Vertical 90 | All nine defensive attributes 90 |
| --- | ---: | ---: | ---: | ---: |
| Before this fix, `7fde4b0` | 1.020 | 1.107 | 1.096 | 0.576 |
| After this fix, same seeds | 1.020 | 0.996 | 1.004 | 0.569 |

Two things were happening. First, strength already stopped more drives. The AI treated that strength as decisive before physical contact, giving up on too many drives. The number of possessions ending with a three as their final shot rose from 252 to 342 against stronger opponents. Now [autopilot.ts](../../src/game/hoops2/autopilot.ts) uses 60% of the strength difference when choosing a route. The collision itself still uses the full difference. [engine.ts](../../src/game/hoops2/engine.ts) also takes size and strength into account through the release in tight paint coverage. The added strength effect fades out by 3.6 feet from a defender or 14 feet from the basket. Three-point shots against the stronger team fell to 311.

Second, all defenders more than a foot off the ground used to have the same jump adjustment. A leaper challenging a shot can now close more of the release window and reach more finishes. A late fly-by or a jump on the fake does not earn that extra contest. [gameplay.test.ts](../../src/game/hoops2/gameplay.test.ts) checks both changes in controlled matchups, including equal strength out on the perimeter.

A separate 60-game check used game seeds `test-set:0` through `test-set:59` with pilot seeds `tmp-set:0` through `tmp-set:59`. After the fix the even teams conceded 1.101 per trip, strength 90 conceded 0.934 and vertical 90 conceded 0.964. Scores vary across samples. These measurements are from the game simulation running in V8. These synthetic matchups do not predict player win rates. The original 60-game seeds still show small reversals for perimeter defense (+0.049) and blocks (+0.045), inside the existing 0.05 tolerance. Continue checking those two on new seeds.

The revised contact and closeout outcomes required recording the two exact-score fixtures again for the **unreleased** Astra NBA rule 12. The two rule numbers, collectible rating code, shot curve, timing windows, saves and all acceptance limits are unchanged. Recheck both fixtures with the gameplay tests before release.

## Repeatable checks

The crossover simulation used the same saved set of ten pairs of 78-rated Squad Battles squads at every level. Each strategy played 36 games per difficulty, or 576 possessions. Running the audit against a newer card pool can draw different squads. The mixed strategy varies release error around the correct time. Skilled play repeats the same strategy with 35 ms timing deviation in place of 50 ms. A tie counts as half a win. These are seeded simulation results, so they do not predict a particular person's win rate.

| Difficulty | Rival points per trip | Mixed points per trip | Skilled points per trip | Mixed wins | Skilled wins |
| --- | ---: | ---: | ---: | ---: | ---: |
| Rookie | 0.964 | 1.280 | 1.512 | 70.8% | 80.6% |
| Pro | 1.172 | 1.007 | 1.160 | 31.9% | 40.3% |
| All-Star | 1.132 | 0.931 | 1.118 | 33.3% | 45.8% |
| Legend | 1.210 | 0.828 | 0.887 | 25.0% | 20.8% |

Both scripted attacks scored less on each harder setting. More precise timing improved scoring on every setting. Wins were noisier, especially on Legend where better timing raised scoring but won fewer games. The 36 rival seeds put Pro 0.040 points per trip above All-Star. Against the same opposition, the mixed attack lost 0.076 per trip moving up to All-Star.

Codex checked 64 additional paired rival seeds on the two middle settings. All-Star scored 0.034 fewer points per trip than Pro, within one standard error of the paired difference (0.055). Across all 100 rival seeds, Pro averaged 1.171 and All-Star 1.135. These samples leave some uncertainty about the rival offense. Keep tracking the two middle settings separately in future gameplay audits.

The first 20 seeds per difficulty also ran against the previous engine. Across 1,280 possessions per strategy the mixed attack moved from 0.955 to 0.977 points per trip, the skilled attack from 1.157 to 1.162 and the rival from 1.163 to 1.147.

Before the crossover change, the 40-game shot selection fixture measured 1.058 points per possession for equal 75-rated attributes, 1.150 for shooters with 92 three and 90 midrange, and 1.455 for high-speed slashers. The corresponding three-point shares were 26.8%, 68.3% and 14.7%. The 60-game shooting fixture yielded 0.941, 1.059 and 1.190 points per possession at 60, 75 and 90 shooting. The checks use the same synthetic teams and seeds as [ratings-matter.test.ts](../../src/game/hoops2/ratings-matter.test.ts). They evaluate gameplay response, with no edits to the ratings fingerprint or card collection.

A separate Pro comparison used 35 games per strategy, or 560 possessions each. From the first touch update (`4d18622`) to the first footwork pass (`aa0c98b`), crowded frames in the mixed strategy dropped from 4.5% to 0.7%. Taking a step-back every trip dropped from 1.584 to 1.345 points per possession. This tactic still outscores the scripted mixed strategy, which makes it worth watching against real opponents.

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

The intentional motion and timing changes alter exact scores and possession clocks. [golden.test.ts](../../src/game/hoops2/golden.test.ts) records six seeded autoplay games and six step-by-step games. [controls.test.ts](../../src/game/hoops2/controls.test.ts) pins another eighteen games. Codex regenerated these two fixtures for the steered crossover and closeout physics within the unreleased Astra rule 12. The equality checks remain strict. Re-record only for deliberate simulation changes, with both versions advanced if rules have shipped. The pre-Astra base commit is `2598bf3`.

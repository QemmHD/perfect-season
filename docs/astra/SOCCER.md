# Astra soccer

Codex (OpenAI), 27 December 2026. This update keeps Perfect Season's seven attacking chances per side, its set pieces and its shootout. You control your attacks. The other side plays out its own chances. Draft, Ultimate Team and practice share this match engine.

## Try these moves

| Play | With your thumbs | What to watch |
| --- | --- | --- |
| Turn inside | Ease off the sprint ring, then steer across the defender. | A light touch keeps the ball near your feet. Holding sprint pushes it ahead into tackle range. |
| Cut past a marker | Flick sideways on the pitch. | The carrier takes a short lateral step before accelerating. Wait for the defender to commit. Each cut costs stamina and has a short recovery. |
| Send a runner | Swipe up from a teammate or his edge arrow. Angle the swipe to choose his lane. | Release the stick and tap THRU to find that runner, or point at someone else to change the pass. Time the kick before he breaks the line. |
| Give and go | Sprint forward, play a short PASS, then tap THRU with the stick centered. | The original passer attacks the space beyond his marker. The return can still be intercepted. |
| Play first time | Tap the receiver, then tap the next teammate just before the ball arrives. | For a first-time finish, start SHOOT during the incoming pass and use the meter. A late press on a low pass lets you settle the ball. |
| Find the corner | Hold SHOOT, drag toward a post, release in green. Holding still lets the game suggest a side. | A screened keeper still has teammates who can block the shot. Open the lane first. |
| Hit a power shot | Swipe up from empty grass and hold. Slide across to aim and release in the green. | The ball travels faster. The longer wind-up, greater spread and narrower green reward finding room first. |

Open Pause → Controls or How to Play for the in-game guide. The joystick and buttons own their touches. Pitch swipes begin on the field. A free kick still accepts a sideways bend and the BEND button. Keyboard controls include arrows or WASD, Shift to sprint, J to pass, K for through balls, Space to shoot, Q/E to cut, R to call a run, X for power and Escape to pause.

## How play changed

- **Receiving and passing** in [engine.ts](../../src/game/soccer2/engine.ts) and [types.ts](../../src/game/soccer2/types.ts). A ground pass uses distance and passing quality to set arrival speed. A through ball estimates a lead from movement, available space and the keeper. The receiver runs to a reachable point on the actual flight. A new direction before contact opens the first touch. He can stretch for a slow ball slipping away. A return pass can be buffered for up to 560 ms near contact. The command belongs to one receiver and flight and clears when broken up.
- **Ball control and pressure** in [ratings.ts](../../src/game/soccer2/ratings.ts) and the engine. Movement combines a player's pace, dribbling, height and stamina. Fast carries have longer touches. A slow turn can shield the ball. A glancing challenge can knock the ball loose. The nearest defender presses and a teammate covers the lane behind him. Both read position and velocity at intervals influenced by defense and difficulty. A move between reads can beat a challenge.
- **Support and finishing** in [autopilot.ts](../../src/game/soccer2/autopilot.ts) and the engine. The opening lanes, wide overlaps and back line vary with the seed. Right-flank attacks use the right winger and fullback. Support runners check the offside line before release. The AI looks for clear lanes at either post and weighs an extra pass against a carry or shot. Pressure, shooting across the body, distance, contact timing and release accuracy affect finishing. Headers consider body position, reach and physical ability. A keeper tracks the angle and can anticipate a break.
- **Inputs and feedback** in [Soccer2.tsx](../../src/game/soccer2/Soccer2.tsx), [controls.ts](../../src/game/soccer2/controls.ts) and [PauseSheet.tsx](../../src/game/soccer2/PauseSheet.tsx). A direct tap remembers the teammate under the finger at touch-down. If the stick lifts first while passing, its last direction survives for 95 ms for that player. The meter reaches the center of the green zone at 620 ms for an ordinary shot and 775 ms for a power shot. First-time shots use estimated time to contact. A shot started just before time runs out can finish its wind-up. Existing sound and haptic calls accompany runs, cuts and loose balls.

## Cards, saves and online matches

The match consumes the grades on each card. [Ultimate Team rating](../../src/ut/rate.ts) calls [scoutPitch](../../src/ut/scouting.ts). [arcade.ts](../../src/game/soccer2/arcade.ts) converts the card into a player through [ratings.ts](../../src/game/soccer2/ratings.ts). Draft uses its own player and squad adapter. The six outfield attributes are PAC, SHO, PAS, DRI, DEF and PHY. Goalkeepers use DIV, HAN, KIC, REF, SPD and POS. A player's height has a modest effect on turns and a direct effect on reach. A pace upgrade helps open a gap, while DRI affects tight turns, tackles and trapping a pass. Neither guarantees a finish.

Grades above 99 retain the existing bounded bonus. Missing attributes still default to 60 and a missing height to 181 cm. The match code leaves collectible OVR, identity, saves, currencies and unlocked cards alone. The legacy-card regression builds a lineup including an incomplete card and a 107 OVR card, then checks the original values.

**Protocol bump needed.** The seeded match results change with the engine and the revised player grades. Astra uses soccer rule version 4 in [Draft](../../src/net/match.ts) and [Ultimate Team](../../src/ut/Match.tsx). Both players need compatible clients. [aiProgressFor](../../src/game/soccer2/arcade.ts) adjusts only the solo opponent's skill and defensive context. Online, each phone still simulates both directions with matching inputs. On Rookie the previous rules also gave the rival’s offense an easier route. The solo adjustment fixes that. No account migration or new storage namespace is involved.

## Public gameplay references

The primary reference was EA SPORTS FC Mobile. These are design comparisons. Perfect Season keeps its own pitch, controls, timing, formulas and assets.

| Source | Design question | Perfect Season decision |
| --- | --- | --- |
| [FC Mobile gameplay deep dive](https://www.ea.com/games/ea-sports-fc/fc-mobile/news/fc-mobile-gameplay-deep-dive) | How should sprint, agility, height, tackling and power shots feel different? | A longer sprint touch is vulnerable. A slow cut protects the ball. A longer release offers pace with more risk. |
| [FC Mobile Rivals gameplay update](https://www.ea.com/games/ea-sports-fc/fc-mobile/news/rivals-update-gameplay) | Can passing respect the thumb, receiver momentum and open space? | The receiver moves through a playable lead. A tap chooses a player and the stick can override a called run. |
| [FC Mobile 26 gameplay update](https://www.ea.com/games/ea-sports-fc/fc-mobile/news/fc-mobile-26-update-gameplay) | How do lofted balls, crossing under pressure and physical headers stay contestable? | Long lofts trade speed and accuracy for height. Crosses consider the nearest marker. Headers consider position relative to the ball. |
| [FC Mobile 27 update](https://www.ea.com/games/ea-sports-fc/fc-mobile/news/fc-mobile-27-update) | Can attackers check their run and defenders avoid a single rushing pack? | Runners brake near the line. The closest defender presses, another covers, and the others mark. |

Secondary references were the [FC 26 console gameplay notes](https://www.ea.com/games/ea-sports-fc/fc-26/news/pitch-notes-fc26-gameplay-deep-dive) on first-time passing and the [public FC player breakdown](https://www.ea.com/games/ea-sports-fc/ratings/player-ratings/kylian-mbappe/231747) showing how pace, agility, balance and ball control can differ on one player. The console ratings are a qualitative cross-check. The engine uses the game's own available attributes and does not purport to match proprietary FC Mobile data.

## Verification

[The audit script](../../scripts/audit_astra_soccer.ts) uses fixed seeds and the same historical squad fixtures as [the soccer harness](../../scripts/soccer/lib.ts). Each level uses 150 pairs across build-up, counter and wide starts, 450 chances per policy. The sprint script runs straight at goal, holds sprint while it has stamina, aims with assist and tries to shoot at 16 m with 60 ms timing jitter. The passing pilot uses the same 0.68 decision skill at each level. The solo rival uses its level's skill. All-Star is an intermediate test point of 0.76 skill and 0.5 defense. Ultimate Team matchups can vary in strength. These are per-chance scripted outcomes, with no claims about real players' win rates.

| Level | Sprint before | Sprint in Astra | Passing pilot in Astra | Solo rival in Astra |
| --- | ---: | ---: | ---: | ---: |
| Rookie | 42.4% | 40.0% | 26.4% | 18.7% |
| Pro | 40.0% | 20.0% | 24.7% | 21.3% |
| All-Star | 35.6% | 15.1% | 22.9% | 25.6% |
| Legend | 30.0% | 8.9% | 17.3% | 29.6% |

The Pro passing pilot previously scored 18.9% and went offside on 4.9% of these starts. In Astra it averaged 2.57 passes per chance, with no offside finishes in this sample. A straight sprint through the Pro counter previously scored 59.3% of the time. It now scores 29.3%. Starting a Pro sprint shot farther out trades a higher chance of taking a shot for a lower chance of scoring. The same script converted 17.3% from a 20 m threshold, 10.9% from 25 m and 6.2% from 30 m.

| Isolated exercise | Before | Astra |
| --- | ---: | ---: |
| Reverse from a jog, DRI 55 / 75 / 95 | 517 / 500 / 483 ms | 267 / 217 / 183 ms |
| Forward drift before reversing, DRI 75 | 1.49 m | 0.59 m |
| Short ground pass to the right midfielder | 1.21 s | 1.02 s |
| Ground through ball, striker's forward gain | −1.73 m | 8.78 m |
| Lofted through ball received by striker | 117 / 150 | 145 / 150 |

Receiving checks use uniform 75-grade players with opponents held out of the exercise. For through balls, the receiver starts moving at 5 m/s. Gains measure where the receiver takes possession relative to his starting position. The attack shapes themselves now vary by seed. In a separate 150-counter check against a uniform 78 defense, raising just DRI from 60 to 80 to 99 moved this straight-line attack from 2.7% to 17.3% to 40.7%. Changing PAC alone did not yield a monotonic scoring curve. The timing of individual challenges still matters.

Run from the project root with a single test worker on a small machine.

~~~sh
PS_SPORT=soccer npx vitest run --maxWorkers 1 --minWorkers 1 src/game/soccer2
PS_SPORT=soccer npx vite-node scripts/audit_astra_soccer.ts 150 beeline,pilot,rival,turn,delivery,attributes,range
~~~

[Astra flow tests](../../src/game/soccer2/astra-flow.test.ts) cover both wings, first-time release and cancellation, the power shot, user-called runs, a glancing tackle, trapping a slipping ball, offside, old card shapes and online versus solo simulation. [Golden checks](../../src/game/soccer2/golden.test.ts) pin attacks to `0e45a01b6a4f83`, matches to `12924dee2dc022` and shootouts to the unchanged `13ebc2208d1307`. The intentional rebase is logged in the [studio handoff](../studio-overhaul/soccer.md).

Device checks used isolated localhost sessions, Chromium touch emulation and WebKit with synthetic pointer drags. Verified steering, calling a run, cutting, normal and power shots, cancellation, free-kick bend, paired stick and pass inputs, and pausing during a shot. The control guide was checked for horizontal overflow and a reachable Back button at 390×844, 320×568 and 740×360. A WebKit navigation during audio preload interrupted four arena sample requests in the multi-sport lab. With the queue allowed to finish before navigation, all samples fetched and decoded on both screens and no page errors appeared. Physical iPhone timing, speaker mix, haptic strength and a live match between two installed devices still need device checks.

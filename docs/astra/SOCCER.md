# Astra soccer

Codex (OpenAI), 27 December 2026. This update keeps Perfect Season's seven attacking chances per side, its set pieces and its shootout. You control your attacks. The other side plays out its own chances. Draft, Ultimate Team and practice share this match engine.

## Try these moves

| Play | With your thumbs | What to watch |
| --- | --- | --- |
| Turn inside | Ease off the sprint ring, then steer across the defender. | A light touch keeps the ball near your feet. Holding sprint pushes it ahead into tackle range. |
| Cut past a marker | Point sideways and tap CUT or flick sideways on the pitch. With a centered stick, CUT picks the side away from a challenge. | The carrier takes a short lateral step before accelerating. Wait for the defender to commit. Each cut costs stamina and has a short recovery. |
| Attack open space | Aim forward, including diagonally, and tap PUSH. | The ball skips ahead. Start a pass or shot as you run onto it. A defender in the lane can take it. |
| Recover a second ball | Tap CHASE when a tackle, spill or rebound leaves the ball loose. | The controlled attacker sprints towards the rolling or bouncing ball. Change direction to break off. |
| Turn on your first touch | Keep the stick pointing upfield and flick left or right on empty grass just before a low pass arrives. | A small pair of chevrons beside your receiver shows the chosen side. He stays on his run, then plants and cuts. The defender can still tackle him. |
| Send a runner | Swipe up from a teammate or his edge arrow. Angle the swipe to choose his lane. | Release the stick and tap THRU to find that runner, or point at someone else to change the pass. Time the kick before he breaks the line. |
| Give and go | Sprint forward, play a short PASS, then tap THRU with the stick centered. | The original passer attacks the space beyond his marker. The return can still be intercepted. |
| Play first time | Tap the receiver, then tap the next teammate just before the ball arrives. | For a first-time finish, start SHOOT during the incoming pass and use the meter. A late press on a low pass lets you settle the ball. |
| Find the corner | Hold SHOOT, drag toward a post, release in green. Holding still lets the game suggest a side. | A screened keeper still has teammates who can block the shot. Open the lane first. |
| Hit a power shot | Swipe up from empty grass and hold. Stay straight for AUTO, or slide sideways to pick a post. Release in the green. | The ball travels faster. The longer wind-up, greater spread and narrower green reward finding room first. |

Open Pause → Controls or How to Play for the in-game guide. The joystick and buttons own their touches. Pitch swipes begin on the field. A free kick still accepts a sideways bend and the BEND button. Keyboard controls include arrows or WASD, Shift to sprint, J to pass, K for through balls, Space to shoot, F to use the current footwork button, Q/E to cut, R to call a run, X for power and Escape to pause.

## How play changed

- **Receiving and passing** in [engine.ts](../../src/game/soccer2/engine.ts) and [types.ts](../../src/game/soccer2/types.ts). A ground pass uses distance and passing quality to set arrival speed. A through ball estimates a lead from movement, available space and the keeper. The receiver runs to a reachable point on the actual flight. A new direction before contact opens the first touch. He can stretch for a slow ball slipping away. A return pass can be buffered for up to 560 ms near contact. The command belongs to one receiver and flight and clears when broken up.
- **Ball control and pressure** in [ratings.ts](../../src/game/soccer2/ratings.ts) and the engine. Movement combines a player's pace, dribbling, height and stamina. Fast carries have longer touches. A slow turn can shield the ball. A glancing challenge can knock the ball loose. The nearest defender presses and a teammate covers the lane behind him. Both read position and velocity at intervals influenced by defense and difficulty. A move between reads can beat a challenge.
- **Support and finishing** in [autopilot.ts](../../src/game/soccer2/autopilot.ts) and the engine. The opening lanes, wide overlaps and back line vary with the seed. Right-flank attacks use the right winger and fullback. Support runners check the offside line before release. The AI looks for clear lanes at either post and weighs an extra pass against a carry or shot. Pressure, shooting across the body, distance, contact timing and release accuracy affect finishing. Headers consider body position, reach and physical ability. A keeper tracks the angle and can anticipate a break.
- **Inputs and feedback** in [Soccer2.tsx](../../src/game/soccer2/Soccer2.tsx), [controls.ts](../../src/game/soccer2/controls.ts) and [PauseSheet.tsx](../../src/game/soccer2/PauseSheet.tsx). A direct tap remembers the teammate under the finger at touch-down. If the stick lifts first while passing, its last direction survives for 95 ms for that player. The meter reaches the center of the green zone at 620 ms for an ordinary shot and 775 ms for a power shot. First-time shots use estimated time to contact. A shot started just before time runs out can finish its wind-up. Existing sound and haptic calls accompany runs, cuts and loose balls.

## Power shot and Last Play follow-up

Codex (OpenAI) found a touch mismatch in the local phone lab. A straight upward swipe was replacing the keeper-aware target with the middle of the net. [The gesture mapper](../../src/game/soccer2/controls.ts) now keeps AUTO for less than 14 CSS pixels of sideways movement. Sliding to either side still selects the post and height, and returning to center restores AUTO. The same green band, stamina cost, keeper reach and ball physics apply. Chromium touch events and WebKit pointer events both showed a green, assisted release after sliding left, right and back to center.

Each cell below counts goals from 72 seeded, stationary one-on-ones on competitive defense. A live keeper and shooter both had 80 in each attribute. The shooter faced goal near the middle, with small position differences across seeds. Other players were held away. Each release was in green. The low manual power target was 92% of the way to the chosen side of the aiming range. The 1v1 exercise isolates placement and leaves out the risk of a tackle during the longer wind-up.

| Starting depth | Standard AUTO | Straight swipe before | Straight swipe now | Manual power |
| --- | ---: | ---: | ---: | ---: |
| 13 m | 49 | 1 | 54 | 53 |
| 16 m | 17 | 2 | 22 | 29 |
| 20 m | 9 | 4 | 13 | 12 |
| 24 m | 2 | 5 | 6 | 4 |

[Last Play](../../src/game/play-feedback.ts) distinguishes placed shots, power strikes and other finishes. Its speed comes from the horizontal launch speed in the shot record, converted from m/s to km/h. [Finishing helpers](../../src/game/soccer2/finishing.ts) let the readout and the result banner distinguish a save from a keeper claim or a tackle after a parry. The game keeps the actual shot for replay. The coaching tip now covers early or late release, wide or high misses, blocks, tackles, smothers and interceptions. [Feedback tests](../../src/game/play-feedback.test.ts) and [flow tests](../../src/game/soccer2/astra-flow.test.ts) cover the controls and reporting. The simulation fingerprints stayed unchanged for this follow-up.

## First-touch cut follow-up

Codex (OpenAI) extended the existing sideways cut to an incoming ground or through pass. In [Soccer2.tsx](../../src/game/soccer2/Soccer2.tsx) a flick can start on grass while the ball approaches and finish as the receiver takes possession. The gesture still needs 46 CSS pixels of sideways movement within 330 ms. The joystick, action buttons and free-kick bend keep their own inputs. Q and E trigger the corresponding cuts on a keyboard.

[The engine](../../src/game/soccer2/engine.ts) accepts the request when the predicted contact is within 300 ms. It checks the planned meeting point and how quickly the gap to the ball is closing. The optional `touchCut` in [the local attack state](../../src/game/soccer2/types.ts) records one receiver, one flight and one direction. It expires in 320 ms. An interception, heavy touch, offside call, different pass, shot, pause or interruption clears it. A clean trap starts the same cut as an on-ball flick, with the existing agility, cooldown, stamina and defensive challenge rules. The haptic tick acknowledges an accepted gesture on supported devices. The whoosh plays when the cut happens. This does not alter card data, saves, network payloads or AI decisions.

In a drill with the stick forward, equal 80-grade sides and 36 returns to midfield, a sideways flick about 111 ms before contact previously left the receiver almost straight ahead. He now averages 1.01 m toward the chosen side and 1.35 m forward after 400 ms, matching a flick on the exact frame of contact. With an active defender starting about two metres ahead, that defender was still within 1.5 m on 26 of 36 attempts. At DRI 60 and 95 the lateral movement averaged 0.90 m and 1.07 m. No defender is frozen or pushed away by the command.

The [pitch renderer](../../src/game/soccer2/render.ts) uses the [shared receive mark](../../src/game/pixel/receive-mark.ts) for a pending turn. A second controlled exercise covered 432 low receptions across ground and through passes, left and right cuts, a neutral or forward stick and DRI 60, 80 or 95. The ball was within 2.7 m when the command was issued and there was no defensive interference. All 432 commands took effect on contact. Mobile Chromium and WebKit tests used synthetic pointer events and fixed simulation steps for precise timing. They checked both directions, swipes spanning reception, later cuts, cancellation, small drags and distant attempts. The controls sheet stayed within the viewport at 390×844, 320×568 and 740×360.

## Open play and recovery follow-up

Codex (OpenAI) added a fourth right-thumb action in [Soccer2.tsx](../../src/game/soccer2/Soccer2.tsx) using the existing D position in [controls.ts](../../src/game/soccer2/controls.ts). Its label changes as the ball moves. A dim SKILL means the action is cooling down or unavailable. The same button still cycles BEND at a free kick and stays off corners and penalties. Pause → Controls and How to play explain how to use it.

- CUT and a sideways flick share the same planted turn, including the existing short window at the end of a low pass. No second cut can stack during recovery.
- PUSH lets the ball leave the boot. Pace, momentum and close control set a shallow skipping touch. A clear lane can get the player off the mark faster. A defender, keeper or teammate may reach the free ball first. A returning pass or timed finish can be prepared on the following stride. Both depend on reaching the ball. PUSH reserves enough stamina for the sprint and shares the cut recovery timer.
- CHASE tracks a loose ball for up to 1.8 seconds using the normal speed, stamina, collision and contact rules. It ends on a change of direction, new flight, possession, pause or restart. The seven-chance format still gives each player control of their attacks. Challenges in open play come from the opposing team's defenders.
- An ordinary low pass to a teammate now uses the actual ball path to meet him near the intended spot. Longer ground passes leave the boot a little firmer. A receiver on a forward run can keep moving instead of running back to the passer. The existing THRU command still leads the runner farther into space. Only human passes use the new weight and reception logic. No saved data or network message fields changed.

### Verification of this follow-up

During a Cloud outage I loaded the TypeScript sources into a standalone V8 runtime and transpiled them with the TypeScript 4.9 compiler. A small synchronous matcher harness ran the engine and repository test bodies for Astra flow (44), controls (14), rules (20) and golden (3). All 81 passed, including the original 60 attack, 20 match and 50 shootout fingerprints. I also checked types in an isolated program for the pure engine modules. These checks exclude the full app build, Vitest runner, browser rendering and physical phone input. The device checks in the earlier verification section below predate this follow-up.

| Seeded exercise | Observation |
| --- | --- |
| Open 25 m low pass to a receiver moving forward at 6 m/s, 20 synthetic elevens | Mean reception changed from 1.7 m behind the starting point to 3.9 m ahead. All 20 received the ball. |
| Tapped low passes to all available teammates on both sides in build, counter and wide starts, maximum defensive IQ | 221 of 260 reached the intended receiver, compared with 243 before. There were 22 receptions moving back faster than 0.5 m/s, down from 123. The defense gets more time to contest a longer pass. |
| PUSH from a run against one defender 3.1 m ahead, 24 trials per lane | Straight into the defender, 0 of 24 escaped. With the defender offset 1.8 m, 24 of 24 kept the ball and gained over 5 m. |
| Isolated glancing tackle with no covering defender, 66 loose balls | At 1.67 seconds the neutral stick recovered none. Manual steering and CHASE with a 167 ms reaction both recovered all 66. |
| Open PUSH with DRI 54, 82 or 95 and next command at 0, 10 or 20 frames | All 162 queued ground passes and 162 timed finishes fired on contact. This measures whether the input fired. |

These are controlled exercises. Real match conversion rates will vary. Recheck the controls at 320 px, on WebKit and on device before release.

## Steering and landscape framing

Codex (OpenAI), 27 December 2026. Point the left thumb along the visible pitch toward the runner's feet. At a corner, aim and tap SHORT or CROSS. Leaving the stick centered keeps the aerial assist. A direct tap still chooses a particular player in a crowd.

- [Camera](../../src/game/soccer2/camera.ts) converts a screen direction to a ground direction at the player, ball or receiver. It preserves pressure after the floating stick's single dead zone. Near either touchline, a steady upward carry fades out the camera's outward bias so the camera cannot walk a winger off the field. Landscape follows the carrier between the controls and pulls back on the wing to include the far post. A cross continues toward the box from the flag.
- [Touch input](../../src/game/soccer2/Soccer2.tsx) uses the same pass direction for the guide, two-thumb release and kick. The receiver sets the origin for a queued first-time pass. A called runner sets the origin for a diagonal swipe. A sideways skill remains CUT. A forward PUSH follows the pitch. The keyboard retains its field axes.
- [Renderer](../../src/game/soccer2/render.ts) and [control helpers](../../src/game/soccer2/controls.ts) use the painted model's head and feet, the last camera and the screen shake offset for direct taps. The SHOOT dot reflects the same snapped goal position as the reticle. The last pointer sample counts on the button and on a power swipe. A stationary shooting thumb leaves set-piece stick aim intact.
- Match simulation, automated opponents, save data, rosters, rewards and online messages are unchanged. The FC Mobile [Rivals gameplay update](https://www.ea.com/games/ea-sports-fc/fc-mobile/news/rivals-update-gameplay) informed the emphasis on pass direction and receiver movement. The [mobile gameplay deep dive](https://www.ea.com/games/ea-sports-fc/fc-mobile/news/fc-mobile-gameplay-deep-dive) informed the distinction between subtle steering and sprint touches. The projection and control formulas here are original.

### Measured checks

A standalone V8 harness transpiled the TypeScript sources and ran the test bodies with a small matcher shim. [Ten new aim cases](../../src/game/soccer2/astra-aim.test.ts), 14 camera, 14 controls and 44 flow cases passed. The isolated strict TypeScript check covered the camera, control helpers, simulation and test sources with minimal external declarations. The full React component and renderer were transpiled. Extracted input handlers ran with synthetic events and stubbed view state. Vitest, a browser and physical iPhone checks remain to run for this revision.

| Exercise | Observation |
| --- | --- |
| 24 joystick angles on build, counter and wide starts, both sides, three lens modes | The old direction on the same camera had a median error of 6.37° portrait and 16.39° landscape. The corrected ground line projected within 0.001° in all 2,592 samples. This measures direction before acceleration and collisions. |
| Aim from the ball to visible teammate feet in those starts and free kicks | The intended receiver was selected on 410 of 410 portrait and 514 of 514 landscape attempts. With the old direction on the same images the counts were 386 and 292. Aimed corners selected 164 of 164. These measure selection before kick error or interception. |
| Wide kickoffs in landscape at 568×320, 667×375, 852×393 and 932×430 | Carrier feet within 12 px of a resting control fell from 20 of 24 starts to zero. The same check cleared 43,884 sampled possession frames across 24 seeded attacks per preset and size. A floating stick can still move over play. |
| Held upward sprint, 175 frames across seven starting lanes and both sides | All 252 isolated attempts stayed in bounds, including starts 1 m from either touchline. |
| Terminal pointer coordinates and two-finger releases | 72 button shots, 16 power shots and 64 set-piece stick checks honored the intended aim. All 288 sampled PASS and THRU releases retained their target with or without an 80 ms lead on stick lift. |

The movement and selection samples used 80-grade synthetic sides, the seed `cam`, 320×568 and 393×852 portrait, and the four landscape sizes above. For crowded lanes, a direct tap avoids ambiguity between overlapping directions. Test a real phone with the floating stick and corners on both sides before release.

## Cards, saves and online matches

The match consumes the grades on each card. [Ultimate Team rating](../../src/ut/rate.ts) calls [scoutPitch](../../src/ut/scouting.ts). [arcade.ts](../../src/game/soccer2/arcade.ts) converts the card into a player through [ratings.ts](../../src/game/soccer2/ratings.ts). Draft uses its own player and squad adapter. The six outfield attributes are PAC, SHO, PAS, DRI, DEF and PHY. Goalkeepers use DIV, HAN, KIC, REF, SPD and POS. A player's height has a modest effect on turns and a direct effect on reach. A pace upgrade helps open a gap, while DRI affects tight turns, tackles and trapping a pass. Neither guarantees a finish.

Grades above 99 retain the existing bounded bonus. Missing attributes still default to 60 and a missing height to 181 cm. The match code leaves collectible OVR, identity, saves, currencies and unlocked cards alone. The legacy-card regression builds a lineup including an incomplete card and a 107 OVR card, then checks the original values.

**Protocol bump needed.** The seeded match results change with the engine and the revised player grades. Astra uses soccer rule version 4 in [Draft](../../src/net/match.ts) and [Ultimate Team](../../src/ut/Match.tsx). Both players need compatible clients. [aiProgressFor](../../src/game/soccer2/arcade.ts) adjusts only the solo opponent's skill and defensive context. Online, each phone still simulates both directions with matching inputs. On Rookie the previous rules also gave the rival’s offense an easier route. The solo adjustment fixes that. No account migration or new storage namespace is involved.

## Ultimate Team scouting

Codex (OpenAI) reviewed all 30,352 base catalog entries on 27 December 2026. The following work affects Ultimate Team in [scouting.ts](../../src/ut/scouting.ts). Draft has a separate adapter. No new data download, command, account migration, currency change or revised pack table is required.

- [The builder](../../scripts/build_soccer_cards.py) groups wide midfielders and wide forwards together. An alternate position takes at least 25% of minutes. A winger who also plays fullback, center back or defensive midfield now gets credit for covering that role. The team's record when he played contributes at most two points to that estimate.
- [The existing player index](../../src/ut/cards.ts) provides the same player's raw seasons. A different assignment within one year informs large skill differences, with less weight on goals and assists. Evidence of defensive work fades over three years. This changes his skills without granting an extra squad position. The lookup uses player IDs, so the PSG midfielder Vitinha and the striker Vitinha keep distinct profiles.
- In the league tracking sample, a low overall sometimes obscured exceptional running speed. Thirteen individual pace estimates now follow the season of the measured run and taper further from it. A timed sprint helps estimate PAC. Height and DRI still matter for turning. Seventeen additional player profiles cover roles including goalkeeper distribution, creating from deep and carrying the ball out of defense. Individual estimates retain some weight during lower-rated seasons.
- Passing above 92 on ordinary measured seasons depends more on sustained assists and minutes. A sustained run of non-penalty goals can improve a low finishing grade by up to five points. Historical peak spells without minutes skip both checks. A limited adjustment uses [position weights](../../src/ut/card-face.ts) to keep the face close to its saved overall. A promo or legend also retains at least its season card's grade in each skill.

### Examples at level one

| Player and season | Earlier Astra build | Revised | Effect |
| --- | --- | --- | --- |
| Reece James, Chelsea 2021–22 | DEF 35 | DEF 76 | His W card can recover and challenge. His listed position stays W. |
| Jeremie Frimpong, Leverkusen 2022–23 | DEF 37 | DEF 71 | Both listed W and FB assignments use the same attributes. |
| Micky van de Ven, Tottenham 2024–25 | PAC 54 | PAC 91 | A 71 OVR defender can catch a fast winger. His DRI remains 58. |
| Jackson Tchatchoua, Wolves 2025–26 | PAC 76, DEF 34 | PAC 92, DEF 62 | A quick wingback with room to grow in defense. |
| William Saliba, Arsenal 2025–26 | PAS 56, DRI 56, DEF 96 | PAS 67, DRI 68, DEF 91 | A stronger option to play the ball out. |
| Vitinha, PSG 2024–25 | PAS 78, DRI 80, DEF 89 | PAS 85, DRI 86, DEF 79 | Better first touch and distribution under pressure. |
| Alfred Finnbogason, Heerenveen 2013–14 | SHO 77 | SHO 80 | His 19 non-penalty league goals count toward finishing. |
| Ederson, Manchester City 2024–25 | KIC 82 | KIC 89 | More accurate keeper distribution when used. The current attacking-chance format offers few such passes. |

### Catalog checks

The baseline is the earlier Astra pipeline before this follow-up. It is reproducible from the parent revision of the soccer scouting commit. The comparison uses [the same built catalog](../../src/data/cards-soccer.json) and level-one ratings throughout. The 29,943 season rows include 121 historical peak spells without minutes. The 277 promos and 132 legends each retain at least one strictly higher skill than their paired season card and none lower. All 30,352 IDs and OVRs are unchanged. The skills changed on 5,364 entries.

| Check | Before | After |
| --- | ---: | ---: |
| W cards with another listed FB, CB or DM role and DEF under 45, out of 376 | 375 | 0 |
| Consecutive years with a primary position change and any skill shift of 20+, out of 560 pairs | 196 | 9 |
| Same test with unchanged primary position, out of 3,055 pairs | 24 | 24 |
| Measured season rows at 99 PAS | 38 | 8 |
| Position-weighted face at least three points away from OVR | 71 | 5 |
| Position-weighted face at least five points away from OVR | 13 | 0 |

The adjacent-year comparison uses the same player ID, both years at 75+ OVR and overall differences of four or less, excluding goalkeepers. Transfer stints can yield multiple pairs. Restricting to the same club still gives 154 → 7 large changes out of 449 pairs with a new role. Across eight positions, every skill's mean changed by less than half a point except W defending, up 4.30. The mean absolute weighted-face difference rose slightly from 0.294 to 0.334 as more cards gained distinct skills. The largest residual is 4.95 on the 2022–23 fullback version of Dan Burn. His pace is kept low despite that position's high pace weight.

The [soccer catalog tests](../../src/ut/ratings-soccer-astra.test.ts) check positioning, pace and agility in the match adapter, keeper distribution, secondary roles, position-wide averages, old level reconstruction, and every promo and legend. Run them from the project root.

~~~sh
PS_SPORT=soccer npx vitest run --maxWorkers 1 --minWorkers 1 src/ut/ratings-soccer-astra.test.ts
~~~

### Rating evidence and limits

The FC Mobile gameplay notes below informed how distinct skills should feel. These are original estimates. The public EA player profiles linked here come from the console game. They provide secondary comparisons, with no claim of exact historical FC Mobile attributes. The external research sampled outliers. The whole catalog was checked programmatically.

- [Premier League sprint tracking](https://www.premierleague.com/en/news/3884168), [updated speed leaders](https://www.premierleague.com/en/news/4573557/the-fastest-premier-league-players-ever-include-micky-van-de-ven-kyle-walker-mohamed-salah-adama-traore), [Bundesliga on Van de Ven](https://www.bundesliga.com/en/bundesliga/news/micky-van-de-ven-who-is-wolfsburg-s-lightning-fast-dutch-defender-23943), [Wolves on Tchatchoua](https://www.wolves.co.uk/news/mens-first-team/20250819-scout-report-jackson-tchatchoua/) and [Wolves on Traoré](https://www.wolves.co.uk/news/club/20230603-wolves-studios-the-holy-month/) informed pace and physical style. Compare [Van de Ven](https://www.ea.com/games/ea-sports-fc/ratings/player-ratings/micky-van-de-ven/264453), [Tchatchoua](https://www.ea.com/games/ea-sports-fc/ratings/player-ratings/jackson-tchatchoua/262937) and [O'Shea](https://www.ea.com/games/ea-sports-fc/ratings/player-ratings/dara-o-shea/235405) for different relationships between acceleration and sprint speed.
- [Chelsea on James](https://www.chelseafc.com/en/news/article/end-of-term-report--reece-james-s-2021-22), [Liverpool on Milner](https://www.liverpoolfc.com/james-milner), [Manchester City on Gvardiol](https://www.mancity.com/news/mens/josko-gvardiol-etihad-player-of-the-season-2024-25-63884984) and [Newcastle on Burn](https://www.newcastleunited.com/en/teams/mens-team/dan-burn) informed role changes. Compare [Saliba](https://www.ea.com/games/ea-sports-fc/ratings/player-ratings/william-saliba/243715), [Frimpong](https://www.ea.com/games/ea-sports-fc/ratings/player-ratings/jeremie-frimpong/253149), [Gvardiol](https://www.ea.com/games/ea-sports-fc/ratings/player-ratings/josko-gvardiol/251517) and [Kimmich](https://www.ea.com/games/ea-sports-fc/ratings/player-ratings/joshua-kimmich/212622).
- [UEFA on Vitinha](https://www.uefa.com/uefachampionsleague/news/02a0-1f65c82bbbf8-d1b7b89aaf71-1000--champions-league-performance-insights-vitinha-s-magic-under/), [the Premier League on Fernandes](https://www.premierleague.com/en/news/4615664/fernandes-breaks-premier-league-record-with-21st-assist-of-the-season), [UEFA on Finnbogason](https://www.uefa.com/uefaeuropaleague/news/0217-0e8b30b3b266-4073ccceba08-1000--finnbogason-set-for-real-sociedad-switch/) and [Manchester City on Ederson](https://www.mancity.com/news/mens/goalkeepers-review-2024-25-ederson-ortega-moreno-63887430) informed passing and finishing. Compare [Vitinha](https://www.ea.com/games/ea-sports-fc/ratings/player-ratings/vitinha/255253), [Fernandes](https://www.ea.com/games/ea-sports-fc/ratings/player-ratings/bruno-fernandes/212198), [Ødegaard](https://www.ea.com/games/ea-sports-fc/ratings/player-ratings/martin-degaard/222665), [Ederson](https://www.ea.com/games/ea-sports-fc/ratings/player-ratings/ederson/210257) and [Raya](https://www.ea.com/games/ea-sports-fc/ratings/player-ratings/david-raya/220901).

## Public gameplay references

The primary reference was EA SPORTS FC Mobile. These are design comparisons. Perfect Season keeps its own pitch, controls, timing, formulas and assets.

| Source | Design question | Perfect Season decision |
| --- | --- | --- |
| [FC Mobile gameplay deep dive](https://www.ea.com/games/ea-sports-fc/fc-mobile/news/fc-mobile-gameplay-deep-dive) | How should sprint, agility, height, tackling and power shots feel different? | A longer sprint touch is vulnerable. A slow cut protects the ball. A longer release offers pace with more risk. |
| [FC Mobile 2025 gameplay improvements](https://www.ea.com/games/ea-sports-fc/fc-mobile/news/gameplay-improvements-2025) | Can a skill move create space while a chasing defender still challenges? | A well-timed flick lets the receiver turn immediately. His dribbling and momentum shape the exit. The defender stays active. |
| [FC Mobile Rivals gameplay update](https://www.ea.com/games/ea-sports-fc/fc-mobile/news/rivals-update-gameplay) | Can passing respect the thumb, receiver momentum and open space? | The receiver moves through a playable lead. A tap chooses a player and the stick can override a called run. |
| [FC Mobile 26 gameplay update](https://www.ea.com/games/ea-sports-fc/fc-mobile/news/fc-mobile-26-update-gameplay) | How do lofted balls, crossing under pressure and physical headers stay contestable? | Long lofts trade speed and accuracy for height. Crosses consider the nearest marker. Headers consider position relative to the ball. |
| [FC Mobile 27 update](https://www.ea.com/games/ea-sports-fc/fc-mobile/news/fc-mobile-27-update) | Can attackers check their run and defenders avoid a single rushing pack? | Runners brake near the line. The closest defender presses, another covers, and the others mark. |

The fourth action also draws on the FC Mobile gameplay deep dive above, particularly its knock-on and the cost of consecutive skills. The [eFootball mobile manual](https://img.konami.com/efootball/s/img/manual/ef23_mobile_manual_en.pdf) was a secondary reference for sharp touches and steering. This game uses a contextual tap, a separate field flick and its own ball simulation.

Secondary references were the [FC 26 console gameplay notes](https://www.ea.com/games/ea-sports-fc/fc-26/news/pitch-notes-fc26-gameplay-deep-dive) on first-time passing and the [public FC player breakdown](https://www.ea.com/games/ea-sports-fc/ratings/player-ratings/kylian-mbappe/231747) showing how pace, agility, balance and ball control can differ on one player. The console ratings are a qualitative cross-check. The engine uses the game's own available attributes and does not purport to match proprietary FC Mobile data.

## Verification before the open play follow-up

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
PS_SPORT=soccer npx vitest run --maxWorkers 1 --minWorkers 1 src/game/soccer2 src/game/play-feedback.test.ts
PS_SPORT=soccer npx vite-node scripts/audit_astra_soccer.ts 150 beeline,pilot,rival,turn,delivery,attributes,range
~~~

[Astra flow tests](../../src/game/soccer2/astra-flow.test.ts) cover both wings, first-time release and cancellation, the power shot, user-called runs, a glancing tackle, trapping a slipping ball, offside, old card shapes and online versus solo simulation. [Golden checks](../../src/game/soccer2/golden.test.ts) pin attacks to `0e45a01b6a4f83`, matches to `12924dee2dc022` and shootouts to the unchanged `13ebc2208d1307`. The intentional rebase is logged in the [studio handoff](../studio-overhaul/soccer.md).

Device checks used isolated localhost sessions, Chromium touch emulation and WebKit with synthetic pointer drags. Verified steering, calling a run, cutting, normal and power shots, cancellation, free-kick bend, paired stick and pass inputs, and pausing during a shot. The control guide was checked for horizontal overflow and a reachable Back button at 390×844, 320×568 and 740×360. A WebKit navigation during audio preload interrupted four arena sample requests in the multi-sport lab. With the queue allowed to finish before navigation, all samples fetched and decoded on both screens and no page errors appeared. Physical iPhone timing, speaker mix, haptic strength and a live match between two installed devices still need device checks.

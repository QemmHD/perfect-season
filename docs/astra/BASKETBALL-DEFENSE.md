# Playing defense in Astra basketball

Codex (OpenAI), 27 December 2026. This adds playable defensive possessions to local fixtures. The opponent attacks using its existing lineup, tactics and difficulty. The [basketball guide](BASKETBALL.md) covers offense, the mobile and console benchmarks and skill ratings. This controller, camera behavior and pose timing are original to Perfect Season. They use the existing models, rigs and sounds.

## The first possession

Follow the gold ring. Hold **PRESS** to meet the dribbler. Tilt the stick to shade the shoulder you want to take away. Let go of PRESS to recover energy and use the stick freely. Tap a teammate or their edge marker to control that defender. **SWITCH** picks another defender near the threat. Releasing the controls lets the team resume its normal coverage.

| Main button | Read | Payoff and risk |
| --- | --- | --- |
| STEAL | Get square, wait for a teal arc and tap once on a low bounce or crossover. | Ball security can beat a good read. A lunge out of reach gives the offense a step. |
| PICK | Watch the lane and tap as the pass crosses your path. | A neutral stick steps into the passing lane briefly. You can steer through it. A high lob can sail overhead. |
| BLOCK | Watch for lift. Jump a little before the ball leaves the hand. | The hand needs height and proximity. A late press cannot reverse the release. Mistiming leaves space for a rebound. |
| BOX OUT | Tap while a shot is in the air. | Get between your assignment and the basket. Moving the stick takes over again. |
| BOARD | Chase the bounce marker and jump near the ball. | Position, reach, rebound skill and vertical matter. An offensive rebound keeps the turn live. |

The arc marks a chance to make a play. A second short arc is visible on the other side of the ring when the dribbler masks the first one. Orange warns about fatigue or a missed lunge. On a shot, OPEN warns of danger to the defense and HEAVY or SMOTHERED signals a good contest.

## Code and boundaries

- [stop.ts](../../src/game/hoops2/stop.ts) implements [StopSession](../../src/game/stops/types.ts). Pass the attacking five, optional attacking bench, defending five, both kits in normal order, court, original seed, zero-based index, skill, defensive IQ and the same series object throughout one chronological fixture. The attack wears their kit. The guard wears ours.
- The series object keys an in-memory WeakMap. The rival uses the same `ai:` seed, [pilot](../../src/game/hoops2/autopilot.ts), 60 Hz step, 40-second safety cap and [possession accounting](../../src/game/hoops2/game.ts) as autoplay. A late first entry simulates earlier possessions hands-off. Fatigue, substitutions, halftime and streaks persist across subsequent turns. A new object starts fresh. Reconstructing a partial game with a new object cannot recover earlier manual decisions.
- [guard.ts](../../src/game/hoops2/guard.ts) reads button edges, selection, pressure and movement. A low bounce lasts as little as seven ticks. Eleven extra ticks of input tolerance apply to that same handler and defender. Distance and facing are checked at the tap. A switch, changed ball carrier, pass or gather clears the window. A steal has 1.85 seconds of recovery before another steal. Other challenges can recover sooner. A lane attempt lasts up to 210 ms and shares the same one-attempt-per-defender list as automatic interceptions. Its roll accounts for the original passer.
- [engine.ts](../../src/game/hoops2/engine.ts) consumes an optional [guard order](../../src/game/hoops2/types.ts) through the existing movement, collision, screen and momentum code. The selected player can swat during a rising assisted contest once. A physical challenge contributes to the existing block roll 80–580 ms after input, strongest near 300 ms. The shot must still be contested. Other players retain their assignments. With no defensive input the usual simulation continues. No save keys, card stats, roster IDs, online messages or replay formats change.
- [camera.ts](../../src/game/hoops2/camera.ts) fits the defender, rim and ball together. It limits the pan during a switch. The same projection at the selected player's feet converts stick directions. Wide and reduced motion keep the steady rail. [render.ts](../../src/game/hoops2/render.ts) draws selection, pass and bounce cues, low reaches, passing-lane lunges, swats and planted box-outs. A win puts the ball at the defender's hand in the final frame. Classic quantizes gestures to limit sprite generation. 3D follows game time. Drawing reads state without consuming a simulation roll.
- The session draws in CSS coordinates with a separate high-resolution backing. A fresh live draw enables court sounds. Repainting, headless play and earlier simulated turns are quiet. The shared host owns control placement, result audio, pause and scoring.

## Checks

Run `npx vitest run src/game/hoops2/guard.test.ts` for focused checks. The 14 cases cover idle and late-entry parity, repeatable manual results, movement, pressure, selection, steal and pass windows, release timing, stance changes, boards and camera projection. The existing gameplay, determinism, golden, footwork, reads, shot-read and timing suites also passed locally.

The following are development measurements on synthetic squads. They measure the scripted policies below. They are unsuitable as predictions of human scoring rates.

| Defense versus offense | Hands-off | Timed reads | Repeated taps |
| --- | ---: | ---: | ---: |
| All 79 vs all 79 | 1.063 | 0.773 | 1.813 |
| Varied squads | 1.117 | 0.852 | 1.125 |
| All 65 vs all 90 | 1.875 | 1.805 | 1.914 |
| All 90 vs all 65 | 0.516 | 0.156 | 0.352 |
| Varied, skill 0.52 and IQ 0.41 | 0.891 | 0.664 | 0.984 |
| Varied, skill 0.95 and IQ 0.98 | 1.195 | 0.984 | 1.219 |

Each entry is rival points per possession across eight 16-turn fixtures, seeds `check0` to `check7`, skill 0.84 and IQ 0.63 unless specified. Varied squads use [synthSquad](../../src/game/hoops2/harness.ts) with matching `a` and `d` seed suffixes. Timed reads held PRESS, checked for an exposed dribble every fifth tick, jumped on the rise, boxed out and pursued misses. Repeated taps held PRESS and tapped every six ticks from tick one. Additional pressure, jumping and wrong-direction controls on the first two matchups brought the total to 3,072 possessions. All 768 idle marks matched autoplay. Holding PRESS alone conceded 1.070 against the matched 79s. In a separate varied-squad lane test, 38 of 124 attempted interceptions succeeded and 47 lunges missed the lane. Chasing every pass carries real risk.

At simulated display rates of 60, 30 and 20 Hz, a scripted tap 200 ms after observing the arc qualified for a steal roll on 92.6%, 91.7% and 93.0% of attempts for the matched 79s. The same test with no grace measured 22.4%, 22.3% and 18.9%. Varied-squad rates rose from 6.6%, 7.3% and 6.4% to 81.6%, 81.4% and 80.4%. Eligibility still requires winning the steal roll. Slower reactions can miss.

A 60 Hz projection probe covered 93,140 frames across 320×568, 393×852, 430×932, 852×393 and 568×320 layouts. It used 12 first possessions, PRESS in Live and Close, and a forced switch every 100 ticks with an oscillating stick in Live and reduced Wide. Projected ball and rim centers stayed inside every tested box. The defender's head and feet each stayed inside at least 99.5% of samples per layout and mode. During a pan an edge marker can appear briefly. Maximum rim displacement was 11.5 CSS pixels in one frame. With forced Live switches at 430×932, both ends of the defender were outside in 16.31% of samples with the defender anchor disabled and 0% with it enabled.

Local Playwright WebKit checks used a temporary offline host and synthetic lineups. Checks included direct taps, SWITCH, PRESS, action input, rotation, canvas density, 3D and classic models, sounds and the result screen. This does not establish on-device iPhone performance, haptic strength or audio latency.

## Steering through a camera turn

Codex (OpenAI) followed up after a WebKit touch check exposed a rightward shuffle that drifted down the screen as the camera moved. The inverse stick projection was correct on a still frame. The shot was tightening and turning around the rim at the same time as the defender moved.

During direct stick movement near the dribbler, [camera.ts](../../src/game/hoops2/camera.ts) offsets that lens movement around the defender's current floor position. It still renders the athlete's own momentum, protects the basket and ball, and returns to the usual pan between 12 and 17 feet away. Very short landscape windows have less clearance beneath the scoreboard, so they use a slower camera turn. PRESS, hands-off play, offensive controls and shot tracking retain their existing camera logic.

The [camera test](../../src/game/hoops2/camera.test.ts) checks a 400 ms shuffle through a crossing drive on six screen sizes in both directions of camera rotation at 20, 30, 60 and 120 Hz. A separate 393×852 simulation started four cardinal stick inputs at five points in 14 seeded openings. In the 250 trials with an uninterrupted 400 ms dribble, the mean angle between the commanded stick and the defender's actual on-screen travel fell from about 48° to 18°. Errors over 60° fell from 67 to 13. At 600 ms the mean fell from 34° to 9° across 238 trials. Reversing an existing sprint still takes time, especially on the first few steps. On a forced-switch run, all 47,745 additional ball and rim projections in Live, Close and reduced Wide stayed in the tested boxes.

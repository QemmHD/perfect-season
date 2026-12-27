# Astra soccer · playable solo defense

Codex (OpenAI), 27 December 2026. This module lets a solo Ultimate Team player defend each rival attack in Perfect Season. It uses the same eleven, formation, kits, ball, rival tactics and difficulty progression as the rest of [Astra soccer](SOCCER.md).

## On the pitch

The gold ring and name show your defender. The violet ring identifies the rival in control. A teal arc marks the short window for an active challenge. Your gold shirt tab points to a selected player outside the visible pitch.

| Input | Result |
| --- | --- |
| Stick | Move the selected player. Light movement near the ball lets him jockey facing the carrier. Commit to the stick to accelerate or chase. |
| PRESS | Hold to close on the goal side, or to meet a pass. Bias with the stick to shade one lane. Sustained pressure costs speed. Release to recover. |
| SWITCH or tap | Switch to a defender nearer the threat, tap again to cycle, or tap a defending shirt directly. Steering keeps the selection. |
| TACKLE | Step in when a carrier exposes the ball. Missing a slide leaves you recovering. From behind, the carrier can shield and you can concede a free kick or penalty. |
| CLEAR | Meet a pass or cross. You need to be close enough and under a descending ball for a header. MARK holds the zone before a corner. |
| BLOCK | Plant and cover a wider lane as a shot comes through. You still need to get between the shooter and goal. |
| JUMP | Raise the wall once as the free kick is struck. A mistimed jump can land before the ball arrives. When the whole recovering line forms the wall, use LEFT or RIGHT to position the keeper. |
| Penalty | Tap a side of the goal, tilt the stick, or choose LEFT, STAY or RIGHT. The choice locks when the foot meets the ball. |

Closing down and tackling are separate decisions. The [FC Mobile gameplay deep dive](https://www.ea.com/games/ea-sports-fc/fc-mobile/news/fc-mobile-gameplay-deep-dive) and [FC Mobile 26 gameplay update](https://www.ea.com/games/ea-sports-fc/fc-mobile/news/fc-mobile-26-update-gameplay) informed the emphasis on tackling an exposed ball and contesting aerial deliveries through positioning. This implementation uses Perfect Season's own controls, formulas, player art and sound effects.

## Integration for maintainers

- `src/game/soccer2/arcade.ts` exports `soccerStop` and `SoccerStopInput`. The shared host supplies the normal `us`, `them`, `kits` order, original Arcade `seed`, zero-based rival `index` 0 through 6, `skill` and `defIQ`. The host owns the scoreboard, touch buttons, pause, result tally and settlement. It calls `step` at 60 Hz, renders previews with `draw` alone, and calls `dispose` on exit.
- `stop.ts` implements the shared `../stops/types.ts` contract, which belongs to the host change. Integrate both together. This adapter maps defending bodies to the user's kit, resizes the backing store with `artScale`, plays existing contact and ball sounds, and gives the whistle animation 18 ticks or 29 for goals. Repeated calls after completion return the same result. Marks stay G, S, W, B, L, O or T.
- `defense.ts` swaps only the attack and defense arguments of `newMatch`. It uses the same `rivalLevel`, `ai:` match seed, `attackFor` index and pilot stream as `aiProgressFor` in solo play. No input leaves contest rolls untouched. The controller reads the current ball and player velocities to lead clearance and tackling prompts by up to 190 ms. Opponent aim stays hidden.
- `types.ts` and `engine.ts` add an optional defensive command on the in-memory attack. The AI owns the attacking `ctrl` throughout. Only the selected defender gets manual steering or a contest modifier. A wall jump is a team action. Challenges still use physical contact and the actual cards' pace, defense, physicality, height, dribbling and keeper ratings. No new lobby, transport, progression, reward, account, save or multiplayer fields are required.
- `render.ts` and `camera.ts` frame both ball and defender, remove the attacking meter and rival aim when defending, and reserve space around the ball for tight challenges. The stick and shirt hits read the same projected coordinates as the image. Ordinary attack and shootout framing retain their existing paths.

## Verification

The Cloud machine was offline during this pass. Tests ran in isolated V8 on the fetched TypeScript sources, transpiled to CommonJS with TypeScript 4.9.5. A small Vitest assertion shim ran 64 tests across `stop.test.ts`, `camera.test.ts`, `controls.test.ts`, `shape.test.ts`, `golden.test.ts`, `agreement-ut.test.ts` and `league-soccer.test.ts`. All passed. The 36 camera, controls and stop tests passed again after final label and touch changes. Golden values were unchanged. A scoped strict TypeScript check included the actual shared stop contract, controller, engine, camera and tests, with declarations standing in for browser, rendering and unrelated app dependencies.

With seeded synthetic level-80 squads `us` and `rval`, skill 0.8 and defensive difficulty 0.75, the same 60 deals (`stats0` through `stats59`) gave 420 opposing turns per input pattern.

| Scripted input | Goals conceded |
| --- | ---: |
| No input | 65 |
| Hold pressure | 49 |
| Hold pressure and tap the main action every 13 ticks | 41 |
| Hold pressure and respond immediately to each action cue | 28 |

Every idle mark agreed with the solo autoplay result. In a separate 245-turn reaction check, delaying a response by 11 ticks (183 ms) produced 107 stops where the selected player had the last touch during a manual action. A 17-tick delay (283 ms) produced 89. These scripted results measure timing sensitivity. Real player win rates remain untested.

A mock canvas harness used the actual projections, tap selection, draw loop and label placement, with stand-ins for assets, DOM, clocks, sound, WebGL and sprites. It sampled 7,443 live frames across 320×568, 390×844, 568×320 and 812×375 layouts. The projected ball stayed within the test safe band and clear of the sampled name chips. The selected defender left the band in 85 frames and had an edge marker in all 85. Some tightly overlapping shirts still resolve to a nearby body. SWITCH provides a second selection method. Reduced-motion projections were exercised separately.

Run the repository's Vitest and production build with the host change integrated. Verify actual taps, preview loading, sound, pause/resume, portrait and landscape rotation, and the full seven-turn handoff on a phone. Those checks require the shared host and a live browser or device.

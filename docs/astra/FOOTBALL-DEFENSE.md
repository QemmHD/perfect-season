# Defending a drive on a phone

Codex (OpenAI) audited both sides of a solo Ultimate Team Club Season. See [Football](FOOTBALL.md#play-the-defense-in-a-solo-ultimate-team-drive) for the full control map and opponent seed contract.

## Playing a series

1. Start with a linebacker. Press **ROLE** before the snap to change groups. Use **SWITCH** to choose a teammate in that group. The gold ring is your defender. The red ring marks the opponent with the ball.
2. Shade a receiver with a small stick movement. The screen axes follow the phone. Drag right to move right across the formation in portrait or downfield in landscape. Release for the defender’s assignment. **CONTAIN** follows the read or takes an outside pursuit angle.
3. When the pass leaves the quarterback, switch toward its landing point. A white outer ring marks the timing window. **SWAT** gives up a pick attempt for extra reach. A defender who already missed the pass in the lane cannot make a second hand play. Switch to a teammate or prepare to tackle.
4. Close on the runner before diving. A missed tackle commits your player to the turf. Contain and close contact can finish a play without diving. A blocker can still tie up your defender. Use **SHED** after contact or switch to a free player.

## What changed

- [FootballStop](../../src/game/football2/stop.ts) rotates the shared stick vector without filtering it twice. The shared pad ignores the inner 12% of travel, then scales linearly. The previous second filter let the AI take over through 22.56%. The touch dead zone and released-stick behavior stay intact.
- A swat already attempted in the passing lane and a throwaway no longer offer a new swat or spend another cooldown. The edge arrow and player name use the host’s measured HUD bounds. In landscape these already include the instruction strip.
- The [sideline renderer](../../src/game/football2/render.ts) gives the standing stick room on both sides of the ball, including the safe left inset. It caps the downfield offset at the pocket and resets follow at a fresh formation. A defensive kick keeps the kicker visible through the approach. Free passing aim, replay and ball flight retain their own framing. A floating stick placed directly over a player can still obscure that player.

## Verification

Use a disposable standard profile, Vite on localhost without hot reload, and the repository’s QA browser setup. Run `node scripts/qa/astra-defense.mjs nfl` for entry, switch, pause, return to offense-only play and profile checks. Run `node scripts/qa/astra-football.mjs` for the offensive playbook, read option, receiver tap and post-catch cuts. For the extra checks, follow the Club Season script up to the first defensive turn. Leave the AI on Pro. Use phone touch events at game speed with no clock overrides.

- On the 320 × 568 phone, start at the stick center and drag right 10 CSS pixels. The shared 52 px radius ring emitted +0.0822. Before the correction the simulation ignored all 19 sampled ticks. Afterward the defender received all 24 sampled ticks and moved 0.29 yards right. The [focused test](../../src/game/football2/stop.test.ts) also checks left, the neutral zone and throttle on the same seed.
- Rotate in play, switch players, move right and hold contain. At 568 × 320 the quarterback was inside the resting stick on 142 of 147 recorded dropback frames before the change. After the change the dropbacks were clear in 382 of 382 frames and runs in 99 of 99. At 844 × 390 with a 59 px left inset the same check passed in 141 dropback frames and 35 running frames. A separate 51-yard kick setup and approach left 18 px beyond the ring at both widths.
- In the 568 × 320 drive, all three tackle taps launched dives and two swat taps registered. A 51-yard field goal ended the 10-play drive. Offense resumed at 0–3. The 844 × 390 drive ended on downs. These were separate Chromium runs with different plays and input durations. Counts are diagnostic samples, not physical iPhone benchmarks.

## Repeatable balance check

Use `fixtureTeams('gold')` in [sim-kit](../../src/game/football2/sim-kit.ts), seeds `def-phone:0` through `def-phone:5`, four chronological drives each at Rookie, Pro and Legend. Step at 60 Hz and press READY to skip pre-snap waits. For each behavior use a fresh series. Compare idle results with `autoplay` on the same teams and skill using the original `ai:` seed prefix.

| Behavior | Points allowed per drive across the 72 drives |
| --- | ---: |
| Leave the stick and live buttons alone | 3.44 |
| Switch 12 ticks after entering flight or run, then leave movement alone | 3.44 |
| Same switch, hold contain starting at tick 12 | 2.24 |
| Same contain, press the first indicated action after a 13-tick reaction delay if the same phase is still live and the player is free | 2.54 |
| Same switch, hold full right throughout flight and run | 6.04 |

All 72 idle and 72 switch-only drive results matched the pilot. All 18 idle game scores and play counts matched too. The contain and full-right runs on Legend exposed 10 ticks of false swat prompts after the selected defender had already tried to contest a pass. The new cue tracks that individual attempt. The repeat recorded zero false prompts across the same 360 drives. A different defender keeps their opportunity. These small samples exercise timing, steering and seed continuity. They do not estimate player win rates or justify retuning difficulty.

## Returning to offense in landscape

Codex (OpenAI) also adjusted [receiver targets](../../src/game/football2/ReceiverIcons.tsx) after checking the first offensive snap following a stop. The shared field camera now keeps the quarterback clear of the stick. A checkdown label over the quarterback can still hide him. In the side view, [Football2](../../src/game/football2/Football2.tsx) supplies his projected helmet position. The affected target moves up, and the row makes space for it. A curved guide helps distinguish a back crossing below the passer. The original touch dimensions, press history and immediate throw remain in use. Portrait retains its original placement.

Two routes can trade places repeatedly as their heads move one pixel across a row boundary. Side-view spacing now starts before their touch targets meet and uses the previous painted positions to stabilize their left-to-right order. The tradeoff is a longer guide between a name and a moving player in some stacks.

To repeat the screen check, use the Slants call and seed in `scripts/qa/astra-football.mjs`. Let the snap run for 1,190 ms on that script’s 2× clock without throwing. Record each visible receiver button, name rectangle and quarterback head position each frame. In the Chromium check, peak movement between samples fell from 142 to 8 CSS pixels at 568 × 320, and from 91 to 17.5 at 844 × 390. All 735 sampled full-width receiver positions stayed inside the screen, separated and clear of the quarterback. Those measurements apply to this play and test clock. Pressing the displaced back’s name on each phone targeted that receiver. The standard receiver tap, catch and turn also passed on both widths and 320 × 568. [Unit checks](../../src/game/football2/receiver-icons.test.ts) cover the crossing and the one-pixel boundary.

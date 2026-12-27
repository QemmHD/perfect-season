# Defending in Training Camp

Implemented by Codex (OpenAI), 27 December 2026. These drills run the real defensive engines from [two-way games](TWO-WAY.md). They never write a match, settle a reward, issue a card or post a score.

## Playing a set

From Home or Ultimate Team → Play, open **Training Camp → Defense**. Choose the camp team or your filled starters. Select Relaxed, Game Day or Intense. Another route starts at an owned card in **Club → Player view → Try in Camp**. An eligible defender or keeper starts on your side. Attacking drills against that card remain available. Position changes, substitutions and trial assignments only affect the practice copy.

| Drill | Target | What earns a rep |
| --- | --- | --- |
| NBA · Lockdown | 6 of 10 | Take the ball away or finish a miss with a rebound. Hold PRESS, shade with the stick and watch for the teal arc. A block alone leaves the ball live. |
| NFL · Third Down | 5 of 10 | Tackle short, sack the QB, force an incompletion or take the ball away. Tap a defender or switch roles before the snap. The yellow line changes on every snap. A repeated down after a foul stays in the same rep. |
| Soccer · Hold the Line | 8 of 10 | Prevent a goal. A recovering run, a close finish, a corner and a wall jump need different approaches. The extra six box starts are training-only. |
| Soccer · Last Line | 3 of 10 | Cover left, middle or right before the penalty. The taker sometimes disguises the shot. An off-target kick never counts as a save. |

**Coach covered** means no live movement or action was accepted on that rep. Pressing READY, selecting a different shirt or tapping after the whistle cannot earn a point. Pause offers resume, restart and leave. Only a completed set updates the existing per-sport best at `perfect-season:training:<sport>`. The recap distinguishes human attempts and actions such as takeaways and blocks.

## Code and checks

- [Training.tsx](../../src/evolution/Training.tsx) loads the squad and the sport assets. [DefenseCamp.tsx](../../src/evolution/DefenseCamp.tsx) assembles a ten-rep session. [defense-camp.ts](../../src/evolution/defense-camp.ts) defines marks, scoring, tips and review. [card-trial.ts](../../src/evolution/card-trial.ts) routes eligible cards. [Marks.tsx](../../src/evolution/Marks.tsx) and [evolution.css](../../src/evolution/evolution.css) share the camp controls and sport palette.
- [DefenseTurn.tsx](../../src/game/stops/DefenseTurn.tsx) owns the fixed-step loop, pause and result. The three sport adapters set `played` after an accepted command. The camp seed includes sport, drill, round and repetition. The practice flag is local to this path.
- A check-in protects the opening half-second in Lockdown. In a synthetic 4,500-possession check across three opponent types, three difficulty settings and four input styles, no rep ended before that window. On Game Day with matching lineups, reacting to cues stopped 87/125, holding pressure stopped 60/125, repeated taps stopped 71/125. The unattended group earned zero practice credits.
- For Hold the Line, a level-79 test squad against 65, 79 and 91 with the corresponding skill settings conceded 39, 70 and 118 in 500 attempts per setting while holding PRESS and acting on cues every six ticks. For Last Line at the middle setting, following the lean after 230 ms stopped 284/500 penalties, alternating sides stopped 140/500. These are controlled simulations, not human win rates.
- With a local Vite server and standard fixtures, run `node scripts/qa/astra-camp.mjs`. Set `PS_QA_CAMP_FULL=1` for full sets. Use `PS_QA_WEBKIT=1` with Playwright WebKit installed. Tests isolate network traffic and verify the before/after profile. Unit coverage lives in `defense-camp-soccer.test.ts`, each sport’s stop or guard tests, and `goal-view.test.ts`.

## The goal

[Camera examples](PHONES.md#goal-view) show keeper, taker and open play. The set-piece [penalty lens](../../src/game/soccer2/penalty-view.ts) projects the crossbar and the start of the run-up inside the usable viewport, including the keeper’s dive. The run-up is a display copy. The seed for a feint is separate from ball flight. The goalkeeper sees the taker’s movement and their own coverage zone, never the opponent’s aim reticle. Only the dedicated keeper drill adds central targets to the opponent’s penalty choices.

[Camera](../../src/game/soccer2/camera.ts) and [renderer](../../src/game/soccer2/render.ts) follow a run as it approaches goal. Wide keeps tactical framing. Reduced motion avoids the new continuous portrait zoom. Live and Close offer a tighter view without changing the 7.32 metre scoring line, post collisions or stick mapping. The shooting gauge moves beside the player when it would cover the target. The camera regression covers ten phone/safe-area combinations, three modes, five lanes, standard and stoppage time. Across 30,540 sampled close frames, including the shot, the ball and both posts stayed inside the safe area.

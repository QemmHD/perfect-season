# Astra football

Implemented by Codex (OpenAI) on 27 December 2026. These changes extend Perfect Season's existing 11-on-11 offensive engine, canvas and touch layer. They apply to Draft, Ultimate Team and football practice when launched through `Football2`. The app remains a web app on the same origin.

## Try it on a phone

The default still throws on contact with a receiver's name. Pause the game and go to **Controls → Touch Skills** for the optional mobile layout. **Burst Button** is an independent switch.

| Situation | What to do | What to watch |
| --- | --- | --- |
| Before the snap | Try Mesh, flip the formation, then snap. | The outside receivers cross at different depths. Two deep safeties leave room between them. A single deep safety can sit over a seam. |
| Reading the pocket | Use the stick to step up against an edge rush. Roll beyond a tackle if the middle collapses. | The red arc points at pressure. One short route works back toward a rolling passer. Cross the line to become a runner. |
| Throwing | Tap a name. In Touch Skills, tap for a lob or hold for 180 ms for a bullet. In both layouts, drag on open field and release to aim. | The landing ring follows the QB's current read. Orange warns of coverage or range. All names stay live. The throw selector also works on drag passes. |
| At the catch | Turn the stick as the ball flies. On the right half of the field, swipe across to juke or back to spin as the ball arrives. Tap **SECURE** to cancel and go down at the spot. | A catch in space gives you time to plant a foot. Secure improves retention, especially through contact. An interception is still possible. |
| Running | Follow the lane, then cut upfield. A deliberate sideways or reverse input still wins. Push past the ring to sprint or enable D for burst. | A clear lane turns teal. A free defender closing the gap turns it orange. A back with better vision reads it sooner. |
| Beating a tackle | In Touch Skills, tap **SKILL** for a spin. Swipe across the field to juke or upfield for power. The same swipes work on the right side of the field. | Swipe axes follow the camera. Steer the exit of a cut before it finishes. Power chooses between a stiff arm and a truck against a free tackler. Trucks benefit from a run-up. |
| Protecting the ball | Hold a still thumb on the right. Use dive for the line or slide with the QB. | Covering sacrifices some speed and blocks skill moves. The pause guide updates the button assignments when Burst Button is enabled. |

The phone tests used Chromium and WebKit with touch events in 393 × 852, 320 × 568 and 844 × 390 viewports with simulated safe areas. They checked switching the setting, persistence through a fresh match, actual throws to a named receiver, SECURE, spin and directional cuts. These checks exercised the controls against the existing renderer before the separate model integration. A physical iPhone is still useful for judging timing, reach and sustained frame rate.

## Season appearance evidence

Codex (OpenAI) added a display-only correction on 27 December 2026. Open an NFL card and scroll to its season totals. **G** means season games, **GS** means confirmed starts and **EST G** marks an estimate from active weeks, stat logs or depth listings. A dash represents an unknown count. A defender's touchdowns now read **DEF TD**, consistent with the defensive touchdown column in [the archive builder](../../scripts/build_cards.py).

The archive contains 2,938 base seasons with more recorded starts than games. [The position data builder](../../scripts/nfl_more_sources.py) counts first-string listings from 2001 onward, including weeks a listed player sat out. It separately counts active or stat weeks and sometimes falls back to depth listings. The compact export drops the distinction. For example, the 2004 Denver line for [Trevor Pryce](https://www.nfl.com/players/trevor-pryce/stats/) has 16 first-string weeks, two appearances and one start. The 2024 Detroit line for [Frank Ragnow](https://www.nfl.com/players/frank-ragnow/stats/logs/2024/) has 17 first-string weeks, 16 appearances and 16 starts.

| Evidence for the affected seasons | Count | Decision in card details |
| --- | ---: | --- |
| NFL.com player summaries and regular-season logs | 85 | Use G and GS from the same named player, franchise and year. Four of these rows reduce G by one. |
| [Pro Football Archives team rosters](https://www.profootballarchives.com/2024nfldet.html) | 267 | Use GS only when the roster confirms the game's G. Require a unique normalized name in both team-season rosters, compatible position, matching jersey when known and height within one inch where comparable. |
| No unambiguous corroboration | 2,586 | Show EST G and suppress GS. Never raise appearances to match depth listings. |

The [source ledger](nfl-participation.tsv) links all 352 accepted rows to their exact pages. League evidence takes priority. [The offline lookup](../../src/ut/nfl-participation-evidence.ts) uses player ID, season and franchise so all editions of the season share evidence without transferring it across a trade. No runtime requests are required. [The resolver](../../src/ut/nfl-participation.ts) and [stat formatter](../../src/ut/card-stats.ts) also mark unverified games for defense, OL and K from 1999 and for QB, RB, WR and TE after 2021, when [the offense importer](../../scripts/nfl_sources.py) runs out of Pro Football Reference season rows. Older G values retain the archive's conventions, including possible approximations on split stints. Missing starts stay hidden.

This presentation change leaves archive games and starts available to ratings, calendars and roster filters. The [regression tests](../../src/ut/nfl-participation.test.ts) check all NFL editions, exact sources, true zero starts and missing counts.

## Historical scouting and XP

Codex (OpenAI) adjusted [the final scouting pass](../../src/ut/scouting.ts) on 27 December 2026. The collectible overall, tier and card ID stay fixed. The playable skills and match grade now account for two gaps in historical data.

- In the 1983 DL comparison group, 51 of 55 players lack sack numbers. The archive builder inserts zeros for missing peers in sparse groups. That made [Leonard Marshall's half sack](https://www.nfl.com/players/leonard-marshall/stats/career) a 93.6th-percentile result. His 1983, 1984 and 1985 seasons now play at 91, 94 and 96. The rookie keeps Run Stopper. His 15.5-sack season keeps both Run Stopper and Edge Threat.
- Before 1992, absent target counts let a receiver's production rank double as evidence for catch rate. [Eric Green](https://www.nfl.com/players/eric-green-2/stats/career) recorded 41 catches for 582 yards in 11 games in 1991. His catching and routes now rate 95 each, down from 99. He keeps Sure Hands and Red Zone. His 113-target 1993 line and high-volume older seasons such as Joe Senser's 1981 remain unchanged.

The adjustment requires at least eight games, no season benchmark, no recorded honors and an estimated rank in the top fifth. Defensive ends and tackles through 1993 need a recorded sack total with neither tackles for loss nor QB hits. Missing sacks stay unknown. Tight ends and receivers through 1991 need receptions and yards without targets or a catch-rate rank. A 16-game pace accounts for shorter schedules. The adjustment fades to zero at eight sacks, 65 catches or 900 yards for a TE, and 80 catches or 1,000 yards for a WR.

The guide values approximate the upper tenth of comparable in-game roles. For instance, 158 unawarded DE seasons with eight or more appearances and under two sacks per 16 in 1999–2015 have 90th-percentile power and finesse of 85 and 81. In 1992–2010, 40 unawarded TE seasons with at least eight appearances, measured targets and 55 to under 65 catches per 16 reach 95 for both catching and routes. These are Perfect Season estimates. The game moves only unsupported skills above those guides toward them, by at most 83%. At full adjustment the match grade can exceed the resulting playable skill estimate by one point, tapering back to the usual eight as production rises. The adjustment uses the season line before XP or edition bonuses.

Of the 32,242 built NFL cards compared to the previous revision, 85 regular seasons changed skills (26 DE, 7 DT, 33 TE, 19 WR). Of those, 35 changed match grade by one to five points and 12 no longer qualify for Edge Threat. No measured season, printed overall, tier or saved upgrade target changed.

In [the shared rating path](../../src/ut/rate.ts), a promo or legend can display a signature skill in place of a season XP target. A level-five 1999 Rod Woodson promo used to have 80 tackling versus 81 for his level-five base card. The promo now retains at least 81. The check uses the season profile already in memory, without an extra card lookup or double-counting a boost. It applies to NFL and NBA. Soccer already upgrades the same six skills.

An offline comparison of every built edition against its base at levels one through five found 28 mismatches on 20 NFL cards and 97 on 69 NBA cards before the fix. Afterward all 12,870 comparisons passed across 1,387 NFL, 778 NBA and 409 soccer editions. [The ratings audit](../../src/ut/ratings-audit.test.ts) covers season evidence, displaced XP targets, the level curve and temporary form.

## What connects to what

| Files under [src/game/football2](../../src/game/football2/) | Responsibility |
| --- | --- |
| [Football2.tsx](../../src/game/football2/Football2.tsx), [gestures.ts](../../src/game/football2/gestures.ts) | Bind each touch on contact, keep the steering finger independent, cancel interrupted holds and translate the active camera's axes to field directions. Skill-button swipes remain eligible until lift even on a slow frame. Only the open-field gesture has a short cutoff so a cover hold stays distinct. |
| [PauseMenu.tsx](../../src/game/football2/PauseMenu.tsx), [pause.css](../../src/game/football2/pause.css), [prefs.ts](../../src/game/football2/prefs.ts) | Scrollable in-game controls with a reachable Back button. The optional layout uses one device preference, `perfect-season:fb2-touch-skills`. Missing, blocked or corrupt storage falls back to instant passing. |
| [ReceiverIcons.tsx](../../src/game/football2/ReceiverIcons.tsx), [pass-read.ts](../../src/game/football2/pass-read.ts), [pass-controls.css](../../src/game/football2/pass-controls.css) | The ring follows a two-receiver progression through each concept. AWR affects scan timing. The read uses current position, stride, flight time, available range, down marker and pressure. It never consumes a random roll. A selected or queued receiver takes precedence. |
| [engine.ts](../../src/game/football2/engine.ts), [types.ts](../../src/game/football2/types.ts) | A tap during the exchange queues until the first legal 0.30-second release. A four-pass lead estimate accounts for acceleration and direction changes. A crossing receiver cannot steal a cleanly targeted throw. New state lives on one play or one ball. |
| [engine.ts](../../src/game/football2/engine.ts), [overlay.ts](../../src/game/football2/overlay.ts) | Guards defend separate inside shoulders. Ends bend around the original launch point. Drifting back or rolling outside can expose an edge. The same threat calculation feeds accuracy and the directional pressure arc. Leaving the field with the ball ends the play. |
| [engine.ts](../../src/game/football2/engine.ts) | A seeded defensive call gives man coverage, three deep zones or a split-safety look with shallow corners. A vertical stem gets the DB's hips open earlier, creating room underneath. Reach, the closing path and CIT affect a catch through contact. A defender arriving late cannot intercept outside his reach. |
| [engine.ts](../../src/game/football2/engine.ts) | Run blocks use assignments, play-side shoulders, relative weight, strength, RBK, IBL and BSH. The center and tight end lead the second level. Contact takes out closing speed. Separated blockers lose their hold. Juke and spin use AGI, JKM, SPM, ACC, stamina and repeated-move costs. Square hits, glancing contact and run-up speed change the tackle. |

The rollout, queued tap, carry and secure flags are transient. This football change writes no profile, player ID, OVR, pack odds, wallet, card ownership, account, leaderboard, relay, admin, database, or cloud-save data. A new preference stays on the device. Player progression continues through the existing lineup and card paths.

## Situational card abilities

Codex (OpenAI) checked all 32,242 NFL cards in the 27 December snapshot against their position thresholds. The ability sets matched the attributes. Some player roles lacked a way to trigger their bonus. This follow-up connects existing cards to the plays below.

| Card | When it matters | How to play against it |
| --- | --- | --- |
| Edge Threat at linebacker | A free linebacker on the play side reads a sweep or a tucked QB near the line. Power or finesse helps him plant and keep outside leverage. 294 cards in the audit were linebackers with this trait. | Follow the lead blocker and cut underneath. A slow read, a block, an existing dive or a defender beaten downfield prevents that extra plant. Coverage holds until the handoff or tuck. |
| Defensive Heat Check | Against a QB who is On Fire, one active defender can respond to a pass. An inside or outside rusher within 6.5 yards of the passer can come off his block up to 120 ms earlier as he starts to win. Otherwise a nearby coverage player may break up to 55 ms earlier on a reachable throw. 691 promos had this defensive role. | Move the pocket or make the quick read. A beaten defender stays beaten. Pressure, reach and contested catches still use their normal rules. The offense keeps its existing On Fire bonus. |
| Kicker Heat Check | The 1982 Mark Moseley promo gets a wider meter from 40 yards through his existing limit. The extra time grows from about 10 ms at 40 yards to 40 ms at 43 yards. | Tap within the highlighted window. The new margin preserves the increasing difficulty with distance and cannot extend the kicker's range. |

[engine.ts](../../src/game/football2/engine.ts) uses the existing ability rolls and one transient `heatResponder` per play. [drive.ts](../../src/game/football2/drive.ts) calculates the timing window used by both the kick meter and scoring. [Football2.tsx](../../src/game/football2/Football2.tsx) displays the kicker's Heat Check before the tap. The defensive events share the single ability toast in [hud.ts](../../src/game/football2/hud.ts). Open Pause → Controls → Card abilities for the short guide.

[situational-perks.test.ts](../../src/game/football2/situational-perks.test.ts) checks both sides of the formation, run and scramble, coverage, rush, replay, no stacking, the kick meter and scoring. No extra RNG calls were added. The existing depth-team seed checks still give the exact Astra fingerprints below. Teams containing these specific cards can play differently, so both clients still need the same Astra simulation.

A paired stress check used the pinned Pro gold fixture, 96 seeds and mirrored calls. The offense started hot. All 11 defenders were given Heat Check eligibility and all three LBs Edge Threat eligibility. Both arms consumed the same initial per-player rolls. The control arm then cleared defensive activations. Across 288 passing snaps per arm, early, middle and late releases combined, catches went from 203 to 202, sacks from five to six and picks stayed at eight. Nobody stacked multiple Heat Check responses. The 96 scripted Outside Zone carries averaged 4.22 yards with the traits off and 4.20 on. This is a deliberately concentrated matchup, useful as a guard against a runaway bonus.

An isolated Chromium touch check at 320 × 568 forced a 43-yard Heat Check kick and a pass rush against a hot QB using local test fixtures. The meter fit on one line, the defensive toast showed the ability and player tag, and the two views stayed within the viewport. This tested the classic rendering path. The camera and new model paths have separate checks.

## Steering through a catch and breaking contact

Codex (OpenAI) followed up on the phone controls on 27 December 2026. EA's [Mobile guide](https://www.ea.com/games/madden-nfl/madden-nfl-mobile/news/madden-nfl-26-mobile-how-to-play) and [Mobile FAQ](https://forums.ea.com/discussions/madden-nfl-mobile-en/madden-nfl-mobile-faq/8936215) describe a pocket joystick, receiver taps and directional skill gestures. Here the left thumb can steer through the possession change in either layout. The right thumb can choose the first move while the ball is still flying. The timing windows and leverage rules are original to Perfect Season.

- [CarryGate](../../src/game/football2/controls.ts) compares the current thumb direction to the one held in the pocket. A turn or push of a quarter of the stick's range can take over on the first step. An unchanged backward drift and easing back to center keep momentum. A centered stick at the handoff now responds to the first movement outside its radial dead zone.
- [Gestures](../../src/game/football2/gestures.ts) accepts a fresh touch on open field on the right during a targeted pass. Release after at least 36 CSS pixels within 250 ms. A clear sideways sweep selects that side in either orientation. Back toward your end zone selects spin. A button, a throwing finger, a cancelled gesture, a slow drag and a diagonal without a clear intent cannot queue a move.
- [The engine](../../src/game/football2/engine.ts) accepts one move within 220 ms before arrival or a swipe begun in flight that ends within 140 ms after the catch. The normal pass rolls resolve first. Only the intended receiver with a live catch spends stamina or starts the cooldown. SECURE wins during flight. A different catcher, drop, pick, touchdown or interruption discards the queued move. A close hit can arrive while the receiver is still gathering, before the new move has its full effect.
- To break a reaching arm, steer through the exit of a juke or spin. The runner must get his hip past the tackler and actually move across his shoulder. Braking, cutting into him, or a second free defender within 1.6 yards prevents that extra leverage. The same tackle roll determines success. The extra escape strength builds over 110 ms, decreases with fatigue and can shorten the slowdown after a break by up to 220 ms. AI steering and online replay pins stay unchanged.

An isolated two-finger Chromium test at 393 × 852 held the stick through the snap, tapped X on Smash, then pushed right during flight. Before the fix the receiver coasted until tackled 0.18 s later. Afterward the first carry step received the full right vector. A separate run with 55% stick travel reached 5.24 yd/s, then 9.60 yd/s on a sprint beyond the ring. At 320 × 568 and 844 × 390, the same two-finger test used a controlled game clock to release a 48 px swipe roughly 200 ms before arrival. Both registered the chosen juke. The DB still made the tackle. These browser tests used the classic renderer and simulated insets.

The paired checks below used the pinned [Gold fixture](../studio-overhaul/nfl-calibration/fixtures.json), a 60 Hz step, LOS 35 and seeds `astra-feel:0` upward. Every odd snap was mirrored. This is scripted control testing. A few long runs can move the averages considerably.

| Difficulty | Plain carry | Juke away | Juke into contact | Spin break rate before → after |
| --- | ---: | ---: | ---: | ---: |
| Rookie | 5.44 yd | 5.96 yd | 4.31 yd | 24.1% → 33.0% |
| Pro | 4.88 yd | 5.00 yd | 3.62 yd | 22.3% → 33.9% |
| Legend | 3.50 yd | 4.03 yd | 2.86 yd | 17.9% → 26.8% |

Each column uses the same 112 snaps per level, rotating Inside Zone, Power and Outside Zone. The stick follows the hole. The move starts within 2.55 yards of a free tackler. A break means at least one tackle attempt failed. The plain carries stayed identical.

| Difficulty | Completions | Interceptions | Yards after catch, stick only | Swipe away | Swipe toward |
| --- | ---: | ---: | ---: | ---: | ---: |
| Rookie | 102/152 | 1 | 4.56 | 7.67 | 5.31 |
| Pro | 102/152 | 3 | 2.93 | 5.91 | 3.57 |
| Legend | 98/152 | 4 | 2.49 | 4.01 | 1.61 |

The pass check rotated Slants, Verts, Flood, Dagger, Mesh, Posts, Smash and Curls, used the read at 1.35 s and threw a touch pass. The stick pointed upfield. The swipe variants picked a side relative to the nearest free defender within 3.8 yards on the last step before arrival. All variants had identical catches and interceptions. This gives the script near-perfect information. Earlier swipes can misread a crossing defender, and the benefit varies by route and seed. Regression coverage lives in [controls](../../src/game/football2/controls.test.ts), [gestures](../../src/game/football2/gestures.test.ts), [catch decisions](../../src/game/football2/pass-read.test.ts) and [contact](../../src/game/football2/fieldcraft.test.ts).

## Reproducing the checks

Run these commands from the repository root. The diagnostic emits JSON to stdout. Use `PS_RUN_SAMPLES=0` for a pass-only check with no live card roster load.

```sh
PS_SPORT=nfl npx vitest run src/game/football2 --testTimeout=180000
PS_SPORT=nfl PS_RUN_SAMPLES=85 PS_PASS_SAMPLES=64 npx vite-node scripts/audit_nfl_rushing.ts
```

[The run audit](../../scripts/audit_nfl_rushing.ts) compares the same seeds for six input patterns, three run calls, three difficulty levels and three lineups. The 13,770-run sample used a snapshot of the script's UT silver, UT gold and Draft depth fixtures. The table reports the two-axis cut that follows the designed hole after handoff. Each cell averages 255 carries. A later rerating can change the live UT fixtures.

| Yards per carry | Inside Zone | Power | Outside Zone |
| --- | ---: | ---: | ---: |
| Rookie | 4.12 | 5.54 | 4.60 |
| Pro | 3.53 | 4.65 | 4.09 |
| Legend | 2.87 | 3.92 | 3.37 |

The initial pre-Astra Pro Outside Zone probe averaged 2.35 yards. The earlier Astra stick patch averaged 4.32. This pass retained most of that gain while giving engaged defenders a physical way to recover. A straight upfield stick on Outside Zone still heads into traffic. In this sample, Pro averaged 2.1 yards this way and 4.1 with a deliberate stretch and cut. Untouched steering follows the designed gap automatically and averaged 5.5. The scripted cut does the same thing on every play and does not use jukes, spins, sprint, cutbacks or manual reads.

[The calibration kit](../../src/game/football2/sim-kit.ts) uses [pinned roster data](../studio-overhaul/nfl-calibration/fixtures.json). The Pro AI sample of 50 four-drive games produced 67.5% completions, 2.7% interceptions and 3.58 yards per carry. A separate 50-game sample of approximate human pacing per difficulty produced 3.98, 3.13 and 2.12 points per drive for Rookie, Pro and Legend. The Pro proxy held the stick immediately. Rookie and Legend used a 225 ms delay. These are directional simulations with different seeds and inputs. Physical playtests may differ.

The pass probe uses the same 64 gold-team dropbacks at each time. It taps the current suggested name using a touch pass with ten yards to go, a stationary QB and no previous target. It stops at the catch. A sack counts against the dropbacks and never enters the throw count. Air yards use the receiver's position on the catch step. Incompletions and interceptions count as zero yards. This isolated test shows the tradeoff between waiting for a deeper window and running out of pocket time.

| Seconds after snap | Throws | Sacks | Catches | Interceptions | Air yards per throw |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1.10 | 64 | 0 | 38 | 3 | 7.25 |
| 2.20 | 63 | 1 | 53 | 0 | 14.54 |
| 2.65 | 52 | 12 | 46 | 0 | 12.43 |

Before this change, picking the most isolated receiver at 1.10 seconds repeatedly sent passes behind the line and averaged −1.70 air yards per throw. The new probe chose X 15 times, the slot 21, Z 17 and the tight end 11. Most checkdowns came under pressure later. This keeps quick throws useful while leaving time to find a better route.

Regression coverage lives in [fieldcraft.test.ts](../../src/game/football2/fieldcraft.test.ts), [pass-read.test.ts](../../src/game/football2/pass-read.test.ts), [gestures.test.ts](../../src/game/football2/gestures.test.ts), [prefs.test.ts](../../src/game/football2/prefs.test.ts), the existing rushing and gameplay tests and the seed checks below. Fieldcraft exercises mirrored pressure, a speed rush versus stepping up, the outlet on each side, mesh spacing, late stick input during cuts, skill differences, block separation and momentum at contact.

[Determinism checks](../../src/game/football2/determinism.test.ts) cover 200 seeded plays at three strengths and levels plus simulated drives and takeovers. The new geometry and collisions change both. Under the unreleased Astra rules the plays fingerprint moved from `19265603` to `4a43cc13` and drives from `0d93f5a8` to `9041f2b3`. The independent RNG check stays `0.051221`, `0.868142`. [Draft matchmaking](../../src/net/match.ts) uses NFL rule 12 and [UT matchmaking](../../src/ut/Match.tsx) uses NFL rule 13 on this branch. Ship the matching simulation together on both clients. Review and version any future change to shared deterministic outcomes.

## Design research

Madden NFL Mobile was the main reference for the interaction design. This is an original implementation in Perfect Season's TypeScript engine. No EA code, assets or ratings table were imported.

- EA's [Mobile introduction](https://www.ea.com/games/madden-nfl/madden-nfl-mobile/news/madden-nfl-26-mobile-how-to-play) describes a single move button with taps and swipes alongside manual controls. The older [Mobile FAQ](https://forums.ea.com/discussions/madden-nfl-mobile-en/madden-nfl-mobile-faq/8936215) describes a pocket stick, receiver-icon taps and holds, play art and directional jukes. It informs the optional preset. The 180 ms threshold, camera-relative axes, spin and power bindings are Perfect Season choices.
- EA's [Mobile Player Traits](https://www.ea.com/games/madden-nfl/madden-nfl-mobile/news/madden-nfl-26-mobile-player-traits), [Season Team Training](https://www.ea.com/games/madden-nfl/madden-nfl-mobile/news/madden-nfl-26-mobile-season-team-training) and [Mobile 27 introduction](https://www.ea.com/games/madden-nfl/madden-nfl-mobile/news/welcome-to-madden-nfl-27-mobile) describe conditional abilities and team progression. Existing Perfect Season abilities continue to apply. Movement uses individual attributes, including bounded values above 99 where the existing rating scale allows them.
- EA's full-game [Madden 26 gameplay notes](https://www.ea.com/games/madden-nfl/madden-nfl-26/news/madden-26-gridiron-notes-gameplay-deep-dive) and [Madden 27 gameplay notes](https://www.ea.com/games/madden-nfl/madden-nfl-27/news/madden-27-gameplay) informed secondary comparisons for blocking leverage, scramble reactions and the catch decision. The [HB](https://www.ea.com/games/madden-nfl/ratings/positions-ratings/halfback/HB) and [QB](https://www.ea.com/games/madden-nfl/ratings/positions-ratings/quarterback/QB) public ratings illustrate different skill profiles within a position. They do not provide a mobile OVR conversion or the simulation equations.
- [NFL Next Gen Stats passing definitions](https://nextgenstats.nfl.com/stats/passing/2024/REG/all) informed the separation of time, distance and completions in the diagnostics. Perfect Season's four-drive arcade rules and scripted controls make its results different from NFL season averages.

## Read Option and pocket escape

Codex (OpenAI), Astra. These are local simulation decisions on a live snap, implemented in `src/game/football2/`. Profile saves, backend calls, cards, rewards and multiplayer payloads stay unchanged. No art, code or audio from other games.

### On a phone

* In a game, open **BOOK** and choose **Read Option**. In a running drill it appears next to the normal running play. Flip to run the same decision to the opposite sideline. The two paths show the running back inside and the QB outside.
* Watch the defender in the red ring. If he attacks the handoff, tap **KEEP** before the exchange. The QB pulls around him. If he stays wide, leave KEEP alone. The back takes it inside. A held stick steers the carrier as soon as the exchange finishes. Without input the carrier initially follows the drawn lane. A bad read can be rescued by a good cut. A correct read can still be stopped by a second defender.
* On a pass, tap **EVADE** to step away from a rusher or aim it with the stick. This spends the one pocket step for that snap. Receivers stay live. A rushed pass costs accuracy until the QB plants. Contact can still be a sack. **RUN IT** or crossing the line commits to running. **AWAY** still requires being outside the tackle box.
* Both input presets use these actions. The existing sound and haptic preferences apply. Pause → Controls explains both reads.

### How the decisions work

`Football2.tsx` adds one manual playbook entry without changing `drive.ts` suggestions, opponent auto choices, fourth-down actions or drill type restrictions. `PlayTray.tsx` draws the two paths. `overlay.ts` uses the same QB landmark as the runner and marks the free end on the projected turf. The cue follows the defender's visible lateral movement. It does not expose a roll before the snap.

`engine.ts` draws one additional seeded decision only on a Read Option run. The backside tackle climbs to the weak linebacker while the slot and wideout stalk the defensive backs. The unblocked end either attacks the give or holds outside. Recognition and difficulty set his recovery time. The exchange takes 0.8 seconds. On a keep, the back finishes his fake and defenders take time to redirect. Tackles, acceleration, stamina, slides and moves still follow the existing physical rules. Forward passes remain illegal on this designed run.

On a pass, EVADE becomes available at the same 0.30 seconds as a throw, after any queued throw. The 0.28-second step uses QB agility and acceleration. With no directional input it reacts to the same physical rusher as the pressure arc. The extra throw dispersion fades over 0.51 seconds with less error for strong throws under pressure. `types.ts` keeps this state on the snap only. `PauseMenu.tsx` and `src/game/play-feedback.ts` teach the controls and explain the actual decision.

### Comparison and sources

* EA's [Madden NFL Mobile guide](https://help.ea.com/en/articles/madden-nfl/madden-nfl-mobile/how-to-play/), [Mobile 26 introduction](https://www.ea.com/games/madden-nfl/madden-nfl-mobile/news/madden-nfl-26-mobile-how-to-play) and [Mobile 26 VS guide](https://www.ea.com/games/madden-nfl/madden-nfl-mobile/news/madden-nfl-26-mobile-vs-mode) informed the emphasis on a small core of familiar calls, reading pressure and adjusting a play. The [older EA forum Mobile FAQ](https://forums.ea.com/discussions/madden-nfl-mobile-en/madden-nfl-mobile-faq/8936215) describes analog pocket movement and receiver tap/hold. Perfect Season already offered those through its stick and Touch Skills preset. Previously, all three designed runs had predetermined handoffs and the available QB choices under pressure were moving, throwing or committing to a run.
* NFL.com film analysis of the [zone read](https://www.nfl.com/news/zone-read-option-leads-to-big-results-for-tebow-broncos-09000d5d823f11ac), [Washington's exchange](https://www.nfl.com/news/robert-griffin-iii-washington-redskins-running-hybrid-offense-0ap1000000061966) and [defensive responses](https://www.nfl.com/news/colin-kaepernick-led-offense-failing-san-francisco-49ers-in-201-0ap2000000281316) informed the unblocked end, exchange and defensive recovery. KEEP and EVADE, the timings, on-field cues and all calculations are original. No claim of identical controls, ratings or algorithms in Madden Mobile.

### Results in the pinned Gold matchup

Each difficulty used 192 seeds, once per decision and its alternative, with every other play mirrored. At the 35, centre the ball at 26.67, call `lineUp` on Slants and `option`, use `rng(hashString('astra-option:' + i))` for i from 0 to 191, then `step(p, 1/60, null)` with no movement or skills. On each running snap, compare a tap at 0.50 seconds to a handoff. On passes, compare standing still to tapping EVADE at the first pressure reading of at least 0.43. Each row has 109 crashing ends and 83 wide ends.

| Level | QB vs crash | RB vs crash | RB vs wide | QB vs wide | Still standing 0.6 s after pressure, stationary → EVADE |
| --- | ---: | ---: | ---: | ---: | ---: |
| Rookie (−0.5) | +2.73 yd | −1.77 yd | +5.41 yd | −0.33 yd | 42.2% → 71.9% |
| Pro (0) | +2.62 yd | −1.82 yd | +5.26 yd | −0.47 yd | 35.9% → 72.4% |
| Legend (1) | +2.37 yd | −2.17 yd | +5.85 yd | −0.47 yd | 34.9% → 71.9% |

These are unrounded simulation gains averaged before penalties and rounded for presentation. They are sensitive to big runs. For example, the share of correct QB keeps gaining over three yards drops from 36.7% to 17.4% across these settings. The corresponding handoffs are 80.7% and 78.3%. The pressure runs deliberately never released the ball, so all ended in a sack. EVADE bought about 0.2 s on average. Scripted outcomes do not measure a person's reaction time.

### Receiver spacing

Codex (OpenAI) also updated `ReceiverIcons.tsx`, `Football2.tsx` and `pass-controls.css` to separate all five hit targets before the first tap. Packing in both directions places a crossing group near its original centre. A fine line in the route colour connects displaced labels to their receiver. Side insets and full surname widths count. Overlong names ellipsize when required for a 44 px hit box, while assistive names retain the player's full name. No timing change to receiver input or the existing fallback for a late event.

Focused checks live in `src/game/football2/option.test.ts`, `receiver-icons.test.ts` and `src/game/play-feedback.test.ts`. The option tests cover pre-snap flips, both directions, a visible end read, default handoff, keeper, steering, passing costs, queued throws, sacks and all three difficulty inputs. The spacing test includes right-edge piles, separation across vertical levels and landscape safe areas. Feedback explains the end's actual move and preserves accepted-flag priority.

## Following the lane on a phone

Codex (OpenAI) updated `Football2.tsx`, `controls.ts`, `gestures.ts`, `PauseMenu.tsx` and `ReceiverIcons.tsx` after testing the Read Option on `7fde4b0`. The mobile references above informed the emphasis on steering with one thumb and tapping a receiver with the other.

* Watch the unblocked end. If he dives inside, tap **KEEP**, push through the ring along the keeper arrow and turn straight upfield once you clear the edge. If he stays wide, let the back take it. In landscape the end zone is on the right. With the stick centred, flick off **JUKE** up or down for the corresponding sideline. In portrait, flick left or right.
* During a pass, choose an exit as the catch comes in. Read the receiver's label as the route crosses. A queued pointer event checks the latest painted positions at the time of the press, provided the frame is at most 150 ms old, the player remains visible and the event is recent. It adds no wait to the throw. Landscape labels now stay above the actual pass controls, recovering 32 px from the hidden running button.
* One yard across the field can be much shorter on screen than one yard forward. Previously a thumb pointing down the drawn lane could steer back into traffic. `runnerInput` measures the two local yard scales through `screenOf` and corrects diagonal touch input while preserving the throttle. It preserves straight axes so a runner can stay parallel to the sideline during a pan. `CarryGate` reads the thumb before correction to keep camera motion from becoming a new steering command in flight. Pocket movement, keys, unsteered paths, ratings, seeds, saves and online rules are unchanged.

### Repeatable checks

At the same spot and with the same Gold matchup and seed names as above, mirror odd snaps. For each of 96 Pro seeds, force the end to crash to isolate a correct keep. Tap at 0.50 s. At 0.76 s, project the QB and the keeper lane on the line of scrimmage, then hold a thumb along that screen vector at 1.22 ring radii, rounding the displacement to device pixels. Turn upfield within 0.4 yd of the line or the lateral landmark. Use 60 Hz, the automatic camera and no skill moves. The physical target is 56.1° from upfield. The table gives the mean initial heading and middle gain before and after the change. Gains are before penalties, using the upper middle sample.

| CSS size and scale | Heading | Keeper yards |
| --- | ---: | ---: |
| 320 × 568 at 1× | 46.3° → 55.3° | 3.1 → 4.6 |
| 393 × 852 at 3× | 40.9° → 55.7° | 3.3 → 4.7 |
| 430 × 932 at 3× | 40.7° → 55.4° | 3.3 → 4.5 |
| 440 × 956 at 3× | 40.7° → 55.5° | 3.3 → 4.5 |
| 568 × 320 at 2× | 32.8° → 56.0° | −3.0 → 4.6 |
| 844 × 390, 932 × 430 and 956 × 440 at 3× | 32.8° → 56.0° | −3.0 → 4.6 |

Landscape losses fell from 85% to zero on this particular read. A paired handoff against a wide end remained near 7.5 yd. Across 48 seeds on the 320 and 430 px phones in both orientations, corrected keeps beating three yards fell from 98% on Rookie to 79–90% on Legend. Handoffs beating three yards fell from 96% to 69%. The larger unsteered Legend handoff average in the earlier table includes long outliers.

To isolate attributes, steer in field coordinates toward 5.75 yd on the keeper side until half a yard from the line, then go straight. With the same 48 Pro seeds and Gold team, changing only the QB's SPD/AGI/ACC in memory to the calibration fixtures' values gave 2.7 yd at 43/47/44, 4.4 at 54/62/54, 5.7 at 66/64/66 and 6.4 at 84/88/87. No rating adjustment was required.

For passing, replay Mesh, Slants, Verts, Posts, Dagger, Curls, Flood and Smash with alternate snaps mirrored and eight seeds from `mobile-recv-angle:0` to `mobile-recv-angle:7`. At 60 Hz, queue taps on each label centre for five frames. Across the six layouts excluding the 440 × 956 phone and its rotation, 4,919 of 320,640 delayed taps chose a different player before the fix and zero did after. In a separate 48-throw sample per layout, all 33 catches accepted an exit input made in the final 100 ms of flight. Earlier holds can still need adjustment as the camera pans.

These are V8 simulations using the branch's engine, camera math, control and layout functions with modelled insets, head positions and label widths. Human reaction delay, Safari event delivery, actual fonts and on-device frame pacing need separate checks. Regression coverage lives in `controls.test.ts`, `gestures.test.ts` and `receiver-icons.test.ts`.

## Reading the first tackler

Codex (OpenAI) added a single pressure cue to live carries. A **split amber ring** singles out a defender closing on your path. The short mark on your own ring faces the pressure. Cut away from that side with **JUKE** or a sideways Touch Skills swipe. If the lane ahead is open, steer through it. A **solid red ring and !** mean the defender is gathering or diving. **POWER** works best with some speed going into contact. No button fires automatically.

The white stroke around your feet shows the recovery after a move. With reduced motion, two fixed white ticks disappear when recovery ends. The bar underneath still shows stamina. Covering the ball, sliding and diving suppress skill cues. A press begun during recovery cannot trigger a move on release. Only accepted moves request a tap vibration on supported devices.

[contact-read.ts](../../src/game/football2/contact-read.ts) compares current movement, tackle reach and imminent blocks. It uses the same block assignments, engagement check, dive speed and skill window as `engine.ts`. The renderer remembers the last defender to settle close calls. `overlay.ts` projects the mark in either orientation. `Football2.tsx` and `gestures.ts` gate taps, swipes and haptics. EA’s [Mobile guide](https://www.ea.com/games/madden-nfl/madden-nfl-mobile/news/madden-nfl-26-mobile-how-to-play) informed the emphasis on manual timing and a choice of button or swipe. The pressure cue is original to Perfect Season. No blocking, tackle odds, ratings, saves or online rules changed.

### Checks at 60 Hz

Repeat with the pinned Gold defense, yard 35, x 26.67, `rng(hashString('astra-read:' + i))`, 0–95. Alternate mirrored snaps. Cycle Inside Zone, Power and Outside Zone. Hold burst toward the hole, turn straight upfield within 0.45 yd of the line. Record the first warning and the first defender entering the tackle calculation. For the skill trial, juke away from the marked defender 12 ticks after the warning. A break counts a carry with at least one `beat:*` or `break` event.

| Offense and level | First defender correctly identified | Median lead before contact | Breaks after reacting to old wind-up → new cue |
| --- | ---: | ---: | ---: |
| Gold Rookie | 85/96 | 167 → 333 ms | 22 → 46 |
| Gold Pro | 95/96 | 167 → 333 ms | 19 → 42 |
| Gold Legend | 89/96 | 167 → 350 ms | 16 → 30 |
| Silver Pro | 88/96 | 167 → 333 ms | 20 → 33 |
| Elite Pro | 91/96 | 167 → 350 ms | 32 → 58 |

Pro still identified the first tackler on 90/96 carries when steering started 15 frames after the exchange. Juking toward the marked defender gave 23 breaks. Waiting 17 frames to cut away gave 26. A crowded catch can leave much less time. Use the existing pre-catch swipe or **SECURE** before the ball arrives.

These V8 checks measure available time. Human reaction speed varies. A separate set of 180 runs per path matched 158 first tacklers on correct QB keeps. A hard cut across the lane changed the prediction more often, with 137 correct first reads and three runs with no warning. In 7,862 ineligible samples before possession, during recovery or protection and after the whistle, no skill cue appeared. A projection check across 320 × 568, 393 × 852 and 440 × 956 phones and their rotations found no intersection with the resting stick or A–D buttons. These checks do not measure iOS frame pacing or physical vibration. Run [contact-read.test.ts](../../src/game/football2/contact-read.test.ts) for the focused regressions.

## Sideline stadium and pass targets

Codex (OpenAI) reviewed the football captures in [the phone smoke test](../../scripts/qa/astra-football.mjs). At 844 × 390 the side camera still used the original pixel field. A bright, coarse crowd competed with the players and the stick obscured pursuit after a catch. At 320 × 568 five eligible receivers reduced two surnames to truncated prefixes. EA's [Madden Mobile guide](https://www.ea.com/games/madden-nfl/madden-nfl-mobile/news/madden-nfl-26-mobile-how-to-play) describes moving between taps, swipes and manual moves. The design goal here is to keep your next target visible through that transition. The art and control treatments are original.

- [sideline.ts](../../src/game/football2/sideline.ts) paints a dedicated, shaded side view with team end zones, a PS midfield inlay, split yard digits and benches. It uses the portrait stadium’s stand artwork and world-space hashes. `render.ts` keeps the same field projection, player scale and camera tracking. It draws the cached surface once a frame and releases it at resize or disposal. A rejected canvas allocation falls back to the prior field without its crowd.
- [ReceiverIcons.tsx](../../src/game/football2/ReceiverIcons.tsx) measures the labels together when their size limit changes. Full surnames fit first. For backups, duplicate surnames or an impractically narrow fit, the target shows its route and available number, such as **SL 84**. The colored guide, 44 px minimum tap core, accessible player name and delayed-touch handling remain. The landscape stick in `pass-controls.css` has a clear center, with its burst ring and location unchanged.
- The V8 layout checks in `sideline.test.ts` cover 48 combinations of aspect, end zone and lateral follow. All projected lines aligned within half a CSS pixel. The cache needs 6.65 MiB at 844 × 390 and at most 7.49 MiB of raw RGBA at the current maximum zoom. The temporary stand surface and its pixels each require 0.84 MiB at creation. The memory estimates exclude browser overhead. `receiver-icons.test.ts` covers collisions, compact names and rotation. Recheck the portrait pass and landscape catch in Chromium and on a phone for actual font metrics, rendering and frame pacing.

## Play the defense in a solo Ultimate Team drive

Codex (OpenAI) added [footballStop](../../src/game/football2/stop.ts) for the solo defensive turn. [EA’s Madden NFL Mobile guidance](https://www.ea.com/games/madden-nfl/madden-nfl-mobile/news/madden-nfl-26-mobile-how-to-play) describes moving from simple controls to manual tackles. These controls, reads and contact decisions are original to Perfect Season.

- **Before the snap**, tap a defender or cycle **ROLE** through linebackers, the front four, safeties and corners. **SWITCH** cycles players in that group. A gold ring shows your player and a mint line shows the assignment. Press **READY** to start now or let the opponent snap. Your chosen starting position carries to the next down. No opposing routes or run arrows are shown.
- **Use the stick** to move freely or leave it alone for the player’s assigned coverage. Hold **CONTAIN** to track a matchup, sit at the zone landmark, keep outside leverage or follow a pass after the defender reads it. Stick input takes priority. **SWITCH** during a play prefers a free teammate with a good angle. A gold edge pointer locates a defender trailing a long play.
- **BLITZ** sends a coverage player downhill, risking the vacated gap. Change direction or tap **CONTAIN** to cancel. **SHED** after the pads meet buys time according to the player's moves against the block. Each defender can perform one successful shed per snap. Missing early costs recovery time.
- **SWAT** gives up a pick attempt in exchange for extra hand reach for about one third of a second. A high throw can clear the outstretched arm. **TACKLE** commits to the runner’s stride with a directional adjustment from the stick. The white outer ring signals a timing opportunity. A missed dive still leaves your player on the ground. A red ring marks the opposing carrier.

### Integration and verification

The host supplies the unmodified Arcade seed, index, teams, field, kits, AI skill and defensive IQ. A fresh `FootballStopSeries` object belongs to a single local fixture. Retain it across drives only. At the whistle the session publishes a shallow copy of the drive state without the players and the pilot's random draw count. An interrupted turn leaves the previous completed drive untouched. Starting at a later index without this object replays the earlier drives as untouched AI. No resume data is written to a phone profile or transferred online.

- `autopilot.ts` supplies the same opponent calls, reads and signed kicking error. The original drive settles scores, flags, downs, fourth-down kicks and the final clock. The internal TIME ending maps to DOWNS at the host boundary as on offense. `engine.ts` accepts an optional one-tick defender input. No input leaves the original defense and offense untouched. The renderer switches end zones and kits locally and uses the same camera, models, field and device scaling.
- Run `npx vitest run src/game/football2/stop.test.ts --maxWorkers=1` for the focused checks. Browser checks should include tapping an outside corner, rotating during a pass and letting a kick finish. A no-input preview should never consume a snap or save a drive.
- In V8, the gold fixture with seeds `stop-check:0` through `stop-check:9`, four drives each at each of Rookie, Pro and Legend from `sim-kit.ts`, matched all 120 idle drive endings and all 30 final scores and play counts against the original pilot. The Pro sample allowed 3.15 points per idle drive. Switching toward the catch or runner 14 ticks after the throw or handoff, holding contain and pressing at the first white ring allowed 2.75. Holding contain and pressing the action every six ticks and switch every 30 allowed 3.28. Holding the stick sideways and pressing the action at tick 16 of each phase allowed 3.68. These scripts measure control consequences. They do not establish player win rates or iPhone frame pacing.

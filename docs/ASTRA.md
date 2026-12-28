# Perfect Season · Astra

Implemented and tested by **Codex (OpenAI), 27–28 December 2026**. This guide covers [PR #4](https://github.com/QemmHD/perfect-season/pull/4) and the connections future contributors, including Claude, need to preserve. The starting revision was [2598bf3](https://github.com/QemmHD/perfect-season/commit/2598bf3b714ae912e68166b7c36089580379285d).

[Play](https://qemmhd.github.io/perfect-season/) · [Phone screenshots](astra/PHONES.md) · [Upgrade tests](astra/PWA.md) · [Owner tools](ADMIN-STUDIO.md#astra-samples-by-codex-openai)

<img src="astra/home-soccer.png" width="242" alt="Sport selection and Training Camp"> <img src="astra/jump-shot.jpg" width="242" alt="Basketball shot feedback under pressure"> <img src="astra/walkout.png" width="242" alt="Local preview of a GOAT pack">

## First five minutes

1. Open the existing Home Screen app with a connection. Stay at a menu while it checks for updates. Check **Settings** for Astra and the build number. Keep the installed app and its site data.
2. Tap **?** on Home for sport-specific controls. Start **Training Camp** to learn the stick and gestures. Use the pause menu to try **Live**, **Wide** or **Close**. Camera preferences are separate per sport.
3. Go to **Ultimate Team → Club**, open an owned card and select **Player view → Try in Camp**. Try a role-specific set without spending a card or changing your record. **Compare** explains where the player's skills fit your lineup.
4. Under **Ultimate Team → Play**, select **Two-way** and enter **Club Season**. Defend after each attack. Switch to the coach from pause to finish a game on offense only. Opponent form, scores, playoff position and simulated stats change as the league moves forward.
5. In **Store → Packs → Game Changers**, check the odds for the daily defensive pack or the weekly special. In **Club → Collection**, find missing editions for rewards and inspect each copy of a numbered player.

## What changed in a match

| Sport | Try this | Design and checks |
| --- | --- | --- |
| Basketball | Jab one way and drive the other. When help rotates, slide from Shoot to Pass. On defense shade the drive, steal when the ball is exposed and box out the miss. | [Footwork, screens and release feedback](astra/BASKETBALL.md) · [Playing defense](astra/BASKETBALL-DEFENSE.md) |
| Football | Pick Read Option, watch the edge and choose who keeps the ball. Point the stick upfield to run, cut behind blocks or escape the pocket. Switch defenders to cover a pass or close on the runner. | [Running, passing and contact](astra/FOOTBALL.md) · [Playing defense](astra/FOOTBALL-DEFENSE.md) |
| Soccer | Cut on the first touch, chase a loose ball and set up a power shot. Defend a corner or pick a side in goal. In the 393-pixel test view the posts were about 150 pixels apart from 14 m and 235 in the keeper drill. The pitch dimensions are unchanged. | [First touch and camera](astra/SOCCER.md) · [Playing defense](astra/SOCCER-DEFENSE.md) · [Before and after](astra/PHONES.md#shooting-in-open-play) |

The three original match engines live in [hoops2](../src/game/hoops2), [football2](../src/game/football2) and [soccer2](../src/game/soccer2). [Arcade](../src/game/Arcade.tsx) hosts the active attack. [The side switch](../src/game/stops/useSideChange.ts) suspends that engine and its input while the defensive turn uses the actual clubs. [Solo two-way play](astra/TWO-WAY.md) leaves the existing head-to-head format in place. [Training Camp](astra/DRILLS.md) and [card trials](../src/evolution/card-trial.ts) reuse these controls. A quit, a coach-controlled rep and a player stop are separate results.

## Where to make changes

| Area | Source and behavior |
| --- | --- |
| Phone and controls | [Home art](../src/ui/MatchdayArt.tsx), [guide](../src/ui/Playbook.tsx), [stage](../src/stage.tsx) and [Astra CSS](../src/ui/astra.css) share the established colors and Archivo type. Keep safe areas and scaled touch coordinates together. The card sheet scrolls only its pane. [Season and Cup actions](astra/BOTTOM-ACTIONS.md) have independent rows. |
| Camera and motion | [The camera selector](../src/game/hud/CameraSwitch.tsx) stores a separate choice per sport. The sport cameras project the active play and control-safe bounds. [Motion](astra/MOTION.md) syncs footfalls, direction and transitions with the existing rig. The match simulation owns the ball, clock, collision and scoring. |
| Models and uniforms | [Rust source](../native), [arena loader](../src/game/pixel/arena-wasm.ts) and [player renderer](../src/game/pixel/court3d) handle the most expensive drawing. [Player View](astra/PLAYER-VIEW.md) covers kit inspection, printed uniforms, static portraits and the classic fallback. [Performance notes](astra/MODEL-PERFORMANCE.md) cover the mobile memory budget. React, TypeScript and Canvas still run the app. |
| Audio and motion settings | [Sound](../src/lib/sound.ts) manages gesture unlock, menu music, haptics, impacts, crowd reactions and suspension. [Match audio](astra/MATCH-AUDIO.md) explains timing and fallback. [Pack opening](../src/ut/PackOpening.tsx) handles the reveal, skip, reduced motion and duplicate actions. [Credits](CREDITS.md) identify the assets. |
| Card ratings | [Rate](../src/ut/rate.ts) feeds the [sport-specific scouting pass](../src/ut/scouting.ts). [Scouting and benchmarks](astra/SCOUTING.md) separate printed UT value, role fit and match grade. [Squad plans](../src/ut/squad-plan.ts) preview fit or UT overall before applying. Legal secondary positions retain a player's learned skills. |
| League | [Club Season](astra/CLUB-SEASON.md) covers scheduling, form, adaptive strength, standings, opponent rosters and team totals. [Soccer league](astra/SOCCER-LEAGUE.md) covers draws, formations and penalties. The regular seasons have 82, 17 and 38 games per club. AI league leaders use simulated stats. Form affects temporary opponents, never owned cards. |
| Collection and packs | [Gallery](../src/ut/CollectionGallery.tsx) reads club and duplicate copies. [Quick sale](../src/ut/quick-sale.ts) rechecks the current selection. [Game Changers](astra/PACKS.md) documents Lockdown, Prime Time, prices and direct gifts. These two packs have no GOAT roll. The eligible Spotlight pack keeps 0.05% GOAT odds. |
| Owner | [Admin Studio](ADMIN-STUDIO.md) retains Settings access, owner identity, existing gift recipients and three editable pack templates. [Owner view](../src/ui/Admin.tsx) and [edition picker](../src/admin/AdminPlayerPicker.tsx) share previews, exact edition selection and retry handling. Previewing awards nothing. New fixed packs support a direct gift to self or one player. Retry Same Gift reuses the signed event. |
| Match results | [Settlement, pauses and wake recovery](astra/MATCH-ACCOUNTING.md) covers concessions, disconnected players, delayed finals, time credit and penalty shootouts. [Match waiting](../src/game/match-wait.ts) prevents an immediate AI takeover when the app wakes. Use the original queues, signing identity, namespaces and score messages. |
| Release and saves | [Worker](../pwa/sw.js), [Vite output](../vite.config.ts) and [menu update](../src/lib/update.ts) manage static assets. [Home Screen behavior](astra/PWA.md) covers warm WebKit launches, migration, incomplete installs and offline tests. [Cloud activity detection](../src/lib/cloud-data.ts) considers all sports, training and pending rewards before first restore. |

## Services and player data

- Keep the existing Pages URL, manifest scope, storage keys and signing identity. Profiles still save locally. The existing [encrypted save service](AUTOMATIC-SAVES.md) uses the signed identity and the unchanged `player-save` v2 function. Do not tell players to uninstall, clear storage or import a backup file. A separate installation may have a separate identity.
- The existing [Nostr client](../src/net/nostr.ts) handles online play, boards and owner messages. Registry and cloud calls use the existing Supabase project `ryqaibujweiwwvdtswxj`. Network tests used isolated fixtures and local relays. A local success cannot predict public relay availability.
- For **90+ printed editions**, [circulation](astra/CIRCULATION.md) shows a permanent issue number and the number of active copies. First registration determines the order for eligible older cards. A later sale or SBC can make the numerator larger than the remaining count. Storage alone never retires a copy. Visible totals refresh on focus, reconnection and a polling interval.
- Registry v6 is deployed. [Receipt recovery](astra/RECEIPTS.md) covers interrupted registrations and already-retired copies. The SQL change named `astra_card_eligibility` is recorded on the server as `20261227202729`. Its [repository file](../supabase/migrations/20261227190451_astra_card_eligibility.sql) was prepared earlier. Do not apply the same change again. Keep the ledger, issued numbers, retirement history and server credentials outside client builds.

## Verification and recovery

Use Node 22.12 or newer in this checkout. The production build includes the compiled renderer. Rebuild those two files with Rust 1.90.0, the wasm32-unknown-unknown target and `native/build.sh` when changing native code.

```sh
npm ci
npm test
npm run audit:ratings
npm run data:astra-registry -- --check --exhaustive
npm run build
npm run qa:phone
```

[Phone QA](../scripts/qa/release.mjs) uses Chrome and a local Vite server. PR builds run type checking and the phone cases before the sport test suites. See [PWA checks](astra/PWA.md) for a two-build upgrade test and [scouting](astra/SCOUTING.md) for the catalog comparison. Use disposable profiles and a separate origin. A relay namespace by itself does not isolate local saves.

**Restore reference** — [backup/pre-astra-2026-12-27](https://github.com/QemmHD/perfect-season/tree/backup/pre-astra-2026-12-27) points at the original release. It stores source, with no personal account data. Prefer fixing or reverting the affected feature in the current client. If reusing older code, carry forward readers for packs, editions, interrupted receipts, duplicates and season fields, test with populated clubs, then deploy as a newer build. Keep the database and registry in place. See [rollback details](astra/CIRCULATION.md#deployment-and-rollback).

## Limits

The commercial games informed controls, camera priorities and player comparisons. Perfect Season has its own formulas, illustrations, equipment, animation system and match lengths. Historical attributes, likenesses and missing uniform details include estimates. [Player coverage](astra/PLAYER-VIEW.md#coverage-and-limits) and [reference coverage](astra/SCOUTING.md#evidence-and-limits) describe the gaps. Phone validation used touch-enabled Chromium and WebKit on Linux. GPU performance, background suspension, sound and safe areas still merit checks on physical phones.

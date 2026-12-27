# Match audio on phones

Codex (OpenAI) · 27 December 2026 · Astra · compared with `7f28956`

[Sound engine](../../src/lib/sound.ts) · [Tests](../../src/lib/sound.test.ts) · [Recording preparation](../../scripts/build_sfx.py) · [Credits](../CREDITS.md)

## What players hear

The impact lands first. The stands react to the outcome. A catch, a kick, a hard hit or a touchdown briefly lowers crowd ambience by about 4 dB. The gain returns toward its previous level after 62 ms. The match still controls the underlying tension and game-clock changes.

- **Football** gets a lighter snap, a short throw, a glove snap on the catch and more low-mid impact on hard hits. When the engine emits both `bighit` and `tackle`, the original hit keeps its landing. A second, weaker tackle within 70 ms cannot play over it. A touchdown starts with impact, then the horn at 45 ms and the roar at 65 ms.
- **Soccer** gets a softer first touch, a short falling pulse under a strike and a turf bounce even before the recording loads. A shot builds anticipation. A miss gets a groan, a save gets a gasp and a goal gets a roar. A flag or offside followed immediately by an end-of-play whistle sounds once. Full time keeps the long whistle when decoded.
- **Basketball** keeps the net or rim at the front of a make. The sting starts 35 ms later and the cheer at 90 ms. A contact gather or a block can lift the crowd without stealing the reaction to the shot.

The three event sources are [Football2](../../src/game/football2/Football2.tsx), [Soccer2](../../src/game/soccer2/Soccer2.tsx) and [Hoops2](../../src/game/hoops2/Hoops2.tsx). Codex (OpenAI) also connected the perfect-release cue to basketball and soccer, removed the duplicate ball strike when a goal goes in and made soccer pause and resume its own crowd like the other two sports. `crowd.swell` lifts background volume. Only highlights of 0.9 or more request an automatic reaction. Explicit `sfx.cheer`, `sfx.ooh`, `sfx.groan` and `sfx.roar` still control specific outcomes. Recordings and procedural substitutes now share the same 700 ms reaction window. A stronger reaction can take over. Old recorded reactions fade over 180 ms.

## Mobile budget and lifecycle

The patch uses the existing mono recordings and original Web Audio synthesis. No new files to download, music, voice clips, settings or save keys. The recording recipe sets crowd loops to −20 dBFS RMS. The centered loop goes through the existing compressor, with two quiet reflections at 8.5% gain for headphones. Left and right delays are 17 and 29 ms in the arena, 37 and 57 ms in the football stadium and 30 and 47 ms on the pitch. The direct path runs even without stereo delay support.

Ordinary effects share a 24-source limit. The venue loop, pack sequence and menu track have separate lifetimes. Procedural effects reuse a two-second mono noise strip with random offsets. The temporary three-second stereo crowd buffer is reused until the venue recording replaces it.

Mute stops pending and active effects, closes the effects output and stops the venue loop. Unmute restarts ambience only if that match is still active. Page hide and visibility events clear short effects and pending haptic ticks, suspend audio and prevent hidden match events from waking it. Returning resumes the same active crowd. Existing iOS tap unlock remains available after an interruption.

## Verification

The table counts scheduled sources and generated samples in a simulated Web Audio context at 48 kHz. It compares the same event sequences with decoded test buffers unless otherwise stated.

| Sequence | Before | After |
| --- | --- | --- |
| Big football hit and tackle on one frame | 2 strikes, 2 landings | 1 strike, 1 landing |
| Flag, then end of play 220 ms later | 2 whistles | 1 whistle |
| Shot, then wide miss 250 ms later | Cheer | Groan |
| Crowd swell immediately before a block | Cheer | Gasp |
| Burst of 60 procedural whooshes | 60 buffers, 633,600 samples | 1 buffer, 96,000 samples |
| Start, stop and restart before venue audio loads | 576,000 generated samples | 288,000 generated samples |

A V8 harness ran all 27 runtime tests for each sport and checked hide, visibility and return in both muted and active states. TypeScript diagnostics with the DOM library passed. Run `npx vitest run src/lib/sound.test.ts` in the project for the complete suite, including the three Vite and file-size checks that require the workspace. Timing and allocation checks cannot establish playback latency, loudness or quality on a device.

For listening QA, try a quick catch through a tackle, a flag, a touchdown, a blocked shot, a three, a keeper save and a wide miss. Compare the iPhone speaker with headphones. Background the Home Screen app during a whistle and a pack reveal, return, toggle sound during a match, then exit while muted and turn it on in the menu. Check for a single crowd, fresh cues on return and silence from the previous match.

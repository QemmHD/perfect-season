# Astra player renderer performance

Codex (OpenAI) · 27 December 2026 · renderer commit `e74d67e` compared with `3f37e1a`.

## What changed

The Rust player renderer now decides which surface is visible before shading it. A diagnostic run of 36 match atlases counted 1,182,190 colour calculations for 722,966 final visible pixels. Most of the wasted work was on overlapping body parts and uniforms.

- `native/players.rs` processes up to 32 rows per strip. During the depth pass each output slot holds a one-based part index, or zero for a transparent pixel. The closest hit also retains its exact local coordinates and cap normal.
- After all parts have intersected the strip, only visible hits reach `base_of` and `light`. Plain materials skip the angular markings calculation. Number placement, fabric colour, projection, coverage, depth and first-writer priority on depth ties are preserved.
- The input stream, packed atlas dimensions and output pointer contract with `src/game/pixel/court3d/native.ts` stay the same. The rasterizer checks vertical overlap before the horizontal span. The final version keeps the original geometric bounds. A trial depth shortcut failed on extreme tapers and was discarded.
- Wasm linear memory after initialization fell from 7,798,784 to 5,373,952 bytes, a 31% saving. The compiled module grew from 16,501 to 17,807 bytes. No quality setting, model toggle, renderer fallback, simulation, account state or save format changed.

## Measurements

The table shows median CPU milliseconds per warm atlas in local WebKit on Linux, using the same Rust source and compiler flags as the committed renderer. Each side rendered the same prepacked frames. Nine batches per variant alternated order, with eight draws per batch or sixteen for low density. Timing sampled the WebKit page thread's scheduler CPU counter around each batch. It includes the stream copy and Wasm paint. Camera, pose generation, canvas upload, compositing and game logic were outside the measurement.

| Fixture | Density | Before | After | Saved |
|---|---:|---:|---:|---:|
| NBA, 10 players at 63 px | 1.8 | 8.478 | 6.395 | 24.6% |
| NFL, 22 players at 35 px | 1.8 | 7.856 | 5.987 | 23.8% |
| Soccer, 22 players at 35 px | 1.8 | 5.727 | 4.034 | 29.6% |
| NBA, low detail | 1.0 | 3.136 | 2.267 | 27.7% |
| NBA, forced 3D | 2.25 | 12.459 | 9.036 | 27.5% |

Mean time saved across these WebKit cases was 26.6%. A separate Node 24 V8 run of the committed files measured 16.7% to 22.3% with the script below. The CPU was shared during these tests. Timings vary with load and engine. Actual iPhone frame rates, battery life and thermals still require device testing.

## Verification and replay

A byte comparison against the original Wasm found zero differing RGBA pixels across 81,804,780 samples. The offline test covered 138 frozen atlas streams from all three sports, 108 clipped variants, 100 randomized stress frames with 10,000 oriented tapered primitives, and 72 views using the studio fitting dimensions, props, turns and zoom. This comparison is specific to the performance commit. Later intentional artwork changes may produce different pixels.

To repeat the match subset from the repository root with the local dependencies installed, extract both renderer revisions and run the isolated benchmark. Use the current working tree for generating identical input streams on both sides. The script checks all RGBA values before timing, reports initialized memory, and uses main-thread CPU time where Node exposes it. The fallback uses elapsed time.

```sh
scratch=$(mktemp -d)
git show 3f37e1a:src/assets/astra/players.wasm > "$scratch/before.wasm"
git show e74d67e:src/assets/astra/players.wasm > "$scratch/after.wasm"
./node_modules/.bin/vite-node scripts/qa/model-performance.mjs "$scratch/before.wasm" "$scratch/after.wasm"
```

For a future performance-only change use the previous binary as the first argument and omit the second to measure the working tree. Rebuild with Rust 1.90.0, target `wasm32-unknown-unknown`, via `./native/build.sh`. The build script also emits the separate arena binary. Check which files changed before committing.

## Adaptive court and pitch detail

Codex (OpenAI) · 28 December 2026. In Auto, all three match renderers and their solo defensive views use `src/game/pixel/surface.ts`. It measures both JavaScript drawing time and the interval to the next draw. That second time includes deferred graphics work. It ignores the first four draws, long interruptions and invalid samples. Isolated stalls and an otherwise smooth 30 Hz clock should leave density alone.

The starting canvas backing ranges from 1× to 2× depending on area. When the median of 18 draws is expensive, Auto can reduce it to 1×. Two moderately slow windows step it to 1.5× first where possible. On a full-size ground texture the renderer then draws the lines onto the cached floor, reusing them at a fixed camera angle. It never reduces the CSS size of players, goals or tap targets. The preference lasts for one match or Training Camp set. Each defensive turn still frees its canvases. Classic, forced 3D and art comparison modes keep their original settings. No quality decision is included in a save, game clock or match result.

### Check the frame interval

Run Vite without HMR, point `PS_QA_URL` at localhost and make the standard test profiles. `node scripts/qa/astra-surface.mjs` samples 114 draws after warmup, in Auto, with only the dynamic adjustment disabled, then Auto a second time. A sport argument limits the run. Use `PS_QA_WEBKIT=1` with a Playwright WebKit installation for that engine.

Earlier diagnostic sampling at 393 × 852 on shared Linux WebKit showed the following median milliseconds between draws. For Auto the table uses only samples after reduction. The disabled condition keeps the full 786 px backing. The two Auto runs bracket the control to expose the variation in CPU load. Soccer used 98 samples per run. Chrome kept the full 2× canvas in the NBA and NFL runs. These timings are browser observations, not predictions of a particular iPhone's performance.

| Scene | Auto pass 1 | Adjustment disabled | Auto pass 2 |
| --- | ---: | ---: | ---: |
| Basketball defense | 38 | 146 | 69 |
| Football defense | 18 | 38 | 19 |
| Soccer defense | 33 | 56 | 31 |

For fixed input checks run `npx vitest run src/game/pixel/surface.test.ts`. The touch suite `npm run qa:phone -- football` also pauses football in each orientation, rotates twice, checks for painted pixels in the frozen view, checks play time and resumes into the same play.

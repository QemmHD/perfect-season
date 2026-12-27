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

// Codex (OpenAI) · Astra. Compare two local player renderers on the same
// packed match streams. Runs offline via vite-node. No canvas, profile or relay.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { LOOKS } from '../../src/game/pixel/__fixtures__/looks';
import { Athletes, PARTS } from '../../src/game/pixel/court3d/athlete';
import { STRIDE } from '../../src/game/pixel/court3d/mesh';
import { bounds, pack, position } from '../../src/game/pixel/court3d/pack';
import * as P from '../../src/game/pixel/poses';

function renderer(path) {
  const code = new WebAssembly.Module(readFileSync(path));
  assert.deepEqual(WebAssembly.Module.imports(code), []);
  const wasm = new WebAssembly.Instance(code).exports;
  const input = wasm.stream();
  const memory = wasm.memory.buffer;
  const stream = new Float32Array(memory, input, PARTS * STRIDE);
  console.log(path, memory.byteLength, 'bytes of Wasm memory');
  return ({ data, w, h }) => {
    stream.set(data);
    const ptr = wasm.paint(data.length / STRIDE, w, h);
    if (!ptr || memory !== wasm.memory.buffer) throw Error('Invalid output or detached buffer');
    return new Uint32Array(memory, ptr, w * h);
  };
}

function frame(sport, phase, density) {
  const a = new Athletes();
  const count = sport === 'nba' ? 10 : 22;
  const size = count === 10 ? 63 : 35;
  const tiles = Array.from({ length: count }, (_, i) => {
    const t = (phase + i * 0.09) % 1;
    const [look, pose] = {
      nba: [i % 3, [P.jumpShot(t), P.layup(t), P.run(t), P.defend(t, 0.84), P.dribble(t, 0.92),
        P.contest(t), P.secureBoard(t), P.crossover(t), P.pass(t), P.pumpFake(t)][i]],
      nfl: [3, [P.throwBall(t), P.run(t), P.block(t), P.carry(t), P.backpedal(t),
        P.stance(false), P.readyAtSnap('receiver', t)][i % 7]],
      soccer: [i % 11 ? 4 : 5, i % 3 ? P.run(t) : P.kickLeg(t)],
    }[sport];
    const from = a.count;
    const view = { facing: i * 0.8 + phase * Math.PI * 2, pitch: 0.36 };
    a.write(LOOKS[look], pose, view, size, 0, 0, 1, i % 2 === 1, false);
    return { ...bounds(a.data, from, a.count), from, to: a.count };
  });
  const w = 1024;
  const scale = pack(tiles, w, 768, density);
  let top = 0;
  for (const tile of tiles) {
    position(a.data, tile.from, tile.to, tile, scale);
    top = Math.max(top, tile.region.y + tile.region.h);
  }
  const h = Math.min(768, Math.ceil((Math.ceil(top) + 1) / 32) * 32);
  return { data: a.data.slice(0, a.count * STRIDE), w, h };
}

// Prefer the main thread's CPU usage on Node versions that expose it.
// This avoids billing the renderer when another task owns the CPU.
function clock() {
  if (!process.threadCpuUsage) return performance.now();
  const { user, system } = process.threadCpuUsage();
  return (user + system) / 1000;
}
console.log(process.threadCpuUsage ? 'Main-thread CPU' : 'Wall clock');
const reference = process.argv[2];
if (!reference) throw Error('Pass a previous players.wasm as the first argument');
const render = [renderer(reference), renderer(process.argv[3] || 'src/assets/astra/players.wasm')];
const median = values => values.sort((a, b) => a - b)[values.length >> 1];
const suites = [['nba', 1.8], ['nfl', 1.8], ['soccer', 1.8], ['nba', 1], ['nba', 2.25]];
for (const [sport, density] of suites) {
  const frames = Array.from({ length: 12 }, (_, i) => frame(sport, i / 12, density));
  let pixels = 0;
  for (const [i, data] of frames.entries()) {
    const [before, after] = render.map(draw => draw(data));
    if (!before.every((rgba, p) => rgba === after[p])) {
      const p = before.findIndex((rgba, j) => rgba !== after[j]);
      throw Error(`Different RGBA at ${sport} frame ${i}, x ${p % data.w}, y ${Math.floor(p / data.w)}`);
    }
    pixels += before.length;
  }
  const timings = [[], []];
  for (let batch = 0; batch < 9; batch++) {
    for (const index of [batch % 2, 1 - (batch % 2)]) {
      const start = clock();
      for (const data of frames) render[index](data);
      timings[index].push((clock() - start) / frames.length);
    }
  }
  const [before, after] = timings.map(median);
  console.log(`${sport} ×${density} · ${pixels} matching pixels · ${before.toFixed(2)} → ${after.toFixed(2)} ms · ${(100 * (1 - after / before)).toFixed(1)}% saved`);
}

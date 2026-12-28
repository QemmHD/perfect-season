// Codex (OpenAI), Astra. No browser or network. Verify the shipped Rust module.
import { describe, it, expect } from 'vitest';
import { LOOKS } from '../__fixtures__/looks';
import { Athletes, PARTS } from './athlete';
import { STRIDE } from './mesh';
import { bounds, pack, position } from './pack';
import { DetailBudget } from './quality';
import { STAND, joints, project, mirrorMotion } from '../rig';
import { shapeFor } from '../body';
import { run, carry, throwBall, contest, layup, pass, cutWithBall } from '../poses';

interface Exports {
  memory: WebAssembly.Memory;
  stream(): number;
  paint(n: number, w: number, h: number): number;
}
async function load() {
  const fs = (await import('node:fs' as string)) as { readFileSync(name: string): Uint8Array };
  const file = new Uint8Array(fs.readFileSync('src/assets/astra/players.wasm'));
  const code = await WebAssembly.compile(file);
  expect(WebAssembly.Module.imports(code)).toEqual([]);
  const wasm = new WebAssembly.Instance(code).exports as unknown as Exports;
  const pointer = wasm.stream();
  const stream = new Float32Array(wasm.memory.buffer, pointer, PARTS * STRIDE);
  return { wasm, stream };
}

describe('Astra match models', () => {
  it('locks both hands to the rig for each sport, including left-handed motions and camera turns', () => {
    const a = new Athletes();
    let worst = 0;
    for (const look of LOOKS)
      for (const pose of [
        STAND,
        pass(0.3),
        run(0.6),
        carry(0.5),
        layup(0.73),
        throwBall(0.77),
        contest(0.4),
        cutWithBall(0.29, -1),
      ]) {
        const j = joints(pose, shapeFor(look));
        for (const mirror of [false, true])
          for (const facing of [0, -Math.PI / 2, 0.376, Math.PI]) {
            a.reset();
            const view = { facing, pitch: 0.4 };
            const got = a.write(look, j, view, 65, 0, 0, 1, mirror, true);
            const q = mirror ? mirrorMotion(j) : j;
            const hands = [project(q.handL, view, 65), project(q.handR, view, 65)];
            if (mirror) hands.reverse();
            worst = Math.max(
              worst,
              Math.abs(hands[0].x - got.handL.x),
              Math.abs(hands[0].y - got.handL.y),
              Math.abs(hands[1].x - got.handR.x),
              Math.abs(hands[1].y - got.handR.y)
            );
            if (!Number.isFinite(got.top) || !a.data.subarray(0, a.count * STRIDE).every(Number.isFinite))
              throw new Error('Invalid projection');
          }
      }
    expect(worst).toBeLessThan(0.001);
  });
  it('packs 22 fully extended, individually posed players without overlap, clipping or detached hands', async () => {
    const { wasm, stream } = await load();
    const a = new Athletes();
    const entries = Array.from({ length: 22 }, (_, i) => {
      const pose = i % 3 === 0 ? contest(0.58) : i % 3 === 1 ? throwBall(0.4) : run(i / 22, 1);
      const from = a.count;
      const size = 28 + 3 * i;
      const view = { facing: i * 0.7, pitch: 0.24 };
      const anchors = a.write(LOOKS[i % LOOKS.length], pose, view, size, 0, 0, 1, i % 2 === 0, true);
      const to = a.count;
      return { ...bounds(a.data, from, to), from, to, anchors };
    });
    const w = 1024,
      h = 768;
    const d = pack(entries, w, h, 2.75);
    expect(d).toBeGreaterThan(1.2);
    expect(a.count).toBeGreaterThan(650);
    expect(a.count).toBeLessThan(PARTS);
    const index = new Uint8Array(w * h);
    for (const [i, tile] of entries.entries()) {
      position(a.data, tile.from, tile.to, tile, d);
      const r = tile.region;
      expect(r.x + r.w).toBeLessThan(w);
      expect(r.y + r.h).toBeLessThan(h);
      for (let y = r.y; y < r.y + r.h; y++)
        for (let x = r.x; x < r.x + r.w; x++) {
          if (index[y * w + x]) throw new Error('Tiles overlap');
          index[y * w + x] = i + 1;
        }
    }
    stream.set(a.data);
    const ptr = wasm.paint(a.count, w, h);
    expect(ptr).toBeGreaterThan(0);
    const px = new Uint32Array(wasm.memory.buffer, ptr, w * h);
    const opaque = entries.map(() => 0);
    let escape = 0;
    for (let i = 0; i < px.length; i++)
      if (px[i]) {
        if (index[i] === 0) escape++;
        else opaque[index[i] - 1]++;
      }
    expect(escape).toBe(0);
    expect(Math.min(...opaque)).toBeGreaterThan(150);
    let gaps = 0;
    for (const t of entries) {
      for (const hand of [t.anchors.handL, t.anchors.handR]) {
        const x = Math.floor(t.region.x + (t.ax + hand.x) * d);
        const y = Math.floor(t.region.y + (t.ay + hand.y) * d);
        let hits = 0;
        for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) if (px[(y + j) * w + x + k]) hits++;
        if (!hits) gaps++;
      }
    }
    expect(gaps).toBe(0);
  });
  it('rejects an oversized stream or surface, clears prior frames and preserves view memory', async () => {
    const { wasm, stream } = await load();
    const data = new Athletes();
    data.write(LOOKS[1], STAND, { facing: 0.1, pitch: 0.22 }, 96, 60, 107, 1);
    stream.set(data.data);
    expect(wasm.paint(PARTS + 1, 100, 100)).toBe(0);
    expect(wasm.paint(1, 1025, 400)).toBe(0);
    expect(wasm.paint(1, 10, 769)).toBe(0);
    expect(wasm.paint(1, 0, 0)).toBe(0);
    const ptr = wasm.paint(data.count, 121, 111);
    const image = new Uint32Array(wasm.memory.buffer, ptr, 121 * 111);
    expect(image.some((x) => x !== 0)).toBe(true);
    expect(wasm.paint(0, 121, 111)).toBe(ptr);
    expect(image.some((x) => x !== 0)).toBe(false);
    expect(stream.buffer).toBe(wasm.memory.buffer);
  });
  it('uses real surface depth independent of draw order and keeps the number facing the right way', async () => {
    const { wasm, stream } = await load();
    const w = 224,
      h = 256;
    function read(num: number, front: boolean) {
      const a = new Athletes();
      a.write({ ...LOOKS[1], num }, STAND, { facing: front ? Math.PI / 2 : -Math.PI / 2, pitch: 0 }, 228, 112, 246, 1);
      stream.set(a.data);
      const ptr = wasm.paint(a.count, w, h);
      return new Uint32Array(wasm.memory.buffer, ptr, w * h).slice();
    }
    const diff = (a: Uint32Array, b: Uint32Array) => a.reduce((n, c, i) => n + Number(c !== b[i]), 0);
    for (const front of [true, false]) {
      const one = read(11, front);
      const other = read(84, front);
      expect(diff(one, other)).toBeGreaterThan(150);
      expect(diff(one, read(11, front))).toBe(0);
    }
    const draw = (reverse: boolean) => {
      // Two overlapping spheres. The nearer red surface must win in either order.
      const unit = (z: number, r: number, g: number) => [
        10,
        10,
        z,
        0,
        6,
        0,
        0,
        0,
        0,
        6,
        0,
        0,
        0,
        0,
        6,
        0,
        r,
        g,
        0,
        0,
        0,
        0,
        0,
        -1,
      ];
      const rows = [unit(1, 0, 1), unit(4, 1, 0)];
      stream.set((reverse ? rows.reverse() : rows).flat());
      const ptr = wasm.paint(2, 20, 20);
      return new Uint8Array(wasm.memory.buffer, ptr + (10 * 20 + 10) * 4, 4).slice();
    };
    const red = draw(false);
    expect(red[0]).toBeGreaterThan(red[1] + 100);
    expect(draw(true)).toEqual(red);
  });
  it('adjusts model detail from sustained work and ignores isolated pauses', () => {
    const q = new DetailBudget();
    for (let i = 0; i < 72; i++) q.record(i % 9 === 0 ? 200 : 2);
    expect(q.density).toBe(2.5);
    for (let i = 0; i < 54; i++) q.record(12);
    expect(q.density).toBe(1.5);
    expect(q.classic).toBe(false);
    for (let i = 0; i < 72; i++) q.record(32);
    expect(q.classic).toBe(true);
  });
});

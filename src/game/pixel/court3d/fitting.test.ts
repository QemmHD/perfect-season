// Codex (OpenAI) · Exercise the checked-in Wasm, including allocation on an
// inspection module. Exhaustive angle tests use synthetic athlete fixtures.
import { describe, expect, it } from 'vitest';
import { LOOKS } from '../__fixtures__/looks';
import { STAND } from '../rig';
import { defaultAppearance } from '../appearance';
import { Athletes, PARTS } from './athlete';
import { shirtName } from './lettering';
import { STRIDE, SURFACE } from './mesh';
import { bounds, position } from './pack';

describe('Astra static fitted kit', () => {
  it('keeps marks on the last name and handles a single name, suffix and an empty name', () => {
    expect(shirtName('Ari O’Neil Jr.')).toBe('O’NEIL');
    expect(shirtName('  El Aubry-García III  ')).toBe('AUBRY-GARCÍA');
    expect(shirtName('Eliáš')).toBe('ELIÁŠ');
    expect(shirtName('')).toBe('');
  });

  it('projects one high definition kit over every angle with and without headgear', () => {
    const model = new Athletes();
    let high = 0;
    for (const base of LOOKS)
      for (const bareHead of [true, false]) {
        const app = defaultAppearance(base.sport, 'demo', 2018, 'PG');
        for (let angle = 0; angle < 16; angle++) {
          model.reset();
          const view = { facing: (angle * Math.PI) / 8, pitch: 0.009 };
          const look = { ...base, bareHead, portrait: true, app };
          model.write(look, STAND, view, 1112, 0, 0, 1, false, true, true);
          const tile = bounds(model.data, 0, model.count);
          high = Math.max(model.count, high);
          let shirts = 0,
            helmets = 0;
          for (let i = 0; i < model.count * STRIDE; i += STRIDE) {
            if (model.data[i + 3] === SURFACE.printed) shirts++;
            if (model.data[i + 3] === SURFACE.openHelmet) helmets++;
          }
          if (shirts !== 1 || helmets !== Number(base.sport === 'nfl' && !bareHead)) throw new Error('incorrect uniform');
          if (!(tile.h > 870 && tile.h < 1450 && tile.w > 260 && tile.w < 930)) throw new Error('out of bounds');
        }
      }
    expect(high).toBeLessThan(450);
  });

  it('wraps the two panels on the correct faces and never sends them into the match path', async () => {
    const fs = (await import('node:fs' as string)) as { readFileSync(name: string): Uint8Array };
    const code = await WebAssembly.compile(new Uint8Array(fs.readFileSync('src/assets/astra/players.wasm')));
    const wasm = new WebAssembly.Instance(code).exports as unknown as {
      memory: WebAssembly.Memory;
      stream(): number;
      lettering(): number;
      paint(parts: number, width: number, height: number): number;
    };
    const ptr = wasm.stream();
    const address = wasm.lettering();
    const buffer = wasm.memory.buffer;
    const stream = new Float32Array(buffer, ptr, STRIDE * PARTS);
    const sheet = new Uint32Array(buffer, address, 2 * 256 ** 2);
    const data = new Athletes();
    const paint = (front: boolean, shirt = true) => {
      const w = 480,
        h = 576;
      data.reset();
      data.write(
        { ...LOOKS[0], portrait: true },
        STAND,
        { facing: ((front ? 1 : -1) * Math.PI) / 2, pitch: 0 },
        490,
        0,
        0,
        1,
        false,
        true,
        shirt
      );
      const tile = bounds(data.data, 0, data.count);
      tile.region.x = w / 2 - tile.ax;
      tile.region.y = 6;
      position(data.data, 0, data.count, tile, 1);
      stream.set(data.data.subarray(0, data.count * STRIDE));
      return new Uint32Array(buffer, wasm.paint(data.count, w, h), w * h).slice();
    };
    const changed = (a: Uint32Array, b: Uint32Array) => a.reduce((n, v, i) => n + Number(v !== b[i]), 0);
    const match = paint(true, false),
      front = paint(true),
      back = paint(false);
    sheet.fill(0xff0032ff, 0, 256 ** 2);
    expect(changed(front, paint(true))).toBeGreaterThan(4200);
    expect(changed(back, paint(false))).toBe(0);
    const check = paint(true);
    sheet.fill(0xff22fd03, 256 ** 2);
    expect(changed(check, paint(true))).toBe(0);
    expect(changed(back, paint(false))).toBeGreaterThan(4200);
    expect(changed(match, paint(true, false))).toBe(0);
    expect(wasm.lettering()).toBe(address);
    expect(wasm.memory.buffer).toBe(buffer);
  });
});

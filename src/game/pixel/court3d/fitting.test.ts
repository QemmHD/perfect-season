// Codex (OpenAI) · Exercise the checked-in Wasm, including allocation on an
// inspection module. Exhaustive angle tests use synthetic athlete fixtures.
import { describe, expect, it } from 'vitest';
import { LOOKS } from '../__fixtures__/looks';
import { STAND } from '../rig';
import type { Look } from '../body';
import { defaultAppearance } from '../appearance';
import { Athletes, PARTS } from './athlete';
import { shirtName } from './lettering';
import { STRIDE, SURFACE } from './mesh';
import { bounds, position } from './pack';

async function renderer() {
  const fs = (await import('node:fs' as string)) as { readFileSync(name: string): Uint8Array };
  const code = await WebAssembly.compile(new Uint8Array(fs.readFileSync('src/assets/astra/players.wasm')));
  return new WebAssembly.Instance(code).exports as unknown as {
    memory: WebAssembly.Memory;
    stream(): number;
    lettering(): number;
    paint(parts: number, width: number, height: number): number;
  };
}

// Check the pixels the phone actually receives. A correctly coloured sock
// hidden inside an opaque calf still passes checks on the geometry alone.
async function kitPixels() {
  const wasm = await renderer();
  const ptr = wasm.stream();
  const stream = new Float32Array(wasm.memory.buffer, ptr, STRIDE * PARTS);
  const model = new Athletes();
  return (look: Look, size: number, angle: number) => {
    const studio = !!look.portrait;
    const side = Math.ceil(size * 1.24);
    model.reset();
    model.write(look, STAND, { facing: angle, pitch: 0.07 }, size, side * 0.5, side * 0.9, 1, false, studio);
    stream.set(model.data.subarray(0, model.count * STRIDE));
    const pixels = wasm.paint(model.count, side, side);
    expect(pixels).toBeGreaterThan(0);
    return new Uint32Array(wasm.memory.buffer, pixels, side * side).slice();
  };
}
const changed = (a: Uint32Array, b: Uint32Array) => a.reduce((n, v, i) => n + Number(v !== b[i]), 0);

describe('Astra static fitted kit', () => {
  it('keeps the high sock outside the leg in matches and in Player view, and honors low cuts', async () => {
    const paint = await kitPixels();
    for (const l of [LOOKS[0], LOOKS[3], LOOKS[4]]) {
      const app = defaultAppearance(l.sport, 'kit-test', 2024);
      for (const size of [35, 324]) {
        for (const facing of [0.22, Math.PI / 2, -Math.PI / 2]) {
          const visible = (socks: 'low' | 'high') => {
            const look = { ...l, app: { ...app, socks }, portrait: size === 324 };
            return changed(paint(look, size, facing), paint({ ...look, socks: '#ff11fc' }, size, facing));
          };
          const high = visible('high');
          expect(high).toBeGreaterThan(size * size * 0.004);
          if (l.sport !== 'nfl') expect(high).toBeGreaterThan(visible('low') * 2);
        }
      }
    }
  });

  it('shows clear and tinted shields, a mouthguard and sleeve accents without painting a visor on the bare head', async () => {
    const paint = await kitPixels();
    const app = defaultAppearance('nfl', 'kit-test', 2024);
    const draw = (changes: Partial<typeof app>, bareHead = false) =>
      paint(
        {
          ...LOOKS[3],
          app: { ...app, ...changes },
          portrait: true,
          bareHead,
        },
        460,
        Math.PI / 2
      );
    const clear = { eyes: 'visor-clear' } as const;
    const open = draw({});
    const edge = changed(open, draw(clear));
    expect(edge).toBeGreaterThan(16);
    expect(changed(open, draw({ eyes: 'visor-dark' }))).toBeGreaterThan(edge * 2);
    expect(changed(draw({}, true), draw(clear, true))).toBe(0);
    expect(changed(open, draw({ mouthguard: true }))).toBeGreaterThan(10);
    expect(changed(draw({ armL: 'long' }), draw({ armL: 'long', armC: 'white' }))).toBeGreaterThan(100);
  });

  it('uses five footwear cuts at equal match scale, with exactly two boots and no studio studs', () => {
    const shapes = new Set<string>();
    const a = new Athletes();
    for (const look of [
      { ...LOOKS[0], season: 1988 },
      { ...LOOKS[0], season: 2024 },
      { ...LOOKS[3], pads: 1.25 },
      { ...LOOKS[3], pads: 1 },
      LOOKS[4],
    ]) {
      a.reset();
      a.write(look, STAND, { facing: 0, pitch: 0 }, 80, 0, 0, 1);
      let count = 0;
      for (let i = 0; i < a.count * STRIDE; i += STRIDE) {
        if (a.data[i + 3] !== SURFACE.boot) continue;
        count++;
        const radii = [4, 8, 12].map((k) => Math.hypot(...a.data.subarray(i + k, i + k + 3)).toFixed(2));
        shapes.add(radii.join('/'));
      }
      expect(count).toBe(2);
    }
    expect(shapes.size).toBe(5);
  });

  it('changes the kit width for stockier builds without shifting the rig or the ball', () => {
    const a = new Athletes();
    const app = defaultAppearance('nfl', 'kit-test', 2024);
    const measure = (build: 'avg' | 'stocky' | 'heavy') => {
      a.reset();
      const look = { ...LOOKS[3], app: { ...app, build } };
      const anchors = a.write(look, STAND, { facing: Math.PI / 2, pitch: 0 }, 70, 0, 0, 1);
      for (let i = 0; i < a.count * STRIDE; i += STRIDE) {
        if (a.data[i + 3] === SURFACE.shirt) return { anchors, width: Math.abs(a.data[i + 12]) };
      }
      throw Error('Missing shirt');
    };
    const avg = measure('avg'),
      stocky = measure('stocky'),
      heavy = measure('heavy');
    expect(stocky.anchors).toEqual(avg.anchors);
    expect(heavy.anchors).toEqual(avg.anchors);
    expect(stocky.width).toBeGreaterThan(avg.width);
    expect(heavy.width).toBeGreaterThan(stocky.width);
  });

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
    const wasm = await renderer();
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

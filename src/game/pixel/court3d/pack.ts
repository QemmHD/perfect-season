// Codex (OpenAI), Astra. Fit the visible team into one shared surface.
// Compute bounds from the actual pose (including fully extended limbs).
import { STRIDE } from './mesh';

export interface Tile {
  w: number;
  h: number;
  ax: number;
  ay: number;
  region: { x: number; y: number; w: number; h: number };
}

export function bounds(data: Float32Array, from: number, to: number): Tile {
  let left = 0,
    top = 0,
    right = 0,
    base = 0;
  // A ring's projection onto an axis is bounded by the length of its two
  // projected radii. Account for taper at the wider end and the entire bone.
  for (let i = from * STRIDE; i < to * STRIDE; i += STRIDE) {
    const k = 1 + Math.abs(data[i + 11]);
    const rx = Math.sqrt(data[i + 4] ** 2 + data[i + 12] ** 2) * k + Math.abs(data[i + 8]);
    const ry = Math.sqrt(data[i + 5] ** 2 + data[i + 13] ** 2) * k + Math.abs(data[i + 9]);
    const x = data[i],
      y = data[i + 1];
    left = Math.min(left, x - rx);
    right = Math.max(right, x + rx);
    top = Math.min(top, y - ry);
    base = Math.max(base, y + ry);
  }
  if (!Number.isFinite(left + right + top + base)) throw new Error('Invalid model pose');
  return { ax: 1 - left, ay: 1 - top, w: right - left + 2, h: base - top + 2, region: { x: 0, y: 0, w: 0, h: 0 } };
}

/** Largest-first shelf packing, leaving a clear texel on every side.
 * 'region' is the only mutable field. Body positions never depend on quality. */
export function pack(tiles: Tile[], width: number, height: number, density: number): number {
  tiles.sort((a, b) => b.h - a.h);
  for (let scale = density; scale >= 0.25; scale *= 0.81) {
    let x = 1,
      y = 1,
      next = 1;
    let ok = true;
    for (const tile of tiles) {
      const r = tile.region;
      r.w = tile.w * scale;
      r.h = tile.h * scale;
      if (x + r.w + 1 > width) {
        x = 1;
        y = next;
      }
      if (x + r.w + 1 > width || y + r.h + 1 > height) {
        ok = false;
        break;
      }
      r.x = x;
      r.y = y;
      x += Math.ceil(r.w) + 2;
      next = Math.max(next, y + Math.ceil(r.h) + 2);
    }
    if (ok) return scale;
  }
  throw new Error('Too many visible models');
}

export function position(data: Float32Array, from: number, to: number, tile: Tile, density: number) {
  const x = tile.region.x + tile.ax * density,
    y = tile.region.y + tile.ay * density;
  for (let i = from * STRIDE; i < to * STRIDE; i += STRIDE) {
    data[i] = data[i] * density + x;
    data[i + 1] = data[i + 1] * density + y;
    data[i + 2] *= density;
    for (let k = i + 4; k <= i + 12; k += 4) {
      data[k] *= density;
      data[k + 1] *= density;
      data[k + 2] *= density;
    }
  }
}

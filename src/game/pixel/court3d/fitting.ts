// Codex (OpenAI) · A single, lazy-loaded, high resolution render of the
// current card in Player view. No browser GPU requirement, no frame loop.
import { printUniform } from './lettering';
import { canModel } from './preference';
import { NativeModels, prepareModels } from './native';
import { bounds, position } from './pack';
import type { Look } from '../body';
import type { Pose, View } from '../rig';

export async function openFitting() {
  if (!canModel() || !(await prepareModels())) return null;
  try {
    return new NativeModels(672, 704);
  } catch {
    return null;
  }
}

export function fittedUniform(
  driver: NativeModels,
  target: HTMLCanvasElement,
  look: Look,
  pose: Pose,
  view: View,
  close: boolean
) {
  const batch = driver.athletes;
  batch.reset();
  // Use body units here. Zoom renders from the original shape and clips the
  // legs in the viewport, preserving face, fingers, laces and fabric detail.
  const ht = close ? 1112 : 516 * Math.max(0.9, Math.min(1.045, look.ht / 77));
  batch.write(look, pose, view, ht, 0, 0, 1, false, true, printUniform(driver, look));
  const tile = bounds(batch.data, 0, batch.count);
  const ext = Math.max(tile.ax, tile.w - tile.ax);
  const scale = close ? 1 : Math.min(1, 326 / ext, 680 / tile.h);
  const height = close ? 560 : Math.max(605, Math.ceil(tile.h * scale + 22));
  const width = close ? 664 : Math.max(552, 2 * Math.ceil(ext * scale + 8));
  tile.region.x = width / 2 - tile.ax * scale;
  tile.region.y = close ? 12 : height - tile.h * scale - 10;
  position(batch.data, 0, batch.count, tile, scale);
  driver.paint(width, height);
  // One reusable target. Avoid encoding a large PNG during a touch drag,
  // keeping sixteen decoded images alive, and waiting on async image decode.
  const g = target.getContext('2d');
  if (!g) throw new Error('Player view unavailable');
  if (target.width !== width) target.width = width;
  if (target.height !== height) target.height = height;
  g.clearRect(0, 0, width, height);
  g.drawImage(driver.canvas, 0, 0, width, height, 0, 0, width, height);
}

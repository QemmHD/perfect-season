// Codex (OpenAI) · Astra. The game owns positions, poses, lift, collision,
// sorting, the ball and overlays. This class only draws the visible outfits.
// Pose every athlete, pack the silhouettes once, draw in Rust/WebAssembly,
// then interleave them with equipment and the ball in original depth order.
import { type Look, drawBody, freeCanvas } from '../body';
import { type View, type Pose, type Joints } from '../rig';
import { type ArtSprite, toView, ART_C } from '../art-scale';
import { type Tile, bounds, pack, position } from './pack';
import { canModel, markUnavailable, modelMode } from './preference';
import { NativeModels, prepareModels, ready } from './native';
import { DetailBudget } from './quality';

interface Entry extends Tile {
  from: number;
  to: number;
  sprite: ArtSprite;
  look: Look;
  pose: Pose | Joints;
  view: View;
  size: number;
  mirror: boolean;
}

export class ModelAtlas {
  private batch: NativeModels | null = null;
  private disabled = false;
  private entries: Entry[] = [];
  private recover: HTMLCanvasElement[] = [];
  private budget = new DetailBudget();
  private work = 0;
  private detail = false;
  active = false;
  constructor() {
    if (canModel())
      void prepareModels().then((ok) => {
        if (!ok) markUnavailable();
      });
  }
  get full() {
    return this.active && !this.budget.low;
  }
  get scale() {
    return this.detail ? 2.75 : modelMode() === '3d' ? 2.25 : this.budget.density;
  }
  private emergency(look: Look, pose: Pose | Joints, view: View, size: number, mirror: boolean) {
    const s = drawBody(look, pose, view, Math.max(6, Math.round(size)), mirror);
    this.recover.push(s.canvas);
    return toView(s, ART_C);
  }
  private fallback(error: unknown) {
    if (import.meta.env.DEV && error) console.warn('[Astra models]', error);
    this.disabled = true;
    this.active = false;
    // Draw this frame even if a browser stops providing WebAssembly memory.
    for (const item of this.entries) {
      const s = this.emergency(item.look, item.pose, item.view, item.size, item.mirror);
      Object.assign(item.sprite, s, { region: undefined });
    }
    this.entries.length = 0;
    this.batch?.dispose();
    this.batch = null;
  }
  private finish() {
    for (const c of this.recover) freeCanvas(c);
    this.recover.length = 0;
    this.entries.length = 0;
    this.work = 0;
  }
  /** Once per painted frame. An unavailable driver just uses classic art. */
  begin(allow = true, detail = false): boolean {
    this.finish();
    this.active = false;
    this.detail = detail;
    if (this.disabled || !allow || !canModel()) return false;
    if (!ready()) {
      void prepareModels();
      return false;
    }
    try {
      if (this.budget.classic && modelMode() === 'auto' && !detail) {
        this.fallback(null);
        return false;
      }
      this.batch ??= new NativeModels();
      this.batch.athletes.reset();
      return (this.active = true);
    } catch (e) {
      this.fallback(e);
      return false;
    }
  }
  /** Only during an active batch. References expire at the next begin(). */
  add(look: Look, pose: Pose | Joints, view: View, size: number, mirror = false): ArtSprite {
    const started = performance.now();
    try {
      const { canvas, athletes } = this.batch!;
      const from = athletes.count;
      const anchors = athletes.write(look, pose, view, size, 0, 0, 1, mirror, this.detail);
      const to = athletes.count;
      const tile = bounds(athletes.data, from, to);
      const { ax, ay, w, h, region } = tile;
      const sprite: ArtSprite = {
        canvas,
        w,
        h,
        ax,
        ay,
        region,
        top: anchors.top + ay,
        cpa: 1,
        backing: 1,
        handL: { x: ax + anchors.handL.x, y: ay + anchors.handL.y },
        handR: { x: ax + anchors.handR.x, y: ay + anchors.handR.y },
      };
      this.entries.push({ ...tile, from, to, look, pose, view, size, mirror, sprite });
      this.work += performance.now() - started;
      return sprite;
    } catch (e) {
      this.fallback(e);
      return this.emergency(look, pose, view, size, mirror);
    }
  }
  /** Commit a single shared team image before the first 2D composite. */
  flush() {
    if (!this.batch || !this.active || !this.entries.length) return;
    try {
      const started = performance.now();
      const { canvas, athletes } = this.batch;
      const { data } = athletes;
      const density = pack(this.entries, canvas.width, canvas.height, this.scale);
      let w = 0,
        h = 0;
      for (const e of this.entries) {
        position(data, e.from, e.to, e, density);
        w = Math.max(w, e.region.x + e.region.w);
        h = Math.max(h, e.region.y + e.region.h);
      }
      this.batch.paint(Math.ceil(w), Math.ceil(h));
      if (!this.detail && modelMode() === 'auto') this.budget.record(this.work + performance.now() - started);
    } catch (e) {
      this.fallback(e);
    }
  }
  dispose() {
    this.finish();
    this.batch?.dispose();
    this.batch = null;
    this.disabled = false;
    this.active = false;
    this.budget = new DetailBudget();
  }
}

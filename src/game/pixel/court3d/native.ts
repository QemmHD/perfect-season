// Codex (OpenAI), Astra. The native renderer never receives game state.
// Coordinates, directions and colours in, a transient RGBA team image out.
import { Athletes, PARTS } from './athlete';
import { STRIDE } from './mesh';
import { freeCanvas } from '../body';

interface PaintModule {
  memory: WebAssembly.Memory;
  stream(): number;
  lettering?(): number;
  paint(n: number, w: number, h: number): number;
}

let code: WebAssembly.Module | undefined;
let waiting: Promise<boolean> | undefined;

export function prepareModels(): Promise<boolean> {
  if (!waiting)
    waiting = (async () => {
      if (typeof window === 'undefined' || typeof WebAssembly === 'undefined') return false;
      const url = new URL('../../../assets/astra/players.wasm', import.meta.url);
      const reply = await fetch(url);
      if (!reply.ok) return false;
      code = await WebAssembly.compile(await reply.arrayBuffer());
      return true;
    })().catch(() => false);
  return waiting;
}

export function ready() {
  return !!code;
}

export class NativeModels {
  readonly canvas = document.createElement('canvas');
  readonly athletes = new Athletes();
  private wasm: PaintModule;
  private input: Float32Array;
  private context: CanvasRenderingContext2D;
  private image?: ImageData;
  private prior = 0;
  constructor(width = 1024, height = 768) {
    this.canvas.width = width;
    this.canvas.height = height;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('Cannot allocate model surface');
    this.context = ctx;
    if (!code) throw new Error('Models not loaded');
    this.wasm = new WebAssembly.Instance(code).exports as unknown as PaintModule;
    const ptr = this.wasm.stream();
    if (!ptr) throw new Error('Model stream missing');
    this.input = new Float32Array(this.wasm.memory.buffer, ptr, PARTS * STRIDE);
  }
  // The two 256-square uniform panels are allocated only by the inspection
  // view. Allocating them can grow linear memory once, before the first paint.
  letter(panels: Uint8ClampedArray) {
    const wasm = this.wasm;
    if (!wasm.lettering || panels.byteLength !== 2 * 256 * 256 * 4) return false;
    const ptr = wasm.lettering();
    if (this.input.buffer !== wasm.memory.buffer) {
      this.input = new Float32Array(wasm.memory.buffer, wasm.stream(), PARTS * STRIDE);
      this.image = undefined;
    }
    if (!ptr) return false;
    new Uint8ClampedArray(wasm.memory.buffer, ptr, panels.length).set(panels);
    return true;
  }
  paint(width: number, height: number) {
    const wasm = this.wasm;
    if (this.input.buffer !== wasm.memory.buffer) throw new Error('Model stream changed');
    const { count, data } = this.athletes;
    this.input.set(data.subarray(0, count * STRIDE));
    // ImageData stride is fixed. Clear only the rows touched by this frame.
    const w = this.canvas.width;
    const h = Math.min(this.canvas.height, Math.ceil((height + 1) / 32) * 32);
    const ptr = wasm.paint(count, w, h);
    if (!ptr || this.input.buffer !== wasm.memory.buffer) throw new Error('Model draw failed');
    if (!this.image || this.prior !== ptr || this.image.height !== h) {
      const buffer = new Uint8ClampedArray(wasm.memory.buffer, ptr, w * h * 4);
      this.image = new ImageData(buffer, w, h);
      this.prior = ptr;
    }
    this.context.putImageData(this.image, 0, 0, 0, 0, Math.min(width + 1, w), h);
  }
  dispose() {
    freeCanvas(this.canvas);
    this.image = undefined;
  }
}

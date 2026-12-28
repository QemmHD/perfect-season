// Codex (OpenAI) · Astra. Optional background rendering only. One live court
// texture in WebAssembly at most, released with its arena. Nothing is written
// to a player or a save. Any error leaves the TS renderer in charge.
import type { Cam3 } from '../hoops2/camera';
import type { FieldTex } from './persp';

interface CourtModule {
  memory: WebAssembly.Memory;
  reserve(words: number): number;
  floor(...args: number[]): number;
}

let modulePromise: Promise<WebAssembly.Module | null> | undefined;
export function prepareCourt(): Promise<WebAssembly.Module | null> {
  if (!modulePromise) modulePromise = (async () => {
    if (typeof window === 'undefined' || typeof WebAssembly === 'undefined') return null;
    const url = new URL('../../assets/astra/arena.wasm', import.meta.url);
    const response = await fetch(url);
    if (!response.ok) return null;
    return WebAssembly.compile(await response.arrayBuffer());
  })().catch(() => null);
  return modulePromise;
}

export class ArenaFloor {
  private wasm: CourtModule | null = null;
  private active = true;
  private texture?: FieldTex;
  private space = 0;
  private image?: Uint32Array;

  async prepare() {
    const code = await prepareCourt();
    if (!code || !this.active) return false;
    try {
      this.wasm = new WebAssembly.Instance(code).exports as unknown as CourtModule;
      this.texture = undefined;
      return true;
    } catch {
      this.dispose();
      return false;
    }
  }

  dispose() {
    this.active = false;
    this.wasm = null;
    this.image = this.texture = undefined;
    this.space = 0;
  }

  private upload(wasm: CourtModule, t: FieldTex, need: number): boolean {
    const [a, b, c] = t.lv;
    const textures = [a.px, b.px, c.px, t.wall, t.sky];
    if (a.w * a.h !== a.px.length || a.k !== b.k * 2 || a.k !== c.k * 4 ||
        b.w !== a.w >> 1 || b.h !== a.h >> 1 || c.w !== a.w >> 2 || c.h !== a.h >> 2 ||
        b.w * b.h !== b.px.length || c.w * c.h !== c.px.length ||
        t.wall.length !== Math.round(t.wallH * t.wallK) * t.wallW || t.sky.length !== 256) return false;
    const size = textures.reduce((n, x) => n + x.length, 0);
    const ptr = wasm.reserve(size + need);
    if (!ptr) return false;
    const src = new Uint32Array(wasm.memory.buffer, ptr, size);
    let offset = 0;
    for (const texture of textures) {
      src.set(texture, offset);
      offset += texture.length;
    }
    this.image = new Uint32Array(wasm.memory.buffer, ptr + size * 4, need);
    this.texture = t;
    this.space = need;
    return true;
  }

  draw(c: Cam3, t: FieldTex, out: Uint32Array, q = 2): boolean {
    const wasm = this.wasm;
    if (!wasm || !Number.isInteger(q) || q <= 0 || !Number.isInteger(c.W) || !Number.isInteger(c.H)) return false;
    try {
      const need = Math.ceil(c.W / q) * Math.ceil(c.H / q);
      if (out.length !== need || need > 1024 * 1024) return false;
      if ((t !== this.texture || need > this.space) && !this.upload(wasm, t, need)) return false;
      const { w, h, k } = t.lv[0];
      const ptr = wasm.floor(c.W, c.H, q, c.f, c.ch, c.hy, Math.cos(c.pitch), Math.sin(c.pitch),
        c.pos.cx, c.pos.cz, c.fwd.cx, c.fwd.cz, c.across.cx, c.across.cz,
        t.x0, t.y0, k, w, h, t.wallW, t.wallY, t.wallH, t.wallK, t.dark);
      const image = this.image;
      if (!ptr || !image || image.byteOffset !== ptr) return false;
      out.set(need === image.length ? image : image.subarray(0, need));
      return true;
    } catch {
      this.dispose();
      return false;
    }
  }
}

/** Measuring on the playing phone beats guessing from the browser name. A cold
 * upload is never timed. Subsequent measurements are ordinary, single casts.
 * Coarse clocks, ambiguous gains or a faster JS implementation all choose TS. */
export class ArenaTrial {
  private native = new ArenaFloor();
  private phase: 'loading' | 'verify' | 'sample' | 'native' | 'script' = 'loading';
  private i = 0;
  private measures: [number[], number[]] = [[], []];

  async start() {
    const ok = await this.native.prepare();
    if (this.phase === 'loading') this.phase = ok ? 'verify' : 'script';
  }

  stop() {
    this.phase = 'script';
    this.native.dispose();
  }

  get path() { return this.phase; }

  cast(c: Cam3, t: FieldTex, out: Uint32Array, q: number, reference: (c: Cam3, t: FieldTex, out: Uint32Array, q: number) => void) {
    if (this.phase === 'loading' || this.phase === 'script') return reference(c, t, out, q);
    if (this.phase === 'verify') {
      reference(c, t, out, q);
      // Compare the first frame, including texture upload, before switching.
      const actual = new Uint32Array(out.length);
      if (!this.native.draw(c, t, actual, q)) return this.stop();
      for (let i = 0; i < out.length; i++) if (out[i] !== actual[i]) return this.stop();
      this.phase = 'sample';
      return;
    }
    if (this.phase === 'native') {
      if (!this.native.draw(c, t, out, q)) {
        this.stop();
        reference(c, t, out, q);
      }
      return;
    }
    const variant = (this.i ^ (this.i >> 1)) & 1;
    const start = performance.now();
    if (variant === 0) reference(c, t, out, q);
    else if (!this.native.draw(c, t, out, q)) {
      this.stop();
      return reference(c, t, out, q);
    }
    const elapsed = performance.now() - start;
    // Drop warm-up and outliers. A small sample spans changing cameras without
    // making timing a dependency of inputs, playback, randomness, or networking.
    if (this.i++ >= 8) this.measures[variant].push(elapsed);
    if (this.i === 48) {
      if (winsTrial(...this.measures)) this.phase = 'native';
      else this.stop();
    }
  }
}

export function winsTrial(js: number[], wasm: number[]): boolean {
  const cost = (xs: number[]) => [...xs].sort((a, b) => a - b).slice(3, -3).reduce((s, x) => s + x, 0);
  const a = cost(js);
  const b = cost(wasm);
  return a > 0 && b > 0 && b < a * 0.95;
}

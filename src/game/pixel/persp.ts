// A camera with perspective, from behind the offense and up in the stands, the way a broadcast shows
// a play: the football field held upright, and the basketball court (behind the shooter, facing the
// hoop) either way up. Near players are big, the far end narrows toward the stands. The floor is
// drawn a row at a time from a top-down picture of it (like the old consoles' "mode 7"), and past
// the far end there's a wall of fans. Units are the sport's: yards for the field, feet for the court.
import { mix, type RGB } from './color';
import { type CourtTheme } from './court';
import { FIELD_W, type FieldTheme } from './field';
import { freeCanvas } from './body';
import { stand, gridiron, hardwood } from './venue';

export interface PCam {
  W: number;
  H: number;
  /** where the camera is: across, along (behind the play) and up, in yards */
  cx: number;
  cy: number;
  ch: number;
  /** how far it looks down (radians) */
  pitch: number;
  /** focal length in game pixels */
  f: number;
  /** the screen row of the camera's axis */
  hy: number;
}

/** The football field's far wall of stands, past the far end zone (yards) */
export const WALL_Y = 117;

export function project(c: PCam, x: number, y: number, h = 0): { x: number; y: number; s: number; z: number } {
  const cs = Math.cos(c.pitch);
  const sn = Math.sin(c.pitch);
  const dy = y - c.cy;
  const dz = h - c.ch;
  const z = Math.max(0.5, dy * cs - dz * sn);
  const u = dy * sn + dz * cs;
  return { x: c.W / 2 + (c.f * (x - c.cx)) / z, y: c.hy - (c.f * u) / z, s: c.f / z, z };
}

/**
 * A camera for a screen W x H that puts the ground point (fx, fy) on row `row` (0-1 of the
 * height), `s` pixels to the yard there, with the horizon at `horizon` (0-1). `fov` is half the
 * width's angle: wider is closer and steeper with more perspective, narrower flatter.
 */
export function pcam(W: number, H: number, fx: number, fy: number, opts: { row: number; s: number; horizon: number; pitch: number; fov: number }): PCam {
  const cs = Math.cos(opts.pitch);
  const sn = Math.sin(opts.pitch);
  const hz = opts.horizon * H;
  // a ground point sits s * height / cos(pitch) below the horizon
  const ch = ((opts.row * H - hz) * cs) / opts.s;
  const f = W / 2 / Math.tan(opts.fov);
  // s = f / z, and z = d cos + height sin
  const d = (f / opts.s - ch * sn) / cs;
  return { W, H, cx: fx, cy: fy - d, ch, pitch: opts.pitch, f, hy: hz + f * Math.tan(opts.pitch) };
}

export interface FieldTex {
  /** top-down texture levels (each half the last), and how they map to the field */
  lv: { px: Uint32Array; w: number; h: number; k: number }[];
  x0: number;
  y0: number;
  dark: number;
  /** the wall of fans: where it stands (along), how high, texels a unit, and its picture */
  wallY: number;
  wallH: number;
  wallK: number;
  wall: Uint32Array;
  wallW: number;
  sky: Uint32Array;
}

const pack = (c: RGB) => (255 << 24) | (c[2] << 16) | (c[1] << 8) | c[0];

/** A top-down picture as texture levels: full size, then two smaller copies for the distance. */
export function levels(canvas: HTMLCanvasElement, k: number): FieldTex['lv'] {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const lv = [{ px: new Uint32Array(img.data.buffer), w: canvas.width, h: canvas.height, k }];
  for (let i = 0; i < 2; i++) {
    const a = lv[lv.length - 1];
    const w = a.w >> 1;
    const h = a.h >> 1;
    const px = new Uint32Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let r = 0;
        let g = 0;
        let b = 0;
        for (let q = 0; q < 4; q++) {
          const v = a.px[(y * 2 + (q >> 1)) * a.w + x * 2 + (q & 1)];
          r += v & 255;
          g += (v >> 8) & 255;
          b += (v >> 16) & 255;
        }
        px[y * w + x] = (255 << 24) | ((b >> 2) << 16) | ((g >> 2) << 8) | (r >> 2);
      }
    lv.push({ px, w, h, k: a.k / 2 });
  }
  return lv;
}

export function skyRamp(): Uint32Array {
  const sky = new Uint32Array(256);
  for (let i = 0; i < 256; i++) sky[i] = pack(mix([10, 14, 30], [44, 54, 92], Math.pow(i / 255, 1.6)));
  return sky;
}

/** Original Astra materials, rendered once per arena in world space. */
export function fieldTexture(theme: FieldTheme): FieldTex {
  const {canvas, k, x0, y0} = gridiron(theme, FIELD_W);
  const lv = levels(canvas, k);
  freeCanvas(canvas);
  const fans = stand(theme.homeC1, theme.awayC1, theme.homeC2, 28, 10, 1.05, 126);
  return { lv, x0, y0, dark: pack([8, 16, 31]), wallY: WALL_Y, ...fans, sky: skyRamp() };
}

export const COURT_WALL = 56;
export function courtTexture(theme: CourtTheme): FieldTex {
  const {canvas, k, x0, y0} = hardwood(theme);
  const lv = levels(canvas, k);
  freeCanvas(canvas);
  const fans = stand(theme.c1, theme.c2, theme.c2, 24, 14, 1.74, 108);
  return { lv, x0, y0, dark: pack([8, 13, 26]), wallY: COURT_WALL, ...fans, sky: skyRamp() };
}

/**
 * Draw the ground, the far wall and the sky into `out`, a row at a time, at 1/q of the screen's
 * resolution (out is ceil(W/q) x ceil(H/q)); fine markings are drawn over this in screen space.
 */
export function drawFloor(c: PCam, tex: FieldTex, out: Uint32Array, q = 1) {
  const { W, H, f, ch, cx, cy } = c;
  const Wq = Math.ceil(W / q);
  const Hq = Math.ceil(H / q);
  const cs = Math.cos(c.pitch);
  const sn = Math.sin(c.pitch);
  const WALL_Y = tex.wallY;
  const WALL_H = tex.wallH;
  const WK = tex.wallK;
  const wallBase = project(c, cx, WALL_Y, 0).y;
  const wallTop = project(c, cx, WALL_Y, WALL_H).y;
  const wallZ = Math.max(0.5, (WALL_Y - cy) * cs + ch * sn);
  // a run of texels across a row: u the first texel (fractional), du per output pixel
  const span = (row: number, src: Uint32Array, srcRow: number, w: number, u: number, du: number, wrap: boolean) => {
    if (wrap) {
      for (let ox = 0; ox < Wq; ox++, u += du) {
        const tx = Math.floor(u) % w;
        out[row + ox] = src[srcRow + (tx < 0 ? tx + w : tx)];
      }
      return;
    }
    // dark off either side of the texture, a straight copy in between
    let ox = 0;
    for (; ox < Wq && u < 0; ox++, u += du) out[row + ox] = tex.dark;
    for (; ox < Wq && u < w; ox++, u += du) out[row + ox] = src[srcRow + (u | 0)];
    for (; ox < Wq; ox++) out[row + ox] = tex.dark;
  };
  for (let oy = 0; oy < Hq; oy++) {
    const sy = oy * q + q / 2;
    const row = oy * Wq;
    if (sy < wallTop) {
      out.fill(tex.sky[Math.max(0, Math.min(255, Math.round((sy / Math.max(1, wallTop)) * 255)))], row, row + Wq);
      continue;
    }
    if (sy < wallBase) {
      // the fans: across by the wall's scale, up by the row
      const hgt = ((wallBase - sy) / Math.max(1, wallBase - wallTop)) * WALL_H;
      const wy = Math.max(0, Math.min(Math.round(WALL_H * WK) - 1, Math.floor((WALL_H - hgt) * WK)));
      const step = wallZ / f;
      span(row, tex.wall, wy * tex.wallW, tex.wallW, (cx + (q / 2 - W / 2) * step) * WK + tex.wallW * 64, step * q * WK, true);
      continue;
    }
    const b = (c.hy - sy) / f;
    const den = sn - b * cs;
    if (den <= 1e-4) {
      out.fill(tex.dark, row, row + Wq);
      continue;
    }
    const t = ch / den;
    const gy = cy + t * (cs + b * sn);
    const step = t / f;
    // the nearest level that's still about a texel a pixel
    const want = step * q * tex.lv[0].k;
    const L = tex.lv[want < 1.6 ? 0 : want < 3.2 ? 1 : 2];
    const ty = Math.floor((tex.y0 - gy) * L.k);
    if (ty < 0 || ty >= L.h) {
      out.fill(tex.dark, row, row + Wq);
      continue;
    }
    span(row, L.px, ty * L.w, L.w, (cx + (q / 2 - W / 2) * step - tex.x0) * L.k, step * q * L.k, false);
  }
}

/** The camera's look-down angle at a ground point: steep up close, shallow far away. */
export function pitchAt(c: PCam, y: number): number {
  return Math.atan2(c.ch, Math.max(1, y - c.cy));
}

export { FIELD_W };

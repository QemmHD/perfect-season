// Codex (OpenAI), Astra. Character models built directly from the game's
// interchangeable kit, anthropometry and 22-joint skeleton. Body-space axes
// are forward, up and right. Values are fractions of standing height.
import type { Look } from '../body';
import { shapeFor } from '../body';
import { type Joints, type V3, type View, type Pose, joints, project, mirrorMotion } from '../rig';
import { type RGB, rgb, luma, mix } from '../color';
import { accentHex } from '../looks';
import { STRIDE, SURFACE as S } from './mesh';

type Basis = [V3, V3, V3];
const F = { x: 1, y: 0, z: 0 },
  U = { x: 0, y: 1, z: 0 },
  R = { x: 0, y: 0, z: 1 };
const diff = (a: V3, b: V3): V3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const times = (a: V3, k: number): V3 => ({ x: a.x * k, y: a.y * k, z: a.z * k });
const lerp = (a: V3, b: V3, t: number): V3 => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
  z: a.z + (b.z - a.z) * t,
});
const len = (a: V3) => Math.hypot(a.x, a.y, a.z);
const unit = (a: V3, otherwise: V3) => {
  const m = len(a);
  return m < 0.00001 ? otherwise : times(a, 1 / m);
};
const cross = (a: V3, b: V3) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
// The lateral axis follows a turned shoulder. Fall back to the other tangent at
// the pole so an upraised elbow never creates a zero-area mesh.
function basis(up: V3, lat: V3 = R): Basis {
  const y = unit(up, U);
  const x = unit(cross(y, lat), unit(cross(y, Math.abs(y.y) < 0.88 ? U : R), F));
  return [x, y, unit(cross(x, y), R)];
}
function offset(o: V3, b: Basis, f = 0, h = 0, r = 0): V3 {
  return {
    x: o.x + b[0].x * f + b[1].x * h + b[2].x * r,
    y: o.y + b[0].y * f + b[1].y * h + b[2].y * r,
    z: o.z + b[0].z * f + b[1].z * h + b[2].z * r,
  };
}
const dark: RGB = [21, 25, 37],
  light: RGB = [245, 247, 248];
const palette = new WeakMap<Look, ReturnType<typeof colours>>();
function colours(l: Look) {
  const a = l.app;
  const shirt = rgb(l.jersey),
    trim = rgb(l.trim),
    skin = rgb(l.skin);
  const ink = Math.abs(luma(shirt) - luma(trim)) > 89 ? trim : luma(shirt) > 135 ? dark : light;
  return {
    skin,
    shirt,
    trim,
    ink,
    shade: mix(skin, [70, 25, 24], 0.38),
    hair: rgb(l.hairColor),
    shorts: rgb(l.pants ?? l.shorts),
    shoes: rgb(l.shoes),
    socks: rgb(l.socks),
    glove: l.gloves ? rgb(l.gloves) : skin,
    arm: rgb(accentHex(a?.armC ?? 'white', l)),
    leg: rgb(accentHex(a?.legC ?? 'black', l)),
    band: rgb(accentHex(a?.headC ?? 'white', l)),
    helmet: rgb(l.helmet ?? l.jersey),
    stripe: rgb(l.stripe ?? l.trim),
    mask: rgb(l.mask ?? '#b4c4d0'),
  };
}

export interface Anchor {
  x: number;
  y: number;
}
export interface Anchors {
  handL: Anchor;
  handR: Anchor;
  top: number;
}
export const PARTS = 2450;
export class Athletes {
  readonly data = new Float32Array(PARTS * STRIDE);
  count = 0;
  reset() {
    this.count = 0;
  }

  /** Pose a single athlete. The (x,y) anchor is the ground contact in atlas
   * pixels. Hands and top are returned relative to his standing point in view
   * coordinates, so ball and tags share the visible player's exact transform. */
  write(
    l: Look,
    pose: Pose | Joints,
    view: View,
    size: number,
    x: number,
    y: number,
    density: number,
    mirror = false,
    detail = false
  ): Anchors {
    const a = l.app,
      basketball = l.sport === 'nba',
      nfl = l.sport === 'nfl';
    const kit = nfl ? 2 : basketball ? 0 : 1;
    const s = shapeFor(l);
    const body = 'pelvis' in pose ? pose : joints(pose, s);
    const j = mirror ? mirrorMotion(body) : body;
    let c = palette.get(l);
    if (!c) {
      c = colours(l);
      palette.set(l, c);
    }
    const { skin, shirt, trim, ink, shade, hair, shorts, shoes, socks, glove, arm, leg, band, helmet, stripe, mask } = c;
    const scale = size * density;
    const n = l.doubleZero ? 100 : (l.num ?? -1);
    const cf = Math.cos(view.facing),
      sf = Math.sin(view.facing),
      cp = Math.cos(view.pitch),
      sp = Math.sin(view.pitch);
    const d = this.data;
    // One 24-float instance. World-to-view is applied once per joint/axis on
    // the CPU. Rust computes exact ray hits, depth and per-pixel lighting.
    const transform = (i: number, v: V3, k: number) => {
      const z = v.x * sf + v.z * cf;
      d[i] = (v.x * cf - v.z * sf) * scale * k;
      d[i + 1] = (z * sp - v.y * cp) * scale * k;
      d[i + 2] = (z * cp + v.y * sp) * scale * k;
    };
    const part = (
      at: V3,
      axes: Basis,
      rF: number,
      rU: number,
      rR: number,
      col: RGB,
      mat: number = S.plain,
      edge = 0,
      taper = 0,
      alt: RGB = trim,
      spec = 0.015
    ) => {
      if (this.count >= PARTS) throw new RangeError('Team mesh full');
      const i = STRIDE * this.count++;
      transform(i, at, 1);
      d[i] += x;
      d[i + 1] += y;
      d[i + 3] = mat;
      transform(i + 4, axes[0], rF);
      d[i + 7] = edge;
      transform(i + 8, axes[1], rU);
      d[i + 11] = taper;
      transform(i + 12, axes[2], rR);
      d[i + 15] = spec;
      d[i + 16] = col[0] / 255;
      d[i + 17] = col[1] / 255;
      d[i + 18] = col[2] / 255;
      d[i + 19] = kit;
      d[i + 20] = alt[0] / 255;
      d[i + 21] = alt[1] / 255;
      d[i + 22] = alt[2] / 255;
      d[i + 23] = n;
    };
    const tube = (
      p: V3,
      q: V3,
      r: number,
      col: RGB,
      taper = 0,
      mat: number = S.plain,
      depth = 1,
      overlap = 0.22,
      alt: RGB = trim,
      side?: V3
    ) => {
      const delta = diff(q, p);
      part(lerp(p, q, 0.5), basis(delta, side), r * depth, len(delta) * 0.5 + r * overlap, r, col, mat, 0.88, taper, alt);
    };
    const lateral = diff(j.shR, j.shL);
    const upper = basis(diff(j.chest, j.pelvis), lateral);
    const pelvis = basis(diff(j.chest, j.pelvis), diff(j.hipR, j.hipL));
    const strength = a?.build === 'muscular' ? 1.045 : a?.build === 'lean' ? 0.965 : 1;
    const width = 0.13 * (0.86 + 0.14 * s.bulk) * strength;
    const shoulder = width * (nfl ? 1.24 : 1);
    const chest = s.rTorso * (nfl ? 1.23 : 1.06);
    const waist = lerp(j.pelvis, j.chest, 0.085);
    const wc = lerp(j.pelvis, j.chest, 0.54);
    part(j.pelvis, pelvis, chest * 0.96, 0.061, width * 0.92, shorts, S.plain, 0.39);
    // Athletic, tapered torso. The top and pad facets meet the glenohumeral joints.
    part(wc, upper, chest, 0.136, shoulder * 0.88, shirt, S.shirt, 0.89, 0.138, ink);
    part(waist, upper, chest * 0.97, 0.016, shoulder * 0.835, nfl ? shorts : shirt, S.band, 0.85, 0.02);
    part(lerp(j.neck, j.head, -0.07), upper, 0.044, 0.066, 0.045, skin, S.skin, 0.45);
    const collar = lerp(j.chest, j.neck, 0.01);
    part(collar, upper, 0.058, 0.018, 0.068, trim, S.collar, 0.58, 0.01);
    if (a?.towel && nfl)
      part(offset(waist, pelvis, -0.076, -0.064, 0.061), pelvis, 0.012, 0.074, 0.028, light, S.band, 0.87);
    if (a?.neckRoll && nfl) part(offset(collar, upper, -0.033, 0.008), upper, 0.067, 0.035, 0.092, dark);
    const fine = detail || size >= 58;
    const hairDetail = detail || size >= 32;
    const shoeColor = luma(shoes) > 135 ? dark : light;
    for (const dir of [-1, 1]) {
      const right = dir > 0;
      const h = right ? j.hipR : j.hipL,
        k = right ? j.kneeR : j.kneeL,
        f = right ? j.ankleR : j.ankleL,
        toe = right ? j.toeR : j.toeL;
      const shoulderAt = right ? j.shR : j.shL,
        e = right ? j.elR : j.elL,
        w = right ? j.wrR : j.wrL,
        palm = right ? j.handR : j.handL;
      const sleeve = right ? a?.armR : a?.armL,
        brace = right ? a?.legR : a?.legL;
      const thigh = s.rThigh * (nfl ? 0.95 : 0.89);
      const long = nfl || brace === 'tights';
      const legBase = brace === 'tights' ? leg : nfl ? shorts : skin;
      const hem = lerp(h, k, nfl ? 0.95 : basketball ? 0.7 : 0.56);
      tube(h, k, thigh, legBase, -0.17, S.skin, 1.04, 0.38);
      tube(h, hem, thigh * (nfl ? 1.12 : 1.24), shorts, -0.05, S.shorts, 1, 0.35, trim, pelvis[2]);
      // Calf, knee pad, compression layer and sock each have their own silhouette.
      const knee = brace === 'kneepad' || brace === 'brace' || brace === 'kneesleeve';
      const highSocks = nfl || l.sport === 'soccer' || a?.socks === 'over-knee' || a?.socks === 'high';
      const rShin = s.rShin * 0.93;
      tube(k, f, rShin, long ? legBase : skin, -0.2, S.skin, 1.07, 0.28);
      part(k, basis(diff(k, h)), thigh * 0.86, rShin * 1.29, rShin * 1.11, knee ? leg : legBase);
      if (knee || brace === 'calf')
        tube(lerp(h, k, knee ? 0.79 : 1), lerp(k, f, knee ? 0.34 : 0.72), rShin * 1.16, leg, -0.13, S.band, 1, 0.15);
      tube(
        lerp(k, f, highSocks ? 0.17 : a?.socks === 'low' ? 0.86 : 0.64),
        f,
        rShin * 0.92,
        socks,
        -0.18,
        S.band,
        1.08,
        0.38
      );
      // Shoes are built heel-to-toe, with an outsole, upper and lace panel.
      const foot = unit(diff(toe, f), F);
      const sole = unit(cross(R, foot), U);
      const shoe: Basis = [foot, sole, unit(cross(foot, sole), R)];
      const sh = lerp(f, toe, 0.4);
      part(offset(sh, shoe, 0, -0.017), shoe, 0.066, 0.032, 0.038, shoes, S.boot, 0.13, 0, shoeColor, 0.08);
      if (fine) part(offset(sh, shoe, 0.008, 0.003), shoe, 0.025, 0.018, 0.022, shoeColor, S.shoe, 0.16);
      const rUp = s.rUpper * strength * 1.035,
        rLow = s.rFore;
      const wear = sleeve === 'long' || sleeve === 'shooter' || sleeve === 'sleeve' || l.sleeves === 'long';
      const whole = sleeve === 'long' || l.sleeves === 'long';
      const upperTint = whole ? shirt : wear ? arm : skin;
      const foreTint = whole ? shirt : wear ? arm : skin;
      tube(shoulderAt, e, rUp, upperTint, -0.105, S.skin, 1, 0.47);
      part(shoulderAt, upper, rUp * 1.23, rUp * 1.31, rUp * 1.16, basketball ? skin : shirt);
      if (!basketball) {
        const cap = lerp(shoulderAt, e, nfl ? 0.53 : 0.68);
        tube(shoulderAt, cap, rUp * (nfl ? 1.45 : 1.18), shirt, -0.11, S.sleeve, 1, 0.32);
        if (nfl) part(shoulderAt, upper, 0.076, 0.055, 0.068, shirt, S.pad, 0.15, -0.03, trim, 0.07);
      } else if (fine) {
        part(lerp(j.chest, shoulderAt, 0.7), upper, rUp * 0.95, rUp * 0.7, rUp * 0.92, shirt);
      }
      part(e, upper, rLow * 1.18, rLow * 1.19, rLow * 1.18, sleeve === 'elbow' ? arm : foreTint);
      tube(e, w, rLow, foreTint, -0.22, S.skin, 1, 0.34);
      if (sleeve === 'elbow') tube(lerp(shoulderAt, e, 0.78), lerp(e, w, 0.18), rUp * 1.13, arm);
      if (sleeve === 'wrist' || sleeve === 'tape') tube(lerp(e, w, 0.68), w, rLow * 0.98, arm, -0.08, S.band);
      tube(w, palm, rLow * (l.gloves ? 1.2 : 0.98), glove, 0.17, S.palm, 0.78, 0.32);
      if (fine) part(lerp(w, palm, 0.85), upper, rLow * 0.9, rLow * 0.9, rLow * 1.05, glove, S.palm);
    }

    // Follow the shoulders partway but let the face look forward on a turn.
    const head = basis(lerp(U, unit(diff(j.head, j.neck), U), 0.67), lerp(R, upper[2], 0.44));
    const sizeR = s.headR * (nfl ? 0.98 : 1);
    const hd = j.head;
    const bits = (fr: number, up: number, side: number) => offset(hd, head, fr * sizeR, up * sizeR, side * sizeR);
    const piece = (
      fr: number,
      up: number,
      side: number,
      rx: number,
      ry: number,
      rz: number,
      col: RGB,
      mat: number = S.plain,
      facets = 0,
      taper = 0,
      alt: RGB = trim,
      gloss = 0
    ) => {
      part(bits(fr, up, side), head, sizeR * rx, sizeR * ry, sizeR * rz, col, mat, facets, taper, alt, gloss);
    };
    const jaw = a?.face === 'square' ? 0.871 : a?.face === 'round' ? 0.898 : a?.face === 'long' ? 0.716 : 0.789;
    piece(0.011, 0.01, 0, 0.915, 1.05, jaw, skin, S.face, 0.06, 0.122);
    piece(0.29, -0.43, 0, 0.64, 0.55, jaw * 0.86, skin, S.face, a?.face === 'square' ? 0.52 : 0.07, 0.15);
    const headHeight = project(hd, view, size).y;
    let top = headHeight - sizeR * size * 1.1;
    if (nfl && !l.bareHead) {
      piece(-0.113, 0.285, 0, 1.161, 1.066, 1.115, helmet, S.helmet, 0.05, 0.04, stripe, 0.6);
      piece(-0.69, -0.216, 0, 0.58, 0.615, 0.958, helmet, S.plain, 0.25, 0, stripe, 0.25);
      for (const q of [-1, 1]) {
        piece(0.05, -0.27, q * 0.9, 0.46, 0.57, 0.199, helmet, S.plain, 0.2, 0, stripe, 0.24);
        if (fine) {
          piece(0.12, -0.27, q * 1.08, 0.114, 0.12, 0.042, dark);
          tube(bits(0.2, -0.38, q * 0.99), bits(0.83, -0.89, q * 0.37), sizeR * 0.076, light);
        }
        tube(bits(0.2, -0.18, q * 0.99), bits(1.25, -0.28, q * 0.74), sizeR * 0.072, mask);
        tube(bits(0.48, -0.25, q * 0.92), bits(1.04, -0.79, q * 0.615), sizeR * 0.077, mask);
      }
      piece(
        0.91,
        -0.11,
        0,
        0.16,
        0.33,
        0.82,
        a?.eyes === 'visor-dark' ? dark : a?.eyes === 'visor-tint' ? [32, 84, 114] : shade,
        S.eye,
        0.38,
        0,
        mask,
        0.4
      );
      for (const v of [0.31, 0.66]) tube(bits(1.235, -v, -0.77), bits(1.235, -v, 0.77), sizeR * 0.069, mask);
      if (fine) tube(bits(1.235, -0.32, 0), bits(1.235, -0.65, 0), sizeR * 0.06, mask);
      piece(0.77, -0.92, 0, 0.265, 0.157, 0.405, light);
      if (a?.helmetHair && a.helmetHair !== 'none') {
        for (let q = -2; q <= 2; q++)
          tube(
            bits(-0.85, 0.19, q * 0.29),
            bits(-1.08, a.helmetHair === 'locs' ? -1.81 : -1.02, q * 0.33),
            sizeR * 0.225,
            hair,
            0,
            S.hair
          );
      }
      top -= size * sizeR * 0.32;
    } else {
      const cut = a?.hair ?? (l.hair === 3 ? 'bald' : 'short');
      if (cut !== 'bald') {
        const afro = cut === 'afro-big' || cut === 'afro';
        const high = cut === 'hightop';
        const long = cut === 'locs-long' || cut === 'locs-short' || cut === 'braids' || cut === 'flow';
        const cropped = cut === 'buzz' || cut === 'fade' || cut === 'receding' || cut === 'cornrows';
        const rise = afro
          ? cut === 'afro-big'
            ? 0.82
            : 0.57
          : high
            ? 0.73
            : cropped
              ? 0.065
              : cut === 'curly-top'
                ? 0.43
                : 0.24;
        const levels = afro ? 1.28 : high ? 1 : cropped ? 0.86 : 0.98;
        piece(
          -0.13,
          0.616 + rise * 0.36,
          0,
          0.92 * levels,
          0.474 + 0.66 * rise,
          jaw * levels * 1.075,
          hair,
          S.hair,
          high ? 0.91 : 0.14,
          0.028
        );
        piece(-0.53, 0.335, 0, 0.481 * levels, 0.721 * levels, 0.787 * levels, hair, S.hair);
        if (long && hairDetail)
          for (let i = -3; i <= 3; i++) {
            const z = i * 0.24;
            tube(
              bits(-0.48, 0.67, z),
              bits(-1.08, -(cut === 'locs-long' ? 1.63 : 1.08) + 0.17 * Math.cos(i * 2.4), z * 1.25),
              sizeR * 0.21,
              hair,
              0.09,
              S.hair
            );
          }
        if (cut === 'bun' || cut === 'ponytail' || a?.crest === 'bun' || a?.crest === 'tied') {
          piece(-1, 0.825, 0, 0.416, 0.421, 0.439, hair, S.hair);
          if (cut === 'ponytail') tube(bits(-1, 0.8, 0), bits(-1.5, -0.7, 0), sizeR * 0.27, hair, -0.31, S.hair);
        } else if (cut === 'mohawk' || a?.crest === 'quiff' || a?.crest === 'wave') {
          piece(0.21, 1.05, 0, 0.69, 0.43, cut === 'mohawk' ? 0.235 : 0.62, hair, S.hair);
        }
        if (afro && hairDetail)
          for (let i = 0; i < 10; i++) {
            const turn = (Math.PI * 2 * i) / 10;
            piece(
              0.91 * Math.sin(turn),
              0.82 + rise * 0.26 + 0.1 * Math.sin(i * 4),
              Math.cos(turn) * 0.89,
              0.34,
              0.42,
              0.34,
              hair,
              S.hair
            );
          }
        top -= size * sizeR * rise;
      }
      if (a?.head && a.head !== 'none') piece(0.01, 0.51, 0, 1.04, 0.193, jaw * 1.23, band, S.band, 0.895);
      const beard = a?.facial ?? (l.beard ? 'short' : 'none');
      if (beard !== 'none' && beard !== 'mustache') {
        const col = beard === 'stubble' ? mix(hair, skin, 0.46) : hair;
        const long = beard === 'long';
        piece(
          0.38,
          long ? -0.87 : -0.71,
          0,
          0.53,
          long ? 0.779 : 0.407,
          beard === 'goatee' ? 0.376 : jaw * 0.894,
          col,
          S.hair,
          0.168,
          0.164
        );
        if (beard !== 'goatee')
          for (const side of [-1, 1])
            tube(bits(-0.06, 0.1, side * 0.7), bits(0.57, -0.76, side * 0.49), sizeR * 0.168, col, 0, S.hair);
      }
      if (hairDetail && beard !== 'none') piece(0.9, -0.38, 0, 0.11, 0.112, 0.431, hair, S.hair);
      if (hairDetail) {
        // Directional features are small physical parts. They cannot bleed onto
        // the rear of the head or flip to the wrong side during a turn.
        for (const side of [-1, 1]) {
          piece(0.006, -0.143, side * jaw, 0.158, 0.22, 0.144, skin);
          piece(0.877, 0.108, side * 0.323, 0.075, 0.071, 0.213, hair);
          piece(0.898, -0.039, side * 0.338, 0.032, 0.06, 0.132, dark, S.eye);
          if (detail) piece(0.91, -0.012, side * 0.312, 0.027, 0.025, 0.032, light, S.eye);
          if (a?.eyes === 'goggles')
            piece(0.91, -0.01, side * 0.31, 0.141, 0.182, 0.321, [40, 65, 79], S.eye, 0.55, 0, light, 0.54);
        }
        piece(0.918, -0.179, 0, 0.137, 0.2, 0.13, skin);
        if (fine) piece(0.921, -0.525, 0, 0.081, 0.048, 0.238, shade);
      }
    }
    const hands = [project(j.handL, view, size), project(j.handR, view, size)];
    return { handL: hands[mirror ? 1 : 0], handR: hands[mirror ? 0 : 1], top };
  }
}

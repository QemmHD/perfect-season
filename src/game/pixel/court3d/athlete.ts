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

// The cut follows the sport and the same era split as the uniforms. These
// are unbranded silhouettes. The player's actual colour (including earned
// cosmetics) is applied after choosing the shape.
const COURT_HIGH = { length: 0.067, width: 0.038, height: 0.032, collar: 0.039 };
const COURT_LOW = { length: 0.069, width: 0.037, height: 0.029, collar: 0.023 };
const GRID_LINE = { length: 0.068, width: 0.039, height: 0.032, collar: 0.036 };
const GRID_SKILL = { length: 0.069, width: 0.035, height: 0.029, collar: 0.022 };
const PITCH = { length: 0.071, width: 0.033, height: 0.026, collar: 0.017 };
const palette = new WeakMap<Look, ReturnType<typeof colours>>();
function colours(l: Look) {
  const a = l.app;
  const shirt = rgb(l.jersey),
    trim = rgb(l.trim),
    base = rgb(l.skin);
  // The dressing room uses a warm overhead bounce. Scale by exposure so the
  // light keeps a broad range of values without washing out the highlights.
  const fill = l.portrait ? Math.max(0, (206 - luma(base)) / 165) : 0;
  const skin: RGB = [base[0] + 39 * fill, base[1] + 18 * fill, base[2] + 9 * fill];
  const ink = Math.abs(luma(shirt) - luma(trim)) > 89 ? trim : luma(shirt) > 135 ? dark : light;
  const shoes = rgb(l.shoes);
  const glove = l.gloves ? rgb(l.gloves) : skin;
  const outsole = luma(shoes) > 135 ? dark : light;
  const cut = l.sport === 'nba' ? ((l.season ?? 2001) < 1993 ? COURT_HIGH : COURT_LOW)
    : l.sport === 'nfl' ? ((l.pads ?? 1) > 1 ? GRID_LINE : GRID_SKILL) : PITCH;
  return {
    skin,
    shirt,
    trim,
    ink,
    shade: mix(skin, [70, 25, 24], 0.38),
    hair: rgb(l.hairColor),
    shorts: rgb(l.pants ?? l.shorts),
    shoes,
    cut,
    outsole,
    piping: Math.abs(luma(trim) - luma(shoes)) > 64 ? trim : mix(outsole, shirt, 0.35),
    socks: rgb(l.socks),
    glove,
    grip: mix(glove, luma(glove) > 135 ? dark : light, 0.42),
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
    detail = false,
    printed = false
  ): Anchors {
    const a = l.app,
      basketball = l.sport === 'nba',
      nfl = l.sport === 'nfl';
    const kit = nfl ? 2 : basketball ? 0 : 1;
    const studio = detail && !!l.portrait;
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
      part(
        lerp(p, q, 0.5),
        basis(delta, side),
        r * depth,
        len(delta) * 0.5 + r * overlap,
        r,
        col,
        mat,
        studio && mat === S.skin ? 0.56 : 0.88,
        taper,
        alt
      );
    };
    const lateral = diff(j.shR, j.shL);
    const upper = basis(diff(j.chest, j.pelvis), lateral);
    const pelvis = basis(diff(j.chest, j.pelvis), diff(j.hipR, j.hipL));
    const strength = a?.build === 'muscular' ? 1.045 : a?.build === 'lean' ? 0.965
      : a?.build === 'heavy' ? 1.062 : a?.build === 'stocky' ? 1.036 : 1;
    const width = 0.13 * (0.86 + 0.14 * s.bulk) * strength;
    const shoulder = width * (nfl ? 1.24 : 1);
    const chest = s.rTorso * (nfl ? 1.23 : 1.06);
    const waist = lerp(j.pelvis, j.chest, 0.085);
    const wc = lerp(j.pelvis, j.chest, 0.54);
    part(
      j.pelvis,
      pelvis,
      chest * (studio ? 0.85 : 0.96),
      studio ? 0.056 : 0.061,
      width * (studio ? 0.87 : 0.92),
      shorts,
      S.plain,
      0.39
    );
    // Athletic, tapered torso. The top and pad facets meet the glenohumeral joints.
    part(wc, upper, chest, 0.136, shoulder * 0.88, shirt, printed ? S.printed : S.shirt, 0.89, 0.138, ink);
    part(waist, upper, chest * 0.97, 0.016, shoulder * 0.835, nfl ? shorts : shirt, S.band, 0.85, 0.02);
    if (studio) {
      part(
        offset(waist, upper, 0, 0.004),
        upper,
        chest * 0.983,
        0.003,
        shoulder * 0.842,
        mix(shorts, trim, 0.47),
        S.band,
        0.78
      );
      part(
        offset(waist, upper, 0, -0.008),
        upper,
        chest * 0.975,
        0.002,
        shoulder * 0.84,
        mix(shorts, trim, 0.38),
        S.band,
        0.78
      );
      if (nfl) {
        part(offset(waist, upper, chest * 0.96, 0.002), upper, 0.008, 0.009, 0.018, dark, S.pad, 0.5);
        part(offset(waist, upper, chest * 1.036, 0.002), upper, 0.004, 0.006, 0.013, mask, S.pad, 0.5);
      }
    }
    part(lerp(j.neck, j.head, -0.07), upper, 0.044, 0.066, 0.045, skin, S.skin, 0.45);
    const collar = lerp(j.chest, j.neck, 0.01);
    part(collar, upper, 0.058, 0.018, 0.068, trim, S.collar, 0.58, 0.01);
    if (a?.towel && nfl)
      part(offset(waist, pelvis, -0.076, -0.064, 0.061), pelvis, 0.012, 0.074, 0.028, light, S.band, 0.87);
    if (a?.neckRoll && nfl) part(offset(collar, upper, -0.033, 0.008), upper, 0.067, 0.035, 0.092, dark);
    const fine = detail || size >= 58;
    const hairDetail = detail || size >= 32;
    const { cut: boot, outsole, piping, grip } = c;
    const highSocks = nfl || a?.socks === 'high' || a?.socks === 'over-knee' || (!a && l.sport === 'soccer');
    const sockLine = a?.socks === 'over-knee' ? 0 : highSocks ? 0.17 : a?.socks === 'low' ? 0.83 : 0.64;
    const rShin = s.rShin * 0.93;
    const cuffWidth = 1.13 - sockLine * 0.35;
    const above = (1.13 + cuffWidth) / 2;
    const below = (0.78 + cuffWidth) / 2;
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
      const legBase = brace === 'tights' ? leg : nfl ? shorts : sockLine ? skin : socks;
      const shortCut = basketball && (l.season ?? 2001) < 1993;
      const hem = lerp(h, k, nfl ? 0.95 : basketball ? (shortCut ? 0.51 : 0.7) : 0.56);
      tube(h, k, thigh, legBase, -0.17, S.skin, 1.04, 0.38);
      tube(h, hem, thigh * (nfl ? 1.12 : 1.24), shorts, studio && !nfl ? 0.022 : -0.05, S.shorts, 1, 0.35, trim, pelvis[2]);
      // Calf, knee pad, compression layer and sock each have their own silhouette.
      const knee = brace === 'kneepad' || brace === 'brace' || brace === 'kneesleeve';
      // Two adjoining, tapered sections. A second tube wrapped around a
      // full calf used to disappear below its surface, leaving only a stripe.
      const cuff = lerp(k, f, sockLine);
      if (sockLine > 0)
        tube(k, cuff, rShin * above, legBase, 1 - 1.13 / above, S.band, 1.07, 0.1);
      tube(cuff, f, rShin * below, socks, 0.78 / below - 1, S.band, 1.07, 0.14);
      part(k, basis(diff(k, h)), thigh * 0.87, rShin * 1.36, rShin * 1.12, knee ? leg : legBase);
      if (studio) {
        const shin = basis(diff(k, f), pelvis[2]);
        const colour = highSocks ? socks : legBase;
        part(
          offset(lerp(k, f, 0.41), shin, -0.009),
          shin,
          rShin * 1.078,
          0.069,
          rShin * 1.044,
          colour,
          S.skin,
          0.042,
          0.278
        );
        const seam = Math.max(sockLine, 0.17);
        tube(lerp(k, f, seam), lerp(k, f, seam + 0.041), rShin * (1.18 - seam * 0.35), trim, -0.01, S.band, 1.072, 0.022);
        if (nfl) tube(lerp(k, f, 0.64), f, rShin * 0.871, light, -0.076, S.band, 1.07, 0.15);
      }
      if (knee || brace === 'calf')
        tube(lerp(h, k, knee ? 0.79 : 1), lerp(k, f, knee ? 0.34 : 0.72), rShin * 1.16, leg, -0.13, S.band, 1, 0.15);
      // Shoes are built heel-to-toe, with an outsole, upper and lace panel.
      const foot = unit(diff(toe, f), F);
      const sole = unit(cross(R, foot), U);
      const shoe: Basis = [foot, sole, unit(cross(foot, sole), R)];
      const sh = lerp(f, toe, 0.4);
      // The two match primitives stay on budget. Only the fitting room gets
      // stitched overlays, crossed laces and individually shaped studs.
      part(offset(sh, shoe, 0, -0.015), shoe, boot.length, boot.height, boot.width, shoes, S.boot, 0.18, -0.04, outsole, 0.08);
      if (fine) part(offset(sh, shoe, -0.019, 0.005), shoe, 0.041, boot.collar, boot.width * 0.94, shoes, S.shoe, 0.24, 0, piping, 0.08);
      if (studio) {
        const depth = basketball ? 0.009 : 0.006;
        const plate = -0.015 - boot.height + depth;
        part(offset(sh, shoe, 0, plate), shoe, boot.length, depth, boot.width, outsole, S.band, 0.43);
        part(offset(sh, shoe, -0.034, 0.005), shoe, 0.034, boot.collar, boot.width, shoes, S.shoe, 0.46);
        // Heel counter, edge piping, and a lace bed pitched down towards the toe.
        part(offset(sh, shoe, -0.038, 0.001), shoe, 0.032, 0.005, boot.width * 1.036, piping, S.band, 0.53);
        const lace = (x: number, z = 0, lift = 0) =>
          offset(sh, shoe, x, boot.height - 0.021 + lift + (0.04 - x) * boot.collar * 17, z);
        tube(lace(-0.006), lace(0.04), 0.016, piping, -0.06, S.shoe, 0.5, 0.14, piping, shoe[2]);
        for (let i = 0; i < 4; i++) {
          const x = 0.006 + i * 0.009;
          for (const sign of [-1, 1]) {
            const p = lace(x - 0.004, -sign * 0.014, 0.0085);
            const q = lace(x + 0.004, sign * 0.014, 0.0085);
            tube(p, q, 0.0021, shoes);
          }
        }
        if (!basketball)
          for (const x of nfl ? [-0.039, 0, 0.041] : [-0.04, 0.017, 0.046])
            for (const z of [-0.017, 0.017])
              part(offset(sh, shoe, x, plate - 0.008, z), shoe, nfl ? 0.009 : 0.005, 0.008, 0.005, piping, S.shoe, 0.6, 0.13);
      }
      const rUp = s.rUpper * strength * (studio ? 0.952 : 1.035),
        rLow = s.rFore;
      const wear = sleeve === 'long' || sleeve === 'shooter' || sleeve === 'sleeve' || l.sleeves === 'long';
      const whole = sleeve === 'long' || l.sleeves === 'long';
      const upperTint = whole && !a?.armC ? shirt : wear ? arm : skin;
      const foreTint = upperTint;
      if (studio) {
        const biceps = basis(diff(e, shoulderAt), upper[2]);
        // Long heads of the biceps and triceps overlap the shoulder and elbow
        // rather than meeting at a sharp tube cap.
        const bulk = lerp(shoulderAt, e, 0.536);
        tube(shoulderAt, e, rUp * 0.934, upperTint, -0.12, S.skin, 1, 0.662);
        part(offset(bulk, biceps, -rUp * 0.27), biceps, 0.8 * rUp, 0.069, rUp * 0.96, upperTint, S.skin, 0.102, -0.244);
        part(
          offset(bulk, biceps, rUp * 0.203, -0.013),
          biceps,
          0.904 * rUp,
          0.075,
          rUp * 0.993,
          upperTint,
          S.skin,
          0.12,
          -0.207
        );
        part(
          lerp(shoulderAt, e, 0.095),
          biceps,
          rUp * 1.185,
          rUp * 1.594,
          rUp * 1.122,
          basketball ? skin : shirt,
          S.skin,
          0.04,
          -0.091
        );
      } else {
        tube(shoulderAt, e, rUp, upperTint, -0.105, S.skin, 1, 0.47);
        part(shoulderAt, upper, rUp * 1.23, rUp * 1.31, rUp * 1.16, basketball ? skin : shirt);
      }
      if (!basketball) {
        const cap = lerp(shoulderAt, e, nfl ? 0.53 : 0.68);
        tube(shoulderAt, cap, rUp * (nfl ? 1.45 : 1.18), shirt, -0.11, S.sleeve, 1, 0.32);
        if (nfl) {
          if (studio)
            part(lerp(j.chest, shoulderAt, 0.948), upper, 0.079, 0.051, 0.078, shirt, S.skin, 0.174, -0.061, trim, 0.061);
          else part(shoulderAt, upper, 0.076, 0.055, 0.068, shirt, S.pad, 0.15, -0.03, trim, 0.07);
        }
      } else if (fine) {
        part(lerp(j.chest, shoulderAt, 0.7), upper, rUp * 0.95, rUp * 0.7, rUp * 0.92, shirt);
      }
      const elbow = studio ? 1.058 : 1.18;
      part(e, upper, rLow * elbow, rLow * elbow, rLow * elbow, sleeve === 'elbow' ? arm : foreTint);
      tube(e, w, rLow, foreTint, -0.22, S.skin, 1, studio ? 0.58 : 0.34);
      if (studio && sleeve !== 'elbow')
        part(
          lerp(e, w, 0.31),
          basis(diff(w, e), upper[2]),
          rLow * 1.16,
          0.068,
          rLow * 1.125,
          foreTint,
          S.skin,
          0.043,
          -0.245
        );
      if (sleeve === 'elbow') {
        if (studio) {
          part(e, basis(diff(w, shoulderAt), upper[2]), rUp * 1.274, 0.034, rUp * 1.232, arm, S.band, 0.713);
        } else tube(lerp(shoulderAt, e, 0.78), lerp(e, w, 0.18), rUp * 1.13, arm);
      }
      if (sleeve === 'wrist' || sleeve === 'tape') tube(lerp(e, w, 0.68), w, rLow * 0.98, arm, -0.08, S.band);
      if (studio) {
        const hand = basis(diff(palm, w), upper[2]);
        const r = rLow * (l.gloves ? 1.138 : 1);
        part(lerp(w, palm, 0.5), hand, r * 0.91, r * 1.19, r * 0.703, glove, S.palm, 0.27, 0.113);
        if (l.gloves) {
          tube(lerp(e, w, 0.83), w, r * 0.92, glove, -0.055, S.band, 1, 0.06);
          tube(lerp(e, w, 0.83), lerp(e, w, 0.875), r * 0.97, grip, -0.03, S.band, 1, 0.035);
          part(offset(lerp(w, palm, 0.51), hand, 0, 0, dir * r * 0.63), hand, r * 0.61, r * 0.49, r * 0.1, grip, S.pad, 0.48);
        }
        for (let i = 0; i < 4; i++) {
          const u = (i - 1.5) * r * 0.395;
          const root = offset(palm, hand, u, -r * 0.127, 0),
            knuckle = offset(palm, hand, u, r * (0.6 - Math.abs(i - 1) * 0.128), r * -0.062 * dir);
          tube(root, knuckle, r * 0.222, glove, -0.064, S.palm, 1.36, 0.61);
          tube(knuckle, offset(knuckle, hand, 0, 0.006, -dir * 0.018), r * 0.214, glove, -0.104, S.palm, 1.29, 0.63);
        }
        tube(
          offset(w, hand, -r * 0.44, 0.012, 0),
          offset(palm, hand, -r * 0.839, -0.001, -dir * 0.019),
          r * 0.394,
          glove,
          -0.191,
          S.palm
        );
      } else {
        tube(w, palm, rLow * (l.gloves ? 1.2 : 0.98), glove, 0.17, S.palm, 0.78, 0.32);
        if (fine) part(lerp(w, palm, 0.85), upper, rLow * 0.9, rLow * 0.9, rLow * 1.05, glove, S.palm);
      }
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
    const wearing = nfl && !l.bareHead;
    const beard = a?.facial ?? (l.beard ? 'short' : 'none');
    if (studio) {
      // Avoid the painted eye shadows used by the miniature. Eye sockets,
      // cheekbones and lower jaw are modelled explicitly at this scale.
      piece(0.011, 0.01, 0, 0.915, 1.052, jaw, skin, S.skin, 0.092, 0.096, trim, 0.028);
      piece(
        0.171,
        -0.379,
        0,
        0.732,
        0.631,
        jaw * 0.904,
        skin,
        S.skin,
        a?.face === 'square' ? 0.33 : 0.137,
        0.114,
        trim,
        0.019
      );
      piece(0.521, -0.63, 0, 0.339, 0.306, jaw * 0.596, skin, S.skin, 0.092, 0.105);
    } else {
      piece(0.011, 0.01, 0, 0.915, 1.05, jaw, skin, S.face, 0.06, 0.122);
      piece(0.29, -0.43, 0, 0.64, 0.55, jaw * 0.86, skin, S.face, a?.face === 'square' ? 0.52 : 0.07, 0.15);
    }
    const headHeight = project(hd, view, size).y;
    let top = headHeight - sizeR * size * 1.1;
    if (wearing) {
      piece(
        -0.113,
        studio ? 0.366 : 0.285,
        0,
        1.161,
        studio ? 1.028 : 1.066,
        1.115,
        helmet,
        studio ? S.openHelmet : S.helmet,
        0.05,
        0.04,
        stripe,
        0.6
      );
      piece(-0.69, -0.216, 0, 0.58, 0.615, 0.958, helmet, S.plain, 0.25, 0, stripe, 0.25);
      for (const q of [-1, 1]) {
        piece(0.05, -0.27, q * 0.9, 0.46, 0.57, 0.199, helmet, S.plain, 0.2, 0, stripe, 0.24);
        if (studio) {
          // A temple bracket, cheek bumper and shell vent on either side.
          piece(0.344, -0.212, q * 1.045, 0.095, 0.138, 0.052, mask, S.pad, 0.49);
          piece(0.348, -0.211, q * 1.087, 0.052, 0.055, 0.027, dark);
          piece(-0.36, 0.449, q * 1.08, 0.164, 0.057, 0.051, mix(helmet, dark, 0.79));
          piece(-0.58, 0.665, q * 0.948, 0.092, 0.047, 0.063, mix(helmet, dark, 0.79));
          tube(bits(0.408, -0.18, q * 0.899), bits(0.774, 0.209, q * 0.77), sizeR * 0.066, mask);
        }
        if (fine) {
          piece(0.12, -0.27, q * 1.08, 0.114, 0.12, 0.042, dark);
          tube(bits(0.2, -0.38, q * 0.99), bits(0.83, -0.89, q * 0.37), sizeR * 0.076, light);
        }
        tube(bits(0.2, -0.18, q * 0.99), bits(1.25, -0.28, q * 0.74), sizeR * 0.072, mask);
        tube(bits(0.48, -0.25, q * 0.92), bits(1.04, -0.79, q * 0.615), sizeR * 0.077, mask);
      }
      if (!studio || a?.eyes === 'visor-dark' || a?.eyes === 'visor-tint')
        piece(
          0.91,
          studio ? -0.013 : -0.11,
          0,
          0.16,
          studio ? 0.367 : 0.33,
          0.82,
          a?.eyes === 'visor-dark' ? dark : a?.eyes === 'visor-tint' ? [32, 84, 114] : a?.eyes === 'visor-clear' ? [142, 186, 204] : shade,
          S.eye,
          0.38,
          0,
          mask,
          0.4
        );
      if (studio && a?.eyes === 'visor-clear') {
        // A clear shield catches the light at the rim and temples. Keep the
        // centre open so opaque mesh materials never hide the eyes.
        const gleam: RGB = [179, 220, 233];
        for (const side of [-1, 1]) {
          tube(bits(1.115, -0.197, 0), bits(1.038, -0.176, side * 0.545), sizeR * 0.018, gleam);
          tube(bits(1.038, -0.176, side * 0.545), bits(0.786, -0.124, side * 0.775), sizeR * 0.022, gleam);
          tube(bits(0.863, -0.132, side * 0.709), bits(0.998, 0.221, side * 0.556), sizeR * 0.025, gleam);
        }
      }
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
        const levels = afro ? 1.24 : high ? 1.045 : cropped ? 1 : 1.025;
        // A fitted cap must sit outside the entire skull, including the
        // forward taper. A smaller cap cut two bald spots through short hair.
        const recede = cut === 'receding';
        const clipped = cut === 'buzz' || cut === 'cornrows' || recede;
        const barber = (clipped && !recede) || cut === 'fade';
        if (studio && barber) {
          piece(0.006, -0.019, 0, 0.96, clipped ? 1.12 : 1.154, jaw * 1.056, hair, S.crop, 0.118, 0.102);
        } else if (studio && (cropped || cut === 'short')) {
          // The barber cut follows the cranium. A thin second shell follows
          // the temple all the way around so a buzz never becomes a helmet.
          const close = clipped || cut === 'fade';
          const lift = clipped ? 0.042 : close ? 0.092 : 0.157;
          piece(
            recede ? -0.158 : -0.069,
            0.545 + lift,
            0,
            recede ? 0.848 : clipped ? 0.903 : 0.957,
            0.59 + lift * 0.5,
            jaw * (clipped ? 1.039 : 1.095),
            hair,
            S.hair,
            0.034,
            -0.016
          );
        } else
          piece(
            recede ? -0.18 : -0.037,
            (clipped ? 0.702 : 0.652) + rise * 0.27,
            0,
            (clipped ? 0.928 : 0.982) * levels,
            (clipped ? 0.451 : 0.525) + 0.68 * rise,
            jaw * levels * 1.13,
            hair,
            S.hair,
            high ? 0.814 : clipped ? 0.06 : 0.135,
            0.028
          );
        if (!studio || !barber)
          piece(
            -0.435,
            0.312,
            0,
            (studio && cropped ? 0.497 : 0.555) * levels,
            0.742 * levels,
            jaw * (studio && cropped ? 0.97 : 1.004) * levels,
            hair,
            S.hair
          );
        if (studio) {
          for (const side of [-1, 1]) {
            const z = side * jaw;
            if (!barber)
              piece(-0.084, 0.296, z * 0.809, 0.49, 0.386, jaw * (cropped ? 0.204 : 0.221), hair, S.hair, 0.068, 0.14);
            if (!clipped && !barber)
              tube(bits(0.379, 0.615, 0.735 * z), bits(0.222, -0.035, 0.96 * z), sizeR * 0.104, hair, -0.42, S.hair);
          }
          if (cut === 'curly-top' || cut === 'flow') {
            for (let i = 0; i < 34; i++) {
              const a = i * 2.4,
                r = 0.836 * Math.sqrt(i / 34);
              const u = Math.cos(a) * r,
                v = Math.sin(a) * r;
              piece(
                0.093 + u,
                1.204 + rise * 0.41 - 0.567 * r * r + 0.037 * Math.sin(i * 2.25),
                v,
                0.263,
                0.227,
                0.207,
                mix(hair, [152, 125, 99], 0.044 * (i % 3)),
                S.hair
              );
            }
          }
          if (cut === 'cornrows' || cut === 'braids') {
            for (let i = -3; i <= 3; i++) {
              const h = 1.132 - 0.043 * i * i;
              const side = i * jaw * 0.244;
              let before = bits(0.737 - 0.037 * i * i, 0.607, side);
              for (let j = 1; j <= 8; j++) {
                const point = bits(0.852 * Math.cos(0.55 + j * 0.305) - 0.032, 0.006 + h * Math.sin(0.55 + j * 0.305), side);
                tube(before, point, 0.067 * sizeR, mix(hair, [160, 115, 86], i % 2 ? 0.043 : 0.088), 0, S.hair, 1, 0.4);
                before = point;
              }
            }
          } else if (a?.crest === 'swept' || a?.crest === 'part' || (cut === 'short' && a?.head === 'none')) {
            for (let i = -2; i <= 2; i++) {
              const centre = bits(0.36 + 0.04 * i, 1.023 - 0.059 * i * i, i * 0.232);
              part(
                centre,
                basis({ x: 0.64, y: -0.52, z: -0.56 }),
                sizeR * 0.196,
                sizeR * 0.415,
                sizeR * 0.263,
                hair,
                S.hair,
                0,
                -0.12
              );
            }
          }
        }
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
      if (!studio && beard !== 'none' && beard !== 'mustache') {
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
      if (!studio && hairDetail && beard !== 'none') piece(0.9, -0.38, 0, 0.11, 0.112, 0.431, hair, S.hair);
      if (hairDetail && !studio) {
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
    if (studio && (!wearing || (a?.eyes !== 'visor-dark' && a?.eyes !== 'visor-tint'))) {
      const edge = mix(skin, [45, 13, 9], 0.42);
      const lashes: RGB = [36, 22, 19];
      const lightHair = mix(hair, [240, 187, 114], 0.058);
      const brow = mix(hair, lashes, 0.32);
      // Angle the lids into the skull at the outer corners. Tangent-space
      // eyes share the same axes for sclera, iris, pupil and light catch.
      const eyes = jaw * 0.395;
      const slope = a?.brow === 'sharp' ? 0.124 : a?.brow === 'flat' ? 0.032 : a?.brow === 'calm' ? 0.028 : 0.068;
      const arch = a?.brow === 'arched' ? 0.054 : a?.brow === 'bridge' ? 0 : 0.025;
      const inner = a?.brow === 'high' ? 0.16 : a?.brow === 'sharp' ? 0.066 : 0.109;
      const browStart = a?.brow === 'bridge' ? 0.068 : 0.131;
      for (const s of [-1, 1]) {
        const z = s * eyes;
        if (!wearing) {
          piece(-0.052, -0.124, s * jaw, 0.172, 0.225, 0.148, skin, S.skin, 0, 0.12);
          piece(-0.026, -0.117, s * (jaw + 0.084), 0.114, 0.135, 0.067, edge);
          piece(0.074, -0.172, s * (jaw + 0.04), 0.076, 0.088, 0.069, skin);
        }
        const tilt = 0.431 * s;
        const tangents = basis({ x: -0.032, y: 1, z: 0.075 * s }, { x: -tilt, y: 0, z: 1 });
        const origin = bits(0.818, -0.024, z);
        const feat = (f: number, y: number, r: number, rx: number, ry: number, rz: number, col: RGB, shine = 0) => {
          part(
            offset(origin, tangents, f * sizeR, y * sizeR, r * sizeR),
            tangents,
            sizeR * rx,
            sizeR * ry,
            sizeR * rz,
            col,
            S.eye,
            0.045,
            0,
            trim,
            shine
          );
        };

        feat(0.004, 0.032, 0, 0.058, 0.083, 0.219, mix(skin, edge, 0.45));
        feat(0.037, -0.002, 0, 0.058, 0.079, 0.183, lashes);
        feat(0.05, -0.009, 0, 0.058, 0.063, 0.159, [237, 225, 213]);
        feat(0.077, -0.002, -s * 0.015, 0.043, 0.064, 0.075, [69, 40, 23], 0.13);
        feat(0.1, 0.002, -s * 0.015, 0.027, 0.05, 0.052, [16, 11, 15], 0.16);
        feat(0.117, 0.013, 0.001 - s * 0.012, 0.016, 0.015, 0.017, light);
        feat(0.026, 0.063, 0, 0.068, 0.031, 0.173, mix(edge, lashes, 0.35), 0.004);

        const outer = 0.72 * jaw;
        const peak = bits(0.86, inner + slope * 0.72 + arch, z * 1.12);
        tube(bits(0.919, inner, s * browStart), peak, sizeR * 0.042, brow, 0.156, S.hair, 1, 0.42);
        tube(peak, bits(0.707, inner + slope - 0.018, s * outer), sizeR * 0.041, brow, -0.43, S.hair, 1, 0.32);
        piece(0.96, -0.306, 0.098 * s, 0.091, 0.067, 0.071, skin, S.skin);
        piece(1.007, -0.343, 0.099 * s, 0.048, 0.027, 0.035, edge);
        if (a?.eyes === 'goggles') {
          feat(0.121, 0.012, 0, 0.075, 0.175, 0.296, light, 0.24);
          feat(0.148, 0.014, 0, 0.066, 0.155, 0.276, [35, 63, 78], 0.58);
          tube(bits(0.73, 0, 0.512 * s), bits(-0.04, 0.019, s * (jaw + 0.015)), sizeR * 0.047, light);
        }
      }
      if (a?.eyes === 'goggles') piece(1.024, 0.039, 0, 0.034, 0.05, 0.128, light);
      piece(0.9, -0.129, 0, 0.097, 0.228, 0.084, skin, S.skin, 0, -0.249, trim, 0.026);
      piece(0.971, -0.255, 0, 0.114, 0.117, 0.115, skin, S.skin, 0, 0.056, trim, 0.029);
      const full = beard === 'full' || beard === 'long';
      const stubble = beard === 'stubble';
      const goatee = beard === 'goatee';
      const deep = beard === 'long';
      const whisker = stubble ? mix(hair, skin, 0.51) : lightHair;
      if (beard !== 'none' && beard !== 'mustache') {
        const low = goatee || beard === 'chinstrap';
        piece(
          0.447,
          deep ? -0.902 : low ? -0.778 : -0.733,
          0,
          0.448,
          deep ? 0.63 : stubble ? 0.267 : 0.32,
          goatee ? 0.382 : jaw * 0.797,
          whisker,
          S.hair,
          0.25,
          0.094
        );
        piece(
          0.736,
          deep ? -0.871 : -0.764,
          0,
          0.19,
          deep ? 0.446 : 0.237,
          goatee ? 0.256 : 0.388,
          whisker,
          S.hair,
          0.08,
          0.11
        );
        for (const s of [-1, 1]) {
          if (!goatee) {
            const y = full ? -0.524 : low ? -0.729 : -0.624;
            // Sideburns round into the lower jaw. The exposed upper lip
            // and corners of the mouth remain in front of the beard.
            const corner = bits(0.418, y, s * jaw * 0.721);
            tube(
              bits(0.043, 0.09, s * jaw * 0.976),
              corner,
              sizeR * (low ? 0.082 : 0.131),
              whisker,
              0.36,
              S.hair,
              0.89,
              0.44
            );
            tube(corner, bits(0.761, -0.806, 0.22 * s), sizeR * (low ? 0.114 : 0.143), whisker, -0.031, S.hair, 0.981, 0.38);
            if (full)
              tube(bits(0.097, -0.43, s * jaw * 0.749), bits(0.5, -0.903, 0.244 * s), sizeR * 0.249, whisker, 0.21, S.hair);
          }
        }
      }
      const lip = mix(skin, [130, 54, 47], 0.46);
      piece(0.898, -0.523, 0, 0.063, 0.068, 0.239, lip);
      piece(0.893, -0.568, 0, 0.061, 0.052, 0.192, mix(lip, skin, 0.35));
      for (const s of [-1, 1]) {
        const corner = bits(0.885, -0.537, s * 0.231);
        tube(bits(0.958, -0.527, 0), corner, 0.017 * sizeR, [54, 24, 27], -0.34, S.plain, 1, 0.44);
        if (beard !== 'none' && beard !== 'chinstrap') {
          tube(
            bits(0.923, -0.413, 0.017 * s),
            bits(0.905, -0.453, s * 0.237),
            0.049 * sizeR,
            whisker,
            0.037,
            S.hair,
            1,
            0.52
          );
          tube(
            bits(0.905, -0.453, s * 0.23),
            bits(0.823, full ? -0.599 : -0.493, s * 0.343),
            0.047 * sizeR,
            whisker,
            goatee ? 0.04 : -0.49,
            S.hair,
            1,
            0.27
          );
        }
      }
    }
    if (fine && a?.mouthguard) {
      piece(0.965, -0.527, 0, 0.068, 0.05, 0.212, light, S.plain, 0.28, 0, trim, 0.21);
    }
    if (l.prop && detail) {
      const { prop, arm, ballOffset = -5 } = l.prop;
      const left = arm === 'L',
        sign = left ? -1 : 1;
      const hand = left ? j.handL : j.handR;
      const onBoot = prop === 'strike';
      const holder = onBoot ? (left ? j.toeL : j.toeR) : prop === 'catch' ? lerp(j.handL, j.handR, 0.5) : hand;
      const grid = prop === 'pass' || prop === 'carry';
      const centre = offset(
        holder,
        [F, U, R],
        onBoot ? 0.072 : prop === 'carry' ? 0.018 : 0.026,
        onBoot ? 0.021 : -ballOffset / 121,
        onBoot ? 0.036 * sign : prop === 'carry' ? -0.017 * sign : 0.01 * sign
      );
      if (grid) {
        const a = prop === 'pass' ? 0.75 : -0.4;
        const axes = basis({ x: Math.cos(a), y: Math.sin(a), z: sign * 0.12 }, R);
        part(centre, axes, 0.052, 0.087, 0.052, [149, 66, 31], S.plain, 0, 0, trim, 0.12);
        for (const j of [-1, 1]) part(offset(centre, axes, 0, 0.054 * j, 0), axes, 0.043, 0.006, 0.043, light);
        const pt = (y: number, r: number) => offset(centre, axes, 0.051, y, r);
        tube(pt(-0.028, 0), pt(0.028, 0), 0.0028, light);
        for (let z = -2; z < 3; z++) tube(pt(0.009 * z, -0.01), pt(0.009 * z, 0.01), 0.00145, light);
      } else {
        const r = basketball ? 0.067 : 0.061;
        part(centre, [F, U, R], r, r, r, basketball ? [227, 102, 28] : [242, 245, 251], S.plain, 0, 0, trim, 0.09);
        if (basketball) {
          // Raised seam channels remain visible when the prop is turned.
          for (const normal of [U, R]) {
            const plane = basis(normal, normal === R ? F : R);
            let before = offset(centre, plane, r);
            for (let i = 1; i <= 42; i++) {
              const a = (i * Math.PI * 2) / 42;
              const point = offset(centre, plane, r * Math.cos(a), 0, r * Math.sin(a));
              tube(before, point, r * 0.024, [45, 24, 18], 0, S.plain, 1, 0.34);
              before = point;
            }
          }
          for (const dir of [-1, 1]) {
            let before: V3 | undefined;
            for (let i = 0; i <= 38; i++) {
              const a = (i * Math.PI * 2) / 38;
              const z = dir * (0.4 + 0.27 * Math.sin(a) ** 2);
              const rho = Math.sqrt(1 - z * z);
              const q = offset(centre, [F, U, R], r * rho * Math.cos(a), r * rho * Math.sin(a), r * z);
              if (before) tube(before, q, r * 0.021, [46, 24, 14]);
              before = q;
            }
          }
        } else {
          // Raised navy panels distributed over an icosahedron.
          const g = 1.61803398875;
          for (const i of [-1, 1])
            for (const k of [-1, 1])
              for (const dir of [
                { x: i, y: k * g, z: 0 },
                { x: k * g, y: 0, z: i },
                { x: 0, y: i, z: k * g },
              ]) {
                const n = unit(dir, U);
                part(
                  offset(centre, basis(n), 0, r * 0.944),
                  basis(n),
                  r * 0.295,
                  r * 0.075,
                  r * 0.295,
                  [22, 43, 85],
                  S.plain,
                  0.62
                );
              }
        }
      }
    }
    const hands = [project(j.handL, view, size), project(j.handR, view, size)];
    return { handL: hands[mirror ? 1 : 0], handR: hands[mirror ? 0 : 1], top };
  }
}

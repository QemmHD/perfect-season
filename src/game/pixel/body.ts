// A player drawn as pixel art: his skeleton in a pose (rig.ts), filled in limb by limb into a small
// pixel grid with a depth test (so the near arm passes in front of the chest and the far one behind
// it), shaded in three tones from a light above and in front, then outlined. The grid is drawn
// scaled up with smoothing off, so every pixel stays crisp. Uniform colors, number, hair and size
// all come from the look, so any player can wear any team's home or away set.
import { heldBall, type Equipment } from './equipment';
import { identityHead, SKIN, JERSEY, TRIM, SHORTS, SOCK, SHOE, HAIR, HELMET, MASK, PANTS, EYE, NUM, NUMLINE,
  STRIPE, BAND, SOLE, SKINDARK, BUZZ, GLOVE, SLEEVE, LEG, GLASS, FLASH, LINER, LIP, BROW, LEATHER, PANEL, PEBBLE, LACE, SEAM, GLOW, SCLERA, IRIS, WARM, SLOTS } from './identity';
import { boot, kit, lettering, palm, panel } from './kit';
import { accentHex } from './looks';
import type { Appearance } from './appearance';
import { luma, OUTLINE, type RGB, mix, onColor, ramp3, rgb } from './color';
import { headCols, headRows, LIMB_SCALE, padsWidthPx, snapCentre, torsoWidthPx } from './proportions';
import { ball, type Buf, buffer, capsule } from './raster';
import { type Joints, joints, mirrorMotion, type P2, type Pose, project, type Shape, shapeOf, type V3, type View } from './rig';

export interface Look {
  sport: 'nba' | 'nfl' | 'soccer';
  /** Optional season for uniform cut, and lettering for a close-up. */
  season?: number;
  club?: string;
  name?: string;
  /** inches and pounds */
  ht: number;
  wt: number;
  num: number | null;
  doubleZero?: boolean;
  /** hair style (basketball): 0 short, 1 buzz, 2 high top, 3 bald, 4 headband, 5 locs */
  hair: number;
  beard?: boolean;
  skin: string;
  hairColor: string;
  jersey: string;
  trim: string;
  shorts: string;
  socks: string;
  shoes: string;
  /** football */
  helmet?: string;
  stripe?: string;
  mask?: string;
  pants?: string;
  /** a big lineman's pads and a lean receiver's differ */
  pads?: number;
  /** football sleeves: 'short' (most), 'long' */
  sleeves?: 'short' | 'long';
  /** soccer: a keeper's gloves */
  gloves?: string;
  /** the appearance record this look was made from (looks.ts), for drawing its full detail */
  app?: Appearance;
  /** The card camera favours facial details, even when viewed in the club grid. */
  portrait?: boolean;
  /** Static posed equipment only. In a live match the engine owns the ball. */
  prop?: Equipment;
  /** Football inspection view. Pads and colours stay, helmet comes off. */
  bareHead?: boolean;
  /** a cosmetic ground-ring colour (Ultimate Team rewards), for the ground mark */
  ring?: string;
}

export const MATERIAL_SLOT = { skin: SKIN, jersey: JERSEY, trim: TRIM, shorts: SHORTS, socks: SOCK, shoes: SHOE, hair: HAIR, helmet: HELMET, pants: PANTS } as const;

// 3x5 and 4x7 digits for jersey numbers
const D35: Record<string, string> = {
  '0': '111101101101111',
  '1': '010110010010111',
  '2': '111001111100111',
  '3': '111001011001111',
  '4': '101101111001001',
  '5': '111100111001111',
  '6': '111100111101111',
  '7': '111001010010010',
  '8': '111101111101111',
  '9': '111101111001111',
};
const D47: Record<string, string> = {
  '0': '0110100110011001100110010110',
  '1': '0010011000100010001000100111',
  '2': '0110100100010010010010001111',
  '3': '1110000100010110000100011110',
  '4': '0011010110011111000100010001',
  '5': '1111100011100001000110010110',
  '6': '0110100010001110100110010110',
  '7': '1111000100010010001001000100',
  '8': '0110100110010110100110010110',
  '9': '0110100110010111000100010110',
};

// Integer-aligned stencil on the jersey. Rounding each column independently used to
// merge the two digits as the shoulders turned. A stencil also avoids strings and sets
// in the live render loop. Thin piping follows the numbers only on the larger views.
function shirtDigits(b: Buf, n: number | '00', cx: number, cy: number, width: number, px: number) {
  if (n !== '00' && (!Number.isInteger(n) || n < 0 || n > 99)) return;
  const txt = String(n);
  const bold = px >= 80 && width >= 21;
  const regular = !bold && px >= 45 && width >= 11;
  const fw = regular || bold ? 4 : 3;
  const fh = fw === 4 ? 7 : 5;
  const mult = px >= 240 && width > 39 ? 4 : bold ? 2 : 1;
  const font = fw === 4 ? D47 : D35;
  const gap = mult;
  const w = txt.length * fw * mult + (txt.length - 1) * gap;
  if (width < w + 0.5 || px < 23) return;
  const x0 = Math.round(cx - w / 2), y0 = Math.round(cy - fh * mult / 2);
  if (x0 < 1 || x0 + w >= b.w || y0 < 1 || y0 + fh * mult >= b.h) return;
  for (let j = 0; j < txt.length; j++) {
    const glyph = font[txt[j]];
    for (let y = 0; y < fh * mult; y++) for (let x = 0; x < fw * mult; x++) {
      if (glyph[Math.floor(y / mult) * fw + Math.floor(x / mult)] !== '1') continue;
      const i = (y + y0) * b.w + x0 + j * (fw * mult + gap) + x;
      if (b.slot[i] !== JERSEY && b.slot[i] !== NUMLINE) continue;
      b.slot[i] = NUM;
      b.tone[i] = 1;
      if (bold) for (let d = 0; d < 4; d++) {
        const k = i + (d === 0 ? -1 : d === 1 ? 1 : d === 2 ? -b.w : b.w);
        if (b.slot[k] === JERSEY) b.slot[k] = NUMLINE;
      }
    }
  }
}

/** Paint the number onto the torso's pixels, squeezed by how square-on the chest is to us. */
function number(b: Buf, n: number | '00', cx: number, cy: number, width: number, squeeze: number) {
  const s = String(n);
  const big = width >= 13 && s.length <= 2;
  const font = big ? D47 : D35;
  const fw = big ? 4 : 3;
  const fh = big ? 7 : 5;
  const mul = width >= 25 && big ? 2 : 1;
  const gap = 1;
  const total = s.length * fw + (s.length - 1) * gap;
  if (total * Math.max(0.55, squeeze) > width + 1) return;
  // squeeze: drop columns evenly when the chest is turned
  const keepW = Math.max(1, Math.round(total * mul * Math.max(0.55, squeeze)));
  const lit = new Set<string>();
  for (let i = 0; i < s.length; i++) {
    const glyph = font[s[i]];
    for (let r = 0; r < fh; r++)
      for (let c = 0; c < fw; c++) {
        if (glyph[r * fw + c] !== '1') continue;
        const col = i * (fw + gap) + c;
        const x = Math.round(cx - keepW / 2 + (col * keepW) / total);
        const y = Math.round(cy - fh * mul / 2 + r * mul);
        for (let a = 0; a < mul; a++) for (let d = 0; d < mul; d++) lit.add((x + a) + ',' + (y + d));
      }
  }
  for (const k of lit) {
    const [x, y] = k.split(',').map(Number);
    if (x < 0 || y < 0 || x >= b.w || y >= b.h) continue;
    const i = y * b.w + x;
    if (b.slot[i] !== JERSEY && b.slot[i] !== TRIM) continue;
    b.slot[i] = NUM;
    b.tone[i] = Math.min(2, b.tone[i] + 0);
  }
  // a one-pixel border in the trim color around the digits, where it lands on the jersey
  for (const k of lit) {
    const [x, y] = k.split(',').map(Number);
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const xx = x + dx;
      const yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= b.w || yy >= b.h || lit.has(xx + ',' + yy)) continue;
      const i = yy * b.w + xx;
      if (b.slot[i] === JERSEY) b.slot[i] = NUMLINE;
    }
  }
}

export interface PortraitBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
}
export interface Sprite {
  bounds?: PortraitBox;
  canvas: HTMLCanvasElement;
  /** where the feet are on the canvas (the point that stands on the floor) */
  ax: number;
  ay: number;
  /** where the hands are, for the ball */
  handL: { x: number; y: number };
  handR: { x: number; y: number };
  /** the top of the head */
  top: number;
}

/** The browser wouldn't give a new canvas (iOS caps the canvas memory a page holds). */
export class CanvasOut extends Error {
  constructor() {
    super('out of canvas memory');
  }
}

/** Give a canvas's memory back now rather than whenever it's collected (iOS counts it till then). */
export function freeCanvas(c: HTMLCanvasElement | null | undefined) {
  if (!c) return;
  c.width = 0;
  c.height = 0;
}

/**
 * The drawings a renderer keeps, the oldest out first once there are `cap` of them. Each is a canvas,
 * and a phone's browser caps the canvas memory a page may hold (iOS freezes the page past it), so a
 * long game mustn't pile them up. `inUse` are drawings still on screen (kept whole). A hit moves a
 * drawing to the back of the line.
 */
export class SpriteCache<S extends Sprite = Sprite> {
  private map = new Map<string, S>();
  constructor(private cap: number) {}
  get(key: string): S | undefined {
    const s = this.map.get(key);
    if (s) {
      this.map.delete(key);
      this.map.set(key, s);
    }
    return s;
  }
  set(key: string, spr: S, inUse: Iterable<Sprite>) {
    if (this.map.size >= this.cap) {
      const keep = new Set(inUse);
      let drop = Math.ceil(this.cap / 3);
      for (const [k, s] of this.map) {
        if (drop-- <= 0) break;
        this.map.delete(k);
        // let the browser have the memory back now (a zero-size canvas holds none)
        if (!keep.has(s)) freeCanvas(s.canvas);
      }
    }
    this.map.set(key, spr);
  }
  clear() {
    this.map.clear();
  }
  /** Drop every drawing and hand back its memory (the game's over, or the phone is short of it). */
  dispose(keep: Iterable<Sprite> = []) {
    const k = new Set(keep);
    for (const s of this.map.values()) if (!k.has(s)) freeCanvas(s.canvas);
    this.map.clear();
  }
}

/** A player's body proportions, from his look (height, weight, football pads). */
export function shapeFor(look: Look): Shape {
  return shapeOf({ ht: look.ht, wt: look.wt }, look.sport === 'nfl' ? (look.pads ?? 1) : 0);
}

/** Joints handed in (motion capture, mocap.ts) rather than a pose to build them from. */
function isJoints(p: Pose | Joints): p is Joints {
  return typeof (p as Joints).pelvis === 'object';
}

/**
 * Draw a player: `px` is his height in pixels on the grid (the game scales the grid up). Parts are
 * drawn far to near with a depth test, so overlaps come out right from any side. The body is a
 * hand-keyed pose (poses.ts) or ready-made joints, such as a motion-capture frame retargeted to
 * this player (mocap.ts: built with shapeFor(look), feet at y = 0).
 */
export function drawBody(look: Look, pose: Pose | Joints, view: View, px: number, mirror = false): Sprite {
  const motion = mirror ? mirrorMotion(isJoints(pose) ? pose : joints(pose, shapeFor(look))) : pose;
  const sprite = toSprite(rasterBody(look, motion, view, px));
  // Preserve the clip's original ball anchors at their new positions. The engine always
  // asks for the same named hand the source motion was authored with.
  if (mirror) [sprite.handL, sprite.handR] = [sprite.handR, sprite.handL];
  return sprite;
}

/** A player's drawing as pixels (RGBA packed little-endian, 0 transparent), with its anchors. */
export interface Raster {
  bounds?: PortraitBox;
  w: number;
  h: number;
  px: Uint32Array;
  /** the feet, the hands and the top of the head, as in Sprite */
  ax: number;
  ay: number;
  handL: { x: number; y: number };
  handR: { x: number; y: number };
  top: number;
  /** per pixel: the material slot (0 empty) and the body part (1-2 legs, 3 torso, 4-5 arms, 6 head,
   * 7 hair volume), for tests and tools; the outline ring is slot 0 */
  slot: Uint8Array;
  part: Uint8Array;
}

/** The pixels of drawBody, without a canvas (the same arguments; see drawBody). */
export function rasterBody(look: Look, pose: Pose | Joints, view: View, px: number): Raster {
  const app = look.app;
  const nfl = look.sport === 'nfl';
  // soccer (Claude, 2026-11-01): short sleeves, shorter shorts, socks to the knee, keeper's gloves
  const soccer = look.sport === 'soccer';
  const s = shapeFor(look);
  const j0 = isJoints(pose) ? pose : joints(pose, s);
  // Broadcast Pixel build (proportions.ts): the torso's face-on width comes from his weight for his
  // height (football pads add shoulders), and his arms hang outside it, however wide it is
  const shoulders = app?.build === 'heavy' ? 1.11 : app?.build === 'muscular' ? 1.095 :
    app?.build === 'stocky' ? 1.075 : app?.build === 'lean' ? 0.94 : 1;
  const torsoHalf = shoulders * (app ? (nfl ? 0.9 : 0.84) : 1) * (torsoWidthPx(look.ht, look.wt, px) + (nfl ? padsWidthPx(look.pads ?? 1, px) : 0)) / 2;
  const j = armsOut(j0, torsoHalf / px - s.rUpper * LIMB_SCALE * 0.35);
  const P = (k: keyof typeof j) => project(j[k], view, px);
  const W = Math.ceil(px * (look.portrait ? 1.64 : 1.25)) + 6;
  // A shoe on a stride towards the camera projects below the ground anchor. Reserve
  // space there as well as above the figure for a leap. Never shift the world anchor.
  const floor = app ? Math.ceil(Math.max(0, P('toeL').y, P('toeR').y, P('ankleL').y, P('ankleR').y) + px * 0.063) : 0;
  const H = Math.ceil(px * 1.7) + 6 + floor;
  const b = buffer(W, H);
  const ox = W / 2;
  const oy = H - 3 - floor;
  const front = Math.sin(view.facing);
  // which side is nearer the viewer: his right when he faces screen-right (cos > 0)
  const rightNear = Math.cos(view.facing) >= 0;
  const farBias = -0.18;
  const biasL = rightNear ? farBias : 0;
  const biasR = rightNear ? 0 : farBias;
  const chest = P('chest');
  const neck = P('neck');
  const head0 = P('head');
  const shL = P('shL');
  const shR = P('shR');
  const hipL = P('hipL');
  const hipR = P('hipR');
  const R = (r: number) => Math.max(0.9, r * px);
  // limbs drawn x1.15 thicker than the rig (V2 C.1.1)
  const build = app?.build;
  const muscle = build === 'muscular' ? 1.13 : build === 'lean' ? 0.93 : build === 'heavy' || build === 'stocky' ? 1.08 : 1;
  const bulkR = (r: number) => R(r * LIMB_SCALE * muscle);

  // ---- legs ----
  const legs = (side: 'L' | 'R', bias: number, part: number) => {
    const hip = side === 'L' ? hipL : hipR;
    const knee = P(side === 'L' ? 'kneeL' : 'kneeR');
    const ankle = P(side === 'L' ? 'ankleL' : 'ankleR');
    const toe = P(side === 'L' ? 'toeL' : 'toeR');
    const gear = side === 'L' ? app?.legL : app?.legR;
    const season = look.season ?? 2025;
    const hemLength = nfl ? 1.025 : soccer ? (season < 1995 ? .4 : .51)
      : season < 1990 ? .42 : season < 1996 ? .53 : season < 2017 ? .74 : .6;
    const sockLine = app?.socks === 'low' ? 0.88 : app?.socks === 'over-knee' ? 0 : app?.socks === 'high' ? 0.14 : 0.68;
    const shin = (t: number) => {
      if (gear === 'tights' && t < 0.77) return LEG;
      if (gear === 'calf' && t > 0.18 && t < 0.78) return LEG;
      if (gear === 'kneesleeve' && t < 0.44) return LEG;
      if (gear === 'kneepad' && t < 0.23) return LEG;
      if (gear === 'brace' && t < 0.46) return t < 0.1 || t > 0.35 ? LINER : LEG;
      return t > sockLine ? (px >= 42 && t < sockLine + 0.1 ? TRIM : SOCK) : SKIN;
    };
    if (nfl) {
      // pants to below the knee, then the sock
      capsule(b, ox, oy, hip, knee, bulkR(s.rThigh * 1.05), bulkR(s.rThigh * 0.8), () => PANTS, part, bias);
      capsule(b, ox, oy, knee, ankle, bulkR(s.rShin * 1.05), bulkR(s.rShin * 0.8), (t) => (t < 0.18 ? PANTS : app && t > 0.65 ? SOLE : SOCK), part, bias);
    } else {
      // Season-specific hems: the shorter vintage cut, longer early-2000s shorts, modern fit.
      capsule(b, ox, oy, knee, ankle, bulkR(s.rShin * (soccer ? 1.08 : 1)), bulkR(s.rShin * 0.75), app ? shin : (t) => (t > (soccer ? 0.1 : 0.78) ? SOCK : SKIN), part, bias);
      capsule(b, ox, oy, hip, knee, bulkR(s.rThigh * 0.95), bulkR(s.rThigh * 0.72), (t) => gear === 'tights' || (gear && gear !== 'none' && gear !== 'calf' && t > 0.69) ? LEG : app?.socks === 'over-knee' ? SOCK : SKIN, part, bias);
      // the shorts: a loose tube over the thigh, ending just above the knee with a trim hem
      const hl = app ? hemLength : soccer ? 0.6 : 0.8;
      const hem = { x: hip.x + (knee.x - hip.x) * hl, y: hip.y + (knee.y - hip.y) * hl, d: hip.d + (knee.d - hip.d) * hl + 0.6 };
      capsule(b, ox, oy, { ...hip, d: hip.d + 0.6 }, hem, bulkR(s.rThigh * (app ? 1.13 : 1.32)), bulkR(s.rThigh * (app ? 1.04 : 1.12)), (t) => (t > (app ? 0.9 : 0.86) ? TRIM : SHORTS), part, bias);
    }
    if (app) {
      const sign = side === 'L' ? -1 : 1;
      if (px >= 56) {
        panel(b, ox, oy, hip, knee, hemLength, bulkR(s.rThigh), view, sign, part, nfl);
      }
      boot(b, ox, oy, ankle, toe, px, view.facing, sign, part, bias, look.sport);
      return;
    }
    capsule(b, ox, oy, ankle, toe, R(0.024), R(0.02), (t) => (t > 0.15 ? SHOE : SOCK), part, bias + 0.05);
  };
  legs('L', biasL, 1);
  legs('R', biasR, 2);

  // ---- torso: a rounded block from the hips to the shoulders, as wide as they look from here ----
  const half = (a: P2, c: P2) => Math.hypot(a.x - c.x, a.y - c.y) / 2;
  // how square-on the shoulders and hips are to us (1 face-on, 0 side-on), from the rig's joints
  const squareSh = Math.min(1, half(project(j0.shL, view, px), project(j0.shR, view, px)) / Math.max(1e-6, s.shoulderW * px));
  const squareHip = Math.min(1, half(hipL, hipR) / Math.max(1e-6, s.hipW * px));
  // face-on the build's width, side-on the chest's depth, an ellipse between
  const depthHalf = Math.max(R(s.rTorso), torsoHalf * 0.6);
  const across = (w: number, dpt: number, sq: number) => Math.hypot(w * sq, dpt * Math.sqrt(1 - sq * sq));
  const hipHalf = Math.max(across(torsoHalf * 0.8, depthHalf * 0.9, squareHip), half(hipL, hipR) + bulkR(s.rThigh * 0.75));
  const shHalf = across(torsoHalf, depthHalf, squareSh);
  const shMid: P2 = { x: (shL.x + shR.x) / 2, y: (shL.y + shR.y) / 2, d: (shL.d + shR.d) / 2 };
  const hipMid: P2 = { x: (hipL.x + hipR.x) / 2, y: (hipL.y + hipR.y) / 2, d: (hipL.d + hipR.d) / 2 };
  // the waist: shorts (or pants) below, jersey above
  const waist = nfl ? 0.12 : 0.2;
  // a V: tapering from the chest down to the hips, the build's full width from the chest up
  const chestAt: P2 = { x: hipMid.x + (shMid.x - hipMid.x) * 0.55, y: hipMid.y + (shMid.y - hipMid.y) * 0.55, d: hipMid.d + (shMid.d - hipMid.d) * 0.55 };
  const lowT = (t: number) => t * 0.55;
  if (app) {
    kit(b, ox, oy, hipMid, shMid, shL, shR, torsoHalf, depthHalf, px, look.sport, s.bulk);
  } else {
    capsule(b, ox, oy, hipMid, chestAt, hipHalf, shHalf, (t) => (lowT(t) < waist ? (nfl ? PANTS : SHORTS) : lowT(t) < waist + 0.06 && !nfl ? TRIM : JERSEY), 3, 0);
    capsule(b, ox, oy, chestAt, shMid, shHalf, shHalf, () => JERSEY, 3, 0);
  }
  capsule(b, ox, oy, chest, neck, R(s.rTorso * 0.42), R(s.rTorso * 0.38), () => SKIN, 3, -0.05);

  if (app && px >= 32) {
    // Piping follows the shoulders and stays behind a crossing arm.
    const rim = (p: P2, t: number) => ({
      x: shMid.x + (p.x - shMid.x) * t,
      y: shMid.y + (p.y - shMid.y) * t - shHalf * (nfl ? 0.25 : 0.19),
      d: shMid.d + (p.d - shMid.d) * t + shHalf * 0.97,
    });
    for (const sh of [shL, shR]) {
      const end = rim(shMid, 0);
      end.y += shHalf * (look.portrait ? (front > 0 ? .29 : .11) : (front > 0 ? .50 : .23));
      const thick = Math.max(0.54, px * 0.008);
      capsule(b, ox, oy, rim(sh, 0.42), end, thick, thick, () => TRIM, 3);
    }
    if (nfl && app.towel) {
      const belt = { ...hipL, d: hipL.d + shHalf * 0.83 };
      capsule(b, ox, oy, belt, { x: belt.x - px * 0.025, y: belt.y + px * 0.119, d: belt.d }, R(0.016), R(0.022), () => SOLE, 3);
    }
    if (nfl && app.neckRoll) capsule(b, ox, oy, rim(shL, 0.66), rim(shR, 0.66), R(0.03), R(0.03), () => SOLE, 3);
  }

  // ---- arms ----
  const arms = (side: 'L' | 'R', bias: number, part: number) => {
    const sh = side === 'L' ? shL : shR;
    const el = P(side === 'L' ? 'elL' : 'elR');
    const wr = P(side === 'L' ? 'wrL' : 'wrR');
    const hd = P(side === 'L' ? 'handL' : 'handR');
    const sleeve = nfl || soccer ? (look.sleeves === 'long' ? 2 : soccer ? 0.5 : 0.45) : 0;
    const gear = side === 'L' ? app?.armL : app?.armR;
    const lower = (t: number) => {
      if (gear === 'long') return JERSEY;
      if (gear === 'sleeve' || gear === 'shooter' || (gear === 'elbow' && t < 0.34) ||
        (gear === 'wrist' && t >= 0.55 && t < 0.92) || (gear === 'tape' && t > 0.8)) return SLEEVE;
      return sleeve > 1 ? JERSEY : SKIN;
    };
    const upper = (t: number) => {
      if (gear === 'long') return JERSEY;
      if (t < sleeve) return app && t > sleeve - 0.13 && sleeve < 1 ? TRIM : JERSEY;
      if (gear === 'sleeve' && t >= 0.29 || gear === 'shooter' && t >= 0.57 || gear === 'elbow' && t >= 0.68) return SLEEVE;
      return SKIN;
    };
    if (app && px >= 70) {
      // Shoulder, bicep, elbow and hand have separate contours up close.
      // The elbows and wrists remain on the same contact points as the live rig.
      const along = (a:P2,c:P2,t:number):P2 => ({x:a.x+t*(c.x-a.x), y:a.y+t*(c.y-a.y), d:a.d+t*(c.d-a.d)});
      const mid=along(sh,el,.54), wrist=along(el,wr,.32);
      const deltoid=bulkR(s.rUpper*(nfl ? 1.19 : 1.04));
      const bicep=bulkR(s.rUpper*(nfl ? .89 : .95));
      capsule(b,ox,oy,sh,mid,deltoid,bicep*.91,t=>upper(t*.54),part,bias);
      capsule(b,ox,oy,mid,el,bicep,bulkR(s.rUpper*.71),t=>upper(.54+t*.46),part,bias-.055);
      const radius=bulkR(s.rFore);
      capsule(b,ox,oy,el,wrist,radius*.86,radius,t=>lower(t*.32),part,bias-.12);
      capsule(b,ox,oy,wrist,wr,radius,radius*.67,t=>lower(.32+t*.68),part,bias+.03);
      palm(b,ox,oy,wr,hd,radius,view,!!look.gloves,part,bias);
      return;
    }
    capsule(b, ox, oy, sh, el, bulkR(s.rUpper * (nfl ? (app ? 1.25 : 1.15) : 1)), bulkR(s.rUpper * 0.85), upper, part, bias);
    capsule(b, ox, oy, el, wr, bulkR(s.rFore), bulkR(s.rFore * 0.82), lower, part, bias);
    capsule(b, ox, oy, wr, hd, bulkR(s.rFore * (look.gloves ? 1.35 : 1.08)), bulkR(s.rFore * (look.gloves ? 1.5 : app ? 1.04 : 1.18)), () => (look.gloves ? GLOVE : SKIN), part, bias + 0.05);
  };
  arms('L', biasL, 4);
  arms('R', biasR, 5);

  // ---- the jersey number, on the chest or back when we see it square enough ----
  const squeeze = Math.abs(front);
  if (look.num !== null && squeeze > 0.35 && view.pitch < 1.2) {
    const cx = ox + (shMid.x * 0.6 + hipMid.x * 0.4);
    const cy = oy + (app ? shMid.y * 0.55 + hipMid.y * 0.45 : shMid.y * 0.62 + hipMid.y * 0.38);
    if (app) {
      const wide = shHalf * 2 * Math.min(1, squeeze * 1.1);
      const detailed = look.portrait && squeeze > .8 && px >= 108;
      const text = detailed ? front > 0 ? look.club : look.name : undefined;
      const mark = text ? lettering(b, text, front<0, cx, cy-px*.062, wide, px >= 240 ? 2 : 1) : false;
      shirtDigits(b, look.doubleZero ? '00' : look.num, cx, cy+(mark?px*.028:0), wide, px);
    }
    else number(b, look.doubleZero ? '00' : look.num, cx, cy, shHalf * 2 * squeeze - 2, squeeze);
  }

  // ---- head: the 5-head hero's (proportions.ts), set on the neck at its drawn size ----
  // sized in whole rows and columns and centred on the grid so it gets exactly that many, so the head
  // keeps one size across a band instead of gaining or losing a row with the sprite's sub-pixel offset
  const rows = headRows(s.headR * (look.portrait ? 1.42 : app ? 1.13 : 1), px);
  const cols = headCols(rows);
  const hr = rows / 2;
  const hw = cols / rows;
  const grow = hr / Math.max(1e-6, s.headR * px);
  const head: P2 = { x: neck.x + (head0.x - neck.x) * grow, y: neck.y + (head0.y - neck.y) * grow, d: neck.d + (head0.d - neck.d) * grow };
  // A spherical cap on the top of the torso extends above the shoulder joint. Keep the jaw
  // clear of it along the spine axis, also when the athlete is horizontal in a fall or a dive.
  if (app) {
    const clear = (nfl ? (look.bareHead ? 0.011 : 0.023) : 0.004) * px;
    const ratio = clear / Math.max(1, Math.hypot(neck.x - hipMid.x, neck.y - hipMid.y, neck.d - hipMid.d));
    head.x += (neck.x - hipMid.x) * ratio;
    head.y += (neck.y - hipMid.y) * ratio;
    head.d += (neck.d - hipMid.d) * ratio;
    capsule(b, ox, oy, neck, head, R(0.044), R(0.038), () => SKIN, 3, -0.17);
  }
  head.x = snapCentre(head.x + ox, cols) - ox;
  head.y = snapCentre(head.y + oy, rows) - oy;
  const cp = Math.cos(view.pitch);
  const sp = Math.sin(view.pitch);
  // his up, forward and right, as screen directions (x right, y up, z toward us)
  const fwdW = { x: Math.cos(view.facing), z: Math.sin(view.facing) };
  const fwdS = { x: fwdW.x, y: -fwdW.z * sp, z: fwdW.z * cp };
  const upS = { x: 0, y: cp, z: sp };
  const rightS = { x: -fwdW.z, y: -fwdW.x * sp, z: fwdW.x * cp };
  let top = head.y - hr * 1.3;
  if (app) {
    top = identityHead(b, ox, oy, app, nfl && !look.bareHead, px, head, hr, hw, fwdS, upS, rightS);
  } else if (nfl) {
    const hc: P2 = { x: head.x, y: head.y - hr * 0.1, d: head.d };
    const r = hr * 1.2;
    ball(
      b,
      ox,
      oy,
      hc,
      r,
      (nx, ny, nz) => {
        const f = nx * fwdS.x + ny * fwdS.y + nz * fwdS.z;
        const u = nx * upS.x + ny * upS.y + nz * upS.z;
        const rt = nx * rightS.x + ny * rightS.y + nz * rightS.z;
        // the facemask: bars across the front, low
        if (f > 0.55 && u < 0.25) return MASK;
        // the stripe down the middle of the crown
        if (Math.abs(rt) < 0.17 && u > 0.1 && f < 0.6) return STRIPE;
        return HELMET;
      },
      6
    );
    // the face behind the mask, where it shows (front-on views)
    const faceDepth = fwdS.z;
    if (faceDepth > 0.2) {
      const fx = Math.round(ox + hc.x + fwdS.x * r * 0.55);
      const fy = Math.round(oy + hc.y - fwdS.y * r * 0.55 + r * 0.05);
      for (const [dx, dy] of [
        [0, 0],
        [-1, 0],
        [1, 0],
      ]) {
        const i = (fy + dy) * b.w + fx + dx;
        if (b.slot[i] === MASK) b.slot[i] = SKIN;
      }
    }
  } else {
    const style = look.hair;
    const hc: P2 = head;
    // the hair's volume over the skull (short, headband, locs): a slightly bigger ball behind it, kept
    // to the crown, the sides above the ears and the nape, so the hair sits on the head, not painted on
    const volume = style === 0 || style === 4 || style === 5 ? 1.12 : 0;
    if (volume) {
      const vc: P2 = { x: hc.x - fwdS.x * hr * 0.1, y: hc.y - upS.y * hr * 0.26, d: hc.d + upS.z * hr * 0.26 - fwdS.z * hr * 0.1 - hr * 0.9 };
      ball(
        b,
        ox,
        oy,
        vc,
        hr * volume,
        (nx, ny, nz) => {
          const u = nx * upS.x + ny * upS.y + nz * upS.z;
          const f = nx * fwdS.x + ny * fwdS.y + nz * fwdS.z;
          return u > 0.3 || (f < -0.35 && u > -0.5) ? HAIR : 0;
        },
        7,
        hw * 1.04
      );
    }
    ball(
      b,
      ox,
      oy,
      hc,
      hr,
      (nx, ny, nz) => {
        // where on his head this pixel is: forward, up and to his right (each -1 to 1)
        const f = nx * fwdS.x + ny * fwdS.y + nz * fwdS.z;
        const u = nx * upS.x + ny * upS.y + nz * upS.z;
        const r = nx * rightS.x + ny * rightS.y + nz * rightS.z;
        const ar = Math.abs(r);
        // the face
        if (f > 0.45) {
          if (u > -0.02 && u < 0.26 && ar > 0.1 && ar < 0.56) return EYE;
          if (u >= 0.26 && u < 0.42 && ar > 0.08 && ar < 0.6) return style === 3 ? SKINDARK : HAIR;
          if (f > 0.68 && ar < 0.3 && u > -0.6 && u < -0.38) return SKINDARK;
          if (look.beard && u < -0.32 && ar < 0.78) return HAIR;
        }
        // the ears
        if (ar > 0.8 && Math.abs(u) < 0.24 && f > -0.35 && f < 0.32) return SKINDARK;
        if (style === 3) return SKIN;
        // the hairline: high at the forehead, low at the nape
        const hairline = 0.4 + 0.24 * f;
        const hair = u > hairline || (f < -0.5 && u > -0.3);
        if (style === 4 && !hair && u > hairline - 0.2 && u <= hairline) return BAND;
        if (hair) return style === 1 ? BUZZ : HAIR;
        return SKIN;
      },
      6,
      hw,
      3
    );
    if (style === 2) {
      // a high top: a block of hair on the crown, set behind the skull so the face and hairline stay whole
      const top: P2 = { x: hc.x - fwdS.x * hr * 0.1, y: hc.y - upS.y * hr * 0.7, d: hc.d - hr };
      capsule(b, ox, oy, top, { ...top, y: top.y - hr * 0.45 }, hr * 0.82, hr * 0.8, () => HAIR, 7, 0.1);
    } else if (style === 5) {
      // locs down the back of the head
      const back: P2 = { x: hc.x - fwdS.x * hr * 0.55, y: hc.y + hr * 0.1, d: hc.d - fwdS.z * hr * 0.55 - 0.5 };
      capsule(b, ox, oy, back, { ...back, x: back.x - fwdS.x * hr * 0.2, y: back.y + hr * 0.95 }, hr * 0.62, hr * 0.42, () => HAIR, 7, -0.05);
    }
  }
  if (look.portrait && look.prop) {
    const foot = look.prop.prop === 'strike';
    heldBall(b, ox, oy, view, px, look.prop, P(foot ? 'toeL' : 'handL'), P(foot ? 'toeR' : 'handR'));
  }
  // ---- colors ----
  const pal = palette(look);
  // dark skin on a dark kit: a 1 px lit-side rim on the skin, so his arms don't sink into the jersey
  const rim = luma(rgb(look.skin)) < 95 && (look.portrait || luma(rgb(look.jersey)) < 95);
  const raster = finish(b, pal, ox, oy, P('handL'), P('handR'), Math.round(oy + top), rim);
  if (look.portrait) {
    // Include hair, hands and props. No box scan on live match sprites.
    let x0=W, y0=H, x1=0, y1=0;
    for (let i=0; i<raster.px.length; i++) if (raster.px[i]) {
      const x=i%W, y=Math.floor(i/W);
      x0=Math.min(x0,x); x1=Math.max(x1,x);
      y0=Math.min(y0,y); y1=Math.max(y1,y);
    }
    raster.bounds={left:x0, right:x1+1, top:y0, bottom:y1+1};
  }
  return raster;
}

/** Wave 1 (render cost): palettes by the colours they're made of. A palette is ~18 ramp3 calls with
 * their outline-clearance loops, and every sprite build asked for one; a match has a few dozen looks. */
const PALETTES = new Map<string, RGB[][]>();
function palette(look: Look): RGB[][] {
  const key = [!!look.app, look.skin, look.jersey, look.trim, look.shorts, look.socks, look.shoes, look.hairColor, look.helmet, look.stripe, look.mask, look.pants, look.gloves, look.app?.headC, look.app?.legC, look.app?.armC, look.app?.eyes].join('|');
  let pal = PALETTES.get(key);
  if (!pal) {
    if (PALETTES.size >= 512) PALETTES.clear();
    pal = makePalette(look);
    PALETTES.set(key, pal);
  }
  return pal;
}
function makePalette(look: Look): RGB[][] {
  const skin = rgb(look.skin);
  const jersey = rgb(look.jersey);
  const trim = rgb(look.trim);
  const shorts = rgb(look.shorts);
  const ramps: RGB[][] = Array.from({ length: SLOTS }, () => [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ]);
  const set = (i: number, c: RGB) => (ramps[i] = ramp3(c));
  // skin and hair keep their true base (ramp3's identity rule); kit materials keep clear of the outline
  const own = (i: number, c: RGB) => (ramps[i] = ramp3(c, true));
  own(SKIN, skin);
  if (look.app) {
    // Keep the base intact. A warm bounce light stops deep shadow swallowing eyes
    // and a restrained highlight keeps very light skin distinct from white gear.
    const mid = ramps[SKIN][1];
    ramps[SKIN][0] = mix(mid, [39, 16, 31], 0.32);
    ramps[SKIN][2] = mix(mid, [255, 197, 143], luma(mid) < 125 ? 0.34 : 0.18);
  }
  const glow = mix(ramps[SKIN][2], [255,222,191], luma(skin)<139 ? 0.34 : 0.20);
  ramps[GLOW] = [ramps[SKIN][1], glow, glow];
  const reflected = mix(skin, [255, 181, 132], luma(skin) < 130 ? 0.20 : 0.13);
  ramps[WARM] = [skin, reflected, ramps[SKIN][2]];
  ramps[SCLERA] = [[158, 148, 152], [212, 200, 196], [239, 228, 211]];
  ramps[IRIS] = [[37, 23, 23], [74, 47, 36], [95, 65, 46]];
  ramps[LEATHER] = [[93,40,27], [164,73,41], [228,138,81]];
  ramps[PANEL] = [[127,149,177], [213,231,243], [255,255,255]];
  ramps[PEBBLE] = [[160,45,14], [243,106,28], [255,177,72]];
  set(LACE, [255,243,221]);
  set(SEAM, [74,35,28]);
  set(JERSEY, jersey);
  set(TRIM, trim);
  set(SHORTS, shorts);
  if (look.app) {
    // On saturated team colors a 14 point HSL shift washed reds to pink.
    // Keep the kit hue through a tighter highlight and cooler fabric shadow.
    const cloth=(slot:number, color:RGB) => {
      const base = ramps[slot][1];
      if (luma(color)>184 || luma(color)<34) return;
      ramps[slot][2]=mix(base,[255,236,222],.135);
      ramps[slot][0]=mix(base,[16,15,38],.36);
    };
    cloth(JERSEY,jersey);
    cloth(SHORTS,shorts);
  }
  set(SOCK, rgb(look.socks));
  set(SHOE, rgb(look.shoes));
  set(SOLE, [240, 240, 240]);
  own(HAIR, rgb(look.hairColor));
  set(HELMET, rgb(look.helmet ?? look.jersey));
  set(STRIPE, rgb(look.stripe ?? look.trim));
  set(MASK, rgb(look.mask ?? '#9aa0a6'));
  if (look.app && look.helmet) {
    const bar = mix(rgb(look.mask ?? '#9aa0a6'), [32, 40, 62], 0.45);
    ramps[MASK] = [mix(bar, [6, 11, 23], 0.65), bar, mix(bar, [189, 209, 224], 0.6)];
  }
  set(PANTS, rgb(look.pants ?? '#e8e8e8'));
  const app = look.app;
  set(BAND, app ? rgb(accentHex(app.headC ?? 'white', look)) : trim);
  set(LEG, rgb(accentHex(app?.legC ?? 'black', look)));
  set(SLEEVE, rgb(accentHex(app?.armC ?? 'white', look)));
  set(LINER, [25, 24, 38]);
  set(GLASS, app?.eyes === 'visor-tint' ? [43, 87, 132] : app?.eyes === 'visor-dark' ? [24, 30, 48] : [138, 193, 202]);
  set(FLASH, [210, 246, 252]);
  set(GLOVE, rgb(look.gloves ?? look.skin));
  // the nose and the ears: the skin's own shadow tone, so skin stays three tones
  const sk = ramps[SKIN];
  ramps[SKINDARK] = [sk[0], sk[0], sk[0]];
  own(BUZZ, mix(rgb(look.hairColor), skin, 0.26));
  // the number: the trim color if it reads on the jersey, else black or white
  const num = app && Math.abs(luma(trim) - luma(jersey)) < 83
    ? (luma(jersey) < 149 ? [255, 255, 255] as RGB : [19, 21, 31] as RGB)
    : onColor(jersey, [trim, [255, 255, 255], [20, 20, 24]]);
  // the number is a marking inside the jersey, not an edge: a black number stays black
  ramps[NUM] = ramp3(num, true);
  const line = app ? mix(luma(num) > 135 ? [17, 17, 29] : [255, 255, 255], jersey, 0.32) : onColor(num, [shorts, trim, [20, 20, 24]]);
  ramps[NUMLINE] = [line, line, line];
  const lip = mix(skin, [128, 44, 45], 0.42);
  own(LIP,lip);
  const brow = mix(rgb(look.hairColor), [21, 13, 11], 0.67);
  ramps[BROW]=[brow,brow,brow];
  const eye: RGB = app ? [18, 13, 20] : [28, 18, 22];
  ramps[EYE] = [eye, eye, eye];
  return ramps;
}

function finish(b: Buf, pal: RGB[][], ox: number, oy: number, hl: P2, hr: P2, top: number, rim: boolean): Raster {
  const { w, h, slot, tone, depth, part } = b;
  // the lit-side rim (dark skin on a dark kit): skin with nothing above or to the left of it takes
  // the skin's highlight, the side the light comes from
  const rimmed: number[] = [];
  if (rim)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (slot[i] === SKIN && (x === 0 || !slot[i - 1] || y === 0 || !slot[i - w])) rimmed.push(i);
      }
  // the colours packed once per slot: its three tones
  const pack = (c: RGB) => (255 << 24) | (c[2] << 16) | (c[1] << 8) | c[0];
  const col = pal.map((tones) => (tones ? tones.map(pack) : [0, 0, 0]));
  const line = pack(OUTLINE) >>> 0;
  // hair volume and the head are one shape: no line between them
  const grp = (p: number) => (p === 7 ? 6 : p);
  const out = new Uint32Array(w * h);
  const T = 1.6;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const s = slot[i];
      if (s) {
        // the grid's own edge: a figure cut off there still gets its outline (in place of the pixel)
        if (x === 0 || y === 0 || x === w - 1 || y === h - 1) {
          out[i] = line;
          continue;
        }
        // an inner separation where a nearer part overlaps this farther one: this part's shadow tone
        const d = depth[i] + T;
        const pi = grp(part[i]);
        let k = i + 1;
        let edge = slot[k] !== 0 && grp(part[k]) !== pi && depth[k] > d;
        k = i - 1;
        if (!edge) edge = slot[k] !== 0 && grp(part[k]) !== pi && depth[k] > d;
        k = i + w;
        if (!edge) edge = slot[k] !== 0 && grp(part[k]) !== pi && depth[k] > d;
        k = i - w;
        if (!edge) edge = slot[k] !== 0 && grp(part[k]) !== pi && depth[k] > d;
        out[i] = col[s][edge ? 0 : tone[i]];
        continue;
      }
      // the outline: one art pixel of #14121c around the whole figure (V2 C.1.3)
      const r = x + 1 < w && slot[i + 1],
        l = x > 0 && slot[i - 1],
        dn = y + 1 < h && slot[i + w],
        upk = y > 0 && slot[i - w];
      if (!(r || l || dn || upk)) continue;
      if (r && l && dn && upk) {
        // a pinhole inside the figure (between an arm and the body) is an inner separation, not
        // outline: the farthest neighbour's shadow tone
        let k = i + 1;
        for (const q of [i - 1, i + w, i - w]) if (depth[q] < depth[k]) k = q;
        out[i] = col[slot[k]][0];
      } else out[i] = line;
    }
  // the rim wins over the inner separations
  for (const i of rimmed) out[i] = col[SKIN][2];
  // no dithering (V2: none below 56 art px, and the shading never needs it above): a 2x2 checkerboard
  // of two tones of one material, which a curved surface can fall into by chance, takes one tone
  // (a fix can make a new checkerboard in a window already passed, so until none is left)
  const keep = new Set(rimmed);
  for (let pass = 0, changed = true; changed && pass < 8; pass++) {
    changed = false;
    for (let y = 0; y + 1 < h; y++)
      for (let x = 0; x + 1 < w; x++) {
        const i = y * w + x;
        const s = slot[i];
        if (!s || slot[i + 1] !== s || slot[i + w] !== s || slot[i + w + 1] !== s) continue;
        if (out[i] !== out[i + w + 1] || out[i + 1] !== out[i + w] || out[i] === out[i + 1]) continue;
        for (const [k, from] of [[i + 1, i], [i + w, i], [i, i + 1], [i + w + 1, i + 1]])
          if (!keep.has(k)) {
            out[k] = out[from];
            changed = true;
            break;
          }
      }
  }
  // an outline pixel boxed in on all four sides (a concave corner, a gap two pixels wide between a limb
  // and the body) reads as a black line inside the figure, and doubles the outline at corners: it
  // takes the farthest body neighbour's shadow tone, so corners turn on the diagonal
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (out[i] !== line || slot[i] || !out[i - 1] || !out[i + 1] || !out[i - w] || !out[i + w]) continue;
      let k = -1;
      for (const q of [i - 1, i + 1, i - w, i + w, i - w - 1, i - w + 1, i + w - 1, i + w + 1]) if (slot[q] && (k < 0 || depth[q] < depth[k])) k = q;
      if (k >= 0) out[i] = col[slot[k]][0];
    }
  return { w, h, px: out, ax: ox, ay: oy, handL: { x: ox + hl.x, y: oy + hl.y }, handR: { x: ox + hr.x, y: oy + hr.y }, top, slot, part };
}

/**
 * The arms set out from the spine so they hang outside the drawn torso (a heavy man's torso is wider
 * than his rig's shoulders): each arm moves sideways along the shoulder line, whole, so no bone
 * changes length. `reach` is the wanted distance from the spine to each shoulder, a share of height.
 */
function armsOut(j: Joints, reach: number): Joints {
  const dx = j.shR.x - j.shL.x,
    dy = j.shR.y - j.shL.y,
    dz = j.shR.z - j.shL.z;
  const span = Math.hypot(dx, dy, dz);
  const push = reach - span / 2;
  if (push <= 1e-4 || span < 1e-6) return j;
  const u = { x: (dx / span) * push, y: (dy / span) * push, z: (dz / span) * push };
  const move = (q: V3, k: number): V3 => ({ x: q.x + u.x * k, y: q.y + u.y * k, z: q.z + u.z * k });
  return { ...j, shL: move(j.shL, -1), elL: move(j.elL, -1), wrL: move(j.wrL, -1), handL: move(j.handL, -1), shR: move(j.shR, 1), elR: move(j.elR, 1), wrR: move(j.wrR, 1), handR: move(j.handR, 1) };
}

/** A raster on a canvas of its own size. */
export function toSprite(r: Raster): Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = r.w;
  canvas.height = r.h;
  // (a phone out of canvas memory hands back no context: the sprite stays blank, and the caller
  // is told so it can let go of old drawings)
  const g = canvas.getContext('2d');
  if (!g) throw new CanvasOut();
  g.putImageData(new ImageData(new Uint8ClampedArray(r.px.buffer), r.w, r.h), 0, 0);
  return { canvas, ax: r.ax, ay: r.ay, handL: r.handL, handR: r.handR, top: r.top, bounds: r.bounds };
}

/** The neutral default skin and hair, for any player without a curated look (never a guess from a name, team or nationality). */
export const DEFAULT_SKIN = '#a8714f';
export const DEFAULT_HAIR = '#1d1612';

/** A steady hair style per player, from his id. */
function hash(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return Math.abs(h);
}

export function hairFor(id: string): number {
  const styles = [0, 0, 0, 1, 1, 2, 3, 4, 5, 0, 1];
  return styles[hash(id) % styles.length];
}

/** about one in four players gets a beard, steady per player */
export function beardFor(id: string): boolean {
  return (hash(id + ':b') % 4) === 0;
}

export type { Joints, Pose, View };

// Codex (OpenAI), Astra. The head is built in the same camera and depth buffer as the
// athlete. Read the surface in local coordinates so a fringe stays above the face, a
// visor turns away and a braid passes behind the far shoulder as the athlete rotates.
import type { Appearance } from './appearance';
import { lodFacial, lodHair } from './appearance';
import { ball, capsule, type Buf } from './raster';
import type { P2, V3 } from './rig';

export const SKIN = 1, JERSEY = 2, TRIM = 3, SHORTS = 4, SOCK = 5, SHOE = 6,
  HAIR = 7, HELMET = 8, MASK = 9, PANTS = 10, EYE = 11, NUM = 12, NUMLINE = 13,
  STRIPE = 14, BAND = 15, SOLE = 16, SKINDARK = 17, BUZZ = 18, GLOVE = 19,
  SLEEVE = 20, LEG = 21, GLASS = 22, FLASH = 23, LINER = 24, LIP = 25, BROW = 26,
  LEATHER = 27, PANEL = 28, PEBBLE = 29, LACE = 30, SEAM = 31, GLOW = 32, SLOTS = 33;

export function identityHead(b: Buf, ox: number, oy: number, app: Appearance, helmet: boolean,
  px: number, head: P2, radius: number, hw: number, forward: V3, up: V3, right: V3): number {
  const r = radius * (helmet ? 1.21 : 1);
  const point = (f: number, u: number, t: number): P2 => ({
    x: head.x + r * (f * forward.x + u * up.x + t * right.x),
    y: head.y - r * (f * forward.y + u * up.y + t * right.y + (helmet ? 0.09 : 0)),
    d: head.d + r * (f * forward.z + u * up.z + t * right.z),
  });
  const c = point(0, 0, 0);
  const fine = r >= 5;
  const square = app.face === 'square', lean = app.face === 'long';
  const soft = app.face === 'round', taper = app.face === 'taper';
  const width = hw * (lean ? 0.839 : square ? 0.947 : soft ? 0.978 : 0.916);
  const jaw = square ? 0.17 : soft ? 0.03 : taper ? -0.115 : lean ? 0.005 : -0.063;
  const style = lodHair(app.hair, px);
  const browStyle = app.brow ?? (soft ? 'arched' : square ? 'flat' : lean ? 'calm' : 'sharp');
  const crest = app.crest;
  const hair = style === 'long' ? 'locs-long' : style === 'cap' ? 'short' : style === 'tall' ? 'afro' : style === 'none' ? 'bald' : style;
  const facial = lodFacial(app.facial, px);
  const band = app.head === 'band' || hair === 'band-bound';
  const comb = hair === 'cornrows' || hair === 'braids';
  const puff = (f: number, u: number, t: number, size: number, sx = 1) =>
    ball(b, ox, oy, point(f, u, t), r * size, () => HAIR, 7, sx);
  const strand = (t: number, length: number, width: number, sway: number) => {
    const root = point(-0.66, 0.16, t);
    const end = point(-0.92, -length, t + sway);
    capsule(b, ox, oy, root, end, r * width, r * width * 0.65, () => HAIR, 7, -0.16);
  };
  if (helmet) {
    if (app.helmetHair && app.helmetHair !== 'none') {
      // A projecting tail and separate strands also read from a high camera.
      if (app.helmetHair === 'locs') {
        capsule(b, ox, oy, point(-0.85, -0.25, 0), point(-1.26, -1.74, 0.15), r * 0.48, r * 0.19, () => HAIR, 7);
      }
      for (let i = -2; i <= 2; i++) strand(i * 0.29, (app.helmetHair === 'locs' ? 1.39 : 0.94) - Math.abs(i) * 0.09, app.helmetHair === 'flow' ? 0.32 : 0.22, i * 0.07);
    }
    // Shell, ear holes, chin cup, eye slit and cut-out grill. Even distant players
    // retain a bright stripe against the dark opening instead of a solid grey mask.
    ball(b, ox, oy, c, r, (x, y, z) => {
      const f = x * forward.x + y * forward.y + z * forward.z;
      const u = x * up.x + y * up.y + z * up.z;
      const t = x * right.x + y * right.y + z * right.z;
      const a = Math.abs(t);
      if (f > 0.49 && u < 0.39) {
        if (u < -0.66) return SOLE;
        if (u < -0.13) return u > -0.23 || (u < -0.51 && u > -0.61) || (a > 0.46 && a < 0.56) ? MASK : SKINDARK;
        if (u > 0.28) return LINER;
        if (app.eyes === 'visor-dark' || app.eyes === 'visor-tint')
          return (t + u * 0.72 > 0.32 && t + u * 0.72 < 0.46) || u > 0.19 ? FLASH : GLASS;
        if (a < 0.095 || a > (lean ? 0.53 : 0.65)) return SKINDARK;
        if (fine && u > 0.14 && u < 0.22 && a > 0.13) return HAIR;
        if (fine && u <= -0.05 && a > 0.28) return app.eyes === 'visor-clear' ? FLASH : LINER;
        return u > -0.04 && u < 0.14 ? EYE : app.eyes === 'visor-clear' ? GLASS : SKIN;
      }
      if (a < 0.145 && u > -0.44) return STRIPE;
      if (a > 0.16 && a < 0.225 && u > 0.26 && fine) return SOLE;
      if (a > 0.94 && u < 0.01 && Math.abs(f) < 0.14) return LINER;
      if (fine && f > 0.29 && f < 0.51 && u < -0.1) return SOLE;
      if (fine && u > 0.65 && u < 0.76 && f > 0.2 && t > 0.16) return FLASH;
      return HELMET;
    }, 6, hw, 3);
    if (fine && app.helmetHair === 'curly') {
      for (let i = -1; i <= 1; i++) puff(0.8, 0.31 - Math.abs(i) * 0.045, 0.38 * i, 0.16);
    }
    // A projecting bar reads in profile, where the front opening is hidden.
    if (r >= 3.4) {
      const cage = point(1.08, -0.34, 0);
      for (const side of [-1, 1]) {
        const end = point(0.42, -0.16, 0.84 * side);
        const w = Math.max(0.53, r * 0.073);
        capsule(b, ox, oy, end, cage, w, w, () => MASK, 6);
      }
    }
    return c.y - r;
  }

  let crown = 1;
  if (fine && crest && hair !== 'bald') {
    if (crest === 'swept' || crest === 'quiff' || crest === 'part') {
      // Three locks at different heights turn with the hairline and cover the fringe.
      const q = crest === 'quiff';
      const y = q ? 0.94 : 0.72;
      puff(0.43, y, -0.02, 0.43, 1.51);
      puff(0.49, y - 0.095, -0.46, 0.318, 1.09);
      puff(0.41, y - 0.155, 0.46, 0.27, 1.06);
      crown = y + 0.44;
    } else if (crest === 'tied' || crest === 'bun') {
      puff(-0.79, 0.68, 0, 0.49);
      if (crest === 'tied') strand(0,0.87,0.29,0.12);
    } else if (crest === 'wave' || crest === 'locks') {
      for (let i=-2; i<=2; i++) {
        const u = 0.706 - i*i*0.066;
        puff(0.6, u, i * 0.306, crest === 'wave' ? 0.24 : 0.28);
        if (crest === 'locks') {
          capsule(b,ox,oy,point(0.67,u,i*0.306),point(0.78,u-0.26,0.34*i),r*0.124,r*0.082,()=>HAIR,7);
        }
      }
    } else {
      puff(0.37, 0.72, 0, 0.42, 1.65);
    }
  }
  switch (hair) {
    case 'afro':
    case 'afro-big':
    case 'curly-top': {
      const size = hair === 'curly-top' ? 0.91 : hair === 'afro-big' ? 1.32 : 1.1;
      crown = 0.48 + size;
      puff(-0.45, 0.48, 0, size, 1.05);
      for (let i = -2; i <= 2; i++) {
        const a = i * 0.62;
        puff(0, 0.5 + size * 0.64 * Math.cos(a), size * 0.78 * Math.sin(a), size * (i % 2 ? 0.42 : 0.38));
      }
      break;
    }
    case 'hightop':
      crown = 1.68;
      capsule(b, ox, oy, point(-0.22, 1, -0.34), point(-0.22, 1, 0.34), 0.68 * r, 0.68 * r, () => HAIR, 7);
      break;
    case 'mohawk':
      crown = 1.49;
      for (let i = -2; i <= 1; i++) puff(i * 0.43, 1.09 - 0.12 * i * i, 0, 0.4, 0.74);
      break;
    case 'bun':
    case 'ponytail':
      crown = hair === 'bun' ? 1.35 : 1.03;
      puff(-0.76, 0.84, 0, hair === 'bun' ? 0.5 : 0.29);
      if (hair === 'ponytail') strand(0, 1.14, 0.34, -0.14);
      break;
    case 'locs-short':
    case 'locs-long':
    case 'braids':
    case 'flow':
    case 'band-bound': {
      const long = hair === 'locs-long' || hair === 'braids' || hair === 'band-bound';
      crown = 1.22;
      puff(-0.28, 0.36, 0, 0.86, 1.15);
      if (crest !== 'bun') for (let i = -2; i <= 2; i++) strand(i * 0.36, (long ? 1.44 : 0.81) - 0.14 * Math.abs(i) + (i % 2) * 0.1, hair === 'flow' ? 0.32 : 0.215, i * 0.085);
      break;
    }
    case 'short':
    case 'fade':
      crown = Math.max(crown,hair === 'short' ? 1.17 : 1.11);
      puff(-0.14, 0.45, 0, hair === 'short' ? 0.72 : 0.661, 1.24);
      break;
  }

  if (fine) {
    for (const t of [-1, 1]) {
      ball(b, ox, oy, point(-0.08, -0.071, width * t * 0.97), r * 0.17,
        (_x, y, z) => z > 0.79 && y > -0.34 ? SKINDARK : SKIN, 6, 0.61);
    }
  }
  if (facial === 'long' && r >= 3) {
    capsule(b, ox, oy, point(0.48, -0.57, 0), point(0.45, -1.13, 0), r * 0.63, r * 0.34, () => HAIR, 7);
  }
  ball(b, ox, oy, c, r, (x, y, z) => {
    const f = x * forward.x + y * forward.y + z * forward.z;
    const u = x * up.x + y * up.y + z * up.z;
    const t = x * right.x + y * right.y + z * right.z;
    const a = Math.abs(t);
    if (band && u > 0.31 + 0.04 * f && u <= (r < 4 ? 0.75 : 0.64)) return BAND;
    if ((app.head === 'wrap' || app.head === 'skullcap') && u > 0.17 + f * 0.28) return BAND;
    if (app.eyes === 'goggles' && u > -0.16 && u < 0.26) {
      if (f < 0.48) return Math.abs(u) < 0.09 ? LINER : SKIN;
      if (u < -0.045 || u > 0.15 || a < 0.1 || a > 0.64) return EYE;
      return a > 0.39 ? FLASH : GLASS;
    }
    if (f > 0.42) {
      const sharp = browStyle === 'sharp', arch = browStyle === 'arched';
      const level = browStyle === 'high' ? 0.305 : browStyle === 'calm' ? 0.267 : arch ? 0.244 : 0.233;
      const brow = level + (sharp ? 0.146*(a-0.31) : arch ? 0.039-0.35*Math.abs(a-0.41) : 0.028*(a-0.36));
      const spread = soft ? 0.56 : lean ? 0.532 : 0.552;
      if (u >= brow && u < brow + (square ? 0.123 : 0.105) && (a > 0.125 || browStyle === 'bridge') && a < 0.59) return BROW;
      const lid = (sharp ? 0.145 : arch ? 0.149 : 0.158) - Math.abs(a-0.36)*0.193 + (sharp ? (a-0.36)*0.14 : 0);
      const low = fine ? (soft ? -0.098 : lean ? -0.068 : -0.079) + 0.26*Math.abs(a-0.36) : -0.14;
      if (u > low && u < lid && a > 0.136 && a < spread) {
        if (fine && u > lid-0.049) return BROW;
        if (fine && (a > spread-0.105 || a < 0.215)) return SOLE;
        if (r >= 9 && u > -0.008 && u < 0.095 && Math.abs(t-(t>0?0.365:-0.28)) < 0.045) return FLASH;
        return EYE;
      }
      const nose = square || soft ? 0.151 : 0.123;
      if (a < nose && u < -0.123 && u > (lean ? -0.309 : -0.278)) return t < -0.02 ? SKINDARK : r>=9 ? GLOW : SKIN;
      if (fine && u < -0.247 && u > -0.328 && a > 0.064 && a < nose+0.03) return SKINDARK;
      // A narrow lit cheekbone on the near side, and a forehead glint on
      // the hairless crown. Preserve the swatch over most of the surface.
      if (r>=9) {
        const sun = -x*0.5 + y*0.62 + z*0.6;
        if (hair==='bald' && sun>0.962 && u>0.39 && u<0.81) return GLOW;
        if (a>0.385 && a<0.665 && u<-0.115 && u>-0.19-0.06*(1-a) && sun>0.56) return GLOW;
        if (u < -0.077 && u > -0.154 && a>0.25 && a<0.51) return SKINDARK;
      }
      if (app.mouthguard && u < -0.427 && u > -0.604 && t > -0.16 && t < 0.43) return SOLE;
      if (facial !== 'none' && facial !== 'chinstrap' && u < -0.326-a*0.25 && u > -0.446-a*0.206 && a < (facial === 'mustache' ? 0.33 : 0.371)) return facial === 'stubble' ? SKINDARK : HAIR;
      const mouth = -0.538 + (browStyle === 'calm' || arch ? 0.24*a : 0.056*a);
      if (a < (soft || square ? 0.3 : 0.251)) {
        if (u < mouth+0.028 && u >= mouth-0.044) return BROW;
        if (fine && a < 0.196 && u < mouth-0.044 && u >= mouth-0.115) return LIP;
      }
    }
    if (a > 0.81 && Math.abs(u) < 0.21 && f > -0.37 && f < 0.3) return SKINDARK;
    if (f > -0.19 && u < -0.25) {
      if (facial === 'goatee' && a < 0.309 && u < -0.67) return HAIR;
      if ((facial === 'full' || facial === 'long') && u < -0.694 + a * 0.695) return HAIR;
      if (facial === 'chinstrap' && u < -0.83 + a * 0.54) return HAIR;
      if ((facial === 'stubble' || facial === 'short') && u < -0.76 + a * 0.42) return facial === 'stubble' ? SKINDARK : BUZZ;
    }
    const hairline = (crest === 'part' ? -0.12*t : crest === 'crop' ? -0.081 : 0) + (hair === 'receding' ? 0.6 : hair === 'fade' ? 0.18 : 0.245) + f * 0.34 +
      0.065 * a + (lean ? 0.06 : 0) - (a > 0.64 && u > 0.03 ? 0.18 : 0);
    if (app.hair === 'cornrows' && f > 0.1 && u >= hairline && fine && Math.abs(t) > 0.72) return HAIR;
    if (hair !== 'bald' && (u >= hairline || (f < -0.46 && u > -0.41))) {
      if (comb && fine && Math.round((t + 1) * 8) % 3 === 1) return SKINDARK;
      if (hair === 'mohawk' && a > 0.35) return BUZZ;
      return hair === 'buzz' || hair === 'receding' || (hair === 'fade' && u < 0.49) ? BUZZ : HAIR;
    }
    return SKIN;
  }, 6, width, 3, jaw);
  return c.y - crown * r;
}

// Perfect Season · Astra. Original arenas by Codex (OpenAI).
// All geometry is in real court/field units. Sample the wood, turf, signage and
// seating once per venue. Paint the fine rules in screen space (markings.ts),
// so a small phone never loses a hash or an entire free throw line to a mip.
import { hex, luma, mix, rgb } from './color';
import type { CourtTheme } from './court';
import type { FieldTheme } from './field';
import type { PitchTheme } from './pitch';

type C = CanvasRenderingContext2D;
type Fill = string | CanvasGradient | CanvasPattern;
const ink = '#091222';
const white = '#f5faff';
const TAU = Math.PI * 2;
const tint = (a: string, b: string, k: number) => hex(mix(rgb(a), rgb(b), k));
const contrast = (c: string) => (luma(rgb(c)) > 163 ? ink : white);

function paper(w: number, h: number) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return canvas.getContext('2d', { willReadFrequently: true })!;
}

function stage(x0: number, y0: number, w: number, h: number, k: number) {
  const c = paper(w * k, h * k);
  c.setTransform(k, 0, 0, -k, -x0 * k, y0 * k);
  c.fillStyle = ink;
  c.fillRect(x0, y0 - h, w, h);
  return c;
}

function grad(c: C, x: number, y: number, ex: number, ey: number, ...colors: string[]) {
  const g = c.createLinearGradient(x, y, ex, ey);
  for (let i = 0; i < colors.length; i++) g.addColorStop(i / (colors.length - 1), colors[i]);
  return g;
}

function rect(c: C, color: Fill, x: number, y: number, w: number, h: number) {
  c.fillStyle = color;
  c.fillRect(x, y, w, h);
}

function spot(c: C, x: number, y: number, w: number, h: number, color: string) {
  c.save();
  c.translate(x, y);
  c.scale(w, h);
  const g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
  g.addColorStop(0, color);
  g.addColorStop(1, color.slice(0, 7) + '00');
  rect(c, g, -1, -1, 2, 2);
  c.restore();
}

function ring(c: C, x: number, y: number, r: number, color: Fill, line = 0) {
  c.beginPath();
  c.arc(x, y, r, 0, TAU);
  if (line) {
    c.lineWidth = line;
    c.strokeStyle = color;
    c.stroke();
  } else {
    c.fillStyle = color;
    c.fill();
  }
}

/** The scenery is reproducible. Never advance gameplay entropy. */
function roller(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function type(
  c: C,
  label: string,
  x: number,
  y: number,
  h: number,
  w: number,
  color: string,
  opts: { angle?: number; edge?: string; lean?: boolean; stretch?: boolean } = {}
) {
  if (!label) return;
  c.save();
  c.translate(x, y);
  c.rotate(opts.angle || 0);
  c.scale(1, -1);
  if (opts.lean) c.transform(1, 0, -0.16, 1, 0, 0);
  // A large font keeps fractional court units independent of font hinting.
  c.font = '900 100px Archivo, Arial, sans-serif';
  const t = label.toUpperCase();
  const m = c.measureText(t);
  const width = Math.max(m.width, 1);
  const height = m.actualBoundingBoxAscent || 72;
  const yScale = h / height;
  c.scale(opts.stretch ? w / width : Math.min(yScale, w / width), yScale);
  c.textAlign = 'center';
  c.textBaseline = 'alphabetic';
  if (opts.edge) {
    c.lineWidth = 6;
    c.lineJoin = 'round';
    c.strokeStyle = opts.edge;
    c.strokeText(t, 0, height / 2);
  }
  c.fillStyle = color;
  c.fillText(t, 0, height / 2);
  c.restore();
}

function rosette(c: C, cx: number, cy: number, r: number, team: string, trim: string, abbr = 'PS') {
  c.save();
  c.translate(cx, cy);
  c.scale(r, r);
  const base = tint(team, ink, 0.25);
  const accent = luma(rgb(trim)) < 95 ? tint(trim, white, 0.4) : trim;
  ring(c, 0, 0, 1, base);
  ring(c, 0, 0, 0.97, accent, 0.02);
  ring(c, 0, 0, 0.87, white, 0.016);
  ring(c, 0, 0, 0.844, grad(c, -0.7, 0.7, 0.3, -0.9, team, base, ink));
  for (let i = 0; i < 60; i++) {
    c.save();
    c.rotate((TAU * i) / 60);
    rect(c, i % 5 ? '#ffffff55' : white, -0.011, 0.9, 0.022, i % 5 ? 0.018 : 0.04);
    c.restore();
  }
  // Three inlaid fins. The local team wordmark is original typesetting.
  for (let i = -1; i <= 1; i++) {
    c.save();
    c.translate(i * 0.23, 0);
    c.transform(1, 0, 0.24, 1, 0, 0);
    rect(c, accent, -0.08, 0.33, 0.16, 0.35 - 0.09 * Math.abs(i));
    c.restore();
  }
  type(c, abbr, 0, 0.01, 0.49, 1.5, '#ffffff', { edge: ink, lean: true, stretch: true });
  type(c, 'P E R F E C T', 0, -0.4, 0.12, 1, white);
  type(c, 'S E A S O N', 0, -0.58, 0.12, 0.88, accent);
  c.restore();
}

function grain(c: C, k: number, x: number, y: number, w: number, h: number, wood = false) {
  const noise = paper(144, 144);
  const p = noise.createImageData(144, 144);
  const n = roller(2546);
  for (let i = 0; i < p.data.length; i += 4) {
    const b = n() < 0.54 ? 0 : 255;
    p.data[i] = p.data[i + 1] = p.data[i + 2] = b;
    p.data[i + 3] = (wood ? 9 : 16) * n();
  }
  noise.putImageData(p, 0, 0);
  c.save();
  c.translate(x, y);
  c.scale(1 / k, 1 / k);
  rect(c, c.createPattern(noise.canvas, 'repeat')!, 0, 0, w * k, h * k);
  c.restore();
  noise.canvas.width = noise.canvas.height = 1;
}

/** Rows of spectators beyond either touchline. Each section has a lit stair. */
function terrace(c: C, x: number, y: number, w: number, h: number, home: string, away: string, step: number) {
  c.save();
  c.translate(x, y);
  c.beginPath();
  c.rect(0, 0, w, h);
  c.clip();
  const rand = roller(71101);
  const colors = [home, home, home, away, '#79849d', '#537499', '#495473', '#c4d5ec', '#292e45', '#222d49', '#324263'];
  const faces = ['#88634e', '#c39980', '#745752', '#7c6a5e', '#956450'];
  const per = 18;
  const span = per * step;
  const depth = step * 0.89;
  rect(c, '#090d1c', 0, 0, w, h);
  for (let row = Math.ceil(h / depth); row >= 0; row--) {
    const yy = depth * row;
    const near = step > 1.1;
    rect(c, '#12192b', 0, yy, w, 0.85 * depth);
    rect(c, '#233049', 0, yy + 0.16 * depth, w, depth * 0.08);
    for (let col = -1; col < w / step + 1; col++) {
      const xx = step * (col + (row % 2 ? 0.45 : 0.1));
      const aisle = col % per;
      if (aisle === 0 || aisle === 1) continue;
      if (rand() > 0.958) continue;
      const xp = xx + step * (0.38 + rand() * 0.18);
      const yp = yy + depth * (0.58 + rand() * 0.33);
      const tint = colors[Math.floor(rand() * colors.length)];
      const flesh = faces[Math.floor(rand() * faces.length)];
      c.globalAlpha = Math.min(1, (0.5 + 0.44 * rand()) * (1 - (0.23 * yy) / h));
      rect(c, '#111522', xp - step * 0.455, yy, step * 0.9, depth * 0.91);
      if (near) {
        // Faces, collars and sleeves are silhouettes at match scale. A slightly
        // uneven shoulder line avoids a tiled pattern in a wide crowd shot.
        const r = step * (0.133 + rand() * 0.039);
        c.fillStyle = tint;
        c.beginPath();
        c.moveTo(xp - 0.43 * step, yy + 0.07 * depth);
        c.quadraticCurveTo(xp - 0.43 * step, yp + 0.1 * depth, xp, yp + 0.03 * depth);
        c.quadraticCurveTo(xp + 0.5 * step, yp + 0.04 * depth, xp + 0.37 * step, yy + 0.06 * depth);
        c.closePath();
        c.fill();
        ring(c, xp, yp + 0.02 * depth, r * 1.06, '#182230');
        ring(c, xp, yp + 0.14 * depth, r * 1.13, '#10111b');
        ring(c, xp - 0.01 * step, yp + 0.1 * depth, r, flesh);
        ring(c, xp + 0.02 * step, yp + 0.19 * depth, r * 0.75, '#0b111b');
        rect(c, '#08123140', xp - step * 0.39, yy + depth * 0.07, step * 0.78, depth * 0.21);
      } else {
        rect(c, tint, xp - step * 0.34, yy + depth * 0.17, step * 0.68, yp - yy - depth * 0.09);
        rect(c, tint, xp - step * 0.418, yy + depth * 0.3, step * 0.83, depth * 0.35);
        rect(c, '#0710254d', xp - step * 0.34, yy + depth * 0.16, step * 0.18, depth * 0.5);
        rect(c, flesh, xp - step * 0.175, yp, step * 0.35, depth * 0.28);
        rect(c, '#12131e', xp - step * 0.2, yp + depth * 0.23, step * 0.4, depth * 0.16);
      }
      if (rand() < 0.11) rect(c, '#e5eaff88', xp - step * 0.29, yp - depth * 0.31, step * 0.56, depth * 0.12);
      if (rand() < 0.14) rect(c, rand() < 0.5 ? home : away, xp - step * 0.23, yp + depth * 0.2, step * 0.46, depth * 0.13);
      if (rand() < 0.1) {
        rect(c, tint, xp - step * 0.47, yp - depth * 0.1, step * 0.13, depth * 0.55);
        rect(c, tint, xp + step * 0.34, yp - depth * 0.1, step * 0.13, depth * 0.55);
      }
    }
    c.globalAlpha = 1;
  }
  for (let i = 0; i < w; i += span) {
    rect(c, '#182036', i, 0, step * 2.2, h);
    for (let yy = 0.2; yy < h; yy += depth * 0.53) rect(c, '#576071', i + 0.12 * step, yy, step * 1.93, depth * 0.106);
    for (let yy = 0.2; yy < h; yy += depth * 2) rect(c, '#eece8a', i + 0.1 * step, yy, step * 0.28, depth * 0.11);
    rect(c, '#9bacb359', i + step, 0, step * 0.1, h);
  }
  rect(c, grad(c, 0, 0, 0, h, '#0a122b46', '#1019334a', '#061127be'), 0, 0, w, h);
  c.restore();
}

function ribbon(c: C, x: number, y: number, w: number, h: number, home: string, trim: string, unit: number) {
  const band = tint(home, ink, 0.58);
  c.save();
  c.beginPath();
  c.rect(x, y, w, h);
  c.clip();
  rect(c, grad(c, 0, y, 0, y + h, ink, band, band, ink), x, y, w, h);
  const color = tint(trim, white, 0.45);
  for (let i = x; i < x + w; i += unit) {
    if (Math.round((i - x) / unit) % 2 === 1) {
      for (let a = 0; a < 11; a++) {
        const left = i + unit * (0.183 + 0.071 * a);
        rect(c, a < 2 ? color : '#ffffff25', left, y + h * 0.29, unit * 0.047, h * 0.44);
      }
    } else
      type(c, 'PERFECT SEASON', i + unit * 0.54, y + h * 0.53, h * 0.41, unit * 0.67, '#c1d3df', {
        lean: true,
        stretch: true,
      });
    for (let j = 0; j < 3; j++) {
      const xx = i + unit * (0.035 * j + 0.063);
      c.save();
      c.transform(1, 0, 0.46, 1, xx - 0.46 * y, y);
      rect(c, j === 1 ? white : color, -h * 0.24, h * 0.2, unit * 0.023, h * 0.57);
      c.restore();
    }
    rect(c, '#00000073', i, y, 0.06, h);
  }
  rect(c, color, x, y + h * 0.06, w, h * 0.037);
  rect(c, '#e7faff7f', x, y + h * 0.94, w, h * 0.05);
  c.restore();
}

/** One repeating end stand with two tiers, concourse light and roof truss. */
export function stand(home: string, away: string, trim: string, wallH: number, wallK: number, seat: number, units: number) {
  const wallW = Math.round(units * wallK);
  const c = stage(0, wallH, units, wallH, wallK);
  const dasher = wallH * 0.1;
  const fascia = wallH * 0.51;
  const height = wallH * 0.082;
  terrace(c, 0, dasher, units, fascia - dasher, home, away, seat);
  terrace(c, 0, fascia + height, units, wallH * 0.93 - fascia - height, home, away, seat * 0.79);
  if (seat > 1.3) {
    // Court-side LED chevrons stay below the basket.
    rect(c, grad(c, 0, 0, 0, dasher, ink, tint(home, ink, 0.62), ink), 0, 0, units, dasher);
    for (let i = 0; i < units; i += 2.5) {
      c.save();
      c.translate(i, 0.27);
      c.transform(1, 0, 0.56, 1, 0, 0);
      rect(c, i % 10 === 0 ? tint(home, white, 0.5) : tint(home, ink, 0.31), 0, 0, 0.91, dasher - 0.48);
      c.restore();
    }
    rect(c, tint(home, white, 0.33), 0, dasher - 0.12, units, 0.08);
  } else ribbon(c, 0, 0.18, units, dasher - 0.18, home, trim, units / 4);
  rect(c, '#081126', 0, fascia - 0.16, units, height + 0.28);
  ribbon(c, 0, fascia + 0.08, units, height * 0.78, home, trim, units / 5);
  rect(c, '#b5dcffb0', 0, fascia + height, units, 0.085);
  rect(c, '#091222', 0, wallH * 0.93, units, wallH * 0.07);
  for (let j = 0; j < 10; j++) {
    const xx = ((j + 0.5) * units) / 10;
    const yy = wallH * 0.953;
    spot(c, xx, yy, units * 0.06, wallH * 0.265, '#80bcff58');
    for (let i = -2; i <= 2; i++) rect(c, '#dcefff', xx + i * seat * 0.58, yy, seat * 0.43, seat * 0.22);
    rect(c, '#e7f2ff24', xx - 1.55 * seat, yy - 0.09, seat * 3.24, 0.08);
  }
  if (seat > 1.3) rect(c, grad(c, 0, 0, 0, wallH, '#050c193c', '#0a10203b', '#03112272'), 0, 0, units, wallH);
  const wall = new Uint32Array(c.getImageData(0, 0, c.canvas.width, c.canvas.height).data.buffer);
  c.canvas.width = c.canvas.height = 1;
  return { wall, wallW, wallH, wallK };
}

const apron = '#0d162a';
export function hardwood(theme: CourtTheme) {
  const { c1, c2 } = theme;
  const k = 16,
    x0 = -32,
    y0 = 56;
  // The side banks take over outside the apron. Put the saved texture
  // budget behind the halfway stripe for full-width, deep corner pans.
  const c = stage(x0, y0, 64, 88, k);
  const base = tint(c1, apron, 0.32);
  const trim = tint(c2, white, 0.12);
  for (const side of [-1, 1]) {
    c.save();
    c.translate(29.7 * side, 56);
    c.rotate((-side * Math.PI) / 2);
    terrace(c, side < 0 ? -88 : 0, 0, 88, 3, c1, c2, 1.54);
    c.restore();
  }
  rect(c, grad(c, -30, 47, 30, 47, ink, base, ink), -29.9, -32, 59.8, 87.55);
  rect(c, base, -28, -32, 56, 85);
  rect(c, trim, -28, -32, 0.17, 85);
  rect(c, trim, 27.83, -32, 0.17, 85);
  rect(c, trim, -28, 52.82, 56, 0.18);
  rect(c, '#101420', -26.2, -32, 52.4, 80);
  rect(c, '#dca874', -25, -32, 50, 79);
  const rand = roller(1499);
  const shades = ['#dfaf7e', '#e4b481', '#dfae79', '#edbd89', '#dba775', '#e6b684', '#ecc18e', '#eaba85'];
  // Lengthwise, offset maple boards. A long grain and occasional seam.
  c.save();
  c.beginPath();
  c.rect(-25, -32, 50, 79);
  c.clip();
  for (let i = 0; i < 140; i++) {
    const x = i * 0.36 - 25;
    for (let y = -34 + rand() * 6; y < 47;) {
      const h = 3.1 + rand() * 5.4;
      rect(c, shades[Math.floor(rand() * shades.length)], x, y, 0.397, h + 0.1);
      rect(c, '#8b422d3d', x, y, 0.03, h);
      rect(c, '#77421c33', x, y, 0.36, 0.03);
      for (let j = 0; j < 3; j++)
        rect(c, rand() > 0.5 ? '#985d3226' : '#ffe5b938', x + rand() * 0.33, y + rand() * h * 0.44, 0.032, h * 0.51);
      y += h;
    }
  }
  // Slightly deeper stain inside the arc.
  const seam = Math.sqrt(23.75 ** 2 - 22 ** 2);
  const a = Math.asin(22 / 23.75);
  c.fillStyle = '#8c50301b';
  c.beginPath();
  c.moveTo(-22, 47);
  c.lineTo(-22, 41.75 - seam);
  c.arc(0, 41.75, 23.75, -Math.PI / 2 - a, -Math.PI / 2 + a);
  c.lineTo(22, 47);
  c.fill();
  rect(c, grad(c, 0, 28, 0, 47, c1, tint(c1, ink, 0.14), tint(c1, ink, 0.28)), -8, 28, 16, 19);
  rect(c, '#ffffff15', -6, 28, 12, 19);
  rect(c, '#0a0d2713', -8, 28, 16, 0.35);
  const sig = theme.abbr.replace(/[^a-z0-9]/gi, '').slice(0, 4);
  rosette(c, 0, 0, 8.55, c1, c2, sig || 'PS');
  for (const side of [-1, 1]) {
    c.save();
    c.translate(side * 23.05, 16.5);
    c.rotate((-side * Math.PI) / 2);
    type(c, 'PERFECT SEASON', 0, 0, 0.97, 14.5, ink, { lean: true, stretch: true });
    c.restore();
  }
  // Directional varnish reflections: long soft banks, small ribbons and the
  // broad strip of warm light between the two banks of overhead fixtures.
  rect(c, grad(c, -25, 0, 25, 0, '#3a170e24', '#ffefc500', '#ffefc50f', '#ffefc500', '#3a170e24'), -25, -32, 50, 79);
  for (const side of [-1, 1]) {
    spot(c, side * 14, 27, 8, 26, '#fff1c842');
    spot(c, side * 12, 8, 3, 22, '#fffff532');
    spot(c, side * 6, 45, 1.5, 9, '#ffe6c240');
    for (let j = 0; j < 5; j++)
      rect(c, grad(c, 0, 11, 0, 34, '#ffffff00', '#fff9e72d', '#ffffff00'), side * (13.8 + j * 0.63), 11, 0.29, 23);
  }
  rect(c, grad(c, 0, 43, 0, 47, '#18202c00', '#4115062d'), -25, 43, 50, 4);
  grain(c, k, -25, -32, 50, 79, true);
  c.restore();
  // Stanchion shadow; never cast this directly into a player's feet.
  spot(c, 0, 49, 5.4, 1.6, '#060918ad');
  type(c, 'PERFECT', -13.1, 50.25, 2.6, 17.7, contrast(base), { lean: true, stretch: true });
  type(c, 'SEASON', 13.1, 50.25, 2.6, 17.7, contrast(base), { lean: true, stretch: true });
  terrace(c, -32, 53.65, 64, 2.35, c1, c2, 1.44);
  return { canvas: c.canvas, k, x0, y0 };
}

/** Home and away technical areas, then fan rows. The floor beyond the pitch
 * has structure even on a high ball, an angled run or a corner kick. */
function flank(c: C, side: number, width: number, len: number, home: string, away: string, trim: string, grid: boolean) {
  c.save();
  c.translate(side < 0 ? 0 : width, side > 0 ? len : 0);
  c.rotate((-side * Math.PI) / 2);
  const team = side === 1 ? home : away;
  const rand = roller(341 + side);
  const runOff = grid ? 0.72 : 3.6;
  // Clipped against the turf, not the chalk.
  rect(c, grad(c, 0, 0, 0, runOff, '#0c2d2426', '#1022364d'), -1, 0, len + 2, runOff);
  if (grid) {
    rect(c, '#dce8dcb8', -10, 0, len + 20, 0.78);
    rect(c, '#e8e9db99', 25, 2.1, 50, 0.1);
    rect(c, '#e8e9db99', 25, 2.1, 0.1, 2);
    rect(c, '#e8e9db99', 75, 2.1, 0.1, 2);
    for (let i = 0; i < len; i += 2) rect(c, '#f7faff96', i, 3.81, 1, 0.15);
    for (let i = 0; i <= len; i += 10) {
      const x = i <= 50 ? i : len - i;
      rect(c, '#0608104a', i - 0.5, 1.3, 1.23, 1);
      rect(c, '#121726', i - 0.51, 1.25, 1.01, 0.91);
      type(c, x === 0 ? 'G' : String(x), i, 1.7, 0.53, 0.93, '#eda23b');
    }
    // Substitutes, bench slats and equipment. No random flashes in motion.
    for (let j = 24; j < 76; j += 6) {
      rect(c, '#04151f', j, 5, 4.83, 1.13);
      rect(c, '#a3abba', j, 5.1, 4.8, 0.43);
      rect(c, '#d0d7db', j, 5.7, 4.8, 0.13);
      rect(c, '#bb4826', j + 5, 5.1, 0.8, 0.97);
      rect(c, '#ece7d4', j + 5.05, 5.78, 0.72, 0.29);
    }
    for (let j = 0; j < 82; j++) {
      const x = 25 + 51 * rand(),
        y = 3.08 + rand() * 1.76;
      ring(c, x + 0.18, y + 0.21, 0.46, '#0614227c');
      rect(c, rand() > 0.72 ? '#acc2d4' : team, x - 0.36, y - 0.17, 0.71, 0.43);
      ring(c, x, y, 0.21, rand() > 0.2 ? '#cedae5' : '#8a6254');
    }
  }
  const rail = grid ? 6.9 : 5.2;
  rect(c, '#0b1526', -20, rail - 1, len + 40, 3.4);
  ribbon(c, -10, rail - 0.6, len + 20, 1.5, team, trim, 14.5);
  terrace(c, -16, rail + 1.18, len + 32, grid ? 21 : 16, team, away, 0.91);
  c.restore();
}

function grass(c: C, k: number, width: number, len: number, grid: boolean) {
  const over = grid ? 10 : 0;
  const y = -over;
  const h = len + over * 2;
  c.save();
  c.beginPath();
  c.rect(0, y, width, h);
  c.clip();
  // Each blade points with or against the light. Keep the local contrast low
  // so the ball and a white uniform stay legible at a distance.
  const step = grid ? 5 : len / 20;
  const colors = grid ? ['#3e8140', '#39783c'] : ['#268349', '#238d50'];
  for (let i = 0; i < Math.ceil(h / step); i++) rect(c, colors[i % 2], 0, y + i * step, width, step + 0.12);
  for (let i = 0; i < 8; i += 2) rect(c, grid ? '#edd67007' : '#e0f3bb0a', (i * width) / 8, y, width / 8, h);
  const rand = roller(589);
  for (let i = 0; i < 280; i++) {
    const x = rand() * width;
    rect(c, i % 2 ? '#fcf6ce08' : '#0d361f0a', x, y, 0.25 * rand() + 0.07, h);
  }
  // The floodlights are asymmetric, with a broad roof shadow at the ends.
  rect(c, grad(c, 0, 0, width, 0, '#06172b4c', '#0030250b', '#f7fea908', '#0030250b', '#0315284d'), 0, y, width, h);
  for (const xx of [0.23, 0.77]) for (const yy of [0.21, 0.79]) spot(c, xx * width, yy * len, width * 0.42, 27, '#e4f08922');
  rect(c, grad(c, 0, y, 0, y + h, '#06152849', '#00142200', '#144c1c07', '#00142200', '#09182738'), 0, y, width, h);
  // Fine seed and worn areas. The high-frequency layer recedes in the mips.
  if (!grid) {
    for (const boxY of [1, len - 1]) {
      spot(c, width / 2, boxY, 6, 4, '#c6a85b55');
      spot(c, width / 2, boxY, 3, 2.1, '#a973395f');
      for (let i = 0; i < 146; i++) {
        const xx = width / 2 + (rand() - 0.5) * 10;
        rect(c, '#a2905939', xx, boxY + rand() * 7 - 3, 0.3, 0.22);
      }
    }
  }
  grain(c, k, 0, y, width, h);
  c.restore();
}

export function gridiron(theme: FieldTheme, width: number) {
  const { homeC1, homeC2, awayC1, awayC2 } = theme;
  const x0 = -27,
    y0 = 120,
    k = 12;
  const c = stage(x0, y0, 108, 140, k);
  const cx = width / 2;
  rect(c, '#21492d', -7, -15, width + 14, 130);
  for (const side of [-1, 1]) flank(c, side, width, 100, homeC1, awayC1, homeC2, true);
  grass(c, k, width, 100, true);
  for (const end of [0, 1]) {
    const primary = end ? awayC1 : homeC1;
    const accent = end ? awayC2 : homeC2;
    const name = end ? theme.awayName : theme.homeName;
    const y = end ? 100 : -10;
    const base = tint(primary, ink, 0.35);
    rect(c, grad(c, 0, y, width, y, base, primary, base), 0, y, width, 10);
    c.save();
    c.beginPath();
    c.rect(0, y, width, 10);
    c.clip();
    c.transform(1, 0, 0.54, 1, 0, y);
    for (let xx = -6; xx < width; xx += 1.4) rect(c, '#ffffff0b', xx, 0, 0.65, 10);
    c.restore();
    for (const x of [1.2, width - 2.7]) {
      rect(c, accent, x, y + 0.7, 1.5, 8.6);
      rect(c, contrast(base), x + 0.68, y + 0.7, 0.18, 8.6);
    }
    type(c, name || 'PS', cx, y + 5, 6, Math.min(43, Math.max((name || 'PS').length * 5.7, 16)), contrast(base), {
      edge: base,
      lean: true,
      stretch: true,
    });
    grain(c, k, 0, y, width, 10);
    rect(c, '#ecf5f1', 0, end ? 110 : -10.62, width, 0.62);
  }
  c.save();
  c.globalAlpha = 0.87;
  rosette(c, cx, 50, 5.8, homeC1, homeC2);
  c.restore();
  for (let i = 1; i <= 9; i++) {
    const dist = i <= 5 ? i * 10 : 100 - i * 10;
    for (const side of [-1, 1]) {
      c.save();
      c.translate(side < 0 ? 8.7 : width - 8.7, 10 * i);
      c.rotate((-Math.PI * side) / 2);
      c.globalAlpha = 0.88;
      // The yard stripe splits the two digits (a real gap, not a white slash).
      type(c, String(dist / 10), -1.04, 0, 2.89, 1.64, '#fbfff3', { stretch: true });
      type(c, '0', 1.04, 0, 2.89, 1.64, '#fbfff3', { stretch: true });
      if (i !== 5) {
        const toward = side * Math.sign(5 - i);
        c.fillStyle = '#fbfff3';
        c.beginPath();
        c.moveTo(toward * 2.33, 0.45);
        c.lineTo(toward * 3.1, 0.94);
        c.lineTo(toward * 2.33, 1.43);
        c.fill();
      }
      c.restore();
    }
  }
  for (const yy of [113, -14.9]) {
    rect(c, '#0b1729', -11, yy - 0.15, width + 22, 4.5);
    ribbon(c, -7, yy, width + 14, 2.1, homeC1, homeC2, 17);
  }
  return { canvas: c.canvas, x0, y0, k };
}

export function matchPitch(theme: PitchTheme, width: number, len: number) {
  const { homeC1, homeC2, awayC1 } = theme;
  const x0 = -16,
    y0 = 132,
    k = 10;
  const c = stage(x0, y0, 100, 144, k);
  rect(c, '#15462e', -6, -6, width + 12, len + 12);
  for (const side of [-1, 1]) flank(c, side, width, len, homeC1, awayC1, homeC2, false);
  grass(c, k, width, len, false);
  // The end terrace is modeled in two pieces: the near, raked rows on the
  // ground plane, and the tall end stand. The space between leaves the
  // crossbar visible below the HUD, even when running up from midfield.
  rect(c, grad(c, 0, len, 0, len + 4, '#206a3c', '#1e5239'), 0, len, width, 4.4);
  rect(c, '#091124', -8, len + 4, width + 16, 3.1);
  ribbon(c, -8, len + 4.5, width + 16, 2, homeC1, homeC2, 14);
  terrace(c, -16, len + 7, 100, 20, homeC1, awayC1, 0.858);
  ribbon(c, -8, -6.7, width + 16, 2, homeC1, homeC2, 14);
  // Two low lighting strips along the corner approaches.
  rect(c, '#7ac5e280', -8, len + 6.61, width + 16, 0.1);
  return { canvas: c.canvas, x0, y0, k };
}

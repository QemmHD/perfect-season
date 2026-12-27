// Codex (OpenAI) · The same uniform turns as a single surface. Draw original
// lettering once per kit with the local font. The sampler in native/players.rs
// wraps both panels over the chest before lighting, even on a side view.
import { freeCanvas, type Look } from '../body';
import { hex, luma, mix, rgb } from '../color';
import type { NativeModels } from './native';

const panel = 256;
const prior = new WeakMap<NativeModels, string>();

/** Suppress generational suffixes in the nameplate only. Keep diacritics. */
export function shirtName(full: string) {
  return full
    .trim()
    .replace(/,?\s+(?:Jr|Sr|II|III|IV|V)\.?$/i, '')
    .split(/\s+/)
    .pop()!
    .toUpperCase();
}

export function printUniform(model: NativeModels, look: Look) {
  const team = (look.club ?? '').toUpperCase(),
    surname = shirtName(look.name ?? '');
  const n = look.doubleZero ? '00' : String(look.num ?? '');
  const key = [team, surname, n, look.sport, look.jersey, look.trim].join('/');
  if (prior.get(model) === key) return true;
  const c = document.createElement('canvas');
  c.width = panel;
  c.height = panel * 2;
  try {
    const g = c.getContext('2d', { willReadFrequently: true });
    if (!g) return false;
    const primary = rgb(look.jersey),
      accent = rgb(look.trim);
    const dark = luma(primary) < 151;
    const white = '#f8f8f6',
      black = '#121526';
    const ink = dark ? white : black;
    const trim = Math.abs(luma(primary) - luma(accent)) > 89 ? look.trim : dark ? black : white;
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    g.lineJoin = 'round';
    const word = (text: string, y: number, height: number, width: number, outline = 0, weight = 900) => {
      if (!text) return;
      // Use the actual cap height. A delayed or missing webfont does not move
      // the name into the collar and overlong names remain inside the side seams.
      g.save();
      g.font = weight + ' 108px "Archivo", Arial, sans-serif';
      const cap = g.measureText('M').actualBoundingBoxAscent || 78;
      const w = g.measureText(text).width;
      g.translate(128, y + height / 2);
      g.scale(Math.min(width / Math.max(w, 1), (height / cap) * 1.08), height / cap);
      if (outline) {
        g.strokeStyle = trim;
        g.lineWidth = outline + 3;
        g.strokeText(text, 0, 0);
        g.strokeStyle = hex(primary);
        g.lineWidth = outline - 1;
        g.strokeText(text, 0, 0);
      }
      g.fillStyle = ink;
      g.fillText(text, 0, 0);
      g.restore();
    };
    const badge = (x: number, y: number, sz: number) => {
      // Generic sewn shield, no league marks.
      g.save();
      g.translate(x, y);
      g.scale(sz, sz);
      g.beginPath();
      g.moveTo(-1, -1);
      g.lineTo(1, -1);
      g.lineTo(0.88, 0.32);
      g.lineTo(0, 1.05);
      g.lineTo(-0.88, 0.32);
      g.closePath();
      g.fillStyle = hex(mix(primary, accent, 0.72));
      g.fill();
      g.strokeStyle = ink;
      g.lineWidth = 0.16;
      g.stroke();
      g.fillStyle = ink;
      g.fillRect(-0.22, -0.68, 0.44, 1.06);
      g.fillRect(-0.57, -0.39, 1.14, 0.27);
      g.restore();
    };
    const court = look.sport === 'nba',
      grid = look.sport === 'nfl';
    if (court) {
      word(team, 78, 34, 180, 7);
      word(n, 158, 84, 134, 9);
      badge(218, 50, 8);
    } else if (grid) {
      word(team, 63, 14, 116);
      word(n, 147, 128, 183, 7);
      badge(35, 53, 10);
    } else {
      badge(191, 67, 14);
      word(team, 125, 37, 174, 0, 800);
      g.fillStyle = ink;
      for (let i = 0; i < 3; i++) g.fillRect(54 + i * 6, 62 - i * 2, 4, 10 + i * 2);
      g.fillStyle = hex(mix(accent, primary, 0.25));
      g.fillRect(60, 154, 136, 3);
    }
    g.translate(0, panel);
    word(surname, 48, 27, 201, 0, 800);
    word(n, 144, grid ? 138 : 132, court ? 155 : 176, 7);
    const pixels = g.getImageData(0, 0, panel, panel * 2).data;
    if (!model.letter(pixels)) return false;
    prior.set(model, key);
    return true;
  } catch {
    return false;
  } finally {
    freeCanvas(c);
  }
}

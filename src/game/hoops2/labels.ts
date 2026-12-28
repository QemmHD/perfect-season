// Readable text on the court (nba-3, NBA-22; Claude 2026-11-16): the 3×5 pixel font, names folded to
// letters it has (Jokić → JOKIC, Dončić → DONCIC, Ø, Ł, ß…), on-court tags made unique when two men
// share a surname (J.JOHNSON / M.JOHNSON), and the chips placed by priority so none covers another.
// Pure: the renderer draws what `layoutLabels` places.

/** The 3×5 pixel font: 15 bits a glyph, row by row. */
export const F35: Record<string, string> = {
  A: '010101111101101', B: '110101110101110', C: '011100100100011', D: '110101101101110', E: '111100110100111', F: '111100110100100', G: '011100101101011', H: '101101111101101', I: '111010010010111', J: '001001001101010', K: '101101110101101', L: '100100100100111', M: '101111111101101', N: '110101101101101', O: '010101101101010', P: '110101110100100', Q: '010101101110011', R: '110101110101101', S: '011100010001110', T: '111010010010010', U: '101101101101111', V: '101101101101010', W: '101101111111101', X: '101101010101101', Y: '101101010010010', Z: '111001010100111',
  '0': '111101101101111', '1': '010110010010111', '2': '111001111100111', '3': '111001011001111', '4': '101101111001001', '5': '111100111001111', '6': '111100111101111', '7': '111001010010010', '8': '111101111101111', '9': '111101111001111', ' ': '000000000000000', '-': '000000111000000', '.': '000000000000010', "'": '010010000000000', '!': '010010010000010', '%': '101001010100101',
  // NBA-22 / V2 C.3: & / : + ' and the brackets and comma names and banners need
  '&': '010101010101011', '/': '001001010100100', ':': '000010000010000', '+': '000010111010000', '(': '010100100100010', ')': '010001001001010', ',': '000000000010100', '·': '000000010000000',
};

/** Letters a fold can't get from Unicode's decomposition (they're whole letters, not marks). */
const FOLD: Record<string, string> = { Ø: 'O', Ł: 'L', Đ: 'D', Ð: 'D', ß: 'SS', ẞ: 'SS', Æ: 'AE', Œ: 'OE', Þ: 'TH', Ħ: 'H', Ŧ: 'T', ı: 'I', Ё: 'E', Е: 'E', А: 'A', О: 'O', Р: 'P', С: 'C', Т: 'T', Х: 'X', '’': "'", '‘': "'", 'ʼ': "'", '–': '-', '—': '-' };

/**
 * A name in the pixel font's letters: uppercased, accents dropped (NFD, then the combining marks
 * removed), whole letters like Ø Ł ß Æ Œ spelled out, and anything still missing dropped.
 */
export function foldName(s: string): string {
  let out = '';
  for (const ch of s.toUpperCase().normalize('NFD')) {
    if (/\p{M}/u.test(ch)) continue;
    const up = FOLD[ch] ?? FOLD[ch.toUpperCase()] ?? ch;
    for (const c of up) if (F35[c] !== undefined) out += c;
  }
  return out.replace(/\s+/g, ' ').trim();
}

/** The characters a string would print with holes (after folding). */
export const glyphMisses = (s: string) => [...foldName(s)].filter((c) => F35[c] === undefined);

/**
 * On-court tags, unique across both fives: a shared surname gets the first name's initial
 * (J.JOHNSON / M.JOHNSON), then two letters (JA.JOHNSON), then a number. Folded to the font.
 */
export function uniqueTags(men: { name: string; tag: string }[]): string[] {
  const base = men.map((m) => foldName(m.tag) || foldName(m.name));
  const out = base.slice();
  const first = (m: { name: string }) => foldName(m.name.replace(/ \(.*\)$/, '').split(' ')[0] ?? '');
  for (let n = 1; n <= 2; n++) {
    const seen = new Map<string, number[]>();
    out.forEach((t, i) => seen.set(t, [...(seen.get(t) ?? []), i]));
    for (const idx of seen.values()) {
      if (idx.length < 2) continue;
      for (const i of idx) {
        const f = first(men[i]).slice(0, n);
        if (f) out[i] = f + '.' + base[i];
      }
    }
  }
  // still level (the same first letters too): number them
  const count = new Map<string, number>();
  out.forEach((t) => count.set(t, (count.get(t) ?? 0) + 1));
  const k = new Map<string, number>();
  return out.map((t) => {
    if ((count.get(t) ?? 0) < 2) return t;
    const i = (k.get(t) ?? 0) + 1;
    k.set(t, i);
    return t + ' ' + i;
  });
}

/** A chip's size on screen: the font doubled (z = 2), on a plate 7 art px tall (5 + a pixel each side). */
export const CHIP_Z = 2;
export const CHIP_H = 7 * CHIP_Z;
export const chipWidth = (s: string) => (Math.max(1, s.length) * 4 - 1) * CHIP_Z + 4 * CHIP_Z;

/** A label to place: centred at x, wanting its top at y; higher `pri` is placed first. */
export interface LabelReq {
  text: string;
  x: number;
  y: number;
  pri: number;
  color: string;
  /** may move up or down this far to find room (px); 0 pins it */
  slack?: number;
}
export interface Placed extends LabelReq {
  /** the box it takes (top-left, size) */
  bx: number;
  by: number;
  bw: number;
  bh: number;
}

const GAP = 2;

interface Obstacle {
  left: number;
  right: number;
  top: number;
  bottom: number;
}
type Projected = { x: number; y: number; s: number };

const ballRadius = (s: number) => Math.max(4.5, s * 0.59); // .41 ft + outline, up to 1.32× stretch

/** A small nudge at gather only. Where the outer arch crosses the net,
 * move outward, leaving 2.4 projected feet for the hand to rise inside.
 * A central or inside overlap would need a large move, so leave it alone. */
export function meterOffset(cx: number, cy: number, radius: number, thickness: number, rim: Projected, ball: Projected) {
  const dx = cx-rim.x, dy = cy-rim.y;
  const free = radius - thickness/2 - 3 - ballRadius(ball.s);
  const limit = Math.min(4, Math.floor(free - rim.s*2.4));
  if (limit <= 0 || dy <= radius*.25 || Math.abs(dx) < rim.s*.75 || Math.abs(dx) >= radius*.8) return 0;
  const net = Math.hypot(dx, dy-1.3*rim.s);
  if (net < radius || net > radius + thickness/2 + 3 + .65*rim.s) return 0;
  const amount = Math.sign(dx)*limit;
  if (Math.hypot(cx+amount-ball.x, cy-ball.y) >= free) return 0;
  // The fixed target projects beyond the track on its right shoulder.
  const marker = radius + thickness/2 + 5;
  if (dx < 0 && Math.hypot(dx+amount+.607*marker, dy-.794*marker) < rim.s+5) return 0;
  return amount;
}

export interface LabelArea {
  top: number;
  bottom: number;
  heads: {x:number; y:number}[];
  width: (text:string) => number;
  ball?: Projected;
  rim?: Projected;
  meter?: Obstacle;
  previous?: readonly Placed[];
}

// CSS pixels, in the same camera frame as the chips. Reserve the full
// bounce/flight stretch and net recoil, so a change of pose or a swish
// doesn't by itself shuffle the readout.
function protectedCourt(area?: LabelArea): Obstacle[] {
  const blocks: Obstacle[] = [];
  if (area?.ball) {
    const { x, y, s } = area.ball;
    const r = ballRadius(s);
    blocks.push({ left: x-r, right: x+r, top: y-r, bottom: y+r });
  }
  if (area?.rim) {
    const { x, y, s } = area.rim;
    const r = s * 1.15; // .75 ft + paint, perspective and the swaying net
    blocks.push({ left: x-r, right: x+r, top: y-s, bottom: y+2.1*s });
  }
  if (area?.meter) blocks.push(area.meter);
  return blocks;
}

const blocked = (blocks: Obstacle[], x: number, y: number, w: number, h: number) =>
  blocks.some(b => x < b.right + GAP && b.left < x + w + GAP && y < b.bottom + GAP && b.top < y + h + GAP);

// A narrow phone can have no free row between the hoop and the HUD. Try
// nearby obstacle edges, including the lanes beside the ball and the rim.
function place(area: LabelArea | undefined, blocks: Obstacle[], r: LabelReq, W: number, H: number, w: number, h: number) {
  const shot = area && (area.rim || area.meter || area.ball) && r.pri >= 5 && r.slack === undefined;
  const name = !!area && (r.pri === 3 || r.pri === 4);
  const prior = area?.previous?.find(p => p.pri === r.pri && (shot || p.text === r.text));
  // The camera can cross the centreline during a shot. Keep feedback
  // over the same shoulder from gather to release, clear of the flight.
  const left = prior ? prior.bx + prior.bw/2 < prior.x : area?.rim && area.rim.x > r.x;
  const wanted = r.x - w/2 + (shot ? (left ? -1 : 1) * (w/2+16) : 0);
  const x = Math.round(Math.max(1, Math.min(W-w-1, wanted)));
  const y = Math.round(r.y) + (shot ? CHIP_H-h : 0);
  const slack = shot ? Infinity : r.slack ?? 3*(CHIP_H+GAP);
  const top = Math.ceil(Math.max(y-slack, area?.top ?? 0));
  // A name must stay above its player, with the pointer near his head.
  const base = Math.floor(Math.min(y + (name ? Math.min(slack, 5) : slack), (area?.bottom ?? H)-h));
  const side = shot ? W : name && slack ? Math.ceil(w/2)+20 : 0;
  const min = Math.max(1, x-side), max = Math.min(W-w-1, x+side);
  if (top > base || min > max) return;
  // Follow the player immediately but let a displaced tag settle gently.
  const ease = (v: number, to: number) => Math.round(v + Math.max(-2, Math.min(2, to-v)));
  const px = Math.max(min, Math.min(max, prior ? ease(r.x + prior.bx + (prior.bw-w)/2 - prior.x, x) : x));
  const py = Math.max(top, Math.min(base, prior ? ease(y + prior.by - Math.round(prior.y), y) : y));
  if (!blocked(blocks, px, py, w, h)) return { x: px, y: py };

  // Only do the edge search when the preferred location is blocked.
  const xs = [px], ys = [py];
  if (x !== px) xs.push(x);
  if (y !== py && y >= top && y <= base) ys.push(y);
  for (const b of blocks) {
    const l = Math.floor(b.left-w-GAP), right = Math.ceil(b.right+GAP);
    const t = Math.floor(b.top-h-GAP), bottom = Math.ceil(b.bottom+GAP);
    if (right <= min || l >= max || bottom <= top || t >= base) continue;
    if (l >= min) xs.push(l);
    if (right <= max) xs.push(right);
    if (t >= top) ys.push(t);
    if (bottom <= base) ys.push(bottom);
  }
  let cost = Infinity;
  let best: { x: number; y: number } | undefined;
  for (const bx of xs) for (const by of ys) {
    // Prefer continuity and avoid dropping a shot readout over faces.
    const jump = Math.abs(bx-px) + Math.abs(by-py);
    const score = Math.abs(bx-x) + Math.abs(by-y) + (by > y+4 ? 30 : 0) + (prior ? 2*jump : 0);
    if (score < cost && !blocked(blocks, bx, by, w, h)) {
      best = { x: bx, y: by };
      cost = score;
    }
  }
  return best;
}

/** Place the highest priority shot feedback first, then names and odds.
 * Drop a lower priority chip if there's no clear place within its slack. */
export function layoutLabels(reqs: LabelReq[], W: number, H: number, area?: LabelArea): Placed[] {
  const placed: Placed[] = [];
  const order = reqs.slice().sort((a,b) => b.pri-a.pri);
  const blocks = protectedCourt(area);
  const width = (r: LabelReq) => Math.min(W-2, area ? area.width(r.text) : chipWidth(r.text));
  let heads = false;
  for (let i = 0; i < order.length; i++) {
    const r = order[i], other = order[i+1];
    if (area && r.pri < 5 && !heads) {
      for (const p of area.heads) blocks.push({ left: p.x-6, right: p.x+6, top: p.y, bottom: p.y+11 });
      heads = true;
    }
    // A timing or coverage line and its caption move as one unit.
    const pair = area?.meter && r.pri === 6 && other?.pri === 5 && other.x === r.x &&
      r.slack === undefined && other.slack === undefined;
    const bw = width(r), caption = pair ? width(other) : 0;
    const height = CHIP_H + (r.pri === 3 || r.pri === 4 ? 3 : 0); // include the pointer
    let stack = pair ? CHIP_H + GAP : 0;
    let w = Math.max(bw, caption);
    let spot = place(area, blocks, r, W, H, w, height+stack);
    if (!spot && stack) {
      stack = 0;
      w = bw;
      spot = place(area, blocks, r, W, H, w, height);
    }
    if (!spot) continue;
    const { x, y } = spot;
    placed.push({ ...r, bx: x + Math.round((w-bw)/2), by: y+stack, bw, bh: CHIP_H });
    if (stack) {
      placed.push({ ...other, bx: x + Math.round((w-caption)/2), by: y, bw: caption, bh: CHIP_H });
      i++;
    }
    blocks.push({ left: x, right: x+w, top: y, bottom: y+height+stack });
  }
  return placed;
}

// Codex (OpenAI) · Astra. Use the app's local face on the same dark,
// angled plates as football. Keep the 3×5 font above for the score art.
export const COURT_FONT = 'italic 900 11px Archivo, sans-serif';
export function drawChip(ctx: CanvasRenderingContext2D, p: Placed): void {
  const { bx:x, by:y, bw:w, bh:h, color }=p;
  ctx.fillStyle = 'rgba(3,20,31,.93)';
  ctx.beginPath();
  ctx.moveTo(x+3,y);
  ctx.lineTo(x+w,y);
  ctx.lineTo(x+w-3,y+h);
  ctx.lineTo(x,y+h);
  ctx.closePath();
  ctx.fill();
  if (p.pri === 3 || p.pri === 4) {
    // Mark the actual player, even when his name has to shift in from touch.
    const mid = Math.min(x+w-7, Math.max(x+5,p.x));
    ctx.fillStyle = p.pri === 4 ? '#ffd35a' : '#25efd1';
    ctx.beginPath();
    ctx.moveTo(mid-3,y+h);
    ctx.lineTo(mid+3,y+h);
    ctx.lineTo(mid,y+h+3);
    ctx.closePath();
    ctx.fill();
  }
  ctx.font = COURT_FONT;
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(p.text, x+w*0.5, y+h*0.5+0.5, Math.max(1,w-8));
}

/** A chip's text, ready for the font (folded). */
export const chipText = (s: string) => foldName(s);

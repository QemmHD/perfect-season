// © Codex (OpenAI) for Perfect Season. A line always passes through the same
// world coordinates as the simulation, even when the ground texture changes
// mip. Group by material to keep the number of Canvas strokes bounded.
type C = CanvasRenderingContext2D;
export type GroundProjection = (x: number, y: number) => { x: number; y: number; s: number };
type Stroke = { vertices: number[]; thickness: number; color: string };
const white = '#f7ffefdb';
const PI = Math.PI;

class Markings {
  readonly paths: Stroke[] = [];
  line(thickness: number, color: string, ...xy: number[]) {
    this.paths.push({ thickness, color, vertices: xy });
  }
  box(t: number, color: string, x: number, y: number, w: number, h: number) {
    this.line(t, color, x, y, x + w, y, x + w, y + h, x, y + h, x, y);
  }
  arc(t: number, color: string, x: number, y: number, r: number, start = 0, end = 2 * PI, steps = 64) {
    const p: number[] = [];
    for (let i = 0; i <= steps; i++) {
      const a = start + ((end - start) * i) / steps;
      p.push(x + r * Math.cos(a), y + r * Math.sin(a));
    }
    this.line(t, color, ...p);
  }
  // Cull horizontal rules before building paths. Bound distant and near-plane
  // widths, then batch consecutive segments in the same half-pixel band.
  paint(c: C, at: GroundProjection, H: number, min = 0.74) {
    c.save();
    c.lineCap = 'butt';
    c.lineJoin = 'round';
    let weight = -1,
      ink = '';
    for (const { vertices: v, thickness: t, color } of this.paths) {
      const a = at(v[0], v[1]);
      if (v.length === 4 && v[1] === v[3] && (a.y < -60 || a.y > H + 60) && at(v[2], v[3]).y === a.y) continue;
      const mid = (v.length >> 2) * 2;
      const w = Math.max(min, Math.min(7, Math.round(2 * t * (a.s + at(v[mid], v[mid + 1]).s) * 0.5) / 2));
      if (ink !== color || weight !== w) {
        if (weight > 0) c.stroke();
        c.beginPath();
        weight = w;
        ink = color;
        c.strokeStyle = color;
        c.lineWidth = w;
      }
      c.moveTo(a.x, a.y);
      for (let i = 2; i < v.length; i += 2) {
        const b = at(v[i], v[i + 1]);
        c.lineTo(b.x, b.y);
      }
    }
    if (weight > 0) c.stroke();
    c.restore();
  }
}

function basketball() {
  const lines = new Markings();
  const t = 0.154,
    light = '#fffbef',
    dark = '#221925cf';
  const a = Math.asin(22 / 23.75);
  const k = 41.75 - Math.sqrt(23.75 ** 2 - 22 ** 2);
  // A dark inlay under white enamel keeps the arc clear on pale wood.
  for (const under of [true, false]) {
    const stroke = under ? 0.224 : t,
      color = under ? dark : light;
    for (const edge of [-25, 25]) lines.line(stroke, color, edge, -28, edge, 47);
    lines.line(stroke, color, -25, 47, 25, 47);
    lines.line(stroke, color, -22, 47, -22, k);
    lines.arc(stroke, color, 0, 41.75, 23.75, -PI / 2 - a, -PI / 2 + a);
    lines.line(stroke, color, 22, 47, 22, k);
    lines.line(stroke, color, -8, 47, -8, 28, 8, 28, 8, 47);
    lines.arc(stroke, color, 0, 28, 6, PI, PI * 2, 38);
  }
  for (let i = 0; i < 8; i++) lines.arc(0.135, '#fff9ebe8', 0, 28, 6, (i * PI) / 8, ((i + 0.53) * PI) / 8, 4);
  lines.arc(t, light, 0, 41.75, 4, PI, PI * 2, 28);
  for (const side of [-1, 1]) {
    lines.line(t, light, side * 4, 41.74, side * 4, 43);
    for (const y of [7, 8, 11, 14]) lines.line(y === 7 ? 0.37 : t, light, side * 8, 47 - y, side * 8.88, 47 - y);
    lines.line(t, light, side * 25, 19, side * 22, 19);
    lines.line(t, light, side * 25, 0, side * 8.5, 0);
  }
  lines.arc(0.13, '#fffbe7e8', 0, 0, 6);
  lines.arc(0.12, '#fffbefc8', 0, 0, 2);
  return lines;
}

function football(w: number) {
  const lines = new Markings();
  lines.box(0.29, white, 0, -10, w, 120);
  for (let i = 0; i <= 100; i += 5) {
    lines.line(i % 100 === 0 ? 0.26 : 0.14, white, 0, i, w, i);
  }
  // The uprights are 18'6" apart. The same distance separates the hashes.
  for (const x of [w / 2 - 3.08333, w / 2 + 3.08333, 0.9, w - 0.9]) {
    for (let i = 1; i < 100; i++) {
      if (i % 5 !== 0) lines.line(0.125, '#f8ffefd2', x - 0.34, i, x + 0.34, i);
    }
  }
  for (const end of [10, 90]) {
    for (const side of [1, -1]) lines.line(0.15, white, w / 2 + side * 2, end, w / 2 + side * 2, end + 0.46);
  }
  return lines;
}

function pitch(w: number, h: number) {
  const lines = new Markings();
  const m = w / 2,
    l = 0.13;
  const a = Math.acos(5.5 / 9.15);
  lines.line(l, white, 0, h / 2, w, h / 2);
  lines.arc(l, white, m, h / 2, 9.15);
  lines.line(0.39, white, m - 0.2, h / 2, m + 0.2, h / 2);
  lines.box(l, white, 0, 0, w, h);
  for (const y of [0, h]) {
    const s = y === 0 ? 1 : -1;
    const d = (PI * s) / 2;
    for (const [half, depth] of [
      [20.16, 16.5],
      [9.16, 5.5],
    ]) {
      const r = y + s * depth;
      lines.line(l, white, m - half, y, m - half, r, m + half, r, m + half, y);
    }
    lines.arc(l, white, m, y + 11 * s, 9.15, d - a, d + a, 36);
    lines.line(0.36, white, m - 0.18, y + 11 * s, m + 0.18, y + 11 * s);
    lines.arc(l, white, 0, y, 1, 0, d, 10);
    lines.arc(l, white, w, y, 1, d, s * PI, 10);
    // Goal net shadow.
    for (const side of [-1, 1]) {
      const x = m + side * 3.66;
      lines.line(0.15, '#03112662', x, y, x + 0.47, y + 1.85 * s, x, y + 2 * s);
    }
    lines.line(0.07, '#03112662', m - 3.66, y + 1.5 * s, m + 3.66, y + 1.5 * s);
  }
  return lines;
}

let court: Markings | undefined, grids: Markings | undefined, soccer: Markings | undefined;
export function floorGlass(c: C, canvas: HTMLCanvasElement, width: number, height: number) {
  const before = c.imageSmoothingEnabled;
  c.imageSmoothingEnabled = true;
  c.drawImage(canvas, 0, 0, width, height);
  c.imageSmoothingEnabled = before;
}
export function courtLines(c: C, at: GroundProjection, h: number) {
  (court ??= basketball()).paint(c, at, h, 1);
}
export function gridLines(c: C, at: GroundProjection, h: number, w: number) {
  (grids ??= football(w)).paint(c, at, h, 0.57);
}
export function pitchLines(c: C, at: GroundProjection, h: number, pw: number, pl: number) {
  (soccer ??= pitch(pw, pl)).paint(c, at, h, 0.88);
}

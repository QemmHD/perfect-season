// Astra · Codex (OpenAI). One cached broadcast sideline for the original
// side-on projection. No scenery allocation, text shaping or noise per frame.
import { type FieldCam, fieldAt, FIELD_W, type FieldTheme } from '../pixel/field';
import { gridLines } from '../pixel/markings';
import { stand } from '../pixel/venue';

type C = CanvasRenderingContext2D;
const white = '#f3f8e8';
const navy = '#0b162a';
const mid = FIELD_W / 2;

/** Keep room for the stands past the goal line and both edges of the
 * follow. A tablet can expose more of the roof behind this bounded cache. */
export function sidelineFrame(view: FieldCam): FieldCam {
  const k = view.k;
  const sy = k * Math.sin(view.pitch);
  const ax = Math.ceil(k * 30);
  const ay = Math.ceil(sy * 83);
  return { ...view, W: ax + Math.ceil(k * 146), H: ay + Math.ceil(17 * sy), fx: 0, fy: 0, ax, ay };
}

function band(c: C, x: number, y: number, w: number, h: number, colors: string[]) {
  const g = c.createLinearGradient(x, y, x, y + h);
  colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color));
  c.fillStyle = g;
  c.fillRect(x, y, w, h);
}

/** Flat artwork is rendered into stretched yard coordinates. Scale the
 * actual ink bounds, so the narrow 320 px landscape crop keeps two digits. */
function mark(c: C, text: string, x: number, y: number, w: number, h: number, ink: string) {
  c.save();
  c.font = '900 100px Archivo, Arial, sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'alphabetic';
  const metrics = c.measureText(text);
  const height = metrics.actualBoundingBoxAscent || 72;
  c.translate(x, y);
  c.scale(w / Math.max(1, metrics.width), h / height);
  c.fillStyle = ink;
  c.fillText(text, 0, height / 2);
  c.restore();
}

/** Use the same two tiers and ribbon lights as the upright stadium. */
function seats(c: C, cam: FieldCam, theme: FieldTheme) {
  const { wall, wallW, wallH, wallK } = stand(theme.homeC1, theme.awayC1, theme.homeC2, 24, 8, 1.02, 144);
  const sheet = document.createElement('canvas');
  sheet.width = wallW;
  sheet.height = wallH * wallK;
  try {
    const source = sheet.getContext('2d')!;
    source.putImageData(new ImageData(new Uint8ClampedArray(wall.buffer), sheet.width, sheet.height), 0, 0);
    c.imageSmoothingEnabled = true;
    const far = fieldAt(cam, FIELD_W + 6, 0).y;
    const near = fieldAt(cam, -6, 0).y;
    const first = fieldAt(cam, 0, -13).x;
    const last = fieldAt(cam, 0, 113).x;
    // Seats face the field at the back of each end zone.
    for (const sign of [-1, 1]) {
      c.save();
      c.translate(sign === 1 ? last : first, sign === 1 ? far : near);
      c.rotate(sign * Math.PI / 2);
      const depth = sign === 1 ? cam.W - last : first;
      // Crop a section for each end, keeping the seats the same size even
      // where there is space for a second bank behind the uprights.
      const tier = depth > 22 * cam.k ? depth / 2 : depth;
      const sw = Math.min(sheet.width, sheet.height * (near - far) / tier);
      for (let d = 0; d < depth; d += tier)
        c.drawImage(sheet, 0, 0, sw, sheet.height, 0, -d - tier, near - far, tier + 0.5);
      c.restore();
    }
    for (const x of [0, cam.W / 2]) c.drawImage(sheet, x, 0, cam.W / 2 + 0.5, far);
    c.save();
    c.translate(cam.W, cam.H);
    c.rotate(Math.PI);
    for (const x of [0, cam.W / 2]) c.drawImage(sheet, x, 0, cam.W / 2 + 0.5, cam.H - near);
    c.restore();
    // A dark lip pushes the spectator contrast below that of the live play.
    band(c, 0, 0, cam.W, far, ['#0b1c3899', '#09132422', '#09132409']);
  } finally {
    sheet.width = sheet.height = 1;
  }
}

/** The PS inlay faces the near seats. Leave the centre stripe clear. */
function midfield(c: C, team: string, trim: string) {
  c.save();
  c.translate(50, -mid);
  c.globalAlpha = 0.79;
  for (const [r, ink] of [[5.75, navy], [5.56, trim], [5.4, navy], [5, white], [4.88, team]] as const) {
    c.fillStyle = ink;
    c.beginPath();
    c.arc(0, 0, r, 0, 2 * Math.PI);
    c.fill();
  }
  c.fillStyle = '#06132ba8';
  c.beginPath();
  c.arc(0, 0, 4.88, 0, 2 * Math.PI);
  c.fill();
  c.transform(1, 0, -0.18, 1, 0, 0);
  for (const i of [-1, 0, 1]) {
    c.fillStyle = i === 0 ? white : trim;
    c.fillRect(i * 1.23 - 0.41, -3.76 + Math.abs(i) * 0.33, 0.82, 1.54 - Math.abs(i) * 0.33);
  }
  mark(c, 'P', -1.8, 0.08, 3.08, 2.94, white);
  mark(c, 'S', 1.8, 0.08, 3.08, 2.94, white);
  c.fillStyle = trim;
  for (const x of [-2.67, 0.47]) c.fillRect(x, 2.36, 2.2, 0.47);
  c.restore();
}

function numbers(c: C) {
  for (let line = 10; line < 100; line += 10) {
    const first = String(Math.min(line, 100 - line) / 10);
    for (const far of [false, true]) {
      c.save();
      c.translate(line, far ? -FIELD_W + 8.7 : -8.7);
      if (far) c.rotate(Math.PI);
      // Keep the stripe visible through the gap between the digits.
      mark(c, first, -1.1, 0, 1.63, 2.88, '#f7ffefdb');
      mark(c, '0', 1.1, 0, 1.63, 2.88, '#f7ffefdb');
      const dir = Math.sign(line - 50) * (far ? -1 : 1);
      if (dir) {
        c.fillStyle = '#f7ffefdb';
        c.beginPath();
        c.moveTo(dir * 2.36, -1.36);
        c.lineTo(dir * 3.05, -0.85);
        c.lineTo(dir * 2.36, -0.34);
        c.fill();
      }
      c.restore();
    }
  }
}

function endZone(c: C, line: number, name: string, team: string, trim: string) {
  c.save();
  c.translate(line, -mid);
  c.rotate(line < 0 ? Math.PI / 2 : -Math.PI / 2);
  c.fillStyle = team;
  c.fillRect(-mid, -5, FIELD_W, 10);
  band(c, -mid, -5, FIELD_W, 10, ['#08162c77', '#08162c33', '#08162c66']);
  c.fillStyle = trim;
  for (const side of [-1, 1]) {
    c.fillRect(side * (mid - 2.4) - 0.7, -4.3, 1.4, 8.6);
    c.fillRect(side * (mid - 3.9) - 0.18, -4.3, 0.36, 8.6);
  }
  const title = (name || 'PS').toUpperCase().slice(0, 16);
  const width = Math.min(41, Math.max(13, 5.5 * title.length));
  mark(c, title, 0.16, 0.24, width, 5.8, navy);
  mark(c, title, 0, 0, width, 5.8, white);
  c.restore();
}

function bench(c: C, side: number, jersey: string, accent: string) {
  c.save();
  c.translate(0, side < 0 ? -FIELD_W : 0);
  c.scale(1, side);
  c.fillStyle = '#e8efdb';
  c.fillRect(-10.3, 0, 120.6, 0.73);
  c.fillStyle = '#e9ede391';
  for (let y = 0; y < 100; y += 2) c.fillRect(y, 3.8, 1, 0.13);
  c.fillRect(25, 2.14, 50, 0.1);
  for (const y of [25, 75]) c.fillRect(y, 2.14, 0.1, 1.65);
  for (let i = 0; i <= 100; i += 10) {
    c.fillStyle = navy;
    c.fillRect(i - 0.77, 1.1, 1.54, 1.4);
    c.save();
    c.translate(i, 1.8);
    c.scale(1, side);
    mark(c, String(Math.min(i, 100 - i) || 'G'), 0, 0, i && i < 100 ? 1.1 : 0.7, 0.96, '#ffc15e');
    c.restore();
  }
  for (let i = 26; i < 74; i += 6) {
    c.fillStyle = '#102332';
    c.fillRect(i, 4, 4.92, 1.72);
    c.fillStyle = '#a4b3c1';
    c.fillRect(i, 4.1, 4.78, 0.51);
    c.fillStyle = '#cf592e';
    c.fillRect(i + 4.92, 4.1, 0.77, 1.05);
    c.fillStyle = '#d8ebee';
    c.fillRect(i + 4.91, 4.97, 0.8, 0.24);
    for (let j = 0; j < 4; j++) {
      const x = i + 0.55 + 1.1 * j;
      const y = 3.8 + Math.sin(x * 5.3) * 0.55;
      c.fillStyle = '#06142285';
      c.fillRect(x - 0.44, y - 0.43, 1, 1.16);
      c.fillStyle = j === 2 ? accent : jersey;
      c.fillRect(x - 0.38, y - 0.49, 0.76, 0.87);
      c.fillStyle = '#e1e4e8';
      c.beginPath();
      c.arc(x, y + 0.32, 0.22, 0, 2 * Math.PI);
      c.fill();
    }
  }
  c.restore();
}

export function makeSideline(view: FieldCam, theme: FieldTheme) {
  const cam = sidelineFrame(view);
  const canvas = document.createElement('canvas');
  canvas.width = cam.W;
  canvas.height = cam.H;
  try {
    paint(canvas.getContext('2d')!, cam, theme);
    return { canvas, cam };
  } catch (error) {
    canvas.width = canvas.height = 1;
    throw error;
  }
}

function paint(c: C, cam: FieldCam, theme: FieldTheme) {
  c.fillStyle = '#1b4035';
  c.fillRect(0, 0, cam.W, cam.H);
  seats(c, cam, theme);
  c.save();
  // Horizontal canvas axis = downfield. Negative canvas y = far sideline.
  c.setTransform(cam.k, 0, 0, cam.k * Math.sin(cam.pitch), cam.ax, cam.ay);
  for (let i = 0; i < 100; i += 5) {
    c.fillStyle = i % 10 === 0 ? '#3e8140' : '#39783c';
    c.fillRect(i, -FIELD_W, 5.05, FIELD_W);
  }
  // Fixed mower passes and pools of light keep the ground calm on a pan.
  for (let i = 0; i < 350; i++) {
    c.fillStyle = i % 3 ? '#f8fbc106' : '#05271910';
    c.fillRect(0, -FIELD_W * (i / 350), 100, 0.06 + 0.035 * Math.cos(i * 3.7));
  }
  band(c, 0, -FIELD_W, 100, FIELD_W, ['#06172b50', '#0030250b', '#f7fea909', '#0030250b', '#03152851']);
  for (const x of [22, 78]) {
    const lights = c.createRadialGradient(x, -mid, 0, x, -mid, 29);
    lights.addColorStop(0, '#edffae1b');
    lights.addColorStop(1, '#edffae00');
    c.fillStyle = lights;
    c.fillRect(0, -FIELD_W, 100, FIELD_W);
  }
  midfield(c, theme.homeC1, theme.homeC2);
  numbers(c);
  endZone(c, -5, theme.homeName, theme.homeC1, theme.homeC2);
  endZone(c, 105, theme.awayName, theme.awayC1, theme.awayC2);
  bench(c, -1, theme.homeC1, theme.homeC2);
  bench(c, 1, theme.awayC1, theme.awayC2);
  c.fillStyle = '#ebf3e7';
  for (const x of [-10.55, 110]) c.fillRect(x, -FIELD_W, 0.55, FIELD_W);
  c.restore();
  // Identical world-space hashes, yard lines and goal lines to portrait.
  gridLines(c, (x, y) => ({ ...fieldAt(cam, x, y), s: cam.k }), cam.H, FIELD_W);
}

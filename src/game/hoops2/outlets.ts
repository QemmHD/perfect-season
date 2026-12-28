// Codex (OpenAI), Astra. A pass should be possible even when an outlet is
// outside a narrow portrait camera. Positions are screen pixels throughout.
import type { SafeBox } from './camera';

export interface Outlet {
  idx: number;
  x: number;
  y: number;
  text: string;
  selected: boolean;
}

export interface Wing extends Outlet {
  left: boolean;
}

export function wings(outlets: Outlet[], w: number, box: SafeBox): Wing[] {
  const off = outlets.filter((o) => o.x < 9 || o.x > w - 9);
  if (!off.length) return [];
  const result: Wing[] = [];
  const low = Math.max(box.hudBottom ?? 0, box.safeTop) + 24;
  const high = Math.max(low, box.safeBottom - 24);
  // Keep visible teammates' bodies clear of edge taps as far as possible.
  // Top/bottom taps always retain a 22px radius inside the HUD.
  for (const left of [true, false]) {
    const x = left ? 23 : w - 23;
    const list = off.filter((o) => o.x < 9 === left).sort((a, b) => Number(b.selected) - Number(a.selected) || a.y - b.y);
    const near = outlets.filter((o) => Math.abs(o.x - x) < 36 && o.x >= 9 && o.x <= w - 9);
    for (const o of list) {
      const ideal = Math.max(low, Math.min(high, Math.round(o.y)));
      let y = ideal;
      let best = Infinity;
      const steps = Math.ceil((high - low) / 4);
      for (let k = 0; k <= steps; k++) {
        for (const sign of [-1, 1]) {
          const q = Math.min(high, Math.max(low, ideal + sign * 4 * k));
          const cost =
            Math.abs(q - ideal) +
            (result.some((r) => r.left === left && Math.abs(r.y - q) < 45) ? 1000 : 0) +
            (near.some((r) => Math.abs(r.y - q) < 34) ? 130 : 0);
          if (cost < best) {
            best = cost;
            y = q;
          }
        }
        if (k * 4 > best) break;
      }
      if (best < 1000) result.push({ ...o, x, y, left });
    }
  }
  return result;
}

export function wingAt(markers: Wing[], x: number, y: number): number | null {
  return markers.find((m) => Math.abs(x - m.x) <= 22 && Math.abs(y - m.y) <= 22)?.idx ?? null;
}

export function drawWings(ctx: CanvasRenderingContext2D, markers: Wing[]) {
  if (!markers.length) return;
  ctx.save();
  ctx.font = 'italic 900 11px Archivo, Arial, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  for (const m of markers) {
    const x = m.x,
      y = m.y;
    const dir = m.left ? -1 : 1;
    ctx.beginPath();
    ctx.moveTo(x + dir * 21, y);
    ctx.lineTo(x + dir * 13, y - 10);
    ctx.lineTo(x - dir * 17, y - 10);
    ctx.lineTo(x - dir * 17, y + 10);
    ctx.lineTo(x + dir * 13, y + 10);
    ctx.closePath();
    ctx.fillStyle = m.selected ? '#54f5d3' : 'rgba(4,26,32,0.9)';
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = m.selected ? '#06302d' : '#67e9d5';
    ctx.stroke();
    ctx.fillStyle = m.selected ? '#06302d' : '#f5fffd';
    ctx.fillText(m.text, x - dir * 3, y + 1, 26);
  }
  ctx.restore();
}

// Codex (OpenAI) · A committed first touch, drawn on the playing surface
// alongside the receiving player. No timing loop, input or animation of its own.
interface Point {
  x: number;
  y: number;
}
export function receiveMark(ctx: CanvasRenderingContext2D, spot: Point, side: Point, radius: number, spin = false) {
  ctx.save();
  ctx.translate(Math.round(spot.x), Math.round(spot.y));
  const angle = Math.atan2(side.y - spot.y, side.x - spot.x);
  if (!spin) ctx.rotate(angle);
  const x = Math.max(8, radius) + 4;
  ctx.beginPath();
  if (spin) {
    ctx.arc(x + 3, -1, 5, -Math.PI * 0.48, Math.PI * 1.38);
    ctx.moveTo(x - 1, -2);
    ctx.lineTo(x + 1, -6);
    ctx.lineTo(x - 3, -8);
  } else {
    for (const k of [x, x + 5]) {
      ctx.moveTo(k, -4);
      ctx.lineTo(k + 4, 0);
      ctx.lineTo(k, 4);
    }
  }
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#03242a';
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.strokeStyle = '#75ffdc';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
}

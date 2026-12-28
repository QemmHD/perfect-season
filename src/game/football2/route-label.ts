// Codex (OpenAI) · Let the name float a few pixels along the line before
// moving it up. A pointer still lands over the original helmet, including when
// the wideout and slot line up close to a sideline.
export interface RouteBox {
  x: number;
  y: number;
  w: number;
}
export function routeLabel(x: number, y: number, w: number, width: number, prior: readonly RouteBox[]): RouteBox {
  const preferred = Math.round(x - w / 2);
  const left = Math.max(3, Math.ceil(x - w + 5));
  const right = Math.min(width - w - 3, Math.floor(x - 5));
  const clamp = (n: number) => Math.max(3, Math.min(width - w - 3, Math.max(left, Math.min(right, n))));
  const anchor = clamp(preferred);
  const start = Math.round(y - 8);
  let row = start;
  for (let level = 0; level <= prior.length; level++) {
    const near = prior.filter((other) => Math.abs(other.y - row) < 21);
    if (near.length === 0) return { x: anchor, y: row, w };
    let cost = Infinity,
      best = anchor;
    for (const test of [anchor, ...near.flatMap((a) => [a.x + a.w + 3, a.x - w - 3])]) {
      const candidate = clamp(test);
      if (near.some((a) => candidate < a.x + a.w + 3 && a.x < candidate + w + 3)) continue;
      const displacement = Math.abs(candidate - anchor);
      if (displacement < cost) {
        cost = displacement;
        best = candidate;
      }
    }
    if (Number.isFinite(cost)) return { x: best, y: row, w };
    // Clear at least one whole row even when the two receivers are on
    // different depth lines. A fixed step can hit the same box twice.
    row = Math.min(...near.map((a) => a.y)) - 22;
  }
  return { x: anchor, y: start, w };
}

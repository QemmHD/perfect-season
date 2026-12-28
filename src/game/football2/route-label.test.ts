import { describe, it, expect } from 'vitest';
import { routeLabel, type RouteBox } from './route-label';

describe('Astra route names', () => {
  it('fits the nearby slot on the same line at 320 px when there is room', () => {
    const wide = routeLabel(23, 223, 62, 320, []);
    const slot = routeLabel(82, 230, 50, 320, [wide]);
    expect(slot.y).toBe(222);
    expect(slot.x).toBeGreaterThanOrEqual(wide.x + wide.w + 3);
    expect(slot.x).toBeLessThan(82);
    expect(slot.x + slot.w).toBeGreaterThan(82);
  });
  it('keeps five stacked calls within both edges and off one another', () => {
    for (const width of [320, 375, 393, 640, 844])
      for (let group = 0; group < 21; group++) {
        const prior: RouteBox[] = [];
        for (let j = 0; j < 5; j++) {
          const x = Math.min(width - 5, Math.max(5, width * (group / 20) + Math.sin(group * j) * 27));
          const r = routeLabel(x, 198 + Math.cos(group * j) * 17, 40 + j * 12, width, prior);
          if (r.x < 3 || r.x + r.w > width - 3 || r.y < 64 || r.x > x || r.x + r.w < x)
            throw new Error(JSON.stringify({ r, x, width }));
          if (prior.some((a) => Math.abs(a.y - r.y) < 21 && r.x < a.x + a.w + 3 && a.x < r.x + r.w + 3))
            throw new Error('overlap');
          prior.push(r);
        }
      }
  });
});

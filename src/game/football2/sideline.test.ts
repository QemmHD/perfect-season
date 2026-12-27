// Codex (OpenAI) · No DOM or live match needed to exercise the camera limits.
import { describe, expect, it } from 'vitest';
import { fieldAt, fieldCam, FIELD_W } from '../pixel/field';
import { sidelineFrame } from './sideline';

describe('sideline field cache', () => {
  for (const [w, h] of [[568, 320], [667, 375], [844, 390], [956, 440]]) {
    it('covers the live follow at both ends of ' + w + ' × ' + h + ' and registers every painted line', () => {
      for (const fx of [20, FIELD_W / 2, FIELD_W - 20]) {
        for (const fy of [-7, 25, 100, 104]) {
          const view = fieldCam(w, h, fx, fy);
          const cache = sidelineFrame(view);
          const origin = fieldAt(cache, fx, fy);
          const dx = Math.round(view.ax - origin.x);
          const dy = Math.round(view.ay - origin.y);
          expect(cache.W * cache.H * 4).toBeLessThan(8 * 1024 * 1024);
          expect(dx).toBeLessThanOrEqual(0);
          expect(dy).toBeLessThanOrEqual(0);
          expect(cache.W + dx).toBeGreaterThanOrEqual(w);
          expect(cache.H + dy).toBeGreaterThanOrEqual(h);
          for (let y = 0; y <= 100; y += 5) {
            for (const x of [0, FIELD_W]) {
              const projected = fieldAt(view, x, y);
              const painted = fieldAt(cache, x, y);
              expect(Math.abs(painted.x + dx - projected.x)).toBeLessThanOrEqual(0.501);
              expect(Math.abs(painted.y + dy - projected.y)).toBeLessThanOrEqual(0.501);
            }
          }
        }
      }
    });
  }
});

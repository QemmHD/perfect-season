// Codex (OpenAI) · check the join to the back wall and the floor path
// without a DOM. Exact geometry from native and script texture headers.
import { describe, expect, it } from 'vitest';
import type { FieldTex } from '../pixel/persp';
import { camOf, camStart, camStep, project } from './camera';
import { drawCourtFloor } from './floor';
import { sideStands } from './sideline';

describe('sideline seating', () => {
  it('covers both arena corners without drawing over the hardwood', () => {
    const FLOOR = 7, SKY = 1, CROWD = 88, VOID = 9;
    const tex: FieldTex = {
      wallY: 56, wallH: 24, wallK: 14, wallW: 1512,
      wall: new Uint32Array(1512 * 14 * 24).fill(CROWD), x0: -32, y0: 56,
      lv: [16, 8, 4].map(k => ({
        px: new Uint32Array(64 * k * 88 * k).fill(FLOOR), k, w: 64 * k, h: 88 * k,
      })),
      sky: new Uint32Array(256).fill(SKY), dark: VOID,
    };
    const rim = { cx: 41.75, cz: 0, h: 10 };
    for (const [W,H,safeTop,safeBottom] of [[852,393,100,369],[375,667,76,404],[568,320,100,296]]) {
      const box = { safeTop, safeBottom, land: W > H, hudBottom: safeTop - 6 };
      for (const q of [1,2]) {
        const cols = Math.ceil(W/q);
        const out = new Uint32Array(cols * Math.ceil(H/q));
        for (const yaw of [-0.21, 0.21]) for (const mode of ['live','close','wide'] as const) {
          const at = { cx: 0, cz: yaw < 0 ? 24 : -24 };
          const state = camStep(camStart(), {
            W,H,box,rim,yaw,zoom:1,mode,subject:{ at,ball:at,shot:false,flying:false },
          }, 1/60);
          const c = camOf(state,W,H,box);
          drawCourtFloor(c,tex,out,q);
          sideStands(c,tex,out,q);
          expect(out.includes(VOID)).toBe(false);
          expect(out.includes(0)).toBe(false);
          expect(out.includes(CROWD)).toBe(true);
          const spot = project(c,at.cx,at.cz);
          expect(out[Math.floor(spot.y/q)*cols + Math.floor(spot.x/q)]).toBe(FLOOR);
        }
      }
    }
  });
});

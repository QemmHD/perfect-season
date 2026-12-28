import { describe, it, expect } from 'vitest';
import { camStep, newCamState, subjectOf, widthAt, standsShare, CAM } from './camera';
import { setupAttack } from './engine';
import { PRESETS, viewOf, SCENARIOS } from './camera.test-util';
import { squadFor } from './squads.test-util';
import { project } from '../pixel/persp';

describe('Astra football pitch framing', () => {
  const us = squadFor('read', 81),
    them = squadFor('respond', 80);
  it('keeps the controlled player clear of the thumbs in each lens', () => {
    for (const device of PRESETS) {
      for (const scenario of SCENARIOS) {
        const a = setupAttack(scenario, us, them, 'astra-' + scenario);
        const sub = subjectOf(a);
        const v = viewOf(device);
        const widths = (['wide', 'live', 'close'] as const).map((mode) => {
          const cam = camStep(newCamState(), a, { ...v, mode }, 1 / 60, 0);
          const q = project(cam, sub.x, sub.y);
          expect(q.y).toBeLessThan(v.safe.y + v.safe.h);
          expect(q.x).toBeGreaterThan(12);
          expect(q.x).toBeLessThan(device.W - 12);
          expect(standsShare(cam)).toBeLessThanOrEqual(CAM.stands + 0.001);
          return widthAt(cam, sub);
        });
        expect(widths[0]).toBeGreaterThan(widths[1]);
        expect(widths[1]).toBeGreaterThan(widths[2]);
      }
    }
  });
  it('smooths each tactical zoom change instead of stepping on the decision frame', () => {
    const a = setupAttack('corner', us, them, 'corner-pan');
    const state = newCamState();
    const v = viewOf(PRESETS[0]);
    camStep(state, a, v, 1 / 60, 0);
    const before = state.lensZoom!;
    a.setPiece = null;
    camStep(state, a, v, 1 / 60, 0.3);
    expect(state.zoom).toBeGreaterThan(before);
    expect(state.lensZoom!).toBeGreaterThan(before);
    expect(state.lensZoom!).toBeLessThan(state.zoom);
  });
});

import { describe, it, expect } from 'vitest';
import { meterPosition, timingLabel } from './timing';
import { touchTime } from '../touch-clock';

describe('Astra touch clock', () => {
  it('scores the same lift on a 30, 60 or 120 Hz display with irregular input delivery', () => {
    const t = 2.444;
    const event = 2444;
    for (const hz of [30, 60, 120]) {
      for (const lag of [0, 3, 10, 19, 55, 109]) {
        const at = Math.floor((event + lag) * hz / 1000) * 1000 / hz;
        const p = { t: Math.floor(at * 0.06) / 60 };
        const frame = { p, at, remainder: at / 1000 - p.t, speed: 1 };
        expect(touchTime(p, frame, event, event + lag, true)).toBeCloseTo(t - 0.012, 6);
      }
    }
  });
  it('handles time origins, replay transitions, pause, slow time and stale events', () => {
    const p = { t: 1.5 };
    const frame = { p, at: 2500, remainder: 0.005, speed: 0.5 };
    expect(touchTime(p, frame, 2480, 2501)).toBeCloseTo(1.495);
    expect(touchTime(p, frame, 1900000000000, 2510)).toBeCloseTo(1.51);
    expect(touchTime(p, frame, NaN, 2510)).toBeCloseTo(1.51);
    expect(touchTime(p, frame, 2510, 2900)).toBe(1.5);
    expect(touchTime({t: 0}, frame, 2510, 2515)).toBe(0);
    expect(touchTime(p, null, 2510, 2515)).toBe(1.5);
    expect(touchTime(p, { ...frame, speed: 0 }, 2510, 2515)).toBe(1.5);
  });
  it('freezes on the judged release rather than the previous frame or a later layup apex', () => {
    for (const top of [0.42, 0.45, 0.52, 0.59]) {
      expect(meterPosition(top, 1, 0)).toBeCloseTo(1 / 1.3);
      expect(meterPosition(top, top + 0.1, -0.2)).toBeCloseTo(meterPosition(top, top - 0.05));
      expect(meterPosition(top, -0.02)).toBe(0);
    }
    expect(timingLabel(-0.128)).toBe('32 MS EARLY');
    expect(timingLabel(0.112)).toBe('28 MS LATE');
  });
});

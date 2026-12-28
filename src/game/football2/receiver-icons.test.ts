// Claude (nfl-2 review fix): the name chips' fan-out separates every overlapping pair, not only
// neighbours in x (a chip at another height between two stacked ones used to hide the overlap).
import { describe, expect, it } from 'vitest';
import { fanOut, ICON_HIT, nameFit, paintedReceiver, pocketTargets, receiverLabel, spaceReceivers } from './ReceiverIcons';
import type { Body } from './types';

describe('receiver names on a phone', () => {
  const body = (id: number, slot: string, name: string, num: number | null, key = 'card') =>
    ({ id, slot, p: { id: key, name, num } }) as Body;

  it('retains surnames and uses unique route IDs for identical names and backups', () => {
    const group = [
      body(1, 'X', 'D. Robinson Jr. (2020)', 3),
      body(2, 'SL', 'WR #84', 84, 'depth:SLOT:47'),
      body(3, 'RB', 'J. Miller', 10),
      body(4, 'TE', 'R. Brown', 84),
      body(5, 'Z', 'K. Brown', null),
    ];
    expect(group.map(b => receiverLabel(b, group))).toEqual(['ROBINSON', 'SL 84', 'MILLER', 'TE 84', 'Z']);
  });

  it('fits five crossing routes on a 320 px phone and restores full labels on rotation', () => {
    const limit = Math.floor((320 - 24) / 5);
    expect(nameFit(70, 29, limit)).toEqual({ compact: false, scale: 47 / 70, width: 47 });
    expect(nameFit(110, 29, limit)).toEqual({ compact: true, scale: 1, width: 29 });
    expect(nameFit(110, 29, 140)).toEqual({ compact: false, scale: 1, width: 110 });
  });
});

/** every pair whose touch areas would overlap after the fan */
function overlaps(xs: number[], ys: number[]) {
  const out: [number, number][] = [];
  for (let i = 0; i < xs.length; i++) for (let j = i + 1; j < xs.length; j++) if (Math.abs(ys[i] - ys[j]) < ICON_HIT && Math.abs(xs[i] - xs[j]) < ICON_HIT) out.push([i, j]);
  return out;
}

describe('fanOut', () => {
  it('separates two stacked chips with a third at another height between them in x (the landscape case)', () => {
    // CARR 279,187 and #89 270,187 overlap; MOSES 278,109 sits between them in x order
    const xs = [163, 279, 270, 278, 256],
      ys = [187, 187, 187, 109, 141];
    expect(overlaps(xs, ys).length).toBeGreaterThan(0);
    const f = fanOut(xs, ys, 844);
    expect(overlaps(f, ys)).toEqual([]);
  });
  it('separates any pile of chips on a wide screen, and keeps them on it', () => {
    let seed = 7;
    const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let n = 0; n < 300; n++) {
      const k = 2 + Math.floor(r() * 4);
      const xs = Array.from({ length: k }, () => 60 + r() * 200),
        ys = Array.from({ length: k }, () => 100 + r() * 90);
      const f = fanOut(xs, ys, 844);
      expect(overlaps(f, ys)).toEqual([]);
      for (const x of f) {
        expect(x).toBeGreaterThanOrEqual(ICON_HIT / 2);
        expect(x).toBeLessThanOrEqual(844 - ICON_HIT / 2);
      }
    }
  });
  it('leaves chips that already clear each other where they are', () => {
    expect(fanOut([60, 160, 260], [200, 200, 200], 393)).toEqual([60, 160, 260]);
  });
});

describe('automatic target spacing', () => {
  it('keeps full-width targets off the passer when a back and two slants cross his lane', () => {
    // 844 × 390, 59px side cutouts. Earlier the RB label hid the QB from
    // y=217 to y=235, and both targets exchanged slots on adjacent frames.
    const half = [26, 39, 22, 29, 27];
    const qb = { x: 199, y: 207.8 };
    const target = pocketTargets([206, 367, 360, 366, 381], [241, 241, 241, 135, 176], half, 59, 785, 131, qb, []);
    for (let i = 0; i < target.x.length; i++) {
      const x = target.x[i], y = target.y[i];
      expect(y >= 131 && y <= 241).toBe(true);
      expect(x - half[i] >= 62 && x + half[i] <= 782).toBe(true);
      expect(y <= qb.y - 5 || Math.abs(x - qb.x) >= half[i] + 14).toBe(true);
      for (let j = 0; j < i; j++)
        if (Math.abs(y - target.y[j]) < ICON_HIT)
          expect(Math.abs(x - target.x[j])).toBeGreaterThan(half[i] + half[j] + 2);
    }
  });

  it('avoids swapping nearby targets when heads move by one pixel around a row boundary', () => {
    const qb = { x: 140, y: 175 };
    let prev: { x: number; y: number }[] = [];
    for (let t = 0; t < 20; t++) {
      const drift = t % 2;
      const { x, y } = pocketTargets([280 + t, 281 + t - drift * 2], [131, 175 + drift], [29, 27], 0, 568, 131, qb, prev);
      if (prev.length) for (let i = 0; i < x.length; i++)
        expect(Math.hypot(x[i] - prev[i].x, y[i] - prev[i].y)).toBeLessThan(5);
      expect(x[1] - x[0]).toBeGreaterThan(58);
      prev = x.map((v, i) => ({ x: v, y: y[i] }));
    }
  });

  it('respects the receiver under a delayed press if two crossing routes swap labels', () => {
    const a = { x: 230, y: 120 }, b = { x: 292, y: 120 };
    const before = new Map([[7, a], [9, b]]), now = new Map([[7, b], [9, a]]);
    const history = [{ at: 1170, centres: before }, { at: 1190, centres: now }];
    const widths = new Map([[7, 26], [9, 27]]);
    expect(paintedReceiver(history, now, widths, a, 1180, 1240)).toBe(7);
    expect(paintedReceiver(history, now, widths, b, 1180, 1240)).toBe(9);
    expect(paintedReceiver(history, now, widths, { x: 205, y: 120 }, 1180, 1240)).toBe(7);
    expect(paintedReceiver(history, now, widths, { x: 202, y: 120 }, 1180, 1240)).toBeNull();
    expect(paintedReceiver(history, now, widths, a, 1191, 1240)).toBeNull();
    expect(paintedReceiver(history, now, widths, a, 1180, 1380)).toBeNull();
    expect(paintedReceiver(history, now, widths, a, 1120, 1240)).toBeNull();
    now.delete(7);
    expect(paintedReceiver(history, now, widths, a, 1180, 1240)).toBeNull();
  });
  it('leaves open routes in place and centres a stack over the heads', () => {
    const half = [22, 22, 22];
    expect(spaceReceivers([60, 160, 260], [130, 130, 130], half, 0, 320)).toEqual([60, 160, 260]);
    expect(spaceReceivers([160, 160, 160], [130, 130, 130], half, 0, 320)).toEqual([112, 160, 208]);
    expect(spaceReceivers([88, 88, 88], [76, 131, 186], half, 0, 320)).toEqual([88, 88, 88]);
  });
  it('honours full target widths, five-way piles and landscape cutouts', () => {
    let seed = 27;
    const roll = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (const [left, right] of [[0, 320], [0, 393], [59, 785]]) {
      const limit = Math.floor((right - left - 24) / 5);
      for (let n = 0; n < 100; n++) {
        const half = Array.from({ length: 5 }, () => Math.min(limit, 44 + Math.floor(roll() * 56)) / 2);
        const xs = half.map(() => n % 3 ? roll() * right : n % 2 ? 0 : right);
        const ys = half.map(() => n % 3 ? 60 + Math.round(roll() * 100) : 120);
        const centres = spaceReceivers(xs, ys, half, left, right);
        for (const [i, x] of centres.entries()) {
          expect(x - half[i]).toBeGreaterThanOrEqual(left + 3);
          expect(x + half[i]).toBeLessThanOrEqual(right - 3);
          for (let j = 0; j < i; j++) {
            if (Math.abs(ys[i] - ys[j]) < ICON_HIT)
              expect(Math.abs(x - centres[j])).toBeGreaterThan(half[i] + half[j] + 2);
          }
        }
      }
    }
  });
});

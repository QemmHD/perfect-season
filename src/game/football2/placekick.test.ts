import { describe, it, expect } from 'vitest';
import { FootballCamera } from './camera';
import { newGame, startPlay } from './drive';
import { FIELD_W } from './engine';
import { fixtureTeams } from './sim-kit';
import { ballAt, laneShown } from './overlay';
import { setForKick, followThrough, kickPath, STRIKE, POSTS, HOLD_BACK } from './placekick';
import { KICK_RESULT } from './pacing';
import { project } from '../pixel/persp';

const kickWith = (los: number) => {
  const { off, def } = fixtureTeams('gold');
  const g = newGame(off, def, 'kick-camera');
  g.down = 4;
  g.ballOn = los;
  const p = startPlay(g, 'run');
  p.rb.p = g.off.k;
  setForKick(p);
  return p;
};

describe('Astra · placekicking', () => {
  it('meets the actual ground spot on contact and reaches the uprights in time for the result', () => {
    for (const los of [55, 69, 74, 86, 99]) {
      for (const pos of [0.3, 0.4, 0.5, 0.6, 0.7]) {
        const p = kickWith(los);
        expect(laneShown(p)).toBe(false);
        expect(p.carrier).toBeNull();
        p.ball = kickPath(p, pos, 0.2, true);
        p.rb.actAt = p.t;
        p.t += STRIKE;
        followThrough(p);
        const spot = ballAt(p, p.t)!;
        expect(spot.h).toBeLessThan(0.2);
        expect(spot.y).toBe(p.los - HOLD_BACK);
        expect(Math.hypot(spot.x - p.rb.x, spot.y - p.rb.y)).toBeLessThan(0.6);
        const result = ballAt(p, p.rb.actAt + KICK_RESULT)!;
        expect(result.y).toBeCloseTo(POSTS);
        expect(result.h).toBeGreaterThan(10 / 3);
        expect(Math.abs(result.x - FIELD_W / 2) < 3.0833).toBe(Math.abs(pos - 0.5) * 2 <= 0.2);
        if (pos !== 0.5) expect(Math.sign(result.x - FIELD_W / 2)).toBe(Math.sign(pos - 0.5));
        p.t = p.ball.t1 + 0.001;
        followThrough(p);
        expect(p.ball).toBeNull();
      }
    }
  });
  it('drops a short field goal before the posts', () => {
    const p = kickWith(35);
    expect(kickPath(p, 0.5, 0.2, false).to.y).toBeLessThan(POSTS);
  });
  it('reframes the approach above the meter even when the camera was already running', () => {
    for (const [W, H, top, bottom] of [
      [320, 568, 20, 0],
      [375, 667, 20, 0],
      [393, 852, 59, 34],
      [430, 932, 59, 34],
    ]) {
      for (const mode of ['live', 'wide', 'close'] as const)
        for (const reduced of [true, false]) {
          for (const los of [55, 74, 99]) {
            const p = kickWith(los);
            const c = new FootballCamera();
            const view = { W, H, mode, reduced, safe: { top: top + 56, bottom: H - bottom - 200 }, p, aim: null };
            c.update({ ...view, p: { ...p, placeKick: false } }, 0);
            const cam = c.update(view, 1 / 60);
            const boot = project(cam, p.rb.x, p.rb.y);
            const hold = project(cam, p.qb.x, p.qb.y);
            expect(boot.y).toBeLessThan(H - bottom - 114);
            expect(hold.y).toBeLessThan(boot.y);
            expect(hold.y).toBeGreaterThan(view.safe.top);
            expect(project(cam, p.bx, p.los).y).toBeGreaterThan(view.safe.top);
            expect(Math.abs(boot.x - W / 2)).toBeLessThan(W * 0.2);
          }
        }
    }
  });
});

import { describe, expect, it } from 'vitest';
import { project } from '../pixel/persp';
import { FootballCamera, wantOf } from './camera';
import { newGame, startPlay } from './drive';
import { FIELD_W, snap } from './engine';
import { fixtureTeams } from './sim-kit';

const fixture = () => {
  const t = fixtureTeams('gold');
  return startPlay(newGame(t.off, t.def, 'cam-test', 4), 'pass');
};

describe('Astra broadcast camera', () => {
  it('holds both splits clear of the touch edges pre-snap', () => {
    const p = fixture();
    for (const [W, H] of [
      [320, 568],
      [393, 852],
      [430, 932],
    ]) {
      for (const mode of ['wide', 'live', 'close'] as const) {
        const cam = new FootballCamera().update({ p, W, H, mode, safe: null, aim: null, reduced: false }, 0);
        for (const b of p.bodies.filter((b) => b.side === 'O')) {
          const q = project(cam, b.x, b.y);
          expect(Math.min(q.x, W - q.x)).toBeGreaterThan(22);
        }
      }
    }
  });
  it('sees a runner cut either way and avoids losing him on the sideline', () => {
    const p = fixture();
    snap(p);
    p.phase = 'run';
    p.carrier = p.rb;
    const v = { p, W: 393, H: 852, safe: { top: 115, bottom: 568 }, aim: null, reduced: false };
    for (const mode of ['wide', 'live', 'close'] as const) {
      const c = new FootballCamera();
      p.rb.x = p.bx;
      p.rb.vx = 7;
      expect(wantOf({ ...v, mode }).fx).toBeGreaterThan(p.bx);
      p.rb.vx = -7;
      expect(wantOf({ ...v, mode }).fx).toBeLessThan(p.bx);
      for (const x of [p.bx, 0.2, FIELD_W - 0.2]) {
        p.rb.x = x;
        const view = c.update({ ...v, mode }, 1 / 60);
        const q = project(view, p.rb.x, p.rb.y);
        expect(q.x).toBeGreaterThan(32);
        expect(q.x).toBeLessThan(361);
      }
      p.phase = 'dead';
      const last = [c.fx, c.fy, c.row, c.zoom];
      p.carrier = null;
      c.update({ ...v, mode }, 0.1);
      expect([c.fx, c.fy, c.row, c.zoom]).toEqual(last);
      p.phase = 'run';
      p.carrier = p.rb;
    }
  });
});

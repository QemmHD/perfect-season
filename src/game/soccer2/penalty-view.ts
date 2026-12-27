// Codex (OpenAI) · A set-piece camera, with no changes to the pitch, aim or collision geometry.
import { project, type PCam } from '../pixel/persp';
import { AIM_X, GH, GHALF, GX, PL, SPOT_Y } from './engine';
import type { Attack, Body } from './types';
import type { CamView } from './camera';

export function fromSpot(a: Attack): boolean {
  return a.setPiece?.kind === 'penalty' || a.strike?.info.kind === 'pen' || a.lastShot?.kind === 'pen';
}

export const STEP_BACK = 3.45;

/** Look just over the striker. Fit the two corners of the crossbar and both
 * feet at the start of the approach. Leave room for the dive and net bulge.
 * The same lens holds through contact, flight, a save and the goal reaction. */
export function penaltyLens({ W, H, safe, mode }: CamView) {
  const land = W > H;
  const pitch = land ? .27 : .475;
  const art = land ? 1 : 1.065;
  const height = art;
  const sn = Math.sin(pitch), cs = Math.cos(pitch);
  const f = Math.max(W * (land ? 2.85 : 3.85), 650);
  const cam: PCam = { W, H, cx: GX, cy: 0, ch: 0, pitch, f, hy: 0 };
  const frame = (s: number) => {
    cam.cy = PL - f / s * cs;
    cam.ch = f / s * sn;
    const corner = project(cam, GX + GHALF, PL, GH * height);
    const feet = project(cam, GX, SPOT_Y - STEP_BACK);
    return { w: 2 * (corner.x - W / 2), y: corner.y, h: feet.y - corner.y };
  };
  const width = Math.min(W - 2 * Math.max(safe.x, W - safe.x - safe.w), land ? H * .76 : W * .76);
  const pad = Math.min(22, safe.h * .085);
  const top = safe.y + pad, space = Math.max(2, safe.h - 2 * pad);
  let lo = .05, hi = 58;
  for (let i = 0; i < 13; i++) {
    const s = (lo + hi) / 2, box = frame(s);
    if (box.w > width || box.h > space) hi = s;
    else lo = s;
  }
  const fit = frame(lo * (mode === 'wide' ? .82 : mode === 'close' ? 1 : .94));
  cam.hy = top - fit.y + (space - fit.h) * .42;
  return { cam, art, height };
}

/** A visual stance, never the trajectory or the result. Opening the hips
 * gives a keeper a read. A feint, a rushed strike or a slip can still beat it. */
export interface Approach {
  lean: number;
  hold: number;
}

export function approachPose(a: Attack, b: Body, read?: Approach, left = false): Body {
  const meter = a.meter;
  const swinging = !!a.strike || a.lastShot?.kind === 'pen';
  const u = swinging ? 1 : meter ? Math.min(1, Math.max(0, (a.t - meter.t0) / Math.max(.16, read?.hold ?? meter.top))) : 0;
  const t = u * u * (1.75 - .75 * u);
  // The stance of a rival is independent of the shot's error. On a manual
  // kick keep the selected aim through contact, even after the meter clears.
  const info = a.strike?.info ?? a.lastShot;
  const lean = Math.max(-1, Math.min(1, read?.lean ?? meter?.aim?.x ??
    (info?.kind === 'pen' ? (info.aim.x - GX) / AIM_X : 0)));
  const foot = left ? -1 : 1;
  const side = lean < -.2 ? -1 : 1;
  // The motion clip makes contact .11 s after release. Plant next to the
  // ball, let the foot swing through, then transfer the weight forward.
  const follow = swinging && a.release ? Math.min(1, Math.max(0, (a.t - a.release.at - .11) / .25)) : 0;
  const x = GX - foot * (1.36 * (1 - t) + .32 * t) + lean * (.19 * t + .13 * follow);
  const y = SPOT_Y - STEP_BACK + (STEP_BACK - .46) * t + .38 * follow;
  const running = !!meter && u < .99;
  const speed = running ? Math.min(6.7, .8 + u * 10) : 0;
  const angle = foot * .27 * (1 - t) + (Math.abs(lean) > .2 ? .68 * side : 0) * Math.min(1, u * 3.6);
  return { ...b, x, y, fx: Math.sin(angle), fy: Math.cos(angle),
    vx: speed * .32 * foot, vy: speed, act: swinging ? b.act : running ? 'run' : 'set' };
}

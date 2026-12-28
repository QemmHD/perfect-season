// Codex (OpenAI). A posed ball shares the athlete's camera, occlusion and light.
// Carry a position in the hand's local frame rather than drawing on top of the
// jersey, so on a rear view the arm, torso and legs can all hide the ball.
import { put, toneOf, type Buf } from './raster';
import { LINER, LEATHER, PANEL, PEBBLE, LACE, SEAM } from './identity';
import type { P2, View } from './rig';

export type Prop = 'basketball' | 'pass' | 'carry' | 'catch' | 'strike';
export interface Equipment {
  prop: Prop;
  arm?: 'L' | 'R';
  ballOffset?: number;
}

export function heldBall(
  b: Buf, ox: number, oy: number, view: View, px: number, prop: Equipment, left: P2, right: P2,
) {
  const { prop: type, arm, ballOffset = -5 } = prop;
  const american = type === 'carry' || type === 'pass';
  const keeper = type === 'catch';
  const strike = type === 'strike';
  const cradle = ballOffset === -2 || type === 'carry';
  const side = arm === 'L' ? -1 : 1;
  const hand = keeper
    ? { x: (left.x + right.x) / 2, y: (left.y + right.y) / 2, d: (left.d + right.d) / 2 }
    : arm === 'L' ? left : right;
  const cf = Math.cos(view.facing), sf = Math.sin(view.facing);
  const cp = Math.cos(view.pitch), sp = Math.sin(view.pitch);
  const scale = px / 121;
  const r = (american ? 9 : 10.5) * scale;
  const across = side * scale * (strike ? 12 : cradle ? 4 : keeper ? 0 : 1);
  const forward = (strike ? 8 : keeper ? 4 : cradle ? 3 : 2) * scale;
  const hx = hand.x + ox + forward * cf - across * sf;
  const hz = forward * sf + across * cf;
  const down = (strike ? 5 : ballOffset) * scale;
  const hy = hand.y + oy + down * cp + hz * sp;
  const hd = hand.d + hz * cp - down * sp;
  // Local axes of the prop. The tapered pass points up and away from the
  // wrist, the tucked ball follows the angle of the forearm.
  const angle = type === 'pass' ? 0.55 : type === 'carry' ? -0.68 : 0.26;
  const ca = Math.cos(angle), sa = Math.sin(angle);
  const radius = r * (american ? 1.23 : 1.01);
  const sx = side * -sf, sy = side * -sp * cf, sz = side * cp * cf;
  const ax = sx * ca, ay = sy * ca + cp * sa, az = sz * ca + sp * sa;
  const bx = -sx * sa, by = -sy * sa + cp * ca, bz = -sz * sa + sp * ca;
  const a = american ? 1 / (1.19 * 1.19) : 1;
  const m = american ? 1 / (0.73 * 0.73) : 1;
  const k = a - m, qa = m + k * az * az;
  for (let y = Math.floor(hy-radius); y <= hy+radius; y++) {
    for (let x = Math.floor(hx-radius); x <= hx+radius; x++) {
      const dx = (x+0.5-hx)/r, dy = (hy-y-0.5)/r;
      const u0 = dx * ax + dy * ay;
      // Intersect the view ray with a rotated ellipsoid.
      const qb = u0 * az * k;
      const d = qb*qb - qa*(m*(dx*dx+dy*dy) + k*u0*u0 - 1);
      if (d < 0) continue;
      const z = (Math.sqrt(d)-qb)/qa;
      const u = u0 + z * az;
      const v = dx * bx + dy * by + z * bz;
      const w = dx * cf - dy * sf * sp + z * sf * cp;
      const nx = m * dx + k * ax * u, ny = m * dy + k * ay * u, nz = m * z + k * az * u;
      const l = Math.hypot(nx,ny,nz);
      const line = 0.62 / r;
      let material = PEBBLE;
      if (american) {
        material = LEATHER;
        if (Math.abs(v) < line || Math.abs(w) < line) material = SEAM;
        if (Math.abs(Math.abs(u) - 0.81) < 0.067 ||
            (w > 0.55 && Math.abs(v) < 0.165 && Math.abs(u) < 0.46 && Math.round(u*r)%2===0)) material = LACE;
      } else if (keeper || strike) {
        const ring = Math.abs(w);
        material = ring > 0.95 || (ring < 0.741 && Math.cos(5*Math.atan2(u,v)) > 0.31) ? LINER : PANEL;
      } else if (Math.abs(u) < line || Math.abs(v) < line ||
          Math.abs(Math.abs(u)-0.49 - 0.37*v*v) < line) {
        material = SEAM;
      }
      put(b,x,y,hd+z*r,material,toneOf(nx/l,ny/l,nz/l,0.05),8);
    }
  }
}

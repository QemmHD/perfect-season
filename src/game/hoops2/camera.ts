// The basketball broadcast camera (nba-3, V2 B.1.3; Claude 2026-11-16). Pure: no DOM, no clock, no
// engine state is changed, so the tests drive it with synthetic frames.
//
// A high three-quarter half-court view: the camera sits up behind the play, pitched about 55° down
// and yawed 12° off the rim line, so the man guarding the ball reads as his own silhouette instead
// of hiding behind the handler. The rim is pinned at 20-24% of the height; the handler sits near the
// middle (his median 50-55%); the zoom never changes near the rim (no zoom-in pile-ups); on a shot
// the camera holds the shooter and tilts 2% toward the rim; it never lets the handler or the rim
// leave the action-safe box that the HUD's geometry leaves free (`hud/geometry.ts`).
//
// Court coordinates are the engine's: `cx` along the floor toward the rim (feet), `cz` across it
// (+ to the right as you attack), `h` up. The camera is placed by two numbers: `a`, how far along
// its own across axis it has panned, and `b`, how far along its own forward axis. Panning on its
// own axes is what keeps the zoom fixed: a pan across never changes any point's depth.
import { ballPos } from './engine';
import type { CameraMode } from '../hud/prefs';
import type { Body, Possession } from './types';

export interface Pt2 {
  cx: number;
  cz: number;
}

/** Where the HUD leaves the court free (CSS px from the top of the game; `hud/geometry.ts`). */
export interface SafeBox {
  safeTop: number;
  safeBottom: number;
  land: boolean;
  /** the lowest edge of the HUD above the court (the Heat bar; sideways the toast line under it):
   * the rim keeps rimPad below it */
  hudBottom?: number;
}

/** `up`: you always attack up the screen (the default, on both ends). `v2b`: V2 B.1.3's variant,
 * your basket at the bottom while you defend (wired to the defense with nba-6). */
export type Orient = 'up' | 'v2b';

/** The fixed shape of the view (plan §3.8 camera rows). */
export const CAM = {
  /** look-down angle at the axis: 55° */
  pitch: (55 * Math.PI) / 180,
  /** the yaw off the rim line: 12° */
  yaw: (12 * Math.PI) / 180,
  /** half the lens's angle over the safe box's height */
  fov: 0.5,
  /** the rim's centre, as a share of the safe box down from its top (22% of the height at the two V2 sizes) */
  rimRow: 0.172,
  /** the fixed zoom: feet of floor (at the focus) the safe box's height spans */
  span: 39,
  /** the camera's axis, as a share of the safe box down from its top */
  axisRow: 0.5,
  /** the rim keeps this far below the HUD (the Heat bar or the toast line), the handler this far inside the box (px) */
  rimPad: 40,
  pad: 6,
  /** a handler's head (ft) for the safe box, and a body's shoulder width (ft) for the overlap rows */
  head: 7.5,
  shoulders: 1.7,
  /** lateral dead zone (ft) and the ball's share of the follow while it's in the air */
  dead: 3,
  ballShare: 0.35,
  /** damping rates (per second) for the pan across, along, the yaw, the zoom */
  kA: 5,
  kB: 8,
  kYaw: 4,
  // Settle to the close camera before a quick guard reaches the paint.
  kZoom: 8.6,
  /** the shot's tilt toward the rim (share of the height), Clutch's tighten, a replay's push-in */
  shotTilt: 0.02,
  /** the zoom is fixed within this many feet of the rim; past it, out toward half court (the tip-off
   * walk), it eases back by up to farOut over farRamp feet so the man and the rim both still fit */
  fixedWithin: 26,
  farRamp: 6,
  farOut: 0.25,
  clutch: 1.06,
  replay: 1.35,
  /** the side-to-side margin the handler and the rim (its backboard too) keep from the screen's edges (px) */
  edge: 34,
  rimEdge: 60,
} as const;

/** A placed camera: projects court points to screen pixels. */
export interface Cam3 {
  W: number;
  H: number;
  f: number;
  /** the axis row */
  hy: number;
  pitch: number;
  yaw: number;
  /** forward and screen-right on the floor (cx, cz) */
  fwd: Pt2;
  across: Pt2;
  /** the camera's position (cx, cz) and height */
  pos: Pt2;
  ch: number;
  /** px per foot at the focus, and the distance to it */
  s0: number;
  D: number;
}

export interface Shot {
  x: number;
  y: number;
  /** px per foot at that depth */
  s: number;
  /** depth along the axis */
  z: number;
}

/** Build the camera for a screen, its yaw and zoom, panned to (a, b). */
export function makeCam(W: number, H: number, box: SafeBox, yaw: number, zoom: number, a: number, b: number, tilt = 0): Cam3 {
  const pitch = CAM.pitch;
  // the lens, the zoom and the axis come from the safe box, so every phone (either way up) frames
  // the same floor inside it with the same perspective
  const boxH = Math.max(120, box.safeBottom - box.safeTop);
  // Codex (OpenAI) · On short portrait courts, foreshortening puts the
  // handler high in the frame. Narrow the field of view and bring the
  // floor a little closer together so the near basket holds its size.
  // Blend continuously as Safari's available play area changes.
  const short = box.land ? 0 : Math.min(1, Math.max(0, (424 - boxH) / 120));
  const f = boxH / 2 / Math.tan(CAM.fov - 0.12 * short);
  // Preserve space for the off-ball hand and return pass on short
  // landscape screens before the handler reaches the control band.
  const side = box.land ? Math.min(1, Math.max(0, (250 - boxH) / 54)) : 0;
  const s0 = (boxH / CAM.span) * zoom * (1 + 0.062 * short - 0.10 * side);
  const D = f / s0;
  const fwd = { cx: Math.cos(yaw), cz: Math.sin(yaw) };
  const across = { cx: -Math.sin(yaw), cz: Math.cos(yaw) };
  const F = { cx: a * across.cx + b * fwd.cx, cz: a * across.cz + b * fwd.cz };
  const back = D * Math.cos(pitch);
  return { W, H, f, hy: box.safeTop + boxH * CAM.axisRow + H * tilt, pitch, yaw, fwd, across, pos: { cx: F.cx - back * fwd.cx, cz: F.cz - back * fwd.cz }, ch: D * Math.sin(pitch), s0, D };
}

/** A court point (along, across, up) on screen. */
export function project(c: Cam3, cx: number, cz: number, h = 0): Shot {
  const rx = cx - c.pos.cx;
  const rz = cz - c.pos.cz;
  const df = rx * c.fwd.cx + rz * c.fwd.cz;
  const dx = rx * c.across.cx + rz * c.across.cz;
  const dz = h - c.ch;
  const cs = Math.cos(c.pitch);
  const sn = Math.sin(c.pitch);
  const z = Math.max(0.5, df * cs - dz * sn);
  const u = df * sn + dz * cs;
  return { x: c.W / 2 + (c.f * dx) / z, y: c.hy - (c.f * u) / z, s: c.f / z, z };
}

/** How far from the camera a court point is, along the floor (for drawing far to near). */
export const depthOf = (c: Cam3, cx: number, cz: number) => (cx - c.pos.cx) * c.fwd.cx + (cz - c.pos.cz) * c.fwd.cz;

/** The look-down angle at a court point (steep up close, shallow far away). */
export const pitchAt = (c: Cam3, cx: number, cz: number) => Math.atan2(c.ch, Math.max(1, depthOf(c, cx, cz)));

/** A screen direction with yaw alone, e.g. before the controlled player is known. */
export function screenToCourt(c: Pick<Cam3, 'fwd' | 'across'>, x: number, y: number): Pt2 {
  return { cx: -y * c.fwd.cx + x * c.across.cx, cz: -y * c.fwd.cz + x * c.across.cz };
}

/** Codex (OpenAI). Convert a stick direction at this player's feet. Pitch
 * compresses the lane. Off the camera axis, running forward also drifts
 * toward the vanishing point. Reverse both effects of project() before
 * rotating by yaw, then restore the thumb's exact analog magnitude. */
export function screenToCourtAt(c: Cam3, at: Pt2, x: number, y: number): Pt2 {
  if (!x && !y) return { cx: 0, cz: 0 };
  const foot = project(c, at.cx, at.cz);
  const cos = Math.cos(c.pitch);
  const forward = -y / (Math.sin(c.pitch) - (c.hy - foot.y) * cos / c.f);
  const across = x + (foot.x - c.W / 2) * cos * forward / c.f;
  const scale = Math.hypot(x, y) / Math.hypot(across, forward);
  return screenToCourt(c, across * scale, -forward * scale);
}

/**
 * A body's facing as the sprite sheet's direction index: 0 is facing the camera's forward, counting
 * round to the right (the drawing's own convention: atan2(-forward, right)).
 */
export function facingAngle(c: Pick<Cam3, 'fwd' | 'across'>, face: number): number {
  const dcx = Math.cos(face);
  const dcz = Math.sin(face);
  const f = dcx * c.fwd.cx + dcz * c.fwd.cz;
  const r = dcx * c.across.cx + dcz * c.across.cz;
  return Math.atan2(-f, r);
}

export function facingIndex(c: Pick<Cam3, 'fwd' | 'across'>, face: number, dirs: number): number {
  return (Math.round((facingAngle(c, face) / (Math.PI * 2)) * dirs) + dirs) % dirs;
}

/**
 * The forward offset of a point at height `h` from the focus that puts it on screen row `y`
 * (the inverse of `project` along the axis; the across pan doesn't enter).
 */
export function rowOffset(c: Pick<Cam3, 'f' | 'hy' | 'pitch' | 'D'>, y: number, h: number): number {
  const cs = Math.cos(c.pitch);
  const sn = Math.sin(c.pitch);
  const Y = (c.hy - y) / c.f;
  return (h * cs - Y * (c.D - h * sn)) / (Y * cs - sn);
}

/** What the camera follows this frame. */
export interface Subject {
  /** the man with the ball (or the shooter while his shot is up, or the man boxing out) */
  at: Pt2 | null;
  /** the ball on the floor (its shadow) */
  ball: Pt2;
  /** the ball's in the air (a pass or a shot): the follow leans toward it */
  flying: boolean;
  /** a jump shot's in the air: hold on the shooter, tilt toward the rim */
  shot: boolean;
  /** A live dribble can lead the pan. Never lead a jump shot or the meter. */
  lead?: Pt2;
  /** A fixed bearing from the gather through release keeps the stick and meter stable. */
  locked?: boolean;
  /** Passing options in play, used for a soft lateral pan only. */
  outlets?: readonly Pt2[];
  /** Also fit the user-controlled defender on a local defensive possession. */
  defender?: Pt2;
  /** The user is steering this defender directly while the rival dribbles. */
  steering?: boolean;
}

export interface CamState {
  a: number;
  b: number;
  yaw: number;
  zoom: number;
  tilt: number;
  ready: boolean;
}

export const camStart = (): CamState => ({ a: 0, b: 0, yaw: CAM.yaw, zoom: 1, tilt: 0, ready: false });

export interface Frame {
  W: number;
  H: number;
  box: SafeBox;
  rim: Pt2 & { h: number };
  subject: Subject;
  /** the yaw wanted (± CAM.yaw by `yawFor`), the zoom (1, Clutch, replay) */
  yaw: number;
  zoom: number;
  mode?: CameraMode;
  /** a replay's spot: pinned at the middle, ignoring the rim */
  spot?: Pt2 | null;
}

/** Where the camera wants to be for a frame (a, b), and the bounds that keep the subject and the rim
 * inside the safe box and the screen whatever the follow's lag (the box is a hard anchor). */
export interface Target {
  a: number;
  b: number;
  tilt: number;
  aLo: number;
  aHi: number;
  bLo: number;
  bHi: number;
}

export function camTarget(st: CamState, fr: Frame): Target {
  const { W, H, box } = fr;
  const tilt = fr.subject.shot ? CAM.shotTilt : 0;
  // the rows are solved on the untilted camera: the tilt only slides the picture (the depth, so the
  // zoom, never moves for it)
  const c = makeCam(W, H, box, fr.yaw, fr.zoom, 0, 0, 0);
  const dot = (p: Pt2, v: Pt2) => p.cx * v.cx + p.cz * v.cz;
  if (fr.spot) {
    const b = dot(fr.spot, c.fwd) - rowOffset(c, H * 0.55, 0);
    const a = dot(fr.spot, c.across);
    return { a, b, tilt: 0, aLo: -Infinity, aHi: Infinity, bLo: -Infinity, bHi: Infinity };
  }
  const sub = fr.subject;
  const at = sub.at ?? sub.ball;
  // along: pin the rim's row; give way only to keep the subject inside the safe box (feet first)
  // looking up the floor the rim sits near the top; from behind your own basket (v2b's defense) it
  // sits near the bottom, the play coming at you
  const behind = Math.cos(fr.yaw) < 0;
  const height = box.safeBottom - box.safeTop;
  const pin = box.safeTop + height * CAM.rimRow;
  const row = box.land ? pin : Math.max(pin, Math.min(H * 0.211, pin + 8));
  const rimRow = behind ? box.safeBottom - height * CAM.rimRow : Math.max(row, (box.hudBottom ?? box.safeTop) + CAM.rimPad);
  const rimF = dot(fr.rim, c.fwd);
  const bRim = rimF - rowOffset(c, rimRow, fr.rim.h);
  // (the rim never rises closer than rimPad to the box's top: the bug, the Heat bar and the toast
  // stay 40 px clear of it)
  const rimTop = Math.max(box.safeTop + CAM.pad, (box.hudBottom ?? box.safeTop) + CAM.rimPad);
  let bLo = behind ? -Infinity : rimF - rowOffset(c, rimTop, fr.rim.h);
  let bHi = behind ? rimF - rowOffset(c, box.safeBottom - CAM.pad, 0) : Infinity;
  if (sub.at) {
    // his feet above the box's bottom, his head below its top (the feet win a tie), and the rim's
    // clearance from the HUD above both: on the smallest phones, with a man near half court, his
    // feet may dip under the box rather than the rim slide under the score bug
    const f = dot(sub.at, c.fwd);
    const feet = f - rowOffset(c, box.safeBottom - CAM.pad - ((box.land || fr.mode === 'close') ? H * CAM.shotTilt : 0), 0);
    const head = f - rowOffset(c, box.safeTop + CAM.pad, CAM.head);
    bHi = Math.max(Math.min(bHi, feet), bLo);
    bLo = Math.max(bLo, Math.min(head, bHi));
  } else bLo = Math.min(bLo, bRim);
  if (sub.defender) {
    const f = dot(sub.defender, c.fwd);
    const bottom = box.safeBottom - CAM.pad - H * CAM.shotTilt;
    const feet = Math.min(f, dot(sub.ball, c.fwd)) - rowOffset(c, bottom, 0);
    bHi = Math.max(Math.min(bHi, feet), bLo);
    bLo = Math.max(bLo, Math.min(f - rowOffset(c, box.safeTop + CAM.pad, CAM.head), bHi));
  }
  const b = Math.min(Math.max(bRim, bLo), bHi);
  // across: a dead zone round the subject, leaning toward a ball in the air
  const lead = sub.lead && !sub.locked && fr.mode !== 'wide' ? dot(sub.lead, c.across) : 0;
  const follow = sub.flying && !sub.shot
    ? dot(at, c.across) * (1 - CAM.ballShare) + dot(sub.ball, c.across) * CAM.ballShare
    : dot(at, c.across) + lead;
  const dead = sub.flying && !sub.shot ? 0.7 : fr.mode === 'close' ? 1.75 : CAM.dead;
  let a = st.ready ? st.a : follow;
  if (follow > a + dead) a = follow - dead;
  else if (follow < a - dead) a = follow + dead;
  // the subject, then the rim (it's the target), inside the screen's sides
  const cb = makeCam(W, H, box, fr.yaw, fr.zoom, 0, b, 0);
  let aLo = -Infinity;
  let aHi = Infinity;
  const keep = (p: Pt2, h: number, edge: number) => {
    const pa = dot(p, c.across);
    const r = ((W / 2 - edge) * project(cb, p.cx, p.cz, h).z) / cb.f;
    aLo = Math.max(aLo, pa - r);
    aHi = Math.min(aHi, pa + r);
    if (aLo > aHi) aLo = aHi = (aLo + aHi) / 2;
  };
  keep(at, 0, CAM.edge);
  if (sub.flying && !sub.shot) keep(sub.ball, 0, CAM.edge * 0.55);
  keep(fr.rim, fr.rim.h, Math.min(CAM.rimEdge, Math.max(35, W * 0.087)));
  // Across the corners, allow the far edge of the glass to go before
  // taking the player's head out of view.
  keep(at, CAM.head, 24);
  if (sub.defender) {
    keep(sub.ball, 6, 14);
    keep(sub.defender, CAM.head, 24);
  }
  // Prefer a view with the complete passing lane. Minor pans are cheap. A
  // distant man in the opposite corner should never pull the handler off centre.
  if (sub.outlets?.length && !sub.locked) {
    const reach = fr.mode === 'wide' ? 5 : fr.mode === 'close' ? 1.4 : 3.6;
    let lo = -Infinity, hi = Infinity;
    for (const outlet of sub.outlets) {
      const pa = dot(outlet, c.across);
      const r = ((W / 2 - 23) * project(cb, outlet.cx, outlet.cz, 4).z) / cb.f;
      lo = Math.max(lo, pa - r);
      hi = Math.min(hi, pa + r);
    }
    const best = lo <= hi ? Math.max(lo, Math.min(hi, a)) : (lo + hi) / 2;
    a = Math.max(a - reach, Math.min(a + reach, best));
  }
  a = Math.min(Math.max(a, aLo), aHi);
  return { a, b, tilt, aLo, aHi, bLo, bHi };
}

/** Width and depth fitting for the two action anchors. At fixed yaw the
 * rowOffset equation is affine in the distance to the floor, D. Solve the
 * closest view that fits the rim and the handler's shoes, with room for the
 * release tilt. Pan alone cannot solve this from the far wing in Close.
 * A replay has its own camera and a reverse view does not use this pin. */
function fitZoom(fr: Frame, yaw: number, zoom: number): number {
  const at = fr.subject.at;
  if (!at || fr.spot || Math.cos(yaw) < 0 || fr.box.safeBottom <= fr.box.safeTop) return zoom;
  const { W, H, box, rim } = fr;
  const cam = makeCam(W, H, box, yaw, 1, 0, 0);
  const dx = rim.cx - at.cx, dz = rim.cz - at.cz;
  const front = dx * cam.fwd.cx + dz * cam.fwd.cz;
  const side = Math.abs(dx * cam.across.cx + dz * cam.across.cz);
  const top = Math.max(box.safeTop + CAM.pad, (box.hudBottom ?? box.safeTop) + CAM.rimPad);
  const bottom = box.safeBottom - CAM.pad - ((box.land || fr.mode === 'close') ? H * CAM.shotTilt : 0);
  const cs = Math.cos(cam.pitch), sn = Math.sin(cam.pitch);
  const slope = (y: number) => (cam.hy - y) / (cam.f * sn - (cam.hy - y) * cs);
  const k0 = slope(top), k1 = slope(bottom);
  const reach = k0 - k1;
  if (!(reach > 0)) return zoom;
  const atRim = rim.h * (cs + k0) / sn;
  const depth = (front + atRim) / reach;
  const arm = Math.max(1, W / 2 - 25), glass = Math.max(1, W / 2 - 31);
  // Width follows the basket, on the far side of the action. Pinning
  // its row also fixes its projected depth in terms of camera distance.
  const pin = box.safeTop + (box.safeBottom - box.safeTop) * CAM.rimRow;
  const kw = slope(Math.max(top, box.land ? pin : pin + 8));
  const width = (side * cam.f + arm * (CAM.head * sn + front * cs) + glass * rim.h * sn +
    (arm + glass) * rim.h * (cs + kw) / sn * cs) / ((arm + glass) * (1 + kw * cs));
  const guard = fr.subject.defender;
  if (!guard) return Math.min(zoom, cam.D / Math.max(1, depth, width));
  // Any two of the three anchors can be the widest pair. Solve the
  // defender's space against both the ball and the rim using the same
  // projection as the handler. A switch can put him on the weak side.
  const gx = rim.cx - guard.cx, gz = rim.cz - guard.cz;
  const guardFront = gx * cam.fwd.cx + gz * cam.fwd.cz;
  const guardSide = gx * cam.across.cx + gz * cam.across.cz;
  const row = slope(box.safeBottom - CAM.pad - H * CAM.shotTilt);
  const ball = fr.subject.ball;
  const ballFront = (rim.cx - ball.cx) * cam.fwd.cx + (rim.cz - ball.cz) * cam.fwd.cz;
  const far = (Math.max(guardFront, ballFront) + atRim) / Math.max(0.001, k0 - row);
  const denom = 1 + kw * cs;
  const offset = rim.h * (cs + kw) / sn * cs;
  const glassSpan = (Math.abs(guardSide) * cam.f + arm * (CAM.head * sn + guardFront * cs) + glass * rim.h * sn +
    (arm + glass) * offset) / ((arm + glass) * denom);
  const pair = (dx: number, dz: number, depth: number) =>
    (Math.abs(guardSide - (dx * cam.across.cx + dz * cam.across.cz)) * cam.f / (2 * arm) +
    CAM.head * sn + (guardFront + depth) / 2 * cs + offset) / denom;
  const span = Math.max(pair(dx, dz, front), pair(rim.cx - ball.cx, rim.cz - ball.cz, ballFront));
  return Math.min(zoom, Math.max(0.54, cam.D / Math.max(1, depth, width, far, glassSpan, span)));
}

// The release tilt moves the whole image down. Fade only the part we have
// no room for, including residual tilt when an outlet is caught at midcourt.
function holdShoes(st: CamState, fr: Frame): CamState {
  const at = fr.subject.at;
  if (!at || fr.spot || st.tilt <= 1e-6 || fr.H <= 0) return st;
  const c = makeCam(fr.W, fr.H, fr.box, st.yaw, st.zoom, st.a, st.b);
  const d = fr.subject.defender;
  const row = project(c, at.cx, at.cz, 0).y;
  const space = fr.box.safeBottom - CAM.pad - (d ? Math.max(row, project(c, d.cx, d.cz, 0).y) : row);
  if (space >= st.tilt * fr.H) return st;
  return { ...st, tilt: Math.max(0, space / fr.H) };
}

/** One frame of the follow: time-based damping (1 − e^(−k·dt)), the same end at 30 or 60 fps;
 * then held inside the frame's bounds. */
export function camStep(st: CamState, fr: Frame, dt: number, reduced = false): CamState {
  // Codex (OpenAI), Astra. Use a steady rail for Wide and reduced motion. Live
  // and Close can swing slightly around a defender. Keep a gathered shot still.
  const fixed = reduced || fr.mode === 'wide';
  if (!fr.spot) {
    const view = fr.mode === 'wide' ? 0.855 : fr.mode === 'close' ? 1.125 : 1;
    const yaw = fixed ? CAM.yaw * 0.45 : st.ready && fr.subject.locked ? st.yaw : fr.yaw;
    fr = { ...fr, yaw, zoom: view * (fixed ? 1 : fr.zoom) };
  }
  const clampTo = (t: Target, a: number, b: number) => ({ a: Math.min(Math.max(a, t.aLo), t.aHi), b: Math.min(Math.max(b, t.bLo), t.bHi) });
  if (!st.ready) {
    const zoom = fitZoom(fr, fr.yaw, fr.zoom * farZoom(fr));
    const t = camTarget({ ...st, yaw: fr.yaw, zoom }, { ...fr, zoom });
    return holdShoes({ a: t.a, b: t.b, yaw: fr.yaw, zoom, tilt: fixed ? 0 : t.tilt, ready: true }, fr);
  }
  const k = reduced ? 2 : 1;
  const ease = (rate: number) => 1 - Math.exp(-rate * k * Math.max(0, Math.min(0.25, dt)));
  // Cap an orbit so a defender crossing behind the handler cannot pull the floor
  // sideways in a single frame. Stop changing orientation on a release.
  // Codex (OpenAI). Orbiting the rim and zooming on the attacker can drag a
  // rightward shuffle down the screen. During direct, on-ball defense slow
  // the push in and ease back to normal tracking from 12 to 17 feet away.
  const d = fr.subject.defender, at = fr.subject.at;
  const near = d && at && fr.subject.steering && !fr.spot
    ? Math.max(0, Math.min(1, (17 - Math.hypot(d.cx - at.cx, d.cz - at.cz)) / 5)) : 0;
  // In a very short landscape window the basket is already against its
  // safe boundary. Give the lens less travel so the floor stays stable.
  const tight = fr.box.land && near ? near * Math.max(0, Math.min(1, (250 - (fr.box.safeBottom - fr.box.safeTop)) / 54)) : 0;
  const maxTurn = Math.max(0, Math.min(0.1, dt)) * (0.82 - 0.62 * tight);
  const yaw = st.yaw + Math.min(maxTurn, Math.max(-maxTurn, (fr.yaw - st.yaw) * ease(CAM.kYaw)));
  const wanted = st.zoom + (fr.zoom * farZoom(fr) - st.zoom) * ease(CAM.kZoom);
  const limit = st.zoom + (0.06 - 0.048 * tight + (1 - near) * 1.7) * Math.max(0, dt);
  const zoom = fitZoom(fr, yaw, near ? Math.min(wanted, limit) : wanted);
  // a turn of the yaw orbits the camera round the rim: the rim keeps its place on screen (and its
  // size), so a turn never reads as a pan or a zoom
  const o = orbit(st, yaw, fr.rim);
  const t = camTarget({ ...st, ...o, yaw, zoom }, { ...fr, yaw, zoom });
  const track = fr.subject.flying && !fr.subject.shot ? 10 : fr.mode === 'close' ? 6 : CAM.kA;
  const held = clampTo(t, o.a + (t.a - o.a) * ease(track), o.b + (t.b - o.b) * ease(CAM.kB));
  if (d && near) {
    // Hold the same patch of floor through the lens change. The defender's
    // own movement stays visible. Framing the rim and ball takes priority.
    const weight = near * (1 - ease(0.65));
    const sin = Math.sin(yaw), cos = Math.cos(yaw);
    const wasSin = Math.sin(st.yaw), wasCos = Math.cos(st.yaw);
    const ratio = st.zoom / zoom;
    const a = d.cz * cos - d.cx * sin + (st.a - d.cz * wasCos + d.cx * wasSin) * ratio;
    const b = d.cx * cos + d.cz * sin + (st.b - d.cx * wasCos - d.cz * wasSin) * ratio;
    held.a = Math.min(t.aHi, Math.max(t.aLo, held.a + (a - held.a) * weight));
    held.b = Math.min(t.bHi, Math.max(t.bLo, held.b + (b - held.b) * weight));
  }
  const next = holdShoes({ ...held, yaw, zoom, tilt: st.tilt + ((fixed ? 0 : t.tilt) - st.tilt) * ease(CAM.kB), ready: true }, fr);
  if (!fr.subject.defender || fr.spot) return next;
  // A tap or cross-court pass can change the selected body by forty feet
  // in a single tick. Keep the new edge arrow live through the short pan.
  // Limit motion in screen units, independent of display refresh and pitch.
  const { W, H, box, rim } = fr;
  const from = project(camOf(st, W, H, box), rim.cx, rim.cz, rim.h);
  const to = project(camOf(next, W, H, box), rim.cx, rim.cz, rim.h);
  const span = Math.max(130, Math.min(W, box.safeBottom - box.safeTop));
  const travel = Math.max(Math.hypot(to.x - from.x, to.y - from.y), Math.abs(st.zoom - zoom) * span * 0.58);
  const mix = Math.max(0, dt) * span * (reduced ? 0.96 : 1.32) / Math.max(0.001, travel);
  if (mix >= 1) return next;
  return {
    ...next,
    a: o.a + (next.a - o.a) * mix,
    b: o.b + (next.b - o.b) * mix,
    tilt: st.tilt + (next.tilt - st.tilt) * mix,
    zoom: st.zoom + (zoom - st.zoom) * mix,
  };
}

/** The zoom for how far out the play is: 1 within CAM.fixedWithin of the rim (the ball's distance
 * counts while it's in the air, so a pass or a shot into the paint brings the zoom home). */
export function farZoom(fr: Pick<Frame, 'subject' | 'rim' | 'spot'>): number {
  if (fr.spot) return 1;
  const sub = fr.subject;
  const from = (p: Pt2) => Math.hypot(p.cx - fr.rim.cx, p.cz - fr.rim.cz);
  let d = from(sub.at ?? sub.ball);
  if (sub.flying) d = Math.min(d, from(sub.ball));
  const k = Math.min(1, Math.max(0, (d - CAM.fixedWithin) / CAM.farRamp));
  return 1 - CAM.farOut * k * k * (3 - 2 * k);
}

/** The pan (a, b) that, at a new yaw, leaves a point exactly where it was relative to the camera. */
export function orbit(st: Pick<CamState, 'a' | 'b' | 'yaw'>, yaw: number, about: Pt2): { a: number; b: number } {
  const off = (y: number) => ({ a: -about.cx * Math.sin(y) + about.cz * Math.cos(y), b: about.cx * Math.cos(y) + about.cz * Math.sin(y) });
  const was = off(st.yaw);
  const now = off(yaw);
  return { a: now.a - (was.a - st.a), b: now.b - (was.b - st.b) };
}

/** The camera a state describes. */
export const camOf = (st: CamState, W: number, H: number, box: SafeBox) => makeCam(W, H, box, st.yaw, st.zoom, st.a, st.b, st.tilt);

/**
 * The yaw for a frame: ±12° off the base orientation, the sign chosen so the man guarding (or, on
 * defense, your man) and the man with the ball separate on screen instead of stacking. The sign
 * holds until the guard is clearly (1 ft) on the other side, so the camera doesn't swing.
 *   base 0: looking up the floor at the rim (`up`); base π: from behind your basket (`v2b` defense)
 */
export function yawFor(ball: Pt2, guard: Pt2 | null, prev: number, orient: Orient = 'up', defending = false): number {
  const base = orient === 'v2b' && defending ? Math.PI : 0;
  const was = Math.sign(prev - base) || 1;
  if (!guard) return base + was * CAM.yaw;
  // the guard's offset in the base view: ahead (toward where the camera looks) and to the right
  const dir = base === 0 ? 1 : -1;
  const ahead = (guard.cx - ball.cx) * dir;
  const right = (guard.cz - ball.cz) * dir;
  // the across axis turned by +yaw picks up −sin(yaw)·ahead: pick the sign that adds to `right`
  const want = -Math.sign(ahead * right) || was;
  const sign = want !== was && Math.abs(right) < 1 ? was : want;
  return base + sign * CAM.yaw;
}

/** A body's silhouette on screen: shoulder-wide (or `width` ft), feet to head (7.5 ft). */
export function boxOf(c: Cam3, p: Pt2, width: number = CAM.shoulders) {
  const f = project(c, p.cx, p.cz, 0);
  const hd = project(c, p.cx, p.cz, CAM.head);
  return { x0: f.x - (width / 2) * f.s, x1: f.x + (width / 2) * f.s, y0: hd.y, y1: f.y };
}

/** How much of the farther body the nearer one hides (0-1 of the farther one's silhouette). */
export function hidden(c: Cam3, a: Pt2, b: Pt2, width: number = CAM.shoulders): number {
  const [near, far] = depthOf(c, a.cx, a.cz) <= depthOf(c, b.cx, b.cz) ? [a, b] : [b, a];
  const N = boxOf(c, near, width);
  const F = boxOf(c, far, width);
  const ix = Math.max(0, Math.min(N.x1, F.x1) - Math.max(N.x0, F.x0));
  const iy = Math.max(0, Math.min(N.y1, F.y1) - Math.max(N.y0, F.y0));
  return (ix * iy) / Math.max(1e-6, (F.x1 - F.x0) * (F.y1 - F.y0));
}

/**
 * Frame the actual pass, then ease ahead to the catch. Using the destination
 * as soon as the ball left the hand used to cut away from a cross-court pass
 * while the ball and the player were both still on the opposite wing.
 */
export function subjectOf(p: Possession): Subject {
  const bp = ballPos(p);
  const ball = { cx: bp.cx, cz: bp.cz };
  const b = p.ball;
  const shot = b?.kind === 'shot';
  if (b && (b.kind === 'pass' || b.kind === 'lob')) {
    const span = Math.max(0.01, b.t1 - b.t0);
    const u = Math.min(1, Math.max(0, (p.t - b.t0) / span));
    const f = Math.min(1, u + Math.min(0.24, 0.14 / span) * Math.sin(Math.PI * u));
    const at = { cx: b.from.cx + f * (b.to.cx - b.from.cx), cz: b.from.cz + f * (b.to.cz - b.from.cz) };
    return { at, ball, flying: true, shot: false, locked: true };
  }
  const idx = shot ? b!.who : p.handler ?? p.rebounder;
  const man = idx == null ? null : p.bodies[idx];
  const at = man ? { cx: man.cx, cz: man.cz } : null;
  const locked = !!p.meter || shot;
  const lead = man && !b && !locked ? { cx: man.vx * 0.112, cz: man.vz * 0.112 } : undefined;
  const outlets = man && !locked && !b ? p.bodies.filter(q => q.side === man.side && q !== man) : undefined;
  return { at, ball, flying: !!b, shot, lead, locked, outlets };
}

/** The man guarding a body: the nearest man on the other side (the one his silhouette can stack
 * with), else nobody. */
export function guardOf(p: Possession, idx: number): Body | null {
  const o = p.bodies[idx];
  let best: Body | null = null;
  let bd = Infinity;
  for (const d of p.bodies) {
    if (d.side === o.side) continue;
    const r = Math.hypot(d.cx - o.cx, d.cz - o.cz);
    if (r < bd) {
      bd = r;
      best = d;
    }
  }
  return best;
}

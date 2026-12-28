// The soccer broadcast camera (Claude 2026-11-16, studio overhaul soccer-3; Game Design V2 B.3.3, audit
// V-1/V-2). Pure: no DOM, no clocks, no randomness. render.ts draws through it, scripts/soccer/cam.ts
// measures it and camera.test.ts holds it to the V1-V3 targets.
//
// Portrait is a high, steep, long-lens broadcast view:
//  - about 34 m across at the carrier's row (32 m on a 320 px phone), looking down at 0.826 rad;
//  - the man on the ball is the camera's anchor: he sits on the lens axis, so moving the framing up or
//    down the screen is a rigid shift (a shift lens) and every constraint below is a simple interval;
//  - the frame follows 85% of the ball's x and looks ahead (velocity × 0.6 s, at most 6 m, plus 3 m
//    toward the goal);
//  - the framing pass keeps the carrier, the stands (≤ 12% of the height) and, inside 30 m, the goal
//    mouth in V2's action-safe box (y 115-568 at 393×852) as hard limits, then fits his two nearest
//    options and as many other teammates as it can across;
//  - zoom eases out (at most 15%) only for a through ball's target or a corner, in 0.05 steps, at most
//    four changes a second (one cut under reduced motion); the stoppage attack (Clutch) sits 6% tighter;
//  - corners are framed from the flag's side with the goal line in the upper third; penalties put the
//    goal in the upper third.
// Landscape follows the carrier between the controls and opens up for the far post on the wings.
//
// The lens is long (half-angle 0.2 rad) for a measured reason: the goal mouth must stay ≥ 60 px wide
// from 30 m out on a 320 px phone, which a wide lens (more perspective) cannot give at 32-36 m across.
// The players' sprites are drawn larger than the ground scale (`ART`) and seen less steeply
// (`SPRITE_TILT`) so the controlled man is 34 px tall at 393 (V2 C.1.2); the goal frame, the ball's height
// and anything else with a height are lifted by the same factor (`HEIGHT_K`), so a keeper still fits
// under his crossbar.
import type { CameraMode } from '../hud/prefs';
import { type PCam, pcam, project } from '../pixel/persp';
import { footSkill, GH, GHALF, GX, PASS_ASSIST, PL, PW } from './engine';
import type { Attack, Body, Pt } from './types';

/** A screen rectangle (canvas px = CSS px). */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const CAM = {
  /** metres across at the carrier's row: 34 at 393 px and wider phones, 32 at 320 (V1 allows 32-36) */
  across: 34,
  acrossSmall: 32,
  /** the look-down angle at the carrier (radians) */
  pitch: 0.826,
  /** the lens's half-angle across the screen (radians): a long broadcast lens */
  fov: 0.2,
  /** the share of the ball's x the frame follows (85-100%) */
  follow: 0.85,
  /** look-ahead: velocity × lookT seconds, at most lookMax m, plus lookGoal m toward goal */
  lookT: 0.6,
  lookMax: 6,
  lookGoal: 3,
  /** how far (share of the width) the frame may pan off the ball's line to fit one more teammate */
  panFor: 0.16,
  /** the carrier's resting row inside the safe box (0 top, 1 bottom) */
  row: 0.7,
  /** zoom: out to 0.85 at most (15%), in 0.05 steps, at most one change per zoomGap s */
  zoomMin: 0.85,
  zoomStep: 0.05,
  zoomGap: 0.25,
  /** the stoppage attack (Clutch, V2 B.0.4): 6% tighter */
  clutch: 1.06,
  /** the stands (and sky) may take at most this share of the height */
  stands: 0.12,
  /** the goal mouth is framed while the carrier is inside this distance (m) */
  goalNear: 30,
  /** the follow's easing per 60 Hz frame (x, y) */
  ease: { x: 0.08, y: 0.09 },
  /** margins inside the safe box for the carrier's feet: above (his body), below, either side (px) */
  feet: { top: 34, bottom: 6, side: 14 },
} as const;

/** The far stand's base (pitch metres along): the texture's wall in render.ts stands here. */
export const WALL_Y = 130;
/** The controlled man's height on screen at 393 px and at 320 px (V2 C.1.2; V3 asks 34 ± 2 and ≥ 30). */
export const CTRL_PX = { wide: 34, small: 35 } as const;
/** The sprites' own look-down angle: they read as today's (C.1), not as the steep ground. */
export const SPRITE_TILT = 0.6;
/** A sprite drawn `px` tall stands about this share of `px` on screen at SPRITE_TILT (the rig's foreshortening). */
export const SPRITE_VISIBLE = 0.78;
/** the reference height (m) the controlled man's size is set for */
const REF_HT = 1.8;

/** 0 at 320 px wide, 1 at 393 and over. */
const kW = (W: number) => Math.max(0, Math.min(1, (W - 320) / 73));

/** The ground scale at the carrier (px per metre) before zoom and Clutch. */
export const baseScale = (W: number) => W / (CAM.acrossSmall + (CAM.across - CAM.acrossSmall) * kW(W));

/**
 * The sprites' size factor: a man of REF_HT stands CTRL_PX tall at the carrier's row (the "per-sport
 * constant" of V2 C.6). It is fixed per screen width, so a zoom shrinks the players with the pitch.
 */
export function artOf(W: number): number {
  const target = CTRL_PX.small + (CTRL_PX.wide - CTRL_PX.small) * kW(W);
  return target / (REF_HT * baseScale(W) * SPRITE_VISIBLE);
}

/** How much a world height is lifted when drawn, so the goal frame and the ball's height match the sprites. */
export function heightK(W: number): number {
  return (artOf(W) * Math.cos(SPRITE_TILT)) / Math.cos(CAM.pitch);
}

/**
 * The sprites' scale (px per metre of body) at ground scale `s`, snapped to steps of SPRITE_STEP so
 * men at nearly the same depth share sprite sizes (V2 C.6 "snapped to quarter steps"): far fewer
 * sprites to rasterise, so the per-frame build budget is rarely spent and stale frames stay rare.
 */
export const SPRITE_STEP = 2.5;
export const spriteScale = (s: number, art: number) => Math.max(SPRITE_STEP, Math.round((s * art) / SPRITE_STEP) * SPRITE_STEP);

/** The sprite's size argument (`drawBody`'s px) for a man `htM` tall at ground scale `s`. */
export const spritePxFor = (htM: number, s: number, art: number) => {
  const raw = Math.max(8, Math.round(htM * spriteScale(s, art)));
  return raw > 14 ? raw - (raw % 2) : raw;
};
/** About how tall that sprite stands on screen (px). */
export const spriteVisible = (htM: number, s: number, art: number) => Math.round(spritePxFor(htM, s, art) * SPRITE_VISIBLE);

/** The ball's radius on screen (its dark outline adds 1 px round it): ≥ 2, so the ball is ≥ 6 px across. */
export const ballR = (s: number, art: number) => Math.max(2, Math.round(s * art * 0.12));

/**
 * The camera with the ground point `a` on the lens axis at screen (ax, ay), `s` px per metre there.
 * Moving (ax, ay) shifts the whole picture rigidly in y; in x it pans the camera across.
 */
export function anchoredCam(W: number, H: number, a: Pt, ax: number, ay: number, s: number): PCam {
  const f = W / 2 / Math.tan(CAM.fov);
  const z = f / s;
  const cs = Math.cos(CAM.pitch);
  const sn = Math.sin(CAM.pitch);
  // the screen's x centre is the ground x the anchor's row shows there
  const cx = a.x - (ax - W / 2) / s;
  return { W, H, cx, cy: a.y - z * cs, ch: z * sn, pitch: CAM.pitch, f, hy: ay };
}

/**
 * Codex (OpenAI), Astra. Invert the visible line through a ground point.
 * A metre towards the far stand foreshortens by ch / z and slides toward
 * the vanishing point. Undo both effects before restoring stick pressure.
 * Input y goes down the screen. Output y goes up the pitch.
 */
export function pitchDirection(cam: PCam | null, at: Pt, screen: Pt, carry = false): Pt {
  const len = Math.hypot(screen.x, screen.y);
  if (!Number.isFinite(len) || !len) return { x: 0, y: 0 };
  const x = screen.x / len;
  const y = -screen.y / len;
  const strength = Math.min(1, len);
  const cs = cam ? Math.cos(cam.pitch) : 0;
  const z = cam ? (at.y - cam.cy) * cs + cam.ch * Math.sin(cam.pitch) : 0;
  if (!cam || !(cam.ch > 0 && z > 0.5)) return { x: x * strength, y: y * strength };
  let skew = y * (at.x - cam.cx) * cs;
  // Tracking a winger along the line would otherwise turn a steady UP
  // into a run out of play. Only ease outward bias near a touchline.
  // Diagonals, pass targeting and runner swipes keep the exact visual ray.
  const edge = Math.min(at.x, PW - at.x);
  if (carry && edge < 7 && skew * (at.x - GX) > 0)
    skew *= Math.max(0, Math.min(1, Math.max((edge - 2) / 5, (Math.abs(x) - 0.04) * 6)));
  const dx = x * cam.ch + skew;
  const dy = y * z;
  const n = Math.hypot(dx, dy);
  if (!Number.isFinite(n) || !n) return { x: x * strength, y: y * strength };
  return { x: dx * strength / n, y: dy * strength / n };
}

export type GroundAction = 'run' | 'pass' | 'skill';

/** The pass guide and kick share the ball's contact point. A queued
 * first-time pass starts at the receiver. */
export function controlDirection(cam: PCam | null, a: Attack, screen: Pt, action: GroundAction): Pt {
  const c = a.bodies[a.ctrl];
  const pass = action === 'pass';
  if (action === 'skill') {
    // Keep CUT deliberate even when perspective compresses a sideways
    // gesture into a forward lane. PUSH and CHASE use pitch coordinates.
    const raw = { x: screen.x, y: -screen.y };
    const intent = footSkill(a, raw);
    if (intent === 'cut' || intent === 'wait') return raw;
  }
  const from = pass && (a.ball.owner !== null || a.setPiece) ? a.ball : c;
  return pitchDirection(cam, from, screen, !pass && a.ball.owner === a.ctrl);
}

/** A corner has several receivers almost in line. Aimed passes choose the
 * nearest angle like a direct tap. A centred thumb or no one in that cone
 * leaves the usual aerial-target selection intact. */
export function aimedCorner(a: Attack, dir: Pt | null): number | undefined {
  if (a.setPiece?.kind !== 'corner' || !dir || Math.hypot(dir.x, dir.y) <= 0.2) return;
  let id: number | undefined;
  let best = PASS_ASSIST.lofted * Math.PI / 180;
  for (const b of a.bodies) {
    if (b.side !== 'A' || b.id === a.taker) continue;
    const x = b.x - a.ball.x;
    const y = b.y - a.ball.y;
    if (Math.hypot(x, y) < 2) continue;
    const angle = Math.atan2(Math.abs(dir.x * y - dir.y * x), dir.x * x + dir.y * y);
    if (angle < best) {
      best = angle;
      id = b.id;
    }
  }
  return id;
}

/** Landscape shares pcam's lens and scale between the framing and drawing passes. */
const LAND = { pitch: 0.36, fov: 0.62, row: 0.66, horizon: 0.08 };
const landScale = (H: number) => Math.max(9, H / 15);

/** Follow the player on the ball or the pass in transit. Reserve space on
 * each side for the two thumbs without dropping the goal on a wide attack. */
function landscapeTarget(a: Attack, view: CamView): Pt & { zoom: number } {
  const { W, H, mode, replay } = view;
  const at = a.ball.owner !== null ? a.bodies[a.ball.owner] : a.ball;
  const sp = a.setPiece;
  const preset = mode === 'wide' ? 0.84 : mode === 'close' ? 1.14 : 1;
  if (sp?.kind === 'corner') return { x: GX + (a.ball.x - GX) * 0.42, y: PL - 17, zoom: replay ? 1.3 : 0.68 * preset };
  const y = sp?.kind === 'penalty' ? PL - 13.5 : Math.max(32, Math.min(sp ? sp.spot.y + 2 : at.y + 2.5, PL - 12.5));
  if (replay) return { x: GX + (at.x - GX) * 0.6, y, zoom: 1.3 };

  // Solve for the nearest lens depth that fits the far top corner after
  // allowing a small pan towards goal. Use that pan before pulling back.
  const f = W / 2 / Math.tan(LAND.fov);
  const limit = W * 0.415;
  const pan = W * 0.075;
  const cs = Math.cos(LAND.pitch);
  const near = Math.max(0, y - at.y) * cs;
  const far = (PL - y) * cs - GH * Math.sin(LAND.pitch);
  const span = Math.abs(at.x - GX) + GHALF;
  const need = (f * span + pan * near - limit * far) / (limit + pan);
  const focus = view.reduced || mode === 'wide' ? 1 :
    1 + ease01((38 - (PL - at.y)) / 30) * ease01((26 - Math.abs(at.x - GX)) / 17) * (mode === 'close' ? .62 : .45);
  const z = Math.max(f / (landScale(H) * preset * focus), need);
  const offset = Math.max(0, span - limit * (z + far) / f);
  return { x: at.x - Math.sign(at.x - GX) * offset, y, zoom: f / z / landScale(H) };
}

/** What the camera is told each frame besides the attack. */
export interface CamView {
  W: number;
  H: number;
  /** V2's action-safe box (v2/geometry safeBox), canvas px */
  safe: Box;
  mode?: CameraMode;
  /** the stoppage attack: 6% tighter */
  clutch?: boolean;
  /** reduced motion: zoom steps cut at once (one change) */
  reduced?: boolean;
  /** an instant replay: push in on this spot */
  replay?: Pt | null;
}

/** The camera's memory between frames. */
export interface CamState {
  /** the anchor's screen spot, eased */
  ax: number;
  ay: number;
  /** the zoom in effect (a multiple of zoomStep) and when it last changed (attack seconds) */
  zoom: number;
  /** The continuous lens interpolates between the tactical decisions counted below. */
  lensZoom?: number;
  /** Optical push when a lane opens in front of goal, independent of pass framing. */
  push?: number;
  zoomAt: number;
  /** zoom changes so far (the harness counts them) */
  changes: number;
  /** the attack this state framed last (a new attack starts framed, not eased) */
  key: unknown;
  /** Solo defense's small framing correction in metres across and screen pixels down. */
  cover?: Pt;
  /** landscape's eased aim */
  land: Pt | null;
  landZoom: number;
  /** Keep the goal in frame when the ball first leaves the flag. */
  flagX?: number;
  /** the man the anchor was on last frame, and where on the pitch he stood, with the scale it drew at
   * (Wave 1, soccer-3 review fix: a new man on the ball re-anchors on where he already is on screen,
   * so a pass pans instead of cutting) */
  subj?: Body | null;
  subjAt?: Pt | null;
  sPrev?: number;
  /** seconds left in which the safe-box clamp catches up by a pan instead of a snap (after a change of man) */
  settle?: number;
}

export const newCamState = (): CamState => ({ ax: 0, ay: 0, zoom: 1, zoomAt: -Infinity, changes: 0, key: null, land: null, landZoom: 1, subj: null, subjAt: null, sPrev: 0, settle: 0 });

/** The man the camera frames: the one on the ball, else the set-piece taker, else the one the stick has. */
export function subjectOf(a: Attack): Body {
  if (a.ball.owner !== null) return a.bodies[a.ball.owner];
  if (a.taker !== null) return a.bodies[a.taker];
  return a.bodies[a.ctrl];
}

/** A through ball's (or lofted through ball's) man while it is struck or in the air. */
export function throughTarget(a: Attack): Body | null {
  const k = a.kick;
  if (k && k.to !== null && (k.kind === 'through' || k.loftedThrough)) return a.bodies[k.to];
  const f = a.ball.flight;
  if (f && f.to !== null && f.kind === 'through') return a.bodies[f.to];
  return null;
}

/** His two nearest teammates ahead of or level with him (his options), nearest first. */
export function optionsOf(a: Attack, c: Body): Body[] {
  return a.bodies
    .filter((b) => b.side === c.side && b.role !== 'gk' && b !== c && b.y > c.y - 12)
    .map((b) => ({ b, d: Math.hypot(b.x - c.x, b.y - c.y) }))
    .sort((p, q) => p.d - q.d)
    .slice(0, 2)
    .map((o) => o.b);
}

/** The goal mouth's corners (posts at the line, the crossbar's ends lifted like everything with a height). */
const goalPts = (hk: number) => [
  { x: GX - GHALF, y: PL, h: 0 },
  { x: GX + GHALF, y: PL, h: 0 },
  { x: GX - GHALF, y: PL, h: GH * hk },
  { x: GX + GHALF, y: PL, h: GH * hk },
];

/** An interval [lo, hi]; empty when lo > hi. */
type Span = [number, number];
const meet = (p: Span, q: Span): Span => [Math.max(p[0], q[0]), Math.min(p[1], q[1])];
const clampTo = (v: number, s: Span) => Math.max(s[0], Math.min(s[1], v));
const ok = (s: Span) => s[0] <= s[1];

interface Want {
  x: number;
  y: number;
  h?: number;
  /** keep inside [x0, x1] × [y0, y1] (screen) */
  box: Box;
}

/**
 * The anchor's screen spans (x, y) that keep a ground point inside `w.box`, for a camera with the
 * anchor at the ground point `a` and scale `s`. The picture shifts rigidly in y with the anchor's row;
 * in x the screen offset of a point is (s_p / s) × the anchor's shift plus a constant.
 */
function spansFor(W: number, H: number, a: Pt, s: number, w: Want): { x: Span; y: Span } {
  // a reference camera with the anchor in the middle of the screen
  const ref = anchoredCam(W, H, a, W / 2, H / 2, s);
  const p = project(ref, w.x, w.y, w.h ?? 0);
  const oy = p.y - H / 2;
  // x: the point's screen x = W/2 + (ax - W/2) * (p.s / s) + (p.x - W/2)
  const k = p.s / s;
  const x0 = W / 2 + (w.box.x - p.x) / k;
  const x1 = W / 2 + (w.box.x + w.box.w - p.x) / k;
  return { x: [Math.min(x0, x1), Math.max(x0, x1)], y: [w.box.y - oy, w.box.y + w.box.h - oy] };
}

/** The scale the frame wants now (zoom 1, before Clutch): 1, or out to 0.85 for a through ball or a corner. */
export function zoomWanted(a: Attack, view: CamView): number {
  if (a.setPiece?.kind === 'corner') return CAM.zoomMin;
  const t = throughTarget(a);
  if (!t) return 1;
  const c = subjectOf(a);
  const s0 = scaleOf(view, 1);
  // the widest zoom step that frames both him and the target
  for (let z = 1; z >= CAM.zoomMin - 1e-9; z -= CAM.zoomStep) {
    const s = s0 * z;
    const box = view.safe;
    const sc = spansFor(view.W, view.H, c, s, { x: c.x, y: c.y, box: inner(box) });
    const st = spansFor(view.W, view.H, c, s, { x: t.x, y: t.y, box: inner(box) });
    if (ok(meet(sc.x, st.x)) && ok(meet(sc.y, st.y))) return Math.round(z / CAM.zoomStep) * CAM.zoomStep;
  }
  return CAM.zoomMin;
}

/** The carrier's feet stay this far inside the safe box. */
const inner = (b: Box): Box => ({ x: b.x + CAM.feet.side, y: b.y + CAM.feet.top, w: Math.max(1, b.w - 2 * CAM.feet.side), h: Math.max(1, b.h - CAM.feet.top - CAM.feet.bottom) });

/**
 * The framing pass: where the anchor (the carrier's feet) should sit on screen this frame, at scale
 * `s`. Priority: the carrier (always), the stands (≤ 12%), the goal mouth inside 30 m, then his
 * options (and a through ball's man). The resting spot is the look-ahead's.
 */
export function frameFor(a: Attack, view: CamView, s: number, push = 1): { ax: number; ay: number; hard: { x: Span; y: Span } } {
  const { W, H, safe } = view;
  const c = subjectOf(a);
  const hk = heightK(W) * pitchArt(push);
  const box = safe;
  const must = spansFor(W, H, c, s, { x: c.x, y: c.y, box: inner(box) });
  // where he rests: the look-ahead point on the carrier's row, the frame centred on 90% of its x
  const v = Math.hypot(c.vx, c.vy);
  const k = v * CAM.lookT > CAM.lookMax ? CAM.lookMax / (v * CAM.lookT) : 1;
  const toGoal = Math.max(1e-6, Math.hypot(GX - c.x, PL - c.y));
  // Codex (OpenAI), Astra. Lead a carry but never whip the lens on a change of
  // direction. In flight the controller already points to the next man. Keep the
  // pass in frame as it travels, instead of jumping to him on the first tick.
  const speedLead = CAM.lookT * k * (view.reduced ? 0.15 : view.mode === 'wide' ? 0.48 : 0.77);
  const look = {
    x: c.x + c.vx * speedLead + ((GX - c.x) / toGoal) * CAM.lookGoal,
    y: c.y + c.vy * speedLead + ((PL - c.y) / toGoal) * CAM.lookGoal,
  };
  const flight = a.ball.flight;
  const pass = !a.setPiece && a.ball.owner === null && flight && flight.to !== null;
  if (pass) {
    const ball = a.ball;
    const dist = Math.hypot(c.x - ball.x, c.y - ball.y);
    const share = Math.min(0.56, dist / 22);
    look.x += (ball.x - look.x) * share;
    look.y += (ball.y - look.y) * share;
  }
  const sp = a.setPiece;
  const centre = GX + (look.x - GX) * CAM.follow;
  let ax = W / 2 + (c.x - centre) * s;
  // the look-ahead point sits on the resting row; he sits that much below it
  const rest = box.y + box.h * CAM.row;
  const ref = anchoredCam(W, H, c, W / 2, H / 2, s);
  const lookOff = project(ref, look.x, look.y).y - H / 2;
  let ay = rest - lookOff;
  // a corner: the flag's side, the taker near his edge, the goal line in the upper third
  if (sp?.kind === 'corner') {
    const flagLeft = sp.spot.x < GX;
    ax = flagLeft ? 30 : W - 30;
    const goalLine = project(ref, GX, PL).y - H / 2;
    ay = Math.max(box.y + 30, H * 0.26) - goalLine;
  } else if (sp?.kind === 'penalty') {
    const goalLine = project(ref, GX, PL).y - H / 2;
    ay = Math.max(box.y + 40, H * 0.25) - goalLine;
  }
  if (push > 1.01) {
    // Keep the face of goal in the top third. The runner and the net cannot
    // share the upper edge or the open half of the screen goes to waste.
    const gate = project(ref, GX, PL, GH * hk);
    const lowBar = box.y + box.h * .18 - (gate.y - H / 2);
    ay += (Math.min(lowBar, ay) - ay) * Math.min(1, (push - 1) * 2.4);
  }
  // the stands: the far wall's base at most CAM.stands of the height down
  const wallOff = project(ref, GX, WALL_Y).y - H / 2;
  const stands: Span = [-Infinity, H * CAM.stands - wallOff];
  // the stands win over his feet's top margin (the man on the goal line at a corner): then only his
  // feet need be inside the box
  let yHard = meet(must.y, stands);
  if (!ok(yHard)) yHard = meet(spansFor(W, H, c, s, { x: c.x, y: c.y, box: { ...box, h: box.h - CAM.feet.bottom } }).y, stands);
  if (!ok(yHard)) yHard = must.y;
  // the goal mouth inside 30 m (and at every set piece near it)
  const dGoal = Math.hypot(c.x - GX, PL - c.y);
  let xs = must.x;
  let ys = yHard;
  if (dGoal <= CAM.goalNear || sp || push > 1.01) {
    let gx = xs;
    let gy = ys;
    const inset = Math.min(14, Math.max(0, (push - 1) * 40));
    const net = inset ? { x: box.x + inset, w: box.w - inset * 2, y: box.y + inset, h: box.h - inset } : box;
    for (const g of goalPts(hk)) {
      const q = spansFor(W, H, c, s, { ...g, box: net });
      gx = meet(gx, q.x);
      gy = meet(gy, q.y);
    }
    if (ok(gx)) xs = gx;
    if (ok(gy)) ys = gy;
  }
  // Astra: the crossbar can dip behind the scoreboard on the tighter lens
  // long before the last 30 m. Prefer a small vertical reframe even at midfield.
  // Never pull the dribbler under the controls or drag a winger to centre.
  const bar = spansFor(W, H, c, s, { x: GX, y: PL, h: GH * hk, box });
  const frameBar = meet(ys, bar.y);
  if (ok(frameBar)) ys = frameBar;
  else if (bar.y[0] > ys[1]) {
    // A short screen cannot contain both the centre circle and goal on Close.
    // Ease into the bound before the bar becomes reachable, avoiding a snap.
    const t = Math.max(0, 1 - (bar.y[0] - ys[1]) / (H * 0.16));
    const lo = clampTo(ay, ys);
    ay = lo + (ys[1] - lo) * t * t * (3 - 2 * t);
  }
  const hard = { x: xs, y: ys };
  // A ball in flight comes before speculative outlets. Refrain from imposing
  // another hard clamp here: a long cross is allowed to pan through the frame.
  if (pass) {
    const ball = spansFor(W, H, c, s, { x:a.ball.x, y:a.ball.y, h:a.ball.h * hk, box:inner(box) });
    if (ok(meet(xs,ball.x))) xs = meet(xs,ball.x);
    if (ok(meet(ys,ball.y))) ys = meet(ys,ball.y);
  }
  // a through ball's man and his two options (across and along), then every other teammate ahead of
  // him (across only): each kept if he still fits
  const opts = optionsOf(a, c);
  const tt = throughTarget(a);
  const wants: { b: Body; both: boolean }[] = [...(tt && tt !== c ? [tt] : []), ...opts].map((b) => ({ b, both: true }));
  for (const b of a.bodies)
    if (b.side === c.side && b.role !== 'gk' && b !== c && b !== tt && !opts.includes(b) && b.y > c.y - 12) wants.push({ b, both: false });
  wants.sort((p, q) => Number(q.both) - Number(p.both) || Math.hypot(p.b.x - c.x, p.b.y - c.y) - Math.hypot(q.b.x - c.x, q.b.y - c.y));
  for (const { b, both } of wants) {
    // A corner taker needs an actual passing lane, not a target clipped at the edge.
    const lane = sp?.kind === 'corner' ? { ...box, x: box.x + 8, w: box.w - 16 } : box;
    const q = spansFor(W, H, c, s, { x: b.x, y: b.y, box: lane });
    const nx = meet(xs, q.x);
    // another teammate is worth a small pan only: the frame keeps following the ball
    if (ok(nx) && (both || Math.abs(clampTo(ax, nx) - ax) <= W * CAM.panFor)) xs = nx;
    if (!both) continue;
    const ny = meet(ys, q.y);
    if (ok(ny)) ys = ny;
  }
  return { ax: clampTo(ax, xs), ay: clampTo(ay, ys), hard };
}

/** The scale in effect (px per metre at the carrier): base × zoom × Clutch. */
export const scaleOf = (view: CamView, zoom: number) => {
  const wide = view.mode === 'wide';
  const preset = wide ? 0.84 : view.mode === 'close' ? 1.135 : 1;
  return baseScale(view.W) * zoom * preset * (view.clutch && !wide && !view.reduced ? CAM.clutch : 1);
};

// Codex (OpenAI) · open the lens for the build-up. From the last 35 m,
// progressively push in while the carrier has a sight line between the posts.
// The pitch fills more of the phone and the art approaches pitch scale. No
// change to the 7.32 m scoring line or the pitch-space controls.
export const pitchArt = (push = 1) => 1 / (1 + .67 * (Math.max(1, push) - 1));
const ease01 = (n: number) => {
  const t = Math.min(1, Math.max(0, n));
  return t * t * (3 - 2 * t);
};

function attackLens(a: Attack, view: CamView, base: number, st: CamState, dt: number, fresh: boolean) {
  const { W, safe, mode } = view;
  if (mode === 'wide' || a.setPiece?.kind === 'corner' || a.setPiece?.kind === 'penalty') return 1;
  // Reduced motion sets the shot once. No in-play lens changes when the runner moves.
  if (view.reduced && !fresh && st.push) return st.push;
  const c = subjectOf(a);
  const depth = Math.max(0, PL - c.y);
  const flank = Math.abs(c.x - GX);
  const shot = a.strike || a.ball.flight?.kind === 'shot';
  // Use the current carrier before the shot. Following the ball into the net
  // at 25 m/s creates a second, quite uncomfortable, zoom during the kick.
  const near = ease01((37 - depth) / 27) * ease01((27 - flank) / 16);
  const lower = 1 + near * (mode === 'close' ? 1.42 : 1.12);
  const withBall = a.ball.owner === null && !a.setPiece && !shot;
  const lane = withBall ? Math.max(flank, Math.abs(a.ball.x - GX)) : flank;
  const room = (Math.min(safe.w, W) - 42) / Math.max(8.5, lane + GHALF + .9) / base;
  // Under very short screens, leave enough room for the carrier and the
  // crossbar. Perspective compresses the ground more than the upright frame.
  const span = depth * Math.sin(CAM.pitch) + GH * heightK(W) * Math.cos(CAM.pitch);
  const high = (safe.h - 38) / (base * span) + .16;
  const target = Math.max(1, Math.min(room, high, lower));
  if (fresh || !st.push) return view.reduced ? Math.min(1.55, target) : target;
  if (shot || a.end) return st.push;
  const goal = withBall ? Math.min(target, st.push) : target;
  const t = Math.min(.1, Math.max(0, dt));
  const k = 1 - Math.exp(-(goal < st.push ? 7.4 : 3.8) * t);
  // A switch of flank must still leave room to pan instead of snapping.
  const soft = st.push + (goal - st.push) * k;
  return Math.min(st.push + 1.01 * t, Math.max(st.push - 2.1 * t, soft));
}

/**
 * One frame of the camera: the zoom (quantised, rate-limited), the eased framing, the carrier held
 * inside the box. `dt` is the real frame time (s); `t` the attack's clock (s) for the zoom's rate limit.
 * Returns the camera to draw with; `st` is updated.
 */
export function camStep(st: CamState, a: Attack, view: CamView, dt: number, t: number): PCam {
  const { W, H } = view;
  if (W > H) {
    const want = landscapeTarget(a, view);
    // A corner starts with the lens already between taker and target.
    // Keep panning towards the box from the kick, never back to the flag.
    if (a.setPiece?.kind === 'corner') st.flagX = want.x;
    else if (st.key !== a || !a.ball.flight || a.ball.owner !== null) st.flagX = undefined;
    if (st.flagX !== undefined) want.x = st.flagX < GX ? Math.max(want.x, st.flagX) : Math.min(want.x, st.flagX);
    const time = Math.max(0, Math.min(6, dt * 60));
    if (!st.land || st.key !== a) {
      st.land = { x: want.x, y: want.y };
      st.landZoom = want.zoom;
    }
    st.key = a;
    const ease = 1 - Math.pow(0.92, time);
    st.landZoom += (want.zoom - st.landZoom) * ease;
    st.land.x += (want.x - st.land.x) * (1 - Math.pow(0.905, time));
    st.land.y += (want.y - st.land.y) * ease;
    const cam = pcam(W, H, st.land.x, st.land.y, { ...LAND, s: landScale(H) * st.landZoom });
    const post = project(cam, GX, PL, GH);
    const feet = project(cam, a.ball.x, a.ball.y);
    const clearance = Math.max(view.safe.y + 6, Math.min(103, H * .28));
    const room = Math.max(0, view.safe.y + view.safe.h - 28 - feet.y);
    cam.hy += Math.min(room, Math.max(0, clearance - post.y));
    return cam;
  }
  if (view.replay) {
    st.push = 1;
    // an instant replay: in on the spot, 1.3x, the spot a little above the middle
    const s = baseScale(W) * 1.3;
    const p = { x: Math.max(14, Math.min(PW - 14, view.replay.x)), y: Math.min(view.replay.y, PL - 4) };
    return anchoredCam(W, H, p, W / 2, view.safe.y + view.safe.h * 0.55, s);
  }
  const fresh = st.key !== a;
  if (fresh) st.settle = 0;
  // the zoom: whole steps toward what the frame wants, one step at most every zoomGap s (a new attack
  // or reduced motion: straight there, one change)
  const want = Math.round(zoomWanted(a, view) / CAM.zoomStep) * CAM.zoomStep;
  if (fresh) {
    st.zoom = want;
    st.zoomAt = t;
  } else if (Math.abs(want - st.zoom) > 1e-6 && t - st.zoomAt >= CAM.zoomGap) {
    st.zoom = view.reduced ? want : st.zoom + Math.sign(want - st.zoom) * CAM.zoomStep;
    st.zoom = Math.round(st.zoom / CAM.zoomStep) * CAM.zoomStep;
    st.zoomAt = t;
    st.changes++;
  }
  const lens = st.lensZoom ?? st.zoom;
  const kZoom = 1 - Math.exp(-(st.zoom < lens ? 10 : 5) * Math.max(0, Math.min(0.12, dt)));
  st.lensZoom = fresh || view.reduced || Math.abs(lens - st.zoom) < 0.0001 ? st.zoom : lens + (st.zoom - lens) * kZoom;
  const base = scaleOf(view, st.lensZoom);
  st.push = attackLens(a, view, base, st, dt, fresh);
  const s = base * st.push;
  const goal = frameFor(a, view, s, st.push);
  const sub = subjectOf(a);
  if (!fresh && st.subj && st.subj !== sub && st.subjAt && st.sPrev) {
    // the anchor moves to another man (a pass, a tackle): put it where last frame's camera already shows
    // him, so the picture stays put and the easing below pans to the new framing
    const prev = anchoredCam(W, H, st.subjAt, st.ax, st.ay, st.sPrev);
    const q = project(prev, sub.x, sub.y);
    if (Number.isFinite(q.x) && Number.isFinite(q.y)) {
      st.ax = q.x;
      st.ay = q.y;
      st.settle = 0.4;
    }
  }
  st.subj = sub;
  st.subjAt = { x: sub.x, y: sub.y };
  st.sPrev = s;
  if (fresh) {
    st.ax = goal.ax;
    st.ay = goal.ay;
    st.key = a;
  } else {
    const n = Math.max(0, Math.min(6, dt * 60));
    const pace = view.mode === 'wide' || view.reduced ? 0.85 : a.ball.flight?.to != null ? 1.16 : 1;
    st.ax += (goal.ax - st.ax) * (1 - Math.pow(1 - CAM.ease.x, n * pace));
    st.ay += (goal.ay - st.ay) * (1 - Math.pow(1 - CAM.ease.y, n * pace));
  }
  // the easing never lets the man on the ball leave the safe box, the stands grow past 12% or (inside
  // 30 m) the goal mouth leave the frame
  const hx = clampTo(st.ax, goal.hard.x);
  const hy = clampTo(st.ay, goal.hard.y);
  if (!fresh && (st.settle ?? 0) > 0 && !view.reduced) {
    // just after a change of man: pan across into the box fast (about 0.1 s for a 100 px correction)
    st.settle = Math.max(0, (st.settle ?? 0) - dt);
    const lim = W * 0.06 * Math.max(1, Math.min(6, dt * 60));
    st.ax += Math.max(-lim, Math.min(lim, hx - st.ax));
    // the rows are held at once: they keep the stands and the goal mouth inside their limits
    st.ay = hy;
  } else {
    st.ax = hx;
    st.ay = hy;
  }
  return anchoredCam(W, H, sub, st.ax, st.ay, s);
}

/**
 * Codex (OpenAI). Offence frames a pass option and looks ahead to goal.
 * On defense the next decision often belongs to a player behind the ball,
 * under a thumb. Ease the minimum additional pan that fits his boots, while
 * keeping the live ball in view. A distant switch can never pull it away.
 * Preserve the current perspective, including the stick's screen-to-pitch ray.
 */
export function defensiveLens(st: CamState, cam: PCam, a: Attack, selected: Body, safe: Box, hk: number, dt: number): PCam {
  const p = project(cam, a.ball.x, a.ball.y, a.ball.h * hk);
  const d = project(cam, selected.x, selected.y);
  const land = cam.W > cam.H;
  const box = inner(safe);
  const bottom = safe.y + safe.h - 15;
  const x: Span = [(p.x - box.x - box.w) / p.s, (p.x - box.x) / p.s];
  const y: Span = [safe.y + 10 - p.y, bottom - p.y];
  // When the player is low in the landscape corners, clear both thumbs.
  const thumb = land && (d.x < cam.W * 0.28 || d.x > cam.W * 0.72);
  const limit = thumb ? Math.min(bottom, cam.H - Math.min(150, cam.H * 0.46)) : bottom;
  const dx: Span = [(d.x - box.x - box.w) / d.s, (d.x - box.x) / d.s];
  const dy: Span = [box.y - d.y, limit - d.y];
  const old = st.cover;
  const k = old ? 1 - Math.exp(-14 * Math.max(0, Math.min(0.1, dt))) : 1;
  const ease = (from: number, ball: Span, defender: Span) => {
    const goal = clampTo(clampTo(0, defender), ball);
    return clampTo(from + (goal - from) * k, ball);
  };
  const cx = ease(old?.x ?? 0, x, dx);
  const hy = ease(old?.y ?? 0, y, dy);
  st.cover = { x: cx, y: hy };
  return { ...cam, cx: cam.cx + cx, hy: cam.hy + hy };
}

/** The stands' share of the screen height for a camera: the far wall's base row over the height. */
export const standsShare = (cam: PCam) => Math.max(0, Math.min(1, project(cam, cam.cx, WALL_Y).y / cam.H));

/** Metres across the screen at a ground point's row. */
export const widthAt = (cam: PCam, p: Pt) => cam.W / project(cam, p.x, p.y).s;

import { MatchSurface } from '../pixel/surface';
import { floorGlass, gridLines } from '../pixel/markings';
import { ModelAtlas } from '../pixel/court3d/atlas';
// Draws arcade football in Astra's arena. Sideways it's the broadcast sideline (the whole field drawn
// once, blitted under a camera that follows the ball); upright it's a broadcast camera from behind
// the offense with perspective, the grass drawn a row at a time. On top: twenty-two rigged players
// in their kits, the ball, the posts, the lines, the routes before the snap and the slingshot's arc.
// What each player looks like and which clip or pose he shows is chosen in pixel/select-nfl.ts.
import { drawBody, SpriteCache, CanvasOut, freeCanvas } from '../pixel/body';
import { drawField, type FieldCam, fieldAt, fieldCam, fieldFacing, type FieldTheme } from '../pixel/field';
import { makeSideline } from './sideline';
import { mocapJoints, mocapKey } from '../pixel/mocap';
import { carryStance, motionFor, SpriteBudget } from '../pixel/motion';
import { drawGate } from '../pixel/ready';
import { type ArtScale, ART_C, type ArtSprite, blitSprite, quantPx, toView } from '../pixel/art-scale';
import { drawGroundMark } from '../pixel/ground';
import { drawFloor, type FieldTex, fieldTexture, type PCam, pitchAt, project } from '../pixel/persp';
import { drawnHeight, shoulderWidthPx } from '../pixel/proportions';
import type { Look } from '../pixel/body';
import { animOf, ballArm, lookFor, type Memo } from '../pixel/select-nfl';
import { ballNow, dist, FIELD_W, flightTime, isLine, maxThrow, peakOf, projectRoute, sight, speedOf, throwErrorRadius } from './engine';
import { contactRead } from './contact-read';
import { cameraMode } from './shared-v2';
import { ART, FootballCamera, FRAME, lensFor, type SafeBox } from './camera';
import { airBall, Bounce, contactMark, football, groundRing, laneArrow, LineFlash, pressureArc, recoveryMark, RING } from './overlay';
import { heaviness, leanForward, sprintLean, widen } from '../pixel/style';
import type { Juice } from '../juice';
import type { Body, Play, Pt } from './types';
import { receiveMark } from '../pixel/receive-mark';
import { routeLabel, type RouteBox } from './route-label';

export interface FbKit {
  jersey: string;
  trim: string;
  pants: string;
  helmet: string;
  stripe: string;
  socks: string;
  shoes: string;
  mask: string;
}

export interface FbOverlay {
  /** the slingshot's landing spot, while dragging */
  aim: Pt | null;
  /** first-down line */
  toGain: number | null;
  /** pre-snap: show the routes */
  routes: boolean;
  /** a new player's help: rings on the receivers while he's back to pass, by how open each is */
  open: boolean;
  shake: number;
  flash: number;
  /** trauma shake, kick, zoom and particles (render only) */
  juice?: Juice;
  /** nfl-2: the screen shows the receivers' name chips itself (no slot tags on the canvas) */
  chips?: boolean;
  /** Only the player controlling the live carrier needs skill prompts. */
  contact?: boolean;
  /** Local defensive turn. Never reveal the opponent's call, routes or gap. */
  defender?: { b: Body; show: boolean; hot: boolean; guide: Pt | null };
  /** White locates the club card in a local trial. Control and pass rings keep their usual colors. */
  guestId?: string;
  /** nfl-3: the camera's frame: the C15 action-safe box, reduced motion, Clutch staging, and the
   * pre-snap look-around (yards to shift the view by while the player drags the field) */
  frame?: { safe: SafeBox | null; reduced: boolean; clutch?: boolean; look?: Pt | null };
}

/** What the drawing needs from a camera, either kind. */
interface Lens {
  mode: 'side' | 'end';
  /** a field point on screen, and the pixels to a yard there */
  at(x: number, y: number, h?: number): { x: number; y: number; s: number };
  facing(dx: number, dy: number): number;
  /** bigger is nearer the viewer */
  near(x: number, y: number): number;
  pitch(y: number): number;
}

/** The left stick is larger on the shared defensive HUD than on offense.
 * Leave room for the ring and the carrier's body. A positive lead looks
 * downfield. Avoid spending the whole side view on a very narrow phone. */
export function pocketLead(side: FieldCam, defending: boolean, inset: number): number {
  const ringRight = defending ? 84 + 60 : 70 + 52;
  const left = Math.min(side.W * 0.44, Math.max(0, inset) + ringRight + 18);
  return (side.ax - left) / side.k;
}

export class FootballRenderer {
  private readonly models = new ModelAtlas();
  W = 0;
  H = 0;
  zoom = 1;
  mode: 'side' | 'end' = 'end';
  private side: FieldCam | null = null;
  private persp: PCam | null = null;
  private field: { canvas: HTMLCanvasElement; cam: FieldCam } | null = null;
  private tex: FieldTex | null = null;
  private floor: { lined: boolean; canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; img: ImageData; px: Uint32Array; key: string } | null = null;
  private sprites = new SpriteCache<ArtSprite>(600);
  /** the art pixel (pixel/art-scale.ts), set by the screen from its canvas each frame */
  art: ArtScale = ART_C;

  /** The game's over: hand back every canvas this drew with, now (iOS caps a page's canvas memory). */
  dispose() {
    this.models.dispose();
    this.sprites.dispose();
    for (const s of this.last.values()) freeCanvas(s.canvas);
    this.last.clear();
    freeCanvas(this.floor?.canvas);
    this.floor = null;
    freeCanvas(this.field?.canvas);
    this.field = null;
  }
  private looks = new Map<string, Look>();
  private memos = new Map<string, Memo>();
  /** the slingshot's drawn back this frame: the quarterback cocks his arm */
  private aiming = false;
  private follow: Pt | null = null;
  private pocketLead = Infinity;
  /** each player's drawing last frame, and how many new drawings this frame may still make */
  private last = new Map<string, ArtSprite>();
  private budget = new SpriteBudget();
  /** turf kicked up, confetti and the On Fire flames: field position and height, speed, life left, color, size */
  private bits: { x: number; y: number; h: number; vx: number; vy: number; vh: number; life: number; color: string; size: number; rise?: boolean }[] = [];
  /** what each player was doing last frame, to see a tackle or a move start */
  private acts = new Map<number, string>();
  private playSeen: Play | null = null;
  private lastNow = 0;
  private closing?: Body;
  /** nfl-3: the broadcast camera (camera.ts), the incompletion's bounce and the line to gain's flash (overlay.ts) */
  readonly cam = new FootballCamera();
  private bounce = new Bounce();
  private lineFlash = new LineFlash();
  /** the last pass in the air (for the bounce's direction) and the camera's last frame (real s) */
  private lastBall: { from: Pt; to: Pt } | null = null;
  private camAt = 0;
  /** The line to gain was reached: flash it (render-only; Football2 calls this at the whistle). */
  flashLine(y: number) {
    this.lineFlash.flash(y, performance.now() / 1000);
  }
  /** nfl-2: each player's head on screen as last drawn (css px), for the name chips */
  heads: Record<number, { x: number; y: number }> = {};
  /** a field point on screen (for effects drawn by the game) */
  screenOf(x: number, y: number, h = 0): { x: number; y: number; s: number } | null {
    return this.lens ? this.lens.at(x, y, h) : null;
  }
  /** an instant replay: the spot to look at, the camera pushed in a little */
  replay: Pt | null = null;
  private lens!: Lens;

  constructor(
    private theme: FieldTheme,
    private kits: [FbKit, FbKit],
    readonly surface = new MatchSurface(),
  ) {}

  /** Game pixels are screen pixels (crisp on any phone); upright gets the perspective camera. */
  resize(cssW: number, cssH: number) {
    const W = Math.max(1, Math.round(cssW));
    const H = Math.max(1, Math.round(cssH));
    if (W === this.W && H === this.H) return;
    this.W = W;
    this.H = H;
    this.mode = W > H ? 'side' : 'end';
    // the field and the floor are drawn for a size; the players' drawings are keyed by their size,
    // so they stay. What goes is freed (Safari's toolbar resizes the game as you tap near the
    // bottom, and a page's canvases count against a cap until they're freed)
    freeCanvas(this.field?.canvas);
    this.field = null;
    freeCanvas(this.floor?.canvas);
    this.floor = null;
    this.follow = null;
    if (this.mode === 'side') {
      this.side = fieldCam(W, H, FIELD_W / 2, 25);
      this.persp = null;
    } else {
      this.side = null;
      this.persp = lensFor(W, H, FIELD_W / 2, 25, FRAME.preRow, 1);
      this.cam.reset();
    }
    this.lens = this.makeLens();
  }

  private makeLens(): Lens {
    const sc = this.side;
    if (sc) {
      return {
        mode: 'side',
        at: (x, y, h = 0) => ({ ...fieldAt(sc, x, y, h), s: sc.k }),
        facing: (dx, dy) => fieldFacing(sc, dx, dy),
        near: (x) => -x,
        pitch: () => sc.pitch,
      };
    }
    const pc = this.persp!;
    return {
      mode: 'end',
      at: (x, y, h = 0) => project(pc, x, y, h),
      facing: (dx, dy) => Math.atan2(-dy, dx),
      near: (_x, y) => -y,
      pitch: (y) => pitchAt(pc, y),
    };
  }

  /** Sideways: where the camera wants to be: the ball (in the air, the man with it) and a bit
   * downfield, following across too (upright, camera.ts frames the play). */
  private target(p: Play, aim: Pt | null): Pt {
    if (this.replay) return { x: Math.max(12, Math.min(FIELD_W - 12, this.replay.x)), y: Math.min(this.replay.y + 2, 104) };
    const at = ballNow(p) ?? p.carrier ?? p.qb;
    const pre = p.phase === 'pre' || p.phase === 'drop';
    // (before the snap the line sits left of centre, so the deep safeties stay clear of the tray docked on the right)
    let y = at.y + (pre ? 11 : 3);
    if (aim && p.phase === 'drop') y = Math.max(y, (p.qb.y + aim.y) / 2 + 2);
    // an overthrow out the back: the camera stops at the end zone
    return { x: Math.max(20, Math.min(FIELD_W - 20, at.x)), y: Math.min(y, 100) };
  }

  /** Who a throw to `aim` is going to: the receiver whose route takes him closest, and where. */
  receiverFor(p: Play, aim: Pt): { b: Body; at: Pt } | null {
    const len = Math.min(maxThrow(p), dist(p.qb, aim));
    const flight = flightTime(p, len);
    let best: { b: Body; at: Pt } | null = null;
    let bestD = 99;
    for (const b of p.bodies) {
      if (b.side !== 'O' || b === p.qb || isLine(b)) continue;
      const at = projectRoute(b, flight);
      const d = dist(at, aim);
      if (d < bestD && dist(b, aim) / speedOf(b.p) <= flight + 0.45) {
        bestD = d;
        best = { b, at };
      }
    }
    return best && bestD < 6 ? best : null;
  }

  private sprite(b: Body, t: number, p: Play, s: number): ArtSprite {
    const L = this.lens;
    const who = b.p.id + '|' + b.side;
    let memo = this.memos.get(who);
    if (!memo) {
      memo = { gait: { t, frac: (b.id * 0.29) % 1 }, face: { x: 0, y: b.side === 'O' ? 1 : -1 }, faceAt: t };
      this.memos.set(who, memo);
    }
    const moving = Math.hypot(b.vx, b.vy) > 0.6;
    const grounded = b.act === 'tackle' || b.act === 'down';
    // facing: where he's going, or (set) up the field for the offense, down it for the defense; a
    // man diving or going down keeps the way he faced as it started
    const assignment = p.bodies.find((o) => o.id === b.mark);
    const openHips = b.act === 'backpedal' && Math.hypot(b.vx, b.vy) > 4.8 && assignment && assignment.y > b.y - 1;
    const watch = b.act === 'backpedal' && !openHips ? p.qb : null;
    let dir = grounded ? memo.face : watch ? { x: watch.x - b.x, y: watch.y - b.y } : moving ? { x: b.vx, y: b.vy } : b.side === 'O' ? { x: 0, y: 1 } : { x: 0, y: -1 };
    if (p.placeKick && (b === p.qb || b === p.rb)) {
      dir = b === p.qb ? {x:-1,y:0} : {x:.35,y:1};
      memo.face = dir;
    }
    if (!grounded) {
      const target = Math.atan2(dir.y, dir.x), old = Math.atan2(memo.face.y, memo.face.x);
      const delta = Math.atan2(Math.sin(target - old), Math.cos(target - old));
      // Turn the runner's torso onto the cut in the first few frames. The rest of
      // the players still round off their changes of direction.
      const turn = b === p.carrier && p.phase === 'run' ? 27 : 14;
      const facing = old + delta * Math.min(1, Math.max(0, t - memo.faceAt) * turn);
      memo.face = { x: Math.cos(facing), y: Math.sin(facing) };
      dir = memo.face;
    }
    memo.faceAt = t;
    // sizes, angles and (for small, far players) facings in steps, so a player moving up the field
    // reuses his drawings
    // drawn with V2's height spread around the league mean (render only: the engine keeps b.p.ht)
    // rasterised at its own art size (far players natively, never scaled down from a bigger drawing)
    const raw = Math.max(8, this.art.artPxFor((drawnHeight('nfl', b.p.ht) / 36) * s));
    const px = quantPx(raw, this.art.viewPerArt);
    const dirs = px < 22 ? 8 : 16;
    const fb = (Math.round((L.facing(dir.x, dir.y) / (Math.PI * 2)) * dirs) + dirs) % dirs;
    // seen from high up close: the rig reads best no steeper than this
    const pitch = Math.round(Math.min(0.9, L.pitch(b.y)) / 0.15) * 0.15;
    let look = this.looks.get(who);
    if (!look) {
      look = lookFor(b, this.kits[b.side === 'O' ? 0 : 1]);
      this.looks.set(who, look);
    }
    const an = carryStance(animOf(b, t, p, look, memo, this.aiming), t, b.id, b === p.carrier && b.act === 'carry' && p.phase === 'run');
    const stride = motionFor(memo, t, an);
    // far, small players step their clips more coarsely (fewer new drawings as the camera moves)
    const step = an.clip ? (px < 22 ? Math.max(3, an.step ?? 2) : (an.step ?? 2)) : 1;
    const frame = an.clip ? stride.frame(step, b === p.carrier) : 0;
    // body type on the run: a heavy man's wider base, a burner's sprint lean
    const striding = !!an.clip && (an.clip === 'jog' || an.clip === 'run' || an.clip === 'sprint');
    const heavy = striding ? Math.round(heaviness(b.p.wt, b.p.ht) * 4) / 4 : 0;
    const lean = striding ? sprintLean(b.p.a.SPD ?? 70, Math.hypot(b.vx, b.vy) / Math.max(1, speedOf(b.p))) : 0;
    if (this.models.active) {
      const view = { facing: L.facing(dir.x, dir.y), pitch: Math.min(0.9, L.pitch(b.y)) };
      const size = Math.max(8, (drawnHeight('nfl', b.p.ht) / 36) * s);
      const mirror = look.app?.hand === 'L' && b.p.pos === 'QB';
      if (!an.clip) return this.models.add(look, { ...an.pose, lift: 0 }, view, size, mirror);
      let j = stride.joints(look);
      if (heavy) j = widen(j, heavy * 0.45, heavy * 0.008);
      if (lean) j = leanForward(j, lean);
      if (an.ball) j = ballArm(j, an.ball);
      return this.models.add(look, j, view, size, mirror);
    }
    const key = (an.clip ? mocapKey(an.clip, frame, an.ground) + (an.ball ?? '') : an.key) + (heavy ? 'w' + heavy : '') + (lean ? 'l' + lean : '');
    const k = who + '|' + key + '|' + fb + '/' + dirs + '|' + px + '|' + pitch + this.art.keySuffix;
    let spr = this.sprites.get(k);
    if (spr) this.budget.cached(who);
    if (!spr) {
      // a few new drawings a frame at most (the man with the ball always gets his): past that, he
      // keeps his last one a frame longer
      const last = this.last.get(who);
      if (!this.budget.take(who, !last || b === p.carrier) && last) return last;
      const view = { facing: (fb / dirs) * Math.PI * 2, pitch };
      const mirror = look.app?.hand === 'L' && b.p.pos === 'QB';
      const make = () => {
        if (!an.clip) return drawBody(look, { ...an.pose, lift: 0 }, view, px, mirror);
        let j = mocapJoints(an.clip, frame, look, { ground: an.ground });
        if (heavy) j = widen(j, heavy * 0.45, heavy * 0.008);
        if (lean) j = leanForward(j, lean);
        if (an.ball) j = ballArm(j, an.ball);
        return drawBody(look, j, view, px, mirror);
      };
      try {
        spr = toView(make(), this.art);
      } catch (e) {
        if (!(e instanceof CanvasOut)) throw e;
        // the phone is out of canvas memory: let go of every old drawing and try once more; failing
        // that, he keeps last frame's
        this.sprites.dispose(this.last.values());
        try {
          spr = toView(make(), this.art);
        } catch {
          if (last) return last;
          throw e;
        }
      }
      this.sprites.set(k, spr, this.last.values());
    }
    this.last.set(who, spr);
    return spr;
  }

  private drawGround(ctx: CanvasRenderingContext2D) {
    if (this.side) {
      const c = this.side;
      if (!this.field) {
        try {
          this.field = makeSideline(c, this.theme);
        } catch {
          // A constrained browser may refuse the extra canvas for the stands.
          this.field = drawField(c, this.theme, { crowd: false });
        }
      }
      const fld = this.field;
      const origin = fieldAt(fld.cam, c.fx, c.fy);
      ctx.fillStyle = '#101e35';
      ctx.fillRect(0, 0, this.W, this.H);
      ctx.drawImage(fld.canvas, Math.round(c.ax - origin.x), Math.round(c.ay - origin.y));
      return;
    }
    if (!this.tex) this.tex = fieldTexture(this.theme);
    // Full CSS resolution on phones. Limit very large tablet/desktop casts.
    const q = this.W * this.H > 620000 ? 2 : 1;
    if (!this.floor) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(this.W / q);
      canvas.height = Math.ceil(this.H / q);
      const fctx = canvas.getContext('2d', { willReadFrequently: true })!;
      const img = fctx.createImageData(canvas.width, canvas.height);
      this.floor = { lined: false, canvas, ctx: fctx, img, px: new Uint32Array(img.data.buffer), key: '' };
    }
    const fl = this.floor;
    // nfl-3 (V2 §C.6): the floor is re-projected only when the camera has moved; a still camera
    // (the play call, a held drag) blits the last one
    const pc = this.persp!;
    const key = [pc.cx, pc.cy, pc.ch, pc.f, pc.hy].map((v) => Math.round(v * 1000)).join(',');
    // If the display missed its budget, project markings onto the same
    // 1:1 floor as the wood or grass. A held camera reuses the entire pass.
    const lined = q === 1 && this.surface.useFloor;
    if (key !== fl.key || lined !== fl.lined) {
      fl.key = key;
      drawFloor(pc, this.tex, fl.px, q);
      fl.ctx.putImageData(fl.img, 0, 0);
      if (lined) gridLines(fl.ctx, (x,y)=>project(pc,x,y), this.H, FIELD_W);
      fl.lined = lined;
    }
    floorGlass(ctx, fl.canvas, fl.canvas.width * q, fl.canvas.height * q);
    if (!lined) gridLines(ctx, (x,y)=>project(pc,x,y), this.H, FIELD_W);
  }

  /** Goal posts at the back of an end zone: yellow, a crossbar at 10 ft, uprights to 35 ft. */
  private posts(ctx: CanvasRenderingContext2D, y: number) {
    const L = this.lens;
    const base = L.at(FIELD_W / 2, y);
    const bar = L.at(FIELD_W / 2, y, 3.33);
    const w = Math.max(1, Math.round(base.s * 0.18));
    ctx.fillStyle = '#b8960e';
    ctx.fillRect(Math.round(base.x - w / 2), Math.round(bar.y), w, Math.max(1, Math.round(base.y - bar.y)));
    ctx.strokeStyle = '#f7d21d';
    ctx.lineWidth = w;
    ctx.beginPath();
    const l = L.at(FIELD_W / 2 - 3.08, y, 3.33);
    const r = L.at(FIELD_W / 2 + 3.08, y, 3.33);
    ctx.moveTo(l.x, l.y);
    ctx.lineTo(r.x, r.y);
    for (const sx of [-3.08, 3.08]) {
      const a = L.at(FIELD_W / 2 + sx, y, 3.33);
      const b = L.at(FIELD_W / 2 + sx, y, 11.7);
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    ctx.stroke();
  }

  /** A burst at a field spot: turf off a cut or a tackle, confetti for a touchdown. */
  private burst(x: number, y: number, n: number, kind: 'turf' | 'confetti') {
    const turf = ['#3c7a2c', '#58993c', '#6b4a2a', '#8a6a3c'];
    const conf = [this.kits[0].jersey, this.kits[0].trim, '#ffffff', '#ffd23a'];
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = kind === 'turf' ? 1.5 + Math.random() * 2.5 : 2 + Math.random() * 5;
      this.bits.push({
        x: x + (kind === 'confetti' ? (Math.random() - 0.5) * 3 : 0),
        y: y + (kind === 'confetti' ? (Math.random() - 0.5) * 3 : 0),
        h: kind === 'turf' ? 0.1 : 2.5 + Math.random() * 1.5,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        vh: kind === 'turf' ? 2 + Math.random() * 3 : 4 + Math.random() * 6,
        life: kind === 'turf' ? 0.45 + Math.random() * 0.25 : 1.4 + Math.random() * 0.8,
        color: (kind === 'turf' ? turf : conf)[Math.floor(Math.random() * 4)],
        size: kind === 'turf' ? 0.16 : 0.22,
      });
    }
    if (this.bits.length > 400) this.bits.splice(0, this.bits.length - 400);
  }

  /** Watch the players for the moments worth a burst, move the bits along and draw them. */
  private particles(ctx: CanvasRenderingContext2D, p: Play) {
    const now = performance.now() / 1000;
    const dt = this.lastNow ? Math.min(0.05, now - this.lastNow) : 0;
    this.lastNow = now;
    if (this.playSeen !== p) {
      this.playSeen = p;
      this.acts.clear();
      for (const b of p.bodies) this.acts.set(b.id, b.act);
    }
    for (const b of p.bodies) {
      const was = this.acts.get(b.id);
      if (was !== b.act) {
        if (b.act === 'down') this.burst(b.x, b.y, 12, 'turf');
        else if (b.act === 'juke' || b.act === 'spin' || b.act === 'truck' || b.act === 'tackle') this.burst(b.x, b.y, 7, 'turf');
        else if (b.act === 'celebrate') this.burst(b.x, b.y, 70, 'confetti');
        this.acts.set(b.id, b.act);
      }
    }
    // On Fire: flames lick up off the quarterback while he has it
    if (p.fire && p.carrier === p.qb && (p.phase === 'pre' || p.phase === 'drop') && dt > 0) {
      const fire = ['#fff1a0', '#ffd23a', '#ff9a2a', '#ff5a1f'];
      for (let i = 0; i < 2; i++)
        this.bits.push({ x: p.qb.x + (Math.random() - 0.5) * 1.1, y: p.qb.y + (Math.random() - 0.5) * 0.6, h: Math.random() * 1.2, vx: 0, vy: 0, vh: 2.2 + Math.random() * 1.8, life: 0.3 + Math.random() * 0.25, color: fire[Math.floor(Math.random() * 4)], size: 0.15, rise: true });
    }
    const L = this.lens;
    this.bits = this.bits.filter((q) => (q.life -= dt) > 0);
    for (const q of this.bits) {
      const conf = q.size > 0.2;
      q.x += q.vx * dt;
      q.y += q.vy * dt;
      q.h = Math.max(0, q.h + q.vh * dt);
      // confetti flutters down; turf drops; flames rise
      if (!q.rise) q.vh -= (conf ? 3.2 : 14) * dt;
      if (conf) {
        q.vh = Math.max(q.vh, -1.6);
        q.vx *= 0.98;
        q.vy *= 0.98;
      }
      const a = L.at(q.x, q.y, q.h);
      const d = Math.max(1, Math.round(a.s * q.size));
      ctx.fillStyle = q.color;
      ctx.fillRect(Math.round(a.x - d / 2), Math.round(a.y - d / 2), d, conf && Math.floor(now * 10 + q.x) % 2 ? Math.max(1, d - 1) : d);
    }
  }

  draw(ctx: CanvasRenderingContext2D, p: Play, ballOn: number, o: FbOverlay) {
    // the first frame waits for the clips and looks (players-3, pixel/ready.ts)
    if (!drawGate('nfl')) return;
    const paintStart = performance.now();
    ctx.setTransform(this.art.backing, 0, 0, this.art.backing, 0, 0);
    ctx.imageSmoothingEnabled = false;
    this.aiming = !!o.aim;
    const real = performance.now() / 1000;
    const reduced = !!o.frame?.reduced;
    // follow the play: sideways the classic follow, upright the broadcast camera (camera.ts)
    if (this.side) {
      const want = this.target(p, o.aim);
      const linedUp = this.playSeen !== p && p.phase === 'pre';
      if (!this.follow || linedUp) {
        // Read at setup or a fresh formation only. The iOS notch changes
        // where the stick sits, even when the canvas spans the whole screen.
        const host = ctx.canvas.parentElement;
        const inset = host ? parseFloat(getComputedStyle(host).getPropertyValue('--sal')) || 0 : 0;
        this.pocketLead = pocketLead(this.side, !!o.defender, inset);
      }
      if (o.defender?.show) {
        const d = o.defender.b;
        want.x += Math.max(-5, Math.min(5, (d.x - want.x) * 0.35));
      }
      if (!this.follow || linedUp) this.follow = want;
      this.follow = { x: this.follow.x + (want.x - this.follow.x) * 0.08, y: this.follow.y + (want.y - this.follow.y) * 0.1 };
      // Bound the eased position too. Backpedaling and a large cutback
      // can otherwise carry the ball underneath the stick for a full beat.
      if (!this.replay && !o.aim && !p.placeKick && p.phase !== 'dead' && !p.ball)
        this.follow.y = Math.min(this.follow.y, (p.carrier ?? p.qb).y + this.pocketLead);
      // The defender's controls remain visible for a fourth-down kick.
      // Keep the approach in view, then let the lens follow the flight.
      if (o.defender && p.placeKick && (p.phase === 'pre' || (p.ball && p.t <= p.ball.t0)))
        this.follow.y = Math.min(this.follow.y, p.rb.y + this.pocketLead);
      this.side.fx = this.follow.x;
      this.side.fy = this.follow.y;
    } else {
      const dt = this.camAt ? real - this.camAt : 0;
      const secondary = o.defender?.show && !p.ball ? o.defender.b : o.aim;
      this.persp = this.cam.update({ W: this.W, H: this.H, p, mode: cameraMode('nfl'), aim: secondary, safe: o.frame?.safe ?? null, reduced, clutch: o.frame?.clutch, replay: this.replay, look: o.frame?.look ?? null }, dt);
    }
    this.camAt = real;
    this.lens = this.makeLens();
    // the pass in the air, remembered for the incompletion's bounce
    if (p.ball) this.lastBall = { from: p.ball.from, to: p.ball.to };
    this.bounce.watch(p, real, this.lastBall);
    if (!p.ball && !p.end) this.lastBall = null;
    // sprites, shadows and rings are ART times the projected size (camera.ts); sideways stays 1:1
    const art = this.side ? 1 : ART;
    const L = this.lens;
    this.budget.begin(4);
    const jv = o.juice?.view() ?? { x: 0, y: 0, scale: 1 };
    const shx = (o.shake ? Math.round((Math.random() - 0.5) * o.shake * 2) : 0) + jv.x;
    const shy = (o.shake ? Math.round((Math.random() - 0.5) * o.shake * 2) : 0) + jv.y;
    ctx.save();
    if (jv.scale !== 1) {
      ctx.translate(this.W / 2, this.H * 0.6);
      ctx.scale(jv.scale, jv.scale);
      ctx.translate(-this.W / 2, -this.H * 0.6);
    }
    ctx.translate(shx, shy);
    this.drawGround(ctx);
    // the line of scrimmage and the line to gain
    const across = (y: number, color: string) => {
      const a = L.at(0, y);
      const b = L.at(FIELD_W, y);
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(1, Math.round(a.s * 0.14));
      ctx.beginPath();
      ctx.moveTo(Math.round(a.x), Math.round(a.y) + 0.5);
      ctx.lineTo(Math.round(b.x), Math.round(b.y) + 0.5);
      ctx.stroke();
    };
    across(ballOn, '#4aa8ff');
    if (o.toGain !== null && o.toGain < 100) across(o.toGain, '#ffd23a');
    this.lineFlash.draw(ctx, L, FIELD_W, real, reduced);
    this.posts(ctx, 110);
    // the run's lane, before the snap and through the mesh
    if (!o.defender) laneArrow(ctx, L, p);
    // the routes before the snap, a color for each man, an arrowhead at the end
    if (o.routes) {
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      for (const b of p.bodies) {
        if (b.side !== 'O' || !b.route.length || isLine(b) || b === p.qb) continue;
        const pts = [L.at(b.x, b.y), ...b.route.map((w) => L.at(w.x, w.y))];
        const wdt = Math.max(2, Math.round(pts[0].s * 0.16));
        for (const [color, wd, dy] of [
          ['rgba(0,0,0,0.35)', wdt + 2, 1],
          [ROUTE_COLOR[b.slot] ?? '#ffffff', wdt, 0],
        ] as const) {
          ctx.strokeStyle = color;
          ctx.lineWidth = wd;
          ctx.beginPath();
          pts.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y + dy) : ctx.moveTo(q.x, q.y + dy)));
          ctx.stroke();
        }
        // the arrowhead
        const a = pts[pts.length - 2];
        const e = pts[pts.length - 1];
        const ang = Math.atan2(e.y - a.y, e.x - a.x);
        const hl = Math.max(6, Math.round(e.s * 0.6));
        ctx.fillStyle = ROUTE_COLOR[b.slot] ?? '#ffffff';
        ctx.beginPath();
        ctx.moveTo(e.x + Math.cos(ang) * hl * 0.6, e.y + Math.sin(ang) * hl * 0.6);
        ctx.lineTo(e.x + Math.cos(ang + 2.5) * hl * 0.6, e.y + Math.sin(ang + 2.5) * hl * 0.6);
        ctx.lineTo(e.x + Math.cos(ang - 2.5) * hl * 0.6, e.y + Math.sin(ang - 2.5) * hl * 0.6);
        ctx.fill();
      }
    }
    // shadows (pixel/ground.ts: V2's soft contact shadow, sized to his shoulders and pads)
    for (const b of p.bodies) {
      const f = L.at(b.x, b.y);
      const tall = (drawnHeight('nfl', b.p.ht) / 36) * f.s * art;
      drawGroundMark(ctx, { x: f.x, y: f.y, shoulderPx: shoulderWidthPx(b.p.ht, b.p.wt, tall, isLine(b) || b.p.pos === 'DT' || b.p.pos === 'DE' ? 1.25 : 1), pitch: L.pitch(b.y) });
    }
    // who's open: green, tight (yellow) or covered (red), live while the quarterback has it
    if (o.open && p.phase === 'drop' && p.call === 'pass' && p.carrier === p.qb) {
      for (const b of p.bodies) {
        if (b.side !== 'O' || b === p.qb || isLine(b) || b.job === 'block') continue;
        let near = 99;
        for (const d of p.bodies) if (d.side === 'D' && d.job !== 'rush') near = Math.min(near, dist(d, b));
        const f = L.at(b.x, b.y);
        const rx = Math.max(5, Math.round(f.s * art * 0.7));
        // open green, tight amber, covered grey (gold, teal and red are the V2 rings' alone)
        ctx.strokeStyle = near >= 3.2 ? 'rgba(62,240,122,0.95)' : near >= 1.8 ? 'rgba(255,150,50,0.95)' : 'rgba(200,206,220,0.85)';
        ctx.lineWidth = Math.max(2, Math.round(f.s * 0.12));
        ctx.beginPath();
        ctx.ellipse(Math.round(f.x), Math.round(f.y), rx, Math.max(2, Math.round(rx * Math.sin(L.pitch(b.y)))), 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    // the V2 ground rings (overlay.ts): gold under the man you control (the quarterback before the
    // snap, then whoever has it), teal under the receiver your throw is going to, and a red arc on
    // the side the rush comes from
    const guest = o.guestId && !this.replay ? p.bodies.find(b => b.p.id===o.guestId) : undefined;
    if (guest && !p.end) groundRing(ctx,L,guest,0.88*art,'#ffffff',0.96);
    const lead = p.phase === 'pre' ? (p.placeKick ? p.rb : p.qb) : p.carrier;
    if (o.defender?.show) {
      const { b, hot, guide } = o.defender;
      if (guide && dist(b, guide) > 1.4) {
        const a = L.at(b.x, b.y);
        const z = L.at(guide.x, guide.y);
        ctx.save();
        ctx.strokeStyle = '#14392eae';
        ctx.lineWidth = 4;
        ctx.setLineDash([5, 5]);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(z.x, z.y);
        ctx.stroke();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#93ffef';
        ctx.stroke();
        ctx.restore();
        groundRing(ctx, L, guide, 0.69 * art, RING.target, 0.94);
      }
      if (lead) groundRing(ctx, L, lead, 0.65 * art, RING.pressure);
      groundRing(ctx, L, b, 0.75 * art, RING.you);
      if (hot) groundRing(ctx, L, b, 1.07 * art, '#ffffff');
    } else if (lead && !this.replay && !p.end && !o.defender) groundRing(ctx, L, lead, 0.6 * art, RING.you);
    const goingTo = !this.replay && p.phase === 'drop' && o.aim
      ? this.receiverFor(p, o.aim)
      : p.phase === 'air' && p.ball && !p.ball.away
        ? p.ball.target === undefined ? this.receiverFor(p, p.ball.to) : { b: p.bodies[p.ball.target], at: p.ball.to }
        : null;
    if (goingTo && !o.defender) {
      groundRing(ctx, L, goingTo.b, 0.55 * art, RING.target);
      const move=p.ball?.firstStep;
      if(move && p.phase==='air' && !p.ball?.secure && !this.replay && !p.end){
        const r=goingTo.b;
        const pt=L.at(r.x,r.y);
        const dir=move.kind==='juke'?move.dir:1;
        receiveMark(ctx,pt,L.at(r.x+dir,r.y),.65*pt.s*art,move.kind==='spin');
      }
    }
    if (!this.replay && !o.defender) pressureArc(ctx, L, p);
    // Show only one live tackle read, including the gathering defender.
    const interactive = !this.replay && o.contact;
    const read = interactive ? contactRead(p, this.closing) : null;
    this.closing = read?.defender;
    if (read && p.carrier) contactMark(ctx, L, p.carrier, read, art);
    else if (interactive) recoveryMark(ctx, L, p, art, reduced);
    // the runner's stamina, under him, once a move has cost him some
    if (!o.defender && p.phase === 'run' && p.carrier && p.stamina < 0.99) {
      const c = p.carrier;
      const f = L.at(c.x, c.y);
      const w = Math.max(16, Math.round(f.s * art * 1.2));
      const h = Math.max(3, Math.round(f.s * 0.14));
      const x = Math.round(f.x - w / 2);
      const y = Math.round(f.y + Math.max(4, f.s * art * 0.45));
      ctx.fillStyle = 'rgba(6,10,8,0.8)';
      ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
      ctx.fillStyle = p.stamina < 0.25 ? '#ff5a5a' : p.stamina < 0.5 ? '#ffd23a' : '#3ef0c0';
      ctx.fillRect(x, y, Math.max(1, Math.round(w * p.stamina)), h);
    }
    // the players, far to near
    const order = [...p.bodies].sort((a, b) => L.near(a.x, a.y) - L.near(b.x, b.y));
    const heads: Record<number, { x: number; y: number }> = {};
    let hand: { x: number; y: number; s: number } | null = null;
    this.models.begin(this.art.option === 'C');
    const prepared: { b: Body; f: ReturnType<Lens['at']>; spr: ArtSprite }[] = [];
    for (const b of order) {
      const f = L.at(b.x, b.y);
      if (f.y < -40 || f.y > this.H + 80 || f.x < -60 || f.x > this.W + 60) continue;
      const spr = this.sprite(b, p.t, p, spriteScale(b.p.ht, f.s * art));
      prepared.push({ b, f, spr });
    }
    this.models.flush();
    for (const { b, f, spr } of prepared) {
      // a spectacular catch: a receiver with the hands for it (SPC 85+) goes up and gets a high ball
      const since = p.t - b.actAt;
      const leap = b.act === 'catch' && b === p.catcher && p.catchInfo?.high && (b.p.a.SPC ?? 0) >= 85 && since < 0.42 ? Math.sin((since / 0.42) * Math.PI) * 0.55 : 0;
      const g = leap ? L.at(b.x, b.y, leap) : f;
      const x = spr.region ? g.x - spr.ax : Math.round(g.x - spr.ax);
      const y = spr.region ? g.y - spr.ay : Math.round(g.y - spr.ay);
      // a burner with the ball in the open field (SPD 92+): a short afterimage
      if (b === p.carrier && p.phase === 'run' && (b.p.a.SPD ?? 0) >= 92 && Math.hypot(b.vx, b.vy) > 8.6 && !this.replay) {
        const a0 = ctx.globalAlpha;
        for (const [back, alpha] of [[14, 0.12], [9, 0.2], [4, 0.3]] as const) {
          const q = b.trail[b.trail.length - 1 - back];
          if (!q) continue;
          const at = L.at(q.x, q.y);
          ctx.globalAlpha = a0 * alpha;
          blitSprite(ctx, spr, Math.round(at.x - spr.ax), Math.round(at.y - spr.ay));
        }
        ctx.globalAlpha = a0;
      }
      blitSprite(ctx, spr, x, y);
      heads[b.id] = { x: Math.round(g.x), y: y + spr.top };
      if (b === p.carrier) {
        const hd = b.act === 'throw' || p.phase === 'pre' || p.phase === 'drop' ? spr.handR : spr.handL;
        hand = { x: x + hd.x, y: y + hd.y, s: f.s };
        // shaky hands (CTH under 70): the ball pops up off his hands before he secures it
        if (b.act === 'catch' && (b.p.a.CTH ?? 70) < 70 && since < 0.38) {
          const k = since / 0.38;
          hand = { x: hand.x + Math.round(Math.sin(k * Math.PI * 3) * f.s * 0.12), y: hand.y - Math.round(Math.sin(k * Math.PI) * f.s * 0.45), s: f.s };
        }
      }
    }
    this.heads = heads;
    // the ball: in the air (its shadow ring on the turf and a trail), bouncing loose after an
    // incompletion, or in his hands (overlay.ts; never under 4×3 px)
    if (p.ball) airBall(ctx, L, p, art, reduced);
    else if (p.placeKick && p.phase === 'pre') {
      const held = L.at(p.bx, p.los-7, .14);
      football(ctx, held.x, held.y, held.s*art, 0);
    }
    else if (hand) football(ctx, hand.x, hand.y, hand.s * art, 0);
    else this.bounce.draw(ctx, L, real, art, reduced);
    // the slingshot: the arc (as much of it as he can see: an accurate passer all of it, a weaker one
    // or one with a rusher in his face only its start), where it lands and who it's going to
    if (o.aim && p.qb) {
      const from = p.qb;
      const len = Math.hypot(o.aim.x - from.x, o.aim.y - from.y);
      const peak = peakOf(len,p.passType);
      const seen = sight(p, len);
      const n = Math.max(10, Math.round(len / 1.1));
      // the arc: bold dots with a dark edge, smaller as they go away, fading out where his sight ends
      for (let i = 1; i < n; i++) {
        if (i % 2) continue;
        const k = i / n;
        if (k > seen) break;
        const q = L.at(from.x + (o.aim.x - from.x) * k, from.y + (o.aim.y - from.y) * k, 1.8 + 4 * peak * k * (1 - k));
        const d = Math.max(3, Math.round(q.s * 0.3));
        ctx.globalAlpha = seen < 1 ? Math.max(0.15, Math.min(1, (seen - k) / 0.14)) : 1;
        ctx.fillStyle = 'rgba(0,0,0,0.45)';
        ctx.fillRect(Math.round(q.x - d / 2) - 1, Math.round(q.y - d / 2) - 1, d + 2, d + 2);
        ctx.fillStyle = p.fire ? '#ffc04a' : '#ffffff';
        ctx.fillRect(Math.round(q.x - d / 2), Math.round(q.y - d / 2), d, d);
      }
      ctx.globalAlpha = 1;
      const to = seen >= 1 ? this.receiverFor(p, o.aim) : null;
      if (seen >= 1 && to) {
        const g = L.at(to.at.x, to.at.y);
        const rr = Math.max(4, Math.round(g.s * art * 0.45));
        ctx.strokeStyle = 'rgba(79,227,193,0.75)';
        ctx.lineWidth = Math.max(1, Math.round(g.s * 0.1));
        ctx.beginPath();
        ctx.ellipse(Math.round(g.x), Math.round(g.y), rr, Math.max(2, Math.round(rr * Math.sin(L.pitch(to.at.y)))), 0, 0, Math.PI * 2);
        ctx.stroke();
        const h = heads[to.b.id];
        if (h) label(ctx, to.b.p.tag, h.x, h.y - 14, '#ffe08a', this.W);
      }
      if (seen >= 1) {
        const land = L.at(o.aim.x, o.aim.y);
        const r = Math.max(6, Math.round(land.s * throwErrorRadius(p, len)));
        ctx.strokeStyle = to ? '#3ef0a0' : '#ffffff';
        ctx.lineWidth = Math.max(2, Math.round(land.s * 0.16));
        ctx.beginPath();
        ctx.ellipse(Math.round(land.x), Math.round(land.y), r, Math.max(2, Math.round(r * Math.sin(L.pitch(o.aim.y)))), 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    this.particles(ctx, p);
    o.juice?.draw(ctx);
    // (ability pops live in the screen's toast line now: one a play, nfl-3 / V-4)
    // names: the receivers before the snap, the man with the ball after
    const boxes:RouteBox[]=[];
    const tag = (b: Body, color: string, text = b.p.tag, up = 14) => {
      const h = heads[b.id];
      if (h) label(ctx, text, h.x, h.y - up, color, this.W, boxes);
    };
    if (guest && p.phase==='pre' && guest.side==='D' && !isLine(guest)) tag(guest,'#ffffff');
    if (o.routes) for (const b of p.bodies) if (b.side === 'O' && !isLine(b) && b !== p.qb) tag(b, ROUTE_COLOR[b.slot] ?? '#ffffff');
    if(p.phase==='drop'&&p.call==='pass'&&!o.chips)for(const b of p.bodies)if(b.side==='O'&&b!==p.qb&&!isLine(b))tag(b,ROUTE_COLOR[b.slot]??'#ffffff',b.slot,18);
    if (o.defender?.show) {
      const { b, hot } = o.defender;
      const name = b.p.id.startsWith('depth:') ? b.slot + ' ' + (b.p.num ?? '') : b.p.tag;
      const h = heads[b.id], safe = o.frame?.safe;
      if (h && (!safe || (h.y > safe.top + 20 && h.y < safe.bottom)))
        tag(b, hot ? '#ffffff' : '#ffe08a', name, 11);
    } else if (!o.defender && p.carrier && p.phase === 'run') tag(p.carrier, '#ffe08a');
    if (read?.committed) tag(read.defender, '#ff8a3a', '!', 32);
    ctx.restore();
    if (o.flash > 0) {
      ctx.fillStyle = 'rgba(255,255,255,' + Math.min(0.8, o.flash).toFixed(2) + ')';
      ctx.fillRect(0, 0, this.W, this.H);
    }
    this.surface.frame(paintStart, performance.now());
  }
}

/**
 * nfl-3: the scale a player is drawn at, snapped so a sprite 28 px or taller changes size in 4 px
 * steps (2 px below): at the larger NFL sprites the camera's easing would otherwise rebuild each
 * man's drawing every couple of frames as he moves in depth (V2 §C.6 snaps sprite scale to steps).
 */
function spriteScale(ht: number, s: number): number {
  const yd = ht / 36;
  const px = yd * s;
  if (px < 28) return s;
  return (Math.round(px / 4) * 4) / yd;
}

/** each receiver's route in its own color, the way the play art shows them */
const ROUTE_COLOR: Record<string, string> = { X: '#ffd23a', SL: '#ff7aa8', Z: '#5cb8ff', TE: '#7cf08c', RB: '#c7a2ff' };

// Astra. Keep the route hint and carrier name readable over turf, hash marks and
// bodies. The small underside pointer stays on the head near either sideline.
function label(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, color: string, W: number, boxes:RouteBox[]=[]) {
  const up = s.toUpperCase().slice(0, 12);
  if (!up || x < -5 || x > W + 5) return;
  const danger = s === '!';
  ctx.font = 'italic 900 11px Archivo, sans-serif';
  const w = Math.min(90, Math.ceil(ctx.measureText(up).width) + 12);
  const box=routeLabel(x,y,w,W,boxes);
  const x0=box.x;
  const base=box.y+16;
  boxes.push(box);
  ctx.fillStyle = danger ? '#fa7042' : 'rgba(3,22,32,.91)';
  ctx.beginPath();
  ctx.moveTo(x0 + 3, base - 16);
  ctx.lineTo(x0 + w, base - 16);
  ctx.lineTo(x0 + w - 3, base);
  ctx.lineTo(x0, base);
  ctx.closePath();
  ctx.fill();
  const tip = Math.max(x0 + 5, Math.min(x0 + w - 5, x));
  ctx.fillStyle = danger ? '#281713' : color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(up, x0 + w / 2, base - 7, w - 6);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(tip - 4, base);
  ctx.lineTo(tip, base + 4);
  ctx.lineTo(tip + 4, base);
  ctx.fill();
}

import { MatchSurface } from '../pixel/surface';
import { floorGlass, courtLines } from '../pixel/markings';
import { ModelAtlas } from '../pixel/court3d/atlas';
// Draws arcade basketball as fine pixel art through the broadcast camera (camera.ts: high, three-
// quarter, yawed 12° off the rim line, framed inside the HUD's action-safe box; the same either way
// up): the court drawn a row at a time, the arena's stands behind the basket, ten rigged players in
// their moves, the ball, the backboard, rim and net, the shot meter arched over the shooter and the
// contest grade, and the name chips (labels.ts) placed so none covers another.
// What each player looks like and which clip or pose he shows is chosen in pixel/select-nba.ts.
import { drawBody, type Look, SpriteCache, CanvasOut, freeCanvas } from '../pixel/body';
import { type CourtTheme, text } from '../pixel/court';
import { mocapJoints, mocapKey } from '../pixel/mocap';
import { dribbleStance, motionFor, SpriteBudget } from '../pixel/motion';
import { drawGate } from '../pixel/ready';
import { type ArtScale, ART_C, type ArtSprite, blitSprite, quantPx, toView } from '../pixel/art-scale';
import { drawGroundMark, MARK_COLOR } from '../pixel/ground';
import { courtTexture, type FieldTex } from '../pixel/persp';
import { drawnHeight, shoulderWidthPx } from '../pixel/proportions';
import * as P from '../pixel/poses';
import { timingLabel } from './timing';
import { drawWall, meterView, wallAt, type MeterView } from './shot-read';
import { blend, type Pose } from '../pixel/rig';
import { AT_RIM, type Anim, animOf, dribbleArm, hangOf, lookFor, type Memo, spins360 } from '../pixel/select-nba';
import { heaviness, leanForward, sprintLean, widen } from '../pixel/style';
import { type Juice, squashStretch } from '../juice';
import { ballPos, canDish, closeoutCap, contestOf, RIM, RIM_H, shotChance, topSpeed } from './engine';
import { catchChance } from './autopilot';
import { cameraMode } from '../hud/camera-mode';
import { type Cam3, CAM, camOf, camStart, camStep, type CamState, depthOf, facingAngle, facingIndex, guardOf, pitchAt, project, type SafeBox, screenToCourt, screenToCourtAt, subjectOf, yawFor } from './camera';
import { drawCourtFloor } from './floor';
import { sideStands } from './sideline';
import { ArenaTrial } from '../pixel/arena-wasm';
import { COURT_FONT, drawChip, foldName, type LabelReq, layoutLabels, meterOffset } from './labels';
import { drawWings, wings, wingAt, type Wing } from './outlets';
import type { Body, Contest, Possession } from './types';
import type { Guard } from './guard';

/** moved to pixel/select-nba.ts (players-2); re-exported for the screens and tools that import them here */
export { dunkStyle, spins360 } from '../pixel/select-nba';

export interface Kit {
  jersey: string;
  trim: string;
  shorts: string;
  socks: string;
  shoes: string;
}

export interface Fx {
  /** net swish after a make (1 → 0) */
  swish: number;
  /** screen shake (pixels) */
  shake: number;
  /** the crowd on its feet (0-1) */
  crowd: number;
  /** a white flash (0-1) */
  flash: number;
  /** trauma shake, kick, zoom and particles (render only) */
  juice?: Juice;
}

const CONTEST_COLOR: Record<Contest, string> = { open: '#3ee08f', light: '#f4d03f', heavy: '#ff8c3a', smothered: '#ff4d5e' };
const CONTEST_TEXT: Record<Contest, string> = { open: 'OPEN', light: 'LIGHT', heavy: 'HEAVY', smothered: 'SMOTHERED' };

/** Render a local defensive action on the existing rig. Simulation owns
 * the jump arc. 3D follows continuous game time and classic uses finite
 * animation keys within its existing raster budget. */
export function defensivePose(state: Guard, body: Body, t: number, smooth: boolean): { key: string; pose: Pose } | undefined {
  if (state.secured === body.idx) return { key: 'won', pose: P.secureBoard(0.78) };
  const move = state.gesture;
  if (!move || move.idx !== body.idx || body.act === 'fall') return;
  const age = t - move.at;
  const phase = (x: number) => {
    const v = Math.max(0, Math.min(1, x));
    return smooth ? v : Math.round(v * 8) / 8;
  };
  const ease = (x: number) => x * x * (3 - 2 * x);
  if (move.kind === 'swat') {
    if (body.act !== 'contest' && body.act !== 'block') return;
    if (body.act === 'contest' && body.actAt > move.at) return;
    // Let a hand meet the ball at 300 ms. The landing follows the
    // engine's vertical speed, including an already airborne contest.
    const up = phase(Math.max(age / 0.27, body.h * 0.38));
    // At floor contact gravity resets velocity to zero before the action
    // changes. Keep the hands down through that final recovery step.
    const down = !body.h ? 1 : phase(Math.max((-body.vh - 3) / 11, body.vh < 0 ? 1 - body.h / 0.55 : 0));
    const high = P.contest(0.35 + 0.4 * ease(up));
    return { key: 'swat' + up + '/' + down, pose: blend(high, P.defend(0, 0), ease(down)) };
  }
  if (body.h > 0.05) return;
  if (move.kind === 'seal') {
    // Keep the stride until he actually plants his feet.
    if (body.vx * body.vx + body.vz * body.vz > 24) return;
    const amount = phase(age / 0.15);
    const ready = P.defend(0, 0);
    const low = { ...ready, spread: 0.39, lean: 0.29, crouch: 0.115, kneeL: 1.06, kneeR: 1.04,
      hipL: 0.53, hipR: 0.5, abL: 1.15, abR: 1.15, shL: -0.36, shR: -0.36, elL: 0.7, elR: 0.7 };
    return { key: 'seal' + amount, pose: blend(ready, low, ease(amount)) };
  }
  const pass = move.kind === 'pick';
  const peak = pass ? 0.13 : 0.10;
  const strength = phase(age < peak ? age / peak : 1 - (age - peak) / 0.18);
  if (!strength) return;
  const ready = P.defend(0, 0);
  const pitch = pass ? 1.27 : 0.43;
  const arm = move.side > 0 ? { shR: pitch, abR: -0.10, elR: 0.2, abL: 1.1 }
    : { shL: pitch, abL: -0.10, elL: 0.2, abR: 1.1 };
  const lunge = { ...ready, ...arm, lean: pass ? 0.31 : 0.5, twist: move.side * 0.49, side: move.side * 0.07,
    crouch: pass ? 0.05 : 0.105, hipR: 0.52, hipL: 0.44, kneeR: 0.87, kneeL: 0.9 };
  return { key: move.kind + move.side + '/' + strength, pose: blend(ready, lunge, ease(strength)) };
}

export class HoopsRenderer {
  private readonly models = new ModelAtlas();
  W = 0;
  H = 0;
  zoom = 1;
  /** the broadcast camera (camera.ts): its follow state, and the camera it places this frame */
  private cs: CamState = camStart();
  private c3!: Cam3;
  /** where the HUD leaves the court free (hud/geometry.ts; the host sets it on every resize) */
  private box: SafeBox = { safeTop: 0, safeBottom: 0, land: false };
  /** the last frame's time (real seconds), for the camera's time-based follow */
  private lastReal: number | null = null;
  /** with reduced motion the camera settles twice as fast and never shakes */
  reduced = false;
  /** the Clutch possessions: the camera sits 6% tighter (V2 B.0.4) */
  clutch = false;
  private arena = new ArenaTrial();
  get floorPath() { return this.arena.path; }
  startFloor() { void this.arena.start(); }

  private tex: FieldTex | null = null;
  /** the floor at phone resolution, and the camera it was cast for (NBA-29: reused while the camera
   * has moved less than half a pixel) */
  private floor: { lined: boolean; canvas: HTMLCanvasElement; img: ImageData; px: Uint32Array; at: { a: number; b: number; yaw: number; zoom: number; tilt: number } | null } | null = null;
  /** floor casts skipped (the cache) and made, for the probes */
  floorStats = { cast: 0, reused: 0 };
  private sprites = new SpriteCache<ArtSprite>(360);
  private last = new Map<string, ArtSprite>();
  /** the art pixel (pixel/art-scale.ts), set by the screen from its canvas each frame */
  art: ArtScale = ART_C;

  /** The game's over: hand back every canvas this drew with, now (iOS caps a page's canvas memory). */
  dispose() {
    this.models.dispose();
    this.arena.stop();
    this.sprites.dispose();
    for (const s of this.last.values()) freeCanvas(s.canvas);
    this.last.clear();
    freeCanvas(this.floor?.canvas);
    this.floor = null;
  }
  /**
   * A rematch in the same arena (the held arena, plan §4.8): new kits and court, the camera from
   * scratch, the sprite caches kept (the same men keep their drawings). Nothing new is allocated.
   */
  reset(theme?: CourtTheme, kits?: [Kit, Kit]) {
    if (theme && theme !== this.theme) {
      this.theme = theme;
      this.tex = null;
      if (this.floor) this.floor.at = null;
    }
    if (kits && (kits[0] !== this.kits[0] || kits[1] !== this.kits[1])) {
      this.kits = kits;
      this.looks.clear();
    }
    this.cs = camStart();
    this.lastReal = null;
    this.replay = null;
    this.showOdds = true;
    this.clutch = false;
    this.meterShown = null;
    this.prevBall = null;
    this.wingMarks = [];
    this.memos.clear();
  }
  /** Selected player in a local defensive series. The offense HUD is untouched. */
  defense?: Guard;
  private budget = new SpriteBudget();
  private looks = new Map<string, Look>();
  private memos = new Map<string, Memo>();
  private lastLift = new Map<string, boolean>();
  /** an instant replay: the spot to look at, and the camera pushed in a little */
  replay: { cx: number; cz: number } | null = null;
  /** the live shot % under the ball handler and over a pass target (off in replays and the autopilot) */
  showOdds = true;
  /** the last shot meter, kept a moment after the release to show how it went */
  private meterShown: MeterView | null = null;

  constructor(
    private theme: CourtTheme,
    private kits: [Kit, Kit],
    readonly surface = new MatchSurface(),
  ) {}

  /** Game pixels are screen pixels: fine pixel art, crisp on any phone. `box`: the HUD's safe box. */
  resize(cssW: number, cssH: number, box?: SafeBox) {
    const W = Math.max(1, Math.round(cssW));
    const H = Math.max(1, Math.round(cssH));
    const boxed = box ?? { safeTop: Math.round(H * 0.14), safeBottom: Math.round(H * 0.67), land: W > H };
    const sameBox = boxed.safeTop === this.box.safeTop && boxed.safeBottom === this.box.safeBottom && boxed.land === this.box.land && boxed.hudBottom === this.box.hudBottom;
    if (W === this.W && H === this.H && sameBox) return;
    this.box = boxed;
    if (W !== this.W || H !== this.H) {
      // only the floor is drawn for a size: the players' drawings are keyed by their size on screen,
      // so they stay and the old sizes age out. Nothing goes without its memory handed back: Safari
      // slides its toolbar in and out as you tap near the bottom, resizing the game each time, and
      // a page's canvases count against a cap (the game freezes past it) until they're freed
      freeCanvas(this.floor?.canvas);
      this.floor = null;
    } else if (this.floor) this.floor.at = null;
    this.W = W;
    this.H = H;
    // a new shape is a new framing: the camera starts again from where the play is
    this.cs = camStart();
    this.c3 = camOf(this.cs, W, H, this.box);
  }

  /** A court point (along cx, across cz, height h, feet) on screen, and the pixels a foot there. */
  private at(cx: number, cz: number, h = 0) {
    return project(this.c3, cx, cz, h);
  }
  /** The same, for effects drawn by the game (particles at a dunk, a block) and the QA probes. */
  screenOf(cx: number, cz: number, h = 0): { x: number; y: number; s: number } | null {
    return this.c3 ? this.at(cx, cz, h) : null;
  }
  /** Same camera and court point used to draw the player's feet. */
  stickToCourt(x: number, y: number, at?: Body): { cx: number; cz: number } {
    if (!this.c3) return { cx: -y, cz: x };
    return at ? screenToCourtAt(this.c3, at, x, y) : screenToCourt(this.c3, x, y);
  }

  /** this frame's chips (names, odds, the meter's words), laid out together at the end */
  private chips: LabelReq[] = [];
  /** A chip: folded to the pixel font, centred at x with its plate's top at y. */
  private chip(text: string, x: number, y: number, color: string, pri: number, slack?: number) {
    const t = foldName(text);
    // a man off the side of the screen gets no chip (it would be pinned to the edge, by nobody)
    if (t && x >= 0 && x <= this.W) this.chips.push({ text: t, x, y, color, pri, slack });
  }

  /** Follow the play (camera.ts), by real time; a replay looks at its spot from closer. */
  private follow(p: Possession, real: number) {
    const dt = this.lastReal === null ? 0 : Math.max(0, Math.min(0.25, real - this.lastReal));
    this.lastReal = real;
    const sub = subjectOf(p);
    const guard = this.defense && p.bodies[this.defense.selected];
    if (guard) {
      sub.defender = guard;
      sub.outlets = [guard];
      sub.steering = !this.defense?.pressing && p.guard?.idx === guard.idx && !!p.guard.target &&
        !p.ball && !p.finish && !p.meter && !p.end;
    }
    const ref = p.ball?.kind === 'shot' ? p.ball.who : p.handler;
    const man = ref !== null ? p.bodies[ref] : null;
    const yaw = this.replay || !man ? this.cs.yaw : guard
      ? 1.5 * yawFor(man, guard, this.cs.yaw)
      : yawFor(man, guardOf(p, man.idx), this.cs.yaw);
    const zoom = this.replay ? CAM.replay : guard ? 0.92 : this.clutch && !this.reduced ? CAM.clutch : 1;
    this.cs = camStep(this.cs, { W: this.W, H: this.H, box: this.box, rim: { ...RIM, h: RIM_H }, subject: sub, mode: cameraMode('nba'), yaw, zoom, spot: this.replay }, dt, this.reduced);
    this.c3 = camOf(this.cs, this.W, this.H, this.box);
  }
  private prevBall: { x: number; y: number; real: number } | null = null;

  /** A body's drawing this frame and whether the jump is drawn into it (then he's placed on the floor). */
  private sprite(b: Body, t: number, carrying: boolean, kit: Kit, s: number, ball: Possession['ball'], over?: { key: string; pose: Pose }): { spr: ArtSprite; ownLift: boolean } {
    // facing on screen, relative to the camera (it's yawed: camera.ts facingIndex); a 360 dunk
    // turns him all the way round on the way up
    const turn = spins360(b) ? Math.PI * 2 * Math.min(1, Math.max(0, (t - b.actAt - 0.12) / 0.42)) : 0;
    // drawn with V2's height spread around the league mean (render only: the engine keeps b.p.ht)
    // rasterised at its own art size (far players natively, never scaled down from a bigger drawing)
    const raw = Math.max(10, this.art.artPxFor((drawnHeight('nba', b.p.ht) / 12) * s));
    const px = quantPx(raw, this.art.viewPerArt);
    const dirs = px < 26 ? 8 : 16;
    const fb = facingIndex(this.c3, b.face + turn, dirs);
    const pitch = Math.round(Math.min(0.9, pitchAt(this.c3, b.cx, b.cz)) / 0.15) * 0.15;
    const who = b.p.id + '|' + b.side;
    let look = this.looks.get(who);
    if (!look) {
      look = lookFor(b, kit);
      this.looks.set(who, look);
    }
    let memo = this.memos.get(who);
    if (!memo) {
      memo = { gait: { t, frac: (b.idx * 0.29) % 1 }, last: null };
      this.memos.set(who, memo);
    }
    const shotAt = ball && ball.kind === 'shot' && ball.who === b.idx && !AT_RIM.includes(ball.shot ?? '') ? ball.t0 : null;
    const picked: Anim = over ? { key: over.key, pose: over.pose } : animOf(b, t, carrying, look, memo, shotAt);
    const an = dribbleStance(picked, t, b.idx, b.bounce ?? 0, carrying && b.act === 'dribble' && b.h <= 0.05 && !over);
    const stride = motionFor(memo, t, an);
    const frame = an.clip ? stride.frame(an.step ?? 2, carrying) : 0;
    // body type on the run: a heavy man's wider base, a fast man's sprint lean
    const striding = !!an.clip && (an.clip === 'jog' || an.clip === 'run' || an.clip === 'sprint');
    const heavy = striding ? Math.round(heaviness(b.p.wt, b.p.ht) * 4) / 4 : 0;
    const lean = striding ? sprintLean(b.p.spd, Math.hypot(b.vx, b.vz) / Math.max(1, topSpeed(b, false))) : 0;
    const key = (an.clip ? mocapKey(an.clip, frame, an.ground) + (an.dribble !== undefined ? 'd' + an.dribble : '') : an.key) + (heavy ? 'w' + heavy : '') + (lean ? 'l' + lean : '');
    // Mirror actions with the ball only. A lefty's defensive slide must still
    // lead with the foot on the side he is moving towards.
    const mirror = look.app?.hand === 'L' && b.side === 'O' && (carrying || an.clip === 'jumpshot' || an.clip === 'layup' ||
      b.act === 'pass' || b.act === 'land' || b.act === 'dunk' || b.act === 'contact' || b.act === 'standdunk');
    const ownLift = !!an.clip && an.ground === 'clip';
    if (this.models.active) {
      const view = { facing: facingAngle(this.c3, b.face + turn), pitch: Math.min(0.9, pitchAt(this.c3, b.cx, b.cz)) };
      const size = Math.max(10, (drawnHeight('nba', b.p.ht) / 12) * s);
      if (!an.clip) return { spr: this.models.add(look, { ...an.pose, lift: 0 }, view, size, mirror), ownLift };
      let j = stride.joints(look);
      if (an.dribble !== undefined) j = dribbleArm(j, P.bounceHeight(b.bounce ?? 0));
      if (heavy) j = widen(j, heavy * 0.45, heavy * 0.008);
      if (lean) j = leanForward(j, lean);
      return { spr: this.models.add(look, j, view, size, mirror), ownLift };
    }
    const k = who + (mirror ? '|left:' : '|') + key + '|' + fb + '/' + dirs + '|' + px + '|' + pitch + this.art.keySuffix;
    let spr = this.sprites.get(k);
    if (spr) this.budget.cached(who);
    if (!spr) {
      // a few new drawings a frame (the man with the ball always gets his): the rest keep last frame's
      const last = this.last.get(who);
      if (!this.budget.take(who, !last || carrying, this.defense?.selected === b.idx) && last) return { spr: last, ownLift: this.lastLift.get(who) ?? false };
      const view = { facing: (fb / dirs) * Math.PI * 2, pitch };
      const make = () => {
        if (!an.clip) return drawBody(look, { ...an.pose, lift: 0 }, view, px, mirror);
        let j = mocapJoints(an.clip, frame, look, { ground: an.ground });
        if (an.dribble !== undefined) j = dribbleArm(j, an.dribble);
        if (heavy) j = widen(j, heavy * 0.45, heavy * 0.008);
        if (lean) j = leanForward(j, lean);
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
          if (last) return { spr: last, ownLift: this.lastLift.get(who) ?? false };
          throw e;
        }
      }
      this.sprites.set(k, spr, this.last.values());
    }
    this.last.set(who, spr);
    this.lastLift.set(who, ownLift);
    return { spr, ownLift };
  }

  private drawFloorNow(ctx: CanvasRenderingContext2D) {
    if (!this.tex) this.tex = courtTexture(this.theme);
    // Full CSS resolution on phones. Limit very large tablet/desktop casts.
    const q = this.W * this.H > 620000 ? 2 : 1;
    if (!this.floor) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(this.W / q);
      canvas.height = Math.ceil(this.H / q);
      const img = canvas.getContext('2d', { willReadFrequently: true })!.createImageData(canvas.width, canvas.height);
      this.floor = { lined: false, canvas, img, px: new Uint32Array(img.data.buffer), at: null };
    }
    const fl = this.floor;
    // NBA-29: cast again only once the camera has moved half a pixel (a still camera, a held shot,
    // a pause, the settle at the end of a follow all reuse the last cast)
    const c = this.cs;
    const was = fl.at;
    const s0 = this.c3.s0;
    // If the display missed its budget, project markings onto the same
    // 1:1 floor as the wood or grass. A held camera reuses the entire pass.
    const lined = q === 1 && this.surface.useFloor;
    const moved = lined !== fl.lined || !was || Math.abs(c.a - was.a) * s0 > 0.5 || Math.abs(c.b - was.b) * s0 > 0.5 || Math.abs(c.yaw - was.yaw) * this.c3.f > 0.5 || Math.abs(c.zoom - was.zoom) * this.W > 0.5 || Math.abs(c.tilt - was.tilt) * this.H > 0.5;
    if (moved) {
      this.arena.cast(this.c3, this.tex, fl.px, q, drawCourtFloor);
      sideStands(this.c3, this.tex, fl.px, q);
      const ground = fl.canvas.getContext('2d')!;
      ground.putImageData(fl.img, 0, 0);
      if (lined) courtLines(ground, (x,y)=>this.at(y,x), this.H);
      fl.lined = lined;
      fl.at = { a: c.a, b: c.b, yaw: c.yaw, zoom: c.zoom, tilt: c.tilt };
      this.floorStats.cast++;
    } else this.floorStats.reused++;
    floorGlass(ctx, fl.canvas, fl.canvas.width * q, fl.canvas.height * q);
    if (!lined) courtLines(ctx, (x,y)=>this.at(y,x), this.H);
  }

  /** A bolted stanchion, glass, frosted lines and the hoop's steel mount.
   * The transparent panel is a real rectangle in court space, so the enamel
   * and rubber bumper line up at both camera yaws. */
  private drawBoard(ctx: CanvasRenderingContext2D) {
    const c1 = this.theme.c1;
    const bracket = (h:number, side:number) => this.at(43,side,h);
    type Vert = ReturnType<typeof bracket>;
    const poly = (pts: Vert[], fill: string | CanvasGradient, stroke?: string, lw = 1) => {
      ctx.beginPath();
      for(let i=0;i<pts.length;i++){
        const q=pts[i];
        if (i) ctx.lineTo(q.x,q.y); else ctx.moveTo(q.x,q.y);
      }
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = lw;
        ctx.stroke();
      }
    };
    const bar = (a:Vert,b:Vert,w:number,c:string) => {
      ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);
      ctx.lineWidth=Math.max(.65,w*(a.s+b.s)*.5);
      ctx.strokeStyle=c;ctx.stroke();
    };
    ctx.save();
    ctx.lineJoin='round';ctx.lineCap='round';
    const bx=51;
    // Lower padding with piping, a broad frame and two diagonal stays.
    for (const side of [-1,1]) {
      const x=side*2.04;
      poly([this.at(49.8,x),this.at(52.9,x),this.at(52.9,x,4.3),this.at(49.8,x,3.95)],'#081324','#1b2132');
      bar(this.at(bx,.64*side,3.4),bracket(11.05,1.87*side),.23,'#202c40');
      bar(this.at(bx,.64*side,3.4),bracket(11.05,1.87*side),.05,'#788899');
    }
    bar(this.at(bx,0,3),this.at(49,0,12.75),1.13,'#0b1522');
    bar(this.at(bx,-.32,3),this.at(49,-.32,12.75),.18,'#34455e');
    bar(this.at(49,0,12.75),bracket(12.75,0),.91,'#0d1825');
    bar(this.at(49,0,12.96),bracket(12.96,0),.16,'#465367');
    const f=(x:number,h:number)=>this.at(49.8,x,h);
    const pad=ctx.createLinearGradient(f(0,4).x,f(0,4).y,f(0,0).x,f(0,0).y);
    pad.addColorStop(0,'#46536d');pad.addColorStop(.08,'#172239');pad.addColorStop(1,'#070e17');
    poly([f(-2.1,0),f(2.1,0),f(2.1,4.05),f(-2.1,4.05)],pad,'#050914');
    bar(f(-1.95,.38),f(1.95,.38),.26,c1);
    for(let i=-1;i<=1;i++)bar(f(i*.65-.34,1.27),f(i*.65+.21,2.88),.35,i===0?'#83fff4':'#e3f1ff');
    const g = [bracket(13.5,-3),bracket(13.5,3),bracket(10,3),bracket(10,-3)];
    const s = g[0].s;
    const glass=ctx.createLinearGradient(g[0].x,g[0].y,g[2].x,g[2].y);
    glass.addColorStop(0,'#d3f5fcba');glass.addColorStop(.21,'#bde3f586');
    glass.addColorStop(.46,'#9cc0d54b');glass.addColorStop(1,'#4e718898');
    poly(g,glass,'#172430',Math.max(2,s*.25));
    poly(g,'#ffffff04','#f3f9fd',Math.max(1,s*.147));
    const line=bracket;
    const sq = [line(11.6,-1),line(11.6,1),line(10.1,1),line(10.1,-1)];
    poly(sq,'#16344720','#162437d6',Math.max(1.45,s*.224));
    poly(sq,'#ffffff05','#fbffff',Math.max(1,s*.133));
    // Reflected courtside lights with no per-frame blur.
    for (const x of [-2.68,-1.87,1.37]) {
      const start=x>1?13.4:13.44;
      const w=x===-2.68?.52:.2;
      poly([line(start,x),line(start,x+w),line(10.24,x+.81+w),line(10.24,x+.81)],'#ffffff2b');
    }
    for(const side of [-1,1]){
      bar(line(10,side*2.99),line(10.58,side*2.99),.26,'#081832');
      bar(line(10,side*2.99),line(10,side*.47),.26,'#081832');
      bar(line(10.01,side*2.92),line(10.01,side*.59),.08,c1);
    }
    poly([line(9.97,-.44),line(9.97,.44),this.at(42.4,.31,10),this.at(42.4,-.31,10)],'#f37d26','#6b220a');
    ctx.restore();
  }

  /** Project a diamond mesh with real depth. Draw only the visible half at
   * each pass so the ball goes inside the net. The braid flares then recoils. */
  private drawRim(ctx: CanvasRenderingContext2D, half: 'back' | 'front', swish: number) {
    const c=this.at(RIM.cx,RIM.cz,RIM_H);
    const back=half==='back';
    const a0=(back?-Math.PI/2:Math.PI/2)+this.cs.yaw;
    const len=1.55+swish*.27;
    const wave=Math.sin(swish*13)*swish;
    const point=(angle:number,depth:number)=>{
      const flare=swish*Math.sin(depth*Math.PI)*.25;
      const r=.75*(1-.48*Math.sin(depth*1.65)+flare);
      return this.at(RIM.cx+r*Math.cos(angle)+depth*wave*.25, RIM.cz+r*Math.sin(angle)+depth*wave*.16,RIM_H-depth*len);
    };
    ctx.save();
    ctx.lineJoin='round';
    ctx.lineCap='round';
    ctx.beginPath();
    const steps=c.s>10?4:3;
    // Six diamonds around each half, a darker strand on the far side.
    for(let i=0;i<=6;i++){
      for(const dir of [-1,1]){
        for(let j=0;j<=steps;j++){
          const q=point(a0+Math.PI*(i+(j%2)*dir*.44)/6,j/steps);
          if(j)ctx.lineTo(q.x,q.y);else ctx.moveTo(q.x,q.y);
        }
      }
    }
    ctx.lineWidth=Math.max(.48,c.s*.043);
    ctx.strokeStyle=back?'#b7ccdc96':'#f4fbfff2';
    ctx.stroke();
    ctx.beginPath();
    for(let i=0;i<=16;i++){
      const q=point(a0+Math.PI*i/16,0);
      if(i)ctx.lineTo(q.x,q.y);else ctx.moveTo(q.x,q.y);
    }
    ctx.lineWidth=Math.max(1.6,c.s*.218);
    ctx.strokeStyle='#591b10';ctx.stroke();
    ctx.strokeStyle=back?'#ef5d22':'#ff721e';
    ctx.lineWidth=Math.max(1.02,c.s*.149);ctx.stroke();
    ctx.translate(0,-.4);
    ctx.strokeStyle=back?'#ffa14e':'#ffbd6a';
    ctx.lineWidth=Math.max(.42,c.s*.035);
    ctx.stroke();
    ctx.restore();
  }

  /** Pebbled leather, equator and curved seams, a fixed arena highlight and
   * an independent spin. The simulation still owns flight and contact. */
  private drawBall(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, real: number, fire: boolean, ss?: { angle: number; along: number; across: number }) {
    const r=Math.max(2.82,s*.41);
    ctx.save();
    ctx.translate(x,y);
    if (ss && (Math.abs(ss.along-1)>.04 || Math.abs(ss.across-1)>.04)) {
      ctx.rotate(ss.angle);ctx.scale(ss.along,ss.across);ctx.rotate(-ss.angle);
    }
    const leather=ctx.createRadialGradient(-r*.35,-r*.4,r*.07,0,0,r*1.05);
    leather.addColorStop(0,fire?'#ffef9a':'#ffbe66');
    leather.addColorStop(.45,fire?'#ffa026':'#ee792c');
    leather.addColorStop(.82,'#c14813');
    leather.addColorStop(1,'#672709');
    ctx.beginPath();ctx.arc(0,0,r,0,Math.PI*2);
    ctx.fillStyle=leather;ctx.fill();
    ctx.strokeStyle='#301509';ctx.lineWidth=Math.max(.82,r*.15);ctx.stroke();
    ctx.clip();
    ctx.rotate(real*6);
    ctx.strokeStyle='#32170de3';
    ctx.lineWidth=Math.max(.55,r*.106);
    ctx.beginPath();
    ctx.moveTo(-r,0);
    ctx.quadraticCurveTo(0,r*.29,r,0);
    ctx.moveTo(0,-r);
    ctx.quadraticCurveTo(-r*.38,0,0,r);
    for(const side of [-1,1]){
      ctx.moveTo(r*.81*side,-r*.67);
      ctx.bezierCurveTo(r*.4*side,-r*.31,r*.4*side,r*.29,r*.84*side,r*.73);
    }
    ctx.stroke();
    ctx.restore();
  }

  private wingMarks: Wing[] = [];
  /** Pick a real teammate's projected body, so tapping him passes directly. */
  teammateAt(p: Possession,x:number,y:number,radius:number):number|null {
    if(!this.c3)return null;
    const wing=wingAt(this.wingMarks,x,y);
    if(wing!==null && wing!==p.handler && p.bodies[wing]?.side==='O') return wing;
    let nearest=radius,target:number|null=null;
    for(const b of p.bodies)if(b.side==='O'&&b.idx!==p.handler){const foot=this.at(b.cx,b.cz),head=this.at(b.cx,b.cz,b.h+b.p.ht/12);const d=Math.hypot(x-foot.x,y-(head.y+foot.y)/2);if(d<nearest){nearest=d;target=b.idx;}}
    return target;
  }

  /** A tap may hit a teammate anywhere between the shoes and shoulders.
   * Prioritize the closest body in a crowded lane and the edge arrows outside. */
  defenderAt(p: Possession, x: number, y: number): number | null {
    if (!this.c3 || !this.defense) return null;
    const edge = wingAt(this.wingMarks, x, y);
    if (edge !== null && p.bodies[edge]?.side === 'D') return edge;
    let best: number | null = null, score = 27;
    for (const d of p.bodies) {
      if (d.side !== 'D') continue;
      const foot = this.at(d.cx, d.cz);
      const head = this.at(d.cx, d.cz, d.h + d.p.ht / 12);
      const u = Math.max(0, Math.min(1, (foot.y - y) / Math.max(1, foot.y - head.y)));
      const gap = Math.hypot(x - (foot.x + (head.x - foot.x) * u), y - (foot.y + (head.y - foot.y) * u));
      const value = gap + 0.10 * Math.abs(y - (head.y + foot.y) / 2);
      if (value < score) {
        score = value;
        best = d.idx;
      }
    }
    return best;
  }

  private guardMark(ctx: CanvasRenderingContext2D, p: Possession) {
    const state = this.defense!;
    const d = p.bodies[state.selected];
    const f = this.at(d.cx, d.cz);
    const h = this.at(d.cx, d.cz, d.h + d.p.ht / 12);
    const target = p.end ? undefined : p.ball?.kind === 'loose' ? p.ball.to : p.handler !== null ? p.bodies[p.handler] : p.ball?.to;
    const r = Math.max(10, Math.min(29, f.s * 1.65));
    const color = d.stunUntil > p.t || d.winded ? '#ff9d57' : state.pressing ? '#ffdc89' : MARK_COLOR.you;
    const reach = !p.end && (state.stealWindow(p) || state.pickWindow(p));
    const aspect = Math.max(0.42, Math.sin(pitchAt(this.c3, d.cx, d.cz)));
    ctx.save();
    ctx.translate(f.x, f.y);
    ctx.scale(1, aspect);
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#041b28';
    ctx.stroke();
    ctx.lineWidth = 2.3;
    ctx.strokeStyle = color;
    ctx.stroke();
    if (target) {
      const aim = this.at(target.cx, target.cz);
      ctx.rotate(Math.atan2((aim.y - f.y) / aspect, aim.x - f.x));
      if (reach) {
        // Players can mask the pointer when the defender is directly
        // behind the ball. Keep a short echo on the exposed side.
        ctx.beginPath();
        ctx.arc(0, 0, r + 4, -1.14, 1.14);
        ctx.moveTo((r + 4) * Math.cos(Math.PI - 0.72), (r + 4) * Math.sin(Math.PI - 0.72));
        ctx.arc(0, 0, r + 4, Math.PI - 0.72, Math.PI + 0.72);
        ctx.lineCap = 'round';
        ctx.strokeStyle = '#041b28';
        ctx.lineWidth = 5;
        ctx.stroke();
        ctx.strokeStyle = MARK_COLOR.target;
        ctx.lineWidth = 3;
        ctx.stroke();
      }
      ctx.fillStyle = reach ? MARK_COLOR.target : color;
      ctx.beginPath();
      ctx.moveTo(r + 9, 0);
      ctx.lineTo(r + 2, -5);
      ctx.lineTo(r + 2, 5);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    if (h.x > 15 && h.x < this.W - 15) this.chip(d.p.tag, h.x, h.y - 24, color, 4);
    if (p.ball?.kind === 'loose' && target) {
      const at = this.at(target.cx, target.cz);
      ctx.beginPath();
      ctx.ellipse(at.x, at.y, Math.max(7, at.s), Math.max(3.5, at.s * 0.58), 0, 0, Math.PI * 2);
      ctx.strokeStyle = '#ffd579';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  draw(ctx: CanvasRenderingContext2D, p: Possession, real: number, fx: Fx) {
    // the first frame waits for the clips and looks (players-3, pixel/ready.ts)
    if (!drawGate('nba')) return;
    const paintStart = performance.now();
    ctx.setTransform(this.art.backing, 0, 0, this.art.backing, 0, 0);
    this.budget.begin(4);
    this.chips = [];
    ctx.imageSmoothingEnabled = false;
    // the broadcast camera follows the play (camera.ts)
    const bp = ballPos(p);
    this.follow(p, real);
    const jv = fx.juice?.view() ?? { x: 0, y: 0, scale: 1 };
    const sx = (fx.shake ? Math.round((Math.random() - 0.5) * fx.shake * 2) : 0) + jv.x;
    const sy = (fx.shake ? Math.round((Math.random() - 0.5) * fx.shake * 2) : 0) + jv.y;
    ctx.save();
    if (jv.scale !== 1) {
      // the zoom punch, about the middle of the view
      ctx.translate(this.W / 2, this.H * 0.55);
      ctx.scale(jv.scale, jv.scale);
      ctx.translate(-this.W / 2, -this.H * 0.55);
    }
    ctx.translate(sx, sy);
    this.drawFloorNow(ctx);
    this.drawBoard(ctx);
    const call = this.defense ? null : p.playCall;
    if (!this.replay && !p.end && !p.meter && !p.finish && call && call.until > p.t && call.kind !== 'space') {
      const actor = p.bodies[call.actor];
      if (actor && actor.idx !== p.handler) {
        const goal = call.pop ?? (call.kind === 'cut' || call.rolling ? { cx: RIM.cx - 2, cz: actor.cz > 0 ? 2.5 : -2.5 } : call.target);
        const from = this.at(actor.cx, actor.cz), to = this.at(goal.cx, goal.cz);
        ctx.save(); ctx.strokeStyle = '#88f6da99'; ctx.lineWidth = 1.5; ctx.setLineDash([4,4]);
        ctx.beginPath();ctx.moveTo(from.x,from.y);ctx.lineTo(to.x,to.y);ctx.stroke();ctx.setLineDash([]);
        ctx.beginPath();ctx.ellipse(to.x,to.y,Math.max(4,to.s*1.3),Math.max(2,to.s*.45),0,0,Math.PI*2);ctx.stroke();
        this.chip(call.pop ? 'POP' : call.kind === 'iso' ? 'ISO' : call.kind === 'cut' || call.rolling ? 'CUT' : 'SCREEN', to.x, to.y - 11, '#b4ffe6', 1);ctx.restore();
      }
    }
    if(!this.defense&&!this.replay&&p.ball?.kind==='loose'&&p.rebounder!==undefined){
      const b=p.bodies[p.rebounder],f=this.at(b.cx,b.cz),to=this.at(p.ball.to.cx,p.ball.to.cz);
      ctx.strokeStyle='#19e3c9';ctx.lineWidth=2;ctx.beginPath();ctx.ellipse(f.x,f.y,Math.max(6,f.s*1.7),Math.max(2,f.s*.6),0,0,Math.PI*2);ctx.stroke();
      ctx.strokeStyle='#ffd579bb';ctx.setLineDash([3,3]);ctx.beginPath();ctx.ellipse(to.x,to.y,Math.max(6,to.s*2),Math.max(2,to.s*.7),0,0,Math.PI*2);ctx.stroke();ctx.setLineDash([]);
    }
    // shadows on the floor (pixel/ground.ts: V2's soft contact shadow, shrinking as he rises)
    const t = p.t;
    for (const b of p.bodies) {
      const f = this.at(b.cx, b.cz);
      const tall = (drawnHeight('nba', b.p.ht) / 12) * f.s;
      drawGroundMark(ctx, { x: f.x, y: f.y, shoulderPx: shoulderWidthPx(b.p.ht, b.p.wt, tall), pitch: pitchAt(this.c3, b.cx, b.cz), lift: b.h / (b.p.ht / 12) });
    }
    if (this.defense) this.guardMark(ctx, p);
    // A brief mark on the floor where a set defender just stopped
    // the drive. Paint it under the athletes and keep the overlay clear.
    if (!this.replay && (this.showOdds || this.defense) && p.handler !== null) {
      const wall = wallAt(p);
      if (wall) {
        const h = p.bodies[p.handler];
        drawWall(ctx, this.at(wall.cx, wall.cz), this.at(h.cx, h.cz), Math.sin(pitchAt(this.c3, wall.cx, wall.cz)));
      }
    }
    // the ball's shadow
    const won = this.defense?.secured ?? -1;
    const shadow = won >= 0 ? p.bodies[won] : bp;
    const bsh = this.at(shadow.cx, shadow.cz);
    ctx.fillStyle = 'rgba(30,14,6,0.35)';
    ctx.beginPath();
    ctx.ellipse(Math.round(bsh.x), Math.round(bsh.y), Math.max(2, bsh.s * 0.4), Math.max(1, bsh.s * 0.18), 0, 0, Math.PI * 2);
    ctx.fill();
    // the players and the back of the rim, far to near
    const items: { depth: number; draw: () => void }[] = [];
    let handSpot: { x: number; y: number; s: number } | null = null;
    const headOf: Record<number, { x: number; y: number; right: number }> = {};
    this.models.begin(this.art.option === 'C');
    for (const b of p.bodies) {
      const carrying = (won >= 0 ? won : p.handler) === b.idx;
      // a rim hang after a big slam: render only, the engine's man is already coming down
      const hang = hangOf(p, b);
      const f0 = this.at(b.cx, b.cz, hang !== null ? Math.max(b.h, hang.h) : b.h);
      const action = hang ? { key: 'hang' + hang.ph, pose: P.dunk(hang.ph, 'hang') }
        : this.defense && b.side === 'D' ? defensivePose(this.defense, b, t, this.models.active) : undefined;
      const { spr: s, ownLift } = this.sprite(b, t, carrying, this.kits[b.side === 'O' ? 0 : 1], f0.s, p.ball, action);
      // a recorded jump is in the drawing itself: then he stands on the floor spot
      const f = ownLift ? this.at(b.cx, b.cz) : f0;
      items.push({
        depth: depthOf(this.c3, b.cx, b.cz),
        draw: () => {
          const x = s.region ? f.x - s.ax : Math.round(f.x - s.ax);
          const y = s.region ? f.y - s.ay : Math.round(f.y - s.ay);
          // a burner at full stride (SPD 92+): a short afterimage behind him
          const v = Math.hypot(b.vx, b.vz);
          if (b.p.spd >= 92 && v > 16 && b.h < 0.2 && b.act !== 'shoot' && !this.replay) {
            const a0 = ctx.globalAlpha;
            for (const [back, alpha] of [[12, 0.12], [8, 0.2], [4, 0.3]] as const) {
              const q = b.trail[b.trail.length - 1 - back];
              if (!q) continue;
              const g = this.at(q.cx, q.cz);
              ctx.globalAlpha = a0 * alpha;
              blitSprite(ctx, s, Math.round(g.x - s.ax), Math.round(g.y - s.ay));
            }
            ctx.globalAlpha = a0;
          }
          blitSprite(ctx, s, x, y);
          headOf[b.idx] = { x: Math.round(f.x), y: y + s.top, right: x + s.w };
          if (carrying) handSpot = { x: x + s.handR.x, y: y + s.handR.y, s: f.s };
        },
      });
    }
    items.push({ depth: depthOf(this.c3, RIM.cx, RIM.cz) + 0.4, draw: () => this.drawRim(ctx, 'back', fx.swish) });
    this.models.flush();
    items.sort((a, b) => b.depth - a.depth);
    for (const it of items) it.draw();
    // the ball: in a flight, on the dribble, or in his hands
    const fire = won < 0 && p.fire >= 0 && (p.handler === p.fire || p.ball?.who === p.fire);
    let ball: { x: number; y: number; s: number };
    const hs = handSpot as { x: number; y: number; s: number } | null;
    if (won >= 0 && hs) ball = hs;
    else if (p.ball) ball = this.at(bp.cx, bp.cz, bp.h);
    else if (hs && p.handler !== null) {
      const h = p.bodies[p.handler];
      if (h.act === 'dribble' && !p.meter && !p.finish) {
        const up = P.bounceHeight(h.bounce ?? 0);
        const floor = this.at(h.cx, h.cz).y;
        ball = { x: hs.x, y: floor + (hs.y + 2 - floor) * up, s: hs.s };
      } else ball = { x: hs.x, y: hs.y - 1, s: hs.s };
    } else ball = this.at(bp.cx, bp.cz, bp.h);
    // squash as it meets the floor on the dribble, stretch along a fast flight
    let squash = 0;
    if (won < 0 && !p.ball && hs && p.handler !== null && p.bodies[p.handler].act === 'dribble' && !p.meter && !p.finish) {
      const floorY = this.at(p.bodies[p.handler].cx, p.bodies[p.handler].cz).y;
      squash = Math.max(0, 1 - Math.abs(floorY - ball.y) / Math.max(2, ball.s * 0.6));
    }
    const pb = this.prevBall;
    const dtb = pb ? Math.max(1 / 120, real - pb.real) : 1;
    const ss = squashStretch(pb && dtb < 0.1 ? (ball.x - pb.x) / dtb : 0, pb && dtb < 0.1 ? (ball.y - pb.y) / dtb : 0, squash);
    this.prevBall = { x: ball.x, y: ball.y, real };
    // Keep the live cursor in front. Once the shot leaves his hand, the
    // ball and near rim pass in front of the spent arch. Grade text stays on top.
    const rim = this.at(RIM.cx, RIM.cz, RIM_H);
    const released = !this.defense && !p.meter && !!this.meterShown;
    let meter = released ? this.drawMeter(ctx, p, real, headOf, rim, ball) : undefined;
    this.drawBall(ctx, ball.x, ball.y, ball.s, real, fire, ss);
    if (fire) {
      // flames trailing the ball
      for (let i = 0; i < 8; i++) {
        const a = real * 9 + i * 1.7;
        ctx.fillStyle = i % 2 ? '#ffd23a' : '#ff6a1a';
        const d = Math.max(1, Math.round(ball.s * 0.18));
        ctx.fillRect(Math.round(ball.x + Math.sin(a) * ball.s * 0.4), Math.round(ball.y - ball.s * 0.4 - ((real * 30 + i * 3) % (ball.s * 1.2))), d, d * 2);
      }
    }
    // the front of the rim and the net, over the ball
    this.drawRim(ctx, 'front', fx.swish);
    // sweat, sparks and confetti
    fx.juice?.draw(ctx);
    // the shot meter and the contest on the shooter
    if (!this.defense && p.meter) meter = this.drawMeter(ctx, p, real, headOf, rim, ball);
    if (this.defense && (p.meter || p.finish) && p.handler !== null) {
      const head = headOf[p.handler];
      const live = contestOf(p, p.bodies[p.handler]);
      const grade = p.finish ? live : closeoutCap(live, p.meter?.room);
      if (head) this.chip(CONTEST_TEXT[grade], head.x, head.y - 20, grade === 'open' ? '#ff735d' : grade === 'light' ? '#ffd579' : MARK_COLOR.target, 5);
    }
    // the pass target (NBA-16): a teal ring at his feet, his name and his shot as it will be when the
    // ball gets there (his man closing out while it's in the air: catchChance), not as he stands now
    const showTargets = !this.defense && ((!p.meter && !p.finish) || canDish(p));
    if (p.target !== null && p.handler !== null && showTargets) {
      const m = p.bodies[p.target];
      const h = headOf[p.target];
      if (h && m && h.x >= 9 && h.x <= this.W - 9) {
        const f = this.at(m.cx, m.cz);
        ctx.strokeStyle = '#19e3c9';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(Math.round(f.x), Math.round(f.y), Math.max(7, f.s * 1.5), Math.max(3, f.s * 1.5 * Math.sin(pitchAt(this.c3, m.cx, m.cz))), 0, 0, Math.PI * 2);
        ctx.stroke();
        const c = this.showOdds ? catchChance(p, p.bodies[p.handler], m) : null;
        this.chip(m.p.tag + (c !== null ? '  ' + Math.round(c * 100) + '%' : ''), h.x, h.y - 21, c !== null ? oddsColor(c) : '#88f6da', 3);
      }
    }
    // the handler's name over his head (the contest grade takes its place while he shoots); at his
    // feet his sprint's stamina while it isn't full, and his shot % from here
    if (!this.defense && p.handler !== null && !p.ball && !p.meter) {
      const b = p.bodies[p.handler];
      const h = headOf[b.idx];
      if (h) this.chip(b.p.tag, h.x, h.y - 21, p.fire === b.idx ? '#ffb02e' : '#ffffff', 4);
      if (!p.finish) {
        const f = this.at(b.cx, b.cz);
        let y = Math.round(f.y + Math.max(4, f.s * 0.5));
        if (b.burst < 0.99 || p.sprinting) {
          const w = Math.max(22, Math.round(f.s * 2.6));
          const x0 = Math.round(f.x - w / 2);
          ctx.fillStyle = 'rgba(8,10,18,0.8)';
          ctx.fillRect(x0 - 1, y - 1, w + 2, 5);
          ctx.fillStyle = b.burst < 0.25 ? '#ff6a4a' : p.sprinting ? '#ffd35a' : '#19e3c9';
          ctx.fillRect(x0, y, Math.round(w * b.burst), 3);
          y += 7;
        }
        if (this.showOdds) {
          const c = shotChance(p, b);
          this.chip(Math.round(c * 100) + '%', f.x, y, oddsColor(c), 2, 0);
        }
      }
    }
    // Distant outlet arrows double as pass targets. Keep the normal court tap
    // when a teammate is visible, including the one-touch window on a catch.
    this.wingMarks = !this.replay && !p.end && (this.defense || (showTargets && (p.handler !== null || p.ball?.kind === 'pass')))
      ? wings(p.bodies.filter(b => this.defense ? b.side === 'D' : b.side === 'O' && b.idx !== (p.handler ?? p.ball?.who)).map(b => {
          const foot = this.at(b.cx,b.cz);
          const head = this.at(b.cx,b.cz,b.h+b.p.ht/12);
          return { idx:b.idx, x:foot.x, y:(head.y+foot.y)/2, selected:(this.defense?.selected ?? p.target) === b.idx, text:b.p.num === null ? b.p.pos : String(b.p.num) };
        }), this.W, this.box)
      : [];
    drawWings(ctx, this.wingMarks);
    // every chip this frame, placed by priority so none covers another (labels.ts)
    ctx.font = COURT_FONT;
    const area = {
      top: this.box.hudBottom ?? this.box.safeTop,
      bottom: this.box.safeBottom || this.H,
      ball, rim, meter,
      previous: dtb < 0.1 ? this.previousLabels : undefined,
      heads: [...Object.values(headOf), ...this.wingMarks.map(m => ({x:m.x,y:m.y-7}))],
      width: (text: string) => Math.ceil(ctx.measureText(text).width) + 14,
    };
    this.previousLabels = layoutLabels(this.chips, this.W, this.H, area);
    for (const q of this.previousLabels) drawChip(ctx, q);
    ctx.restore();
    // the crowd on its feet: a warm pulse from the stands
    if (fx.crowd > 0.05) {
      ctx.fillStyle = 'rgba(255,214,120,' + (fx.crowd * 0.08).toFixed(3) + ')';
      ctx.fillRect(0, 0, this.W, this.H * 0.4);
    }
    if (fx.flash > 0) {
      ctx.fillStyle = 'rgba(255,255,255,' + Math.min(0.8, fx.flash).toFixed(2) + ')';
      ctx.fillRect(0, 0, this.W, this.H);
    }
    this.surface.frame(paintStart, performance.now());
  }

  private previousLabels: ReturnType<typeof layoutLabels> = [];
  private archOffset = 0;
  private drawMeter(ctx: CanvasRenderingContext2D, p: Possession, real: number, heads: Record<number, { x: number; y: number; right: number }>,
    rim: { x: number; y: number; s: number }, ball: { x: number; y: number; s: number }) {
    const previous = this.meterShown;
    const ms = this.replay ? null : meterView(p, real, previous);
    this.meterShown = ms;
    if (!ms) return;
    const head = heads[ms.player.idx];
    if (!head) return;
    // Coverage and release timing are separate. Keep the green slice
    // intact. An orange or red edge means a hand can still force a miss.
    const live = p.meter ? contestOf(p, ms.player) : null;
    const grade = p.meter && live ? (p.meter.kind === 'layup' ? live : closeoutCap(live, p.meter.room)) : p.lastShot?.contest;
    const pressure = grade === 'heavy' || grade === 'smothered' ? CONTEST_COLOR[grade] : null;
    // a 2K-style arch over his head: it fills from the left end as he rises, the green slice sits
    // where the top of his jump lands, near the right end
    const R = Math.max(26, Math.round(Math.min(this.W, this.H) * 0.09));
    const th = Math.max(7, Math.round(R * 0.27));
    // centered low enough that the arch frames his head and arms (it reads as his, not the
    // defender's in front of him), high enough that his hands and the ball stay inside it
    const cy = Math.max(R + th + 24, head.y + Math.round(R * 0.3));
    // Lock to the shooter through the release and follow-through. A new
    // attempt on an offensive rebound gets its own placement.
    if (previous?.player !== ms.player || (p.meter && previous.until !== Infinity))
      this.archOffset = meterOffset(head.x, cy, R, th, rim, ball);
    const cx = Math.max(R + th, Math.min(this.W - R - th, head.x + this.archOffset));
    const A0 = Math.PI + 0.36;
    const SW = Math.PI - 0.72;
    const span = ms.top * 1.3;
    const band = (a0: number, a1: number, r: number, w: number, color: string) => {
      if (a1 <= a0) return;
      ctx.strokeStyle = color;
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.arc(cx, cy, r, a0, a1);
      ctx.stroke();
    };
    ctx.save();
    ctx.lineCap = 'butt';
    // the case: a dark edge, a light rim, a deep track
    band(A0 - 0.05, A0 + SW + 0.05, R, th + 5, '#05070d');
    band(A0 - 0.03, A0 + SW + 0.03, R, th + (pressure ? 3.5 : 2), pressure ?? '#e8ecf5');
    band(A0, A0 + SW, R, th, '#1a2235');
    // the green slice at its true size (a let-go inside it is a green), with bright marks just
    // outside the track; a sliver under a heavy contest is drawn as the sliver it is
    const gc = A0 + (ms.top / span) * SW;
    const gw = Math.max(0.006, (ms.green / span) * SW);
    const g0 = Math.max(A0, gc - gw);
    const g1 = Math.min(A0 + SW, gc + gw);
    const result = ms.greened !== null;
    const glow = result ? 0 : Math.max(0, 1 - Math.abs(ms.frac * span - ms.top) / 0.12);
    band(g0, g1, R, th, glow > 0 ? mixHex('#1f9e4c', '#7dffab', glow) : '#1f9e4c');
    band(g0, g1, R + th / 2 + 2, 2, '#3ef07a');
    band(g0, g1, R - th / 2 - 2, 2, '#3ef07a');
    // the fill: warm while he rises, then green, white (close) or red (off)
    const off = result ? Math.abs(p.meter?.off ?? p.lastShot?.off ?? 1) : 1;
    const fillTo = A0 + ms.frac * SW;
    const color = !result ? '#ffd35a' : ms.greened ? '#3ef07a' : off < 0.32 ? '#f4f4f4' : '#ff5a5a';
    band(A0, fillTo, R, th - 2, color);
    band(A0, fillTo, R - th / 2 + 2, 1, 'rgba(255,255,255,0.55)');
    // Fixed centre marker beyond the arc, and a white cursor at the actual
    // judged instant. The marker stays visible even at tiny contest windows.
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(gc);
    ctx.fillStyle = result && ms.greened ? '#65ffc5' : '#f6fffa';
    ctx.strokeStyle = '#06251e';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(R + th / 2 + 1, 0);
    ctx.lineTo(R + th / 2 + 8, -4);
    ctx.lineTo(R + th / 2 + 8, 4);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.restore();
    if (ms.frac > 0.01) {
      band(fillTo - 0.052, fillTo + 0.052, R, th + 6, '#051526');
      band(fillTo - 0.027, fillTo + 0.027, R, th + 4, '#ffffff');
    }
    // a green release: the whole arch lights up and a ring bursts off it
    if (ms.greened && ms.until !== Infinity) {
      const k = Math.min(1, (real - (ms.until - 0.7)) / 0.35);
      band(A0, A0 + SW, R, th, 'rgba(62,240,122,' + (0.9 * (1 - k * 0.5)).toFixed(2) + ')');
      if (k < 1 && !this.reduced) band(A0 - 0.1, A0 + SW + 0.1, R + 4 + k * R * 0.6, 3 * (1 - k) + 1, 'rgba(160,255,190,' + (1 - k).toFixed(2) + ')');
    }
    ctx.restore();
    // the contest grade over his head while he rises
    if (p.meter && grade) {
      this.chip(CONTEST_TEXT[grade], head.x, cy - R - th - 18, CONTEST_COLOR[grade], 6);
      if (p.meter.style) this.chip(p.meter.style === 'catch' ? 'CATCH & SHOOT' : p.meter.style === 'pullup' ? 'MOVING SHOT' : 'SET SHOT', head.x, cy - R - th - 34, '#d6e5ed', 5);
    } else if (result && p.lastShot) {
      const shot = p.lastShot;
      const text = shot.greened ? 'PERFECT TIMING' : timingLabel(shot.off);
      this.chip(CONTEST_TEXT[shot.contest], head.x, cy - R - th - 35, CONTEST_COLOR[shot.contest], 5);
      this.chip(text, head.x, cy - R - th - 18, shot.greened ? '#3ef07a' : '#ffd35a', 6);
    }
    // Bound the arch, cursor and fixed target, independent of meter progress.
    const outer = R + th / 2 + 4;
    return { left: cx - outer, right: cx + outer, top: cy - outer, bottom: cy };
  }
}

/** The live shot %'s color: green a good look, yellow a fair one, orange a poor one. */
function oddsColor(c: number): string {
  return c >= 0.5 ? '#3ef07a' : c >= 0.35 ? '#ffd35a' : '#ff8c5a';
}

/** a blend of two #rrggbb colors */
function mixHex(a: string, b: string, k: number): string {
  const ch = (h: string, i: number) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
  let out = '#';
  for (let i = 0; i < 3; i++) out += Math.round(ch(a, i) + (ch(b, i) - ch(a, i)) * k).toString(16).padStart(2, '0');
  return out;
}

export { text };

// One play of arcade football, eleven on eleven, stepped at a fixed rate. Units are yards and
// seconds; x across the field (0 to 53.3), y the yard line from your goal (the far end zone is
// 100 to 110). Your offense attacks up the field; the rival's defenders guard it with their ratings.
//
// Nothing is decided up front: the pass rush is each lineman's moves against his blocker (the pocket
// closes as they walk their men back), coverage is a corner's man coverage (or a zone defender's
// read) against a receiver's routes and release, a catch is the receiver's hands against the
// defender's, and a tackle is the tackler against the runner's moves, all rolled when they happen.
// Throws use bounded rating/pressure/movement error around the intended target. The selected
// bullet/touch/lob trajectory drives the real flight, lane defense, receiver lead and aim preview.
// On a run the line drives its men away from the play's hole. A tackler winds up before he dives
// (the runner can see it coming), and a juke as he leaves his feet fakes him out.
import type { Act, Body, Call, CatchMove, Concept, Defense, FbPlayer, Flag, Job, Move, Offense, PassType, Play, PlayEnd, Pt, RunInput, RunPlay } from './types';

export const FIELD_W = 53.33;
const HASH_L = 23.58;
const HASH_R = 29.75;

const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const lerp = (a: number, b: number, t: number) => a + (b - a) * clamp(t, 0, 1);
export const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const gauss = (r: () => number) => (r() + r() + r() + r() - 2) * 1.732;
/** a rating (0-99) as 0-1 between two marks */
export const rt = (v: number | undefined, lo = 45, hi = 99) => clamp(((v ?? 60) - lo) / (hi - lo), 0, 1) + ((v ?? 60) > 99 ? Math.min(11, v! - 99) * 0.009 : 0);

/**
 * Abilities (Madden-style, Claude 2026-11-01): a card's ability is "in the zone" on about half of
 * the plays (a seeded roll at the snap, the same on every phone), and only then does it work. The
 * moment it changes something the play reports `ability:<id>:<body>` (the HUD pops its icon).
 */
export const ABILITY_ON = 0.5;
export function on(b: Body | null | undefined, id: string): boolean {
  return !!b && !!b.on && b.on.includes(id);
}
function used(p: Play, b: Body, id: string) {
  const e = 'ability:' + id + ':' + b.id;
  if (!(p.fired ??= []).includes(e)) {
    p.fired.push(e);
    p.events.push(e);
  }
}

/** top speed, yards a second: about 6.3 for a slow lineman to 9.6 for a burner */
export function speedOf(p: FbPlayer): number {
  return lerp(6.2, 9.6, rt(p.a.SPD, 40, 99)) + Math.max(0, Math.min(11, (p.a.SPD ?? 60) - 99)) * 0.045;
}

export const CONCEPTS: Concept[] = ['verts', 'slants', 'smash', 'flood', 'dagger', 'mesh', 'curls', 'posts'];
export const CONCEPT_NAMES: Record<Concept, string> = {
  verts: 'Four Verticals',
  slants: 'Slants',
  smash: 'Smash',
  flood: 'Flood',
  dagger: 'Dagger',
  mesh: 'Mesh',
  curls: 'Curl Flats',
  posts: 'Double Post'
};
export const RUN_NAMES: Record<RunPlay, string> = { inside: 'Inside Zone', outside: 'Outside Zone', power: 'Power', option: 'Read Option' };
/** where each run's hole is, yards to the right of the ball (toward the tight end): the A gap, off
 * tackle outside the tight end's block, the edge */
export const HOLE: Record<RunPlay, number> = { inside: 0.7, power: 3.4, outside: 6.5, option: 0.7 };
/** where the back takes the handoff: deeper and wider the farther out the run goes */
const MESH: Record<RunPlay, Pt> = { inside: { x: 0.4, y: -3.3 }, power: { x: 0.9, y: -3.4 }, outside: { x: 1.7, y: -3.7 }, option: { x: 0.12, y: -3.45 } };

/** Route shapes: waypoints from where the receiver lines up. `s` is his side (+1 right), `i` inward. */
function routeOf(kind: string, s: number, i: number): { pts: Pt[]; sit?: boolean } {
  switch (kind) {
    case 'go':
      return { pts: [{ x: 0, y: 45 }] };
    case 'seam':
      return {
        pts: [
          { x: i * 2, y: 12 },
          { x: i * 3, y: 45 }
        ]
      };
    case 'slant':
      return {
        pts: [
          { x: 0, y: 3 },
          { x: i * 9, y: 11 },
          { x: i * 22, y: 24 }
        ]
      };
    case 'out':
      return {
        pts: [
          { x: 0, y: 9 },
          { x: s * 16, y: 9.5 }
        ]
      };
    case 'flat':
      return {
        pts: [
          { x: s * 5, y: 1.5 },
          { x: s * 14, y: 4 }
        ]
      };
    case 'swing':
      return {
        pts: [
          { x: s * 4, y: -1 },
          { x: s * 13, y: 3 },
          { x: s * 15, y: 12 }
        ]
      };
    case 'dig':
      return {
        pts: [
          { x: 0, y: 13 },
          { x: i * 26, y: 14 }
        ]
      };
    case 'curl':
      return {
        pts: [
          { x: 0, y: 11 },
          { x: i * 1.2, y: 9 }
        ],
        sit: true
      };
    case 'post':
      return {
        pts: [
          { x: 0, y: 12 },
          { x: i * 13, y: 34 }
        ]
      };
    case 'corner':
      return {
        pts: [
          { x: 0, y: 11 },
          { x: s * 11, y: 25 }
        ]
      };
    case 'high-drag':
      return {
        pts: [
          { x: i * 2.5, y: 4 },
          { x: i * 30, y: 6.5 }
        ]
      };
    case 'drag':
      return {
        pts: [
          { x: i * 3, y: 2.5 },
          { x: i * 30, y: 5 }
        ]
      };
    case 'check':
      return { pts: [{ x: s * 3, y: 4 }], sit: true };
    case 'block':
      return { pts: [], sit: true };
    default:
      return { pts: [{ x: 0, y: 6 }] };
  }
}

/** Routes for X (wide left), slot, Z (wide right), the tight end and the back. */
const CONCEPT_ROUTES: Record<Concept, [string, string, string, string, string]> = {
  verts: ['go', 'seam', 'go', 'seam', 'check'],
  slants: ['slant', 'slant', 'slant', 'curl', 'swing'],
  smash: ['curl', 'corner', 'curl', 'out', 'flat'],
  flood: ['go', 'out', 'corner', 'flat', 'check'],
  dagger: ['dig', 'seam', 'curl', 'check', 'flat'],
  // The two outside receivers cross at different depths. The slot clears
  // the hook defender, leaving a genuine high-low read against zone.
  mesh: ['drag', 'corner', 'high-drag', 'curl', 'swing'],
  curls: ['curl', 'flat', 'curl', 'seam', 'flat'],
  posts: ['post', 'curl', 'post', 'drag', 'check']
};

function body(id: number, side: 'O' | 'D', p: FbPlayer, slot: string, x: number, y: number, job: Job): Body {
  return {
    id,
    side,
    p,
    slot,
    x,
    y,
    vx: 0,
    vy: 0,
    job,
    act: 'stance',
    actAt: 0,
    route: [],
    sit: false,
    mark: null,
    zone: null,
    heldUntil: 0,
    readUntil: 0,
    misread: false,
    stunUntil: 0,
    breakAt: Infinity,
    winAt: Infinity,
    windAt: Infinity,
    diveAt: -Infinity,
    dive: null,
    trail: []
  };
}

function act(b: Body, a: Act, t: number) {
  if (b.act !== a) {
    b.act = a;
    b.actAt = t;
  }
}

/**
 * Line up a play at the line of scrimmage `los`, the ball at `x` (back to the near hash after a
 * play ends wide). One seeded call, independent of the offense's selection,
 * shows man (Cover 1) or zone with two or three deep defenders.
 */
export function lineUp(off: Offense, def: Defense, call: Call, concept: Concept, run: RunPlay, los: number, x: number, rand: () => number, defIQ = 0): Play {
  const bx = clamp(x, HASH_L, HASH_R);
  const bodies: Body[] = [];
  let id = 0;
  const add = (side: 'O' | 'D', p: FbPlayer, slot: string, px: number, py: number, job: Job) => {
    const b = body(id++, side, p, slot, clamp(px, 1, FIELD_W - 1), py, job);
    b.act = side === 'D' && (job === 'man' || job === 'zone') ? 'backpedal' : 'stance';
    bodies.push(b);
    return b;
  };
  // offense: the line, the tight end on the right, the receivers, the quarterback in the gun
  const OLX = [-2.7, -1.35, 0, 1.35, 2.7];
  const ol = off.ol.map((p, i) => add('O', p, ['LT', 'LG', 'C', 'RG', 'RT'][i], bx + OLX[i], los - 0.6, 'block'));
  const qb = add('O', off.qb, 'QB', bx, los - 5, 'qb');
  const rb = add('O', off.rb, 'RB', bx - 1.7, los - 5.2, 'route');
  // the receivers split wide but inside the numbers, so the camera holds the whole formation
  const X = add('O', off.wr[0], 'X', Math.max(4, bx - 13), los - 0.5, 'route');
  const SL = add('O', off.wr[2], 'SL', bx - 7.5, los - 0.9, 'route');
  const Z = add('O', off.wr[1], 'Z', Math.min(FIELD_W - 4, bx + 13), los - 0.5, 'route');
  const TE = add('O', off.te, 'TE', bx + 4.2, los - 0.8, 'route');
  // defense
  const shell = rand();
  const zone = shell < 0.4;
  const twoHigh = shell < 0.18;
  const dl = [
    add('D', def.dl[0], 'LE', bx - 3.9, los + 1, 'rush'),
    add('D', def.dl[1], 'LDT', bx - 0.9, los + 1, 'rush'),
    add('D', def.dl[2], 'RDT', bx + 0.9, los + 1, 'rush'),
    add('D', def.dl[3], 'RE', bx + 4.6, los + 1, 'rush')
  ];
  const lbW = add('D', def.lb[0], 'WLB', bx - 4.2, los + 4.8, zone ? 'zone' : 'man');
  const lbM = add('D', def.lb[1], 'MLB', bx + 0.3, los + 5.2, 'spy');
  const lbS = add('D', def.lb[2], 'SLB', bx + 4.6, los + 4.6, zone ? 'zone' : 'man');
  // press man: a corner presses more often the better he is at it (no cliff at a rating)
  const press = (cb: FbPlayer) => (!zone && rand() < rt(cb.a.PRS, 60, 99) ? 1.5 : lerp(7.5, 5, rt(cb.a.MCV)));
  const cb1 = add('D', def.cb[0], 'CB1', X.x, los + press(def.cb[0]), zone ? 'zone' : 'man');
  const cb2 = add('D', def.cb[1], 'CB2', Z.x, los + press(def.cb[1]), zone ? 'zone' : 'man');
  const fs = add('D', def.s[0], 'FS', twoHigh ? bx + 8 : bx, los + (twoHigh ? 13 : 14), 'zone');
  const ss = add('D', def.s[1], 'SS', twoHigh ? bx - 8 : SL.x + 1, los + (twoHigh ? 13 : 8), zone ? 'zone' : 'man');
  if (twoHigh) {
    // Two visible safeties, with the corners sitting on the flats.
    // Stress the middle seam or layer a corner route above a short out.
    fs.zone = { x: bx + 9, y: los + 18 };
    ss.zone = { x: bx - 9, y: los + 18 };
    cb1.zone = { x: X.x - 2, y: los + 6 };
    cb2.zone = { x: Z.x + 2, y: los + 6 };
    lbW.zone = { x: bx - 7, y: los + 9 };
    lbS.zone = { x: bx + 7, y: los + 9 };
    lbM.job = 'zone';
    lbM.zone = { x: bx, y: los + 10 };
  } else if (zone) {
    // Cover 3 has the corners and free safety in deep thirds.
    cb1.zone = { x: Math.max(6, X.x - 1), y: los + 18 };
    cb2.zone = { x: Math.min(FIELD_W - 6, Z.x + 1), y: los + 18 };
    fs.zone = { x: FIELD_W / 2, y: los + 20 };
    lbW.zone = { x: bx - 9, y: los + 8 };
    lbS.zone = { x: bx + 9, y: los + 8 };
    ss.zone = { x: SL.x, y: los + 10 };
  } else {
    cb1.mark = X.id;
    cb2.mark = Z.id;
    ss.mark = SL.id;
    lbS.mark = TE.id;
    lbW.mark = rb.id;
    fs.zone = { x: FIELD_W / 2, y: los + 18 };
  }
  if (!twoHigh) lbM.mark = rb.id;
  // the rush: each lineman against his blocker; when he beats him depends on his moves against the pass block
  const blockerOf = [ol[0], ol[1], ol[3], ol[4]];
  dl.forEach((d, i) => {
    const blk = blockerOf[i];
    d.mark = blk.id;
    d.blocker = blk.id;
    d.winAt = rushWinAt(d.p, blk.p, rand, i === 1 || i === 2);
  });
  const play: Play = {
    t: 0,
    call,
    concept,
    run,
    coverage: zone ? 'zone' : 'man',
    los,
    bx,
    bodies,
    qb,
    rb,
    carrier: qb,
    ball: null,
    phase: 'pre',
    end: null,
    rand,
    move: null,
    moveReady: 0,
    slowUntil: 0,
    pressure: 0,
    events: [],
    catcher: null,
    caughtAt: null,
    aim: null,
    fire: false,
    stamina: 1,
    used: {},
    hole: bx + HOLE[run],
    defIQ
  };
  // abilities in the zone this play
  for (const b of bodies) if (b.p.abil.length) b.on = b.p.abil.filter(() => rand() < ABILITY_ON);
  // pass protection / edge rushers: the win comes later against a wall, sooner for an edge threat
  dl.forEach((d, i) => {
    const blk = blockerOf[i];
    if (call === 'pass') d.winAt = Math.max(1.6, d.winAt - 0.08 * defIQ);
    if (on(blk, 'pocket-wall')) d.winAt += 0.35;
    if (on(d, 'edge-threat')) d.winAt = Math.max(1.6, d.winAt - 0.35);
  });
  // routes (drawn before the snap so the player can read the play)
  const routes = CONCEPT_ROUTES[concept];
  const give = (b: Body, kind: string) => {
    const s = b.x > bx ? 1 : -1;
    const r = routeOf(kind, s, -s);
    b.route = r.pts.map((p) => ({ x: clamp(b.x + p.x, 1.5, FIELD_W - 1.5), y: b.y + p.y }));
    b.sit = !!r.sit;
  };
  give(X, routes[0]);
  give(SL, routes[1]);
  give(Z, routes[2]);
  give(TE, routes[3]);
  give(rb, routes[4]);
  if (call === 'run') {
    for (const b of [X, SL, Z, TE]) {
      b.route = [{ x: b.x, y: b.y + 4 }];
      b.sit = true;
    }
    rb.route = [];
    rb.job = 'handoff';
    // the line fires out: linemen tied up from the snap (longer by a good run blocker), driven away
    // from the hole; the linebackers read their keys a beat before they flow to the ball
    // (now and then a lineman beats his man at the snap and is in the backfield; now and then a
    // linebacker bites the wrong way and opens a cutback)
    dl.forEach((d, i) => {
      const blk = blockerOf[i];
      const edge = rt(d.p.a.BSH) + (on(d, 'run-stopper') ? 0.2 : 0) - rt(blk.p.a.RBK) - (on(blk, 'road-grader') ? 0.2 : 0);
      d.heldUntil = rand() < clamp(0.04 + edge * 0.15, 0.01, 0.1) ? 0.25 + rand() * 0.2 : Math.max(0.6, 1.35 - edge * 0.45 + rand() * 0.4);
      // his blocker's on him from the snap: once he's off it, it's a while before anyone gets him again
      blk.heldUntil = d.heldUntil + 1.2;
    });
    // the tight end blocks the strong-side linebacker
    TE.route = [];
    TE.job = 'block';
    for (const lb of [lbW, lbM, lbS]) {
      lb.misread = rand() < lerp(0.3, 0.06, rt(lb.p.a.PRC)) * (1 - 0.5 * defIQ);
      lb.readUntil = (lerp(0.68, 0.42, rt(lb.p.a.PRC)) + rand() * 0.25) * (1 - 0.2 * defIQ) + (lb.misread ? 0.45 : 0);
    }
    // the secondary plays the pass until it sees the handoff for what it is
    for (const db of [cb1, cb2, fs, ss]) db.readUntil = (0.3 + lerp(0.6, 0.2, rt(db.p.a.PRC)) + rand() * 0.25) * (1 - 0.2 * defIQ);
    if (run === 'option') {
      // The backside tackle climbs to the weak linebacker. Read the free
      // end instead of blocking him. Only this call consumes a new roll.
      const end = dl[0];
      play.option = { edge: end.id, crash: rand() < 0.5, keep: false };
      end.mark = null;
      end.blocker = undefined;
      end.heldUntil = ol[0].heldUntil = 0;
      // Outside receivers stalk their DBs so the QB can turn upfield.
      for (const receiver of [X, SL]) receiver.job = 'block';
    }
  } else {
    // A blown coverage (Claude 2026-11-01): now and then one man in coverage busts the call, the
    // classic miscommunication. In man he thinks it's zone and squats short, leaving his man free;
    // in Cover 3 a deep defender jumps the underneath route and vacates his third. Smarter
    // secondaries (AWR, PRC) bust less, and so does a harder defense, but never not at all: it's a
    // real source of big plays for any offense (the weaker one included), and the pilot or the
    // player still has to see it and hit it.
    const cover = twoHigh ? [ss, fs] : zone ? [cb1, cb2, fs] : [cb1, cb2, ss, lbS, lbW];
    const smarts = (b: Body) => 0.5 * rt(b.p.a.AWR, 45, 99) + 0.5 * rt(b.p.a.PRC, 45, 99);
    const iq = cover.reduce((n, b) => n + smarts(b), 0) / cover.length;
    if (rand() < clamp(lerp(0.075, 0.025, iq) * (1 - 0.4 * defIQ), 0.012, 0.1)) {
      // the weakest reader is the likeliest to bust
      const w = cover.map((b) => 1.25 - smarts(b));
      let u = rand() * w.reduce((n, x) => n + x, 0);
      let who = cover[cover.length - 1];
      for (let i = 0; i < cover.length; i++) if ((u -= w[i]) <= 0) { who = cover[i]; break; }
      who.job = 'zone';
      who.mark = null;
      who.zone = { x: clamp(zone ? who.x + (bx - who.x) * 0.4 : who.x, 4, FIELD_W - 4), y: los + (zone ? 8 : 7) };
      play.bust = who.id;
    }
  }
  return play;
}

/** Mirror a complete formation before the snap, retaining players, assignments and ratings. */
export function flipPlay(p: Play): boolean {
  if (p.phase !== 'pre' || p.end) return false;
  const mirror = (x: number) => 2 * p.bx - x;
  for (const b of p.bodies) {
    b.x = mirror(b.x);
    b.vx = -b.vx;
    b.route = b.route.map((at) => ({ x: mirror(at.x), y: at.y }));
    if (b.zone) b.zone = { x: mirror(b.zone.x), y: b.zone.y };
    b.trail = b.trail.map((at) => ({ x: mirror(at.x), y: at.y }));
  }
  p.hole = mirror(p.hole);
  p.direction = p.direction === -1 ? 1 : -1;
  return true;
}

export function snap(p: Play) {
  if (p.phase !== 'pre') return;
  p.phase = 'drop';
  p.events.push('snap');
}

/** The back and QB share the mesh until the QB pulls it or lets him take it. */
export const OPTION_EXCHANGE = 0.8;
export function keeperLane(p: Play) {
  return p.bx - (p.direction ?? 1) * 5.75;
}

/** A cue from a visible step by the end, never from the hidden call. */
export function optionRead(p: Play): 'watch' | 'keep' | 'give' | 'locked' | null {
  if (!p.option || p.phase !== 'drop' || p.end) return null;
  if (p.option.keep) return 'locked';
  const end = p.bodies[p.option.edge];
  const step = (end.x - p.bx) * (p.direction ?? 1) + 3.9;
  return step > 0.15 ? 'keep' : step < -0.09 ? 'give' : 'watch';
}

export function keepOption(p: Play): boolean {
  if (!p.option || p.option.keep || p.end || p.phase !== 'drop' || p.t >= OPTION_EXCHANGE) return false;
  p.option.keep = true;
  return true;
}

export function byId(p: Play, id: number | null): Body | null {
  return id === null ? null : (p.bodies[id] ?? null);
}

/** Where a receiver will be in `t` seconds if he runs his route at full speed. */
export function projectRoute(b: Body, t: number): Pt {
  let x = b.x;
  let y = b.y;
  let left = t * speedOf(b.p);
  const pts = b.route;
  for (const w of pts) {
    const d = Math.hypot(w.x - x, w.y - y);
    if (d >= left) return { x: x + ((w.x - x) / Math.max(d, 1e-6)) * left, y: y + ((w.y - y) / Math.max(d, 1e-6)) * left };
    left -= d;
    x = w.x;
    y = w.y;
    if (b.sit && w === pts[pts.length - 1]) return { x, y };
  }
  const v = Math.hypot(b.vx, b.vy);
  return v > 0.5 ? { x: x + (b.vx / v) * left, y: y + (b.vy / v) * left } : { x, y };
}

/** How far the quarterback can throw it: 40 yards for a weak arm, 64 for a cannon. */
export function maxThrow(p: Play) {
  return lerp(40, 64, rt(p.qb.p.a.THP, 55, 99)) + Math.max(0, Math.min(11, (p.qb.p.a.THP ?? 60) - 99)) * 0.2 + (on(p.qb, 'cannon') ? 4 : 0);
}

/**
 * When a pass rusher beats his blocker: his best of a power rush (moves and strength against the
 * block and strength) and a finesse rush (moves and agility against the block and agility). Ten
 * points of edge is about 0.45 s. (Before, only the higher move counted, and gently.)
 */
export function rushWinAt(d: FbPlayer, blk: FbPlayer, rand: () => number, inside: boolean): number {
  const a = (k: string, v = 60) => d.a[k] ?? v,
    o = (k: string, v = 60) => blk.a[k] ?? v;
  const power = (a('PMV', 55) + a('STR', 70)) / 2 - (o('PBK') + o('STR', 75)) / 2;
  const finesse = (a('FMV', 55) + a('AGI', 65)) / 2 - (o('PBK') + o('AGI', 50)) / 2;
  const edge = Math.max(power, finesse) / 100;
  return Math.max(1.75, WIN_AT - edge * 3.5 + gauss(rand) * 0.45 + (inside ? 0.25 : 0));
}

/** when an even pass rusher beats his man, on average (seconds after the snap) */
export const WIN_AT = 3.05;

/**
 * Protection is anchored at the snap. Each tackle rides one end around the
 * launch point and the guards protect separate inside shoulders. A quarterback
 * drifting away no longer tows every engaged pair behind him. This leaves room
 * to step up against a speed rush, with the risk of stepping into a bull rush.
 */
function rushLane(p: Play, b: Body, dt: number) {
  const side = (b.slot === 'LE' || b.slot === 'LDT' ? -1 : 1) * (p.direction ?? 1);
  const edge = b.slot === 'LE' || b.slot === 'RE';
  const k = clamp(p.t / b.winAt, 0, 1);
  const bend = edge ? 3.75 + 0.85 * Math.sin(Math.PI * k) - 0.65 * k : 1.05 + 0.32 * k;
  const drive = edge ? 5.65 + 0.55 * rt(b.p.a.FMV) : 1.45 + 0.74 * rt(b.p.a.PMV);
  const x = p.bx + side * bend;
  const y = p.los + lerp(0.34, -drive, k);
  steerTo(b, x, y, edge ? 4.4 : 2.4, dt);
}

/** One source for both throw accuracy and the directional pressure arc. */
export function pocketThreat(p: Play): { defender: Body; pressure: number } | null {
  if (p.carrier !== p.qb || p.phase !== 'drop' || p.call !== 'pass') return null;
  let nearest = 6;
  let defender: Body | null = null;
  for (const d of p.bodies) {
    if (d.side !== 'D' || d.job !== 'rush' || p.t < d.stunUntil) continue;
    const gap = dist(d, p.qb) + Math.max(0, d.winAt - p.t) * 2.65;
    if (gap < nearest) {
      defender = d;
      nearest = gap;
    }
  }
  return defender && { defender, pressure: clamp((6 - nearest) / 4.8, 0, 1) };
}

/**
 * Codex (OpenAI). Against a hot QB one live Heat Check defender can
 * anticipate the pass. A rusher winning his matchup can peel off a beat
 * sooner. A quick throw leaves the opportunity to a nearby cover man.
 * Use only the existing per-player activation roll and physical positions.
 */
function rushHeat(p: Play) {
  if (p.heatResponder !== undefined || p.t < 1.4 || outsideBox(p)) return;
  let first: Body | undefined;
  for (const d of p.bodies) {
    if (d.job !== 'rush' || !on(d, 'heat-check') || d.stunUntil > p.t) continue;
    if (d.winAt <= Math.max(1.6, p.t) || d.winAt > p.t + 0.36 || dist(d, p.qb) > 6.5) continue;
    if (!first || d.winAt < first.winAt) first = d;
  }
  if (!first) return;
  first.winAt = Math.max(1.6, p.t, first.winAt - 0.12);
  p.heatResponder = first.id;
  used(p, first, 'heat-check');
}

function coverageHeat(p: Play, land: Pt, flight: number) {
  if (p.heatResponder !== undefined) return;
  let near = Infinity;
  let reader: Body | undefined;
  for (const d of p.bodies) {
    if (d.side !== 'D' || d.job === 'rush' || !on(d, 'heat-check')) continue;
    if (d.stunUntil > p.t || (d.brokenUntil ?? 0) > p.t || d.id === p.bust) continue;
    const delay = Math.max(0.09, d.breakAt - p.t - 0.055);
    if (delay >= flight || delay >= d.breakAt - p.t) continue;
    const distance = dist(d, land);
    if (distance > 1.6 + speedOf(d.p) * (flight - delay) || distance >= near) continue;
    near = distance;
    reader = d;
  }
  if (!reader) return;
  reader.breakAt = Math.max(p.t + 0.09, reader.breakAt - 0.055);
  p.heatResponder = reader.id;
  used(p, reader, 'heat-check');
}

/** The ball's speed in the air (yards a second): a strong arm gets it there sooner, On Fire sooner still. */
function throwSpeed(p: Play) {
  // 19 yd/s for a weak arm, 25 for a strong one (the throw power that matters most is the speed)
  return (lerp(19, 25, rt(p.qb.p.a.THP, 50, 99)) + Math.max(0, Math.min(11, (p.qb.p.a.THP ?? 60) - 99)) * 0.055) * (p.fire ? 1.12 : 1) * (on(p.qb, 'cannon') ? 1.06 : 1);
}

/** 0 for a bullet (short and flat), 1 for a lob (long and high), blended between. */
export function loft(len: number) {
  return clamp((len - 12) / 18, 0, 1);
}

/** The flight time for a throw of this length (for the slingshot's arc and the AI's lead). */
export function flightTime(p: Play, len: number, type = p.passType) {
  const lift = type === 'bullet' ? 0 : type === 'touch' ? 0.55 : type === 'lob' ? 1 : loft(len);
  return Math.max(0.3, len / (throwSpeed(p) * lerp(1.3, 0.92, lift)) + len * 0.006 + (type === 'lob' ? 0.12 : 0));
}

/** How high the ball rides over its line (yards, at the middle): a bullet barely rises, a lob hangs. */
export function peakOf(len: number, type?: PassType) {
  const lift = type === 'bullet' ? 0 : type === 'touch' ? 0.55 : type === 'lob' ? 1 : loft(len);
  return lerp(0.35 + len * 0.06, Math.min(11, 2 + len * 0.2), lift);
}

/**
 * A receiver needs time to accelerate into a route or plant after a sharp break.
 * Estimate the lost distance from the time it takes to turn his present velocity
 * into the requested one. Keep the arc inside the field even beside a sideline.
 * This is only the quarterback's lead. The actual receiver still has to get there.
 */
function catchPoint(b: Body, flight: number): Pt {
  const at = projectRoute(b, flight);
  const dx = (at.x - b.x) / flight - b.vx;
  const dy = (at.y - b.y) / flight - b.vy;
  const delta = Math.hypot(dx, dy);
  const accel = steeringAccel(b, 20);
  const delay = Math.min(flight * 0.44, delta / (2 * accel), 1.65 / Math.max(0.001, delta));
  return { x: clamp(at.x - dx * delay, 0.5, FIELD_W - 0.5), y: Math.min(109.5, at.y - dy * delay) };
}

/** Lead along the route, including the chosen ball flight and the receiver's stride. */
export function receiverLead(p: Play, receiver: Body, type = p.passType): Pt {
  let at: Pt = receiver;
  for (let i = 0; i < 4; i++) at = catchPoint(receiver, flightTime(p, Math.min(maxThrow(p), dist(p.qb, at)), type));
  return at;
}
export function throwToReceiver(p: Play, id: number): boolean {
  const receiver = p.bodies.find((b) => b.id === id && b.side === 'O' && b !== p.qb && !isLine(b));
  if (!receiver || p.phase !== 'drop' || p.call !== 'pass' || p.carrier !== p.qb) return false;
  // A very early tap throws on the first legal tick using the receiver's
  // position at release. A second tap before the snap arrives replaces it.
  if (p.t < THROW_READY) {
    p.queuedReceiver = id;
    return true;
  }
  return throwTo(p, receiverLead(p, receiver), p.passType, id);
}

const THROW_READY = 0.3;

/** One quick pocket step. The stick selects a gap, or tap alone to slip
 * inside an edge rush. No guaranteed dodge, protection or new random roll. */
export const EVADE_STEP = 0.28;
export function canEvade(p: Play) {
  return !p.end && !p.evade && p.phase === 'drop' && p.call === 'pass' && p.carrier === p.qb &&
    p.t >= THROW_READY && p.queuedReceiver === undefined;
}
export function evadePressure(p: Play, stick: Pt | null): boolean {
  if (!canEvade(p)) return false;
  const qb = p.qb;
  const threat = pocketThreat(p)?.defender;
  let x = stick?.x ?? 0, y = stick?.y ?? 0;
  if (!Number.isFinite(x + y) || Math.hypot(x, y) < 0.25) {
    // A free edge leaves space upfield. A straight interior charge calls for
    // a wider sidestep, towards midfield if the defender is right on axis.
    const gap = threat ? qb.x - threat.x : 0;
    x = threat ? (Math.sign(gap) || Math.sign(FIELD_W / 2 - qb.x) || 1) : 0;
    y = threat && Math.abs(gap) < 1.5 ? 0.06 : 1;
  }
  const len = Math.hypot(x, y);
  p.evade = { at: p.t, dir: { x: x / len, y: y / len } };
  p.events.push('evade');
  return true;
}

/** Commit once while the pass is in flight. No timing lottery or extra roll. */
export function secureCatch(p: Play): boolean {
  const b = p.ball;
  if (p.phase !== 'air' || !b || b.away || b.target === undefined || b.secure || p.t >= b.t1) return false;
  b.secure = true;
  b.firstStep = undefined;
  return true;
}

function startCatchMove(p: Play, move: CatchMove) {
  const before = p.move;
  moveWithBall(p, move.kind, move.kind === 'juke' ? move.dir : 0);
  if (!p.move || p.move === before) return false;
  p.move.gather = true;
  // Feet can begin to plant as he pulls the ball into his chest.
  if (p.catcher && p.carrierAt !== undefined && p.t - p.carrierAt < 0.1) act(p.catcher, 'catch', p.carrierAt);
  return true;
}

/** A deliberate swipe at the catch point carries across the possession change.
 * It cannot affect tracking, catch odds, interceptions or the SECURE decision. */
export function catchMove(p: Play, target: number, move: CatchMove): boolean {
  const ball = p.ball;
  if (p.end || p.down || p.covered) return false;
  if (p.phase === 'air' && ball && !ball.away && !ball.secure && !ball.firstStep &&
      ball.target === target && ball.t1 > p.t && ball.t1 - p.t <= 0.22) {
    ball.firstStep = move;
    return true;
  }
  // The same swipe can start before the ball arrives and finish just after.
  if (p.phase !== 'run' || p.catcher?.id !== target || p.carrier !== p.catcher ||
      p.t - (p.carrierAt ?? -Infinity) > 0.14 || p.t < p.moveReady) return false;
  return startCatchMove(p, move);
}

/** The passer's accuracy (0-1) at this distance, his short, medium and deep accuracy blended. */
function accAt(qb: FbPlayer, len: number) {
  const s = rt(qb.a.SAC, 50, 99);
  const m = rt(qb.a.MAC, 50, 99);
  const d = rt(qb.a.DAC, 50, 99);
  return len <= 6 ? s : len <= 18 ? lerp(s, m, (len - 6) / 12) : len <= 34 ? lerp(m, d, (len - 18) / 16) : d;
}

/**
 * How much of the slingshot's arc the quarterback sees (0-1 of a throw this long): an accurate passer
 * sees it all the way to where it lands; a weaker one only its start (the rest is his guess), and
 * less with a rusher in his face unless he's poised under pressure. On Fire he sees all of it.
 */
export function sight(p: Play, len: number) {
  if (p.fire) return 1;
  const a = p.qb.p.a;
  const calm = 1 - p.pressure * (1 - 0.6 * rt(a.TUP, 50, 99));
  // on the move in the pocket (nfl-2) he sees less of it: up to a fifth less at full tilt
  const yards = lerp(8, 56, Math.pow(accAt(p.qb.p, len), 1.1)) * lerp(0.45, 1, calm) * (p.roll ? lerp(1, 0.8, p.roll) : 1);
  return clamp(yards / Math.max(1, len), 0.18, 1);
}

/**
 * Bounded throw dispersion in yards, driven by distance accuracy, movement and pressure/poise.
 * The slingshot remains the user's intended spot; the same model drives the preview and the throw.
 */
export function throwErrorRadius(p: Play, len: number): number {
  const accuracy = clamp(accAt(p.qb.p, len), 0, 1);
  const poise = rt(p.qb.p.a.TUP, 50, 99);
  const movement = clamp(Math.hypot(p.qb.vx, p.qb.vy) / 6, 0, 1);
  // He can throw throughout, but a planted throw has the tighter window.
  const reset = p.evade ? clamp(1 - (p.t - p.evade.at) / (EVADE_STEP + 0.23), 0, 1) * (0.84 - 0.42 * poise) : 0;
  const eliteTouch = Math.max(0, Math.min(11, (p.qb.p.a.SAC ?? 60) - 99)) * 0.002;
  // (the accuracy term was 0.65 + 0.035/yd: a 60 and a 90 passer threw almost the same ball)
  const r = Math.min(
    4.6,
    0.12 - eliteTouch + Math.pow(1 - accuracy, 1.5) * (1.0 + len * 0.06) + p.pressure * (1 - poise * 0.75) * (0.6 + len * 0.025) + movement * (1 - accuracy * 0.6) * 0.6 + reset
  );
  return on(p.qb, 'surgeon') && len <= 15 ? r * 0.7 : r;
}

export function throwTo(p: Play, to: Pt, type = p.passType, intendedId?: number): boolean {
  if (p.phase !== 'drop' || p.call !== 'pass' || p.carrier !== p.qb || p.t < THROW_READY) return false;
  const qb = p.qb;
  const r = p.rand;
  const ang = Math.atan2(to.y - qb.y, to.x - qb.x);
  const len = Math.max(1.5, Math.min(Math.hypot(to.x - qb.x, to.y - qb.y), maxThrow(p)));
  const intended = { x: qb.x + Math.cos(ang) * len, y: qb.y + Math.sin(ang) * len };
  const error = throwErrorRadius(p, len);
  // Triangular noise favors the intended spot, stays bounded and never aims the ball at a defender.
  let lateral = (r() - r()) * error,
    depth = (r() - r()) * error * 0.8;
  const radius = Math.hypot(lateral, depth);
  if (radius > error) {
    lateral *= error / radius;
    depth *= error / radius;
  }
  const land = { x: intended.x - Math.sin(ang) * lateral + Math.cos(ang) * depth, y: intended.y + Math.cos(ang) * lateral + Math.sin(ang) * depth };
  const flight = flightTime(p, len, type);
  p.aim = intended;
  p.ball = { from: { x: qb.x, y: qb.y + 0.3 }, to: land, t0: p.t, t1: p.t + flight, peak: peakOf(len, type), type };
  p.carrier = null;
  p.phase = 'air';
  act(qb, 'throw', p.t);
  p.events.push(p.pressure > 0.3 ? 'throw-pressure' : 'throw');
  // who goes for it: of the receivers who can get there in time, the one whose route takes him closest
  const eligible = p.bodies.filter((b) => b.side === 'O' && b !== qb && !isLine(b) && dist(b, land) / speedOf(b.p) <= flight + 0.45);
  const target = eligible.find((b) => b.id === intendedId)
    ?? eligible.sort((x, y) => dist(projectRoute(x, flight), land) - dist(projectRoute(y, flight), land))[0];
  if (target) {
    p.ball.target = target.id;
    target.job = 'track';
    target.route = [land];
  }
  for (const b of p.bodies) {
    if (b.side !== 'D') continue;
    const near = dist(b, land);
    if (b.job !== 'rush') {
      // a sharp defender breaks on the ball sooner
      const read = rt(b.p.a.PRC, 45, 99) * 0.5 + rt(b.p.a.ZCV ?? b.p.a.MCV, 45, 99) * 0.5;
      // awareness: a heady defender is on it a beat sooner
      b.breakAt = p.t + lerp(0.4, 0.2, read) * (1 - 0.2 * p.defIQ) + r() * 0.07 + near * 0.005 - 0.05 * rt(b.p.a.AWR, 45, 99);
    }
  }
  if (p.fire && target) coverageHeat(p, land, flight);
  if (on(qb, 'cannon') && len > 20) used(p, qb, 'cannon');
  if (on(qb, 'surgeon') && len <= 15) used(p, qb, 'surgeon');
  return true;
}

export function isLine(b: Body) {
  return b.slot === 'LT' || b.slot === 'LG' || b.slot === 'C' || b.slot === 'RG' || b.slot === 'RT';
}

// ---------- the pocket (Claude, studio overhaul nfl-2) ----------

/** The quarterback's drop: this many yards behind the line, over this long (s). */
export const DROP_DEPTH = 6.5;
export const DROP_TIME = 0.75;
/** While he's still dropping, the stick can't bring him forward faster than this backpedal (yd/s, negative = back). */
const DROP_BACK = -2.6;
/** The tackle box: this far either side of where the ball was snapped (yards). */
export const BOX_HALF = 4.5;
/** A stick shorter than this in the pocket is a resting thumb: he holds his spot. */
const POCKET_DEAD = 0.05;

/** Outside the tackle box: where a quarterback may throw it away. */
export function outsideBox(p: Play): boolean {
  return Math.abs(p.qb.x - p.bx) > BOX_HALF;
}

/** How fast the stick moves a quarterback in the pocket (yd/s): 3.6 for a statue, 5.0 for an agile one. */
export function pocketSpeed(qb: FbPlayer): number {
  return lerp(3.6, 5.0, rt(qb.a.AGI, 40, 99));
}

/** The stick's pull on a quarterback in the pocket this step, or null when the drop or his spot has him. */
function pocketPull(p: Play, steer: RunInput): Pt | null {
  if (p.phase !== 'drop' || p.call !== 'pass' || p.carrier !== p.qb) return null;
  if (typeof steer !== 'object' || steer === null) return null;
  const len = Math.hypot(steer.x, steer.y);
  if (!Number.isFinite(len) || len < POCKET_DEAD) return null;
  return len > 1 ? { x: steer.x / len, y: steer.y / len } : steer;
}

/**
 * A QB rolling beyond a tackle needs a receiver to work back to his side.
 * The nearest short route breaks toward the boundary once. Keep any deep
 * route above the outlet and let man/zone coverage react to that actual cut.
 */
function findOutlet(p: Play) {
  const side = Math.sign(p.qb.x - p.bx);
  const x = clamp(p.qb.x + side * 8, 2, FIELD_W - 2);
  const y = Math.min(p.los + 5, 102);
  let best: Body | null = null;
  let cost = Infinity;
  for (const b of p.bodies) {
    if (b.job !== 'route' || b.y > y + 5) continue;
    const gap = Math.hypot(b.x - x, b.y - y);
    if (gap < cost) {
      best = b;
      cost = gap;
    }
  }
  if (!best) return;
  best.route = [{ x, y }];
  best.sit = true;
  p.outlet = best.id;
}

/**
 * Throw it away (nfl-2): only from outside the tackle box (inside it, there's no throwaway: he has
 * to make a play). The ball sails three yards past the near sideline beyond the line, nobody plays
 * it, it can't be intercepted, and the down is an incompletion.
 */
export function throwAway(p: Play): boolean {
  if (p.phase !== 'drop' || p.call !== 'pass' || p.carrier !== p.qb || p.t < 0.3 || !outsideBox(p)) return false;
  const qb = p.qb;
  const to = { x: qb.x < p.bx ? -3 : FIELD_W + 3, y: Math.max(p.los + 2, qb.y + 5) };
  const len = dist(qb, to);
  p.aim = null;
  p.ball = { from: { x: qb.x, y: qb.y + 0.3 }, to, t0: p.t, t1: p.t + flightTime(p, len, 'touch'), peak: peakOf(len, 'touch') + 1, type: 'touch', away: true };
  p.carrier = null;
  p.phase = 'air';
  act(qb, 'throw', p.t);
  p.events.push('throwaway');
  return true;
}

/** How long a quarterback's slide takes to bring him down, and a dive's flight (s). */
export const SLIDE_TIME = 0.25;
export const DIVE_TIME = 0.32;

/**
 * Give himself up (nfl-2): a quarterback past the line slides (feet first, 0.25 s of slowing, then
 * down where he stops); any carrier dives forward for the line (a yard and a bit, more for a fast
 * man). Either way the play ends as a tackle with no fumble, at the end of it or at the first
 * contact.
 */
export function giveUp(p: Play, kind: 'slide' | 'dive'): boolean {
  const c = p.carrier;
  if (!c || p.phase !== 'run' || p.end || p.down) return false;
  if (kind === 'slide' && (c !== p.qb || c.y <= p.los)) return false;
  if (p.move && p.t < p.move.until) return false;
  p.covered = false;
  if (kind === 'dive') {
    const v = Math.hypot(c.vx, c.vy);
    // the way he's going, if that's forward at all; otherwise straight up the field
    const ux = v > 0.5 && c.vy > 0 ? c.vx / v : 0;
    const uy = v > 0.5 && c.vy > 0 ? c.vy / v : 1;
    const reach = lerp(1.2, 2.0, rt(c.p.a.SPD, 40, 99));
    c.vx = (ux * reach) / DIVE_TIME;
    c.vy = (uy * reach) / DIVE_TIME;
    act(c, 'tackle', p.t);
  } else act(c, 'down', p.t);
  p.down = { kind, at: p.t, until: p.t + (kind === 'slide' ? SLIDE_TIME : DIVE_TIME) };
  p.bursting = false;
  p.events.push(kind);
  return true;
}

/** Cover the ball up (nfl-2): both arms round it, a step slower and no moves, and a hit seldom jars it loose. */
export function coverBall(p: Play, on: boolean): boolean {
  p.covered = on && p.phase === 'run' && !!p.carrier && !p.down && !p.end;
  return p.covered;
}
/** A covered ball comes loose this much as often. */
const COVERED_FUMBLE = 0.3;

/** the momentum carry: how long a new carrier nobody is steering turns gently (s), and how gently
 * (a share of his turn rate) */
const CARRY_HOLD = 0.35;
const CARRY_TURN = 0.6;

/** what each move takes out of the runner, and how fast it comes back (a second's running) */
const DRAIN: Record<Move, number> = { juke: 0.28, spin: 0.34, stiff: 0.3, truck: 0.36 };
const STAMINA_BACK = 0.1;

/** Sprint at the cost of the same stamina used by skill moves; release to recover. */
export function setBurst(p: Play, held: boolean): boolean {
  p.bursting = held && !p.end && (p.phase === 'run' || (p.phase === 'drop' && p.call === 'run'));
  return p.bursting;
}

/** Read a runner's observed velocity, then take a bounded intercept angle. No input prediction. */
export function pursuitTarget(defender: Body, runner: Pt, velocity: Pt, speed: number): Pt {
  const dx = runner.x - defender.x,
    dy = runner.y - defender.y;
  const a = velocity.x ** 2 + velocity.y ** 2 - speed ** 2,
    b = 2 * (dx * velocity.x + dy * velocity.y),
    c = dx * dx + dy * dy;
  const roots =
    Math.abs(a) < 0.001
      ? b < -0.001
        ? [-c / b]
        : []
      : b * b - 4 * a * c >= 0
        ? [(-b - Math.sqrt(b * b - 4 * a * c)) / (2 * a), (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a)]
        : [];
  const intercept = roots.filter((t) => t > 0).sort((x, y) => x - y)[0] ?? Math.sqrt(c) / Math.max(1, speed);
  const anticipation = lerp(0.62, 0.95, rt(defender.p.a.PUR ?? defender.p.a.PRC));
  // Far away, take the angle; close down, attack the runner's body. A full intercept horizon at
  // arm's length steers a tackler past the runner and creates repeated cartoon fly-bys.
  const horizon = lerp(0.1, 0.85, clamp((Math.sqrt(c) - 1.5) / 12, 0, 1));
  const tau = clamp(intercept, 0, horizon) * anticipation;
  return { x: clamp(runner.x + velocity.x * tau, 0.2, FIELD_W - 0.2), y: runner.y + velocity.y * tau };
}
/** the same move again in a play works this much as well as the last time */
const REPEAT = 0.6;

/** How long a tackler gathers before he dives: a sharp one tips it off for less time. */
export function windupOf(b: Body) {
  // his tackling and pursuit (not his play recognition, which reads the play instead)
  return lerp(0.4, 0.24, rt(((b.p.a.TAK ?? 60) + (b.p.a.PUR ?? b.p.a.TAK ?? 60)) / 2, 45, 99));
}

/** Dive speed in yards per second, also used for the visible reach estimate. */
export function diveSpeed(b: Body) {
  return lerp(7.5, 9.5, rt(b.p.a.SPD, 40, 99));
}

/** The blocker has to be there. A stale timer must never hold a defender. */
export function engagedWith(p: Play, d: Body) {
  if (p.t >= d.heldUntil || d.blocker === undefined) return null;
  const o = p.bodies[d.blocker];
  if (!o || o.side !== 'O' || o === p.carrier || o === p.qb || p.t < o.stunUntil) return null;
  // The initial tackle-to-end split closes on the first steps of the snap.
  const reach = d.mark === d.blocker && p.call === 'run' ? 1.6 + 1.2 * clamp(1 - p.t / 0.65, 0, 1) : 1.6;
  return dist(o, d) < reach ? o : null;
}

/** Pick the nearest live threat. A defender pinned by the line cannot tackle. */
export function nearestTackler(p: Play, c: Body) {
  let best: Body | undefined;
  let distance = Infinity;
  for (const d of p.bodies) {
    if (d.side !== 'D' || p.t < d.stunUntil || engagedWith(p, d)) continue;
    const gap = (d.x - c.x) ** 2 + (d.y - c.y) ** 2;
    if (gap < distance) {
      best = d;
      distance = gap;
    }
  }
  return best;
}

/** The same live window gates the skill, its touch feedback and the on-field read. */
export function canMoveWithBall(p: Play): boolean {
  return p.phase === 'run' && !!p.carrier && !p.end && !p.down && !p.covered && p.t >= p.moveReady;
}

/**
 * A move with the ball: a juke (a cut away from the nearest tackler), a spin, a stiff arm or a
 * truck (lowering the shoulder). Each works by the runner's rating for it, less when he's tired
 * and less each time he makes the same one again.
 */
export function moveWithBall(p: Play, kind: Move, dir = 0) {
  const c = p.carrier;
  if (!c || !canMoveWithBall(p)) return;
  const near = dir ? undefined : nearestTackler(p, c);
  const away = c.x < 3 ? 1 : c.x > FIELD_W - 3 ? -1 : (near && Math.sign(c.x - near.x)) || p.direction || 1;
  const eff = (0.35 + 0.65 * p.stamina) * Math.pow(REPEAT, p.used[kind] ?? 0);
  p.used[kind] = (p.used[kind] ?? 0) + 1;
  p.stamina = Math.max(0, p.stamina - DRAIN[kind]);
  p.move = { kind, at: p.t, until: p.t + (kind === 'juke' ? 0.32 : kind === 'spin' ? 0.42 : 0.5), dir: Math.sign(dir) || away, eff, x: c.x, y: c.y, vx: c.vx, vy: c.vy };
  p.moveReady = p.t + (kind === 'juke' ? 1 : 1.3);
  act(c, kind === 'juke' ? 'juke' : kind === 'spin' ? 'spin' : kind === 'stiff' ? 'stiff' : 'truck', p.t);
  p.events.push('move:' + kind);
}

/** The quarterback tucks it and runs (no throwing after): everyone on defense comes for him. */
export function scramble(p: Play) {
  if (p.phase !== 'drop' || p.call !== 'pass' || p.carrier !== p.qb || p.t < 0.3) return false;
  const qb = p.qb;
  qb.job = 'carry';
  p.phase = 'run';
  p.carrierAt = p.t;
  act(qb, 'carry', p.t);
  for (const b of p.bodies) if (b.side === 'D') b.job = 'pursue';
  p.events.push('scramble');
  return true;
}

function steeringAccel(b: Body, accel: number) {
  return accel * lerp(0.7, 1.15, rt(b.p.a.ACC, 40, 99)) * lerp(0.7, 1.1, rt(b.p.a.AGI, 40, 99));
}

function steerTo(b: Body, tx: number, ty: number, speed: number, dt: number, accel = 14) {
  const dx = tx - b.x;
  const dy = ty - b.y;
  const d = Math.hypot(dx, dy);
  const want = d < 0.05 ? { x: 0, y: 0 } : { x: (dx / d) * Math.min(speed, d * 6), y: (dy / d) * Math.min(speed, d * 6) };
  const dvx = want.x - b.vx,
    dvy = want.y - b.vy;
  const delta = Math.hypot(dvx, dvy);
  const scale = Math.min(1, (steeringAccel(b, accel) * dt) / Math.max(0.001, delta));
  b.vx += dvx * scale;
  b.vy += dvy * scale;
}

function move(b: Body, dt: number) {
  b.x += b.vx * dt;
  b.y += b.vy * dt;
}

/**
 * Flags (Claude 2026-11-01): the NFL calls about six accepted penalties a team a game (~65 snaps);
 * a drive-killing hold or a free first down are some of the commonest ways a drive turns. Rates per
 * snap here: offensive holding 2.2% on a pass (1.4% on a run), defensive holding / illegal contact
 * 1.2% of passes, offside 0.8% of snaps, and pass interference on a contested incompletion down
 * the field (arrive()). A disciplined unit (AWR) flags a little less (±20%). Never on a touchdown:
 * a flag shouldn't take away the moment, and the AI and the player get the same rules.
 */
function flagFor(p: Play, kind: PlayEnd['kind']): Flag | undefined {
  if (kind === 'td') return undefined;
  const r = p.rand;
  const pass = p.call === 'pass';
  const awr = (side: 'O' | 'D', line: boolean) => {
    const xs = p.bodies.filter((b) => b.side === side && (side === 'D' || isLine(b) === line));
    return xs.reduce((n, b) => n + rt(b.p.a.AWR, 45, 99), 0) / Math.max(1, xs.length);
  };
  const pickOf = (xs: Body[]) => xs[Math.floor(r() * xs.length)] ?? xs[0];
  const u = r();
  const hold = (pass ? 0.022 : 0.014) * lerp(1.2, 0.8, awr('O', true));
  if (u < hold) return { by: 'O', kind: 'holding', tag: pickOf(p.bodies.filter(isLine)).p.tag };
  const dHold = pass ? 0.012 * lerp(1.2, 0.8, awr('D', false)) : 0;
  const front = (b: Body) => b.slot === 'LE' || b.slot === 'LDT' || b.slot === 'RDT' || b.slot === 'RE';
  if (u < hold + dHold) return { by: 'D', kind: 'def-holding', tag: pickOf(p.bodies.filter((b) => b.side === 'D' && !front(b))).p.tag };
  if (u < hold + dHold + 0.008) return { by: 'D', kind: 'offside', tag: pickOf(p.bodies.filter(front)).p.tag };
  return undefined;
}

function endPlay(p: Play, kind: PlayEnd['kind'], at: Pt, text: string, flag?: Flag) {
  if (p.end) return;
  // brought down (or out) past the goal line: the ball broke the plane
  if ((kind === 'tackle' || kind === 'out' || kind === 'fumble') && at.y >= 100) {
    kind = 'td';
    text = 'TOUCHDOWN';
  }
  const y = kind === 'td' ? 100 : at.y;
  p.end = { kind, x: at.x, y, gain: Math.round((y - p.los) * 10) / 10, text, caught: !!p.catcher && kind !== 'int', secs: p.t };
  const f = flag ?? flagFor(p, kind);
  if (f) {
    p.end.flag = f;
    p.events.push('flag:' + f.by + ':' + f.kind);
  }
  p.phase = 'dead';
  p.events.push(kind === 'tackle' ? 'tackle' : kind);
}

/**
 * Astra. A thumb changes the direction of a stride, then the runner builds speed
 * along the new heading. Braking and lateral plant strength are separate from
 * acceleration. Full reversals still have to lose their forward momentum.
 */
function runStep(p: Play, b: Body, input: Pt, magnitude: number, speed: number, dt: number) {
  const agility = rt(b.p.a.AGI, 40, 99);
  if (!magnitude) {
    const k = Math.max(0, 1 - dt * lerp(31, 43, agility) / Math.max(0.001, Math.hypot(b.vx, b.vy)));
    b.vx *= k;
    b.vy *= k;
    return;
  }
  const n = Math.hypot(input.x, input.y);
  let x = input.x / n, y = input.y / n;
  // A good read opens the hips into the called gap on angled pulls during the
  // exchange only. A pure sideways, upfield, reverse or cutback input stays exact.
  if (p.call === 'run' && b === p.rb && b.y < p.los && p.carrierAt !== undefined && p.t - p.carrierAt < 0.46 && y > 0 && x * (p.hole - b.x) > 0) {
    const dx = p.hole - b.x, dy = p.los - b.y;
    const gap = Math.max(0.1, Math.hypot(dx, dy));
    const vision = rt(b.p.a.BCV ?? b.p.a.AWR, 45, 99);
    const w = Math.abs(x * y) * (0.22 + 0.65 * vision) * Math.min(1, gap / 2);
    x = lerp(x, dx / gap, w);
    y = lerp(y, dy / gap, w);
    const unit = Math.max(0.01, Math.hypot(x,y));
    x /= unit;
    y /= unit;
  }
  const along = b.vx * x + b.vy * y, across = b.vy * x - b.vx * y;
  const balance = b.side === 'D' ? 1 : lerp(0.91, 1, p.stamina);
  const plant = lerp(23, 45, agility) * balance * dt;
  const turn = across - clamp(across, -plant, plant);
  const drive = lerp(18, 31, rt(b.p.a.ACC, 40, 99)) * balance * dt;
  const forward = along + clamp(magnitude * speed - along, -plant, along < 0 ? plant : drive);
  const keep = Math.min(1, Math.max(speed, Math.hypot(b.vx,b.vy)) / Math.max(0.01,Math.hypot(forward, turn)));
  b.vx = (forward * x - turn * y) * keep;
  b.vy = (forward * y + turn * x) * keep;
}

/**
 * Plant, cross the defender's face, then exit. Both legs of the move cost
 * time. Preserve incoming momentum and give the stick back on the exit so
 * the next cut can already be lined up before the animation finishes.
 */
function skillStep(p: Play, b: Body, m: NonNullable<Play['move']>, steer: RunInput, sp: number, dt: number) {
  const spin = m.kind === 'spin';
  const k = (p.t - m.at) / (m.until - m.at);
  const skill = rt(spin ? b.p.a.SPM : b.p.a.JKM, 40, 99);
  const balance = 0.46 * rt(b.p.a.AGI, 40, 99) + 0.54 * skill;
  const exit = clamp((k - (spin ? 0.49 : 0.59)) * 2.6, 0, 1);
  const width = (spin ? 0.52 : 0.95) * lerp(0.72, 1, balance) * lerp(0.47, 1, m.eff);
  const stick = typeof steer === 'object' && steer && Number.isFinite(steer.x + steer.y) ? steer : null;
  // A planted exit needs a live stick. Pulling against the cut or
  // braking forfeits the leverage, as does trying to chain tired moves.
  if (stick) {
    const strength = clamp(Math.hypot(stick.x, stick.y), 0, 1);
    m.drive = strength * clamp(1 + m.dir * stick.x, 0, 1) * m.eff;
  } else m.drive = 0;
  const fwd = m.vy < -2 ? -1 : 1;
  const x = lerp(m.dir * width, stick?.x ?? 0, exit);
  const y = lerp(fwd * (spin ? 0.54 : 0.46), stick?.y ?? fwd, exit);
  const scale = sp / Math.max(1, Math.hypot(x, y));
  const dx = x * scale - b.vx;
  const dy = y * scale - b.vy;
  const plant = lerp(spin ? 30 : 40, spin ? 45 : 59, balance) * lerp(0.7, 1, m.eff);
  const push = lerp(19, 34, rt(b.p.a.ACC, 40, 99));
  const a = lerp(plant, push, exit * 0.65);
  const impulse = Math.min(1, a * dt / Math.max(0.001, Math.hypot(dx, dy)));
  b.vx += dx * impulse;
  b.vy += dy * impulse;
}

/** Optional, local one-tick input for a single defender. No changes to Play,
 * to wire data or to the AI if nothing is supplied. */
export interface DefenseInput {
  id: number;
  steer: Pt | null;
  tackle: boolean;
  swat: boolean;
}

/**
 * Advance the play by dt. A vector directly controls both field axes, including stopping/backward.
 * A numeric across-field target is the pilot's lane. Null follows a designed run's lane, and carries
 * any other ball carrier on his momentum (see RunInput).
 */
export function step(p: Play, dt: number, steer: RunInput, control?: DefenseInput) {
  if (p.phase === 'pre' || p.phase === 'dead') return;
  p.t += dt;
  const t = p.t;
  const r = p.rand;
  const qb = p.qb;
  for (const b of p.bodies) {
    b.trail.push({ x: b.x, y: b.y });
    if (b.trail.length > Math.ceil(0.7 / dt)) b.trail.shift();
  }
  // how many frames behind his man a defender reacts: coverage and recognition, three frames
  // sooner for a Shutdown corner in the zone, six later right after a receiver wins his break
  const lagOf = (b: Body) =>
    Math.max(
      1,
      Math.round(
        (lerp(13, 6.5, rt(b.p.a.PRC, 45, 99) * 0.4 + rt(b.p.a.MCV ?? b.p.a.ZCV, 45, 99) * 0.6) * (1 - 0.25 * p.defIQ) - (b.job === 'man' && on(b, 'shutdown') ? 3 : 0) + (t < (b.brokenUntil ?? 0) ? 6 : 0)) /
          (60 * dt)
      )
    );
  const seen = (b: Body, by: Body): Pt => b.trail[Math.max(0, b.trail.length - 1 - lagOf(by))] ?? b;
  const seenVel = (b: Body, by: Body): Pt => {
    const i = Math.max(1, b.trail.length - 1 - lagOf(by));
    const a1 = b.trail[i];
    const a0 = b.trail[i - 1];
    return a1 && a0 ? { x: (a1.x - a0.x) / dt, y: (a1.y - a0.y) / dt } : { x: b.vx, y: b.vy };
  };

  // the handoff
  if (p.call === 'run' && p.phase === 'drop' && p.carrier === qb) {
    const rb = p.rb;
    const mesh = MESH[p.run];
    const direction = p.direction ?? 1;
    steerTo(rb, p.bx + mesh.x * direction, p.los + mesh.y, speedOf(rb.p) * 0.65, dt);
    steerTo(qb, p.bx - 0.4 * direction, p.los - 3.7, 4, dt);
    if (p.option ? t >= OPTION_EXCHANGE : t > 0.42 && dist(rb, qb) < 1.8) {
      const keep = !!p.option?.keep;
      p.carrier = keep ? qb : rb;
      p.carrierAt = t;
      // Pass through the exchange in stride. Stopping at the old mesh landmark
      // made a manual run start from a near standstill against moving defenders.
      const sx = p.hole - rb.x, sy = p.los - rb.y;
      const stride = speedOf(rb.p) * (0.52 + 0.17 * rt(rb.p.a.ACC)) / Math.max(1,Math.hypot(sx,sy));
      rb.vx = lerp(rb.vx, sx * stride, 0.56);
      rb.vy = lerp(rb.vy, sy * stride, 0.56);
      rb.job = keep ? 'route' : 'carry';
      qb.job = keep ? 'carry' : 'idle';
      if (keep) {
        qb.vx = -speedOf(qb.p) * direction * 0.67;
        qb.vy = 2.6;
      }
      p.phase = 'run';
      p.events.push(keep ? 'keeper' : 'handoff');
      for (const b of p.bodies) if (b.side === 'D') b.job = b.job === 'rush' ? 'rush' : 'pursue';
    }
  }

  if (p.fire && p.phase === 'drop' && p.call === 'pass' && p.carrier === qb) rushHeat(p);
  p.pressure = pocketThreat(p)?.pressure ?? 0;
  if (p.phase === 'drop' && p.call === 'pass' && t >= 1.1 && p.outlet === undefined && outsideBox(p)) findOutlet(p);

  if (p.queuedReceiver !== undefined && t >= THROW_READY) {
    const id = p.queuedReceiver;
    p.queuedReceiver = undefined;
    throwToReceiver(p, id);
  }

  const carrier = p.carrier;
  const pull = pocketPull(p, steer);
  p.roll = pull ? Math.min(1, Math.hypot(pull.x, pull.y)) : 0;
  for (const b of p.bodies) {
    if (t < b.stunUntil) {
      b.vx *= 0.85;
      b.vy *= 0.85;
      move(b, dt);
      continue;
    }
    if (b === carrier && p.phase === 'run' && p.down) {
      // giving himself up: a slide bleeds off his speed, a dive flies on, and then he's down
      if (p.down.kind === 'slide') {
        const k = Math.max(0, 1 - dt / Math.max(dt, p.down.until - t + dt));
        b.vx *= k;
        b.vy *= k;
      }
      move(b, dt);
      continue;
    }
    if (b === carrier && p.phase === 'run') {
      const manual = typeof steer === 'object' && steer !== null;
      const magnitude = manual ? Math.hypot(steer.x, steer.y) : 1;
      const strength = Number.isFinite(magnitude) ? Math.min(1, magnitude) : 0;
      const m = p.move && t < p.move.until ? p.move : null;
      const burst = !!p.bursting && strength > 0.1 && p.stamina > 0.06 && !m && t >= p.slowUntil;
      if (!m) p.stamina = clamp(p.stamina + (burst ? -0.27 : STAMINA_BACK) * dt, 0, 1);
      const scrambler = b === qb && on(b, 'scrambler');
      if (scrambler) used(p, b, 'scrambler');
      const sp = speedOf(b.p) * (t < p.slowUntil ? 0.65 : burst ? 1.09 : 0.94) * lerp(0.9, 1, p.stamina) * (scrambler ? 1.04 : 1) * (p.covered ? 0.96 : 1);
      const keeping = p.option?.keep && b === qb;
      const followingRun = steer === null && p.call === 'run' && (b === p.rb || keeping) && b.y < p.los + 1;
      // An outside handoff stretches behind the line before turning upfield. A constant forward
      // velocity used to drag every run into the tackle box, even when its arrow pointed outside.
      const lane = keeping ? keeperLane(p) : p.hole;
      const stretching = followingRun && (keeping || p.run === 'outside') && (p.direction ?? 1) * (lane - b.x) * (keeping ? -1 : 1) > 0.8;
      const landmark = stretching ? { x: lane, y: p.los - (keeping ? 0 : 0.1) } : null;
      const aim = typeof steer === 'number' ? steer : followingRun ? lane : null;
      if (m?.kind === 'juke' || m?.kind === 'spin') {
        skillStep(p, b, m, steer, sp, dt);
      } else if (manual) {
        runStep(p, b, steer, strength, sp, dt);
      } else if (steer === null && !(p.call === 'run' && (b === p.rb || keeping))) {
        // The momentum carry (nfl-1): a receiver or a scrambling quarterback nobody is steering yet
        // keeps his speed and bends his run upfield. For the first moment of the carry he turns at
        // CARRY_TURN of his rate (nobody snaps square the instant he has the ball); drifting back
        // toward his own goal, he plants and comes back.
        const early = t - (p.carrierAt ?? 0) < CARRY_HOLD;
        const want = sp * (m && m.kind !== 'truck' ? 0.8 : 1);
        const acceleration = lerp(8, 15, rt(b.p.a.ACC, 40, 99)) * dt;
        if (b.vy < 0) {
          const plant = lerp(26, 38, rt(b.p.a.AGI, 40, 99)) * dt;
          b.vx += clamp(-b.vx, -plant * 0.5, plant * 0.5);
          b.vy += plant;
        } else {
          const heading = Math.atan2(b.vx, b.vy);
          const rate = lerp(2.4, 3.8, rt(b.p.a.AGI, 40, 99)) * (early ? CARRY_TURN : 1) * dt;
          const turned = heading - clamp(heading, -rate, rate);
          const speed = Math.hypot(b.vx, b.vy);
          const v = speed + clamp(want - speed, -acceleration * 2, acceleration);
          b.vx = Math.sin(turned) * v;
          b.vy = Math.cos(turned) * v;
        }
      } else {
        const len = landmark ? Math.max(0.1, dist(b, landmark)) : 1;
        const wantX = landmark ? ((landmark.x - b.x) / len) * sp : aim === null ? 0 : clamp((aim - b.x) * 2.2, -sp * 0.65, sp * 0.65);
        // (a truck drives straight on through the man; the other moves give up a little speed)
        const wantY = (landmark ? Math.max(0, ((landmark.y - b.y) / len) * sp) : Math.sqrt(Math.max(0, sp * sp - wantX * wantX))) * (m && m.kind !== 'truck' ? 0.8 : 1);
        const turn = lerp(11, 21, rt(b.p.a.AGI, 40, 99)) * dt;
        const acceleration = lerp(8, 15, rt(b.p.a.ACC, 40, 99)) * dt;
        b.vx += clamp(wantX - b.vx, -turn, turn);
        b.vy += clamp(wantY - b.vy, -acceleration, acceleration);
      }
      // Finish bringing the catch into the body while still moving; one frame of 'catch' made
      // the recorded catch-in-stride clip disappear before the hands reached the ball.
      if (b.act !== 'catch' || t - b.actAt > (m ? 0.1 : 0.24)) act(b, m ? (m.kind === 'juke' ? 'juke' : m.kind === 'spin' ? 'spin' : m.kind === 'stiff' ? 'stiff' : 'truck') : 'carry', t);
      move(b, dt);
      continue;
    }
    if (b.side === 'O') {
      offense(p, b, dt, pull);
      continue;
    }
    defense(p, b, dt, seen, seenVel, control?.id === b.id ? control : undefined);
    if (p.end) return;
  }

  // Real engaged bodies keep separate feet. Leverage and weight determine who gives ground;
  // small fixed-step corrections cannot turn a distant blocking timer into ghost contact.
  if (p.phase === 'run')
    for (const d of p.bodies) {
      if (d.side !== 'D' || t >= d.heldUntil || t < d.stunUntil) continue;
      const o = engagedWith(p, d);
      if (!o) continue;
      const dx = d.x - o.x,
        dy = d.y - o.y,
        dd = Math.hypot(dx, dy);
      if (dd > 0.001 && dd < 0.95) {
        const shift = Math.min(0.95 - dd, dt * 2.5),
          leverage = clamp(0.5 + (o.p.wt - d.p.wt) / 600 + ((o.p.a.STR ?? 70) - (d.p.a.STR ?? 70)) / 200 + (rt(o.p.a.RBK) - rt(d.p.a.BSH)) * 0.15, 0.3, 0.7);
        d.x += (dx / dd) * shift * leverage;
        d.y += (dy / dd) * shift * leverage;
        o.x -= (dx / dd) * shift * (1 - leverage);
        o.y -= (dy / dd) * shift * (1 - leverage);
      }
    }
  // the quarterback the stick took past the line of scrimmage is a runner now (no button needed)
  if (p.phase === 'drop' && p.call === 'pass' && p.carrier === qb && p.spot && qb.y > p.los) scramble(p);
  // Drifting out with the ball is a loss, including a safety at your own goal.
  if (p.phase === 'drop' && p.call === 'pass' && p.carrier === qb &&
    (qb.x < 0.2 || qb.x > FIELD_W - 0.2 || qb.y <= -10)) endPlay(p, 'out', qb, 'OUT OF BOUNDS');
  if (p.phase === 'run' && carrier && p.down && t >= p.down.until && carrier.y < 100) endPlay(p, 'tackle', carrier, p.down.kind === 'slide' ? 'QB SLIDES' : 'DIVES FORWARD');
  if (p.phase === 'run' && carrier) {
    if (carrier.y >= 100) endPlay(p, 'td', carrier, 'TOUCHDOWN');
    else if (carrier.y <= -10) endPlay(p, 'out', carrier, 'OUT OF END ZONE');
    else if (carrier.x < 0.2 || carrier.x > FIELD_W - 0.2) endPlay(p, 'out', carrier, 'OUT OF BOUNDS');
  }
  if (p.phase === 'air' && p.ball) {
    const swat = control?.swat ? control.id : undefined;
    if (t >= p.ball.t1) arrive(p, swat);
    else playPassingLane(p, dt, swat);
  }
  if (!p.end && t > 22) endPlay(p, 'tackle', p.carrier ?? qb, 'DOWN');
  void r;
}

/** The assigned second-level fit, shared with the carrier's read of an imminent block. */
export function climbTarget(p: Play, b: Body) {
  if (p.call !== 'run') return null;
  if (b.slot === 'C') return 'MLB';
  if (b.slot === 'TE') return 'SLB';
  if (!p.option) return null;
  return b.slot === 'X' ? 'CB1' : b.slot === 'SL' ? 'SS' : b.slot === 'LT' ? 'WLB' : null;
}

function offense(p: Play, b: Body, dt: number, pull: Pt | null) {
  const t = p.t;
  const qb = p.qb;
  if (b === qb) {
    if (p.call === 'pass' && p.carrier === qb && p.evade && t - p.evade.at < EVADE_STEP) {
      const { x, y } = p.evade.dir;
      steerTo(qb, qb.x + x * 2, qb.y + y * 2, lerp(5.9, 8.8, rt(qb.p.a.AGI, 40, 99)), dt, 48);
      p.spot = { x: qb.x + qb.vx * dt, y: qb.y + qb.vy * dt };
      act(qb, 'juke', t);
    } else if (p.call === 'pass' && p.carrier === qb && pull) {
      // the stick moves him in the pocket (nfl-2): slide, step up, roll out, by his agility
      // live from the first step (a thumb already on the stick at the snap counts), but until he's
      // at his drop depth he keeps backpedalling: the stick can drift him, not bring him forward
      const sp = pocketSpeed(qb.p);
      const dropping = t < DROP_TIME && qb.y > p.los - DROP_DEPTH + 0.2;
      const dvx = pull.x * sp - qb.vx,
        dvy = (dropping ? Math.min(pull.y * sp, DROP_BACK) : pull.y * sp) - qb.vy;
      const delta = Math.hypot(dvx, dvy);
      const amount = Math.min(1, (lerp(14, 22, rt(qb.p.a.ACC, 40, 99)) * dt) / Math.max(0.001, delta));
      qb.vx += dvx * amount;
      qb.vy += dvy * amount;
      p.spot = { x: qb.x + qb.vx * dt, y: qb.y + qb.vy * dt };
      act(qb, dropping ? 'backpedal' : Math.hypot(qb.vx, qb.vy) > 1 ? 'run' : 'stance', t);
    } else if (p.call === 'pass' && p.carrier === qb) {
      // the drop (backpedalling), then he sets; once the stick has moved him he holds where it left him
      if (p.spot) steerTo(qb, p.spot.x, p.spot.y, 3, dt);
      else steerTo(qb, p.bx, p.los - DROP_DEPTH, 3, dt);
      act(qb, !p.spot && t < DROP_TIME && qb.y > p.los - DROP_DEPTH + 0.2 ? 'backpedal' : 'stance', t);
    } else if (p.phase === 'run' || p.spot) steerTo(qb, qb.x, qb.y, 0, dt);
    move(b, dt);
    return;
  }
  if (b === p.rb && p.option?.keep && p.phase === 'run' && t - (p.carrierAt ?? 0) < 0.4) {
    // Sell the give through the line before looking for a block.
    steerTo(b, p.hole, p.los + 1, speedOf(b.p) * 0.82, dt);
    act(b, 'run', t);
    move(b, dt);
    return;
  }
  if (b.job === 'block' || (p.phase === 'run' && b !== p.carrier && b.job !== 'handoff')) {
    // linemen (and, once someone's running, everyone) block the nearest defender in front; on a run
    // the center climbs to the middle linebacker and the tight end takes the strong-side one
    const climbTo = climbTarget(p, b);
    const perimeter = climbTo && b.slot !== 'C' && b.slot !== 'TE';
    const climb = climbTo ? p.bodies.find((d) => d.slot === climbTo && t >= d.stunUntil) : undefined;
    const line = isLine(b);
    const passPro = line && p.call === 'pass' && p.phase !== 'run';
    // A tackle giving ground in pass protection can't also chase a
    // linebacker. The center stays home inside the pocket to help.
    if (passPro) {
      const man = p.bodies.find((d) => d.mark === b.id && d.job === 'rush' && t < d.winAt);
      if (man || b.slot === 'C') {
        if (man) {
          const tackle = b.slot === 'LT' || b.slot === 'RT';
          const inside = Math.sign(p.bx - man.x);
          steerTo(b, man.x + inside * (tackle ? 0.86 : 0.2), man.y - (tackle ? 0.8 : 1.06), tackle ? 4.3 : 2.6, dt);
        } else steerTo(b, p.bx, p.los - 1.7, 2, dt);
        act(b, 'block', t);
        move(b, dt);
        return;
      }
    }
    // Keep each tackle/guard on the front defender he was assigned at the snap. Nearest-man
    // selection let both guards chase one DT while another defender escaped untouched.
    const assigned = t < b.heldUntil ? p.bodies.find((d) => d.blocker === b.id && t < d.heldUntil && t >= d.stunUntil) : undefined;
    let target = assigned ?? climb;
    if (!target) {
      let best = Infinity;
      for (const d of p.bodies) {
        if (d.side !== 'D' || t < d.stunUntil || d.y <= b.y - 2.5) continue;
        if (d.id === p.option?.edge && t < OPTION_EXCHANGE + 0.27) continue;
        const gap = (d.x - b.x) ** 2 + (d.y - b.y) ** 2;
        if (gap < best) {
          best = gap;
          target = d;
        }
      }
    }
    if (target) {
      const d = dist(target, b);
      if (d < 1.3 && target.heldUntil < t && b.heldUntil < t && (p.call === 'run' || p.phase === 'run' || !line)) {
        // engaged: held a while by his run blocking (a lineman far longer than a receiver)
        // A true fullback can secure a second-level block after a catch.
        // Other backs and receivers keep the light, short chip block.
        const lead = b.slot === 'RB' && b.p.a.RBK != null && b.p.a.IBL != null;
        const blk = line || b.slot === 'TE' || lead ? rt(b.p.a.RBK) : 0.15;
        const stopper = on(target, 'run-stopper');
        const shed = rt(target.p.a.BSH) + (stopper ? 0.2 : 0);
        const grader = (line || b.slot === 'TE') && on(b, 'road-grader');
        const hold = Math.max(0.25, (b.slot === 'TE' ? 1.15 + blk * 1.2 - shed * 0.65 : 0.9 + blk * 1.1 - shed * 0.8) * (line || b.slot === 'TE' ? 1 : lead ? 0.69 + rt(b.p.a.IBL) * 0.18 : 0.5) + p.rand() * 0.3 + (grader ? 0.25 : 0));
        if (stopper) used(p, target, 'run-stopper');
        if (grader) used(p, b, 'road-grader');
        target.heldUntil = t + hold;
        target.blocker = b.id;
        b.heldUntil = t + hold + 1.2;
        // Pads meet. Remove closing speed along the line of contact
        // before they run through one another. A stronger, heavier lead
        // blocker absorbs less of the impact and can carry it upfield.
        const nx = (target.x - b.x) / Math.max(0.01, d);
        const ny = (target.y - b.y) / Math.max(0.01, d);
        const closing = (b.vx - target.vx) * nx + (b.vy - target.vy) * ny;
        if (closing > 0) {
          const mass = b.p.wt / Math.max(1, b.p.wt + target.p.wt);
          const share = clamp(mass + (rt(b.p.a.IBL) - shed) * 0.16, 0.33, 0.7);
          target.vx += nx * closing * share;
          target.vy += ny * closing * share;
          b.vx -= nx * closing * (1 - share);
          b.vy -= ny * closing * (1 - share);
          // A square fit can also stop the linebacker sliding along the
          // pads. A receiver's glancing chip barely redirects him.
          const grip = (line || lead || b.slot === 'TE' ? 0.62 : 0.14) * clamp(1 + (blk - shed) * 0.48, 0.6, 1.3);
          const slip = ((target.vy - b.vy) * nx - (target.vx - b.vx) * ny) * grip;
          target.vx += ny * slip * share;
          target.vy -= nx * slip * share;
          b.vx -= ny * slip * (1 - share);
          b.vy += nx * slip * (1 - share);
        }
        // a pancake: a good impact blocker more often (no cliff at 85)
        if (line && p.rand() < 0.12 * rt(b.p.a.IBL, 70, 99)) {
          target.stunUntil = t + 0.8;
          p.events.push('pancake');
        }
      }
      if (passPro) steerTo(b, target.x, target.y, 2.5, dt);
      else {
        // Climbing to a linebacker, cut him off on the play side first.
        // Chasing his current position leaves a slow center behind the play.
        const gap = perimeter ? keeperLane(p) : p.hole;
        const shoulder = !assigned && climb
          ? clamp((gap - target.x) * 0.42 + target.vx * 0.16, -1.7, 1.7)
          : assigned && p.call === 'run' && line ? Math.sign(p.hole - target.x) * 0.34 : 0;
        steerTo(b, target.x + shoulder, target.y - 0.64, speedOf(b.p) * 0.8, dt);
      }
    } else steerTo(b, b.x, b.y + 1, 3, dt);
    act(b, 'block', t);
    move(b, dt);
    return;
  }
  if (b.job === 'handoff') {
    move(b, dt);
    return;
  }
  // receivers: run the route; pressed at the line, a good release gets off clean
  const next = b.route[0];
  const pressed = p.bodies.find((d) => d.side === 'D' && d.mark === b.id && dist(d, b) < 1.6 && t < 1.2);
  const jam = pressed ? lerp(0.55, 0.95, rt(b.p.a.REL) - rt(pressed.p.a.PRS) * 0.6 + 0.5) : 1;
  if (b.job === 'track' && p.ball) {
    // he runs to where the throw was meant to go and reads the ball itself only late in its flight
    // (a sharper receiver sooner): an off-target throw makes him adjust, reach, or miss it. (He used
    // to run straight to where it would land, so a passer's accuracy never showed.)
    const k = (t - p.ball.t0) / Math.max(0.05, p.ball.t1 - p.ball.t0);
    const reads = k > lerp(0.62, 0.42, rt(b.p.a.CTH, 50, 99)) || !p.aim;
    const goal = reads ? p.ball.to : p.aim!;
    const left = Math.max(0.05, p.ball.t1 - t);
    const d = dist(b, goal);
    steerTo(b, goal.x, goal.y, Math.min(speedOf(b.p), Math.max(d / left, speedOf(b.p) * 0.6)), dt, 20);
  } else if (next) {
    steerTo(b, next.x, next.y, speedOf(b.p) * jam, dt, lerp(13, 22, rt(b.p.a.RTE)));
    if (dist(b, next) < 0.8 && (b.route.length > 1 || !b.sit)) {
      if (b.route.length > 1) breakRoute(p, b);
      const prev = b.route.shift()!;
      if (!b.route.length && !b.sit) {
        const dx = prev.x - b.x;
        const dy = prev.y - b.y;
        const l = Math.hypot(b.vx, b.vy) || 1;
        b.route.push({ x: clamp(b.x + (b.vx / l) * 30 + dx, 1.5, FIELD_W - 1.5), y: b.y + (b.vy / l) * 30 + dy });
      }
    }
  } else steerTo(b, b.x, b.y, 0, dt);
  act(b, Math.hypot(b.vx, b.vy) > 1 ? 'run' : 'stance', t);
  move(b, dt);
}

/**
 * A receiver breaks off his stem: his route running and agility against his man's coverage and
 * agility. Win it and his man reacts six frames late and runs at 80% for a quarter second.
 */
export function routeWinChance(o: FbPlayer, d: FbPlayer): number {
  return clamp(0.5 + ((o.a.RTE ?? 60) - (d.a.MCV ?? 60)) / 60 + ((o.a.AGI ?? 70) - (d.a.AGI ?? 70)) / 150, 0.1, 0.9);
}
function breakRoute(p: Play, b: Body) {
  const d = p.bodies.find((x) => x.side === 'D' && x.job === 'man' && x.mark === b.id && dist(x, b) < 6);
  if (!d || p.phase !== 'drop') return;
  if (p.rand() < routeWinChance(b.p, d.p)) {
    d.brokenUntil = p.t + 0.25;
    p.events.push('route-win:' + b.id);
  }
}

/**
 * A block can turn the front toward a sideline, open a vertical crease or
 * give ground. Explicit assignments keep the right guard sealing opposite
 * shoulders on Inside Zone and Power, including after a pre-snap flip.
 */
function runBlock(p: Play, d: Body, o: Body, dt: number) {
  const outside = (d.slot === 'RDT' && (p.run === 'inside' || p.run === 'option')) || (d.slot === 'RE' && p.run !== 'outside');
  const side = (p.direction ?? 1) * (outside ? 1 : -1);
  const rating = rt(o.p.a.RBK) - rt(d.p.a.BSH);
  const force = rt(o.p.a.STR) - rt(d.p.a.STR) + (o.p.wt - d.p.wt) / 340;
  const leverage = clamp((d.x - o.x) * side, -0.9, 0.9);
  const advantage = clamp(rating * 0.82 + force * 0.64 + leverage * 0.25, -1, 1);
  const push = 1.05 + 0.57 * advantage;
  const drive = 0.24 + 1.24 * advantage;
  steerTo(d, d.x + side * push, d.y + drive, Math.hypot(push, drive), dt, 9);
}

/** A committed dive travels the same distance and can miss like any AI dive.
 * With no stick, aim at the current stride. A deliberate stick can lead a cut. */
function launchTackle(p: Play, b: Body, c: Body, input: Pt | null) {
  const dx = c.x - b.x + c.vx * 0.13;
  const dy = c.y - b.y + c.vy * 0.13;
  const gap = Math.max(0.1, Math.hypot(dx, dy));
  const x = dx / gap + (input?.x ?? 0) * 0.64;
  const y = dy / gap + (input?.y ?? 0) * 0.64;
  const scale = diveSpeed(b) / Math.max(0.1, Math.hypot(x, y));
  b.windAt = Infinity;
  b.diveAt = p.t;
  b.dive = { vx: x * scale, vy: y * scale, until: p.t + 0.35 };
  act(b, 'tackle', p.t);
  p.events.push('dive');
}

/** Apply the same throttle, plant and turn response to either side of the ball.
 * A free blitzer has to find a gap, and cannot clip through the protection. */
function defendStick(p: Play, b: Body, dt: number, sp: number, stick: Pt, swat: boolean) {
  const length = Math.hypot(stick.x, stick.y);
  b.windAt = Infinity;
  runStep(p, b, stick, Number.isFinite(length) ? Math.min(1, length) : 0, sp, dt);
  move(b, dt);
  b.x = clamp(b.x, 0.1, FIELD_W - 0.1);
  b.y = clamp(b.y, -10, 110);
  act(b, swat ? 'catch' : b.vy > 1 && p.phase === 'drop' ? 'backpedal' : 'run', p.t);
  if (p.phase === 'drop' && p.call === 'pass' && p.carrier === p.qb) {
    for (const o of p.bodies) {
      if (!isLine(o) || o.side !== 'O') continue;
      const d = dist(b, o);
      if (d >= 0.93) continue;
      const nx = d > 0.01 ? (b.x - o.x) / d : 0;
      const ny = d > 0.01 ? (b.y - o.y) / d : 1;
      const closing = Math.min(0, nx * b.vx + ny * b.vy);
      b.x += nx * (0.93 - d);
      b.y += ny * (0.93 - d);
      b.vx -= nx * closing;
      b.vy -= ny * closing;
      act(b, 'block', p.t);
    }
    if (dist(b, p.qb) < 0.8) {
      act(p.qb, 'down', p.t);
      act(b, 'tackle', p.t);
      endPlay(p, 'sack', p.qb, 'SACKED BY ' + b.p.tag);
    }
  } else if (p.phase === 'run' && p.carrier && dist(b, p.carrier) < 0.8) {
    tackle(p, b, p.carrier);
  }
}

function defense(p: Play, b: Body, dt: number, seen: (b: Body, by: Body) => Pt, seenVel: (b: Body, by: Body) => Pt, control?: DefenseInput) {
  const t = p.t;
  const qb = p.qb;
  const carrier = p.carrier;
  // A timer cannot pin a defender to an invisible blocker across the field.
  const blocker = engagedWith(p, b);
  if (!blocker && b.heldUntil > t) b.heldUntil = t;
  const held = !!blocker;
  const sp = speedOf(b.p) * (held ? 0.12 : 1) * (t < (b.brokenUntil ?? 0) ? 0.8 : 1);
  if (control && !held && !b.dive && !(b.job === 'rush' && p.call === 'pass' && p.phase === 'drop' && t < b.winAt)) {
    if (control.tackle && p.phase === 'run' && carrier && !p.down && dist(b, carrier) <= 5.2)
      launchTackle(p, b, carrier, control.steer);
    else if (control.steer) {
      defendStick(p, b, dt, sp, control.steer, control.swat);
      return;
    }
  }
  if (p.option?.edge === b.id && !held &&
    (p.phase === 'drop' || (p.phase === 'run' && t - (p.carrierAt ?? 0) < lerp(0.38, 0.17, rt(b.p.a.PRC)) - 0.06 * p.defIQ))) {
    // Play the inside give or keep outside leverage on the quarterback.
    // A strong pursuit read shortens the commitment but contact is live.
    const crash = p.option.crash;
    const x = p.bx - (crash ? 0.18 : 5.15) * (p.direction ?? 1);
    steerTo(b, x, p.los - (crash ? 2.62 : 2.95), sp * 0.9, dt, 17);
    act(b, 'rush', t);
    move(b, dt);
    if (p.phase === 'run' && carrier && dist(b, carrier) < 0.8) tackle(p, b, carrier);
    return;
  }
  // Before the exchange, read the run keys rather than following the back into the mesh as if
  // he were a pass route. The existing PRC/difficulty reaction window still determines the read.
  if (p.call === 'run' && p.phase === 'drop' && b.job !== 'rush' && t < b.readUntil) {
    steerTo(b, b.misread ? b.x - (p.hole - b.x) * 0.25 : b.x, b.y + 0.5, sp * 0.25, dt);
    act(b, 'backpedal', t);
    move(b, dt);
    return;
  }
  if (p.phase === 'run' && carrier) {
    if (held) {
      // locked up with a blocker (a wind-up he'd started is off): on a run the line drives him off
      // the ball and away from the hole; otherwise he fights to get off it toward the ball
      b.windAt = Infinity;
      if (p.call === 'run' && b.job === 'rush' && b.mark === blocker.id) runBlock(p, b, blocker, dt);
      else steerTo(b, carrier.x, carrier.y, sp, dt);
      act(b, 'block', t);
      move(b, dt);
      return;
    }
    if (b.dive) {
      // in the air, committed to where he aimed it
      if (t < b.dive.until) {
        b.vx = b.dive.vx;
        b.vy = b.dive.vy;
        move(b, dt);
        if (dist(b, carrier) < 1.0 + 0.4 * rt(b.p.a.TAK, 40, 99)) tackle(p, b, carrier);
        return;
      }
      // he dove at air: on the turf (faked out by a move timed against his dive, or just missed)
      const m = p.move;
      const faked = m && (m.kind === 'juke' || m.kind === 'spin') && m.at >= b.diveAt - FAKE && m.at <= b.diveAt + 0.15;
      b.dive = null;
      b.stunUntil = t + 0.75;
      b.vx *= 0.3;
      b.vy *= 0.3;
      act(b, 'down', t);
      p.events.push(faked ? 'beat:' + m.kind : 'whiff');
      move(b, dt);
      return;
    }
    // everyone to the runner (a linebacker reads his keys first, shading to the hole): where he is,
    // led by the way he was heading a beat ago
    if (t < b.readUntil) {
      if (b.slot.endsWith('LB')) steerTo(b, b.misread ? b.x - (p.hole - b.x) * 0.6 : (b.x + p.hole) / 2, b.y, sp * (b.misread ? 0.45 : 0.3), dt);
      else steerTo(b, b.x, b.y + 1, sp * 0.3, dt);
      act(b, 'backpedal', t);
      move(b, dt);
      return;
    }
    // The back carries the fake for four tenths. A defender reading him
    // must see the QB pull away before changing pursuit. Strong readers
    // key the ball sooner. Anyone in contact can still make a tackle.
    const fake = p.option?.keep && p.option.edge !== b.id &&
      t - (p.carrierAt ?? 0) < lerp(0.55, 0.16, rt(b.p.a.PRC ?? b.p.a.AWR)) - 0.08 * p.defIQ;
    const key = fake ? p.rb : carrier;
    const v = seenVel(key, b);
    const rel = dist(b, carrier);
    // the last few yards of a pursuit: he finds a little more (by his pursuit), so a runner a step
    // faster than him is no longer gone for good (it was a pure race: a two-point edge in speed
    // turned every run into a touchdown or a stop); a clearly faster man still pulls away
    const closingBurst = rel < 5 ? 1.03 + 0.046 * rt(b.p.a.PUR ?? b.p.a.TAK, 45, 99) : 1;
    // A pursuer can see a running lane and a player's last stride. He cannot see
    // the next input. A defender closing from outside keeps leverage over the edge.
    const read = seen(key, b);
    const angle = clamp(0.42 - 0.2 * rt(b.p.a.PRC) - 0.09 * p.defIQ, 0.11, 0.55);
    const target = { x: lerp(key.x, read.x, angle), y: lerp(key.y, read.y, angle * 0.5) };
    const intercept = pursuitTarget(b, target, v, sp * closingBurst);
    if (rel > 3 && Math.abs(b.x - target.x) > 2.5 && b.y > target.y && (b.slot === 'FS' || b.slot === 'SS' || b.slot.startsWith('CB'))) {
      const leverage = clamp((rel - 3) * 0.21, 0, 1);
      intercept.x += Math.sign(b.x - target.x) * leverage * 0.46;
      intercept.y += leverage * (0.55 + 0.31 * rt(b.p.a.PUR));
    }
    const winding = b.windAt < Infinity;
    // A stand-up edge player can turn a sweep or tucked QB back inside.
    // Wait for the read and an actual lateral stride. Once he commits to
    // outside leverage, a quick cut underneath can put him on the wrong hip.
    let plant = 18;
    if (!winding && !p.down && b.slot.endsWith('LB') && on(b, 'edge-threat') &&
        (carrier === qb || p.call === 'run') && target.y < p.los + 2 && rel > 2 && rel < 11) {
      const side = Math.sign(target.x - p.bx);
      const stretch = Math.abs(target.x - p.bx);
      const escaping = side * v.x > 1.5 || (carrier === qb && stretch >= BOX_HALF && v.y > 1.5);
      if (stretch >= 1.5 && escaping && b.y > target.y && (b.x - p.bx) * side >= -1) {
        const rush = rt(Math.max(b.p.a.FMV ?? 0, b.p.a.PMV ?? 0));
        const width = clamp((rel - 2) / 4, 0, 1) * lerp(0.55, 1.1, rush);
        intercept.x = clamp(intercept.x + side * width, 0.2, FIELD_W - 0.2);
        plant += lerp(3, 8, rush);
        used(p, b, 'edge-threat');
      }
    }
    steerTo(b, intercept.x, intercept.y, sp * closingBurst * (winding ? 0.85 : 1), dt, plant);
    const closing = ((carrier.x - b.x) * (b.vx - carrier.vx) + (carrier.y - b.y) * (b.vy - carrier.vy)) / Math.max(0.3, rel);
    if (!winding) {
      // close and closing: he gathers to dive (the runner can see it)
      if (rel < WIND_R && closing > 1.5 && t > b.stunUntil) {
        b.windAt = t;
        act(b, 'windup', t);
      } else act(b, 'run', t);
    } else if (rel > WIND_R + 2.5) {
      b.windAt = Infinity;
      act(b, 'run', t);
    } else if (t >= b.windAt + windupOf(b)) {
      // he dives at where the runner's going; fooled by a juke that's just begun, at where he was going
      b.windAt = Infinity;
      const m = p.move && p.move.kind === 'juke' && t - p.move.at < FAKE ? p.move : null;
      const lead = m ? { x: m.x + m.vx * (t - m.at + 0.2), y: m.y + m.vy * (t - m.at + 0.2) }
        : { x: target.x + v.x * 0.18, y: target.y + v.y * 0.18 };
      const d = Math.max(0.3, dist(b, lead));
      const ds = diveSpeed(b);
      b.dive = { vx: ((lead.x - b.x) / d) * ds, vy: ((lead.y - b.y) / d) * ds, until: t + Math.min(0.42, d / ds + 0.1) };
      b.diveAt = t;
      act(b, 'tackle', t);
      p.events.push('dive');
    }
    move(b, dt);
    // run right into him: no dive needed
    // A trailing arm has less reach than a square wrap. Only test real contact.
    const reach = closing < 0 ? 0.68 : 0.8;
    if (dist(b, carrier) < reach && t > b.stunUntil) tackle(p, b, carrier);
    return;
  }
  if (p.phase === 'air' && p.ball && t >= b.breakAt) {
    steerTo(b, p.ball.to.x, p.ball.to.y, sp, dt, 22);
    act(b, 'run', t);
    move(b, dt);
    return;
  }
  if (b.job === 'rush') {
    // the pocket closes: he walks his man back toward the quarterback until he beats him, then he's
    // free; on a run he's tied up by the block
    const tx = p.carrier === qb ? qb.x : b.x;
    const ty = p.carrier === qb ? qb.y : b.y;
    // Backpedalling past the protection or drifting out past a tackle
    // exposes the edge. No additional roll and no free sack at a distance.
    const edge = b.slot === 'LE' || b.slot === 'RE';
    if (p.call === 'pass' && p.carrier === qb && edge && t < b.winAt) {
      const side = Math.sign(b.x - p.bx);
      if (qb.y < p.los - DROP_DEPTH - 2.25 || (qb.x - p.bx) * side > BOX_HALF) b.winAt = t;
    }
    const free = p.call === 'pass' ? t >= b.winAt : !held;
    if (free && p.call === 'pass' && p.carrier === qb) {
      const lead = pursuitTarget(b, qb, { x: qb.vx, y: qb.vy }, sp);
      steerTo(b, lead.x, lead.y, sp, dt, 16);
    } else if (free) steerTo(b, tx, ty, speedOf(b.p), dt);
    else if (p.call === 'pass' && p.carrier === qb) rushLane(p, b, dt);
    else if (p.call === 'run' && blocker && t > 0.2) runBlock(p, b, blocker, dt);
    else steerTo(b, b.x + clamp(tx - b.x, -0.3, 0.3), Math.max(p.los - 1.4, b.y - 0.4), 0.7, dt);
    act(b, free ? 'rush' : 'block', t);
    move(b, dt);
    if (p.carrier === qb && dist(b, qb) < 0.8 && p.phase === 'drop' && p.call === 'pass') {
      act(qb, 'down', t);
      act(b, 'tackle', t);
      endPlay(p, 'sack', qb, 'SACKED BY ' + b.p.tag);
      return;
    }
    return;
  }
  if (b.job === 'man') {
    const m = byId(p, b.mark);
    if (m) {
      // on top of the route, a beat late (less for a shutdown corner), a cushion so he isn't beaten deep
      const at = seen(m, b);
      const deep = at.y - p.los;
      const cover = rt(b.p.a.MCV, 45, 99);
      const burn = clamp((speedOf(m.p) - speedOf(b.p)) / 2.5, -0.5, 1);
      const threat = deep > 15 && on(m, 'deep-threat');
      if (threat) used(p, m, 'deep-threat');
      const cushion = Math.max(0.8, lerp(2.5, 1.5, cover) - 0.3 * p.defIQ) + (deep > 12 ? lerp(1.2, 0.6, cover) + burn * 0.8 : 0) - (threat ? 0.5 : 0);
      // Open the hips on a vertical stem before the receiver reaches the
      // cushion. This buys depth against a go but gives up room on a curl.
      const velocity = seenVel(m, b);
      const carry = Math.max(0, velocity.y - 2.5) * lerp(0.17, 0.38, cover);
      let ty = Math.max(at.y + cushion + carry, p.los + 0.5);
      // lined up off him: while he comes up the field the defender keeps his depth and backpedals,
      // never coming downhill into his man; when the route breaks, he drives on it
      if (velocity.y > 2.5 && b.y > ty) ty = Math.min(b.y, at.y + cushion + 7);
      steerTo(b, at.x + velocity.x * 0.18, ty, sp, dt, lerp(12, 19, cover) + 2 * p.defIQ);
    }
    act(b, 'backpedal', t);
    move(b, dt);
    return;
  }
  if (b.job === 'zone' && b.zone) {
    // drop to the landmark, then sit on the nearest receiver who comes into the zone; a deep third
    // carries the deepest man in his third as far as he goes (nobody gets behind him)
    const z = b.zone;
    const read = clamp(rt(b.p.a.ZCV, 45, 99) + 0.15 * p.defIQ, 0, 1);
    const deep = z.y - p.los >= 15;
    let threat: Body | undefined;
    let best = Infinity;
    for (const o of p.bodies) {
      if (o.side !== 'O' || o === qb || isLine(o)) continue;
      // The middle safety must keep his leverage between the seams. A
      // slightly deeper outside runner shouldn't pull him across the field.
      const lateral = Math.abs(o.x - z.x);
      const cost = deep ? lateral * 0.3 - o.y : dist(o, z);
      if (cost < best && (deep ? lateral < 10 && o.y > z.y - 10 : cost < 9)) {
        threat = o;
        best = cost;
      }
    }
    if (threat && t > 0.6) {
      const at = seen(threat, b);
      if (deep) {
        const v = seenVel(threat, b);
        const depth = at.y + 2 + Math.max(0, v.y - 1) * lerp(0.21, 0.37, read);
        steerTo(b, lerp(z.x, at.x + v.x * 0.15, 0.55 + 0.3 * read), Math.max(depth, z.y - 2), sp, dt, 17);
      }
      else steerTo(b, (at.x + z.x) / 2 + (at.x - z.x) * (0.1 + read * 0.25), Math.max(at.y + lerp(2.3, 1.5, read), p.los + 1), sp, dt);
    } else steerTo(b, z.x, z.y, sp * 0.85, dt);
    act(b, 'backpedal', t);
    move(b, dt);
    return;
  }
  if (b.job === 'spy') {
    const m = byId(p, b.mark);
    if (m && m.y > p.los - 1) {
      const at = seen(m, b);
      steerTo(b, at.x, at.y + 1, sp, dt);
    } else steerTo(b, qb.x + (p.bx - qb.x) * 0.5, p.los + 4.5, sp * 0.5, dt);
    act(b, 'backpedal', t);
    move(b, dt);
    return;
  }
  move(b, dt);
}

/** a tackler starts his wind-up this close to the runner (yards) */
const WIND_R = 2.6;
/** a juke this soon before a tackler leaves his feet (seconds) fakes him out */
const FAKE = 0.3;

function tackle(p: Play, d: Body, c: Body) {
  if (p.down) {
    // he gave himself up: down by contact, nothing to roll
    d.windAt = Infinity;
    d.dive = null;
    act(d, 'tackle', p.t);
    endPlay(p, 'tackle', c, p.down.kind === 'slide' ? 'QB SLIDES' : 'DOWN BY CONTACT');
    return;
  }
  const r = p.rand;
  const m = p.move && p.t < p.move.until + 0.15 ? p.move : null;
  d.windAt = Infinity;
  d.dive = null;
  const help = p.bodies.some((o) => o !== d && o.side === 'D' && p.t >= o.stunUntil && dist(o, c) < 1.6 && !engagedWith(p, o));
  const tak = rt(d.p.a.TAK, 40, 99);
  const btk = rt(c.p.a.BTK, 40, 99);
  // How much of the relative speed actually closes the gap? A grazing
  // arm tackle has less purchase than a wrap with both shoulders square.
  const dx = c.x - d.x;
  const dy = c.y - d.y;
  const gap = Math.max(0.01, Math.hypot(dx, dy));
  const vx = d.vx - c.vx;
  const vy = d.vy - c.vy;
  const closing = (vx * dx + vy * dy) / gap;
  const square = clamp(closing / Math.max(3, Math.hypot(vx, vy)), 0, 1);
  // Single arm reaching across a moving runner's hip. The runner must
  // actually clear the defender's shoulder before contact. A second wrap
  // cancels the advantage. No extra tackle roll or input prediction.
  const escape = m?.drive && !help && p.t < m.until
    ? clamp(m.dir * dx * 2 / gap, 0, 1) * clamp(m.dir * c.vx / 2, 0, 1) * clamp((p.t - m.at) / 0.11, 0, 1) * m.drive
    : 0;
  let pt = 0.9 + 0.16 * tak - 0.2 * btk + (help ? 0.2 : 0) + 0.03 * p.defIQ + (square - 0.72) * 0.11;
  if (m) {
    const timed = m.at >= d.diveAt - FAKE && m.at <= d.diveAt + 0.15;
    const at = p.t <= m.until;
    let cut = moveEdge(m.kind, c, d) * m.eff;
    // timed against his dive (a juke or a spin as he leaves his feet) he grabs at air; a stiff arm
    // or a truck works at contact, the moment he arrives
    if ((m.kind === 'juke' || m.kind === 'spin') && timed) cut += (m.kind === 'juke' ? 0.32 : 0.2) * m.eff;
    if (m.kind === 'stiff' && at) cut += (0.25 - 0.1 * square) * m.eff;
    if (m.kind === 'truck' && at) {
      // Lowering a shoulder requires a run-up toward the tackler. A
      // stationary back or one running away can't deliver a full truck.
      const momentum = clamp(-(c.vx * dx + c.vy * dy) / (gap * 7), 0, 1);
      cut += (0.03 + 0.2 * momentum) * m.eff;
    }
    if (m.kind === 'juke' && on(c, 'juke-box')) {
      cut *= 1.15;
      used(p, c, 'juke-box');
    }
    if (m.kind === 'truck' && on(c, 'truck-stick')) {
      cut += 0.12 * m.eff;
      used(p, c, 'truck-stick');
    }
    if (m.gather && cut > 0) {
      // A swipe without time to plant cannot deliver a full juke on frame
      // one. Cutting into the defender's arms still gives him a good wrap.
      const plant = clamp((p.t - m.at) / 0.09, 0, 1);
      const into = clamp(-m.dir * dx / gap * 1.5, 0, 1);
      cut *= lerp(0.5, 1, plant) * (1 - into * 0.55);
    }
    pt -= cut + escape * (m.kind === 'spin' ? 0.2 : 0.12) * (1.2 - 0.4 * square);
  }
  if (r() < clamp(pt, 0.15, 0.96)) {
    // a big hit can jar it loose (an Enforcer a point more often)
    const hit = rt(d.p.a.HIT, 50, 99);
    const enforcer = on(d, 'enforcer');
    if (r() < (0.012 + 0.02 * hit - 0.02 * rt(c.p.a.CAR, 50, 99) + (enforcer ? 0.01 : 0)) * (p.covered ? COVERED_FUMBLE : 1)) {
      if (enforcer) used(p, d, 'enforcer');
      // the ball's loose: who falls on it is close to a coin flip (the offense keeps about 45% of
      // its fumbles), so a jarring hit isn't always a turnover (Claude 2026-11-01; it always was)
      if (r() < 0.45) {
        act(c, 'down', p.t);
        act(d, 'tackle', p.t);
        p.events.push('fumble-kept');
        endPlay(p, 'tackle', c, 'FUMBLE! ' + c.p.tag + ' FALLS ON IT');
        return;
      }
      endPlay(p, 'fumble', c, 'FUMBLE! ' + d.p.tag + ' FORCES IT');
      return;
    }
    // a big hit: a hard hitter arriving fast drives the runner back (the screen shows it in slow
    // motion). Smooth in HIT (it was off below 77, then jumped); an Enforcer can always land one.
    const big = closing > (enforcer ? 6 : 7.5) && r() < Math.max(0.3 * hit, enforcer ? 0.3 : 0);
    if (big && enforcer) used(p, d, 'enforcer');
    if (big) {
      const k = 4.5 / Math.max(0.1, Math.hypot(d.vx, d.vy));
      c.vx = d.vx * k;
      c.vy = d.vy * k;
      p.events.push('bighit');
    } else {
      c.vx *= 0.3;
      c.vy *= 0.3;
    }
    act(c, 'down', p.t);
    act(d, 'tackle', p.t);
    endPlay(p, 'tackle', c, big ? 'BIG HIT BY ' + d.p.tag : 'TACKLED');
    return;
  }
  // broken: the runner goes on. Juked, the tackler dives at air; trucked or stiff-armed, he's knocked
  // onto his back; otherwise he just goes down
  d.stunUntil = p.t + (m?.kind === 'juke' ? 1.1 : 0.9);
  if (m?.kind === 'juke') {
    // he keeps his momentum into the dive, past where the runner was
    d.vx *= 0.9;
    d.vy *= 0.9;
    act(d, 'tackle', p.t);
  } else if (m?.kind === 'truck' || m?.kind === 'stiff') {
    const dx = d.x - c.x;
    const dy = d.y - c.y;
    const l = Math.max(0.1, Math.hypot(dx, dy));
    d.vx = (dx / l) * 3.2;
    d.vy = (dy / l) * 3.2;
    act(d, 'down', p.t);
  } else {
    d.vx = 0;
    d.vy = 0;
    act(d, 'down', p.t);
  }
  p.slowUntil = p.t + (m?.kind === 'truck' ? 0.2 : 0.3 - 0.22 * escape);
  p.events.push(m ? 'beat:' + m.kind : 'break');
}

/**
 * How much a move takes off a tackler's chance (before stamina, repeats and timing): the runner's
 * move rating against what beats it. A juke beats pursuit, a spin the tackle; a stiff arm is the
 * stiff-arm rating with strength against tackling and strength; a truck is trucking with strength
 * and the weight he carries into the man against hit power and strength. (Before, a truck was
 * judged against the better of TAK and HIT and got no timing bonus, so the AI and the numbers both
 * steered every runner to the juke whatever his ratings.)
 */
export function moveEdge(kind: Move, c: Body, d: Body): number {
  const ca = c.p.a,
    da = d.p.a;
  const str = (a: Record<string, number>) => a.STR ?? 70;
  let v: number, vs: number;
  if (kind === 'juke') {
    v = ca.JKM ?? 50;
    vs = da.PUR ?? da.TAK ?? 60;
  } else if (kind === 'spin') {
    v = ca.SPM ?? 45;
    vs = da.TAK ?? 60;
  } else if (kind === 'stiff') {
    v = 0.7 * (ca.SFA ?? 45) + 0.3 * str(ca);
    vs = 0.7 * (da.TAK ?? 60) + 0.3 * str(da);
  } else {
    v = 0.7 * (ca.TRK ?? 45) + 0.3 * str(ca) + (c.p.wt - d.p.wt) / 8;
    vs = 0.7 * Math.max(da.TAK ?? 60, da.HIT ?? 60) + 0.3 * str(da);
  }
  return 0.18 + (rt(v, 40, 99) - rt(vs, 40, 99)) * 0.45;
}

/** A defender can touch the actual ball's swept path only after reading the throw, and within
 * arm/jump reach. High lobs clear underneath defenders; each player attempts once per pass. */
function playPassingLane(p: Play, dt: number, swat?: number) {
  const ball = p.ball!;
  if (ball.away) return;
  const k = clamp((p.t - ball.t0) / (ball.t1 - ball.t0), 0, 1);
  if (k < 0.12 || k > 0.92) return; // catch-point battles are resolved by arrive()
  const at = ballNow(p)!;
  const before = clamp((p.t - dt - ball.t0) / (ball.t1 - ball.t0), 0, 1);
  const old = { x: ball.from.x + (ball.to.x - ball.from.x) * before, y: ball.from.y + (ball.to.y - ball.from.y) * before };
  const dx = at.x - old.x,
    dy = at.y - old.y,
    length2 = dx * dx + dy * dy;
  for (const b of p.bodies.filter((b) => b.side === 'D').sort((a, b) => dist(a, at) - dist(b, at))) {
    const hand = b.id === swat && !engagedWith(p, b);
    if ((!hand && p.t < b.breakAt) || p.t < b.stunUntil || ball.tried?.includes(b.id)) continue;
    const u = clamp(((b.x - old.x) * dx + (b.y - old.y) * dy) / Math.max(0.001, length2), 0, 1);
    const near = Math.hypot(b.x - old.x - dx * u, b.y - old.y - dy * u);
    const reach = 0.65 + rt(b.p.a.MCV ?? b.p.a.ZCV, 40, 99) * 0.4 + Math.max(0, b.p.ht - 72) * 0.02;
    const height = 2.35 + Math.max(0, b.p.ht - 72) * 0.025 + rt(b.p.a.AGI, 40, 99) * 0.5;
    if (near > reach + (hand ? 0.2 : 0) || at.h > height + (hand ? 0.15 : 0)) continue;
    (ball.tried ??= []).push(b.id);
    act(b, 'catch', p.t);
    // a play on the ball in the lane: half recognition, half coverage
    const play = 0.28 + 0.36 * (0.5 * rt(b.p.a.PRC, 40, 99) + 0.5 * rt(b.p.a.ZCV ?? b.p.a.MCV, 40, 99)) + 0.07 * p.defIQ;
    if (p.rand() >= play + (hand ? 0.25 : 0)) continue;
    if (hand) {
      p.ball = null;
      p.events.push('user-swat');
      endPlay(p, 'incomplete', b, 'BATTED BY ' + b.p.tag);
      return;
    }
    const hawk = on(b, 'ballhawk');
    const picked = p.rand() < 0.18 + 0.3 * rt(b.p.a.CTH, 40, 99) + (hawk ? 0.15 : 0);
    if (hawk && picked) used(p, b, 'ballhawk');
    p.ball = null;
    p.events.push(picked ? 'lane-int' : 'pass-deflected');
    endPlay(p, picked ? 'int' : 'incomplete', b, (picked ? 'PICKED OFF BY ' : 'TIPPED BY ') + b.p.tag);
    return;
  }
}

function arrive(p: Play, swat?: number) {
  const ball = p.ball!;
  const r = p.rand;
  const at = ball.to;
  p.ball = null;
  if (ball.away) {
    endPlay(p, 'incomplete', at, 'THROWN AWAY');
    return;
  }
  if (at.x < 0 || at.x > FIELD_W || at.y > 110) {
    endPlay(p, 'incomplete', at, 'INCOMPLETE');
    return;
  }
  const eligible = p.bodies.filter((b) => b.side === 'O' && b !== p.qb && !isLine(b) && b.x >= 0 && b.x <= FIELD_W && b.y <= 110);
  // A player crossing in front of the intended receiver should not steal a tap
  // by being a few inches closer. A genuinely errant ball remains fair game.
  const tracking = eligible.find((b) => b.id === ball.target);
  const off = tracking && dist(tracking, at) <= 1.05 ? tracking : eligible.sort((a, b) => dist(a, at) - dist(b, at))[0];
  const def = p.bodies.filter((b) => b.side === 'D' && p.t >= b.stunUntil).sort((a, b) => dist(a, at) - dist(b, at))[0];
  const ro = off ? dist(off, at) : 99;
  const rd = def ? dist(def, at) : 99;
  const hands = rt(off?.p.a.CTH, 45, 99);
  // a high ball (a lob, or one riding high) is a spectacular catch: SPC adds reach
  const high = ball.type === 'lob' || ball.peak > 2.6;
  const reach = 1.2 + 0.45 * hands + (off ? (off.p.ht - 72) * 0.03 : 0) + (off && high ? 0.35 * rt(off.p.a.SPC, 45, 99) : 0);
  const dReach = 0.95 + 0.25 * rt(def?.p.a.CTH ?? def?.p.a.MCV, 40, 99);
  if (off && ro <= reach) {
    const secure = !!ball.secure && off === tracking;
    // reaching for it costs more the further it is from him
    let pc = 0.78 + 0.19 * hands - clamp((ro - 0.7) * 0.22, 0, 0.3);
    let pi = 0;
    // A hand play gives up the pick for extra reach. One window per pass,
    // no second swat after the ball already slipped through his hands.
    const hand = !!def && def.id === swat && !ball.tried?.includes(def.id) && !engagedWith(p, def);
    const contested = !!def && rd <= dReach + (hand ? 0.24 : 0);
    if (!contested && on(off, 'sure-hands')) {
      pc = Math.max(pc, 0.96);
      used(p, off, 'sure-hands');
    }
    if (def && contested) {
      // contested: the receiver's catch in traffic against the defender's coverage and hands
      // A stationary catch with the DB at arm's length is different from
      // a stride-for-stride battle where he can rake down on the hands.
      const edge = clamp((rd - ro + 0.5) / 1.2, 0, 1);
      const cit = rt(off.p.a.CIT, 45, 99);
      const db = rt(def.p.a.MCV ?? def.p.a.ZCV, 45, 99);
      pc = lerp(0.25, 0.85, edge) * (0.7 + 0.4 * cit) - 0.12 * db;
      const running = clamp((Math.hypot(off.vx, off.vy) - 3) / 5, 0, 1);
      pc -= running * edge * (0.09 + 0.13 * db - 0.07 * cit);
      if (at.y >= 80 && on(off, 'red-zone')) {
        pc += 0.15;
        used(p, off, 'red-zone');
      }
      const hawk = on(def, 'ballhawk') ? 0.15 : 0;
      pi = (rd < ro - 0.2 ? 0.05 + 0.15 * rt(def.p.a.CTH, 40, 99) : 0.01 + 0.03 * rt(def.p.a.CTH, 40, 99)) + hawk * (rd < ro ? 1 : 0.3);
      if (hand) {
        act(def, 'catch', p.t);
        pi = 0;
        pc -= 0.12 + 0.1 * db;
      }
    } else if (def && rd < 2.1) {
      // The pass is beyond his reach. Only a defender actually arriving
      // at the receiver during the gather can jar it loose, never pick it.
      const dx = off.x - def.x;
      const dy = off.y - def.y;
      const vx = def.vx - off.vx;
      const vy = def.vy - off.vy;
      const hitAt = clamp((dx * vx + dy * vy) / Math.max(0.01, vx * vx + vy * vy), 0, 0.115);
      const separation = Math.hypot(dx - vx * hitAt, dy - vy * hitAt);
      if (separation < 1.02) {
        const force = clamp((Math.hypot(vx, vy) - 3) / 10, 0, 1);
        const contact = 0.1 + 0.11 * rt(def.p.a.HIT ?? def.p.a.TAK) + 0.1 * force - 0.09 * rt(off.p.a.CIT);
        pc -= contact * (secure ? 0.3 : 1);
      }
    }
    // Two hands and a low finish help secure a hit at the catch point. The
    // defender still owns his chance at an interception. No extra reach.
    if (secure) pc += contested ? 0.08 + 0.09 * rt(off.p.a.CIT) : 0.025 + 0.035 * hands;
    const roll = r();
    if (roll < pi) {
      if (def && on(def, 'ballhawk')) used(p, def, 'ballhawk');
      endPlay(p, 'int', at, 'PICKED OFF BY ' + (def?.p.tag ?? ''));
      return;
    }
    if (roll < pi + clamp(pc, 0.08, 0.97 - pi)) {
      p.carrier = off;
      p.carrierAt = p.t;
      off.job = 'carry';
      p.catcher = off;
      p.catchInfo = { ro, high, contested };
      p.caughtAt = { x: at.x, y: at.y };
      p.phase = 'run';
      const traffic = !!def && rd < 1.8,
        reaching = ro > 1;
      p.slowUntil = p.t + (traffic ? 0.3 : reaching ? 0.2 : 0.06);
      const momentum = traffic ? 0.55 : reaching ? 0.72 : 0.96;
      off.vx *= momentum;
      off.vy *= momentum;
      act(off, 'catch', p.t);
      p.events.push(secure ? 'catch-secure' : def && rd < 1.3 ? 'catch-contested' : 'catch');
      for (const b of p.bodies) if (b.side === 'D') b.job = 'pursue';
      if (off.y >= 100) endPlay(p, 'td', off, 'TOUCHDOWN');
      else if (secure) {
        off.vx *= 0.18;
        off.vy *= 0.18;
        act(off, 'down', p.t);
        endPlay(p, 'tackle', off, 'SECURE CATCH');
      } else if (ball.firstStep && off === tracking) startCatchMove(p, ball.firstStep);
      return;
    }
    if (hand && contested) p.events.push('user-swat');
    // a defender all over him on a ball down the field: now and then the flag comes out
    const dpi = def && rd < 1.3 && at.y - p.los >= 12 && r() < 0.14 ? ({ by: 'D', kind: 'dpi', tag: def.p.tag, spot: Math.min(99, at.y) } as Flag) : undefined;
    endPlay(p, 'incomplete', at, def && rd < 1.6 ? 'BROKEN UP BY ' + def.p.tag : 'DROPPED', dpi);
    return;
  }
  if (def && def.id !== swat && rd <= dReach * 0.9 && r() < 0.2 + 0.25 * rt(def.p.a.CTH, 40, 99) + (on(def, 'ballhawk') ? 0.15 : 0)) {
    endPlay(p, 'int', at, 'PICKED OFF BY ' + def.p.tag);
    return;
  }
  endPlay(p, 'incomplete', at, 'INCOMPLETE');
}

/** For drawing: the ball now (position and height in yards). */
export function ballNow(p: Play): (Pt & { h: number }) | null {
  const b = p.ball;
  if (!b) return null;
  const k = clamp((p.t - b.t0) / (b.t1 - b.t0), 0, 1);
  return { x: b.from.x + (b.to.x - b.from.x) * k, y: b.from.y + (b.to.y - b.from.y) * k, h: 1.8 + 4 * b.peak * k * (1 - k) };
}

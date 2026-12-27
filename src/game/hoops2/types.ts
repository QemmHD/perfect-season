// The players and the game state for arcade basketball. Ratings are 0-99, 2K style; what a player can
// do comes from them (a 40 three-point shooter has a sliver of a green window; only a real dunker
// throws it down; only a posterizer dunks through contact).

export interface Hooper {
  /** Seasons in a Draft cell, for the era-specific kit. */
  from?: number;
  to?: number;
  id: string;
  name: string;
  /** short name for labels */
  tag: string;
  num: number | null;
  /** inches, pounds */
  ht: number;
  wt: number;
  /** PG, SG, SF, PF, C */
  pos: string;
  ovr: number;
  /** speed and acceleration */
  spd: number;
  acc: number;
  /** ball handle, pass accuracy */
  hnd: number;
  pas: number;
  /** three, mid-range, close shot, driving layup, free throw */
  thr: number;
  mid: number;
  cls: number;
  lay: number;
  ft: number;
  /** driving dunk, standing dunk */
  ddk: number;
  sdk: number;
  /** strength, vertical, stamina */
  str: number;
  vrt: number;
  sta: number;
  /** perimeter defense, interior defense, steal, block, rebounding */
  prd: number;
  ind: number;
  stl: number;
  blk: number;
  reb: number;
  /** special abilities (badges), e.g. 'posterizer', 'deadeye', 'limitless', 'clamps', 'rim-protector', 'ankle-breaker', 'dimer', 'lob-city' */
  abil: string[];
}

export interface Pt {
  cx: number;
  cz: number;
}

/** What a body is doing, for the animation. */
export type Act =
  | 'idle'
  | 'screen'
  | 'run'
  | 'dribble'
  | 'shoot'
  | 'layup'
  | 'dunk'
  | 'contact'
  | 'standdunk'
  | 'pass'
  | 'catch'
  | 'defend'
  | 'contest'
  | 'block'
  | 'cross'
  | 'stepback'
  | 'spin'
  | 'stumble'
  | 'fall'
  | 'land'
  | 'celebrate'
  | 'rebound'
  /** a pump fake: the ball comes up, he stays down (nba-2) */
  | 'pump'
  /** a euro-step on the drive: one long step one way, the gather the other (nba-2) */
  | 'euro';

export interface Body {
  idx: number;
  side: 'O' | 'D';
  p: Hooper;
  cx: number;
  cz: number;
  vx: number;
  vz: number;
  /** off the floor (feet) and rising speed */
  h: number;
  vh: number;
  /** the way he faces on the court (radians, 0 toward the hoop) */
  face: number;
  act: Act;
  actAt: number;
  /** offense: his spot; defense: whom he guards */
  home: Pt;
  mark: number;
  cutUntil: number;
  /** lost his man (a crossover, a screen) until then */
  stunUntil: number;
  /** bumped in the air (an and-one): he stumbles when he lands */
  bumped?: boolean;
  /** how his last fall went down: knocked flat by a dunk, or his ankles gone (for the drawing) */
  fallKind?: 'posterized' | 'ankles';
  /** 0-1, drains as he plays */
  energy: number;
  /** 0-1, the sprint's stamina: drains while he bursts (the stick at its edge), refills after */
  burst: number;
  /** a defender beaten off the dribble (the man got past him): turning to chase, slower a moment */
  beatenAt?: number;
  /** Persistent across animation changes, so a dribble animation cannot reset a move's cooldown. */
  lastMoveAt?: number;
  /** Short first-step read, then the outside foot used to change direction. */
  probe?: { at: number; side: number };
  launchAt?: number;
  /** Rim axis when the swipe began. A live stick can bend the exit after the plant. */
  crossPlant?: Pt & { side: number; top: number; accel: number; pushAt?: number };
  /** Direction on entry to the euro, held until its second step. */
  euroPlant?: Pt & { side: number };
  /** An exhausted sprint needs a short recovery before it can restart. */
  winded?: boolean;
  /** Which defender made the contact, so a second defender still matters. */
  contactWith?: number;
  /** Brief planted-contact response, separate from a turnover or a stun. */
  contactAt?: number;
  /** the last drive into a set defender: he bullied through it (true) or was walled off */
  bullyWin?: boolean;
  lastCatchAt?: number;
  /** the last pass he caught was a Dimer's (its tier share, 0-1): his catch-and-shoot window opens up */
  dimed?: number;
  receivedFrom?: number;
  /** Passing out of a jump keeps this player's momentum until he lands. */
  airPass?: boolean;
  reboundAt?: number;
  /** A timed block in the local defensive session. */
  challengeAt?: number;
  shotTempo?: number;
  /** In-game seconds between this shot's gather and takeoff. */
  loadTime?: number;
  /** Phase in bounce cycles, integrated with the fixed step for sound, hand and ball. */
  bounce?: number;
  /** his last pump fake (one per PUMP_EVERY seconds) */
  pumpAt?: number;
  /** a defender who bit on a pump fake and left his feet: until he lands his contest is a tier lighter */
  baitedAt?: number;
  trail: Pt[];
}

/** How the defense plays a possession: it picks one and says so, and the offense reads it. */
export type Scheme = 'man' | 'sag' | 'switch' | 'trap';

export type ShotKind = 'three' | 'mid' | 'close' | 'layup' | 'dunk' | 'contact' | 'standdunk' | 'oop';

/** How well a shooter is guarded at the release, as the meter shows it. */
export type Contest = 'open' | 'light' | 'heavy' | 'smothered';

export interface Meter {
  /** when the button went down */
  t0: number;
  /** seconds from press to the perfect release */
  top: number;
  /** half the green window, seconds */
  green: number;
  kind: ShotKind;
  style?: 'set' | 'catch' | 'pullup';
  /** the nearest defender's room at the press: a man that far off can only close out so well */
  room?: number;
  /** Unsettled step-back at the gather. Clears on the next shot. */
  retreat?: number;
  /** The nearest closeout couldn't jump while sprinting across the release. */
  flyBy?: { def: number; recoverAt: number };
  /** the result once released: -1 very early .. 1 very late, and whether it was green */
  off?: number;
  greened?: boolean;
  /**
   * The provisional gather (a person's SHOOT, nba-2): the meter runs from the touch, but he doesn't
   * leave the floor until GATHER_S, so a tap (pump fake) or a swipe (a move) can still take it back
   * for free. The AI never uses it.
   */
  gather?: boolean;
  /** (nba-2 fix) the game time the provisional gather started at: he rises GATHER_S after this, the
   * handler's own clock, so a late-delivered lift can't find him already up when the touch was a tap */
  gatherAt?: number;
  /** (nba-2 fix) what a provisional gather's rise changed, so a tap whose lift arrives a frame or
   * three after the rise can still be taken back into a pump fake (`unrise`) */
  rose?: { at: number; vx: number; vz: number; act: Act; actAt: number; crossPlant?: Body['crossPlant']; def: number | null; dh: number; dvh: number; dvx: number; dvz: number; dAct: Act; dActAt: number };
}

export interface BallFlight {
  kind: 'pass' | 'shot' | 'loose' | 'lob';
  from: { cx: number; cz: number; h: number };
  to: { cx: number; cz: number; h: number };
  t0: number;
  t1: number;
  arc: number;
  who: number;
  /** Passer for assist credit and interception risk, independent of animation. */
  passer?: number;
  make?: boolean;
  points?: number;
  shot?: ShotKind;
  tried?: number[];
  /** a lofted pass (PASS held, to a man who can't finish an alley-oop): slower, over the hands */
  high?: boolean;
  /** A cutting receiver runs through the pass. */
  through?: Pt;
  /** An improvised pass out of a finish. Greater exposure makes the ball easier to tip. */
  dish?: { exposure: number; drewHelp: boolean };
}

export type EndKind = 'make' | 'miss' | 'steal' | 'int' | 'block' | 'clock' | 'out';

export interface PossEnd {
  kind: EndKind;
  points: number;
  text: string;
  /** who scored or lost it */
  who: number;
}

export interface Possession {
  /** Practice only. The ball stays protected on the initial check-in. */
  checkInUntil?: number;
  /** Local playable defense only. An absent order keeps the seeded AI path. */
  guard?: { idx: number; target?: Pt; pace: number };
  drive?: import('./spacing').Drive;
  t: number;
  clock: number;
  bodies: Body[];
  handler: number | null;
  ball: BallFlight | null;
  meter: Meter | null;
  /** a finish at the rim under way (gather, then up) */
  finish: { kind: ShotKind; t0: number; tUp: number; target: number | null; committed?: boolean } | null;
  end: PossEnd | null;
  /**
   * How well the defense plays, beyond its ratings (Squad Battles' difficulty): 0 the standard, up
   * to 1 (reads sooner, stays closer, recovers and helps faster, jumps more passes), below 0 looser.
   */
  defIQ: number;
  events: string[];
  rand: () => number;
  /** the last shot: for the HUD (contest grade, release, result) */
  lastShot: { kind: ShotKind; contest: Contest; greened: boolean; off: number; make: boolean; p: number; and1: boolean } | null;
  passes: number;
  /** the player on fire (three straight makes) or -1 */
  fire: number;
  /** the next pass target the stick is pointing at */
  target: number | null;
  /** the defense's look this possession, and the defender doubling the ball in a trap */
  scheme: Scheme;
  trapper: number | null;
  /** the double team came this possession already (once: the pass out beats it) */
  trapped: boolean;
  /** the handler is sprinting (the stick at its edge) */
  sprinting: boolean;
  /** A coach call moves real teammates; it never changes ratings or shot odds. */
  playCall?: {
    kind: 'screen' | 'cut' | 'space' | 'iso';
    actor: number;
    target: Pt;
    until: number;
    plantedAt?: number;
    /** Only the guard who called a screen can turn it into an early slip. */
    caller?: number;
    rolling?: boolean;
    /** The screen turned into a pop to this open spot behind the arc. */
    pop?: Pt;
    sides: Record<number, number>;
    /** Screen or ISO start time. */
    from?: number;
    /** ISO strong side and whether the ball still has to go to the star. */
    side?: number;
    feed?: boolean;
  };
  callReadyAt?: number;
  /** The player controlled during a physical rebound race, with neutral-stick assistance. */
  rebounder?: number;
  rotation?: { at: number; helper: number | null; rotator: number | null; cover: number | null };
}

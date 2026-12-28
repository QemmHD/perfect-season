/* Sound effects (Web Audio) and vibration.

   The menus' clicks, coins and card sounds are synthesized: no files. The games play real
   recordings (src/assets/sfx, made by scripts/build_sfx.py, credits in docs/CREDITS.md): the
   first tap unlocks audio and starts fetching and decoding them, the arena's set for basketball
   and the stadium's for football (any other one loads the first time it's asked for). Until a
   recording is ready, or if it can't be decoded, its synthesized stand-in plays instead. Each play
   wanders a little in pitch and volume so repeats don't sound canned. */

import { pick } from '../engine/sport';

let ctx: AudioContext | null = null;
let soundOn = true;
let hapticsOn = true;
let leaving = false;
const hidden = () => leaving || (typeof document !== 'undefined' && document.hidden);

// Codex (OpenAI) · A whistle, the follow-up of a tackle and synthesized
// cues used to keep playing after mute or fire on returning to the PWA.
// Loops and pack cues have their own lifetimes. Bound only short effects.
const foreground = new Set<AudioScheduledSourceNode>();
const MAX_VOICES = 24;
function track(node: AudioScheduledSourceNode) {
  if (foreground.size >= MAX_VOICES) {
    const oldest = foreground.values().next().value;
    if (oldest) {
      foreground.delete(oldest);
      try { oldest.stop(); } catch { /* ended */ }
    }
  }
  foreground.add(node);
  node.onended = () => { foreground.delete(node); };
}

let whistleAt = -1;
let heavyAt = -1;
function quietEffects() {
  for (const node of foreground) {
    try { node.stop(); } catch { /* ended */ }
  }
  foreground.clear();
  lastReaction = null;
  reactAt = -9;
  reactSize = 0;
  whistleAt = heavyAt = -1;
}

// The final fader catches the tail of a fading crowd and the compressor's
// output. Neither can be cut by stopping its original source alone.
let fader: GainNode | undefined;
function output(c: AudioContext) {
  if (!fader || fader.context !== c) {
    fader = c.createGain();
    fader.gain.value = 1;
    fader.connect(c.destination);
  }
  return fader;
}
function syncOutput() {
  if (fader) fader.gain.value = soundOn && !hidden() ? 1 : 0;
}

export function setFeedback(sound: boolean, haptics: boolean) {
  soundOn = sound;
  hapticsOn = haptics;
  syncOutput();
  if (!haptics) pendingTick = -1e9;
  if (!sound) {
    quietEffects();
    silencePackCues();
    const resume = wantedVenue;
    crowd.stop(0);
    wantedVenue = resume;
  } else if (!bed && wantedVenue) crowd.start(crowdLevel, wantedVenue);
  syncMusic();
}

// An online match can keep advancing while hidden. Discard one-shots
// there and suspend loops. Include Safari's back-forward cache transition.
function visibility() {
  syncOutput();
  if (hidden()) {
    pendingTick = -1e9;
    lastGesture = -1e9;
    quietEffects();
    silencePackCues();
    if (bed) crowd.level(crowdLevel);
    if (ctx) void ctx.suspend().catch(() => {});
  } else if (soundOn) {
    if (ctx) void ctx.resume().catch(() => {});
    if (wantedVenue && !bed) crowd.start(crowdLevel, wantedVenue);
    if (bed && !bed.recorded) {
      const file = filesOf('crowd', bed.venue)[0];
      if (buffers.has(file)) loaded(file);
    }
    syncMusic();
  }
}
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', visibility);
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('pagehide', () => { leaving = true; visibility(); });
  window.addEventListener('pageshow', () => { leaving = false; visibility(); });
}

function ac(): AudioContext | null {
  if (!soundOn || hidden()) return null;
  try {
    if (!ctx) {
      const C = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!C) return null;
      ctx = new C();
    }
    // iOS reports 'interrupted' after a call or Siri
    if (ctx.state === 'suspended' || (ctx.state as string) === 'interrupted') void ctx.resume().catch(() => {});
    return ctx;
  } catch {
    return null;
  }
}

function tone(freq: number, dur: number, opts: { type?: OscillatorType; gain?: number; at?: number; slide?: number } = {}) {
  const c = ac();
  if (!c) return;
  const t0 = c.currentTime + (opts.at ?? 0);
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = opts.type ?? 'sine';
  o.frequency.setValueAtTime(freq, t0);
  if (opts.slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * opts.slide), t0 + dur);
  const peak = opts.gain ?? 0.15;
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(peak, t0 + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(output(c));
  o.start(t0);
  o.stop(t0 + dur + 0.02);
  track(o);
}

// One mono noise strip for procedural impacts. Pick a different starting
// point for each strike and let Web Audio shape the decay off the UI thread.
let strip: AudioBuffer | undefined;
function noise(dur: number, opts: { gain?: number; at?: number; freq?: number } = {}) {
  const c = ac();
  if (!c) return;
  const t0 = c.currentTime + (opts.at ?? 0);
  if (!strip) {
    strip = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const data = strip.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  const src = c.createBufferSource();
  src.buffer = strip;
  const f = c.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = opts.freq ?? 1200;
  const g = c.createGain();
  g.gain.setValueAtTime(opts.gain ?? 0.12, t0);
  if (typeof g.gain.linearRampToValueAtTime === 'function') g.gain.linearRampToValueAtTime(0, t0 + dur);
  else g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(f).connect(g).connect(output(c));
  src.start(t0, Math.random() * Math.max(0, strip.duration - dur), dur);
  track(src);
}

const IOS = typeof navigator !== 'undefined' && (/iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
let iosSwitch: HTMLLabelElement | null = null;

/* iPhones have no vibration API, but Safari 18 plays a light haptic tick when a
   switch-style checkbox toggles. A hidden one gives us taps on iOS. */
function iosTick() {
  try {
    if (!iosSwitch) {
      const label = document.createElement('label');
      label.setAttribute('aria-hidden', 'true');
      label.style.cssText = 'position:fixed;left:-60px;top:0;width:1px;height:1px;opacity:0;overflow:hidden;pointer-events:none';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.setAttribute('switch', '');
      input.tabIndex = -1;
      label.appendChild(input);
      document.body.appendChild(label);
      iosSwitch = label;
    }
    iosSwitch.click();
  } catch {
    // not supported
  }
}

/*
 * iOS haptics need a user gesture (WebKit bug 285120: the switch-toggle tick is only played inside,
 * or just after, a real touch). A tick asked for by the game loop with no touch in the last moment
 * is kept and played on the next touch (within 400 ms), and iOS gets one tick, never a pattern
 * (timers fire outside the gesture and are silently dropped). Claude, 2026-11-01.
 */
let lastGesture = -1e9;
let pendingTick = -1e9;
const GESTURE_MS = 900;
function now() {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}
function onGesture() {
  lastGesture = now();
  if (hapticsOn && IOS && lastGesture - pendingTick < 400) {
    pendingTick = -1e9;
    iosTick();
  }
}
if (typeof window !== 'undefined' && IOS) {
  for (const type of ['pointerdown', 'pointerup', 'touchend'] as const) window.addEventListener(type, onGesture, { capture: true, passive: true });
}

export function vibrate(pattern: number | number[]) {
  if (!hapticsOn || hidden()) return;
  try {
    if (typeof navigator.vibrate === 'function' && !IOS) {
      navigator.vibrate(pattern);
      return;
    }
  } catch {
    // not supported
  }
  if (!IOS) return;
  // inside a touch (or right after one): tick now; otherwise on the next touch
  if (now() - lastGesture < GESTURE_MS) iosTick();
  else pendingTick = now();
}

/** A haptic for a control the player just touched: call it inside the pointer handler itself. */
export function tapHaptic(ms = 10) {
  lastGesture = now();
  vibrate(ms);
}

/* ---------------------------------------------------------------------------------------------
   Recordings */

/** Claude 2026-11-01: 'pitch' is soccer's stadium (its chant, its roar, its kicks), loaded only there. */
export type Venue = 'arena' | 'stadium' | 'pitch';

interface SampleDef {
  /** file names in src/assets/sfx (no .mp3), one picked at random each play; or one list per venue */
  files: string[] | Record<Venue, string[]>;
  /** playback gain */
  gain: number;
  /** loaded up front only for this venue, or these (any sound still loads the first time it's asked for) */
  only?: Venue | Venue[];
  /** how far pitch and volume wander each play (a share, ±) */
  pitch?: number;
  vol?: number;
}

/** Every recording the games play. */
export const SAMPLES = {
  unseal: { files: ['astra-foil'], gain: 1.12, pitch: 0, vol: 0 },
  arrival: { files: ['astra-break'], gain: 0.95, pitch: 0, vol: 0 },
  crowd: { files: { arena: ['crowd-arena'], stadium: ['crowd-stadium'], pitch: ['soccer-chant'] }, gain: 1, pitch: 0, vol: 0 },
  cheer: { files: { arena: ['cheer-arena'], stadium: ['cheer-stadium'], pitch: ['cheer-stadium'] }, gain: 0.3, pitch: 0.03 },
  roar: { files: { arena: ['roar-arena'], stadium: ['roar-stadium'], pitch: ['soccer-roar'] }, gain: 0.6, pitch: 0.02 },
  ooh: { files: ['ooh'], gain: 0.34, pitch: 0.05 },
  groan: { files: ['groan'], gain: 0.32, pitch: 0.04 },
  whistle: { files: ['whistle'], gain: 0.6, pitch: 0.02, vol: 0.08 },
  buzzer: { files: ['buzzer'], gain: 0.6, pitch: 0, vol: 0 },
  catch: { files: ['catch-1', 'catch-2'], gain: 0.45 },
  squeak: { files: ['squeak-1', 'squeak-2', 'squeak-3', 'squeak-4'], gain: 0.35, only: 'arena', pitch: 0.1, vol: 0.3 },
  dribble: { files: ['dribble-1', 'dribble-2', 'dribble-3'], gain: 0.5, only: 'arena', pitch: 0.05, vol: 0.2 },
  swish: { files: ['swish'], gain: 0.6, only: 'arena', pitch: 0.06 },
  rim: { files: ['rim-1', 'rim-2'], gain: 0.55, only: 'arena', pitch: 0.06 },
  backboard: { files: ['backboard'], gain: 0.55, only: 'arena', pitch: 0.05 },
  dunk: { files: ['dunk'], gain: 0.75, only: 'arena', pitch: 0.04 },
  hit: { files: ['hit-1', 'hit-2', 'hit-3'], gain: 0.7, only: ['stadium', 'pitch'], pitch: 0.06 },
  thud: { files: ['thud'], gain: 0.55, only: ['stadium', 'pitch'], pitch: 0.08 },
  kick: { files: { arena: ['kick'], stadium: ['kick'], pitch: ['soccer-kick-1', 'soccer-kick-2'] }, gain: 0.6, only: ['stadium', 'pitch'], pitch: 0.04 },
  horn: { files: ['horn'], gain: 0.6, only: 'stadium', pitch: 0, vol: 0 },
  // soccer: the ball off the turf, and the referee's long whistle at full time
  bounce: { files: { arena: [], stadium: [], pitch: ['soccer-bounce'] }, gain: 0.45, only: 'pitch', pitch: 0.08, vol: 0.2 },
  fulltime: { files: { arena: [], stadium: [], pitch: ['soccer-whistle'] }, gain: 0.6, only: 'pitch', pitch: 0, vol: 0 },
} satisfies Record<string, SampleDef>;

export type SampleName = keyof typeof SAMPLES;

// Vite gives each file a hashed name (the service worker precaches them). The single-page artifact
// build has no room for them, so it keeps the synthesized sounds.
const URLS: Record<string, string> = {};
if (import.meta.env.MODE !== 'artifact') {
  URLS['menu'] = new URL('../assets/astra/menu.mp3', import.meta.url).href;
  const found = import.meta.glob<string>('../assets/sfx/*.mp3', { eager: true, query: '?url', import: 'default' });
  for (const [path, url] of Object.entries(found)) URLS[path.slice(path.lastIndexOf('/') + 1, -4)] = url;
}

/** The files a sound plays at a venue. */
export function filesOf(name: SampleName, v: Venue = venue): string[] {
  const f = (SAMPLES[name] as SampleDef).files;
  return Array.isArray(f) ? f : f[v];
}

const defaultVenue = pick<Venue>({ nba: 'arena', nfl: 'stadium', soccer: 'pitch' });
let venue: Venue = defaultVenue;
const buffers = new Map<string, AudioBuffer>();
const pending = new Map<string, Promise<void>>();
// a file that wouldn't load (offline before it was cached) is tried again after a while
const failed = new Map<string, number>();

function decode(c: AudioContext, data: ArrayBuffer): Promise<AudioBuffer> {
  // the callback form too: older Safari has no promise version
  return new Promise((resolve, reject) => {
    try {
      const p = c.decodeAudioData(data, resolve, reject) as Promise<AudioBuffer> | undefined;
      if (p && typeof p.catch === 'function') p.catch(reject);
    } catch (e) {
      reject(e);
    }
  });
}

let queue: Promise<unknown> = Promise.resolve();

/** Fetch and decode one file (once); decodes run one at a time so a phone stays smooth. */
function loadFile(file: string): Promise<void> {
  const known = pending.get(file);
  if (known) return known;
  const url = URLS[file];
  const c = ac();
  if (!url || !c || buffers.has(file) || typeof fetch !== 'function' || Date.now() - (failed.get(file) ?? -1e9) < 30000) return Promise.resolve();
  const job = queue
    .then(() => fetch(url))
    .then((r) => {
      if (!r.ok) throw new Error(r.status + ' ' + url);
      return r.arrayBuffer();
    })
    .then((data) => decode(c, data))
    .then((buf) => {
      buffers.set(file, buf);
      loaded(file);
    })
    .catch(() => {
      failed.set(file, Date.now());
      pending.delete(file);
    });
  queue = job;
  pending.set(file, job);
  return job;
}

/** Load a venue's recordings: the crowd first, then the rest. Safe to call any time. */
export function loadSamples(v: Venue = venue): Promise<void> {
  const order: SampleName[] = ['crowd', 'whistle', 'cheer', 'roar'];
  for (const n of Object.keys(SAMPLES) as SampleName[]) if (!order.includes(n)) order.push(n);
  const jobs: Promise<void>[] = [];
  for (const n of order) {
    const d = SAMPLES[n] as SampleDef;
    if (d.only && !(Array.isArray(d.only) ? d.only.includes(v) : d.only === v)) continue;
    for (const f of filesOf(n, v)) jobs.push(loadFile(f));
  }
  return Promise.all(jobs).then(() => {});
}

/** What's decoded so far: file name and seconds (for checking a build). */
export function loadedSamples(): { name: string; seconds: number }[] {
  return [...buffers].map(([name, b]) => ({ name, seconds: Math.round(b.duration * 100) / 100 }));
}

// recordings go through a gentle compressor, so a roar on top of a hit on top of the crowd doesn't
// clip, at a master gain that sits them a few dB over the synthesized sounds they replace
// (the compressor adds about 5.6 dB of make-up gain of its own)
const REC_GAIN = 0.25;
let bus: GainNode | null = null;
function busOf(c: AudioContext): AudioNode {
  if (!bus || bus.context !== c) {
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 10;
    comp.ratio.value = 3;
    comp.attack.value = 0.003;
    comp.release.value = 0.25;
    bus = c.createGain();
    bus.gain.value = REC_GAIN;
    bus.connect(comp).connect(output(c));
  }
  return bus;
}

const lastFile = new Map<SampleName, string>();

/**
 * Play a recording. Returns null when it isn't decoded (yet), so the caller plays its stand-in;
 * asking for one that isn't loaded starts loading it.
 */
export function sample(name: SampleName, opts: { gain?: number; rate?: number; at?: number; offset?: number; variant?: number } = {}): { src: AudioBufferSourceNode; gain: GainNode } | null {
  const c = ac();
  if (!c) return null;
  const d = SAMPLES[name] as SampleDef;
  const files = filesOf(name);
  let file: string | undefined;
  if (opts.variant !== undefined) file = files[Math.max(0, Math.min(files.length - 1, opts.variant))];
  else {
    const ready = files.filter((f) => buffers.has(f));
    if (ready.length > 1) {
      // not the same one twice running
      const pool = ready.filter((f) => f !== lastFile.get(name));
      file = pool[Math.floor(Math.random() * pool.length)];
    } else file = ready[0];
  }
  const buf = file ? buffers.get(file) : undefined;
  if (!file || !buf) {
    for (const f of files) void loadFile(f);
    return null;
  }
  lastFile.set(name, file);
  try {
    const src = c.createBufferSource();
    src.buffer = buf;
    const p = d.pitch ?? 0.04;
    const v = d.vol ?? 0.12;
    src.playbackRate.value = (opts.rate ?? 1) * (1 + (Math.random() * 2 - 1) * p);
    const g = c.createGain();
    g.gain.value = Math.max(0, d.gain * (opts.gain ?? 1) * (1 + (Math.random() * 2 - 1) * v));
    src.connect(g).connect(busOf(c));
    src.start(c.currentTime + (opts.at ?? 0), opts.offset ?? 0);
    if (name !== 'unseal' && name !== 'arrival') track(src);
    return { src, gain: g };
  } catch {
    return null;
  }
}

/* The crowd's reactions (cheers, the roar, an ooh, a groan) as recordings. One within a moment of
   another only plays if it's bigger, so a score that both cheers and swells the crowd cheers once. */
let reactAt = -9;
let reactSize = 0;
let lastReaction: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
function fadeReaction(c: AudioContext, fade: number) {
  const old = lastReaction;
  lastReaction = null;
  if (!old) return;
  try {
    const t = c.currentTime;
    old.gain.gain.cancelScheduledValues(t);
    old.gain.gain.setTargetAtTime(0, t, Math.max(0.001, fade / 4));
    old.src.stop(t + fade);
  } catch { /* ended */ }
}

function react(name: 'cheer' | 'roar' | 'ooh' | 'groan', size: number, gain = 1, hold = 0): boolean {
  const c = ac();
  if (!c) return false;
  const now = c.currentTime;
  if (now - reactAt < 0.7 && size < reactSize + 0.4) return true;
  // The same spacing rule applies to synthesized stand-ins, including
  // during the first play before recordings have decoded. Give the ball
  // and body contact the first instant, then let the stands answer.
  reactAt = now;
  reactSize = size;
  const lag = name === 'cheer' ? 0.09 : name === 'roar' ? 0.065 : 0.035;
  const n = sample(name, { gain, at: lag });
  if (!n) return false;
  fadeReaction(c, 0.18);
  lastReaction = n;
  n.src.onended = () => {
    foreground.delete(n.src);
    if (lastReaction === n) lastReaction = null;
  };
  if (hold) {
    // a short one: the crowd settles before the recording would
    n.gain.gain.setTargetAtTime(0.0001, now + hold, 0.35);
    n.src.stop(now + hold + 1.6);
  }
  return true;
}

/** The crowd cheers a play, louder and longer the bigger it is (0-1.5); false when the cheer isn't loaded. */
function cheer(x: number): boolean {
  if (x < 0.35) return false;
  return react('cheer', x, Math.pow(Math.min(1.4, x), 0.8), 0.7 + 1.5 * Math.min(1, x));
}

const DUNKS = ['dunk', 'contact', 'standdunk', 'oop'];

/** V2's PERFECT chime (sfx.perfect): its root (G5), and how far a streak lifts it */
export const PERFECT_ROOT = 784;
export const PERFECT_MAX_STEP = 4;
/** the semitones a PERFECT streak lifts the chime: 0 for the first, +1 a PERFECT, at most +4 */
export const perfectStep = (streak: number): number => Math.max(0, Math.min(PERFECT_MAX_STEP, Math.floor(Number.isFinite(streak) ? streak : 1) - 1));
/** the ring's closing tick (sfx.ringTick): its first note (E6) */
export const RING_TICK = 1319;
/** the woodwork clang (sfx.post): a struck tube's partials over its root (ratio, seconds, gain) */
const POST_ROOT = 620;
const POST_PARTIALS: [number, number, number][] = [
  [1, 0.42, 0.06],
  [2.76, 0.3, 0.04],
  [5.4, 0.16, 0.022],
];
/** a frequency ratio of n equal-tempered semitones */
const semis = (n: number) => Math.pow(2, n / 12);

export const sfx = {
  click: () => tone(660, 0.05, { type: 'triangle', gain: 0.06 }),
  spinStart: () => {
    noise(0.25, { gain: 0.08, freq: 900 });
    tone(220, 0.25, { type: 'sawtooth', gain: 0.03, slide: 2.2 });
  },
  tick: () => tone(1400, 0.025, { type: 'square', gain: 0.025 }),
  stop: () => {
    tone(140, 0.12, { type: 'triangle', gain: 0.22, slide: 0.6 });
    noise(0.06, { gain: 0.06, freq: 2500 });
    vibrate(12);
  },
  select: () => {
    tone(880, 0.06, { type: 'triangle', gain: 0.08 });
    vibrate(8);
  },
  place: () => {
    tone(196, 0.16, { type: 'sine', gain: 0.25, slide: 0.7 });
    tone(1046, 0.08, { type: 'triangle', gain: 0.06, at: 0.02 });
    vibrate(18);
  },
  nope: () => {
    tone(180, 0.12, { type: 'square', gain: 0.05 });
    vibrate([10, 60, 10]);
  },
  coin: () => {
    tone(1318, 0.08, { type: 'square', gain: 0.05 });
    tone(1760, 0.14, { type: 'square', gain: 0.05, at: 0.07 });
  },
  tickerWin: () => tone(990, 0.03, { type: 'triangle', gain: 0.03 }),
  tickerLoss: () => tone(330, 0.03, { type: 'triangle', gain: 0.03 }),
  gameWin: () => {
    tone(784, 0.1, { type: 'triangle', gain: 0.09 });
    vibrate(8);
  },
  gameLoss: () => tone(220, 0.14, { type: 'sawtooth', gain: 0.05 }),
  seriesWin: () => {
    [523, 659, 784].forEach((f, i) => tone(f, 0.16, { type: 'triangle', gain: 0.1, at: i * 0.09 }));
    vibrate([20, 40, 20]);
  },
  seriesLoss: () => {
    [392, 330, 262].forEach((f, i) => tone(f, 0.22, { type: 'sawtooth', gain: 0.05, at: i * 0.12 }));
    vibrate(60);
  },
  result: (letter: string) => {
    const big = letter.startsWith('S');
    const good = big || letter.startsWith('A') || letter === 'B';
    const notes = big ? [523, 659, 784, 1046, 1318] : good ? [523, 659, 784, 1046] : letter === 'F' ? [330, 294, 262] : [440, 523, 659];
    notes.forEach((f, i) => tone(f, big ? 0.3 : 0.2, { type: 'triangle', gain: 0.11, at: i * 0.1 }));
    vibrate(big ? [30, 50, 30, 50, 60] : good ? [30, 40, 30] : 40);
  },
  levelUp: () => {
    [659, 784, 988, 1318].forEach((f, i) => tone(f, 0.14, { type: 'square', gain: 0.05, at: i * 0.08 }));
    vibrate([20, 30, 20]);
  },
  heartbeat: () => {
    tone(70, 0.12, { type: 'sine', gain: 0.35, slide: 0.8 });
    tone(64, 0.12, { type: 'sine', gain: 0.25, slide: 0.8, at: 0.16 });
    vibrate([12, 140, 10]);
  },
  stamp: () => {
    tone(110, 0.22, { type: 'sine', gain: 0.35, slide: 0.5 });
    noise(0.12, { gain: 0.1, freq: 600 });
    vibrate(24);
  },
  whoosh: () => {
    // Leave space for a short throw to arrive in the receiver's hands.
    if (bed?.venue === 'stadium') {
      noise(0.14, { gain: 0.047, freq: 1450 });
      tone(480, 0.12, { gain: 0.014, slide: 0.52 });
    } else noise(0.22, { gain: 0.05, freq: 1800 });
  },
  /** a value adding onto the team rating: each one a step higher */
  count: (i: number) => tone(523 * Math.pow(2, i / 6), 0.09, { type: 'triangle', gain: 0.07 }),

  /* ---- Game Design V2 (F.1), shared by the three sports' rings (Claude 2026-11-16, studio overhaul
     soccer-1; contract in docs/studio-overhaul/soccer.md §5.0.1 a). Synthesized: no files. ---- */

  /** a gold release, PERFECT: a root and then the fifth above it 70 ms later (about 180 ms in all),
   * both a semitone higher for each PERFECT in a row (streak 1 is the root), up to +4 */
  perfect: (streak = 1) => {
    const f = PERFECT_ROOT * semis(perfectStep(streak));
    tone(f, 0.11, { type: 'triangle', gain: 0.085 });
    tone(f * semis(7), 0.11, { type: 'triangle', gain: 0.075, at: 0.07 });
    // a little air on top of the fifth, so it rings rather than beeps
    tone(f * 2, 0.09, { type: 'sine', gain: 0.025, at: 0.07 });
  },
  /** one tick of a closing ring's last 200 ms: the caller schedules up to four (i 0..3), each two
   * semitones above the last */
  ringTick: (i = 0) => tone(RING_TICK * semis(2 * Math.max(0, Math.min(3, Math.round(i)))), 0.03, { type: 'square', gain: 0.028 }),
  /** the ball off the woodwork: a short metallic clang (inharmonic partials, a hard edge) and the
   * crowd's "oooh" */
  post: () => {
    for (const [ratio, dur, gain] of POST_PARTIALS) tone(POST_ROOT * ratio, dur, { type: ratio === 1 ? 'triangle' : 'sine', gain });
    noise(0.035, { gain: 0.07, freq: 3400 });
    sfx.ooh();
  },
  /** soccer's full time: the long whistle (the short one where it isn't loaded) */
  fulltime: () => {
    const long = sample('fulltime');
    if (long) whistleAt = long.src.context.currentTime;
    else sfx.whistle();
  },
  /** soccer: the ball off the turf */
  bounce: (at = 0) => {
    if (!sample('bounce', { at }) && venue === 'pitch') tone(152, 0.072, { at, slide: 0.67, gain: 0.09 });
  },
  /** the game is on: a referee's whistle */
  whistle: () => {
    const c = ac();
    if (!c || c.currentTime - whistleAt < 0.32) return;
    // Flags and offsides both have an immediate and an end-of-play call.
    whistleAt = c.currentTime;
    if (sample('whistle')) return;
    tone(2900, 0.28, { type: 'sine', gain: 0.05 });
    tone(2960, 0.28, { type: 'sine', gain: 0.04 });
  },
  /** we scored: a quick rising sting and the crowd */
  scoreUs: (big = false) => {
    tone(784, 0.08, { type: 'triangle', gain: 0.055, at: 0.035 });
    tone(1175, 0.12, { type: 'triangle', gain: 0.055, at: 0.095 });
    if (!cheer(big ? 0.9 : 0.5)) noise(big ? 0.9 : 0.45, { gain: big ? 0.07 : 0.04, freq: 900, at: 0.09 });
    if (big) vibrate([18, 40, 18]);
  },
  /** they scored: a low thud */
  scoreThem: () => tone(150, 0.16, { type: 'sine', gain: 0.18, slide: 0.7 }),
  /** the final buzzer, or the clock running out */
  buzzer: () => {
    if (!sample('buzzer')) tone(196, 0.55, { type: 'square', gain: 0.045 });
  },
  /** a stadium on its feet */
  roar: () => {
    if (!react('roar', 1.5)) {
      noise(1.6, { gain: 0.09, freq: 700, at: 0.065 });
      noise(1.2, { gain: 0.05, freq: 1600, at: 0.165 });
    }
    vibrate([30, 50, 30, 50, 60]);
  },
  title: () => {
    [523, 659, 784, 1046, 784, 1046, 1318].forEach((f, i) => tone(f, 0.22, { type: 'triangle', gain: 0.12, at: i * 0.11 }));
    vibrate([40, 60, 40, 60, 120]);
  },

  /* ---- the games: recordings, with a synthesized stand-in until they're loaded ---- */

  /** the crowd cheers a play: 0.35 a nice one .. 1 a big one (quieter plays only lift the crowd) */
  cheer: (x = 0.7) => {
    if (!cheer(x) && x >= 0.35) noise(0.5 + x * 0.4, { gain: 0.03 + x * 0.04, freq: 900, at: 0.09 });
  },
  /** the crowd's "oooh": a block, a broken ankle, a near thing */
  ooh: () => {
    if (!react('ooh', 1)) {
      tone(330, 0.6, { type: 'sine', gain: 0.04, slide: 1.25 });
      noise(0.6, { gain: 0.04, freq: 700 });
    }
  },
  /** the crowd's groan: a miss, a turnover */
  groan: (x = 1) => {
    if (!react('groan', 0.6 * x, x)) tone(260, 0.5, { type: 'sine', gain: 0.03 * x, slide: 0.7 });
  },
  /** a sneaker on the court */
  squeak: () => {
    if (!sample('squeak')) tone(1900 + Math.random() * 500, 0.08, { type: 'sine', gain: 0.02, slide: 1.3 });
  },
  /** the ball off the floor (hard: a pound dribble) */
  dribble: (hard = false) => {
    if (!sample('dribble', { gain: hard ? 1.3 : 1 })) tone(95, 0.08, { type: 'sine', gain: hard ? 0.22 : 0.15, slide: 0.7 });
  },
  /** nothing but net */
  swish: () => {
    if (!sample('swish')) noise(0.28, { gain: 0.05, freq: 3200 });
  },
  /** off the rim */
  rim: () => {
    if (sample('rim')) return;
    tone(520, 0.2, { type: 'triangle', gain: 0.07 });
    tone(1410, 0.12, { type: 'sine', gain: 0.025 });
    noise(0.05, { gain: 0.05, freq: 900 });
  },
  /** off the glass */
  backboard: () => {
    if (sample('backboard')) return;
    tone(120, 0.16, { type: 'sine', gain: 0.2, slide: 0.7 });
    noise(0.12, { gain: 0.07, freq: 1500 });
  },
  /** a dunk: the rim takes it, the net snaps */
  dunk: () => {
    if (!sample('dunk')) {
      tone(480, 0.25, { type: 'triangle', gain: 0.08 });
      noise(0.3, { gain: 0.06, freq: 2600, at: 0.04 });
    }
    vibrate([25, 40, 25]);
  },
  /** a made basket: the net (or the rim on a dunk), the sting and the crowd */
  bucket: (shot?: string, big = false) => {
    if (shot && DUNKS.includes(shot)) {
      if (!sample('dunk')) noise(0.3, { gain: 0.06, freq: 2600 });
    } else if (!sample('swish')) noise(0.28, { gain: 0.05, freq: 3200 });
    sfx.scoreUs(big);
  },
  /** a block: a hand on the ball and the crowd's "oooh" */
  block: () => {
    if (!sample('catch', { variant: 1, gain: 1.6 })) noise(0.05, { gain: 0.12, freq: 1800 });
    sfx.ooh();
    vibrate(30);
  },
  /** the ball into hands */
  catch: () => {
    // The same two samples serve three sports. Keep a basketball catch
    // sharp, add a glove snap in football and soften a first touch on grass.
    const pitch = bed?.venue === 'pitch';
    if (!sample('catch', pitch ? { rate: 0.88, gain: 0.63 } : {})) noise(0.04, { gain: 0.09, freq: pitch ? 1150 : 1600 });
    if (pitch) tone(213, 0.074, { gain: 0.046, slide: 0.63 });
    if (bed?.venue === 'stadium') noise(0.029, { gain: 0.055, freq: 2600 });
    spaceForContact();
    vibrate(10);
  },
  /** pads and helmets: strength 0 (a wrap-up) .. 1 (a big hit) */
  hit: (strength = 0.5) => {
    const s = Math.max(0, Math.min(1, strength));
    const c = ac();
    if (c && s >= 0.75) heavyAt = c.currentTime;
    if (s >= 0.5) spaceForContact();
    const snap = bed?.venue === 'stadium' && s < 0.25;
    if (!sample('hit', { variant: s < 0.35 ? 0 : s < 0.75 ? 1 : 2, gain: snap ? 0.62 : 0.75 + s * 0.4, rate: snap ? 1.16 : 1 })) {
      tone(140, 0.12, { type: 'triangle', gain: 0.18 + s * 0.08, slide: 0.6 });
      noise(0.06, { gain: 0.05 + s * 0.03, freq: 2500 });
    } else if (s >= 0.75) {
      // A little low-mid weight still comes through small phone speakers.
      tone(194, 0.12, { type: 'triangle', gain: 0.065, slide: 0.5 });
    }
    vibrate(Math.round(12 + s * 24));
  },
  /** a body on the turf */
  thud: (at = 0) => {
    if (!sample('thud', { at })) tone(90, 0.14, { type: 'sine', gain: 0.2, slide: 0.6, at });
  },
  /** a tackle: the hit, then both of them on the ground */
  tackle: (strength = 0.5) => {
    // The NFL engine emits both bighit and tackle on the same frame.
    // The first already scheduled a stronger strike and landing.
    if (bed?.venue === 'stadium' && ctx && strength < 0.75 && ctx.currentTime - heavyAt < 0.07) return;
    sfx.hit(strength);
    sfx.thud(0.16 + Math.random() * 0.06);
  },
  /** boot on ball (at: seconds from now, for the leg to come through) */
  kick: (at = 0) => {
    if (!sample('kick', { at })) {
      tone(173, 0.095, { type: 'triangle', gain: 0.17, slide: 0.57, at });
      noise(0.027, { gain: 0.053, freq: 2400, at });
    } else if (bed?.venue === 'pitch') {
      tone(208, 0.083, { gain: 0.044, slide: 0.61, at });
    }
    if (!at) spaceForContact();
  },
  /** the stadium horn */
  horn: () => {
    if (sample('horn')) return;
    tone(147, 1.1, { type: 'sawtooth', gain: 0.03 });
    tone(185, 1.1, { type: 'sawtooth', gain: 0.025 });
  },
  /** six points: the horn and the stadium (the sting stands in until the horn's loaded) */
  touchdown: () => {
    spaceForContact();
    if (!sample('horn', { at: 0.045, gain: 0.88 })) {
      tone(784, 0.08, { type: 'triangle', gain: 0.07 });
      tone(1175, 0.12, { type: 'triangle', gain: 0.07, at: 0.06 });
    }
    tone(186, 0.17, { type: 'triangle', gain: 0.078, slide: 0.49 });
    if (!react('roar', 1.5)) noise(0.9, { gain: 0.07, freq: 900, at: 0.065 });
    vibrate([18, 40, 18]);
  },
};

/* ---------------------------------------------------------------------------------------------
   The crowd under a live game: the venue's recorded crowd on a loop, or (until that's loaded)
   a loop of shaped noise. The game sets how loud it sits; a play makes it swell and settle, and
   with the recordings loaded the crowd cheers it too. */

interface Bed {
  out: GainNode;
  focus: GainNode;
  nodes: AudioScheduledSourceNode[];
  /** gain at level 1 */
  max: number;
  recorded: boolean;
  venue: Venue;
}

let bed: Bed | null = null;
let wantedVenue: Venue | null = null;
let crowdLevel = 0.3;

/** Let an impact speak before the crowd rises. The match's own crowd
 * automation still controls the level underneath this short 4 dB dip. */
function spaceForContact() {
  if (!bed || !ctx || !soundOn || hidden()) return;
  const gain = bed.focus.gain;
  const t = ctx.currentTime;
  gain.cancelScheduledValues(t);
  gain.setTargetAtTime(0.63, t, 0.008);
  gain.setTargetAtTime(1, t + 0.062, 0.09);
}

/** Two quiet early reflections give the existing mono recordings width
 * on headphones. Keep most of the sound centered for phone speakers.
 * A single crowd loop uses this graph for the entire match. */
function stands(c: AudioContext, out: GainNode, v: Venue): GainNode {
  const focus = c.createGain();
  focus.gain.value = 1;
  const master = busOf(c);
  out.connect(focus).connect(master);
  if (typeof c.createDelay !== 'function' || typeof c.createChannelMerger !== 'function') return focus;
  try {
    const wet = c.createGain();
    wet.gain.value = 0.085;
    const channels = c.createChannelMerger(2);
    const left = c.createDelay(0.08), right = c.createDelay(0.08);
    const times = { arena: [0.017, 0.029], stadium: [0.037, 0.057], pitch: [0.03, 0.047] }[v];
    left.delayTime.value = times[0];
    right.delayTime.value = times[1];
    focus.connect(left).connect(channels, 0, 0);
    focus.connect(right).connect(channels, 0, 1);
    channels.connect(wet).connect(master);
  } catch { /* The direct path also works on older WebKit. */ }
  return focus;
}

const CROWD_MAX = 0.11;
const CROWD_REC_MAX = 0.42;
// the loop files are 10 s of crowd, then their first 0.6 s again: loop 0.3 .. 10.3 s
const LOOP_FROM = 0.3;
const LOOP_LEN = 10;

// Reuse the stereo noise until the venue decodes. Pause and resume on
// an offline phone should not have to synthesize 288,000 samples again.
let murmurBuffer: AudioBuffer | null = null;
function standbyCrowd(c: AudioContext) {
  if (murmurBuffer) return murmurBuffer;
  const len = c.sampleRate * 3;
  const buf = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    // pink-ish noise (Paul Kellet's filter), so it rumbles rather than hisses
    const d = buf.getChannelData(ch);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + w * 0.099046;
      b1 = 0.963 * b1 + w * 0.2965164;
      b2 = 0.57 * b2 + w * 1.0526913;
      d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.18;
    }
    // fade the loop's seam
    for (let i = 0; i < 2000; i++) {
      const k = i / 2000;
      d[i] *= k;
      d[len - 1 - i] *= k;
    }
  }
  murmurBuffer = buf;
  return buf;
}

function synthBed(c: AudioContext, v: Venue): Bed {
  const src = c.createBufferSource();
  src.buffer = standbyCrowd(c);
  src.loop = true;
  const lo = c.createBiquadFilter();
  lo.type = 'bandpass';
  lo.frequency.value = 520;
  lo.Q.value = 0.7;
  const hi = c.createBiquadFilter();
  hi.type = 'bandpass';
  hi.frequency.value = 1700;
  hi.Q.value = 0.9;
  const hiGain = c.createGain();
  hiGain.gain.value = 0.45;
  const murmur = c.createGain();
  murmur.gain.value = 1;
  const lfo = c.createOscillator();
  lfo.frequency.value = 0.23;
  const depth = c.createGain();
  depth.gain.value = 0.22;
  lfo.connect(depth).connect(murmur.gain);
  const out = c.createGain();
  out.gain.value = 0.0001;
  src.connect(lo).connect(murmur);
  src.connect(hi).connect(hiGain).connect(murmur);
  const focus = c.createGain();
  focus.gain.value = 1;
  murmur.connect(out).connect(focus).connect(output(c));
  src.start();
  lfo.start();
  return { out, focus, nodes: [src, lfo], max: CROWD_MAX, recorded: false, venue: v };
}

function recordedBed(c: AudioContext, buf: AudioBuffer, v: Venue): Bed {
  murmurBuffer = null;
  const src = c.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  src.loopStart = LOOP_FROM;
  src.loopEnd = Math.min(buf.duration, LOOP_FROM + LOOP_LEN);
  const out = c.createGain();
  out.gain.value = 0.0001;
  src.connect(out);
  const focus = stands(c, out, v);
  // start somewhere in the loop, so it isn't the same crowd every game
  src.start(c.currentTime, LOOP_FROM + Math.random() * (src.loopEnd - LOOP_FROM));
  return { out, focus, nodes: [src], max: CROWD_REC_MAX, recorded: true, venue: v };
}

function newBed(c: AudioContext, v: Venue): Bed | null {
  const file = filesOf('crowd', v)[0];
  const buf = buffers.get(file);
  try {
    if (buf) return recordedBed(c, buf, v);
    void loadFile(file);
    return synthBed(c, v);
  } catch {
    return null;
  }
}

function fadeOut(b: Bed, c: AudioContext, fade: number) {
  const t = c.currentTime;
  try {
    b.out.gain.cancelScheduledValues(t);
    if (fade > 0) b.out.gain.setTargetAtTime(0.0001, t, fade / 3);
    else b.out.gain.setValueAtTime(0, t);
    for (const n of b.nodes) n.stop(fade > 0 ? t + fade + 0.2 : t);
  } catch {
    // already stopped
  }
}

/** A recording just finished decoding: a noise crowd that was standing in hands over to it. */
function loaded(file: string) {
  if (file === 'menu') syncMusic();
  const c = ctx;
  if (!c || hidden() || !bed || bed.recorded || filesOf('crowd', bed.venue)[0] !== file) return;
  const old = bed;
  const next = newBed(c, old.venue);
  if (!next) return;
  bed = next;
  fadeOut(old, c, 1.5);
  next.out.gain.setTargetAtTime(Math.max(0.0002, crowdLevel * next.max), c.currentTime, 0.5);
}

export const crowd = {
  /** the crowd comes in (level 0-1), the arena's for basketball, the stadium's for football */
  start(level = 0.3, v: Venue = venue) {
    if (bed && bed.venue !== v) crowd.stop(0.5);
    wantedVenue = venue = v;
    crowdLevel = level;
    const c = ac();
    if (!c) return;
    if (bed) {
      crowd.level(level);
      return;
    }
    bed = newBed(c, v);
    if (bed) bed.out.gain.exponentialRampToValueAtTime(Math.max(0.0002, level * bed.max), c.currentTime + 1.2);
  },
  /** how loud the crowd sits, 0-1: louder late in a close game */
  level(x: number) {
    crowdLevel = Math.max(0, Math.min(1, x));
    if (!bed || !ctx) return;
    const g = bed.out.gain;
    g.cancelScheduledValues(ctx.currentTime);
    g.setTargetAtTime(Math.max(0.0002, crowdLevel * bed.max), ctx.currentTime, 0.5);
  },
  /** The crowd rises with play and settles back. Reserve automatic cheers for highlights. */
  swell(x = 1) {
    if (!bed || !ctx || hidden()) return;
    const g = bed.out.gain;
    const t = ctx.currentTime;
    const peak = Math.max(crowdLevel, Math.min(1.6, crowdLevel + x)) * bed.max;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(peak, t, 0.06);
    g.setTargetAtTime(Math.max(0.0002, crowdLevel * bed.max), t + 0.5 + x * 0.6, 0.7);
    // A shot (0.5), contested catch (0.7) and gather or block (0.8)
    // build anticipation. Their result has its own reaction. A huge
    // collision draws surprise even when the ball carrier goes down.
    if (x >= 0.9) {
      if (bed.venue === 'stadium' && t - heavyAt < 0.07) sfx.ooh();
      else sfx.cheer(x);
    }
  },
  stop(fade = 0.8) {
    wantedVenue = null;
    const b = bed;
    bed = null;
    if (!ctx) return;
    if (b) fadeOut(b, ctx, fade);
    fadeReaction(ctx, fade);
    reactAt = -9;
    reactSize = 0;
    whistleAt = heavyAt = -1;
  },
};

// Codex (OpenAI) · Astra. Original 112 BPM instrumental. One short stereo
// loop shares the existing gesture-unlocked context. The first tap is never
// delayed by a download. No timers, network, or media elements in a game.
let menus = false;
let musicAllowed = false;
let duckCount = 0;
let song: { source: AudioBufferSourceNode; volume: GainNode } | undefined;
let position = 0;
let started = 0;
function syncMusic() {
  const c = ctx;
  if (!c) return;
  if (!menus || !musicAllowed || !soundOn) {
    if (song) {
      const { source, volume } = song;
      song = undefined;
      const fade = soundOn ? 0.26 : 0.035;
      position = (position + c.currentTime - started) % (source.buffer?.duration || 26);
      try {
        volume.gain.cancelScheduledValues(c.currentTime);
        volume.gain.setTargetAtTime(0.0001, c.currentTime, fade / 4);
        source.stop(c.currentTime + fade);
      } catch { /* already closed */ }
    }
    return;
  }
  if (!loadStarted || hidden()) return;
  const audio = buffers.get('menu');
  if (!audio) {
    void loadFile('menu');
    return;
  }
  try {
    if (!song) {
      const source = c.createBufferSource();
      const volume = c.createGain();
      source.buffer = audio;
      source.loop = true;
      source.loopStart = 0;
      source.loopEnd = audio.duration;
      volume.gain.value = 0.0001;
      source.connect(volume).connect(c.destination);
      started = c.currentTime;
      source.start(started, position);
      song = { source, volume };
    }
    song.volume.gain.setTargetAtTime(duckCount > 0 ? 0.023 : 0.158, c.currentTime, duckCount ? 0.065 : 0.24);
  } catch { /* audio support is optional */ }
}

export function menuMusic(active: boolean, enabled: boolean) {
  menus = active;
  musicAllowed = enabled;
  syncMusic();
}

/** Give the entrance its own space, then bring the song back at the same beat. */
export function duckMusic(): () => void {
  duckCount++;
  syncMusic();
  let done = false;
  return () => {
    if (done) return;
    done = true;
    duckCount = Math.max(0, duckCount - 1);
    syncMusic();
  };
}

const packCues = new Set<() => void>();
function silencePackCues() {
  for (const stop of packCues) stop();
}

/* Taps unlock audio: the first one with sound on (iOS also wants a sound started inside the tap)
   starts loading this sport's recordings, and any tap wakes audio the phone has suspended (a call,
   Siri, coming back to the app), so the crowd is back even before the next sound effect. */
const GESTURES = ['pointerdown', 'touchend', 'keydown', 'click'] as const;
let loadStarted = false;
function unlock(event: Event) {
  if (ctx && ctx.state === 'running' && loadStarted) return;
  // A failed startup can still register this listener. Retry is about to
  // reload the page, so leave the audio queue for the first in-game tap.
  if (typeof Element !== 'undefined' && event.target instanceof Element && event.target.closest('#boot-retry')) return;
  const c = ac();
  if (!c) return;
  try {
    const s = c.createBufferSource();
    s.buffer = c.createBuffer(1, 1, c.sampleRate);
    s.connect(c.destination);
    s.start(0);
  } catch {
    // nothing to unlock
  }
  if (!loadStarted) {
    loadStarted = true;
    window.setTimeout(() => {
      syncMusic();
      void loadSamples();
    }, 0);
  }
}
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  for (const g of GESTURES) window.addEventListener(g, unlock, { capture: true, passive: true });
  // a peek from the browser console or a test: which recordings are decoded
  if (!import.meta.env.PROD)
    (window as unknown as { __psSound: unknown }).__psSound = {
      loadedSamples,
      loadSamples,
      sfx,
      crowd,
      nameOf: (b: AudioBuffer) => [...buffers].find(([, x]) => x === b)?.[0] ?? null,
      music: () => song ? { enabled: musicAllowed, ducked: duckCount > 0, gain: song.volume.gain.value, loop: song.source.loop } : null,
      bed: () => bed && { recorded: bed.recorded, venue: bed.venue, gain: bed.out.gain.value },
    };
}

/** For tests: put a decoded recording in place, or start over. */
export const _test = {
  setBuffer(file: string, buf: AudioBuffer) {
    buffers.set(file, buf);
    loaded(file);
  },
  startMusic() { loadStarted = true; syncMusic(); },
  reset() {
    leaving = false;
    quietEffects();
    silencePackCues();
    menus = musicAllowed = false;
    syncMusic();
    position = started = duckCount = 0;
    crowd.stop(0);
    ctx = null;
    bus = null;
    fader = undefined;
    murmurBuffer = null;
    strip = undefined;
    bed = null;
    wantedVenue = null;
    venue = defaultVenue;
    crowdLevel = 0.3;
    buffers.clear();
    pending.clear();
    failed.clear();
    lastFile.clear();
    lastReaction = null;
    queue = Promise.resolve();
    loadStarted = false;
    soundOn = true;
    hapticsOn = true;
  },
  urls: URLS,
  bed: () => bed,
  voices: () => foreground.size,
  pageHidden(hidden: boolean) { leaving = hidden; visibility(); },
  outputLevel: () => fader?.gain.value,
};

/** Codex: original, cancellable pack score. No downloads, loops or changes to game audio settings. */
export function packSound(cue: 'charge' | 'surge' | 'reveal', premium = false): () => void {
  const c = ac();
  if (!c) return () => {};
  // Use the new foley when decoded. The existing synth remains the offline fallback.
  const take = cue === 'surge' ? null : sample(cue === 'charge' ? 'unseal' : 'arrival', {
    gain: premium ? 1.05 : 0.8,
    // The crack peaks at 850ms in the raw foil sound. The visible seam parts at 40% of the tear.
    offset: cue === 'charge' ? (premium ? 0.43 : 0.58) : 0,
  });
  if (take) {
    const stop = () => {
      if (!packCues.delete(stop)) return;
      try {
        take.gain.gain.setTargetAtTime(0.0001, c.currentTime, 0.009);
        take.src.stop(c.currentTime + 0.04);
      } catch { /* ended */ }
    };
    packCues.add(stop);
    take.src.onended = () => { packCues.delete(stop); };
    return stop;
  }
  const bus = c.createGain(),
    filter = c.createBiquadFilter(),
    nodes: OscillatorNode[] = [];
  const now = c.currentTime,
    duration = cue === 'charge' ? 0.78 : cue === 'surge' ? 1.05 : 0.95;
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(cue === 'reveal' ? 4200 : 900, now);
  filter.frequency.exponentialRampToValueAtTime(cue === 'surge' ? 5200 : 3000, now + duration * 0.8);
  bus.gain.setValueAtTime(0.0001, now);
  bus.gain.exponentialRampToValueAtTime(premium ? 0.17 : 0.12, now + 0.04);
  bus.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  filter.connect(bus).connect(output(c));
  const freqs = cue === 'reveal' ? [65.4, 130.8, 196, 261.6, 329.6] : cue === 'surge' ? [55, 110, 164.8] : [65.4, 98, 130.8];
  for (const [i, f] of freqs.entries()) {
    const o = c.createOscillator(),
      gain = c.createGain();
    o.type = i === 0 ? 'sine' : 'triangle';
    o.frequency.setValueAtTime(cue === 'reveal' && i === 0 ? 100 : f, now);
    o.frequency.exponentialRampToValueAtTime(cue === 'reveal' ? f : Math.min(1900, f * (cue === 'surge' ? 9 : 4)), now + duration * 0.9);
    gain.gain.value = i === 0 ? 0.48 : 0.18;
    o.connect(gain).connect(filter);
    o.start(now);
    o.stop(now + duration + 0.03);
    nodes.push(o);
  }
  const stop = () => {
    if (!packCues.delete(stop)) return;
    const at = c.currentTime;
    bus.gain.cancelScheduledValues(at);
    bus.gain.setValueAtTime(0.0001, at);
    for (const n of nodes) {
      try {
        n.stop(at + 0.015);
      } catch {}
    }
  };
  nodes[0].onended = () => { packCues.delete(stop); };
  packCues.add(stop);
  return stop;
}

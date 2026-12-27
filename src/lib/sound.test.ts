// The game sounds: every recording is in place, each falls back to its synthesized stand-in until
// it's decoded, sound off stays silent, and the crowd runs on the recorded loop once it's there.
import { SAMPLES, _test, crowd, filesOf, sample, setFeedback, packSound, menuMusic, duckMusic, sfx, type SampleName } from './sound';

/** What a fake AudioContext was asked to make. */
interface Made {
  oscillators: number;
  sources: FakeSource[];
  delays: FakeParam[];
  buffers: number;
}

class FakeParam {
  value = 0;
  targets: number[][] = [];
  linearRampToValueAtTime(v: number) {
    this.value = v;
  }
  setValueAtTime(v: number) {
    this.value = v;
  }
  exponentialRampToValueAtTime(v: number) {
    this.value = v;
  }
  setTargetAtTime(v: number, at: number, timeConstant: number) {
    this.targets.push([v, at, timeConstant]);
    this.value = v;
  }
  cancelScheduledValues() {}
}

class FakeNode {
  constructor(readonly context: FakeCtx) {}
  connect<T>(n: T): T {
    return n;
  }
}

class FakeSource extends FakeNode {
  buffer: { duration: number; name?: string } | null = null;
  loop = false;
  loopStart = 0;
  loopEnd = 0;
  playbackRate = new FakeParam();
  started: number[] | null = null;
  stopped = false;
  stops: number[] = [];
  onended: (() => void) | null = null;
  start(when = 0, offset = 0) {
    this.started = [when, offset];
  }
  stop(at = 0) {
    this.stops.push(at);
    this.stopped = true;
  }
}

class FakeCtx {
  static made: Made = { oscillators: 0, sources: [], delays: [], buffers: 0 };
  resumes = 0;
  currentTime = 10;
  sampleRate = 48000;
  state = 'running';
  destination = new FakeNode(this);
  resume() {
    this.resumes++;
    this.state = 'running';
    return Promise.resolve();
  }
  suspend() {
    this.state = 'suspended';
    return Promise.resolve();
  }
  createDelay() {
    const delayTime = new FakeParam();
    FakeCtx.made.delays.push(delayTime);
    return Object.assign(new FakeNode(this), { delayTime });
  }
  createChannelMerger() {
    return new FakeNode(this);
  }
  createGain() {
    return Object.assign(new FakeNode(this), { gain: new FakeParam() });
  }
  createOscillator() {
    FakeCtx.made.oscillators++;
    return Object.assign(new FakeNode(this), { type: 'sine', frequency: new FakeParam(), start() {}, stop() {} });
  }
  createBiquadFilter() {
    return Object.assign(new FakeNode(this), { type: 'lowpass', frequency: new FakeParam(), Q: new FakeParam() });
  }
  createDynamicsCompressor() {
    const p = () => new FakeParam();
    return Object.assign(new FakeNode(this), { threshold: p(), knee: p(), ratio: p(), attack: p(), release: p() });
  }
  createBuffer(_ch: number, len: number, rate: number) {
    FakeCtx.made.buffers++;
    const data = new Float32Array(len);
    return { duration: len / rate, getChannelData: () => data };
  }
  createBufferSource() {
    const s = new FakeSource(this);
    FakeCtx.made.sources.push(s);
    return s;
  }
}

const g = globalThis as unknown as { window?: unknown };
const recorded = (name?: string) => FakeCtx.made.sources.filter((s) => s.buffer?.name && (!name || s.buffer.name === name));
const buffer = (name: string, duration = 0.5) => ({ name, duration }) as unknown as AudioBuffer;

beforeEach(() => {
  _test.reset();
  FakeCtx.made = { oscillators: 0, sources: [], delays: [], buffers: 0 };
  g.window = { AudioContext: FakeCtx };
});
afterEach(() => {
  _test.reset();
  delete g.window;
});

describe('the recordings', () => {
  const paths = Object.keys(import.meta.glob('../assets/sfx/*.mp3'));
  const onDisk = paths.map((p) => p.slice(p.lastIndexOf('/') + 1, -4));
  // (Claude 2026-11-01: and soccer's 'pitch' venue)
  const named = new Set((Object.keys(SAMPLES) as SampleName[]).flatMap((n) => [...filesOf(n, 'arena'), ...filesOf(n, 'stadium'), ...filesOf(n, 'pitch')]));

  it('keeps soccer’s recordings to soccer (basketball and football never name them)', () => {
    const other = (Object.keys(SAMPLES) as SampleName[]).flatMap((n) => [...filesOf(n, 'arena'), ...filesOf(n, 'stadium')]);
    expect(other.filter((f) => f.startsWith('soccer-'))).toEqual([]);
    expect(filesOf('crowd', 'pitch')).toEqual(['soccer-chant']);
    expect(filesOf('kick', 'pitch')).toEqual(['soccer-kick-1', 'soccer-kick-2']);
  });

  it('has a file for every sound, and no file nothing plays', () => {
    for (const f of named) expect(onDisk, f).toContain(f);
    for (const f of onDisk) expect(named.has(f), f).toBe(true);
  });

  it('gets a URL for every file from the bundler', () => {
    for (const f of named) expect(_test.urls[f], f).toMatch(/\.mp3/);
  });

  it('keeps the whole set small', async () => {
    // node's fs, untyped: the project has no node types
    const fs = (await import('node:fs' as string)) as { statSync(p: string): { size: number } };
    const dir = new URL('../assets/sfx/', import.meta.url).pathname;
    const bytes = onDisk.reduce((s, f) => s + fs.statSync(dir + f + '.mp3').size, 0);
    expect(bytes).toBeLessThan(1.2 * 1024 * 1024);
  });

  it('has an arena and a stadium version of the crowd', () => {
    expect(filesOf('crowd', 'arena')).toEqual(['crowd-arena']);
    expect(filesOf('crowd', 'stadium')).toEqual(['crowd-stadium']);
    expect(filesOf('roar', 'stadium')).toEqual(['roar-stadium']);
  });
});

describe('playing', () => {
  it('plays the synthesized stand-in until the recording is decoded', () => {
    sfx.swish();
    expect(recorded()).toHaveLength(0);
    // the stand-in is a noise burst: one buffer source with a made-up (unnamed) buffer
    expect(FakeCtx.made.sources).toHaveLength(1);

    _test.setBuffer('swish', buffer('swish'));
    FakeCtx.made.sources = [];
    sfx.swish();
    expect(recorded('swish')).toHaveLength(1);
    expect(FakeCtx.made.sources).toHaveLength(1);
  });

  it('falls back to tones for a sound whose recording is missing', () => {
    sfx.rim();
    expect(FakeCtx.made.oscillators).toBeGreaterThan(0);
    expect(recorded()).toHaveLength(0);
    _test.setBuffer('rim-1', buffer('rim-1'));
    FakeCtx.made.oscillators = 0;
    sfx.rim();
    expect(FakeCtx.made.oscillators).toBe(0);
    expect(recorded('rim-1')).toHaveLength(1);
  });

  it('wanders a little in pitch, and never repeats a variant twice running', () => {
    for (const f of ['squeak-1', 'squeak-2', 'squeak-3', 'squeak-4']) _test.setBuffer(f, buffer(f, 0.2));
    let last = '';
    const rates = new Set<number>();
    for (let i = 0; i < 40; i++) {
      sfx.squeak();
      const s = FakeCtx.made.sources[FakeCtx.made.sources.length - 1];
      expect(s.buffer!.name).not.toBe(last);
      last = s.buffer!.name!;
      const r = s.playbackRate.value;
      expect(r).toBeGreaterThanOrEqual(0.9);
      expect(r).toBeLessThanOrEqual(1.1);
      rates.add(r);
    }
    expect(rates.size).toBeGreaterThan(30);
  });

  it('picks the hit by its strength', () => {
    for (const f of ['hit-1', 'hit-2', 'hit-3']) _test.setBuffer(f, buffer(f, 0.4));
    sfx.hit(0);
    sfx.hit(0.5);
    sfx.hit(1);
    expect(recorded().map((s) => s.buffer!.name)).toEqual(['hit-1', 'hit-2', 'hit-3']);
  });

  it('stays silent with sound off', () => {
    _test.setBuffer('swish', buffer('swish'));
    setFeedback(false, true);
    sfx.swish();
    sfx.rim();
    sfx.whistle();
    sfx.roar();
    crowd.start(0.3);
    expect(FakeCtx.made.sources).toHaveLength(0);
    expect(FakeCtx.made.oscillators).toBe(0);
    expect(sample('swish')).toBeNull();
    setFeedback(true, true);
    sfx.swish();
    expect(recorded('swish')).toHaveLength(1);
  });

  it('cheers a score once, though the score and the crowd both ask', () => {
    // this sport's cheer (the arena's for basketball, the stadium's for football)
    const f = filesOf('cheer')[0];
    _test.setBuffer(f, buffer(f, 4));
    sfx.scoreUs(true);
    crowd.start(0.3);
    crowd.swell(1);
    expect(recorded(f)).toHaveLength(1);
    // a bigger moment right after still gets its roar
    _test.setBuffer(filesOf('roar')[0], buffer(filesOf('roar')[0], 5));
    sfx.roar();
    expect(recorded(filesOf('roar')[0])).toHaveLength(1);
  });
});

describe('the crowd', () => {
  it('runs on noise until the venue loop is decoded, then hands over to it', () => {
    crowd.start(0.3, 'stadium');
    expect(_test.bed()?.recorded).toBe(false);
    const noise = FakeCtx.made.sources[0];
    expect(noise.loop).toBe(true);

    _test.setBuffer('crowd-stadium', buffer('crowd-stadium', 10.6));
    const bed = _test.bed();
    expect(bed?.recorded).toBe(true);
    expect(bed?.venue).toBe('stadium');
    expect(noise.stopped).toBe(true);
    const loop = recorded('crowd-stadium')[0];
    expect(loop.loop).toBe(true);
    // the seamless stretch of the file, 10 s from 0.3 s
    expect(loop.loopStart).toBeCloseTo(0.3);
    expect(loop.loopEnd).toBeCloseTo(10.3);
  });

  it('starts on the recorded loop when it is ready, and swells and stops', () => {
    _test.setBuffer('crowd-arena', buffer('crowd-arena', 10.6));
    crowd.start(0.24, 'arena');
    const bed = _test.bed()!;
    expect(bed.recorded).toBe(true);
    crowd.swell(0.2);
    crowd.level(0.5);
    expect(bed.out.gain.value).toBeCloseTo(0.5 * bed.max);
    crowd.stop(0.5);
    expect(_test.bed()).toBeNull();
    expect(recorded('crowd-arena')[0].stopped).toBe(true);
  });

  it('turning sound off stops it', () => {
    _test.setBuffer('crowd-arena', buffer('crowd-arena', 10.6));
    crowd.start(0.3, 'arena');
    setFeedback(false, true);
    expect(_test.bed()).toBeNull();
  });
});

describe('Codex pack score', () => {
  it('creates bounded cues that can be stopped repeatedly without recordings', () => {
    setFeedback(true, false);
    for (const cue of ['charge', 'surge', 'reveal'] as const) {
      const stop = packSound(cue, true);
      stop();
      stop();
    }
    expect(FakeCtx.made.oscillators).toBeGreaterThan(0);
    expect(recorded()).toHaveLength(0);
  });
  it('obeys sound-off before allocating any cue', () => {
    setFeedback(false, false);
    packSound('surge', true)();
    packSound('reveal', true)();
    expect(FakeCtx.made.oscillators).toBe(0);
  });
});

describe('Astra audio routing', () => {
  it('waits for unlock, runs a single loop and yields to matches or either mute setting', () => {
    menuMusic(true, true);
    _test.setBuffer('menu', buffer('menu', 25.715));
    expect(recorded()).toHaveLength(0);
    sfx.tick();
    _test.startMusic();
    menuMusic(true, true);
    expect(recorded('menu')).toHaveLength(1);
    const first = recorded('menu')[0];
    expect(first.loop).toBe(true);
    const release = duckMusic();
    release();
    release();
    menuMusic(false, true);
    expect(first.stopped).toBe(true);
    menuMusic(true, false);
    expect(recorded('menu')).toHaveLength(1);
    menuMusic(true, true);
    setFeedback(false, true);
    expect(recorded('menu')[1].stopped).toBe(true);
    menuMusic(true, true);
    expect(recorded('menu')).toHaveLength(2);
  });
  it('stops the decoded rip and reveal on skip and on mute', () => {
    _test.setBuffer('astra-foil', buffer('astra-foil', 3.4));
    _test.setBuffer('astra-break', buffer('astra-break', 2.4));
    const stop = packSound('charge');
    expect(recorded('astra-foil')[0].stopped).toBe(false);
    stop(); stop();
    expect(recorded('astra-foil')[0].stopped).toBe(true);
    packSound('reveal');
    setFeedback(false, false);
    expect(recorded('astra-break')[0].stopped).toBe(true);
  });
});

// Codex (OpenAI) · Use the call order and wall-clock separations in
// Football2, Soccer2 and Hoops2. No game timers or live network involved.
describe('match sound on phones', () => {
  function stadium() {
    for (const f of ['crowd-stadium', 'hit-1', 'hit-2', 'hit-3', 'thud', 'whistle', 'catch-1', 'horn', 'roar-stadium', 'cheer-stadium', 'ooh'])
      _test.setBuffer(f, buffer(f, f === 'crowd-stadium' ? 10.6 : 1));
    crowd.start(0.22, 'stadium');
    return recorded('crowd-stadium')[0].context;
  }

  function pitch() {
    for (const f of ['soccer-chant', 'soccer-kick-1', 'soccer-roar', 'cheer-stadium', 'catch-1', 'groan', 'ooh', 'soccer-whistle', 'whistle'])
      _test.setBuffer(f, buffer(f, f === 'soccer-chant' ? 10.6 : 1));
    crowd.start(0.24, 'pitch');
    return recorded('soccer-chant')[0].context;
  }

  it('keeps the heavy football collision and its landing when the same tackle ends the play', () => {
    const c = stadium();
    sfx.hit(1);
    sfx.thud(0.12);
    crowd.swell(1);
    sfx.tackle(0.5);
    expect(recorded('hit-3')).toHaveLength(1);
    expect(recorded('hit-2')).toHaveLength(0);
    expect(recorded('cheer-stadium')).toHaveLength(0);
    expect(recorded('ooh')).toHaveLength(1);
    expect(recorded('thud')).toHaveLength(1);
    expect(recorded('thud')[0].started?.[0]).toBeCloseTo(10.12);
    c.currentTime += 0.12;
    sfx.tackle(0.5);
    expect(recorded('hit-2')).toHaveLength(1);
    expect(recorded('thud')).toHaveLength(2);
  });

  it('gives one whistle for a flag or offside plus the end of play, then resets at the next play', () => {
    const c = stadium();
    sfx.whistle();
    c.currentTime += 0.22;
    sfx.whistle();
    expect(recorded('whistle')).toHaveLength(1);
    c.currentTime += 1;
    sfx.whistle();
    expect(recorded('whistle')).toHaveLength(2);
  });

  it('keeps the long full-time whistle when the end of play also requests the short one', () => {
    const c = pitch();
    sfx.fulltime();
    c.currentTime += 0.2;
    sfx.whistle();
    expect(recorded('soccer-whistle')).toHaveLength(1);
    expect(recorded('whistle')).toHaveLength(0);
  });

  it('lets a basketball block through the gather, then celebrates the next basket once', () => {
    for (const f of ['crowd-arena', 'cheer-arena', 'catch-2', 'ooh', 'groan', 'swish'])
      _test.setBuffer(f, buffer(f, f === 'crowd-arena' ? 10.6 : 1));
    crowd.start(0.26, 'arena');
    const c = recorded('crowd-arena')[0].context;
    crowd.swell(0.8);
    c.currentTime += 0.2;
    crowd.swell(0.8);
    sfx.block();
    sfx.groan(0.6);
    expect(recorded('ooh')).toHaveLength(1);
    expect(recorded('catch-2')).toHaveLength(1);
    expect(recorded('cheer-arena')).toHaveLength(0);
    expect(recorded('groan')).toHaveLength(0);
    c.currentTime += 2;
    sfx.bucket('three', true);
    crowd.swell(1);
    expect(recorded('swish')[0].started?.[0]).toBeCloseTo(c.currentTime);
    expect(recorded('cheer-arena')).toHaveLength(1);
    expect(recorded('cheer-arena')[0].started?.[0]).toBeCloseTo(c.currentTime + 0.09);
  });

  it('lets a save or a miss answer a soccer shot without celebrating it first', () => {
    const c = pitch();
    sfx.kick();
    crowd.swell(0.5);
    c.currentTime += 0.25;
    sfx.catch();
    sfx.ooh();
    crowd.swell(0.7);
    sfx.groan(0.8);
    expect(recorded('cheer-stadium')).toHaveLength(0);
    expect(recorded('ooh')).toHaveLength(1);
    expect(recorded('groan')).toHaveLength(0);
    c.currentTime += 3;
    sfx.kick();
    crowd.swell(0.5);
    c.currentTime += 0.3;
    sfx.groan(0.8);
    expect(recorded('groan')).toHaveLength(1);
    expect(recorded('soccer-kick-1')).toHaveLength(2);
    expect(recorded('catch-1')[0].playbackRate.value).toBeLessThan(0.93);
  });

  it('separates touchdown impact, horn and crowd and lets one roar replace the previous cheer', () => {
    const c = stadium();
    sfx.cheer(0.8);
    c.currentTime += 0.15;
    sfx.touchdown();
    crowd.swell(1);
    expect(recorded('horn')[0].started?.[0]).toBeCloseTo(c.currentTime + 0.045);
    expect(recorded('roar-stadium')[0].started?.[0]).toBeCloseTo(c.currentTime + 0.065);
    expect(recorded('cheer-stadium')).toHaveLength(1);
    const times = recorded('cheer-stadium')[0].stops;
    expect(times[times.length - 1]).toBeCloseTo(c.currentTime + 0.18);
    expect(recorded('roar-stadium')).toHaveLength(1);
    expect(FakeCtx.made.oscillators).toBe(1);
  });

  it('keeps one stereo space per venue and restores the crowd after the contact', () => {
    const c = pitch();
    const b = _test.bed()!;
    const focus = b.focus.gain as unknown as FakeParam;
    sfx.kick();
    crowd.swell(0.5);
    expect(focus.targets).toEqual([[0.63, c.currentTime, 0.008], [1, c.currentTime + 0.062, 0.09]]);
    expect(b.out.gain.value).toBeCloseTo(0.24 * b.max);
    crowd.start(0.35, 'pitch');
    sfx.catch();
    sfx.kick();
    expect(recorded('soccer-chant')).toHaveLength(1);
    expect(FakeCtx.made.delays.map(d => d.value)).toEqual([0.03, 0.047]);
    expect(FakeCtx.made.oscillators).toBe(3);
  });

  it('retains the direct sound path when stereo delay support is missing', () => {
    class Legacy extends FakeCtx {
      constructor() {
        super();
        Object.defineProperty(this, 'createDelay', { value: undefined });
      }
    }
    g.window = { AudioContext: Legacy };
    stadium();
    sfx.catch();
    expect(_test.bed()?.recorded).toBe(true);
    expect(recorded('catch-1')).toHaveLength(1);
    expect(FakeCtx.made.delays).toHaveLength(0);
  });

  it('bounds one-shots, releases them on end and reuses the procedural noise across plays', () => {
    for (let i = 0; i < 60; i++) sfx.whoosh();
    expect(FakeCtx.made.buffers).toBe(1);
    expect(_test.voices()).toBe(24);
    expect(FakeCtx.made.sources.filter(s => s.stopped)).toHaveLength(36);
    for (const s of FakeCtx.made.sources) s.onended?.();
    expect(_test.voices()).toBe(0);
    crowd.start(0.22, 'stadium');
    crowd.stop();
    crowd.start(0.22, 'stadium');
    expect(FakeCtx.made.buffers).toBe(2);
  });

  it('deduplicates synthesized reactions while recordings are still decoding', () => {
    const c = FakeCtx.made;
    sfx.cheer(0.8);
    sfx.cheer(0.8);
    expect(c.sources).toHaveLength(1);
    sfx.roar();
    sfx.roar();
    expect(c.sources).toHaveLength(3);
    expect(c.buffers).toBe(1);
  });

  it('cuts pending and playing effects on mute, then restores only an active match', () => {
    stadium();
    sfx.tackle(0.5);
    sfx.touchdown();
    sfx.perfect();
    setFeedback(false, true);
    expect(_test.voices()).toBe(0);
    expect(_test.outputLevel()).toBe(0);
    expect(recorded().every(s => s.stopped)).toBe(true);
    setFeedback(true, true);
    expect(_test.outputLevel()).toBe(1);
    expect(recorded('crowd-stadium')).toHaveLength(2);
    expect(recorded('thud')).toHaveLength(1);
    setFeedback(false, true);
    crowd.stop();
    setFeedback(true, true);
    expect(_test.bed()).toBeNull();
  });

  it('drops game-loop events while hidden and resumes the same crowd without a stale whistle', () => {
    const c = stadium();
    sfx.whistle();
    _test.pageHidden(true);
    expect(c.state).toBe('suspended');
    expect(recorded('whistle')[0].stopped).toBe(true);
    expect(_test.outputLevel()).toBe(0);
    sfx.kick();
    sfx.tackle(1);
    sfx.roar();
    crowd.swell(1);
    expect(c.resumes).toBe(0);
    expect(_test.voices()).toBe(0);
    expect(FakeCtx.made.oscillators).toBe(0);
    _test.pageHidden(false);
    expect(c.resumes).toBe(1);
    expect(recorded('crowd-stadium')).toHaveLength(1);
    expect(recorded('whistle')).toHaveLength(1);
    expect(_test.outputLevel()).toBe(1);
    sfx.whistle();
    expect(recorded('whistle')).toHaveLength(2);
  });
});

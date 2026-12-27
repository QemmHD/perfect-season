// Codex (OpenAI) · Actual bundled recordings and anonymous body proportions.
import { type Look, shapeFor } from './body';
import { clipMeta, frameAt, loadClips, mocapJoints, mocapJointsAt } from './mocap';
import { carryStance, dribbleStance, motionFor, SpriteBudget } from './motion';
import { type Joints, STAND, type V3 } from './rig';

const look: Look = {
  sport: 'nba', ht: 78, wt: 215, num: 1, hair: 0, skin: '#963', hairColor: '#000',
  jersey: '#fff', trim: '#000', shorts: '#fff', socks: '#fff', shoes: '#fff',
};
const dist = (a: V3, b: V3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const jump = (a: Joints, b: Joints) => Math.hypot(dist(a.ankleL, b.ankleL), dist(a.ankleR, b.ankleR)) / Math.SQRT2;
const duration = (name: string) => clipMeta(name).duration;
const locomotion = ['jog', 'run', 'sprint', 'ready', 'backpedal', 'shuffle', 'shuffle_l'];
const events = ['jumpshot', 'throw', 'catch_run', 'kick', 'dive', 'fall_forward', 'getup'];

describe('shared stride sampling', () => {
  beforeAll(async () => { await loadClips([...locomotion, ...events]); });

  it('limits sudden foot displacement across changes of pace and stance, including later frames', () => {
    for (const [a, b] of [['jog', 'run'], ['run', 'sprint'], ['sprint', 'run'], ['backpedal', 'shuffle'], ['shuffle_l', 'shuffle'], ['ready', 'jog']]) {
      const rate = Math.min(1.65, Math.max(0.7, Math.sqrt(clipMeta(a).root.speed / clipMeta(b).root.speed)));
      let peak = 0;
      for (let i = 0; i < 24; i++) {
        const memo = {};
        let prev = motionFor(memo, 0, { clip: a, ct: i / 24 * duration(a) }).joints(look);
        for (let frame = 1; frame <= 9; frame++) {
          const t = frame / 60;
          const ct = (i / 24 * duration(b) + t * rate) % duration(b);
          const next = motionFor(memo, t, { clip: b, ct }).joints(look);
          peak = Math.max(peak, jump(prev, next));
          prev = next;
        }
      }
      expect(peak, a + ' to ' + b).toBeLessThan(0.105);
    }
  });

  it('aligns the classic sprint and jog with the lead foot of the incoming stride', () => {
    for (const [a, b] of [['jog', 'run'], ['run', 'jog'], ['run', 'sprint'], ['sprint', 'run']]) {
      let prev = 0, aligned = 0;
      for (let i = 0; i < 48; i++) {
        const memo = {};
        const f = motionFor(memo, 0, { clip: a, ct: i / 48 * duration(a) }).frame(2, false);
        const initial = mocapJoints(a, f, look);
        const ct = (i / 48 * duration(b) + 1 / 60) % duration(b);
        const g = motionFor(memo, 1 / 60, { clip: b, ct }).frame(2, false);
        prev += jump(initial, mocapJoints(b, frameAt(b, ct, 2), look)) ** 2;
        aligned += jump(initial, mocapJoints(b, g, look)) ** 2;
      }
      expect(aligned, a + ' to ' + b).toBeLessThan(prev * 0.58);
    }
  });

  it('keeps native cadence through both sprint strides and wraps small sprites without a backward step', () => {
    for (const clip of locomotion) {
      const memo = {};
      const { frames } = clipMeta(clip);
      const coarse = new Set<number>(), fine = new Set<number>();
      let last = 0, maxStep = 0;
      for (let i = 0; i <= 480; i++) {
        const t = i / 480 * duration(clip);
        const m = motionFor(memo, t, { clip, ct: t % duration(clip) });
        const k = m.frame(3, false);
        coarse.add(k);
        fine.add(m.frame(3, true));
        maxStep = Math.max(maxStep, (k - last + frames) % frames);
        last = k;
      }
      expect(maxStep, clip).toBeLessThanOrEqual(4);
      expect(coarse.size).toBe(Math.round(frames / 3));
      expect(fine.size).toBe(['jog', 'run', 'sprint'].includes(clip) ? frames : coarse.size);
    }
  });

  it('preserves bone lengths and ground clearance through rapid reversals on different builds', () => {
    const bodies: Look[] = [look, { ...look, sport: 'soccer', ht: 67, wt: 140 }, { ...look, sport: 'nfl', ht: 76, wt: 316, pads: 1.25 }];
    for (const body of bodies) {
      const memo = Object.freeze({}), shape = shapeFor(body);
      let fraction = 0, min = Infinity, error = 0;
      for (let i = 0; i < 210; i++) {
        const clip = locomotion[Math.floor(i / 3) % locomotion.length];
        fraction = (fraction + 1 / 60 / duration(clip)) % 1;
        const j = motionFor(memo, i / 60, { clip, ct: fraction * duration(clip) }).joints(body);
        min = Math.min(min, j.ankleL.y - 0.024, j.ankleR.y - 0.024, j.toeL.y - 0.02, j.toeR.y - 0.02);
        error = Math.max(error, Math.abs(dist(j.kneeL, j.ankleL) - shape.shin), Math.abs(dist(j.hipR, j.kneeR) - shape.thigh),
          Math.abs(dist(j.shL, j.elL) - shape.upper), Math.abs(dist(j.pelvis, j.chest) - shape.spine));
      }
      expect(min).toBeGreaterThanOrEqual(-1e-6);
      expect(error).toBeLessThan(1e-6);
    }
  });

  it('grounds slow carriers and preserves pre-snap, contact, keeper and moving poses', () => {
    const slow = { key: 'ca0.5s', pose: STAND }, dribble = { key: 'dr0:0.5s', pose: STAND };
    const ready = carryStance(slow, 1, 3, true);
    expect(ready).toMatchObject({ clip: 'ready', ball: 'tuck', step: 3 });
    expect(carryStance(slow, 1, 3, false)).toBe(slow);
    expect(dribbleStance(dribble, 1, 3, 0, true)).toMatchObject({ clip: 'ready', dribble: 1 });
    expect(dribbleStance(dribble, 1, 3, 0.45, true)).toMatchObject({ clip: 'ready', dribble: 0 });
    expect(dribbleStance(dribble, 1, 3, 0.6, false)).toBe(dribble);
    for (const key of ['st3', 'st:coverage0.2', 'body-up:2:dr0', 'placekick:hold', 'screen', 'sn0.2']) {
      const pose = { key, pose: STAND };
      expect(carryStance(pose, 1, 3, true)).toBe(pose);
      expect(dribbleStance(pose, 1, 3, 0.6, true)).toBe(pose);
    }
    for (const clip of ['throw', 'dive', 'jumpshot', 'run', 'sprint']) {
      const existing = { key: '', pose: STAND, clip, ct: 0.1 };
      expect(carryStance(existing, 1, 3, true)).toBe(existing);
      expect(dribbleStance(existing, 1, 3, 0.6, true)).toBe(existing);
    }
  });

  it('keeps every action beat exact, including in mid transition', () => {
    for (const clip of events) {
      for (const ct of [0, ...Object.values(clipMeta(clip).events), duration(clip) * 0.9]) {
        const memo = {};
        motionFor(memo, 0, { clip: 'jog', ct: 0.4 }).joints(look);
        motionFor(memo, 0.016, { clip: 'run', ct: 0.34 }).joints(look);
        const m = motionFor(memo, 0.032, { clip, ct });
        expect(m.frame(3, true)).toBe(frameAt(clip, ct, 3));
        expect(m.joints(look)).toEqual(mocapJointsAt(clip, ct, look));
      }
    }
  });

  it('does not bleed across rewinds, duplicate draws, fallback poses, pinned jumps, off-screen gaps or athletes', () => {
    const memo = Object.freeze({ gait: Object.freeze({ frac: 0.6, t: 0.1 }) });
    const choice = Object.freeze({ clip: 'sprint', ct: 0.447 });
    const seed = () => {
      motionFor(memo, 1, { clip: 'run', ct: 0.39 }).joints(look);
      return motionFor(memo, 1.016, choice).joints(look);
    };
    const exact = mocapJointsAt('sprint', choice.ct, look);
    const first = seed();
    expect(motionFor(memo, 1.016, choice).joints(look)).toEqual(first);
    expect(motionFor({}, 1.032, choice).joints(look)).toEqual(exact);
    expect(motionFor(memo, 0.1, choice).joints(look)).toEqual(exact);
    seed();
    expect(motionFor(memo, 1.42, choice).joints(look)).toEqual(exact);
    seed();
    motionFor(memo, 1.032, {});
    expect(motionFor(memo, 1.048, choice).joints(look)).toEqual(exact);
    seed();
    expect(motionFor(memo, 1.032, { ...choice, ground: 'pin' }).joints(look))
      .toEqual(mocapJointsAt('sprint', choice.ct, look, { ground: 'pin' }));
  });
});

describe('classic sprite scheduling', () => {
  it('shares redraws under sustained cache misses without ever delaying the carrier', () => {
    for (const [count, limit, carrier] of [[10, 4, 0], [22, 4, 9], [22, 3, -1], [22, 5, -1]]) {
      const budget = new SpriteBudget(), stale = Array(count).fill(0);
      let longest = 0, peak = 0;
      for (let frame = 0; frame < 120; frame++) {
        budget.begin(limit);
        let draws = 0;
        for (let i = 0; i < count; i++) {
          if (budget.take(String(i), i === carrier)) {
            draws++;
            stale[i] = 0;
          } else longest = Math.max(longest, ++stale[i]);
        }
        peak = Math.max(peak, draws);
        if (carrier >= 0) expect(stale[carrier]).toBe(0);
      }
      // First-frame carrier exemption is the same as in the old renderer.
      expect(peak).toBeLessThanOrEqual(limit + (carrier >= 0 ? 1 : 0));
      expect(longest).toBeLessThan(Math.ceil(count / (limit - 1)));
    }
  });

  it('serves a dribbler drawn last while keeping the soccer budget hard', () => {
    const budget = new SpriteBudget();
    for (let frame = 0; frame < 90; frame++) {
      budget.begin(3);
      let n = 0;
      for (let i = 0; i < 21; i++) if (budget.take(String(i), false)) n++;
      const drew = budget.take('21', false, true);
      expect(n + Number(drew)).toBeLessThanOrEqual(3);
      if (frame > 0) expect(drew).toBe(true);
    }
  });

  it('returns reserved slots on cache hits and forgets players who left the screen', () => {
    const budget = new SpriteBudget();
    budget.begin(2);
    expect(budget.take('1', false)).toBe(true);
    expect(budget.take('2', false)).toBe(true);
    expect(budget.take('3', false)).toBe(false);
    budget.begin(2);
    budget.cached('3');
    expect(budget.take('1', false)).toBe(true);
    expect(budget.take('2', false)).toBe(true);
    expect(budget.take('4', false)).toBe(false);
    budget.begin(2);
    budget.begin(2);
    expect(budget.take('1', false)).toBe(true);
    expect(budget.take('2', false)).toBe(true);
  });
});

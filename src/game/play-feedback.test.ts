import { describe, it, expect } from 'vitest';
import {
  basketballFeedback,
  footballFeedback,
  soccerFeedback,
  releaseText,
} from './play-feedback';
import type { Possession } from './hoops2/types';
import type { Play } from './football2/types';
import type { Attack } from './soccer2/types';
describe('actual-play coach feedback', () => {
  it('keeps clipped basketball timing distinct from full soccer timing', () => {
    expect(releaseText(-65, false)).toBe('65 ms early');
    expect(releaseText(250, false, true)).toBe('250+ ms late');
    expect(releaseText(350, false)).toBe('350 ms late');
    expect(releaseText(0, true)).toBe('Perfect · on time');
  });
  it('uses the actual contest and timing without rerolling or altering the possession', () => {
    const p = {
      lastShot: {
        kind: 'three',
        contest: 'heavy',
        greened: false,
        off: 0.26,
        make: false,
      },
      end: { kind: 'miss', text: 'OFF THE RIM' },
      passes: 2,
      rand: () => {
        throw Error('feedback must never roll');
      },
    } as unknown as Possession;
    const before = JSON.stringify(p),
      read = basketballFeedback(p);
    expect(read.result).toBe('OFF THE RIM');
    expect(read.facts).toContainEqual({
      label: 'Release',
      value: '65 ms late',
    });
    expect(read.facts).toContainEqual({
      label: 'Coverage',
      value: 'Heavy contest',
    });
    expect(read.next).toContain('Create space');
    expect(JSON.stringify(p)).toBe(before);
  });
  it('does not blame an old shot when an offensive rebound ends in a turnover', () => {
    const read = basketballFeedback({
      lastShot: {
        kind: 'three',
        contest: 'open',
        greened: true,
        off: 0,
        make: false,
      },
      end: { kind: 'steal', text: 'STRIPPED' },
      passes: 1,
    } as unknown as Possession);
    expect(read.facts.some((f) => f.label === 'Release')).toBe(false);
    expect(read.next).toContain('pass lane');
  });
  it('reports actual run type, coverage, gain and stamina with a relevant next action', () => {
    const read = footballFeedback({
      call: 'run',
      run: 'outside',
      coverage: 'zone',
      stamina: 0.18,
      end: { kind: 'tackle', gain: 1.7, text: 'TACKLED', caught: false },
    } as unknown as Play);
    expect(read.facts).toContainEqual({ label: 'Gain', value: '+2 yd' });
    expect(read.facts).toContainEqual({
      label: 'Energy at whistle',
      value: '18%',
    });
    // nfl-3 (P-4): burst is the stick's ring now, not a BURST button
    expect(read.next).toContain('Save the burst');
  });
  it('teaches what the end did, the real decision and the pocket escape without adding rows', () => {
    const p = {
      call: 'run', run: 'option', coverage: 'man', stamina: 1,
      option: { crash: true, edge: 11, keep: false },
      end: { kind: 'tackle', text: 'TACKLED', gain: -2 },
    } as unknown as Play;
    const give = footballFeedback(p);
    expect(give.facts).toHaveLength(4);
    expect(give.facts).toContainEqual({ label: 'Run', value: 'RB handoff' });
    expect(give.facts).toContainEqual({ label: 'Read Option', value: 'End crashed' });
    expect(give.next).toContain('KEEP');
    p.option!.keep = true;
    p.option!.crash = false;
    const keep = footballFeedback(p);
    expect(keep.facts).toContainEqual({ label: 'Run', value: 'QB keeper' });
    expect(keep.next).toContain('Wait for the handoff');
    expect(footballFeedback(p, { text: 'FLAG', flag: { kind: 'hold', by: 'O' } }).next).toContain('flag changed');
    const sack = { ...p, option: undefined, call: 'pass', concept: 'mesh', end: { kind: 'sack', gain: -4 } } as unknown as Play;
    expect(footballFeedback(sack).next).toContain('tap EVADE');
    sack.evade = { at: 2.1, dir: { x: -1, y: 0 } };
    expect(footballFeedback(sack).next).toContain('nearest open receiver');
  });
  it('distinguishes an accepted flag from the raw play gain', () => {
    const read = footballFeedback(
      {
        call: 'pass',
        concept: 'flood',
        coverage: 'man',
        stamina: 1,
        end: { kind: 'incomplete', gain: 0, text: 'INCOMPLETE', caught: false },
      } as unknown as Play,
      { text: 'FLAG · FIRST DOWN', flag: { kind: 'def-holding', by: 'D' } },
    );
    expect(read.result).toBe('FLAG · FIRST DOWN');
    expect(read.facts).toContainEqual({
      label: 'Gain before flag',
      value: '0 yd',
    });
    expect(read.next).toContain('flag changed');
  });
  it('reports real soccer timing and assisted aim while distinguishing offside from a shot miss', () => {
    const a = {
      scenario: 'counter',
      stamina: 0.73,
      end: { kind: 'S', text: 'SAVED BY KEEPER' },
      lastShot: { kind: 'shot', off: -0.025, greened: true, assisted: true },
    } as unknown as Attack;
    const read = soccerFeedback(a);
    expect(read.facts).toContainEqual({
      label: 'Release',
      value: 'Perfect · 25 ms early',
    });
    expect(read.facts).toContainEqual({ label: 'Aim', value: 'Assisted' });
    expect(read.result).toBe('SAVED BY KEEPER');
    a.end!.kind = 'O';
    expect(soccerFeedback(a).next).toContain('last defender');
    expect(soccerFeedback(a).facts.some((f) => f.label === 'Release')).toBe(false);
  });
  it('distinguishes driven misses, accurate saves, keeper claims and losing the rebound', () => {
    const a = {
      scenario: 'counter', stamina: 0.72, ball: { flight: { kind: 'shot' } },
      end: { kind: 'W', text: 'WIDE · GOAL KICK' },
      lastShot: { kind: 'shot', driven: true, speed: 27.8, off: 0, greened: true, assisted: false,
        aim: { x: 36.7, h: 1 }, cross: { x: 38.2, h: 1.2 }, gkX: 34 },
    } as unknown as Attack;
    const wide = soccerFeedback(a);
    expect(wide.facts).toContainEqual({ label: 'Shot', value: 'Power strike' });
    expect(wide.facts).toContainEqual({ label: 'Ball speed', value: '100 km/h' });
    expect(wide.next).toContain('inside the post');
    a.end!.text = 'OVER THE BAR · GOAL KICK';
    expect(soccerFeedback(a).next).toContain('lower');
    Object.assign(a.end!, { kind: 'S', text: 'SAVED · HELD BY KEEPER' });
    expect(soccerFeedback(a).next).toContain('moving the keeper');
    a.lastShot!.aim.x = 34.2;
    expect(soccerFeedback(a).next).toContain('open post');
    a.lastShot!.assisted = true;
    expect(soccerFeedback(a).next).toContain('moving the keeper');
    a.end!.text = 'KEEPER CLAIMS';
    expect(soccerFeedback(a).next).toContain('cutback');
    a.end!.text = 'SMOTHERED BY KEEPER';
    expect(soccerFeedback(a).next).toContain('Shoot sooner');
    Object.assign(a.end!, { kind: 'L', text: 'TACKLED BY MARKER' });
    expect(soccerFeedback(a).next).toContain('sprint');
    expect(soccerFeedback(a).facts.map((f) => f.label)).toEqual(['Attack', 'Sprint energy']);
  });
  it('gives actionable direction for early and late releases and credits a goal', () => {
    const a = {
      scenario: 'counter', stamina: 1, ball: { flight: { kind: 'shot' } }, shotBy: 4,
      end: { kind: 'W', text: 'WIDE · GOAL KICK' },
      lastShot: { kind: 'shot', by: 4, driven: true, off: -0.12, greened: false, cross: { x: 38.5, h: 0.9 } },
    } as unknown as Attack;
    expect(soccerFeedback(a).next).toContain('longer');
    a.lastShot!.off = 0.12;
    expect(soccerFeedback(a).next).toContain('sooner');
    Object.assign(a.end!, { kind: 'G', text: 'GOAL' });
    a.lastShot!.cross!.x = 36;
    expect(soccerFeedback(a).next).toContain('wind-up');
  });
  it('does not invent a measured release for an automatic dunk', () => {
    const read = basketballFeedback({
      lastShot: {
        kind: 'dunk',
        contest: 'open',
        greened: false,
        off: 0,
        make: true,
      },
      end: { kind: 'make', text: 'DUNK' },
      passes: 0,
    } as unknown as Possession);
    expect(read.facts).toContainEqual({
      label: 'Release',
      value: 'Automatic finish',
    });
    expect(read.next).not.toContain('green');
  });
});

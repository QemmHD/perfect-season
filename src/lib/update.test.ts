// Codex (OpenAI). Only an unambiguous, later installed build can trigger
// offline recovery. A hash, arbitrary server text or a sibling isn't a clock.
import { describe, it, expect } from 'vitest';
import { laterBuild } from './update';

describe('offline release ordering', () => {
  const here = '20261228.0130-af572d5';
  it('accepts a later minute across hour, date and year boundaries', () => {
    for (const id of ['20261228.0131-af572d5','20261228.0200-abcdef0','20261229.0000-local','20270101.0000-0000000']) {
      expect(laterBuild(here,id)).toBe(true);
    }
  });
  it('leaves same-minute hashes, older workers, and unrelated replies alone', () => {
    for (const id of ['20261228.0130-fffffff','20261228.0129-fffffff',here,'dev','20261228.0200-abcdef0-debug',
      '20261228.0200-other','',null,undefined,{ version:here },20261229]) {
      expect(laterBuild(here,id)).toBe(false);
    }
    expect(laterBuild('dev',here)).toBe(false);
  });
});

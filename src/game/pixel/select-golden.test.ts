// Astra · Codex (OpenAI). The pre-Astra selection fingerprints still live on the
// restore branch. A look now includes the season record and equipment. The new
// moves and the changed length of plays also change the number of samples. Keep
// exact counts and hashes for the same seeded games. See docs/ASTRA.md.
import { SPORT } from '../../engine/sport';
import { goldenNba, goldenNfl } from './select-golden.helpers';
import * as nba from './select-nba';
import * as nfl from './select-nfl';

describe.skipIf(SPORT !== 'nba')('select-nba: Astra player selection', () => {
  it('hashes every body, every other frame of 3 seeded games to the Astra digest', async () => {
    const r = await goldenNba(nba);
    expect(r.samples).toBe(94300);
    expect(r.digest).toBe('b599545a');
  }, 120000);
});

describe.skipIf(SPORT !== 'nfl')('select-nfl: Astra player selection', () => {
  it('hashes every body, every other frame of 2 seeded games to the Astra digest', async () => {
    const r = await goldenNfl(nfl);
    expect(r.samples).toBe(75746);
    expect(r.digest).toBe('13a360ac');
  }, 120000);
});

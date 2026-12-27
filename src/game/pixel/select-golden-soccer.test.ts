// Astra · Codex (OpenAI). The pre-Astra selection fingerprints still live on the
// restore branch. A look now includes the season record and equipment. The new
// moves and the changed length of plays also change the number of samples. Keep
// exact counts and hashes for the same seeded games. See docs/ASTRA.md.
import { SOCCER } from '../../engine/sport';
import { goldenSoccer } from './select-golden.helpers';
import * as soccer from './select-soccer';

describe.skipIf(!SOCCER)('select-soccer: Astra player selection', () => {
  it('hashes every body, every other frame of 16 seeded attacks to the Astra digest', async () => {
    const r = await goldenSoccer(soccer);
    expect(r.samples).toBe(33201);
    expect(r.digest).toBe('9ad05fb8');
  }, 120000);
});

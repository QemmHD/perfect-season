// Codex (OpenAI). Local test keys only. Never start a relay subscription.
import { describe, it, expect, vi } from 'vitest';
import { generateSecretKey, getPublicKey, verifyEvent } from 'nostr-tools/pure';
import { SPORT } from '../engine/sport';
import { freshProfile } from '../lib/profile';
import { giftOf, prepareGift, sendGift } from '../net/gifts';
import { pool as network } from '../net/nostr';
import { withGift } from '../net/gift-apply';
import { getPool } from '../ut/pool';
import { openPack } from '../ut/packs';
import { STANDOUT_COUNT } from '../ut/standouts';
import { awardEditions, editionLabel } from './AdminPlayerPicker';

describe('Admin gifts · ' + SPORT, () => {
  it('keeps a timeout retry identical and makes an edited send a fresh gift', async () => {
    const publish = vi.spyOn(network, 'publish').mockResolvedValueOnce(0).mockResolvedValue(1);
    try {
      const owner = generateSecretKey(), recipients = [getPublicKey(generateSecretKey())];
      const draft = { coins: 25, note: 'Original', packs: { icon: 1, captains: 1 } };
      const retry = prepareGift(owner, recipients, draft);
      expect(await retry()).toBe(0);
      draft.note = 'Edited';
      draft.packs.icon = 3;
      recipients.push(getPublicKey(generateSecretKey()));
      expect(await retry()).toBe(1);
      expect(await sendGift(owner, recipients, draft)).toBe(1);
      const events = publish.mock.calls.map(([e]) => e);
      expect(events.length).toBe(3);
      expect(events.every(e => verifyEvent(e))).toBe(true);
      expect(JSON.stringify(events[0]) === JSON.stringify(events[1])).toBe(true);
      expect(events[0].id !== events[2].id).toBe(true);
      expect(events.map(e => e.tags.filter(t => t[0] === 'p').length)).toEqual([1, 1, 2]);
      const [original, replay, edited] = events.map(e => giftOf(e, getPublicKey(owner))!);
      expect(original.note).toBe('Original');
      expect(edited.note).toBe('Edited');
      const first = withGift(freshProfile(), original, original.id);
      expect(withGift(first, replay, replay.id) === first).toBe(true);
      const next = withGift(first, edited, edited.id);
      expect(next.coins - first.coins).toBe(25);
      expect(next.ut.packs.length).toBe(6);
    } finally {
      publish.mockRestore();
    }
  });

  it('finds and opens real weekly and landmark cards by exact edition', async () => {
    const pool = await getPool();
    const cards = awardEditions(pool, '2026-W49');
    expect(cards.some(c => c.tier === 'spotlight' || c.tier === 'program')).toBe(false);
    expect(cards.filter(c => c.tier === 'standout').length).toBe(STANDOUT_COUNT[SPORT]);
    expect(cards.some(c => c.tier === 'landmark')).toBe(SPORT !== 'soccer');
    expect(cards.some(c => c.tier === 'goat')).toBe(SPORT !== 'soccer');
    expect(new Set(cards.map(c => c.line.id)).size).toBe(cards.length);
    for (const c of cards.filter(c => c.tier === 'standout' || c.tier === 'landmark')) {
      const gift = { coins: 0, note: '', packs: {}, player: { cardId: c.line.id, name: c.line.name, count: 1 } };
      const pack = withGift(freshProfile(), gift).ut.packs[0];
      expect(openPack(pool, pack.kind, 'fixture', '2027-W02')[0].line.id).toBe(c.line.id);
      expect(editionLabel(c)).toContain(c.line.name);
      if (c.tier === 'standout') expect(editionLabel(c)).toContain('2026-W49');
    }
  }, 120000);
});

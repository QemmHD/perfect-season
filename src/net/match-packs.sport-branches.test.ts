// Codex (OpenAI). Offline round-trips only. A local fixture signs with a disposable key.
import { generateSecretKey, getPublicKey, verifyEvent } from 'nostr-tools/pure';
import { SPORT } from '../engine/sport';
import { freshProfile } from '../lib/profile';
import { migrateUt } from '../ut/state';
import { snapshotPack } from '../admin/catalog';
import { contentOf, giftEvent, giftOf, MAX_GIFT_PACKS } from './gifts';
import { giftText, withGift } from './gift-apply';

const sk = generateSecretKey(), pk = getPublicKey(sk);
const recipient = 'ab'.repeat(32);
const payload = { coins: 0, packs: { lockdown: 2, primetime: 1 }, note: 'Good luck' };

describe('Game Changers · isolated gifts', () => {
  it('leaves old clients nothing to consume, then queues each pack once after update', () => {
    const e = giftEvent(sk, [recipient], payload, 'example0001');
    expect(verifyEvent(e)).toBe(true);
    expect(giftOf(e)).toBeNull();
    expect(e.tags).toContainEqual(['p', recipient]);
    expect(e.tags.some(t => t[0] === 't' && t[1].startsWith('ps1-gift-studio'))).toBe(true);
    const wire = JSON.parse(e.content);
    expect(wire.recipes).toEqual({});
    // A pre-update build skips both unknown keys and ignores note-only content.
    const old = { ...wire, packs: { ...wire.packs } };
    delete old.packs.lockdown;
    delete old.packs.primetime;
    expect(contentOf(old)).toBeNull();
    const received = giftOf(e, pk)!;
    expect(received.packs).toEqual(payload.packs);
    expect(giftText(received)).toBe('2 Lockdown packs and 1 Prime Time pack');
    const initial = withGift(freshProfile(), { coins: 14, note: '', packs: { captains: 1, icon: 1 } }, 'old');
    const next = withGift(initial, received, received.id);
    expect(next.coins).toBe(initial.coins);
    expect(next.ut.owned).toEqual(initial.ut.owned);
    expect(next.ut.packs.slice(0, 2)).toEqual(initial.ut.packs);
    expect(migrateUt(JSON.parse(JSON.stringify(next.ut))).packs.map(p => p.kind))
      .toEqual([snapshotPack(SPORT, 'captains'), 'admin-icon', 'lockdown', 'lockdown', 'primetime']);
    expect(withGift(next, received, received.id)).toBe(next);
    expect(withGift(freshProfile(), payload).ut.packs.map(p => p.kind)).toEqual(['lockdown', 'lockdown', 'primetime']);
  });
  it('declines mixed, wrong-sport, broadcast and multiple-recipient payloads while preserving old routes', () => {
    const id = 'example0002';
    const mixed = { ...payload, coins: 100 };
    expect(() => giftEvent(sk, [recipient], mixed, id)).toThrow(/separately/);
    expect(() => giftEvent(sk, [recipient], { ...payload, packs: { ...payload.packs, gold: 2 } }, id)).toThrow(/separately/);
    expect(() => giftEvent(sk, 'all', payload, id)).toThrow(/separately/);
    expect(() => giftEvent(sk, [recipient, pk], payload, id)).toThrow(/separately/);
    const e = giftEvent(sk, [recipient], payload, id);
    const other = ['nba', 'nfl', 'soccer'].find(s => s !== SPORT);
    expect(giftOf({ ...e, content: JSON.stringify({ ...JSON.parse(e.content), sport: other }) }, pk)).toBeNull();
    expect(giftOf({ ...e, tags: [...e.tags, ['p', pk]] }, pk)).toBeNull();
    expect(contentOf({ packs: { lockdown: 1200, primetime: -2 } })?.packs).toEqual({ lockdown: MAX_GIFT_PACKS });
    const classic = { coins: 50, packs: { gold: 1, icon: 2 }, note: '' };
    expect(giftOf(giftEvent(sk, 'all', classic, id), pk)).toMatchObject(classic);
  });
});

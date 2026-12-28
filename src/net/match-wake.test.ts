// Codex (OpenAI). Two MatchConn instances with local delivery only. Pause live updates,
// retain the last stored score and let the returning phone query it, as on a frozen tab.
import { afterEach, expect, it, vi } from 'vitest';
import { MatchConn, type MatchState } from './match';
import { MatchClock } from '../game/match-wait';
import { settleInputs } from '../game/progress';

interface Note { kind: number; tags: string[][]; content: string; pubkey: string }
const fake = vi.hoisted(() => ({
  live: true, healthy: true, sender: 'home',
  stored: new Map<string, Note>(),
  subscribers: new Set<(note: Note) => void>(),
}));

vi.mock('./nostr', () => ({
  NET_ON: true, NS_SUFFIX: '-test', KIND_APP: 1, KIND_MATCH: 2,
  KIND_PRESENCE: 3, KIND_HANDSHAKE: 4, KIND_QUEUE: 5,
  myPubkey: () => fake.sender,
  sign: (kind: number, tags: string[][], content: string) => ({ kind, tags, content, pubkey: fake.sender }),
  tagValue: (e: Note, k: string) => e.tags.find(t => t[0] === k)?.[1],
  query: async () => Array.from(fake.stored.values()),
  pool: {
    healthy: () => fake.healthy,
    subscribe: (_: unknown, fn: (e: Note) => void) => {
      fake.subscribers.add(fn);
      return { close: () => fake.subscribers.delete(fn) };
    },
    publish: (e: Note) => {
      if (e.kind === 1) fake.stored.set(e.pubkey, e);
      else if (fake.live) fake.subscribers.forEach(push => push(e));
    },
  },
}));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  fake.stored.clear();
  fake.subscribers.clear();
});

it('recovers a completed score after an outage without taking over or writing another result', async () => {
  vi.useFakeTimers();
  const page = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  vi.stubGlobal('document', page);
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('navigator', { onLine: true });
  const phone = (me: string, rival: string) => {
    const heard: MatchState[] = [];
    const conn = new MatchConn({
      seed: 'fixture', matchId: 'test', host: me === 'home',
      opp: { pubkey: rival, name: rival, level: 1 },
    }, state => heard.push(state));
    fake.sender = me;
    conn.start();
    return { conn, last: () => heard[heard.length - 1] };
  };
  const home = phone('home', 'away'), away = phone('away', 'home');
  const played = { score: 7, drive: 3, done: true, ends: ['TD', 'INT', 'PUNT'] };
  const reply = { score: 10, drive: 3, done: true, ends: ['FG', 'PUNT', 'TD'] };
  fake.sender = 'home';
  home.conn.update(s => ({ ...s, arcade: played }));
  expect(away.last().arcade).toMatchObject(played);
  const timer = new MatchClock();
  const sample = () => timer.check(Date.now(), {
    done: true, taken: false, gone: home.conn.gone(), rival: home.last().arcade ?? null,
  }, page.visibilityState === 'visible', home.conn.connected());
  expect(sample().takeOver).toBe(false);

  fake.live = fake.healthy = false;
  page.visibilityState = 'hidden';
  page.dispatchEvent(new Event('visibilitychange'));
  expect(sample().reconnecting).toBe(true);
  fake.sender = 'away';
  away.conn.update(s => ({ ...s, arcade: reply }));
  away.conn.close(false);
  vi.setSystemTime(Date.now() + 180000);
  expect(sample().takeOver).toBe(false);
  expect(home.last().arcade).toBeFalsy();

  fake.live = fake.healthy = true;
  page.visibilityState = 'visible';
  page.dispatchEvent(new Event('visibilitychange'));
  expect(sample()).toMatchObject({ takeOver: false, reconnecting: true, canLeave: false });
  await Promise.resolve();
  expect(home.last().arcade).toMatchObject(reply);
  expect(sample()).toMatchObject({ takeOver: false, reconnecting: false, canLeave: false });
  const opts = { soccer: false, online: true, forfeit: null, watchFF: false };
  const first = settleInputs({ ...opts, mine: played, rivalLive: home.last().arcade });
  const other = settleInputs({ ...opts, mine: reply, rivalLive: away.last().arcade });
  expect(first.final?.map(r => r.score)).toEqual([7, 10]);
  expect(other.final?.map(r => r.score)).toEqual([10, 7]);
  expect(JSON.parse(fake.stored.get('home')!.content).arcadeTook).toBeUndefined();
  home.conn.close(false);
  expect(fake.subscribers.size).toBe(0);
  expect(home.conn.connected()).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
});

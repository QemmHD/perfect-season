// Codex (OpenAI). Keep each player's selected role across both phones.
import { describe, expect, it } from 'vitest';
import { hashString } from '../../engine/rng';
import {
  FORMATIONS,
  SOCCER_FORMATIONS,
  rateSquad,
  setSoccerFormation,
  soccerFormationNow,
  type Formation
} from '../../ut/squad';
import {
  lineupOf, pitchCardsOf, ratingOf, squadFromWire, squadToWire, teamsOf,
  type SquadCards
} from '../../ut/teams';
import type { Pool } from '../../ut/pool';
import type { CardLine } from '../../ut/types';
import { agreedShootout, aiProgressFor, cardPlayer, cardSquad, type CardForPitch } from './arcade';
import { kickOff, offsideLine, setupAttack, step } from './engine';
import { elevenOf, squadOvr } from './ratings';
import { takers } from './shootout';
import { cardsFor } from './squads.test-util';

const home = { name: 'Mine', abbr: 'YOU', c1: '#123', c2: '#456' };
const away = { name: 'Rival', abbr: 'OPP', c1: '#789', c2: '#abc' };

/** Give a winger the highest rating at striker too. A sort by overall
 * used to displace the selected striker and swap the user's flanks. */
function cards(formation: Formation, id = 'home'): CardForPitch[] {
  const players = cardsFor(id, 76);
  return SOCCER_FORMATIONS[formation].map(({ id: slot, pos }, i) => {
    const extra = pos === 'W' ? ['ST', 'W'] : pos === 'FB' ? ['CB', 'FB'] : [pos!];
    return { ...players[i], formation, slot, pos: extra, ovr: pos === 'W' ? 93 : players[i].ovr };
  });
}

function squad(formation: Formation, id: string): SquadCards {
  return Object.fromEntries(cards(formation, id).map((c, i) => {
    const line: CardLine = {
      id: 'soccer:season:2020:' + c.pid + ':SYN', pid: c.pid, name: c.name,
      sport: 'soccer', kind: 'season', fr: c.fr, season: c.season, abbr: c.abbr,
      teamName: c.teamName, c1: c.c1, c2: c.c2, ht: c.ht, wt: null, num: c.num,
      games: 30, starts: 29, stats: {}, rk: {}, honors: [], pos: c.pos.slice(),
      fixedOvr: c.ovr, fixedFace: Object.values(c.attrs)
    };
    return [c.slot!, { line, level: 1 + (i % 5) }];
  }));
}

function seat(a: Formation, b: Formation) {
  const mine = squad(a, 'home'), theirs = squad(b, 'away');
  const byId = new Map([...Object.values(mine), ...Object.values(theirs)].map(({ line }) => [line.id, line]));
  const pool: Pool = {
    sport: 'soccer', lines: [...byId.values()], byId, base: new Map(),
    print: 'synthetic', buckets: {} as Pool['buckets']
  };
  const cross = (s: SquadCards) => squadFromWire(pool, squadToWire(s).reverse());
  const host = teamsOf('soccer', mine, cross(theirs), 'same').soccerCards!;
  const guest = teamsOf('soccer', theirs, cross(mine), 'same').soccerCards!;
  return {
    mine, theirs, host, guest,
    us: cardSquad(host.us, home),
    them: cardSquad(host.them, away),
    theirUs: cardSquad(guest.them, away),
    theirThem: cardSquad(guest.us, home)
  };
}

describe('Ultimate Team tactical slots', () => {
  it('keeps every selected role, player, level and match stat on the wire and the pitch', () => {
    const previous = soccerFormationNow();
    try {
      for (const formation of FORMATIONS) {
        const sq = squad(formation, 'roles');
        const original = JSON.stringify(sq);
        const pitch = pitchCardsOf(sq);
        const team = cardSquad([...pitch].reverse(), home);
        expect(team.shape?.formation).toBe(formation);
        const players = elevenOf(team);
        expect(new Set(players.map((p) => p.id)).size).toBe(11);
        expect(new Set(takers(team).map((p) => p.id)).size).toBe(11);
        for (const slot of SOCCER_FORMATIONS[formation]) {
          const c = pitch.find((p) => p.slot === slot.id)!;
          const p = team.shape!.slots[slot.id];
          expect(p.pos).toBe(slot.pos);
          expect(p.pos2).toEqual(c.pos);
          expect(p.id).toBe(cardPlayer(c).id);
          expect(players).toContain(p);
          expect(p.a).toEqual(c.attrs);
          expect(p.ovr).toBe(c.ovr);
        }
        expect(squadOvr(team)).toBeCloseTo(pitch.reduce((n, p) => n + p.ovr, 0) / 11);
        const rating = rateSquad('soccer', lineupOf(sq), formation);
        for (const editor of FORMATIONS) {
          setSoccerFormation(editor);
          expect(ratingOf('soccer', sq)).toEqual(rating);
          expect(soccerFormationNow()).toBe(editor);
        }
        expect(JSON.stringify(sq)).toBe(original);
      }
    } finally {
      setSoccerFormation(previous);
    }
  });

  it('keeps short sides, exhibitions and both UT Draft elevens on the legacy path', () => {
    const short = squad('4-4-2', 'short');
    delete short.LCM;
    delete short.RST;
    expect(cardSquad(pitchCardsOf(short), home).shape).toBeUndefined();
    expect(ratingOf('soccer', short)).toEqual(rateSquad('soccer', lineupOf(short)));
    const untagged = cardsFor('open', 75);
    expect(cardSquad(untagged, home).shape).toBeUndefined();
    const mixed = cards('4-3-3');
    mixed[2].slot = 'RWB';
    expect(cardSquad(mixed, home).shape).toBeUndefined();
    const dup = squad('3-5-2', 'duplicate');
    dup.RST = dup.LST;
    expect(pitchCardsOf(dup).every((c) => !c.slot && !c.formation)).toBe(true);
    const draft = teamsOf('soccer', squad('4-4-2', 'a'), squad('3-5-2', 'b'), 'draft', false);
    for (const side of [draft.soccerCards!.us, draft.soccerCards!.them]) {
      expect(cardSquad(side, home).shape).toBeUndefined();
    }
  });

  it('fields the correct side of the XI on both mirrors, including defenders and keeper', () => {
    for (const f of FORMATIONS) for (const g of FORMATIONS) {
      const { us, them } = seat(f, g);
      for (const side of [-1, 1]) {
        for (const scenario of ['build', 'wide', 'counter', 'corner', 'freekick', 'penalty'] as const) {
          const a = setupAttack(scenario, us, them, 'both:' + scenario, { side });
          const open = !a.setPiece;
          const player = a.bodies[a.ctrl];
          expect(player.side).toBe('A');
          expect(a.bodies.filter((q) => q.role === 'gk').map((q) => q.p)).toEqual([them.gk]);
          for (const team of ['A', 'D'] as const) {
            const all = team === 'A' ? us : them;
            const bodies = a.bodies.filter((b) => b.side === team);
            expect(new Set(bodies.map((b) => b.p.id)).size).toBe(bodies.length);
            expect(bodies.every((b) => elevenOf(all).includes(b.p))).toBe(true);
            if (!open) continue;
            for (const b of bodies) {
              expect(all.shape!.slots[b.slot]).toBe(b.p);
              const flank = b.slot[0] === 'L' ? -1 : b.slot[0] === 'R' ? 1 : 0;
              if (flank) expect((b.x - 34) * flank * (team === 'A' ? 1 : -1)).toBeGreaterThan(0);
              if (team === 'A') expect(b.y).toBeLessThanOrEqual(offsideLine(a));
            }
          }
          if (scenario === 'wide') {
            const wing = f === '3-5-2' ? 'WB' : f === '4-4-2' ? 'M' : 'W';
            expect(player.slot).toBe((side === 1 ? 'L' : 'R') + wing);
          }
          if (scenario === 'build' || scenario === 'wide') {
            const front = a.bodies.filter((b) => b.side === 'A' && b.slot.endsWith('ST'));
            expect(front).toHaveLength(f === '4-4-2' || f === '3-5-2' ? 2 : 1);
            const centre = a.bodies.filter((b) => b.side === 'D' && b.slot.endsWith('CB'));
            expect(centre).toHaveLength(g === '3-5-2' ? 3 : 2);
          }
        }
      }
    }
  });

  it('starts open play with separated players, central defenders and clear outlets', () => {
    for (const f of FORMATIONS) for (const g of FORMATIONS) {
      const { us, them } = seat(f, g);
      for (const scenario of ['build', 'wide', 'counter'] as const) {
        for (let i = 0; i < 12; i++) {
          const a = setupAttack(scenario, us, them, 'probe:' + i, { side: i % 2 ? -1 : 1 });
          const separated = a.bodies.every((b) =>
            a.bodies.every((q) => q === b || Math.hypot(q.x - b.x, q.y - b.y) >= 1.5)
          );
          expect(separated, f + ' v ' + g + ', ' + scenario + ' ' + i).toBe(true);
          expect(a.bodies.filter((b) => b.side === 'A')).toHaveLength(scenario === 'counter' ? 4 : 6);
          expect(a.bodies.filter((b) => b.role === 'def')).toHaveLength(scenario === 'counter' ? 4 : 6);
        }
      }
    }
  });

  it('maintains a cutback option, paired forwards and outlets after kickoff', () => {
    for (const f of FORMATIONS) {
      const { us, them } = seat(f, '4-3-3');
      const a = setupAttack('build', us, them, 'support', { side: 1 });
      kickOff(a);
      for (let i = 0; i < 48; i++) step(a, 1 / 60, { x: 0, y: 0.65 });
      const body = (slot: string) => a.bodies.find((b) => b.side === 'A' && b.slot === slot)!;
      if (f === '4-2-3-1') {
        expect(body('CAM').y).toBeGreaterThan(body('LDM').y);
        expect(body('CAM').y).toBeLessThan(body('ST').y);
        expect(body('RDM').y).toBeLessThan(body('LDM').y);
      }
      if (f === '4-4-2' || f === '3-5-2') {
        expect(body('RST').x - body('LST').x).toBeGreaterThan(8);
        expect(body('LST').y).toBeGreaterThan(body(f === '4-4-2' ? 'LM' : 'LWB').y);
      }
      if (f === '4-3-3') expect(body('CDM').y).toBeLessThan(body('LCM').y);
      expect(a.bodies.every((b) => Number.isFinite(b.vx + b.vy + b.x + b.y))).toBe(true);
    }
  });

  for (const formation of FORMATIONS) {
    it('agrees from both seats against all four formations with ' + formation, () => {
      for (const opponent of FORMATIONS) {
        const { us, them, theirUs, theirThem, mine, host, guest } = seat(formation, opponent);
        expect(host.us).toEqual(guest.them);
        expect(host.them).toEqual(guest.us);
        const seed = 'h2h:' + formation + ':' + opponent;
        const key = seed + ':sim:' + hashString(JSON.stringify(squadToWire(mine)));
        const a = aiProgressFor(us, them, key, 0.6, 1, { rival: false, online: true });
        const b = aiProgressFor(theirUs, theirThem, key, 0.6, 1, { rival: true, online: true });
        expect(b).toEqual(a);
        const take = seed + ':takeover';
        const rival = aiProgressFor(them, us, take, 0.88, 1, { rival: true, online: true });
        const own = aiProgressFor(theirThem, theirUs, take, 0.88, 1, { rival: false, online: true });
        expect(rival).toEqual(own);
        const homePens = agreedShootout(us, them, seed, true);
        const awayPens = agreedShootout(theirThem, theirUs, seed, false);
        expect(awayPens.scored).toEqual(homePens.scored);
        expect(awayPens.us).toBe(homePens.them);
        expect(awayPens.them).toBe(homePens.us);
        expect(awayPens.winner).not.toBe(homePens.winner);
      }
    });
  }
});

import type { Pool } from './pool';
import type { RatedCard, UtSport } from './types';
import { positionRanks } from './position-ranks';

function card(attrs: RatedCard['attrs'], sport: UtSport = 'nba', pos = 'C'): RatedCard {
  return { pos, attrs, line: { sport, pos: [pos], kind: 'season' } } as RatedCard;
}

function pool(cards: RatedCard[], sport: UtSport = 'nba', pos = 'C') {
  return { sport, buckets: { bronze: { [pos]: cards }, silver: {}, gold: {} } } as Pool;
}

describe('Astra position ranks', () => {
  it('counts every tied season, rounds up and ranks by rarity before raw skill', () => {
    const cards = Array.from({ length: 21 }, (_, i) => card({
      PAS: i === 0 ? 75 : 60, BLK: i < 2 ? 92 : 74, REB: 88, IND: i < 5 ? 95 : 82,
    }));
    expect(positionRanks(pool(cards), cards[0])).toEqual({
      size: 21, position: 'C', skills: [
        { code: 'PAS', value: 75, peers: 1, top: 5 },
        { code: 'BLK', value: 92, peers: 2, top: 10 },
        { code: 'IND', value: 95, peers: 5, top: 24 },
      ],
    });
  });

  it('uses level-one seasons across tiers, excluding special editions, variants, secondary positions and other sports', () => {
    const base = card({ ACC: 71 });
    const other = card({ ACC: 93 }, 'nfl');
    const secondary = card({ ACC: 97 }, 'nba', 'PF');
    secondary.line.pos.push('C');
    const variant = card({ ACC: 95 });
    variant.line.variantOf = base.line;
    const promo = card({ ACC: 95 });
    promo.line.kind = 'promo';
    const p = pool([base, other, secondary, variant, promo]);
    p.buckets.silver.C = [card({ ACC: 79 })];
    p.buckets.gold.C = [card({ ACC: 83 })];
    expect(positionRanks(p, card({ ACC: 82 }))).toEqual({
      size: 3, position: 'C', skills: [{ code: 'ACC', value: 82, peers: 1, top: 34 }],
    });
    expect(positionRanks(p, other)).toBeNull();
    expect(positionRanks(p, { ...secondary, pos: 'C' })).toBeNull();
  });

  it('evaluates current editions and levels independently without reindexing the pool', () => {
    let reads = 0;
    const first = card({ get SPD() { reads++; return 74; } }, 'nfl');
    const p = pool([first, card({ SPD: 80 }, 'nfl')], 'nfl');
    expect(positionRanks(p, card({ SPD: 74 }, 'nfl'))?.skills[0].top).toBe(100);
    const goat = card({ SPD: 110 }, 'nfl');
    goat.line.kind = 'goat';
    expect(positionRanks(p, goat)?.skills[0]).toEqual({ code: 'SPD', value: 110, peers: 0, top: 1 });
    expect(reads).toBe(1);
    expect(positionRanks(pool([card({ SPD: 76 }), card({ SPD: 90 })]), card({ SPD: 76 }))?.skills[0].peers).toBe(2);
  });

  it('omits incomplete and invalid attributes, tiny cohorts and missing positions', () => {
    const keeper = (attrs: RatedCard['attrs']) => card(attrs, 'soccer', 'GK');
    const a = keeper({ REF: 89, POS: 90, KIC: NaN });
    expect(positionRanks(pool([a], 'soccer', 'GK'), a)).toBeNull();
    const p = pool([a, keeper({ REF: 78, KIC: 82 })], 'soccer', 'GK');
    expect(positionRanks(p, keeper({ REF: 80, POS: 96, KIC: 90, DIV: 100 }))?.skills)
      .toEqual([{ code: 'REF', value: 80, peers: 1, top: 50 }]);
    expect(positionRanks(p, keeper({ REF: NaN }))).toBeNull();
    expect(positionRanks(p, card({ REF: 88 }, 'soccer', 'ST'))).toBeNull();
  });
});

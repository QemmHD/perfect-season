import { describe, expect, it } from 'vitest';
import { loadCards } from '../../ut/cards';
import { refOf } from './appearance';
import { cardLook, matchLook } from './looks';
import { kitNumber, wearsDoubleZero } from './uniforms';

describe('season uniforms', () => {
  it('keeps single and double zero distinct even on the same player', () => {
    expect(wearsDoubleZero('nba', 'brookaa01', 2016, 'CHI')).toBe(false);
    expect(wearsDoubleZero('nba', 'brookaa01', 2017, 'IND')).toBe(true);
    expect(wearsDoubleZero('nba', 'brookaa01', 2017, 'CHI')).toBe(false);
    expect(wearsDoubleZero('nba', 'brookaa01', 2016, 'IND', [2015, 2017])).toBe(true);
    expect(wearsDoubleZero('nba', 'lillada01', 2017, 'POR')).toBe(false);
    expect(wearsDoubleZero('soccer', 'parisro01', 1992, 'BOS')).toBe(false);
  });

  it('draws identical lettering for the club, game and draft', async () => {
    const { lines: seasons } = await loadCards('nba');
    const parish = seasons.find((l) => l.id === 'nba:season:1992:parisro01:BOS')!;
    expect(kitNumber(parish)).toBe('00');
    expect(cardLook(parish).doubleZero).toBe(true);
    const kit = { jersey: '#101010', trim: '#ddddee', shorts: '#202020', socks: '#ffffff', shoes: '#131313' };
    for (const id of [parish.id, 'holo~' + parish.id, 'BOS-1990:parisro01']) {
      const look = matchLook('nba', refOf('nba', id), kit, { id, num: 0, pos: 'C', ht: 84, wt: 230 });
      expect(look.doubleZero).toBe(true);
      expect(look.num).toBe(0);
    }
  }, 60_000);

  it('uses team-season numbers on football cards, leaving real No. 0 intact', async () => {
    const { lines: seasons } = await loadCards('nfl');
    const find = (year: number, name: string) => seasons.find((l) => l.season === year && l.name === name)!;
    expect(kitNumber(find(1974, 'Riley Odoms'))).toBe('88');
    expect(kitNumber(find(1987, 'Andre Reed'))).toBe('83');
    expect(kitNumber(find(1995, 'Daryl Hobbs'))).toBe('80');
    expect(kitNumber(find(2002, 'Tommy Maddox'))).toBe('8');
    expect(kitNumber(find(1970, 'Jim Otto'))).toBe('00');
    expect(kitNumber(find(1979, 'Ken Burrough'))).toBe('00');
    expect(kitNumber(find(2024, 'Roquan Smith'))).toBe('0');
  }, 60_000);
});

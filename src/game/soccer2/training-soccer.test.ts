// Codex (OpenAI). The same attack engine, ten full practice clocks, never an eleventh rep.
import { expect, it } from 'vitest';
import { attackFor, autoplayMatch, isStoppage, minuteOf, newMatch, recordAttack, totalOf } from './match';
import { squadFor } from './squads.test-util';

it('finishes a complete ten-rep training session and keeps competitive stoppage time', () => {
  const us=squadFor('home',80), them=squadFor('away',77);
  const practice=newMatch(us,them,'training',10,.6);
  practice.practice=true;
  expect(totalOf(practice)).toBe(10);
  for(let i=0;i<10;i++){
    expect(practice.over).toBe(false);
    expect(isStoppage(practice)).toBe(false);
    expect(minuteOf(practice)).not.toContain('+');
    recordAttack(practice,attackFor(practice));
  }
  expect(practice.over).toBe(true);
  expect(practice.ends.length).toBe(10);
  expect(autoplayMatch(practice,.5).i).toBe(10);
  const match=newMatch(us,them,'training',10,.6);
  expect(totalOf(match)).toBe(11);
  expect(isStoppage(match,10)).toBe(true);
  expect(match.deal.slice(0,10)).toEqual(practice.deal.slice(0,10));
});

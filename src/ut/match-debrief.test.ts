import { describe, it, expect } from 'vitest';
import { defenseDebrief, matchDebrief } from './match-debrief';
describe('Codex observed match breakdown', () => {
  it('counts actual NBA points and turnovers without treating misses as shot-attempt telemetry', () => {
    const input = ['2', '3', 'A', 'TO', 'X', 'X'];
    const d = matchDebrief('nba', input);
    expect(d.metrics.map((x) => x.value)).toEqual(['1.33', '3 / 6', '1']);
    expect(input).toHaveLength(6);
    expect(d.title).toBe('Keep the ball moving');
  });
  it('distinguishes football giveaways from downs and field goals', () => {
    const d = matchDebrief('nfl', ['TD', 'FG', 'DOWNS', 'INT']);
    expect(d.metrics.map((x) => x.value)).toEqual(['2 / 4', '1 / 1', '1']);
    expect(d.title).toBe('Keep the ball safe');
  });
  it('summarizes soccer attacks and prioritizes offsides', () => {
    const d = matchDebrief('soccer', ['G', 'S', 'W', 'L', 'O', 'O', 'T']);
    expect(d.metrics.map((x) => x.value)).toEqual(['1 / 7', '2 / 7', '1 / 2']);
    expect(d.title).toBe('Time the final pass');
  });
  it('ignores unknown wire codes and handles empty games without NaN or fake advice', () => {
    for (const sport of ['nba', 'nfl', 'soccer'] as const) {
      const d = matchDebrief(sport, ['toString', 'bogus']);
      expect(d.total).toBe(0);
      expect(d.metrics).toEqual([]);
    }
  });
  it('counts goalkeeper claims without assuming a shot on target', () => {
    const d = matchDebrief('soccer', ['G','S','W','S','B','O','T']);
    expect(d.metrics[1]).toEqual({ label:'Goal or keeper stop', value:'3 / 7' });
    expect(d.title).toBe('Move the keeper');
    expect(d.advice).toContain('2 attacks ended with the keeper');
    expect(JSON.stringify(d)).not.toMatch(/on.target|saved shot/i);
  });
});

describe('interactive defense recap', () => {
  it('counts possessions, not the individual plays that comprise them', () => {
    expect(defenseDebrief('nba', ['X','TO','A','3'])).toEqual({ total:4, stops:2, line:'6 points allowed · 1 turnover' });
    expect(defenseDebrief('nfl', ['FG','INT','DOWNS','FUM'])).toEqual({ total:4, stops:3, line:'3 points allowed · 2 takeaways' });
    expect(defenseDebrief('soccer', ['G','S','O','FF'])).toEqual({ total:3, stops:2, line:'1 goal allowed · 1 keeper stop' });
    expect(defenseDebrief('nba', ['FF','constructor'])).toBeNull();
  });
});

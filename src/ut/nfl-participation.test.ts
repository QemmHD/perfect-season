/// <reference types="vite/client" />
import evidence from '../../docs/astra/nfl-participation.tsv?raw';
import { cardStatLine } from './card-stats';
import { loadCards } from './cards';
import { nflParticipation } from './nfl-participation';
import { NFL_GAMES, TEAM_GAMES } from './nfl-participation-evidence';
import type { CardLine } from './types';

let lines: CardLine[];
beforeAll(async () => {
  lines = (await loadCards('nfl')).lines;
}, 60000);

function season(name: string, year: number): CardLine {
  return lines.find((l) => l.kind === 'season' && l.name === name && l.season === year)!;
}

it('uses named league records, including a real zero, without changing legacy depth counts', () => {
  const pryce = season('Trevor Pryce', 2004);
  const before = JSON.stringify(pryce);
  expect(pryce).toMatchObject({ games: 2, starts: 16 });
  expect(nflParticipation(pryce)).toMatchObject({ kind: 'league', games: 2, starts: 1, source: 'https://www.nfl.com/players/trevor-pryce/stats/' });
  expect(cardStatLine(pryce).slice(0, 2)).toEqual([['G', '2'], ['GS', '1']]);
  expect(JSON.stringify(pryce)).toEqual(before);
  expect(cardStatLine(season('Omar Stoutmire', 2004)).slice(0, 2)).toEqual([['G', '1'], ['GS', '0']]);
  expect(nflParticipation(season('Frank Ragnow', 2024))).toMatchObject({
    games: 16, starts: 16, source: 'https://www.nfl.com/players/frank-ragnow/stats/logs/2024/',
  });
});

it('requires an exact player, year, franchise and corroborating game count for a team roster', () => {
  const arnold = season('Terrion Arnold', 2024);
  expect(nflParticipation(arnold)).toMatchObject({
    kind: 'roster', games: 16, starts: 15, source: 'https://www.profootballarchives.com/2024nfldet.html',
  });
  for (const change of [{ pid: 'different' }, { fr: 'GB' }, { season: 2022 }, { games: 15 }]) {
    expect(nflParticipation({ ...arnold, ...change })).toMatchObject({ kind: 'estimate', games: null, starts: null });
  }
});

it('marks active/stat weeks as estimates, keeps unknowns blank and labels a defensive score', () => {
  expect(cardStatLine(season('Anthony Munoz', 1986))).toEqual([['G', '—']]);
  expect(cardStatLine(season('Patrick Mahomes', 2022))[0]).toEqual(['EST G', '17']);
  const diggs = Object.fromEntries(cardStatLine(season('Trevon Diggs', 2021)));
  expect(diggs).toMatchObject({ INT: '11', 'DEF TD': '2' });
  expect(diggs).not.toHaveProperty('PASS TD');
});

it('keeps every documented source tied to the exact player, team and season', () => {
  const byId = new Map(lines.map((l) => [l.id, l]));
  const documented = new Set<string>();
  for (const row of evidence.trim().split(/\r?\n/).slice(1)) {
    const [id, name, rawGames, depth, games, starts, source] = row.split('\t');
    const line = byId.get(id)!;
    expect([line.name, line.games, line.starts]).toEqual([name, Number(rawGames), Number(depth)]);
    expect(nflParticipation(line)).toMatchObject({ games: Number(games), starts: Number(starts), source });
    documented.add(id);
  }
  expect(documented.size).toBe(Object.keys(NFL_GAMES).length + Object.keys(TEAM_GAMES).length);
});

it('never treats depth listings as starts on any edition, and every evidence row resolves exactly once on base seasons', () => {
  const conflicts: Record<string, number> = {};
  const unused = new Set([...Object.keys(NFL_GAMES), ...Object.keys(TEAM_GAMES)]);
  const invalid: string[] = [];
  let editions = 0;
  for (const l of lines) {
    const { games, starts, estimatedGames, source, kind } = nflParticipation(l);
    const conflict = l.games !== null && l.starts !== null && l.starts > l.games;
    if (starts !== null) {
      if (games === null || !Number.isInteger(starts) || starts < 0 || starts > games || games > (l.season >= 2021 ? 17 : 16)
        || games > (l.games ?? 0) || !source || !conflict || estimatedGames !== null) invalid.push(l.id);
      if (l.kind === 'season') {
        if (!unused.delete(`${l.pid}:${l.season}:${l.fr}`)) invalid.push(l.id);
      } else editions++;
    }
    if (!conflict) continue;
    const stats = Object.fromEntries(cardStatLine(l));
    if (starts === null) {
      if (stats.GS || stats.G || stats['EST G'] !== String(l.games)) invalid.push(l.id);
    } else if (stats.GS !== String(starts) || stats.G !== String(games) || stats['EST G']) invalid.push(l.id);
    if (l.kind === 'season') conflicts[kind] = (conflicts[kind] ?? 0) + 1;
  }
  expect(invalid).toEqual([]);
  expect(unused.size).toBe(0);
  expect(editions).toBeGreaterThan(0);
  expect(conflicts).toEqual({ league: 85, roster: 267, estimate: 2586 });
});

// Codex (OpenAI) · Compare the shipped editions in two checkouts without
// opening a player profile. Run a copy in each checkout per docs/astra/SCOUTING.md.
import { closeSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { loadCards } from '../src/ut/cards';
import { rateCard } from '../src/ut/rate';
import { quickSellValue } from '../src/ut/packs';

type Row = {
  player: string; positions: string; levels: string;
  original: Record<string, number>; abilities: string; tier: string;
};
const dir = process.env.ASTRA_CARD_SNAPSHOT;
if (!dir) throw Error('Set ASTRA_CARD_SNAPSHOT to a directory outside the repository.');
const saving = process.argv.includes('--capture');
let regressions = 0;
for (const sport of ['nba','nfl','soccer'] as const) {
  const file = dir + '/' + sport + '.json';
  const previous: Record<string,Row> = saving ? {} : JSON.parse(readFileSync(file,'utf8'));
  const {lines} = await loadCards(sport);
  const players = new Set<string>(), seen = new Set<string>();
  const tiers: Record<string, { cards:number; changed:number }> = {};
  let attributes = 0, changed = 0, ability = 0, samples = 0, unmatched = 0;
  let identity = 0, values = 0, invalid = 0, references = 0;
  for (const line of lines) {
    if (seen.has(line.id)) throw Error('Duplicate edition ' + line.id);
    seen.add(line.id);
    players.add(line.pid);
    const card = rateCard(line,1);
    if (line.ratingReference) references++;
    const group = tiers[card.tier] ??= {cards:0, changed:0};
    group.cards++;
    const levels = [1,2,3,4,5].map(level => {
      const rc = level===1 ? card : rateCard(line,level);
      samples++;
      if (![rc.ovr, ...Object.values(rc.attrs)].every(v => Number.isFinite(v) && v >= 0 && v <= 110)) invalid++;
      return [rc.tier,rc.ovr,quickSellValue(rc)].join(':');
    });
    const row: Row = {
      player:line.pid, positions:line.pos.join(','), levels:levels.join('|'),
      original:card.attrs, abilities:card.abil.join(','), tier:card.tier,
    };
    if (saving) { previous[line.id] = row; continue; }
    const old = previous[line.id];
    if (!old) { unmatched++; continue; }
    if (old.player !== row.player || row.positions !== old.positions) identity++;
    if (old.levels !== row.levels) values++;
    const skills = new Set([...Object.keys(row.original),...Object.keys(old.original)]);
    const differences = [...skills].filter(k => old.original[k] !== row.original[k]).length;
    if (differences) { changed++; group.changed++; attributes += differences; }
    if (row.abilities !== old.abilities) ability++;
  }
  if (saving) {
    const fd = openSync(file,'wx');
    try { writeFileSync(fd,JSON.stringify(previous)); } finally { closeSync(fd); }
    console.log(sport,seen.size,'baseline lines');
  } else {
    const removed = Object.keys(previous).filter(id => !seen.has(id)).length;
    regressions += removed + unmatched + identity + values + invalid;
    console.log(JSON.stringify({sport,players:players.size,editions:seen.size,samples,references,
      changed,attributes,ability,tiers,unmatched,removed,identity,values,invalid}));
  }
}
if (regressions) throw new Error('Review unexpected changes to the collectible contract or attribute bounds.');

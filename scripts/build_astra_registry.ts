// Codex (OpenAI). npm run data:astra-registry [-- --check --exhaustive]
import { readFileSync, writeFileSync } from 'node:fs';
import { loadSchedule } from '../src/ut/calendar';
import { loadCards } from '../src/ut/cards';
import { buildPool } from '../src/ut/pool';
import { registryFor } from './astra_registry';

const root = new URL('../', import.meta.url);
const check = process.argv.includes('--check');
const exhaustive = process.argv.includes('--exhaustive');
function emit(name: string, obj: unknown) {
  const path = new URL(name, root);
  const bytes = JSON.stringify(obj) + '\n';
  if (check) {
    if (readFileSync(path, 'utf8') !== bytes) throw new Error('Update ' + name);
  } else writeFileSync(path, bytes);
}

if (!(await loadSchedule())) throw new Error('Registry generation needs the full schedule. Unset PS_SPORT.');
const server: Record<string, Record<string, number>> = {};
for (const sport of ['nba', 'nfl', 'soccer'] as const) {
  const { lines, byId } = await loadCards(sport);
  const { table, summary } = registryFor(buildPool(sport, lines, byId), exhaustive);
  server[sport] = table;
  emit('src/data/astra/eligibility-' + sport + '.json', table);
  console.log(sport, summary);
}
emit('supabase/functions/card-registry/thresholds.json', server);

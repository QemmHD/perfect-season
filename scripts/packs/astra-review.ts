// Codex (OpenAI), 27 Dec 2026. Compare the ASTRA match profiles against the released
// economy one edition at a time. Re-pin only the skill fields and reviewed Draft module fingerprint.
// PS_SPORT=nba npx vite-node scripts/packs/astra-review.ts [-- --accept-attributes]
import { readFileSync, writeFileSync } from 'node:fs';
import { getPool } from '../../src/ut/pool';
import { diffSnapshot, takeSnapshot, type PacksSnapshot, type SnapshotKind } from '../../src/ut/packs-suites/snapshot';

const pool = await getPool();
const path = 'src/ut/__fixtures__/packs-before/' + pool.sport + '.json';
const source = readFileSync(path, 'utf8');
const before: PacksSnapshot = JSON.parse(source);
const current = takeSnapshot(pool);
const diff = diffSnapshot(before, current, 50000);
const changes: string[] = [];
let count = 0;
const modules = diff.foreign ?? [];
const draftChange = modules.length === 1 && modules[0] === 'game/hoops2/ratings.ts'
  && before.foreign[modules[0]] === '6m2:b05az010vtcmi'
  && current.foreign[modules[0]] === '77t:1nf6xh21d8nbbe';
// Codex reviewed this one module change (Draft imports & season blending).
// Refuse any additional module change, even with --accept-attributes.
if (draftChange) {
  console.log('Reviewed Draft change', modules[0], before.foreign[modules[0]], '→', current.foreign[modules[0]]);
  before.foreign = current.foreign;
  before.foreignFingerprint = current.foreignFingerprint;
}
for (const [section, keys] of Object.entries(diff)) {
  if (draftChange && (section === 'foreign' || section === 'foreignFingerprint')) continue;
  if (section === 'ratings' || (section === 'sbcs' && pool.sport === 'soccer')) continue;
  for (const key of keys) if (section !== 'qs' || !['spotlight','goat','standout'].includes(key)) changes.push(section + '.' + key);
}
for (const kind of Object.keys(before.ratings) as SnapshotKind[]) {
  const rows = before.ratings[kind];
  const now = current.ratings[kind];
  for (const id of new Set([...Object.keys(rows), ...Object.keys(now)])) {
    if (rows[id] === now[id]) continue;
    if (!rows[id] || !now[id] || rows[id].split('|', 3).join('|') !== now[id].split('|', 3).join('|')) {
      changes.push(kind + ' ' + id + ' level/overall/tier changed from ' + rows[id] + ' to ' + now[id]);
      continue;
    }
    rows[id] = now[id];
    count++;
  }
}
console.log(pool.sport, count, 'edited skill rows,', changes.length, 'unexpected mutations');
if (changes.length) throw new Error(changes.slice(0, 6).join('\n'));
if ((count || draftChange) && process.argv.includes('--accept-attributes')) {
  const text = Object.entries(before.ratings).map(([kind, rows]) =>
    JSON.stringify(kind) + ': {\n' + Object.entries(rows).map(([id, row]) => JSON.stringify(id) + ': ' + JSON.stringify(row)).join(',\n') + '\n}'
  ).join(',\n');
  const header = source.slice(0,source.indexOf('"foreign": ')) + '"foreign": ' + JSON.stringify(before.foreign) +
    ',\n"foreignFingerprint": ' + JSON.stringify(before.foreignFingerprint) + ',\n' +
    source.slice(source.indexOf('"prefixes": '), source.indexOf('"ratings": {'));
  const content = header + '"ratings": {\n' + text + '\n},\n' + source.slice(source.indexOf('"qs": {'));
  if (JSON.stringify(JSON.parse(content)) !== JSON.stringify(before)) throw new Error('Only attribute columns and the reviewed Draft fingerprint may change.');
  writeFileSync(path, content);
}

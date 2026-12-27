// Codex (OpenAI), Astra. The front of a card should show what makes the
// player useful in a match. Its six level targets have their own contract
// (rc.key), which is never changed by this view.
import type { RatedCard } from './types';
import { pickFor } from '../engine/sport';
import { attrName } from './rate';
import { scoutReport } from './scout-report';

const shown = new WeakMap<RatedCard, RatedCard['key']>();
const always = new Set(['3PT', 'PRD', 'IND', 'PAS', 'BLK', 'STL', 'DNK', 'SDK', 'REB', 'MID', 'HND', 'LAY', 'CLS']);
export function cardSkills(rc: RatedCard): RatedCard['key'] {
  const stored = shown.get(rc);
  if (stored) return stored;
  const out = rc.key.slice();
  const report = scoutReport(rc);
  const relevant = new Set(report.codes);
  const guide = pickFor(rc.line.sport, { nba: always, nfl: relevant, soccer: relevant });
  const weight = (k: string, v: number) => v + (relevant.has(k) ? 7 : 0);
  const candidates = Object.keys(rc.attrs)
    .filter((k) => !out.some((row) => row[0] === k) && (guide.has(k) || relevant.has(k)) && rc.attrs[k] >= 68)
    .sort((a, b) => weight(b, rc.attrs[b]) - weight(a, rc.attrs[a]));
  let changed = 0;
  for (const skill of candidates) {
    if (changed === 2) break;
    let slot = -1;
    for (let i = 0; i < out.length; i++) {
      if (!rc.key.includes(out[i])) continue;
      const [k, , v] = out[i];
      if (slot < 0 || weight(k, v) < weight(out[slot][0], out[slot][2])) slot = i;
    }
    if (slot < 0) break;
    const [old, , v] = out[slot];
    const next = rc.attrs[skill];
    if (weight(skill, next) < weight(old, v) + 9 || next < v + 3) continue;
    out[slot] = [skill, attrName(skill, rc.line.sport), next];
    changed++;
  }
  shown.set(rc, out);
  return out;
}

// Codex (OpenAI). Supplement records after the archived card export. The
// original honors feed collection OVR and historic receipts. Keep it intact.
// NBA.com May 23–27, 2026, linked with sources in docs/ASTRA.md.
import type { CardLine } from './types';

const released: Record<string, string[]> = {
  gilgesh01: ['MVP', 'ALLNBA1', 'CLUTCH'],
  wembavi01: ['DPOY', 'ALLNBA1', 'ALLDEF1'],
  jokicni01: ['ALLNBA1'],
  cunnica01: ['ALLNBA1'],
  doncilu01: ['ALLNBA1'],
  brownja02: ['ALLNBA2'],
  brunsja01: ['ALLNBA2'],
  duranke01: ['ALLNBA2'],
  leonaka01: ['ALLNBA2'],
  mitchdo01: ['ALLNBA2'],
  maxeyty01: ['ALLNBA3'],
  murraja01: ['ALLNBA3'],
  johnsja05: ['ALLNBA3'],
  holmgch01: ['ALLNBA3', 'ALLDEF1'],
  durenja01: ['ALLNBA3'],
  thompau01: ['ALLDEF1'],
  goberru01: ['ALLDEF1'],
  whitede01: ['ALLDEF1'],
  barnesc01: ['ALLDEF2'],
  wallaca01: ['ALLDEF2'],
  adebaba01: ['ALLDEF2'],
  anunoog01: ['ALLDEF2'],
  daniedy01: ['ALLDEF2'],
  flaggco01: ['ROY'],
  alexani01: ['MIP'],
  johnske04: ['SIXTH'],
  diabamo01: ['HUSTLE'],
};

export function seasonHonors(line: CardLine): readonly string[] {
  if (line.season !== 2026 || line.sport !== 'nba') return line.honors;
  const extra = released[line.pid];
  if (!extra) return line.honors;
  return [...new Set([...extra, ...line.honors])];
}

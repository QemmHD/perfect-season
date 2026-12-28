// Codex (OpenAI) · Astra. The simulation and calendar use integer jersey
// numbers. Only lettering needs the distinction between a single and double 0.
import doubles from '../../data/astra/double-zero.json';
import type { UtSport } from '../../ut/types';

const records: Partial<Record<UtSport, Record<string, string[]>>> = doubles;

export function wearsDoubleZero(
  sport: UtSport,
  pid: string,
  year: number | undefined,
  team?: string,
  span?: [number, number]
): boolean {
  const seasons = records[sport]?.[pid];
  if (!Array.isArray(seasons) || year === undefined) return false;
  return seasons.some((entry) => {
    const mark = Number(entry.slice(0, 4));
    if (team && team !== entry.slice(5)) return false;
    return span ? mark >= span[0] && mark <= span[1] : mark === year;
  });
}

export function kitNumber(line: { sport: UtSport; pid: string; season: number; fr: string; num: number | null }): string {
  if (line.num === null) return '';
  return line.num === 0 && wearsDoubleZero(line.sport, line.pid, line.season, line.fr) ? '00' : String(line.num);
}

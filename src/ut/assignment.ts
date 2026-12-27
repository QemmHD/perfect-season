// Codex (OpenAI). Maximum-weight bipartite assignment for at most 23 starting
// slots. Each player ID gets one column, even across editions and positions.
// Entries are ranked best first, and score must be nonnegative.
export interface Option<T> { pid: string; score: number; value: T }

export function assign<T>(choices: Option<T>[][]): (T | undefined)[] {
  const n = choices.length;
  const columns = new Map<string, number>();
  let max = 0;
  const rows = choices.map((options) => {
    const row = new Map<number, Option<T>>();
    for (const c of options) {
      const col = columns.get(c.pid) ?? columns.size + 1;
      if (row.has(col)) continue;
      columns.set(c.pid, col);
      row.set(col, c);
      max = Math.max(max, c.score);
      // At most n-1 other starters can compete for the top n players.
      if (row.size === n) break;
    }
    return row;
  });
  // A legal starter always beats any total improvement to a shorter lineup.
  // One dummy column per slot permits empty spots when a club is short.
  const bonus = 1 + n * max;
  const m = columns.size + n;
  const prices = new Float64Array(m + 1);
  const offsets = new Float64Array(n + 1);
  const owner = new Int32Array(m + 1);
  const prev = new Int32Array(m + 1);
  // Rectangular Hungarian algorithm. Index zero starts an augmenting path.
  for (let i = 1; i <= n; i++) {
    const cost = new Float64Array(m + 1).fill(Infinity);
    const visited = new Uint8Array(m + 1);
    let at = 0;
    owner[0] = i;
    do {
      visited[at] = 1;
      const row = owner[at];
      let step = Infinity, next = 0;
      for (let j = 1; j <= m; j++) {
        if (visited[j]) continue;
        const c = rows[row - 1].get(j);
        const d = (c ? -bonus - c.score : 0) - offsets[row] - prices[j];
        if (d < cost[j]) {
          cost[j] = d;
          prev[j] = at;
        }
        if (cost[j] < step) { next = j; step = cost[j]; }
      }
      for (let j = 0; j <= m; j++) {
        if (visited[j]) { offsets[owner[j]] += step; prices[j] -= step; }
        else cost[j] -= step;
      }
      at = next;
    } while (owner[at]);
    do {
      owner[at] = owner[prev[at]];
      at = prev[at];
    } while (at);
  }
  const result: (T | undefined)[] = Array(n).fill(undefined);
  for (let j = 1; j <= m; j++) {
    const i = owner[j] - 1;
    if (i >= 0) result[i] = rows[i].get(j)?.value;
  }
  return result;
}

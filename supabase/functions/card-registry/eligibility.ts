// Codex (OpenAI), Astra. v2 uses OVR printed on the owned card.
// Both Pages and the Edge Function use this pure lookup.
export type Thresholds = Record<string, number>;
export type RegistrySport = 'nba' | 'nfl' | 'soccer';

export function registrySport(value: unknown): value is RegistrySport {
  return value === 'nba' || value === 'nfl' || value === 'soccer';
}

export function cardKey(sport: RegistrySport, id: unknown): string | null {
  if (typeof id !== 'string' || id.length > 180 || /[\u0000-\u001f]/.test(id)) return null;
  const holo = id.startsWith('holo~');
  const key = holo ? id.slice(5) : id;
  if (!key.startsWith(sport + ':')) return null;
  if (holo && !/^[a-z]+:(promo|legend|standout|landmark|live):/.test(key)) return null;
  return key;
}

/** Collapse recurring dates only for the threshold. Each exact ID has
 * its own issue sequence, including foil variants and featured editions. */
export function firstLevel(table: Thresholds, sport: RegistrySport, id: string): number | undefined {
  let key = cardKey(sport, id);
  if (!key) return;
  if (key.startsWith(sport + ':standout:')) {
    const weekly = /^(\w+):standout:\d{4}-W(?:0[1-9]|[1-4]\d|5[0-3])(F?):(\d{4}:[^:]+:[^:]+)$/.exec(key);
    if (!weekly) return;
    key = sport + ':standout:' + weekly[2] + ':' + weekly[3];
  } else if (key.startsWith(sport + ':live:')) {
    // Launch schedule is frozen. Recurring selections are seeded by base promo ID.
    key = key.replace(/^([a-z]+:live:[^:]+)-y(?:[2-9]|[1-9]\d+)(\.f)?:/, '$1-y2$2:');
  }
  return Object.prototype.hasOwnProperty.call(table, key) ? table[key] : undefined;
}

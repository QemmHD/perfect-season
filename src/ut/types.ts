// Ultimate Team: the shared shapes. A card line is one player's season as the card data files
// carry it (raw stats plus each stat's rank within that season and position); the ratings code
// turns it into 2K/Madden-style attributes. See docs/ULTIMATE-TEAM.md.

export type UtSport = 'nba' | 'nfl' | 'soccer';

/** What kind of card: a season, a boosted hot season, an all-time legend. */
export type CardKind = 'season' | 'promo' | 'spotlight' | 'legend' | 'goat' | 'standout' | 'landmark' | 'live';

/** Claude 2026-11-01: `standout` (Weekly Standouts) and `landmark` (Landmark Seasons) are derived editions. */
export type Tier = 'bronze' | 'silver' | 'gold' | 'promo' | 'spotlight' | 'legend' | 'goat' | 'standout' | 'landmark' | 'program';

/**
 * One player-season as stored in src/data/cards-<sport>.json.
 *  - `stats`: raw per-season numbers, keyed by short names (see the data script's header for each
 *    sport's list; NBA per game, NFL season totals)
 *  - `rk`: each listed stat's percentile (0-1) within that season among players at the same
 *    position group, so ratings compare a player with his own era
 */
export interface CardLine {
  /** stable: `<sport>:<kind>:<season>:<pid>:<team>` */
  id: string;
  sport: UtSport;
  kind: CardKind;
  pid: string;
  name: string;
  /** the season (NBA: the year it ends, 1989-90 is 1990; NFL: the year it starts) */
  season: number;
  /** franchise code and the abbreviation, name and colors that season */
  fr: string;
  abbr: string;
  teamName: string;
  c1: string;
  c2: string;
  /** NBA: PG SG SF PF C (main first); NFL: QB RB WR TE OT OG C DE DT LB CB S K */
  pos: string[];
  ht: number | null;
  wt: number | null;
  num: number | null;
  games: number | null;
  starts: number | null;
  stats: Record<string, number | null>;
  rk: Record<string, number | null>;
  /** e.g. 'MVP', 'ALLNBA1', 'ALLPRO1', 'ALLPRO2', 'PB', 'DPOY', 'SCORING' */
  honors: string[];
  /** promo/legend: the boost it carries (+overall) and its label */
  boost?: number;
  label?: string;
  /** the position group its stats and ranks are keyed by: NBA 'ALL'; NFL QB RB WR TE OL DL LB CB S K */
  grp?: string;
  /** no games and no stats in the sources (pre-1999 NFL defenders and linemen): rate from honors, size, draft */
  sparse?: boolean;
  /** promo/legend: the id of the season card it is made from */
  seasonId?: string;
  /** Optional public same-era benchmark, attached before all edition copies are derived. */
  ratingReference?: {
    source: string;
    snapshot: string;
    ovr: number;
    attrs: Record<string, number>;
    /** absent for the original rows; 'preseason' and 'retro' are the marked fallbacks */
    kind?: 'final' | 'next' | 'preseason' | 'retro';
  };
  /**
   * Soccer (Claude 2026-11-01): the card file carries each edition's own overall and six face stats
   * (scripts/build_soccer_cards.py: PAC SHO PAS DRI DEF PHY, keepers DIV HAN KIC REF SPD POS), so the
   * app has no soccer rating model; `league` is the season's league (chemistry links by club and league).
   */
  fixedOvr?: number;
  fixedFace?: number[];
  league?: string;
  /** Weekly Standout: its Eastern ISO week ("2026-W44") and whether it was that week's featured card */
  week?: string;
  featured?: boolean;
  /** Landmark Season: what made it one, printed on the card ("31.4 PPG"), and its kind of landmark */
  landmark?: string;
  landmarkType?: string;
  /** Claude wave 2 (variants.ts): a holographic copy of `variantOf`, or `variantOf` evolved by `evo` */
  holo?: boolean;
  evo?: string[];
  variantOf?: CardLine;
  /** Claude wave 3 (live-cards.ts): a Live Calendar program card's promo id, kind, band (reference
   * scale) and its season's accent colours */
  program?: string;
  programKind?: string;
  band?: [number, number];
  accent?: string[];
}

/** Immutable edition issue number; activeAtPull is only a last-confirmed circulation snapshot. */
export interface CardMint {
  serial: number;
  totalAtPull: number;
  activeAtPull?: number;
  requestId: string;
  namespace: string;
}
export interface CardRetirement {
  /** Absent on older queues, before soccer and foil circulation. */
  registry?: 2;
  uid: string;
  cardId: string;
  level: number;
  reason: 'sold' | 'sbc';
  mint?: CardMint;
}
export interface OwnedCard {
  mint?: CardMint;
  uid: string;
  cardId: string;
  level: number;
  xp: number;
  /** when it was packed (ms) */
  at: number;
}

/** A rated card, ready to show or to play. */
export interface RatedCard {
  line: CardLine;
  ovr: number;
  /** Claude rework: the overall on the rating scale (before the displayed UT curve, ut-scale.ts) */
  rawOvr?: number;
  /** Temporary AI season offset. No owned copy or saved season stats are changed. */
  formDelta?: number;
  /** the same before rounding, unlevelled (fits the displayed curve: scripts/fit_ut_scale.ts) */
  rawExact?: number;
  tier: Tier;
  /** the position it's rated at */
  pos: string;
  /** Standard attributes ≤99; Spotlight ≤105; GOAT ≤110. */
  attrs: Record<string, number>;
  /** the six shown on the card, in order */
  key: [string, string, number][];
  /** UT breakdown on the collectible scale. Astra prints the actual match skills (key) on the front. */
  face?: [string, string, number][];
  abil: string[];
  /** Public peak-reference source; season ratings remain estimates. */
  ratingSource?: string;
}

// Codex: isolated AI season form changes actual attributes; canonical cards stay untouched.
import { profileQuality } from './rating-quality';
import type { RatedCard } from './types';
export function withLeagueForm(rc: RatedCard, boost: number): RatedCard {
  const delta = Math.max(-10, Math.min(10, boost));
  if (!delta) return rc;
  const attrs = Object.fromEntries(
    Object.entries(rc.attrs).map(([k, v]) => [
      k,
      Math.max(1, Math.min(110, Math.round(v + delta)))
    ])
  );
  const ovr = Math.max(
    1,
    Math.min(
      110,
      Math.round(rc.ovr + delta),
      // Soccer's calibrated cards are already on the match scale. The
      // generic quality fallback uses basketball keys that a keeper lacks.
      rc.line.sport === 'soccer'
        ? 110
        : Math.round(profileQuality(rc.line.sport, rc.pos, attrs) + 10)
    )
  );
  return {
    ...rc,
    attrs,
    ovr,
    // Codex (Astra). Track both scales on this temporary copy. Using the
    // unchanged raw grade made the opponent immune to a form increase.
    formDelta: (rc.formDelta ?? 0) + delta,
    rawOvr: Math.max(1, Math.min(110, Math.round((rc.rawOvr ?? rc.ovr) + delta))),
    key: rc.key.map(([code, label]) => [code, label, attrs[code] ?? ovr]),
    face: rc.face?.map(([code, label, v]) => [
      code,
      label,
      rc.line.sport === 'soccer' ? attrs[code] ?? v : Math.max(1, Math.min(110, v + (ovr - rc.ovr)))
    ])
  };
}

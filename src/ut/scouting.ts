// Codex (OpenAI), Astra. Match attributes get a separate final evidence check after the
// collectible value is fitted. Changing a player's touch must never reorder an old receipt.
// Inputs are the season line and its matched benchmark, before edition and level bonuses.
import { pickFor } from '../engine/sport';
import type { CardLine, RatedCard } from './types';
import { seasonHonors } from './season-honors';
import { careerOf } from './cards';
import { faceWeights, SOCCER_GK_FACE, SOCCER_OUT_FACE } from './card-face';
import { groupOf } from '../game/football2/ratings';
import { profileQuality, roleWeights } from './rating-quality';

type Grades = Record<string, number>;
const bounded = (x: number, lo = 1, hi = 99) => Math.max(lo, Math.min(hi, Math.round(x)));
const unit = (x: number) => Math.min(1, Math.max(0, x));
const blend = (a: number, b: number, w: number) => a + (b - a) * unit(w);

// Season-final skills are the strongest evidence. Using the next release is preferable to using
// a projection or an all-time version. The prior still has weight on the fallback paths.
function restoreReference(line: CardLine, a: Grades) {
  const ref = line.ratingReference;
  if (!ref) return;
  const w = ref.kind === 'preseason' ? 0.42 : ref.kind === 'retro' ? 0.68 : 0.76;
  for (const k in ref.attrs) {
    if (a[k] != null && k !== 'FT' && k !== '3PT') a[k] = bounded(blend(a[k], ref.attrs[k], w));
  }
}

export function scoutHoops(line: CardLine, source: Grades): Grades {
  const a = { ...source };
  const s = line.stats;
  const ref = line.ratingReference?.attrs;
  const games = Math.max(1, line.games ?? s.g ?? 1);
  const mpg = Math.max(1, s.mpg ?? 22);
  const minutes = mpg * games;
  const workload = unit((mpg - 5) / 22) * unit(minutes / 820);
  const trust = line.ratingReference?.kind;
  restoreReference(line, a);

  // A low-minute reserve can lead a per-36 ranking on a few possessions. Shrink unobserved
  // skills to position priors until we have both enough minutes and a regular role.
  const guard = ['PG', 'SG'].includes(line.pos[0]);
  const big = ['C', 'PF'].includes(line.pos[0]);
  const limit = (key: string, max: number) => {
    if (ref?.[key] == null) a[key] = Math.min(a[key], bounded(max));
  };
  const ast = Math.max(0, s.ast ?? 0);
  const assists = 0.72 * ast + 0.28 * (ast * 32 / Math.max(18, mpg));
  const creation = 65 + Math.min(33, Math.sqrt(assists / 9) * 33) + (line.pos[0] === 'PG' ? 2 : 0);
  limit('PAS', blend(guard ? 78 : 68, creation, 0.38 + 0.62 * workload));
  limit('HND', blend(guard ? 79 : big ? 60 : 71, 99, 0.18 + 0.82 * workload));
  if (s.stl != null) limit('STL', 53 + 14 * workload + 16 * Math.min(2.2, s.stl * (0.6 + 0.4 * 31 / Math.max(mpg, 16))));
  if (s.blk != null) limit('BLK', (big ? 53 : 39) + 12 * workload + 19 * Math.min(2.8, s.blk * (0.6 + 0.4 * 31 / Math.max(mpg, 16))));
  // Height alone was enough for an elite standing dunk, even on a handful
  // of unsuccessful finishes. Only temper an unmeasured grade if the actual
  // rim percentage, dunk share and workload all leave room for doubt.
  if (big && a.SDK > 80 && s.rim != null && s.dunk != null) {
    const atRim = unit((s.rim - 0.49) / 0.24);
    const frequency = unit(s.dunk / 0.25);
    const evidence = Math.max(atRim, frequency, unit((mpg - 7) / 12), unit(minutes / 1100));
    limit('SDK', 78 + 21 * evidence);
  }
  // Ranks within a position can miss a center who creates like a point guard,
  // or assign a low passing grade to a shooting guard leading the league.
  // Per-game volume and real minutes establish floors across all five positions.
  const production = (key: string, target: number, evidence: number) => {
    const w = unit(evidence) * unit(minutes / 1050) * unit(games / 30);
    if (!w || a[key] >= target) return;
    const trusted = ref?.[key] != null;
    const gain = (target - a[key]) * w;
    a[key] = bounded(a[key] + (trusted ? Math.min(gain * 0.48, 5) : gain));
  };
  production('PAS', Math.min(97, 73 + 2.2 * ast), (ast - 4.2) / 3.4);
  // A starting big producing 4–6 assists was often a primary half-court
  // distributor. Account for turnovers where known. A box score can support
  // the passing grade without making a big a dribbler or a spot-up shooter.
  if (big && ast > 2.4) {
    const economy = s.tov == null ? 0 : Math.max(-3, Math.min(3, (ast / Math.max(1, s.tov) - 1.8) * 3));
    production('PAS', Math.min(95, 63 + 3.65 * ast + economy), (ast - 2.4) / 2.5);
  }
  // A vintage vertical or a pre-season projection can overstate in-game
  // dunk frequency. Only discount driving finishes with a real shot profile
  // and a sustained role. Retain layup touch, passing and explosiveness.
  if (guard && s.dunk != null && s.dunk < 0.016 && a.DNK > 74) {
    const sample = unit((minutes - 650) / 950) * unit(games / 45);
    const target = 66 + 16 * Math.sqrt(Math.max(0, s.dunk) / 0.016);
    if (a.DNK > target) a.DNK = bounded(blend(a.DNK, target, sample));
  }
  // The archived current season has no team awards yet. A vintage or
  // incomplete split may also disagree with a confirmed defensive role.
  // Credit the defense actually played, without giving a point guard blocks.
  const honors = seasonHonors(line);
  const first = honors.includes('ALLDEF1');
  const dpoy = honors.includes('DPOY');
  if (first || dpoy || honors.includes('ALLDEF2')) {
    const wing = !big || a.PRD > a.IND;
    const defense = wing ? 'PRD' : 'IND';
    const floor = dpoy ? 92 : first ? 88 : 83;
    const earned = blend(a[defense], floor, unit(minutes / 1350) * unit(games / 42));
    a[defense] = Math.max(a[defense], bounded(earned));
    // Detroit switched Rodman onto guards and wings. Garnett played both
    // sides of the pick-and-roll in Minnesota and Boston. These floors apply
    // only to their actual All-Defense seasons.
    if (line.pid === 'rodmade01' && line.fr === 'DET') a.PRD=Math.max(a.PRD, dpoy ? 89 : 86);
    if (line.pid === 'garneke01') a.PRD=Math.max(a.PRD, dpoy ? 84 : first ? 80 : 76);
  }
  // An in-season move can change the role dramatically. In 2020–21 the
  // same benchmark covers both teams, while shot types differ by ten points.
  if (line.pid==='griffbl01' && line.season===2021 && line.abbr==='DET' && s.dunk===0) {
    a.DNK = Math.min(a.DNK,68);
  }
  production('HND', guard ? 89 : 78, (ast - 5.5) / 3.6);
  if (s.blk != null) production('BLK', Math.min(98, 72 + 7.8 * s.blk), (s.blk - 1.4) / 1.25);
  if (s.stl != null) production('STL', Math.min(97, 74 + 8.2 * s.stl), (s.stl - 1.35) / 1.15);
  if (s.reb != null) production('REB', Math.min(98, 69 + 1.65 * s.reb), (s.reb - 8) / 4.7);
  // Bench rebounders can sustain elite board rates in short shifts. Count both volume
  // and a sample-shrunk rate. Require 200+ minutes before giving full credit for rate.
  if (s.reb != null) {
    const boards = s.reb * 32 / Math.max(6, mpg);
    const sample = unit(minutes / 200);
    limit('REB', (big ? 66 : 52) + 9 * workload + 1.75 * s.reb + 1.67 * boards * sample);
  }
  // Respect the 1994-95 to 1996-97 shorter NBA line. A vintage hot season on it alone
  // does not establish modern deep range. Always leave the historical box score intact.
  const tries = (s.a3 ?? 0) * games;
  const measured = ref?.['3PT'];
  const shortArc = line.season >= 1995 && line.season <= 1997;
  if (line.season >= 1980 && s.fg3 != null && tries >= 35) {
    const pct = (s.fg3 * tries + 0.345 * 85) / (tries + 85);
    const proven = 75 + (pct - 0.33 - (shortArc ? 0.021 : 0)) * 143 + 6 * unit((s.a3 ?? 0) / 7);
    let grade = blend(a['3PT'], proven, 0.59);
    if (measured != null) grade = blend(grade, measured, trust === 'retro' ? 0.68 : trust === 'preseason' ? 0.63 : 0.94);
    // A sub-28% season on a real sample is a weakness. Preserve it through
    // the edition uplift too (65 is the first full-boost bracket).
    if (s.fg3 < 0.28) {
      const trust = unit((tries - 32) / 43);
      const thin = 72 - Math.min(5, Math.max(0, 0.28 - s.fg3) * 76);
      grade = Math.min(grade, blend(thin,64,trust));
    }
    if (tries < 75 && (measured ?? 0) < 85) grade = Math.min(grade, 80);
    a['3PT'] = bounded(grade);
  } else if (line.season >= 1980 && measured != null) {
    a['3PT'] = bounded(blend(a['3PT'], measured, 0.4), 25, tries < 10 ? 68 : 79);
  }
  if (s.ft != null) {
    const n = (s.fta ?? 0) * games;
    const prior = ref?.FT ?? a.FT;
    a.FT = bounded(blend(prior, s.ft * 100, n / (n + 60)), 25);
  }
  // A player shooting mostly at the rim should not get an elite pull-up from FG2%.
  if (big && s.dunk != null && s.dunk > 0.12 && (s.a3 ?? 0) < 0.5) {
    limit('MID', 57 + 25 * unit(((s.ft ?? 0.63) - 0.55) / 0.32));
  }
  return a;
}

// The shipped NFL cards put both halfbacks and fullbacks in RB. These
// identified fullbacks retain that slot and card ID. Never infer a fullback
// from a low carry count alone (injuries and backups are common).
const leadBacks = new Set([
  '00-0002970', '00-0002846', '00-0013694', '00-0011958', '00-0000942',
  '00-0015830', '00-0007254', '00-0000251', '00-0022143', '00-0022796',
  '00-0014655', '00-0025524', '00-0023063', '00-0022397', '00-0026393',
  '00-0026286', '00-0022999', '00-0028074', '00-0028581', '00-0029892',
  '00-0026069', '00-0033376',
]);
export const leadBack = (line: CardLine) => line.sport === 'nfl' && leadBacks.has(line.pid);

// A large portion of the Madden archive only carries physicals and overall.
// First team, DPOY and recorded production can supply independent evidence
// when crucial position attributes are missing. Keep measured skills intact.
function footballRole(line: CardLine, pos: string, a: Grades) {
  const group = groupOf(pos), s = line.stats, ref = line.ratingReference;
  const award = line.honors.includes('DPOY') ? 96 : line.honors.includes('ALLPRO1') ? 92 :
    line.honors.includes('ALLPRO2') ? 87 : line.honors.includes('PB') ? 83 : 0;
  const archive = ref?.ovr ?? 0;
  const confidence = ref?.kind === 'preseason' ? 0.58 : ref?.kind === 'next' ? 0.83 : 0.92;
  const strength = Math.max(award, archive >= 80 ? 79 + (archive - 79) * confidence : 0);
  const floor = (k: string, n: number) => {
    if (a[k] != null && ref?.attrs[k] == null) a[k] = Math.max(a[k], bounded(n));
  };
  if (group === 'RB' && leadBack(line)) {
    const power = Math.max(55, strength || (a.AWR + a.STR) / 2);
    // The back can block after a catch or carry on short yardage.
    // No speed, receiving or agility bonus for blocking.
    a.RBK = bounded(ref?.attrs.RBK ?? power + 1);
    a.IBL = bounded(ref?.attrs.IBL ?? power);
    floor('STR', power - 4);
    floor('TRK', power - 3);
    floor('CAR', power - 5);
    floor('SFA', power - 7);
    floor('BTK', power - 7);
  }
  if (group === 'LB' || group === 'DL') {
    // Before official sacks (1982) missing rush stats are not zero sacks.
    // Strong interior players beat blocks. Edge rushers use finesse too.
    const sacks = s.sk ?? 0;
    const rush = sacks >= 7 ? Math.min(96, 76 + sacks * 1.22) : 0;
    const edge = pos === 'DE' || (group === 'LB' && sacks >= 7);
    const moves = Math.max(rush, edge || group === 'DL' ? strength : 0);
    if (moves) {
      const finesse = edge || (line.wt ?? 290) <= 254;
      floor('FMV', moves - (finesse ? 1 : 10));
      floor('PMV', moves - (finesse ? 6 : 1));
      floor('BSH', Math.max(moves, strength) - (edge ? 6 : 2));
    }
    if (strength) {
      floor('TAK', strength - (group === 'LB' && !edge ? 1 : 7));
      floor('PUR', strength - (group === 'LB' ? 2 : 7));
      floor('PRC', strength - 3);
      floor('BSH', strength - (group === 'DL' ? 2 : 6));
    }
  } else if (group === 'CB' || group === 'S') {
    // Interceptions measure ball production. A shutdown corner often isn't
    // targeted at all. Don't give him poor man coverage for a zero-INT year.
    const corner = group === 'CB';
    if (strength) {
      floor('MCV', strength - (corner ? 0 : 11));
      floor('ZCV', strength - (corner ? 6 : 1));
      floor('PRC', strength - 3);
      if (corner) floor('PRS', strength - 8);
      else { floor('TAK', strength - 8); floor('PUR', strength - 6); }
    }
    if ((s.int ?? 0) >= 6) {
      const picks = Math.min(95, 73 + 2.15 * s.int!);
      floor('CTH', picks - 4);
      floor('ZCV', picks);
      floor('PRC', picks - 4);
    }
  } else if (group === 'WR' || group === 'TE') {
    if (strength) {
      floor('CTH', strength - 3);
      floor('RTE', strength - 5);
      floor('CIT', strength - 4);
      if (group === 'TE') floor('RBK', strength - 14);
    }
  } else if (group === 'QB') {
    const perGame = (s.ry ?? 0) / Math.max(1, line.games ?? 16);
    if (s.ry != null && (s.att ?? 0) >= 100) {
      // A season total used as a rate made vintage passers too fast.
      const quick = 59 + 36 * unit(Math.max(0, perGame) / 48);
      for (const [k, plus] of [['SPD', 0], ['ACC', 2], ['AGI', 0]] as const) {
        if (ref?.attrs[k] == null) a[k] = bounded(blend(a[k], quick + plus, 0.71));
      }
    }
    if (strength && (s.att ?? 0) >= 120) {
      floor('THP', strength - 5);
      floor('SAC', strength - 3);
      floor('MAC', strength - 6);
    }
  } else if (group === 'OL' && strength) {
    floor('RBK', strength - 5);
    floor('PBK', strength - 5);
    floor('IBL', strength - 6);
  }
}

/**
 * Two archive gaps can make an estimated percentile look like a measured
 * skill. Base this only on the season so boosts, form and XP never move a
 * card into a stricter band. The last part of each band fades out smoothly.
 */
function sparseFootballWeight(line: CardLine, pos: string): number {
  const games = line.games ?? 0;
  if (line.sport !== 'nfl' || line.ratingReference || line.honors.length || games < 8 || line.season > 1993) return 0;
  const s = line.stats, scale = 16 / games;
  if (pos === 'DE' || pos === 'DT') {
    // In 1970–93 fewer than half the DL regulars have a sack line.
    // build_cards.py pads these comparisons with zeros for missing peers.
    if (s.sk == null || s.tfl != null || s.qbh != null || (line.rk.sk ?? 0) < 0.8) return 0;
    return unit((8 - s.sk * scale) / 1.5);
  }
  if (pos !== 'TE' && pos !== 'WR') return 0;
  // No targets through 1991. Catch rate falls back to standing, so high
  // yards per game can count a second time as unusually reliable hands.
  if (line.season >= 1992 || s.tgt != null || line.rk.cr != null || s.rec == null || s.recy == null || (line.rk.recy ?? 0) < 0.8) return 0;
  const tight = pos === 'TE';
  const volume = ((tight ? 65 : 80) - s.rec * scale) / 5;
  const yards = ((tight ? 900 : 1000) - s.recy * scale) / 50;
  return unit(Math.min(volume, yards));
}

// Approximate upper-decile peers with recorded production. Keep a portion
// of the original estimate and never improve a weak skill via this check.
function temperSparseFootball(line: CardLine, pos: string, a: Grades) {
  const weight = sparseFootballWeight(line, pos);
  if (!weight) return;
  const soften = (key: string, peer: number) => {
    if (a[key] > peer) a[key] = bounded(blend(a[key], peer, 0.83 * weight));
  };
  const s = line.stats, games = line.games!;
  if (pos === 'DE' || pos === 'DT') {
    const edge = pos === 'DE', sacks = s.sk! * 16 / games;
    soften('PMV', (edge ? 85 : 88) + 1.1 * sacks);
    soften('FMV', (edge ? 81 : 76) + 1.85 * sacks);
    soften('PRC', (edge ? 84 : 86) + sacks);
    if (s.tkl != null && (line.rk.tkl ?? 0) >= 0.8) soften('TAK', 84 + 2.1 * s.tkl / games);
    return;
  }
  const tight = pos === 'TE';
  const volume = (0.7 * s.rec! + 0.3 * s.recy! / (tight ? 13 : 16)) * 16 / games;
  const peer = tight ? 78 + 0.27 * volume : 74 + 0.23 * volume;
  soften('CTH', Math.max(93, peer));
  soften('RTE', Math.max(93, peer - (tight ? 0 : 3)));
  soften('CIT', Math.max(91, peer - 3));
}

export function scoutFootball(line: CardLine, pos: string, source: Grades): Grades {
  const a = { ...source };
  const group = groupOf(pos);
  const s = line.stats;
  const ref = line.ratingReference?.attrs;
  restoreReference(line, a);
  const cap = (key: string, max: number) => {
    if (a[key] != null && ref?.[key] == null) a[key] = Math.min(a[key], bounded(max));
  };
  if (group === 'RB') {
    // Elusiveness and power are distinct. Do not award a perfect juke for a few long runs.
    const carries = unit((s.car ?? 0) / 195);
    const touches = unit(((s.car ?? 0) + (s.rec ?? 0)) / 180);
    cap('JKM', 65 + 0.21 * a.AGI + 14 * touches);
    cap('BCV', 79 + 20 * touches);
    cap('CAR', 82 + 17 * touches);
    cap('BTK', 69 + 0.18 * a.STR + 17 * carries);
    cap('TRK', 38 + 0.64 * a.STR + 6 * carries);
  } else if (group === 'QB') {
    const volume = unit((s.att ?? 0) / 330);
    const att = Math.max(1, s.att ?? 0);
    const long = unit(((s.yds ?? 0) / att - 5.4) / 3.2);
    // Many vintage lines lack completions, including Marino in '93. Do not read a
    // missing stat as a string of incompletions. Career evidence then takes priority.
    if (s.att != null && s.att > 0 && s.yds != null) {
      cap('DAC', 70 + 13 * volume + 16 * long);
      if (s.cmp != null) {
        const accuracy = unit((s.cmp / att - 0.47) / 0.23);
        cap('SAC', 71 + 12 * volume + 16 * accuracy);
        cap('MAC', 69 + 13 * volume + 9 * accuracy + 8 * long);
      }
    }
    if ((line.starts ?? 0) < 4 && !line.sparse) cap('TUP', 80 + 17 * volume);
    // The old roster dropped ball-security and moves from every QB even when measured.
    // Use verified grades or conservative rushing priors, also for pre-tracking seasons.
    const perGame = (s.ry ?? 0) / Math.max(1, line.games ?? 1);
    const mobile = unit((perGame - 3) / 37);
    const power = unit(((line.wt ?? 220) - 198) / 45);
    const moves: Grades = { BTK: 40 + 26 * mobile + 11 * power, CAR: 53 + 21 * mobile, JKM: 41 + 42 * mobile, SPM: 38 + 33 * mobile, SFA: 35 + 25 * mobile + 15 * power, TRK: 30 + 18 * mobile + 22 * power, BCV: 52 + 30 * mobile };
    for (const k in moves) a[k] = bounded(ref?.[k] ?? moves[k]);
  } else if (group === 'WR' || group === 'TE') {
    // Pre-target data: different passing volume, 9-14 game schedules and fewer routes
    // for tight ends. Productive starters get credit for yards/TD per game and role.
    const games = Math.max(8, line.games ?? 16);
    const perGame = ((s.rec ?? 0) + (s.recy ?? 0) / 30 + (s.rectd ?? 0) * 1.2) / games;
    const targets = s.tgt == null
      ? unit(perGame / (group === 'TE' ? 4.8 : 6.6))
      : unit(s.tgt / (group === 'TE' ? 78 : 92));
    cap('CIT', 78 + 21 * targets);
    cap('RTE', 77 + 22 * targets);
    cap('CTH', 80 + 19 * targets);
  }
  temperSparseFootball(line, pos, a);
  footballRole(line, pos, a);
  return a;
}

// Individual, approximate peak anchors for traits box scores cannot measure. Blend towards
// them by season strength. The goal is recognisable styles across a career, never one fixed
// version of the player. Positions alone previously made almost every CB slower than every ST.
const PITCH: Record<string, Partial<Record<string, number>>> = {
  '342229': { PAC: 98, DRI: 94, SHO: 92, PAS: 82, PHY: 77 },
  '418560': { PAC: 89, DRI: 81, SHO: 95, PAS: 73, PHY: 92 },
  '139208': { PAC: 79, DRI: 72, DEF: 93, PAS: 74, PHY: 90 },
  '88755': { PAC: 76, DRI: 89, SHO: 87, PAS: 96, DEF: 64, PHY: 78 },
  '406635': { PAC: 87, DRI: 92, PAS: 85, SHO: 85, PHY: 64 },
  '28003': { PAC: 92, DRI: 98, PAS: 93, SHO: 95, PHY: 65 },
  '8198': { PAC: 94, DRI: 92, PAS: 84, SHO: 96, PHY: 85 },
  '581678': { PAC: 81, DRI: 89, PAS: 87, DEF: 78, PHY: 85 },
  '357565': { PAC: 65, DRI: 84, PAS: 87, DEF: 89, PHY: 85 },
  '38253': { PAC: 80, SHO: 93, DRI: 86, PAS: 79, PHY: 85 }, // Lewandowski
  '27992': { PAC: 73, SHO: 77, DRI: 92, PAS: 93, DEF: 73, PHY: 65 }, // Modrić
  '148455': { PAC: 93, SHO: 90, DRI: 92, PAS: 82, PHY: 75 }, // Salah
  '68290': { PAC: 92, SHO: 86, DRI: 96, PAS: 87, PHY: 58 }, // Neymar
  '31909': { PAC: 56, SHO: 82, DRI: 83, PAS: 94, DEF: 71, PHY: 70 }, // Kroos
  '25557': { PAC: 76, SHO: 69, DRI: 73, PAS: 75, DEF: 91, PHY: 87 }, // Ramos
  '132098': { PAC: 71, SHO: 94, DRI: 83, PAS: 84, PHY: 84 }, // Kane
  '200512': { PAC: 94, SHO: 85, DRI: 90, PAS: 80, PHY: 75 }, // Mané
  '371998': { PAC: 96, SHO: 84, DRI: 92, PAS: 81, PHY: 69 }, // Vinícius
  '433177': { PAC: 87, SHO: 83, DRI: 89, PAS: 85, PHY: 69 }, // Saka
  '288230': { PAC: 94, SHO: 86, DRI: 91, PAS: 84, PHY: 60 }, // Dembélé
  '937958': { PAC: 89, SHO: 80, DRI: 92, PAS: 86, PHY: 60 }, // Yamal
  '3455': { PAC: 74, SHO: 92, DRI: 86, PAS: 84, PHY: 91 }, // Ibrahimović
  '50202': { PAC: 91, SHO: 83, DRI: 95, PAS: 86, PHY: 69 }, // Hazard
  '314353': { PAC: 79, SHO: 70, DRI: 80, PAS: 93, DEF: 78, PHY: 73 }, // Alexander-Arnold
  '39381': { PAC: 95, SHO: 88, DRI: 87, PAS: 84, PHY: 83 }, // Bale
  '125781': { PAC: 85, SHO: 87, DRI: 88, PAS: 85, DEF: 54, PHY: 69 }, // Griezmann
  '683840': { PAC: 77, SHO: 72, DRI: 91, PAS: 90, DEF: 73, PHY: 64 }, // Pedri
  '91845': { PAC: 90, SHO: 90, DRI: 87, PAS: 82, PHY: 70 }, // Son
  '65230': { PAC: 50, DRI: 80, PAS: 87, DEF: 87, PHY: 81 }, // Busquets
  '580195': { PAC: 85, SHO: 81, DRI: 93, PAS: 84, PHY: 66 }, // Musiala
  '398073': { PAC: 96, SHO: 76, DRI: 85, PAS: 82, DEF: 79, PHY: 80 }, // Hakimi
  '369081': { PAC: 89, SHO: 81, DRI: 85, PAS: 85, DEF: 80, PHY: 85 }, // Valverde
  '7600': { PAC: 78, SHO: 74, DRI: 95, PAS: 93, DEF: 65, PHY: 61 }, // Iniesta
  '7607': { PAC: 70, SHO: 75, DRI: 90, PAS: 96, DEF: 71, PHY: 65 }, // Xavi
  '3139': { PAC: 81, SHO: 88, DRI: 86, PAS: 95, DEF: 66, PHY: 78 }, // Beckham
  '17121': { PAC: 95, SHO: 96, DRI: 97, PAS: 91, PHY: 78 }, // Pelé
  '8024': { PAC: 93, SHO: 94, DRI: 98, PAS: 94, DEF: 40, PHY: 76 }, // Maradona
  '3207': { PAC: 96, SHO: 92, DRI: 91, PAS: 82, PHY: 78 }, // Henry
  '105470': { KIC: 87, REF: 91, HAN: 88, POS: 91, DIV: 87 }, // Alisson
  '108390': { KIC: 75, REF: 92, HAN: 91, POS: 90, DIV: 90 }, // Courtois
  '315858': { KIC: 75, REF: 92, HAN: 85, POS: 87, DIV: 91 }, // Donnarumma
  '17259': { KIC: 92, REF: 91, HAN: 90, POS: 92, DIV: 90 },
  // Codex (OpenAI). Additional estimates for players whose deployment hides a specialty.
  // Sources and scope in docs/astra/SOCCER.md. IDs distinguish the two Vitinhas, among others.
  '238223': { KIC: 96 }, // Ederson
  '262749': { KIC: 95 }, // Raya
  '557459': { DRI: 74, PAS: 67 }, // Van de Ven
  '86202': { DRI: 70, PAS: 74 }, // Rüdiger
  '204103': { SHO: 61, PAS: 68, DRI: 96, PHY: 96 }, // Adama Traoré
  '848509': { DEF: 80, PHY: 88 }, // Tchatchoua
  '472423': { PAC: 81, SHO: 73, PAS: 86, DEF: 84, PHY: 84 }, // James
  '484547': { PAC: 97, DEF: 75, DRI: 85 }, // Frimpong
  '475959': { PAC: 80, SHO: 68, DRI: 79, PAS: 80, DEF: 87 }, // Gvardiol
  '134270': { PAC: 56, SHO: 39, DRI: 62, DEF: 86, PHY: 91 }, // Burn
  '495666': { PAC: 79, DRI: 75, PAS: 73, DEF: 90 }, // Saliba
  '3333': { PAC: 77, SHO: 74, PAS: 86, DRI: 80, DEF: 81, PHY: 81 }, // Milner
  '161056': { PAC: 75, SHO: 73, PAS: 94, DRI: 85, DEF: 84 }, // Kimmich
  '487469': { SHO: 78, PAS: 93, DRI: 94, DEF: 76, PHY: 73 }, // PSG Vitinha
  '240306': { PAC: 71, PAS: 95, DRI: 86, DEF: 65 }, // Fernandes
  '316264': { PAC: 70, PAS: 92, DRI: 92, DEF: 66 }, // Ødegaard
  '451276': { SHO: 84, PAS: 88, DRI: 85, DEF: 72 }, // Szoboszlai
};
// Seasons with individual goalkeeping evidence outside the domestic clean
// sheet feed. Only shot-stopping, only the documented season and keeper.
// Original estimates, not a third-party ratings table. See SCOUTING.md.
const keeperSeasons: Record<number, [string, number, number]> = {
  2019: ['105470', 89, 92], // Alisson
  2021: ['315858', 90, 91], // Donnarumma
  2022: ['108390', 91, 92], // Courtois
  2023: ['111873', 90, 91], // Martínez
  2024: ['111873', 90, 91],
  2025: ['315858', 90, 92],
};
// End year of the season in which these players turned 29. The raw 'yrs' field
// counts seasons in the dataset, so it cannot serve as a player's age.
const PACE_PRIME: Record<string, number> = {
  '28003': 2016, '8198': 2014, '88755': 2020, '139208': 2021, '38253': 2018,
  '27992': 2015, '148455': 2021, '68290': 2021, '31909': 2019, '25557': 2015,
  '132098': 2022, '200512': 2021, '3455': 2011, '50202': 2020, '39381': 2018,
  '125781': 2020, '91845': 2021, '65230': 2017, '7600': 2013, '7607': 2009,
  '3333': 2015, '134270': 2021, '161056': 2024, '240306': 2024,
};
// League tracking plus individual scouting. [season ending year, conservative PAC floor].
// A timed sprint is evidence of straight-line speed, not acceleration or tight control.
// Distinguish a repeat sprinter from a single peak. Let the estimate fade outside that era.
const SPRINT: Record<string, [number, number]> = {
  '557459': [2024, 91], '848509': [2026, 92], '86202': [2022, 84], // Van de Ven, Tchatchoua, Rüdiger
  '451276': [2024, 82], '601883': [2025, 86], '401320': [2024, 69], // Szoboszlai, Nunes, O'Shea
  '485706': [2024, 75], '392591': [2024, 89], '583189': [2024, 93], // Onana, Ogbene, Elanga
  '487465': [2024, 90], '470607': [2023, 86], '503733': [2024, 90], // Neto, Johnson, Gordon
  '204103': [2022, 94], // Adama Traoré
};

// The imported wide midfield role also covers wing-backs. Secondary positions reflect ≥25%
// of minutes. A neighbouring season in another role gives a weaker signal for continuity.
// Only consult the player's raw season rows. Never re-rate recursively or depend on pool order.
const backRole = (p: string) => p === 'FB' || p === 'CB' || p === 'DM';
function pitchRoles(line: CardLine, a: Grades, ovr: number) {
  const pos = line.pos[0];
  const supports = pos === 'W' || pos === 'AM' || pos === 'CM' || pos === 'ST';
  let penalty = supports && line.pos.some(backRole) ? 9 : Infinity;
  let other: number[] | undefined;
  let minutes = 0;
  for (const l of careerOf(line) ?? []) {
    if (l === line) continue;
    const years = Math.abs(l.season - line.season);
    if (years > (supports ? 3 : 1)) continue;
    const role = l.pos[0];
    if (role === 'GK') continue;
    // Fade a previous or upcoming role over a few seasons. It does not grant eligibility.
    if (supports && penalty > 9) {
      const fade = Math.max(0, years - 1) * 9;
      if (backRole(role)) penalty = Math.min(penalty, 13 + fade);
      else if (l.pos.length > 1 && l.pos.some(backRole)) penalty = Math.min(penalty, 17 + fade);
      else if (role === 'CM' && pos !== 'CM') penalty = Math.min(penalty, 21 + fade);
    }
    if (role === pos || years > 1 || !l.fixedFace || !l.stats.min || l.stats === line.stats) continue;
    const weight = Math.min(2400, l.stats.min);
    other ??= [0, 0, 0, 0, 0, 0];
    const offset = (ovr - (l.fixedOvr ?? ovr)) * 0.7;
    for (let i = 0; i < SOCCER_OUT_FACE.length; i++) other[i] += (l.fixedFace[i] + offset) * weight;
    minutes += weight;
  }
  if (other) {
    for (let i = 0; i < SOCCER_OUT_FACE.length; i++) {
      const k = SOCCER_OUT_FACE[i][0];
      const diff = other[i] / minutes - a[k];
      // Keep output-driven shooting and assists season-specific. A role change is stronger
      // evidence for a non-scoring attribute that the primary position does not measure.
      if (Math.abs(diff) < 10 || (k === 'DEF' && backRole(pos))) continue;
      const drivenBySeason = k === 'PAS' || (k === 'SHO' && pos !== 'CB' && pos !== 'FB') || (k === 'DEF' && pos === 'CM' && diff < 0);
      a[k] = bounded(a[k] + diff * (drivenBySeason ? 0.15 : 0.34));
    }
  }
  if (pos === 'W' && line.pos.includes('CM')) penalty = Math.min(penalty, 23);
  if (!Number.isFinite(penalty)) return !!other;
  // A goal-concession rank is partly about the team. It gets a maximum of ±2 points.
  const cover = ((line.rk.def ?? 0.5) - 0.5) * 4;
  a.DEF = Math.max(a.DEF, bounded(ovr - penalty + cover, penalty === 9 ? 45 : 30, 83));
  if (penalty <= 16) a.PHY = Math.max(a.PHY, bounded(ovr - 12, 44, 80));
  return true;
}

// The saved OVR stays fixed. Spread large residuals across other skills used in the role.
// Leave room for future upgrades and preserve the speed of a verified sprinter.
function balancePitch(a: Grades, raw: Grades, pos: string, ovr: number, special: boolean) {
  const w = faceWeights('soccer', pos);
  let gap = ovr;
  for (const k in w) gap -= w[k] * a[k];
  if (Math.abs(gap) <= 2) return;
  const move = (gap - Math.sign(gap) * 1.5) / (1 - (w.PAC ?? 0));
  for (const k in w) {
    if (k === 'PAC') {
      // If a fullback's role calls for more pace than the individual estimate, compromise
      // by a few points without turning a converted centre-back into a sprinter.
      if (pos === 'FB' && raw.PAC > a.PAC && move > 0) a.PAC = bounded(a.PAC + Math.min(4, move, raw.PAC - a.PAC));
    } else {
      const headroom = pos === 'FB' && k !== 'DRI' ? 5 : 2;
      const ceiling = Math.max(a[k], Math.min(raw[k] + headroom, special ? 99 : 97));
      a[k] = bounded(a[k] + Math.max(-5, Math.min(5, move)), 1, ceiling);
    }
  }
}

function pitchProfile(line: CardLine, attrs: Grades): Grades {
  const a = { ...attrs };
  const pos = line.pos[0];
  const s = line.stats;
  const minutes = Math.max(0, s.min ?? 0);
  const ovr = line.fixedOvr ?? 60;
  const special = line.kind !== 'season';
  let checkRole = false;
  const strength = unit((ovr - 68) / 20);
  const creation = unit(((s.a ?? 0) * 90 + 120) / (minutes + 600) / 0.44);
  const goals = Math.max(0, (s.g ?? 0) - (s.pen ?? 0));
  const finish = unit((goals * 90 + 108) / (minutes + 600) / 0.66);
  if (pos === 'GK') {
    // Sample-weighted save outcomes inform positioning, without treating team defence
    // as an individual reflex measurement.
    if (s.cs != null && minutes > 0 && !special) a.POS = bounded(a.POS + 4 * (unit(s.cs * 90 / minutes) - 0.3));
  } else {
    const volume = unit(minutes / 1600);
    const height = line.ht ?? 181;
    if (pos === 'CB') {
      a.PAC = bounded(a.PAC + 3 * strength + Math.max(-2, Math.min(2, (183 - height) * 0.23)));
      a.PAS = bounded(a.PAS + 4 * strength + 2 * creation * volume);
    }
    if (pos === 'CM' && a.PAS > a.DEF && creation >= 0.54) {
      a.DEF = bounded(a.DEF - 11 * volume * creation);
      a.DRI = bounded(a.DRI + 3 * volume * creation);
    }
    if (['W', 'ST', 'AM', 'CM', 'FB'].includes(pos) && minutes > 0) {
      a.PAS = bounded(a.PAS + volume * (creation - 0.4) * 6);
      a.SHO = bounded(a.SHO + volume * (finish - (pos === 'ST' ? 0.6 : 0.35)) * 6);
    }
    if (pos === 'ST' && a.PAC > 87 && height <= 182) a.DRI = bounded(a.DRI + 4 * strength);
    if (minutes > 0) {
      checkRole = pitchRoles(line, a, ovr);
      // Reduce repeated ceiling passes for short spells. Keep the highest marks for genuine
      // season-long creation. Historical multi-year spell totals have no minutes and skip this.
      if (!special && a.PAS > 92) {
        const sustained = unit(((s.a ?? 0) - 8) / 9) * unit(minutes / 2300);
        a.PAS = bounded(92 + (a.PAS - 92) * (0.4 + 0.6 * sustained));
        checkRole = true;
      }
      if (pos === 'W' || pos === 'ST') {
        const prolific = unit((goals - 10) / 10) * unit((minutes - 900) / 900) * finish;
        if (prolific > 0 && a.SHO < 82) {
          a.SHO = bounded(a.SHO + Math.min(82 - a.SHO, 5 * prolific));
          checkRole = true;
        }
      }
    }
  }
  const anchor = PITCH[line.pid];
  if (anchor) {
    // A lower-OVR season still carries the player's identity. Preserve age and output variation.
    for (const key in anchor) {
      if (a[key] == null) continue;
      const paceAge = key === 'PAC' ? Math.max(0, line.season - (PACE_PRIME[line.pid] ?? line.season)) * 1.55 : 0;
      const target = anchor[key]! - Math.max(0, 90 - ovr) * 0.48 - paceAge + (special ? 4 : 0);
      a[key] = bounded(blend(a[key], target, 0.48 + 0.21 * strength));
    }
  }
  const sprint = SPRINT[line.pid];
  if (sprint && pos !== 'GK') {
    const delta = line.season - sprint[0];
    const fade = Math.max(0, Math.abs(delta) - 1) * (delta > 0 ? 2.3 : 1.5);
    a.PAC = Math.max(a.PAC, bounded(sprint[1] - fade + (special ? 3 : 0)));
  }
  if (checkRole || anchor || sprint || special) balancePitch(a, attrs, pos, ovr, special);
  if (pos === 'GK' && !special && minutes >= 1350) {
    const save = keeperSeasons[line.season];
    if (save?.[0] === line.pid) {
      a.DIV = Math.max(a.DIV, save[1]);
      a.REF = Math.max(a.REF, save[2]);
    }
  }
  return a;
}

export function scoutPitch(line: CardLine, attrs: Grades): Grades {
  const a = pitchProfile(line, attrs);
  // Keep the level-one floor of every upgraded skill. Both editions share the original
  // stats object. Only the small set of built specials pays for the extra profile.
  if (line.seasonId) {
    const base = careerOf(line)?.find(l => l.id === line.seasonId);
    if (base?.fixedFace?.length === 6) {
      const raw: Grades = {};
      const face = base.pos[0] === 'GK' ? SOCCER_GK_FACE : SOCCER_OUT_FACE;
      for (let i = 0; i < face.length; i++) raw[face[i][0]] = base.fixedFace[i];
      const season = pitchProfile(base, raw);
      for (const k in a) a[k] = Math.max(a[k], season[k]);
    }
  }
  return a;
}


// A special edition should excel at the thing its season was selected for.
// The six default face keys miss e.g. steals by a PG, blocks by a PF, sacks
// by an OLB, and passing by a big. The additions below only affect playable
// traits. No pack, chemistry, challenge, circulation or quick-sell math here.
const honors: Record<string, string[]> = {
  STL:['STL','PRD'], BLK:['BLK','IND'], REB:['REB','IND'], AST:['PAS','HND'],
  SCORING:['MID','LAY','CLS'], PASSYDS:['THP','DAC','TUP'], RECYDS:['CTH','RTE'],
  SACKS:['FMV','PMV','BSH'], INTS:['CTH','ZCV','PRC'],
};

function primary(line: CardLine, pos: string): string[] {
  if (leadBack(line) && groupOf(pos)==='RB') return ['RBK','IBL','STR','TRK','BTK','CAR'];
  if (pos === 'LB' && (line.stats.sk ?? 0) >= 8) return ['FMV','PMV','BSH','PUR'];
  for (const key of line.honors) if (honors[key]) return honors[key];
  return [];
}

/** Keep the regular face layout, but surface any missing signature skills
 * on the card that celebrates them. Does not change the keys for normal XP. */
export function showcase(line: CardLine, pos: string, keys: string[], attrs: Grades): string[] {
  if (leadBack(line) && groupOf(pos)==='RB') return ['RBK','TRK','STR','BTK','CAR','SPD'];
  const signature = primary(line,pos).filter(k=>attrs[k]!=null);
  if (!signature.length) return keys;
  const out = keys.slice();
  for (const k of signature.slice(0,2)) {
    if (out.includes(k)) continue;
    let replace = -1;
    for (let i=0;i<out.length;i++) {
      if (signature.includes(out[i])) continue;
      if (replace < 0 || attrs[out[i]] < attrs[out[replace]]) replace=i;
    }
    if (replace >= 0) out[replace]=k;
  }
  return out;
}

function coreSkills(line: CardLine, pos: string, a: Grades) {
  const standard = profileQuality(line.sport,pos,a);
  if (groupOf(pos)==='RB' && a.RBK!=null && a.IBL!=null && leadBack(line)) {
    return Math.max(standard, 0.35*a.RBK+0.2*a.IBL+0.16*a.STR+0.14*a.TRK+0.1*a.BTK+0.05*a.CAR);
  }
  if (pos==='LB' && (line.stats.sk ?? 0)>=8) {
    return Math.max(standard, 0.4*Math.max(a.PMV,a.FMV)+0.25*a.BSH+0.2*a.PUR+0.15*a.TAK);
  }
  return standard;
}

/** A four can earn his minutes through perimeter defense, shooting and
 * ball skills. Test his wing profile as well as his interior game. Keep the
 * same test as his level or edition improves. No extra attributes are issued. */
export function supported(line: CardLine, pos: string, a: Grades) {
  const grade = coreSkills(line,pos,a);
  return line.sport === 'nba' && pos === 'PF' ? Math.max(grade, profileQuality('nba','SF',a)) : grade;
}

export function promoteSpecialist(line:CardLine, pos:string, a:Grades, shown:number): Grades {
  const base = coreSkills(line,pos,a);
  if (base >= shown - 2) return a;
  const signature = primary(line,pos);
  const weights = roleWeights(line.sport,pos);
  const out = { ...a };
  // A featured blocking back should improve his actual blocking before
  // receiving elite trucking from a handful of short-yardage carries.
  const blocking = pos === 'RB' && leadBack(line) && a.RBK != null && a.IBL != null;
  if (blocking) {
    out.RBK = Math.max(a.RBK, Math.min(a.RBK + 17, shown - 3));
    out.IBL = Math.max(a.IBL, Math.min(a.IBL + 15, shown - 3));
  }
  // Lift the top of the skill profile first. Physical tools, free throws
  // and outside range don't come from winning a rebounding or passing crown.
  const candidates = Object.keys(a).filter(k => {
    if (['SPD','ACC','AGI','VRT','STA','FT'].includes(k)) return false;
    if (k==='3PT' && a[k]<81) return false;
    if (signature.includes(k)) return a[k]>=62;
    return a[k]>=67 && (weights[k]??0)>=0.075;
  });
  const score = (k:string) => (signature.includes(k)?14:0)+(weights[k]??0)*49 + a[k]*0.56;
  const best = candidates.sort((k,l)=>score(l)-score(k)).slice(0,4);
  const shortfall = shown - 2 - base;
  for (let i=0; i<best.length; i++) {
    const k = best[i];
    const target = shortfall*(i===0 ? 1.5 : i===1 ? 1.23 : i===2 ? 0.98 : 0.73);
    // Favor the celebrated skill without giving a steals leader a better
    // jumper than the league's top shooters, or a volume passer perfect power.
    const limit = signature.includes(k) ? (k === 'THP' ? 17 : 22)
      : signature.length && ['MID','3PT','DNK','SDK','LAY','CLS'].includes(k) ? 5 : 15;
    const gain = blocking && k === 'TRK' && (line.stats.car ?? 0) < 20 ? Math.min(limit, 5) : limit;
    out[k] = Math.max(out[k], bounded(a[k] + Math.min(gain, target)));
  }
  return out;
}

/** Position-weighted performance, separate from the value used in receipts.
 * For same-season grades let the evidence repair an unusually large mismatch.
 * This can't lift anyone more than five above the real, playable profile. */
export function matchGrade(rc: RatedCard): number {
  const line = rc.line;
  if (line.sport === 'soccer') return rc.ovr;
  const cap = rc.tier === 'goat' ? 110 : rc.tier === 'spotlight' ? 105 : 99;
  const quality = supported(line,rc.pos,rc.attrs);
  const roster = rc.rawOvr ?? rc.ovr;
  let target=roster;
  if (rc.tier==='promo' || rc.tier==='legend') {
    target = Math.max(roster, Math.min(rc.ovr,quality+4));
  }
  // Honour the very same season on ALL derived editions and variants.
  // Never lower a grade when a level or edition raised the actual skills.
  if (cap === 99) {
    const ref=line.ratingReference, honors=seasonHonors(line);
    const honor = honors.includes('MVP') || honors.includes('DPOY') ? 93 :
      honors.includes('ALLPRO1') || honors.includes('ALLNBA1') ? 89 : 0;
    // The external season is also a baseline. Otherwise a cold streak would
    // quietly restore a player to his peak as soon as a game starts.
    const rank = Math.max(honor, ref?.ovr ?? 0) + (rc.formDelta ?? 0);
    const observed = (line.games ?? 0) / pickFor(line.sport, { nba: 58, nfl: 12, soccer: 30 });
    const played = line.sparse && honor ? 1 : unit(observed);
    const trust = ref?.kind==='preseason' && !honor ? 0.42 : 0.85;
    if (rank > target) target=Math.max(target,Math.min(quality+5,blend(roster,rank,played * trust)));
  }
  // The same sparse percentiles also supplied the old roster grade. Don't
  // let that grade put an estimated season straight back at its career peak.
  const room = 8 - 7 * sparseFootballWeight(line, rc.pos);
  return bounded(Math.min(target, quality + room), 1, cap);
}

// Codex (OpenAI), Astra. Exercise the real season pool, including lower-tier cards and upgrades.
import { beforeAll, describe, expect, it } from 'vitest';
import { SOCCER } from '../engine/sport';
import { cardPlayer } from '../game/soccer2/arcade';
import { agility, passError, topSpeed } from '../game/soccer2/ratings';
import { cardId, careerOf, loadCards } from './cards';
import { faceWeights } from './card-face';
import { rateCard } from './rate';
import { matchGrade } from './scouting';
import type { RatedCard } from './types';

describe.runIf(SOCCER)('Astra soccer scouting', () => {
  const cards = new Map<string, RatedCard>();
  const seasons: RatedCard[] = [];
  beforeAll(async () => {
    const { lines } = await loadCards('soccer');
    for (const line of lines) {
      const rc = rateCard(line);
      cards.set(line.id, rc);
      if (line.kind === 'season') seasons.push(rc);
    }
  });
  function season(pid: string, year: number) {
    const c = seasons.find(({ line }) => line.pid === pid && line.season === year);
    if (!c) throw new Error('Missing season ' + pid + '/' + year);
    return c;
  }
  const player = (c: RatedCard) => cardPlayer({ ...c.line, ovr: c.ovr, attrs: c.attrs });

  it('keeps documented sprint speed on silver cards without giving a tall defender a winger’s close control', () => {
    const van = season('557459', 2025);
    const walker = season('95424', 2023);
    const jackson = season('848509', 2026);
    expect(van.tier).toBe('silver');
    expect(jackson.tier).toBe('silver');
    expect(van.attrs.PAC).toBeGreaterThanOrEqual(88);
    expect(Math.abs(topSpeed(player(van)) - topSpeed(player(walker)))).toBeLessThan(0.25);
    expect(agility(player(van))).toBeLessThan(agility(player(walker)));
    expect(jackson.attrs.PAC).toBeGreaterThanOrEqual(90);
    expect(jackson.attrs.DEF).toBeGreaterThanOrEqual(60);
    expect(season('86202', 2022).attrs.PAC).toBeGreaterThanOrEqual(80);
    expect(season('86202', 2026).attrs.PAC).toBeLessThan(season('86202', 2022).attrs.PAC);
    expect(season('401320', 2024).attrs.PAC).toBeLessThan(80);
  });

  it('respects secondary roles, preserves the original position list and distinguishes attacking wingers', () => {
    const wide = seasons.filter(c => c.pos === 'W');
    const hybrids = wide.filter(c => c.line.pos.some(p => p === 'FB' || p === 'CB' || p === 'DM'));
    expect(hybrids.length).toBeGreaterThan(350);
    expect(hybrids.filter(c => c.attrs.DEF < 45 || c.attrs.DEF > 85)).toEqual([]);
    expect(wide.filter(c => c.attrs.DEF < 45).length / wide.length).toBeGreaterThan(0.75);
    const frimpong = season('484547', 2023);
    expect(frimpong.line.pos).toEqual(['W', 'FB']);
    expect(frimpong.attrs.DEF).toBeGreaterThanOrEqual(65);
    expect(rateCard(frimpong.line, 1, 'FB').attrs).toEqual(frimpong.attrs);
    const james = season('472423', 2022);
    expect(james.line.pos).toEqual(['W']);
    expect(james.attrs.DEF).toBeGreaterThanOrEqual(70);
    expect(rateCard(james.line, 1, 'FB').pos).toBe('W');
    expect(season('134270', 2024).attrs.PAC).toBeLessThan(70);
    expect(season('475959', 2026).attrs.DRI).toBeGreaterThanOrEqual(70);
    expect(season('495666', 2026).attrs.PAS).toBeGreaterThanOrEqual(65);
  });

  it('keeps technique, creation, non-penalty scoring and keeper distribution distinct', () => {
    const cm = season('487469', 2026);
    const st = season('586853', 2026);
    expect(cm.line.name).toBe(st.line.name);
    expect(cm.attrs.DRI).toBeGreaterThan(cm.attrs.DEF);
    expect(cm.attrs.PAS - st.attrs.PAS).toBeGreaterThan(20);
    expect(season('240306', 2026).attrs.PAS).toBeGreaterThan(season('316264', 2026).attrs.PAS);
    const perfectPassers = seasons.filter(c => c.attrs.PAS === 99 && c.line.stats.min);
    expect(perfectPassers.length).toBeGreaterThan(0);
    expect(perfectPassers.every(c => (c.line.stats.a ?? 0) >= 15)).toBe(true);
    const striker = season('90024', 2014);
    expect(striker.attrs.SHO).toBeGreaterThanOrEqual(80);
    const penalties = { ...striker.line.stats, pen: striker.line.stats.g };
    expect(rateCard({ ...striker.line, stats: penalties }).attrs.SHO).toBeLessThan(striker.attrs.SHO);
    const ederson = season('238223', 2025);
    expect(ederson.attrs.KIC).toBeGreaterThanOrEqual(88);
    expect(season('262749', 2024).attrs.KIC).toBeGreaterThanOrEqual(85);
    expect(passError(player(ederson))).toBeLessThan(passError(player({ ...ederson, attrs: { ...ederson.attrs, KIC: 70 } })));
  });

  it('avoids abrupt skill swings across adjacent seasons with similar OVR, including transfers', () => {
    let changed = 0, unchanged = 0, changedJumps = 0, unchangedJumps = 0;
    for (const c of seasons) {
      if (c.pos === 'GK' || c.ovr < 75) continue;
      for (const next of careerOf(c.line) ?? []) {
        if (next.season !== c.line.season + 1) continue;
        const d = cards.get(next.id)!;
        if (d.ovr < 75 || d.pos === 'GK' || Math.abs(d.ovr - c.ovr) > 4) continue;
        const jump = Object.keys(c.attrs).some(k => Math.abs(c.attrs[k] - d.attrs[k]) >= 20);
        if (c.pos === d.pos) {
          unchanged++;
          if (jump) unchangedJumps++;
        } else {
          changed++;
          if (jump) changedJumps++;
        }
      }
    }
    expect(changed).toBeGreaterThan(500);
    expect(unchanged).toBeGreaterThan(3000);
    expect(changedJumps / changed).toBeLessThan(0.03);
    expect(unchangedJumps / unchanged).toBeLessThan(0.01);
  });

  it('checks every card against its source and keeps every promo and legend an upgrade', () => {
    const errors: string[] = [];
    let upgrades = 0, largeGaps = 0;
    const drift = new Map<string, { n: number; sum: number }>();
    for (const c of cards.values()) {
      const l = c.line;
      const identity = l.id === cardId('soccer', l.kind, l.season, l.pid, l.fr) && c.pos === l.pos[0];
      if (!identity || c.ovr !== l.fixedOvr || c.rawOvr !== l.fixedOvr || matchGrade(c) !== c.ovr) errors.push(l.id);
      const w = faceWeights('soccer', c.pos);
      let gap = c.ovr;
      const base = l.seasonId ? cards.get(l.seasonId) : undefined;
      if (c.face?.length !== 6 || new Set(c.face.map(([k]) => k)).size !== 6) throw new Error(l.id);
      for (const [i, [k, , v]] of c.face.entries()) {
        if (c.attrs[k] !== v || !Number.isInteger(v) || v < 1 || v > 99 || (base && v < base.attrs[k])) errors.push(l.id + ' ' + k);
        gap -= v * (w[k] ?? 0);
        if (l.kind === 'season') {
          const key = c.pos + '/' + k;
          const d = drift.get(key) ?? { n: 0, sum: 0 };
          d.n++;
          d.sum += v - l.fixedFace![i];
          drift.set(key, d);
        }
      }
      if (Math.abs(gap) >= 3 - 1e-8) largeGaps++;
      if (Math.abs(gap) >= 5 - 1e-8) errors.push(l.id + ' weighted face');
      if (l.kind === 'promo' || l.kind === 'legend') {
        upgrades++;
        if (!base || c.ovr <= base.ovr || !c.face.some(([k, , v]) => v > base.attrs[k])) errors.push(l.id + ' upgrade');
      }
    }
    expect(cards.size).toBeGreaterThan(30000);
    expect(upgrades).toBeGreaterThan(400);
    expect(drift.size).toBe(48);
    for (const [key, d] of drift) expect(Math.abs(d.sum / d.n), key).toBeLessThan(key === 'W/DEF' ? 5 : 1.5);
    expect(largeGaps).toBeLessThan(12);
    expect(errors).toEqual([]);
  });

  it('rebuilds a saved ID and level without mutating the raw face or depending on iteration order', () => {
    const source = season('557459', 2024).line;
    const untouched = [...source.fixedFace!];
    const saved = { id: source.id, level: 5 };
    const fromSave = rateCard(cards.get(saved.id)!.line, saved.level);
    expect(fromSave.ovr).toBe(source.fixedOvr! + 2);
    expect(fromSave.attrs.PAC).toBe(Math.min(99, cards.get(saved.id)!.attrs.PAC + 4));
    expect(source.fixedFace).toEqual(untouched);
    for (const c of [...cards.values()].reverse()) {
      if (c.line.seasonId) expect(rateCard(c.line).attrs).toEqual(c.attrs);
    }
  });
});

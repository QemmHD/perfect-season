// Readable text on the court (nba-3, NBA-22; Claude 2026-11-16): every name in the card data prints
// whole in the pixel font, no two men on a court share a tag, and the chips never overlap.
import { describe, expect, it } from 'vitest';
import { hashString, rng } from '../../engine/rng';
import { chipWidth, CHIP_H, F35, foldName, glyphMisses, layoutLabels, meterOffset, type Placed, uniqueTags } from './labels';
import { tagOf } from './ratings';
import { CAM, camOf, camStart, camStep, project } from './camera';
import { RIM, RIM_H } from './engine';
import cardsText from '../../data/cards-nba.json?raw';

const cards = JSON.parse(cardsText) as { players: unknown[][] };
const names = [...new Set(cards.players.map((r) => r[1]).filter((n): n is string => typeof n === 'string'))];

describe('the pixel font and names (NBA-22)', () => {
  it('folds every name in cards-nba.json to letters it has: 0 glyph misses (nba-1: 122 names with holes)', () => {
    expect(names.length).toBeGreaterThan(3000);
    const bad = names.filter((n) => glyphMisses(n).length > 0 || [...n.toUpperCase().normalize('NFD')].some((c) => /\p{L}/u.test(c) && !foldName(c)));
    expect(bad).toEqual([]);
    // and the tags the court prints too
    expect(names.filter((n) => glyphMisses(tagOf(n)).length > 0)).toEqual([]);
  });

  it('spells the accented and whole letters out', () => {
    expect(foldName('Nikola Jokić')).toBe('NIKOLA JOKIC');
    expect(foldName('Luka Dončić')).toBe('LUKA DONCIC');
    expect(foldName('Dražen Petrović')).toBe('DRAZEN PETROVIC');
    expect(foldName('Šarūnas Marčiulionis')).toBe('SARUNAS MARCIULIONIS');
    expect(foldName('Ørjan Łukasz Đorđe Weiß Æon Œil')).toBe('ORJAN LUKASZ DORDE WEISS AEON OEIL');
    expect(foldName('Hedo Türkoğlu')).toBe('HEDO TURKOGLU');
    expect(foldName("D'Angelo O’Neal")).toBe("D'ANGELO O'NEAL");
  });

  it('has the V2 punctuation: & / : + \' ( ) ,', () => {
    for (const c of "&/:+'(),") expect(F35[c], c).toMatch(/^[01]{15}$/);
    expect(foldName('SCREEN & ROLL')).toBe('SCREEN & ROLL');
    expect(foldName('3/4 · 2:00 +12 (OT), GO')).toBe('3/4 · 2:00 +12 (OT), GO');
  });
});

describe('on-court tags', () => {
  it('a shared surname gets the first initial, then two letters, then a number', () => {
    const men = [
      { name: 'Joe Johnson', tag: 'JOHNSON' },
      { name: 'Magic Johnson', tag: 'JOHNSON' },
      { name: 'Larry Bird', tag: 'BIRD' },
    ];
    expect(uniqueTags(men)).toEqual(['J.JOHNSON', 'M.JOHNSON', 'BIRD']);
    expect(uniqueTags([{ name: 'Jalen Green', tag: 'GREEN' }, { name: 'Jeff Green', tag: 'GREEN' }])).toEqual(['JA.GREEN', 'JE.GREEN']);
    expect(uniqueTags([{ name: 'A B', tag: 'B' }, { name: 'A B', tag: 'B' }])).toEqual(['A.B 1', 'A.B 2']);
  });

  it('0 duplicate tags across 1,000 random squads paired on 500 courts (nba-1: 76 of 500 courts)', () => {
    const r = rng(hashString('tags'));
    let dupCourts = 0;
    let before = 0;
    for (let c = 0; c < 500; c++) {
      const ten = Array.from({ length: 10 }, () => {
        const name = names[Math.floor(r() * names.length)];
        return { name, tag: tagOf(name) };
      });
      if (new Set(ten.map((m) => foldName(m.tag))).size < 10) before++;
      const tags = uniqueTags(ten);
      if (new Set(tags).size < 10) dupCourts++;
    }
    expect(dupCourts).toBe(0);
    // and the draw really brings collisions to resolve (same surnames, and folded names that meet)
    expect(before).toBeGreaterThan(10);
  });
});

describe('chip layout', () => {
  it('0 overlaps in 1,000 frames of clustered chips; the top priority always placed where it asked', () => {
    const r = rng(hashString('chips'));
    for (let f = 0; f < 1000; f++) {
      const W = 393;
      const H = 852;
      const reqs = Array.from({ length: 2 + Math.floor(r() * 6) }, (_, i) => ({
        text: ['CURRY', '41%', 'OPEN', 'J.JOHNSON 37%', 'CATCH & SHOOT', 'SCREEN'][i % 6],
        x: 120 + r() * 150,
        y: 200 + r() * 120,
        pri: Math.floor(r() * 7),
        color: '#fff',
      }));
      const placed = layoutLabels(reqs, W, H);
      for (let i = 0; i < placed.length; i++) {
        const a = placed[i];
        expect(a.bw).toBe(chipWidth(a.text));
        expect(a.bh).toBe(CHIP_H);
        for (let j = i + 1; j < placed.length; j++) {
          const b = placed[j];
          const hit = a.bx < b.bx + b.bw && b.bx < a.bx + a.bw && a.by < b.by + b.bh && b.by < a.by + a.bh;
          expect(hit).toBe(false);
        }
      }
      const top = [...reqs].sort((a, b) => b.pri - a.pri)[0];
      expect(placed.some((q) => q.text === top.text && q.by === Math.round(top.y))).toBe(true);
    }
  });

  it('chips are 7 art pixels tall (14 px at z 2)', () => {
    expect(CHIP_H).toBe(14);
  });
});

describe('shot visibility', () => {
  const tag = (text: string, pri: number, x: number, y: number) => ({ text, pri, x, y, color: '#fff' });
  const covers = (p: Placed, x: number, y: number, pad: number) =>
    x+pad > p.bx && x-pad < p.bx+p.bw && y+pad > p.by &&
    y-pad < p.by+p.bh+(p.pri === 3 || p.pri === 4 ? 3 : 0);

  it('clears both lips of the rim, the moving net, the ball and the meter in portrait and landscape', () => {
    for (const [W,H,safeTop,safeBottom,top] of [[320,568,76,368,65], [393,852,115,568,114], [568,320,100,296,94], [852,393,100,369,94]]) {
      const box = { safeTop, safeBottom, hudBottom: top, land: W > H };
      for (const yaw of [CAM.yaw, -CAM.yaw]) for (const distance of [2.8, 5, 12]) {
        const at = { cx: RIM.cx-distance, cz: 0 };
        const guard = { cx: at.cx+1.3, cz: -.55 };
        const subject = { at, ball: at, flying: false, shot: false, defender: guard, locked: true };
        const frame = { W, H, box, rim: { ...RIM, h: RIM_H }, subject, yaw, zoom: 1 };
        const c = camOf(camStep(camStart(), frame, 1/60), W, H, box);
        const rim = project(c, RIM.cx, RIM.cz, RIM_H);
        const head = project(c, at.cx, at.cz, 9);
        const defender = project(c, guard.cx, guard.cz, 8);
        const R = Math.round(Math.min(W,H)*.09), th = Math.round(R*.27);
        const cy = head.y + Math.round(R*.3), outer = R+th/2+4;
        const meter = { left: head.x-outer, right: head.x+outer, top: cy-outer, bottom: cy };
        for (const defense of [true, false]) {
          let previous: Placed[] = [];
          for (const t of [0, .25, .5, .75, 1]) {
            const ball = project(c, at.cx+.7+(distance-.7)*t, .42*(1-t), RIM_H+3*Math.sin(t*Math.PI));
            const area = { top, bottom: safeBottom, heads: [head,defender], width: chipWidth, rim, ball,
              meter: defense ? undefined : meter, previous };
            const reqs = defense
              ? [tag('DEFENDER', 4, defender.x, defender.y-24), tag('HEAVY', 5, head.x, head.y-20)]
              : [tag('HEAVY', 5, head.x, cy-R-th-35), tag('PERFECT TIMING', 6, head.x, cy-R-th-18)];
            const placed = layoutLabels(reqs, W, H, area);
            expect(placed.map(p => p.text)).toEqual([reqs[1].text, reqs[0].text]);
            if (!defense) {
              const [a,b] = placed;
              expect(a.by-b.by).toBe(CHIP_H+2);
              expect(Math.abs(a.bx+a.bw/2 - b.bx-b.bw/2)).toBeLessThanOrEqual(.5);
            }
            for (const p of placed) {
              expect(p.bx >= 1 && p.bx+p.bw < W && p.by >= top && p.by+p.bh <= safeBottom).toBe(true);
              expect(covers(p, ball.x, ball.y, Math.max(4.5, .59*ball.s))).toBe(false);
              if (!defense) expect(p.bx >= meter.right || p.bx+p.bw <= meter.left ||
                p.by >= meter.bottom || p.by+p.bh <= meter.top).toBe(true);
              // Project actual ring, mesh and recoiling hem points through the lens.
              for (const depth of [0, .5, 1]) for (let i=0; i<12; i++) {
                const a = i*Math.PI/6;
                const r = .75*(1-.48*Math.sin(depth*1.65)+.25*Math.sin(depth*Math.PI));
                const pt = project(c, RIM.cx+r*Math.cos(a)+depth*.25, r*Math.sin(a)+depth*.16, RIM_H-depth*1.82);
                if (covers(p, pt.x, pt.y, Math.max(1, .11*rim.s))) throw Error(p.text+' overlaps the hoop at '+W);
              }
            }
            previous = placed;
          }
        }
      }
    }
  });

  it('holds the same shoulder as the lens moves past centre and the grade changes', () => {
    let previous: Placed[] = [];
    const meter = { left: 123, right: 197, top: 127, bottom: 164 };
    for (let i = 0; i < 24; i++) {
      const rim = { x: 160 + (i%2 ? .4 : -.4), y: 111, s: 11 };
      const ball = { x: 161, y: 148-i*1.5, s: 10 };
      const placed = layoutLabels([tag(i < 10 ? 'HEAVY' : 'PERFECT TIMING', 6, 160, 108),
        tag(i < 10 ? 'CATCH & SHOOT' : 'HEAVY', 5, 160, 92)], 320, 568,
        { top: 78, bottom: 368, heads: [], width: chipWidth, rim, ball, meter, previous });
      expect(placed).toHaveLength(2);
      for (const p of placed) expect(p.bx).toBeGreaterThan(rim.x);
      if (previous.length) expect(Math.abs(previous[0].by - placed[0].by)).toBeLessThanOrEqual(2);
      previous = placed;
    }
  });

  it('drops pinned odds under the dribble and preserves timing when there is only one free row', () => {
    const ball = { x: 155, y: 258, s: 11 };
    const area = { top: 110, bottom: 302, heads: [], width: chipWidth, ball };
    const pinned = { ...tag('84%', 2, 155, 250), slack: 0 };
    expect(layoutLabels([pinned], 320, 568, area)).toEqual([]);
    const meter = { left: 115, right: 195, top: 130, bottom: 163 };
    const labels = layoutLabels([tag('PERFECT TIMING', 6, 155, 102), tag('HEAVY', 5, 155, 85)], 320, 568,
      { ...area, meter, bottom: 124 });
    expect(labels[0].text).toBe('PERFECT TIMING');
    expect(labels[0].by).toBe(110);
  });
});

describe('placement at the start of a shot', () => {
  const ball = { x: 286, y: 165, s: 4.6 };
  const rim = { x: 263, y: 134, s: 4.9 };

  it('gives a clipped net breathing room inside a 568 × 320 view', () => {
    const cy = 171;
    const offset = meterOffset(284, cy, 29, 8, rim, ball);
    expect(offset).toBe(4);
    const distance = (dx: number) => Math.hypot(284+dx-rim.x, cy-rim.y-1.3*rim.s);
    expect(distance(0)).toBeLessThan(29+8/2+3+.65*rim.s);
    expect(distance(offset)).toBeGreaterThan(29+8/2+3+.65*rim.s);
    expect(meterOffset(284, 174, 29, 8, { ...rim, x: 293 }, ball)).toBe(-4);
  });

  it('leaves a clean view, a central overlap, and the ball or green target at risk alone', () => {
    expect(meterOffset(284, 170, 29, 8, { ...rim, x: 230 }, ball)).toBe(0);
    expect(meterOffset(284, 170, 29, 8, { ...rim, x: 284 }, ball)).toBe(0);
    expect(meterOffset(284, 170, 29, 8, rim, { ...ball, x: 268 })).toBe(0);
    expect(meterOffset(284, 170, 29, 8, { ...rim, x: 304 }, ball)).toBe(0);
    expect(meterOffset(196, 236, 35, 9, { x: 170, y: 193, s: 13 }, { x: 195, y: 218, s: 14 })).toBe(0);
  });
});

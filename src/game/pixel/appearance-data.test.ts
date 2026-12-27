// players-3: the curated appearance data. Every row names a real card player, sits inside his card
// seasons, is cited and reviewed, takes skin only from a cited photo; the built files are in step with
// their sources and small; and every first-run player is curated (V2 C.1.4: "the 12 players shown in
// each sport's first-run flow and starter pack must be Tier A").
import { appearanceFor, type Sport, useAppearanceFile } from './appearance';
import { loadCards } from '../../ut/cards';
import FIRST_RUN from '../../data/appearance/first-run.json';
import NBA from '../../data/appearance/nba.json';
import NFL from '../../data/appearance/nfl.json';
import SOCCER from '../../data/appearance/soccer.json';
import type { AppearanceFile } from './appearance';

// node-only modules, loaded untyped (the app's type check has no node types): the build script itself
// and zlib
interface Row {
  pid: string;
  name: string;
  src: string;
  skinSrc?: string;
  reviewed: string;
  look: { skin?: number };
  eras?: { from: number; to: number; skin?: number }[];
}
interface Script {
  readSource(s: Sport): { players: Row[] };
  compile(src: unknown): AppearanceFile;
  compactText(f: AppearanceFile): string;
}
const script = (): Promise<Script> => import(/* @vite-ignore */ '../../../scripts/' + 'build_appearance.ts');
const gzipSize = async (text: string): Promise<number> => (await import(/* @vite-ignore */ 'node:' + 'zlib')).gzipSync(text).length;
let S: Script;
beforeAll(async () => {
  S = await script();
});

const SPORTS: Sport[] = ['nba', 'nfl', 'soccer'];
const BUILT: Record<Sport, AppearanceFile> = { nba: NBA as AppearanceFile, nfl: NFL as AppearanceFile, soccer: SOCCER as AppearanceFile };
const BUILT_TEXT = (s: Sport) => JSON.stringify(BUILT[s]) + '\n';

describe.each(SPORTS)('%s appearance data', (sport) => {
  const src = () => S.readSource(sport);

  it('is in step with its source (scripts/build_appearance.ts --build)', () => {
    expect(BUILT_TEXT(sport)).toBe(S.compactText(S.compile(src())));
  });

  it('is at most 20 KB gzipped', async () => {
    expect(await gzipSize(BUILT_TEXT(sport))).toBeLessThanOrEqual(20 * 1024);
  });

  it('cites and reviews every row, and every skin tone has the photo it was picked from', () => {
    for (const r of src().players) {
      expect(r.src.length, r.pid).toBeGreaterThan(10);
      expect(r.reviewed.length, r.pid).toBeGreaterThan(5);
      const skins = [r.look.skin, ...(r.eras ?? []).map((e) => e.skin)].filter((s) => s !== undefined);
      if (!skins.length) continue;
      // Codex (OpenAI) · Astra. An art reference is a citation, never a
      // downloaded texture. Accept only a specific image in a known archive.
      if (r.skinSrc?.startsWith('Commons File:')) {
        expect(r.skinSrc, r.pid).toMatch(/^Commons File:.+\.(jpe?g|png)$/i);
      } else if (sport === 'nba') {
        expect(r.skinSrc, r.pid).toMatch(/^https:\/\/cdn\.nba\.com\/headshots\/nba\/latest\/260x190\/\d+\.png$/);
      } else if (sport === 'nfl' && r.skinSrc?.startsWith('Archive photo: ')) {
        // Stable file names, with their human-readable source pages in src.
        const url = new URL(r.skinSrc.slice('Archive photo: '.length));
        expect(url.protocol, r.pid).toBe('https:');
        expect(['images.ajc.com', 'leadersgroup-sbj-prod.web.arc-cdn.net',
          'dxbhsrqyrr690.cloudfront.net', 'arblackhalloffame.org', 'legacymedia.sportsplatform.io'], r.pid).toContain(url.hostname);
        expect(url.pathname, r.pid).toMatch(/\/[a-z0-9_-]{10,}\.(jpg|png)$/i);
        expect(r.src, r.pid).toContain(url.href);
      } else if (sport === 'nfl' && r.skinSrc?.startsWith('https://static.clubs.nfl.com/')) {
        // Team-hosted archive, including playing-era galleries and the Hall of Fame.
        expect(r.skinSrc, r.pid).toMatch(/^https:\/\/static\.clubs\.nfl\.com\/image\/(private|upload)\/(?:t_(?:photogallery|new_photo_album|editorial_landscape_mobile)\/f_auto|t_editorial_landscape_12_desktop|t_ratio16_9-size60-f_webp-c_fill)\/[a-z0-9-]+\/[a-z0-9]{20}(?:\.jpg)?$/);
      } else if (sport === 'nfl') {
        expect(r.skinSrc, r.pid).toMatch(/^https:\/\/static\.www\.nfl\.com\/image\/(private|upload)\/f_auto,q_auto\/league\/[a-zA-Z0-9_-]+$/);
      } else {
        throw Error('Missing Commons photo citation for ' + r.pid);
      }
    }
  });

  it('names real card players, with eras inside their card seasons', async () => {
    const { lines } = await loadCards(sport);
    const seasons = new Map<string, { name: string; min: number; max: number }>();
    for (const l of lines) {
      const s = seasons.get(l.pid) ?? { name: l.name, min: l.season, max: l.season };
      s.min = Math.min(s.min, l.season);
      s.max = Math.max(s.max, l.season);
      seasons.set(l.pid, s);
    }
    for (const r of src().players) {
      const s = seasons.get(r.pid);
      expect(s, r.pid).toBeDefined();
      expect(s!.name, r.pid).toBe(r.name);
      for (const e of r.eras ?? []) {
        expect(e.from, r.pid).toBeGreaterThanOrEqual(s!.min);
        expect(e.to, r.pid).toBeLessThanOrEqual(s!.max);
      }
    }
    for (const pid of (FIRST_RUN as Record<Sport, string[]>)[sport]) expect(seasons.has(pid), pid).toBe(true);
  }, 120000);

  it('curates 100% of the first-run players (at least 12)', () => {
    const list = (FIRST_RUN as Record<Sport, string[]>)[sport];
    expect(list.length).toBeGreaterThanOrEqual(12);
    const curated = new Set(src().players.map((p) => p.pid));
    expect(list.filter((p) => !curated.has(p))).toEqual([]);
    useAppearanceFile(BUILT[sport]);
    for (const pid of list) expect(appearanceFor(sport, pid, 2025).src).toBe('curated');
  });
});

describe('the seeds', () => {
  it('include the owner-named examples and the mockup archetypes', () => {
    const has = (s: Sport, pids: string[]) => {
      const set = new Set(S.readSource(s).players.map((p) => p.pid));
      expect(pids.filter((p) => !set.has(p))).toEqual([]);
    };
    // Shaq, Iverson, Kareem, Rodman; Curry, LeBron, Jokić
    has('nba', ['onealsh01', 'iversal01', 'abdulka01', 'rodmade01', 'curryst01', 'jamesle01', 'jokicni01']);
    // Brady; Mahomes, Henry
    has('nfl', ['00-0019596', '00-0033873', '00-0032764']);
    // Haaland, Mbappé; Messi, Ronaldinho
    has('soccer', ['418560', '342229', '28003', '3373']);
  });

  it('get the owner-named looks right', () => {
    for (const s of SPORTS) useAppearanceFile(BUILT[s]);
    const haaland = appearanceFor('soccer', '418560', 2024);
    expect(haaland.hairTone).toBe('blond');
    expect(['flow', 'ponytail', 'locs-long', 'braids']).toContain(haaland.hair);
    const mbappe = appearanceFor('soccer', '342229', 2024);
    expect(['buzz', 'short']).toContain(mbappe.hair);
    expect(mbappe.facial).toBe('none');
    expect(appearanceFor('nba', 'rodmade01', 1997).hairTone).toBe('red');
  });
});

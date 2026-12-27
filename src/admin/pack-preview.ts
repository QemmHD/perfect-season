// Codex (OpenAI), Astra. A preview is throwaway display data only. No profile,
// signing key, award API, live pack nonce, registry call or real copy identifier.
import type { Opening } from '../ut/UltimateTeam';
import type { Pool } from '../ut/pool';
import { openPack, packRand } from '../ut/packs';
import { encodeRecipe, type StudioKind, type StudioPack } from './catalog';

export type TestProduct =
  | { kind: StudioKind; pack: StudioPack }
  | { kind: 'admin-goat' | 'admin-icon' | 'spotlight' };

export function testOpening(pool: Pool, src: TestProduct, seed: string): Opening {
  const kind = 'pack' in src ? encodeRecipe(src.kind,src.pack) : src.kind;
  const title = 'pack' in src ? src.pack.name :
    src.kind === 'admin-goat' ? 'GOAT Pack' : src.kind === 'admin-icon' ? 'Icon Pack' : 'Spotlight Pack';
  const id = 'preview/' + seed;
  // Never open an actual owner award. For this demonstration sample its
  // presentation tier from the already-loaded, read-only card pool.
  const sample = () => {
    const list = Object.values(pool.buckets.goat).flat();
    const candidate = list[Math.floor(packRand(id)()*list.length)];
    if (!candidate) throw Error('This sport has no GOAT cards.');
    return [candidate];
  };
  const cards = src.kind === 'admin-goat' ? sample() : openPack(pool,kind,id);
  if (!cards.length) throw Error('No matching cards for this preview.');
  return {kind, title, id, cards:cards.map((rc,i)=>({rc,uid:id+'/'+i}))};
}

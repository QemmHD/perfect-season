// Codex (OpenAI), Astra. A preview is throwaway display data only. No profile,
// signing key, award API, live pack nonce, registry call or real copy identifier.
import type { Opening } from '../ut/UltimateTeam';
import type { Pool } from '../ut/pool';
import { openPack, packName, packRand, registeredPack } from '../ut/packs';
import type { MatchPack } from '../ut/match-packs';
import catalog from '../../supabase/functions/card-registry/catalog.json';
import { chaseTier } from '../../supabase/functions/card-registry/contract';
import { encodeRecipe, type StudioKind, type StudioPack } from './catalog';

export type TestProduct =
  | { kind: StudioKind; pack: StudioPack }
  | { kind: 'admin-goat' | 'admin-icon' | 'spotlight' | MatchPack };

export function testOpening(pool: Pool, src: TestProduct, seed: string): Opening {
  const kind = 'pack' in src ? encodeRecipe(src.kind,src.pack) : src.kind;
  const title = 'pack' in src ? src.pack.name : packName(pool.sport, kind);
  const id = 'preview/' + seed;
  // Sample the shared, read-only promo contract locally, including all common
  // slots. Use a different stream for the chase so its roll cannot choose the golds.
  const sample = () => {
    if (pool.sport === 'soccer') throw Error('This sport has no Spotlight or GOAT packs.');
    const draw = packRand(id + '/preview-chase');
    const tier = kind === 'admin-goat' ? 'goat' : chaseTier(Math.floor(draw() * 1_000_000));
    const list = tier === 'gold' ? [] : catalog[pool.sport][tier];
    const chase = list[Math.floor(draw() * list.length)] ?? null;
    if (tier !== 'gold' && (!chase || pool.base.get(chase)?.tier !== tier))
      throw Error('Update to load this card edition.');
    return registeredPack(pool, kind, id, chase);
  };
  const cards = kind === 'admin-goat' || kind === 'spotlight' ? sample() : openPack(pool,kind,id);
  if (!cards.length) throw Error('No matching cards for this preview.');
  return {kind, title, id, cards:cards.map((rc,i)=>({rc,uid:id+'/'+i}))};
}

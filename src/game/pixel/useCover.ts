// Codex (OpenAI) · A cover is optional presentation. The previous portrait
// remains available from the first paint even when a phone can't load Wasm.
import { useEffect, useState } from 'react';
import { canModel } from './court3d/preference';
import type { requestCover } from './court3d/cover';

export type Photo = Parameters<typeof requestCover>[1];
const photos = new Map<string,string>();

export function useCover(key:string | null, job:()=>Photo | undefined) {
  const [, refresh] = useState(0);
  const enabled = !!key && canModel();
  const url = enabled ? photos.get(key) : undefined;
  useEffect(()=>{
    if (!key || !enabled || url) return;
    let discarded = false;
    let stop: (()=>void) | undefined;
    void import('./court3d/cover').then(({requestCover})=>{
      if (discarded) return;
      const found = photos.get(key);
      if (found) { refresh(x=>x+1); return; }
      const pose=job();
      if (!pose) return;
      stop = requestCover(key,pose,src=>{
        if (discarded) return;
        if (photos.size>=24 && !photos.has(key)) photos.delete(photos.keys().next().value!);
        photos.set(key,src);
        refresh(x=>x+1);
      });
    }).catch(()=>{ /* Offline, retain the first paint. */ });
    return ()=>{ discarded=true; stop?.(); };
  },[key,enabled,url]);
  return url;
}

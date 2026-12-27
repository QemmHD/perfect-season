// Codex (OpenAI) · Preserve the offense, RNG stream and replays while the other side plays.
import { type RefObject, useRef } from 'react';
import type { Progress } from '../progress';
import type { HandOff } from './series';

export function useSideChange(onDefense: HandOff | undefined, wrap: RefObject<HTMLDivElement>) {
  // The game loop owns long-lived closures, including callbacks captured before a replay.
  const handler = useRef(onDefense);
  handler.current = onDefense;
  const away = useRef(false);

  const change = (played: Progress, next: () => void) => {
    if (away.current) return;
    const root = wrap.current;
    const resume = () => {
      if (!away.current) return;
      away.current = false;
      root?.removeAttribute('data-defending');
      root?.removeAttribute('inert');
      next();
    };
    if (handler.current?.(played, resume)) {
      away.current = true;
      root?.setAttribute('data-defending', '');
      root?.setAttribute('inert', '');
    } else next();
  };
  return { away, change };
}

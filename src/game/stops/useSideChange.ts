// Codex (OpenAI) · Preserve the offense, RNG stream and replays while the other side plays.
import { type RefObject, useLayoutEffect, useRef } from 'react';
import { enterPlaytime } from '../../lib/playtime';
import type { Progress } from '../progress';
import type { HandOff } from './series';

/** The host still owns its match ID, caps and settlement. The off context has
 * priority while a pause sheet is open and releases even on quit or unmount. */
export function usePauseAccounting(paused: boolean) {
  useLayoutEffect(() => paused ? enterPlaytime('off') : undefined, [paused]);
}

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

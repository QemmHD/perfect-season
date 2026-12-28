import { useLayoutEffect, useRef, useState } from 'react';
import { clearWait, MatchClock, type MatchWait, type WaitInput } from './match-wait';

/** Monitor only a live online game. A missed timer (frozen tab) is itself a wake-up. */
export function useMatchWait(active: boolean, input: WaitInput, connected: () => boolean, takeOver: () => void) {
  const latest = useRef({ input, connected, takeOver });
  const [wait, setWait] = useState(clearWait);
  const sample = useRef<((wake?: boolean) => void) | null>(null);
  useLayoutEffect(() => {
    latest.current = { input, connected, takeOver };
    if (active) sample.current?.();
  }, [input.gone, input.taken, input.done, input.rival, connected, takeOver]);
  useLayoutEffect(() => {
    if (!active) return;
    const clock = new MatchClock();
    let prev: MatchWait = clearWait;
    let committed = false;
    const check = (wake = false) => {
      if (committed) return;
      const { input, connected, takeOver } = latest.current;
      const next = clock.check(Date.now(), input, document.visibilityState === 'visible', connected(), wake);
      if (next.takeOver) {
        committed = true;
        takeOver();
      } else if (next.canLeave !== prev.canLeave || next.deadline !== prev.deadline || next.reconnecting !== prev.reconnecting) {
        prev = next;
        setWait(next);
      }
    };
    const wake = () => check(true);
    sample.current = check;
    check();
    const timer = window.setInterval(check, 1000);
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('pageshow', wake);
    window.addEventListener('online', wake);
    return () => {
      sample.current = null;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('pageshow', wake);
      window.removeEventListener('online', wake);
    };
  }, [active]);
  return active ? wait : clearWait;
}

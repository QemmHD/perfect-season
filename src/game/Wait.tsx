// The line under your final score while the other side is still playing: where they are, and,
// when they've stopped playing, how long before the AI finishes for them.
import React, { useEffect, useState } from 'react';
import type { RivalLive } from './progress';
import './wait.css';

export function WaitLine({ rival, unit, total, className = 'fg-wait' }: { rival: RivalLive; unit: string; total: number; className?: string }) {
  const [, tick] = useState(0);
  const [confirm, setConfirm] = useState(false);
  const canLeave = !!rival.onAbandon;
  useEffect(() => { if (!canLeave) setConfirm(false); }, [canLeave]);
  useEffect(() => {
    if (!rival.deadline) return;
    const t = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [rival.deadline]);
  const left = rival.deadline ? Math.max(0, Math.ceil((rival.deadline - Date.now()) / 1000)) : null;
  if (rival.onAbandon) {
    return (
      <small className={className + ' match-wait-controls'}>
        {confirm ? 'Leaving counts as a loss. You’ll earn no rewards.' :
          rival.reconnecting ? 'Still reconnecting. We’ll keep checking for the score.' :
            'Still waiting for the final score.'}
        <span>
          {confirm ? <>
            <button type="button" className="btn primary" onClick={() => setConfirm(false)}>Keep waiting</button>
            <button type="button" className="btn danger" onClick={rival.onAbandon}>Accept loss</button>
          </> : <button type="button" className="btn" onClick={() => setConfirm(true)}>Leave match</button>}
        </span>
      </small>
    );
  }
  if (rival.reconnecting) return <small className={className}>Checking for the latest score…</small>;
  return (
    <small className={className}>
      Waiting for {rival.name}: {unit} {Math.min(rival.drive + 1, total)} of {total}
      {left !== null && left <= 30 ? ' · no play from them: the AI finishes for them in ' + left + 's' : ''}
    </small>
  );
}

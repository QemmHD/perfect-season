// Codex (OpenAI) · Astra. Local code-split art files, one requested per sport. Static
// illustrations behind live, accessible type so even the small phone keeps sharp text.
import React from 'react';
import hoop from '../assets/astra/nba.webp';
import gridiron from '../assets/astra/nfl.webp';
import pitch from '../assets/astra/soccer.webp';
import { pick, SPORT, type SportId } from '../engine/sport';
import type { Mode } from '../engine/types';
import { PERFECT_PLAYOFFS, PERFECT_RECORD } from './sportui';

export const matchdayArt: Record<SportId, string> = { nba: hoop, nfl: gridiron, soccer: pitch };

export function MatchdayArt({ welcome = false }: { welcome?: boolean }) {
  return (
    <div className={'matchday-art art-' + SPORT + (welcome ? ' art-welcome' : '')}>
      <img className="matchday-photo" alt="" src={matchdayArt[SPORT]} draggable="false" />
      <div className="matchday-title">
        <h1 className="disp" aria-label="Perfect Season">
          <span aria-hidden="true">PERFECT</span>
          <span aria-hidden="true">SEASON</span>
        </h1>
        {welcome ? <span className="matchday-tag">DRAFT · PLAY · WIN</span> :
          <div className="matchday-record">
            <span><b className="disp">{PERFECT_RECORD}</b>{pick({ nba: 'Season', nfl: 'Season', soccer: 'League' })}</span>
            <i aria-hidden="true" />
            <span><b className="disp">{PERFECT_PLAYOFFS}</b>{pick({ nba: 'Playoffs', nfl: 'Playoffs', soccer: 'Cup' })}</span>
          </div>
        }
      </div>
    </div>
  );
}

export function ModeMark({ mode }: { mode: Mode }) {
  return (
    <svg className="mode-mark" aria-hidden="true" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
      {mode === 'classic' && <>
        <path d="M9 5h14v7q0 8-7 9-7-1-7-9zM9 8H4v2q0 6 6 6m13-8h5v2q0 6-6 6M16 21v5m-5 1h10"/>
        <path d="m16 9 1 2 2 .5-1.5 1.6.2 2L16 14l-1.7 1 .2-2-1.5-1.5 2-.5z" strokeWidth=".65" fill="currentColor"/>
      </>}
      {mode === 'blind' && <path d="M3 16q4-8 13-8t13 8q-4 8-13 8T3 16ZM6 5l20 22M12 14a4 4 0 0 0 6 6m2-4a4 4 0 0 0-4-4"/>}
      {mode === 'daily' && <><rect x="5" y="7" width="22" height="20" rx="3"/><path d="M5 13h22M11 4v5m10-5v5m-9 11 3 3 6-6"/></>}
      {mode === '1v1' && <><path d="M5 4l5 1 16 18-3 3L5 9zM18 26l8-8M25 25l3 3M20 12l7-8-5 1-5 5M12 18l-6 5 3 3 6-6M6 18l8 8M4 28l3-3"/></>}
    </svg>
  );
}

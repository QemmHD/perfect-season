// Codex (OpenAI) · Astra. A packet's wrapper follows the product, never the result.
import React from 'react';
import { SPORT_LABEL } from '../engine/sport';
import crown from '../assets/astra/crown.webp';
import laurel from '../assets/astra/laurel.webp';
import { matchdayArt } from '../ui/MatchdayArt';
import './pack-art.css';
import type { UtSport } from './types';
import { isMatchPack, MATCH_NAMES, type MatchPack } from './match-packs';

const foils: Record<string,string> = {
  roster: 'silver', captains: 'gold', dynasty: 'premium', 'admin-goat': 'goat', 'admin-icon': 'icon',
  'admin-squad': 'gold', 'admin-icon-team': 'icon', 'admin-card': 'gold', 'event-spotlight':'spotlight',
};

/** Embossed shield and cut star, built for the same aspect ratio as the printed foil. */
function MatchCrest({ kind }: { kind: MatchPack }) {
  return (
    <svg className="ut-pack-crest" viewBox="0 0 80 70" fill="currentColor" focusable="false">
      {kind === 'lockdown' ? (
        <>
          <path d="M40 4 69 12V30Q67 52 40 66Q13 52 11 30V12Z" fill="#051e26" stroke="currentColor" strokeWidth="3"/>
          <path d="M40 9 63 16V26L40 19 17 26V16Z M17 31 40 24 63 31 59 41 40 34 21 41Z M25 46 40 40 55 46 40 58Z"/>
          <path d="M40 7 66 14V30Q64 50 40 62Z" fill="#006967" opacity=".45"/>
        </>
      ) : (
        <>
          <path d="M5 31 29 24 40 4 51 24 75 31 57 47 61 67 40 56 19 67 23 47Z" fill="#4c1238" stroke="currentColor" strokeWidth="3"/>
          <path d="M40 10 47 30 69 32 51 43 57 61 40 50 23 61 29 43 11 32 33 30Z"/>
          <path d="M40 10V38L11 32 33 30Z M40 38 69 32 51 43 57 61Z M40 38V50L23 61Z" fill="#ff8862"/>
          <path d="M40 10V38L47 30Z M40 38 11 32 29 43Z M40 38 57 61 40 50Z" fill="#fff6d8"/>
        </>
      )}
    </svg>
  );
}

export function PackArt({ kind, label, sport, small }: {
  kind: string;
  label: string;
  sport: UtSport;
  small?: boolean;
}) {
  const parts = kind.split(':');
  const base = parts[0] === 'studio' ? parts[1] || 'studio' : parts[0];
  const k = base.startsWith('position') ? 'position' : foils[base] ?? base;
  const cover = k === 'goat' ? crown : k === 'icon' ? laurel : matchdayArt[sport];
  const stamp = isMatchPack(k) ? MATCH_NAMES[k].toUpperCase()
    : k === 'icon' || k === 'goat' ? k.toUpperCase() : label.replace(/ (REWARD|PACK)$/i, '');
  return (
    <span className={'ut-pack foil-pack p-' + k + (small ? ' small' : '')} aria-hidden="true">
      <span className="ut-pack-crimp" />
      <span className="ut-pack-body">
        <img src={cover} draggable="false" alt="" />
        <i className="ut-pack-sport">{SPORT_LABEL[sport]}</i>
        {isMatchPack(k) && <MatchCrest kind={k} />}
        <b className="disp">UT</b>
        <i className="ut-pack-label">{stamp}</i>
      </span>
      <span className="ut-pack-crimp bottom" />
      <span className="ut-pack-foil" />
    </span>
  );
}

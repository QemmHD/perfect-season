// Codex (OpenAI) · Astra. A packet's wrapper follows the product, never the result.
import React from 'react';
import { SPORT_LABEL } from '../engine/sport';
import crown from '../assets/astra/crown.webp';
import laurel from '../assets/astra/laurel.webp';
import { matchdayArt } from '../ui/MatchdayArt';
import './pack-art.css';
import type { UtSport } from './types';

const foils: Record<string,string> = {
  roster: 'silver', captains: 'gold', dynasty: 'premium', 'admin-goat': 'goat', 'admin-icon': 'icon',
  'admin-squad': 'gold', 'admin-icon-team': 'icon', 'admin-card': 'gold', 'event-spotlight':'spotlight',
};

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
  const stamp = k === 'icon' || k === 'goat' ? k.toUpperCase() : label.replace(/ (REWARD|PACK)$/i, '');
  return (
    <span className={'ut-pack foil-pack p-' + k + (small ? ' small' : '')} aria-hidden="true">
      <span className="ut-pack-crimp" />
      <span className="ut-pack-body">
        <img src={cover} draggable="false" alt="" />
        <i className="ut-pack-sport">{SPORT_LABEL[sport]}</i>
        <b className="disp">UT</b>
        <i className="ut-pack-label">{stamp}</i>
      </span>
      <span className="ut-pack-crimp bottom" />
      <span className="ut-pack-foil" />
    </span>
  );
}

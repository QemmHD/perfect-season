// Codex (OpenAI) · a per-sport device preference, independent of the profile.
import React, { useState } from 'react';
import { pick, SPORT } from '../../engine/sport';
import { sfx } from '../../lib/sound';
import { loadPrefs, savePrefs } from '../hud/prefs';
import { Shield } from './Shield';
import './switch.css';

export function DefenseSwitch() {
  const [auto, setAuto] = useState(() => !!loadPrefs().autoDefend?.[SPORT]);
  const change = (coach: boolean) => {
    if (coach === auto) return;
    savePrefs({ autoDefend: { [SPORT]: coach } });
    setAuto(coach);
    sfx.click();
  };
  return (
    <div className="stop-option">
      <span className="stop-option-icon"><Shield/></span>
      <span className="stop-option-info">
        <b>Solo defense</b>
        <small>{auto ? 'Coach defends' : 'You defend'}</small>
      </span>
      <div className="stop-toggle" role="group" aria-label="Solo defense">
        <button type="button" aria-pressed={!auto} onClick={() => change(false)}>TWO-WAY</button>
        <button type="button" aria-pressed={auto} onClick={() => change(true)}>
          {pick({ nba: 'OFFENSE', nfl: 'OFFENSE', soccer: 'ATTACK' })} ONLY
        </button>
      </div>
    </div>
  );
}

// Codex (OpenAI), Astra. The same one-tap camera selector in Settings and the three pause menus.
import React, { useState } from 'react';
import { SPORT, pick } from '../../engine/sport';
import { cameraMode, setCameraMode } from './camera-mode';
import './camera-switch.css';

const choices = [
  {
    key: 'live',
    name: 'Live',
    offset: 4,
    tip: pick({
      nba: 'Follow the drive and the pass.',
      nfl: 'See the pocket, then follow the ball.',
      soccer: 'Follow the pass into space.',
    }),
  },
  {
    key: 'wide',
    name: 'Wide',
    offset: 7,
    tip: pick({
      nba: 'Keep the wings in view with a steady angle.',
      nfl: 'See more routes and the defensive shell.',
      soccer: 'Open up the pitch for switches of play.',
    }),
  },
  {
    key: 'close',
    name: 'Close',
    offset: 1,
    tip: pick({
      nba: 'Move closer as you attack the paint.',
      nfl: 'Move closer once the runner takes off.',
      soccer: 'Move closer to read the first defender.',
    }),
  },
] as const;

export function CameraSwitch() {
  const [mode, setMode] = useState(() => cameraMode(SPORT));
  return (
    <div className="ps-lens">
      <div className="ps-lens-top">
        <svg
          viewBox="0 0 24 16"
          width="18"
          height="13"
          aria-hidden="true"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
        >
          <path d="M2 3h5l1-2h6l1 2h6v12H2Z" strokeLinejoin="round" />
          <circle cx="11.5" cy="8.7" r="3.3" />
        </svg>
        Match camera
      </div>
      <div role="group" aria-label="Match camera" className="ps-lens-options">
        {choices.map((item) => (
          <button
            type="button"
            key={item.key}
            aria-pressed={mode === item.key}
            onClick={() => {
              setCameraMode(SPORT, item.key);
              setMode(item.key);
            }}
          >
            <svg
              viewBox="0 0 26 20"
              width="20"
              height="17"
              aria-hidden="true"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinejoin="round"
            >
              <path d="M6 2H2v4m18-4h4v4M6 18H2v-4m18 4h4v-4" />
              <circle cx="13" cy="10" r={6.1 - item.offset / 2} fill="currentColor" stroke="none" />
            </svg>
            {item.name}
          </button>
        ))}
      </div>
      <div className="ps-lens-help" aria-live="polite">
        {choices.find((c) => c.key === mode)!.tip}
      </div>
    </div>
  );
}

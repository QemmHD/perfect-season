// Codex (OpenAI) · Astra. Device-only graphics control.
import React, { useState } from 'react';
import { modelMode, setModelMode } from '../pixel/court3d/preference';
import './camera-switch.css';

const options = [
  { key: 'auto', label: 'Auto', tip: 'Adjust 3D detail during play to keep the action smooth.' },
  { key: '3d', label: '3D', tip: 'Use detailed models throughout the match on supported devices.' },
  { key: 'classic', label: 'Classic', tip: 'Play with the original pixel art and lower memory use.' },
] as const;

export function ModelSwitch() {
  const [mode, setMode] = useState(modelMode);
  return (
    <div className="ps-lens">
      <div className="ps-lens-top">
        <svg
          viewBox="0 0 24 24"
          width="17"
          height="17"
          aria-hidden="true"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinejoin="round"
        >
          <path d="M2.8 6.8 12 1.6l9.2 5.2v10.4L12 22.4l-9.2-5.2ZM3 6.8l9 5 9-5M12 12v10.4" />
        </svg>
        Player models
      </div>
      <div role="group" aria-label="Player models" className="ps-lens-options">
        {options.map((item) => (
          <button
            type="button"
            key={item.key}
            aria-pressed={item.key === mode}
            onClick={() => {
              setModelMode(item.key);
              setMode(item.key);
            }}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div className="ps-lens-help" aria-live="polite">
        {options.find((item) => item.key === mode)!.tip}
      </div>
    </div>
  );
}

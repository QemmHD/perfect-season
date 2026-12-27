// Codex (OpenAI), Astra. A local display choice, never an input to match simulation.
// Renderers sample this in memory. Reading web storage in the frame loop stalls WebKit.
import type { SportId } from '../../engine/sport';
import { loadPrefs, savePrefs, type CameraMode } from './prefs';

let choices: Partial<Record<SportId, CameraMode>> | undefined;

export function cameraMode(sport: SportId): CameraMode {
  choices ??= loadPrefs().camera ?? {};
  return choices[sport] ?? 'live';
}

export function setCameraMode(sport: SportId, mode: CameraMode): void {
  choices ??= loadPrefs().camera ?? {};
  choices[sport] = mode;
  savePrefs({ camera: { [sport]: mode } });
}

// Codex (OpenAI) · Astra. Device preference only, never part of a competitive
// ruleset or a cloud save. The URL overrides keep art comparison tools useful.
import { loadPrefs, savePrefs, type ModelMode } from '../../hud/prefs';

let active: ModelMode | undefined;
let supported: boolean | undefined;
export function modelMode(): ModelMode {
  if (active) return active;
  try {
    const query = new URLSearchParams(location.search);
    if (query.has('artpx')) return (active = 'classic');
    const v = query.get('models');
    if (v === '3d' || v === 'classic' || v === 'auto') return (active = v);
  } catch {
    /* SSR / tests */
  }
  return (active = loadPrefs().models ?? 'auto');
}
export function setModelMode(value: ModelMode) {
  savePrefs({ models: value });
  active = value;
  supported = undefined;
}
export function canModel(): boolean {
  if (supported === undefined)
    supported = typeof window !== 'undefined' && typeof WebAssembly !== 'undefined' && modelMode() !== 'classic';
  return supported;
}
export function markUnavailable() {
  supported = false;
}

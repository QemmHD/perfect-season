import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { pick } from './engine/sport';
import { watchErrors } from './lib/errlog';
import { registerServiceWorker } from './lib/update';
import { Stage } from './stage';
import './assets/archivo/standard.css';
import './assets/archivo/standard-italic.css';
import './styles.css';
import './shell/plates.css';
import './ui/astra.css';
import { RecoveryBoundary } from './shell/Recovery';

// the arcade games' test bench (?arcade), loaded only when asked for
const Lab = React.lazy(() => import('./game/Lab'));
const LAB = new URLSearchParams(location.search).has('arcade');
// arcade soccer's test bench (?soccer-lab), dev server only: the import is dropped from production
// builds, so the soccer engine and card data stay out of the shipped bundle until the sport is wired in
const SOCCER_LAB = import.meta.env.DEV && new URLSearchParams(location.search).has('soccer-lab');
const SoccerLab = import.meta.env.DEV ? React.lazy(() => import('./game/soccer2/Lab')) : null;
// the pixel-art test sheet (?pixel)
const PIXEL = new URLSearchParams(location.search).get('pixel');
const Gallery = React.lazy(() => (PIXEL === 'court' ? import('./game/pixel/Scene') : import('./game/pixel/Gallery')));
const GALLERY = PIXEL !== null;

watchErrors();

// iOS Safari only shows :active press states when the page listens for touches
document.addEventListener('touchstart', () => {}, { passive: true });
// no pinch-zoom, like a native app (iOS ignores user-scalable=no, so stop its gesture events)
document.addEventListener('gesturestart', (e) => e.preventDefault());

/** Waits for the Archivo faces (the condensed display type has no good fallback), at most 1s. */
function fontsReady(): Promise<void> {
  const f = (document as Document & { fonts?: FontFaceSet }).fonts;
  if (!f?.load) return Promise.resolve();
  const loads = Promise.all([f.load('italic 900 48px Archivo', 'PS'), f.load('800 14px Archivo', 'PS'), f.load('700 14px Archivo', 'PS')]).then(() => undefined);
  const timeout = new Promise<void>((r) => window.setTimeout(r, 1000));
  return Promise.race([loads, timeout]).catch(() => undefined);
}

function Splash({ leaving }: { leaving: boolean }) {
  return (
    <div className={'splash' + (leaving ? ' out' : '')} aria-hidden="true">
      {pick({
        nfl: (
          <svg width="96" height="96" viewBox="0 0 96 96">
            <path className="ball" d="M14 82 C8 62 14 38 30 26 S68 8 82 14 C88 34 82 58 66 70 S28 88 14 82 Z" />
            <path className="seam" d="M34 62 L62 34 M41 48 L48 55 M48 41 L55 48 M55 34 L62 41 M34 55 L41 62" />
          </svg>
        ),
        nba: (
          <svg width="96" height="96" viewBox="0 0 96 96">
            <circle className="ball" cx="48" cy="48" r="38" />
            <path className="seam" d="M10 48 H86 M48 10 V86 M21 21 Q48 48 21 75 M75 21 Q48 48 75 75" />
          </svg>
        ),
        soccer: (
          <svg width="96" height="96" viewBox="0 0 96 96">
            <circle className="ball" cx="48" cy="48" r="38" />
            <path className="seam" d="M48 33 L62 43 L57 59 H39 L34 43 Z M48 33 V12 M62 43 L81 37 M57 59 L69 76 M39 59 L27 76 M34 43 L15 37" />
          </svg>
        ),
      })}

    </div>
  );
}

function Root() {
  const [ready, setReady] = useState(false);
  const [splash, setSplash] = useState(true);
  useEffect(() => {
    const t0 = performance.now();
    void fontsReady().then(() => {
      // Keep the team's launch spin, with a shorter hand-off for installed
      // repeat visits. A reduced-motion launch can show the menu immediately.
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const floor = reduced ? 0 : navigator.serviceWorker?.controller ? 300 : 700;
      window.setTimeout(() => setReady(true), Math.max(0, floor - (performance.now() - t0)));
    });
  }, []);
  useEffect(() => {
    if (!ready) return;
    const t = window.setTimeout(() => setSplash(false), 450);
    return () => clearTimeout(t);
  }, [ready]);
  return (
    <Stage>
      {ready && <RecoveryBoundary where="root">{SOCCER_LAB && SoccerLab ? <React.Suspense fallback={null}><SoccerLab /></React.Suspense> : LAB ? <React.Suspense fallback={null}><Lab /></React.Suspense> : <App />}</RecoveryBoundary>}
      {splash && <Splash leaving={ready} />}
    </Stage>
  );
}

createRoot(document.getElementById('root')!).render(
  GALLERY ? (
    <React.Suspense fallback={null}>
      <Gallery />
    </React.Suspense>
  ) : (
    <Root />
  )
);
// Codex: async sport data may settle after window.load has already fired.
if (document.readyState === 'complete') registerServiceWorker();
else window.addEventListener('load', registerServiceWorker, { once: true });

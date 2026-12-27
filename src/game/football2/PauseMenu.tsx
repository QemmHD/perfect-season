// The football pause menu (Claude, studio overhaul nfl-2; D-5 pause, contract C4). Resume, the
// controls (the V2 map for each moment, and the Burst-button preference), sound and haptics, and,
// offline, Quit through the host's onQuit with a confirm. Online, pausing stops only your own game:
// the rival keeps playing, so the menu says so. A native modal dialog keeps the game underneath
// inert and puts focus back where it was.
import { CameraSwitch, ModelSwitch } from './shared-v2';
import React, { useLayoutEffect, useRef, useState } from 'react';
import './pause.css';

/** The control map shown under CONTROLS (V2 §B.2.2): what each thumb does, moment by moment. */
export function controlMap(burstButton: boolean, touchSkills = false): { state: string; rows: [string, string][] }[] {
  const run: [string, string][] = [['Stick', burstButton ? 'Steer at any speed.' : 'Steer. Push past the ring to sprint.']];
  if (touchSkills) {
    run.push(['SKILL', 'Tap to spin. Swipe across the field to juke or upfield for power.'],
      ['Field', 'Swipe on the right to make the same moves. Hold still to cover up.']);
  } else {
    run.push(['A', 'Juke toward the stick. With it centred, swipe across the field off A. Swipe up or down in landscape.'],
      ['B · C', 'Spin or power through a tackle.'],
      ['Field', 'Hold still on the right to cover up.']);
  }
  run.push([burstButton ? 'B' : 'D', 'Dive for the line or slide with the quarterback.']);
  if (burstButton) run.push(['D', 'Hold to sprint. Sprinting costs stamina.']);
  return [
    {
      state: 'Before the snap',
      rows: [
        ['A · B', 'Snap or call an audible.'],
        ['Tray', 'Choose a play. On fourth down you can kick or punt.'],
        ['Option', 'Open BOOK and pick Read Option. Watch the red ring after the snap. If the end cuts in, tap KEEP to run outside. If he stays wide, wait for the handoff.'],
        ['Read', 'Two deep safeties? Look between them. One deep? Try a crossing route.']
      ]
    },
    {
      state: 'In the pocket',
      rows: [
        ['Stick', 'Step up against an edge rush. Roll wide for a short outlet or cross the line to run.'],
        ['Name', touchSkills ? 'Tap for a lob. Hold for a bullet.' : 'Touch a name to throw the selected pass.'],
        ['Ring', 'The QB suggests a read. Orange means tight coverage. You can throw to anyone.'],
        ['Field', 'Drag back on the right and let go to throw.'],
        ['A', 'Run inside the tackles or throw away outside.'],
        ['B', 'EVADE once per play. Aim with the stick or tap to slip away from pressure. Let the QB plant for a more accurate pass.'],
        ['C', touchSkills ? 'Choose a throw type for drag passes.' : 'Choose touch, bullet or lob.']
      ]
    },
    {
      state: 'In the air',
      rows: [
        ['Stick', 'Turn the stick during the pass to steer the receiver as he catches it.'],
        ['Swipe', 'On the right, swipe across the field to juke or back to spin just as the ball arrives.'],
        ['A', 'SECURE cancels the move and helps in traffic. The receiver goes down at the catch spot.']
      ]
    },
    { state: 'With the ball', rows: run },
    {
      state: 'Card abilities',
      rows: [
        ['Edge', 'An Edge Threat linebacker can force wide runs inside. Cut under him as he plants.'],
        ['Heat', 'Heat Check helps the offense catch fire. Against a hot QB one defender can rush or break on the ball sooner.'],
        ['Kick', 'Heat Check widens the timing window on kicks of 40 yards or more.']
      ]
    }
  ];
}

export function PauseMenu({
  online,
  burstButton,
  touchSkills,
  onTouchSkills,
  onBurstButton,
  feedback,
  onFeedback,
  quitText,
  onQuit,
  onResume
}: {
  online: boolean;
  burstButton: boolean;
  touchSkills: boolean;
  onTouchSkills: (on: boolean) => void;
  onBurstButton: (on: boolean) => void;
  /** sound and haptics as the profile has them; without it those switches aren't offered */
  feedback?: { sound: boolean; haptics: boolean };
  onFeedback?: (key: 'sound' | 'haptics', on: boolean) => void;
  quitText?: string;
  /** offline only; without it there is no Quit */
  onQuit?: () => void;
  onResume: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [page, setPage] = useState<'main' | 'controls' | 'quit'>('main');
  const invoker = useRef(document.activeElement instanceof HTMLElement ? document.activeElement : null);
  useLayoutEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal?.();
    return () => {
      if (d.open) d.close?.();
      if (invoker.current?.isConnected) invoker.current.focus({ preventScroll: true });
    };
  }, []);
  const toggle = (label: string, on: boolean, set: (on: boolean) => void, note?: string) => (
    <button type="button" role="switch" aria-checked={on} className={'fb2-pm-switch' + (on ? ' on' : '')} onClick={() => set(!on)}>
      <span>
        {label}
        {note && <small>{note}</small>}
      </span>
      <i aria-hidden="true" />
    </button>
  );
  return (
    <dialog
      ref={ref}
      className="fb2-pause-shade"
      aria-label="Paused"
      onCancel={(e) => {
        e.preventDefault();
        if (page === 'main') onResume();
        else setPage('main');
      }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <section className="fb2-pause-menu">
        <header>
          <small>{online ? 'ONLINE · YOUR RIVAL KEEPS PLAYING' : 'GAME PAUSED'}</small>
          <b>{page === 'controls' ? 'CONTROLS' : page === 'quit' ? 'LEAVE THE GAME?' : 'PAUSED'}</b>
        </header>
        {page === 'main' && (
          <>
            <button type="button" className="fb2-pm-resume" autoFocus onClick={onResume}>
              <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
                <path d="M5 3.2v11.6c0 .7.8 1.1 1.4.7l8.6-5.8c.5-.3.5-1.1 0-1.4L6.4 2.5C5.8 2.1 5 2.5 5 3.2z" fill="currentColor" />
              </svg>
              RESUME
            </button>
            <CameraSwitch />
            <ModelSwitch />
            <button type="button" className="fb2-pm-row" onClick={() => setPage('controls')}>
              <span>
                CONTROLS<small>Touch skills, sprint and button guide</small>
              </span>
              <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
                <path d="M5 2.5 9.5 7 5 11.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
            {feedback && onFeedback && (
              <div className="fb2-pm-pair">
                {toggle('SOUND', feedback.sound, (on) => onFeedback('sound', on))}
                {toggle('HAPTICS', feedback.haptics, (on) => onFeedback('haptics', on))}
              </div>
            )}
            {onQuit && !online && (
              <button type="button" className="fb2-pm-row quit" onClick={() => setPage('quit')}>
                <span>
                  QUIT<small>Leave this game</small>
                </span>
              </button>
            )}
          </>
        )}
        {page === 'controls' && (
          <>
            <div className="fb2-pm-controls">
              {toggle('TOUCH SKILLS', touchSkills, onTouchSkills, touchSkills ? 'Tap to lob, hold for a bullet. Swipe SKILL to cut.' : 'Use one move button and tap or hold to pass.')}
              {toggle('BURST BUTTON', burstButton, onBurstButton, burstButton ? 'Hold D to sprint. Dive moves to B.' : 'Push the stick past the ring to sprint.')}
              {controlMap(burstButton, touchSkills).map((m) => (
                <div key={m.state} className="fb2-pm-map">
                  <b>{m.state}</b>
                  {m.rows.map(([k, v]) => (
                    <p key={k}>
                      <kbd>{k}</kbd>
                      <span>{v}</span>
                    </p>
                  ))}
                </div>
              ))}
            </div>
            <button type="button" className="fb2-pm-back" onClick={() => setPage('main')}>
              BACK
            </button>
          </>
        )}
        {page === 'quit' && onQuit && (
          <div className="fb2-pm-confirm">
            <p>{quitText ?? 'Leave the game? It counts as a loss.'}</p>
            <button type="button" className="fb2-pm-row quit" onClick={onQuit}>
              <span>LEAVE GAME</span>
            </button>
            <button type="button" className="fb2-pm-back" autoFocus onClick={() => setPage('main')}>
              KEEP PLAYING
            </button>
          </div>
        )}
      </section>
    </dialog>
  );
}

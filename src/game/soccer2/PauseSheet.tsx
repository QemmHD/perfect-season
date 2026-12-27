// The pause sheet (Claude 2026-11-16, studio overhaul soccer-2; audit C-5, V2 A.5): RESUME, HOW TO
// PLAY, CONTROLS and the playtime line, then QUIT (solo: ut contract B, the host decides what a quit
// means) or FORFEIT (online: your rival wins at once). Each way out asks once more. Glass panel, no
// backdrop blur (V2 C.3's in-match cost rule), no slide under reduced motion.
import { CameraSwitch } from '../hud/CameraSwitch';
import { ModelSwitch } from '../hud/ModelSwitch';
import React, { useEffect, useRef, useState } from 'react';

type View = 'main' | 'how' | 'controls' | 'quit' | 'forfeit';

export function PauseSheet({ online, rivalName, quitNote = 'It counts as a loss.', todayLine, onResume, onQuit, onForfeit }: { online: boolean; rivalName: string; quitNote?: string; todayLine?: string; onResume: () => void; onQuit?: () => void; onForfeit?: () => void }) {
  const [view, setView] = useState<View>('main');
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), [view]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      if (view === 'main') onResume();
      else setView('main');
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [view]);
  const back = (
    <button type="button" className="sc2-sheet-btn" onClick={() => setView('main')}>
      BACK
    </button>
  );
  return (
    <div className="sc2-sheet-back" onPointerDown={(e) => e.stopPropagation()}>
      <div className="sc2-sheet" role="dialog" aria-modal="true" aria-labelledby="sc2-sheet-title">
        {view === 'main' && (
          <>
            <span className="sc2-sheet-eyebrow">{(online ? 'Online · ' : 'Solo · ') + rivalName}</span>
            <h2 id="sc2-sheet-title">PAUSED</h2>
            {online && <p className="sc2-sheet-note">Your attacks wait for you. {rivalName} plays on.</p>}
            <button type="button" ref={first} className="sc2-sheet-btn primary" onClick={onResume}>
              RESUME
            </button>
            <CameraSwitch />
            <ModelSwitch />
            <button type="button" className="sc2-sheet-btn" onClick={() => setView('how')}>
              HOW TO PLAY
            </button>
            <button type="button" className="sc2-sheet-btn" onClick={() => setView('controls')}>
              CONTROLS
            </button>
            {todayLine && <p className="sc2-sheet-line num">{todayLine}</p>}
            {online && onForfeit && (
              <button type="button" className="sc2-sheet-btn danger" onClick={() => setView('forfeit')}>
                FORFEIT
              </button>
            )}
            {!online && onQuit && (
              <button type="button" className="sc2-sheet-btn danger" onClick={() => setView('quit')}>
                QUIT MATCH
              </button>
            )}
          </>
        )}
        {view === 'how' && (
          <>
            <span className="sc2-sheet-eyebrow">How to play</span>
            <h2 id="sc2-sheet-title">ONE-TOUCH FLOW</h2>
            <ul className="sc2-sheet-list">
              <li>
                <b>Attacks.</b> Each side gets seven chances, including stoppage time. If the score is level, a shootout decides it.
              </li>
              <li>
                <b>Each attack</b> has its own clock along the bottom of the score bug. Score before it runs out.
              </li>
              <li>
                <b>Shoot.</b> Hold SHOOT, drag to aim and release on green. Hold still to aim for the open side.
              </li>
              <li>
                <b>One touch.</b> Tap a teammate to pass. Tap the next teammate as the ball arrives to play it first time.
              </li>
              <li>
                <b>Runs.</b> Swipe up on a teammate. Let go of the stick and tap THRU to lead him into space.
              </li>
              <li>
                <b>Give and go.</b> Pass on the sprint. Your player runs for the return.
              </li>
              <li>
                <b>Beat a marker.</b> Aim sideways and tap CUT, or flick sideways on grass. Try it just as a low pass arrives. Slow down to shield the ball.
              </li>
              <li>
                <b>Run into space.</b> Move forward and tap PUSH. The next touch is longer, so defenders can steal it. Line up a pass or shot as you run onto it.
              </li>
              <li>
                <b>Second chances.</b> Tap CHASE after a loose touch or rebound. Steer away to take over.
              </li>
              <li>
                <b>Power strike.</b> Swipe up on empty grass and hold. Stay straight for AUTO or slide sideways to aim. Release in the green. Leave room for the longer wind-up.
              </li>
              <li>
                <b>Set pieces.</b> Swipe across the pitch or tap BEND to curve a free kick. The game takes it for you after 12 seconds.
              </li>
            </ul>
            {back}
          </>
        )}
        {view === 'controls' && (
          <>
            <span className="sc2-sheet-eyebrow">Controls</span>
            <h2 id="sc2-sheet-title">TWO THUMBS</h2>
            <dl className="sc2-sheet-map">
              <dt>Left thumb</dt>
              <dd>Push to run. Move past the ring to sprint.</dd>
              <dt className="gold">A · SHOOT</dt>
              <dd>Hold, drag to aim, let go in the green.</dd>
              <dt className="teal">B · PASS</dt>
              <dd>Tap for a ground pass. Hold to lob or cross. Sprint into a pass for a give-and-go.</dd>
              <dt>C · THRU</dt>
              <dd>Tap into a runner's path. Hold to lob. Release the stick to find the run you called.</dd>
              <dt>One touch</dt>
              <dd>Tap a teammate to pass. Tap the next as the ball arrives.</dd>
              <dt>Call a run</dt>
              <dd>Swipe up on a teammate. Angle the swipe to pick his lane.</dd>
              <dt>D · Skill</dt>
              <dd>Aim sideways and tap CUT, or flick across grass. Run forward and tap PUSH for a longer touch. Both cost stamina.</dd>
              <dt>D · Chase</dt>
              <dd>Tap to sprint after a loose ball. Change direction to cancel.</dd>
              <dt>Power strike</dt>
              <dd>Swipe up on grass and hold for AUTO. Slide to pick a post. Release on green.</dd>
              <dt>Free kick</dt>
              <dd>B crosses, C plays it short, D or a swipe bends it.</dd>
              <dt>Keyboard</dt>
              <dd>Arrows run, Shift sprints, Space shoots, J passes, K plays through, F uses the skill button, Q/E cut, R calls a run, X powers up, Esc pauses.</dd>
            </dl>
            {back}
          </>
        )}
        {view === 'quit' && (
          <>
            <span className="sc2-sheet-eyebrow">Leave the match</span>
            <h2 id="sc2-sheet-title">QUIT?</h2>
            <p className="sc2-sheet-note">{quitNote}</p>
            <button type="button" ref={first} className="sc2-sheet-btn primary" onClick={() => setView('main')}>
              KEEP PLAYING
            </button>
            <button type="button" className="sc2-sheet-btn danger solid" onClick={onQuit}>
              QUIT
            </button>
          </>
        )}
        {view === 'forfeit' && (
          <>
            <span className="sc2-sheet-eyebrow">Online · {rivalName}</span>
            <h2 id="sc2-sheet-title">FORFEIT?</h2>
            <p className="sc2-sheet-note">Your rival wins, and the match ends on both phones now.</p>
            <button type="button" ref={first} className="sc2-sheet-btn primary" onClick={() => setView('main')}>
              KEEP PLAYING
            </button>
            <button type="button" className="sc2-sheet-btn danger solid" onClick={onForfeit}>
              FORFEIT
            </button>
          </>
        )}
      </div>
    </div>
  );
}

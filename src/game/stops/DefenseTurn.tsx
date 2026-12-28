// Codex (OpenAI) · The shared defensive possession in solo Ultimate Team.
// No writes to a save or a match channel. The parent accepts one mark per turn.
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { pick } from '../../engine/sport';
import { setPlaytimePaused } from '../../lib/playtime';
import { crowd, sfx } from '../../lib/sound';
import { reducedMotion } from '../../ui/motion';
import { Cluster, haptic, PauseButton, PauseSheet, readGeometry, ScoreBug, Stick, type ClusterInput } from '../hud';
import type { StopFrame, StopInput, StopResult, StopSession, StopView } from './types';
import { Shield } from './Shield';
import './defense.css';

const DT = 1 / 60;
const intro: StopView = { cue: 'Control the player in gold', clock: '', a: 'PLAY', b: 'PRESS', c: 'SWITCH' };
const help = pick({
  nba: ['Move to stay between the ball and the rim. Hold PRESS to close the gap.', 'Time a steal during a dribble or go up for the block as the shot leaves. Box out for the rebound.'],
  nfl: ['Pick a role before the snap. Drag to steer your defender or hold CONTAIN to follow the play.', 'Beat a block, swat the pass in flight or tackle at close range.'],
  soccer: ['Mark a runner with the stick. Hold PRESS to close down, then release to recover.', 'Time your challenge, clear a cross or block a shot. On a penalty, choose where your keeper dives.'],
});
const offense = pick({ nba: 'OFFENSE', nfl: 'OFFENSE', soccer: 'ATTACK' });
const idle = (): StopInput => ({ x: 0, y: 0, a: false, b: false, c: false, pressA: false, pressB: false, pressC: false });
type Action = 'a' | 'b' | 'c';
const controls: Record<string, Action> = { ' ': 'a', j: 'b', k: 'c', shift: 'b' };
const arrows: Record<string, string> = { arrowup: 'w', arrowdown: 's', arrowleft: 'a', arrowright: 'd', a: 'a', d: 'd', w: 'w', s: 's' };

function Glyph({ label, action }: { label: string; action: Action }) {
  if (action === 'a' && !['RIGHT','READY'].includes(label)) return <Shield />;
  const d = label === 'RIGHT' ? 'M4 12h16m-6-6 6 6-6 6'
    : label === 'LEFT' ? 'M20 12H4m6 6-6-6 6-6'
    : label === 'STAY' ? 'M6 12h12M12 6v12'
    : label === 'READY' ? 'M4 12l5 5L20 6'
    : action === 'c' || label === 'ROLE' ? 'M3 8h17l-4-4m5 12H4l4 4'
    : 'M3 5l7 7-7 7m18-14-7 7 7 7';
  return <svg viewBox="0 0 24 24" strokeWidth="2.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d}/></svg>;
}

interface Props {
  surface: NonNullable<StopFrame['surface']>;
  index: number;
  total: number;
  mine: number;
  rival: number;
  rivalName: string;
  create: () => StopSession;
  points: (mark: string) => number | null;
  finish: (mark: string | null) => void;
  quit: () => void;
  practice?: {
    title: string;
    tips: string[];
    finish: (mark: string, active: boolean) => void;
    restart: () => void;
  };
}

export function DefenseTurn(props: Props) {
  const { index, total, mine, rival, rivalName, practice } = props;
  const live = useRef(props);
  live.current = props;
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const insets = useRef<HTMLSpanElement>(null);
  const touch = useRef(idle());
  const keys = useRef(new Set<string>());
  const done = useRef(false);
  const paused = useRef(false);
  const active = useRef(false);
  const [sheet, setSheet] = useState(false);
  const [opening, setOpening] = useState(true);
  const [view, setView] = useState<StopView>(intro);
  const [result, setResult] = useState<StopResult | null>(null);
  const [failed, setFailed] = useState(false);
  const pause = () => {
    if (done.current || paused.current) return;
    paused.current = true;
    setPlaytimePaused(true);
    crowd.stop(0.18);
    touch.current = idle();
    keys.current.clear();
    setSheet(true);
  };
  const resume = () => {
    paused.current = false;
    setPlaytimePaused(false);
    crowd.start(0.24);
    setSheet(false);
  };
  const press = (act: Action, down: boolean, fromTouch = false) => {
    if (paused.current || done.current) return;
    const i = touch.current;
    if (down && !i[act]) {
      if (act === 'a') i.pressA = true;
      else if (act === 'b') i.pressB = true;
      else i.pressC = true;
      haptic('tick', fromTouch);
    }
    i[act] = down;
  };
  const cluster = (e: ClusterInput) => {
    if (e.slot === 'D' || e.phase === 'move') return;
    press(e.slot.toLowerCase() as Action, e.phase === 'down', true);
  };
  const tap = (x: number, y: number) => {
    const r = canvas.current?.getBoundingClientRect();
    if (!r || paused.current || done.current) return;
    touch.current.tap = { x: x - r.left, y: y - r.top };
  };

  useEffect(() => {
    const hide = () => { if (document.visibilityState === 'hidden') pause(); };
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || paused.current || done.current || e.metaKey || e.altKey || e.ctrlKey) return;
      const down = e.type === 'keydown';
      if (down && e.key === 'Escape') {
        e.preventDefault();
        pause();
        return;
      }
      const k = e.key.toLowerCase();
      const a = controls[k];
      if (!a && !arrows[k]) return;
      e.preventDefault();
      if (e.repeat) return;
      if (a) press(a, down);
      else if (down) keys.current.add(arrows[k]);
      else keys.current.delete(arrows[k]);
    };
    window.addEventListener('keydown', key);
    window.addEventListener('keyup', key);
    window.addEventListener('blur', pause);
    window.addEventListener('pagehide', pause);
    document.addEventListener('visibilitychange', hide);
    return () => {
      if (paused.current) setPlaytimePaused(false);
      window.removeEventListener('keydown', key);
      window.removeEventListener('keyup', key);
      window.removeEventListener('blur', pause);
      window.removeEventListener('pagehide', pause);
      document.removeEventListener('visibilitychange', hide);
    };
  }, []);

  // A session lasts exactly one turn, even across pause, rotations and React re-renders.
  useLayoutEffect(() => {
    const host = root.current!, field = canvas.current!;
    const surface = live.current.surface;
    surface.nextTurn();
    let session: StopSession;
    let ended: StopResult | null = null;
    let frame: StopFrame | undefined;
    let lastView = intro;
    let aReady = -1, bReady = -1;
    let last = 0, elapsed = 0, bank = 0, raf = 0;
    const reduced = reducedMotion();
    const lead = reduced ? 0.36 : index === 0 ? 1.05 : 0.64;
    const show = (v: StopView) => {
      if (v.cue !== lastView.cue || v.clock !== lastView.clock || v.a !== lastView.a || v.b !== lastView.b || v.c !== lastView.c) setView(v);
      lastView = v;
      const a = Math.round((v.ready ?? 1) * 100), b = Math.round((v.readyB ?? 1) * 100);
      if (a === aReady && b === bReady) return;
      aReady = a;
      bReady = b;
      host.style.setProperty('--stop-a', a + '%');
      host.style.setProperty('--stop-b', b + '%');
      const cool = (a < 100 ? 'a' : '') + (b < 100 ? 'b' : '');
      if (host.dataset.cool !== cool) host.dataset.cool = cool;
    };
    let hasEndFrame = false;
    const resize = () => { frame = undefined; hasEndFrame = false; };
    const fail = (e: unknown) => {
      console.error('Solo defense paused', e);
      done.current = true;
      setFailed(true);
    };
    const loop = (now: number) => {
      try {
        const elapsedFrame = last ? Math.min(0.1, Math.max(0, (now - last) / 1000)) : 0;
        last = now;
        if (document.hidden) {
          bank = 0;
          raf = requestAnimationFrame(loop);
          return;
        }
        const w = host.clientWidth, h = host.clientHeight;
        if (w < 1 || h < 1) {
          raf = requestAnimationFrame(loop);
          return;
        }
        if (!frame || frame.w !== w || frame.h !== h) {
          hasEndFrame = false;
          const land = w > h;
          host.classList.toggle('land', land);
          host.classList.toggle('wide', land);
          const { safeTop, safeBottom, hudBottom } = readGeometry(host);
          frame = { surface, w, h, safeTop, safeBottom, hudBottom, land, reduced, now: now / 1000 };
          if (paused.current) session.draw(field, frame);
        }
        if (paused.current) {
          bank = 0;
          raf = requestAnimationFrame(loop);
          return;
        }
        frame.now = now / 1000;
        elapsed += elapsedFrame;
        if (ended && elapsed >= 1.38) {
          if (live.current.practice) live.current.practice.finish(ended.mark, active.current);
          else live.current.finish(ended.mark);
          return;
        }
        if (!ended && elapsed >= lead) {
          if (elapsed - elapsedFrame < lead) setOpening(false);
          bank += elapsedFrame;
          while (bank + 1e-9 >= DT && !ended) {
            const i = touch.current, k = keys.current;
            const x = Number(k.has('d')) - Number(k.has('a'));
            const y = Number(k.has('s')) - Number(k.has('w'));
            const mag = Math.max(1, Math.hypot(x, y));
            const input = k.size ? { ...i, x: x / mag, y: y / mag } : i;
            ended = session.step(input);
            if (practice && session.played) active.current = true;
            i.pressA = i.pressB = i.pressC = false;
            i.tap = undefined;
            bank -= DT;
          }
          show(session.view());
          if (ended) {
            const score = live.current.points(ended.mark);
            if (score === null) throw new Error('Unexpected defensive result');
            done.current = true;
            elapsed = 0;
            if (!score && (!practice || active.current)) {
              haptic('double');
              crowd.swell(0.65);
              sfx.cheer(0.52);
            } else sfx.groan(0.5);
            setResult(ended);
          }
        }
        // The end pose should not advance after a whistle, even on a high refresh rate phone.
        // On the result hold, draw the whistle frame once and only repaint on resize.
        if (!ended || !elapsed || !hasEndFrame) {
          session.draw(field, frame);
          hasEndFrame = !!ended;
        }
        raf = requestAnimationFrame(loop);
      } catch (e) { fail(e); }
    };
    try {
      session = live.current.create();
      show(session.view());
      sfx.whoosh();
    } catch (e) { fail(e); return; }
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resize);
    if (insets.current) ro?.observe(insets.current);
    ro?.observe(host);
    window.addEventListener('resize', resize);
    loop(performance.now());
    return () => {
      cancelAnimationFrame(raf);
      ro?.disconnect();
      window.removeEventListener('resize', resize);
      session.dispose();
      // Release the second backing buffer immediately on memory-limited iPhones.
      field.width = field.height = 1;
    };
  }, []);

  const cost = result ? props.points(result.mark) ?? 0 : 0;
  const completed = result && cost === 0 && active.current;
  const hint = view.cue || intro.cue;
  const heading = result
    ? practice ? !active.current ? 'COACH COVERED' : completed ? 'REP WON' : 'REP MISSED'
      : cost ? rivalName.slice(0, 12) + '  +' + cost : 'DEFENSIVE STOP'
    : practice ? 'REP ' + (index+1) + ' / ' + total : index+1 === total ? 'FINAL STOP' : 'YOUR TURN';
  const coach = () => {
    if (paused.current) resume();
    live.current.finish(null);
  };
  return createPortal(
    <div className="arcade-full hg2 ps-geo stop-turn" ref={root} data-sheet-noswipe data-stop={result ? 'result' : opening ? 'intro' : 'live'}>
      <span className="stop-insets" ref={insets} aria-hidden="true"/>
      <canvas className="hg2-canvas" ref={canvas} onPointerDown={(e) => tap(e.clientX, e.clientY)}/>
      <ScoreBug you={mine + (practice && completed ? 1 : 0)} rival={practice ? rival : rival + cost}
        rivalName={practice ? 'GOAL' : rivalName.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3) || 'CPU'} period={(practice ? 'REP ' : 'DEF ') + (index + 1) + '/' + total}
        sub={view.clock} progress={(index + (result ? 1 : 0)) / total}/>
      <div className="ps-toast-slot">
        {!result && <div className="ps-toast stop-cue"><span>{hint}</span></div>}
      </div>
      {(!failed && !sheet && !result) && (
        <>
          <div className="hg2-controls">
            <Stick sprint={false} onChange={s => { touch.current.x = s.x; touch.current.y = s.y; }} onOtherTap={tap}/>
            <Cluster onInput={cluster} slots={{
              A: { label: view.a, tone: 'gold', icon: <Glyph label={view.a} action="a"/> },
              B: { label: view.b, tone: 'teal', icon: <Glyph label={view.b} action="b"/> },
              C: { label: view.c, tone: 'glass', icon: <Glyph label={view.c} action="c"/> },
              D: { label: '', tone: 'glass', hidden: true },
            }}/>
          </div>
          <PauseButton label="Pause defense" onPause={pause}/>
        </>
      )}
      {(opening || result) && !sheet && !failed && (
        <div className={'stop-ribbon' + (cost || (practice && result && !active.current) ? ' conceded' : '')} key={result ? 'end' : 'start'} role="status">
          <span className="stop-shield"><Shield/></span>
          <span><small>{heading}</small>
            <b>{result ? result.title : practice?.title ?? 'ON DEFENSE'}</b>
            {result && practice && !active.current ? <em>Take control to earn a stop</em> :
              result?.detail && <em>{result.detail}</em>}
          </span>
        </div>
      )}
      <PauseSheet open={(sheet && !failed)} online={false} onResume={resume} onQuit={practice ? undefined : props.quit} quitNote="Leaving counts as a loss. You won’t earn rewards.">
        <ul className="ps-hud-help">{(practice?.tips ?? help).map(tip => <li key={tip}>{tip}</li>)}</ul>
        {practice ? <>
          <button className="ps-hud-sheet-btn stop-coach" onClick={practice.restart}>RESTART DRILL</button>
          <button className="ps-hud-sheet-btn" onClick={props.quit}>BACK TO CAMP</button>
        </> : <>
        <button className="ps-hud-sheet-btn stop-coach" onClick={coach}>SWITCH TO {offense} ONLY</button>
        <p className="ps-hud-sheet-note">Your coach takes over defense for the rest of this game. Completed stops still count.</p>
        </>}
      </PauseSheet>
      {failed && <div className="ps-hud-sheet-back"><div className="ps-hud-sheet" role="alertdialog" aria-label={practice ? 'Leave practice' : 'Continue this match'}>
        <h2>DEFENSE UNAVAILABLE</h2>
        <p className="ps-hud-sheet-note">{practice ? 'Your personal best is safe.' : 'Your score is safe. Let the coach finish on defense.'}</p>
        <button className="ps-hud-sheet-btn primary" onClick={practice ? props.quit : coach}>{practice ? 'BACK TO CAMP' : 'CONTINUE'}</button>
      </div></div>}
    </div>, document.body
  );
}

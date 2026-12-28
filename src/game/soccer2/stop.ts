// Codex (OpenAI). The solo defensive pitch shares the ordinary match renderer.
// The host owns the scoreboard, buttons, restart and end-of-turn feedback.
import { sfx } from '../../lib/sound';
import { artScale } from '../pixel/art-scale';
import type { StopFrame, StopResult, StopSession } from '../stops/types';
import { settle } from './engine';
import { defensiveTurn, type DefenseDeal } from './defense';
import type { SoccerKits } from './kits';
import { SoccerRenderer } from './render';
import type { Body } from './types';

export interface SoccerStopInput extends DefenseDeal {
  kits: SoccerKits;
}

const kitOf = (b: Body) => b.side === 'D' ? 'us' : 'them';

function playSounds(events: string[], r: SoccerRenderer) {
  for (const event of events) {
    if (event === 'pass' || event === 'cross' || event === 'shot' || event === 'header' || event === 'header-clear') sfx.kick();
    else if (event === 'bounce') sfx.bounce();
    else if (event === 'control' || event === 'chest' || event === 'save-catch' || event === 'claim' || event === 'smother') sfx.catch();
    else if (event === 'tackle' || event === 'poke') sfx.tackle(event === 'poke' ? 0.22 : 0.35);
    else if (event === 'block' || event === 'save-parry') sfx.hit(0.36);
    else if (event === 'beat' || event === 'cut') sfx.whoosh();
    else if (event === 'whistle') sfx.whistle();
    else if (event === 'bar' || event === 'post') {
      r.postHit();
      sfx.post();
    }
  }
}

function framePitch(r: SoccerRenderer, canvas: HTMLCanvasElement, frame: StopFrame) {
  r.resize(frame.w, frame.h);
  const width = Math.round(r.W * r.art.backing);
  const height = Math.round(r.H * r.art.backing);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  canvas.style.width = r.W + 'px';
  canvas.style.height = r.H + 'px';
  const y = Math.max(frame.safeTop, frame.hudBottom);
  const bottom = Math.max(y + 1, Math.min(r.H, frame.safeBottom));
  r.frameInfo.safe = { x: 0, y, w: r.W, h: bottom - y };
  r.frameInfo.controls = [
    { x: 0, y: 0, w: r.W, h: y },
    { x: 0, y: bottom, w: r.W, h: r.H - bottom }
  ];
  if (frame.land) {
    // Leave the arena centre available even on a short rotated phone.
    const w = Math.min(174, r.W * 0.28);
    const h = Math.min(146, r.H * 0.45);
    r.frameInfo.controls.push({ x: 0, y: r.H - h, w, h }, { x: r.W - w, y: r.H - h, w, h });
  }
}

export function soccerStop(input: SoccerStopInput): StopSession {
  const turn = defensiveTurn(input);
  const { advance, view, selectedId, attack, approach } = turn;
  let renderer: SoccerRenderer | undefined;
  let result: StopResult | null = null;
  let hold = 0;
  let disposed = false;
  let frameKey = '';

  return {
    get played() { return turn.played; },
    view() {
      const current = view();
      return result ? { ...current, cue: result.title, ready: 0, readyB: 0 } : current;
    },
    step(controls) {
      if (disposed) return result;
      // Let the strike finish travelling, a dive land and the net respond.
      // These frames have no user input, contest decisions or scoring rolls.
      if (result) {
        if (hold <= 0) return result;
        settle(attack, 1 / 60);
        return --hold > 0 ? null : result;
      }
      const before = selectedId();
      result = advance(controls, renderer);
      if (renderer?.firstFrame) {
        if ((controls.pressC || controls.tap) && selectedId() !== before) sfx.click();
        playSounds(attack.events, renderer);
      }
      if (result) hold = result.mark === 'G' ? 29 : 18;
      return null;
    },
    draw(canvas, frame) {
      if (disposed || frame.w < 1 || frame.h < 1) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const { kits } = input;
      const r = renderer ??= new SoccerRenderer(kits.pitch, kits, frame.surface);
      // A density change must resize the drawing buffer even when the HUD and phone stay still.
      r.art = r.surface.scale(artScale(canvas, frame.w, frame.h));
      const key = [frame.w, frame.h, frame.hudBottom, frame.safeTop, frame.safeBottom, frame.land, r.art.backing].join('/');
      if (key !== frameKey) {
        framePitch(r, canvas, frame);
        frameKey = key;
      }
      r.frameInfo.clutch = attack.stoppage;
      r.frameInfo.reduced = frame.reduced;
      r.draw(ctx, attack, {
        names: false, flash: 0, target: null, ours: false,
        defender: selectedId(), approach: approach(), keepOut: r.frameInfo.controls
      }, kitOf);
    },
    dispose() {
      disposed = true;
      renderer?.dispose();
      renderer = undefined;
    }
  };
}

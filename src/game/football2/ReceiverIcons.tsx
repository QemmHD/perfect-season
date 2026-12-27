// The passing surface's name chips and landing reticle (Claude, studio overhaul nfl-2; V2 §B.2.2).
// A receiver's name chip takes priority over the stick. It throws on contact by default.
// Touch Skills binds the selected receiver until a lob on lift or a bullet on hold.
// The landing reticle marks the QB's current read unless the user is aiming on open field.
//
// Everything moves by ref once a frame (`place`). Codex (OpenAI) · Astra. Separate
// touch targets before the first tap. A line keeps each offset chip tied to its receiver.
import React, { forwardRef, useImperativeHandle, useRef } from 'react';
import type { Body, Pt } from './types';
import './pass-controls.css';

/** Each slot's route colour (the play art and the route lines use the same). */
export const SLOT_COLOR: Record<string, string> = { X: '#ffd23a', SL: '#ff7aa8', Z: '#5cb8ff', TE: '#7cf08c', RB: '#c7a2ff' };
/** A chip's touch area (design px). */
export const ICON_HIT = 44;
/** How long a fan-out holds (ms). */
const FAN_MS = 1400;

/** The receiver’s surname, or the existing number or slot if he is a depth player. */
export function chipLabel(b: Body): string {
  const parts = (b.p.name ?? '').replace(/\s*\([^)]*\)\s*$/, '').trim().split(/\s+/).filter((w) => /[A-Za-z]/.test(w) && !/^(jr|sr|ii|iii|iv)\.?$/i.test(w));
  const last = parts[parts.length - 1];
  // A fill-in's display name is a position followed by # and the number.
  if (last && (parts.length > 1 || last.replace(/[^A-Za-z]/g, '').length > 2))
    return last.replace(/[^A-Za-z'.-]/g, '').toUpperCase();
  if (b.p.num !== null && b.p.num !== undefined) return '#' + b.p.num;
  return b.slot;
}

/** A real backup has a slot and jersey number and can share a number with
 * a starter. In a surname collision, use both pieces rather than a guess. */
export function receiverLabel(b: Body, group: readonly Body[]) {
  const name = chipLabel(b);
  const duplicate = group.some(other => other.id !== b.id && chipLabel(other) === name);
  if (name[0] === '#' || duplicate || /^depth:/.test(b.p.id)) {
    return b.p.num == null ? b.slot : b.slot + ' ' + b.p.num;
  }
  return name;
}

/** Keep the name at full height. Very long names use a compact, distinct
 * route ID at small widths rather than several indistinguishable prefixes. */
export function nameFit(full: number, short: number, limit: number) {
  const room = Math.max(1, limit - 12);
  const compact = room < full * 0.64;
  const natural = Math.max(1, compact ? short : full);
  return { compact, scale: Math.min(1, room / natural), width: Math.min(natural, room) };
}

export interface IconPlace {
  /** the receiver's head on screen (css px), keyed by body id */
  heads: Record<number, { x: number; y: number }>;
  /** In the sideline view a back can run directly in front of the QB. */
  passer?: Pt;
  /** the receiver the reticle is for (highlighted), or null */
  pick: number | null;
  /** The best available catch window still looks contested. */
  tight?: boolean;
  /** the reticle: a ground ellipse on screen (css px), or null when the slingshot draws its own */
  reticle: { x: number; y: number; rx: number; ry: number } | null;
  /** the clock now (ms), for the fan-out */
  now: number;
  /** the band the chips stay in (css px, their bottom edges): under the score bug, above the toast line (nfl-3) */
  bounds?: { top: number; bottom: number; left?: number; right?: number } | null;
}

export interface IconsHandle {
  place(at: IconPlace): void;
  /** the receivers a touch at a screen point is for: one, none, or several where cores overlap (fan out) */
  hits(x: number, y: number, touchAt?: number): number[];
  /** spread the chips apart for a moment (a touch landed where two overlap) */
  fan(now: number): void;
}

/** Chip boxes laid side by side where their touch areas would overlap: x positions, the same order. */
export function fanOut(xs: number[], ys: number[], width: number): number[] {
  const order = xs.map((_, i) => i).sort((a, b) => xs[a] - xs[b]);
  const out = xs.slice();
  // each chip, left to right, steps right past every chip already placed that it would overlap (not
  // only its neighbour in x: a chip at another height can sit between two that overlap; review fix)
  const placed: number[] = [];
  for (const i of order) {
    let x = out[i];
    for (let moved = true; moved; ) {
      moved = false;
      for (const j of placed)
        // (the 0.5 px slack keeps a float that lands a hair short of the gap from looping forever)
        if (Math.abs(ys[i] - ys[j]) < ICON_HIT && Math.abs(x - out[j]) < ICON_HIT + 4 - 0.5) {
          x = out[j] + ICON_HIT + 4;
          moved = true;
        }
    }
    out[i] = x;
    placed.push(i);
  }
  // keep the group on screen, shifting it back as one where it ran off the right
  const over = Math.max(0, ...order.map((i) => out[i] + ICON_HIT / 2 + 4 - width));
  const under = Math.max(0, ...order.map((i) => ICON_HIT / 2 + 4 - (out[i] - over)));
  return out.map((x) => x - over + under);
}

/** Fit the five eligible receivers, including surname widths. Two opposing passes
 * reserve enough room at both screen edges before centring a stack over its players.
 * Vertically separate labels stay at their players' x coordinates. */
export function spaceReceivers(xs: number[], ys: number[], half: number[], left: number, right: number, previous?: (Pt | undefined)[]): number[] {
  // Keep rows in their painted order when two routes cross. Still aim
  // at the current heads so a moving target tracks its player immediately.
  const rank = previous ? xs.map((x, i) => 0.7 * (previous[i]?.x ?? x) + 0.3 * x) : xs;
  const order = rank.map((_, i) => i).sort((a, b) => rank[a] - rank[b]);
  // In landscape a one-pixel change in head height can flip whether two
  // labels share a row. Ease into full separation *before* the cores touch.
  const margin = previous ? 14 : 0;
  const gap = (i: number, j: number) => {
    const dy = Math.abs(ys[i] - ys[j]) - (ICON_HIT + 1);
    if (dy >= margin) return 0;
    return (half[i] + half[j] + 4) * (dy <= 0 ? 1 : 1 - dy / margin);
  };
  const pack = (direction: number) => {
    const ids = direction > 0 ? order : [...order].reverse();
    const cap = xs.map((_, i) => (direction > 0 ? right : -left) - half[i] - 4);
    const positions: number[] = [];
    for (let k = ids.length - 1; k >= 0; k--) {
      const i = ids[k];
      for (let q = k + 1; q < ids.length; q++) {
        const j = ids[q];
        const space = gap(i, j);
        if (space) cap[i] = Math.min(cap[i], cap[j] - space);
      }
    }
    for (let k = 0; k < ids.length; k++) {
      const i = ids[k];
      let floor = (direction > 0 ? left : -right) + half[i] + 4;
      for (let q = 0; q < k; q++) {
        const j = ids[q];
        const space = gap(i, j);
        if (space) floor = Math.max(floor, positions[j] + space);
      }
      positions[i] = Math.max(floor, Math.min(cap[i], xs[i] * direction));
    }
    return positions;
  };
  const forward = pack(1), backward = pack(-1);
  return xs.map((_, i) => Math.round((forward[i] - backward[i]) * 0.5));
}

/**
 * Leave the passer's helmet and hands visible in the pocket. Repack after
 * lifting a chip because that row may already contain targets. Limit the
 * return speed, never the initial avoidance or the hit area. Five chips max.
 */
export function pocketTargets(xs: number[], ys: number[], half: number[], left: number, right: number, lo: number, passer: Pt, previous: (Pt | undefined)[]) {
  const above = Math.max(lo, Math.floor(passer.y - 6));
  const y = ys.map((v, i) => Math.min(v, Math.max(lo, (previous[i]?.y ?? v) + 6)));
  let x = spaceReceivers(xs, y, half, left, right, previous);
  for (let n = 0; n < xs.length; n++) {
    let changed = false;
    for (let i = 0; i < x.length; i++) {
      if (y[i] <= above || y[i] - ICON_HIT > passer.y + 36) continue;
      const gap = Math.abs(x[i] - passer.x) - half[i] - 15;
      // Feather the next 24 px so labels don't pop back onto the player.
      if (gap >= 24) continue;
      const lift = above + Math.floor(Math.max(0, gap / 24) * (ys[i] - above));
      if (y[i] <= lift) continue;
      y[i] = lift;
      changed = true;
    }
    if (!changed) break;
    x = spaceReceivers(xs, y, half, left, right, previous);
  }
  return { x, y };
}

/** Resolve an event delayed by the main thread against the labels shown
 * at pointer-down. Two routes can exchange slots within a single frame.
 * Never target a hidden player, a previous possession or a stale frame. */
export function paintedReceiver(
  frames: readonly { at: number; centres: Map<number, Pt> }[],
  current: Map<number, Pt>, half: Map<number, number>, point: Pt, touchAt: number, now: number
): number | null {
  const last = frames.length - 1;
  if (last < 1 || touchAt + 0.5 >= frames[last].at || now - touchAt > 150 || touchAt > now) return null;
  for (let i = last - 1; i >= 0; i--) {
    const frame = frames[i];
    if (frame.at > touchAt + 0.5) continue;
    if (now - frame.at > 150 || touchAt - frame.at > 84) return null;
    for (const [id, c] of frame.centres) {
      if (!current.has(id)) continue;
      if (Math.abs(point.x - c.x) <= (half.get(id) ?? ICON_HIT / 2) && Math.abs(point.y - c.y) <= ICON_HIT / 2) return id;
    }
    return null;
  }
  return null;
}

export const ReceiverIcons = forwardRef<IconsHandle, { receivers: Body[]; show: boolean; onThrow: (id: number) => void }>(function ReceiverIcons({ receivers, show, onThrow }, ref) {
  const chips = useRef(new Map<number, HTMLButtonElement>());
  const reticle = useRef<HTMLDivElement>(null);
  const centres = useRef(new Map<number, Pt>());
  const widths = useRef(new Map<number, number>());
  const guides = useRef(new Map<number, SVGPathElement>());
  const cap = useRef(0);
  /** each placed chip's half touch width: a long surname is wider than 44 px and all of it throws */
  const halves = useRef(new Map<number, number>());
  // A short history for delayed input only. Never delay the actual throw.
  const painted = useRef<{ at: number; centres: Map<number, Pt> }[]>([]);
  const fanUntil = useRef(0);
  useImperativeHandle(ref, () => ({
    place({ heads, passer, pick, reticle: rt, tight = false, now, bounds }) {
      const ids = receivers.map((b) => b.id).filter((id) => heads[id] && chips.current.get(id));
      const xs = ids.map((id) => heads[id].x);
      // each chip's pointer tip sits 4 px over his head; its 44×44 touch area rises from there
      const lo = bounds ? bounds.top + ICON_HIT : -Infinity;
      const hi = bounds ? bounds.bottom : Infinity;
      const anchors = ids.map((id) => Math.round(Math.max(lo, Math.min(hi, heads[id].y - 4))));
      const fanned = now < fanUntil.current;
      const left = bounds?.left ?? 0, right = window.innerWidth - (bounds?.right ?? 0);
      const limit = Math.max(ICON_HIT, Math.floor((right - left - 8 - 4 * (receivers.length - 1)) / Math.max(1, receivers.length)));
      if (limit !== cap.current) {
        cap.current = limit;
        centres.current.clear();
        painted.current.length = 0;
        widths.current.clear();
        // Read natural ink widths in one batch at the first snap or rotation.
        // Width reads during animation would force layout on every render.
        const places = receivers.map((b) => {
          const el = chips.current.get(b.id);
          const title = el?.querySelector('b');
          const alt = el?.querySelector('small');
          return { id: b.id, el, full: title?.offsetWidth ?? 0, short: alt?.offsetWidth ?? 0 };
        });
        for (const { id, el, full, short } of places) {
          if (!el) continue;
          const { compact, scale, width } = nameFit(full, short, limit);
          widths.current.set(id, width + 12);
          el.style.setProperty('--chip-limit', limit + 'px');
          el.style.setProperty('--name-fit', String(scale));
          el.style.setProperty('--name-width', width + 'px');
          el.classList.toggle('compact-id', compact);
        }
      }
      const half = ids.map(id => Math.max(ICON_HIT, widths.current.get(id) ?? ICON_HIT) / 2);
      const { x: fx, y: ys } = passer
        ? pocketTargets(xs, anchors, half, left, right, lo, passer, ids.map(id => {
            const pos = centres.current.get(id);
            return pos ? { x: pos.x, y: pos.y + ICON_HIT / 2 } : undefined;
          }))
        : { x: spaceReceivers(xs, anchors, half, left, right), y: anchors };
      centres.current.clear();
      halves.current.clear();
      for (const b of receivers) {
        const el = chips.current.get(b.id);
        if (!el) continue;
        const i = ids.indexOf(b.id);
        const line = guides.current.get(b.id);
        const shifted = i >= 0 && Math.hypot(fx[i] - xs[i], ys[i] - heads[b.id].y + 4) > 7;
        if (line) {
          line.style.visibility = shifted ? '' : 'hidden';
          if (shifted) {
            const toY = Math.round(heads[b.id].y - 2);
            // Bend around the QB when the back crosses directly below him.
            const around = passer && toY > passer.y + 8 && ys[i] < passer.y &&
              Math.max(Math.abs(fx[i] - passer.x), Math.abs(xs[i] - passer.x)) < 24;
            const path = around ? 'Q' + (passer.x - 42) + ' ' + (passer.y + 12) : 'L';
            line.setAttribute('d', 'M' + fx[i] + ' ' + (ys[i] - 2) + path + ' ' + Math.round(xs[i]) + ' ' + toY);
          }
        }
        if (i < 0) {
          el.style.visibility = 'hidden';
          continue;
        }
        el.style.visibility = '';
        el.style.transform = 'translate(' + Math.round(fx[i]) + 'px,' + Math.round(ys[i]) + 'px)';
        el.classList.toggle('pick', pick === b.id);
        el.classList.toggle('tight', tight && pick === b.id);
        el.classList.toggle('fanned', shifted);
        el.classList.toggle('spread', shifted && !fanned);
        centres.current.set(b.id, { x: fx[i], y: ys[i] - ICON_HIT / 2 });
        halves.current.set(b.id, half[i]);
      }
      const at = performance.now();
      if (!ids.length || fanned) painted.current.length = 0;
      else {
        painted.current.push({ at, centres: new Map(centres.current) });
        while (painted.current.length > 12 || at - painted.current[0].at > 155) painted.current.shift();
      }
      const r = reticle.current;
      if (r) {
        r.style.visibility = rt ? '' : 'hidden';
        if (rt) {
          r.classList.toggle('tight', tight);
          r.style.transform = 'translate(' + Math.round(rt.x) + 'px,' + Math.round(rt.y) + 'px)';
          r.style.width = Math.round(rt.rx * 2) + 'px';
          r.style.height = Math.round(rt.ry * 2) + 'px';
          r.style.marginLeft = -Math.round(rt.rx) + 'px';
          r.style.marginTop = -Math.round(rt.ry) + 'px';
        }
      }
    },
    hits(x, y, touchAt) {
      const now = performance.now();
      if (touchAt !== undefined) {
        const id = paintedReceiver(painted.current, centres.current, halves.current, { x, y }, touchAt, now);
        if (id !== null) return [id];
      }
      // the 44×44 cores first: two of them under the touch is a real overlap (fan out); a long
      // surname's wider label only counts where no core does, and then the nearest chip takes it
      // (labels alone never fan: fanning spaces the cores, so it couldn't separate them)
      const core: number[] = [];
      let wide: number | null = null,
        wideD = Infinity;
      for (const [id, c] of centres.current) {
        if (Math.abs(y - c.y) > ICON_HIT / 2) continue;
        const dx = Math.abs(x - c.x);
        if (dx <= ICON_HIT / 2) core.push(id);
        else if (dx <= (halves.current.get(id) ?? ICON_HIT / 2) && dx < wideD) {
          wide = id;
          wideD = dx;
        }
      }
      if (core.length || wide !== null) return core.length ? core : [wide!];
      if (touchAt === undefined) return [];
      // No enlarged targets in the running thumb zone. Grant up to one
      // additional drawn frame of tolerance around a moving label's centre.
      for (let i = painted.current.length - 2; i >= 0; i--) {
        const frame = painted.current[i];
        if (now - frame.at > 150 || touchAt - frame.at > 84) break;
        if (frame.at > touchAt + 8) continue;
        let nearest: number | null = null, dist2 = 17 * 17;
        for (const [id, c] of frame.centres) {
          if (!centres.current.has(id)) continue;
          const d2 = (c.x - x) ** 2 + (c.y - y) ** 2;
          if (d2 < dist2) { nearest = id; dist2 = d2; }
        }
        if (nearest !== null) return [nearest];
      }
      return [];
    },
    fan(now) {
      fanUntil.current = now + FAN_MS;
    }
  }));
  if (!show) return null;
  return (
    <div className="fb2-icons" aria-label="Choose a receiver or drag back on open field to aim">
      <div ref={reticle} className="fb2-reticle" aria-hidden="true" />
      <svg className="fb2-chip-guides" aria-hidden="true">
        {receivers.map((b) => (
          <path key={b.id} fill="none" stroke={SLOT_COLOR[b.slot]} style={{ visibility: 'hidden' }}
            ref={(line) => {
              if (line) guides.current.set(b.id, line);
              else guides.current.delete(b.id);
            }} />
        ))}
      </svg>
      {receivers.map((b) => (
        <button
          key={b.id}
          ref={(el) => {
            if (el) chips.current.set(b.id, el);
            else chips.current.delete(b.id);
          }}
          type="button"
          className="fb2-icon"
          data-icon={b.id}
          style={{ '--chip': SLOT_COLOR[b.slot] ?? '#ffffff', visibility: 'hidden' } as React.CSSProperties}
          aria-label={'Pass to ' + b.slot + ' · ' + b.p.name}
          onClick={(e) => {
            // Keyboard and assistive presses. Football2's gestures own pointer throws.
            if (e.detail === 0) onThrow(b.id);
          }}
        >
          <span>
            <b>{receiverLabel(b, receivers)}</b>
            <small aria-hidden="true">{b.p.num == null ? b.slot : b.slot + ' ' + b.p.num}</small>
          </span>
        </button>
      ))}
    </div>
  );
});

// Codex (OpenAI) · Astra. Read-only kit and matchup views. Draw a full figure at
// the chosen angle from the shared 3-D joint model, then release the scratch surface.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { kitNumber } from '../game/pixel/uniforms';
import { pickFor } from '../engine/sport';
import { drawBody, freeCanvas } from '../game/pixel/body';
import { cardLook } from '../game/pixel/looks';
import { hashString } from '../engine/rng';
import { compose, withProp } from '../game/pixel/portrait';
import { STAND } from '../game/pixel/rig';
import { attrName, rateCard, TIER_NAMES } from './rate';
import { getPool, seasonText, type Pool } from './pool';
import { positionRanks } from './position-ranks';
import '../ui/position-ranks.css';
import { scoutReport } from './scout-report';
import { matchGrade } from './scouting';
import { roleFit } from './role-fit';
import type { ClubCard } from './UltimateTeam';
import type { RatedCard } from './types';

type Fitting = typeof import('../game/pixel/court3d/fitting');
type Driver = NonNullable<Awaited<ReturnType<Fitting['openFitting']>>>;
type ModelViewer = { driver: Driver; draw: Fitting['fittedUniform'] };

function uniform(
  c: HTMLCanvasElement,
  rc: RatedCard,
  angle: number,
  bare: boolean,
  action: boolean,
  close: boolean,
  viewer: ModelViewer | null
) {
  const look = { ...cardLook(rc.line), portrait: true, bareHead: bare };
  const shot = action ? compose(look, rc.pos, hashString(rc.line.pid) >>> 0, rc.line.stats) : null;
  const set = pickFor(rc.line.sport, {
    nba: { hipR: 0.27, hipL: -0.13, kneeR: 0.24, kneeL: 0.18, spread: 0.22, twist: -0.11 },
    nfl: { hipR: -0.1, hipL: 0.24, kneeR: 0.21, kneeL: 0.34, spread: 0.29, twist: 0.08 },
    soccer: { hipR: 0.31, hipL: -0.1, kneeR: 0.28, kneeL: 0.14, spread: 0.18, twist: -0.15 },
  });
  const stance = {
    ...STAND,
    ...set,
    lean: close ? 0.022 : 0.071,
    nod: 0.064,
    side: close ? 0 : 0.028,
    shR: -0.22,
    elR: 0.48,
    shL: -0.34,
    elL: 0.66,
    abR: 0.12,
    abL: 0.2,
  };
  const view = { facing: Math.PI / 2 + (angle * Math.PI) / 8, pitch: close ? 0.009 : 0.068 };
  const size = close ? 316 : Math.round(150 * Math.max(0.89, Math.min(1.05, look.ht / 77)));
  const outfit = shot ? withProp(look, shot) : look;
  if (viewer) {
    try {
      viewer.draw(viewer.driver, c, outfit, shot?.pose ?? stance, view, close);
      return 'model';
    } catch {
      // A constrained browser can still show the same pose in Classic.
    }
  }
  let art: ReturnType<typeof drawBody> | undefined;
  try {
    art = drawBody(outfit, shot?.pose ?? stance, view, size);
    const box = art.bounds!;
    // Re-render at the closer distance. Only the bust travels through the DOM.
    c.height = close ? 171 : Math.max(188, box.bottom - box.top + 12);
    c.width = close ? 216 : 2 * Math.ceil(Math.max(89, art.ax - box.left + 3, box.right - art.ax + 3));
    const ctx = c.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(art.canvas, Math.round(c.width / 2 - art.ax), close ? 7 - box.top : c.height - 7 - box.bottom);
    return 'classic';
  } catch {
    return 'missing';
  } finally {
    if (art) freeCanvas(art.canvas);
  }
}

export function UniformView({ rc }: { rc: RatedCard }) {
  const [angle, turn] = useState(0);
  const stage = useRef<HTMLCanvasElement>(null);
  const [art, setArt] = useState<'classic' | 'model' | 'missing'>('classic');
  const [viewer, show] = useState<ModelViewer | null>(null);
  useEffect(() => {
    let cancelled = false;
    const surface = stage.current;
    let attached: Driver | undefined;
    void import('../game/pixel/court3d/fitting')
      .then(async (fitting) => {
        if (cancelled) return;
        const model = await fitting.openFitting();
        if (!model) return;
        if (cancelled) {
          model.dispose();
          return;
        }
        attached = model;
        show({ driver: model, draw: fitting.fittedUniform });
      })
      .catch(() => {
        /* The existing preview stays usable offline. */
      });
    return () => {
      cancelled = true;
      attached?.dispose();
      freeCanvas(surface);
    };
  }, []);
  const [action, setAction] = useState(false);
  const [close, focus] = useState(false);
  const [bare, remove] = useState(false);
  const start = useRef<{ id: number; x: number; a: number }>();
  // A drag can produce several pointer changes between refreshes. Paint
  // just the chosen angle once. There is no animation loop at rest.
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      if (stage.current) setArt(uniform(stage.current, rc, angle, bare, action, close, viewer));
    });
    return () => cancelAnimationFrame(id);
  }, [rc, angle, bare, action, close, viewer]);
  const l = rc.line;
  const fb = pickFor(l.sport, { nba: false, nfl: true, soccer: false });
  const identifier = [l.abbr, seasonText(l), l.pos.join('/')].join(' · ');
  const move = (a: number) => turn(((a % 16) + 16) % 16);
  const angleOf = angle * 22.5;
  return (
    <div
      className={'kit-view' + (close ? ' kit-close' : '') + (art === 'model' ? ' kit-model' : '')}
      style={{ '--kit': l.c1, '--piping': l.c2 } as React.CSSProperties}
    >
      <div className="kit-floor" />
      <div className="kit-spot" />
      <span className="kit-label">
        <small>{identifier}</small>
        <b className="disp">{l.name}</b>
      </span>
      {l.num !== null && (
        <span className="kit-number disp" aria-hidden="true">
          {kitNumber(l)}
        </span>
      )}
      <span className="kit-angle num" aria-hidden="true">
        {angleOf}°
      </span>
      <div
        className="kit-drag"
        role="slider"
        aria-valuenow={angleOf}
        aria-valuemin={0}
        aria-valuemax={337.5}
        aria-label="Uniform viewing angle"
        aria-valuetext={angleOf + ' degrees'}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
            e.preventDefault();
            move(angle + (e.key === 'ArrowRight' ? 1 : -1));
          }
        }}
        onPointerDown={(e) => {
          start.current = { id: e.pointerId, x: e.clientX, a: angle };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const s = start.current;
          if (s && s.id === e.pointerId) move(s.a + Math.round((e.clientX - s.x) / 15));
        }}
        onLostPointerCapture={() => {
          start.current = undefined;
        }}
      >
        <canvas
          ref={stage}
          hidden={art === 'missing'}
          role="img"
          aria-label={l.name + ' in the ' + identifier + ' uniform'}
        />
        {art === 'missing' && <small>Preview unavailable</small>}
      </div>
      <button
        className="kit-zoom"
        aria-label="Close-up"
        aria-pressed={close}
        onClick={() => {
          focus(!close);
          setAction(false);
        }}
      >
        <svg
          viewBox="0 0 24 24"
          width="18"
          height="18"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <circle cx="10" cy="10" r="7" />
          <path d="m15 15 6 6M7 10h6" />
          {!close && <path d="M10 7v6" />}
        </svg>
        {close ? 'Full' : 'Zoom'}
      </button>
      <button className="kit-left" onClick={() => move(angle - 1)} aria-label="Turn left">
        ‹
      </button>
      <button className="kit-right" onClick={() => move(angle + 1)} aria-label="Turn right">
        ›
      </button>
      <div className="kit-options">
        <button onClick={() => move(0)} aria-pressed={angle === 0}>
          Front
        </button>
        <button
          onClick={() => {
            setAction(!action);
            focus(false);
          }}
          aria-pressed={action}
        >
          Pose
        </button>
        {fb && (
          <button onClick={() => remove(!bare)} aria-pressed={bare}>
            {bare ? 'Helmet on' : 'Helmet off'}
          </button>
        )}
        <button onClick={() => move(8)} aria-pressed={angle === 8}>
          Back
        </button>
      </div>
    </div>
  );
}

function PositionRanks({ rc }: { rc: RatedCard }) {
  const [pool, setPool] = useState<Pool>();
  useEffect(() => {
    // The studio opens inside UT, which has already loaded this page's pool.
    let mounted = true;
    getPool().then(
      (p) => {
        if (mounted) setPool(p);
      },
      () => {}
    );
    return () => {
      mounted = false;
    };
  }, []);
  const report = useMemo(() => pool && positionRanks(pool, rc), [pool, rc]);
  if (!report) return null;
  const { position, size, skills } = report;
  const sport = pickFor(rc.line.sport, { nba: 'NBA', nfl: 'NFL', soccer: 'soccer' });
  const row = ({ code, value, top }: (typeof skills)[number]) => (
    <span className="position-skill" key={code}>
      <strong>{attrName(code, rc.line.sport)}</strong>
      <b className="num">{value}</b>
      <em className={'num' + (top <= 5 ? ' elite' : '')}>{top <= 50 ? 'Top ' + top + '%' : 'Above ' + (100 - top) + '%'}</em>
    </span>
  );
  return (
    <details
      className="position-ranks"
      key={rc.line.id}
      onToggle={(e) => {
        if (e.currentTarget.open) e.currentTarget.scrollIntoView({ block: 'nearest' });
      }}
    >
      <summary>
        <span className="position-title">
          <svg width="14" height="12" viewBox="0 0 14 12" fill="currentColor" aria-hidden="true">
            <path d="M0 8h3v4H0zM5 4h3v8H5zM10 0h3v12h-3z" />
          </svg>
          {position} ranks · {size.toLocaleString('en-US')} base cards
        </span>
        {row(skills[0])}
        <svg className="position-expand" width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M3 6l5 5 5-5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </summary>
      {skills.slice(1).map(row)}
      <small>
        This card at its current level vs level 1 {sport} base cards listing {position} first. All seasons and ties count.
      </small>
    </details>
  );
}

export function ScoutNote({ rc, short = false }: { rc: RatedCard; short?: boolean }) {
  const note = scoutReport(rc);
  return (
    <section className="scout-note">
      <div>
        <strong className="disp">{short ? 'How to play' : note.role}</strong>
        <span>
          {note.codes.map((k) => (
            <i key={k}>
              {k} <b className="num">{rc.attrs[k]}</b>
            </i>
          ))}
        </span>
      </div>
      <p>{note.tip}</p>
      {short && <PositionRanks rc={rc} />}
    </section>
  );
}

/** Re-rate ONLY the two cards being viewed, at the same listed position.
 * Compare owned copies (including levels), with squad members at the front. */
export function ComparePlayers({ cc, club }: { cc: ClubCard; club: ClubCard[] }) {
  const [spot, setSpot] = useState(cc.rc.pos);
  const [choice, select] = useState('');
  const [term, search] = useState('');
  const candidates = useMemo(() => {
    const q = term.trim().toLowerCase();
    return club
      .filter(
        (c) =>
          c.uid !== cc.uid &&
          c.rc.line.pos.includes(spot) &&
          (!q || (c.rc.line.name + ' ' + c.rc.line.abbr + ' ' + c.rc.line.season).toLowerCase().includes(q))
      )
      .map(c => ({ c, fit: roleFit(c.rc, spot) }))
      .sort((a, b) => Number(!!b.c.slot) - Number(!!a.c.slot) || b.fit - a.fit || b.c.rc.ovr - a.c.rc.ovr)
      .map(item => item.c)
      .slice(0, 60);
  }, [club, spot, cc.uid, term]);
  const other = candidates.find((c) => c.uid === choice) ?? candidates[0];
  const at = (c: ClubCard) => (c.rc.pos === spot ? c.rc : rateCard(c.rc.line, c.oc.level, spot));
  const left = at(cc),
    right = other && at(other);
  const header = (card: RatedCard) => (
    <span>
      <b className="disp">{matchGrade(card)}</b>
      <strong>{card.line.name}</strong>
      <small>{roleFit(card, spot)} fit · {card.ovr} UT</small>
      <small>
        {card.line.abbr} · {seasonText(card.line)} · {TIER_NAMES[card.tier]}
      </small>
    </span>
  );
  const codes = [...new Set([...left.key.map((k) => k[0]), ...Object.keys(left.attrs)])];
  return (
    <div className="player-compare">
      <label>
        <span className="eyebrow">Compare at</span>
        <select
          value={spot}
          onChange={(e) => {
            setSpot(e.target.value);
            select('');
          }}
        >
          {cc.rc.line.pos.map((p) => (
            <option key={p}>{p}</option>
          ))}
        </select>
        <input
          type="search"
          value={term}
          aria-label="Search comparison players"
          placeholder="Search your club"
          onChange={(e) => search(e.target.value)}
        />
      </label>
      {!right ? (
        <p className="note">
          {term.trim()
            ? 'No matches at ' + spot + '. Try a different player or season.'
            : 'Collect another ' + spot + ' to compare match skills.'}
        </p>
      ) : (
        <>
          <select value={other.uid} aria-label="Comparison player" onChange={(e) => select(e.target.value)}>
            {candidates.map((c) => (
              <option key={c.uid} value={c.uid}>
                {c.slot ? c.slot + ' · ' : ''}
                {c.rc.line.name} · {seasonText(c.rc.line)} · {TIER_NAMES[c.rc.tier]} · Lv {c.oc.level}
              </option>
            ))}
          </select>
          <div className="compare-head">
            {header(left)}
            <i>VS</i>
            {header(right)}
          </div>
          <p className="note">
            Match ratings at {spot} · Levels {cc.oc.level} and {other.oc.level} · Before chemistry
          </p>
          {(roleFit(left, spot) !== matchGrade(left) || roleFit(right, spot) !== matchGrade(right)) &&
            <p className="note">{spot === 'RB'
              ? 'Fit weighs running skills in the one-back offense. The match rating also credits fullback blocking.'
              : 'Fit weighs the skills used at this position. The player keeps all six skills.'}</p>}
          {codes.map((code) => {
            const a = left.attrs[code],
              b = right.attrs[code];
            if (a == null || b == null) return null;
            return (
              <div key={code} className="compare-row">
                <b className={'num' + (a > b ? ' ahead' : '')}>{a}</b>
                <span>{attrName(code, left.line.sport)}</span>
                <b className={'num' + (b > a ? ' ahead' : '')}>{b}</b>
              </div>
            );
          })}
        </>
      )}
    </div>
  );
}

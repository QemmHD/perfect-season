import { MintNumber } from './CardSerial';
// Codex: presentation-only arena entrance for the already-awarded pack. Position/team clues,
// tier-aware impact and an extra GOAT escalation precede the original full-pack reveal.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { duckMusic, packSound, sfx, vibrate } from '../lib/sound';
import { Confetti } from '../ui/common';
import { CountUp, reducedMotion } from '../ui/motion';
import './pack-reveal.css';
import './pack-cinema.css';
import { PackAtmosphere } from './PackAtmosphere';
import { packSequence } from './pack-sequence';
import { GoatCrown, Laurel, Pulse, UtCard, UtCardBack, useCardCover } from './CardArt';
import { weekLabel } from './editions';
import { bigWalkout, walkoutClues } from './walkout';
import { PackArt } from './PackArt';
import { revealOrder, walkoutLevel } from './packs';
import { seasonText } from './pool';
import { TIER_NAMES } from './rate';
import type { Opening, UtView } from './UltimateTeam';

type Phase = 'pack' | 'tear' | 'walkout' | 'reveal';

/** Card width in the reveal grid, by how many there are. */
function gridFor(n: number): { cols: number; w: number } {
  if (n === 1) return { cols: 1, w: 194 };
  if (n === 2) return { cols: 2, w: 143 };
  if (n <= 3) return { cols: n, w: 104 };
  if (n <= 6) return { cols: 3, w: 96 };
  if (n <= 12) return { cols: 4, w: 76 };
  if (n <= 16) return { cols: 4, w: 70 };
  return { cols: 5, w: 60 };
}

export function PackOpening({
  opening,
  preview = false,
  onDone,
  dupes,
  onSellDupes,
}: {
  opening: Opening;
  /** An owner-only visual sample, with no reward or inventory actions. */
  preview?: boolean;
  onDone: (to?: UtView) => void;
  /** Claude: this pack's spare copies in Duplicate Storage, and quick-selling them */
  dupes?: { uids: string[]; coins: number };
  onSellDupes?: (uids: string[]) => void;
}) {
  const [sale, setSale] = useState<{ uids: string[]; coins: number; confirm: () => void } | 'sold' | null>(null);
  const offer = sale === 'sold' ? undefined : sale ?? dupes;
  const modal = useRef<HTMLDivElement>(null);
  const invoker = useRef(document.activeElement instanceof HTMLElement ? document.activeElement : null);
  useLayoutEffect(() => {
    modal.current?.focus({ preventScroll: true });
    return () => { if (invoker.current?.isConnected) invoker.current.focus({ preventScroll: true }); };
  }, []);
  const still = useMemo(reducedMotion, []);
  const order = useMemo(() => revealOrder(opening.cards.map((c) => c.rc)), [opening]);
  const copies = useMemo(() => {
    const remaining = opening.cards.slice();
    return order.map((rc) => {
      const i = remaining.findIndex((c) => c.rc.line.id === rc.line.id);
      return remaining.splice(i, 1)[0];
    });
  }, [opening, order]);
  const starCopy = copies[copies.length - 1];
  const star = order[order.length - 1];
  const special = star?.tier === 'goat' || star?.tier === 'spotlight';
  // Claude: the two content-drop promos get their own walkout flourish
  const promoEdition = star?.tier === 'standout' || star?.tier === 'landmark' ? star.tier : null;
  const level = star ? walkoutLevel(star) : 0;
  // Warm a static photo while the pack is sealed. Never reveal it before the walkout.
  useCardCover(level ? star?.line : undefined);
  const sequence = packSequence(star?.tier, level);
  // Claude wave 2: the big walkout's clue sequence (era → conference/division → franchise → card)
  const clues = star && level >= 2 && bigWalkout(star) ? walkoutClues(star) : null;
  const [division, setDivision] = useState(false);

  useEffect(() => duckMusic(), []);
  const [surge, setSurge] = useState(false);
  const score = useRef<(() => void)[]>([]);
  const silence = () => {
    score.current.forEach((stop) => stop());
    score.current = [];
  };
  // a challenge's reward card has no pack to tear
  const reward = opening.kind === 'reward';
  const [phase, setPhase] = useState<Phase>(reward ? (level ? 'walkout' : 'reveal') : 'pack');
  const [step, setStep] = useState(still ? 4 : 0);
  const [flipped, setFlipped] = useState(still ? order.length : 0);
  const timers = useRef<number[]>([]);
  const walkoutSkipped = useRef(false);
  const later = (ms: number, f: () => void) => timers.current.push(window.setTimeout(f, ms));
  useEffect(
    () => () => {
      timers.current.forEach(clearTimeout);
      silence();
    },
    [],
  );

  const tear = () => {
    if (phase !== 'pack') return;
    sfx.whoosh();
    if (!still) score.current.push(packSound('charge', level >= 3));
    vibrate(20);
    setPhase('tear');
    later(still ? 0 : sequence.tear, () => setPhase(level ? 'walkout' : 'reveal'));
  };

  // The card is already awarded. This timeline only stages its reveal.
  const pace = level === 4 ? 1.5 : level >= 3 ? 1.25 : level === 2 ? 1 : 0.7;
  useEffect(() => {
    if (phase !== 'walkout' || still || walkoutSkipped.current) return;
    sfx.heartbeat();
    later(sequence.position, () => {
      setStep(1);
      sfx.stamp();
    });
    if (clues)
      later(Math.round((sequence.position + sequence.team) / 2), () => {
        setDivision(true);
        sfx.stamp();
      });
    later(sequence.team, () => {
      setStep(2);
      sfx.stamp();
    });
    if (sequence.surge !== null)
      later(sequence.surge, () => {
        setSurge(true);
        score.current.push(packSound('surge', true));
        vibrate([24, 80, 40]);
      });
    later(sequence.player, () => {
      setStep(3);
      silence();
      score.current.push(packSound('reveal', level >= 3));
      vibrate(level >= 3 ? [30, 60, 55] : 22);
    });
    later(sequence.settled, () => setStep(4));
  }, [phase]);

  // the reveal: one card at a time
  useEffect(() => {
    if (phase !== 'reveal' || still || flipped >= order.length) return;
    const t = window.setTimeout(
      () => {
        const c = order[flipped];
        if (c.tier === 'bronze' || c.tier === 'silver') sfx.tick();
        else sfx.select();
        setFlipped((n) => n + 1);
      },
      flipped === 0 ? 260 : order.length > 12 ? 90 : 170,
    );
    return () => clearTimeout(t);
  }, [phase, flipped]);

  const skip = () => {
    silence();
    if (phase !== 'reveal') walkoutSkipped.current = true;
    timers.current.forEach(clearTimeout);
    timers.current = [];
    if (phase === 'pack' || phase === 'tear') {
      walkoutSkipped.current = true;
      setPhase(level ? 'walkout' : 'reveal');
      if (level) setStep(4);
    } else if (phase === 'walkout') {
      if (step < 4) setStep(4);
      else setPhase('reveal');
    } else setFlipped(order.length);
  };

  const g = gridFor(order.length);
  // Keep the full preview visible on narrow phones, including the NFL's 16 slots.
  if (preview && typeof window !== 'undefined') {
    g.w = Math.min(g.w, Math.max(36, Math.floor((window.innerWidth - 40 - 10 * (g.cols - 1)) / g.cols)));
  }
  const done = phase === 'reveal' && flipped >= order.length;
  // A keyboard or switch user can activate a button that disappears with
  // the previous stage. Keep Escape and Tab inside this dialog afterwards.
  useLayoutEffect(() => {
    if (document.activeElement === document.body)
      modal.current?.focus({ preventScroll: true });
  }, [phase, step, done]);
  const golds = order.filter((c) => c.tier !== 'bronze' && c.tier !== 'silver').length;
  const l = star?.line;
  const packLabel = opening.title.replace(/ Pack$/, '').toUpperCase();

  return (
    <div
      className={
        'ut-open-screen ut-cinema' +
        (surge ? ' is-surge' : '') +
        (special ? ' ut-rare-reveal edition-' + star.tier : '') +
        (promoEdition ? ' ut-promo-reveal edition-' + promoEdition : '') +
        (clues && phase === 'walkout' ? ' ut-clued ' + clues.stage : '') +
        (walkoutSkipped.current ? ' is-skipped' : '') +
        ' ph-' +
        phase +
        (phase === 'walkout' ? ' wl-' + level + ' st-' + step + ' t-' + star.tier : '')
      }
      style={{ '--c1': l?.c1 ?? '#19e3c9', '--c2': l?.c2 ?? '#f5b83d', '--tear-ms': sequence.tear + 'ms' } as React.CSSProperties}
      role="dialog"
      ref={modal}
      tabIndex={-1}
      aria-modal="true"
      aria-label={(preview ? 'Preview ' : 'Opening ') + opening.title}
      onKeyDown={event => {
        if (event.key === 'Escape') { event.preventDefault(); if (done) onDone(); else skip(); }
        if (event.key !== 'Tab') return;
        const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled),a[href],[tabindex="0"]')).filter(el => el.getClientRects().length > 0);
        const first = buttons[0], last = buttons[buttons.length - 1];
        if (!first) { event.preventDefault(); return; }
        if (!event.currentTarget.contains(document.activeElement) || document.activeElement === event.currentTarget || (event.shiftKey ? document.activeElement === first : document.activeElement === last)) {
          event.preventDefault(); (event.shiftKey ? last : first).focus();
        }
      }}
      onClick={() => {
        if (phase === 'pack') tear();
        else if (phase === 'walkout' && step >= 4) {
          silence();
          setPhase('reveal');
        }
      }}
    >
      {phase !== 'reveal' && (
        <div className="arena-portal" aria-hidden="true">
          <div className="arena-tunnel" />
          <div className="arena-ribbon left" />
          <div className="arena-ribbon right" />
        </div>
      )}
      {!still && !walkoutSkipped.current && phase !== 'reveal' && (
        <PackAtmosphere phase={phase} step={step} surge={surge} goat={star?.tier === 'goat'} premium={level >= 3} seed={opening.id} />
      )}
      {phase !== 'reveal' && (
        <div className="ut-cinema-brand" aria-hidden="true">
          <i />
          <span>
            {preview ? 'TEST' : 'PERFECT'}
            <br />
            <b>{preview ? 'PREVIEW' : 'SEASON'}</b>
          </span>
        </div>
      )}
      {phase === 'walkout' && step === 0 && (
        <div className="ut-cinema-doors" aria-hidden="true">
          <i />
          <i />
        </div>
      )}
      {(phase === 'pack' || phase === 'tear') && (
        <div className="ut-tear">
          <span className="ut-tear-glow" aria-hidden="true" />
          <span className={'ut-tear-pack' + (phase === 'tear' ? ' torn' : '')}>
            {/* the same pack twice, cut along the tear: the top flies off, the bottom drops away */}
            <span className="ut-half top">
              <PackArt kind={opening.kind} label={packLabel} sport={l?.sport ?? 'nba'} />
            </span>
            <span className="ut-half bottom">
              <PackArt kind={opening.kind} label={packLabel} sport={l?.sport ?? 'nba'} />
            </span>
            <span className="ut-tear-burst" aria-hidden="true" />
          </span>
          <b className="disp ut-tear-name">{opening.title}</b>
          <span className="ut-cinema-charge" aria-hidden="true">
            <i />
          </span>
          {phase === 'pack' ? (
            <button
              className="ut-tear-hint ut-cinema-open"
              onClick={(e) => {
                e.stopPropagation();
                tear();
              }}
            >
              BREAK THE SEAL <span aria-hidden="true">»</span>
            </button>
          ) : (
            <span className="ut-tear-hint">LIGHTS DOWN. EYES UP.</span>
          )}
        </div>
      )}

      {phase === 'walkout' && star && l && (
        <div className="ut-walk" aria-live="assertive">
          <span className="ut-walk-beams" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <span className="ut-walk-floor" aria-hidden="true" />
          {special && (
            <div className="ut-rare-scenery" aria-hidden="true">
              <i className="ut-rare-orbit outer" />
              <i className="ut-rare-orbit inner" />
              <span className="ut-rare-rail left">
                PERFECT SEASON / {star.tier === 'goat' && (surge || step >= 3) ? 'GREATEST OF ALL TIME' : 'ULTIMATE TEAM'}
              </span>
              <span className="ut-rare-rail right">
                PERFECT SEASON / {star.tier === 'goat' && (surge || step >= 3) ? 'GREATEST OF ALL TIME' : 'ULTIMATE TEAM'}
              </span>
              <span className="ut-rare-scan" />
            </div>
          )}
          {promoEdition === 'standout' && (
            <div className="ut-so-scenery" aria-hidden="true">
              <Pulse className="ut-so-pulse a" />
              <Pulse className="ut-so-pulse b" />
              <span className="ut-so-stamp">{surge || step >= 1 ? 'WEEKLY STANDOUT · ' + (l.week ? weekLabel(l.week) : '') : 'SOMEONE HAD A WEEK'}</span>
            </div>
          )}
          {promoEdition === 'landmark' && (
            <div className="ut-lm-scenery" aria-hidden="true">
              <span className="ut-lm-ticker">
                <i>
                  {Array.from({ length: 6 }, () => (step >= 2 ? (l.landmark ?? 'LANDMARK SEASON') + ' · ' + seasonText(l) + ' · ' : 'FROM THE RECORD BOOKS · ')).join('')}
                </i>
              </span>
              <Laurel className="ut-lm-laurel" />
              <span className="ut-lm-grain" />
            </div>
          )}
          {step < 3 && (
            <div className="ut-cinema-mystery" aria-hidden="true">
              <UtCardBack w={156} />
              <span className="ut-cinema-mystery-caption">PERFECT SEASON</span>
            </div>
          )}
          {star.tier === 'goat' && surge && step < 3 && (
            <div className="ut-cinema-limit" aria-hidden="true">
              <small>THE LIMIT</small>
              <b>99</b>
              <i>SHATTERED</i>
            </div>
          )}
          {special && step < 3 && (
            <div className="ut-rare-prologue">
              {star.tier === 'goat' && surge ? (
                <GoatCrown className="ut-rare-crown" />
              ) : (
                <span className="ut-spotlight-mark" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
              )}
              <span className="eyebrow">{surge ? 'BEYOND 99' : 'THE ARENA IS YOURS'}</span>
            </div>
          )}
          {step >= 1 && step < 3 && !clues && (
            <span className="ut-walk-pos" key="pos">
              <i className="eyebrow">Position</i>
              <b className="disp">{star.pos}</b>
            </span>
          )}
          {step === 1 && clues && (
            <span className="ut-walk-pos ut-walk-era" key="era">
              <i className="eyebrow">Era · {star.pos}</i>
              <b className="disp">{clues.era}</b>
              {division && (
                <span className="ut-walk-conf rise-in">
                  <i>{clues.conference}</i>
                  <b>{clues.division}</b>
                </span>
              )}
            </span>
          )}
          {step === 2 && (
            <span className="ut-walk-team" key="team">
              <i className="ut-walk-badge">{l.abbr}</i>
              <b>{seasonText(l)}</b>
              <small>{l.teamName}</small>
            </span>
          )}
          {step >= 3 && (
            <>
              {special && (
                <span className="ut-rare-edition eyebrow">{star.tier === 'goat' ? 'GREATEST OF ALL TIME' : 'SPOTLIGHT EDITION'}</span>
              )}
              {promoEdition && (
                <span className={'ut-rare-edition eyebrow ut-promo-edition t-' + promoEdition}>
                  {promoEdition === 'standout' ? (l.featured ? 'FEATURED STANDOUT · ' : 'WEEKLY STANDOUT · ') + (l.week ? weekLabel(l.week) : '') : 'LANDMARK SEASON · ' + (l.landmark ?? '')}
                </span>
              )}
              <b className={'disp ut-walk-tier t-' + star.tier}>
                {star.tier === 'gold' ? (level >= 2 ? 'GOLD STAR' : 'GOLD') : TIER_NAMES[star.tier].toUpperCase()}
              </b>
              <span className="ut-walk-card">
                <UtCard rc={star} mint={preview ? undefined : starCopy?.mint} numbered={!preview} w={190} attrs pose="stand" tilt={step >= 4} />
              </span>
              <span className="ut-walk-ovr">
                <b className="disp num">
                  <CountUp value={star.ovr} from={still || walkoutSkipped.current ? star.ovr : 40} ms={1100 * pace} />
                </b>
                <span>
                  <strong>{l.name}</strong>
                  <small>
                    {star.pos} · {seasonText(l)} {l.teamName}
                  </small>
                </span>
              </span>
              {special && !preview && opening.mint && (
                <div className="ut-rare-number">
                  <span className="eyebrow">YOUR REGISTERED COPY</span>
                  <strong className="disp num">
                    {starCopy?.mint ? (
                      <MintNumber mint={starCopy.mint} cardId={star.line.id} sport={star.line.sport} />
                    ) : (
                      <>
                        {opening.mint.serial}
                        <i> / {opening.mint.total}</i>
                      </>
                    )}
                  </strong>
                  <small>Live copies in circulation. Your issue number stays yours.</small>
                </div>
              )}
              {level >= 2 && !still && !walkoutSkipped.current && (
                <Confetti
                  density={level === 4 ? 0.8 : 0.45}
                  colors={
                    special
                      ? star.tier === 'goat'
                        ? ['#f5d88d', '#fff2c7', '#19e3c9']
                        : ['#19e3c9', '#b79aea', '#f5d88d']
                      : [l.c1, l.c2, '#ffffff', '#FFD36B']
                  }
                />
              )}
            </>
          )}
          {step >= 4 && (
            <button
              className="ut-tear-hint ut-cinema-next"
              onClick={(e) => {
                e.stopPropagation();
                silence();
                setPhase('reveal');
              }}
            >
              TAP TO CONTINUE <span aria-hidden="true">→</span>
            </button>
          )}
        </div>
      )}

      {phase === 'reveal' && (
        <div className="ut-reveal">
          <span className="eyebrow">{preview && 'PREVIEW · '}{opening.title}</span>
          <h2 className="disp">
            {!done
              ? 'Opening…'
              : star?.tier === 'goat'
                ? 'Greatest of all time.'
                : star?.tier === 'spotlight'
                  ? 'In the Spotlight!'
                  : star?.tier === 'legend'
                    ? 'A Legend!'
                    : star?.tier === 'landmark'
                      ? 'A Landmark Season!'
                      : star?.tier === 'standout'
                        ? 'A Weekly Standout!'
                    : star?.tier === 'promo'
                      ? 'A Hot Season!'
                      : golds
                        ? golds + (golds === 1 ? ' gold' : ' golds')
                        : order.length + (preview ? ' sample cards' : ' new cards')}
          </h2>
          {preview && <p className="ut-preview-note">Sample only · No cards awarded</p>}
          {done && !preview && opening.mint && (
            <p className="ut-mint-receipt">
              {starCopy?.mint ? (
                <>
                  YOUR COPY <MintNumber mint={starCopy.mint} cardId={star.line.id} sport={star.line.sport} /> · IN CIRCULATION
                </>
              ) : (
                <>
                  YOUR COPY #{opening.mint.serial} · {opening.mint.total} REGISTERED WORLDWIDE
                </>
              )}
            </p>
          )}
          {done && !preview && !!opening.stored && (
            <p className="ut-storage-receipt">
              {opening.stored} duplicate {opening.stored === 1 ? 'copy was' : 'copies were'} saved to Duplicate Storage.
            </p>
          )}
          <div className="ut-reveal-grid" style={{ gridTemplateColumns: 'repeat(' + g.cols + ', ' + g.w + 'px)' }}>
            {order.map((rc, i) => (
              <span key={rc.line.id + i} className="ut-reveal-cell">
              <span
                className={'ut-flip' + (i < flipped ? ' on t-' + rc.tier : '')}
                style={{ width: g.w, height: Math.round(g.w * 1.4) }}
              >
                <span className="ut-flip-in">
                  <span className="ut-flip-back">
                    <UtCardBack w={g.w} />
                  </span>
                  <span className="ut-flip-front">
                    <UtCard rc={rc} mint={preview ? undefined : copies[i]?.mint} numbered={!preview} w={g.w} />
                  </span>
                </span>
              </span>
              {i < flipped && !!opening.tags?.[copies[i]?.uid]?.length && (
                <span className="ut-helper" style={{ width: g.w }}>
                  {opening.tags[copies[i].uid].slice(0, 2).map((t) => (
                    <i key={t.k} className={'ut-helper-tag h-' + t.k}>
                      {t.text}
                    </i>
                  ))}
                </span>
              )}
              </span>
            ))}
          </div>
          {done && !preview && offer && offer.uids.length > 0 && onSellDupes && (
            <div className="ut-dupes-bar rise-in">
              <span>
                <b className="num">{offer.uids.length}</b> {offer.uids.length === 1 ? 'duplicate' : 'duplicates'} sent to storage
              </span>
              <button
                className={'btn' + (sale ? ' gold' : '')}
                onClick={() => {
                  sfx.click();
                  if (!sale) {
                    setSale({ ...offer, confirm: () => onSellDupes(offer.uids) });
                  } else if (sale !== 'sold') {
                    sale.confirm();
                    setSale('sold');
                  }
                }}
              >
                {sale ? 'CONFIRM +' + offer.coins.toLocaleString('en-US') : 'QUICK SELL DUPES'}
              </button>
            </div>
          )}
          {done && (
            <div className="ut-reveal-btns rise-in">
              {!preview && <button className="btn" onClick={() => (sfx.click(), onDone('club'))}>
                SEE CLUB
              </button>}
              <button className="btn primary" onClick={() => (sfx.click(), onDone())}>
                {preview ? 'BACK TO PACK STUDIO' : 'DONE'}
              </button>
            </div>
          )}
        </div>
      )}

      {!done && phase !== 'pack' && (
        <button
          className="ut-skip"
          onClick={(e) => {
            e.stopPropagation();
            skip();
          }}
        >
          SKIP
        </button>
      )}
    </div>
  );
}

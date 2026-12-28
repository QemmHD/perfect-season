import { cardSkills } from './card-skills';
import { seasonHonors } from './season-honors';
import { kitNumber } from '../game/pixel/uniforms';
import { scoutReport } from './scout-report';
import { UniformView, ScoutNote, ComparePlayers } from './PlayerStudio';
import { matchGrade } from './scouting';
import { cardLook } from '../game/pixel/looks';
import { pickFor } from '../engine/sport';
// A card up close: the big card (tilt it), its six key attributes and all the rest, its abilities,
// the season it stands for, its level, and quick-sell.
import React, { useState } from 'react';
import { TEST_PAGE } from './registry';
import { CardSerial } from './CardSerial';
import { Confirm, Sheet } from '../ui/common';
import { Coin } from '../ui/icons';
import { UtCard } from './CardArt';
import { quickSellValue } from './packs';
import { seasonText } from './pool';
import { ABILITY_HELP, abilityName, attrName, NBA_ATTRS, TIER_NAMES } from './rate';
import { NBA_ROLES, faceWeights, nbaRole } from './card-face';
import { MAX_LEVEL, xpToNext } from './state';
import { cardStatLine as statLine } from './card-stats';
import type { UtSport } from './types';
import type { ClubCard } from './UltimateTeam';

const HONOR: Record<string, string> = {
  ALLDEF1: 'All-Defense 1st', ALLDEF2: 'All-Defense 2nd', OPOY: 'Offensive POY',
  BDOR: 'Ballon d’Or', BOOT: 'Golden Boot', DROY: 'Defensive ROY', OROY: 'Offensive ROY',
  MVP: 'MVP', CLUTCH: 'Clutch POY', ROY: 'Rookie of the Year', SIXTH: 'Sixth Man', HUSTLE: 'Hustle Award', MIP: 'Most Improved',
  ALLNBA1: 'All-NBA 1st',
  ALLNBA2: 'All-NBA 2nd',
  ALLNBA3: 'All-NBA 3rd',
  ALLPRO1: 'All-Pro',
  ALLPRO2: 'All-Pro 2nd',
  PB: 'Pro Bowl',
  DPOY: 'Defensive POY',
  SCORING: 'Scoring title',
};

const height = (ht: number | null) => (ht ? Math.floor(ht / 12) + '′' + (ht % 12) + '″' : '');

function Bar({ v, max = 99 }: { v: number; max?: number }) {
  return (
    <span className={'ut-abar' + (v >= 90 ? ' elite' : v >= 80 ? ' good' : v >= 65 ? '' : ' low')}>
      <i style={{ width: Math.max(4, Math.min(100, (v / max) * 100)) + '%' }} />
    </span>
  );
}

export function CardDetail({ cc, ownedOvr, club, sport, onUse, onSell, onClose, onTrial, openPlayer, clubRecord, developed, locked, onLock, onSquad, onDevelop }: { cc: ClubCard; ownedOvr?: number; onTrial?: () => void; openPlayer?: boolean; club?: ClubCard[]; sport: UtSport; onUse?: () => void; onSell: (quote: ClubCard) => void; onClose: () => void; clubRecord?: { games:number; wins:number }; developed?: boolean; locked?: boolean; onLock?: () => void; /** Claude (UI reorganisation): the action bar's shortcuts */ onSquad?: () => void; onDevelop?: () => void }) {
  const [mode, setMode] = useState<'card' | 'kit' | 'compare'>(openPlayer ? 'kit' : 'card');
  const [breakdown, setBreakdown] = useState(false);
  const [selling, setSelling] = useState<ClubCard | null>(null);
  const { rc, oc } = cc;
  const l = rc.line;
  const honors = seasonHonors(l);
  const value = quickSellValue(rc);
  const cap = rc.tier === 'goat' ? 110 : rc.tier === 'spotlight' ? 105 : 99;
  const keySet = new Set(rc.key.map(([c]) => c));
  const app = cardLook(l).app;
  const side = sport === 'soccer' ? app.foot : app.hand;
  const knownSide = app.src === 'curated' && (sport === 'soccer' ? side : side === 'L');
  const grade = matchGrade(rc);
  const face = breakdown && rc.face ? rc.face : cardSkills(rc);
  const top = [...face].sort((a, b) => b[2] - a[2]).slice(0, 2);
  const facePos = pickFor(sport, { nba: l.pos[0], nfl: rc.pos, soccer: rc.pos });
  const weights = faceWeights(sport, facePos, rc.attrs);
  const role = breakdown && pickFor<() => string | null>(sport, {
    nba: () => NBA_ROLES[nbaRole(facePos, rc.attrs)]?.label,
    nfl: () => null,
    soccer: () => null,
  })();
  const all = pickFor(sport, { nba: () => NBA_ATTRS.map(([c]) => c), nfl: () => Object.keys(rc.attrs), soccer: () => Object.keys(rc.attrs) })();
  const need = xpToNext(oc.level);
  const stats = statLine(l);
  return (
    <>
      <Sheet label={l.name} kind="bottom" panelClass="player-sheet" onClose={onClose}>
        {(close) => (
          <div className="ut-detail">
            <div className="astra-scout player-tabs" role="group" aria-label="Player details">
              <button aria-pressed={mode === 'card'} onClick={() => setMode('card')}>Card</button>
              <button aria-pressed={mode === 'kit'} onClick={() => setMode('kit')}>Player view</button>
              {club && <button aria-pressed={mode === 'compare'} onClick={() => setMode('compare')}>Compare</button>}
            </div>
            <div key={mode} className="scroll-player">
            {mode === 'compare' && club ? <ComparePlayers cc={cc} club={club} /> :
              mode === 'kit' ? <><UniformView rc={rc} /><ScoutNote rc={rc} /></> :
              <>
            <div className="ut-detail-top">
              <span className="ut-detail-card">
                <UtCard rc={rc} w={150} level={oc.level} mint={oc.mint} numbered tilt />
              </span>
              <div className="ut-detail-id">
                <span className={'ut-tiername t-' + rc.tier}>{TIER_NAMES[rc.tier].toUpperCase()}</span>
                <strong>{l.name}</strong>
                <small>
                  {seasonText(l)} {l.teamName}
                </small>
                <small>
                  {l.pos.join(' / ')}
                  {l.num !== null ? ' · #' + kitNumber(l) : ''}
                  {l.ht ? ' · ' + (l.sport === 'soccer' ? l.ht + ' cm' : height(l.ht)) : ''}
                  {l.wt ? ' · ' + l.wt + ' lb' : ''}
                  {knownSide ? ' · ' + (side === 'B' ? 'Both feet' : (side === 'L' ? 'Left' : 'Right') + (sport === 'soccer' ? ' foot' : ' hand')) : ''}
                </small>
                <div className="astra-grade">
                  <b className="disp num">{grade}</b>
                  <span><em>Match rating</em><strong>{role ?? scoutReport(rc).role}</strong></span>
                </div>
                {honors.length > 0 && (
                  <span className="ut-honors">
                    {honors.map((h) => (
                      <i key={h}>{HONOR[h] ?? h}</i>
                    ))}
                  </span>
                )}
                {cc.storage && <span className="ut-detail-slot">In Duplicate Storage · Level {oc.level}</span>}
                {cc.slot && <span className="ut-detail-slot">In your squad · {cc.slot}</span>}
              </div>
            </div>

            {oc.mint && <CardSerial mint={oc.mint} cardId={oc.cardId} sport={sport} />}
            {!oc.mint && !TEST_PAGE && (ownedOvr ?? 0) >= 90 && <p className="note ut-serial-pending">Its serial number is issued the next time you’re online.</p>}
            <ScoutNote rc={rc} short />
            <div className="ut-level">
              <span className="ut-level-pips" aria-hidden="true">
                {Array.from({ length: MAX_LEVEL }, (_, i) => (
                  <i key={i} className={i < oc.level ? 'on' : ''} />
                ))}
              </span>
              <span className="ut-level-txt">
                <b>Level {oc.level}</b>
                {oc.level < MAX_LEVEL ? (
                  <small>
                    {oc.xp}/{need} XP to level {oc.level + 1} (edition cap applies)
                  </small>
                ) : (
                  <small>Max level for this edition</small>
                )}
              </span>
              {oc.level < MAX_LEVEL && (
                <span className="bar">
                  <i style={{ width: Math.round((100 * oc.xp) / need) + '%' }} />
                </span>
              )}
            </div>
            <p className="note ut-xpnote">Play to earn XP. Each level adds 1 to key skills. Levels 3 and 5 also add 1 OVR, up to the edition cap.</p>

            {(clubRecord || developed) && <div className="hq-card-record"><span className="eyebrow">YOUR CLUB STORY</span><b className="num">{clubRecord?.games ?? 0} squad appearances · {clubRecord?.wins ?? 0} wins</b><small>{developed ? 'CLUB HERO · Development program completed' : 'Squad appearances include the bench.'}</small></div>}
            {sport !== 'soccer' ? <div className="astra-scout" role="group" aria-label="Ratings">
              <button type="button" aria-pressed={!breakdown} onClick={() => setBreakdown(false)}>Match skills</button>
              <button type="button" aria-pressed={breakdown} onClick={() => setBreakdown(true)}>UT breakdown</button>
            </div> : <span className="eyebrow">Match skills</span>}
            <p className="note astra-grade-note">{breakdown
              ? rc.ovr + ' UT OVR sets this card’s value for squads and challenges. These scores are relative to UT OVR. Match skills show the exact attributes used on the field.'
              : 'Featured skills before team bonuses. Find level targets under All attributes. ' + (sport === 'soccer' ? '' : 'Match rating uses the season and position on the full skill scale.')}</p>
            <div className="ut-keys">
              {face.map(([c, n, v]) => (
                <span key={c} className={'ut-key' + ((breakdown ? (weights[c] ?? 0) >= 0.15 : top.some(([code]) => code === c)) ? ' main' : '')}>
                  <b className="num">{v}</b>
                  <span>
                    <i>{c}</i>
                    <small>{n}</small>
                  </span>
                  <Bar v={v} max={cap} />
                </span>
              ))}
            </div>

            {rc.abil.length > 0 && (
              <>
                <span className="eyebrow">Abilities</span>
                <div className="ut-abils">
                  {rc.abil.map((a) => (
                    <span key={a} className="ut-abil">
                      <b>{abilityName(a)}</b>
                      {ABILITY_HELP[a] && <small>{ABILITY_HELP[a]}</small>}
                    </span>
                  ))}
                </div>
              </>
            )}

            {stats.length > 0 && (
              <>
                <span className="eyebrow">The {seasonText(l)} season</span>
                <div className="ut-stats">
                  {stats.map(([k, v]) => (
                    <span key={k}>
                      <b className="num">{v}</b>
                      <i>{k}</i>
                    </span>
                  ))}
                </div>
              </>
            )}

            <p className="note">
              {rc.ratingSource ? (
                <>
                  <a href={rc.ratingSource} target="_blank" rel="noreferrer">
                    {rc.line.ratingReference
                      ? /^[A-Za-z]/.test(rc.line.ratingReference.snapshot)
                        ? `${rc.line.ratingReference.snapshot} benchmark`
                        : `${pickFor(rc.line.sport, { nba: '2K', nfl: 'Madden', soccer: '' })} ${rc.line.ratingReference.snapshot} benchmark`
                      : 'Peak 2K reference'}
                  </a>{' '}
                  · Season-calibrated attributes, then edition and level boosts.
                </>
              ) : (
                'Attributes estimated from this season’s statistics, honors and player role.'
              )}
            </p>
            <details className="ut-detail-more">
              <summary>
                <span className="eyebrow">All {all.length} attributes</span>
                <small>Key attributes (they grow with levels) highlighted</small>
              </summary>
              <div className="ut-allattrs">
                {all.map((c) => (
                  <span key={c} className={keySet.has(c) ? 'key' : ''}>
                    <i>{attrName(c, sport)}</i>
                    <b className="num">{rc.attrs[c] ?? '—'}</b>
                    <Bar v={rc.attrs[c] ?? 0} max={cap} />
                  </span>
                ))}
              </div>
            </details>

            {onLock && (
              <button className={'btn ut-lock-btn' + (locked ? ' on' : '')} aria-pressed={!!locked} onClick={onLock}>
                <svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true">
                  <rect x="3" y="7" width="10" height="7" rx="1.5" stroke="currentColor" strokeWidth="1.6" />
                  <path d={locked ? 'M5 7V5a3 3 0 0 1 6 0v2' : 'M5 7V5a3 3 0 0 1 5.8-1'} stroke="currentColor" strokeWidth="1.6" />
                </svg>
                {locked ? 'LOCKED FAVOURITE · TAP TO UNLOCK' : 'LOCK AS FAVOURITE'}
              </button>
            )}
              </>}
            </div>
            {/* A dedicated row keeps actions clear of stats at every WebKit scale. */}
            <div className="btnrow ut-detail-btns">
              <button className="btn ut-detail-close" onClick={() => close()}>
                CLOSE
              </button>
              {mode === 'kit' && onTrial ? (
                <button className="btn primary trial-button" onClick={() => close(onTrial)}>TRY IN CAMP</button>
              ) : onUse ? (
                <button className="btn primary" onClick={() => close(onUse)}>
                  USE IN CLUB
                </button>
              ) : !cc.slot && onSquad ? (
                <button className="btn primary" onClick={() => close(onSquad)}>
                  ADD TO SQUAD
                </button>
              ) : onDevelop && !cc.storage ? (
                <button className="btn primary" onClick={() => close(onDevelop)}>
                  DEVELOP
                </button>
              ) : null}
              <button className="btn danger withicon" disabled={!!locked} onClick={() => setSelling(cc)} aria-label={'QUICK SELL for ' + value.toLocaleString('en-US') + ' coins'}>
                <span>{locked ? 'LOCKED' : 'SELL'}</span>
                <span className="num"><Coin size={13} />{value.toLocaleString('en-US')}</span>
              </button>
            </div>
          </div>
        )}
      </Sheet>
      {selling && !locked && (
        <Confirm
          title="Quick sell?"
          body={
            selling.rc.line.name +
            ' (' +
            seasonText(selling.rc.line) +
            ', ' +
            selling.rc.ovr +
            ' overall' +
            (selling.oc.level > 1 ? ', level ' + selling.oc.level : '') +
            ') goes for ' +
            quickSellValue(selling.rc).toLocaleString('en-US') +
            ' coins.' +
            (selling.slot ? ' He leaves your squad.' : '') +
            ' This can’t be undone.'
          }
          yes={'SELL · ' + quickSellValue(selling.rc).toLocaleString('en-US')}
          no="KEEP"
          tone="gold"
          onYes={() => {
            setSelling(null);
            onClose();
            onSell(selling);
          }}
          onNo={() => setSelling(null)}
        />
      )}
    </>
  );
}

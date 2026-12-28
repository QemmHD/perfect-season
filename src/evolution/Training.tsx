import { DefenseCamp } from './DefenseCamp';
import { defenseDrills, defenseReview, defending, defensiveTips } from './defense-camp';
import { reviewDrill } from './rep-review';
import { progressChanged } from '../lib/save-events';
import { ArrowMark, DrillMark, MedalMark } from './Marks';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { colorsClash } from '../game/uniforms';
import { cardTrial, trialFive, trialFootball } from './card-trial';
import { playId } from '../ut/evolutions';
import type { ClubCard } from '../ut/UltimateTeam';
import { portraitUrl, useCardCover } from '../ut/CardArt';
import { seasonText } from '../ut/pool';
import { matchGrade } from '../ut/scouting';
import { scoutReport } from '../ut/scout-report';
import { offenseOf, defenseOf } from '../game/football2/squad';
import { campSide, campRival } from './camp-roster';
import { pick, SPORT, SPORT_LABEL } from '../engine/sport';

// Astra / Codex. Soccer keeps its lazy boundary even when visiting camp.
import { loadSoccerGame, type SoccerGame } from '../soccer-lazy';
import { SOCCER_DRILLS, soccerReps, soccerTips } from './training';
const SOCCER = pick({ nba: false, nfl: false, soccer: true });
const FOOTBALL = pick({ nba: false, nfl: true, soccer: false });
import { Hoops2, kitsFor, fiveOf } from '../game/hoops2/Hoops2';
import { Football2, fbKitsFor } from '../game/football2/Football2';
import type { Profile } from '../lib/profile';
import { sfx } from '../lib/sound';
import { pixelReady } from '../game/pixel/ready';
import { loadAttrs } from '../game/attrs';
import { matchdayArt } from '../ui/MatchdayArt';
import { Confetti } from '../ui/common';
import { getPool } from '../ut/pool';
import { cardToHooper, cardToFb, lineupOf, fiveOfSquad, offenseOfSquad, defenseOfSquad, pitchCardsOf, type Teams } from '../ut/teams';
import { setSoccerFormation, startersComplete } from '../ut/squad';
import {
  HOOPS_DRILLS,
  FOOTBALL_DRILLS,
  type Attempt,
  type DrillDef,
} from './training';

const attacks = pick({ nba: HOOPS_DRILLS, nfl: FOOTBALL_DRILLS, soccer: SOCCER_DRILLS });
const DRILLS = [...attacks, ...defenseDrills[SPORT]];
const STORE = 'perfect-season:training:' + SPORT;
function bests(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(STORE) ?? '{}');
  } catch {
    return {};
  }
}
export function Training({
  profile,
  onExit,
  autoplay = false,
  fromClub = false,
  useSquad = false,
  startOnDefense = false,
  trial,
}: {
  profile: Profile;
  onExit: () => void;
  autoplay?: boolean;
  fromClub?: boolean;
  useSquad?: boolean;
  startOnDefense?: boolean;
  trial?: ClubCard;
}) {
  const [drill, setDrill] = useState<DrillDef | null>(null),
    [round, setRound] = useState(0),
    [results, setResults] = useState<Attempt[]>([]),
    [pressure, setPressure] = useState(0),
    [owned, setOwned] = useState(useSquad),
    [teams, setTeams] = useState<Teams | null>(null),
    [records, setRecords] = useState(bests),
    [playing, setPlaying] = useState(false),
    [brief, setBrief] = useState(false),
    [loading, setLoading] = useState(false),
    [error, setError] = useState('');
  const alive = useRef(true);
  const attributes = useRef<Awaited<ReturnType<typeof loadAttrs>> | null>(null);
  const [soccer, setSoccer] = useState<SoccerGame | null>(null);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);
  const star = trial?.rc;
  const cover = useCardCover(star?.line);
  const guest = star?.line.pid;
  const plan = star && cardTrial(star);
  const [defensive, setDefensive] = useState(() => plan ? defending(plan.drills[0]) : startOnDefense);
  const available = plan ? plan.drills.map(id => DRILLS.find(d => d.id === id)!) : DRILLS;
  const fronts = available.filter(d => !defending(d.id));
  const backs = available.filter(d => defending(d.id));
  const lineup = useMemo(() => campSide(0.94, guest ? [guest] : []), [guest]);
  const [starters, setStarters] = useState<string[]>([]);
  const rivals = useMemo(() => campRival(pressure, starters.length > 0 ? starters :
    Object.values(lineup).map((p) => p!.pid).concat(guest ? [guest] : [])), [pressure, starters, lineup, guest]);
  const successes = results.filter((r) => r.success).length,
    done = results.length >= 10;
  useEffect(() => {
    if (!done || !playing || !drill) return;
    const next = {
      ...records,
      [drill.id]: Math.max(records[drill.id] ?? 0, successes),
    };
    setRecords(next);
    try {
      localStorage.setItem(STORE, JSON.stringify(next));
      progressChanged();
    } catch {}
    sfx.seriesWin();
  }, [done]);
  const start = async (d: DrillDef, skipBrief = false) => {
    setLoading(true);
    setError('');
    try {
      let t: Teams | null = null;
      let skip: string[] = [];
      // Start loading during the briefing instead of revealing a dark court under a live clock.
      const warm = pixelReady(SPORT);
      if (!SOCCER && defending(d.id)) {
        attributes.current = await loadAttrs();
        if (!alive.current) return;
      } else if (!SOCCER && !star) void loadAttrs();
      if (SOCCER) {
        const game = soccer ?? await loadSoccerGame();
        if (!alive.current) return;
        setSoccer(game);
        setSoccerFormation(profile.ut.formation);
      }
      if (trial && !SOCCER) {
        const attrs=await loadAttrs();
        const {line,pos}=trial.rc;
        const level=trial.oc.level;
        if(FOOTBALL){
          const seed='trial:'+d.id;
          const hero=cardToFb(line,level,pos);
          if (defending(d.id)) {
            const local=trialFootball(offenseOf(rivals,attrs,seed), defenseOf(lineup,attrs,'camp:def'),hero);
            t={defense:local.rivalDefense};
          } else t=trialFootball(offenseOf(lineup,attrs,seed),defenseOf(rivals,attrs,'def:'+seed),hero);
        } else {
          const hero=cardToHooper(line,level,pos);
          t={five:trialFive(fiveOf(lineup,attrs),hero)};
        }
      } else if (owned && !trial) {
        const p = await getPool();
        const cards = Object.fromEntries(
          Object.entries(profile.ut.squad).flatMap(([slot, uid]) => {
            const o = profile.ut.owned.find((c) => c.uid === uid),
              line = o && p.byId.get(playId(profile.ut,o));
            return line ? [[slot, { line, level: o!.level }]] : [];
          })
        );
        const sq = lineupOf(cards);
        if (!startersComplete(SPORT, sq))
          throw new Error(
            'Fill your Ultimate Team starters first, or use the camp squad.'
          );
        skip = Object.values(cards).map((c) => c.line.pid);
        if (SOCCER) t = { soccerCards: { us: pitchCardsOf(cards), them: [] } };
        else if (FOOTBALL) t = defending(d.id) ? { defense: defenseOfSquad(cards,'camp:def') } : { offense: offenseOfSquad(cards, 'camp') };
        else t = fiveOfSquad(cards);
      }
      if (defending(d.id)) await warm;
      if (!alive.current) return;
      setStarters(skip);
      setTeams(t);
      setDrill(d);
      setResults([]);
      setRound((n) => n + 1);
      setBrief(!skipBrief);
      setPlaying(skipBrief);
      sfx.select();
    } catch (e) {
      if (alive.current)
        setError(e instanceof Error ? e.message : 'Couldn’t load your squad.');
    } finally {
      if (alive.current) setLoading(false);
    }
  };
  const attempt = (a: Attempt) =>
    setResults((r) => (r.length < 10 ? [...r, a] : r));
  if (brief && drill) {
    const tips = defending(drill.id) ? defensiveTips(SPORT,drill.id) : SOCCER ? soccerTips(drill.id) : FOOTBALL
      ? drill.id === 'kick'
        ? [
            'Tap KICK on the gold button to start the meter.',
            'Tap as the needle crosses the center.',
            'Each kick moves a little farther out.',
          ]
        : drill.id === 'run'
          ? [
              'Choose your run, then tap SNAP.',
              'Steer toward the gap. Teal means open, orange means closing.',
              'Turn upfield and push past the ring to burst.',
              'JUKE, SPIN and POWER sit on the right.',
            ]
          : [
              'Choose a route concept, then tap SNAP.',
              'Tap a receiver’s name, or drag back and let go.',
              'Read the coverage. Throw before the rush.',
            ]
      : [
          'Use the left stick to move. Push to sprint.',
          drill.id === 'pass'
            ? 'Point the stick at a teammate, then PASS.'
            : 'Hold SHOOT to rise. Let go at the notch.',
          drill.id === 'finish'
            ? 'Attack the rim before you hold SHOOT.'
            : drill.id === 'pass'
              ? 'Make a pass before you score.'
              : 'Match timing to the top of your jump.',
        ];
    return (
      <div className="screen evo-screen camp-results camp-brief">
        <span className="eyebrow">DRILL BRIEFING · 10 REPS</span>
        {star ? <img className="trial-bust" data-studio={cover ? "true" : undefined} src={cover ?? portraitUrl(star.line)} alt="" /> : <div className="camp-medal">
          <DrillMark drill={drill.id} />
        </div>}
        <h1 className="disp">{drill.title}</h1>
        <p>
          {drill.goal} · {star ? star.line.name : owned ? 'Your Ultimate Team' : 'Camp squad'}
        </p>
        <div className="camp-instructions">
          {tips.map((tip, i) => (
            <p key={tip}>
              <b>0{i + 1}</b>
              {tip}
            </p>
          ))}
        </div>
        <button
          className="big gold"
          onClick={() => {
            setBrief(false);
            setPlaying(true);
            sfx.select();
          }}
        >
          LET’S WORK <ArrowMark />
        </button>
        <button className="btn ghost" onClick={() => setBrief(false)}>
          BACK TO CAMP
        </button>
      </div>
    );
  }
  if (playing && drill && !done) {
    // In a trial, lend the selected season's colors to the side wearing the
    // guest. Pick contrasting practice whites or darks for their opponents.
    const home={c1:'#082f38',c2:'#19e3c9'};
    const alternate={c1:'#8e6c32',c2:'#f5b83d'};
    const against=plan?.versus && !defending(drill.id);
    const contrast=star&&colorsClash(star.line.c1,'#f6f6f2') ? home : {c1:'#f6f6f2',c2:'#0b2631'};
    const own=star ? against ? contrast : star.line : home;
    const opp=star ? against ? star.line : contrast : alternate;
    if (defending(drill.id)) return (
      <DefenseCamp key={round} drill={drill} attrs={attributes.current} lineup={lineup} rivals={rivals}
        soccer={soccer} teams={teams} trial={trial} own={own} opp={opp} pressure={pressure} round={round}
        index={results.length} successes={successes} attempt={attempt} leave={()=>setPlaying(false)}
        restart={() => {
          setResults([]);
          setRound(n=>n+1);
        }}/>
    );
    if (SOCCER && soccer) {
      const ourClub = { name: 'Camp', abbr: 'YOU', c1: '#19e3c9', c2: '#082f38' };
      const rivalClub = { name: 'Training', abbr: 'DEF', c1: '#9b7bff', c2: '#5b3fd1' };
      const us = teams?.soccerCards ? soccer.cardSquad(teams.soccerCards.us, ourClub) : soccer.draftSquad(lineup, ourClub);
      // A fixed sparring team for each pressure level. A keeper upgrade on your roster should
      // never strengthen the keeper you face in a finishing drill.
      const them = soccer.draftSquad(rivals, rivalClub);
      const pitchGuest=trial ? soccer.cardPlayer(pitchCardsOf({trial:{line:trial.rc.line,level:trial.oc.level}})[0]) : undefined;
      return <soccer.Soccer2 key={round} us={us} them={them} rivalName="DRILL" rival={null}
        kits={star ? soccer.soccerKits(own,opp) : soccer.soccerKitsFor(null, null)} seed={'camp:' + drill.id + ':' + round}
        attacks={10} deal={soccerReps(drill.id)} defIQ={pressure} shootout={false} practice={{ drill: drill.id, target: drill.target, onAttempt: attempt, pitchGuest }}
        autoplayHook={autoplay} timeScale={autoplay && import.meta.env.DEV ? 5 : 1}
        onProgress={() => {}} onDone={() => {}} quitNote="Return to camp. Your personal best stays."
        onQuit={() => setPlaying(false)} />;
    }
    const common = {
      seed: 'camp:' + drill.id + ':' + round,
      rivalName: 'CAMP',
      rival: null,
      defIQ: pressure,
      autoplayHook: autoplay,
      timeScale: autoplay && import.meta.env.DEV ? 5 : 1,
      onProgress: () => {},
      onDone: () => {},
      practice: { drill: drill.id, target: drill.target, good: successes, onAttempt: attempt,
        attempts:results, guestId:star?.line.id,
        leadId:star && teams?.five?.find(p=>p.pos===star.pos)?.id },
    };
    return (
      <>
        {FOOTBALL ? (
          <Football2
            key={round}
            {...common}
            lineup={teams ? undefined : lineup}
            rivalLineup={rivals}
            offense={teams?.offense}
            rivalDefense={teams?.rivalDefense}
            drives={10}
            ourKit={fbKitsFor(own.c1,own.c2).home}
            theirKit={star ? fbKitsFor(opp.c1,opp.c2).home : fbKitsFor(opp.c1,opp.c2).away}
            field={{
              homeC1: own.c1,
              homeC2: own.c2,
              homeName: star&&!against?star.line.abbr:'TRAIN',
              awayC1: opp.c1,
              awayC2: opp.c2,
              awayName: star&&against?star.line.abbr:'CAMP',
            }}
          />
        ) : (
          <Hoops2
            key={round}
            {...common}
            lineup={teams ? undefined : lineup}
            rivalLineup={rivals}
            five={teams?.five}
            possessions={10}
            ourKit={kitsFor(own.c1,own.c2).home}
            theirKit={star ? kitsFor(opp.c1,opp.c2).home : kitsFor(opp.c1,opp.c2).away}
            court={{ c1: own.c1, c2: own.c2, abbr: star?.line.abbr ?? 'CAMP' }}
          />
        )}
        {createPortal(
          <div className="camp-overlay camp-drill-hud">
            <button
              aria-label="Leave training"
              onClick={() => setPlaying(false)}
            >
              ← CAMP
            </button>
            <span>
              <b>{drill.title}</b>
              <small>
                {results.length}/10 · {successes} successful
              </small>
            </span>
            <button
              aria-label="Restart drill"
              onClick={() => start(drill, true)}
            >
              ↻
            </button>
            {results.length > 0 && (
              <div className="camp-feedback" key={results.length}>
                <b>{results[results.length - 1]!.detail}</b>
                <small>
                  {results[results.length - 1]!.offset !== undefined
                    ? `${Math.abs(results[results.length - 1]!.offset!)} ms ${results[results.length - 1]!.offset! < 0 ? 'early' : 'late'} · ${results[results.length - 1]!.contest}`
                    : results[results.length - 1]!.yards !== undefined
                      ? `${results[results.length - 1]!.yards} yards`
                      : ''}
                </small>
              </div>
            )}
          </div>,
          document.body
        )}
      </>
    );
  }
  if (done && drill && playing) {
    const review=defending(drill.id) ? defenseReview(SPORT,drill.id,results) : reviewDrill(drill.id,results);
    return (
      <div className="screen evo-screen camp-results">
        {star ? <img data-studio={cover ? "true" : undefined} src={cover ?? portraitUrl(star.line)} className="trial-bust" alt={star.line.name} /> : <div className="camp-medal">
          <MedalMark />
        </div>}
        <span className="eyebrow">
          {successes >= drill.target ? 'DRILL CONQUERED' : 'KEEP BUILDING'}
        </span>
        <h1 className="disp">
          {successes >= Math.max(8,drill.target)
            ? 'DIALED IN.'
            : successes >= drill.target
              ? 'GAME READY.'
              : 'ONE MORE REP.'}
        </h1>
        <div className="camp-score disp">
          {successes}
          <small>/10</small>
        </div>
        <p>
          {star ? star.line.name : drill.title} · Drill best {records[drill.id] ?? successes}/10
        </p>
        <div className="camp-attempts">
          {results.map((r, i) => (
            <span key={i} className={r.success ? 'good' : ''}>
              {r.green ? '✦' : r.success ? '✓' : '·'}
            </span>
          ))}
        </div>
        <div className="rep-review">
          <div>
            {review.facts.map(([label,value])=><span key={label}>{label}<b className="num">{value}</b></span>)}
          </div>
          <p>{review.tip}</p>
        </div>
        <button className="big gold" onClick={() => start(drill, true)}>
          RUN IT BACK ↻
        </button>
        <button className="btn ghost" onClick={() => setPlaying(false)}>
          BACK TO CAMP
        </button>
        {successes >= drill.target && <Confetti />}
      </div>
    );
  }
  return (
    <div className="screen evo-screen camp-screen">
      <header className="evo-top">
        <button onClick={onExit} aria-label="Leave Training Camp">
          ← {trial ? 'CARD' : fromClub ? 'CLUB' : 'HOME'}
        </button>
        <span>{trial ? 'CARD TRIAL' : 'TRAINING CAMP'}</span>
        <b>{SPORT_LABEL[SPORT]}</b>
      </header>
      <div className="evo-scroll">
        {star && plan ? <>
          <div className="camp-hero trial-hero matchday-art">
            <img className="matchday-photo" src={matchdayArt[SPORT]} alt="" draggable="false" />
            <img className="trial-player" data-studio={cover ? "true" : undefined} src={cover ?? portraitUrl(star.line)} alt="" draggable="false"/>
            <div className="camp-title">
              <span className="eyebrow">{plan.versus?'PLAY AS OR FACE':'PLAY WITH'} · {star.pos}</span>
              <h1 className={star.line.name.length>16?"disp trial-long":"disp"}>{star.line.name}</h1>
              <p>{star.line.abbr} · {seasonText(star.line)}</p>
              <b className="trial-grade"><em className="disp">{matchGrade(star)}</em> {scoutReport(star).role}</b>
            </div>
          </div>
          <p className="trial-cue">{plan.cue}{(FOOTBALL && star.pos!=='K' && !plan.versus) && ' Follow the white ring.'}</p>
        </> : <div className={'camp-hero matchday-art art-' + SPORT}>
          <img className="matchday-photo" src={matchdayArt[SPORT]} alt="" draggable="false" />
          <div className="camp-title">
            <span className="eyebrow">PRACTICE · 10 REPS</span>
            <h1 className="disp">TRAINING<br /><em>CAMP</em></h1>
            <p>Beat your best. Keep your record.</p>
          </div>
        </div>}
        <div className="camp-controls">
          {!trial && <div>
            <span className="eyebrow">YOUR ROSTER</span>
            <div className="evo-segment">
              <button aria-pressed={!owned} onClick={() => setOwned(false)}>
                CAMP SQUAD
              </button>
              <button aria-pressed={owned} onClick={() => setOwned(true)}>
                MY ULTIMATE TEAM
              </button>
            </div>
          </div>}
          <div>
            <span className="eyebrow">PRACTICE DIFFICULTY</span>
            <div className="evo-segment">
              {['RELAXED', 'GAME DAY', 'INTENSE'].map((v, i) => (
                <button
                  key={v}
                  aria-pressed={pressure === [-0.6, 0, 0.8][i]}
                  onClick={() => setPressure([-0.6, 0, 0.8][i])}
                >
                  {v}
                </button>
              ))}
            </div>
          </div>
        </div>
        {backs.length > 0 && fronts.length > 0 &&
          <div className="camp-modes" role="group" aria-label="Drill type">
            <button aria-pressed={!defensive} onClick={() => setDefensive(false)}>
              {SOCCER ? 'ATTACK' : 'OFFENSE'} <span>{fronts.length}</span>
            </button>
            <button aria-pressed={defensive} onClick={() => setDefensive(true)}>
              DEFENSE <span>{backs.length}</span>
            </button>
          </div>}
        <div className="camp-drills">
          {(defensive ? backs : fronts).map((d, i) => (
            <button
              key={d.id}
              className="camp-drill"
              data-drill={d.id}
              disabled={loading}
              onClick={() => start(d)}
              style={{ '--drill-index': i } as React.CSSProperties}
            >
              <div className="drill-visual" aria-hidden="true">
                <div className={'drill-court ' + pick({ nba: '', nfl: 'football', soccer: 'soccer' })} />
                <b>
                  <DrillMark drill={d.id} />
                </b>
                <span>0{i + 1}</span>
              </div>
              <div className="drill-copy">
                <small className="eyebrow">{d.goal}</small>
                <h2 className="disp">{d.title}</h2>
                <p>{d.subtitle}</p>
                <div>
                  <span>
                    {records[d.id] !== undefined
                      ? 'BEST ' + records[d.id] + '/10'
                      : 'SET YOUR FIRST BEST'}
                  </span>
                  <b>
                    ENTER <ArrowMark />
                  </b>
                </div>
              </div>
            </button>
          ))}
        </div>
        {error && (
          <p className="note err" role="alert">
            {error}
          </p>
        )}
        <p className="camp-footnote">
          {trial ? '10 attempts per drill. Your squad, XP and coins stay the same.' : 'Ten attempts. Unlimited retries. Only stops you play count in defensive drills.'}
        </p>
      </div>
    </div>
  );
}

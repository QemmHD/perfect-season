// Codex (OpenAI): a full-season competition in the existing clubhouse materials.
import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { HQArrow } from './Clubhouse';
import { LEVELS, LEVEL_NAME, type Level } from './battles';
import {
  leagueBoost,
  leagueOpponent,
  leagueOverall,
  leagueRequest,
  leagueSchedule,
  leagueStandings,
  leagueSummary,
  nextLeagueGame,
  seasonGames,
  type LeagueRequest
} from './league';
import { gamePlan, leaderStats, leadersFor, lineStats, squadReport, wonOnPens } from './league-scout';
import { CupTrophy, PixelPlayer } from './play-art';
import { pickFor } from '../engine/sport';
import type { Pool } from './pool';
import type { UtState } from './state';
import './league.css';

// Codex (OpenAI) · the same season route and fixtures in all three sports.
const difficultyGuide: Record<Level,string> = {
  rookie: 'More space to learn the controls and find the open player.',
  pro: 'Balanced matchups, with tougher opponents as you improve.',
  allstar: 'Faster reads and stronger lineups from the start.',
  legend: 'Top difficulty. Expect tighter windows and very little room for error.'
};
const knockout = ['Quarterfinal','Semifinal','Final'];
export function LeagueSeasonView({
  ut,
  pool,
  ready,
  clubOvr,
  onStart,
  onPlay,
  onSquad
}: {
  ut: UtState;
  pool: Pool;
  ready: boolean;
  clubOvr: number;
  onStart: (level: Level) => void;
  onPlay: (req: LeagueRequest) => void;
  onSquad: () => void;
}) {
  const [level, setLevel] = useState<Level>('pro'),
    [creating, setCreating] = useState(false),
    [tab, setTab] = useState('Season'),
    [selected, setSelected] = useState(1),
    [metric, setMetric] = useState(0),
    [showRest, setShowRest] = useState(false),
    [showPast, setShowPast] = useState(false);
  const pageRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    // Claude: `.page` is the element that scrolls here (flex column, overflow-y auto);
    // resetting only `.ut-body` left a new season opened part-way down the page.
    const page = pageRef.current;
    if (page) page.scrollTop = 0;
    const body = page?.closest('.ut-body');
    if (body) body.scrollTop = 0;
  }, [ut.league?.active.id, tab, creating]);
  const s = ut.league?.active,
    standing = useMemo(() => (s ? leagueStandings(s) : []), [s]),
    total = seasonGames(pool.sport),
    soccer = pool.sport === 'soccer',
    hoops = pool.sport === 'nba',
    clubCount = pickFor(pool.sport, { nba: 30, nfl: 32, soccer: 20 }),
    contest = soccer ? 'match' : 'game',
    unit = soccer ? 'matches' : 'games',
    plan = useMemo(() => {
      const pair = s && nextLeagueGame(s);
      if (!s || !pair) return null;
      const rival = s.teams[pair.h === 0 ? pair.a : pair.h];
      return rival ? gamePlan(pool,s,rival) : null;
    }, [pool, s]);
  if (!s || creating)
    return (
      <div ref={pageRef} className="page hq-page league-page">
        <header className="league-banner">
          <div>
            <span className="eyebrow">YOUR SQUAD · SEASON {String((s?.number ?? 0)+1).padStart(2,'0')}</span>
            <h2 className="disp">CHASE THE<br/><em>TITLE.</em></h2>
          </div>
          <CupTrophy kind="open" size={95} />
        </header>
        <div className="league-facts">
          <span>
            <b className="disp num">{total}</b>
            <i>{unit.toUpperCase()}</i>
          </span>
          <span>
            <b className="disp num">{clubCount}</b>
            <i>CLUBS</i>
          </span>
          <span>
            <b className="disp num">8</b>
            <i>QUALIFY</i>
          </span>
        </div>
        <div>
          <span className="eyebrow">STARTING DIFFICULTY</span>
          <div
            className="utb-levels"
            role="radiogroup"
            aria-label="Season difficulty"
          >
            {LEVELS.map((l) => (
              <button
                key={l}
                role="radio"
                aria-checked={l === level}
                className={'utb-level' + (l === level ? ' on' : '')}
                onClick={() => setLevel(l)}
              >
                {LEVEL_NAME[l]}
              </button>
            ))}
          </div>
          <p role="status" className="league-difficulty">{difficultyGuide[level]}</p>
        </div>
        <div className="hq-panel league-how">
          <span className="eyebrow">HOW IT WORKS</span>
          <p>
            {soccer
              ? 'Play every rival home and away. Tied matches go to penalties. Finish in the top eight, then win three knockout matches to lift the trophy.'
              : hoops
                ? 'Finish in the top eight, then win three best-of-seven series for the title.'
                : 'Finish in the top eight, then win three single-elimination games for the title.'}
          </p>
          <p>
            Every {contest} advances the whole league. Opponents gain or lose form from their results.
            Your chosen level stays fixed while the challenge adapts between {unit}.
            Your cards keep their ratings.
          </p>
        </div>
        <div className="ut-cta-bar">
        <button
          className="btn primary"
          onClick={() => {
            if (!ready) {
              onSquad();
              return;
            }
            setCreating(false);
            setTab('Season');
            setSelected(1);
            setMetric(0);
            setShowRest(false);
            setShowPast(false);
            onStart(level);
          }}
        >
          {ready
            ? s
              ? 'START NEXT SEASON'
              : 'START SEASON'
            : 'COMPLETE YOUR SQUAD'}{' '}
          <HQArrow />
        </button>
        {s && (
          <button className="btn" onClick={() => setCreating(false)}>
            BACK TO SEASON RESULTS
          </button>
        )}
        </div>
      </div>
    );
  const team = s.teams[0],
    rank = standing.findIndex((t) => t.id === 0) + 1,
    fixture = nextLeagueGame(s),
    request = leagueRequest(s),
    opponent = request ? leagueOpponent(pool, ut, request) : null,
    done = s.phase === 'complete';
  const results = s.results.filter((g) => g.h === 0 || g.a === 0),
    lastRound = s.results.length
      ? s.results.filter(
          (g) =>
            g.phase === s.results[s.results.length - 1].phase &&
            g.round === s.results[s.results.length - 1].round
        )
      : [];
  const schedule = leagueSchedule(s.sport).map((games, i) => {
    const [h, a] = games.find(([h, a]) => h === 0 || a === 0)!;
    return { h, a, round: i, key: s.id + ':r:' + i + ':' + h + ':' + a };
  });
  const roster = s.teams[selected] ?? s.teams[1],
    summary = leagueSummary(s),
    stats = leaderStats[s.sport],
    stat = stats[metric] ?? stats[0],
    leaders = leadersFor(s, stat),
    completed = Math.min(total, s.round),
    first = showPast ? 0 : Math.max(0, completed - (completed === total ? 10 : 2)),
    through = showRest ? total : Math.min(total, completed + 8),
    playoffs = s.results.filter(g => g.phase === 'playoffs' && (g.h===0 || g.a===0)),
    lastMeet = opponent && results.slice().reverse().find(g =>
      g.a === opponent.team.id || g.h === opponent.team.id),
    score = (g: (typeof results)[number]) =>
      (g.winner === 0 ? 'W ' : 'L ') + (g.h === 0 ? g.hs : g.as) + '–' +
        (g.h === 0 ? g.as : g.hs) + (wonOnPens(s.sport,g) ? ' PEN' : '');
  return (
    <div ref={pageRef} className="page hq-page league-page">
      <div className="league-scorecard">
        <span className="eyebrow">
          CLUB SEASON {String(s.number).padStart(2, '0')} ·{' '}
          {LEVEL_NAME[s.level]}
        </span>
        <div className="league-record">
          <b className="disp num">
            {team.w}
            <i>–</i>
            {team.l}
          </b>
          <span>
            <b className="num">#{rank}</b> OF {s.teams.length}
            <small>
              {done
                ? 'FINAL STANDING'
                : s.phase === 'playoffs'
                  ? 'PLAYOFFS'
                  : 'REGULAR SEASON'}
            </small>
          </span>
        </div>
        <div
          className="hq-progress"
          role="progressbar"
          aria-label="Regular season progress"
          aria-valuenow={s.round}
          aria-valuemin={0}
          aria-valuemax={total}
        >
          <i style={{ width: (s.round / total) * 100 + '%' }} />
        </div>
        <small>
          {s.round} / {total} {unit} ·{' '}
          {done ? (s.champion === 0 ? 'League champions' : 'Season complete')
            : s.phase === 'playoffs' ? knockout[s.playoffRound]
            : rank <= 8 ? 'In the playoff places' : 'Chasing the top eight'}
        </small>
      </div>
      <div
        className="hq-filter league-tabs"
        role="group"
        aria-label="Season sections"
      >
        {['Season', 'Standings', 'Schedule', 'Stats'].map((t) => (
          <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>
            {t}
          </button>
        ))}
      </div>
      {tab === 'Season' && (
        <>
          {done ? (
            <div className="hq-panel league-finale">
              <CupTrophy kind={s.champion === 0 ? "open" : "silver"} size={70} />
              <span className="eyebrow">
                {s.champion === 0
                  ? 'THE TITLE IS YOURS.'
                  : 'A SEASON IN THE BOOKS.'}
              </span>
              <h2 className="disp">
                {s.champion === 0
                  ? 'CHAMPIONS.'
                  : s.teams[s.champion ?? 0].name}
              </h2>
              <p>
                {s.champion === 0
                  ? 'Your club won the championship.'
                  : s.teams[s.champion ?? 0].abbr + ' won the title.'}{' '}
                Your {team.w}–{team.l} record and final standing are saved.
              </p>
              <div className="league-honors">
                {s.champion === 0 && <b>CHAMPION</b>}
                {rank === 1 ? <b>TOP SEED</b> : rank <= 8 ? <b>PLAYOFF CLUB</b> : null}
                {team.w === total && <b>PERFECT RECORD</b>}
              </div>
              <button className="btn primary" onClick={() => setCreating(true)}>
                NEXT SEASON <HQArrow />
              </button>
            </div>
          ) : (
            <div className="hq-panel league-next">
              <span className="eyebrow">
                {s.phase === 'playoffs'
                  ? knockout[s.playoffRound]?.toUpperCase()
                  : (soccer ? 'MATCHDAY ' : 'GAME ') + (s.round + 1) + ' OF ' + total}{' '}
                · {fixture?.h === 0 ? 'HOME' : 'AWAY'}
              </span>
              <h2 className="disp">
                {opponent?.team.name ?? 'Opponent unavailable'}
              </h2>
              {opponent && (
                <>
                  <div className="league-matchup">
                    <span>
                      <b className="disp num">{Math.round(clubOvr)}</b>
                      <small>YOUR OVR</small>
                    </span>
                    <i className="disp">VS</i>
                    <span>
                      <b className="disp num">{opponent.rating.ovr}</b>
                      <small>AI OVR</small>
                    </span>
                  </div>
                  <div className="league-opponent-meta">
                    <span>
                      {opponent.team.w}–{opponent.team.l} RECORD
                    </span>
                    <span
                      className={
                        opponent.team.form >= 0 ? 'league-hot' : 'league-cold'
                      }
                    >
                      {opponent.team.form >= 0.5
                        ? 'HOT FORM'
                        : opponent.team.form <= -0.5
                          ? 'COLD FORM'
                          : 'STEADY FORM'}
                    </span>
                  </div>
                  {s.phase === 'playoffs' && (
                    <p>
                      {hoops ? s.bracket.filter(b=>b.h===0 || b.a===0).map(b=>
                        'Series ' + (b.h===0 ? b.hw : b.aw) + '–' + (b.h===0 ? b.aw : b.hw) +
                        ' · First to four wins').join('') : 'Win or go home'}
                    </p>
                  )}
                </>
              )}
              <button
                className="btn primary"
                disabled={!request || !opponent}
                onClick={() => (ready ? request && onPlay(request) : onSquad())}
              >
                {ready
                  ? 'PLAY ' +
                    (s.phase === 'playoffs'
                      ? (soccer ? knockout[s.playoffRound].toUpperCase() : 'PLAYOFF GAME')
                      : (soccer ? 'MATCH ' : 'GAME ') + (s.round + 1))
                  : 'COMPLETE YOUR SQUAD'}{' '}
                <HQArrow />
              </button>
              <div className="league-actions">
                <button className="hq-text-button" onClick={onSquad}>
                  MY SQUAD <HQArrow />
                </button>
                {opponent && <button className="hq-text-button" onClick={() => {
                  setSelected(opponent.team.id);
                  setTab('Stats');
                }}>
                  SCOUT {opponent.team.abbr} <HQArrow />
                </button>}
              </div>
            </div>
          )}
          {plan && !done && (
            <section className="league-scout" aria-label="Scouting report">
              <div className="league-face">
                <PixelPlayer line={plan.rc.line} />
                <b>{plan.rc.ovr} OVR</b>
              </div>
              <div>
                <span className="eyebrow">WATCH · {plan.label}</span>
                <h3>{plan.player.name}</h3>
                <b>{plan.player.slot} · {plan.value} {plan.skill}</b>
                {lastMeet && <small>Last meeting · {score(lastMeet)}</small>}
                <p>{plan.tip}</p>
              </div>
            </section>
          )}
          <div className="league-summary">
            <span>
              <b className="num">
                {team.w + team.l
                  ? (team.pf / (team.w + team.l)).toFixed(1)
                  : '—'}
              </b>{' '}
              {soccer ? 'GOALS / MATCH' : 'POINTS FOR / GAME'}
            </span>
            <span>
              <b className="num">
                {team.w + team.l
                  ? (team.pa / (team.w + team.l)).toFixed(1)
                  : '—'}
              </b>{' '}
              {soccer ? 'CONCEDED / MATCH' : 'POINTS AGAINST / GAME'}
            </span>
          </div>
          <details className="hq-panel league-explainer">
            <summary>How the league adapts</summary>
            <p>
              Results and scoring margins move the league’s challenge gradually.
              AI players and teams improve or cool down with results.
              Ratings lock before each {contest}. Your cards stay intact.
            </p>
            <p>
              {soccer
                ? 'Wins come first, then goal difference and goals scored. Every tied match goes to penalties. Shootout kicks decide who wins and don’t count as goals.'
                : 'Wins come first, then point differential and points scored. Tied scores use the regular match tiebreak.'}{' '}
              The top eight qualify for this season’s championship bracket.
            </p>
          </details>
          {lastRound.length > 0 ? (
            <details className="hq-panel league-around" open>
              <summary>AROUND THE LEAGUE · LATEST RESULTS</summary>
              {lastRound.map((g) => (
                <div
                  className={
                    'league-result' + (g.h === 0 || g.a === 0 ? ' yours' : '')
                  }
                  key={g.key}
                >
                  <span>{g.h === 0 ? 'YOU' : s.teams[g.h].abbr}</span>
                  <b className="num">
                    {g.hs} – {g.as}
                    {wonOnPens(s.sport,g) && <small className="league-pens">{g.winner === 0 ? 'YOU' : s.teams[g.winner].abbr} ON PENS</small>}
                  </b>
                  <span>{g.a === 0 ? 'YOU' : s.teams[g.a].abbr}</span>
                </div>
              ))}
            </details>
          ) : (
            <div className="hq-panel">
              <p>
                Your first {contest} starts the season. Every club’s results
                and stats will appear here.
              </p>
            </div>
          )}
          {results.length > 0 && (
            <div className="league-form">
              <span className="eyebrow">YOUR LAST FIVE</span>
              {results.slice(-5).map((g) => (
                <i className={g.winner === 0 ? 'win' : 'loss'} key={g.key}>
                  {g.winner === 0 ? 'W' : 'L'}
                </i>
              ))}
            </div>
          )}
          {!!ut.league?.history.length && (
            <div className="hq-panel">
              <h2 className="disp">YOUR SEASON HISTORY</h2>
              {ut.league.history
                .slice()
                .reverse()
                .map((h) => (
                  <div className="league-history" key={h.id}>
                    <b>SEASON {h.number}</b>
                    <span>
                      {h.w}–{h.l} · #{h.rank}
                    </span>
                    <small>
                      {h.title ? 'CHAMPIONS' : h.champion + ' won the title'}
                    </small>
                  </div>
                ))}
            </div>
          )}
        </>
      )}
      {tab === 'Standings' && (
        <>
          <div className="league-table-wrap">
            <table className="league-table">
              <caption>REGULAR SEASON · TOP EIGHT QUALIFY</caption>
              <thead>
                <tr>
                  <th scope="col"># / CLUB</th>
                  <th scope="col">W</th>
                  <th scope="col">L</th>
                  <th scope="col">{soccer ? 'GD' : 'DIFF'}</th>
                  <th scope="col">OVR</th>
                </tr>
              </thead>
              <tbody>
                {standing.map((t, i) => (
                  <tr
                    key={t.id}
                    className={
                      (t.id === 0 ? 'yours ' : '') +
                      (i === 7 ? 'league-cut' : '')
                    }
                  >
                    <th scope="row">
                      <button
                        onClick={() => {
                          if (t.id) {
                            setSelected(t.id);
                            setTab('Stats');
                          }
                        }}
                        disabled={t.id === 0}
                      >
                        <i className="num">{i + 1}</i>{' '}
                        {t.id === 0 ? 'YOUR CLUB' : t.abbr}
                      </button>
                    </th>
                    <td>{t.w}</td>
                    <td>{t.l}</td>
                    <td>
                      {t.pf - t.pa > 0 ? '+' : ''}
                      {t.pf - t.pa}
                    </td>
                    <td>
                      {t.id === 0
                        ? Math.round(clubOvr)
                        : leagueOverall(s, t, pool)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="hq-footnote">
            Tap an AI club to see its roster and player stats. Line marks the
            eight-team playoff cut.
          </p>
        </>
      )}
      {tab === 'Schedule' && (
        <>
          {s.seeds.length > 0 && (
            <div className="hq-panel league-bracket">
              <h3 className="disp">{done ? 'FINAL' : knockout[s.playoffRound]?.toUpperCase()}</h3>
              <p>{hoops ? 'Best of seven · series wins' : 'Single elimination'}</p>
              {s.bracket.map((b) => {
                const played = !hoops && s.results.find(g => g.phase === 'playoffs' &&
                  ((b.h===g.h && b.a===g.a) || (b.a===g.h && b.h===g.a)));
                return (
                  <div className={'league-result' + (!b.h || !b.a ? ' yours' : '')} key={b.h + ':' + b.a}>
                    <span>{b.h ? s.teams[b.h].abbr : 'YOU'}</span>
                    <b className="num">
                      {hoops ? b.hw + ' – ' + b.aw : played ?
                        (played.h===b.h ? played.hs : played.as)+' – '+(played.a===b.a ? played.as : played.hs) : 'VS'}
                      {played && wonOnPens(s.sport,played) && <small className="league-pens">
                        {played.winner ? s.teams[played.winner].abbr : 'YOU'} ON PENS
                      </small>}
                    </b>
                    <span>{b.a ? s.teams[b.a].abbr : 'YOU'}</span>
                  </div>
                );
              })}
              {playoffs.length > 0 && <details>
                <summary>YOUR PLAYOFF RESULTS</summary>
                {playoffs.map(g => (
                  <div className="league-result" key={g.key}>
                    <span>{knockout[g.round]}</span><b>{score(g)}</b><span>{s.teams[g.h || g.a].abbr}</span>
                  </div>
                ))}
              </details>}
            </div>
          )}
          <h2 className="disp">REGULAR SEASON</h2>
          {first > 0 && (
            <button className="btn" onClick={() => setShowPast(true)}>EARLIER RESULTS ({first})</button>
          )}
          {schedule.slice(first, through).map((f) => {
            const g = s.results.find((g) => g.key === f.key),
              opp = s.teams[f.h === 0 ? f.a : f.h];
            return (
              <div
                className={
                  'league-schedule-row' +
                  (f.round === s.round && !done ? ' next' : '')
                }
                key={f.key}
              >
                <span className="num">{f.round + 1}</span>
                <span>
                  <b>
                    {f.h === 0 ? 'vs' : 'at'} {opp.name}
                  </b>
                  <small>{f.h === 0 ? 'HOME' : 'AWAY'}</small>
                </span>
                <b
                  className={
                    g ? (g.winner === 0 ? 'league-hot' : 'league-cold') : 'num'
                  }
                >
                  {g ? score(g) : f.round === s.round ? 'NEXT' : '—'}
                </b>
              </div>
            );
          })}
          {through < total && (
            <button className="btn" onClick={() => setShowRest(true)}>
              REST OF SCHEDULE ({total - through})
            </button>
          )}
        </>
      )}
      {tab === 'Stats' && (
        <>
          <div className="hq-panel league-leaders">
            <h2 className="disp">LEAGUE LEADERS</h2>
            <div role="group" className="league-categories" aria-label="Statistic">
              {stats.map((item,i) => (
                <button type="button" aria-pressed={item === stat} key={item.label} onClick={()=>setMetric(i)}>
                  {item.label}
                </button>
              ))}
            </div>
            <p>{stat.label} · AI {stat.average ? 'per game' : 'totals'} · regular season</p>
            {leaders.length ? (
              leaders.map(({ p, t, value }, i) => (
                <div className="league-player" key={t.id + ':' + p.slot}>
                  <i className="num">{i + 1}</i>
                  <span>
                    <b>{p.name}</b>
                    <small>
                      {t.abbr} · {p.slot} · {p.stats.games} GP
                    </small>
                  </span>
                  <b className="num">{stat.average ? value.toFixed(1) : value} {stat.unit}</b>
                </div>
              ))
            ) : (
              <p>{s.round ? 'No results in this category yet.' : 'Play your first ' + contest + ' to start the race.'}</p>
            )}
          </div>
          <label className="league-select">
            <span className="eyebrow">SCOUT A CLUB</span>
            <select
              value={roster.id}
              onChange={(e) => setSelected(Number(e.target.value))}
            >
              {s.teams.slice(1).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          <div className="hq-panel">
            <h2 className="disp">{roster.name}</h2>
            <p>
              {roster.w}–{roster.l} · {roster.pf} {soccer ? 'GF' : 'PF'} / {roster.pa} {soccer ? 'GA' : 'PA'} ·{' '}
              {leagueOverall(s, roster, pool)} OVR
            </p>
            {roster.formation && <p>{roster.formation} · STARTING XI</p>}
            {squadReport(pool,s,roster).map(({player:p,rc}) => {
              return (
                <div className="league-player" key={p.slot}>
                  <span className="league-pos">{p.slot}</span>
                  <span>
                    <b>{p.name}</b>
                    <small>
                      {lineStats(s.sport,p)} · {p.stats.games} GP
                    </small>
                  </span>
                  <span className="league-player-ovr">
                    <b className="num">{rc.ovr}</b>
                    <small
                      className={
                        rc.ovr >= p.base ? 'league-hot' : 'league-cold'
                      }
                    >
                      {rc.ovr > p.base ? '+' : ''}
                      {rc.ovr - p.base}
                    </small>
                  </span>
                </div>
              );
            })}
          </div>
        </>
      )}
      <p className="hq-footnote">
        Your played matches earn the usual coins, card XP and Season Points
        within the usual daily limits. AI-only games pay no rewards.{' '}
        {done
          ? 'Final place #' + summary.rank + '.'
          : 'Your season saves automatically.'}
      </p>
    </div>
  );
}

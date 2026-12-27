// A head to head played out: after the draft each side plays its own offense against the other's
// defense, on its own phone, at the same time. Your progress goes to the other phone over the
// match channel. In solo Ultimate Team you can also defend every opposing attack in sequence.
// A coach can finish defense. Soccer breaks ties on penalties.
import { defenseDifficulty, hoopsDefense, rivalHoopsDefense } from './difficulty';
import React, { type ForwardedRef, forwardRef, useEffect, useLayoutEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { pick, SPORT } from '../engine/sport';
import { loadPrefs } from './hud/prefs';
import { footballStop } from './football2/stop';
import { hoopsStop } from './hoops2/stop';
import { DefenseTurn } from './stops/DefenseTurn';
import { advanceStop, canDefend, coachFrom, emptyStops, stopPoints, type HandOff, type Turn } from './stops/series';
import { loadSoccerGame, type SoccerGame } from '../soccer-lazy';
import type { Squad } from './soccer2/types';
import type { CardForPitch } from './soccer2/arcade';
import type { BotLevel, Lineup, Player } from '../engine/types';
import { sfx } from '../lib/sound';
import { type Attrs, loadAttrs } from './attrs';
import { aiDrives2, aiDrivesOf, Football2 } from './football2/Football2';
import { awarded, canForfeit, forfeitedBy, type RivalLive, settleInputs, wireOf } from './progress';
import { WaitLine } from './Wait';
import { DRIVES } from './football2/drive';
import { offenseOf } from './football2/squad';
import { POSSESSIONS } from './hoops2/game';
import { aiPossessions2, aiPossessionsOf, fiveOf, Hoops2 } from './hoops2/Hoops2';
import { aiPossessionsLater } from './hoops2/autopilot';
import type { Defense, Offense } from './football2/types';
import type { Hooper } from './hoops2/types';
import { type BasketballKit, type FootballKit, type Kits, kitsFor } from './uniforms';

import type { Progress } from './progress';

export type { Progress };

/** Claude 2026-11-01: soccer is the third sport (its engine loads when it's played: soccer-lazy.ts). */
const SOCCER = pick({ nba: false, nfl: false, soccer: true });
const FOOTBALL = pick({ nba: false, nfl: true, soccer: false });
/** what each way a drive, possession or attack can end is worth, and the ones the wire may carry */
const POINTS: Record<string, number> = pick<Record<string, number>>({
  nba: { '2': 2, '3': 3, A: 3, X: 0, TO: 0 },
  nfl: { TD: 7, FG: 3, MISS: 0, INT: 0, DOWNS: 0, PUNT: 0, FUM: 0, SAF: 0, TIME: 0 },
  // soccer: a goal, or saved, wide, blocked, lost, offside, time (soccer2/match.ts); 'FF' a forfeited attack (soccer-2)
  soccer: { G: 1, S: 0, W: 0, B: 0, L: 0, O: 0, T: 0, FF: 0 },
});
/** drives, possessions or attacks each (soccer: six and one in stoppage time) */
const TOTAL = pick({ nba: POSSESSIONS, nfl: DRIVES, soccer: 7 });
const UNIT = pick({ nba: 'possession', nfl: 'drive', soccer: 'attack' });

/** A level soccer match's penalties: the shootout's score, yours first, and who won it. */
export interface Pens {
  us: number;
  them: number;
  won: boolean;
}

/** a way a drive can end (and not something else off the wire, like "toString") */
const owns = (e: string) => Object.prototype.hasOwnProperty.call(POINTS, e);

/** points scored in the first `n` drives or possessions */
function pointsThrough(p: Progress, n: number) {
  return p.ends.slice(0, n).reduce((a, e) => a + (owns(e) ? POINTS[e] : 0), 0);
}

/** A game the AI finished from drive `k` on: the drives played up to there, then the AI's. */
function finishedFrom(played: Progress, k: number, sim: Progress): Progress {
  const ends = played.ends.slice(0, k).concat(sim.ends.slice(k)).slice(0, TOTAL);
  return { score: pointsThrough({ ...sim, ends }, TOTAL), drive: TOTAL, done: true, ends, plays: played.plays };
}

/** How sharp the AI plays its drives, by its level. */
export const AI_SKILL: Record<BotLevel, number> = { rookie: 0.45, pro: 0.68, legend: 0.88 };

/** the other phone silent this long (after the match channel calls it gone): the AI finishes for it */
const GONE_MS = 25000;
/** you're done and the other phone is connected but hasn't run a play in this long: the AI finishes for it */
const STALL_MS = 60000;

export function arcadeAvailable(): boolean {
  return true;
}

/**
 * Both sides' teams, built already (Ultimate Team squads) instead of drafted lineups: basketball's
 * fives (and benches), football's offenses and defenses.
 */
export interface ArcadeTeams {
  five?: Hooper[];
  bench?: Hooper[];
  rivalFive?: Hooper[];
  rivalBench?: Hooper[];
  offense?: Offense;
  defense?: Defense;
  rivalOffense?: Offense;
  rivalDefense?: Defense;
  /** soccer: both elevens (Ultimate Team squads), or their cards (built into elevens once the engine loads) */
  soccer?: { us: Squad; them: Squad };
  soccerCards?: { us: CardForPitch[]; them: CardForPitch[] };
}

/**
 * The held arena (plan §4.8, V2 D.1; nba-3): with `hold`, a finished match stays mounted under the
 * host's result sheet and `rematch()` plays the next one in the same arena: a new seed (and, if
 * given, a new rival), the same renderer, behind the opponent's curtain. Offline only.
 */
export interface ArcadeRematch {
  seed?: string;
  /** the next rival's name, and their team (drafted lineup or built squads) */
  rival?: string;
  them?: { lineup?: Lineup; teams?: ArcadeTeams };
}
export interface ArcadeHandle {
  rematch(next?: ArcadeRematch): void;
}

export const Arcade = forwardRef(function Arcade({
  lineup,
  rivalLineup: firstRivalLineup,
  teams: firstTeams,
  rivalName: firstRivalName,
  seed: firstSeed,
  online,
  botLevel,
  aiSkill,
  aiDefense,
  rivalLive: wire,
  rivalGone,
  tookMe,
  autoplay,
  twoWay = false,
  manualOnly = false,
  kits,
  soccerFavs,
  host = true,
  hold = false,
  onProgress,
  onTakeover,
  onFinish,
  onQuit,
  quitText,
  feedback,
  onFeedback,
}: {
  /** the two drafted lineups; or `teams`, built already */
  lineup?: Lineup;
  rivalLineup?: Lineup;
  teams?: ArcadeTeams;
  rivalName: string;
  seed: string;
  online: boolean;
  botLevel: BotLevel;
  /** against the AI: how sharp it plays (0-1), in place of its level's */
  aiSkill?: number;
  /** against the AI: how well its defense plays beyond its ratings (Squad Battles' difficulty; 0 standard) */
  aiDefense?: number;
  /** online: the other phone's progress, as last heard (from the wire: checked here) */
  rivalLive: { score: number; drive: number; done: boolean; ends: string[]; plays?: number } | null;
  /** online: the other phone has gone quiet (or left) */
  rivalGone: boolean;
  /** online: the other phone gave up on this one and let the AI finish its drives from this one on */
  tookMe: number | null;
  autoplay?: boolean;
  /** Solo challenges can require an actual played match instead of the instant sim. */
  manualOnly?: boolean;
  /** Offer playable defense for solo Ultimate Team. Other hosts and online keep their own rules. */
  twoWay?: boolean;
  /** what each side wears, and the court or the end zones */
  kits?: Kits;
  /** soccer: each side's favorite club (their colors are the kits) */
  soccerFavs?: { mine: string | null; theirs: string | null };
  /** online: this phone is the match's host (a level soccer match's agreed penalties start with the host) */
  host?: boolean;
  /** the held arena: report the result at the whistle and stay mounted for `rematch()` (offline) */
  hold?: boolean;
  onProgress: (p: Progress) => void;
  /** this phone let the AI finish the rival's drives from drive `k` on: tell the other phone */
  onTakeover: (k: number) => void;
  /** `pens`: soccer, a level match settled on penalties; `forfeit`: who forfeited ('us': this phone quit or forfeited, a loss whatever the score) */
  onFinish: (us: Progress, them: Progress, how: 'played' | 'sim', took: { them: boolean; us: boolean }, pens?: Pens, forfeit?: 'us' | 'them') => void;
  /** a solo match quit from the pause sheet (ut contract B / nfl C4), with what was played and the AI's: the host decides what leaving means */
  onQuit?: (us: Progress, them: Progress) => void;
  quitText?: string;
  /** the pause menu's sound and haptics switches (football so far) */
  feedback?: { sound: boolean; haptics: boolean };
  onFeedback?: (key: 'sound' | 'haptics', on: boolean) => void;
}, ref: ForwardedRef<ArcadeHandle>) {
  const defenseIQ = defenseDifficulty(online, botLevel, aiDefense);
  const rivalIQ = rivalHoopsDefense(online, defenseIQ);
  const hoopsIQ = hoopsDefense(online, defenseIQ);
  // the match being played: the first, or a rematch in the held arena (its seed and rival)
  const [round, setRound] = useState({ n: 0, at: 0, seed: firstSeed, rivalName: firstRivalName, rivalLineup: firstRivalLineup, teams: firstTeams });
  // the first match follows the host's props as before; a rematch plays what rematch() was given
  const seed = round.n ? round.seed : firstSeed;
  const rivalName = round.n ? round.rivalName : firstRivalName;
  const rivalLineup = round.n ? round.rivalLineup : firstRivalLineup;
  const teams = round.n ? round.teams : firstTeams;
  const [stage, setStage] = useState<'kickoff' | 'play'>(autoplay || manualOnly ? 'play' : 'kickoff');
  const [mine, setMine] = useState<Progress | null>(null);
  const [attrs, setAttrs] = useState<((p: Player) => Attrs | null) | null>(null);
  // soccer: the engine, loaded on first use; its elevens (Ultimate Team's, or from the drafts)
  const [sg, setSg] = useState<SoccerGame | null>(null);
  const [loadErr, setLoadErr] = useState<{ e: unknown } | null>(null); // shell-4: a match file that can't download shows the recovery screen (src/shell/Recovery.tsx)
  useEffect(() => {
    let live = true;
    if (SOCCER)
      loadSoccerGame().then((m) => {
        if (!live) return;
        setSg(m);
        // soccer plays from the lines themselves: no attribute file to wait for
        setAttrs(() => () => null);
      }).catch((e) => live && setLoadErr({ e }));
    // Both teams arrive rated in Ultimate Team. Draft data is only needed
    // when at least one side is built here, e.g. an offline Draft opponent.
    else if (!FOOTBALL && teams?.five && teams.rivalFive) setAttrs(() => () => null);
    else if (FOOTBALL && teams?.offense && teams.rivalDefense && teams.rivalOffense && teams.defense) setAttrs(() => () => null);
    else loadAttrs(true).then((f) => live && setAttrs(() => f)).catch((e) => live && setLoadErr({ e }));
    return () => {
      live = false;
    };
  }, []);
  if (loadErr) throw loadErr.e;
  const squads = useMemo(() => {
    if (!sg) return null;
    if (teams?.soccer) return teams.soccer;
    if (teams?.soccerCards) return { us: sg.cardSquad(teams.soccerCards.us, { name: 'You', abbr: 'YOU', c1: '#19E3C9', c2: '#0B2631' }), them: sg.cardSquad(teams.soccerCards.them, { name: rivalName, abbr: rivalName.slice(0, 3).toUpperCase(), c1: '#9B7BFF', c2: '#5B3FD1' }) };
    return { us: sg.draftSquad(lineup!, { name: 'You', abbr: 'YOU', c1: '#19E3C9', c2: '#0B2631' }), them: sg.draftSquad(rivalLineup!, { name: rivalName, abbr: rivalName.slice(0, 3).toUpperCase(), c1: '#9B7BFF', c2: '#5B3FD1' }) };
  }, [sg]);
  // the rival as the wire has it, its score counted here from its drive ends (never taken on trust)
  const rivalLive: Progress | null = useMemo(() => {
    if (!wire) return null;
    const ends = wire.ends.filter((e) => owns(e)).slice(0, TOTAL);
    return { score: pointsThrough({ score: 0, drive: 0, done: false, ends }, TOTAL), drive: ends.length, done: wire.done && ends.length >= TOTAL, ends, plays: wire.plays ?? 0 };
  }, [wire?.done, wire?.plays, wire?.ends.join()]);
  // one side's offense played by the autopilot against the other's defense: the rival's (`rival`), or yours
  const aiPlay = (rival: boolean, s: string, skill: number, a: (p: Player) => Attrs | null): Progress => {
    if (SOCCER) {
      const q = squads!;
      return rival ? sg!.aiProgressFor(q.them, q.us, s, skill, defenseIQ, { rival, online }) : sg!.aiProgressFor(q.us, q.them, s, skill, defenseIQ, { rival, online });
    }
    if (teams) {
      const t = teams;
      if (FOOTBALL) return rival ? aiDrivesOf(t.rivalOffense!, t.defense!, s, skill, DRIVES, defenseIQ) : aiDrivesOf(t.offense!, t.rivalDefense!, s, skill, DRIVES, defenseIQ);
      return rival ? aiPossessionsOf(t.rivalFive!, t.five!, s, skill, POSSESSIONS, t.rivalBench, rivalIQ) : aiPossessionsOf(t.five!, t.rivalFive!, s, skill, POSSESSIONS, t.bench, hoopsIQ);
    }
    const [off, def] = rival ? [rivalLineup!, lineup!] : [lineup!, rivalLineup!];
    return FOOTBALL ? aiDrives2(off, def, s, skill, a, DRIVES, defenseIQ) : aiPossessions2(off, def, s, skill, a, POSSESSIONS, rival ? rivalIQ : hoopsIQ);
  };
  const firstAi = useMemo(() => (!online && attrs ? aiPlay(true, firstSeed, aiSkill ?? AI_SKILL[botLevel], attrs) : null), [attrs]);
  // a rematch's AI side is worked out just after its curtain is up, so the curtain shows at once
  const [laterAi, setLaterAi] = useState<{ n: number; p: Progress } | null>(null);
  useEffect(() => {
    if (round.n === 0 || online || !attrs) return;
    const skill = aiSkill ?? AI_SKILL[botLevel];
    const n = round.n;
    // basketball: a possession per task, so the curtain and the tip-off never wait on it
    if (!FOOTBALL && !SOCCER) {
      const [off, def, sub] = teams ? [teams.rivalFive!, teams.five!, teams.rivalBench ?? []] : [fiveOf(rivalLineup!, attrs), fiveOf(lineup!, attrs), []];
      return aiPossessionsLater(off, def, seed, skill, POSSESSIONS, sub, rivalIQ, (p) => setLaterAi({ n, p }));
    }
    const t = window.setTimeout(() => setLaterAi({ n, p: aiPlay(true, seed, skill, attrs) }), 30);
    return () => clearTimeout(t);
  }, [round.n, attrs]);
  // Codex (OpenAI) · the coach remains on the original seeded schedule. Only
  // outcomes actually defended in a solo game supersede that schedule.
  const baseAi = round.n === 0 ? firstAi : laterAi?.n === round.n ? laterAi.p : null;
  const [interactive, setInteractive] = useState(() =>
    twoWay && !!firstTeams && !hold && !online && !autoplay && !loadPrefs().autoDefend?.[SPORT]);
  const [defended, setDefended] = useState(emptyStops);
  const [coached, setCoached] = useState<Progress | null>(null);
  const [turn, setTurn] = useState<Turn | null>(null);
  const series = useRef({});
  const busy = useRef(false);
  const continuation = useRef<(() => void) | null>(null);
  const ai = interactive ? defended : coached ?? baseAi;
  // The attack can finish while its last replay and the final defense are pending.
  // Never allow that partial result to settle a league fixture or start a shootout.
  const settledAi = interactive && (!defended.done || turn) ? null : ai;

  // Online, the AI can finish the other side's drives: when that phone goes quiet, or when you're
  // done and it stops playing. Both phones work it out the same way (same seed, same drives played
  // up to there), so they agree on the score: the phone that gives up says from which drive on.
  const [takeover, setTakeover] = useState<Progress | null>(null);
  const goneSince = useRef<number | null>(null);
  const [doneAt, setDoneAt] = useState<number | null>(null);
  const [lastMove, setLastMove] = useState(() => Date.now());
  useEffect(() => setLastMove(Date.now()), [rivalLive?.plays, rivalLive?.drive]);
  useEffect(() => {
    if (mine?.done && doneAt === null) setDoneAt(Date.now());
  }, [mine?.done]);
  const takeOver = () => {
    if (!attrs) return;
    const known = rivalLive ?? { score: 0, drive: 0, done: false, ends: [] };
    const k = known.ends.length;
    setTakeover(finishedFrom(known, k, aiPlay(true, seed + ':takeover', (online ? AI_SKILL.legend : AI_SKILL[botLevel]), attrs)));
    onTakeover(k);
  };
  // the deadline for a rival who's connected but not playing, once you're done (one who hasn't
  // kicked off yet gets longer: they may be reading the rules)
  const stallAt = online && doneAt !== null ? Math.max(doneAt, lastMove) + (rivalLive ? STALL_MS : 2 * STALL_MS) : null;
  const cantTake = !online || !attrs || !!takeover || !!rivalLive?.done || tookMe !== null;
  useEffect(() => {
    if (cantTake) return;
    if (!rivalGone) {
      goneSince.current = null;
      return;
    }
    goneSince.current ??= Date.now();
    const t = window.setTimeout(takeOver, Math.max(0, GONE_MS - (Date.now() - goneSince.current)));
    return () => clearTimeout(t);
  }, [rivalGone, cantTake]);
  useEffect(() => {
    if (cantTake || stallAt === null) return;
    const t = window.setTimeout(takeOver, Math.max(0, stallAt - Date.now()));
    return () => clearTimeout(t);
  }, [stallAt, cantTake]);

  // the other phone gave up on this one: the AI finished your drives from where it last heard you
  const taken: Progress | null = useMemo(() => {
    if (tookMe === null || !attrs) return null;
    const played = mine ?? { score: 0, drive: 0, done: false, ends: [] };
    return finishedFrom(played, Math.min(tookMe, played.ends.length), aiPlay(false, seed + ':takeover', (online ? AI_SKILL.legend : AI_SKILL[botLevel]), attrs));
  }, [tookMe, attrs]);

  // what the screen shows of the rival
  const shown: RivalLive | null = useMemo(() => {
    if (online) {
      const r = takeover ?? rivalLive;
      const base = r ? { name: rivalName, score: r.score, drive: r.drive, done: r.done } : { name: rivalName, score: 0, drive: 0, done: false };
      return { ...base, deadline: base.done ? null : stallAt };
    }
    if (!ai) return null;
    // the AI's come in as you finish yours, all of them once you're done
    const n = interactive ? ai.drive : mine?.done ? TOTAL : (mine?.drive ?? 0);
    return { name: rivalName, score: pointsThrough(ai, n), drive: n, done: n >= TOTAL };
  }, [online, rivalLive, takeover, ai, mine, stallAt, interactive, rivalName]);

  // soccer's online forfeit (soccer-2; merge: nba-7's forfeit block does the same for every sport):
  // a side that forfeits sends its attacks padded with 'FF' and done, and the match ends on both phones
  const [forfeit, setForfeit] = useState<'us' | 'them' | null>(null);
  const rivalFF = SOCCER && online && forfeitedBy(rivalLive);
  useEffect(() => {
    if (rivalFF && !forfeit) setForfeit('them');
  }, [rivalFF]);
  const sent = useRef(false);
  const how = useRef<'played' | 'sim'>('played');
  // soccer: a level match goes to penalties. Online, sims and taken-over games use the shootout both
  // phones work out the same way (the host's eleven kicks first); a match played against the AI has
  // its shootout played out on the pitch (Soccer2's onShootout).
  const [pens, setPens] = useState<Pens | null>(null);
  // the forfeit is read in this render (not from the state the effect above sets a commit later), so
  // the phone that finished first and is waiting settles a rival forfeit as one (soccer-2 re-review)
  const { ff, us, them, level, final } = settleInputs({ mine, rivalLive, forfeit, watchFF: SOCCER && online, online, taken, takeover, ai: settledAi, soccer: SOCCER, pens });
  const agreed = useMemo(() => (SOCCER && sg && squads ? sg.agreedShootout(squads.us, squads.them, seed, online ? host : true) : null), [sg, squads]);
  const onPitch = !taken && how.current === 'played';
  useEffect(() => {
    if (!level || pens || !agreed) return;
    if (onPitch) return;
    setPens({ us: agreed.us, them: agreed.them, won: agreed.winner === 'us' });
  }, [level, pens, agreed, onPitch]);
  useEffect(() => {
    if (sent.current || !final) return;
    sent.current = true;
    // a forfeit decides the match, whatever the score (soccer-2 fix): football's rule, 3-0 to the side left standing
    const [u, t] = final;
    // Local-only debrief metadata is added after settlement, never sent on the wire.
    const result = defended.drive ? { ...u, defended: defended.drive } : u;
    // the held arena reports at the whistle (its sheet comes up over the dimmed court)
    window.setTimeout(() => onFinish(result, t, how.current, { them: !!takeover, us: !!taken }, level && pens ? pens : undefined, ff ?? undefined), hold ? 0 : level ? 2600 : 1600);
  }, [us, them, pens, ff]);

  useImperativeHandle(
    ref,
    () => ({
      rematch(next?: ArcadeRematch) {
        if (online) return;
        sent.current = false;
        how.current = 'played';
        setMine(null);
        setPens(null);
        setForfeit(null);
        setStage('play');
        setRound((r) => ({
          n: r.n + 1,
          at: performance.now(),
          seed: next?.seed ?? seed + ':r' + (r.n + 1),
          rivalName: next?.rival ?? rivalName,
          rivalLineup: next?.them?.lineup ?? rivalLineup,
          teams: next?.them?.teams ? { ...teams, ...next.them.teams } : teams,
        }));
      },
    }),
    [online, seed, rivalName, rivalLineup, teams]
  );

  const progress = (p: Progress) => {
    if (taken) return;
    setMine(p);
    onProgress(wireOf(p));
  };
  // soccer, online: FORFEIT from the pause sheet (confirmed there): what was played, padded with 'FF' to TOTAL
  // (refused once every attack is in: nothing is left to pad, so the other phone could never see it)
  // (true when accepted: Soccer2 ends the match on its side only then)
  const forfeitNow = (p: Progress): boolean => {
    if (sent.current || ff || taken || mine?.done || !canForfeit(p, TOTAL)) return false;
    const ends = p.ends.slice(0, TOTAL);
    while (ends.length < TOTAL) ends.push('FF');
    setForfeit('us');
    progress({ ...p, ends, drive: TOTAL, done: true, forfeit: true });
    return true;
  };
  // soccer, solo: QUIT from the pause sheet (confirmed there): the host decides what a quit means (ut contract B)
  // A quit is a forfeit: the AI's attacks through the ones you played, and football's 3-0 award (soccer-2 fix)
  const quitNow = (p: Progress): boolean => {
    if (sent.current || !ai || !onQuit) return false;
    sent.current = true;
    const n = Math.min(TOTAL, p.ends.length);
    const ends = p.ends.slice(0, TOTAL);
    while (ends.length < TOTAL) ends.push('FF');
    const so: Progress = { ...ai, score: pointsThrough(ai, n), drive: n, done: true, ends: ai.ends.slice(0, n) };
    const [u, t] = awarded({ ...p, ends, drive: TOTAL, done: true, forfeit: true }, so, 'us');
    onQuit(u, t);
    return true;
  };

  // offline Quit from the pause sheet (nba-2, NBA-09; football through quitPair): the game ends now as
  // a loss; the possessions you didn't play score nothing. The score says what the result does (nba-2
  // fix): a quit never reads as a loss with more points than them (a Cup or Club Season settlement
  // rejects that pair and would record nothing).
  // Wave 1: every sport's quit goes to the host's onQuit (a quit pays nothing in UT: ut/play.ts settle
  // `quit`), falling back to a finished loss for hosts that pass none. Soccer has its own quitNow below.
  const quitPair = (p: Progress | null, rival: Progress): [Progress, Progress] => {
    const played = p ?? { score: 0, drive: 0, done: false, ends: [] };
    const ends = [...played.ends.slice(0, TOTAL), ...Array(Math.max(0, TOTAL - played.ends.length)).fill('X')];
    return [{ ...played, drive: ends.length, done: true, ends }, { ...rival, score: Math.max(rival.score, played.score + 1) }];
  };
  const quit = () => {
    if (sent.current || !ai) return;
    sent.current = true;
    const [u, t] = quitPair(mine, ai);
    if (onQuit) onQuit(u, t);
    else onFinish(u, t, 'played', { them: false, us: false }, undefined, 'us');
  };

  // sim: the autopilot plays your drives at a middling level
  const sim = () => {
    if (!attrs || manualOnly) return;
    sfx.click();
    how.current = 'sim';
    setInteractive(false);
    progress(aiPlay(false, seed + ':sim', 0.6, attrs));
    setStage('play');
  };

  const defend: HandOff | undefined = interactive ? (played, resume) => {
    if (sent.current || busy.current || !baseAi || !canDefend(defended, played, TOTAL)) return false;
    busy.current = true;
    setTurn({ played, resume });
    return true;
  } : undefined;
  function endTurn(mark: string | null) {
    if (!turn || !baseAi || sent.current || continuation.current) return;
    if (mark === null || stopPoints(POINTS, mark) === null) {
      setCoached(coachFrom(defended, baseAi, TOTAL, POINTS));
      setInteractive(false);
    } else setDefended(advanceStop(defended, mark, TOTAL, POINTS));
    continuation.current = turn.resume;
    setTurn(null);
  }
  useLayoutEffect(() => {
    // Soccer reads the updated score from its rival ref when deciding on penalties.
    if (turn || !continuation.current) return;
    const resume = continuation.current;
    continuation.current = null;
    busy.current = false;
    resume();
  }, [turn]);
  const defenseScreen = turn && teams ? (
    <DefenseTurn
      key={'defense-' + defended.drive}
      index={defended.drive}
      total={TOTAL}
      mine={turn.played.score}
      rival={defended.score}
      rivalName={rivalName}
      create={() => {
        const shared = { seed, index: defended.drive, skill: aiSkill ?? AI_SKILL[botLevel], defIQ: defenseIQ };
        if (SOCCER) return sg!.soccerStop({
          ...shared, us: squads!.us, them: squads!.them,
          kits: sg!.soccerKitsFor(soccerFavs?.mine ?? null, soccerFavs?.theirs ?? null),
        });
        const k = kits ?? kitsFor(null, null, SPORT);
        if (FOOTBALL) return footballStop({
          ...shared, offense: teams.rivalOffense!, defense: teams.defense!, series: series.current,
          ourKit: k.mine as FootballKit, theirKit: k.theirs as FootballKit, field: k.field,
        });
        return hoopsStop({
          ...shared, defIQ: rivalIQ, five: teams.rivalFive!, bench: teams.rivalBench,
          defense: teams.five!, series: series.current, ourKit: k.mine as BasketballKit,
          theirKit: k.theirs as BasketballKit, court: k.court,
        });
      }}
      points={mark => stopPoints(POINTS, mark)}
      finish={endTurn}
      quit={() => { if (SOCCER) quitNow(turn.played); else quit(); }}
    />
  ) : null;

  if (stage === 'kickoff' && SOCCER) {
    const xi = squads ? [...squads.us.fwd, ...squads.us.mid, ...squads.us.def, squads.us.gk].filter((p) => !p.id.startsWith('squad-')) : null;
    return (
      <div className="arc-kick">
        <span className="eyebrow">{online ? 'Online · Legend defense' : 'Head to head · kick-off'}</span>
        <h1 className="disp">
          YOUR ELEVEN VS {rivalName.toUpperCase()}
          {/s$/i.test(rivalName) ? '’' : '’S'}
        </h1>
        <p>
          {TOTAL - 1} attacks each and one in stoppage time. {interactive ? 'Take turns attacking and defending.' : 'Play against ' + rivalName + '’s eleven.'} A draw goes to penalties.
        </p>
        {xi && (
          <div className="arc-roster">
            {xi.slice(0, 6).map((a) => (
              <span key={a.id}>
                <b>{a.pos}</b>
                <i>{a.name}</i>
                <small className="num">{a.keeper ? 'OVR ' + a.ovr + ' · REF ' + a.a.REF + ' · DIV ' + a.a.DIV : 'OVR ' + a.ovr + ' · PAC ' + a.a.PAC + ' · SHO ' + a.a.SHO}</small>
              </span>
            ))}
          </div>
        )}
        <div className="arc-how">
          {interactive && <span>Two-way · After each {UNIT}, defend with the stick or let your coach take over.</span>}
          <span>Stick: run · SPRINT · PASS goes where you point (hold to cross) · THRU into a runner</span>
          <span>Hold SHOOT, drag it to aim (or let it pick the open side) · let go in the green</span>
        </div>
        {online && rivalLive?.done && (
          <p className="arc-wait">
            {rivalName} has finished with {rivalLive.score}: kick off, they’re waiting.
          </p>
        )}
        <div className="arc-btns">
          {!manualOnly && (
            <button className="big ghost small" onClick={sim} disabled={!attrs}>
              <span>SIM MY ATTACKS</span>
            </button>
          )}
          <button className="big shine" onClick={() => (sfx.whistle(), setStage('play'))} disabled={!attrs}>
            <span>PLAY</span>
          </button>
        </div>
      </div>
    );
  }
  if (stage === 'kickoff' && !FOOTBALL) {
    const five = teams?.five ?? (attrs ? fiveOf(lineup!, attrs) : null);
    return (
      <div className="arc-kick">
        <span className="eyebrow">{online ? 'Online · Legend defense' : 'Head to head · tip-off'}</span>
        <h1 className="disp">
          YOUR FIVE VS {rivalName.toUpperCase()}
          {/s$/i.test(rivalName) ? '’' : '’S'} FIVE
        </h1>
        <p>
          {TOTAL} possessions each. {interactive ? 'Take turns attacking and defending.' : rivalName + ' guards you with ' + (teams ? 'their five.' : 'their drafted five.')} Most points wins. The stronger squad wins a tie.
        </p>
        {five && (
          <div className="arc-roster">
            {five.map((a) => (
              <span key={a.id}>
                <b>{a.pos}</b>
                <i>{a.name}</i>
                <small className="num">
                  OVR {a.ovr} · 3PT {a.thr} · DNK {a.ddk}
                </small>
              </span>
            ))}
          </div>
        )}
        <div className="arc-how">
          {interactive && <span>Two-way · After each {UNIT}, defend with the stick or let your coach take over.</span>}
          <span>Left thumb anywhere low: move · push past the ring to sprint</span>
          <span>Hold SHOOT, let go at the top · tap it: pump fake · swipe it: cross, step-back, spin</span>
          <span>PASS to the man you aim at, hold for a lob · CALL: screen, cut or ISO · pause top-left</span>
        </div>
        {online && rivalLive?.done && (
          <p className="arc-wait">
            {rivalName} has finished with {rivalLive.score}: {pick({ nba: 'tip', nfl: 'kick', soccer: 'kick' })} off, they’re waiting.
          </p>
        )}
        <div className="arc-btns">
          {!manualOnly && <button className="big ghost small" onClick={sim} disabled={!attrs}>
            <span>SIM IT</span>
          </button>}
          <button className="big shine" onClick={() => (sfx.whistle(), setStage('play'))} disabled={!attrs}>
            <span>PLAY</span>
          </button>
        </div>
      </div>
    );
  }
  if (stage === 'kickoff') {
    const off = teams?.offense ?? (attrs ? offenseOf(lineup!, attrs, seed) : null);
    return (
      <div className="arc-kick">
        <span className="eyebrow">{online ? 'Online · Legend defense' : 'Head to head · kickoff'}</span>
        <h1 className="disp">YOUR OFFENSE VS {rivalName.toUpperCase()}</h1>
        <p>
          {TOTAL} drives each. {interactive ? 'Take turns running the offense and defending.' : rivalName + ' plays against your defense.'} Most points wins. The stronger squad wins a tie.
        </p>
        {off && (
          <div className="arc-roster">
            {[off.qb, off.rb, off.wr[0], off.wr[1], off.te].map((a) => (
              <span key={a.id}>
                <b>{a.pos}</b>
                <i>{a.name}</i>
                <small className="num">
                  OVR {a.ovr} · {a.pos === 'QB' ? 'THP ' + a.a.THP + ' · ACC ' + Math.round(((a.a.SAC ?? 0) + (a.a.MAC ?? 0) + (a.a.DAC ?? 0)) / 3) : 'SPD ' + a.a.SPD + ' · CTH ' + a.a.CTH}
                </small>
              </span>
            ))}
          </div>
        )}
        <div className="arc-how">
          {interactive && <span>Two-way · After each {UNIT}, defend with the stick or let your coach take over.</span>}
          <span>Pass: tap a receiver’s name, or drag back on the right and let go</span>
          <span>Run: the left stick steers, past its ring to burst · JUKE, SPIN, POWER on the right</span>
        </div>
        {online && rivalLive?.done && (
          <p className="arc-wait">
            {rivalName} has finished with {rivalLive.score}: {pick({ nba: 'tip', nfl: 'kick', soccer: 'kick' })} off, they’re waiting.
          </p>
        )}
        <div className="arc-btns">
          {!manualOnly && <button className="big ghost small" onClick={sim} disabled={!attrs}>
            <span>SIM MY DRIVES</span>
          </button>}
          <button className="big shine" onClick={() => (sfx.whistle(), setStage('play'))} disabled={!attrs}>
            <span>PLAY</span>
          </button>
        </div>
      </div>
    );
  }
  if (taken) {
    return (
      <div className="arc-kick">
        <span className="eyebrow">You were away too long</span>
        <h1 className="disp num">{taken.score}</h1>
        <p>
          {rivalName}’s phone lost you, so the AI finished your {UNIT}s from {UNIT} {Math.min(tookMe ?? 0, TOTAL - 1) + 1}: {taken.ends.join(' · ')}
        </p>
        <p className="arc-wait">{shown && !shown.done ? <WaitLine rival={shown} unit={UNIT} total={TOTAL} className="" /> : 'Final whistle…'}</p>
        {pens && <p className="arc-wait">{'Level: ' + (pens.won ? 'won ' : 'lost ') + pens.us + '–' + pens.them + ' on penalties'}</p>}
      </div>
    );
  }
  if (how.current === 'sim' && mine) {
    return (
      <div className="arc-kick">
        <span className="eyebrow">Your {UNIT}s, simmed</span>
        <h1 className="disp num">{mine.score}</h1>
        <p>{mine.ends.join(' · ')}</p>
        <p className="arc-wait">{shown && !shown.done ? <WaitLine rival={shown} unit={UNIT} total={TOTAL} className="" /> : 'Final whistle…'}</p>
        {pens && <p className="arc-wait">{'Level: ' + (pens.won ? 'won ' : 'lost ') + pens.us + '–' + pens.them + ' on penalties'}</p>}
      </div>
    );
  }
  if (SOCCER) {
    if (!sg || !squads) return <div className="arc-kick"><p className="arc-wait">Walking out…</p></div>;
    const k = sg.soccerKitsFor(soccerFavs?.mine ?? null, soccerFavs?.theirs ?? null);
    return (
      <><sg.Soccer2
        onDefense={defend}
        key={round.n}
        us={squads.us}
        them={squads.them}
        rivalName={rivalName}
        seed={seed}
        defIQ={defenseIQ}
        rival={shown && rivalFF ? { ...shown, forfeit: true } : shown}
        kits={k}
        autoplayHook={autoplay}
        fixedShootout={online && agreed ? { first: agreed.first, scored: agreed.scored } : undefined}
        online={online}
        onProgress={progress}
        onDone={progress}
        onShootout={(r) => setPens({ us: r.us, them: r.them, won: r.winner === 'us' })}
        onQuit={!online && onQuit ? quitNow : undefined}
        onForfeit={online ? forfeitNow : undefined}
      />{defenseScreen}</>
    );
  }
  if (!FOOTBALL) {
    const k = kits ?? kitsFor(null, null, 'nba');
    return <><Hoops2 onDefense={defend} lineup={lineup} rivalLineup={rivalLineup} five={teams?.five} rivalFive={teams?.rivalFive} bench={teams?.bench} rivalName={rivalName} seed={seed} defIQ={hoopsIQ} rival={shown} ourKit={k.mine as BasketballKit} theirKit={k.theirs as BasketballKit} court={k.court} autoplayHook={autoplay} online={online} hold={hold && !online} round={round.n} roundAt={round.at} onQuit={online ? undefined : quit} onProgress={progress} onDone={progress} />{defenseScreen}</>;
  }
  const k = kits ?? kitsFor(null, null, 'nfl');
  return <><Football2 onDefense={defend} key={round.n} lineup={lineup} rivalLineup={rivalLineup} offense={teams?.offense} rivalDefense={teams?.rivalDefense} rivalName={rivalName} seed={seed} defIQ={defenseIQ} rival={shown} ourKit={k.mine as FootballKit} theirKit={k.theirs as FootballKit} field={k.field} autoplayHook={autoplay} onProgress={progress} onDone={progress}
    online={online} quitText={quitText} onQuit={onQuit && !online ? (p) => { if (sent.current || !ai) return; sent.current = true; onQuit(...quitPair(p, ai)); } : undefined} feedback={feedback} onFeedback={onFeedback} />{defenseScreen}</>;
});

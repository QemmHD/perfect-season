// Codex (OpenAI) · Defensive Training Camp. This host has no match, wallet or rewards writer.
// It uses the same local possession, lens, controls and athletes as two-way Ultimate Team.
import { MatchSurface } from '../game/pixel/surface';
import React, { useEffect, useMemo } from 'react';
import { SPORT } from '../engine/sport';
import type { Lineup } from '../engine/types';
import { crowd, loadSamples } from '../lib/sound';
import { rivalHoopsDefense } from '../game/difficulty';
import { defenseOf, offenseOf } from '../game/football2/squad';
import { fbKitsFor } from '../game/football2/Football2';
import { footballStop } from '../game/football2/stop';
import { kitsFor, fiveOf } from '../game/hoops2/Hoops2';
import { hoopsStop } from '../game/hoops2/stop';
import { DefenseTurn } from '../game/stops/DefenseTurn';
import type { StopSession } from '../game/stops/types';
import type { loadAttrs } from '../game/attrs';
import type { SoccerGame } from '../soccer-lazy';
import { pitchCardsOf, type Teams } from '../ut/teams';
import type { ClubCard } from '../ut/UltimateTeam';
import { defensiveRep, defensiveScenario, defensiveTips, distanceToGoal, practicePoints, thirdDownYards } from './defense-camp';
import type { DrillDef, Attempt } from './training';

interface Props {
  drill: DrillDef;
  attrs: Awaited<ReturnType<typeof loadAttrs>> | null;
  lineup: Lineup;
  rivals: Lineup;
  teams: Teams | null;
  soccer: SoccerGame | null;
  trial?: ClubCard;
  own: { c1: string; c2: string };
  opp: { c1: string; c2: string };
  pressure: number;
  round: number;
  index: number;
  successes: number;
  attempt: (a: Attempt) => void;
  leave: () => void;
  restart: () => void;
}

export function DefenseCamp({
  drill, attrs, lineup, rivals, teams, soccer, trial, own, opp, pressure, round,
  index, successes, attempt, leave, restart,
}: Props) {
  const defensiveSurface = useMemo(() => new MatchSurface(), [round]);
  useEffect(() => {
    void loadSamples();
    crowd.start(0.22);
    return () => crowd.stop(0.48);
  }, []);

  // Repeats within a set use the same roster. Different snaps and attacks have
  // separate seeds so a kick or first down can never leak into the next rep.
  const makeSession = useMemo(() => {
    const skill = pressure < 0 ? 0.45 : pressure > 0 ? 0.88 : 0.68;
    const defIQ = pressure < 0 ? -0.5 : pressure > 0 ? 1 : 0;
    const key = 'camp:stops:' + SPORT + ':' + drill.id + ':' + round;
    const guest = trial?.rc;
    if (SPORT === 'soccer' && soccer) {
      const ourClub = { name: 'Camp', abbr: 'YOU', ...own };
      const oppClub = { name: 'Rivals', abbr: 'CPU', ...opp };
      const us = teams?.soccerCards ? soccer.cardSquad(teams.soccerCards.us, ourClub) : soccer.draftSquad(lineup, ourClub);
      const them = soccer.draftSquad(rivals, oppClub);
      const player = trial && soccer.cardPlayer(pitchCardsOf({ trial: { line: trial.rc.line, level: trial.oc.level } })[0]);
      const kits = soccer.soccerKits(own, opp);
      return (i: number) => soccer.soccerStop({
        us, them, kits, skill, defIQ, seed: key + ':' + i, index: 0,
        practice: { scenario: defensiveScenario(drill.id, i, !!guest), depth: distanceToGoal(i), guest: player },
      });
    }
    if (!attrs) return (): StopSession => { throw new Error('Training squad unavailable'); };
    if (SPORT === 'nfl') {
      const defense = teams?.defense ?? defenseOf(lineup, attrs, 'camp:def');
      const offense = offenseOf(rivals, attrs, 'camp:attack');
      const ourKit = fbKitsFor(own.c1, own.c2).home;
      const theirKit = fbKitsFor(opp.c1, opp.c2)[guest ? 'home' : 'away'];
      const field = { homeC1:own.c1, homeC2:own.c2, homeName:guest?.line.abbr ?? 'TRAIN',
        awayC1:opp.c1, awayC2:opp.c2, awayName:'CAMP' };
      return (i: number) => footballStop({
        offense, defense, ourKit, theirKit, field, skill, defIQ, seed:key + ':' + i, index:0,
        practice: { yards: thirdDownYards(i), guest: guest?.line.id },
      });
    }
    const five = fiveOf(rivals, attrs);
    const defense = teams?.five ?? fiveOf(lineup, attrs);
    const who = guest && defense.find(d => d.pos === guest.pos)?.id;
    const theirKit = kitsFor(opp.c1, opp.c2)[guest ? 'home' : 'away'];
    const court = { ...own, abbr: guest?.line.abbr ?? 'CAMP' };
    return (i: number) => hoopsStop({
      five, defense, practice:true, guest:who, skill, defIQ:rivalHoopsDefense(false, defIQ), ourKit:kitsFor(own.c1,own.c2).home,
      theirKit, court, seed:key + ':' + i, index:0, series:{},
    });
  }, [pressure, drill.id, round, lineup, rivals, soccer, teams, trial, attrs, own.c1, own.c2, opp.c1, opp.c2]);

  return <DefenseTurn surface={defensiveSurface} key={index} index={index} total={10} mine={successes} rival={drill.target} rivalName="GOAL"
    create={() => makeSession(index)} points={mark => practicePoints(SPORT, drill.id, mark)}
    finish={leave} quit={leave} practice={{
      title:drill.title, tips:defensiveTips(SPORT, drill.id), restart,
      finish:(mark, active) => attempt(defensiveRep(SPORT, drill.id, mark, active)),
    }}/>;
}

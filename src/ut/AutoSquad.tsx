// Codex (OpenAI). Action sheet in the existing Ultimate Team visual language.
import React, { useMemo, useState } from 'react';
import { SPORT } from '../engine/sport';
import { sfx } from '../lib/sound';
import { Sheet } from '../ui/common';
import { type Candidate, type Formation, slotsFor } from './squad';
import { squadPlans } from './squad-plan';
import { IconWand } from './icons';

export function AutoSquad({ club, squad, formation, apply, cancel }: {
  club: Candidate[];
  squad: Record<string, string>;
  formation?: Formation;
  apply: (next: Record<string, string>) => void;
  cancel: () => void;
}) {
  const plans = useMemo(() => squadPlans(SPORT, club, squad, formation), [club, squad, formation]);
  const [focus, setFocus] = useState<'match' | 'ut'>('match');
  const next = plans[focus];
  const slots = slotsFor(SPORT, formation);
  const starters = slots.filter(s => s.weight > 0);
  const filled = starters.filter(s => next.squad[s.id]).length;
  const updates = slots.filter(s => squad[s.id] !== next.squad[s.id]);
  const names = new Map(club.map(c => [c.uid, c.rc.line.name]));
  const options = [
    ['match', 'Match fit', plans.match],
    ['ut', 'UT overall', plans.ut],
  ] as const;
  const scores = ({ fit, rating }: typeof next) => (
    <>
      <b className="num">{Math.round(fit)}</b>
      <b className="num">{rating.ovr}</b>
      <b className="num">{rating.chem}</b>
    </>
  );
  return (
    <Sheet label="Auto lineup" onClose={cancel}>
      {(close) => (
        <section className="ut-plan">
          <h2 className="disp"><IconWand size={20} /> AUTO LINEUP</h2>
          <p className="note">Choose your priority. Both lineups factor in chemistry.</p>
          <div className="ut-plan-grid eyebrow"><span>Priority</span><span>Fit</span><span>OVR</span><span>Chem</span></div>
          <div className="ut-plan-grid ut-plan-now"><span>Current</span>{scores(plans.active)}</div>
          {options.map(([id, title, plan]) => (
            <button key={id} type="button" className="ut-plan-grid" aria-pressed={focus === id}
              onClick={() => { setFocus(id); sfx.click(); }}>
              <span>{title}</span>{scores(plan)}
            </button>
          ))}
          <p className="note">Fit estimates how well starters play their positions. UT overall sets the team rating for events and matchmaking.</p>
          <div className="ut-plan-summary" aria-live="polite">
            <span className="eyebrow">{filled} / {starters.length} starters</span>
            <strong>{updates.length ? updates.length + (updates.length === 1 ? ' change' : ' changes') : 'Already selected'}</strong>
          </div>
          {updates.length > 0 && (
            <div className="ut-plan-changes">
              {updates.map(s => <div key={s.id}><b>{s.id}</b><span>{names.get(next.squad[s.id]) ?? 'Empty'}</span></div>)}
            </div>
          )}
          <div className="btnrow">
            <button className="btn" onClick={() => close()}>CANCEL</button>
            <button className="btn primary" disabled={!updates.length} onClick={() => close(() => apply(next.squad))}>APPLY</button>
          </div>
        </section>
      )}
    </Sheet>
  );
}

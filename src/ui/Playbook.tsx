// Codex (OpenAI). The Help sheet is also a launcher. These links do not select
// a pack, change the club, skip a briefing, or start a match or queue.
import React, { useState } from 'react';
import { pick, SPORT, SPORT_LABEL } from '../engine/sport';
import { ArrowMark, DrillMark } from '../evolution/Marks';
import { IconBook, IconClub, IconSquad, IconStore } from '../ut/icons';
import { matchdayArt } from './MatchdayArt';
import { Sheet } from './common';

type Destination = 'attack' | 'defense' | 'hub' | 'play' | 'club' | 'gallery' | 'store';
export type Jump = (destination: Destination) => void;
type Page = 'Controls' | 'My club' | 'Draft';

export function Playbook({ onClose, go, children, starter }: {
  onClose: () => void;
  go: Jump;
  children: React.ReactNode;
  starter: boolean;
}) {
  const [page, setPage] = useState<Page>('Controls');
  return <Sheet label="How to play" onClose={onClose}>
    {close => {
      const jump = (destination: Destination) => close(() => { onClose(); go(destination); });
      return <div className="ps-guide">
        <header>
          <img src={matchdayArt[SPORT]} alt="" />
          <span className="eyebrow">{SPORT_LABEL[SPORT]} · ASTRA</span>
          <h2 className="disp">How to play</h2>
          <button type="button" aria-label="Close guide" onClick={() => close()}>
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 4l12 12M16 4L4 16" /></svg>
          </button>
        </header>
        <div role="group" aria-label="Guide sections">
          {(['Controls','My club','Draft'] as const).map(p=><button key={p} aria-pressed={page===p} onClick={()=>setPage(p)}>{p}</button>)}
        </div>
        {page==='Controls' && <div className="guide-plays">
          <Play tip={pick({nba:'Beat the closeout', nfl:'Find the gap', soccer:'Aim for the corner'})} go={()=>jump('attack')} action={SPORT==='soccer' ? 'Practice attacks' : 'Practice offense'}>
            {pick({
              nba:<>Steer toward the defender’s hip. Swipe sideways on <b>SHOOT</b> or tap <b>CROSS</b> to change sides. If they back off, hold <b>SHOOT</b> and release at the top.</>,
              nfl:<>Follow a blocker with the stick. Turn upfield through the gap, then push past the ring to sprint. Swipe across the right side to juke.</>,
              soccer:<>Ease off sprint to turn inside. Hold <b>SHOOT</b>, drag toward a post and release in the green. Swipe up on open grass and hold for a power shot.</>,
            })}
          </Play>
          <Play defense tip={pick({nba:'Stay in front', nfl:'Stop a first down', soccer:'Read the striker'})} go={()=>jump('defense')} action="Practice defense">
            {pick({
              nba:<>Hold <b>PRESS</b> to close space. Steer between the ball and rim. Tap <b>STEAL</b> as the arc turns teal, or wait for the shooter to rise and block.</>,
              nfl:<>Pick a defender before the snap. Hold <b>CONTAIN</b> and steer to protect the yellow line. Tap <b>SHED</b> to beat a block or <b>SWAT</b> to break up a pass.</>,
              soccer:<>Hold <b>PRESS</b> to close down. Wait until the ball is in reach to tackle. In <b>Last Line</b>, read the run-up and tap left, right or stay before contact.</>,
            })}
          </Play>
          <p className="note">Change the camera and player models in Settings. Choose Wide for more space or Close for a tighter view.</p>
        </div>}
        {page==='My club' && <div className="guide-club">
          {!starter && <Play icon={<IconSquad/>} tip="Build your first squad" action="Open Ultimate Team" go={()=>jump('hub')}>
            Start with the free starter pack, then use Squad to set your lineup.
          </Play>}
          <Play tip="Play both sides" defense action="Browse modes" go={()=>jump('play')}>
            Set Solo defense to <b>Two-way</b> to defend between attacks. Start a Club Season for a full {pick({nba:'82-game',nfl:'17-game',soccer:'38-match'})} schedule with standings and form.
          </Play>
          <Play icon={<IconClub/>} tip="Try a player" action="Open players" go={()=>jump('club')}>
            Tap an owned card and choose <b>Player view → Try in Camp</b>. Test their moves without spending coins or changing the lineup.
          </Play>
          <Play icon={<IconBook/>} tip="Collect editions" action="View collection" go={()=>jump('gallery')}>
            Claim set rewards and find missing cards. On numbered cards, <b>12/32</b> means copy 12 with 32 still in circulation. Retiring a copy lowers the total. Your number stays yours.
          </Play>
          <Play icon={<IconStore/>} tip="Choose a pack" action="Visit the store" go={()=>jump('store')}>
            <b>Lockdown</b> adds defenders daily. <b>Prime Time</b> features a special card each week. Check the odds before spending coins.
          </Play>
        </div>}
        {page==='Draft' && <div className="guide-draft">{children}</div>}
        <button className="btn primary" onClick={() => close()}>GOT IT</button>
      </div>;
    }}
  </Sheet>;
}

function Play({ icon, tip, action, children, defense, go }: {
  icon?:React.ReactNode; tip:string; action:string; children:React.ReactNode; defense?:boolean; go:()=>void;
}) {
  return <section>
    <h3 className="disp">{icon ?? <DrillMark drill={defense ? 'defend' : pick({nba:'shoot',nfl:'run',soccer:'break'} as const)}/>}{tip}</h3>
    <p>{children}</p>
    <button onClick={go}>{action}<ArrowMark/></button>
  </section>;
}

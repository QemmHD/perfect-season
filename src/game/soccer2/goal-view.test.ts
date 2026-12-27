// Codex (OpenAI) · Real camera, fixed-step ball flight and original pitch coordinates.
import { describe, expect, it } from 'vitest';
import { project } from '../pixel/persp';
import { camStep, type CamView, heightK, newCamState, pitchArt } from './camera';
import { PRESETS, viewOf } from './camera.test-util';
import { GH, GHALF, GX, kickOff, PL, pressShoot, releaseShoot, setupAttack, SPOT_Y, step } from './engine';
import { approachPose, fromSpot, penaltyLens, STEP_BACK } from './penalty-view';
import { squadFor } from './squads.test-util';

const A = squadFor('cam-us',82), B = squadFor('cam-them',80);
const views: CamView[] = [
  ...PRESETS.map(p=>viewOf(p)),
  ...[[568,320],[667,375],[844,390],[932,430]].map(([W,H])=>{
    const x = W >= 800 ? 44 : 0;
    return { W,H, safe:{ x,y:64,w:W-2*x,h:H-88 } };
  }),
];
const modes = ['wide','live','close'] as const;

describe('soccer goal view', () => {
  it('holds the crossbar and the whole approach clear of the controls in both orientations', () => {
    for (const { W,H,safe } of views) for (const mode of modes) {
      const p = penaltyLens({ W,H,safe,mode });
      const corner = project(p.cam,GX-GHALF,PL,GH*p.height);
      const start = project(p.cam,GX-1.36,SPOT_Y-STEP_BACK);
      expect(corner.x).toBeGreaterThan(safe.x);
      expect(corner.y).toBeGreaterThan(safe.y+10);
      expect(start.x).toBeGreaterThan(safe.x);
      expect(start.y).toBeLessThan(safe.y+safe.h-12);
      if (mode === 'live') expect(2*corner.s*GHALF).toBeGreaterThan(Math.min(W,H)*.47);
    }
  });

  it('mirrors the plant foot, holds it through contact and never moves the engine player', () => {
    const a=setupAttack('penalty',A,B,'plant');
    kickOff(a);
    const b=a.bodies[a.taker!];
    const before=JSON.stringify(a);
    const right=approachPose(a,b), left=approachPose(a,b,undefined,true);
    expect(right.x).toBeLessThan(GX);
    expect(left.x).toBeCloseTo(2*GX-right.x);
    expect(left.y).toBe(SPOT_Y-STEP_BACK);
    expect(JSON.stringify(a)).toBe(before);
    pressShoot(a);
    a.t+=a.meter!.top;
    releaseShoot(a,{ x:-.8, y:0 });
    const plant=approachPose(a,b);
    expect(plant.fx).toBeLessThan(0);
    for(let i=0;i<6;i++) step(a,1/60,null);
    expect(approachPose(a,b).x).toBeCloseTo(plant.x);
    expect(approachPose(a,b).y).toBeCloseTo(plant.y);
    step(a,1/60,null);
    expect(a.lastShot?.kind).toBe('pen');
    expect(fromSpot(a)).toBe(true);
    for(let i=0;i<180&&!a.end;i++) step(a,1/60,null);
    expect(a.end).toBeTruthy();
    expect(fromSpot(a)).toBe(true);
  });

  it('keeps both posts and the ball in the safe area through a moving finish from either channel', () => {
    for (const v of views) for (const mode of modes) {
      const { W,H,safe }=v;
      const view={...v,mode};
      let margin=Infinity, width=Infinity, jump=0, flight=0;
      for (const dx of [-8,-5,-1,3,8]) for (const clutch of [false,true]) {
        const a=setupAttack('counter',A,B,'read');
        kickOff(a);
        const c=a.bodies[a.ctrl], s=newCamState();
        // Clear the shooting lane so each sample has a full shot to follow.
        for (const b of a.bodies) if (b!==c && b.role!=='gk') { b.y=50; b.x=12; }
        const at=(38-(dx===3?14:dx===-8?10:6))*10;
        let prev;
        for (let i=0; i<=440; i++) {
          if (i<=at) {
            c.y=PL-38+i/10; c.x=GX+dx; c.vy=6;
            a.ball.x=c.x; a.ball.y=c.y+.4;
            if (i===at) {
              pressShoot(a);
              a.t+=a.meter!.top;
              releaseShoot(a,{x:.8,y:.5});
            }
          } else {
            step(a,1/60,null);
            if (a.end) break;
          }
          const cam=camStep(s,a,{...view,clutch},1/60,i/60);
          if (i<238) continue;
          const hk=W>H?1:heightK(W)*pitchArt(s.push);
          const g=project(cam,GX,PL,GH*hk);
          const ball=project(cam,a.ball.x,a.ball.y,a.ball.h*hk);
          margin=Math.min(margin,g.x-g.s*GHALF-safe.x, safe.x+safe.w-g.x-g.s*GHALF, g.y-safe.y,
            ball.x-safe.x, safe.x+safe.w-ball.x, ball.y-safe.y, safe.y+safe.h-ball.y);
          width=Math.min(width,2*g.s*GHALF);
          if (prev) jump=Math.max(jump,Math.hypot(g.x-prev.x,g.y-prev.y));
          if (a.ball.flight?.kind==='shot') flight++;
          prev=g;
        }
      }
      expect(flight).toBeGreaterThan(100);
      expect(margin).toBeGreaterThan(9);
      expect(jump).toBeLessThan(10);
      if (mode === 'live') expect(width).toBeGreaterThan(Math.min(W,H)*.31);
    }
  }, 30000);

  it('keeps Wide and reduced-motion framing stable through the run', () => {
    for(const view of [{...views[0], reduced:true}, {...views[0],mode:'wide' as const}]) {
      const a=setupAttack('counter',A,B,'steady');
      kickOff(a);
      const c=a.bodies[a.ctrl], s=newCamState();
      const zooms=new Set<number>();
      for(let i=0; i<320; i++) {
        a.ball.x=c.x=GX; a.ball.y=c.y=PL-38+i/10;
        camStep(s,a,view,1/60,i/60);
        zooms.add(s.push ?? 1);
      }
      expect([...zooms]).toEqual([1]);
    }
  });
});

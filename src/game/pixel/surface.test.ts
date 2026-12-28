import { describe, expect, it } from 'vitest';
import { ART_C, artScaleFor } from './art-scale';
import { MatchSurface } from './surface';

const high = {...ART_C,backing:2};
const scale = (s: MatchSurface) => s.scale(high,true).backing;
function sample(s: MatchSurface) {
  let time = 0;
  scale(s);
  return (delta: number,cost: number,n = 24) => {
    for (let i=0;i<n;i++) {
      time += delta;
      s.frame(time,time+cost);
    }
  };
}
describe('Automatic match surface',()=>{
  it('keeps full density on a fast display including occasional stalls and pause',()=>{
    const s=new MatchSurface(), f=sample(s);
    f(16,4);f(240,65,2);f(10000,0,1);f(16,4,112);
    expect(scale(s)).toBe(2);
    expect(s.useFloor).toBe(false);
  });
  it('does not mistake a capped 30 Hz display for overloaded graphics',()=>{
    const s=new MatchSurface(), f=sample(s);
    f(1000/30,5,110);
    f(90,1,110);
    expect(scale(s)).toBe(2);
  });
  it('includes deferred compositing and keeps a stable surface for the rest of the scene',()=>{
    const s=new MatchSurface(), f=sample(s);
    f(59,11);
    expect(s.scale(high,true)).toBe(ART_C);
    expect(s.useFloor).toBe(true);
    f(16,4,120);
    expect(scale(s)).toBe(1);
  });
  it('uses intermediate density for sustained pressure, never increases an existing cap',()=>{
    const s=new MatchSurface(), f=sample(s);
    f(38,12);
    expect(scale(s)).toBe(2);
    f(38,12,18);
    expect(scale(s)).toBe(1.5);
    expect(s.scale({...high,backing:1.25},true).backing).toBe(1.25);
    f(60,21);
    expect(scale(s)).toBe(1);
  });
  it('remembers slow compositing between turns without carrying warmup or menu delays',()=>{
    const s=new MatchSurface(), f=sample(s);
    f(83,12,16);
    s.nextTurn();
    f(350,16,10);
    expect(scale(s)).toBe(2);
    f(350,16,12);
    expect(scale(s)).toBe(1);
    s.nextTurn();
    expect(scale(s)).toBe(1);
    expect(scale(new MatchSurface())).toBe(2);
  });
  it('leaves user-selected detail, legacy sprites and their coordinate conventions intact',()=>{
    const s=new MatchSurface(), f=sample(s);
    f(60,13);
    for(const wanted of [high, ART_C, artScaleFor('A',3,1,3)]) {
      expect(s.scale(wanted,false)).toBe(wanted);
      expect(s.useFloor).toBe(false);
    }
    expect(scale(s)).toBe(1);
    for(const h of [12,30,68,120]) expect(s.scale(high,true).artPxFor(h)).toBe(high.artPxFor(h));
  });
});

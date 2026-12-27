// Codex (OpenAI) · Astra. A small loft through the waist, rib cage and pads.
// The shoulder line, pelvis and lighting all come from the athlete's current
// pose. Build directly in the sprite depth buffer so a crossing forearm still
// hides the number and the side panels disappear as he turns.
import { LETTERS } from './lettering';
import { GLOVE, JERSEY, LINER, NUM, PANTS, SHOE, SHORTS, SKIN, SKINDARK, SOCK, SOLE, TRIM } from './identity';
import { capsule, put, toneOf, type Buf } from './raster';
import type { P2, View } from './rig';

export type Fit = 'nba' | 'nfl' | 'soccer';

interface Vertex {
  x: number;
  y: number;
  z: number;
  u: number; // side (-1 to 1)
  v: number; // height (belt to shoulder)
  f: number; // front (-1 to 1)
  light: number;
}

// Reused for each build. No allocations per triangle, scanline or screen pixel.
const N = 12;
const X = Array.from({length:N}, (_,i) => Math.sin(i * Math.PI * 2 / N));
const Z = Array.from({length:N}, (_,i) => Math.cos(i * Math.PI * 2 / N));
const strip: Vertex[] = Array.from({length:N * 2}, () => ({x:0,y:0,z:0,u:0,v:0,f:0,light:0}));

function fill(b: Buf, a: Vertex, c: Vertex, d: Vertex, sport: Fit, detailed: boolean) {
  const x1 = c.x - a.x, y1 = c.y - a.y;
  const x2 = d.x - a.x, y2 = d.y - a.y;
  const det = x1 * y2 - x2 * y1;
  if (Math.abs(det) < 0.003) return;
  const x0 = Math.max(0, Math.ceil(Math.min(a.x, c.x, d.x) - 0.5));
  const xe = Math.min(b.w-1, Math.floor(Math.max(a.x, c.x, d.x) - 0.5));
  const y0 = Math.max(0, Math.ceil(Math.min(a.y, c.y, d.y) - 0.5));
  const ye = Math.min(b.h-1, Math.floor(Math.max(a.y, c.y, d.y) - 0.5));
  const dx1 = y2/det, dx2 = -y1/det;
  const dy1 = -x2/det, dy2 = x1/det;
  for (let y = y0; y <= ye; y++) {
    let s = dx1*(x0 + 0.5-a.x) + dy1*(y + 0.5-a.y);
    let t = dx2*(x0 + 0.5-a.x) + dy2*(y + 0.5-a.y);
    for (let x = x0; x <= xe; x++, s+=dx1, t+=dx2) {
      if (s < -0.00001 || t < -0.00001 || s+t > 1.00001) continue;
      const m = 1-s-t;
      const z = a.z*m+c.z*s+d.z*t;
      if (b.depth[y*b.w+x] >= z) continue;
      const side = Math.abs(a.u*m+c.u*s+d.u*t);
      const h = a.v*m+c.v*s+d.v*t;
      const front = a.f*m+c.f*s+d.f*t;
      // Curved waistband, narrow seam down the flanks and shoulder piping.
      let mat = JERSEY;
      if (h < 0.087) mat = sport === 'nfl' ? PANTS : SHORTS;
      else if (h < 0.15) mat = sport === 'nfl' ? LINER : TRIM;
      else if (sport === 'nba' && side > 0.875 && h > 0.82) mat = TRIM;
      else if (sport !== 'nfl' && Math.abs(front) < 0.25 && h < 0.88) mat = TRIM;
      else if (sport === 'soccer' && side > 0.47 && h > 1.105) mat = TRIM;
      else if (sport === 'nfl' && detailed && h > 1.075 && h < 1.135 && side > 0.52) mat = TRIM;
      const light = a.light*m+c.light*s+d.light*t;
      let tone = light > 1.5 ? 2 : light > 0.42 ? 1 : 0;
      if (detailed && mat === JERSEY) {
        if (h < 0.26 && h > 0.216 && side > 0.52) tone = 0;
        else if (h < 0.36 && side > 0.58 && h > 0.30 + 0.05*front) tone = Math.max(0,tone-1);
        else if (sport === 'nfl' && h > 0.67 && h < 0.79 && side > 0.66) tone = Math.max(0,tone-1);
      }
      put(b,x,y,z,mat,tone,3);
    }
  }
}

export function kit(b: Buf, ox: number, oy: number, hip: P2, sh: P2, left: P2, right: P2,
  width: number, depth: number, px: number, sport: Fit, bulk: number) {
  const vx = sh.x-hip.x, vy = sh.y-hip.y, vz = sh.d-hip.d;
  const sx = right.x-left.x, sy = right.y-left.y, sz = right.d-left.d;
  const span = Math.hypot(sx,sy,sz) || 1;
  const rx=sx/span, ry=sy/span, rz=sz/span;
  // Screen space is Y-down. Cross up with right to obtain forward.
  const fx = rz*vy-ry*vz, fy = rx*vz-rz*vx, fz = ry*vx-rx*vy;
  const fl = Math.hypot(fx,fy,fz) || 1;
  const nfl = sport === 'nfl';
  const waist = Math.min(0.98, (nfl ? 0.69 : 0.78) + (bulk - 1)*0.24);
  // The bottom closes against the shorts. Taper at the waist, flare out under
  // the arm pits. Pad height and width are separate from the player's build.
  function ring(k: number, height: number, wide: number, thick: number, slope: number) {
    const offset = k%2 ? N : 0;
    const before = N-offset;
    const cx=ox+hip.x+height*vx, cy=oy+hip.y+height*vy, cz=hip.d+height*vz;
    const w=width*wide, d=depth*thick/fl;
    for (let i=0; i<N; i++) {
      const p=strip[offset+i], u=X[i], f=Z[i];
      p.x=cx+rx*w*u+fx*d*f;
      p.y=cy+ry*w*u+fy*d*f;
      p.z=cz+rz*w*u+fz*d*f;
      p.u=u; p.v=height; p.f=f;
      p.light=toneOf(rx*u+fx/fl*f, -ry*u-fy/fl*f+slope, rz*u+fz/fl*f,0.01);
    }
    if (!k) return;
    for (let i=0; i<N; i++) {
      const j=(i+1)%N;
      const a=strip[before+i], c=strip[before+j], p=strip[offset+i], q=strip[offset+j];
      fill(b,a,c,p,sport,px>=63);
      fill(b,p,c,q,sport,px>=63);
    }
  }
  ring(0,-0.23,0,0,-1);
  ring(1,0,waist+0.05,1.03,-0.3);
  ring(2,0.22,waist,0.88,0.01);
  ring(3,0.67,nfl ? 0.92 : 0.99,1.07,0);
  ring(4,0.99,1.06,1.02,0.24);
  ring(5,nfl ? 1.18 : 1.15,nfl ? 0.86 : 0.76,0.66,0.81);
  ring(6,nfl ? 1.25 : 1.19,0,0,1);
}

// A foot has an instep even when seen heel-on. Splay the toe very slightly to
// either side in the player's own coordinates. The ankle anchor never moves.
export function boot(b: Buf, ox: number, oy: number, ankle: P2, toe: P2, px: number,
  facing: number, sign: number, part: number, bias: number, sport: Fit) {
  const shoe = sport === 'nba', r = Math.max(1.08, px*(shoe ? 0.032 : 0.028));
  const splay = sign * px * 0.023;
  const tip = {x:toe.x-splay*Math.sin(facing), y:toe.y + 0.34*r, d:toe.d+splay*Math.cos(facing)};
  const heel = {...ankle, y:ankle.y+0.15*r};
  if (px >= 39) {
    const sole = (p: P2) => ({x:p.x, y:p.y+Math.max(0.88,0.39*r), d:p.d-0.1*r});
    capsule(b,ox,oy,sole(heel),sole(tip),r*0.93,r*0.91,()=>SOLE,part,bias);
  }
  capsule(b,ox,oy,heel,tip,r,r*0.9,t=>t < 0.08 ? SOCK : px >= 63 && t < 0.32 ? TRIM : SHOE,part,bias+0.04);
  if (px >= 57) {
    const x=heel.x+(tip.x-heel.x)*0.46, y=heel.y+(tip.y-heel.y)*0.46;
    const d=heel.d+(tip.d-heel.d)*0.46+0.56*r;
    const tongue={x,y:y-r*0.64,d};
    capsule(b,ox,oy,tongue,{x,y,d:d+0.74*r},r*0.54,r*0.54,t=>t < 0.44 ? TRIM : SHOE,part,bias+0.2);
  }
}

// A palm with a thumb and curled fingers in the current depth buffer.
// Mid-court sprites retain their cheaper single-piece glove.
export function palm(b:Buf,ox:number,oy:number,wr:P2,hd:P2,r:number,view:View,
  glove:boolean,part:number,bias:number) {
  const dx=hd.x-wr.x, dy=hd.y-wr.y, dz=hd.d-wr.d;
  const w=r*(glove ? 1.11 : .92);
  const mat=glove ? GLOVE : SKIN;
  const across=Math.hypot(dx,dy) || 1;
  const sign=Math.cos(view.facing) < 0 ? -1 : 1;
  const align=sign*(part===5?1:-1);
  const joint=(t:number,u:number,z:number)=>({x:wr.x+t*dx-u*w*dy/across*align,
    y:wr.y+t*dy+u*w*dx/across*align,d:wr.d+t*dz+w*z});
  capsule(b,ox,oy,wr,joint(.64,0,0),w*.77,w*.98,()=>mat,part,bias);
  capsule(b,ox,oy,joint(.33,.53,.32),joint(.87,.8,.32),w*.45,w*.35,()=>mat,part,bias+.1);
  for (let i=0;i<4;i++) {
    const u=.51-i*.393;
    const lp=i===3?.93:i===1?1.18:1.07;
    capsule(b,ox,oy,joint(.53,u,0),joint(lp,u-.025,.05),w*.36,w*.317,
      t=>t>.8 && i===3 && !glove ? SKINDARK : mat,part,bias-.06);
  }
}

/** The trim stripe wraps around the side of the shorts or pants, never
 * painted across the thigh when seen from in front. */
export function panel(b:Buf,ox:number,oy:number,hip:P2,knee:P2,length:number,r:number,view:View,
  sign:number,part:number,nfl:boolean) {
  const sx=-Math.sin(view.facing)*sign, sz=Math.cos(view.facing)*sign;
  const point=(t:number)=>{
    const radius=r*(nfl?1.06-t*.29:1.12-t*.13);
    return {x:hip.x+(knee.x-hip.x)*t+sx*radius,
      y:hip.y+(knee.y-hip.y)*t+sz*radius*Math.sin(view.pitch),
      d:hip.d+(knee.d-hip.d)*t+sz*radius*Math.cos(view.pitch)};
  };
  const stripe=Math.max(.65,r*.154);
  capsule(b,ox,oy,point(.06),point(length*.94),stripe,stripe,()=>TRIM,part,.04);
}

/** Set the actual club code and back lettering, at inspection scale only.
 * Fit a complete word or omit it. Never cut off a letter midway. */
export function lettering(b:Buf,text:string,back:boolean,cx:number,cy:number,width:number,scale=1):boolean {
  const normalized=text.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
  const letters=(back ? normalized.replace(/ (JR\.?|SR\.?|II|III|IV)$/,'').split(' ').pop()! : normalized)
    .replace(/['’.-]/g,'');
  const columns=4*letters.length-1;
  if (columns*scale > width-3) scale=1;
  const size=columns*scale;
  if (!letters.length || size>width-3 || /[^A-Z]/.test(letters)) return false;
  const x=Math.round(cx-size/2), y=Math.round(cy-2.5*scale);
  if(x<1||x+size>=b.w||y<1||y+5*scale>=b.h) return false;
  // A crossing arm or the collar covers the lettering. Check coverage
  // first so a sharply tilted torso never gets isolated flecks.
  let count=0, seen=0;
  for (let k=0;k<letters.length;k++) {
    const rows=LETTERS[letters[k]];
    for(let i=0;i<5;i++) for(let j=0;j<3;j++) {
      if(rows[i][j]!=='1') continue;
      count++;
      if(b.slot[(y+i*scale)*b.w+x+(k*4+j)*scale]===JERSEY)seen++;
    }
  }
  if(seen<count*.9) return false;
  for(let k=0;k<letters.length;k++) {
    const rows=LETTERS[letters[k]];
    for(let i=0;i<5;i++)for(let j=0;j<3;j++) {
      if (rows[i][j] !== '1') continue;
      for (let dy=0; dy<scale; dy++) for (let dx=0; dx<scale; dx++) {
        const index=(y+i*scale+dy)*b.w+x+(k*4+j)*scale+dx;
        if(b.slot[index]===JERSEY) {
          b.slot[index]=NUM;
          b.tone[index]=1;
        }
      }
    }
  }
  return true;
}

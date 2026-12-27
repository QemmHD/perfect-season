// Codex (OpenAI). Card-only action keyframes. Same body, build, colours and equipment as the
// on-field rig. No team marks or downloaded headshots. The camera follows the head and working hand.
import type { Prop } from './equipment';
import { celebrate } from './poses';
import { drawBody, freeCanvas, type Look, type Sprite } from './body';
import { STAND, type Pose } from './rig';
import { pickFor } from '../../engine/sport';

export interface Shot {
  pose: Pose;
  facing: number;
  ballOffset?: number;
  arm?: 'L' | 'R';
  prop?: Prop;
}
// Set up a static card portrait by athletic role. No custom animation clips or
// downloadable likeness assets are needed. The non-throwing arm balances the pose.
type Arm = [number, number, number];
function arms(left: boolean, active: Arm, other: Arm) {
  const [shL, elL, abL] = left ? active : other;
  const [shR, elR, abR] = left ? other : active;
  return { shL, elL, abL, shR, elR, abR };
}
type Box = Record<string, number | null>;
/** The season determines the stance even when the same player appears at several positions.
 * Low crossover (0), cradle in traffic (1), shooting pocket (2), high gather (3). */
export function actionPose(look: Look, pos: string, variant: number, box: Box): number {
  const post = pos === 'C' || pos === 'PF';
  const power = look.app?.build === 'muscular' || look.wt >= 245;
  const pts = box.pts ?? 0, ast = box.ast ?? 0, threes = box.a3 ?? 0, rebounds = box.reb ?? 0;
  if (post) {
    if (power && threes < 3) return 1;
    if (rebounds >= 11 || (box.blk ?? 0) >= 2) return 3;
    return threes > 3 ? 2 : variant % 2 ? 3 : 1;
  }
  if (pos === 'SG' && pts >= 29 && threes < 5) return 3;
  if (power && rebounds > 6) return ast >= 8 ? 0 : 1;
  if (pts >= 29 && threes < 5) return 3;
  if (pos === 'PG' || ast >= 6 || (threes >= 7 && ast > 4)) return 0;
  if (pts >= 22) return (box.fta ?? 0) > 7 ? 3 : 2;
  return variant % 4;
}
export function compose(look: Look, pos: string, variant = 0, box: Box = {}): Shot {
  return pickFor<() => Shot>(look.sport, {
    nba: () => {
      const left = look.app?.hand === 'L';
      const style = actionPose(look, pos, variant, box);
      const active: Arm[] = [[-0.32, 1.48, 0.61], [-0.08, 2.02, 0.54], [0.97, 1.61, 0.58], [2.08, 0.81, 0.48]];
      const guide: Arm[] = [[0.63, 1.1, 0.33], [1.17, 0.55, 0.19], [-0.54, 1.24, 0.41], [0.44, 0.57, 0.59]];
      const dir = left ? -1 : 1;
      return {
        pose: { ...STAND, lean: [0.39, 0.29, 0.1, -0.07][style], side: dir * [0.21, -0.27, 0.03, 0.17][style],
          twist: dir * [-0.17, 0.21, -0.32, 0.18][style],
          crouch: 0.065, spread: 0.28, hipR: style === 0 ? 0.8 : 0.19, kneeR: 0.87,
          hipL: style === 3 ? 1.29 : 0.48, kneeL: 0.87,
          ...arms(left, active[style], guide[style]), nod: 0.3 },
        facing: Math.PI / 2 + dir * [-0.33, -0.26, 0.25, -0.22][style],
        prop: 'basketball', arm: left ? 'L' : 'R', ballOffset: [10, -2, -6, -5][style],
      };
    },
    nfl: () => {
      const qb = pos === 'QB';
      const back = ['WR', 'TE', 'RB'].includes(pos);
      const left = qb ? look.app?.hand === 'L' : pos === 'WR' || (pos === 'RB' && variant % 2 === 0);
      const stiff = pos === 'RB' && look.wt > 218;
      const line = look.wt > 260;
      const raise = !qb && !back && !line && variant % 3 === 1;
      const dir = left ? -1 : 1;
      return {
        pose: { ...STAND, lean: qb ? 0.02 : line ? 0.57 : 0.32, nod: 0.24, side: back ? -0.16 * dir : 0,
          crouch: 0.064, spread: 0.3, hipL: 0.96, kneeL: 1.14, hipR: -0.28, kneeR: 0.86, twist: (qb ? -0.47 : 0.22) * dir,
          ...arms(left, qb ? [1.52, 1.52, 0.58] : back ? [-0.28, 2.32, 0.12] : raise ? [2.65, 0.32, 0.48] : [0.64, 1.03, 0.41],
            stiff ? [1.12, 0.24, 0.46] : qb ? [0.82, 0.7, 0.2] : line ? [0.62, 1.25, 0.38] : [-0.8, 0.85, 0.36]) },
        facing: Math.PI / 2 - dir * (qb ? 0.35 : 0.28), arm: left ? 'L' : 'R',
        prop: qb ? 'pass' : back ? 'carry' : undefined,
      };
    },
    soccer: () => {
      const keeper = pos === 'GK';
      const left = look.app?.foot === 'L' || (look.app?.foot === 'B' && variant % 2 === 0);
      const attack = pos === 'ST' || pos === 'W';
      const dir = left ? -1 : 1;
      return {
        pose: { ...STAND, lean: keeper ? 0.13 : attack ? 0.35 : 0.12, twist: -0.31 * dir, side: -0.21 * dir, nod: 0.18,
          // The working boot comes through to control the ball. Keep the support foot low
          // and drive the opposite arm forward to counterbalance the raised knee.
          hipL: keeper ? .49 : left ? 1.52 : .14, kneeL: keeper ? .83 : left ? .75 : .48,
          hipR: keeper ? .34 : left ? .14 : 1.52, kneeR: keeper ? .64 : left ? .48 : .75, spread: 0.24,
          ...arms(!left, keeper ? [0.26, 1.64, -0.23] : attack ? [0.83, 1.29, 0.37] : [-0.3, 1.65, 0.35],
            keeper ? [0.16, 1.75, -0.19] : attack ? [-0.96, 0.71, 0.6] : [0.84, 0.55, 0.39]) },
        facing: keeper ? 1.43 : Math.PI / 2 + dir * 0.34,
        prop: keeper ? 'catch' : 'strike', arm: left ? 'L' : 'R',
      };
    },
  })();
}

export function withProp(look: Look, shot: Shot): Look {
  const { prop, arm, ballOffset } = shot;
  return { ...look, portrait: true, prop: prop && { prop, arm, ballOffset } };
}

/** Upper-body card crop. Fit the entire wingspan, preserve the centre of the
 * chest where practical and keep an overhead gather inside the card frame. */
export function cardCrop(sp: Pick<Sprite, 'ax' | 'bounds'>) {
  const b = sp.bounds!;
  const w = Math.max(96, b.right - b.left + 4);
  const h = Math.ceil(w / 0.96);
  const x = Math.max(2 - b.left, Math.min(w - 2 - b.right, Math.round(w/2 - sp.ax)));
  return { w,h,x, y: 3 - b.top };
}
export function drawPortrait(look: Look, pos: string, cheering: boolean, variant = 0, box: Box = {}): string {
  const shot: Shot = cheering ? { pose: celebrate(0.21), facing: 1.28 } : compose(look, pos, variant, box);
  const px = Math.round((cheering ? 96 : 121) * Math.max(0.94, Math.min(1.09, look.ht / 77)));
  const c = document.createElement('canvas');
  let sp: Sprite | undefined;
  try {
    sp = drawBody(withProp(look,shot), shot.pose, { facing: shot.facing, pitch: 0.055 }, px);
    const { w,h,x,y } = cardCrop(sp);
    c.width = w;
    c.height = h;
    const g = c.getContext('2d')!;
    g.imageSmoothingEnabled = false;
    g.drawImage(sp.canvas, x, y);
    return c.toDataURL();
  } finally {
    if (sp) freeCanvas(sp.canvas);
    freeCanvas(c);
  }
}

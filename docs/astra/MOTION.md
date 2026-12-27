# Athlete motion on court, field and pitch

Implemented by Codex (OpenAI) for Astra. The presentation layer lives in `src/game/pixel/motion.ts`. It consumes existing selections from `select-nba.ts`, `select-nfl.ts` and `select-soccer.ts`. Existing CMU recording credits remain in `src/data/mocap/index.json`. No new assets or services are required.

## What the player sees

* Jog, run and sprint keep the same leg leading when the athlete changes speed. Sprint contains two strides in a recording, the others one. The offsets of 0.18 strides for run and 0.10 for sprint relative to jog came from minimizing the difference between ankle paths across a cycle. A new rate advances on the very first frame.
* 3D blends the incoming bone directions with the last visible pose for 67 ms on a pace change and 105 ms when changing stance. Directions are normalized before applying body proportions and floor clearance once. Classic sprites use phase alignment and evenly spaced integer frame slots. A distant 20-frame loop at step 3 used to wrap from frame 1 back to 0. Fast carriers now get native sampling.
* A stationary running back stops cycling through a full run. A stationary dribbler has a grounded base. Both reuse the existing ready stance and ball arms. The 3D dribble follows the same continuous beat as the ball. Classic uses the five existing hand positions.
* In classic mode, the oldest players waiting for a new drawing get slots in the next frame. The same few players could previously use every slot throughout a camera pan. The existing first-drawing and carrier exceptions and canvas cache limits remain. A soccer dribbler gets priority within the budget. Offscreen reservations expire automatically.
* Rewinds, jumps, gaps of 120 ms or longer, hand-keyed poses and action clips clear the blend. Shots, catches, tackles, kicks, falls and get-ups keep their event timing. No simulation input, selector memo, randomness, replay check, saved setting or player record changes.

## Renderer integration

In each sport's `render.ts` keep `import { mocapJoints, mocapKey } from '../pixel/mocap';` and add the corresponding motion import below. Keep the existing `an.clip` guards, classic `mocapJoints` calls and cache keys. Replace each 3D `mocapJointsAt(...)` with `stride.joints(look)`. Consume the motion inside `sprite()` before another selection for the same athlete.

### Basketball

```ts
import { dribbleStance, motionFor, SpriteBudget } from '../pixel/motion';

const picked: Anim = over ? { key: over.key, pose: over.pose } : animOf(b, t, carrying, look, memo, shotAt);
const an = dribbleStance(picked, t, b.idx, b.bounce ?? 0, carrying && b.act === 'dribble' && b.h <= 0.05 && !over);
const stride = motionFor(memo, t, an);
const frame = an.clip ? stride.frame(an.step ?? 2, carrying) : 0;
// Inside the 3D path only
if (an.dribble !== undefined) j = dribbleArm(j, P.bounceHeight(b.bounce ?? 0));
```

### Football

```ts
import { carryStance, motionFor, SpriteBudget } from '../pixel/motion';

const an = carryStance(animOf(b, t, p, look, memo, this.aiming), t, b.id, b === p.carrier && b.act === 'carry' && p.phase === 'run');
const stride = motionFor(memo, t, an);
// Keep the original distance-based step calculation
const frame = an.clip ? stride.frame(step, b === p.carrier) : 0;
```

### Soccer

```ts
import { motionFor, SpriteBudget } from '../pixel/motion';

const an = animOf(b, t, look, memo);
const stride = motionFor(memo, t, an);
// In classic mode after the original distance-based step calculation
const frame = an.clip ? stride.frame(step, b.act === 'dribble') : 0;
```

### Classic drawing budget

Use `private budget = new SpriteBudget();`. Start each frame with `this.budget.begin(4);` or `this.budget.begin(dt > 0.025 ? 3 : 5);` in soccer. Immediately after the sprite lookup, use `if (spr) this.budget.cached(who);`. On cache miss, keep the previous fallback body and replace the budget check with the matching condition below. Remove the old decrement because `take` accounts for the drawing.

```ts
// Basketball
if (!this.budget.take(who, !last || carrying) && last) return { spr: last, ownLift: this.lastLift.get(who) ?? false };
// Football
if (!this.budget.take(who, !last || b === p.carrier) && last) return last;
// Soccer
if (!this.budget.take(who, !last, b.act === 'dribble') && last) {
  this.stats.stale++;
  return last;
}
```

## Checks and limits

`src/game/pixel/motion.test.ts` exercises the bundled motion data, carrier guards, action beats, rig proportions and fair scheduling. A separate 60 Hz numerical check sampled 120 starting phases with the 78-inch, 215-pound generic rig. Entries are the largest frame-to-frame root-mean-square displacement of the two ankles over the next 150 ms, expressed as a percentage of body height in local space. The new playback rate is the square root of the old-to-new clip speed ratio, clamped to 0.7–1.65.

| Change | Previous 3D | Astra 3D |
| --- | ---: | ---: |
| Jog to run | 24.1% | 5.9% |
| Run to sprint | 50.1% | 7.7% |
| Backpedal to shuffle | 31.3% | 8.9% |

An isolated V8 test of the three selectors with anonymous athletes, synthetic speed ramps and a 60 Hz clock measured peaks of 8.2%, 7.4% and 7.7% for the basketball, football and soccer carriers over 900 frames each. Stance changes and speed changes were included. These tests describe the skeleton before body-style adjustments, projection and occlusion. No physical iPhone frame-rate measurement is implied. Coarse poses on distant classic sprites and budgeted skips under load are intentional. Each 3D cursor retains at most two sampled frames, using the renderer memo as a weak key.

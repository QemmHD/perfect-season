// Codex (OpenAI), Astra. A device may submit a Canvas draw in 8 ms and spend
// several more frames compositing it. Measure both costs. Presentation only.
// This class has no path to the simulation, input, player ratings or saves.
import { type ArtScale, ART_C } from './art-scale';
import { modelMode } from './court3d/preference';

const medium = { ...ART_C, backing: 1.5 };
const sampleSize = 18;
export class MatchSurface {
  private previous = NaN;
  private warmup = 4;
  private delays: number[] = [];
  private work: number[] = [];
  private limit = Infinity;
  private slow = 0;
  private enabled = false;
  private ceiling = 0;

  // Each defensive turn owns new canvases. Keep only the measured cap for
  // the match or drill set. Menu time and the first draws never count.
  nextTurn() {
    this.previous = NaN;
    this.warmup = 4;
    this.delays.length = this.work.length = this.slow = 0;
  }

  // Keep forced high detail, classic and the art-pixel QA overrides exact.
  // Once reduced, don't resize a backing repeatedly in the same possession.
  scale(wanted: ArtScale, auto = modelMode() === 'auto'): ArtScale {
    this.enabled = auto && wanted.option === 'C' && wanted.backing > 1;
    if (!this.enabled) return wanted;
    this.ceiling = wanted.backing;
    return wanted.backing <= this.limit ? wanted : this.limit === 1 ? ART_C : medium;
  }

  get useFloor() { return this.enabled && this.limit < Infinity; }

  frame(start: number, end: number) {
    if (!this.enabled || this.limit === 1) return;
    const interval = start - this.previous;
    const cost = end - start;
    this.previous = start;
    // Skip construction, page wake, suspended loops and nonmonotonic clocks.
    if (this.warmup > 0) { this.warmup--; return; }
    if (!(interval > 0 && interval <= 500 && cost >= 0 && cost < 250)) return;
    this.delays.push(interval);
    this.work.push(cost);
    if (this.delays.length < sampleSize) return;
    const delay = this.delays.sort((a,b)=>a-b)[sampleSize >> 1];
    const draw = this.work.sort((a,b)=>a-b)[sampleSize >> 1];
    this.delays.length = this.work.length = 0;
    if ((delay > 43 && draw > 3) || draw > 28) this.limit = 1;
    else if ((delay > 34 && draw > 5) || draw > 18) {
      this.slow++;
      if (this.slow >= 2) {
        this.limit = this.limit < Infinity || this.ceiling <= 1.5 ? 1 : 1.5;
        this.slow = 0;
      }
    } else this.slow = 0;
  }
}

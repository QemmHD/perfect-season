// Codex (OpenAI), Astra. Spend spare frame time on smoother silhouettes.
// Measure only posing and drawing, never time between inputs or paused frames.
// A rolling median resists frame spikes, long GC pauses and coarse clocks.
// Camera projection, motion sampling, collisions and the game clock stay fixed.
const DENSITIES = [1, 1.25, 1.5, 1.8, 2.1, 2.5];
const WINDOW = 18;
export class DetailBudget {
  private rung = 3;
  private cheap = 0;
  private missed = 0;
  private times: number[] = [];
  get density() {
    return DENSITIES[this.rung];
  }
  get low() {
    return this.rung < 2;
  }
  get classic() {
    return this.missed >= 3;
  }
  record(ms: number) {
    if (!(ms >= 0 && ms < 750)) return;
    this.times.push(ms);
    if (this.times.length < WINDOW) return;
    this.times.sort((a, b) => a - b);
    const median = this.times[WINDOW >> 1];
    this.times.length = 0;
    if (median > 8.5 && this.rung > 0) {
      this.rung = Math.max(0, this.rung - (median > 17 ? 2 : 1));
      this.cheap = 0;
    } else if (median < 4.6 && this.rung < DENSITIES.length - 1) {
      if (++this.cheap >= 2) {
        this.rung++;
        this.cheap = 0;
      }
    } else this.cheap = 0;
    this.missed = this.rung === 0 && median > 23 ? this.missed + 1 : 0;
  }
}

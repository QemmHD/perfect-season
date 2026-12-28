// Codex (OpenAI) · local second side of a played Ultimate Team fixture.
// No account, settlement, transport or browser state in this contract.
export interface StopInput {
  /** Normalized screen-relative stick vector. Centre is 0,0. */
  x: number;
  y: number;
  /** Main action, secondary action and switch. True while held. */
  a: boolean;
  b: boolean;
  c: boolean;
  /** First frame, including quick touches that started and ended between ticks. */
  pressA: boolean;
  pressB: boolean;
  pressC: boolean;
  /** Optional single tap on the pitch, relative to its top left in CSS pixels. */
  tap?: { x: number; y: number };
}
export interface StopView {
  /** Dynamic control labels. Keep to seven letters when possible. */
  a: string;
  b: string;
  c: string;
  /** A short sport-specific match state, e.g. 3RD & 6, 82', 12 SEC. */
  clock: string;
  /** First-read instruction or contextual prompt, one line. */
  cue: string;
  /** 0..1 readiness of main action. */
  ready?: number;
  /** Optional secondary action readiness. */
  readyB?: number;
}
export interface StopFrame {
  /** Presentation only. The host owns the adaptive resolution across turns. */
  surface?: import('../pixel/surface').MatchSurface;
  w: number;
  h: number;
  safeTop: number;
  safeBottom: number;
  hudBottom: number;
  land: boolean;
  reduced: boolean;
  /** seconds from requestAnimationFrame */
  now: number;
}
export interface StopResult {
  /** One sport-specific drive mark accepted by Arcade e.g. 'X', 'TD', 'G'. */
  mark: string;
  /** Human-readable result, e.g. 'FORCED A MISS'. */
  title: string;
  detail?: string;
}
export interface StopSession {
  /** Call at 60 Hz. Once this returns a result, the host stops stepping. */
  step(input: StopInput): StopResult | null;
  /** Did a manual command actually reach the live play? A snap, select or late tap does not count. */
  readonly played: boolean;
  view(): StopView;
  /** Own backing store and artScale like your sport. Host supplies CSS layout. */
  draw(canvas: HTMLCanvasElement, frame: StopFrame): void;
  dispose(): void;
}

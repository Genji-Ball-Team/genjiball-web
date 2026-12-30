// How much is drawn, and the judge that picks it on "Auto" from the time between frames. Nobody should see it at work:
// during a round only the resolution moves, a little at a time. The rest waits for the end of the round or a menu.
// No change needs new shaders (stage.ts): that would stop the game for a moment.

export interface Look {
  /** Pixels drawn per CSS pixel. */
  ratio: number;
  /** Anti-aliasing (4x MSAA). */
  smooth: boolean;
  /** Real shadows; soft spots under everyone if not. */
  shadows: boolean;
  glow: boolean;
}
interface Level extends Look { /** Millions of pixels, at most. */ pixels: number }
/** Smooth edges go late: without them the thin things here (the island's edge, swords, a slash) break into dashes. */
export const LEVELS: readonly Level[] = [
  { ratio: 2, pixels: 8.3, smooth: true, shadows: true, glow: true },
  { ratio: 1.5, pixels: 3.7, smooth: true, shadows: true, glow: true },
  { ratio: 1.25, pixels: 2.1, smooth: true, shadows: true, glow: true },
  { ratio: 1, pixels: 1.2, smooth: true, shadows: true, glow: true },
  { ratio: 0.8, pixels: 0.75, smooth: true, shadows: false, glow: true },
  { ratio: 0.8, pixels: 0.6, smooth: false, shadows: false, glow: true },
  { ratio: 0.65, pixels: 0.4, smooth: false, shadows: false, glow: false },
];
export type Choice = Omit<Look, "ratio"> & { /** Percent of what "High" draws, each way. */ resolution: number };
export const PRESETS: Record<"low" | "medium" | "high", Choice> = {
  low: { resolution: 60, smooth: false, shadows: false, glow: false },
  medium: { resolution: 75, smooth: true, shadows: true, glow: true },
  high: { resolution: 100, smooth: true, shadows: true, glow: true },
};
/** Below this many millions of pixels it gets too coarse to play. */
const FEWEST = 0.25;
/** As low as it goes for more than 60 and for more than 120 frames a second: past that, sharp is worth more than the last few. */
const FOR_60 = LEVELS.length - 1, FOR_120 = 2, FOR_MORE = 1;
/** How much smaller one step of the resolution is, and how many there are below a level. */
const STEP = 0.95, STEPS = 8;

export interface Screen { width: number; height: number; ratio: number }
export const screen = (): Screen => ({ width: innerWidth, height: innerHeight, ratio: devicePixelRatio });
/** What a level comes to on this screen, `steps` down. */
export function lookOf(level: number, { width, height, ratio: most }: Screen, steps = 0): Look {
  const { ratio, pixels, smooth, shadows, glow } = LEVELS[level], area = (width * height) / 1e6;
  return { ratio: Math.min(most, Math.max(Math.min(ratio, most, Math.sqrt(pixels / area)) * STEP ** steps, Math.sqrt(FEWEST / area))), smooth, shadows, glow };
}
const full = (on: Screen) => lookOf(0, on).ratio;
export const lookFor = ({ resolution, ...rest }: Choice, on: Screen): Look => ({ ...rest, ratio: Math.max(full(on) * resolution / 100, Math.min(on.ratio, Math.sqrt(FEWEST * 1e6 / (on.width * on.height)))) });
export const resolutionOf = (look: Look, on: Screen) => Math.round((look.ratio / full(on)) * 100);
/** Roughly how much work that is. */
const work = ({ ratio, smooth, shadows, glow }: Look) => ratio ** 2 * (smooth ? 1.4 : 1) * (shadows ? 1.15 : 1) * (glow ? 1.1 : 1);

/** Chips that are sure to be slow start lower. Browsers may hide the name: then the first seconds in the menu find out. */
export function guess(chip: string) {
  if (/swiftshader|llvmpipe|software|basic render/i.test(chip)) return LEVELS.length - 1;
  if (/intel.*(hd|uhd) graphics/i.test(chip)) return 3;
  return /mali-(t|4|g[3-7]\d\b)|adreno[^\d]*[3-6]\d\d\b|powervr/i.test(chip) ? 2 : 0;
}

const WINDOW = 800, SETTLE = 400, SIXTY = 1000 / 60, FASTEST = 1000 / 500; // ms
const late = (gap: number, pace: number) => gap > pace * 1.08 + 0.6;

export class Auto {
  on = true;
  /** Steps of resolution below the level. */
  steps = 0;
  private gaps = new Float32Array(500);
  private count = 0;
  private spent = 0;
  /** The shortest time between frames so far: what the screen can do. */
  private pace = SIXTY;
  /** Slower than the screen, but going lower doesn't help. */
  private accepted = 0;
  private slow = 0;
  private good = 0;
  /** What was too much, and how often. After twice it isn't tried again. */
  private failed = new Map<string, number>();
  /** Where it was when frames began to come late, and how late. */
  private fall: { level: number; steps: number; gap: number } | null = null;

  constructor(public level: number, private best: number, private see: () => Screen, private changed: () => void) {
    this.level = Math.min(LEVELS.length - 1, Math.max(best, Math.round(level)));
    this.wait(2500); // the page is still loading
  }
  get look() { return lookOf(this.level, this.see(), this.steps); }

  /** Forgets the frames so far, and the ones in the next `ms`: they say nothing about the drawing. */
  wait(ms = 0) {
    this.count = 0;
    this.spent = -ms;
  }

  /** After every frame. `free`: no round is being played, so everything may change. */
  frame(gap: number, free: boolean) {
    if (!this.on) return;
    if (gap > 1000) return this.wait(); // the page was away
    this.spent += gap;
    if (this.spent <= gap) return;
    if (this.count < this.gaps.length) this.gaps[this.count++] = gap;
    if (this.spent < WINDOW || (this.count < 10 && this.spent < WINDOW * 2.5)) return;
    const gaps = this.gaps.subarray(0, this.count).sort(), middle = gaps[gaps.length >> 1];
    let sum = 0;
    // without the two longest: one hitch is no reason
    for (let i = 0; i < gaps.length - 2; i++) sum += gaps[i];
    this.wait();
    this.judge(sum / (gaps.length - 2), middle, free);
  }

  private judge(gap: number, middle: number, free: boolean) {
    this.pace = Math.min(this.pace, Math.max(FASTEST, middle));
    if (!late(gap, this.pace)) {
      this.slow = this.accepted = 0;
      this.fall = null;
      // going up takes long, and longer still during a round
      if (++this.good >= (free ? 10 : 40)) this.up(free);
      return;
    }
    this.good = 0;
    if (gap < this.accepted * 1.25 || ++this.slow < 2) return;
    this.slow = 0;
    this.down(gap, free);
  }

  private down(gap: number, free: boolean) {
    if (!this.fall) this.failed.set(this.name(), (this.failed.get(this.name()) ?? 0) + 1);
    this.fall ??= { level: this.level, steps: this.steps, gap };
    const last = late(gap, SIXTY) ? FOR_60 : late(gap, SIXTY / 2) ? FOR_120 : FOR_MORE, steps = last === FOR_60 ? STEPS : last * 2;
    if (!free) {
      if (this.steps < steps && this.level <= last && this.lighter(this.level, this.steps + 1)) return this.set(this.level, this.steps + 1);
    } else {
      const next = this.nextDown(this.level), further = gap > SIXTY * 2.5 ? this.nextDown(next) : next;
      if (next !== this.level && next <= last) return this.set(Math.min(further, last), 0);
    }
    this.accepted = gap;
    // nothing left to try. If all that didn't help, the drawing isn't what's slow
    if (free && gap > this.fall.gap * 0.9) this.set(this.fall.level, this.fall.steps);
    if (free) this.fall = null;
  }
  private up(free: boolean) {
    this.good = 0;
    if (this.steps) return this.steps > 0 && this.allowed(this.level, this.steps - 1) ? this.set(this.level, this.steps - 1) : undefined;
    if (!free) return;
    const now = work(this.look);
    for (let i = this.level - 1; i >= this.best; i--) if (work(lookOf(i, this.see())) > now * 1.08) return this.allowed(i, 0) ? this.set(i, 0) : undefined;
  }

  /** A round is over, or a menu is open: a resolution that had to go far down is changed for a level that needs less. */
  settle() {
    if (!this.on || this.steps < 3) return;
    const now = work(this.look);
    for (let i = this.level + 1; i < LEVELS.length; i++) {
      const next = work(lookOf(i, this.see()));
      if (next > now * 1.05) continue;
      if (next > now * 0.75) this.set(i, 0);
      return;
    }
  }

  private name = (level = this.level, steps = this.steps) => `${level} ${steps}`;
  private allowed = (level: number, steps: number) => (this.failed.get(this.name(level, steps)) ?? 0) < 2;
  private lighter = (level: number, steps: number) => work(lookOf(level, this.see(), steps)) < work(this.look) * 0.97;
  /** The next level that makes a difference on this screen. */
  private nextDown(from: number) {
    const now = work(lookOf(from, this.see()));
    for (let i = from + 1; i < LEVELS.length; i++) if (work(lookOf(i, this.see())) < now * 0.92) return i;
    return from;
  }
  private set(level: number, steps: number) {
    if (level === this.level && steps === this.steps) return;
    this.level = level;
    this.steps = steps;
    this.wait(SETTLE);
    this.changed();
  }
}

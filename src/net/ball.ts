// The ball as it's drawn online. It flies in the time of whoever it's after, so someone else's ball only sets off once they can
// see it coming, about a ping later. It never hangs in the air for that: on your screen it leaves right away, just as much
// slower as it takes to arrive when the real one does.
import { flyBall, type Ball } from "../sim/ball.ts";
import { TICK, add, clamp, dist, len, mix, mul, sub, type Vec } from "../sim/math.ts";
import type { Rules } from "../sim/rules.ts";

/** How much slower or faster it may be drawn, and what it is at most while it's ahead of the real one. */
const SLOWEST = 0.3, FASTEST = 1.3, AHEAD = 0.95;
/** A correction fades: this share of it every tick, but never faster than this share of the ball's own speed. What's farther off jumps. */
const EASE = 0.15, PULL = 0.35, FAR = 15;
/** With this many ticks to catch up it doesn't try to. */
const LATE = 4;
/** The same bounce twice: this close, in this many ticks. */
const SAME = 3, RECENT = 60;

export const copyOf = (b: Ball): Ball => ({ ...b, at: [...b.at], dir: [...b.dir], ghost: b.ghost && { ...b.ghost } });
export interface Touch { kind: "bounce" | "skim"; at: Vec }
/** At most this far that way. */
const most = (v: Vec, metres: number) => mul(v, Math.min(1, metres / Math.max(1e-9, len(v))));

export class BallShown {
  at: Vec | null = null;
  flight = -1;
  /** What it touched this tick, where it's ahead of the real one. */
  touched: Touch[] = [];
  /** The one that's drawn, after `shown` ticks of this flight: `ball` is at the last whole one. */
  private ball: Ball | null = null;
  private shown = 0;
  /** The real one, as last known, and the ticks it has flown by now. */
  private base: Ball | null = null;
  private known = 0;
  private real = 0;
  /** Until the real one sets off. */
  private wait = 0;
  /** From where it should be to where it's drawn. */
  private off: Vec = [0, 0, 0];
  private before: (Touch & { left: number })[] = [];
  /** For where the real one is known to have missed. */
  private missing: Rules;
  constructor(private rules: Rules) {
    this.missing = { ...rules, hitRadius: 0 };
  }

  /** A flight that starts now, and really starts `wait` ticks later. */
  launch(ball: Ball, flight: number, wait = 0) {
    const { at } = this;
    this.flight = flight;
    this.ball = copyOf(ball);
    this.base = copyOf(ball);
    this.known = this.shown = this.real = 0;
    this.wait = wait;
    this.off = at && dist(at, ball.at) < FAR ? sub(at, ball.at) : [0, 0, 0];
  }
  /** No ball. Flights up to this one are over. */
  none(flight: number) {
    this.flight = flight;
    this.ball = this.base = this.at = null;
    this.off = [0, 0, 0];
  }
  /** What's known of the real one: `ball` as it was after `known` ticks, of the `real` it has flown by now. */
  know(ball: Ball | null, flight: number, known: number, real: number, wait = 0) {
    if (flight < this.flight) return;
    if (!ball) return this.none(flight);
    if (flight > this.flight || !this.ball) {
      this.launch(ball, flight, wait);
      this.known = this.shown = known;
    } else if (known !== this.known) {
      this.base = copyOf(ball);
      this.known = known;
    }
    this.real = real;
    if (real > 0) this.wait = 0;
  }
  /** It turned out to be this much elsewhere: that fades instead of a jump. */
  nudge(by: Vec) {
    this.off = add(this.off, by);
    if (len(this.off) > FAR) this.off = [0, 0, 0];
  }
  /** One tick on, at someone's `eye`. */
  step(eye: Vec | null) {
    this.touched = [];
    this.before = this.before.filter((t) => --t.left > 0);
    const { base } = this;
    if (!base || !this.ball || !eye) return;
    // both have to be there at the same time
    const togo = (b: Ball) => Math.max(0, dist(b.at, eye) - this.rules.hitRadius) / Math.max(0.1, b.speed * TICK);
    const left = togo(this.ball) - (this.shown % 1), real = togo(base) - (this.real - this.known) + this.wait;
    this.wait = Math.max(0, this.wait - 1);
    let to = this.shown + (left > 1 && real > 1 ? clamp(left / real, SLOWEST, this.shown > this.real + 1 ? AHEAD : FASTEST) : 1);
    while (to >= Math.floor(this.shown) + 1) {
      if (this.fly(this.ball, eye, this.shown < this.known, true)) {
        // there: from here on it only follows them
        to = this.shown = Math.floor(this.shown);
        break;
      }
      this.shown = Math.floor(this.shown) + 1;
    }
    this.shown = to;
    if (this.known) this.settle(this.ball, base, eye);
    const next = copyOf(this.ball), { at } = this.ball;
    if (this.shown % 1) this.fly(next, eye, this.shown < this.known);
    this.at = add(mix(at, next.at, this.shown % 1), this.off);
    this.fade(this.ball);
  }
  /** Your own ball: just as it is. */
  yours(ball: Ball, flight: number) {
    if (flight !== this.flight) this.launch(ball, flight);
    this.touched = [];
    this.ball = copyOf(ball);
    this.at = add(ball.at, this.off);
    this.fade(ball);
  }
  /** The real one touched something. False when that was already seen. */
  isNew({ kind, at }: Touch) {
    const i = this.before.findIndex((t) => t.kind === kind && dist(t.at, at) < SAME);
    if (i >= 0) this.before.splice(i, 1);
    return i < 0;
  }

  private fade({ speed }: Ball) {
    this.off = sub(this.off, most(mul(this.off, EASE), speed * TICK * PULL));
  }
  /** A bit closer to the real one's path. Whichever of them is behind is flown on to where the other is. */
  private settle(ball: Ball, base: Ball, eye: Vec) {
    const real = copyOf(base), drawn = copyOf(ball), ticks = Math.floor(this.shown) - this.known;
    if (ticks < -LATE) {
      this.shown = this.known;
      this.nudge(sub(ball.at, real.at));
      this.ball = real;
      return;
    }
    for (let i = 0; i < Math.abs(ticks) && !this.fly(ticks > 0 ? real : drawn, eye, ticks < 0); i++);
    const gap = sub(real.at, drawn.at);
    if (len(gap) < 0.01) return void (ticks >= 0 && (this.ball = real));
    ball.at = add(ball.at, most(mul(gap, EASE), ball.speed * TICK * PULL));
    ball.dir = mix(ball.dir, sub(add(ball.dir, real.dir), drawn.dir), EASE);
    if (ticks >= 0) ball.speed = real.speed;
  }
  /** One tick. True when it's there. */
  private fly(ball: Ball, eye: Vec, misses: boolean, tell = false) {
    const { bounces, skims, hit } = flyBall(ball, eye, eye, true, misses ? this.missing : this.rules);
    if (tell) for (const [kind, all] of [["bounce", bounces], ["skim", skims]] as const) for (const at of all) {
      this.touched.push({ kind, at });
      this.before.push({ kind, at, left: RECENT });
    }
    return hit;
  }
}

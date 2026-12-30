// The ball as it's drawn online. It flies in the time of whoever it's after, so someone else's ball only sets off once they can
// see it coming, about a ping later. It never hangs in the air for that: on your screen it leaves right away, just as much
// slower as it takes to arrive when the real one does.
import { flyBall, type Ball } from "../sim/ball.ts";
import { TICK, add, clamp, dist, len, mix, mul, sub, type Vec } from "../sim/math.ts";
import type { Rules } from "../sim/rules.ts";

const SLOWEST = 0.3, FASTEST = 1.3;
/** A correction fades: so much of it is left after a tick. What's farther off isn't smoothed. */
const LEFT = 0.85, FAR = 15;
/** The same bounce twice: this close, in this many ticks. */
const SAME = 3, RECENT = 60;

export const copyOf = (b: Ball): Ball => ({ ...b, at: [...b.at], dir: [...b.dir], ghost: b.ghost && { ...b.ghost } });
export interface Touch { kind: "bounce" | "skim"; at: Vec }

export class BallShown {
  at: Vec | null = null;
  flight = -1;
  /** What it touched this tick, where it's ahead of the real one. */
  touched: Touch[] = [];
  /** The real one as last known, after `known` ticks of this flight. */
  private base: Ball | null = null;
  private known = 0;
  /** Ticks into the flight: the one that's drawn, and the real one. */
  private shown = 0;
  private real = 0;
  /** Until the real one sets off. */
  private wait = 0;
  private off: Vec = [0, 0, 0];
  private told = 0;
  private before: (Touch & { left: number })[] = [];
  constructor(private rules: Rules) {}

  /** A flight that starts now, and really starts `wait` ticks later. */
  launch(ball: Ball, flight: number, wait = 0) {
    const { at } = this;
    this.flight = flight;
    this.base = copyOf(ball);
    this.known = this.shown = this.real = this.told = 0;
    this.wait = wait;
    this.off = at && dist(at, ball.at) < FAR ? sub(at, ball.at) : [0, 0, 0];
  }
  /** No ball. Flights up to this one are over. */
  none(flight: number) {
    this.flight = flight;
    this.base = this.at = null;
    this.off = [0, 0, 0];
  }
  /** What's known of the real one: `ball` as it was after `known` ticks, of the `real` it has flown by now. */
  know(ball: Ball | null, flight: number, known: number, real: number, eye: Vec, wait = 0) {
    if (flight < this.flight) return;
    if (!ball) return this.none(flight);
    if (flight > this.flight || !this.base) {
      this.launch(ball, flight, wait);
      this.known = known;
      this.shown = real;
      this.told = Math.floor(real);
    } else if (known !== this.known) {
      const was = this.fly(eye);
      this.base = copyOf(ball);
      this.known = known;
      this.shown = Math.max(this.shown, known);
      this.nudge(sub(was, this.fly(eye)));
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
    if (!base || !eye) return;
    this.wait = Math.max(0, this.wait - 1);
    // both have to be there at the same time
    const all = Math.max(0, dist(base.at, eye) - this.rules.hitRadius) / Math.max(1, base.speed * TICK) + this.known;
    const left = all - this.shown, real = all - this.real + this.wait;
    this.shown += left > 1 && real > 1 ? clamp(left / real, SLOWEST, FASTEST) : 1;
    this.at = add(this.fly(eye, true), this.off);
    this.off = mul(this.off, LEFT);
  }
  /** Your own ball: just as it is. */
  yours(ball: Ball, flight: number) {
    if (flight !== this.flight) this.launch(ball, flight);
    this.touched = [];
    this.base = copyOf(ball);
    this.at = add(ball.at, this.off);
    this.off = mul(this.off, LEFT);
  }
  /** The real one touched something. False when that was already seen. */
  isNew({ kind, at }: Touch) {
    const i = this.before.findIndex((t) => t.kind === kind && dist(t.at, at) < SAME);
    if (i >= 0) this.before.splice(i, 1);
    return i < 0;
  }

  private fly(eye: Vec, tell = false): Vec {
    const ball = copyOf(this.base!), ahead = this.shown - this.known, whole = Math.floor(ahead);
    if (ahead <= 0) return ball.at;
    let from = ball.at;
    for (let i = 1; i <= whole + 1; i++) {
      from = ball.at;
      const { bounces, skims, hit } = flyBall(ball, eye, eye, true, this.rules), tick = this.known + i;
      if (tell && i <= whole && tick > this.told) {
        this.told = tick;
        for (const [kind, all] of [["bounce", bounces], ["skim", skims]] as const) for (const at of all) this.touch(kind, at);
      }
      if (hit) return i <= whole ? ball.at : mix(from, ball.at, ahead - whole);
    }
    return mix(from, ball.at, ahead - whole);
  }
  private touch(kind: Touch["kind"], at: Vec) {
    this.touched.push({ kind, at });
    this.before.push({ kind, at, left: RECENT });
  }
}

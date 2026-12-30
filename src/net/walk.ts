// Where someone else is drawn. What they do comes in unevenly: nothing for a few ticks, then a few at once. So they walk on at their
// own speed, and are drawn gently to where they really are.
import { add, dist, mul, sub, type Vec } from "../sim/math.ts";

/** This share of the way to the real place every tick. Farther off than this many metres is a teleport. */
const PULL = 0.2, FAR = 3;

export class Walk {
  at: Vec = [0, 0, 0];
  /** `real` is where they are now, `move` how far they go in a tick. */
  step(real: Vec, move: Vec) {
    const on = add(this.at, move);
    this.at = dist(on, real) > FAR ? [...real] : add(on, mul(sub(real, on), PULL));
  }
}

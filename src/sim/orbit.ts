// Anti-orbit (v1.3.3, src/features/anti-orbit.opy): who keeps a slow ball circling round them for too long falls asleep.
// The longer it goes on, the shorter it is allowed.
import type { Ball } from "./ball.ts";
import { Rule, dist, ticks, type Vec } from "./math.ts";
import type { Rules } from "./rules.ts";

const FEW = 0.25, MOST_PENALTY = 0.25, MOST_HEAT = 0.2; // the pressure counts up every so many seconds

export class Orbit {
  private near = 0;
  private penalty = 0;
  private heat = 0;
  private wait = 0;
  private state: "idle" | "looking" | "counting" | "done" = "idle";
  private presses = new Rule(FEW);
  private cools = new Rule(0.5);
  constructor(private rules: Rules) {}

  reset() {
    this.near = this.penalty = this.heat = 0;
  }
  /** After every tick. True when this player has to sleep. */
  step(eye: Vec, ball: Ball | null, chased: boolean, asleep: boolean): boolean {
    const { orbitRadius, orbitSpeed, orbitTimer, orbitMin } = this.rules;
    if (this.cools.due(!!ball && !chased && !asleep && this.heat > 0)) this.cool();
    const presses = this.presses.due(!!ball && chased);
    if (!ball || !chased) {
      this.state = "idle";
      return false;
    }
    const inside = dist(ball.at, eye) < orbitRadius, orbits = inside && ball.speed < orbitSpeed;
    if (presses) this.press(inside);
    if (this.state === "idle") this.wait = 0;
    if (this.state === "done" || --this.wait > 0) return false;
    if (this.state === "counting") {
      this.state = "done";
      return orbits;
    }
    this.state = orbits ? "counting" : "looking";
    this.wait = ticks(orbits ? Math.max(orbitMin, orbitTimer - (this.penalty + this.heat) * 5) : 0.1);
    return false;
  }
  private press(inside: boolean) {
    const by = this.rules.orbitPressure / 100;
    if (!inside) {
      this.near = Math.max(0, this.near - 0.5);
      this.penalty = Math.max(0, this.penalty - 0.02);
      return;
    }
    this.near += FEW;
    if (this.near <= 2.5) return;
    this.penalty = Math.min(MOST_PENALTY, this.penalty + by);
    this.heat = Math.min(MOST_HEAT, this.heat + by * 0.2);
  }
  /** While the ball is after someone else. */
  private cool() {
    this.heat = Math.max(0, this.heat - 0.002);
    this.penalty = Math.max(0, this.penalty - 0.005);
    this.near = 0;
  }
}

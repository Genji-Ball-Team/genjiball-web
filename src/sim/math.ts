// Vectors as [x, y, z] in metres (y is up), seeded randomness, and Workshop timing.

export type Vec = [number, number, number];

export const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: Vec, k: number): Vec => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: Vec) => Math.hypot(a[0], a[1], a[2]);
export const dist = (a: Vec, b: Vec) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export const mix = (a: Vec, b: Vec, t: number): Vec => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const flat = (a: Vec): Vec => [a[0], 0, a[2]];
export const isZero = (a: Vec) => !a[0] && !a[1] && !a[2];
/** Unit length; a zero vector stays zero. */
export const unit = (a: Vec): Vec => {
  const l = len(a);
  return l ? mul(a, 1 / l) : [0, 0, 0];
};
export const towards = (from: Vec, to: Vec): Vec => {
  const x = to[0] - from[0], y = to[1] - from[1], z = to[2] - from[2], l = Math.hypot(x, y, z), k = l ? 1 / l : 0;
  return l ? [x * k, y * k, z * k] : [0, 0, 0];
};
export const clamp = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));

const RAD = Math.PI / 180;
/** Degrees between two directions. */
export function angle(a: Vec, b: Vec) {
  const la = len(a), lb = len(b), i = la ? 1 / la : 0, j = lb ? 1 / lb : 0;
  return Math.acos(clamp(a[0] * i * (b[0] * j) + a[1] * i * (b[1] * j) + a[2] * i * (b[2] * j), -1, 1)) / RAD;
}
/** Workshop angles in degrees: 0 is +z, 90 is +x, and pitch is positive looking down. */
export const yawOf = (d: Vec) => Math.atan2(d[0], d[2]) / RAD;
export const fromAngles = (yaw: number, pitch: number): Vec =>
  [Math.sin(yaw * RAD) * Math.cos(pitch * RAD), -Math.sin(pitch * RAD), Math.cos(yaw * RAD) * Math.cos(pitch * RAD)];

/** Turns `from` towards `to` by at most `degrees`. */
export function turn(from: Vec, to: Vec, degrees: number): Vec {
  const a = unit(from), b = unit(to), gap = angle(a, b);
  if (gap <= degrees || gap < 1e-4) return b;
  let axis = cross(a, b);
  if (len(axis) < 1e-6) axis = cross(a, Math.abs(a[1]) < 0.99 ? [0, 1, 0] : [1, 0, 0]);
  axis = unit(axis);
  const c = Math.cos(degrees * RAD), s = Math.sin(degrees * RAD);
  return add(add(mul(a, c), mul(cross(axis, a), s)), mul(axis, dot(axis, a) * (1 - c)));
}

/** Moves straight towards `goal` by at most `step`: what the Workshop's "chase at rate" does in a tick. */
export function chase(value: Vec, goal: Vec, step: number): Vec {
  const gap = sub(goal, value), l = len(gap);
  return l <= step ? [...goal] : add(value, mul(gap, step / l));
}

export class Random {
  constructor(private seed: number) {}
  /** 0 up to 1 (mulberry32). */
  next() {
    this.seed = (this.seed + 0x6d2b79f5) | 0;
    let t = Math.imul(this.seed ^ (this.seed >>> 15), 1 | this.seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  real = (low: number, high: number) => low + (high - low) * this.next();
  /** A whole number, both ends included. */
  int = (low: number, high: number) => low + Math.floor(this.next() * (high - low + 1));
  pick = <T>(from: readonly T[]): T | undefined => from[Math.floor(this.next() * from.length)];
}

/** Overwatch servers run at 62.5 Hz, so every wait lands on a 0.016 s grid. */
export const TICK = 0.016;
export const ticks = (seconds: number) => Math.max(1, Math.ceil(seconds / TICK - 1e-6));

/**
 * A Workshop rule "conditions, actions, Wait, Loop If Condition Is True": it runs when its condition becomes true,
 * and again after every wait for as long as it still is.
 */
export class Rule {
  private left = 0;
  private running = false;
  private was = false;
  constructor(private wait = 0, private loops = true) {}
  /** True on the ticks the actions run. */
  due(condition: boolean) {
    let due = false;
    if (this.running && --this.left <= 0) {
      due = this.loops && condition;
      this.running = due;
    }
    if (!this.running && condition && !this.was) {
      due = true;
      this.running = this.loops;
    }
    if (due) this.left = ticks(this.wait);
    this.was = condition;
    return due;
  }
  stop() {
    this.running = false;
  }
  /** Changes the wait that is running now and the later ones. */
  waitFor(seconds: number) {
    this.wait = seconds;
    this.left = ticks(seconds);
  }
}

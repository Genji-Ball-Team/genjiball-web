// The ball, as in v1.3.3. test/ball.test.ts replays its usual one ("modern" motion, "original" physics) against a ball recorded
// in Overwatch. The recording has no island bounces, so those are not checked: here the ball's path is swept, and mirrored
// where it meets the island. The other motions and engines follow v1.3.3's code (src/core/ball-physics.opy) but were never
// compared with a recording.
import { TICK, add, angle, chase, dist, dot, mix, mul, sub, ticks, unit, type Vec } from "./math.ts";
import { DEFAULTS, waterOf, type Rules } from "./rules.ts";

export const SPAWN: Vec = [0, 1.199, 0];
/** Half the island's width; its top is at y = 0. */
export const ISLAND = 20;
/** Measured: the ball moves 16/17 of the way between its old direction and the steered one. */
const BLEND = 16 / 17;
const MAX_BOUNCES = 4;
const LEGACY_RAPID = 0.5;
const ASTRO_KEEP = 0.93, ASTRO_TURN = 3;
/** Anti-ghost: close to the target, a ball that keeps missing turns faster. Checked every so often. */
const GHOST = { every: 0.05, range: 7, angle: 35, rate: 4, closer: 0.05, stalled: 0.15 };

export interface Ball {
  at: Vec;
  /** Shrinks in sharp turns, as in v1. In "astro" motion it is the velocity in m/s. */
  dir: Vec;
  speed: number;
  /** Ticks left of the faster turn after a deflect. */
  curve: number;
  /** Seconds since a deflect, for the experimental engine. */
  age?: number;
  ghost?: Ghost;
}
interface Ghost { raised: boolean; was: number; stalled: number; wait: number }
const freshGhost = (): Ghost => ({ raised: false, was: Infinity, stalled: 0, wait: 1 });
export interface Flight { hit: boolean; bounces: Vec[]; skims: Vec[] }

export const spawnBall = (eye: Vec, speed: number): Ball => ({ at: [...SPAWN], dir: unit(sub(eye, SPAWN)), speed, curve: 0 });

const steers = ({ motion }: Rules) => motion === "modern" || motion === "rapid";
const isExperimental = (rules: Rules) => steers(rules) && rules.engine === "experimental";

export function deflectBall(ball: Ball, facing: Vec, rules: Rules = DEFAULTS) {
  if (rules.motion === "astro") ball.dir = mul(facing, ball.speed);
  else if (rules.engine === "experimental") ball.dir = keepSome(ball.dir, facing, rules);
  else ball.dir = [...facing];
  ball.speed = Math.min(rules.maxSpeed, ball.speed * rules.perDeflect);
  ball.age = 0;
  ball.ghost = { ...freshGhost(), wait: ball.ghost?.wait ?? 1 };
  if (rules.motion === "modern" && rules.engine !== "experimental") ball.curve = Math.ceil(rules.curveTime / TICK);
}
/** The experimental engine: a deflect keeps a bit of the direction the ball came in with, more when it came from the side. */
function keepSome(dir: Vec, facing: Vec, { incomingMin, incomingMax }: Rules) {
  const came = unit(dir), off = angle(came, facing), side = Math.min(off, 180 - off) / 90;
  return unit(mix(facing, came, (incomingMin + side * (incomingMax - incomingMin)) / 100));
}
/** The experimental engine: the share of the turn rate, `age` seconds after a deflect. */
function homing(age: number, { homingStart, homingHold, homingRamp }: Rules) {
  const start = homingStart / 100, along = (age - homingHold / 1000) / (homingRamp / 1000);
  return along < 0 ? start : along < 1 ? start + along * (1 - start) : 1;
}
/** And how far along that is after a bounce. */
function ageAfterBounce({ homingStart, homingHold, homingRamp, surfaceHoming }: Rules) {
  const start = homingStart / 100, along = (surfaceHoming / 100 - start) / Math.max(0.01, 1 - start);
  return homingHold / 1000 + (homingRamp / 1000) * Math.max(0, Math.min(1, along));
}

function antiGhost(ball: Ball, eye: Vec, { antiGhost, motion }: Rules) {
  if (antiGhost === "off" || motion !== "modern") return;
  const g = (ball.ghost ??= freshGhost());
  if (--g.wait > 0) return;
  g.wait = ticks(GHOST.every);
  const gap = dist(ball.at, eye);
  if (gap > GHOST.range) return void (ball.ghost = { ...freshGhost(), wait: g.wait });
  if (antiGhost === "steer") return void (g.raised = angle(ball.dir, sub(eye, ball.at)) >= GHOST.angle);
  g.stalled = gap >= (g.was === Infinity ? gap : g.was) - GHOST.closer ? g.stalled + GHOST.every : 0;
  g.was = gap;
  g.raised = g.stalled >= GHOST.stalled;
}
function turnRate(ball: Ball, rules: Rules) {
  if (rules.motion === "rapid") return rules.rapidTurnRate;
  const rate = ball.curve > 0 ? rules.curveRate : rules.turnRate;
  return ball.ghost?.raised ? Math.max(rate, GHOST.rate) : rate;
}

/** One tick towards a target whose eye moves from `eyeFrom` to `eyeTo`. On a hit the ball stops there. */
export function flyBall(ball: Ball, eyeFrom: Vec, eyeTo: Vec, solid = true, rules: Rules = DEFAULTS): Flight {
  let faster = towardsSpeed(ball.speed, rules);
  const goal = unit(sub(eyeTo, ball.at)), water = waterOf(rules);
  antiGhost(ball, eyeTo, rules);
  if (isExperimental(rules)) ball.age = (ball.age ?? Infinity) + TICK;
  let heading: Vec, left = ball.speed * TICK, time = 0;
  if (rules.motion === "retro") {
    // straight at the target, through everything
    ball.dir = heading = goal;
    solid = false;
  } else if (rules.motion === "astro") {
    // the direction is a velocity: it's pulled to the target, and the ball swings round it
    const old = ball.dir, closing = Math.max(0, dot(old, goal)), pull = Math.sqrt(Math.max(0, (ball.speed - closing) * ball.speed)) * ASTRO_TURN;
    ball.dir = chase(old, add(mul(old, ASTRO_KEEP), sub(eyeTo, ball.at)), pull * TICK);
    heading = unit(mix(old, ball.dir, BLEND));
    left = Math.hypot(...old) * TICK;
  } else if (rules.engine === "legacy") {
    ball.dir = unit(add(ball.dir, mul(goal, turnRate(ball, rules) * TICK)));
    heading = ball.dir;
    faster = Math.min(faster, rules.maxSpeed);
    left = faster * TICK * (rules.motion === "rapid" ? LEGACY_RAPID : 1);
  } else {
    const rate = turnRate(ball, rules) * (isExperimental(rules) ? homing(ball.age!, rules) : 1);
    const steered = chase(ball.dir, goal, rate * TICK);
    heading = unit(mix(ball.dir, steered, BLEND));
    ball.dir = steered;
  }
  ball.speed = faster;
  ball.curve = Math.max(0, ball.curve - 1);
  const bounces: Vec[] = [], skims: Vec[] = [];
  for (let i = 0; i < MAX_BOUNCES; i++) {
    const move = mul(heading, left);
    const eye = mix(eyeFrom, eyeTo, time);
    const reach = reachAt(ball.at, move, eye, eyeTo, rules.hitRadius);
    const wall = solid ? wallAt(ball.at, move, water) : null;
    if (reach !== null && (!wall || reach <= wall.t)) {
      ball.at = add(ball.at, mul(move, reach));
      return { hit: true, bounces, skims };
    }
    if (!wall) {
      ball.at = add(ball.at, move);
      return { hit: false, bounces, skims };
    }
    ball.at = add(ball.at, mul(move, wall.t));
    if (wall.water) {
      ball.at[1] = Math.max(ball.at[1], water);
      if (wall.t > 0) skims.push([...ball.at]);
      heading = unit([heading[0], 0, heading[2]]);
      ball.dir = [ball.dir[0], Math.max(0, ball.dir[1]), ball.dir[2]];
    } else {
      ball.at[wall.axis] = wall.face;
      heading = [...heading];
      heading[wall.axis] *= -1;
      ball.dir = [...ball.dir];
      if (Math.sign(ball.dir[wall.axis]) === Math.sign(move[wall.axis])) ball.dir[wall.axis] *= -1;
      bounces.push([...ball.at]);
      if (isExperimental(rules)) {
        ball.age = ageAfterBounce(rules);
        if (ball.ghost) ball.ghost = { ...ball.ghost, was: Infinity, stalled: 0 };
      }
    }
    time += (1 - time) * wall.t;
    left *= 1 - wall.t;
  }
  return { hit: reachAt(ball.at, [0, 0, 0], mix(eyeFrom, eyeTo, time), eyeTo, rules.hitRadius) !== null, bounces, skims };
}
/** The speed a tick later. A ball that started above the top speed slows down to it. */
function towardsSpeed(speed: number, { maxSpeed, acceleration }: Rules) {
  const by = (acceleration / 100) * TICK;
  return speed > maxSpeed ? Math.max(maxSpeed, speed - by) : Math.min(maxSpeed, speed + by);
}

/** How far along `move` (0 to 1) the ball first comes within reach of the moving eye. */
function reachAt(from: Vec, move: Vec, eyeFrom: Vec, eyeTo: Vec, radius: number): number | null {
  const gap = sub(from, eyeFrom), closing = sub(move, sub(eyeTo, eyeFrom));
  const outside = dot(gap, gap) - radius ** 2;
  if (outside <= 0) return 0;
  const a = dot(closing, closing), b = dot(gap, closing), root = b * b - a * outside;
  if (!a || b >= 0 || root < 0) return null;
  const t = (-b - Math.sqrt(root)) / a;
  return t <= 1 ? t : null;
}

type Wall = { t: number; water: boolean; axis: 0 | 1 | 2; face: number };
/** The first thing met along `move`: the island (its sides go all the way down) or the water the ball skims on. */
export function wallAt(from: Vec, move: Vec, water = -Infinity): Wall | null {
  const low = [-ISLAND, -Infinity, -ISLAND], high = [ISLAND, 0, ISLAND];
  let enter = -Infinity, leave = Infinity, axis: 0 | 1 | 2 = 1, inLine = true;
  for (const i of [0, 1, 2] as const) {
    if (!move[i]) {
      inLine &&= from[i] > low[i] && from[i] < high[i];
      continue;
    }
    const a = (low[i] - from[i]) / move[i], b = (high[i] - from[i]) / move[i];
    if (Math.min(a, b) > enter) [enter, axis] = [Math.min(a, b), i];
    leave = Math.min(leave, Math.max(a, b));
  }
  let wall: Wall | null = null;
  if (inLine && enter >= 0 && enter <= 1 && enter < leave) wall = { t: enter, water: false, axis, face: move[axis] > 0 ? low[axis] : high[axis] };
  if (move[1] < 0) {
    const t = from[1] <= water ? 0 : (water - from[1]) / move[1];
    if (t <= 1 && (!wall || t < wall.t)) wall = { t, water: true, axis: 1, face: water };
  }
  return wall;
}

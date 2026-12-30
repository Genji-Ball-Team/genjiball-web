// The ball, as in v1.3.3's "modern" motion and "Default" preset. test/ball.test.ts replays it against a ball recorded in
// Overwatch. The recording has no island bounces, so those are not checked: here the ball's path is swept, and mirrored
// where it meets the island.
import { TICK, add, chase, dot, mix, mul, sub, unit, type Vec } from "./math.ts";

export const BALL = {
  spawn: [0, 1.199, 0] as Vec,
  maxSpeed: 400,
  /** m/s gained every second in flight. */
  acceleration: 0.25,
  perDeflect: 1.05,
  hitRadius: 1.9,
  turnRate: 1.75,
  /** Just after a deflect the ball turns faster, for a moment. */
  curveRate: 6,
  curveTime: 0.05,
};
/** Half the island's width; its top is at y = 0. */
export const ISLAND = 20;
/** The ball skims on this height next to the island. Nothing is drawn there: the sea is further down. */
export const BALL_WATER = -15;
/** Measured: the ball moves 16/17 of the way between its old direction and the steered one. */
const BLEND = 16 / 17;
const MAX_BOUNCES = 4;

export interface Ball {
  at: Vec;
  /** Shrinks in sharp turns, as in v1. */
  dir: Vec;
  speed: number;
  curve: number;
}
export interface Flight { hit: boolean; bounces: Vec[]; skims: Vec[] }

export const spawnBall = (eye: Vec, speed: number): Ball => ({ at: [...BALL.spawn], dir: unit(sub(eye, BALL.spawn)), speed, curve: 0 });

export function deflectBall(ball: Ball, facing: Vec) {
  ball.dir = [...facing];
  ball.speed = Math.min(BALL.maxSpeed, ball.speed * BALL.perDeflect);
  ball.curve = Math.ceil(BALL.curveTime / TICK);
}

/** One tick towards a target whose eye moves from `eyeFrom` to `eyeTo`. On a hit the ball stops there. */
export function flyBall(ball: Ball, eyeFrom: Vec, eyeTo: Vec, solid = true): Flight {
  const rate = ball.curve > 0 ? BALL.curveRate : BALL.turnRate;
  const steered = chase(ball.dir, unit(sub(eyeTo, ball.at)), rate * TICK);
  let heading = unit(mix(ball.dir, steered, BLEND));
  let left = ball.speed * TICK, time = 0;
  ball.dir = steered;
  ball.speed = Math.min(BALL.maxSpeed, ball.speed + BALL.acceleration * TICK);
  ball.curve = Math.max(0, ball.curve - 1);
  const bounces: Vec[] = [], skims: Vec[] = [];
  for (let i = 0; i < MAX_BOUNCES; i++) {
    const move = mul(heading, left);
    const eye = mix(eyeFrom, eyeTo, time);
    const reach = reachAt(ball.at, move, eye, eyeTo);
    const wall = solid ? wallAt(ball.at, move) : null;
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
      ball.at[1] = Math.max(ball.at[1], BALL_WATER);
      if (wall.t > 0) skims.push([...ball.at]);
      heading = unit([heading[0], 0, heading[2]]);
      ball.dir[1] = Math.max(0, ball.dir[1]);
    } else {
      ball.at[wall.axis] = wall.face;
      heading = [...heading];
      heading[wall.axis] *= -1;
      if (Math.sign(ball.dir[wall.axis]) === Math.sign(move[wall.axis])) ball.dir[wall.axis] *= -1;
      bounces.push([...ball.at]);
    }
    time += (1 - time) * wall.t;
    left *= 1 - wall.t;
  }
  return { hit: reachAt(ball.at, [0, 0, 0], mix(eyeFrom, eyeTo, time), eyeTo) !== null, bounces, skims };
}

/** How far along `move` (0 to 1) the ball first comes within reach of the moving eye. */
function reachAt(from: Vec, move: Vec, eyeFrom: Vec, eyeTo: Vec): number | null {
  const gap = sub(from, eyeFrom), closing = sub(move, sub(eyeTo, eyeFrom));
  const outside = dot(gap, gap) - BALL.hitRadius ** 2;
  if (outside <= 0) return 0;
  const a = dot(closing, closing), b = dot(gap, closing), root = b * b - a * outside;
  if (!a || b >= 0 || root < 0) return null;
  const t = (-b - Math.sqrt(root)) / a;
  return t <= 1 ? t : null;
}

type Wall = { t: number; water: boolean; axis: 0 | 1 | 2; face: number };
/** The first thing met along `move`: the island (its sides go all the way down) or the water the ball skims on. */
function wallAt(from: Vec, move: Vec): Wall | null {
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
    const t = from[1] <= BALL_WATER ? 0 : (BALL_WATER - from[1]) / move[1];
    if (t <= 1 && (!wall || t < wall.t)) wall = { t, water: true, axis: 1, face: BALL_WATER };
  }
  return wall;
}

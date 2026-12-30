// The ball against v1's ball as recorded in Overwatch (7,023 server ticks, two players). Island bounces are left out: v1 handles
// those differently from this swept ball.
import { expect, test } from "vitest";
import { deflectBall, flyBall, type Ball } from "../src/sim/ball.ts";
import { dist, type Vec } from "../src/sim/math.ts";
import { DEFAULTS } from "../src/sim/rules.ts";
import { recording } from "./recording.ts";

interface Frame {
  server_tick: number; ball_out: boolean; ball_pos: Vec; ball_dir: Vec; ball_speed: number; target_slot: number; dir_rate: number;
  players: Record<number, { eye: Vec; facing: Vec }>;
}
const { frames } = recording<{ frames: Frame[] }>("ball.json.gz");
const nearIsland = ({ ball_pos: [x, y, z] }: Frame) => Math.abs(x) < 20.2 && Math.abs(z) < 20.2 && y < 0;
const follows = (a: Frame, b?: Frame): b is Frame => !!b && b.server_tick === a.server_tick + 1 && a.ball_out && b.ball_out;
const ballOf = (f: Frame): Ball => ({ at: [...f.ball_pos], dir: [...f.ball_dir], speed: f.ball_speed, curve: f.dir_rate === DEFAULTS.curveRate ? 1 : 0 });
const fly = (ball: Ball, slot: number, a: Frame, b: Frame) => flyBall(ball, a.players[slot].eye, b.players[slot].eye, false).hit;

test("a tick of flight lands where Overwatch's ball did", () => {
  const off: number[] = [];
  frames.forEach((a, i) => {
    const b = frames[i + 1];
    if (!follows(a, b) || a.target_slot !== b.target_slot || nearIsland(a) || nearIsland(b)) return;
    const ball = ballOf(a);
    if (fly(ball, a.target_slot, a, b)) return;
    off.push(dist(ball.at, b.ball_pos));
    expect(dist(ball.dir, b.ball_dir)).toBeLessThan(0.001);
    expect(Math.abs(ball.speed - b.ball_speed)).toBeLessThan(0.0011);
  });
  off.sort((a, b) => a - b);
  console.log(`${off.length} ticks, off by ${(off[off.length >> 1] * 1000).toFixed(2)} mm (median), ${(off.at(-1)! * 1000).toFixed(1)} mm at most`);
  expect(off.length).toBeGreaterThan(6000);
  expect(off[off.length >> 1]).toBeLessThan(0.001);
  expect(off.at(-1)).toBeLessThan(0.02);
});

test("deflects happen on the same tick, and the flight after one stays with Overwatch's", () => {
  let deflects = 0, sameTick = 0, worst = 0, touch = 0;
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1], b = frames[i];
    if (!follows(a, b) || a.target_slot === b.target_slot) continue;
    deflects++;
    const ball = ballOf(a);
    if (fly(ball, a.target_slot, a, b)) {
      sameTick++;
      touch = Math.max(touch, dist(ball.at, b.ball_pos));
    }
    deflectBall(ball, b.players[a.target_slot].facing);
    expect(dist(ball.dir, b.ball_dir)).toBeLessThan(1e-9);
    expect(Math.abs(ball.speed - b.ball_speed)).toBeLessThan(0.0011);
    ball.at = [...b.ball_pos];
    for (let n = i + 1; follows(frames[n - 1], frames[n]) && frames[n].target_slot === b.target_slot && !nearIsland(frames[n]); n++) {
      if (fly(ball, b.target_slot, frames[n - 1], frames[n])) break;
      worst = Math.max(worst, dist(ball.at, frames[n].ball_pos));
    }
  }
  console.log(`${sameTick} of ${deflects} deflects on the same tick; whole flights stay within ${(worst * 100).toFixed(1)} cm`);
  expect(touch).toBeLessThan(0.6); // where it is caught, against where Overwatch had it at the end of that tick
  expect(deflects).toBeGreaterThan(50);
  expect(sameTick).toBeGreaterThanOrEqual(deflects - 2);
  expect(worst).toBeLessThan(0.25);
});

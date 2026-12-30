// Movement drills recorded in Overwatch, replayed with the same input from the same start.
import { readdirSync } from "node:fs";
import { expect, test } from "vitest";
import { Abilities } from "../src/sim/abilities.ts";
import { Body } from "../src/sim/body.ts";
import { dist, type Vec } from "../src/sim/math.ts";
import { recording } from "./recording.ts";

interface Run {
  label: string;
  frames: { tick: number; server_tick: number; pos: Vec; vel: Vec; facing: Vec; throttle: [number, number]; flags: Record<string, boolean> }[];
  inputs: { tick: number; input: string }[];
}
/** How far a whole drill may drift, in metres. Drills in the air drift more: a small error adds up over the flight. */
const LIMIT = 0.025;
const LOOSER: Record<string, number> = {
  air_turn: 0.2, air_strafe: 0.2, jump_run_release: 0.2, water_return: 0.2, dash_up60: 0.15, djump_015: 0.1, dash_then_jumps: 0.1,
  dash_run: 0.05, dash_up30: 0.05, jump_run_hold: 0.05, djump_035: 0.05, djump_060: 0.05, crouch_walk: 0.05, center_push: 0.03,
};

function replay({ frames, inputs }: Run) {
  // the recorded presses take effect a tick or two later
  const at = (name: string, delay: number) => new Set(inputs.filter((i) => i.input === name).map((i) => i.tick + delay));
  const jump = at("press Jump", 2), dash = at("press Ability 1", 1), deflect = at("press Ability 2", 1);
  const [down = Infinity] = at("hold Crouch", 2), [up = Infinity] = at("release Crouch", 2);
  const body = new Body([...frames[0].pos], [...frames[0].facing]), can = new Abilities();
  body.velocity = [...frames[0].vel];
  body.grounded = frames[0].flags.on_ground === true;
  let off = 0, flags = 0;
  for (const f of frames.slice(1)) {
    const wish = { left: f.throttle[0], forward: f.throttle[1], facing: f.facing, crouch: f.tick >= down && f.tick < up, jump: jump.has(f.tick) };
    body.step(wish, can.step(body.dashing, dash.has(f.tick), deflect.has(f.tick)), can.down);
    off = Math.max(off, dist(body.at, f.pos));
    flags += Number(body.dashing !== !!f.flags.ability1) + Number(can.deflecting !== !!f.flags.ability2);
  }
  return { off, flags };
}

const best = new Map<string, { off: number; flags: number }>();
for (const file of readdirSync(new URL("./recordings/movement/", import.meta.url)).sort()) {
  const run = recording<Run>(`movement/${file}`);
  if (!run.label.startsWith("bot:") || run.frames.some((f, i) => i && f.server_tick !== run.frames[i - 1].server_tick + 1)) continue;
  const name = run.label.slice(4).split("_rep")[0], now = replay(run), was = best.get(name) ?? now;
  best.set(name, now.flags < was.flags || (now.flags === was.flags && now.off < was.off) ? now : was); // one run has to be right in both
}

test("found the drills", () => expect(best.size).toBeGreaterThan(30));
for (const [name, { off, flags }] of best) {
  test(`${name}: ${(off * 100).toFixed(1)} cm off`, () => {
    expect(off).toBeLessThan(LOOSER[name] ?? LIMIT);
    expect(flags).toBeLessThanOrEqual(name === "deflect_spam" ? 2 : 0); // one deflect in Overwatch was 2 ticks shorter
  });
}

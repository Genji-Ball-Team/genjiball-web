// The rules: what can be set, and that a game holds together whatever is.
import { describe, expect, test } from "vitest";
import { deflectBall, flyBall } from "../src/sim/ball.ts";
import { Abilities } from "../src/sim/abilities.ts";
import { Game, type GameEvent, type Input } from "../src/sim/game.ts";
import { TICK, len, type Vec } from "../src/sim/math.ts";
import { DEFAULTS, PRESETS, SETTINGS, keptRules, mobilityOf, padsOf, presetOf, presetRules, radiusOf, type Preset, type Rules } from "../src/sim/rules.ts";

const rulesOf = (change: Partial<Rules>): Rules => ({ ...DEFAULTS, ...change });
const still: Input = { left: 0, forward: 0, facing: [0, 0, 1], crouch: false, jump: false, deflect: false, dash: false };
/** Someone who walks about and deflects in time. */
const player = (g: Game, i: number): Input => {
  const near = g.ball && g.target === g.you && Math.hypot(...g.ball.at.map((v, k) => v - g.you.body.eye[k])) < g.ball.speed * 0.15 + 2;
  return { ...still, left: Math.sin(i / 50), forward: Math.cos(i / 70), facing: g.you.body.facing, jump: i % 90 === 0, crouch: i % 300 < 20, dash: i % 400 === 0, power: i % 500 === 0, deflect: !!near };
};
function play(g: Game, seconds: number, input = player) {
  const seen: GameEvent[] = [];
  for (let i = 0; i < seconds / TICK; i++) {
    g.step(input(g, i));
    seen.push(...g.events);
    const all = [...g.players.flatMap((p) => p.body.at), ...(g.ball ? [...g.ball.at, ...g.ball.dir, g.ball.speed] : [])];
    if (!all.every(Number.isFinite)) throw new Error(`not a number after ${i} ticks`);
  }
  return seen;
}
/** A game where nothing happens unless you do it: the ball waits. */
function alone(change: Partial<Rules>, at: Vec) {
  const g = new Game(3, 60, { seed: 1, rules: rulesOf({ countdown: 30, ...change }) });
  play(g, 2, () => still);
  g.you.body.put(at);
  return g;
}

test("every setting has a usual value inside its range, and each rule is set exactly once", () => {
  expect(SETTINGS.map((s) => s.name).sort()).toEqual(Object.keys(DEFAULTS).sort());
  expect(keptRules({ ...DEFAULTS })).toEqual(DEFAULTS);
  for (const s of SETTINGS) if ("low" in s) {
    const steps = ((DEFAULTS[s.name] as number) - s.low) / s.step;
    expect(Math.abs(steps - Math.round(steps)), s.name).toBeLessThan(1e-6); // the slider can get back to it
  }
});

test("presets are told apart, and a change makes them custom", () => {
  for (const name of Object.keys(PRESETS) as Preset[]) expect(presetOf(presetRules(name))).toBe(name);
  expect(presetOf(rulesOf({ maxSpeed: 300 }))).toBeUndefined();
});

test("kept rules: what is broken, unknown or out of range is the usual value", () => {
  for (const bad of [null, 3, "x", []]) expect(keptRules(bad)).toEqual(DEFAULTS);
  expect(keptRules({ maxSpeed: 1e9, acceleration: NaN, bubble: "3", motion: "toString", water: "flood", pads: 1, endless: true, extra: 1 }))
    .toEqual(rulesOf({ water: "flood", endless: true }));
});

describe("whole games", () => {
  const cases: Record<string, Partial<Rules>> = { ...PRESETS };
  for (const s of SETTINGS) {
    const needs: Partial<Rules> = s.name.startsWith("pad") ? { pads: true } : s.name.startsWith("orbit") ? { antiOrbit: true }
      : s.name.startsWith("homing") || s.name.startsWith("incoming") || s.name === "surfaceHoming" ? { engine: "experimental" }
      : ["move", "gravity", "jump"].includes(s.name) ? { mobility: "custom" } : {};
    const values = "choices" in s ? Object.keys(s.choices) : "low" in s ? [s.low, s.high] : [true];
    for (const value of values) cases[`${s.name} ${value}`] = { ...needs, [s.name]: value };
  }
  for (const antiGhost of ["track", "steer"] as const) for (const engine of ["legacy", "experimental"] as const) cases[`${antiGhost} ${engine}`] = { antiGhost, engine };
  test.each(Object.entries(cases))("%s", (_, change) => {
    const rules = rulesOf(change), g = new Game(4, 100, { seed: 9, rules });
    const seen = play(g, 90);
    expect(seen.some((e) => e.kind === "spawn")).toBe(true);
    expect(seen.some((e) => e.kind === "deflect" || e.kind === "out")).toBe(true);
    if (g.ball) expect(g.ball.speed).toBeLessThanOrEqual(Math.max(rules.maxSpeed, 100));
  });
});

test("a ball above the top speed comes down to it", () => {
  const rules = rulesOf({ maxSpeed: 60 }), ball = { at: [0, 5, 0] as Vec, dir: [0, 0, 1] as Vec, speed: 120, curve: 0 };
  const fly = () => { ball.at = [0, 5, 0]; flyBall(ball, [0, 5, 900], [0, 5, 900], false, rules); };
  fly();
  expect(ball.speed).toBeCloseTo(120 - 0.25 * TICK); // as slowly as it would speed up
  ball.speed = 60.001;
  fly();
  expect(ball.speed).toBe(60);
  ball.speed = 120;
  deflectBall(ball, [0, 0, 1], rules); // a deflect brings it down at once
  expect(ball.speed).toBe(60);
});

test("a deflect speeds the ball up by the rule", () => {
  const ball = { at: [0, 5, 0] as Vec, dir: [0, 0, 1] as Vec, speed: 100, curve: 0 };
  deflectBall(ball, [0, 0, -1], rulesOf({ perDeflect: 1.5 }));
  expect(ball.speed).toBeCloseTo(150);
});

test("deflect time, the wait after it and the dash cooldown follow the rules", () => {
  const can = new Abilities(rulesOf({ window: 1, lockout: 0, dashCooldown: 0 }));
  can.startDeflect();
  let on = 0;
  while (can.deflecting && on < 1000) { can.step(false, false, false); on++; }
  expect(on * TICK).toBeGreaterThan(0.9);
  expect(on * TICK).toBeLessThan(1.1);
  can.step(false, false, false);
  expect(can.canDash).toBe(true);
});

test("bounce pads throw you up when you jump on one, then need their cooldown", () => {
  const g = alone({ pads: true, padCooldown: 3 }, [12, 0, 0]);
  const pads = play(g, 1, () => ({ ...still, jump: true, hold: true })).filter((e) => e.kind === "pad");
  expect(pads).toHaveLength(1);
  expect(g.you.body.at[1]).toBeGreaterThan(4);
  g.you.body.put([12, 0, 0]);
  expect(play(g, 1, () => ({ ...still, hold: true })).filter((e) => e.kind === "pad" && e.player === g.you)).toHaveLength(0);
  g.you.body.put([12, 0, 0]);
  expect(play(g, 2, () => ({ ...still, hold: true })).filter((e) => e.kind === "pad" && e.player === g.you).length).toBeGreaterThan(0);
  expect(padsOf(DEFAULTS)).toHaveLength(0);
});

test("the bubble pushes at its own size, and not at all at 0", () => {
  const away = (bubble: number) => { const g = alone({ bubble }, [1, 0, 0]); play(g, 5, () => still); return Math.hypot(g.you.body.at[0], g.you.body.at[2]); };
  expect(away(0)).toBeLessThan(1.2);
  expect(away(3.5)).toBeGreaterThan(3);
  expect(away(8)).toBeGreaterThan(7);
});

test("a smaller arena sends you back in", () => {
  expect(radiusOf(DEFAULTS)).toBe(60);
  expect(radiusOf(rulesOf({ radius: 3 }))).toBe(10);
  const g = alone({ radius: 12, bubble: 0 }, [0, 0, 0]);
  let far = 0;
  play(g, 6, () => { far = Math.max(far, Math.hypot(g.you.body.at[0], g.you.body.at[2])); return { ...still, forward: 1 }; });
  expect(far).toBeGreaterThan(12);
  expect(far).toBeLessThan(22);
});

test("mobility: sluggish walks as slow as Overwatch, agile the way the recordings do", () => {
  expect(mobilityOf(DEFAULTS)).toEqual({ move: 1.9, gravity: 0.8, jump: 1.8 });
  const walked = (mobility: Rules["mobility"]) => { const g = alone({ mobility, bubble: 0 }, [0, 0, -10]); play(g, 1, () => ({ ...still, forward: 1 })); return g.you.body.at[2] + 10; };
  expect(walked("agile") / walked("sluggish")).toBeCloseTo(1.9, 0);
});

test("endless: the ball flies on when someone is out, and nobody is sent to a duel", () => {
  const g = new Game(5, 200, { seed: 4, rules: rulesOf({ endless: true, maxSpeed: 200 }) });
  let kept = 0, seen = 0;
  for (let i = 0; i < 60 / TICK; i++) {
    g.step(player(g, i));
    expect(g.events.some((e) => e.kind === "duel")).toBe(false);
    if (g.events.some((e) => e.kind === "out") && g.living.length > 1) { seen++; if (g.ball && g.target?.alive) kept++; }
  }
  expect(seen).toBeGreaterThan(0);
  expect(kept).toBe(seen);
});

describe("abilities", () => {
  test("none by default", () => expect(play(alone({}, [10, 0, 0]), 2, () => ({ ...still, power: true })).some((e) => e.kind === "power")).toBe(false));
  test("super jump goes higher than a jump", () => {
    const height = (ability: Rules["ability"]) => {
      const g = alone({ ability }, [10, 0, 0]);
      let top = 0;
      play(g, 2, (_, i) => { top = Math.max(top, g.you.body.at[1]); return { ...still, crouch: i < 60, jump: i === 60, hold: i === 60 }; });
      return top;
    };
    expect(height("jump")).toBeGreaterThan(height("none") + 2);
  });
  test("blink moves you at once and then waits", () => {
    const g = alone({ ability: "blink", bubble: 0 }, [0, 0, -10]);
    const seen = play(g, 0.5, () => ({ ...still, forward: 1, power: true }));
    expect(seen.filter((e) => e.kind === "power")).toHaveLength(1);
    expect(g.you.body.at[2]).toBeGreaterThan(-4);
    expect(g.power.wait).toBeGreaterThan(0);
  });
  test("target sends the ball at who you pick", () => {
    let used = 0;
    for (let seed = 1; seed < 8 && !used; seed++) used = play(new Game(5, 60, { seed, rules: rulesOf({ ability: "target" }) }), 60, (g, i) => ({ ...player(g, i), power: i % 7 === 0 })).filter((e) => e.kind === "power").length;
    expect(used).toBeGreaterThan(0);
  });
});

test("anti-orbit puts someone to sleep who keeps the ball circling", () => {
  const g = new Game(1, 10, { seed: 1, rules: rulesOf({ antiOrbit: true, acceleration: 0 }) });
  play(g, 0.5, () => still);
  g.target = g.you;
  const { you } = g;
  let slept = false;
  for (let i = 0; i < 40 / TICK && !slept; i++) {
    const turn = i * 0.03, eye = you.body.eye;
    // held on a circle round you
    g.ball = { at: [eye[0] + 6 * Math.sin(turn), eye[1], eye[2] + 6 * Math.cos(turn)], dir: [Math.cos(turn), 0, -Math.sin(turn)], speed: 12, curve: 0 };
    g.target = you;
    g.step(still);
    slept = g.events.some((e) => e.kind === "sleep" && e.player === you);
  }
  expect(slept).toBe(true);
  expect(you.abilities.down).toBe(true);
  expect(len(you.body.at)).toBeLessThan(80);
});

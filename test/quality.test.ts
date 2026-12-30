import { describe, expect, it } from "vitest";
import { Auto, LEVELS, guess, lookFor, lookOf, resolutionOf, type Look } from "../src/view/quality.ts";

const work = ({ ratio, smooth, shadows, glow }: Look) => ratio ** 2 * (smooth ? 1.4 : 1) * (shadows ? 1.15 : 1) * (glow ? 1.1 : 1);
/** A machine: a screen that shows a frame every `refresh` ms, and a chip that needs `ms` for one at full quality. */
function machine({ refresh = 1000 / 60, ms = 5, width = 1440, height = 810, ratio = 2 }) {
  const on = { width, height, ratio }, all = work(lookOf(0, on)), changes: Look[] = [];
  const auto = new Auto(0, 0, () => on, () => changes.push(auto.look));
  let debt = 0;
  const play = (seconds: number, free = false, slower = 1) => {
    let gap = 0;
    for (let t = 0; t < seconds * 1000; t += gap) {
      const need = Math.max(refresh, (ms * slower * work(auto.look)) / all) + debt;
      gap = Math.max(1, Math.round(need / refresh)) * refresh;
      debt = need - gap;
      auto.frame(gap, free);
    }
  };
  return { auto, changes, play, on };
}

describe("auto quality", () => {
  it("leaves a fast machine alone, at any refresh rate", () => {
    for (const hz of [60, 120, 144, 165, 240, 360]) {
      const { play, changes } = machine({ refresh: 1000 / hz, ms: 900 / hz });
      play(60);
      play(60, true);
      expect(changes).toEqual([]);
    }
  });
  it("only moves the resolution during a round, in small steps", () => {
    const { play, changes, auto } = machine({ ms: 45 });
    play(60);
    expect(auto.steps).toBeGreaterThan(3);
    let before = 2;
    for (const { ratio, ...rest } of changes) {
      expect(rest).toEqual({ smooth: true, shadows: true, glow: true });
      expect(ratio / before).toBeGreaterThan(0.94);
      before = ratio;
    }
  });
  it("goes down in the menu until frames come in time, and stays there", () => {
    const { play, changes, auto } = machine({ ms: 45 });
    play(15, true);
    expect(auto.level).toBeGreaterThan(1);
    play(120, false);
    const { length } = changes;
    play(120, false);
    expect(changes.length).toBe(length);
  });
  it("goes to the lowest level on a very weak machine", () => {
    const { play, auto } = machine({ ms: 400 });
    play(25, true);
    expect(auto.level).toBe(LEVELS.length - 1);
  });
  it("doesn't try what was too much more than twice", () => {
    const { play, changes } = machine({ ms: 45 });
    play(600, true);
    const { length } = changes;
    expect(length).toBeLessThan(14);
    play(3600, true);
    expect(changes.length).toBe(length);
  });
  it("comes back up after something else was busy, slowly during a round", () => {
    const { play, auto } = machine({ ms: 8 });
    play(9, false, 6);
    const { steps } = auto;
    expect(steps).toBeGreaterThan(0);
    play(25);
    expect(auto.steps).toBe(steps);
    play(200, true);
    expect([auto.level, auto.steps]).toEqual([0, 0]);
  });
  it("turns a resolution that went far down into a lower level between rounds", () => {
    const { play, auto, on } = machine({ ms: 45 });
    play(20);
    const before = work(auto.look);
    expect(auto.steps).toBeGreaterThan(3);
    auto.settle();
    expect(auto.steps).toBe(0);
    expect(work(lookOf(auto.level, on)) / before).toBeGreaterThan(0.7);
    expect(work(lookOf(auto.level, on)) / before).toBeLessThan(1.1);
  });
  it("goes back to where it was when going lower doesn't help", () => {
    const { play, auto, changes } = machine({ refresh: 1000 / 30, ms: 5 });
    play(60, true);
    expect(auto.level).toBe(0);
    const { length } = changes;
    play(300, true);
    expect(changes.length).toBe(length);
  });
  it("stays sharp for more than 60 frames a second, and sharper for more than 120", () => {
    const fast = machine({ refresh: 1000 / 144, ms: 14 });
    fast.play(60, true);
    expect(fast.auto.level).toBeLessThanOrEqual(2);
    const faster = machine({ refresh: 1000 / 240, ms: 7 });
    faster.play(60, true);
    expect(faster.auto.level).toBeLessThanOrEqual(1);
  });
  it("ignores single hitches", () => {
    const { auto, changes } = machine({});
    for (let i = 0; i < 6000; i++) auto.frame(i % 50 ? 1000 / 60 : 90, true);
    expect(changes).toEqual([]);
  });
  it("leaves out levels that change nothing on this screen", () => {
    const { play, changes } = machine({ ms: 30, width: 1366, height: 768, ratio: 1 });
    play(20, true);
    expect(changes[0]).toEqual(lookOf(4, { width: 1366, height: 768, ratio: 1 }));
  });
  it("never gets too coarse on a phone, and knows percents", () => {
    const phone = { width: 390, height: 844, ratio: 3 };
    expect(lookOf(LEVELS.length - 1, phone, 8).ratio ** 2 * 390 * 844).toBeGreaterThan(249000);
    expect(lookFor({ resolution: 100, smooth: true, shadows: true, glow: true }, phone).ratio).toBe(2);
    expect(resolutionOf(lookFor({ resolution: 70, smooth: true, shadows: true, glow: true }, phone), phone)).toBe(70);
  });
  it("knows a few slow chips by name", () => {
    expect(guess("ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)")).toBe(3);
    expect(guess("ANGLE (ARM, Mali-G52 MC2, OpenGL ES 3.2)")).toBe(2);
    expect(guess("Adreno (TM) 610")).toBe(2);
    for (const fast of ["ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Max)", "Mali-G715", "Adreno (TM) 740", "NVIDIA GeForce RTX 4070", "Intel(R) Iris(R) Xe Graphics"]) expect(guess(fast)).toBe(0);
  });
});

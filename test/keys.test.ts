import { describe, expect, it } from "vitest";
import { ACTIONS, DEFAULTS, bind, defaults, kept, nameOf } from "../src/keys.ts";

describe("keys", () => {
  it("starts with one key for one thing", () => {
    const codes = Object.values(DEFAULTS).flat();
    expect(new Set(codes).size).toBe(codes.length);
    expect(Object.keys(DEFAULTS)).toEqual(Object.keys(ACTIONS));
  });
  it("replaces a key and leaves the other one", () => {
    const keys = defaults();
    bind(keys, "deflect", 0, "KeyQ");
    expect(keys.deflect).toEqual(["KeyQ", "mouse2"]);
    bind(keys, "deflect", 1, "mouse3");
    expect(keys.deflect).toEqual(["KeyQ", "mouse3"]);
    expect(DEFAULTS.deflect).toEqual(["KeyE", "mouse2"]);
  });
  it("adds a second key, whichever empty slot was clicked", () => {
    const keys = defaults();
    bind(keys, "jump", 1, "wheeldown");
    expect(keys.jump).toEqual(["Space", "wheeldown"]);
    keys.jump = [];
    bind(keys, "jump", 1, "KeyX");
    expect(keys.jump).toEqual(["KeyX"]);
  });
  it("takes a key away from what had it", () => {
    const keys = defaults();
    bind(keys, "jump", 0, "KeyE");
    expect(keys.jump).toEqual(["KeyE"]);
    expect(keys.deflect).toEqual(["mouse2"]);
  });
  it("moves a key within one action", () => {
    const keys = defaults();
    bind(keys, "deflect", 0, "mouse2");
    expect(keys.deflect).toEqual(["mouse2"]);
    bind(keys, "dash", 0, "ShiftLeft");
    expect(keys.dash).toEqual(["ShiftLeft", "mouse0"]);
  });
  it("mends what was kept", () => {
    expect(kept(undefined)).toEqual(DEFAULTS);
    expect(kept({ jump: "Space", dash: [1], crouch: ["KeyX"], view: [], left: ["a", "b", "c"] })).toEqual({ ...DEFAULTS, crouch: ["KeyX"], view: [] });
  });
  it("leaves a new action's usual key alone when it already does something", () => {
    const { power: _, ...older } = defaults();
    expect(kept(older)).toEqual(DEFAULTS);
    expect(kept({ ...older, deflect: ["KeyQ"] })).toEqual({ ...DEFAULTS, deflect: ["KeyQ"], power: [] });
  });
  it("names keys", () => {
    expect(["KeyE", "Digit4", "mouse3", "ShiftLeft", "wheelup", "F5", "Numpad0"].map(nameOf)).toEqual(["E", "4", "Mouse 4", "Shift", "Wheel up", "F5", "Num 0"]);
  });
});

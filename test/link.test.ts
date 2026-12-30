import { describe, expect, it } from "vitest";
import { DEFAULTS, PRESETS, presetRules, type Preset } from "../src/sim/rules.ts";
import { hashOf, setupOf } from "../src/ui/link.ts";

describe("a setup as a link", () => {
  it("comes back as it was", () => {
    for (const name of Object.keys(PRESETS) as Preset[]) {
      const setup = { bots: 7, speed: 95, rules: { ...presetRules(name), bubble: 0, perDeflect: 1.13, ability: "blink" as const, ledgeFix: true } };
      expect(setupOf(hashOf(setup))).toEqual(setup);
    }
  });
  it("only names what isn't the usual", () => {
    expect(hashOf({ bots: 3, speed: 60, rules: { ...DEFAULTS } })).toBe("#bots=3&speed=60");
    expect(hashOf({ bots: 3, speed: 60, rules: { ...DEFAULTS, motion: "astro" } })).toBe("#bots=3&speed=60&motion=astro");
  });
  it("keeps the usual where a link makes no sense", () => {
    expect(setupOf("#bots=99&speed=&maxSpeed=1e9&motion=toString&pads=yes&bubble=&__proto__=1&other=5")).toEqual({ bots: 3, speed: 60, rules: DEFAULTS });
  });
  it("leaves other addresses alone", () => {
    for (const hash of ["", "#", "#top", "#bots=3", "#speed=60"]) expect(setupOf(hash)).toBeNull();
  });
});

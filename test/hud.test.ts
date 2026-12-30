import { describe, expect, it } from "vitest";
import { USUAL, drawing, keptCrosshair } from "../src/ui/crosshair.ts";
import { empty, keptLayout, placeAt } from "../src/ui/layout.ts";

describe("the HUD's layout", () => {
  const size = { width: 200, height: 100 };
  it("holds on to the nearest edge, or the middle", () => {
    expect(placeAt({ x: 130, y: 950 }, size, 1000, 1000)).toEqual({ x: 0.03, y: 0, across: "left", up: "bottom" });
    expect(placeAt({ x: 500, y: 510 }, size, 1000, 1000)).toEqual({ x: 0, y: 0.01, across: "middle", up: "middle" });
    expect(placeAt({ x: 850, y: 70 }, size, 1000, 1000)).toEqual({ x: 0.05, y: 0.02, across: "right", up: "top" });
  });
  it("stays on the screen", () => {
    expect(placeAt({ x: -400, y: 5000 }, size, 1000, 1000)).toEqual({ x: 0, y: 0, across: "left", up: "bottom" });
    expect(placeAt({ x: 0, y: 500 }, { width: 3000, height: 100 }, 1000, 1000)).toMatchObject({ x: 0, across: "middle" });
  });
  it("mends what was kept", () => {
    const place = { x: 0.1, y: 0.2, across: "left", up: "top", size: 1.5, hidden: true };
    for (const broken of [undefined, null, 3, "x", { mouse: null }, { mouse: { score: null } }]) expect(keptLayout(broken)).toEqual(empty());
    expect(keptLayout({ mouse: { score: place, nothing: place, alive: { ...place, size: 90 }, message: { ...place, x: NaN } } })).toEqual({ ...empty(), mouse: { score: place } });
    // you always get to pause
    expect(keptLayout({ tall: { "touch-pause": place } }).tall["touch-pause"]!.hidden).toBe(false);
  });
});
describe("the crosshair", () => {
  it("mends what was kept", () => {
    expect(keptCrosshair(undefined)).toEqual(USUAL);
    expect(keptCrosshair({ shape: "toString", size: 1e6, gap: "4", dot: 1, colour: `red"/><script>` })).toEqual(USUAL);
    const mine = { shape: "cross", size: 12, thickness: 3, gap: 0, dot: true, outline: false, opacity: 50, colour: "#12abEF" };
    expect(keptCrosshair(mine)).toEqual(mine);
  });
  it("draws what was picked", () => {
    expect(drawing(USUAL)).toContain('<circle r="3"/>');
    expect(drawing({ ...USUAL, shape: "cross", outline: false }).match(/<rect/g)).toHaveLength(4);
    expect(drawing({ ...USUAL, shape: "circle", outline: false, dot: true }).match(/<circle/g)).toHaveLength(2);
  });
});

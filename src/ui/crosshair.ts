// What the crosshair looks like.
export const SHAPES = { dot: "Dot", cross: "Cross", circle: "Circle" } as const;
export interface Crosshair {
  shape: keyof typeof SHAPES;
  /** Pixels: how wide a dot is, how long a cross's lines are, a circle's radius. */
  size: number;
  thickness: number; gap: number;
  /** A dot in the middle of a cross or circle. */
  dot: boolean;
  outline: boolean;
  /** Percent. */
  opacity: number;
  colour: string;
}
export const USUAL: Readonly<Crosshair> = { shape: "dot", size: 6, thickness: 2, gap: 4, dot: false, outline: true, opacity: 100, colour: "#eef3f4" };
export const COLOURS = { White: "#eef3f4", Green: "#67d49a", Cyan: "#5fd8e8", Yellow: "#f3dc5a", Pink: "#f47fb4", Red: "#f0555a" };
export const RANGES = {
  size: { label: "Size", low: 2, high: 30, step: 1 }, thickness: { label: "Thickness", low: 1, high: 10, step: 1 },
  gap: { label: "Gap", low: 0, high: 20, step: 1 }, opacity: { label: "Opacity", low: 20, high: 100, step: 5 },
} as const;
export type Range = keyof typeof RANGES;
/** What each shape doesn't use. */
export const UNUSED: Record<Crosshair["shape"], readonly (keyof Crosshair)[]> = { dot: ["thickness", "gap", "dot"], cross: [], circle: ["gap"] };

/** What was kept in the browser, with the usual where that's missing or broken. */
export function keptCrosshair(from: unknown): Crosshair {
  const all = { ...USUAL }, old = (from && typeof from === "object" ? from : {}) as Partial<Record<keyof Crosshair, unknown>>;
  if (typeof old.shape === "string" && Object.hasOwn(SHAPES, old.shape)) all.shape = old.shape as Crosshair["shape"];
  for (const name of Object.keys(RANGES) as Range[]) {
    const value = old[name];
    if (typeof value === "number" && value >= RANGES[name].low && value <= RANGES[name].high) all[name] = value;
  }
  for (const name of ["dot", "outline"] as const) if (typeof old[name] === "boolean") all[name] = old[name];
  if (typeof old.colour === "string" && /^#[0-9a-f]{6}$/i.test(old.colour)) all.colour = old.colour;
  return all;
}

/** As an SVG around its middle. */
export function drawing({ shape, size, thickness, gap, dot, outline, opacity, colour }: Crosshair) {
  const EDGE = 1.5, half = thickness / 2, round = (r: number) => `<circle r="${r}"/>`;
  const shapes = (more: number) => {
    const line = (x: number, y: number, w: number, h: number) => `<rect x="${x - more}" y="${y - more}" width="${w + 2 * more}" height="${h + 2 * more}"/>`;
    const middle = dot && shape !== "dot" ? round(Math.max(1, half) + more) : "";
    if (shape === "dot") return round(size / 2 + more);
    if (shape === "circle") return `<circle r="${size}" fill="none" stroke="currentColor" stroke-width="${thickness + 2 * more}"/>${middle}`;
    return line(gap, -half, size, thickness) + line(-gap - size, -half, size, thickness) + line(-half, gap, thickness, size) + line(-half, -gap - size, thickness, size) + middle;
  };
  const far = Math.ceil((shape === "dot" ? size / 2 : shape === "circle" ? size + half : gap + size) + EDGE + 1);
  return `<svg width="${far * 2}" height="${far * 2}" viewBox="${-far} ${-far} ${far * 2} ${far * 2}" fill="currentColor" opacity="${opacity / 100}" aria-hidden="true">`
    + `${outline ? `<g color="#05090a" opacity="0.6">${shapes(EDGE)}</g>` : ""}<g color="${colour}">${shapes(0)}</g></svg>`;
}

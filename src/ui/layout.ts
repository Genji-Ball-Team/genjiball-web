// Where the HUD's parts are, how large, and which are hidden. Untouched ones stay where style.css puts them.
export const PARTS = {
  alive: "Players", "ball-speed": "Ball speed", message: "Messages", score: "Rounds won", abilities: "Abilities", frames: "Frame rate",
  stick: "Stick", "touch-jump": "Jump", "touch-pause": "Pause",
} as const;
export type Part = keyof typeof PARTS;
/** Needed to play with fingers, or to get out: these can't be hidden there. */
export const needed = (part: Part, screen: Screen) => screen !== "mouse" && ["abilities", "stick", "touch-jump", "touch-pause"].includes(part);

/** From the nearest edge or the middle, as shares of the screen, so that it fits other sizes too. */
export interface Place {
  x: number; y: number;
  across: "left" | "middle" | "right"; up: "top" | "middle" | "bottom";
  /** 1: as it is. */
  size: number;
  hidden: boolean;
}
/** Fingers need other places than a mouse, and a phone held upright other ones than one on its side. */
export type Screen = "mouse" | "tall" | "wide";
export type Layout = Record<Screen, Partial<Record<Part, Place>>>;
export const SMALLEST = 0.5, LARGEST = 2;
export const empty = (): Layout => ({ mouse: {}, tall: {}, wide: {} });

const share = (v: unknown): v is number => typeof v === "number" && Math.abs(v) <= 1;
/** What was kept in the browser, without what's broken. */
export function keptLayout(from: unknown): Layout {
  const layout = empty(), old = (from && typeof from === "object" ? from : {}) as Record<string, Record<string, Partial<Place>> | undefined>;
  for (const screen of Object.keys(layout) as Screen[]) for (const part of Object.keys(PARTS) as Part[]) {
    const p = old[screen]?.[part];
    if (!p || !share(p.x) || !share(p.y) || !["left", "middle", "right"].includes(p.across!) || !["top", "middle", "bottom"].includes(p.up!)) continue;
    if (typeof p.size !== "number" || !(p.size >= SMALLEST && p.size <= LARGEST)) continue;
    layout[screen][part] = { x: p.x, y: p.y, across: p.across!, up: p.up!, size: p.size, hidden: p.hidden === true && !needed(part, screen) };
  }
  return layout;
}

export interface Box { x: number; y: number; width: number; height: number }
/** The place for something this large around this middle, on a screen of `wide` by `high` pixels. It stays on the screen. */
export function placeAt(middle: { x: number; y: number }, { width, height }: { width: number; height: number }, wide: number, high: number) {
  const one = (at: number, long: number, whole: number): [number, -1 | 0 | 1] => {
    const kept = long >= whole ? whole / 2 : Math.min(whole - long / 2, Math.max(long / 2, at));
    if (kept < whole / 3) return [(kept - long / 2) / whole, -1];
    if (kept > (whole * 2) / 3) return [(whole - kept - long / 2) / whole, 1];
    return [(kept - whole / 2) / whole, 0];
  };
  const [x, across] = one(middle.x, width, wide), [y, up] = one(middle.y, height, high);
  return { x, y, across: (["left", "middle", "right"] as const)[across + 1], up: (["top", "middle", "bottom"] as const)[up + 1] };
}

const percent = (v: number) => `${(v * 100).toFixed(3)}%`;
const STYLES = ["left", "right", "top", "bottom", "margin", "translate", "scale", "transformOrigin"] as const;
export function apply(element: HTMLElement, place: Place | undefined) {
  const { style } = element;
  for (const name of STYLES) style[name] = "";
  element.classList.toggle("gone", !!place?.hidden);
  if (!place) return;
  const { x, y, across, up, size } = place;
  Object.assign(style, {
    left: across === "left" ? percent(x) : across === "middle" ? percent(0.5 + x) : "auto", right: across === "right" ? percent(x) : "auto",
    top: up === "top" ? percent(y) : up === "middle" ? percent(0.5 + y) : "auto", bottom: up === "bottom" ? percent(y) : "auto",
    margin: "0", translate: `${across === "middle" ? "-50%" : "0"} ${up === "middle" ? "-50%" : "0"}`, scale: String(size),
    transformOrigin: `${across === "middle" ? "center" : across} ${up === "middle" ? "center" : up}`,
  });
}

// Everything there is to choose, on the menu and in the settings. It is remembered in this browser.
import { defaults, kept as keptKeys, type Keys } from "../keys.ts";
import { DEFAULTS, keptRules, type Rules } from "../sim/rules.ts";
import { USUAL, keptCrosshair, type Crosshair } from "./crosshair.ts";
import { empty, keptLayout, type Layout } from "./layout.ts";
import type { Choice } from "../view/quality.ts";

const $ = (id: string) => document.getElementById(id) as HTMLInputElement;
export type Quality = "auto" | "low" | "medium" | "high" | "custom";
export interface Picks extends Choice {
  bots: number; speed: number; sound: boolean; keys: Keys; rules: Rules;
  /** Overwatch's sensitivity, and percent of the usual one for fingers. */
  sens: number; touchSens: number;
  /** Looking up and down the other way round. */
  invert: boolean;
  /** Horizontal field of view in degrees, and metres from the camera to you in third person. */
  fov: number; distance: number;
  first: boolean;
  /** The bubble in the middle, and what helps you see: the ring under who you aim at, the ball's mark on the floor. */
  bubble: boolean; aims: boolean; marks: boolean;
  shake: boolean;
  /** On phones that can. */
  buzz: boolean;
  /** Has looked around with a finger, so nobody has to say how. */
  looked: boolean;
  /** Percent. */
  volume: number; hum: number;
  quality: Quality;
  /** The level "auto" was at last. -1: none yet. */
  level: number;
  /** The frame rate is shown. */
  rate: boolean;
  /** Full screen. */
  full: boolean;
  crosshair: Crosshair;
  /** Where the HUD's parts are. */
  layout: Layout;
}
const KEY = "genjiball-web";
/** The sliders and what they say, and the switches. The graphics ones are in graphics.ts. */
const SLIDERS = {
  bots: String, speed: String, sens: (n: number) => n.toFixed(1), touchSens: (n: number) => `${n}%`, fov: (n: number) => `${n}°`,
  distance: (n: number) => `${n.toFixed(1)} m`, volume: (n: number) => `${n}%`, hum: (n: number) => `${n}%`,
};
const SWITCHES = ["bubble", "aims", "marks", "shake", "first", "invert", "buzz"] as const;
const picks: Picks = {
  bots: 3, speed: 60, sound: true, keys: defaults(), rules: { ...DEFAULTS }, sens: 5, touchSens: 100, invert: false,
  fov: 103, distance: 3.7, first: false, bubble: true, aims: true, marks: true, shake: true, buzz: true, looked: false, volume: 100, hum: 100,
  quality: "auto", level: -1, resolution: 100, smooth: true, shadows: true, glow: true, rate: false, full: false,
  crosshair: { ...USUAL }, layout: empty(),
};
/** These have parts of their own to look at. */
const MENDED = ["keys", "rules", "crosshair", "layout"];

export function setUpMenu(changed: (picks: Picks, what: keyof Picks | null) => void): Picks {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    for (const key of Object.keys(picks)) if (!MENDED.includes(key) && typeof kept[key] === typeof picks[key as keyof Picks]) Object.assign(picks, { [key]: kept[key] });
    picks.keys = keptKeys(kept.keys);
    picks.rules = keptRules(kept.rules);
    picks.crosshair = keptCrosshair(kept.crosshair);
    picks.layout = keptLayout(kept.layout);
  } catch { /* nothing kept */ }
  for (const name of Object.keys(SLIDERS) as (keyof typeof SLIDERS)[]) {
    const input = $(name);
    const show = () => {
      picks[name] = input.valueAsNumber;
      input.style.setProperty("--at", `${((picks[name] - +input.min) / (+input.max - +input.min)) * 100}%`);
      document.getElementById(`${name}-now`)!.textContent = SLIDERS[name](picks[name]);
    };
    input.value = String(picks[name]);
    show();
    input.addEventListener("input", () => {
      show();
      keep();
      changed(picks, name);
    });
  }
  for (const name of SWITCHES) {
    $(name).checked = picks[name];
    $(name).addEventListener("change", () => {
      picks[name] = $(name).checked;
      keep();
      changed(picks, name);
    });
  }
  changed(picks, null);
  return picks;
}
/** Moves a slider, as if by hand. */
export function slide(name: keyof typeof SLIDERS, value: number) {
  $(name).value = String(value);
  $(name).dispatchEvent(new Event("input"));
}
/** A switch that was changed with a key. */
export function flip(name: (typeof SWITCHES)[number]) {
  $(name).checked = picks[name] = !picks[name];
  keep();
}
export function keep() {
  try {
    localStorage.setItem(KEY, JSON.stringify(picks));
  } catch { /* private window */ }
}

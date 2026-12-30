// The choices before a game. They are remembered in this browser.
import type { Choice } from "../view/quality.ts";

const $ = (id: string) => document.getElementById(id) as HTMLInputElement;
export type Quality = "auto" | "low" | "medium" | "high" | "custom";
export interface Picks extends Choice {
  bots: number; speed: number; sens: number; sound: boolean;
  quality: Quality;
  /** The level "auto" was at last. -1: none yet. */
  level: number;
  /** The frame rate is shown. */
  rate: boolean;
  /** Full screen. */
  full: boolean;
}
const KEY = "genjiball-web";
const picks: Picks = {
  bots: 3, speed: 60, sens: 5, sound: true,
  quality: "auto", level: -1, resolution: 100, smooth: true, shadows: true, glow: true, rate: false, full: false,
};

export function setUpMenu(changed: (picks: Picks, what: keyof Picks | null) => void): Picks {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    for (const key of Object.keys(picks)) if (typeof kept[key] === typeof picks[key as keyof Picks]) Object.assign(picks, { [key]: kept[key] });
  } catch { /* nothing kept */ }
  for (const name of ["bots", "speed", "sens"] as const) {
    const input = $(name);
    const show = () => {
      picks[name] = input.valueAsNumber;
      input.style.setProperty("--at", `${((picks[name] - +input.min) / (+input.max - +input.min)) * 100}%`);
      document.getElementById(`${name}-now`)!.textContent = name === "sens" ? picks.sens.toFixed(1) : String(picks[name]);
    };
    input.value = String(picks[name]);
    show();
    input.addEventListener("input", () => {
      show();
      keep();
      changed(picks, name);
    });
  }
  changed(picks, null);
  return picks;
}
export function keep() {
  try {
    localStorage.setItem(KEY, JSON.stringify(picks));
  } catch { /* private window */ }
}

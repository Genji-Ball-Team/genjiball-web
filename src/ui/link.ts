// A setup as a link: the bots, the starting speed and every rule that isn't the usual one, after the #.
import { DEFAULTS, SETTINGS, keptRules, type Rules } from "../sim/rules.ts";

export interface Setup { bots: number; speed: number; rules: Rules }
/** As on the menu. */
const BOTS = [1, 11] as const, SPEED = [20, 200] as const;

export function hashOf({ bots, speed, rules }: Setup) {
  const all = new URLSearchParams({ bots: String(bots), speed: String(speed) });
  for (const { name } of SETTINGS) if (rules[name] !== DEFAULTS[name]) all.set(name, String(rules[name]));
  return `#${all}`;
}
/** Null when it isn't one of ours. What's missing or makes no sense is the usual value. */
export function setupOf(hash: string): Setup | null {
  const all = new URLSearchParams(hash.replace(/^#/, ""));
  if (!all.has("bots") || !all.has("speed")) return null;
  const number = (text: string | null) => (text?.trim() ? Number(text) : NaN);
  const within = (name: string, [low, high]: readonly [number, number], usual: number) => {
    const value = Math.round(number(all.get(name)));
    return value >= low && value <= high ? value : usual;
  };
  const rules = keptRules(Object.fromEntries(SETTINGS.map((s) => {
    const text = all.get(s.name);
    return [s.name, "choices" in s ? text : "low" in s ? number(text) : text === "true" ? true : text === "false" ? false : null];
  })));
  return { bots: within("bots", BOTS, 3), speed: within("speed", SPEED, 60), rules };
}

/** Browsers only have a clipboard on https, so there is the old way too. */
export async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch { /* the old way */ }
  const area = Object.assign(document.createElement("textarea"), { value: text }), was = document.activeElement as HTMLElement | null;
  area.style.cssText = "position: fixed; opacity: 0; font-size: 16px; user-select: text; -webkit-user-select: text";
  document.body.append(area);
  area.select();
  const done = document.execCommand("copy");
  area.remove();
  was?.focus();
  return done;
}

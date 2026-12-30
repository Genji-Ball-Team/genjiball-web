// All a player carries from tick to tick, as a row of numbers: a guest who got something wrong goes on from the host's.
import type { Player } from "../sim/game.ts";

const PARTS = ["body", "abilities", "pads", "power", "dashHeld", "deflectHeld", "last"] as const;
/** Follow from the rules, and never change. */
const FIXED = new Set(["rules", "times", "mobility", "kind", "far"]);
const WORDS = ["no", "held", "let go"];

type Part = Record<string, unknown>;
/** Calls `turn` with every number in it, always in the same order, and keeps what it gives back. */
function each(part: Part, turn: (n: number) => number) {
  for (const key of Object.keys(part)) {
    const v = part[key];
    if (FIXED.has(key) || typeof v === "function") continue;
    if (typeof v === "number") part[key] = turn(v);
    else if (typeof v === "boolean") part[key] = !!turn(Number(v));
    else if (typeof v === "string") part[key] = WORDS[turn(WORDS.indexOf(v))] ?? v;
    else if (Array.isArray(v)) part[key] = v.map(turn);
    else each(v as Part, turn);
  }
}
export function stateOf(p: Player): number[] {
  const all: number[] = [];
  for (const part of PARTS) each(p[part] as unknown as Part, (n) => (all.push(n), n));
  return all;
}
/** False when it doesn't fit: then nothing was changed. */
export function setState(p: Player, all: ArrayLike<number>): boolean {
  if (all.length !== stateOf(p).length) return false;
  let i = 0;
  for (const part of PARTS) each(p[part] as unknown as Part, () => all[i++]);
  return true;
}

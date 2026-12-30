// Which keys and mouse buttons do what. Every action has up to two, and one key does one thing.
export const ACTIONS = {
  deflect: "Deflect", dash: "Dash", jump: "Jump", crouch: "Crouch",
  forward: "Forward", back: "Back", left: "Left", right: "Right", power: "Ability", view: "First or third person", replay: "Replay", full: "Full screen",
} as const;
export type Action = keyof typeof ACTIONS;
export type Keys = Record<Action, string[]>;
export const SLOTS = 2;
export const DEFAULTS: Keys = {
  deflect: ["KeyE", "mouse2"], dash: ["ShiftLeft", "mouse0"], jump: ["Space"], crouch: ["ControlLeft", "KeyC"],
  forward: ["KeyW", "ArrowUp"], back: ["KeyS", "ArrowDown"], left: ["KeyA", "ArrowLeft"], right: ["KeyD", "ArrowRight"],
  power: ["KeyQ"], view: ["KeyR"], replay: ["KeyV"], full: ["KeyF"],
};
const all = Object.keys(ACTIONS) as Action[];
export const defaults = (): Keys => structuredClone(DEFAULTS);

/** What was kept in the browser, with the usual keys where that's missing or broken. */
export function kept(from: unknown): Keys {
  const keys = defaults(), unset: Action[] = [];
  if (!from || typeof from !== "object") return keys;
  for (const action of all) {
    const codes = (from as Partial<Record<Action, unknown>>)[action];
    if (Array.isArray(codes) && codes.length <= SLOTS && codes.every((c) => typeof c === "string")) keys[action] = [...codes];
    else unset.push(action);
  }
  // a new action's usual key may already do something else here
  for (const action of unset) keys[action] = keys[action].filter((code) => !all.some((a) => !unset.includes(a) && keys[a].includes(code)));
  return keys;
}
/** Puts `code` in a slot, and takes it away from whatever had it. */
export function bind(keys: Keys, action: Action, slot: number, code: string) {
  const old = keys[action][slot];
  if (old === code) return;
  for (const a of all) keys[a] = keys[a].filter((c) => c !== code || (a === action && c === old));
  // that may have emptied the slot before this one
  const at = old === undefined ? keys[action].length : keys[action].indexOf(old);
  keys[action][Math.min(at, SLOTS - 1)] = code;
}

const NAMES: Record<string, string> = {
  mouse0: "Left click", mouse1: "Middle click", mouse2: "Right click", wheelup: "Wheel up", wheeldown: "Wheel down",
  ShiftLeft: "Shift", ShiftRight: "Right Shift", ControlLeft: "Ctrl", ControlRight: "Right Ctrl", AltLeft: "Alt", AltRight: "Right Alt",
  ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→", CapsLock: "Caps Lock",
  Minus: "-", Equal: "=", BracketLeft: "[", BracketRight: "]", Semicolon: ";", Quote: "'", Backquote: "`", Backslash: "\\", Comma: ",", Period: ".", Slash: "/",
};
export const nameOf = (code: string) => NAMES[code] ?? code.replace(/^(Key|Digit)/, "").replace(/^mouse(\d)$/, (_, n) => `Mouse ${+n + 1}`).replace(/^Numpad/, "Num ");
export const wheel = (e: WheelEvent) => (e.deltaY < 0 ? "wheelup" : "wheeldown");

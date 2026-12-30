// The rules a game is played by: v1.3.3's settings (its src/config/workshop-settings.opy), with their ranges, usual values
// and presets. Left out: what needs other people or a match clock (tournaments, breaks, duels), the sandbox, and "fast ball
// speed" and "reliable hit detection", which patch misses this ball can't have.

export interface Rules {
  // the ball
  maxSpeed: number;
  /** Hundredths of a m/s gained every second in flight. */
  acceleration: number;
  motion: "modern" | "rapid" | "astro" | "retro";
  engine: "original" | "legacy" | "experimental";
  antiGhost: "off" | "track" | "steer";
  perDeflect: number;
  hitRadius: number;
  turnRate: number;
  rapidTurnRate: number;
  /** Just after a deflect the ball turns at another rate, for a moment. */
  curveRate: number;
  curveTime: number;
  // the experimental engine only: % and ms
  incomingMin: number; incomingMax: number; homingStart: number; homingHold: number; homingRamp: number; surfaceHoming: number;
  // the arena
  water: "moderate" | "none" | "minimal" | "flood";
  /** 0: none, and no push. */
  bubble: number;
  /** 0: the island's own 60. */
  radius: number;
  ledgeFix: boolean;
  pads: boolean;
  padStrength: number; padDistance: number; padRange: number; padCooldown: number;
  // players
  mobility: "agile" | "balanced" | "sluggish" | "custom";
  move: number; gravity: number; jump: number;
  window: number; lockout: number;
  dashCooldown: number;
  knockdown: number; knockdownAgain: number;
  ability: "none" | "jump" | "target" | "blink";
  // rounds
  countdown: number; respawn: number; winPause: number;
  endless: boolean;
  antiOrbit: boolean;
  orbitRadius: number; orbitSpeed: number; orbitTimer: number; orbitMin: number; orbitPressure: number; orbitSleep: number;
}
export type RuleName = keyof Rules;

export const DEFAULTS: Readonly<Rules> = {
  maxSpeed: 400, acceleration: 25, motion: "modern", engine: "original", antiGhost: "off",
  perDeflect: 1.05, hitRadius: 1.9, turnRate: 1.75, rapidTurnRate: 5, curveRate: 6, curveTime: 0.05,
  incomingMin: 8, incomingMax: 12, homingStart: 55, homingHold: 40, homingRamp: 240, surfaceHoming: 70,
  water: "moderate", bubble: 3.5, radius: 0, ledgeFix: false,
  pads: false, padStrength: 30, padDistance: 12, padRange: 2.75, padCooldown: 3,
  mobility: "agile", move: 190, gravity: 80, jump: 180, window: 0.3, lockout: 0.5, dashCooldown: 3.04, knockdown: 1, knockdownAgain: 0.6, ability: "none",
  countdown: 5, respawn: 2, winPause: 2, endless: false,
  antiOrbit: false, orbitRadius: 14, orbitSpeed: 80, orbitTimer: 7.5, orbitMin: 5.5, orbitPressure: 2, orbitSleep: 5,
};

/** v1.3.3's presets, as what they change. Its Tournament only adds what isn't here. */
export const PRESETS = {
  Default: {},
  "Tournament+": { antiGhost: "steer", antiOrbit: true },
  Rapid: { motion: "rapid", water: "flood", pads: true, mobility: "balanced" },
  v1: { water: "none" },
  v7: { water: "flood", pads: true, mobility: "sluggish" },
  Experimental: { engine: "experimental", antiOrbit: true },
} as const satisfies Record<string, Partial<Rules>>;
export type Preset = keyof typeof PRESETS;
export const presetRules = (name: Preset): Rules => ({ ...DEFAULTS, ...PRESETS[name] });

const same = (a: Rules, b: Rules) => (Object.keys(DEFAULTS) as RuleName[]).every((name) => a[name] === b[name]);
/** Which preset these are, if any. */
export const presetOf = (rules: Rules) => (Object.keys(PRESETS) as Preset[]).find((name) => same(rules, presetRules(name)));

type Group = "Ball" | "Arena" | "Players" | "Rounds";
interface Base { group: Group; name: RuleName; label: string; /** Only shown, and only used, when this holds. */ when?: (rules: Rules) => boolean }
export type Slider = Base & { low: number; high: number; step: number; unit?: string };
export type Choice = Base & { choices: Record<string, string> };
export type Setting = Slider | Choice | (Base & { onOff: true });

const steers = (r: Rules) => r.motion === "modern" || r.motion === "rapid";
const experimental = (r: Rules) => steers(r) && r.engine === "experimental";
const curves = (r: Rules) => r.motion === "modern" && r.engine !== "experimental";
const pads = (r: Rules) => r.pads, custom = (r: Rules) => r.mobility === "custom", orbit = (r: Rules) => r.antiOrbit;

/** Every setting, in the order they are shown, with v1.3.3's ranges. */
export const SETTINGS: readonly Setting[] = [
  { group: "Ball", name: "maxSpeed", label: "Top speed", low: 60, high: 800, step: 10 },
  { group: "Ball", name: "acceleration", label: "Acceleration", low: 0, high: 300, step: 5 },
  { group: "Ball", name: "perDeflect", label: "Speed-up per deflect", low: 1, high: 2, step: 0.01, unit: "x" },
  { group: "Ball", name: "motion", label: "Motion", choices: { modern: "Modern", rapid: "Rapid", astro: "Astro", retro: "Retro" } },
  { group: "Ball", name: "turnRate", label: "Turn rate", low: 0.25, high: 20, step: 0.25, when: (r) => r.motion === "modern" },
  { group: "Ball", name: "rapidTurnRate", label: "Turn rate", low: 0.25, high: 20, step: 0.25, when: (r) => r.motion === "rapid" },
  { group: "Ball", name: "curveRate", label: "Turn rate after a deflect", low: 0, high: 20, step: 0.25, when: curves },
  { group: "Ball", name: "curveTime", label: "Time at that rate", low: 0, high: 1, step: 0.01, unit: "s", when: curves },
  { group: "Ball", name: "hitRadius", label: "Hit radius", low: 0.5, high: 5, step: 0.1, unit: "m" },
  { group: "Ball", name: "engine", label: "Physics", choices: { original: "Original", legacy: "Legacy+", experimental: "Experimental" }, when: steers },
  { group: "Ball", name: "incomingMin", label: "Incoming direction kept, straight on", low: 0, high: 30, step: 1, unit: "%", when: experimental },
  { group: "Ball", name: "incomingMax", label: "Incoming direction kept, side on", low: 0, high: 40, step: 1, unit: "%", when: experimental },
  { group: "Ball", name: "homingStart", label: "Homing after a deflect", low: 20, high: 100, step: 1, unit: "%", when: experimental },
  { group: "Ball", name: "homingHold", label: "Homing hold", low: 0, high: 250, step: 5, unit: "ms", when: experimental },
  { group: "Ball", name: "homingRamp", label: "Homing ramp", low: 25, high: 1000, step: 5, unit: "ms", when: experimental },
  { group: "Ball", name: "surfaceHoming", label: "Homing after a bounce", low: 20, high: 100, step: 1, unit: "%", when: experimental },
  { group: "Ball", name: "antiGhost", label: "Anti-ghost", choices: { off: "Off", track: "Track", steer: "Steer" }, when: (r) => r.motion === "modern" },

  { group: "Arena", name: "bubble", label: "Bubble size", low: 0, high: 10, step: 0.5, unit: "m" },
  { group: "Arena", name: "radius", label: "Arena radius", low: 0, high: 100, step: 1, unit: "m" },
  { group: "Arena", name: "water", label: "Water the ball skims on", choices: { moderate: "Moderate", none: "None", minimal: "Minimal", flood: "Flood" } },
  { group: "Arena", name: "ledgeFix", label: "Water ledge fix", onOff: true },
  { group: "Arena", name: "pads", label: "Bounce pads", onOff: true },
  { group: "Arena", name: "padStrength", label: "Pad strength", low: 5, high: 60, step: 1, when: pads },
  { group: "Arena", name: "padDistance", label: "Distance from the middle", low: 4, high: 40, step: 0.5, unit: "m", when: pads },
  { group: "Arena", name: "padRange", label: "Pad range", low: 0.5, high: 10, step: 0.25, unit: "m", when: pads },
  { group: "Arena", name: "padCooldown", label: "Pad cooldown", low: 1, high: 10, step: 1, unit: "s", when: pads },

  { group: "Players", name: "mobility", label: "Mobility", choices: { agile: "Agile", balanced: "Balanced", sluggish: "Sluggish", custom: "Custom" } },
  { group: "Players", name: "move", label: "Move speed", low: 20, high: 300, step: 5, unit: "%", when: custom },
  { group: "Players", name: "gravity", label: "Gravity", low: 10, high: 300, step: 5, unit: "%", when: custom },
  { group: "Players", name: "jump", label: "Jump", low: 20, high: 300, step: 5, unit: "%", when: custom },
  { group: "Players", name: "ability", label: "Your ability", choices: { none: "None", jump: "Super jump", target: "Target", blink: "Blink" } },
  { group: "Players", name: "window", label: "Deflect time", low: 0.05, high: 2, step: 0.05, unit: "s" },
  { group: "Players", name: "lockout", label: "Wait after a deflect", low: 0, high: 3, step: 0.05, unit: "s" },
  { group: "Players", name: "dashCooldown", label: "Dash cooldown", low: 0, high: 10, step: 0.02, unit: "s" },
  { group: "Players", name: "knockdown", label: "Knockdown after a dash hit", low: 0, high: 3, step: 0.1, unit: "s" },
  { group: "Players", name: "knockdownAgain", label: "Knockdown cooldown", low: 0, high: 5, step: 0.1, unit: "s", when: (r) => r.knockdown > 0 },

  { group: "Rounds", name: "countdown", label: "Countdown", low: 1, high: 30, step: 1, unit: "s" },
  { group: "Rounds", name: "respawn", label: "Next ball after", low: 1, high: 10, step: 1, unit: "s" },
  { group: "Rounds", name: "winPause", label: "Pause after a round", low: 0, high: 10, step: 1, unit: "s" },
  { group: "Rounds", name: "endless", label: "Endless ball", onOff: true },
  { group: "Rounds", name: "antiOrbit", label: "Anti-orbit", onOff: true },
  { group: "Rounds", name: "orbitTimer", label: "Orbiting allowed for", low: 1, high: 30, step: 0.5, unit: "s", when: orbit },
  { group: "Rounds", name: "orbitMin", label: "At least", low: 1, high: 30, step: 0.5, unit: "s", when: orbit },
  { group: "Rounds", name: "orbitRadius", label: "Orbit radius", low: 10, high: 20, step: 1, unit: "m", when: orbit },
  { group: "Rounds", name: "orbitSpeed", label: "Below ball speed", low: 10, high: 400, step: 10, when: orbit },
  { group: "Rounds", name: "orbitPressure", label: "Pressure", low: 1, high: 5, step: 1, when: orbit },
  { group: "Rounds", name: "orbitSleep", label: "Sleep", low: 0, high: 10, step: 0.5, unit: "s", when: orbit },
];

/** What was kept in the browser: anything unknown or out of range is the usual value. */
export function keptRules(from: unknown): Rules {
  const rules: Rules = { ...DEFAULTS };
  if (!from || typeof from !== "object") return rules;
  for (const setting of SETTINGS) {
    const value = (from as Record<string, unknown>)[setting.name];
    const fine = "choices" in setting ? typeof value === "string" && Object.hasOwn(setting.choices, value)
      : "low" in setting ? typeof value === "number" && value >= setting.low && value <= setting.high
      : typeof value === "boolean";
    if (fine) Object.assign(rules, { [setting.name]: value });
  }
  return rules;
}

// --- what the choices stand for ---

const MOBILITY = { agile: [190, 80, 180], balanced: [150, 90, 150], sluggish: [100, 100, 100] } as const;
/** Shares of Overwatch's own numbers. */
export function mobilityOf(rules: Rules) {
  const [move, gravity, jump] = rules.mobility === "custom" ? [rules.move, rules.gravity, rules.jump] : MOBILITY[rules.mobility];
  return { move: move / 100, gravity: gravity / 100, jump: jump / 100 };
}
/** The height the ball skims on next to the island. */
export const waterOf = ({ water }: Rules) => ({ moderate: -15, none: -1000, minimal: -26, flood: -0.5 })[water];
/** v1.3.3 keeps the arena large enough for the final duel and the bubble. */
export const radiusOf = ({ radius, bubble }: Rules) => (radius > 0 ? Math.max(radius, 10, 1.5 * (bubble + 0.5)) : 60);
/** The middles of the four bounce pads, on the floor. */
export const padsOf = ({ pads, padDistance: d }: Rules) => (pads ? ([[d, 0], [-d, 0], [0, d], [0, -d]] as const) : []);
